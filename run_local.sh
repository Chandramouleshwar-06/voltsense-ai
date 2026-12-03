#!/usr/bin/env bash
set -euo pipefail
# Real UCI-trained artifacts ship in backend/artifacts. To retrain: see README ("Retraining on real data").
if [ ! -f backend/artifacts/forecast_lstm.pt ]; then
  echo "No trained model found. Download the UCI dataset (see README), then run:"
  echo "  python scripts/prepare_uci.py household_power_consumption.txt --output uci_minute.csv"
  echo "  python -m backend.ml.train --csv uci_minute.csv --epochs 25"
  exit 1
fi
exec uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
