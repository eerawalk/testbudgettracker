import json
import os
import time
import ssl
import threading
import urllib.request
import urllib.parse
import urllib.error
from concurrent.futures import ThreadPoolExecutor, as_completed
import logging
from filelock import FileLock

from holding_valuation import lookup_price, ticker_lookup_keys, canonicalize_ticker

# Load environment variables with robust fallback discovery
try:
    from dotenv import load_dotenv
    # Load from current working directory first
    load_dotenv()
    # Explicitly load dashboard/.env if present
    _dash_dir = os.path.dirname(os.path.abspath(__file__))
    _dash_env = os.path.join(_dash_dir, ".env")
    if os.path.exists(_dash_env):
        load_dotenv(_dash_env)
    # Also load _tools/.env if present
    _tools_env = os.path.join(os.path.dirname(_dash_dir), "_tools", ".env")
    if os.path.exists(_tools_env):
        load_dotenv(_tools_env)
except ImportError:
    pass

try:
    import yfinance as yf
except ImportError:
    yf = None

logger = logging.getLogger("price_sources")

def _utc_now():
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())

AV_CACHE_FILE = 'av_cache.json'
AV_CACHE_DURATION = 14400  # 4 hours
PRICES_CACHE_FILE = 'prices_cache.json'

def _read_env(*names, default=""):
    for n in names:
        val = os.getenv(n)
        if val:
            return val
    return default

FINNHUB_API_KEY = _read_env("FINNHUB_API_KEY", "FINNHUB_KEY")
ALPHA_VANTAGE_KEY = _read_env("ALPHA_VANTAGE_KEY")
TWELVE_DATA_KEY = _read_env("TWELVE_DATA_KEY")
XTB_USER = _read_env("XTB_USER")
XTB_ACCESS_CODE = _read_env("XTB_ACCESS_CODE")
XTB_WS_TIMEOUT = 3.0  # one widget call per refresh (stocks + FX)
XTB_APP_SYNC_MAX_AGE = 120.0  # skip xtb_live_state.json older than this
XTB_WIDGET_URL = "wss://api5widget.x-station.eu/widget"
XTB_FX_KEYS = ("1_USDPLN_5", "1_EURPLN_5")

def _coerce_money_value(value):
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        cleaned = value.upper().replace("PLN", "").replace("\xa0", " ").strip()
        cleaned = cleaned.replace(" ", "")
        if "," in cleaned and "." not in cleaned:
            cleaned = cleaned.replace(",", ".")
        else:
            cleaned = cleaned.replace(",", "")
        try:
            return float(cleaned)
        except ValueError:
            return None
    if isinstance(value, dict):
        for key in ("PLN", "pln", "value", "amount", "total"):
            if key in value:
                parsed = _coerce_money_value(value[key])
                if parsed is not None:
                    return parsed
    return None

def _find_xtb_equity_pln(data):
    if not isinstance(data, dict):
        return None

    direct_keys = (
        "xtb_equity_pln",
        "equity_pln",
        "total_value_pln",
        "totalValuePLN",
        "total_value",
        "totalValue",
        "portfolio_value_pln",
        "portfolioValuePLN",
        "account_value_pln",
        "accountValuePLN",
        "equity",
        "balance",
    )
    for key in direct_keys:
        if key in data:
            parsed = _coerce_money_value(data[key])
            if parsed and parsed > 0:
                return parsed

    for nested_key in ("account", "account_summary", "summary", "portfolio", "broker", "totals"):
        parsed = _find_xtb_equity_pln(data.get(nested_key))
        if parsed and parsed > 0:
            return parsed

    return None

def _resolve_xtb_live_state_path():
    dash_dir = os.path.dirname(os.path.abspath(__file__))
    p = os.path.join(dash_dir, "xtb_live_state.json")
    if os.path.exists(p):
        return p
    if os.path.exists("xtb_live_state.json"):
        return "xtb_live_state.json"
    return p

