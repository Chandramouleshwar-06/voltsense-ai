import os
from pathlib import Path

import pytest

# Must be set before backend.app is imported: the admin token and app env are read at import time.
os.environ['ADMIN_TOKEN'] = 'test-admin-token-1234567890'
os.environ['APP_ENV'] = 'development'

from fastapi.testclient import TestClient  # noqa: E402

from backend.app import auth, main  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SAMPLE = ROOT / 'backend' / 'data' / 'real_uci_sample.csv'
ADMIN = {'X-Admin-Token': os.environ['ADMIN_TOKEN']}


@pytest.fixture
def anon(tmp_path, monkeypatch):
    """Signed-out visitor, backed by a throwaway SQLite file so the real backend/data/voltsense.db is never touched."""
    monkeypatch.setattr(main, 'DB', tmp_path / 'test.db')
    with TestClient(main.app) as c:
        yield c


@pytest.fixture
def client(anon):
    """Visitor signed in to the demo Pro account."""
    r = anon.post('/api/auth/login', json={'email': auth.DEMO_EMAIL, 'password': auth.DEMO_PASSWORD})
    assert r.status_code == 200
    return anon


@pytest.fixture
def sample_bytes():
    return SAMPLE.read_bytes()
