import datetime
import glob
import json
import os
import re
import tempfile
import threading
import time
from zoneinfo import ZoneInfo
from filelock import FileLock

from holding_valuation import canonicalize_ticker, coerce_cost_currency, normalize_quote_price

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
HOLDINGS_FILE = os.path.join(SCRIPT_DIR, "holdings.json")
PORTFOLIO_DATA_FILE = os.path.join(SCRIPT_DIR, "portfolio_data.json")
APP_STATE_FILE = os.path.join(SCRIPT_DIR, "app_state.json")
HEALTH_FILE = os.path.join(SCRIPT_DIR, "health_cognition.json")

VALID_CURRENCIES = {"USD", "EUR", "PLN"}
VALID_SUBACCOUNTS = {"USD", "EUR", "PLN", "IKE", "TRADE REPUBLIC"}
VALID_LOAN_OWNERS = {"Person A", "Person B"}
VALID_LOAN_TYPES = {"deposit", "withdrawal"}

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MONTH_RE = re.compile(r"^\d{4}-\d{2}$")

DEFAULT_HOLDINGS = [
    {"ticker": "GOOGL", "shares": 4.9645, "avg_price": 195.53, "currency": "USD", "subaccount": "PLN", "tech": True},
    {"ticker": "GOOGL", "shares": 10.1662, "avg_price": 260.07, "currency": "USD", "subaccount": "USD", "tech": True},
    {"ticker": "AXP", "shares": 0.9479, "avg_price": 335.41, "currency": "USD", "subaccount": "USD", "tech": False},
    {"ticker": "CI", "shares": 1.9115, "avg_price": 282.49, "currency": "USD", "subaccount": "USD", "tech": False},
    {"ticker": "GM", "shares": 5.0687, "avg_price": 85.00, "currency": "USD", "subaccount": "USD", "tech": False},
    {"ticker": "NVDA", "shares": 9.9495, "avg_price": 181.53, "currency": "USD", "subaccount": "USD", "tech": True},
    {"ticker": "PWR", "shares": 1.9956, "avg_price": 564.49, "currency": "USD", "subaccount": "USD", "tech": False},
    {"ticker": "LLY", "shares": 1.0346, "avg_price": 911.04, "currency": "USD", "subaccount": "USD", "tech": False},
    {"ticker": "PANW", "shares": 3.5556, "avg_price": 156.29, "currency": "USD", "subaccount": "USD", "tech": True},
    {"ticker": "CME", "shares": 4.0794, "avg_price": 245.13, "currency": "USD", "subaccount": "USD", "tech": False},
    {"ticker": "SNPS", "shares": 1.5642, "avg_price": 408.94, "currency": "USD", "subaccount": "USD", "tech": True},
    {"ticker": "ANET", "shares": 3.2306, "avg_price": 147.16, "currency": "USD", "subaccount": "USD", "tech": True},
    {"ticker": "SPGI", "shares": 1.2797, "avg_price": 409.9563, "currency": "USD", "subaccount": "IKE", "tech": False},
    {"ticker": "MBGL", "shares": 1.2797, "avg_price": 0.01, "currency": "USD", "subaccount": "IKE", "tech": False},
    {"ticker": "LLY", "shares": 0.0157, "avg_price": 995.4886, "currency": "USD", "subaccount": "TRADE REPUBLIC", "tech": False},
    {"ticker": "ANET", "shares": 0.479, "avg_price": 124.06, "currency": "USD", "subaccount": "TRADE REPUBLIC", "tech": True},
]

DEFAULT_APP_STATE = {
    "version": 1,
    "inputs": {
        "cash": 3574.87,
        "cash_usd": 0.0,
        "cash_eur": 0.0,
        "free_usd": 22.68,
        "free_eur": 0.0,
        "free_pln": 0.0,
        "free_ike": 20.51,
        "free_tr": 0.0,
        "xtb_card": 1.21,
        "usdpln": 3.7248,
        "investment": 53570.4,
    },
    "cashProfile": {
        "locked": True,
        "bank_pln": 3574.87,
        "free_pln": 0.0,
        "free_ike": 20.51,
    },
    "loanDb_v2": [],
    "snapshots": [],
    "scholarshipDb": [],
    "budgetDefaults": {"renta": 1800.43, "hurdleRate": 11.50},
    "budgetData_v2": {},
    "taxOverrides": {},
}


def load_json_file(path, default=None, use_lock=False):
    if use_lock:
        lock = FileLock(str(path) + ".lock", timeout=10)
        with lock:
            try:
                with open(path, "r", encoding="utf-8") as handle:
                    return json.load(handle)
            except (FileNotFoundError, json.JSONDecodeError, OSError):
                return default
    try:
        with open(path, "r", encoding="utf-8") as handle:
            return json.load(handle)
    except (FileNotFoundError, json.JSONDecodeError, OSError):
        return default


def atomic_write_json(path, data):
    directory = os.path.dirname(path) or "."
    fd, tmp_path = tempfile.mkstemp(
        prefix=os.path.basename(path) + ".",
        suffix=".tmp",
        dir=directory,
        text=True,
    )
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(data, handle, indent=2, ensure_ascii=False)
            handle.write("\n")
        os.replace(tmp_path, path)
    except Exception:
        try:
            os.remove(tmp_path)
        except OSError:
            pass
        raise


def _copy_holdings(holdings):
    return [dict(item) for item in holdings]


def _deep_copy_json(data):
    return json.loads(json.dumps(data))


def _coerce_number(value, field_name, minimum=None):
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Invalid {field_name}: {value}") from exc
    if minimum is not None and number < minimum:
        raise ValueError(f"{field_name} must be at least {minimum}")
    return number


