"""Historical benchmark data (S&P 500 + FX) for performance analytics.

Fetches daily closes from the Yahoo chart API and caches them locally so the
dashboard can compute TWR/XIRR benchmarks without hammering the API.
"""
import json
import os
import time
import urllib.request
from datetime import date, timedelta

from data_store import atomic_write_json

CACHE_FILE = 'benchmark_cache.json'
CACHE_DURATION = 43200  # 12 hours

SYMBOLS = {
    'spx': '^GSPC',
    'usdpln': 'PLN=X',
    'eurpln': 'EURPLN=X',
}
OPTIONAL_SYMBOLS = {
    'spy': 'SPY',
    'qqq': 'QQQ',
    'vwce': 'VWCE.DE',
}


def _yahoo_history(symbol, years=6):
    url = (f"https://query2.finance.yahoo.com/v8/finance/chart/"
           f"{urllib.request.quote(symbol)}?range={years}y&interval=1d")
    headers = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'}
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode())
    result = data['chart']['result'][0]
    timestamps = result['timestamp']
    closes = result['indicators']['quote'][0]['close']
    out = {}
    for ts, close in zip(timestamps, closes):
        if close is not None:
            out[date.fromtimestamp(ts).isoformat()] = round(float(close), 4)
    return out


def _build_series():
    raw = {key: _yahoo_history(sym) for key, sym in SYMBOLS.items()}
    optional = {}
    for key, sym in OPTIONAL_SYMBOLS.items():
        try:
            optional[key] = _yahoo_history(sym)
        except Exception as exc:
            print(f"[-] Optional benchmark {key} ({sym}) failed: {exc}")
            optional[key] = {}

    all_dates = sorted(set().union(*[set(s.keys()) for s in raw.values()]))
    series = {'dates': [], 'spx': [], 'usdpln': [], 'eurpln': [], 'spy': [], 'qqq': [], 'vwce': []}
    last = {'spx': None, 'usdpln': None, 'eurpln': None}
    last_opt = {'spy': None, 'qqq': None, 'vwce': None}
    for d in all_dates:
        for key in last:
            if d in raw[key]:
                last[key] = raw[key][d]
        for key in last_opt:
            if d in optional.get(key, {}):
                last_opt[key] = optional[key][d]
        # skip leading dates until every required series has a value (forward-fill after)
        if any(v is None for v in last.values()):
            continue
        series['dates'].append(d)
        for key in last:
            series[key].append(last[key])
        for key in last_opt:
            series[key].append(last_opt[key])
    return series


def get_benchmark_history():
    """Return cached benchmark history, refreshing from Yahoo when stale."""
    cached = None
    if os.path.exists(CACHE_FILE):
        try:
            with open(CACHE_FILE, 'r', encoding='utf-8') as f:
                cached = json.load(f)
            series = cached.get('series') or {}
            has_optional = all(k in series for k in ('spy', 'qqq', 'vwce'))
            if time.time() - cached.get('fetched_at', 0) < CACHE_DURATION and has_optional:
                return cached
        except Exception as e:
            print(f"[-] Benchmark cache read error: {e}")
            cached = None

    try:
        series = _build_series()
        payload = {
            'success': True,
            'fetched_at': time.time(),
            'series': series,
        }
        atomic_write_json(CACHE_FILE, payload)
        return payload
    except Exception as e:
        print(f"[-] Benchmark fetch error: {e}")
        if cached:
            return cached  # serve stale data rather than nothing
        return {'success': False, 'error': str(e)}


if __name__ == '__main__':
    data = get_benchmark_history()
    if data.get('success'):
        s = data['series']
        print(f"days: {len(s['dates'])}, {s['dates'][0]} .. {s['dates'][-1]}")
        print(f"spx last: {s['spx'][-1]}, usdpln last: {s['usdpln'][-1]}, eurpln last: {s['eurpln'][-1]}")
    else:
        print(data)
