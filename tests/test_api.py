import io

import numpy as np
import pandas as pd

from conftest import ADMIN

from backend.app import auth


def post_csv(client, data: bytes, name='readings.csv', **form):
    return client.post('/api/analyze', files={'file': (name, data, 'text/csv')}, data=form)


def hourly_csv(hours=96, start='2025-01-01 00:00', drop=()):
    ts = pd.date_range(start, periods=hours, freq='h')
    kwh = 0.4 + 0.2 * np.sin(np.arange(hours) * 2 * np.pi / 24)
    df = pd.DataFrame({'timestamp': ts, 'consumption_kwh': kwh}).drop(index=list(drop))
    return df.to_csv(index=False).encode()


# ---- health / models ----
def test_health_and_models(client):
    r = client.get('/health')
    assert r.status_code == 200
    assert r.json()['models_loaded'] is True
    assert r.json()['synthetic_fixture'] is False


def test_model_card_and_metrics(client):
    card = client.get('/api/model-card').json()
    assert card['lookback_hours'] == 48 and card['forecast_horizon_hours'] == 24
    assert card['metrics']['forecast_test_mae_kwh'] > 0


# ---- analyze ----
def test_sample_upload_runs_real_inference(client, sample_bytes):
    r = post_csv(client, sample_bytes, 'sample.csv')
    assert r.status_code == 200, r.text
    data = r.json()
    assert len(data['forecast']) == 24
    assert len(data['history_series']) == 168
    assert data['model'] == 'LSTM + Autoencoder'
    assert data['upload_id'] > 0
    assert all(f['consumption_kwh'] >= 0 for f in data['forecast'])


def test_anomaly_scores_are_one_per_complete_calendar_day(client):
    # Starts at 17:00 and ends at 13:00: the partial first and last days must not be scored.
    r = post_csv(client, hourly_csv(hours=24 * 5, start='2025-01-01 17:00'))
    assert r.status_code == 200, r.text
    dates = [a['date'] for a in r.json()['anomalies']]
    assert dates == ['2025-01-02', '2025-01-03', '2025-01-04', '2025-01-05']


def test_uci_minute_format_is_integrated_to_kwh(client):
    ts = pd.date_range('2025-01-01', periods=60 * 80, freq='min')
    csv = pd.DataFrame({'timestamp': ts, 'Global_active_power': 1.2}).to_csv(index=False).encode()
    r = post_csv(client, csv)
    assert r.status_code == 200, r.text
    # 1.2 kW for a full hour is 1.2 kWh.
    assert r.json()['data_summary']['mean_hourly_kwh'] == 1.2


def test_invalid_file_rejected(client):
    r = client.post('/api/analyze', files={'file': ('bad.txt', b'hello', 'text/plain')})
    assert r.status_code == 400


def test_too_few_hours_rejected(client):
    r = post_csv(client, hourly_csv(hours=48))
    assert r.status_code == 400
    assert '72 hourly' in r.json()['detail']


def test_missing_columns_rejected(client):
    r = post_csv(client, b'timestamp,foo\n2025-01-01 00:00,1\n')
    assert r.status_code == 400
    assert 'consumption_kwh' in r.json()['detail']


def test_negative_values_rejected(client):
    df =pd.read_csv(io.BytesIO(hourly_csv()))
    df.loc[10, 'consumption_kwh'] = -1
    r = post_csv(client, df.to_csv(index=False).encode())
    assert r.status_code == 400
    assert 'Negative' in r.json()['detail']


def test_gap_in_lookback_rejected(client):
    # A 6-hour hole inside the final 48 hours cannot be interpolated (limit is 3h).
    r = post_csv(client, hourly_csv(hours=120, drop=range(100, 106)))
    assert r.status_code == 400
    assert 'consecutive hours' in r.json()['detail']


def test_short_gap_is_interpolated_and_reported(client):
    r = post_csv(client, hourly_csv(hours=120, drop=range(100, 102)))
    assert r.status_code == 200, r.text
    assert r.json()['data_summary']['missing_after_resample'] == 0
    assert r.json()['data_summary']['hours'] == 120


def test_old_gap_is_dropped_and_counted(client):
    r = post_csv(client, hourly_csv(hours=150, drop=range(10, 20)))
    assert r.status_code == 200, r.text
    assert r.json()['data_summary']['missing_after_resample'] == 7  # 10 missing, 3 interpolated


def test_rate_out_of_range_rejected(client, sample_bytes):
    assert post_csv(client, sample_bytes, rate_per_kwh='0').status_code == 422
    assert post_csv(client, sample_bytes, rate_per_kwh='500').status_code == 422


# ---- bill ----
def test_bill_estimate(client):
    r = client.post('/api/bill/estimate', json={'units_kwh': 100, 'rate': 6, 'fixed_charge': 30})
    assert r.status_code == 200
    assert r.json()['estimated_total'] == 630


def test_bill_rejects_absurd_rate(client):
    assert client.post('/api/bill/estimate', json={'units_kwh': 1, 'rate': 1e9}).status_code == 422


# ---- history ----
def test_history_roundtrip(client, sample_bytes):
    uid = post_csv(client, sample_bytes, 'mine.csv').json()['upload_id']
    rows = client.get('/api/history').json()
    assert rows[0]['id'] == uid and rows[0]['name'] == 'mine.csv'
    assert client.get(f'/api/history/{uid}/result').json()['upload_id'] == uid


def test_clear_history_requires_admin(client, sample_bytes):
    post_csv(client, sample_bytes)
    assert client.delete('/api/history').status_code == 401
    assert len(client.get('/api/history').json()) == 1
    assert client.delete('/api/history', headers=ADMIN).status_code == 200
    assert client.get('/api/history').json() == []


