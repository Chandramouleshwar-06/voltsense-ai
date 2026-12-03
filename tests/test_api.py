from pathlib import Path
from fastapi.testclient import TestClient
from backend.app.main import app

SAMPLE=Path('backend/data/real_uci_sample.csv')

def test_health_and_models():
    with TestClient(app) as c:
        r=c.get('/health'); assert r.status_code==200
        assert r.json()['models_loaded'] is True

def test_sample_upload_runs_real_inference():
    with TestClient(app) as c, SAMPLE.open('rb') as f:
        r=c.post('/api/analyze',files={'file':('sample.csv',f,'text/csv')})
        assert r.status_code==200, r.text
        data=r.json(); assert len(data['forecast'])==24
        assert len(data['history_series'])==168
        assert data['model']=='LSTM + Autoencoder'
        assert data['upload_id']>0

def test_invalid_file_rejected():
    with TestClient(app) as c:
        r=c.post('/api/analyze',files={'file':('bad.txt',b'hello','text/plain')})
        assert r.status_code==400

def test_bill_estimate():
    with TestClient(app) as c:
        r=c.post('/api/bill/estimate',json={'units_kwh':100,'rate':6,'fixed_charge':30})
        assert r.status_code==200
        assert r.json()['estimated_total']==630
