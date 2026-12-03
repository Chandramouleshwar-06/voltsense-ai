# VoltSense AI — CDS301 Deep Learning Project

A software-only energy analytics prototype for timestamped electricity meter readings. It provides CSV validation, hourly consumption aggregation, a PyTorch LSTM 24-hour forecast, an autoencoder anomaly-candidate screen, indicative tariff estimation, an interactive dashboard and local prediction history.

> **Data status:** The bundled models are trained and evaluated on the real UCI *Individual Household Electric Power Consumption* dataset (dataset 235, CC BY 4.0; one household in Sceaux, France, 2006-2010). Results come from a single home, so accuracy on other homes is not established. See "Real data model (UCI)" below.

## Quick start

```bash
python -m venv .venv
source .venv/bin/activate       # Windows: .venv\\Scripts\\activate
pip install torch --index-url https://download.pytorch.org/whl/cpu   # optional: smaller CPU-only build
pip install -r requirements.txt
uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000. API docs: http://127.0.0.1:8000/docs.

The trained UCI models ship in `backend/artifacts/`, so no training step is needed. Do **not** run `train` without `--csv` to "set up" the project: that trains on synthetic data. The script now refuses to overwrite real-data artifacts, but older copies of this README suggested it.

## Configuration

Settings are read from environment variables (see `.env.example`; the app does not load `.env` by itself, so export the values first):

| Variable | Default | Purpose |
|---|---|---|
| `APP_ENV` | `development` | Anything other than `development` closes CORS and requires `ADMIN_TOKEN`. |
| `ADMIN_TOKEN` | random, printed at start | Token for `/admin` and admin-only endpoints. At least 16 characters outside development. |
| `DATABASE_URL` | `sqlite:///backend/data/voltsense.db` | SQLite file for history and settings. |
| `MAX_UPLOAD_MB` | `10` | Upload size limit. |
| `CORS_ORIGINS` | `*` in development, none otherwise | Comma-separated origins allowed to call the API cross-site. |
| `DEMO_EMAIL` / `DEMO_PASSWORD` | `pro@voltsense.ai` / `voltsense-demo` | The demo Pro account used by `/login`. |
| `DEMO_HINT` | `1` | Set to `0` to stop the login page showing the demo credentials. |
| `SESSION_SECRET` | random per start | Signs session cookies. Set it to keep users signed in across restarts. |

### Demo from other devices

Run the server on your network so phones and other laptops on the same Wi-Fi can open it:

```bash
python scripts/serve_lan.py          # prints the link, e.g. http://192.168.1.20:8000/
```

On Windows, allow Python through the firewall for private networks when asked. Campus and other "public" Wi-Fi usually blocks this, so use a tunnel instead.

**A link that works from any device or network** (while your computer runs the server), using Cloudflare's free quick tunnel:

```bash
# 1. once: winget install Cloudflare.cloudflared      (macOS: brew install cloudflared)
# 2. start the app in production mode (closed CORS, your own admin token in a git-ignored .env)
set -a; . ./.env; set +a
uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
# 3. in a second terminal: prints https://<random-words>.trycloudflare.com
cloudflared tunnel --url http://127.0.0.1:8000
```

Anyone with the link can open the site and sign in with the demo account. The link changes every time the tunnel restarts. For a permanent link, deploy the Docker image (below) to a host such as Hugging Face Spaces, Render or Railway.

### Docker

```bash
docker build -t voltsense .
docker run -p 8000:8000 -e ADMIN_TOKEN="$(python -c 'import secrets;print(secrets.token_urlsafe(24))')" voltsense
```

The image uses CPU-only torch, runs as a non-root user and has a `/health` healthcheck. History lives in the container; mount a volume on `/app/backend/data` to keep it.

## CSV formats

Preferred schema:

```csv
timestamp,consumption_kwh
2025-01-01 00:00:00,0.21
2025-01-01 01:00:00,0.18
```

UCI-style minute readings are also accepted with `timestamp,Global_active_power`. `Global_active_power` is measured in kW; the API integrates minute samples into hourly kWh by summing kW and dividing by 60. At least 72 hourly observations are required after resampling. Up to 3 hours of each gap are interpolated; longer gaps are left as holes and reported as `missing_after_resample`. The final 48 hours (the forecast input) must be consecutive. Maximum upload size is 10 MB (`MAX_UPLOAD_MB`).

## Train on real data