def _coerce_int(value, field_name, minimum=None):
    try:
        number = int(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Invalid {field_name}: {value}") from exc
    if minimum is not None and number < minimum:
        raise ValueError(f"{field_name} must be at least {minimum}")
    return number


def _coerce_bool(value):
    return bool(value)


def _coerce_string(value, field_name, allow_empty=False):
    text = "" if value is None else str(value).strip()
    if not allow_empty and not text:
        raise ValueError(f"{field_name} is required")
    return text


def normalize_holding(item):
    if not isinstance(item, dict):
        raise ValueError("Each holding must be an object")

    ticker = canonicalize_ticker(item.get("ticker", ""))
    if not ticker:
        raise ValueError("Ticker is required")

    shares = _coerce_number(item.get("shares", 0), "shares", minimum=0)
    if shares <= 0:
        raise ValueError("shares must be greater than 0")

    avg_price = _coerce_number(item.get("avg_price", 0), "avg_price", minimum=0)

    raw_currency = str(item.get("currency", "USD")).strip().upper() or "USD"
    if raw_currency not in VALID_CURRENCIES:
        raise ValueError(f"Unsupported currency: {raw_currency}")

    subaccount = str(item.get("subaccount", raw_currency)).strip().upper() or raw_currency
    if subaccount not in VALID_SUBACCOUNTS:
        raise ValueError(f"Unsupported subaccount: {subaccount}")
    # US names labeled PLN are USD cost, except Trade Republic (avg is PLN/share).
    currency = coerce_cost_currency(ticker, raw_currency, avg_price, subaccount)

    # TRADE REPUBLIC lots are genuinely PLN-denominated (broker truth in
    # xtb_cache) - never coerce those to USD.
    if subaccount == "TRADE REPUBLIC" and raw_currency == "PLN":
        currency = "PLN"

    out = {
        "ticker": ticker,
        "shares": shares,
        "avg_price": avg_price,
        "currency": currency,
        "subaccount": subaccount,
        "tech": bool(item.get("tech", False)),
        "quality": str(item.get("quality", "")).strip().upper(),
    }
    # Static file: shares + cost basis only. Live prices are NEVER stored
    # here - fetch at read time via price_sources.fetch_live_prices.
    # Incoming current_price / market_value fields are dropped silently.
    return out


def normalize_holdings(items):
    if not isinstance(items, list):
        raise ValueError("Holdings payload must be a list")
    normalized = [normalize_holding(item) for item in items if isinstance(item, dict) and "ticker" in item]
    return _drop_ike_lots_mirrored_on_pln(normalized)


def _holding_lot_key(item):
    return (
        item.get("ticker"),
        round(float(item.get("shares") or 0), 4),
        round(float(item.get("avg_price") or 0), 4),
    )


def _drop_ike_lots_mirrored_on_pln(holdings):
    """Drop PLN copies of the same IKE lot (SPGI was stored twice)."""
    ike_keys = {
        _holding_lot_key(item)
        for item in holdings
        if str(item.get("subaccount") or "").upper() == "IKE"
    }
    out = []
    for item in holdings:
        sub = str(item.get("subaccount") or "").upper()
        if sub == "PLN" and _holding_lot_key(item) in ike_keys:
            continue
        out.append(item)
    return out


def normalize_inputs(data):
    if not isinstance(data, dict):
        raise ValueError("inputs must be an object")

    out = {}
    for field in ("cash", "cash_usd", "cash_eur", "free_usd", "free_eur", "free_pln", "free_ike", "free_tr", "xtb_card", "loan", "usdpln", "eurpln", "usd", "pln", "ike", "eur", "investment", "tr", "loanRate", "xtbCalibOffset", "trCalibOffset", "xtbBrokerEquityPLN"):
        if field in data:
            out[field] = _coerce_number(data[field], field)

    if "xtbBrokerEquitySource" in data:
        out["xtbBrokerEquitySource"] = _coerce_string(data.get("xtbBrokerEquitySource"), "xtbBrokerEquitySource", allow_empty=True)
    if "xtbBrokerEquityAt" in data:
        out["xtbBrokerEquityAt"] = _coerce_string(data.get("xtbBrokerEquityAt"), "xtbBrokerEquityAt", allow_empty=True)
    if "cash_source" in data:
        out["cash_source"] = _coerce_string(data.get("cash_source"), "cash_source", allow_empty=True)
    if "cash_updated_at" in data:
        out["cash_updated_at"] = _coerce_int(data["cash_updated_at"], "cash_updated_at", minimum=0)

    if "last_updated" in data:
        out["last_updated"] = _coerce_int(data["last_updated"], "last_updated", minimum=0)
    page = _xtb_page_header()
    equity = out.get("xtbBrokerEquityPLN")
    if page and isinstance(equity, (int, float)):
        header, ike = page
        if equity > header and abs((equity - header) - ike) < 1.5:
            out["xtbBrokerEquityPLN"] = round(header, 2)
    return out


_XTB_HEADER_CACHE = {"mtime": None, "value": None}


def _xtb_page_header():
    """Naglowek Total value i saldo IKE z ostatniego zrzutu xStation."""
    path = os.path.join(SCRIPT_DIR, "xtb_live_state.json")
    try:
        mtime = os.stat(path).st_mtime_ns
    except OSError:
        return None
    if _XTB_HEADER_CACHE["mtime"] == mtime:
        return _XTB_HEADER_CACHE["value"]
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, ValueError):
        value = None
    else:
        parts = data.get("equity_parts") if isinstance(data, dict) else None
        value = None
        if isinstance(parts, dict):
            try:
                header = float(parts.get("header_total"))
                ike = float(parts.get("ike_total") or 0)
            except (TypeError, ValueError):
                header = ike = 0
            if header > 500 and ike > 100:
                value = (header, ike)
    _XTB_HEADER_CACHE["mtime"] = mtime
    _XTB_HEADER_CACHE["value"] = value
    return value


def _subtract_inflated_xtb(snapshot, xtb, delta, header=None):
    for key in ("xtb", "xtb_gross", "xtb_net_fx", "xtb_broker_equity"):
        value = snapshot.get(key)
        if not isinstance(value, (int, float)) or abs(value - xtb) >= 1.5:
            continue
        snapshot[key] = round(header, 2) if header is not None else round(value - delta, 2)
    for key in ("total", "total_real", "total_after_fx_fee", "total_working", "xtb_broker_model_diff"):
        value = snapshot.get(key)
        if isinstance(value, (int, float)):
            snapshot[key] = round(value - delta, 2)
    return snapshot


