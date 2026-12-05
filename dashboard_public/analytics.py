"""Portfolio analytics: benchmarks, attribution, concentration, risk, rolling returns."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from math import sqrt
from typing import Any, Mapping, Sequence

from holding_valuation import canonicalize_ticker
from pl_engine import _f

TECH_TICKERS = frozenset({
    "GOOGL", "GOOG", "NVDA", "MSFT", "META", "TSLA", "PANW", "SNPS", "ANET", "AMZN",
    "AAPL", "AVGO",
})

LOOKBACKS = (
    ("1M", 30),
    ("3M", 91),
    ("6M", 182),
    ("YTD", None),
    ("1Y", 365),
    ("3Y", 1095),
    ("ALL", None),
)


def _day(value: Any) -> str:
    return str(value or "")[:10]


def _as_date(value: Any) -> date | None:
    text = _day(value)
    if len(text) < 10:
        return None
    try:
        return date.fromisoformat(text)
    except ValueError:
        return None


def concentration(positions: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """HHI and top-N weights from current market values in PLN."""
    by_ticker: dict[str, float] = defaultdict(float)
    for row in positions or []:
        ticker = canonicalize_ticker(row.get("ticker") or "")
        if not ticker:
            continue
        by_ticker[ticker] += float(row.get("market_value_pln") or row.get("pln_value") or 0)
    total = sum(by_ticker.values())
    if total <= 0:
        return {"hhi": 0.0, "top5_pct": 0.0, "top10_pct": 0.0, "weights": {}}
    weights = {k: v / total for k, v in by_ticker.items()}
    hhi = sum(w * w for w in weights.values())
    ranked = sorted(weights.values(), reverse=True)
    top5 = sum(ranked[:5]) * 100.0
    top10 = sum(ranked[:10]) * 100.0
    return {
        "hhi": round(hhi, 4),
        "top5_pct": round(top5, 2),
        "top10_pct": round(top10, 2),
        "n": len(weights),
        "weights": {k: round(v * 100.0, 2) for k, v in sorted(weights.items(), key=lambda kv: -kv[1])},
    }


def attribution(
    positions: Sequence[Mapping[str, Any]],
    *,
    realized_by_ticker: Mapping[str, float] | None = None,
    dividends_by_ticker: Mapping[str, float] | None = None,
    invested: float = 0.0,
    twr_value: float | None = None,
    spy_return: float | None = None,
    usdpln_now: float = 3.75,
    usdpln_then: float | None = None,
) -> dict[str, Any]:
    """Simple contribution split: tech / non-tech / FX / selection vs SPY."""
    tech = non_tech = 0.0
    usd_native_now = 0.0
    for row in positions or []:
        ticker = canonicalize_ticker(row.get("ticker") or "")
        profit = float(row.get("unrealized_pln") or 0)
        profit += float((realized_by_ticker or {}).get(ticker, 0))
        profit += float((dividends_by_ticker or {}).get(ticker, 0))
        is_tech = bool(row.get("tech")) or ticker in TECH_TICKERS
        if is_tech:
            tech += profit
        else:
            non_tech += profit
        ccy = str(row.get("currency") or "USD").upper()
        if ccy == "USD":
            usd_native_now += float(row.get("market_value_pln") or 0) / max(usdpln_now, 1e-9)

    scale = invested if invested else 1.0
    fx_pln = 0.0
    if usdpln_then and usdpln_then > 0 and usd_native_now:
        fx_pln = usd_native_now * (usdpln_now - usdpln_then)
    selection = None
    if twr_value is not None and spy_return is not None:
        selection = twr_value - spy_return
    return {
        "tech": round(tech / scale, 6) if scale else 0.0,
        "non_tech": round(non_tech / scale, 6) if scale else 0.0,
        "currency": round(fx_pln / scale, 6) if scale else 0.0,
        "selection": round(selection, 6) if selection is not None else None,
        "tech_pln": _f(tech),
        "non_tech_pln": _f(non_tech),
        "currency_pln": _f(fx_pln),
    }


def _portfolio_values(
    snapshots: Sequence[Mapping[str, Any]],
    *,
    value_keys: tuple[str, ...] = ("xtb", "tr"),
) -> list[tuple[str, float]]:
    dedup: dict[str, float] = {}
    for snap in snapshots or []:
        day = _day(snap.get("date"))
        value = sum(float(snap.get(k) or 0) for k in value_keys)
        if day and value > 0:
            dedup[day] = value
    return sorted(dedup.items(), key=lambda item: item[0])


def _deposit_adjusted_nav_series(
    snapshots: Sequence[Mapping[str, Any]],
    cash_flows: Sequence[Mapping[str, Any]] | None = None,
    *,
    value_keys: tuple[str, ...] = ("xtb", "tr"),
) -> list[tuple[str, float]]:
    """Build deposit-adjusted TWR index (base 100) using Modified Dietz per period."""
    raw = _portfolio_values(snapshots, value_keys=value_keys)
    if not raw:
        return []
    flows = []
    for f in cash_flows or []:
        ftype = str(f.get("type") or "").lower()
        if ftype and ftype not in ("deposit", "withdrawal"):
            continue
        fday = _day(f.get("date"))
        amt = float(f.get("amount_pln") if f.get("amount_pln") is not None else (f.get("amount") or 0))
        if fday and amt != 0:
            flows.append((fday, amt))
    if not flows:
        return raw

    nav = 100.0
    out: list[tuple[str, float]] = [(raw[0][0], nav)]
    for i in range(1, len(raw)):
        d0_str, v0 = raw[i - 1]
        d1_str, v1 = raw[i]
        d0 = date.fromisoformat(d0_str)
        d1 = date.fromisoformat(d1_str)
        p_days = max((d1 - d0).days, 1)
        period_flows = [(fd, fa) for fd, fa in flows if d0_str < fd <= d1_str]
        f_sum = sum(fa for _, fa in period_flows)
        w_sum = sum(
            fa * ((d1 - date.fromisoformat(fd)).days / p_days)
            for fd, fa in period_flows
        )
        denom = v0 + w_sum
        if denom > 0:
            r = (v1 - v0 - f_sum) / denom
            if 1.0 + r > 0 and r == r:
                nav *= (1.0 + r)
        out.append((d1_str, nav))
    return out


def risk_metrics(
    snapshots: Sequence[Mapping[str, Any]],
    cash_flows: Sequence[Mapping[str, Any]] | None = None,
    *,
    value_keys: tuple[str, ...] = ("xtb", "tr"),
) -> dict[str, Any]:
    series = (
        _deposit_adjusted_nav_series(snapshots, cash_flows, value_keys=value_keys)
        if cash_flows is not None
        else _portfolio_values(snapshots, value_keys=value_keys)
    )
    if len(series) < 3:
        return {"max_dd": None, "vol": None, "sharpe": None, "n": len(series)}
    peak = series[0][1]
    max_dd = 0.0
    rets: list[float] = []
    for i, (_, value) in enumerate(series):
        if value > peak:
            peak = value
        if peak > 0:
            dd = value / peak - 1.0
            if dd < max_dd:
                max_dd = dd
        if i == 0:
            continue
        prev = series[i - 1][1]
        d0 = date.fromisoformat(series[i - 1][0])
        d1 = date.fromisoformat(series[i][0])
        days = max((d1 - d0).days, 1)
        if prev > 0:
            period_ret = value / prev - 1.0
            daily = (1.0 + period_ret) ** (1.0 / days) - 1.0
            rets.extend([daily] * days)
    vol = None
    sharpe = None
    if len(rets) >= 20:
        mean = sum(rets) / len(rets)
        var = sum((r - mean) ** 2 for r in rets) / (len(rets) - 1)
        daily_vol = sqrt(var)
        vol = daily_vol * sqrt(252)
        rf_daily = 0.05 / 252
        sharpe = ((mean - rf_daily) / daily_vol) * sqrt(252) if daily_vol > 0 else None
    return {
        "max_dd": round(max_dd, 6),
        "vol": round(vol, 6) if vol is not None else None,
        "sharpe": round(sharpe, 4) if sharpe is not None else None,
        "n": len(series),
    }


def rolling_returns(
    snapshots: Sequence[Mapping[str, Any]],
    cash_flows: Sequence[Mapping[str, Any]] | None = None,
    *,
    value_keys: tuple[str, ...] = ("xtb", "tr"),
) -> dict[str, float | None]:
    use_nav = cash_flows is not None
    series = (
        _deposit_adjusted_nav_series(snapshots, cash_flows, value_keys=value_keys)
        if use_nav
        else _portfolio_values(snapshots, value_keys=value_keys)
    )
    if len(series) < 2:
        return {name: None for name, _ in LOOKBACKS}
    min_val = 1.0 if use_nav else 1000.0
    end_day, end_val = series[-1]
    end = date.fromisoformat(end_day)
    out: dict[str, float | None] = {}
    for name, days in LOOKBACKS:
        if name == "ALL":
            start_val = series[0][1] if series[0][1] >= min_val else None
            out[name] = round(end_val / start_val - 1.0, 6) if start_val else None
            continue
        if name == "YTD":
            target = date(end.year, 1, 1)
        else:
            target = end - timedelta(days=days or 0)
        start_val = None
        for day, value in series:
            if date.fromisoformat(day) <= target:
                if value >= min_val:
                    start_val = value
            else:
                break
        if start_val is None:
            first_day = date.fromisoformat(series[0][0])
            if first_day >= target and series[0][1] >= min_val:
                start_val = series[0][1]
        if not start_val or start_val < min_val:
            out[name] = None
        else:
            out[name] = round(end_val / start_val - 1.0, 6)
    return out


def _index_on(series: Mapping[str, Sequence[Any]], key: str, day: str) -> float | None:
    dates = list(series.get("dates") or [])
    values = list(series.get(key) or [])
    if not dates or not values:
        return None
    lo, hi, ans = 0, len(dates) - 1, 0
    target = day[:10]
    while lo <= hi:
        mid = (lo + hi) // 2
        if str(dates[mid])[:10] <= target:
            ans = mid
            lo = mid + 1
        else:
            hi = mid - 1
    if ans < len(values) and values[ans]:
        return float(values[ans])
    return None


def benchmark_returns(
    series: Mapping[str, Sequence[Any]] | None,
    start: str,
    end: str,
) -> dict[str, float | None]:
    """Simple price return in local listing currency (SPY/QQQ USD, VWCE EUR, SPX USD)."""
    if not series:
        return {"spy": None, "vwce": None, "qqq": None, "spx": None}
    out: dict[str, float | None] = {}
    for name in ("spy", "qqq", "vwce", "spx"):
        a = _index_on(series, name, start)
        b = _index_on(series, name, end)
        out[name] = round(b / a - 1.0, 6) if a and b else None
    # PLN-adjusted SPY (USD * USDPLN)
    spy0 = _index_on(series, "spy", start) or _index_on(series, "spx", start)
    spy1 = _index_on(series, "spy", end) or _index_on(series, "spx", end)
    fx0 = _index_on(series, "usdpln", start)
    fx1 = _index_on(series, "usdpln", end)
    if spy0 and spy1 and fx0 and fx1:
        out["spy_pln"] = round((spy1 * fx1) / (spy0 * fx0) - 1.0, 6)
    else:
        out["spy_pln"] = None
    return out


def compute_analytics(
    *,
    positions: Sequence[Mapping[str, Any]],
    snapshots: Sequence[Mapping[str, Any]],
    cash_timeline: Sequence[Mapping[str, Any]],
    realized_by_ticker: Mapping[str, float],
    dividends_by_ticker: Mapping[str, float],
    invested: float,
    twr_value: float | None,
    xirr_value: float | None,
    usdpln: float,
    series: Mapping[str, Sequence[Any]] | None = None,
) -> dict[str, Any]:
    values = _portfolio_values(snapshots)
    start = values[0][0] if values else date.today().isoformat()
    end = values[-1][0] if values else date.today().isoformat()
    if snapshots:
        first_fx = float((snapshots[0] or {}).get("usdpln") or usdpln)
    else:
        first_fx = usdpln
    benches = benchmark_returns(series, start, end)
    attr = attribution(
        positions,
        realized_by_ticker=realized_by_ticker,
        dividends_by_ticker=dividends_by_ticker,
        invested=invested,
        twr_value=twr_value,
        spy_return=benches.get("spy_pln") or benches.get("spy"),
        usdpln_now=usdpln,
        usdpln_then=first_fx,
    )
    return {
        "benchmark": {
            "spy": benches.get("spy"),
            "vwce": benches.get("vwce"),
            "qqq": benches.get("qqq"),
            "spx": benches.get("spx"),
            "spy_pln": benches.get("spy_pln"),
        },
        "attribution": attr,
        "risk": risk_metrics(snapshots, cash_timeline),
        "concentration": concentration(positions),
        "rolling": rolling_returns(snapshots, cash_timeline),
        "twr": twr_value,
        "xirr": xirr_value,
        "window": {"start": start, "end": end},
    }
