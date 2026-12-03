"""VoltSense AI API: CSV validation, LSTM forecast, autoencoder anomaly screen, history and bill estimate."""
import io
import json
import os
import sqlite3
import time
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.app import admin, auth, insights
from backend.ml.models import ConsumptionLSTM, UsageAutoencoder
from backend.ml.preprocess import DataError, day_windows, features, to_hourly, validate_for_inference

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / 'artifacts'
FRONT = ROOT.parent / 'frontend'
SAMPLE = ROOT / 'data' / 'real_uci_sample.csv'
DATASETS = ROOT / 'data' / 'datasets'

# ---- Configuration (environment variables; see .env.example) ----
APP_ENV = os.environ.get('APP_ENV', 'development').lower()
MAX_UPLOAD_MB = float(os.environ.get('MAX_UPLOAD_MB', '10'))
DEFAULT_RATE = 6.0


def _db_path() -> Path:
    url = os.environ.get('DATABASE_URL', '').strip()
    if not url:
        return ROOT / 'data' / 'voltsense.db'
    if not url.startswith('sqlite:///'):
        raise RuntimeError('Only sqlite:/// DATABASE_URL values are supported.')
    return Path(url[len('sqlite:///'):]).resolve()


def _cors_origins() -> list[str]:
    raw = os.environ.get('CORS_ORIGINS')
    if raw is not None:
        return [o.strip() for o in raw.split(',') if o.strip()]
    # The frontend is served from the same origin, so cross-origin access is only opened for local development.
    return ['*'] if APP_ENV == 'development' else []


DB = _db_path()


@asynccontextmanager
async def lifespan(app):
    admin.check_token_config(APP_ENV)
    init_db()
    load_models()
    admin.ensure_settings()
    if admin.GENERATED:
        print(f'\n[VoltSense] Admin console: /admin  |  token: {admin.ADMIN_TOKEN}\n')
    yield


app = FastAPI(title='VoltSense AI API', version='1.1.0',
              description='Electricity forecasting and energy intelligence', lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=_cors_origins(), allow_credentials=False,
                   allow_methods=['*'], allow_headers=['*'])
app.include_router(admin.router)
app.include_router(auth.router)

config: dict = {}
forecast_model = None
anomaly_model = None


@contextmanager
def db():
    """SQLite connection that commits on success, rolls back on error and is always closed."""
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    try:
        with con:
            yield con
    finally:
        con.close()


def init_db():
    DB.parent.mkdir(parents=True, exist_ok=True)
    with db() as c:
        c.execute('CREATE TABLE IF NOT EXISTS uploads (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, rows INTEGER, '
                  'created_at TEXT DEFAULT CURRENT_TIMESTAMP, summary TEXT)')
        c.execute('CREATE TABLE IF NOT EXISTS predictions (id INTEGER PRIMARY KEY AUTOINCREMENT, upload_id INTEGER, '
                  'kind TEXT, result TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)')


def load_models():
    """Load checkpoints into locals first, so a failed reload leaves the running models untouched."""
    global config, forecast_model, anomaly_model
    cp = ART / 'config.json'
    if not cp.exists():
        return
    cfg = json.loads(cp.read_text())
    fm = ConsumptionLSTM(input_size=cfg['input_size'], hidden_size=cfg['hidden_size'], horizon=cfg['horizon'])
    fm.load_state_dict(torch.load(ART / 'forecast_lstm.pt', map_location='cpu', weights_only=True))
    am = UsageAutoencoder(window=cfg['anomaly_window'])
    am.load_state_dict(torch.load(ART / 'anomaly_autoencoder.pt', map_location='cpu', weights_only=True))
    fm.eval()
    am.eval()
    config, forecast_model, anomaly_model = cfg, fm, am


# ---- Pages and public read-only endpoints ----
@app.get('/', include_in_schema=False)
def root():
    return FileResponse(FRONT / 'index.html')


@app.get('/admin', include_in_schema=False)
def admin_page():
    return FileResponse(FRONT / 'admin.html')


@app.get('/login', include_in_schema=False)
def login_page(request: Request):
    if auth.current_user(request):
        return RedirectResponse('/app', status_code=303)
    return FileResponse(FRONT / 'login.html')


def _pro_page(request: Request, name: str, path: str):
    """Pro-only pages: visitors without a session are sent to the sign-in page."""
    if not auth.current_user(request):
        return RedirectResponse(f'/login?next={path}', status_code=303)
    return FileResponse(FRONT / name)


@app.get('/app', include_in_schema=False)
def app_page(request: Request):
    return _pro_page(request, 'workspace.html', '/app')


@app.get('/demo', include_in_schema=False)
def demo_page(request: Request):
    return _pro_page(request, 'bench.html', '/demo')


