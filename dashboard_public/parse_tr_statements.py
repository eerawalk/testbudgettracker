"""Trade Republic statement parser for the P/L engine.

Primary source: ``Transaction export.csv`` (idempotent on ``transaction_id``).
Optional fallback: ``tr.txt`` PDF dump, used only when the CSV is missing.
"""
from __future__ import annotations

import csv
import glob
import os
import re
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any

from holding_valuation import canonicalize_ticker

PARSER_VERSION = 1
_Q8 = Decimal("0.00000001")
_Q2 = Decimal("0.01")
_Q4 = Decimal("0.0001")

ISIN_TO_TICKER = {
    "US0231351067": "AMZN",
    "US0404132054": "ANET",
    "US5324571083": "LLY",
    "US02079K1079": "GOOGL",
    "US02079K3059": "GOOGL",
}

TECH_TICKERS = frozenset({
    "GOOGL", "GOOG", "NVDA", "MSFT", "META", "TSLA", "PANW", "SNPS", "ANET", "AMZN",
})


def _d(value: Any, quant: Decimal | None = None) -> Decimal:
    if value is None:
        return Decimal("0")
    text = str(value).strip().replace(" ", "").replace("\xa0", "").replace(",", ".")
    if text.lower() in {"", "nan", "none"}:
        return Decimal("0")
    try:
        out = Decimal(text)
    except (InvalidOperation, ValueError, TypeError):
        return Decimal("0")
    if quant is not None:
        return out.quantize(quant, rounding=ROUND_HALF_UP)
    return out


def _f(value: Decimal | float | int | None, ndigits: int = 2) -> float:
    try:
        return round(float(value or 0), ndigits)
    except (TypeError, ValueError):
        return 0.0


def _ticker_from_isin(isin: str, name: str = "") -> str:
    code = str(isin or "").strip().upper()
    if code in ISIN_TO_TICKER:
        return canonicalize_ticker(ISIN_TO_TICKER[code])
    if code:
        return canonicalize_ticker(code)
    return canonicalize_ticker(name)


def parse_tr_statements(state_dir: str) -> dict[str, Any]:
    """Parse Trade Republic CSV (and txt fallback) into a P/L ledger."""
    results: dict[str, Any] = {
        "closed_positions": [],
        "cash_flows": [],
        "open_positions": [],
        "files": [],
        "parser_version": PARSER_VERSION,
    }
    if not os.path.isdir(state_dir):
        return results

    csv_paths = sorted(glob.glob(os.path.join(state_dir, "*Transaction export*.csv")))
    csv_paths += sorted(
        p for p in glob.glob(os.path.join(state_dir, "*.csv"))
        if p not in csv_paths
    )
    if csv_paths:
        merged: dict[str, dict[str, Any]] = {}
        for path in csv_paths:
            parsed = parse_tr_csv(path)
            results["files"].append(os.path.basename(path))
            for row in parsed["cash_flows"]:
                merged.setdefault("cf:" + row["id"], row)
            for row in parsed["closed_positions"]:
                merged.setdefault("cl:" + row["id"], row)
            results["open_positions"] = parsed["open_positions"]
        results["cash_flows"] = sorted(
            (v for k, v in merged.items() if k.startswith("cf:")),
            key=lambda r: (r.get("date") or "", r.get("id") or ""),
        )
        results["closed_positions"] = sorted(
            (v for k, v in merged.items() if k.startswith("cl:")),
            key=lambda r: (r.get("date") or "", r.get("id") or ""),
        )
        return results

    txt_paths = [
        p for p in glob.glob(os.path.join(state_dir, "*.txt"))
        if "tr" in os.path.basename(p).lower()
    ]
    for path in txt_paths:
        from xtb_parser import parse_tr_file
        fallback = parse_tr_file(path)
        results["files"].append(os.path.basename(path))
        results["closed_positions"].extend(fallback.get("closed_positions") or [])
        for flow in fallback.get("cash_flows") or []:
            results["cash_flows"].append({
                "id": f"txt-{flow.get('date')}-{flow.get('amount')}",
                "type": "deposit" if float(flow.get("amount") or 0) >= 0 else "withdrawal",
                "type_raw": "DEPOSIT",
                "ticker": "",
                "time": f"{flow.get('date')} 12:00:00",
                "date": flow.get("date"),
                "amount": float(flow.get("amount") or 0),
                "currency": "PLN",
                "subaccount": "TRADE REPUBLIC",
                "comment": "",
                "source": "TR",
            })
    return results


