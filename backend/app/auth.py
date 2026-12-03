"""Demo sign-in for VoltSense AI.

This is a *demonstration* login: one configurable demo account on the Pro plan, so the site can show
the difference between a visitor (marketing site only) and a paying user (the analysis workspace).
It is not a user-account system: there is no sign-up, no password storage and no per-user data
separation. Replace it with real authentication before taking payments.

Sessions are HMAC-signed cookies (HttpOnly, SameSite=Lax), so no session table is needed.
"""
import base64
import hashlib
import hmac
import json
import os
import secrets
import time

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

router = APIRouter(prefix='/api/auth', tags=['auth'])

COOKIE = 'vs_session'
SESSION_HOURS = 12
DEMO_EMAIL = os.environ.get('DEMO_EMAIL', 'pro@voltsense.ai').strip().lower()
DEMO_PASSWORD = os.environ.get('DEMO_PASSWORD', 'voltsense-demo')
DEMO_PROFILE = {'email': DEMO_EMAIL, 'name': 'Demo Pro', 'plan': 'pro', 'org': 'VoltSense demo workspace'}
# A random secret means sessions end when the server restarts; set SESSION_SECRET to keep them.
SECRET = (os.environ.get('SESSION_SECRET') or secrets.token_urlsafe(32)).encode()


def _sign(payload: bytes) -> str:
    return base64.urlsafe_b64encode(hmac.new(SECRET, payload, hashlib.sha256).digest()).decode().rstrip('=')


def make_token(email: str) -> str:
    body = base64.urlsafe_b64encode(json.dumps({'e': email, 'x': int(time.time()) + SESSION_HOURS * 3600}).encode()).decode().rstrip('=')
    return f'{body}.{_sign(body.encode())}'


def read_token(token: str | None) -> dict | None:
    """Return the profile for a valid, unexpired session token, else None."""
    if not token or '.' not in token:
        return None
    body, sig = token.rsplit('.', 1)
    if not hmac.compare_digest(sig, _sign(body.encode())):
        return None
    try:
        data = json.loads(base64.urlsafe_b64decode(body + '=' * (-len(body) % 4)))
    except (ValueError, json.JSONDecodeError):
        return None
    if data.get('x', 0) < time.time() or data.get('e') != DEMO_EMAIL:
        return None
    return DEMO_PROFILE


def current_user(request: Request) -> dict | None:
    return read_token(request.cookies.get(COOKIE))


def require_user(request: Request) -> dict:
    """Dependency for Pro-only API routes."""
    user = current_user(request)
    if not user:
        raise HTTPException(401, 'Sign in to use the VoltSense workspace.')
    return user


class LoginBody(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=1, max_length=200)


@router.post('/login')
def login(body: LoginBody, request: Request, response: Response):
    ok_email = hmac.compare_digest(body.email.strip().lower().encode(), DEMO_EMAIL.encode())
    ok_pass = hmac.compare_digest(body.password.encode(), DEMO_PASSWORD.encode())
    if not (ok_email and ok_pass):
        raise HTTPException(401, 'That email and password do not match the demo account.')
    response.set_cookie(COOKIE, make_token(DEMO_EMAIL), max_age=SESSION_HOURS * 3600, httponly=True,
                        samesite='lax', secure=request.url.scheme == 'https', path='/')
    return DEMO_PROFILE


@router.post('/logout')
def logout(response: Response):
    response.delete_cookie(COOKIE, path='/')
    return {'ok': True}


@router.get('/me')
def me(request: Request):
    user = current_user(request)
    if not user:
        raise HTTPException(401, 'Not signed in.')
    return user


@router.get('/demo-account')
def demo_account():
    """The login page shows these so a presenter can sign in. Disable by setting DEMO_HINT=0."""
    if os.environ.get('DEMO_HINT', '1') == '0':
        raise HTTPException(404, 'Not available.')
    return {'email': DEMO_EMAIL, 'password': DEMO_PASSWORD}