def undo_double_counted_xtb_ike(snapshot):
    """Cofa zapis v1.4.15, ktory doliczyl IKE do naglowka xStation.

    Naglowek strony juz zawiera IKE (total konta PLN = My Trades + IKE).
    Poprawny naglowek zostaje. Dopasowanie: equity = naglowek + saldo IKE.
    """
    xtb = snapshot.get("xtb")
    if not isinstance(xtb, (int, float)) or xtb <= 500:
        return snapshot
    page = _xtb_page_header()
    if page:
        header, ike = page
        if xtb > header and abs((xtb - header) - ike) < 1.5:
            return _subtract_inflated_xtb(snapshot, xtb, round(xtb - header, 2), header)
    model = snapshot.get("xtb_model")
    ike_native = snapshot.get("xtb_ike_native")
    if not all(isinstance(value, (int, float)) for value in (model, ike_native)):
        return snapshot
    if ike_native < 100 or model < 1000 or xtb < model:
        return snapshot
    residual = xtb - model - ike_native
    if not (100 <= residual <= 900):
        return snapshot
    return _subtract_inflated_xtb(snapshot, xtb, round(float(ike_native), 2))


def normalize_loan_tx(item):
    if not isinstance(item, dict):
        raise ValueError("Each loan transaction must be an object")

    owner = _coerce_string(item.get("owner"), "owner")
    if owner not in VALID_LOAN_OWNERS:
        raise ValueError(f"Unsupported owner: {owner}")

    loan_type = _coerce_string(item.get("type"), "type")
    if loan_type not in VALID_LOAN_TYPES:
        raise ValueError(f"Unsupported loan type: {loan_type}")

    date_value = _coerce_string(item.get("date"), "date")
    if not DATE_RE.match(date_value):
        raise ValueError(f"Invalid loan date: {date_value}")

    amount = _coerce_number(item.get("amount"), "amount", minimum=0)
    if amount <= 0:
        raise ValueError("amount must be greater than 0")

    return {
        "owner": owner,
        "date": date_value,
        "amount": amount,
        "type": loan_type,
        "isDividend": _coerce_bool(item.get("isDividend", False)),
    }


def normalize_loan_db(items):
    if not isinstance(items, list):
        raise ValueError("loanDb_v2 must be a list")
    return [normalize_loan_tx(item) for item in items]


def normalize_snapshot_stock(item):
    if not isinstance(item, dict):
        raise ValueError("Each snapshot stock must be an object")
    ticker = _coerce_string(item.get("ticker"), "ticker").upper()
    currency = str(item.get("currency", "USD")).strip().upper() or "USD"
    subaccount = str(item.get("subaccount", currency)).strip().upper() or currency
    stock = {
        "ticker": ticker,
        "shares": _coerce_number(item.get("shares", 0), "shares", minimum=0),
        "price": _coerce_number(item.get("price", 0), "price", minimum=0),
        "entry_price": _coerce_number(item.get("entry_price", 0), "entry_price", minimum=0),
        "currency": currency,
        "subaccount": subaccount,
        "tech": bool(item.get("tech", False)),
        "fx_rate": _coerce_number(item.get("fx_rate", 0), "fx_rate", minimum=0),
        "native_value": _coerce_number(item.get("native_value", 0), "native_value", minimum=0),
        "pln_value": _coerce_number(item.get("pln_value", 0), "pln_value", minimum=0),
        "cost_basis": _coerce_number(item.get("cost_basis", 0), "cost_basis", minimum=0),
        "profit": _coerce_number(item.get("profit", 0), "profit"),
        "profit_pln": _coerce_number(item.get("profit_pln", 0), "profit_pln"),
        # null = N/A (placeholder cost e.g. MBGL 0.01) - do not coerce to 0
        "profit_pct": None if item.get("profit_pct") in (None, "") else _coerce_number(item.get("profit_pct"), "profit_pct"),
    }
    if item.get("cost_basis_reliable") is not None:
        stock["cost_basis_reliable"] = bool(item.get("cost_basis_reliable"))
    if item.get("fx_rate_net") not in (None, ""):
        stock["fx_rate_net"] = _coerce_number(item.get("fx_rate_net"), "fx_rate_net", minimum=0)
    if item.get("pln_value_net_fx") not in (None, ""):
        stock["pln_value_net_fx"] = _coerce_number(item.get("pln_value_net_fx"), "pln_value_net_fx", minimum=0)
    if item.get("fx_fee_pln") not in (None, ""):
        stock["fx_fee_pln"] = _coerce_number(item.get("fx_fee_pln"), "fx_fee_pln", minimum=0)
    return stock


def normalize_snapshot(item):
    if not isinstance(item, dict):
        raise ValueError("Each snapshot must be an object")

    snapshot_date = _coerce_string(item.get("date"), "date")
    snapshot = {
        "date": snapshot_date,
        "total": _coerce_number(item.get("total", 0), "total"),
        "total_real": _coerce_number(item.get("total_real", 0), "total_real"),
        "loan": _coerce_number(item.get("loan", 0), "loan"),
        "xtb": _coerce_number(item.get("xtb", 0), "xtb"),
        "tr": _coerce_number(item.get("tr", 0), "tr"),
        "cash": _coerce_number(item.get("cash", 0), "cash"),
        "cash_usd": _coerce_number(item.get("cash_usd", 0), "cash_usd"),
        "cash_eur": _coerce_number(item.get("cash_eur", 0), "cash_eur"),
        "usdpln": _coerce_number(item.get("usdpln", 1), "usdpln", minimum=0),
        "eurpln": _coerce_number(item.get("eurpln", 1), "eurpln", minimum=0),
        "investment": _coerce_number(item.get("investment", 0), "investment"),
        "portfolio_pln": _coerce_number(item.get("portfolio_pln", 0), "portfolio_pln"),
        "cost_basis_pln": _coerce_number(item.get("cost_basis_pln", 0), "cost_basis_pln"),
        "profit_pln": _coerce_number(item.get("profit_pln", 0), "profit_pln"),
        "stocks": [normalize_snapshot_stock(stock) for stock in item.get("stocks", [])],
        "expected_return": None if item.get("expected_return") in (None, "") else _coerce_number(item.get("expected_return"), "expected_return"),
    }
    optional_fields = (
        "xtb_gross", "xtb_net_fx", "xtb_fx_fee", "xtb_model", "xtb_model_net_fx",
        "total_after_fx_fee", "belka_tax",
        "xtb_usd_native", "xtb_eur_native", "xtb_pln_native", "usdpln_net", "eurpln_net",
        "free_usd", "free_eur", "free_pln", "free_ike", "free_tr", "total_working",
        "xtb_ike_native",
    )
    for field in optional_fields:
        if item.get(field) not in (None, ""):
            snapshot[field] = _coerce_number(item.get(field), field, minimum=0)
    if item.get("xtb_broker_equity") not in (None, ""):
        snapshot["xtb_broker_equity"] = _coerce_number(item.get("xtb_broker_equity"), "xtb_broker_equity", minimum=0)
    if item.get("xtb_broker_model_diff") not in (None, ""):
        snapshot["xtb_broker_model_diff"] = _coerce_number(item.get("xtb_broker_model_diff"), "xtb_broker_model_diff")
    if item.get("xtb_source") not in (None, ""):
        snapshot["xtb_source"] = _coerce_string(item.get("xtb_source"), "xtb_source", allow_empty=True)
    if item.get("expected_return_timeframe") not in (None, ""):
        snapshot["expected_return_timeframe"] = item.get("expected_return_timeframe")
    return undo_double_counted_xtb_ike(snapshot)



