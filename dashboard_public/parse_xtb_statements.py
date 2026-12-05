"""XTB statement parser for the P/L engine.

Reads Closed Positions, Cash Operations, and Open Positions from every
``.xlsx`` in ``xtb_statements/``. Deduplicates by broker IDs so overlapping
date-range files can be parsed repeatedly without double-counting.

This module is the P/L ledger. Holdings reconstruction and tax-shield logic
stay in ``xtb_parser.py``.
"""
from __future__ import annotations

import glob
import os
import re
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any

from holding_valuation import canonicalize_ticker

PARSER_VERSION = 2
HEADER_ROW = 4
SKIP_DIR_NAMES = {"_archive_old"}
FABLE_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_EXTRA_STATEMENT_DIRS = (
    os.path.normpath(os.path.join(FABLE_ROOT, "30_Finance", "Invest", "STATEMENTS")),
    os.path.normpath(r"C:\Users\user\Documents\_invest\INVEST\state"),
    os.path.normpath(r"C:\Users\user\Documents\_invest\state"),
)
ACCOUNT_NATIVE = {
    "PLN": "PLN",
    "USD": "USD",
    "EUR": "EUR",
    "IKE": "PLN",
}

_DEPOSIT_TYPES = frozenset({"DEPOSIT"})
_WITHDRAWAL_TYPES = frozenset({
    "WITHDRAWAL",
    "FREE FUNDS WITHDRAWAL",
    "FREE-FUNDS WITHDRAWAL",
})
_TRANSFER_TYPES = frozenset({
    "TRANSFER",
    "IKE DEPOSIT",
    "IKE WITHDRAWAL",
})
_DIVIDEND_TYPES = frozenset({"DIVIDEND", "DIVIDENT"})
_WHT_TYPES = frozenset({"WITHHOLDING TAX"})
_INTEREST_TYPES = frozenset({"FREE FUNDS INTEREST"})
_INTEREST_TAX_TYPES = frozenset({"FREE FUNDS INTEREST TAX"})
_FEE_TYPES = frozenset({"SEC FEE"})
_TRADE_TYPES = frozenset({
    "STOCK PURCHASE",
    "STOCK SELL",
    "STOCK SALE",
    "CLOSE TRADE",
})

_Q8 = Decimal("0.00000001")
_Q2 = Decimal("0.01")
_Q4 = Decimal("0.0001")


def _d(value: Any, quant: Decimal | None = None) -> Decimal:
    if value is None:
        return Decimal("0")
    try:
        if str(value).strip().lower() in {"", "nan", "none", "nat"}:
            return Decimal("0")
    except Exception:
        return Decimal("0")
    try:
        out = Decimal(str(value))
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


def _norm_id(value: Any) -> str:
    if value is None:
        return ""
    text = str(value).strip()
    if text.lower() in {"", "nan", "none"}:
        return ""
    try:
        as_float = float(text)
        if as_float.is_integer():
            return str(int(as_float))
    except (TypeError, ValueError):
        pass
    if text.endswith(".0"):
        return text[:-2]
    return text


def _iso_dt(value: Any) -> str:
    if value is None:
        return ""
    ts = getattr(value, "strftime", None)
    if callable(ts):
        try:
            return value.strftime("%Y-%m-%d %H:%M:%S")
        except Exception:
            pass
    text = str(value).strip()
    if text.lower() in {"", "nan", "nat", "none"}:
        return ""
    return text[:19]


def _iso_date(value: Any) -> str:
    full = _iso_dt(value)
    return full[:10] if full else ""


def _canon_symbol(raw: Any) -> str:
    text = str(raw or "").strip().upper()
    if not text or text in {"NAN", "NONE", "TOTAL"}:
        return ""
    if text.endswith(".US"):
        text = text[:-3]
    elif text.endswith(".PL"):
        text = text[:-3]
    return canonicalize_ticker(text)


def subaccount_from_filename(filename: str) -> str:
    name = filename.upper()
    if "USD" in name or "52581095" in name:
        return "USD"
    if "EUR" in name or "52581097" in name:
        return "EUR"
    if "IKE" in name or "52476394" in name:
        return "IKE"
    if "PLN" in name or "51329629" in name:
        return "PLN"
    return "PLN"


