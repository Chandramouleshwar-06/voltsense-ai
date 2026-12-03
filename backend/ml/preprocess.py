"""Shared preprocessing for training and inference.

Both `backend/ml/train.py` and the API import from here, so the hourly resampling
and the model input features cannot drift apart between training and serving.
"""
import numpy as np
import pandas as pd

MAX_INTERPOLATE_HOURS = 3


class DataError(ValueError):
    """Raised when uploaded or training data cannot be used. The message is user-facing."""


def to_hourly(df: pd.DataFrame) -> tuple[pd.Series, int]:
    """Convert raw readings to an hourly kWh series.

    Accepts `timestamp` plus either `consumption_kwh` (kWh per reading, summed per hour)
    or UCI-style `Global_active_power` (kW sampled each minute, integrated to kWh).
    Up to MAX_INTERPOLATE_HOURS hours of each gap are linearly interpolated; hours that
    are still missing are dropped, leaving a hole in the index. Returns (hourly series, number of missing hours that were dropped).
    """
    if 'timestamp' not in df.columns:
        raise DataError('CSV must include a timestamp column.')
    df = df.copy()
    df['timestamp'] = pd.to_datetime(df['timestamp'], errors='coerce')
    if 'consumption_kwh' in df.columns:
        col, scale = 'consumption_kwh', 1.0
    elif 'Global_active_power' in df.columns:
        col, scale = 'Global_active_power', 1 / 60.0  # minute kW samples -> kWh per hour
    else:
        raise DataError('CSV needs consumption_kwh (kWh per reading) or Global_active_power (kW, UCI minute data).')
    df[col] = pd.to_numeric(df[col], errors='coerce')
    df = df.dropna(subset=['timestamp', col]).sort_values('timestamp')
    if df.empty:
        raise DataError('CSV has no rows with a valid timestamp and reading.')
    hourly = df.set_index('timestamp')[col].resample('h').sum(min_count=1) * scale
    hourly = hourly.interpolate(limit=MAX_INTERPOLATE_HOURS, limit_area='inside')
    missing = int(hourly.isna().sum())
    return hourly.dropna().rename('consumption_kwh'), missing


def validate_for_inference(hourly: pd.Series, lookback: int, min_hours: int = 72) -> None:
    """Checks the API needs before running the models."""
    if len(hourly) < min_hours:
        raise DataError(f'Upload at least {min_hours} hourly observations after resampling ({min_hours // 24} days).')
    if (hourly < 0).any():
        raise DataError('Negative consumption values are not supported.')
    tail = hourly.index[-lookback:]
    if (tail[-1] - tail[0]) != pd.Timedelta(hours=lookback - 1):
        raise DataError(
            f'The most recent {lookback} hours contain a gap longer than {MAX_INTERPOLATE_HOURS} hours. '
            f'The forecast needs {lookback} consecutive hours of readings at the end of the file.')


def features(index: pd.DatetimeIndex, vals: np.ndarray, mu: float, sigma: float) -> np.ndarray:
    """Model inputs: standardised usage, hour-of-day sine/cosine, day-of-week scaled to [0, 1]."""
    h = index.hour.to_numpy()
    dow = index.day_of_week.to_numpy()
    norm = (np.asarray(vals, dtype=np.float32) - mu) / sigma
    return np.column_stack([norm, np.sin(2 * np.pi * h / 24), np.cos(2 * np.pi * h / 24), dow / 6.0]).astype('float32')


def day_windows(hourly: pd.Series, window: int = 24) -> tuple[list, np.ndarray]:
    """Complete calendar days (midnight to midnight, `window` consecutive hours).

    Returns (list of dates, array of shape [days, window]). Partial days are skipped so each
    anomaly score describes exactly one calendar day.
    """
    dates, rows = [], []
    for day, s in hourly.groupby(hourly.index.normalize()):
        if len(s) == window and s.index[0].hour == 0 and (s.index[-1] - s.index[0]) == pd.Timedelta(hours=window - 1):
            dates.append(day.date())
            rows.append(s.to_numpy(dtype=np.float32))
    return dates, np.asarray(rows, dtype=np.float32).reshape(-1, window)