def read_xtb_live_state():
    """Return normalized live XTB app state if an external sync produced it."""
    xtb_state_file = _resolve_xtb_live_state_path()
    if not os.path.exists(xtb_state_file):
        return {}
    try:
        with open(xtb_state_file, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception as e:
        logger.warning(f"[-] Error loading xtb_live_state.json: {e}")
        return {}

    equity = _find_xtb_equity_pln(data)
    out = {}
    if equity and equity > 0:
        out["xtb_equity_pln"] = round(float(equity), 2)
        out["xtb_equity_source"] = data.get("source") or "XTB App Equity"
        out["xtb_equity_at"] = data.get("timestamp") or data.get("at") or time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    balances = data.get("balances")
    if isinstance(balances, dict):
        out["xtb_balances"] = balances
    account_id = data.get("account_id") or data.get("accountId")
    if account_id:
        out["xtb_account_id"] = account_id

    # FX of THIS capture (2026-10-23). xStation values PLN-view positions at
    # its own conversion rate; the userscript records it in the payload so the
    # dashboard can use it directly instead of back-solving an implied rate
    # from a model that was valued at a different (staler) rate.
    capture = _normalize_capture_fx(data)
    if capture:
        out["xtb_fx"] = capture
        out["xtb_fx_at"] = capture.get("at") or data.get("timestamp")
    if data.get("timestamp"):
        out["xtb_timestamp"] = data.get("timestamp")
    try:
        out["xtb_state_age_seconds"] = round(time.time() - os.path.getmtime(xtb_state_file), 1)
    except OSError:
        pass
    return out


def _normalize_capture_fx(data):
    """Extract the broker conversion rate captured with the DOM sync payload."""
    if not isinstance(data, dict):
        return {}
    raw = data.get("fx")
    if not isinstance(raw, dict):
        return {}
    rates = {}
    for key, out_key in (("usd_pln", "usd_pln"), ("eur_pln", "eur_pln")):
        try:
            val = float(raw.get(key))
        except (TypeError, ValueError):
            continue
        if val > 0:
            rates[out_key] = round(val, 4)
    if not rates:
        return {}
    samples = raw.get("usd_pln_samples")
    try:
        samples_n = int(samples)
    except (TypeError, ValueError):
        samples_n = None
    out = {
        "rates": rates,
        "source": raw.get("usd_pln_source") or raw.get("source") or "XTB capture",
        "at": raw.get("usd_pln_at") or data.get("timestamp"),
    }
    if samples_n is not None:
        out["samples"] = samples_n
    detail = raw.get("usd_pln_detail")
    if isinstance(detail, list) and detail:
        out["detail"] = detail[:12]
    return out

def _load_xtb_app_sync(force=False, max_age_sec=XTB_APP_SYNC_MAX_AGE):
    """Load xtb_live_state.json only when it is fresh. If force=True, allow fresh (<30s) sync."""
    path = _resolve_xtb_live_state_path()
    if not os.path.exists(path):
        return {}
    try:
        age = time.time() - os.path.getmtime(path)
        effective_max = 30.0 if force else max_age_sec
        if effective_max is not None and age > effective_max:
            logger.info("Skipping stale xtb_live_state.json (%.0fs old, max %.0fs)", age, effective_max)
            return {}
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except Exception as e:
        logger.warning("[-] Error loading xtb_live_state.json: %s", e)
        return {}

def should_skip_xtb():
    """Determine if the configured XTB credentials are empty or not configured."""
    user = os.getenv("XTB_USER", "")
    code = os.getenv("XTB_ACCESS_CODE", "")
    return not user or not code

# Short-lived in-memory cache to avoid duplicate network calls when fetching
# stock prices and FX rates in the same request cycle.
_yahoo_cache = {
    "data": {},
    "timestamp": 0.0
}
YAHOO_CACHE_TTL = 60.0  # seconds
_fx_mem = {"result": None, "timestamp": 0.0}
FX_MEM_TTL = 45.0
_xtb_fx_scratch = {"rates": {}, "timestamp": 0.0}
_market_fetch_lock = threading.Lock()

def get_cached_av(key):
    """Load cached Alpha Vantage data if it exists and is not expired"""
    if os.path.exists(AV_CACHE_FILE):
        lock = FileLock(AV_CACHE_FILE + ".lock", timeout=10)
        with lock:
            try:
                with open(AV_CACHE_FILE, 'r') as f:
                    cache = json.load(f)
                    if key in cache:
                        entry = cache[key]
                        if time.time() - entry['timestamp'] < AV_CACHE_DURATION:
                            return entry['value']
            except Exception as e:
                logger.warning(f"Error reading Alpha Vantage cache: {e}")
    return None

def set_cached_av(key, value):
    """Save Alpha Vantage data to cache"""
    cache = {}
    lock = FileLock(AV_CACHE_FILE + ".lock", timeout=10)
    with lock:
        if os.path.exists(AV_CACHE_FILE):
            try:
                with open(AV_CACHE_FILE, 'r') as f:
                    cache = json.load(f)
            except Exception as e:
                logger.warning(f"Error reading Alpha Vantage cache for writing: {e}")
        cache[key] = {'value': value, 'timestamp': time.time()}
        try:
            with open(AV_CACHE_FILE, 'w') as f:
                json.dump(cache, f)
        except Exception as e:
            logger.warning(f"Error writing Alpha Vantage cache: {e}")

def av_fetch(ticker):
    """Fetch price from Alpha Vantage Global Quote API (with caching)"""
    cached = get_cached_av(f"stock_{ticker}")
    if cached is not None:
        logger.info(f"  [Alpha Vantage] {ticker} -> {cached} (Cached)")
        return cached

    url = f"https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol={ticker}&apikey={ALPHA_VANTAGE_KEY}"
    try:
        req = urllib.request.Request(url)
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode())
            quote = data.get('Global Quote', {})
            price = quote.get('05. price')
            if price is not None:
                val = float(price)
                set_cached_av(f"stock_{ticker}", val)
                return val
            elif "Information" in data:
                logger.warning(f"  [Alpha Vantage] Rate limit hit for {ticker}")
    except Exception as e:
        logger.warning(f"[-] Alpha Vantage fetch error for {ticker}: {e}")
    return None

def av_fx_fetch(from_cur, to_cur):
    """Fetch FX rate from Alpha Vantage (with caching)"""
    cache_key = f"fx_{from_cur}_{to_cur}"
    cached = get_cached_av(cache_key)
    if cached is not None:
        logger.info(f"  [Alpha Vantage] {from_cur}/{to_cur} -> {cached} (Cached)")
        return cached

    url = f"https://www.alphavantage.co/query?function=CURRENCY_EXCHANGE_RATE&from_currency={from_cur}&to_currency={to_cur}&apikey={ALPHA_VANTAGE_KEY}"
    try:
        req = urllib.request.Request(url)
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode())
            rate = data.get('Realtime Currency Exchange Rate', {}).get('5. Exchange Rate')
            if rate is not None:
                val = float(rate)
                set_cached_av(cache_key, val)
                return val
            elif "Information" in data:
                logger.warning(f"  [Alpha Vantage] Rate limit hit for FX {from_cur}/{to_cur}")
    except Exception as e:
        logger.warning(f"[-] Alpha Vantage FX fetch error for {from_cur}/{to_cur}: {e}")
    return None

_finnhub_cache = {
    "data": {},
    "timestamp": 0.0
}
FINNHUB_CACHE_TTL = 60.0  # seconds

def get_finnhub_key():
    return os.getenv("FINNHUB_API_KEY") or os.getenv("FINNHUB_KEY") or FINNHUB_API_KEY

def finnhub_fetch(ticker):
    """Fetch real-time stock price from Finnhub Quote API (free tier: 60 req/min)."""
    key = get_finnhub_key()
    if not key:
        return None

    clean = canonicalize_ticker(ticker)
    if not clean:
        return None
    if clean.endswith(".US"):
        clean = clean[:-3]

    url = f"https://finnhub.io/api/v1/quote?symbol={urllib.parse.quote(clean)}&token={key}"
    headers = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'}
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode('utf-8'))
            price = data.get('c')
            if price is not None and float(price) > 0:
                return float(price)
            elif data.get('error'):
                logger.warning(f"[-] Finnhub error for {clean}: {data.get('error')}")
    except urllib.error.HTTPError as e:
        if e.code == 429:
            logger.warning(f"  [Finnhub] Rate limit hit (60 calls/min) for {clean}")
        else:
            logger.warning(f"[-] Finnhub HTTP {e.code} for {clean}: {e}")
    except Exception as e:
        logger.warning(f"[-] Finnhub fetch error for {clean}: {e}")
    return None