# ---- Earlier designs kept as backups: /v1 (dense circuit) and /v2 (simple). Files in frontend/v1, frontend/v2. ----
def _backup_routes(v: str):
    base = FRONT / v

    def home():
        return FileResponse(base / 'index.html')

    def login(request: Request):
        if auth.current_user(request):
            return RedirectResponse(f'/{v}/app', status_code=303)
        return FileResponse(base / 'login.html')

    def page(name: str, path: str):
        def view(request: Request):
            if not auth.current_user(request):
                return RedirectResponse(f'/{v}/login?next=/{v}/{path}', status_code=303)
            return FileResponse(base / name)
        return view

    app.add_api_route(f'/{v}', home, include_in_schema=False)
    app.add_api_route(f'/{v}/login', login, include_in_schema=False)
    app.add_api_route(f'/{v}/app', page('workspace.html', 'app'), include_in_schema=False)
    app.add_api_route(f'/{v}/demo', page('bench.html', 'demo'), include_in_schema=False)


for _v in ('v1', 'v2'):
    _backup_routes(_v)


@app.get('/api/config')
def public_config():
    return {'default_rate': float(admin.get_settings().get('default_rate', DEFAULT_RATE)),
            'max_upload_mb': MAX_UPLOAD_MB}


@app.get('/health')
def health():
    return {'status': 'ok', 'models_loaded': forecast_model is not None and anomaly_model is not None,
            'model_source': config.get('training_source', 'not trained'),
            'synthetic_fixture': config.get('synthetic_fixture')}


@app.get('/api/metrics')
def metrics():
    p = ART / 'metrics.json'
    return json.loads(p.read_text()) if p.exists() else {'status': 'models_not_trained'}


@app.get('/api/sample')
def sample():
    if not SAMPLE.exists():
        raise HTTPException(404, 'Sample data not available.')
    return FileResponse(SAMPLE, media_type='text/csv', filename='voltsense_sample_readings.csv')


def _dataset_manifest() -> list[dict]:
    p = DATASETS / 'manifest.json'
    return json.loads(p.read_text(encoding='utf-8')) if p.exists() else []


@app.get('/api/datasets')
def datasets():
    """Real demo datasets: held-out months of the UCI household data that the model never trained on."""
    return _dataset_manifest()


@app.get('/api/datasets/{dataset_id}.csv')
def dataset_file(dataset_id: str):
    entry = next((d for d in _dataset_manifest() if d['id'] == dataset_id), None)
    if not entry:
        raise HTTPException(404, 'Dataset not found.')
    return FileResponse(DATASETS / entry['file'], media_type='text/csv', filename=entry['file'])


# ---- Inference ----
def parse_csv(raw: bytes) -> tuple[pd.Series, int]:
    try:
        df = pd.read_csv(io.BytesIO(raw))
    except Exception as e:
        raise HTTPException(400, f'Could not read CSV: {e}')
    try:
        hourly, missing = to_hourly(df)
        validate_for_inference(hourly, lookback=config.get('lookback', 48))
    except DataError as e:
        raise HTTPException(400, str(e))
    return hourly, missing


def score_days(hourly: pd.Series) -> list[dict]:
    """Autoencoder reconstruction error for each complete calendar day, in one batched pass."""
    dates, wins = day_windows(hourly, config['anomaly_window'])
    if not dates:
        return []
    x = torch.from_numpy((wins - config['mean']) / config['std']).float()
    with torch.no_grad():
        errs = ((anomaly_model(x) - x) ** 2).mean(dim=1).numpy()
    thr = config['anomaly_threshold']
    return [{'date': d.isoformat(), 'score': round(float(e), 6), 'is_anomaly_candidate': bool(e > thr)}
            for d, e in zip(dates, errs)]


def infer(hourly: pd.Series, rate_per_kwh: float = DEFAULT_RATE) -> dict:
    fm, cfg = forecast_model, config
    if fm is None:
        raise HTTPException(503, 'Models are not trained. Run backend/ml/train.py first.')
    vals = hourly.to_numpy(dtype=np.float32)
    lb, horizon = cfg['lookback'], cfg['horizon']
    x = torch.from_numpy(features(hourly.index[-lb:], vals[-lb:], cfg['mean'], cfg['std'])).unsqueeze(0)
    started = time.perf_counter()
    with torch.no_grad():
        pred = fm(x).numpy()[0]
    latency = (time.perf_counter() - started) * 1000
    pred = np.maximum(0, pred)
    future = pd.date_range(hourly.index[-1] + pd.Timedelta(hours=1), periods=horizon, freq='h')
    total = float(pred.sum())
    return {
        'forecast': [{'timestamp': t.isoformat(), 'consumption_kwh': round(float(v), 4)} for t, v in zip(future, pred)],
        'history_series': [{'timestamp': t.isoformat(), 'consumption_kwh': round(float(v), 4)}
                           for t, v in zip(hourly.index[-168:], vals[-168:])],
        'anomalies': score_days(hourly),
        'bill_estimate': estimate_bill(total, rate_per_kwh),
        'forecast_total_kwh': round(total, 3),
        'latency_ms': round(latency, 2),
        'model': 'LSTM + Autoencoder',
        'insights': insights.build(hourly, pred, future, rate_per_kwh),
        'uncertainty_note': 'Point forecast; no calibrated prediction interval is currently provided.',
    }