1. Obtain the UCI Individual Household Electric Power Consumption dataset from https://archive.ics.uci.edu/dataset/235/individual+household+electric+power+consumption.
2. Verify the dataset licence, provenance, timestamp coverage and units. Keep the original source file and a record of the download date in your submission.
3. Convert the dataset to a CSV with a `timestamp` column and `Global_active_power` in kW, or provide hourly `consumption_kwh` values.
4. Run:

```bash
python -m backend.ml.train --csv path/to/your_meter_readings.csv --epochs 20 --force
```

`--force` is required to replace existing artifacts; use `--out-dir some/folder` to train elsewhere without touching the shipped models.

This performs chronological 70/15/15 train/validation/test splitting, saves the best LSTM checkpoint, trains an autoencoder on training windows, selects its threshold from validation reconstruction errors and writes metrics/configuration to `backend/artifacts/`.
5. Restart the API so it loads the new checkpoints. Check `/health` and `/api/metrics` to verify `synthetic_fixture` is false (it is false for the bundled models).

## Model design

- **Forecasting:** two-layer LSTM, 48-hour lookback, 24-hour multi-step output, four input channels (standardised usage plus hour sine/cosine and day-of-week). Adam, MSE loss, gradient clipping and early stopping on validation loss.
- **Baselines:** last-value persistence, daily seasonal-naive (same hour yesterday) and, from the next retrain, weekly seasonal-naive (same hour last week) are reported alongside test MAE/RMSE.
- **Anomaly candidates:** fully connected autoencoder trained on standardised 24-hour usage windows. A 99th-percentile validation reconstruction-error threshold flags candidate windows. The API scores each complete calendar day (midnight to midnight) in one batched pass. Without labelled anomaly ground truth, precision/recall/F1 are not claimed; the next retrain also reports the share of test days flagged.
- **Leakage controls:** chronological split; normalization statistics are fitted on the first chronological training segment and then applied unchanged to validation/test and inference.

## API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | Service and model status |
| GET | `/api/metrics` | Training/evaluation metrics |
| GET | `/api/model-card` | Model configuration and limitations |
| GET | `/api/sample` | Download the real UCI demo CSV (Sept-Oct 2010) |
| POST | `/api/auth/login` · `/logout` · GET `/api/auth/me` | Demo sign-in (signed session cookie) |
| GET | `/api/datasets` · `/api/datasets/{id}.csv` | Real held-out demo datasets and their CSVs |
| POST | `/api/analyze` | Upload CSV, run LSTM + autoencoder inference (signed in) |
| POST | `/api/bill/estimate` | Flat-rate illustrative bill calculation |
| GET | `/api/history` | Recent local analysis history (signed in) |
| GET | `/api/history/{id}/result` | Stored result of one analysis (signed in) |
| DELETE | `/api/history` | Clear all history (admin token required) |
| — | `/api/admin/*` | Admin console API (`X-Admin-Token` header) |
| GET | `/docs` | Swagger UI |

## Project structure

- `backend/app/main.py` — FastAPI service, CSV validation, inference, SQLite history and bill estimate.
- `backend/ml/models.py` — LSTM and autoencoder architectures.
- `backend/ml/preprocess.py` — CSV-to-hourly resampling and model features, shared by training and the API.
- `backend/ml/train.py` — chronological split, training and evaluation.
- `backend/artifacts/` — saved checkpoints, configuration and metrics.
- `backend/app/auth.py` — demo sign-in: one Pro account, HMAC-signed session cookies.
- `backend/data/` — real UCI demo sample, `datasets/` (held-out demo CSVs + `manifest.json`) and the local SQLite database.
- `frontend/` — the site served by FastAPI, in the "blueprint" design (navy, cyan, amber): `index.html` + `landing.js` (landing), `login.html`, `workspace.html` + `workspace.js` (`/app`), `bench.html` + `bench.js` (`/demo`, the Beat-the-AI game), shared `core.js` + `blueprint.css`. `frontend/v1/` and `frontend/v2/` are the backup designs. The admin console keeps `admin.html`, `style.css`, `admin.css`.
- `docs/` — academic and deployment notes.

## Limitations and safeguards

- The bundled model is trained on real data from one French household; test on your own data before relying on it.
- A single household model may not generalise to other households/buildings.
- An anomaly is not proof of appliance failure, theft or unsafe conditions.
- Forecasts are point estimates; uncertainty intervals are not calibrated.
- The default tariff is illustrative, not an official Tamil Nadu or other utility tariff. Configure local slabs, fixed charges, taxes and billing rules.
- SQLite and open CORS are suitable only for local demonstration. A public deployment needs authentication, restricted CORS, secure secrets, rate limits, file scanning, retention controls and managed PostgreSQL.
- Uploaded energy data may reveal occupancy routines. Minimise retention and restrict access in a production deployment.