COST_BASIS_OVERRIDES_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cost_basis_overrides.json")


def apply_spinoff_cost_overrides(snapshot, path=None):
    """2026-10-29: server-side safety net for cost_basis_overrides.json (spin-off SPGI->MBGL,
    Form 8937). Same rule as js/app.js applyCostBasisOverride and build_cost_basis_pln.apply_overrides:
    only when the snapshot still carries pre-spin cost (parent ~pre_spin_cost_pln, child ~0) and shares match.
    Only cost/profit fields change; values/totals are untouched."""
    try:
        with open(path or COST_BASIS_OVERRIDES_PATH, encoding="utf-8") as f:
            rules = (json.load(f) or {}).get("spinoffs") or []
    except (OSError, ValueError):
        return snapshot
    stocks = snapshot.get("stocks") or []
    key = lambda s: "%s:%s" % (str(s.get("subaccount") or "").upper(), str(s.get("ticker") or "").upper())
    for r in rules:
        try:
            base = float(r["pre_spin_cost_pln"]); tol = float(r.get("tolerance_pln", 1.0)); sh = float(r["shares"])
        except (KeyError, TypeError, ValueError):
            continue
        par = next((s for s in stocks if key(s) == r.get("parent")), None)
        ch = next((s for s in stocks if key(s) == r.get("child")), None)
        if not par or abs(float(par.get("shares") or 0) - sh) > 1e-4 or abs(float(par.get("cost_basis") or 0) - base) > tol:
            continue
        if ch and (abs(float(ch.get("shares") or 0) - sh * float(r.get("ratio", 1.0))) > 1e-4 or float(ch.get("cost_basis") or 0) > 1.0):
            continue
        for s, pct in ((par, r["parent_pct"]), (ch, r["child_pct"])):
            if not s:
                continue
            cost = round(base * float(pct), 2)
            val = float(s.get("pln_value") or 0)
            s["cost_basis"] = cost
            s["profit"] = s["profit_pln"] = round(val - cost, 2)
            s["profit_pct"] = round((val - cost) / cost * 100, 2) if cost > 0 else None
            s["cost_basis_reliable"] = True
    return snapshot

def normalize_snapshots(items):
    if not isinstance(items, list):
        raise ValueError("snapshots must be a list")
    return [normalize_snapshot(item) for item in items]


def normalize_scholarship_entry(item):
    if not isinstance(item, dict):
        raise ValueError("Each scholarship entry must be an object")
    entry = {
        "startYear": _coerce_int(item.get("startYear"), "startYear", minimum=2000),
        "amount": _coerce_number(item.get("amount", 0), "amount", minimum=0),
    }
    if item.get("endMonth"):
        entry["endMonth"] = str(item.get("endMonth"))
    # Optional mid-year rate change (2026-11-12: 1500 -> 1100 from 2028-11).
    if item.get("amountAfterFrom") and item.get("amountAfter") not in (None, ""):
        entry["amountAfter"] = _coerce_number(item.get("amountAfter"), "amountAfter", minimum=0)
        entry["amountAfterFrom"] = str(item.get("amountAfterFrom"))
    return entry


def normalize_scholarship_db(items):
    if not isinstance(items, list):
        raise ValueError("scholarshipDb must be a list")
    deduped = {}
    for item in items:
        entry = normalize_scholarship_entry(item)
        if entry["amount"] <= 0:
            raise ValueError("Scholarship amount must be greater than 0")
        deduped[entry["startYear"]] = entry
    return [deduped[year] for year in sorted(deduped)]


def normalize_budget_defaults(data):
    if not isinstance(data, dict):
        raise ValueError("budgetDefaults must be an object")
    renta = data.get("renta", DEFAULT_APP_STATE["budgetDefaults"]["renta"])
    hurdle = data.get("hurdleRate", DEFAULT_APP_STATE["budgetDefaults"].get("hurdleRate", 11.50))
    return {
        "renta": _coerce_number(renta, "renta", minimum=0),
        "hurdleRate": _coerce_number(hurdle, "hurdleRate", minimum=0),
    }


def normalize_budget_entry(item):
    if not isinstance(item, dict):
        raise ValueError("Each budget entry must be an object")

    normalized = {
        "otherIncome": _coerce_number(item.get("otherIncome", 0), "otherIncome"),
        "otherDesc": _coerce_string(item.get("otherDesc", ""), "otherDesc", allow_empty=True),
        "expenses": _coerce_number(item.get("expenses", 0), "expenses", minimum=0),
    }
    if "renta" in item:
        normalized["renta"] = _coerce_number(item["renta"], "renta", minimum=0)
    if "stypendium" in item:
        normalized["stypendium"] = _coerce_number(item["stypendium"], "stypendium", minimum=0)
    return normalized


def normalize_budget_data(data):
    if not isinstance(data, dict):
        raise ValueError("budgetData_v2 must be an object")

    normalized = {}
    for key, value in data.items():
        month_key = _coerce_string(key, "budget month key")
        if not MONTH_RE.match(month_key):
            raise ValueError(f"Invalid budget month key: {month_key}")
        normalized[month_key] = normalize_budget_entry(value)
    return {month: normalized[month] for month in sorted(normalized)}


