"""Admin API for VoltSense AI. All routes require the X-Admin-Token header.
Set ADMIN_TOKEN in the environment; if unset, a random token is generated and printed at startup."""
import os, secrets, json, time, io, csv
from pathlib import Path
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field
from fastapi.responses import StreamingResponse

router = APIRouter(prefix='/api/admin', tags=['admin'])
STARTED = time.time()
ADMIN_TOKEN = os.environ.get('ADMIN_TOKEN') or secrets.token_urlsafe(18)
GENERATED = not os.environ.get('ADMIN_TOKEN')
PLACEHOLDER_TOKEN = 'change-me-to-a-long-random-string'  # value shipped in .env.example

def check_token_config(app_env: str):
    """Outside development, refuse to start with a missing, placeholder or short admin token."""
    weak = GENERATED or ADMIN_TOKEN == PLACEHOLDER_TOKEN or len(ADMIN_TOKEN) < 16
    if weak and app_env != 'development':
        raise RuntimeError('Set ADMIN_TOKEN to a random string of at least 16 characters when APP_ENV is not development.')
    if ADMIN_TOKEN == PLACEHOLDER_TOKEN:
        print('[VoltSense] WARNING: ADMIN_TOKEN is still the .env.example placeholder. Change it.')

def require_admin(x_admin_token: str = Header(default='')):
    if not secrets.compare_digest(x_admin_token.encode(), ADMIN_TOKEN.encode()):
        raise HTTPException(401, 'Invalid admin token.')

def _m():  # lazy import to avoid circular import with main
    from backend.app import main
    return main

def ensure_settings():
    m = _m()
    with m.db() as c:
        c.execute('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)')
        c.execute("INSERT OR IGNORE INTO settings(key,value) VALUES('default_rate','6.0')")

def get_settings():
    m = _m()
    with m.db() as c:
        return {r['key']: r['value'] for r in c.execute('SELECT key,value FROM settings')}

@router.post('/login')
def login(x_admin_token: str = Header(default='')):
    require_admin(x_admin_token); return {'ok': True}

@router.get('/overview', dependencies=[Depends(require_admin)])
def overview():
    m = _m()
    with m.db() as c:
        n_up = c.execute('SELECT COUNT(*) FROM uploads').fetchone()[0]
        n_pr = c.execute('SELECT COUNT(*) FROM predictions').fetchone()[0]
        rows = c.execute('SELECT COALESCE(SUM(rows),0) FROM uploads').fetchone()[0]
        per_day = c.execute("SELECT date(created_at) d, COUNT(*) n FROM uploads GROUP BY d ORDER BY d DESC LIMIT 14").fetchall()
        recent = c.execute('SELECT id,name,rows,created_at FROM uploads ORDER BY id DESC LIMIT 6').fetchall()
    dbsize = m.DB.stat().st_size if m.DB.exists() else 0
    return {'uploads': n_up, 'predictions': n_pr, 'total_rows': rows, 'db_bytes': dbsize,
            'models_loaded': m.forecast_model is not None and m.anomaly_model is not None,
            'synthetic_fixture': m.config.get('synthetic_fixture'), 'uptime_s': int(time.time() - STARTED),
            'per_day': [dict(r) for r in reversed(per_day)], 'recent': [dict(r) for r in recent]}

@router.get('/uploads', dependencies=[Depends(require_admin)])
def uploads(q: str = '', limit: int = Query(default=100, ge=1, le=500)):
    m = _m()
    # Escape LIKE wildcards so a search for "_" or "%" matches literally.
    pattern = '%' + q.replace('!', '!!').replace('%', '!%').replace('_', '!_') + '%'
    with m.db() as c:
        rows = c.execute("SELECT id,name,rows,created_at,summary FROM uploads WHERE name LIKE ? ESCAPE '!' ORDER BY id DESC LIMIT ?", (pattern, limit)).fetchall()
    out = []
    for r in rows:
        d = dict(r); d['summary'] = json.loads(d['summary'] or '{}'); out.append(d)
    return out