def finnhub_multi_fetch(tickers, max_workers=5):
    """
    Concurrently fetch prices for a list of tickers from Finnhub with in-memory caching.
    """
    key = get_finnhub_key()
    if not key or not tickers:
        return {}

    now = time.time()
    results = {}
    missing = []

    # Check in-memory cache first
    if (now - _finnhub_cache["timestamp"]) < FINNHUB_CACHE_TTL:
        for t in tickers:
            clean = canonicalize_ticker(t)
            if clean.endswith(".US"):
                clean = clean[:-3]
            cached_val = _finnhub_cache["data"].get(clean) or _finnhub_cache["data"].get(t)
            if cached_val is not None:
                results[t] = cached_val
            else:
                missing.append(t)
    else:
        missing = list(tickers)

    if not missing:
        return results

    # Filter out foreign exchanges not supported on Finnhub US free tier
    candidates = []
    for t in missing:
        if t.endswith('.DE') or t.endswith('.PL') or t.endswith('.WA') or t.endswith('.EU'):
            continue
        candidates.append(t)

    if not candidates:
        return results

    def _fetch_worker(t):
        px = finnhub_fetch(t)
        return t, px

    workers = min(max_workers, len(candidates))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(_fetch_worker, sym) for sym in candidates]
        for fut in as_completed(futures):
            try:
                sym, px = fut.result()
                if px is not None and px > 0:
                    val = round(float(px), 4)
                    results[sym] = val
                    clean = canonicalize_ticker(sym)
                    if clean.endswith(".US"):
                        clean = clean[:-3]
                    _finnhub_cache["data"][clean] = val
                    _finnhub_cache["data"][sym] = val
            except Exception as e:
                logger.warning(f"[-] Finnhub concurrent worker error: {e}")

    if results:
        _finnhub_cache["timestamp"] = now

    return results

def get_twelve_data_key():
    return os.getenv("TWELVE_DATA_KEY") or TWELVE_DATA_KEY

def twelve_data_fetch(ticker):
    """Fetch price from Twelve Data API if key is configured (8 req/min, 800/day)."""
    key = get_twelve_data_key()
    if not key:
        return None
    clean = canonicalize_ticker(ticker)
    if clean.endswith(".US"):
        clean = clean[:-3]
    url = f"https://api.twelvedata.com/price?symbol={urllib.parse.quote(clean)}&apikey={key}"
    headers = {'User-Agent': 'Mozilla/5.0'}
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=4) as resp:
            data = json.loads(resp.read().decode('utf-8'))
            price = data.get("price")
            if price is not None and float(price) > 0:
                return round(float(price), 4)
    except Exception as e:
        logger.warning(f"[-] Twelve Data fetch error for {clean}: {e}")
    return None

def yahoo_fetch(ticker):
    """Fetch price from Yahoo Finance Chart API (more reliable than yfinance library)"""
    url = f"https://query2.finance.yahoo.com/v8/finance/chart/{ticker}?range=1d&interval=1m"
    headers = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'}
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode())
            if data.get('chart', {}).get('result'):
                meta = data['chart']['result'][0]['meta']
                price = meta.get('regularMarketPrice') or meta.get('previousClose')
                if price is None:
                    indicators = data['chart']['result'][0]['indicators']['quote'][0]
                    closes = indicators.get('close', [])
                    for c in reversed(closes):
                        if c is not None:
                            price = c
                            break
                return price
    except Exception as e:
        logger.warning(f"[-] Yahoo direct fetch error for {ticker}: {e}")
    return None

def yahoo_quote_fetch(ticker):
    """Secondary source: Yahoo Finance Quote V7 API (fast, metadata-rich)"""
    url = f"https://query1.finance.yahoo.com/v7/finance/quote?symbols={ticker}"
    headers = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'}
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode())
            res = data.get('quoteResponse', {}).get('result', [])
            if res:
                return res[0].get('regularMarketPrice')
    except Exception as e:
        logger.warning(f"[-] Yahoo Quote fetch error for {ticker}: {e}")
    return None

def _xtb_mid(bid, ask):
    bid_f = float(bid) if bid is not None else None
    ask_f = float(ask) if ask is not None else None
    if bid_f is not None and ask_f is not None:
        return (bid_f + ask_f) / 2.0, bid_f, ask_f
    if bid_f is not None:
        return bid_f, bid_f, ask_f
    if ask_f is not None:
        return ask_f, bid_f, ask_f
    return None, None, None


def _apply_xtb_fx_tick(rates, tick):
    symbol = tick.get("symbol")
    mid, bid_f, ask_f = _xtb_mid(tick.get("bid"), tick.get("ask"))
    if mid is None:
        return
    if symbol == "USDPLN":
        rates["usd"] = mid
        if bid_f is not None:
            rates["usd_bid"] = bid_f
        if ask_f is not None:
            rates["usd_ask"] = ask_f
    elif symbol == "EURPLN":
        rates["eur"] = mid
        if bid_f is not None:
            rates["eur_bid"] = bid_f
        if ask_f is not None:
            rates["eur_ask"] = ask_f


def _xtb_widget_ticks(keys):
    """One XTB widget login + subscribe. Returns xcfdtick dicts."""
    if not keys or should_skip_xtb():
        return []
    xtb_user = os.getenv("XTB_USER") or XTB_USER
    xtb_code = os.getenv("XTB_ACCESS_CODE") or XTB_ACCESS_CODE
    if not xtb_user or not xtb_code:
        return []
    import websocket
    try:
        ws = websocket.create_connection(XTB_WIDGET_URL, timeout=XTB_WS_TIMEOUT)
        try:
            login_msg = {
                "reqId": "logonRestricted",
                "command": [{
                    "CoreAPI": {
                        "endpoint": "meta1",
                        "logonRestricted": {
                            "user": xtb_user,
                            "accessCode": xtb_code
                        }
                    }
                }]
            }
            ws.send(json.dumps(login_msg))
            ws.recv()
            get_msg = {
                "reqId": "getAndSubscribeElement",
                "command": [{
                    "CoreAPI": {
                        "endpoint": "meta1",
                        "accountId": f"meta1_{xtb_user}",
                        "getAndSubscribeElement": {
                            "eid": 2,
                            "keys": list(keys)
                        }
                    }
                }]
            }
            ws.send(json.dumps(get_msg))
            resp = json.loads(ws.recv())
            elements = resp.get("response", [{}])[0].get("element", {}).get("elements", [])
            ticks = []
            for el in elements:
                tick = el.get("value", {}).get("xcfdtick", {})
                if tick:
                    ticks.append(tick)
            return ticks
        finally:
            ws.close()
    except Exception as e:
        logger.warning(f"[-] XTB WebSocket error: {e}")
        return []


