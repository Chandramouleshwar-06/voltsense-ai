"""Train VoltSense models. Default input is an explicitly synthetic development fixture.
For academic experiments, pass --csv with real meter readings and document its source/licence.
Expected CSV: timestamp,consumption_kwh (or UCI Global_active_power in kW at minute resolution).
"""
import argparse, json, math, os, random
from pathlib import Path
import numpy as np, pandas as pd, torch
from torch import nn
from torch.utils.data import DataLoader, TensorDataset
try:
    from .models import ConsumptionLSTM, UsageAutoencoder
except ImportError:
    from models import ConsumptionLSTM, UsageAutoencoder

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / 'artifacts'; DATA = ROOT / 'data'
SEED=42

def seed_all(seed=SEED):
    random.seed(seed); np.random.seed(seed); torch.manual_seed(seed)

def make_synthetic(days=240):
    """Clearly labelled synthetic hourly series for smoke-testing the full pipeline."""
    n=days*24; t=np.arange(n); hour=t%24; dow=(t//24)%7
    daily=0.18 + 0.10*np.sin((hour-7)*2*np.pi/24) + 0.08*np.exp(-((hour-19)/3.2)**2)
    weekly=np.where(dow<5, 0.0, 0.025)
    seasonal=0.00008*t
    rng=np.random.default_rng(SEED)
    noise=rng.normal(0,0.025,n)
    kwh=np.maximum(0.035, daily+weekly+seasonal+noise)
    # Mild naturally occurring peaks, not labelled fault examples.
    return pd.DataFrame({'timestamp':pd.date_range('2025-01-01',periods=n,freq='h'),'consumption_kwh':kwh})

def load_series(csv_path=None):
    if not csv_path: return make_synthetic()
    df=pd.read_csv(csv_path)
    if 'timestamp' not in df.columns: raise ValueError('CSV must contain a timestamp column.')
    df['timestamp']=pd.to_datetime(df['timestamp'], errors='coerce')
    if 'consumption_kwh' in df.columns:
        values=pd.to_numeric(df['consumption_kwh'], errors='coerce')
        df['consumption_kwh']=values
        df=df.dropna(subset=['timestamp','consumption_kwh']).sort_values('timestamp')
        hourly=df.set_index('timestamp')['consumption_kwh'].resample('h').sum(min_count=1)
    elif 'Global_active_power' in df.columns:
        # UCI Global_active_power is kW sampled each minute; integrate to kWh per hour.
        values=pd.to_numeric(df['Global_active_power'], errors='coerce')
        df['Global_active_power']=values
        df=df.dropna(subset=['timestamp','Global_active_power']).sort_values('timestamp')
        hourly=(df.set_index('timestamp')['Global_active_power'].resample('h').sum(min_count=1)/60.0)
    else: raise ValueError('CSV needs consumption_kwh or Global_active_power (kW) column.')
    hourly=hourly.interpolate(limit=3).dropna()
    if len(hourly)<24*8: raise ValueError('At least 8 days of hourly readings are required after resampling.')
    return hourly.rename('consumption_kwh').reset_index()

def features(df, mu, sigma):
    ts=pd.to_datetime(df.timestamp)
    h=ts.dt.hour.to_numpy(); dow=ts.dt.dayofweek.to_numpy()
    vals=df.consumption_kwh.to_numpy(dtype=np.float32)
    norm=(vals-mu)/sigma
    f=np.column_stack([norm, np.sin(2*np.pi*h/24), np.cos(2*np.pi*h/24), dow/6.0]).astype('float32')
    return f, vals

def windows(f, vals, lookback=48, horizon=24):
    xs=[]; ys=[]
    for i in range(lookback, len(vals)-horizon+1):
        xs.append(f[i-lookback:i]); ys.append(vals[i:i+horizon])
    return np.asarray(xs,dtype='float32'), np.asarray(ys,dtype='float32')

def main():
    ap=argparse.ArgumentParser(); ap.add_argument('--csv'); ap.add_argument('--epochs',type=int,default=10); ap.add_argument('--synthetic-days',type=int,default=240); ap.add_argument('--source',default='user-supplied real dataset; provenance must be documented by project team'); args=ap.parse_args()
    seed_all(); ART.mkdir(exist_ok=True); DATA.mkdir(exist_ok=True)
    if args.csv: df=load_series(args.csv); source=args.source
    else: df=make_synthetic(args.synthetic_days); source='SYNTHETIC DEVELOPMENT FIXTURE — not real-world evidence'
    if not args.csv: df.to_csv(DATA/'synthetic_development_readings.csv',index=False)
    vals=df.consumption_kwh.to_numpy(dtype=np.float32)
    train_cut=int(len(vals)*.70)
    mu=float(vals[:train_cut].mean()); sigma=float(vals[:train_cut].std()+1e-6)
    f, vals=features(df,mu,sigma); X,Y=windows(f,vals)
    n=len(X); a=int(n*.70); b=int(n*.85)
    if a<10 or b<=a: raise ValueError('Not enough windows for chronological split.')
    # Chronological split: no shuffling across time boundaries.
    splits=[(X[:a],Y[:a]),(X[a:b],Y[a:b]),(X[b:],Y[b:])]
    device='cuda' if torch.cuda.is_available() else 'cpu'
    model=ConsumptionLSTM().to(device); opt=torch.optim.Adam(model.parameters(),lr=0.001); loss_fn=nn.MSELoss()
    tx,ty=splits[0]; loader=DataLoader(TensorDataset(torch.tensor(tx),torch.tensor(ty)),batch_size=64,shuffle=True)
    vx,vy=splits[1]; best=float('inf'); best_state=None; history=[]; patience=3; stale=0
    for epoch in range(args.epochs):
        model.train(); losses=[]
        for xb,yb in loader:
            xb,yb=xb.to(device),yb.to(device); opt.zero_grad(); loss=loss_fn(model(xb),yb); loss.backward(); nn.utils.clip_grad_norm_(model.parameters(),1.0); opt.step(); losses.append(loss.item())
        model.eval()
        with torch.no_grad(): val=float(loss_fn(model(torch.tensor(vx).to(device)),torch.tensor(vy).to(device)).item())
        history.append({'epoch':epoch+1,'train_loss':float(np.mean(losses)),'val_loss':val})
        if val<best: best=val; best_state={k:v.detach().cpu().clone() for k,v in model.state_dict().items()}; stale=0
        else: stale+=1
        if stale>=patience: break
    model.load_state_dict(best_state); model.eval()
    tx_test,ty_test=splits[2]
    with torch.no_grad(): pred=model(torch.tensor(tx_test).to(device)).cpu().numpy()
    mae=float(np.mean(np.abs(pred-ty_test))); rmse=float(np.sqrt(np.mean((pred-ty_test)**2)))
    # Persistence baseline: repeat the latest 24h profile for the next 24h.
    baseline=np.repeat((tx_test[:,-1,0]*sigma+mu)[:,None],24,axis=1)
    base_mae=float(np.mean(np.abs(baseline-ty_test))); base_rmse=float(np.sqrt(np.mean((baseline-ty_test)**2)))
    # Stronger baseline: seasonal-naive (same hours as the previous 24h). Inputs hold 48h of history; the last 24 normalised values are yesterday.
    snaive=(tx_test[:,-24:,0]*sigma+mu)
    sn_mae=float(np.mean(np.abs(snaive-ty_test))); sn_rmse=float(np.sqrt(np.mean((snaive-ty_test)**2)))
    # Train autoencoder on normalised 24-hour windows from training partition only.
    series_norm=(vals-mu)/sigma; day_windows=np.array([series_norm[i:i+24] for i in range(0,train_cut,24) if i+24<=train_cut],dtype='float32')
    ae=UsageAutoencoder().to(device); aeopt=torch.optim.Adam(ae.parameters(),lr=.001); aeloss=nn.MSELoss()
    if len(day_windows)<4: day_windows=np.array([series_norm[i:i+24] for i in range(0,len(vals)-24,24)],dtype='float32')
    dloader=DataLoader(TensorDataset(torch.tensor(day_windows)),batch_size=32,shuffle=True)
    for _ in range(max(5,min(args.epochs,12))):
        ae.train()
        for (xb,) in dloader:
            xb=xb.to(device); aeopt.zero_grad(); l=aeloss(ae(xb),xb); l.backward(); aeopt.step()
    # Validation threshold: 99th percentile of validation day-window reconstruction errors.
    val_start=train_cut; val_end=max(val_start+24,min(len(vals),int(len(vals)*.85)))
    val_days=np.array([series_norm[i:i+24] for i in range(val_start,val_end-23,24)],dtype='float32')
    if len(val_days)==0: val_days=day_windows
    ae.eval()
    with torch.no_grad(): errs=((ae(torch.tensor(val_days).to(device))-torch.tensor(val_days).to(device))**2).mean(dim=1).cpu().numpy()
    threshold=float(np.quantile(errs,.99))
    torch.save(model.state_dict(),ART/'forecast_lstm.pt'); torch.save(ae.state_dict(),ART/'anomaly_autoencoder.pt')
    config={'lookback':48,'horizon':24,'input_size':4,'hidden_size':48,'mean':mu,'std':sigma,'anomaly_window':24,'anomaly_threshold':threshold,'training_source':source,'training_rows':int(len(df)),'synthetic_fixture':not bool(args.csv)}
    (ART/'config.json').write_text(json.dumps(config,indent=2))
    metrics={'source':source,'rows':len(df),'windows':n,'split':{'train':len(splits[0][0]),'validation':len(splits[1][0]),'test':len(splits[2][0])},'forecast_test_mae_kwh':mae,'forecast_test_rmse_kwh':rmse,'persistence_mae_kwh':base_mae,'persistence_rmse_kwh':base_rmse,'seasonal_naive_mae_kwh':sn_mae,'seasonal_naive_rmse_kwh':sn_rmse,'improvement_vs_seasonal_naive_pct':round((1-mae/sn_mae)*100,2),'anomaly_threshold_mse':threshold,'training_history':history,'device':device,'note':'Synthetic fixture metrics are software smoke-test results only; replace with UCI or other licensed real data for academic claims. Normalisation statistics are fitted on the chronological training segment only.'}
    (ART/'metrics.json').write_text(json.dumps(metrics,indent=2))
    print(json.dumps(metrics,indent=2))
if __name__=='__main__': main()
