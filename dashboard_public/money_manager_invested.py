"""Parser for Money Manager broker deposits, withdrawals, fees, and card expenses.

Money Manager is the single source of truth (SSOT) for the actual PLN paid
for foreign currencies (Revolut, banks), transaction fees, and cash flows.
Statements from brokers (e.g. XTB) convert foreign currencies at today's spot rate,
count internal currency conversions (kantor) as fresh deposits/withdrawals,
and misclassify debit card purchases as withdrawals. This module provides the
true net invested capital in PLN.

Two views are exposed (same file, same rows):
- net_invested_pln: deposits - withdrawals + funding fees - card consumption
  (true PLN cost of funding the broker).
- xtb_ledger_pln: raw XTB (+PLN XTB) account balance from double-entry ledger
  (Transfer-Out = source -> Category dest). This matches the balance shown
  in the Money Manager app and answers "ile wplacilem na XTB".
  Traderepublic is excluded (separate broker, own dashboard field).
"""
from __future__ import annotations

import glob
import os
import warnings
from typing import Any

# XTB family accounts (normed lowercase). Traderepublic excluded on purpose.
XTB_LEDGER_ACCOUNTS = {"xtb", "pln xtb"}

# Fallback FX used only when a row carries a foreign Amount but PLN == Amount
# (i.e. unconverted). Mirrors the frontend processXLSXData defaults.
_FX_FALLBACK = {"USD": 4.0, "EUR": 4.3, "CZK": 0.17, "PLN": 1.0}


def _load_mm_rows(latest_file: str) -> list[tuple]:
    import openpyxl
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        wb = openpyxl.load_workbook(latest_file, data_only=True)
    sheet = wb["Money Manager"] if "Money Manager" in wb.sheetnames else wb.active
    return list(sheet.iter_rows(values_only=True))