def fetch_xtb_stock_prices(keys):
    """Fetch live stock prices from XTB widget. Also stashes USD/PLN + EUR/PLN BID for FX."""
    prices = {}
    if not keys:
        return prices
    if should_skip_xtb():
        logger.info("Skipping XTB stock prices WebSocket fetch (dummy or empty credentials).")
        return prices
    wanted = list(keys)
    for fx_key in XTB_FX_KEYS:
        if fx_key not in wanted:
            wanted.append(fx_key)
    ticks = _xtb_widget_ticks(wanted)
    fx_rates = {}
    for tick in ticks:
        key = tick.get("key")
        if key in XTB_FX_KEYS or tick.get("symbol") in ("USDPLN", "EURPLN"):
            _apply_xtb_fx_tick(fx_rates, tick)
        if key and key not in XTB_FX_KEYS:
            mid, bid_f, ask_f = _xtb_mid(tick.get("bid"), tick.get("ask"))
            # In XTB xStation, long positions are evaluated at BID (the close price), matching account equity
            val = bid_f if bid_f is not None else mid
            if val is not None:
                prices[key] = val
    if fx_rates:
        _xtb_fx_scratch["rates"] = fx_rates
        _xtb_fx_scratch["timestamp"] = time.time()
    return prices

def fetch_xtb_native_rates():
    """Fetch live USD/PLN and EUR/PLN. Reuses ticks from a stock fetch if fresh."""
    if _xtb_fx_scratch["rates"] and (time.time() - _xtb_fx_scratch["timestamp"]) < 8:
        return dict(_xtb_fx_scratch["rates"])
    rates = {}
    if should_skip_xtb():
        logger.info("Skipping XTB native rates WebSocket fetch (dummy or empty credentials).")
        return rates
    for tick in _xtb_widget_ticks(list(XTB_FX_KEYS)):
        _apply_xtb_fx_tick(rates, tick)
    if rates:
        _xtb_fx_scratch["rates"] = rates
        _xtb_fx_scratch["timestamp"] = time.time()
    return rates

def yahoo_concurrent_chart_fetch(symbols, max_workers=10):
    """
    Concurrent, ultra-fast quote fetch using direct Yahoo Finance Chart API v8 via yahoo_fetch.
    Typically fetches 15+ symbols in ~0.5 - 0.8s with exact regularMarketPrice / previousClose.
    """
    if not symbols:
        return {}

    symbols = list(symbols)
    results = {}
    workers = min(max_workers, len(symbols))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(yahoo_fetch, s): s for s in symbols}
        for fut in as_completed(futures):
            sym = futures[fut]
            try:
                px = fut.result()
                if px is not None and float(px) > 0:
                    results[sym] = round(float(px), 4)
            except Exception as e:
                logger.debug(f"Yahoo chart worker error for {sym}: {e}")

    return results

def yahoo_multi_quote_fetch(tickers):
    """
    Yahoo quotes without the v7 quote API (it returns 401 without crumb/cookies).
    Prefer yfinance Tickers.fast_info (no yf.download). Fill holes via concurrent chart v8.
    """
    if not tickers:
        tickers = []

    symbols_to_query = set()
    for t in tickers:
        symbols_to_query.add(t)
        if '.' in t:
            symbols_to_query.add(t.split('.')[0])
    symbols_to_query.add("USDPLN=X")
    symbols_to_query.add("EURPLN=X")
    symbols_list = list(symbols_to_query)
    prices = {}

    if yf is not None:
        try:
            ticks = yf.Tickers(" ".join(symbols_list))
            for sym in symbols_list:
                try:
                    info = ticks.tickers[sym].fast_info
                    price = getattr(info, "last_price", None)
                    if price is not None and float(price) > 0:
                        prices[sym] = round(float(price), 4)
                except Exception:
                    pass
        except Exception as e:
            logger.warning(f"[-] yfinance Tickers fetch failed: {e}")

    missing = [s for s in symbols_list if s not in prices]
    if missing:
        chart_prices = yahoo_concurrent_chart_fetch(missing)
        prices.update(chart_prices)

    return prices

def get_yahoo_multi_prices(tickers, force=False):
    """
    Get prices for tickers and FX rates. Uses a short-lived in-memory cache to avoid duplicate requests.
    """
    now = time.time()
    # Check if cache is valid and has all requested tickers (unless force=True)
    if not force and (now - _yahoo_cache["timestamp"] < YAHOO_CACHE_TTL):
        missing = [t for t in tickers if t not in _yahoo_cache["data"] and ('.' not in t or t.split('.')[0] not in _yahoo_cache["data"])]
        if not missing:
            return _yahoo_cache["data"]

    # Fetch new data
    fetched = yahoo_multi_quote_fetch(tickers)
    if fetched:
        if force:
            _yahoo_cache["data"] = fetched
        else:
            _yahoo_cache["data"].update(fetched)
        _yahoo_cache["timestamp"] = now
    return _yahoo_cache["data"]

def fetch_nbp_rates_batched():
    """Fetch USD and EUR rates from NBP Table A in a single request."""
    rates = {}
    url = "https://api.nbp.pl/api/exchangerates/tables/a/?format=json"
    try:
        req = urllib.request.Request(url, headers={'Accept': 'application/json'})
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode())
            if isinstance(data, list) and len(data) > 0:
                rates_list = data[0].get('rates', [])
                for r in rates_list:
                    code = r.get('code', '').lower()
                    mid = r.get('mid')
                    if code in ['usd', 'eur'] and mid:
                        rates[code] = float(mid)
    except Exception as e:
        logger.warning(f"[-] NBP Table A fetch error: {e}")
    return rates