def classify_cash_type(op_type: str) -> str:
    key = str(op_type or "").strip().upper()
    if key in _DEPOSIT_TYPES:
        return "deposit"
    if key in _WITHDRAWAL_TYPES:
        return "withdrawal"
    if key in _TRANSFER_TYPES:
        return "transfer"
    if key in _DIVIDEND_TYPES:
        return "dividend"
    if key in _WHT_TYPES:
        return "withholding_tax"
    if key in _INTEREST_TYPES:
        return "interest"
    if key in _INTEREST_TAX_TYPES:
        return "interest_tax"
    if key in _FEE_TYPES:
        return "fee"
    if key in _TRADE_TYPES:
        return "trade"
    if key in {"TOTAL", ""}:
        return "skip"
    return "other"


def statement_search_dirs(primary: str | None = None) -> list[str]:
    """Dashboard folder plus optional extra XTB/TR statement directories."""
    dirs: list[str] = []
    seen: set[str] = set()
    extra_env = os.environ.get("FABLE_XTB_STATEMENT_DIRS", "")
    candidates: list[str] = []
    if primary:
        candidates.append(primary)
    if extra_env:
        candidates.extend(p.strip() for p in extra_env.split(os.pathsep) if p.strip())
    candidates.extend(DEFAULT_EXTRA_STATEMENT_DIRS)
    for raw in candidates:
        path = os.path.normpath(os.path.expanduser(raw))
        if path in seen or not os.path.isdir(path):
            continue
        seen.add(path)
        dirs.append(path)
    return dirs


def _as_dirs(state_dir: str | list[str]) -> list[str]:
    raw = [state_dir] if isinstance(state_dir, str) else list(state_dir)
    dirs: list[str] = []
    seen: set[str] = set()
    for item in raw:
        path = os.path.normpath(item)
        if path in seen or not os.path.isdir(path):
            continue
        seen.add(path)
        dirs.append(path)
    return dirs


def _list_statement_files(state_dir: str | list[str]) -> list[str]:
    """Collect xlsx files. Same basename in two dirs → keep the newer/larger file."""
    by_name: dict[str, str] = {}
    for directory in _as_dirs(state_dir):
        for path in sorted(glob.glob(os.path.join(directory, "*.xlsx"))):
            if os.path.basename(os.path.dirname(path)).lower() in SKIP_DIR_NAMES:
                continue
            name = os.path.basename(path)
            prev = by_name.get(name)
            if prev is None:
                by_name[name] = path
                continue
            try:
                new_stat = os.stat(path)
                old_stat = os.stat(prev)
                if (new_stat.st_mtime, new_stat.st_size) >= (old_stat.st_mtime, old_stat.st_size):
                    by_name[name] = path
            except OSError:
                pass
    return sorted(by_name.values(), key=lambda p: os.path.basename(p).lower())


def _files_meta(paths: list[str]) -> dict[str, dict[str, float]]:
    meta: dict[str, dict[str, float]] = {}
    for path in paths:
        try:
            stat = os.stat(path)
            meta[os.path.basename(path)] = {"size": stat.st_size, "mtime": stat.st_mtime}
        except OSError:
            pass
    return meta


