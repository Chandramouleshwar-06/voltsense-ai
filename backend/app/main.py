from pathlib import Path
from contextlib import asynccontextmanager
import json, sqlite3, io, time
import numpy as np, pandas as pd, torch
from fastapi import FastAPI, UploadFile, File, HTTPException, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from backend.app import admin, insights
from backend.ml.models import ConsumptionLSTM, UsageAutoencoder

ROOT=Path(__file__).resolve().parents[1]; ART=ROOT/'artifacts'; DB=ROOT/'data'/'voltsense.db'; FRONT=ROOT.parent/'frontend'
@asynccontextmanager
async def lifespan(app):
    init_db(); load_models(); admin.ensure_settings()
    if admin.GENERATED: print(f'\n[VoltSense] Admin console: /admin  |  token: {admin.ADMIN_TOKEN}\n')
    yield

app=FastAPI(title='VoltSense AI API',version='1.0.0',description='Electricity forecasting and energy intelligence',lifespan=lifespan)
app.add_middleware(CORSMiddleware,allow_origins=['*'],allow_credentials=False,allow_methods=['*'],allow_headers=['*'])
app.include_router(admin.router)
config={}; forecast_model=None; anomaly_model=None; readings={}

def db():
    con=sqlite3.connect(DB); con.row_factory=sqlite3.Row; return con

def init_db():
    DB.parent.mkdir(exist_ok=True)
    with db() as c:
        c.execute('CREATE TABLE IF NOT EXISTS uploads (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, rows INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, summary TEXT)')
        c.execute('CREATE TABLE IF NOT EXISTS predictions (id INTEGER PRIMARY KEY AUTOINCREMENT, upload_id INTEGER, kind TEXT, result TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)')

def load_models():
    global config,forecast_model,anomaly_model
    cp=ART/'config.json'
    if not cp.exists(): return
    config=json.loads(cp.read_text()); device='cpu'
    forecast_model=ConsumptionLSTM(input_size=config['input_size'],hidden_size=config['hidden_size'],horizon=config['horizon'])
    forecast_model.load_state_dict(torch.load(ART/'forecast_lstm.pt',map_location=device,weights_only=True)); forecast_model.eval()
    anomaly_model=UsageAutoencoder(window=config['anomaly_window']); anomaly_model.load_state_dict(torch.load(ART/'anomaly_autoencoder.pt',map_location=device,weights_only=True)); anomaly_model.eval()

@app.get('/')
def root(): return FileResponse(FRONT/'index.html')
@app.get('/admin')
def admin_page(): return FileResponse(FRONT/'admin.html')
@app.get('/api/config')
def public_config(): return {'default_rate': float(admin.get_settings().get('default_rate','6.0'))}
@app.get('/health')
def health(): return {'status':'ok','models_loaded':forecast_model is not None and anomaly_model is not None,'model_source':config.get('training_source','not trained'),'synthetic_fixture':config.get('synthetic_fixture',None)}
@app.get('/api/metrics')
def metrics():
    p=ART/'metrics.json'
    return json.loads(p.read_text()) if p.exists() else {'status':'models_not_trained'}
@app.get('/api/sample')
def sample():
    p=ROOT/'data'/'real_uci_sample.csv'  # real UCI household data only
    if not p.exists(): raise HTTPException(404,'Sample data not available.')
    return FileResponse(p,media_type='text/csv',filename='voltsense_sample_readings.csv')