def _xtb_state_mtime():
    """mtime of xtb_live_state.json, or 0 when missing."""
    try:
        return os.path.getmtime(_resolve_xtb_live_state_path())
    except OSError:
        return 0.0


def fetch_fx_rates(force=False):
    """Fetch USD/PLN and EUR/PLN - Priority: XTB App Cache, XTB WebSocket, Yahoo Multi-Quote, NBP Batched, Alpha Vantage, Hardcoded"""
    capture_mtime = _xtb_state_mtime()
    # A new xStation capture carries a fresher broker FX than the cached result,
    # so never serve the 45 s memory cache across a capture write.
    if (not force and _fx_mem["result"]
            and (time.time() - _fx_mem["timestamp"]) < FX_MEM_TTL
            and capture_mtime <= float(_fx_mem.get("capture_mtime") or 0.0)):
        return _fx_mem["result"]

    rates = {}
    sources = {}
    timestamps = {}
    xtb_bids = {}
    xtb_asks = {}
    
    logger.info("Fetching FX rates (Optimized fallback hierarchy)...")
    
    # 0. Try fresh XTB Live Sync Cache first (skipped on force=True)
    xtb_data = _load_xtb_app_sync(force=force)
    xtb_fx = xtb_data.get('fx', {}) if xtb_data else {}
    if isinstance(xtb_fx, dict):
        capture_at = xtb_fx.get('usd_pln_at') or xtb_data.get('timestamp') or _utc_now()
        if 'usd_pln' in xtb_fx and float(xtb_fx['usd_pln']) > 0:
            rates['usd'] = round(float(xtb_fx['usd_pln']), 4)
            sources['usd'] = "XTB App FX"
            timestamps['usd'] = capture_at
            xtb_bids['usd'] = rates['usd']
        if 'eur_pln' in xtb_fx and float(xtb_fx['eur_pln']) > 0:
            rates['eur'] = round(float(xtb_fx['eur_pln']), 4)
            sources['eur'] = "XTB App FX"
            timestamps['eur'] = capture_at
            xtb_bids['eur'] = rates['eur']
            
    # 1. Live XTB BID. Reuses ticks from the stock widget call when possible.
    # Capture FX from the same DOM sync session is the broker conversion rate
    # used to value the equity snapshot - do not overwrite it with a mid/bid
    # tick that can differ by ~50 PLN on the whole book.
    capture_locked = {
        cur: (sources.get(cur) == "XTB App FX") for cur in ('usd', 'eur')
    }
    want_ws = force or sources.get('usd') != 'XTB WebSocket BID' or sources.get('eur') != 'XTB WebSocket BID'
    if want_ws:
        try:
            xtb_rates = fetch_xtb_native_rates()
            for cur in ['usd', 'eur']:
                ask = xtb_rates.get(f'{cur}_ask')
                bid = xtb_rates.get(f'{cur}_bid')
                mid = xtb_rates.get(cur)
                if ask is not None and float(ask) > 0:
                    xtb_asks[cur] = float(ask)
                if capture_locked.get(cur) and not force:
                    # Keep capture mid; still record bid for diagnostics.
                    if bid is not None and float(bid) > 0:
                        xtb_bids[cur] = float(bid)
                    continue
                if bid is not None and float(bid) > 0:
                    rates[cur] = round(float(bid), 4)
                    sources[cur] = "XTB WebSocket BID"
                    timestamps[cur] = _utc_now()
                    xtb_bids[cur] = float(bid)
                elif cur not in rates and ask is not None and float(ask) > 0:
                    rates[cur] = round(float(ask) * 0.995, 4)
                    sources[cur] = "XTB WebSocket ASK→BID"
                    timestamps[cur] = _utc_now()
                elif cur not in rates and mid is not None and float(mid) > 0:
                    rates[cur] = round(float(mid), 4)
                    sources[cur] = "XTB WebSocket"
                    timestamps[cur] = _utc_now()
        except Exception as e:
            logger.warning(f"[-] XTB WebSocket FX fetch error: {e}")

    # 2. Try Yahoo Multi-Quote (Fast, batch, keyless)
    if 'usd' not in rates or 'eur' not in rates:
        try:
            yahoo_data = get_yahoo_multi_prices([], force=force)
            pairs = [('USDPLN=X', 'usd'), ('EURPLN=X', 'eur')]
            for pair, key in pairs:
                if key not in rates and pair in yahoo_data:
                    val = yahoo_data[pair]
                    if val is not None and val > 0:
                        rates[key] = round(float(val), 4)
                        sources[key] = "Yahoo Multi-Quote (Interbank)"
                        timestamps[key] = _utc_now()
        except Exception as e:
            logger.warning(f"[-] Yahoo Multi-Quote FX fallback error: {e}")

    # 3. Try NBP Table A batched fetch (Fast, batch, keyless)
    if 'usd' not in rates or 'eur' not in rates:
        try:
            nbp_rates = fetch_nbp_rates_batched()
            for cur in ['usd', 'eur']:
                if cur not in rates and cur in nbp_rates:
                    val = nbp_rates[cur]
                    if val is not None and val > 0:
                        rates[cur] = round(float(val), 4)
                        sources[cur] = "NBP Table A"
                        timestamps[cur] = _utc_now()
        except Exception as e:
            logger.warning(f"[-] NBP Table A FX fallback error: {e}")

    # 4. Try Alpha Vantage fallback
    for cur in ['usd', 'eur']:
        if cur not in rates:
            val = av_fx_fetch(cur.upper(), 'PLN')
            if val is not None and val > 0:
                rates[cur] = round(float(val), 4)
                sources[cur] = "Alpha Vantage"
                timestamps[cur] = _utc_now()

    # 5. Absolute hardcoded fallback
    for cur in ['usd', 'eur']:
        if cur not in rates:
            fallback = 3.80 if cur == 'usd' else 4.20
            rates[cur] = round(fallback, 4)
            sources[cur] = "Hardcoded Fallback"
            timestamps[cur] = _utc_now()

    broker = {}
    for cur, val in rates.items():
        if cur in xtb_bids:
            broker[cur] = round(xtb_bids[cur], 4)
        else:
            broker[cur] = round(val * 0.995, 4)

    asks = {}
    for cur, val in xtb_asks.items():
        if val and float(val) > 0:
            asks[cur] = round(float(val), 4)

    result = {
        'mid': rates,
        'broker': broker,
        'ask': asks,
        'sources': sources,
        'timestamps': timestamps
    }
    # Broker snapshot FX of the same capture that produced the equity. Exposed
    # as-is (source + timestamp) so consumers stop re-deriving it.
    try:
        xtb_capture = read_xtb_live_state()
    except Exception:
        xtb_capture = {}
    if xtb_capture.get('xtb_fx'):
        result['capture'] = {
            'fx': xtb_capture['xtb_fx'],
            'at': xtb_capture.get('xtb_fx_at') or xtb_capture.get('xtb_timestamp'),
            'state_age_seconds': xtb_capture.get('xtb_state_age_seconds'),
            'used_for_mid': sources.get('usd') == 'XTB App FX',
        }
    _fx_mem["result"] = result
    _fx_mem["timestamp"] = time.time()
    _fx_mem["capture_mtime"] = capture_mtime
    return result

