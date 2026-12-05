#!/usr/bin/env python3
"""Build AI-reconstructed net-worth snapshots for days without an official close.

Why: between 2026-08-25 and 2026-10-02 the daily close job did not run, so the
NW series has 22 holes. Holdings, cash and DadBond are known from snapshots;
stock prices and FX come from Yahoo (v8 chart, daily close / 5m bar at 15:55 NY).

Every entry produced here is marked:
    ai_generated: true
    xtb_source: "recon_ai_yahoo"
    recon_confidence: "high" | "medium"
    recon_note / recon_sources

They are NEVER written into dashboard/app_state.json. They live in
dashboard/nw_recon.json and are served read-only at /api/nw_recon, so the
dashboard can show them behind a switch.

Usage (from dashboard/):
    python build_nw_recon.py             # rebuild nw_recon.json
    python build_nw_recon.py --self-check # also verify against known closes
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.request
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
VAULT = os.path.dirname(SCRIPT_DIR)
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from holding_valuation import canonicalize_ticker, instrument_quote_currency  # noqa: E402

APP_STATE = os.path.join(SCRIPT_DIR, "app_state.json")
OUT_FILE = os.path.join(SCRIPT_DIR, "nw_recon.json")
COST_BASIS = os.path.join(SCRIPT_DIR, "cost_basis_pln.json")
SNAPSHOT_FILES = os.path.join(VAULT, "30_Finance", "Invest", "snapshots")

WARSAW = ZoneInfo("Europe/Warsaw")
NEW_YORK = ZoneInfo("America/New_York")
BELKA_RATE = 0.19
XTB_FX_HAIRCUT = 0.0042
SOURCE = "recon_ai_yahoo"
START = date(2026, 8, 25)
END = date(2026, 10, 2)


def _get(url: str) -> dict:
    last_exc = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            return json.load(urllib.request.urlopen(req, timeout=60))
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            if attempt < 2:
                time.sleep(2 + attempt * 3)
    raise last_exc


def price_on(day: str, series: dict[str, float]) -> tuple[float | None, str | None]:
    """Close on `day`, else the nearest earlier close (holiday / missing bar)."""
    if not series:
        return None, None
    if day in series:
        return series[day], day
    earlier = [d for d in series if d <= day]
    if earlier:
        used = max(earlier)
        return series[used], used
    later = [d for d in series if d >= day]
    if later:
        used = min(later)
        return series[used], used
    return None, None


def yahoo_symbol(ticker: str) -> str:
    t = canonicalize_ticker(ticker)
    return t[:-3] if t.endswith(".US") else t


def fetch_daily_closes(symbol: str, start: date, end: date) -> dict[str, float]:
    p1 = int(datetime.combine(start - timedelta(days=3), datetime.min.time(), tzinfo=ZoneInfo("UTC")).timestamp())
    p2 = int(datetime.combine(end + timedelta(days=2), datetime.min.time(), tzinfo=ZoneInfo("UTC")).timestamp())
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?period1={p1}&period2={p2}&interval=1d"
    payload = _get(url)
    result = (payload.get("chart") or {}).get("result") or []
    if not result:
        raise RuntimeError(f"no daily data for {symbol}: {(payload.get('chart') or {}).get('error')}")
    r = result[0]
    out: dict[str, float] = {}
    for ts, close in zip(r.get("timestamp") or [], (r.get("indicators", {}).get("quote") or [{}])[0].get("close") or []):
        if close is None:
            continue
        day = datetime.fromtimestamp(ts, ZoneInfo("UTC")).date().isoformat()
        out[day] = float(close)
    return out


def fetch_fx_five_minute(pair: str, start: date, end: date) -> dict[str, tuple[str, float]]:
    """date -> (bar timestamp ISO, rate) = last 5m bar starting before 16:00 New York."""
    p1 = int(datetime.combine(start - timedelta(days=1), datetime.min.time(), tzinfo=ZoneInfo("UTC")).timestamp())
    p2 = int(datetime.combine(end + timedelta(days=2), datetime.min.time(), tzinfo=ZoneInfo("UTC")).timestamp())
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{pair}?period1={p1}&period2={p2}&interval=5m"
    payload = _get(url)
    result = (payload.get("chart") or {}).get("result") or []
    if not result:
        return {}
    r = result[0]
    bars = []
    for ts, close in zip(r.get("timestamp") or [], (r.get("indicators", {}).get("quote") or [{}])[0].get("close") or []):
        if close is not None:
            bars.append((ts, float(close)))
    out: dict[str, tuple[str, float]] = {}
    for day in sorted({datetime.fromtimestamp(ts, ZoneInfo("UTC")).date() for ts, _ in bars}):
        close_dt = datetime.combine(day, datetime.min.time(), tzinfo=NEW_YORK).replace(hour=16)
        before = [(ts, c) for ts, c in bars if ts < close_dt.timestamp()]
        if not before:
            continue
        ts, c = before[-1]
        out[day.isoformat()] = (datetime.fromtimestamp(ts, ZoneInfo("UTC")).isoformat(), c)
    return out


def dadbond_value(app_state: dict, day: str) -> float:
    """Same formula as daily_net_worth.dadbond_value (compounding from each loanDb_v2 tx)."""
    inputs = app_state.get("inputs") or {}
    try:
        rate = float(inputs.get("loanRate") if inputs.get("loanRate") is not None else 7.0) / 100.0
    except (TypeError, ValueError):
        rate = 0.07
    target = date.fromisoformat(day[:10])
    total = 0.0
    for tx in app_state.get("loanDb_v2") or []:
        try:
            tx_day = date.fromisoformat(str(tx.get("date"))[:10])
            amount = float(tx.get("amount") or 0)
        except (TypeError, ValueError):
            continue
        if tx_day > target:
            continue
        grown = amount * (1.0 + rate) ** ((target - tx_day).days / 365.0)
        total += -grown if str(tx.get("type")) == "withdrawal" else grown
    return round(total, 2)


def load_extra_snapshots() -> list[dict]:
    """Snapshot files in 30_Finance/Invest/snapshots with holdings (fill the 08-20..08-29 hole)."""
    out = []
    if not os.path.isdir(SNAPSHOT_FILES):
        return out
    for name in sorted(os.listdir(SNAPSHOT_FILES)):
        if not name.endswith("_snapshot.json"):
            continue
        try:
            with open(os.path.join(SNAPSHOT_FILES, name), encoding="utf-8") as f:
                data = json.load(f)
        except Exception:
            continue
        if data.get("stocks") and data.get("date"):
            out.append(data)
    return out


def pick_source(day: str, snaps: list[dict]) -> tuple[dict | None, str]:
    """Latest snapshot with holdings on that day, else the latest one before it."""
    same = [s for s in snaps if str(s.get("date", ""))[:10] == day and s.get("stocks")]
    if same:
        return max(same, key=lambda s: s["date"]), "same_day"
    before = [s for s in snaps if str(s.get("date", ""))[:10] < day and s.get("stocks")]
    if before:
        return max(before, key=lambda s: s["date"]), "previous"
    return None, "none"


def pick_row(day: str, snaps: list[dict]) -> tuple[dict | None, str]:
    """Latest any-type snapshot on that day (cash / free funds), else latest before."""
    same = [s for s in snaps if str(s.get("date", ""))[:10] == day]
    if same:
        return max(same, key=lambda s: s["date"]), "same_day"
    before = [s for s in snaps if str(s.get("date", ""))[:10] < day]
    if before:
        return max(before, key=lambda s: s["date"]), "previous"
    return None, "none"


def load_cost_lots() -> dict:
    try:
        with open(COST_BASIS, encoding="utf-8") as f:
            return (json.load(f) or {}).get("lots") or {}
    except Exception:
        return {}


def build_day(day: str, app_state: dict, snaps: list[dict], lots: dict,
              price_cache: dict[str, dict[str, float]], fx_usd: dict, fx_eur: dict) -> dict:
    src, src_kind = pick_source(day, snaps)
    row, row_kind = pick_row(day, snaps)
    if src is None or row is None:
        raise RuntimeError(f"{day}: no holdings/cash source")

    usd = fx_usd.get(day)
    eur = fx_eur.get(day)
    usdpln = round(usd[1], 6) if usd else None
    eurpln = round(eur[1], 6) if eur else None
    if usdpln is None:
        raise RuntimeError(f"{day}: no USD/PLN")

    stocks = []
    portfolio_pln = 0.0
    tr_value = 0.0
    price_fallbacks = []
    for raw in src.get("stocks") or []:
        ticker = canonicalize_ticker(raw.get("ticker") or "")
        if not ticker:
            continue
        quote = instrument_quote_currency(ticker)
        price, price_day = price_on(day, price_cache.get(ticker) or {})
        if price is None:
            raise RuntimeError(f"{day}: no price for {ticker}")
        if price_day != day:
            price_fallbacks.append(f"{ticker} z {price_day}")
        fx = usdpln if quote == "USD" else eurpln if quote == "EUR" else 1.0
        shares = float(raw.get("shares") or 0)
        sub = str(raw.get("subaccount") or "").upper()
        gross = round(shares * price * fx, 2)

        lot = lots.get(f"{sub}:{ticker}")
        entry = raw.get("avg_price")
        if sub == "TRADE REPUBLIC":
            cost = round(shares * float(entry or 0), 2)
        elif lot and abs(float(lot.get("shares") or -1) - shares) < 1e-6:
            cost = round(float(lot.get("cost_pln") or 0), 2)
        else:
            cost = round(shares * float(entry or 0) * fx, 2)

        stocks.append({
            "ticker": ticker,
            "shares": shares,
            "price": round(price, 4),
            "entry_price": entry,
            "currency": quote,
            "subaccount": sub,
            "tech": bool(raw.get("tech")),
            "fx_rate": fx,
            "native_value": round(shares * price, 2),
            "pln_value": gross,
            "cost_basis": cost,
            "profit": round(gross - cost, 2),
            "profit_pln": round(gross - cost, 2),
        })
        portfolio_pln += gross
        if sub == "TRADE REPUBLIC":
            tr_value += gross

    portfolio_pln = round(portfolio_pln, 2)
    tr_value = round(tr_value, 2)
    free_usd = float(row.get("free_usd") or 0)
    free_ike = float(row.get("free_ike") or 0)
    free_pln = float(row.get("free_pln") or 0)
    free_eur = float(row.get("free_eur") or 0)
    free_pln_total = round(free_usd * usdpln + free_eur * (eurpln or 0) + free_pln + free_ike, 2)

    xtb_model = round(portfolio_pln - tr_value + free_pln_total, 2)
    xtb = round(xtb_model - xtb_model * XTB_FX_HAIRCUT, 2)
    cash = round(float(row.get("cash") or 0), 2)
    loan = dadbond_value(app_state, day)
    total = round(cash + xtb + tr_value + loan, 2)

    taxable = sum(st["profit_pln"] for st in stocks if st["subaccount"] != "IKE")
    belka = round(max(0.0, taxable) * BELKA_RATE, 2)
    cost_basis_pln = round(sum(st["cost_basis"] for st in stocks), 2)

    notes = []
    confidence = "high"
    if src_kind != "same_day":
        confidence = "medium"
        notes.append(f"sklad portfela z {str(src.get('date'))[:16]} (ostatni zapis przed ta data)")
    if row_kind != "same_day":
        confidence = "medium"
        notes.append(f"gotowka z {str(row.get('date'))[:16]} (ostatni zapis przed ta data)")
    if day == "2026-08-25":
        notes.append("gotowka 1341,84 z 24.08; 26.08 pokazuje 3163,69 (+1821,85 wplyw) - dokladna data tylko z eksportu MM")
        confidence = "medium"
    if day in ("2026-09-24", "2026-09-25"):
        notes.append("w dniu byly transakcje; uzyto ostatniego zapisu dnia")
    if not usd or not eur:
        notes.append("FX czesciowo z dziennego close (brak 5m)")
    if price_fallbacks:
        notes.append("cena z poprzedniego zamkniecia dla: " + ", ".join(price_fallbacks))
    if not notes:
        notes.append("sklad i gotowka z zapisu tego samego dnia")

    return {
        "date": f"{day}T22:15:00+02:00",
        "total": total,
        "total_real": round(total - belka, 2),
        "loan": loan,
        "xtb": xtb,
        "xtb_model": xtb_model,
        "xtb_model_net_fx": xtb_model,
        "xtb_net_fx": xtb,
        "xtb_fx_haircut_pln": round(xtb_model * XTB_FX_HAIRCUT, 2),
        "xtb_fx_haircut_rate": XTB_FX_HAIRCUT,
        "belka_tax": belka,
        "total_after_fx_fee": total,
        "tr": tr_value,
        "cash": cash,
        "cash_usd": 0.0,
        "cash_eur": 0.0,
        "free_usd": round(free_usd, 2),
        "free_eur": round(free_eur, 2),
        "free_pln": round(free_pln, 2),
        "free_ike": round(free_ike, 2),
        "usdpln": usdpln,
        "eurpln": eurpln,
        "portfolio_pln": portfolio_pln,
        "cost_basis_pln": cost_basis_pln,
        "profit_pln": round(portfolio_pln - cost_basis_pln, 2),
        "stocks": stocks,
        "xtb_source": SOURCE,
        "ai_generated": True,
        "recon_confidence": confidence,
        "recon_note": "; ".join(notes),
        "recon_sources": {
            "holdings": str(src.get("date"))[:16],
            "cash": str(row.get("date"))[:16],
            "prices": "Yahoo v8 daily close",
            "fx": f"Yahoo USDPLN=X 5m {usd[0]}" if usd else "brak",
            "dadbond": "formula loanDb_v2",
        },
    }


def self_check(app_state: dict, snaps: list[dict], lots: dict,
               price_cache: dict, fx_usd: dict, fx_eur: dict) -> dict:
    """Rebuild known closes with the same method and report the error."""
    out = []
    for snap in app_state.get("snapshots") or []:
        if not str(snap.get("xtb_source", "")).startswith("daily_close"):
            continue
        day = str(snap.get("date"))[:10]
        try:
            recon = build_day(day, app_state, snaps, lots, price_cache, fx_usd, fx_eur)
        except Exception as exc:  # noqa: BLE001
            out.append({"date": day, "error": str(exc)})
            continue
        diff = round(recon["total"] - float(snap.get("total") or 0), 2)
        model_total = round(float(snap.get("cash") or 0) + float(snap.get("xtb_model") or snap.get("xtb") or 0)
                            + float(snap.get("tr") or 0) + float(snap.get("loan") or 0), 2)
        diff_model = round(recon["total"] - model_total, 2)
        out.append({
            "date": day,
            "recon_total": recon["total"],
            "actual_total": snap.get("total"),
            "diff_pln": diff,
            "diff_pct": round(diff / float(snap.get("total") or 1) * 100, 3),
            "actual_model_total": model_total,
            "diff_vs_model_pln": diff_model,
            "diff_vs_model_pct": round(diff_model / model_total * 100, 3) if model_total else None,
            "confidence": recon["recon_confidence"],
        })
    return {"rows": out}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--self-check", action="store_true", help="verify the method against existing closes")
    parser.add_argument("--start", default=START.isoformat())
    parser.add_argument("--end", default=END.isoformat())
    args = parser.parse_args()

    with open(APP_STATE, encoding="utf-8") as f:
        app_state = json.load(f)

    snaps = list(app_state.get("snapshots") or []) + load_extra_snapshots()
    snaps.sort(key=lambda s: str(s.get("date")))
    lots = load_cost_lots()

    start = date.fromisoformat(args.start)
    end = date.fromisoformat(args.end)
    known = {str(s.get("date"))[:10] for s in app_state.get("snapshots") or []
             if str(s.get("xtb_source", "")).startswith("daily_close")}

    days = []
    cur = start
    while cur <= end:
        if cur.weekday() < 5 and cur.isoformat() not in known:
            days.append(cur.isoformat())
        cur += timedelta(days=1)

    # Yahoo: prices for every ticker held in the window, FX 5m (fallback: daily close)
    data_end = max([end] + [date.fromisoformat(str(s.get("date"))[:10]) for s in snaps
                            if str(s.get("date"))[:10]])
    tickers = sorted({canonicalize_ticker(s.get("ticker") or "")
                      for snap in snaps if str(snap.get("date"))[:10] <= data_end.isoformat()
                      for s in (snap.get("stocks") or []) if s.get("ticker")})
    price_cache: dict[str, dict[str, float]] = {}
    for t in tickers:
        try:
            price_cache[t] = fetch_daily_closes(yahoo_symbol(t), start, data_end)
        except Exception as exc:  # noqa: BLE001
            print(f"[warn] prices {t}: {exc}")

    fx_usd = fetch_fx_five_minute("USDPLN=X", start, data_end)
    fx_eur = fetch_fx_five_minute("EURPLN=X", start, data_end)
    daily_usd = fetch_daily_closes("PLN=X", start, data_end)
    daily_eur = fetch_daily_closes("EURPLN=X", start, data_end)
    for day in days:
        fx_usd.setdefault(day, ("daily close", daily_usd[day]) if day in daily_usd else None)
        fx_eur.setdefault(day, ("daily close", daily_eur[day]) if day in daily_eur else None)
    fx_usd = {k: v for k, v in fx_usd.items() if v}
    fx_eur = {k: v for k, v in fx_eur.items() if v}

    built, errors = [], []
    for day in days:
        try:
            built.append(build_day(day, app_state, snaps, lots, price_cache, fx_usd, fx_eur))
        except Exception as exc:  # noqa: BLE001
            errors.append({"date": day, "error": str(exc)})

    payload = {
        "generated": datetime.now(WARSAW).isoformat(),
        "generated_by": "build_nw_recon.py (AI reconstruction, OpenCode)",
        "ai_generated": True,
        "method": ("holdings i gotowka ze snapshotow tego samego dnia (fallback: ostatni wczesniejszy); "
                   "ceny = Yahoo v8 daily close; USD/PLN i EUR/PLN = Yahoo 5m, bar 15:55 NY; "
                   "DadBond = formuła loanDb_v2 (1+7%)^(dni/365); XTB = model - 0,42% haircut FX"),
        "not_written_to_app_state": True,
        "start": start.isoformat(),
        "end": end.isoformat(),
        "days_count": len(built),
        "days": built,
        "errors": errors,
    }
    if args.self_check:
        payload["self_check"] = self_check(app_state, snaps, lots, price_cache, fx_usd, fx_eur)

    with open(OUT_FILE, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)

    print(f"[ok] {len(built)} dni -> {OUT_FILE}")
    for e in errors:
        print(f"[err] {e['date']}: {e['error']}")
    if args.self_check:
        rows = [r for r in payload["self_check"]["rows"] if "diff_pln" in r]
        if rows:
            diffs = sorted(abs(r["diff_pln"]) for r in rows)
            print(f"[self-check] n={len(rows)} mediana {diffs[len(diffs)//2]:.2f} PLN, max {diffs[-1]:.2f} PLN")
            for r in rows:
                print(f"  {r['date']} recon {r['recon_total']:>10.2f} vs actual {r['actual_total']:>10.2f} "
                      f"diff {r['diff_pln']:>+8.2f} ({r['diff_pct']:>+6.3f}%) | vs model "
                      f"{r['diff_vs_model_pln']:>+8.2f} ({r['diff_vs_model_pct']:>+6.3f}%) {r['confidence']}")
        errs = [r for r in payload["self_check"]["rows"] if "error" in r]
        for r in errs:
            print(f"  [err] {r['date']}: {r['error']}")
    return 0 if not errors else 1


if __name__ == "__main__":
    raise SystemExit(main())