def parse_csv(raw: bytes):
    try: df=pd.read_csv(io.BytesIO(raw))
    except Exception as e: raise HTTPException(400,f'Could not read CSV: {e}')
    if 'timestamp' not in df: raise HTTPException(400,'CSV must include timestamp.')
    df['timestamp']=pd.to_datetime(df.timestamp,errors='coerce')
    if 'consumption_kwh' in df:
        df['consumption_kwh']=pd.to_numeric(df.consumption_kwh,errors='coerce')
        df=df.dropna(subset=['timestamp','consumption_kwh']).sort_values('timestamp')
        hourly=df.set_index('timestamp').consumption_kwh.resample('h').sum(min_count=1)
    elif 'Global_active_power' in df:
        df['Global_active_power']=pd.to_numeric(df.Global_active_power,errors='coerce')
        df=df.dropna(subset=['timestamp','Global_active_power']).sort_values('timestamp')
        hourly=df.set_index('timestamp').Global_active_power.resample('h').sum(min_count=1)/60.0
    else: raise HTTPException(400,'CSV needs consumption_kwh (kWh per reading) or Global_active_power (kW, UCI minute data).')
    hourly=hourly.interpolate(limit=3).dropna()
    if len(hourly)<72: raise HTTPException(400,'Upload at least 72 hourly observations after resampling (3 days).')
    if (hourly<0).any(): raise HTTPException(400,'Negative consumption values are not supported.')
    return hourly

def features(hourly):
    ts=hourly.index; vals=hourly.to_numpy(dtype=np.float32); mu=config['mean']; sigma=config['std']
    h=ts.hour.to_numpy(); dow=ts.dayofweek.to_numpy()
    f=np.column_stack([(vals-mu)/sigma,np.sin(2*np.pi*h/24),np.cos(2*np.pi*h/24),dow/6.0]).astype('float32')
    return vals,f

def infer(hourly, rate_per_kwh=6.0):
    if forecast_model is None: raise HTTPException(503,'Models are not trained. Run backend/ml/train.py first.')
    vals,f=features(hourly); lb=config['lookback']; horizon=config['horizon']
    x=torch.tensor(f[-lb:]).unsqueeze(0)
    started=time.perf_counter()
    with torch.no_grad(): pred=forecast_model(x).numpy()[0]
    latency=(time.perf_counter()-started)*1000
    pred=np.maximum(0,pred)
    future=pd.date_range(hourly.index[-1]+pd.Timedelta(hours=1),periods=horizon,freq='h')
    forecast=[{'timestamp':t.isoformat(),'consumption_kwh':round(float(v),4)} for t,v in zip(future,pred)]
    # Score each complete 24h window; use standardised values and validation-derived threshold.
    norm=(vals-config['mean'])/config['std']; scores=[]
    with torch.no_grad():
        for i in range(max(0,len(norm)-config['anomaly_window']+1)):
            w=torch.tensor(norm[i:i+24],dtype=torch.float32).unsqueeze(0); rec=anomaly_model(w); score=float(((rec-w)**2).mean().item())
            if i%24==0: scores.append({'date':hourly.index[i].date().isoformat(),'score':round(score,6),'is_anomaly_candidate':score>config['anomaly_threshold']})
    total=float(pred.sum()); history_series=[{'timestamp':t.isoformat(),'consumption_kwh':round(float(v),4)} for t,v in zip(hourly.index[-168:],vals[-168:])]
    return {'forecast':forecast,'history_series':history_series,'anomalies':scores,'bill_estimate':estimate_bill(total,{'rate_per_kwh':rate_per_kwh}),'forecast_total_kwh':round(total,3),'latency_ms':round(latency,2),'model':'LSTM + Autoencoder','insights':insights.build(hourly,pred,future,rate_per_kwh),'uncertainty_note':'Point forecast; no calibrated prediction interval is currently provided.'}

def estimate_bill(units,tariff):
    # Daily forecast estimate uses a flat illustrative rate; monthly progressive slabs need a full billing-period total.
    rate=float(tariff.get('rate_per_kwh',6.0)); fixed=float(tariff.get('fixed_charge',0))
    energy=units*rate
    return {'units_kwh':round(units,2),'rate_per_kwh':rate,'energy_charge':round(energy,2),'fixed_charge':fixed,'estimated_total':round(energy+fixed,2),'currency':'INR','disclaimer':'Illustrative flat-rate estimate for the forecast horizon only. Configure the actual utility tariff, billing period, taxes and fixed charges before relying on this figure.'}

