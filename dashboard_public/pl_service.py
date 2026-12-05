"""Orchestrate parsers + P/L engine + analytics for dashboard API endpoints.

Ledger parse is cached against statement file mtimes so repeated /api/pl calls
stay cheap. Valuation always uses current holdings + spot FX.
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from typing import Any, Iterable, Mapping

from analytics import compute_analytics
from benchmark_data import get_benchmark_history
from data_store import atomic_write_json, load_app_state, load_holdings
from holding_valuation import lookup_price
from parse_tr_statements import parse_tr_from_dirs
from parse_xtb_statements import compare_open_vs_holdings, parse_xtb_statements, statement_search_dirs
from pl_engine import FxTable, PLEngine
from price_sources import fetch_fx_rates, fetch_live_prices

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
STATE_DIR = os.path.join(SCRIPT_DIR, "xtb_statements")
LEDGER_CACHE = os.path.join(SCRIPT_DIR, "pl_ledger_cache.json")
PL_CACHE = os.path.join(SCRIPT_DIR, "pl_cache.json")
LEDGER_VERSION = 3


def _files_fingerprint(state_dir: str) -> dict[str, dict[str, float]]:
    meta: dict[str, dict[str, float]] = {}
    for directory in statement_search_dirs(state_dir):
        tag = os.path.basename(os.path.normpath(directory)) or "dir"
        try:
            names = os.listdir(directory)
        except OSError:
            continue
        for name in names:
            if name.startswith("_"):
                continue
            lower = name.lower()
            if not lower.endswith((".xlsx", ".csv", ".txt")):
                continue
            path = os.path.join(directory, name)
            try:
                stat = os.stat(path)
                meta[f"{tag}/{name}"] = {"size": float(stat.st_size), "mtime": float(stat.st_mtime)}
            except OSError:
                continue
    return meta


def load_ledger(state_dir: str = STATE_DIR, *, force: bool = False) -> dict[str, Any]:
    fingerprint = _files_fingerprint(state_dir)
    if not force and os.path.exists(LEDGER_CACHE):
        try:
            with open(LEDGER_CACHE, "r", encoding="utf-8") as handle:
                cached = json.load(handle)
            if (
                cached.get("version") == LEDGER_VERSION
                and cached.get("fingerprint") == fingerprint
                and "xtb" in cached
                and "tr" in cached
            ):
                return cached
        except Exception:
            pass

    dirs = statement_search_dirs(state_dir)
    xtb = parse_xtb_statements(dirs)
    tr = parse_tr_from_dirs(dirs)
    payload = {
        "version": LEDGER_VERSION,
        "fingerprint": fingerprint,
        "parsed_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "xtb": xtb,
        "tr": tr,
    }
    try:
        atomic_write_json(LEDGER_CACHE, payload)
    except Exception as exc:
        print(f"[-] pl ledger cache write failed: {exc}")
    return payload


def _build_realized_detail(
    ledger: dict[str, Any],
    by_ticker: dict[str, float],
) -> list[dict[str, Any]]:
    """Return per-ticker realized detail list enriched from ledger closed positions."""
    xtb = ledger.get("xtb") or {}
    tr = ledger.get("tr") or {}
    all_closed: list[dict[str, Any]] = list(xtb.get("closed_positions") or []) + list(tr.get("closed_positions") or [])

    ticker_meta: dict[str, dict[str, Any]] = {}
    for pos in all_closed:
        ticker = pos.get("ticker")
        if not ticker:
            continue
        if ticker not in ticker_meta:
            ticker_meta[ticker] = {
                "name": pos.get("instrument", ticker),
                "trades": 0,
                "volume_sold": 0.0,
                "first_close": None,
                "last_close": None,
                "subaccounts": set(),
            }
        m = ticker_meta[ticker]
        m["trades"] += 1
        m["volume_sold"] = round(m["volume_sold"] + float(pos.get("volume") or 0), 6)
        raw_date = str(pos.get("close_time") or pos.get("date") or "")[:10]
        if raw_date:
            if m["first_close"] is None or raw_date < m["first_close"]:
                m["first_close"] = raw_date
            if m["last_close"] is None or raw_date > m["last_close"]:
                m["last_close"] = raw_date
        sub = pos.get("subaccount")
        if sub:
            m["subaccounts"].add(sub)

    result: list[dict[str, Any]] = []
    for ticker, pln in by_ticker.items():
        meta = ticker_meta.get(ticker, {})
        result.append({
            "ticker": ticker,
            "realized_pln": round(float(pln), 2),
            "name": meta.get("name", ticker),
            "trades": meta.get("trades", 0),
            "volume_sold": meta.get("volume_sold", 0.0),
            "first_close": meta.get("first_close"),
            "last_close": meta.get("last_close"),
            "subaccounts": sorted(meta.get("subaccounts", set())),
        })
    # Sort: profits descending, losses ascending by absolute value
    profits = sorted([r for r in result if r["realized_pln"] > 0], key=lambda x: x["realized_pln"], reverse=True)
    losses = sorted([r for r in result if r["realized_pln"] <= 0], key=lambda x: x["realized_pln"])
    return profits + losses


def _cash_balances_pln(state: dict[str, Any], usdpln: float, eurpln: float) -> float:
    inputs = (state or {}).get("inputs") or {}
    profile = (state or {}).get("cashProfile") or {}
    free_usd = float(inputs.get("free_usd") or 0)
    free_eur = float(inputs.get("free_eur") or 0)
    free_pln = float(profile.get("free_pln") or inputs.get("free_pln") or 0)
    free_ike = float(profile.get("free_ike") or inputs.get("free_ike") or 0)
    free_tr = float(inputs.get("free_tr") or 0)
    return free_usd * usdpln + free_eur * eurpln + free_pln + free_ike + free_tr


def load_holding_prices(tickers: Iterable[str] | None = None, *, force: bool = False) -> dict[str, float]:
    prices: dict[str, float] = {}

    # 1. Fallback / fast bootstrap from local portfolio_data.json
    pdata_path = os.path.join(SCRIPT_DIR, "portfolio_data.json")
    if os.path.exists(pdata_path):
        try:
            with open(pdata_path, "r", encoding="utf-8") as handle:
                pdata = json.load(handle)
            for item in pdata.get("stocks") or []:
                t = item.get("ticker")
                px = item.get("price")
                if t and px:
                    try:
                        val = float(px)
                        if val > 0:
                            prices[t] = val
                    except (ValueError, TypeError):
                        pass
        except Exception:
            pass

    # 2. Fallback from prices_live.json
    plive_path = os.path.join(SCRIPT_DIR, "prices_live.json")
    if os.path.exists(plive_path):
        try:
            with open(plive_path, "r", encoding="utf-8") as handle:
                plive = json.load(handle)
            for t, px in (plive.get("prices") or {}).items():
                if t and px and t not in prices:
                    try:
                        val = float(px)
                        if val > 0:
                            prices[t] = val
                    except (ValueError, TypeError):
                        pass
        except Exception:
            pass

    # 3. Live or cached fetch via price_sources.fetch_live_prices
    ticker_list = [str(t).strip().upper() for t in (tickers or []) if str(t).strip()]
    if ticker_list:
        try:
            live, _ = fetch_live_prices(ticker_list, force=force)
            if isinstance(live, dict):
                for t, px in live.items():
                    if px is not None:
                        try:
                            val = float(px)
                            if val > 0:
                                prices[t] = val
                        except (ValueError, TypeError):
                            pass
        except Exception as exc:
            print(f"[-] fetch_live_prices in pl_service: {exc}")

    return prices


def load_mm_xtb_flows() -> dict[str, Any]:
    """Wplaty/wyplaty XTB (bez TR) z najnowszego eksportu Money Manager; {} gdy brak."""
    try:
        from money_manager_invested import _load_mm_rows, parse_money_manager_invested
        info = parse_money_manager_invested()
        if not info.get("success"):
            return {}
        rows = _load_mm_rows(info["filepath"])
    except Exception:  # noqa: BLE001
        return {}
    xtb = {"XTB", "PLN XTB"}
    banks = {"ING", "Alior", "Cash", "Mbank", "Erste"}
    dep = wd = 0.0
    for r in rows[1:]:
        if len(r) < 7:
            continue
        acc = str(r[1] or "").strip()
        cat = str(r[2] or "").strip()
        kind = str(r[6] or "").strip()
        try:
            pln = float(r[5] or 0)
        except (TypeError, ValueError):
            pln = 0.0
        if kind != "Transfer-Out":
            continue
        if cat in xtb:
            dep += pln
        elif acc in xtb and cat in banks:
            wd += pln
    return {"deposits_pln": round(dep, 2), "withdrawals_pln": round(wd, 2), "filename": info.get("filename")}


def _xtb_free_cash_pln(state: dict[str, Any], usdpln: float, eurpln: float) -> float:
    inputs = (state or {}).get("inputs") or {}
    profile = (state or {}).get("cashProfile") or {}
    return (float(inputs.get("free_usd") or 0) * usdpln + float(inputs.get("free_eur") or 0) * eurpln
            + float(profile.get("free_pln") or inputs.get("free_pln") or 0)
            + float(profile.get("free_ike") or inputs.get("free_ike") or 0))


def build_engine(
    *,
    holdings=None,
    prices=None,
    state=None,
    fx_bundle=None,
    ledger=None,
    force_ledger: bool = False,
    force_prices: bool = False,
) -> tuple[PLEngine, dict[str, Any], dict[str, Any]]:
    holdings = holdings if holdings is not None else load_holdings()
    state = state if state is not None else load_app_state()
    if fx_bundle is None:
        try:
            fx_bundle = fetch_fx_rates()
        except Exception:
            fx_bundle = {"mid": {"usd": 3.75, "eur": 4.30}, "broker": {"usd": 3.73, "eur": 4.28}}
    mid = fx_bundle.get("mid") or {}
    broker = fx_bundle.get("broker") or {}
    usdpln = float(mid.get("usd") or (state.get("inputs") or {}).get("usdpln") or 3.75)
    eurpln = float(mid.get("eur") or (state.get("inputs") or {}).get("eurpln") or 4.30)
    usdpln_net = float(broker.get("usd") or usdpln)
    eurpln_net = float(broker.get("eur") or eurpln)

    if prices is None:
        tickers = [h.get("ticker") for h in (holdings or []) if isinstance(h, Mapping) and h.get("ticker")]
        prices = load_holding_prices(tickers, force=force_prices)

    enriched_holdings = []
    prices_missing = []
    for h in holdings or []:
        if isinstance(h, Mapping):
            h_copy = dict(h)
            if not h_copy.get("current_price"):
                t = h_copy.get("ticker")
                px = lookup_price(prices, t) if t else None
                if px and px > 0:
                    h_copy["current_price"] = px
            try:
                shares = float(h_copy.get("shares") or 0)
            except (TypeError, ValueError):
                shares = 0
            try:
                px_ok = float(h_copy.get("current_price") or 0) > 0
            except (TypeError, ValueError):
                px_ok = False
            if shares > 0 and not px_ok and h_copy.get("ticker"):
                prices_missing.append(str(h_copy.get("ticker")))
            enriched_holdings.append(h_copy)
        else:
            enriched_holdings.append(h)

    bm = get_benchmark_history()
    series = (bm or {}).get("series") if (bm or {}).get("success") else None
    fx_table = FxTable(series, spot_usd=usdpln, spot_eur=eurpln)
    ledger = ledger if ledger is not None else load_ledger(force=force_ledger)
    xtb = ledger.get("xtb") or {}
    tr = ledger.get("tr") or {}
    engine = PLEngine(
        holdings=enriched_holdings,
        prices=prices,
        xtb_closed=xtb.get("closed_positions") or [],
        tr_closed=tr.get("closed_positions") or [],
        xtb_cash=xtb.get("cash_flows") or [],
        tr_cash=tr.get("cash_flows") or [],
        fx=fx_table,
        snapshots=(state or {}).get("snapshots") or [],
        cash_balances_pln=_cash_balances_pln(state, usdpln, eurpln),
        usdpln=usdpln,
        eurpln=eurpln,
        usdpln_net=usdpln_net,
        eurpln_net=eurpln_net,
        as_of=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        mm_flows=load_mm_xtb_flows(),
        xtb_free_cash_pln=_xtb_free_cash_pln(state, usdpln, eurpln),
    )
    extras = {
        "series": series,
        "prices_missing": sorted(set(prices_missing)),
        "prices_complete": not prices_missing,
        "open_check": compare_open_vs_holdings(
            (xtb.get("open_positions") or []) + (tr.get("open_positions") or []),
            holdings,
        ),
        "files": (xtb.get("files") or []) + (tr.get("files") or []),
        "parsed_at": ledger.get("parsed_at"),
        "fx": {"usdpln": usdpln, "eurpln": eurpln},
        "prices": prices,
    }
    return engine, extras, bm or {}


def get_pl_payload(*, force: bool = False, persist: bool = True, require_prices: bool = False) -> dict[str, Any]:
    ledger = load_ledger(force=force)
    engine, extras, _bm = build_engine(force_ledger=False, force_prices=force, ledger=ledger)
    payload = engine.payload()
    analytics = compute_analytics(
        positions=payload["unrealized"]["positions"],
        snapshots=engine.snapshots,
        cash_timeline=payload["cash_flows"]["timeline"],
        realized_by_ticker=payload["realized"]["by_ticker"],
        dividends_by_ticker=payload["dividends"]["by_ticker"],
        invested=payload["cash_flows"]["net_invested"],
        twr_value=payload["total_return"].get("twr"),
        xirr_value=payload["total_return"].get("xirr"),
        usdpln=engine.usdpln,
        series=extras.get("series"),
    )
    payload["benchmark"] = analytics["benchmark"]
    payload["attribution"] = analytics["attribution"]
    payload["risk"] = analytics["risk"]
    payload["concentration"] = analytics["concentration"]
    payload["rolling"] = analytics["rolling"]
    payload["open_check"] = extras["open_check"]
    payload["files"] = extras["files"]
    payload["parsed_at"] = extras["parsed_at"]
    payload["realized"]["detail"] = _build_realized_detail(ledger, payload["realized"]["by_ticker"])
    realized_trades = engine.compute_realized().get("trades") or []
    payload["realized"]["timeline"] = [
        {"date": str(t.get("date") or "")[:10], "ticker": t.get("ticker"), "net_profit_pln": t.get("net_profit_pln")}
        for t in realized_trades
        if t.get("date")
    ]
    payload["prices_missing"] = extras.get("prices_missing") or []
    payload["prices_complete"] = bool(extras.get("prices_complete"))
    payload["success"] = True
    if require_prices and not payload["prices_complete"]:
        # Missing quotes collapse unrealized to -cost_basis (2026-10-06..08
        # phantom -47k totals). Refuse to serve or persist that as truth.
        payload["success"] = False
        payload["error"] = f"No live prices for {len(payload['prices_missing'])} position(s)"
        return payload
    if persist:
        try:
            atomic_write_json(PL_CACHE, payload)
        except Exception as exc:
            print(f"[-] pl_cache write failed: {exc}")
    return payload



def get_analytics_payload(*, force: bool = False) -> dict[str, Any]:
    payload = get_pl_payload(force=force, persist=True)
    return {
        "success": True,
        "as_of": payload["as_of"],
        "total_return": payload["total_return"],
        "benchmark": payload["benchmark"],
        "attribution": payload["attribution"],
        "risk": payload["risk"],
        "concentration": payload["concentration"],
        "rolling": payload["rolling"],
    }


def get_cashflows_payload(*, force: bool = False) -> dict[str, Any]:
    payload = get_pl_payload(force=force, persist=True)
    return {
        "success": True,
        "as_of": payload["as_of"],
        "cash_flows": payload["cash_flows"],
    }


if __name__ == "__main__":
    data = get_pl_payload(force=True)
    tr = data["total_return"]
    print(f"unrealized {data['unrealized']['total']:.2f}  realized {data['realized']['total']:.2f}  div {data['dividends']['total']:.2f}")
    print(f"total {tr['pln']:.2f}  invested {tr['invested']:.2f}  xirr {tr['xirr']}  twr {tr['twr']}")
    print(f"closed files {data['files']}")
    bad = [r for r in data["open_check"] if not r["ok"]]
    print(f"open mismatches: {len(bad)}")
    for row in bad[:12]:
        print(" ", row)