PRICES_CACHE_TTL = 90.0


def _prices_complete(prices, tickers):
    return bool(tickers) and all(lookup_price(prices, t) is not None for t in tickers)


def _write_prices_cache(prices, sources):
    if not prices:
        return
    lock = FileLock(PRICES_CACHE_FILE + ".lock", timeout=3)
    with lock:
        full_cache = {}
        if os.path.exists(PRICES_CACHE_FILE):
            try:
                with open(PRICES_CACHE_FILE, 'r', encoding='utf-8') as f:
                    full_cache = json.load(f)
            except Exception as e:
                logger.warning(f"Error reading prices cache before write: {e}")
        cache_prices = full_cache.get('prices', {})
        for ticker, price in prices.items():
            info = sources.get(ticker) or {}
            cache_prices[ticker] = {
                "price": price,
                "source": info.get("source", "Unknown"),
                "at": info.get("at", _utc_now())
            }
        full_cache['prices'] = cache_prices
        full_cache['fetched_at'] = _utc_now()
        full_cache['fetched_at_epoch'] = time.time()
        try:
            with open(PRICES_CACHE_FILE, 'w', encoding='utf-8') as f:
                json.dump(full_cache, f, ensure_ascii=False, indent=2)
        except Exception as e:
            logger.warning(f"[-] Error writing prices_cache.json: {e}")


def _fill_from_map(prices, sources, tickers, price_map, source_name, overwrite=False):
    at = _utc_now()
    for ticker in tickers:
        if not overwrite and ticker in prices:
            continue
        val = lookup_price(price_map, ticker)
        if val is not None:
            prices[ticker] = round(float(val), 4)
            sources[ticker] = {"source": source_name, "at": at}


def fetch_live_prices(tickers, force=False):
    """Fetch live stock prices - Priority: XTB App/WS, Yahoo Finance, Finnhub fallback"""
    prices = {}
    sources = {}
    
    if not tickers:
        return prices, sources

    # Load local prices cache for fallback / fresh short-circuit
    cached_prices = {}
    cached_sources = {}
    cached_timestamps = {}
    cache_epoch = 0.0
    if os.path.exists(PRICES_CACHE_FILE):
        lock = FileLock(PRICES_CACHE_FILE + ".lock", timeout=3)
        with lock:
            try:
                with open(PRICES_CACHE_FILE, 'r', encoding='utf-8') as f:
                    cache_data = json.load(f)
                    cache_epoch = float(cache_data.get('fetched_at_epoch') or 0)
                    prices_section = cache_data.get('prices', {})
                    for k, v in prices_section.items():
                        if isinstance(v, dict):
                            cached_prices[k] = float(v.get('price', 0))
                            cached_sources[k] = v.get('source', 'Local Cache')
                            cached_timestamps[k] = v.get('at', '')
                        elif isinstance(v, (int, float)):
                            cached_prices[k] = float(v)
                            cached_sources[k] = 'Local Cache'
            except Exception as e:
                logger.warning(f"Error loading prices cache: {e}")

    if not force and cache_epoch and (time.time() - cache_epoch) < PRICES_CACHE_TTL and _prices_complete(cached_prices, tickers):
        at = _utc_now()
        for ticker in tickers:
            val = lookup_price(cached_prices, ticker)
            prices[ticker] = round(float(val), 4)
            src_name = cached_sources.get(ticker, "Local Cache")
            if src_name == "Local Cache":
                for alias in ticker_lookup_keys(ticker):
                    if cached_sources.get(alias):
                        src_name = cached_sources[alias]
                        break
            sources[ticker] = {
                "source": f"Cache ({src_name})",
                "at": cached_timestamps.get(ticker) or at
            }
        return prices, sources

    # 0. Try fresh XTB Live Sync Cache first (skipped on force=True)
    xtb_data = _load_xtb_app_sync(force=force)
    xtb_prices = xtb_data.get('prices', {}) if xtb_data else {}
    if isinstance(xtb_prices, dict) and xtb_prices:
        _fill_from_map(prices, sources, tickers, xtb_prices, "XTB App Sync")

    # 1. Try XTB WebSocket next. Broker mid prices are closest to XTB equity.
    remaining = [t for t in tickers if t not in prices]
    if remaining:
        try:
            xtb_keys = []
            key_to_ticker = {}
            for t in remaining:
                if t.endswith('.DE') or t.endswith('.EU'):
                    key = f"9_{t[:-3]}.DE_6"
                elif t.endswith('.PL'):
                    key = f"9_{t[:-3]}.PL_6"
                else:
                    clean_t = t.split('.')[0] if '.' in t else t
                    key = f"9_{clean_t}.US_6"
                xtb_keys.append(key)
                key_to_ticker[key] = t

            ws_prices = fetch_xtb_stock_prices(xtb_keys)
            ws_map = {key_to_ticker[k]: val for k, val in (ws_prices or {}).items() if k in key_to_ticker}
            _fill_from_map(prices, sources, remaining, ws_map, "XTB WebSocket")
        except Exception as e:
            logger.warning(f"[-] XTB WebSocket stock fetch error: {e}")

    # Whole-batch rule: if XTB filled every ticker, do not mix Yahoo last prints into the same map.
    if _prices_complete(prices, tickers):
        _write_prices_cache(prices, sources)
        return prices, sources

    # 2. Try Finnhub real-time quote API for missing tickers (e.g. MBGL, SPY, QQQ, or when XTB is unavailable)
    remaining = [t for t in tickers if t not in prices]
    if remaining:
        try:
            finnhub_data = finnhub_multi_fetch(remaining)
            _fill_from_map(prices, sources, remaining, finnhub_data, "Finnhub Live")
        except Exception as e:
            logger.warning(f"[-] Finnhub multi-fetch error: {e}")

    # 3. Yahoo Multi-Quote only for tickers XTB and Finnhub missed
    remaining = [t for t in tickers if t not in prices]
    if remaining:
        try:
            yahoo_data = get_yahoo_multi_prices(remaining, force=force)
            _fill_from_map(prices, sources, remaining, yahoo_data, "Yahoo Multi-Quote")
        except Exception as e:
            logger.warning(f"[-] Yahoo Multi-Quote fetch error: {e}")

    # 4. Optional Twelve Data fallback for any remaining tickers
    remaining = [t for t in tickers if t not in prices]
    if remaining and get_twelve_data_key():
        try:
            for t in list(remaining):
                td_price = twelve_data_fetch(t)
                if td_price is not None:
                    prices[t] = td_price
                    sources[t] = {"source": "Twelve Data", "at": _utc_now()}
        except Exception as e:
            logger.warning(f"[-] Twelve Data fallback error: {e}")

    # Save what we have; fill holes from disk cache. Do not walk tickers one-by-one
    # (Yahoo chart / yfinance .info / 5d history) — that freezes the UI for tens of seconds.
    _write_prices_cache(prices, sources)

    remaining = [t for t in tickers if t not in prices]
    if remaining:
        logger.info(f"Falling back to prices_cache.json for missing tickers: {remaining}")
        for ticker in remaining:
            if ticker in cached_prices and cached_prices[ticker] > 0:
                prices[ticker] = cached_prices[ticker]
                sources[ticker] = {
                    "source": f"Cache ({cached_sources.get(ticker, 'Unknown')})",
                    "at": cached_timestamps.get(ticker, _utc_now())
                }

    return prices, sources


