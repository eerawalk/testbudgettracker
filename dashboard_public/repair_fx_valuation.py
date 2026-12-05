"""Repair holdings.json currency mislabels and today's broken NW snapshot.

Revalues stocks using instrument quote currency (USD for US names), not
account-currency=PLN with rate=1.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

from holding_valuation import (  # noqa: E402
    coerce_cost_currency,
    instrument_quote_currency,
    normalize_quote_price,
    value_holding_pln,
)
from data_store import normalize_holding  # noqa: E402

HOLDINGS = ROOT / "holdings.json"
APP_STATE = ROOT / "app_state.json"
BELKA = 0.19


def r2(x: float) -> float:
    return round(float(x) + 0.0, 2)


def repair_holdings(usdpln: float = 3.7469) -> list:
    raw = json.loads(HOLDINGS.read_text(encoding="utf-8"))
    summary = None
    rows = []
    for item in raw:
        if isinstance(item, dict) and item.get("_summary"):
            summary = item
            continue
        if not isinstance(item, dict) or "ticker" not in item:
            continue
        h = dict(item)
        # Already USD-normalized file: keep current_price as instrument quote.
        h["currency"] = coerce_cost_currency(
            h["ticker"],
            str(h.get("currency") or "USD"),
            float(h.get("avg_price") or 0),
            subaccount=str(h.get("subaccount") or ""),
        )
        norm = normalize_holding({
            "ticker": h["ticker"],
            "shares": h["shares"],
            "avg_price": h["avg_price"],
            "currency": h["currency"],
            "subaccount": h["subaccount"],
            "tech": h.get("tech", False),
            "quality": h.get("quality", ""),
        })
        if h.get("current_price"):
            # Do NOT re-run PLN-display conversion on already-USD quotes.
            norm["current_price"] = round(float(h["current_price"]), 4)
            norm["market_value"] = r2(float(norm["shares"]) * float(h["current_price"]))
        if item.get("quality"):
            norm["quality"] = str(item["quality"]).strip().lower()
        rows.append(norm)

    out = rows + ([summary] if summary else [])
    HOLDINGS.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return rows


def repair_latest_snapshot(holdings: list) -> dict:
    state = json.loads(APP_STATE.read_text(encoding="utf-8"))
    snaps = state.get("snapshots") or []
    if not snaps:
        raise SystemExit("no snapshots")
    snap = snaps[-1]
    usdpln = float(snap.get("usdpln") or 3.7469)
    eurpln = float(snap.get("eurpln") or 4.3)
    usdpln_net = float(snap.get("usdpln_net") or usdpln * 0.995)
    eurpln_net = float(snap.get("eurpln_net") or eurpln * 0.995)

    # Prefer prices already in the broken snapshot (USD quotes); fall back to holdings.
    price_by_ticker = {}
    for st in snap.get("stocks") or []:
        t = str(st.get("ticker") or "").upper()
        if t and st.get("price"):
            price_by_ticker[t] = float(st["price"])

    # Build live map: if snapshot price looks like PLN display, normalize.
    live = {}
    for t, px in price_by_ticker.items():
        fixed, _ = normalize_quote_price(t, px, stored_currency="USD", usdpln=usdpln)
        # snapshot prices were already USD for most rows; only GOOGL PLN used USD without FX
        live[t] = float(px) if instrument_quote_currency(t) == "USD" else fixed

    new_stocks = []
    for h in holdings:
        t = h["ticker"]
        live_px = live.get(t)
        v = value_holding_pln(
            h,
            live_price=live_px,
            usdpln=usdpln,
            eurpln=eurpln,
            usdpln_net=usdpln_net,
            eurpln_net=eurpln_net,
        )
        if not v["ok"]:
            continue
        new_stocks.append({
            "ticker": t,
            "shares": h["shares"],
            "price": r2(v["price"]),
            "entry_price": r2(h["avg_price"]),
            "currency": v["cost_currency"],
            "subaccount": h["subaccount"],
            "tech": bool(h.get("tech")),
            "fx_rate": float(v["fx_rate"]),
            "fx_rate_net": float(v["fx_rate_net"]),
            "native_value": r2(v["native_value"]),
            "pln_value": r2(v["pln_value"]),
            "pln_value_net_fx": r2(v["pln_value_net_fx"]),
            "fx_fee_pln": r2(v["fx_fee_pln"]),
            "cost_basis": r2(v["cost_basis"]),
            "profit": r2(v["profit"]),
            "profit_pln": r2(v["profit_pln"]),
            "profit_pct": r2(v["profit_pct"]),
        })

    portfolio_pln = r2(sum(s["pln_value"] for s in new_stocks))
    cost_basis_pln = r2(sum(s["pln_value"] - s["profit_pln"] for s in new_stocks))
    profit_pln = r2(portfolio_pln - cost_basis_pln)

    # Rebuild XTB / TR account buckets from holdings + free cash
    free_usd = float(snap.get("free_usd") or 0)
    free_eur = float(snap.get("free_eur") or 0)
    free_pln = float(snap.get("free_pln") or 0)
    free_ike = float(snap.get("free_ike") or 0)
    free_tr = float(snap.get("free_tr") or 0)

    usd_native = free_usd
    eur_native = free_eur
    pln_native = free_pln
    ike_pln = free_ike
    tr_pln = free_tr

    for s, h in zip(new_stocks, [x for x in holdings if any(ns["ticker"] == x["ticker"] and ns["subaccount"] == x["subaccount"] for ns in new_stocks)]):
        pass  # pairing by loop below instead

    for s in new_stocks:
        sub = str(s["subaccount"]).upper()
        if sub == "TRADE REPUBLIC":
            tr_pln += s["pln_value"]
        elif sub == "USD":
            usd_native += s["native_value"] if s["currency"] == "USD" or instrument_quote_currency(s["ticker"]) == "USD" else s["pln_value"] / usdpln
        elif sub == "EUR":
            eur_native += s["pln_value"] / eurpln
        elif sub == "IKE":
            ike_pln += s["pln_value"]
        elif sub == "PLN":
            pln_native += s["pln_value"]

    xtb_card = float(snap.get("xtb_card") or 0)  # may be absent
    # Prefer existing card from inputs if present
    inputs = state.get("inputs") or {}
    if "xtb_card" in inputs:
        xtb_card = float(inputs.get("xtb_card") or 0)

    xtb = r2(usd_native * usdpln + eur_native * eurpln + pln_native + ike_pln + xtb_card * usdpln)
    tr = r2(tr_pln)
    loan = float(snap.get("loan") or 0)
    cash = float(snap.get("cash") or 0)
    cash_eur = float(snap.get("cash_eur") or 0)
    total = r2(cash + cash_eur * eurpln + loan + xtb + tr)

    taxable = sum(s["profit_pln"] for s in new_stocks if str(s["subaccount"]).upper() != "IKE")
    belka = r2(max(0.0, taxable) * BELKA)
    stocks_fx_fee = r2(sum(s["fx_fee_pln"] for s in new_stocks if str(s["subaccount"]).upper() not in ("TRADE REPUBLIC",) and instrument_quote_currency(s["ticker"]) in ("USD", "EUR")))
    total_after_fx = r2(total - stocks_fx_fee)
    total_real = r2(total_after_fx - belka)

    idle = r2(free_usd * usdpln + free_eur * eurpln + free_pln + free_ike + free_tr + xtb_card * usdpln)
    total_working = r2(total - idle)

    prev_total = float(snaps[-2]["total"]) if len(snaps) > 1 else total

    snap.update({
        "stocks": new_stocks,
        "portfolio_pln": portfolio_pln,
        "cost_basis_pln": cost_basis_pln,
        "profit_pln": profit_pln,
        "investment": cost_basis_pln,
        "xtb": xtb,
        "tr": tr,
        "xtb_usd_native": r2(usd_native),
        "xtb_eur_native": r2(eur_native),
        "xtb_pln_native": r2(pln_native),
        "xtb_ike_native": r2(ike_pln),
        "xtb_fx_fee": stocks_fx_fee,
        "xtb_gross": xtb,
        "xtb_net_fx": r2(xtb - stocks_fx_fee),
        "belka_tax": belka,
        "total": total,
        "total_after_fx_fee": total_after_fx,
        "total_real": total_real,
        "total_working": total_working,
        "note": "Repaired 2026-08-03: FX valuation uses instrument quote currency (USD live × USDPLN for PLN/IKE/TR US names).",
    })

    state["snapshots"] = snaps
    APP_STATE.write_text(json.dumps(state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print("holdings repaired:", len(holdings))
    print("snapshot date:", snap.get("date"))
    print("portfolio_pln:", portfolio_pln)
    print("xtb:", xtb, "tr:", tr)
    print("total:", total, "prev:", prev_total, "delta:", r2(total - prev_total))
    print("GOOGL PLN row:", next((s for s in new_stocks if s["ticker"] == "GOOGL" and s["subaccount"] == "PLN"), None))
    print("SPGI:", next((s for s in new_stocks if s["ticker"] == "SPGI"), None))
    print("CI:", next((s for s in new_stocks if s["ticker"] == "CI"), None))
    return snap


def main():
    holdings = repair_holdings()
    repair_latest_snapshot(holdings)


if __name__ == "__main__":
    main()