@app.post('/api/analyze')
async def analyze(file: UploadFile=File(...), rate_per_kwh: float=Form(default=6.0,gt=0,le=100)):
    if not file.filename.lower().endswith('.csv'): raise HTTPException(400,'Please upload a CSV file.')
    raw=await file.read()
    if len(raw)>10*1024*1024: raise HTTPException(413,'Maximum upload size is 10 MB.')
    hourly=parse_csv(raw); result=infer(hourly,rate_per_kwh)
    summary={'start':hourly.index.min().isoformat(),'end':hourly.index.max().isoformat(),'hours':len(hourly),'mean_hourly_kwh':round(float(hourly.mean()),4),'peak_hourly_kwh':round(float(hourly.max()),4),'total_kwh':round(float(hourly.sum()),3),'missing_after_resample':0}
    with db() as c:
        cur=c.execute('INSERT INTO uploads(name,rows,summary) VALUES(?,?,?)',(file.filename,len(hourly),json.dumps(summary))); uid=cur.lastrowid
        c.execute('INSERT INTO predictions(upload_id,kind,result) VALUES(?,?,?)',(uid,'analysis',json.dumps(result)))
    result.update({'upload_id':uid,'filename':file.filename,'data_summary':summary})
    return result

class BillRequest(BaseModel): units_kwh: float=Field(ge=0,le=1_000_000); fixed_charge: float=Field(default=0,ge=0); rate: float=Field(default=6.0,gt=0)
@app.post('/api/bill/estimate')
def bill(req:BillRequest): return {'units_kwh':req.units_kwh,'estimated_total':round(req.units_kwh*req.rate+req.fixed_charge,2),'energy_charge':round(req.units_kwh*req.rate,2),'fixed_charge':req.fixed_charge,'currency':'INR','disclaimer':'Illustrative flat-rate estimate. Actual bills may include progressive slabs, taxes, subsidies and utility-specific rules.'}
@app.get('/api/history')
def history():
    with db() as c: rows=c.execute('SELECT id,name,rows,created_at,summary FROM uploads ORDER BY id DESC LIMIT 30').fetchall()
    return [dict(r) for r in rows]
@app.get('/api/history/{uid}/result')
def history_result(uid:int):
    with db() as c:
        u=c.execute('SELECT name,summary FROM uploads WHERE id=?',(uid,)).fetchone()
        p=c.execute("SELECT result FROM predictions WHERE upload_id=? AND kind='analysis' ORDER BY id DESC LIMIT 1",(uid,)).fetchone()
    if not u or not p: raise HTTPException(404,'Not found.')
    r=json.loads(p['result']); r.update({'upload_id':uid,'filename':u['name'],'data_summary':json.loads(u['summary'] or '{}')}); return r
@app.delete('/api/history')
def clear_history():
    with db() as c: c.execute('DELETE FROM predictions'); c.execute('DELETE FROM uploads')
    return {'cleared':True}
def _public_metrics():
    p=ART/'metrics.json'
    if not p.exists(): return None
    m=json.loads(p.read_text()); keys=['rows','forecast_test_mae_kwh','forecast_test_rmse_kwh','seasonal_naive_mae_kwh','persistence_mae_kwh','improvement_vs_seasonal_naive_pct']
    out={k:m.get(k) for k in keys}; out['test_windows']=(m.get('split') or {}).get('test'); return out
@app.get('/api/model-card')
def model_card(): return {'forecast_model':'2-layer LSTM','anomaly_model':'Dense autoencoder','lookback_hours':config.get('lookback'),'forecast_horizon_hours':config.get('horizon'),'anomaly_threshold':config.get('anomaly_threshold'),'training_source':config.get('training_source'),'synthetic_fixture':config.get('synthetic_fixture'),'limitations':['Trained on one French household (UCI dataset); it may not generalise to other homes or climates.','Anomaly candidates are not proof of faults, theft or unsafe conditions.','Forecasts are point estimates and are not calibrated uncertainty intervals.']+[],'metrics':_public_metrics()}
from fastapi.staticfiles import StaticFiles
app.mount('/assets', StaticFiles(directory=FRONT), name='assets')