def parse_xtb_statements(state_dir: str | list[str]) -> dict[str, Any]:
    """Parse all XTB Excel statements into a de-duplicated P/L ledger."""
    import pandas as pd

    results: dict[str, Any] = {
        "closed_positions": [],
        "cash_flows": [],
        "open_positions": [],
        "files": [],
        "parser_version": PARSER_VERSION,
    }
    dirs = _as_dirs(state_dir)
    if not dirs:
        return results

    xlsx_files = _list_statement_files(dirs)
    results["files"] = [os.path.basename(p) for p in xlsx_files]
    results["file_paths"] = xlsx_files
    closed_map: dict[tuple, dict[str, Any]] = {}
    cash_map: dict[tuple, dict[str, Any]] = {}
    open_map: dict[tuple[str, str], dict[str, Any]] = {}

    for path in xlsx_files:
        subaccount = subaccount_from_filename(os.path.basename(path))
        native_ccy = ACCOUNT_NATIVE[subaccount]
        try:
            xl = pd.ExcelFile(path)
        except Exception as exc:
            print(f"[xtb-pl] cannot open {path}: {exc}")
            continue
        sheets = {name.strip(): name for name in xl.sheet_names}

        closed_name = sheets.get("Closed Positions")
        if closed_name:
            _ingest_closed(pd, path, closed_name, subaccount, native_ccy, closed_map)

        cash_name = sheets.get("Cash Operations")
        if cash_name:
            _ingest_cash(pd, path, cash_name, subaccount, native_ccy, cash_map)

        open_name = sheets.get("Open Positions")
        if open_name:
            _ingest_open(pd, path, open_name, subaccount, native_ccy, open_map)

    results["closed_positions"] = sorted(
        closed_map.values(),
        key=lambda row: (row.get("close_time") or "", row.get("position_id") or ""),
    )
    results["cash_flows"] = sorted(
        cash_map.values(),
        key=lambda row: (row.get("time") or "", row.get("id") or ""),
    )
    results["open_positions"] = sorted(
        open_map.values(),
        key=lambda row: (row.get("subaccount") or "", row.get("ticker") or ""),
    )
    results["files_meta"] = _files_meta(xlsx_files)
    return results


def _ingest_closed(pd, path, sheet, subaccount, native_ccy, dest) -> None:
    df = pd.read_excel(path, sheet_name=sheet, header=HEADER_ROW)
    for _, row in df.iterrows():
        instrument = row.get("Instrument")
        if pd.isna(instrument) or str(instrument).strip() in {"", "Total", "Profit/loss", "Profit/Loss"}:
            continue
        ticker = _canon_symbol(row.get("Ticker") or instrument)
        if not ticker:
            continue
        cat_raw = row.get("Category")
        if pd.notna(cat_raw):
            category = str(cat_raw).strip().upper()
            if category and category not in {"STOCK", "ETF"}:
                continue
        pos_id = _norm_id(row.get("Position ID"))
        close_time = _iso_dt(row.get("Close Time (UTC)"))
        volume = _d(row.get("Volume"), _Q8)
        profit = _d(row.get("Profit/Loss"), _Q2)
        commission = _d(row.get("Commission"), _Q2)
        swap = _d(row.get("Swap"), _Q2)
        rollover = _d(row.get("Rollover"), _Q2)
        net = profit + commission + swap + rollover
        key = (subaccount, pos_id, str(volume), close_time) if pos_id else (
            subaccount, ticker, close_time, str(volume), str(profit)
        )
        dest[key] = {
            "position_id": pos_id,
            "ticker": ticker,
            "instrument": str(instrument).strip(),
            "type": str(row.get("Type") or "BUY").strip().upper() or "BUY",
            "volume": _f(volume, 8),
            "open_price": _f(_d(row.get("Open Price"), _Q4), 4),
            "close_price": _f(_d(row.get("Close Price"), _Q4), 4),
            "open_time": _iso_dt(row.get("Open Time (UTC)")),
            "close_time": close_time,
            "date": close_time[:10],
            "profit": _f(profit),
            "commission": _f(commission),
            "swap": _f(swap),
            "rollover": _f(rollover),
            "net_profit": _f(net),
            "purchase_value": _f(_d(row.get("Purchase Value"), _Q2)),
            "sale_value": _f(_d(row.get("Sale Value"), _Q2)),
            "open_conversion_rate": _f(_d(row.get("Open Conversion Rate"), _Q4), 4) or None,
            "close_conversion_rate": _f(_d(row.get("Close Conversion Rate"), _Q4), 4) or None,
            "subaccount": subaccount,
            "currency": native_ccy,
            "source": "XTB",
        }