## Deployment status

This repository is locally runnable. No cloud credentials or hosting account were available during creation, so no public deployment is claimed. Deploy the FastAPI service to a Python-capable host with persistent model artefacts; serve the frontend from the same API or deploy it separately with the API base URL configured.

## Site and demo flow

| Page | Who | What |
|---|---|---|
| `/` | everyone | Marketing site: animated circuit board, signal path, benchmark, plans, datasheet. |
| `/login` | everyone | Demo sign-in. The page shows the demo account so a presenter can click **Use demo**. |
| `/app` | Pro | Workspace: tomorrow's forecast, busiest hour, cost, usage chart, unusual days, history. |
| `/demo` | Pro | Pop-out demo window. **Beat the AI**: pick a real held-out month, one whole day is hidden, you guess its total kWh, the LSTM forecasts it from the hours before, then the real day is revealed and scored. `/demo?mode=upload` analyses your own CSV instead. Every run is pushed to the open workspace. |
| `/v1` · `/v2` | everyone | Earlier designs kept as backups: v1 is the original black-and-copper "living circuit", v2 the simplified version. Each has its own `/login`, `/app` and `/demo` under its prefix. Files in `frontend/v1/` and `frontend/v2/`. |

Visitors who open `/app` or `/demo` are redirected to `/login`. **This is a demonstration login, not an account system:** one configurable account, no sign-up, no per-user data separation and no payments ("₹499/month" on the plans section is demonstration pricing). Replace it with real authentication and billing before charging anyone.

### Demo datasets

`backend/data/datasets/` holds four real CSVs cut from the UCI household data, all inside the model's chronological test period (which starts 16 Apr 2010), so the model never trained on them:

| File | Period | Notes |
|---|---|---|
| `summer-2010-hourly.csv` | 1 Jun – 6 Jul 2010 | Clean evening-peak pattern; no day flagged. |
| `holiday-2010-hourly.csv` | 20 Jul – 31 Aug 2010 | August break: low but regular usage; no day flagged. |
| `autumn-2010-hourly.csv` | 16 Oct – 26 Nov 2010 | Heating load rises; one day (4 Nov) flagged as unusual. |
| `raw-meter-nov-2010-minute.csv` | 5 – 26 Nov 2010 | Raw minute-level kW readings, to show the resampling path. |

They can be run from the workspace library or the bench, or uploaded like any other CSV.

## Academic deliverables

- `docs/VoltSense_AI_Project_Report.pdf` — 12-page project report.
- `docs/VoltSense_AI_Presentation.pptx` — 12-slide presentation.
- `docs/VoltSense_AI_Business_Model_Canvas.pdf` — one-page BMC.
- `docs/architecture.png` and `docs/architecture.mmd` — system architecture.
- `docs/market_research.md` — source-backed market and competitor notes.
- `docs/CDS301_compliance.md` — conservative marking-scheme audit.

Run automated local integration tests with `python -m pytest -q` after installing `requirements-dev.txt`. Tests use a temporary database, so they don't touch your local history.

## Real data model (UCI)
The bundled checkpoints in `backend/artifacts/` are trained on the UCI *Individual Household Electric Power Consumption* dataset
(one household in Sceaux, France, Dec 2006 - Nov 2010, CC BY 4.0): https://archive.ics.uci.edu/dataset/235

Result on a chronological held-out test set (5,118 windows, 24h horizon):

| Model | MAE (kWh/hour) |
|---|---|
| **LSTM (ours)** | **0.422** |
| Same-as-yesterday baseline | 0.512 |
| Last-value baseline | 0.683 |

That is about 17.6% lower error than the same-as-yesterday baseline. Limits: a single household, point forecasts only (no intervals), and results may not transfer to other homes.

### Retraining
```bash
python scripts/prepare_uci.py household_power_consumption.txt --output uci_minute.csv
python -m backend.ml.train --csv uci_minute.csv --epochs 25 --force --source "UCI Household Electric Power Consumption, CC BY 4.0"
```
A real sample file for the demo button is at `backend/data/real_uci_sample.csv` (Sep-Oct 2010).

## Admin console
Open `/admin`. Set `ADMIN_TOKEN` in the environment (otherwise a random token is printed at startup).