def normalize_tax_overrides(data):
    if not isinstance(data, dict):
        raise ValueError("taxOverrides must be an object")
    out = {}
    for key, value in data.items():
        year_str = _coerce_string(key, "taxOverride year key")
        if not year_str.isdigit() or len(year_str) != 4:
            raise ValueError(f"Invalid taxOverride year: {year_str}")
        out[year_str] = _coerce_number(value, f"taxOverride for {year_str}")
    return out


def normalize_cash_profile(data):
    if not isinstance(data, dict):
        raise ValueError("cashProfile must be an object")
    out = {
        "locked": bool(data.get("locked", False)),
        "bank_pln": _coerce_number(data.get("bank_pln", 0), "bank_pln", minimum=0),
        "free_pln": _coerce_number(data.get("free_pln", 0), "free_pln", minimum=0),
        "free_ike": _coerce_number(data.get("free_ike", 0), "free_ike", minimum=0),
    }
    for field in ("free_usd", "free_eur", "free_tr", "xtb_card", "cash_usd", "cash_eur"):
        if field in data and data[field] is not None:
            out[field] = _coerce_number(data[field], field, minimum=0)
    return out


def _sync_cash_profile_from_inputs(state):
    """Keep cashProfile numbers aligned with inputs.

    locked only blocks XTB/DEFAULTS overwrites. User-facing fields (Liquid Cash
    and broker free cash) live in inputs; stale bank_pln / free_usd must not
    resurrect after a JSON or UI edit.
    """
    if not isinstance(state, dict):
        return state
    inputs = state.get("inputs")
    profile = state.get("cashProfile")
    if not isinstance(inputs, dict) or not isinstance(profile, dict):
        return state
    field_map = (
        ("bank_pln", "cash"),
        ("cash_usd", "cash_usd"),
        ("cash_eur", "cash_eur"),
        ("free_usd", "free_usd"),
        ("free_eur", "free_eur"),
        ("free_pln", "free_pln"),
        ("free_ike", "free_ike"),
        ("free_tr", "free_tr"),
        ("xtb_card", "xtb_card"),
    )
    synced = dict(profile)
    changed = False
    for profile_key, input_key in field_map:
        if input_key in inputs and inputs[input_key] is not None:
            if synced.get(profile_key) != inputs[input_key]:
                synced[profile_key] = inputs[input_key]
                changed = True
    if not changed:
        return state
    try:
        state["cashProfile"] = normalize_cash_profile(synced)
    except ValueError:
        state["cashProfile"] = synced
    return state


APP_STATE_NORMALIZERS = {
    "inputs": normalize_inputs,
    "cashProfile": normalize_cash_profile,
    "loanDb_v2": normalize_loan_db,
    "snapshots": normalize_snapshots,
    "scholarshipDb": normalize_scholarship_db,
    "budgetDefaults": normalize_budget_defaults,
    "budgetData_v2": normalize_budget_data,
    "taxOverrides": normalize_tax_overrides,
}


def holdings_from_portfolio_data(data):
    stocks = data.get("stocks") if isinstance(data, dict) else None
    if not isinstance(stocks, list):
        return []

    holdings = []
    for stock in stocks:
        shares = float(stock.get("shares", 0) or 0)
        cost_basis = float(stock.get("cost_basis", 0) or 0)
        avg_price = (cost_basis / shares) if shares else float(stock.get("avg_price", 0) or 0)
        try:
            holdings.append(
                normalize_holding(
                    {
                        "ticker": stock.get("ticker"),
                        "shares": shares,
                        "avg_price": avg_price,
                        "currency": stock.get("currency", "USD"),
                        "subaccount": stock.get("subaccount", "USD"),
                        "tech": stock.get("tech", False),
                        "quality": stock.get("quality", "--"),
                    }
                )
            )
        except ValueError:
            continue
    return holdings


def _load_holdings_with_source_unlocked(holdings_path=HOLDINGS_FILE, portfolio_data_path=PORTFOLIO_DATA_FILE):
    raw_holdings = load_json_file(holdings_path)
    if isinstance(raw_holdings, list):
        return normalize_holdings(raw_holdings), "holdings.json"

    legacy_holdings = []
    if os.path.exists(portfolio_data_path):
        portfolio_lock = FileLock(str(portfolio_data_path) + ".lock", timeout=10)
        with portfolio_lock:
            legacy_holdings = holdings_from_portfolio_data(load_json_file(portfolio_data_path, {}))
    if legacy_holdings:
        return legacy_holdings, "portfolio_data.json"

    return _copy_holdings(DEFAULT_HOLDINGS), "defaults"


def load_holdings_with_source(holdings_path=HOLDINGS_FILE, portfolio_data_path=PORTFOLIO_DATA_FILE):
    lock = FileLock(str(holdings_path) + ".lock", timeout=10)
    with lock:
        return _load_holdings_with_source_unlocked(holdings_path, portfolio_data_path)


def load_holdings(holdings_path=HOLDINGS_FILE, portfolio_data_path=PORTFOLIO_DATA_FILE):
    return load_holdings_with_source(holdings_path, portfolio_data_path)[0]


def save_holdings(holdings, holdings_path=HOLDINGS_FILE):
    lock = FileLock(str(holdings_path) + ".lock", timeout=10)
    with lock:
        normalized = normalize_holdings(holdings)
        atomic_write_json(holdings_path, normalized)
        return normalized


def _load_app_state_unlocked(app_state_path=APP_STATE_FILE):
    raw_state = load_json_file(app_state_path, {})
    state = _deep_copy_json(DEFAULT_APP_STATE)
    if not isinstance(raw_state, dict):
        return state

    for key, normalizer in APP_STATE_NORMALIZERS.items():
        if key not in raw_state:
            continue
        try:
            state[key] = normalizer(raw_state[key])
        except ValueError:
            continue
    return _sync_cash_profile_from_inputs(state)


# app_state.json is ~1 MB and every load re-parses + re-normalizes all 151
# snapshots (~30 ms). The nightly job and /api polls hit it often, so keep the
# last normalized state in memory, keyed by (mtime_ns, size). Any write -
# save_app_state or the cron - bumps mtime and invalidates the entry. Tests
# monkeypatch the path, so the key includes the absolute path too.
_APP_STATE_CACHE = {"key": None, "state": None}
_APP_STATE_CACHE_LOCK = threading.Lock()


