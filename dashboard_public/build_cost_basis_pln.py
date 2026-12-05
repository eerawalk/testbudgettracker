#!/usr/bin/env python3
"""
Build dashboard/cost_basis_pln.json - koszt otwartych pozycji XTB w PLN po
faktycznym kursie przewalutowania XTB (spec: 30_Finance/Invest/MEMOS/XIRR_2026-10-12.md).

Konto USD: kazdy lot dostaje srednia kursu PLN/USD wszystkich zasilen konta USD
do chwili otwarcia lotu (przewalutowania XTB z komentarza "Exchange rate",
wplata Pekao wg Money Manager, transfery eWallet z kwota PLN z drugiego konta).
Konto PLN / IKE: koszt = Value - Gross Profit z arkusza Open Positions (PLN).
Pozycje nieobecne w pliku liczone sa po staremu (avg_price x kurs).
Korekty trwale (spin-off, np. SPGI->MBGL 2026-07-01): cost_basis_overrides.json,
nakladane po odczycie XTB (apply_overrides) - przezywaja kazdy nowy eksport.

Usage: python3 build_cost_basis_pln.py [--dry-run]
"""
from __future__ import annotations

import datetime as dt
import glob
import json
import os
import sys
import warnings
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
STMT = os.path.join(HERE, "xtb_statements")
OUT = os.path.join(HERE, "cost_basis_pln.json")
OVERRIDES = os.path.join(HERE, "cost_basis_overrides.json")

# Zasilenia konta USD bez kursu w wyciagu: ID operacji -> PLN faktycznie zaplacone.
KNOWN_PLN = {
    "886908646": 2279.49,   # 2025-07-30 Pekao 611,31 USD (Money Manager)
    "1151732136": 2000.00,  # 2026-02-26 eWallet z PLN 2000,00
    "1173044200": 3000.00,  # 2026-03-11 eWallet z PLN 3000,00
    "1176338220": 7498.60,  # 2026-03-13 eWallet z EUR 1770,12 x 4,2362
    "1295207185": 2000.02,  # 2026-06-03 eWallet z PLN 2000,02
    "1307886959": 1000.00,  # 2026-06-11 eWallet z PLN 1000,00
}


def _sheet(path, name, header):
    import openpyxl
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        wb = openpyxl.load_workbook(path, data_only=True)
    out, hdr = [], None
    for r in wb[name].iter_rows(values_only=True):
        if r and r[0] == header:
            hdr = list(r)
            continue
        if hdr and r and r[0] is not None:
            out.append(dict(zip(hdr, r)))
    return out


def _latest(prefix):
    files = sorted(glob.glob(os.path.join(STMT, prefix + "_*.xlsx")))
    return files[-1] if files else None


def _tk(t):
    t = str(t or "").upper().replace(".US", "")
    return "GOOGL" if t in ("GOOG", "GOOGC") else t


def usd_lots(path):
    cash, seen = [], set()
    for r in _sheet(path, "Cash Operations", "Type"):
        if r.get("Time") is None or r.get("Amount") is None or r["ID"] in seen:
            continue
        seen.add(r["ID"])
        cash.append(r)
    cash.sort(key=lambda r: r["Time"])
    usd = pln = 0.0
    hist = []
    for r in cash:
        a = float(r["Amount"])
        cm = str(r.get("Comment") or "")
        if r["Type"] == "Transfer" and "Exchange rate:" in cm:
            usd += a
            pln += a / float(cm.split("Exchange rate:")[1].split()[0].strip(","))
        elif str(r["ID"]) in KNOWN_PLN:
            usd += a
            pln += KNOWN_PLN[str(r["ID"])]
        if usd > 0:
            hist.append((r["Time"], pln / usd))
    lots = defaultdict(lambda: [0.0, 0.0, 0.0])
    for l in _sheet(path, "Open Positions", "Product"):
        if l.get("Type") != "BUY":
            continue
        ts = l["Open time (UTC)"] + dt.timedelta(seconds=60)
        rate = None
        for t, a in hist:
            if t <= ts:
                rate = a
        vol, px = float(l["Volume"]), float(l["Open price"])
        k = "USD:" + _tk(l["Ticker"])
        lots[k][0] += vol
        lots[k][1] += vol * px * (rate or 0)
        lots[k][2] += vol * px
    return {k: {"shares": round(v[0], 4), "cost_pln": round(v[1], 2), "cost_usd": round(v[2], 2)}
            for k, v in lots.items()}


def pln_lots(path, sub):
    out = {}
    for r in _sheet(path, "Open Positions", "Product"):
        if r.get("Category") != "STOCK":
            continue
        cost = float(r["Value"]) - float(r["Gross Profit"] or 0)
        if cost <= 0.01:
            continue  # np. MBGL 0,01 USD - zostaje avg_price x kurs
        out["%s:%s" % (sub, _tk(r["Ticker"]))] = {"shares": round(float(r["Volume"]), 4), "cost_pln": round(cost, 2)}
    return out


def apply_overrides(lots, path=OVERRIDES):
    """Spin-off: koszt rodzica sprzed podzialu -> parent_pct / child_pct (Form 8937).
    Tylko gdy XTB nie skorygowal sam: rodzic ~pre_spin_cost_pln, dziecko brak/~0, akcje zgodne."""
    try:
        with open(path, encoding="utf-8") as f:
            rules = (json.load(f) or {}).get("spinoffs") or []
    except (OSError, ValueError):
        return []
    applied = []
    for r in rules:
        par, ch = r["parent"], r["child"]
        base, tol, sh = float(r["pre_spin_cost_pln"]), float(r.get("tolerance_pln", 1.0)), float(r["shares"])
        pl, cl = lots.get(par), lots.get(ch)
        if not pl or abs(pl["shares"] - sh) > 1e-4 or abs(pl["cost_pln"] - base) > tol:
            continue
        if cl and float(cl.get("cost_pln") or 0) > 1.0:
            continue
        lots[par] = dict(pl, cost_pln=round(base * float(r["parent_pct"]), 2), override=r["id"])
        lots[ch] = {"shares": round(sh * float(r.get("ratio", 1.0)), 4),
                    "cost_pln": round(base * float(r["child_pct"]), 2), "override": r["id"]}
        applied.append(r["id"])
    return applied


def build():
    lots, files = {}, []
    for prefix, fn in (("USD", usd_lots), ("PLN", lambda p: pln_lots(p, "PLN")), ("IKE", lambda p: pln_lots(p, "IKE"))):
        p = _latest(prefix)
        if p:
            files.append(os.path.basename(p))
            lots.update(fn(p))
    overrides = apply_overrides(lots)
    return {
        "generated": dt.datetime.now().strftime("%Y-%m-%d %H:%M"),
        "method": "XIRR_2026-10-12 - koszt w PLN po kursie XTB; klucz SUBKONTO:TICKER; stosowany tylko gdy shares zgodne",
        "files": files,
        "overrides": overrides,
        "lots": dict(sorted(lots.items())),
    }


if __name__ == "__main__":
    data = build()
    if "--dry-run" in sys.argv:
        print(json.dumps(data, indent=2, ensure_ascii=False))
    else:
        with open(OUT, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
        print("wrote", OUT, len(data["lots"]), "lots")
