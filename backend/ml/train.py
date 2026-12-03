"""Train VoltSense models.

    python -m backend.ml.train --csv uci_minute.csv --epochs 25 --source "UCI ..."   # real data
    python -m backend.ml.train --out-dir /tmp/smoke --epochs 2                      # synthetic smoke test

Without --csv a clearly labelled synthetic fixture is used. Artifacts trained on real data are
never overwritten by a synthetic run, and any existing artifacts require --force to replace.
Expected CSV: timestamp,consumption_kwh (or UCI Global_active_power in kW at minute resolution).
"""
import argparse
import json
import random
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from torch import nn
from torch.utils.data import DataLoader, TensorDataset

from backend.ml.models import ConsumptionLSTM, UsageAutoencoder
from backend.ml.preprocess import DataError, day_windows, features, to_hourly

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_ART = ROOT / 'artifacts'
SEED = 42
LOOKBACK, HORIZON, HIDDEN, INPUT_SIZE, AE_WINDOW = 48, 24, 48, 4, 24


def seed_all(seed=SEED):
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)


def make_synthetic(days=240) -> pd.Series:
    """Clearly labelled synthetic hourly series for smoke-testing the full pipeline."""
    n = days * 24
    t = np.arange(n)
    hour = t % 24
    dow = (t // 24) % 7
    daily = 0.18 + 0.10 * np.sin((hour - 7) * 2 * np.pi / 24) + 0.08 * np.exp(-((hour - 19) / 3.2) ** 2)
    weekly = np.where(dow < 5, 0.0, 0.025)
    seasonal = 0.00008 * t
    noise = np.random.default_rng(SEED).normal(0, 0.025, n)
    kwh = np.maximum(0.035, daily + weekly + seasonal + noise)
    return pd.Series(kwh, index=pd.date_range('2025-01-01', periods=n, freq='h'), name='consumption_kwh')


def load_series(csv_path) -> pd.Series:
    try:
        hourly, _ = to_hourly(pd.read_csv(csv_path, low_memory=False))
    except DataError as e:
        raise SystemExit(f'Training data error: {e}')
    if len(hourly) < 24 * 8:
        raise SystemExit('At least 8 days of hourly readings are required after resampling.')
    return hourly


def windows(hourly: pd.Series, f: np.ndarray, vals: np.ndarray, lookback=LOOKBACK, horizon=HORIZON):
    """Sliding forecast windows. Windows that span a gap in the hourly index are skipped,
    so every input/target pair is made of consecutive hours."""
    span = pd.Timedelta(hours=lookback + horizon - 1)
    idx = hourly.index
    xs, ys, starts = [], [], []
    for i in range(lookback, len(vals) - horizon + 1):
        if idx[i + horizon - 1] - idx[i - lookback] != span:
            continue
        xs.append(f[i - lookback:i])
        ys.append(vals[i:i + horizon])
        starts.append(i)
    return np.asarray(xs, dtype='float32'), np.asarray(ys, dtype='float32'), np.asarray(starts)


def mae_rmse(pred, y):
    return float(np.mean(np.abs(pred - y))), float(np.sqrt(np.mean((pred - y) ** 2)))


def check_overwrite(out: Path, synthetic: bool, force: bool):
    cfg_path = out / 'config.json'
    if not cfg_path.exists():
        return
    existing = json.loads(cfg_path.read_text())
    if synthetic and existing.get('synthetic_fixture') is False:
        raise SystemExit(f'{out} holds models trained on real data; a synthetic run will not overwrite them. '
                         'Use --out-dir to write somewhere else.')
    if not force:
        raise SystemExit(f'{out} already holds trained models. Pass --force to replace them, or use --out-dir.')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--csv', help='Real meter readings. Omit to train on a synthetic fixture.')
    ap.add_argument('--epochs', type=int, default=10)
    ap.add_argument('--synthetic-days', type=int, default=240)
    ap.add_argument('--source', default='user-supplied real dataset; provenance must be documented by project team')
    ap.add_argument('--out-dir', type=Path, default=DEFAULT_ART, help='Where to write checkpoints and metrics.')
    ap.add_argument('--force', action='store_true', help='Replace existing artifacts in --out-dir.')
    args = ap.parse_args()

    synthetic = not args.csv
    out = args.out_dir.resolve()
    check_overwrite(out, synthetic, args.force)
    seed_all()
    out.mkdir(parents=True, exist_ok=True)

    if synthetic:
        hourly = make_synthetic(args.synthetic_days)
        source = 'SYNTHETIC DEVELOPMENT FIXTURE - not real-world evidence'
        hourly.rename_axis('timestamp').reset_index().to_csv(out / 'synthetic_development_readings.csv', index=False)
    else:
        hourly = load_series(args.csv)
        source = args.source

    vals = hourly.to_numpy(dtype=np.float32)
    train_cut = int(len(vals) * .70)
    mu = float(vals[:train_cut].mean())
    sigma = float(vals[:train_cut].std() + 1e-6)
    f = features(hourly.index, vals, mu, sigma)
    X, Y, starts = windows(hourly, f, vals)
    n = len(X)
    a, b = int(n * .70), int(n * .85)
    if a < 10 or b <= a:
        raise SystemExit('Not enough windows for a chronological split.')
    # Chronological split: no shuffling across time boundaries.
    (tx, ty), (vx, vy), (tx_test, ty_test) = (X[:a], Y[:a]), (X[a:b], Y[a:b]), (X[b:], Y[b:])

    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    model = ConsumptionLSTM(input_size=INPUT_SIZE, hidden_size=HIDDEN, horizon=HORIZON).to(device)
    opt = torch.optim.Adam(model.parameters(), lr=0.001)
    loss_fn = nn.MSELoss()
    loader = DataLoader(TensorDataset(torch.tensor(tx), torch.tensor(ty)), batch_size=64, shuffle=True)
    best, best_state, history, patience, stale = float('inf'), None, [], 3, 0
    vx_t, vy_t = torch.tensor(vx).to(device), torch.tensor(vy).to(device)
    for epoch in range(args.epochs):
        model.train()
        losses = []
        for xb, yb in loader:
            xb, yb = xb.to(device), yb.to(device)
            opt.zero_grad()
            loss = loss_fn(model(xb), yb)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            losses.append(loss.item())
        model.eval()
        with torch.no_grad():
            val = float(loss_fn(model(vx_t), vy_t).item())
        history.append({'epoch': epoch + 1, 'train_loss': float(np.mean(losses)), 'val_loss': val})
        print(f'epoch {epoch + 1}: train {history[-1]["train_loss"]:.4f}  val {val:.4f}')
        if val < best:
            best, stale = val, 0
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
        else:
            stale += 1
            if stale >= patience:
                break
    model.load_state_dict(best_state)
    model.eval()

    with torch.no_grad():
        pred = model(torch.tensor(tx_test).to(device)).cpu().numpy()
    mae, rmse = mae_rmse(pred, ty_test)
    hist_kwh = tx_test[:, :, 0] * sigma + mu  # de-standardised 48h inputs
    # Last-value persistence: repeat the most recent hour for all 24 future hours.
    base_mae, base_rmse = mae_rmse(np.repeat(hist_kwh[:, -1:], HORIZON, axis=1), ty_test)
    # Daily seasonal-naive: same hours as the previous 24h.
    sn_mae, sn_rmse = mae_rmse(hist_kwh[:, -24:], ty_test)
    # Weekly seasonal-naive: same hours one week earlier (looked up from the full series, which is chronological).
    idx, week = hourly.index, pd.Timedelta(hours=168)
    ok = np.array([s >= 168 and idx[s] - idx[s - 168] == week and idx[s - 168 + HORIZON - 1] - idx[s - 168] == pd.Timedelta(hours=HORIZON - 1)
                   for s in starts[b:]], dtype=bool)
    weekly = None
    if ok.any():
        wk = np.stack([vals[s - 168:s - 168 + HORIZON] for s in starts[b:][ok]])
        weekly = mae_rmse(wk, ty_test[ok])

    # Autoencoder on standardised calendar days (midnight-aligned) from the training partition only.
    series_norm = (hourly - mu) / sigma
    train_end_ts = hourly.index[train_cut - 1]
    val_end_ts = hourly.index[min(len(vals), int(len(vals) * .85)) - 1]
    _, train_days = day_windows(series_norm[:train_end_ts], AE_WINDOW)
    _, val_days = day_windows(series_norm[(series_norm.index > train_end_ts) & (series_norm.index <= val_end_ts)], AE_WINDOW)
    _, test_days = day_windows(series_norm[series_norm.index > val_end_ts], AE_WINDOW)
    if len(train_days) < 4:
        raise SystemExit('Not enough complete days in the training partition for the autoencoder.')
    ae = UsageAutoencoder(window=AE_WINDOW).to(device)
    aeopt = torch.optim.Adam(ae.parameters(), lr=.001)
    dloader = DataLoader(TensorDataset(torch.tensor(train_days)), batch_size=32, shuffle=True)
    for _ in range(max(5, min(args.epochs, 12))):
        ae.train()
        for (xb,) in dloader:
            xb = xb.to(device)
            aeopt.zero_grad()
            l = loss_fn(ae(xb), xb)
            l.backward()
            aeopt.step()
    ae.eval()

    def recon_err(days):
        if len(days) == 0:
            return np.array([])
        t = torch.tensor(days).to(device)
        with torch.no_grad():
            return ((ae(t) - t) ** 2).mean(dim=1).cpu().numpy()

    val_errs = recon_err(val_days if len(val_days) else train_days)
    # Threshold: 99th percentile of validation day reconstruction errors.
    threshold = float(np.quantile(val_errs, .99))
    test_errs = recon_err(test_days)
    test_flag_rate = round(float((test_errs > threshold).mean() * 100), 2) if len(test_errs) else None

    torch.save(model.state_dict(), out / 'forecast_lstm.pt')
    torch.save(ae.state_dict(), out / 'anomaly_autoencoder.pt')
    config = {'lookback': LOOKBACK, 'horizon': HORIZON, 'input_size': INPUT_SIZE, 'hidden_size': HIDDEN,
              'mean': mu, 'std': sigma, 'anomaly_window': AE_WINDOW, 'anomaly_threshold': threshold,
              'training_source': source, 'training_rows': int(len(hourly)), 'synthetic_fixture': synthetic}
    (out / 'config.json').write_text(json.dumps(config, indent=2))
    note = ('Synthetic fixture metrics are software smoke-test results only; replace with UCI or other licensed real '
            'data for academic claims.' if synthetic else
            'Trained and evaluated on real data with a chronological 70/15/15 split (no shuffling across time). '
            'Accuracy on other homes is not established.') + \
        ' Normalisation statistics are fitted on the chronological training segment only.'
    metrics = {'source': source, 'rows': len(hourly), 'windows': n,
               'split': {'train': len(tx), 'validation': len(vx), 'test': len(tx_test)},
               'forecast_test_mae_kwh': mae, 'forecast_test_rmse_kwh': rmse,
               'persistence_mae_kwh': base_mae, 'persistence_rmse_kwh': base_rmse,
               'seasonal_naive_mae_kwh': sn_mae, 'seasonal_naive_rmse_kwh': sn_rmse,
               'improvement_vs_seasonal_naive_pct': round((1 - mae / sn_mae) * 100, 2),
               'weekly_naive_mae_kwh': weekly[0] if weekly else None,
               'weekly_naive_rmse_kwh': weekly[1] if weekly else None,
               'anomaly_threshold_mse': threshold,
               'anomaly_test_days': int(len(test_errs)), 'anomaly_test_flag_rate_pct': test_flag_rate,
               'training_history': history, 'device': device, 'note': note}
    (out / 'metrics.json').write_text(json.dumps(metrics, indent=2))
    print(json.dumps({k: v for k, v in metrics.items() if k != 'training_history'}, indent=2))
    print(f'Artifacts written to {out}. Restart the API (or use Admin > Models > Reload) to load them.')


if __name__ == '__main__':
    main()