def _app_state_cache_key(app_state_path):
    try:
        st = os.stat(app_state_path)
    except OSError:
        return None
    return (os.path.abspath(app_state_path), st.st_mtime_ns, st.st_size)


def _invalidate_app_state_cache():
    with _APP_STATE_CACHE_LOCK:
        _APP_STATE_CACHE["key"] = None
        _APP_STATE_CACHE["state"] = None


def load_app_state(app_state_path=APP_STATE_FILE):
    key = _app_state_cache_key(app_state_path)
    if key is not None:
        with _APP_STATE_CACHE_LOCK:
            cached_key = _APP_STATE_CACHE["key"]
            cached_state = _APP_STATE_CACHE["state"]
        if cached_state is not None and cached_key == key:
            # Callers read or project-app_state (deep copy); treat as read-only.
            return cached_state

    lock = FileLock(str(app_state_path) + ".lock", timeout=10)
    with lock:
        state = _load_app_state_unlocked(app_state_path)

    if key is not None:
        with _APP_STATE_CACHE_LOCK:
            _APP_STATE_CACHE["key"] = key
            _APP_STATE_CACHE["state"] = state
    return state


SNAPSHOT_VIEW_MODES = ("daily", "weekly", "monthly", "quarterly", "yearly")
SNAPSHOT_PAYLOAD_MODES = SNAPSHOT_VIEW_MODES + ("overview", "full")


def _parse_snapshot_date(value):
    text = str(value or "")[:10]
    if len(text) < 10:
        return None
    try:
        return datetime.date.fromisoformat(text)
    except ValueError:
        return None


def snapshot_period_key(snap, mode):
    """Bucket key for a snapshot: calendar day, ISO week, month, quarter, or year."""
    parsed = _parse_snapshot_date((snap or {}).get("date"))
    if parsed is None:
        return None
    mode = str(mode or "").strip().lower()
    if mode == "daily":
        return parsed.isoformat()
    if mode == "weekly":
        iso = parsed.isocalendar()
        return f"{iso.year:04d}-W{iso.week:02d}"
    if mode == "monthly":
        return f"{parsed.year:04d}-{parsed.month:02d}"
    if mode == "quarterly":
        quarter = (parsed.month - 1) // 3 + 1
        return f"{parsed.year:04d}-Q{quarter}"
    if mode == "yearly":
        return f"{parsed.year:04d}"
    return None


def _is_daily_close_snapshot(snap) -> bool:
    """Official post-close snapshots (SSOT) win over intraday/live ones."""
    return str((snap or {}).get("xtb_source") or "").startswith("daily_close")


MORNING_PC_SOURCE = "Fable Manual XTB Capture (Tampermonkey)"


def _is_morning_pc_window(snap) -> bool:
    """Morning PC capture (03:20-05:45 local) = previous US session close."""
    snap = snap or {}
    if str(snap.get("xtb_source") or "") != MORNING_PC_SOURCE:
        return False
    hhmm = str(snap.get("date") or "")[11:16]
    return "03:20" <= hhmm <= "05:45"


def _first_morning_pc_dates(snapshots):
    """Date strings of the first morning PC capture per calendar day."""
    first = {}
    for snap in snapshots or []:
        if isinstance(snap, dict) and _is_morning_pc_window(snap):
            date = str(snap.get("date") or "")
            day = date[:10]
            if day not in first or date < first[day]:
                first[day] = date
    return set(first.values())


def _is_close_snapshot(snap, morning_dates=None) -> bool:
    """daily_close* snapshots or the first morning PC capture of the day."""
    if _is_daily_close_snapshot(snap):
        return True
    if morning_dates is None:
        return _is_morning_pc_window(snap)
    return str((snap or {}).get("date") or "") in morning_dates


def newest_snapshot_per_period(snapshots, mode):
    """Keep the newest snapshot in each period bucket, oldest period first."""
    mode = str(mode or "monthly").strip().lower()
    if mode == "full":
        return [snap for snap in (snapshots or []) if isinstance(snap, dict)]
    if mode not in SNAPSHOT_VIEW_MODES:
        mode = "monthly"
    by_period = {}
    morning_dates = _first_morning_pc_dates(snapshots)
    for snap in snapshots or []:
        if not isinstance(snap, dict):
            continue
        key = snapshot_period_key(snap, mode)
        if not key:
            continue
        date = str(snap.get("date") or "")
        previous = by_period.get(key)
        # Later calendar day wins; on the same day the official daily_close
        # beats an intraday/live snapshot (SSOT: never intraday numbers).
        rank = (date[:10], 1 if _is_close_snapshot(snap, morning_dates) else 0, date)
        prev_rank = None
        if previous is not None:
            prev_date = str(previous.get("date") or "")
            prev_rank = (prev_date[:10], 1 if _is_close_snapshot(previous, morning_dates) else 0, prev_date)
        if previous is None or (prev_rank is not None and rank > prev_rank):
            by_period[key] = snap
    return [by_period[key] for key in sorted(by_period)]


def newest_snapshot_per_month(snapshots):
    """Keep the newest snapshot from each calendar month, oldest month first."""
    return newest_snapshot_per_period(snapshots, "monthly")


def overview_snapshots(snapshots, recent_daily_days=95):
    """Keep monthly closes plus daily closes within recent_daily_days of latest snapshot."""
    daily = newest_snapshot_per_period(snapshots, "daily")
    if not daily:
        return []
    by_date = {}
    for snap in newest_snapshot_per_period(snapshots, "monthly"):
        key = str(snap.get("date") or "")
        if key:
            by_date[key] = snap
    latest_day = _parse_snapshot_date(daily[-1].get("date"))
    cutoff = (latest_day - datetime.timedelta(days=int(recent_daily_days))) if latest_day else None
    for snap in daily:
        parsed_day = _parse_snapshot_date(snap.get("date"))
        if cutoff is not None and parsed_day is not None and parsed_day < cutoff:
            continue
        key = str(snap.get("date") or "")
        if key:
            by_date[key] = snap
    return sorted(
        by_date.values(),
        key=lambda snap: (str(snap.get("date") or "")[:10], str(snap.get("date") or "")),
    )


