#!/usr/bin/env python3
"""Write 30_Finance/Invest/NW_CURRENT.md from the NEWEST snapshot (any xtb_source).

Usage (fable_venv):
  python3 dashboard/write_nw_current.py                        # keeps the stored verification for this close, else "niezweryfikowane (tylko cron)"
  python3 dashboard/write_nw_current.py --verified "<tekst>"   # routine/Main after its dry-run check (stored in the sidecar)
Verification is stored in dashboard/nw_current_verification.json keyed by close date (and the
snapshot total), so any regeneration keeps it. Never reads or writes STATE.md.
This is the ONLY writer of NW_CURRENT.md. Do not change the format without the owner's consent.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from datetime import datetime, timedelta, date
from zoneinfo import ZoneInfo

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
VAULT = os.path.dirname(SCRIPT_DIR)
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

APP_STATE = os.path.join(SCRIPT_DIR, "app_state.json")
OUT = os.path.join(VAULT, "30_Finance", "Invest", "NW_CURRENT.md")
WARSAW = ZoneInfo("Europe/Warsaw")
VERIFICATION_FILE = os.path.join(SCRIPT_DIR, "nw_current_verification.json")
UNVERIFIED = "niezweryfikowane (tylko cron)"
CLOSE_GRACE_MIN = 30  # the 22:15 cron needs a moment after the 16:00 NY close


def pln(value, signed=False) -> str:
    v = float(value or 0)
    sign = ("+" if v > 0 else "-" if v < 0 else "") if signed else ("-" if v < 0 else "")
    whole, frac = f"{abs(v):,.2f}".split(".")
    return f"{sign}{whole.replace(',', ' ')},{frac} zł"


MORNING_FROM, MORNING_TO = "03:20", "05:45"  # official PC night collection (night_collect.ps1, 04:00)
MORNING_SOURCE = "Fable Manual XTB Capture (Tampermonkey)"


def is_morning_pc(s: dict) -> bool:
    """PC snapshot from the 04:00 collection window (reflects the previous US close)."""
    try:
        hm = snapshot_dt(s).strftime("%H:%M")
    except (TypeError, ValueError):
        return False
    return str(s.get("xtb_source") or "") == MORNING_SOURCE and MORNING_FROM <= hm <= MORNING_TO


def session_day(s: dict) -> str:
    """US session the snapshot closes: same day for 22:15, previous NYSE day for a morning PC snapshot."""
    if not is_morning_pc(s):
        return str(s.get("date"))[:10]
    from price_sources import nyse_is_trading_day
    day = snapshot_dt(s).date() - timedelta(days=1)
    for _ in range(10):
        if nyse_is_trading_day(day.isoformat()):
            break
        day -= timedelta(days=1)
    return day.isoformat()


def close_snapshots(state: dict) -> list:
    out, mornings = [], {}
    for s in state.get("snapshots") or []:
        if not isinstance(s, dict):
            continue
        if str(s.get("date") or "")[10:16] == "T22:15" and str(s.get("xtb_source") or "").startswith("daily_close"):
            out.append(s)
        elif is_morning_pc(s):
            d = snapshot_dt(s).date().isoformat()
            if d not in mornings or snapshot_dt(s) < snapshot_dt(mornings[d]):
                mornings[d] = s  # first of the day wins; later duplicates (e.g. 05:40) ignored
    out.extend(mornings.values())
    return sorted(out, key=snapshot_dt)


def snapshot_dt(snapshot: dict) -> datetime:
    dt = datetime.fromisoformat(str(snapshot.get("date") or "").replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=WARSAW)
    return dt.astimezone(WARSAW)


def newest_intraday(state: dict, close: dict):
    """Truly newest non-close snapshot (by parsed time), only if newer than the close."""
    best, best_dt = None, snapshot_dt(close)
    for s in state.get("snapshots") or []:
        if not isinstance(s, dict) or s is close:
            continue
        try:
            dt = snapshot_dt(s)
        except (TypeError, ValueError):
            continue
        if dt > best_dt:
            best, best_dt = s, dt
    return best


def load_verifications() -> dict:
    try:
        with open(VERIFICATION_FILE, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def stored_verification(close: dict):
    entry = load_verifications().get(str(close.get("date"))[:10]) or {}
    try:
        same = abs(float(entry.get("total")) - float(close.get("total") or 0)) < 0.005
    except (TypeError, ValueError):
        same = False
    return entry.get("text") if same and entry.get("text") else None


def store_verification(close: dict, text: str, now: datetime) -> None:
    data = load_verifications()
    data[str(close.get("date"))[:10]] = {
        "text": text,
        "total": close.get("total"),
        "snapshot": close.get("date"),
        "at": now.astimezone(WARSAW).isoformat(timespec="seconds"),
    }
    atomic_write(VERIFICATION_FILE, json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def last_completed_us_session(now: datetime) -> str:
    from price_sources import nyse_is_trading_day, us_close_datetime
    day = now.astimezone(WARSAW).date()
    for _ in range(15):
        iso = day.isoformat()
        if nyse_is_trading_day(iso) and now >= us_close_datetime(iso) + timedelta(minutes=CLOSE_GRACE_MIN):
            return iso
        day -= timedelta(days=1)
    return day.isoformat()


STALE_HOURS = 36


def all_snapshots(state: dict) -> list:
    out = []
    for s in state.get("snapshots") or []:
        if not isinstance(s, dict):
            continue
        try:
            snapshot_dt(s)
        except (TypeError, ValueError):
            continue
        out.append(s)
    return sorted(out, key=snapshot_dt)


def newest_snapshot(state: dict):
    snaps = all_snapshots(state)
    return snaps[-1] if snaps else None


def previous_day_snapshot(state: dict, cur: dict):
    """Newest snapshot from an earlier Warsaw calendar day than cur."""
    day = snapshot_dt(cur).date()
    prev = [s for s in all_snapshots(state) if snapshot_dt(s).date() < day]
    return prev[-1] if prev else None


def build(state: dict, verified: str | None, now: datetime) -> str:
    cur = newest_snapshot(state)
    if cur is None:
        raise RuntimeError("no snapshots in app_state.json")
    prev = previous_day_snapshot(state, cur)
    cur_dt = snapshot_dt(cur)
    lines = [
        "# NW_CURRENT - aktualny stan majątku (najnowszy snapshot)",
        "",
        "> Plik generuje wyłącznie dashboard/write_nw_current.py; nie edytuj ręcznie i nie zmieniaj formatu.",
        f"> Zrodlo: najnowszy snapshot (dowolne xtb_source), czas snapshotu: {cur_dt.strftime('%Y-%m-%d %H:%M')} (Warszawa). Plik: `dashboard/app_state.json`. STATE.md nie jest używany.",
        "",
    ]
    age_h = (now.astimezone(WARSAW) - cur_dt).total_seconds() / 3600
    if age_h > STALE_HOURS:
        lines += [f"**STALE: najnowszy snapshot ma {age_h:.0f} h (limit {STALE_HOURS} h). Liczby mogą być nieaktualne.**", ""]
    usd = cur.get("usdpln")
    lines += [
        f"- Snapshot: **{cur_dt.strftime('%Y-%m-%d %H:%M')}** (wpis `{cur['date']}`)",
        f"- Majątek brutto: **{pln(cur.get('total'))}** (netto po Belce szac.: {pln(cur.get('total_real'))})",
        f"- XTB: {pln(cur.get('xtb'))} | Trade Republic: {pln(cur.get('tr'))} | Gotówka: {pln(cur.get('cash'))} | DadBond: {pln(cur.get('loan'))}",
        f"- USD/PLN: {float(usd):.6f}".replace(".", ",") if usd else "- USD/PLN: brak",
        f"- xtb_source: `{cur.get('xtb_source')}`",
    ]
    if prev:
        dg = float(cur.get("total") or 0) - float(prev.get("total") or 0)
        dn = float(cur.get("total_real") or 0) - float(prev.get("total_real") or 0)
        lines.append(f"- Zmiana vs najnowszy snapshot z poprzedniego dnia ({snapshot_dt(prev).strftime('%Y-%m-%d %H:%M')}): brutto {pln(dg, True)}, netto {pln(dn, True)}")
    lines += [
        f"- Weryfikacja: {verified or stored_verification(cur) or UNVERIFIED}",
        f"- Wygenerowano: {now.astimezone(WARSAW).strftime('%Y-%m-%d %H:%M')} (Warszawa)",
        "",
        "Szczegóły i historia: `30_Finance/Invest/NW_SOURCE.md`, dziennik `30_Finance/Invest/JOURNAL/NW_<data>.md`.",
        "",
    ]
    return "\n".join(lines)


def atomic_write(path: str, text: str) -> None:
    d = os.path.dirname(path)
    fd, tmp = tempfile.mkstemp(prefix="." + os.path.basename(path) + ".", suffix=".tmp", dir=d)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
        os.chmod(tmp, 0o644)
        os.replace(tmp, path)
    except Exception:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise


def write_nw_current(verified: str | None = None, now: datetime | None = None) -> str:
    now = now or datetime.now(WARSAW)
    with open(APP_STATE, "r", encoding="utf-8") as fh:
        state = json.load(fh)
    if verified and verified != UNVERIFIED:
        cur = newest_snapshot(state)
        if cur is not None:
            store_verification(cur, verified, now)
    elif verified == UNVERIFIED:
        verified = None  # never overwrite a stored verification with the cron default
    text = build(state, verified, now)
    atomic_write(OUT, text)
    return text


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--verified", help="verification text, e.g. result of the routine's dry-run comparison")
    ap.add_argument("--print-only", action="store_true", help="print, do not write")
    args = ap.parse_args(argv)
    if args.print_only:
        with open(APP_STATE, "r", encoding="utf-8") as fh:
            print(build(json.load(fh), args.verified, datetime.now(WARSAW)))
        return 0
    print(write_nw_current(args.verified))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