def estimate_bill(units: float, rate: float, fixed: float = 0.0) -> dict:
    # Flat illustrative rate for the forecast horizon; monthly progressive slabs need a full billing-period total.
    energy = units * rate
    return {'units_kwh': round(units, 2), 'rate_per_kwh': rate, 'energy_charge': round(energy, 2), 'fixed_charge': fixed,
            'estimated_total': round(energy + fixed, 2), 'currency': 'INR',
            'disclaimer': 'Illustrative flat-rate estimate for the forecast horizon only. Configure the actual utility '
                          'tariff, billing period, taxes and fixed charges before relying on this figure.'}


@app.post('/api/analyze', dependencies=[Depends(auth.require_user)])
def analyze(file: UploadFile = File(...), rate_per_kwh: float = Form(default=DEFAULT_RATE, gt=0, le=100)):
    # Plain `def`: FastAPI runs it in a worker thread, so CSV parsing and torch inference don't block the event loop.
    if not file.filename or not file.filename.lower().endswith('.csv'):
        raise HTTPException(400, 'Please upload a CSV file.')
    limit = int(MAX_UPLOAD_MB * 1024 * 1024)
    raw = file.file.read(limit + 1)
    if len(raw) > limit:
        raise HTTPException(413, f'Maximum upload size is {MAX_UPLOAD_MB:g} MB.')
    hourly, missing = parse_csv(raw)
    result = infer(hourly, rate_per_kwh)
    summary = {'start': hourly.index.min().isoformat(), 'end': hourly.index.max().isoformat(), 'hours': len(hourly),
               'mean_hourly_kwh': round(float(hourly.mean()), 4), 'peak_hourly_kwh': round(float(hourly.max()), 4),
               'total_kwh': round(float(hourly.sum()), 3), 'missing_after_resample': missing}
    with db() as c:
        uid = c.execute('INSERT INTO uploads(name,rows,summary) VALUES(?,?,?)',
                        (file.filename, len(hourly), json.dumps(summary))).lastrowid
        c.execute('INSERT INTO predictions(upload_id,kind,result) VALUES(?,?,?)', (uid, 'analysis', json.dumps(result)))
    result.update({'upload_id': uid, 'filename': file.filename, 'data_summary': summary})
    return result


class BillRequest(BaseModel):
    units_kwh: float = Field(ge=0, le=1_000_000)
    fixed_charge: float = Field(default=0, ge=0, le=1_000_000)
    rate: float = Field(default=DEFAULT_RATE, gt=0, le=100)


@app.post('/api/bill/estimate')
def bill(req: BillRequest):
    out = estimate_bill(req.units_kwh, req.rate, req.fixed_charge)
    out['units_kwh'] = req.units_kwh
    out['disclaimer'] = ('Illustrative flat-rate estimate. Actual bills may include progressive slabs, taxes, '
                         'subsidies and utility-specific rules.')
    return out


# ---- History ----
@app.get('/api/history', dependencies=[Depends(auth.require_user)])
def history():
    with db() as c:
        rows = c.execute('SELECT id,name,rows,created_at,summary FROM uploads ORDER BY id DESC LIMIT 30').fetchall()
    return [dict(r) for r in rows]


@app.get('/api/history/{uid}/result', dependencies=[Depends(auth.require_user)])
def history_result(uid: int):
    with db() as c:
        u = c.execute('SELECT name,summary FROM uploads WHERE id=?', (uid,)).fetchone()
        p = c.execute("SELECT result FROM predictions WHERE upload_id=? AND kind='analysis' ORDER BY id DESC LIMIT 1",
                      (uid,)).fetchone()
    if not u or not p:
        raise HTTPException(404, 'Not found.')
    r = json.loads(p['result'])
    r.update({'upload_id': uid, 'filename': u['name'], 'data_summary': json.loads(u['summary'] or '{}')})
    return r


@app.delete('/api/history', dependencies=[Depends(admin.require_admin)])
def clear_history():
    """Admin-only: wipes every stored analysis."""
    return admin.wipe()


# ---- Model card ----
def _public_metrics():
    p = ART / 'metrics.json'
    if not p.exists():
        return None
    m = json.loads(p.read_text())
    keys = ['rows', 'forecast_test_mae_kwh', 'forecast_test_rmse_kwh', 'seasonal_naive_mae_kwh', 'persistence_mae_kwh',
            'improvement_vs_seasonal_naive_pct']
    out = {k: m.get(k) for k in keys}
    out['test_windows'] = (m.get('split') or {}).get('test')
    return out


@app.get('/api/model-card')
def model_card():
    return {'forecast_model': '2-layer LSTM', 'anomaly_model': 'Dense autoencoder',
            'lookback_hours': config.get('lookback'), 'forecast_horizon_hours': config.get('horizon'),
            'anomaly_threshold': config.get('anomaly_threshold'), 'training_source': config.get('training_source'),
            'synthetic_fixture': config.get('synthetic_fixture'),
            'limitations': ['Trained on one French household (UCI dataset); it may not generalise to other homes or climates.',
                            'Anomaly candidates are not proof of faults, theft or unsafe conditions.',
                            'Forecasts are point estimates and are not calibrated uncertainty intervals.'],
            'metrics': _public_metrics()}


app.mount('/assets', StaticFiles(directory=FRONT), name='assets')