def project_app_state(state, snapshots_mode="monthly"):
    """Return a client payload. View modes do not mutate stored history."""
    if not isinstance(state, dict):
        return {"snapshots": []}
    mode = str(snapshots_mode or "monthly").strip().lower()
    if mode not in SNAPSHOT_PAYLOAD_MODES:
        mode = "monthly"
    projected = {
        key: _deep_copy_json(val)
        for key, val in state.items()
        if key != "snapshots"
    }
    raw_snaps = state.get("snapshots") or []
    if mode == "full":
        selected = [snap for snap in raw_snaps if isinstance(snap, dict)]
        projected["snapshots"] = _deep_copy_json(selected)
    elif mode == "overview":
        selected = overview_snapshots(raw_snaps)
        last_idx = len(selected) - 1
        compact = []
        for idx, snap in enumerate(selected):
            if idx == last_idx:
                compact.append(_deep_copy_json(snap))
            else:
                compact.append({k: _deep_copy_json(v) for k, v in snap.items() if k != "stocks"})
        projected["snapshots"] = compact
    else:
        selected = newest_snapshot_per_period(raw_snaps, mode)
        projected["snapshots"] = _deep_copy_json(selected)
    return projected


def upsert_snapshots(existing, incoming, replace_day=None):
    existing = [item for item in (existing or []) if isinstance(item, dict)]
    if incoming is None:
        incoming_list = []
    elif isinstance(incoming, list):
        incoming_list = incoming
    else:
        incoming_list = [incoming]
    incoming_list = [apply_spinoff_cost_overrides(normalize_snapshot(item)) for item in incoming_list]

    if replace_day:
        day = str(replace_day)[:10]
        morning_dates = _first_morning_pc_dates(existing)
        # Never wipe the official post-close snapshot for the day, even when
        # a manual price refresh asks to replace today's snapshots.
        existing = [
            snap for snap in existing
            if str(snap.get("date") or "")[:10] != day or _is_close_snapshot(snap, morning_dates)
        ]

    by_date = {str(snap.get("date") or ""): snap for snap in existing if snap.get("date")}
    for snap in incoming_list:
        by_date[snap["date"]] = snap
    return sorted(by_date.values(), key=lambda snap: str(snap.get("date") or ""))


def delete_snapshots_by_date(existing, dates):
    if dates is None:
        date_list = []
    elif isinstance(dates, list):
        date_list = dates
    else:
        date_list = [dates]
    drop = {str(item) for item in date_list if item}
    if not drop:
        return list(existing or [])
    return [snap for snap in (existing or []) if str(snap.get("date") or "") not in drop]


def _sync_inputs_cash_from_latest_snapshot(state, upserted_snapshots):
    """Persist cash fields from an upserted newest snapshot into inputs for future snapshots."""
    if not isinstance(state, dict) or upserted_snapshots is None:
        return state
    snaps = state.get("snapshots") or []
    if not snaps:
        return state
    incoming_list = upserted_snapshots if isinstance(upserted_snapshots, list) else [upserted_snapshots]
    upserted_dates = {
        str(item.get("date") or "")
        for item in incoming_list
        if isinstance(item, dict) and item.get("date")
    }
    if not upserted_dates:
        return state
    latest = snaps[-1]
    if not isinstance(latest, dict) or str(latest.get("date") or "") not in upserted_dates:
        return state
    inputs = state.get("inputs")
    if not isinstance(inputs, dict):
        return state
    changed = False
    for key in ("cash", "cash_usd", "cash_eur"):
        if key in latest and latest[key] is not None:
            new_val = float(latest[key])
            if inputs.get(key) != new_val:
                inputs[key] = new_val
                changed = True
    if changed:
        inputs["cash_updated_at"] = int(time.time() * 1000)
        inputs["cash_source"] = "snapshot"
    return state


def save_app_state(updates, app_state_path=APP_STATE_FILE):
    if not isinstance(updates, dict):
        raise ValueError("App state payload must be an object")

    payload = dict(updates)
    snapshot_upsert = payload.pop("snapshot_upsert", None)
    snapshot_delete = payload.pop("snapshot_delete", None)
    snapshot_replace_day = payload.pop("snapshot_replace_day", None)

    lock = FileLock(str(app_state_path) + ".lock", timeout=10)
    with lock:
        state = _load_app_state_unlocked(app_state_path)
        for key, value in payload.items():
            if key == "version":
                continue
            normalizer = APP_STATE_NORMALIZERS.get(key)
            if normalizer is None:
                raise ValueError(f"Unsupported app state key: {key}")
            normalized_val = normalizer(value)
            if key == "inputs":
                prev_inputs = state.get("inputs") if isinstance(state.get("inputs"), dict) else {}
                prev_cash_ts = prev_inputs.get("cash_updated_at")
                new_cash_ts = normalized_val.get("cash_updated_at")
                if (
                    isinstance(prev_cash_ts, int)
                    and prev_cash_ts > 0
                    and "cash" in prev_inputs
                    and (not isinstance(new_cash_ts, int) or new_cash_ts < prev_cash_ts)
                ):
                    normalized_val["cash"] = prev_inputs["cash"]
                    normalized_val["cash_updated_at"] = prev_cash_ts
                    if "cash_source" in prev_inputs:
                        normalized_val["cash_source"] = prev_inputs["cash_source"]
            state[key] = normalized_val

        if snapshot_delete is not None:
            state["snapshots"] = delete_snapshots_by_date(state.get("snapshots") or [], snapshot_delete)
        if snapshot_upsert is not None or snapshot_replace_day is not None:
            state["snapshots"] = upsert_snapshots(
                state.get("snapshots") or [],
                snapshot_upsert,
                replace_day=snapshot_replace_day,
            )
            if snapshot_upsert is not None:
                state = _sync_inputs_cash_from_latest_snapshot(state, snapshot_upsert)

        state = _sync_cash_profile_from_inputs(state)
        atomic_write_json(app_state_path, state)
        # Bump the in-memory cache entry even if mtime/size collide.
        _invalidate_app_state_cache()
        # Backup hygiene on real saves only - tests write to tmp paths and
        # must never prune the live backup directory.
        if os.path.abspath(app_state_path) == os.path.abspath(APP_STATE_FILE):
            try:
                prune_net_worth_backups(os.path.join(SCRIPT_DIR, "net_worth_backup"))
            except Exception:
                pass
        return state


