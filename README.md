# VoltSense AI — CDS301 Deep Learning Project

A software-only energy analytics prototype for timestamped electricity meter readings. It provides CSV validation, hourly consumption aggregation, a PyTorch LSTM 24-hour forecast, an autoencoder anomaly-candidate screen, indicative tariff estimation, an interactive dashboard and local prediction history.

> **Data status:** The bundled models are trained and evaluated on the real UCI *Individual Household Electric Power Consumption* dataset (dataset 235, CC BY 4.0; one household in Sceaux, France, 2006-2010). Results come from a single home, so accuracy on other homes is not established. See "Real data model (UCI)" below.

## Quick start

```bash
python -m venv .venv
source .venv/bin/activate       # Windows: .venv\\Scripts\\activate
pip install -r requirements.txt
python -m backend.ml.train --epochs 10
uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000. API docs: http://127.0.0.1:8000/docs.

## CSV formats

Preferred schema:

```csv
timestamp,consumption_kwh
2025-01-01 00:00:00,0.21
2025-01-01 01:00:00,0.18
```

UCI-style minute readings are also accepted with `timestamp,Global_active_power`. `Global_active_power` is measured in kW; the API integrates minute samples into hourly kWh by summing kW and dividing by 60. At least 72 hourly observations are required after resampling. Maximum upload size is 10 MB.

## Train on real data

1. Obtain the UCI Individual Household Electric Power Consumption dataset from https://archive.ics.uci.edu/dataset/235/individual+household+electric+power+consumption.
2. Verify the dataset licence, provenance, timestamp coverage and units. Keep the original source file and a record of the download date in your submission.
3. Convert the dataset to a CSV with a `timestamp` column and `Global_active_power` in kW, or provide hourly `consumption_kwh` values.
4. Run:

```bash
python -m backend.ml.train --csv path/to/your_meter_readings.csv --epochs 20
```

This performs chronological 70/15/15 train/validation/test splitting, saves the best LSTM checkpoint, trains an autoencoder on training windows, selects its threshold from validation reconstruction errors and writes metrics/configuration to `backend/artifacts/`.
5. Restart the API so it loads the new checkpoints. Check `/health` and `/api/metrics` to verify `synthetic_fixture` is false (it is false for the bundled models).

## Model design

- **Forecasting:** two-layer LSTM, 48-hour lookback, 24-hour multi-step output, four input channels (standardised usage plus hour sine/cosine and day-of-week). Adam, MSE loss, gradient clipping and early stopping on validation loss.
- **Baseline:** persistence-style comparison is reported alongside test MAE/RMSE. Review baseline definition and improve it to a seasonal-naive comparator for the final report if appropriate.
- **Anomaly candidates:** fully connected autoencoder trained on standardised 24-hour usage windows. A 99th-percentile validation reconstruction-error threshold flags candidate windows. Without labelled anomaly ground truth, precision/recall/F1 are not claimed.
- **Leakage controls:** chronological split; normalization statistics are fitted on the first chronological training segment and then applied unchanged to validation/test and inference.

## API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | Service and model status |
| GET | `/api/metrics` | Training/evaluation metrics |
| GET | `/api/model-card` | Model configuration and limitations |
| GET | `/api/sample` | Download the real UCI demo CSV (Sept-Oct 2010) |
| POST | `/api/analyze` | Upload CSV, run LSTM + autoencoder inference |
| POST | `/api/bill/estimate` | Flat-rate illustrative bill calculation |
| GET | `/api/history` | Recent local analysis history |
| DELETE | `/api/history` | Clear local analysis history |
| GET | `/docs` | Swagger UI |

## Project structure

- `backend/app/main.py` — FastAPI service, CSV validation, inference, SQLite history and bill estimate.
- `backend/ml/models.py` — LSTM and autoencoder architectures.
- `backend/ml/train.py` — preprocessing, chronological split, training and evaluation.
- `backend/artifacts/` — saved checkpoints, configuration and metrics.
- `backend/data/` — real UCI demo sample and local SQLite database.
- `frontend/` — responsive dashboard assets served by FastAPI.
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

## Dashboard features

The dashboard includes a one-click **Run sample demo** action. It loads the bundled real UCI sample CSV into the upload workflow; the user must then select **Analyze readings** to send it through the actual saved-model inference API. The Settings section lets the user change the illustrative flat rate (₹/kWh), and Model Details exposes the training provenance and limitations.

## Academic deliverables

- `docs/VoltSense_AI_Project_Report.pdf` — 12-page project report.
- `docs/VoltSense_AI_Presentation.pptx` — 12-slide presentation.
- `docs/VoltSense_AI_Business_Model_Canvas.pdf` — one-page BMC.
- `docs/architecture.png` and `docs/architecture.mmd` — system architecture.
- `docs/market_research.md` — source-backed market and competitor notes.
- `docs/CDS301_compliance.md` — conservative marking-scheme audit.

Run automated local integration tests with `python -m pytest -q` after installing `requirements-dev.txt`.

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
python -m backend.ml.train --csv uci_minute.csv --epochs 25 --source "UCI Household Electric Power Consumption, CC BY 4.0"
```
A real sample file for the demo button is at `backend/data/real_uci_sample.csv` (Sep-Oct 2010).

## Admin console
Open `/admin`. Set `ADMIN_TOKEN` in the environment (otherwise a random token is printed at startup).
