"""Deeper statistics behind the dashboard cards. Pure pandas/numpy; no model involved."""
import numpy as np, pandas as pd

def _r(x, d=3):
    return round(float(x), d)

def build(hourly: pd.Series, pred, future_index, rate: float):
    s = hourly.astype(float)
    total = float(s.sum()); mean = float(s.mean())
    prof = s.groupby(s.index.hour).mean().reindex(range(24)).fillna(0.0)
    wk = s.groupby(s.index.day_of_week).mean().reindex(range(7)).fillna(0.0)
    cnt = s.resample('D').count(); daily = s.resample('D').sum()[cnt >= 20]
    heat = s.groupby([s.index.day_of_week, s.index.hour]).mean().unstack().reindex(index=range(7), columns=range(24)).fillna(0.0)
    # top peaks: best hour of each day, then the 5 highest days
    idx = s.groupby(s.index.normalize()).idxmax()
    day_peaks = pd.Series({d: s[t] for d, t in idx.items()})
    top = [{'timestamp': idx[d].isoformat(), 'kwh': _r(v, 3)} for d, v in day_peaks.nlargest(5).items()]
    peak_ts = s.idxmax()
    weekend = float(s[s.index.day_of_week >= 5].mean()) if (s.index.day_of_week >= 5).any() else None
    weekday = float(s[s.index.day_of_week < 5].mean()) if (s.index.day_of_week < 5).any() else None
    trend = None
    if len(daily) >= 14:
        a, b = float(daily.iloc[-7:].mean()), float(daily.iloc[-14:-7].mean())
        trend = round((a / b - 1) * 100, 1) if b > 0 else None
    night = float(s[s.index.hour < 6].sum() / total * 100) if total else 0
    evening = float(s[(s.index.hour >= 18) & (s.index.hour < 22)].sum() / total * 100) if total else 0
    avg_daily = float(daily.mean()) if len(daily) else mean * 24
    pred = np.asarray(pred, dtype=float)
    fh = [t.hour for t in future_index]
    typical = [float(prof[h]) for h in fh]
    last24 = float(s.tail(24).sum())
    fc_total = float(pred.sum())
    evening_per_day = avg_daily * evening / 100
    return {
        'days': int(len(daily)),
        'hourly_profile': [_r(v) for v in prof.values],
        'weekday_profile': [_r(v) for v in wk.values],
        'heatmap': [[_r(v, 3) for v in row] for row in heat.values],
        'daily': [{'date': d.date().isoformat(), 'kwh': _r(v, 2)} for d, v in daily.tail(45).items()],
        'busiest_day': {'date': daily.idxmax().date().isoformat(), 'kwh': _r(daily.max(), 2)} if len(daily) else None,
        'quietest_day': {'date': daily.idxmin().date().isoformat(), 'kwh': _r(daily.min(), 2)} if len(daily) else None,
        'avg_daily_kwh': _r(avg_daily, 2),
        'peak': {'timestamp': peak_ts.isoformat(), 'kwh': _r(s.max()), 'x_avg': _r(s.max() / mean, 1) if mean else None},
        'top_peaks': top,
        'p95': _r(s.quantile(.95)), 'base_load': _r(s.quantile(.05)),
        'load_factor_pct': _r(mean / s.max() * 100, 1) if s.max() else None,
        'busiest_hour': int(prof.idxmax()), 'quietest_hour': int(prof.idxmin()),
        'night_share_pct': _r(night, 1), 'evening_share_pct': _r(evening, 1),
        'weekend_vs_weekday_pct': round((weekend / weekday - 1) * 100, 1) if weekend and weekday else None,
        'trend_7d_pct': trend,
        'monthly_projection': {'kwh': _r(avg_daily * 30, 1), 'cost': _r(avg_daily * 30 * rate, 0)},
        'forecast': {
            'typical': [_r(v) for v in typical],
            'peak_hour': int(fh[int(np.argmax(pred))]), 'peak_kwh': _r(pred.max()),
            'low_hour': int(fh[int(np.argmin(pred))]),
            'vs_last24_pct': round((fc_total / last24 - 1) * 100, 1) if last24 > 0 else None,
            'vs_typical_pct': round((fc_total / sum(typical) - 1) * 100, 1) if sum(typical) > 0 else None,
            'monthly_cost_if_repeated': _r(fc_total * 30 * rate, 0),
            'saving_if_evening_cut_10pct': _r(evening_per_day * 0.1 * 30 * rate, 0),
        },
    }