def normalize_health_entry(item):
    if not isinstance(item, dict):
        raise ValueError("Each health entry must be an object")
    
    date_val = _coerce_string(item.get("date"), "date")
    if not DATE_RE.match(date_val):
        raise ValueError(f"Invalid health date format: {date_val}")
        
    return {
        "date": date_val,
        "sleep_duration": _coerce_number(item.get("sleep_duration", 0), "sleep_duration", minimum=0),
        "deep_sleep": _coerce_number(item.get("deep_sleep", 0), "deep_sleep", minimum=0),
        "sleep_quality": _coerce_int(item.get("sleep_quality", 0), "sleep_quality", minimum=0),
        "caffeine_mg": _coerce_number(item.get("caffeine_mg", 0), "caffeine_mg", minimum=0),
        "caffeine_cutoff": _coerce_number(item.get("caffeine_cutoff", 0), "caffeine_cutoff", minimum=0),
        "screen_gap": _coerce_number(item.get("screen_gap", 0), "screen_gap", minimum=0),
        "unprocessed_diet_pct": _coerce_number(item.get("unprocessed_diet_pct", 0), "unprocessed_diet_pct", minimum=0),
        "exercise_min": _coerce_number(item.get("exercise_min", 0), "exercise_min", minimum=0),
        "focus": _coerce_int(item.get("focus", 0), "focus", minimum=0),
        "clarity": _coerce_int(item.get("clarity", 0), "clarity", minimum=0),
        "notes": _coerce_string(item.get("notes", ""), "notes", allow_empty=True)
    }


def normalize_health_db(items):
    if not isinstance(items, list):
        raise ValueError("Health database payload must be a list")
    normalized = [normalize_health_entry(item) for item in items]
    return sorted(normalized, key=lambda x: x["date"])


def load_health_logs(health_path=HEALTH_FILE):
    lock = FileLock(str(health_path) + ".lock", timeout=10)
    with lock:
        raw_logs = load_json_file(health_path, [])
        if not isinstance(raw_logs, list):
            return []
        try:
            return normalize_health_db(raw_logs)
        except ValueError:
            return []


def save_health_logs(logs, health_path=HEALTH_FILE):
    lock = FileLock(str(health_path) + ".lock", timeout=10)
    with lock:
        normalized = normalize_health_db(logs)
        atomic_write_json(health_path, normalized)
        return normalized


def prune_net_worth_backups(backup_dir, max_recent_days=14):
    """Keep daily backups for max_recent_days, weekly/monthly for older dates, and explicitly referenced files."""
    if not os.path.exists(backup_dir):
        return []
    files = glob.glob(os.path.join(backup_dir, "net_worth_backup_*.json"))
    parsed = []
    for f in files:
        bn = os.path.basename(f)
        m = re.search(r"net_worth_backup_(\d{4}-\d{2}-\d{2})(?:T(\d{2}-\d{2}-\d{2}))?", bn)
        if m:
            date_str = m.group(1)
            time_str = m.group(2) or "00-00-00"
            try:
                dt = datetime.datetime.strptime(f"{date_str} {time_str}", "%Y-%m-%d %H-%M-%S")
                parsed.append((dt, f))
            except ValueError:
                continue
    if not parsed:
        return []
    parsed.sort(key=lambda x: x[0])
    now = datetime.datetime.now()
    cutoff = now - datetime.timedelta(days=max_recent_days)

    kept = set()
    explicit_keep = {
        "net_worth_backup_2026-09-13T07-18-50.json",
        "net_worth_backup_2026-08-30T13-29-01.json",
        "net_worth_backup_2026-10-03T05-50-04.json",  # 2026-10-03 restore after Hermes wipe
    }
    for dt, f in parsed:
        if os.path.basename(f) in explicit_keep:
            kept.add(f)

    # 1. Daily for recent days (keep latest per day)
    recent = [x for x in parsed if x[0].date() >= cutoff.date()]
    by_day = {}
    for dt, f in recent:
        by_day[dt.date()] = f
    for f in by_day.values():
        kept.add(f)

    # 2. Older: weekly and monthly
    older = [x for x in parsed if x[0].date() < cutoff.date()]
    by_week = {}
    by_month = {}
    for dt, f in older:
        w = f"{dt.year}-W{dt.isocalendar().week:02d}"
        m = f"{dt.year}-{dt.month:02d}"
        by_week[w] = f
        by_month[m] = f

    for f in by_week.values():
        kept.add(f)
    for f in by_month.values():
        kept.add(f)

    if parsed:
        kept.add(parsed[0][1])

    removed = []
    for dt, f in parsed:
        if f not in kept:
            try:
                os.remove(f)
                removed.append(f)
            except OSError:
                pass
    return removed


NET_WORTH_BACKUP_KEYS = (
    "snapshots",
    "inputs",
    "cashProfile",
    "loanDb_v2",
    "scholarshipDb",
    "budgetDefaults",
    "budgetData_v2",
    "taxOverrides",
)


def write_net_worth_backup(state=None, backup_dir=None, when=None, prune=True):
    """Write a full app_state backup JSON to net_worth_backup/ and optionally prune old backups."""
    warsaw = ZoneInfo("Europe/Warsaw")
    if when is None:
        when = datetime.datetime.now(warsaw)
    elif when.tzinfo is None:
        when = when.replace(tzinfo=warsaw)
    else:
        when = when.astimezone(warsaw)

    if state is None:
        state = load_app_state()
    if backup_dir is None:
        backup_dir = os.path.join(SCRIPT_DIR, "net_worth_backup")

    payload = {k: state[k] for k in NET_WORTH_BACKUP_KEYS if isinstance(state, dict) and k in state}
    if "snapshots" not in payload:
        payload["snapshots"] = (state or {}).get("snapshots") or []

    os.makedirs(backup_dir, exist_ok=True)
    stamp = when.strftime("%Y-%m-%dT%H-%M-%S")
    out_path = os.path.join(backup_dir, f"net_worth_backup_{stamp}.json")
    atomic_write_json(out_path, payload)
    if prune:
        try:
            prune_net_worth_backups(backup_dir)
        except Exception:
            pass
    return out_path