# ---- admin ----
def test_admin_requires_token(client):
    assert client.get('/api/admin/overview').status_code == 401
    assert client.get('/api/admin/overview', headers={'X-Admin-Token': 'wrong'}).status_code == 401
    assert client.get('/api/admin/overview', headers=ADMIN).status_code == 200


def test_admin_settings_validation(client):
    assert client.put('/api/admin/settings', json={'default_rate': 'abc'}, headers=ADMIN).status_code == 422
    assert client.put('/api/admin/settings', json={'default_rate': 0}, headers=ADMIN).status_code == 422
    r = client.put('/api/admin/settings', json={'default_rate': 7.5}, headers=ADMIN)
    assert r.status_code == 200 and r.json()['default_rate'] == '7.5'
    assert client.get('/api/config').json()['default_rate'] == 7.5


def test_admin_search_treats_wildcards_literally(client, sample_bytes):
    post_csv(client, sample_bytes, 'a_b.csv')
    post_csv(client, sample_bytes, 'axb.csv')
    names = [r['name'] for r in client.get('/api/admin/uploads', params={'q': '_'}, headers=ADMIN).json()]
    assert names == ['a_b.csv']


def test_admin_export_and_delete(client, sample_bytes):
    uid = post_csv(client, sample_bytes).json()['upload_id']
    r = client.get(f'/api/admin/uploads/{uid}/forecast.csv', headers=ADMIN)
    assert r.status_code == 200 and r.text.count('\n') == 25
    assert client.delete(f'/api/admin/uploads/{uid}', headers=ADMIN).status_code == 200
    assert client.delete(f'/api/admin/uploads/{uid}', headers=ADMIN).status_code == 404


# ---- Demo sign-in ----
def test_pro_api_requires_sign_in(anon, sample_bytes):
    assert anon.post('/api/analyze', files={'file': ('a.csv', sample_bytes, 'text/csv')}).status_code == 401
    assert anon.get('/api/history').status_code == 401
    assert anon.get('/api/history/1/result').status_code == 401


def test_pro_pages_redirect_visitors_to_login(anon):
    for path in ('/app', '/demo'):
        r = anon.get(path, follow_redirects=False)
        assert r.status_code == 303 and r.headers['location'] == f'/login?next={path}'
    assert anon.get('/').status_code == 200
    assert anon.get('/login').status_code == 200


def test_login_rejects_wrong_password(anon):
    r = anon.post('/api/auth/login', json={'email': auth.DEMO_EMAIL, 'password': 'nope'})
    assert r.status_code == 401
    assert anon.get('/api/auth/me').status_code == 401


def test_login_me_logout(anon):
    r = anon.post('/api/auth/login', json={'email': auth.DEMO_EMAIL.upper(), 'password': auth.DEMO_PASSWORD})
    assert r.status_code == 200 and r.json()['plan'] == 'pro'
    assert anon.get('/api/auth/me').json()['email'] == auth.DEMO_EMAIL
    assert anon.get('/app', follow_redirects=False).status_code == 200
    assert anon.get('/login', follow_redirects=False).status_code == 303
    anon.post('/api/auth/logout')
    assert anon.get('/api/auth/me').status_code == 401


def test_tampered_session_is_rejected():
    token = auth.make_token(auth.DEMO_EMAIL)
    assert auth.read_token(token) == auth.DEMO_PROFILE
    body, sig = token.rsplit('.', 1)
    assert auth.read_token(body + '.' + sig[::-1]) is None
    assert auth.read_token('garbage') is None


# ---- Demo datasets ----
def test_every_demo_dataset_runs_through_the_models(client):
    sets = client.get('/api/datasets').json()
    assert len(sets) >= 3
    for d in sets:
        csv = client.get(f"/api/datasets/{d['id']}.csv")
        assert csv.status_code == 200
        r = client.post('/api/analyze', files={'file': (d['file'], csv.content, 'text/csv')})
        assert r.status_code == 200, (d['id'], r.text)
        assert len(r.json()['forecast']) == 24


def test_unknown_dataset_404(anon):
    assert anon.get('/api/datasets/nope.csv').status_code == 404


def test_backup_designs_are_served(anon):
    for v, css in (('v1', 'circuit.css'), ('v2', 'ui.css')):
        assert anon.get(f'/{v}').status_code == 200
        assert anon.get(f'/{v}/login').status_code == 200
        for page in ('app', 'demo'):
            r = anon.get(f'/{v}/{page}', follow_redirects=False)
            assert r.status_code == 303 and r.headers['location'] == f'/{v}/login?next=/{v}/{page}'
        assert anon.get(f'/assets/{v}/{css}').status_code == 200


def test_beat_the_ai_rounds_line_up_with_the_hidden_day(client):
    """The /demo game hides a whole calendar day (one day earlier per round, up to 6 rounds) and
    asks the model to forecast it. Every round must run and forecast exactly the hidden hours."""
    for d in client.get('/api/datasets').json():
        if not d['format'].startswith('hourly'):
            continue
        df = pd.read_csv(io.BytesIO(client.get(f"/api/datasets/{d['id']}.csv").content))
        ts = pd.to_datetime(df['timestamp'])
        starts = [i for i in range(len(df)) if ts[i].hour == 0 and i + 24 <= len(df)]
        for rnd in range(1, 7):
            at = starts[-rnd]
            known, hidden = df.iloc[:at], df.iloc[at:at + 24]
            r = client.post('/api/analyze', files={'file': ('g.csv', known.to_csv(index=False).encode(), 'text/csv')})
            assert r.status_code == 200, (d['id'], rnd, r.text)
            got = [p['timestamp'] for p in r.json()['forecast']]
            assert got == [t.isoformat() for t in pd.to_datetime(hidden['timestamp'])], (d['id'], rnd)