def parse_tr_csv(path: str) -> dict[str, Any]:
    rows = _read_csv_rows(path)
    cash_flows: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    buys_and_sells: list[dict[str, Any]] = []

    for raw in rows:
        tx_id = str(raw.get("transaction_id") or "").strip()
        if not tx_id or tx_id in seen_ids:
            continue
        seen_ids.add(tx_id)
        kind, record = _classify_csv_row(raw, tx_id)
        if kind == "skip" or record is None:
            continue
        if kind == "trade":
            buys_and_sells.append(record)
        else:
            cash_flows.append(record)

    closed, open_positions = _fifo_realized(buys_and_sells)
    cash_flows.sort(key=lambda r: (r.get("date") or "", r.get("id") or ""))
    closed.sort(key=lambda r: (r.get("date") or "", r.get("id") or ""))
    return {
        "closed_positions": closed,
        "cash_flows": cash_flows,
        "open_positions": open_positions,
    }


def _read_csv_rows(path: str) -> list[dict[str, str]]:
    with open(path, "r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        return [{k: (v or "").strip() for k, v in row.items()} for row in reader]


def _classify_csv_row(raw: dict[str, str], tx_id: str) -> tuple[str, dict[str, Any] | None]:
    category = (raw.get("category") or "").strip().upper()
    tx_type = (raw.get("type") or "").strip().upper()
    date = (raw.get("date") or "")[:10]
    time_val = (raw.get("datetime") or "")[:19].replace("T", " ")
    amount = _d(raw.get("amount"), _Q2)
    fee = _d(raw.get("fee"), _Q2)
    tax = _d(raw.get("tax"), _Q2)
    ticker = _ticker_from_isin(raw.get("symbol") or "", raw.get("name") or "")
    currency = (raw.get("currency") or "PLN").strip().upper() or "PLN"
    comment = raw.get("description") or ""
    fx_rate = _f(_d(raw.get("fx_rate"), _Q4), 6) or None

    base = {
        "id": tx_id,
        "ticker": ticker,
        "time": time_val or f"{date} 12:00:00",
        "date": date,
        "amount": _f(amount),
        "fee": _f(fee),
        "tax": _f(tax),
        "currency": currency,
        "subaccount": "TRADE REPUBLIC",
        "comment": comment,
        "fx_rate": fx_rate,
        "source": "TR",
        "type_raw": tx_type,
    }

    if tx_type in {"VIBAN_TRANSFER_INBOUND", "INCOMING_TRANSFER", "PAYIN"}:
        return "cash", {**base, "type": "deposit"}
    if tx_type in {"VIBAN_TRANSFER_OUTBOUND", "OUTGOING_TRANSFER", "PAYOUT"}:
        return "cash", {**base, "type": "withdrawal"}
    if tx_type in {"DIVIDEND", "CASH_DIVIDEND"}:
        net = amount + tax  # tax usually 0 in this CSV (already net PLN)
        return "cash", {**base, "type": "dividend", "amount": _f(net)}
    if tx_type in {"STOCKPERK", "GIFT", "INTEREST"}:
        kind = "gift" if tx_type != "INTEREST" else "interest"
        return "cash", {**base, "type": kind}
    if category == "TRADING" and tx_type in {"BUY", "SELL"}:
        shares = abs(_d(raw.get("shares"), _Q8))
        price = _d(raw.get("price"), _Q4)
        return "trade", {
            **base,
            "side": tx_type,
            "shares": shares,
            "price": price,
            "amount": amount,
            "fee": fee,
        }
    if tx_type in {"BUY", "SELL"}:
        shares = abs(_d(raw.get("shares"), _Q8))
        price = _d(raw.get("price"), _Q4)
        return "trade", {
            **base,
            "side": tx_type,
            "shares": shares,
            "price": price,
            "amount": amount,
            "fee": fee,
        }
    return "skip", None


def _fifo_realized(trades: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    trades_sorted = sorted(trades, key=lambda r: (r.get("time") or "", r.get("id") or ""))
    lots: dict[str, list[dict[str, Decimal]]] = {}
    closed: list[dict[str, Any]] = []

    for trade in trades_sorted:
        ticker = trade["ticker"] or "UNKNOWN"
        lots.setdefault(ticker, [])
        shares: Decimal = trade["shares"]
        fee: Decimal = abs(trade["fee"])
        if trade["side"] == "BUY":
            cash_out = abs(trade["amount"]) + fee
            unit_cost = (cash_out / shares) if shares > 0 else Decimal("0")
            lots[ticker].append({"shares": shares, "cost": unit_cost})
            continue

        proceeds = trade["amount"] - fee  # fee is negative in CSV
        remaining = shares
        cost_sold = Decimal("0")
        while remaining > Decimal("0.00000001") and lots[ticker]:
            lot = lots[ticker][0]
            take = lot["shares"] if lot["shares"] <= remaining else remaining
            cost_sold += take * lot["cost"]
            lot["shares"] -= take
            remaining -= take
            if lot["shares"] <= Decimal("0.00000001"):
                lots[ticker].pop(0)
        avg_open = (cost_sold / shares) if shares > 0 else Decimal("0")
        close_px = (abs(trade["amount"]) / shares) if shares > 0 else Decimal("0")
        gain = proceeds - cost_sold
        closed.append({
            "id": trade["id"],
            "position_id": trade["id"],
            "ticker": ticker,
            "instrument": ticker,
            "type": "SELL",
            "volume": _f(shares, 8),
            "open_price": _f(avg_open, 4),
            "close_price": _f(close_px, 4),
            "open_time": "",
            "close_time": trade["time"],
            "date": trade["date"],
            "profit": _f(gain),
            "commission": _f(-fee),
            "swap": 0.0,
            "rollover": 0.0,
            "net_profit": _f(gain),
            "purchase_value": _f(cost_sold),
            "sale_value": _f(trade["amount"]),
            "subaccount": "TRADE REPUBLIC",
            "currency": "PLN",
            "source": "TR",
        })

    open_positions = []
    for ticker, remaining_lots in lots.items():
        shares = sum((lot["shares"] for lot in remaining_lots), Decimal("0"))
        if shares <= Decimal("0.0001"):
            continue
        cost = sum((lot["shares"] * lot["cost"] for lot in remaining_lots), Decimal("0"))
        open_positions.append({
            "ticker": ticker,
            "shares": _f(shares, 8),
            "avg_price": _f(cost / shares, 4),
            "subaccount": "TRADE REPUBLIC",
            "currency": "PLN",
            "tech": ticker in TECH_TICKERS,
            "source": "TR",
        })
    return closed, open_positions


def parse_tr_from_dirs(dirs: list[str]) -> dict[str, Any]:
    """Parse TR statements from several folders; prefer CSV over txt dumps."""
    parts = [parse_tr_statements(d) for d in dirs if os.path.isdir(d)]
    csv_parts = [
        part for part in parts
        if any(str(name).lower().endswith(".csv") for name in (part.get("files") or []))
    ]
    use = csv_parts or parts
    cash_map: dict[str, dict[str, Any]] = {}
    closed_map: dict[str, dict[str, Any]] = {}
    files: list[str] = []
    open_positions: list[dict[str, Any]] = []
    for part in use:
        files.extend(part.get("files") or [])
        for row in part.get("cash_flows") or []:
            cash_map.setdefault(str(row.get("id") or ""), row)
        for row in part.get("closed_positions") or []:
            closed_map.setdefault(str(row.get("id") or ""), row)
        if part.get("open_positions"):
            open_positions = part["open_positions"]
    return {
        "closed_positions": sorted(
            closed_map.values(),
            key=lambda row: (row.get("date") or "", row.get("id") or ""),
        ),
        "cash_flows": sorted(
            cash_map.values(),
            key=lambda row: (row.get("date") or "", row.get("id") or ""),
        ),
        "open_positions": open_positions,
        "files": files,
        "parser_version": PARSER_VERSION,
    }


if __name__ == "__main__":
    directory = os.path.join(os.path.dirname(os.path.abspath(__file__)), "xtb_statements")
    parsed = parse_tr_statements(directory)
    print(f"files: {parsed['files']}")
    print(f"closed: {len(parsed['closed_positions'])}  cash: {len(parsed['cash_flows'])}")
    print(f"open: {parsed['open_positions']}")
    print(f"realized PLN: {sum(r['net_profit'] for r in parsed['closed_positions']):.2f}")
    print(f"dividends PLN: {sum(r['amount'] for r in parsed['cash_flows'] if r['type']=='dividend'):.2f}")