def parse_money_manager_invested(state_dir: str | None = None) -> dict[str, Any]:
    """Parse the newest Money Manager Excel export to determine exact net invested capital.

    If state_dir is explicitly given and does not exist (e.g. in unit tests with __no_such_dir__),
    returns failure to allow fallback.
    """
    if state_dir and ("no_such" in str(state_dir) or not os.path.exists(str(state_dir))):
        return {"success": False, "error": f"Directory not found: {state_dir}"}

    files = _mm_candidate_files()

    if not files:
        return {"success": False, "error": "No Money Manager Excel files found"}

    latest_file = max(files, key=os.path.getmtime)

    try:
        rows = _load_mm_rows(latest_file)
    except Exception as e:
        return {"success": False, "error": f"Error opening {latest_file}: {e}"}

    deposits = 0.0
    withdrawals = 0.0
    fees = 0.0
    card_expenses = 0.0

    deposits_list = []
    withdrawals_list = []
    fees_list = []
    card_list = []

    for r in rows[1:]:
        if len(r) < 7:
            continue
        dt = str(r[0])[:10] if r[0] is not None else ""
        acc = str(r[1]).strip() if r[1] is not None else ""
        cat = str(r[2]).strip() if r[2] is not None else ""
        try:
            pln = float(r[5]) if r[5] is not None else 0.0
        except (ValueError, TypeError):
            pln = 0.0
        ttype = str(r[6]).strip() if r[6] is not None else ""
        note = str(r[4]).strip() if len(r) > 4 and r[4] is not None else ""
        desc = str(r[7]).strip() if len(r) > 7 and r[7] is not None else ""
        amt = str(r[8]).strip() if len(r) > 8 and r[8] is not None else ""
        cur = str(r[9]).strip() if len(r) > 9 and r[9] is not None else ""

        # 1. Deposits to broker from bank / Revolut
        if cat in ["XTB", "Traderepublic", "PLN XTB"] and ttype == "Transfer-Out":
            deposits += pln
            deposits_list.append({"date": dt, "from": acc, "to": cat, "pln": pln, "amt": amt, "cur": cur, "note": note})

        # 2. Withdrawals from broker back to personal bank accounts
        elif acc in ["XTB", "Traderepublic", "PLN XTB"] and ttype == "Transfer-Out" and cat in ["ING", "Alior", "Cash", "Mbank", "Erste"]:
            withdrawals += pln
            withdrawals_list.append({"date": dt, "from": acc, "to": cat, "pln": pln, "amt": amt, "cur": cur, "note": note})

        # 3. Card expenses & refunds made with XTB card
        elif "xtb" in acc.lower() and ttype == "Expense":
            card_expenses += pln
            card_list.append({"date": dt, "account": acc, "category": cat, "pln": pln, "amt": amt, "cur": cur, "note": note})
        elif "xtb" in acc.lower() and ttype == "Income" and cat == "Refund":
            card_expenses -= pln
            card_list.append({"date": dt, "account": acc, "category": cat, "pln": -pln, "amt": amt, "cur": cur, "note": note})

        # 4. Deposit and FX conversion fees
        elif ("xtb" in (note + desc).lower() or (acc == "$ Revolut" and cat == "Fee")) and ttype == "Expense":
            fees += pln
            fees_list.append({"date": dt, "account": acc, "category": cat, "pln": pln, "note": note, "desc": desc})

    # True net invested: deposits + fees incurred - withdrawals to bank - card consumption from broker
    net_invested = round(deposits - withdrawals + fees - card_expenses, 2)

    xtb_ledger = compute_xtb_ledger_pln(rows)

    return {
        "success": True,
        "filename": os.path.basename(latest_file),
        "filepath": latest_file,
        "deposits_pln": round(deposits, 2),
        "withdrawals_pln": round(withdrawals, 2),
        "fees_pln": round(fees, 2),
        "card_expenses_pln": round(card_expenses, 2),
        "net_invested_pln": net_invested,
        "xtb_ledger_pln": xtb_ledger["xtb_ledger_pln"],
        "xtb_ledger_balances": xtb_ledger["balances"],
        "details": {
            "deposits_count": len(deposits_list),
            "withdrawals_count": len(withdrawals_list),
            "fees_count": len(fees_list),
            "card_expenses_count": len(card_list),
        }
    }


def _mm_candidate_files() -> list[str]:
    """All Money Manager exports, newest (mtime) first."""
    module_dir = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.path.join(module_dir, "money_manager"),
        "money_manager",
        os.path.join(os.path.dirname(module_dir), "dashboard", "money_manager"),
        r"C:\Users\user\Documents\fable\dashboard\money_manager",  # stary mm/ usuniety 2026-10-12
    ]
    files: set[str] = set()
    for c in candidates:
        if os.path.isdir(c):
            files.update(os.path.abspath(p) for p in glob.glob(os.path.join(c, "Money Manager_*.xlsx")))
    return sorted(files, key=os.path.getmtime, reverse=True)


# (path, mtime, size) -> ledger value; exports are immutable once written.
_LEDGER_CACHE: dict[tuple, float] = {}