def _ingest_cash(pd, path, sheet, subaccount, native_ccy, dest) -> None:
    df = pd.read_excel(path, sheet_name=sheet, header=HEADER_ROW)
    for _, row in df.iterrows():
        op_type = row.get("Type")
        if pd.isna(op_type):
            continue
        kind = classify_cash_type(str(op_type))
        if kind == "skip":
            continue
        op_id = _norm_id(row.get("ID"))
        time_val = _iso_dt(row.get("Time"))
        amount = _d(row.get("Amount"), _Q2)
        comment = "" if pd.isna(row.get("Comment")) else str(row.get("Comment")).strip()
        ticker = _canon_symbol(row.get("Ticker") or row.get("Instrument"))
        key = (subaccount, op_id) if op_id else (subaccount, time_val, kind, str(amount), comment)
        dest[key] = {
            "id": op_id,
            "type": kind,
            "type_raw": str(op_type).strip(),
            "ticker": ticker,
            "time": time_val,
            "date": time_val[:10],
            "amount": _f(amount),
            "currency": native_ccy,
            "subaccount": subaccount,
            "comment": comment,
            "source": "XTB",
        }


_OPEN_HEADER_RE = re.compile(r"^instrument/position$", re.I)


def _ingest_open(pd, path, sheet, subaccount, native_ccy, dest) -> None:
    """Keep STOCK summary rows (Category == STOCK), skip per-lot rows."""
    raw = pd.read_excel(path, sheet_name=sheet, header=None)
    header_idx = None
    for idx, row in raw.iterrows():
        values = [str(v).strip() for v in row.tolist()]
        if any(_OPEN_HEADER_RE.match(v) for v in values):
            header_idx = int(idx)
            break
    if header_idx is None:
        return
    df = pd.read_excel(path, sheet_name=sheet, header=header_idx)
    ticker_col = "Ticker" if "Ticker" in df.columns else df.columns[2]
    cat_col = "Category" if "Category" in df.columns else None
    vol_col = "Volume" if "Volume" in df.columns else None
    px_col = "Open price" if "Open price" in df.columns else None
    for _, row in df.iterrows():
        category = str(row.get(cat_col) if cat_col else "").strip().upper()
        if category != "STOCK":
            continue
        ticker = _canon_symbol(row.get(ticker_col))
        if not ticker:
            continue
        key = (subaccount, ticker)
        dest[key] = {
            "ticker": ticker,
            "shares": _f(_d(row.get(vol_col), _Q8), 8),
            "avg_price": _f(_d(row.get(px_col), _Q4), 4),
            "subaccount": subaccount,
            "currency": native_ccy,
            "source": "XTB",
        }


def compare_open_vs_holdings(
    open_positions: list[dict[str, Any]],
    holdings: list[dict[str, Any]],
    *,
    abs_tol: float = 0.0002,
) -> list[dict[str, Any]]:
    """Sanity-check statement open lots against ``holdings.json``."""
    stmt: dict[tuple[str, str], float] = {}
    for row in open_positions:
        key = (str(row.get("subaccount") or "").upper(), canonicalize_ticker(row.get("ticker") or ""))
        if not key[1]:
            continue
        stmt[key] = stmt.get(key, 0.0) + float(row.get("shares") or 0)

    hold: dict[tuple[str, str], float] = {}
    for row in holdings:
        if not isinstance(row, dict) or "ticker" not in row:
            continue
        sub = str(row.get("subaccount") or "").upper()
        key = (sub, canonicalize_ticker(row.get("ticker") or ""))
        if not key[1]:
            continue
        hold[key] = hold.get(key, 0.0) + float(row.get("shares") or 0)

    keys = sorted(set(stmt) | set(hold))
    out = []
    for key in keys:
        s = round(stmt.get(key, 0.0), 4)
        h = round(hold.get(key, 0.0), 4)
        delta = round(s - h, 4)
        out.append({
            "subaccount": key[0],
            "ticker": key[1],
            "statement_shares": s,
            "holdings_shares": h,
            "delta": delta,
            "ok": abs(delta) <= abs_tol,
        })
    return out


if __name__ == "__main__":
    directory = os.path.join(os.path.dirname(os.path.abspath(__file__)), "xtb_statements")
    parsed = parse_xtb_statements(directory)
    print(f"files: {parsed['files']}")
    print(f"closed: {len(parsed['closed_positions'])}")
    print(f"cash: {len(parsed['cash_flows'])}")
    print(f"open: {len(parsed['open_positions'])}")
    realized = sum(r["net_profit"] for r in parsed["closed_positions"])
    print(f"realized native (mixed ccy, not PLN): {realized:.2f}")