def fetch_market_bundle(tickers, force=False):
    """Single lock so warmup and /prices never run two live fetches at once."""
    with _market_fetch_lock:
        prices, sources = fetch_live_prices(tickers, force=force)
        fx = fetch_fx_rates(force=force)
        return prices, sources, fx


def warmup_live_market_data(tickers, force=True):
    """Force-refresh XTB FX + stock prices. Used at dashboard process start."""
    tickers = [str(t).strip() for t in (tickers or []) if t]
    seen = set()
    ordered = []
    for t in tickers:
        key = t.upper()
        if key in seen:
            continue
        seen.add(key)
        ordered.append(t)
    for bench in ("SPY", "QQQ"):
        if bench not in seen:
            ordered.append(bench)
            seen.add(bench)
    prices, sources, fx = fetch_market_bundle(ordered, force=force) if ordered else ({}, {}, {})
    return {
        "prices": prices,
        "sources": sources,
        "fx": fx,
        "ticker_count": len(prices),
        "fx_sources": (fx or {}).get("sources", {}),
    }


def fetch_fundamentals(tickers):
    """FCF / market-cap / FCF-yield per ticker. Single home for fundamentals
    (used by server /api/valuation); price quoting lives in fetch_live_prices."""
    results = {}
    if not yf or not tickers:
        return results
    for ticker in tickers or []:
        try:
            # Clean ticker for yfinance
            yf_ticker = ticker.split('.')[0] if '.' in ticker else ticker
            t_obj = yf.Ticker(yf_ticker)
            info = t_obj.info
            fcf = info.get('freeCashflow')
            market_cap = info.get('marketCap')

            if not fcf:  # Fallback to financials
                cf = t_obj.cashflow
                if 'Free Cash Flow' in cf.index:
                    fcf = cf.loc['Free Cash Flow'].iloc[0]

            if fcf and market_cap:
                results[ticker] = {
                    'fcf': float(fcf),
                    'market_cap': float(market_cap),
                    'yield': round((float(fcf) / float(market_cap)) * 100, 2),
                }
        except Exception as exc:
            logger.warning(f"[-] Valuation error for {ticker}: {exc}")
    return results


# ---------------------------------------------------------------------------
# Post-close (daily snapshot) helpers - 2026-10-09
# The 22:15 Warsaw snapshot must be a true US-close value: official daily closes,
# USD/PLN at the close, and the xStation broker sync only if it was taken after
# that day's close. Used by daily_net_worth.py; the live dashboard path is untouched.
# ---------------------------------------------------------------------------
from datetime import date as _date, datetime as _datetime, timedelta as _timedelta
from zoneinfo import ZoneInfo as _ZoneInfo

US_EASTERN = _ZoneInfo("America/New_York")
WARSAW_TZ = _ZoneInfo("Europe/Warsaw")
US_CLOSE_HOUR = 16  # 16:00 New York = 22:00 Warsaw (21:00 in the DST-gap weeks)

# NYSE full-day closures (https://www.nyse.com/markets/hours-calendars). Extend yearly.
NYSE_HOLIDAYS = {
    # 2026
    "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25",
    "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
    # 2027
    "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31",
    "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
}
# 13:00 New York early closes
NYSE_EARLY_CLOSES = {"2026-11-27", "2026-12-24", "2027-11-26"}


def nyse_is_trading_day(day):
    d = _date.fromisoformat(str(day)[:10])
    return d.weekday() < 5 and d.isoformat() not in NYSE_HOLIDAYS


def us_close_datetime(day):
    """Aware datetime of the NYSE close for `day` (New York time, DST-aware)."""
    d = _date.fromisoformat(str(day)[:10])
    hour = 13 if d.isoformat() in NYSE_EARLY_CLOSES else US_CLOSE_HOUR
    return _datetime(d.year, d.month, d.day, hour, 0, tzinfo=US_EASTERN)


def _parse_ts(value):
    if not value:
        return None
    try:
        text = str(value).strip().replace("Z", "+00:00")
        dt = _datetime.fromisoformat(text)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=WARSAW_TZ)
        return dt
    except Exception:
        return None