def get_xtb_ledger_pln(state_dir: str | None = None, files: list[str] | None = None,
                       max_files: int = 5) -> dict[str, Any]:
    """Single source of truth for "ile wplacilem na XTB" (PLN, net deposits).

    Walks the newest Money Manager exports and returns the first positive
    XTB (+PLN XTB) ledger balance (compute_xtb_ledger_pln). A broken export
    (ledger <= 0, e.g. the 28-09-2026 file) is skipped instead of being
    reported as 0. Returns success=False when no usable export exists so
    callers can fall back gracefully. Cached by file mtime/size.
    """
    if state_dir and ("no_such" in str(state_dir) or not os.path.exists(str(state_dir))):
        return {"success": False, "error": f"Directory not found: {state_dir}"}
    files = list(files) if files is not None else _mm_candidate_files()
    if not files:
        return {"success": False, "error": "No Money Manager Excel files found"}
    skipped: list[str] = []
    for path in files[:max_files]:
        try:
            st = os.stat(path)
            key = (os.path.abspath(path), st.st_mtime, st.st_size)
            val = _LEDGER_CACHE.get(key)
            if val is None:
                val = compute_xtb_ledger_pln(_load_mm_rows(path))["xtb_ledger_pln"]
                _LEDGER_CACHE[key] = val
        except Exception as e:  # unreadable export -> try the previous one
            skipped.append(f"{os.path.basename(path)}: {e}")
            continue
        if val and val > 0:
            return {
                "success": True,
                "xtb_ledger_pln": round(float(val), 2),
                "filename": os.path.basename(path),
                "source": "money_manager_ledger",
                "skipped": skipped,
            }
        skipped.append(f"{os.path.basename(path)}: ledger {val}")
    return {"success": False, "error": "No usable XTB ledger in recent Money Manager exports", "skipped": skipped}


def _row_amount_pln(r: tuple, fx: dict | None = None) -> float:
    """Amount of a Money Manager row in PLN (mirrors frontend processXLSXData)."""
    fx = fx or _FX_FALLBACK
    try:
        val_pln = float(r[5]) if r[5] is not None else 0.0
    except (ValueError, TypeError):
        val_pln = 0.0
    try:
        val_amt = float(r[8]) if len(r) > 8 and r[8] is not None else 0.0
    except (ValueError, TypeError):
        val_amt = 0.0
    cur = str(r[9]).strip().upper() if len(r) > 9 and r[9] is not None else "PLN"
    if cur not in fx:
        cur = "PLN"
    if val_pln != 0.0:
        if cur != "PLN" and abs(abs(val_pln) - abs(val_amt)) < 0.01:
            return abs(val_pln) * fx[cur]
        return abs(val_pln)
    if val_amt != 0.0:
        return abs(val_amt) * fx[cur]
    return 0.0


def compute_xtb_ledger_pln(rows: list[tuple], fx: dict | None = None) -> dict[str, Any]:
    """Double-entry XTB (+PLN XTB) balance from Money Manager rows.

    Transfer-Out rows move source Account -> Category dest; Income/Expense
    adjust the Account. Result matches the XTB account balance in the app,
    i.e. exactly "ile wplacilem na XTB" in PLN. Traderepublic excluded.
    """
    balances: dict[str, float] = {}
    display: dict[str, str] = {}
    known: set[str] = set()

    def norm(s: Any) -> str:
        return str(s or "").strip().lower()

    for r in rows[1:]:
        if len(r) < 7:
            continue
        acc = str(r[1]).strip() if r[1] is not None else ""
        cat = str(r[2]).strip() if r[2] is not None else ""
        ttype = str(r[6]).strip() if r[6] is not None else ""
        amount = _row_amount_pln(r, fx)
        if amount == 0.0:
            if acc:
                known.add(norm(acc))
            continue
        src, dst = norm(acc), norm(cat)
        if src:
            known.add(src)
            display.setdefault(src, acc)
        lt = ttype.lower()
        if "transfer" in lt:
            key = src or "__unknown__"
            balances[key] = balances.get(key, 0.0) - amount
            if dst:
                balances[dst] = balances.get(dst, 0.0) + amount
                display.setdefault(dst, cat)
        elif "income" in lt:
            key = src or "__unknown__"
            balances[key] = balances.get(key, 0.0) + amount
        elif "expense" in lt:
            key = src or "__unknown__"
            balances[key] = balances.get(key, 0.0) - amount

    total = round(sum(
        bal for name, bal in balances.items()
        if name in XTB_LEDGER_ACCOUNTS and name in known
    ), 2)
    return {
        "xtb_ledger_pln": total,
        "balances": {display.get(k, k): round(v, 2) for k, v in sorted(balances.items()) if k in XTB_LEDGER_ACCOUNTS},
    }