@router.get('/uploads/{uid}', dependencies=[Depends(require_admin)])
def upload_detail(uid: int):
    m = _m()
    with m.db() as c:
        u = c.execute('SELECT * FROM uploads WHERE id=?', (uid,)).fetchone()
        p = c.execute("SELECT result FROM predictions WHERE upload_id=? AND kind='analysis' ORDER BY id DESC LIMIT 1", (uid,)).fetchone()
    if not u: raise HTTPException(404, 'Upload not found.')
    return {'id': u['id'], 'name': u['name'], 'rows': u['rows'], 'created_at': u['created_at'],
            'summary': json.loads(u['summary'] or '{}'), 'result': json.loads(p['result']) if p else None}

@router.delete('/uploads/{uid}', dependencies=[Depends(require_admin)])
def delete_upload(uid: int):
    m = _m()
    with m.db() as c:
        c.execute('DELETE FROM predictions WHERE upload_id=?', (uid,))
        n = c.execute('DELETE FROM uploads WHERE id=?', (uid,)).rowcount
    if not n: raise HTTPException(404, 'Upload not found.')
    return {'deleted': uid}

@router.get('/uploads/{uid}/forecast.csv', dependencies=[Depends(require_admin)])
def export_forecast(uid: int):
    d = upload_detail(uid)
    if not d['result']: raise HTTPException(404, 'No forecast stored.')
    buf = io.StringIO(); w = csv.writer(buf); w.writerow(['timestamp', 'forecast_kwh'])
    for r in d['result']['forecast']: w.writerow([r['timestamp'], r['consumption_kwh']])
    buf.seek(0)
    return StreamingResponse(iter([buf.getvalue()]), media_type='text/csv', headers={'Content-Disposition': f'attachment; filename=forecast_{uid}.csv'})

@router.get('/export/uploads.csv', dependencies=[Depends(require_admin)])
def export_all():
    rows = uploads(q='', limit=500)
    buf = io.StringIO(); w = csv.writer(buf); w.writerow(['id', 'name', 'rows', 'created_at', 'total_kwh', 'peak_kwh', 'mean_kwh'])
    for r in rows:
        s = r['summary']; w.writerow([r['id'], r['name'], r['rows'], r['created_at'], s.get('total_kwh'), s.get('peak_hourly_kwh'), s.get('mean_hourly_kwh')])
    buf.seek(0)
    return StreamingResponse(iter([buf.getvalue()]), media_type='text/csv', headers={'Content-Disposition': 'attachment; filename=uploads.csv'})

@router.get('/models', dependencies=[Depends(require_admin)])
def models():
    m = _m(); files = []
    for p in sorted(m.ART.glob('*')):
        s = p.stat(); files.append({'name': p.name, 'bytes': s.st_size, 'modified': time.strftime('%Y-%m-%d %H:%M', time.localtime(s.st_mtime))})
    mp = m.ART / 'metrics.json'
    return {'loaded': m.forecast_model is not None, 'config': {k: v for k, v in m.config.items() if k not in ('mean', 'std')},
            'metrics': json.loads(mp.read_text()) if mp.exists() else None, 'files': files}

@router.post('/models/reload', dependencies=[Depends(require_admin)])
def reload_models():
    m = _m()
    try: m.load_models()
    except Exception as e: raise HTTPException(500, f'Reload failed: {e}')
    return {'reloaded': True, 'loaded': m.forecast_model is not None}

@router.get('/settings', dependencies=[Depends(require_admin)])
def settings(): return get_settings()

class SettingsIn(BaseModel):
    default_rate: float = Field(gt=0, le=100, description='Default flat rate in INR per kWh')

@router.put('/settings', dependencies=[Depends(require_admin)])
def put_settings(body: SettingsIn):
    m = _m()
    with m.db() as c: c.execute("INSERT INTO settings(key,value) VALUES('default_rate',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (str(body.default_rate),))
    return get_settings()

@router.delete('/data', dependencies=[Depends(require_admin)])
def wipe():
    m = _m()
    with m.db() as c: c.execute('DELETE FROM predictions'); c.execute('DELETE FROM uploads')
    return {'cleared': True}