def xtb_live_state_post_close(live_state, session_day):
    """(ok, reason): broker sync usable for the close only if taken after that day's
    US close and on the same New York date (i.e. before the next session opens)."""
    live_state = live_state or {}
    if not live_state.get("xtb_equity_pln"):
        return False, "no broker equity in xtb_live_state.json"
    at = _parse_ts(live_state.get("xtb_equity_at"))
    if at is None:
        return False, "broker sync has no timestamp"
    close_dt = us_close_datetime(session_day)
    at_ny = at.astimezone(US_EASTERN)
    at_waw = at.astimezone(WARSAW_TZ).isoformat(timespec="seconds")
    if at_ny < close_dt:
        return False, f"broker sync {at_waw} is before the {session_day} close"
    if at_ny.date().isoformat() != str(session_day)[:10]:
        return False, f"broker sync {at_waw} is not from {session_day}"
    return True, f"broker sync {at_waw} is after the {session_day} close"


def _yf_daily_close(ticker, session_day, close_dt):
    """(price, final, info) for one ticker's regular-session close on session_day."""
    d = _date.fromisoformat(session_day)
    t = yf.Ticker(ticker)
    hist = t.history(start=d - _timedelta(days=5), end=d + _timedelta(days=1),
                     interval="1d", auto_adjust=False, actions=False)
    if hist is None or hist.empty:
        return None, False, "no daily bars"
    bars = {idx.date().isoformat(): float(row["Close"]) for idx, row in hist.iterrows()}
    if session_day not in bars:
        return None, False, f"no {session_day} bar (last {max(bars)})"
    price = bars[session_day]
    meta = getattr(t, "history_metadata", None) or {}
    mkt_time = meta.get("regularMarketTime")
    final = True
    if mkt_time is not None:
        try:
            mt = mkt_time if hasattr(mkt_time, "tzinfo") else _datetime.fromtimestamp(int(mkt_time), tz=US_EASTERN)
            mt = mt.astimezone(US_EASTERN)
            if mt.date().isoformat() == session_day:
                # Final once the last regular-session print is at/after the close, or
                # 10+ min after the close with a print from the last 30 min (illiquid names).
                settled = _datetime.now(US_EASTERN) >= close_dt + _timedelta(minutes=10)
                final = mt >= close_dt or (settled and mt >= close_dt - _timedelta(minutes=30))
                rmp = meta.get("regularMarketPrice")
                if final and rmp:
                    price = float(rmp)  # official close print
        except Exception:
            pass
    return price, final, "yfinance 1d close"


def fetch_session_closes(tickers, session_day, max_workers=8):
    """Regular-session closes for session_day. Returns (prices, sources, not_final, missing)."""
    session_day = str(session_day)[:10]
    close_dt = us_close_datetime(session_day)
    prices, sources, not_final, missing = {}, {}, [], []
    if yf is None:
        return prices, sources, not_final, list(tickers)
    uniq = list(dict.fromkeys(tickers))
    with ThreadPoolExecutor(max_workers=min(max_workers, max(1, len(uniq)))) as pool:
        futs = {pool.submit(_yf_daily_close, t, session_day, close_dt): t for t in uniq}
        for fut in as_completed(futs):
            t = futs[fut]
            try:
                price, final, info = fut.result()
            except Exception as e:
                price, final, info = None, False, f"error {e}"
            if price is None or price <= 0:
                missing.append(t)
                logger.warning("close for %s %s missing: %s", t, session_day, info)
                continue
            prices[t] = round(price, 4)
            sources[t] = {"source": f"yfinance close {session_day}" + ("" if final else " (NOT FINAL)"),
                          "at": close_dt.astimezone(WARSAW_TZ).isoformat()}
            if not final:
                not_final.append(t)
    return prices, sources, not_final, missing


def fetch_fx_at_close(session_day):
    """USD/PLN and EUR/PLN at the US close (last 5m Yahoo bar before 16:00 New York).
    Returns fetch_fx_rates()-shaped dict (mid == broker; XTB values at its own bid,
    which is within the spread of this mid) or {} if unavailable."""
    session_day = str(session_day)[:10]
    close_dt = us_close_datetime(session_day)
    if yf is None:
        return {}
    d = _date.fromisoformat(session_day)
    rates, sources, stamps = {}, {}, {}
    for pair, cur in (("USDPLN=X", "usd"), ("EURPLN=X", "eur")):
        try:
            h = yf.Ticker(pair).history(start=d - _timedelta(days=1), end=d + _timedelta(days=2), interval="5m")
            if h is None or h.empty:
                continue
            h = h[h.index < close_dt]  # bar starting 15:55 NY closes at 16:00
            if h.empty:
                continue
            last_idx = h.index[-1]
            if (close_dt - last_idx).total_seconds() > 3600:
                logger.warning("%s: last bar %s is >1h before close", pair, last_idx)
                continue
            rates[cur] = float(h["Close"].iloc[-1])
            sources[cur] = f"Yahoo {pair} 5m bar at US close"
            stamps[cur] = (last_idx + _timedelta(minutes=5)).astimezone(WARSAW_TZ).isoformat()
        except Exception as e:
            logger.warning("FX close fetch %s failed: %s", pair, e)
    if "usd" not in rates or "eur" not in rates:
        return {}
    return {"mid": dict(rates), "broker": dict(rates), "ask": {}, "sources": sources, "timestamps": stamps}


# 2026-10-13: xStation "Total account value" converts USD (and EUR) positions + free cash
# to PLN at XTB's own conversion (bid) rate, which sits ~0.42% below the Yahoo/interbank
# mid used for the close model. Fitted from post-close broker-vs-model pairs in
# app_state.json snapshots (FX-adjusted): 06.10 -0.407%, 07.10 -0.398%, 10.10 -0.424%,
# 13.10 (xStation 67 097 vs model 67 481.10, USD/PLN 3.9301 -> 3.9247) -0.433%;
# intraday Tampermonkey syncs vs model at the same moment: -0.30..-0.38%.
# Applies to every XTB subaccount (PLN, USD, IKE) because all holdings are USD-quoted.
XTB_EQUITY_FX_HAIRCUT = 0.0042


def xtb_equity_fx_haircut_pln(fx_exposed_pln, haircut=XTB_EQUITY_FX_HAIRCUT):
    """PLN to subtract from a mid-FX XTB model to get the xStation-equivalent equity."""
    return round(float(fx_exposed_pln or 0) * haircut, 2)
