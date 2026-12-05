#!/usr/bin/env python3
"""Save a daily net-worth snapshot after US market close, without opening the dashboard.

US cash equities close at 16:00 Eastern = 22:00 Warsaw. This job is meant to run
weekdays at 22:15 Warsaw, plus at logon as a catch-up if the PC was off.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)
os.chdir(SCRIPT_DIR)

from data_store import atomic_write_json, load_app_state, save_app_state, prune_net_worth_backups  # noqa: E402
from holding_valuation import canonicalize_ticker, instrument_quote_currency  # noqa: E402
from sync_portfolio import sync_portfolio_now  # noqa: E402
from data_store import load_holdings_with_source  # noqa: E402
from price_sources import (  # noqa: E402
    fetch_fx_at_close,
    fetch_fx_rates,
    fetch_live_prices,
    fetch_session_closes,
    nyse_is_trading_day,
    read_xtb_live_state,
    us_close_datetime,
    xtb_live_state_post_close,
    xtb_equity_fx_haircut_pln,
    XTB_EQUITY_FX_HAIRCUT,
)

WARSAW = ZoneInfo("Europe/Warsaw")
MARKET_CLOSE_HOUR = 22
MARKET_CLOSE_MINUTE = 0
BELKA_RATE = 0.19
XTB_FX_SPREAD = 0.005
TASK_NAME = "FableDailyNetWorth"
CATCHUP_TASK_NAME = "FableDailyNetWorthCatchup"
LOG_FILE = os.path.join(SCRIPT_DIR, "daily_net_worth.log")
# 2026-10-09: wait for official closes (Yahoo regularMarketTime >= 16:00 NY) up to this
# many minutes after the US close before saving with whatever is available.
CLOSE_FINAL_WAIT_MIN = 40
XTB_SOURCE_MODEL = "daily_close_model"
XTB_SOURCE_BROKER = "daily_close_broker_sync"


def _r2(value) -> float:
    try:
        return round(float(value or 0), 2)
    except (TypeError, ValueError):
        return 0.0


def _fx(value) -> float:
    """FX rates keep full precision (6 dp); _r2 turned 3.90225 into 3.9."""
    try:
        return round(float(value or 0), 6)
    except (TypeError, ValueError):
        return 0.0


def dadbond_value(app_state: dict, day: str) -> float:
    """DadBond (loan) on `day`: every loanDb_v2 tx grown (1+rate)^(days/365) from its date,
    rate = inputs.loanRate (%), withdrawals negative. Same formula as the dashboard."""
    inputs = (app_state or {}).get("inputs") or {}
    try:
        rate = float(inputs.get("loanRate") if inputs.get("loanRate") is not None else 7.0) / 100.0
    except (TypeError, ValueError):
        rate = 0.07
    target = date.fromisoformat(str(day)[:10])
    total = 0.0
    for tx in (app_state or {}).get("loanDb_v2") or []:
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


def target_session_date(now: datetime) -> str:
    """Last US cash-session date whose close has already passed in Warsaw (weekdays only)."""
    if now.tzinfo is None:
        now = now.replace(tzinfo=WARSAW)
    else:
        now = now.astimezone(WARSAW)

    close_passed = (now.hour, now.minute) >= (MARKET_CLOSE_HOUR, MARKET_CLOSE_MINUTE)
    cursor = now.date() if (now.weekday() < 5 and close_passed) else now.date() - timedelta(days=1)
    while cursor.weekday() >= 5:
        cursor -= timedelta(days=1)
    return cursor.isoformat()


def already_saved_for_day(snapshots, day: str) -> bool:
    prefix = str(day)[:10]
    for snap in snapshots or []:
        if str((snap or {}).get("date") or "")[:10] == prefix:
            return True
    return False


def should_write_daily_snapshot(snapshots, now: datetime, force: bool = False) -> bool:
    if force:
        return True
    return not already_saved_for_day(snapshots, target_session_date(now))


def _is_taxable(stock: dict) -> bool:
    return str(stock.get("subaccount") or "").upper() != "IKE"


def _is_xtb_fx_exposed(stock: dict) -> bool:
    sub = str(stock.get("subaccount") or "").upper()
    if sub == "TRADE REPUBLIC":
        return False
    quote = instrument_quote_currency(stock.get("ticker"))
    if quote in ("USD", "EUR"):
        return True
    return str(stock.get("currency") or "").upper() in ("USD", "EUR")


def mm_xtb_invested_pln() -> float | None:
    """Money Manager XTB ledger (SSOT for snapshot.investment) or None."""
    try:
        from money_manager_invested import get_xtb_ledger_pln
        res = get_xtb_ledger_pln()
    except Exception:
        return None
    if res.get("success") and (res.get("xtb_ledger_pln") or 0) > 0:
        return round(float(res["xtb_ledger_pln"]), 2)
    return None


def build_snapshot_from_portfolio(portfolio: dict, app_state: dict, when: datetime | None = None,
                                  xtb_invested_pln: float | None = None) -> dict:
    when = when or datetime.now(WARSAW)
    if when.tzinfo is None:
        when = when.replace(tzinfo=WARSAW)
    inputs = (app_state or {}).get("inputs") or {}

    usdpln = _fx(portfolio.get("usd_pln") or inputs.get("usdpln") or 1)
    eurpln = _fx(portfolio.get("eur_pln") or inputs.get("eurpln") or 1)
    usdpln_net = _fx(portfolio.get("usd_pln_net") or usdpln * 0.995)
    eurpln_net = _fx(portfolio.get("eur_pln_net") or eurpln * 0.995)
    cash = _r2(portfolio.get("cash") if portfolio.get("cash") is not None else inputs.get("cash"))
    cash_usd = _r2(inputs.get("cash_usd"))
    cash_eur = _r2(inputs.get("cash_eur"))
    loan = _r2(portfolio.get("loan") if portfolio.get("loan") is not None else inputs.get("loan"))
    accounts = portfolio.get("accounts") or {}
    xtb = _r2(portfolio.get("xtb_total_pln"))
    xtb_net = _r2(portfolio.get("xtb_total_pln_net") or xtb)
    tr = _r2(accounts.get("trade_republic") if accounts.get("trade_republic") is not None else inputs.get("tr"))
    cash_usd_pln = cash_usd * usdpln
    cash_eur_pln = cash_eur * eurpln
    total = _r2(portfolio.get("total_net_worth"))
    extra_cash_pln = cash_usd_pln + cash_eur_pln
    if extra_cash_pln and abs(total - (cash + loan + xtb + tr)) < 1:
        total = _r2(total + extra_cash_pln)
    elif total <= 0:
        total = _r2(cash + extra_cash_pln + loan + xtb + tr)

    stocks = []
    for raw in portfolio.get("stocks") or []:
        ticker = canonicalize_ticker(raw.get("ticker") or "")
        if not ticker:
            continue
        pln_net = _r2(raw.get("pln_value"))
        pln_gross = _r2(raw.get("pln_value_brutto") if raw.get("pln_value_brutto") is not None else pln_net)
        profit_pln = _r2(raw.get("profit_pln"))
        cost_basis = _r2(raw.get("cost_basis"))
        quote = instrument_quote_currency(ticker)
        stocks.append(
            {
                "ticker": ticker,
                "shares": float(raw.get("shares") or 0),
                "price": _r2(raw.get("price")),
                "entry_price": _r2(raw.get("avg_price") or (cost_basis / float(raw.get("shares") or 1) if raw.get("shares") else 0)),
                "currency": str(raw.get("currency") or "USD").upper(),
                "subaccount": str(raw.get("subaccount") or "USD").upper(),
                "tech": bool(raw.get("tech")),
                "fx_rate": usdpln if quote == "USD" else eurpln if quote == "EUR" else 1,
                "fx_rate_net": usdpln_net if quote == "USD" else eurpln_net if quote == "EUR" else 1,
                "native_value": _r2(raw.get("native_value")),
                "pln_value": pln_gross,
                "pln_value_net_fx": pln_net,
                "fx_fee_pln": _r2(max(0.0, pln_gross - pln_net)),
                "cost_basis": cost_basis,
                "profit": _r2(raw.get("profit")),
                "profit_pln": profit_pln,
                "profit_pct": _r2(raw.get("profit_pct")),
            }
        )

    stocks_fx_fee = sum(_r2(st.get("fx_fee_pln")) for st in stocks if _is_xtb_fx_exposed(st))
    free_fx_fee = (_r2(portfolio.get("free_usd")) * usdpln + _r2(portfolio.get("free_eur")) * eurpln) * XTB_FX_SPREAD
    model_fx_fee = max(0.0, _r2(portfolio.get("xtb_model_pln")) - _r2(portfolio.get("xtb_model_pln_net")))
    # Mirror app.js getSnapshotXtbFxFee: cover ALL XTB USD/EUR positions (USD, PLN, IKE) + free USD/EUR; exclude TR.
    fx_exposed_pln = sum(_r2(st.get("pln_value")) for st in stocks if _is_xtb_fx_exposed(st))
    expected_floor = fx_exposed_pln * XTB_FX_SPREAD + free_fx_fee
    xtb_fx_fee = max(stocks_fx_fee + free_fx_fee, model_fx_fee)
    if xtb_fx_fee < expected_floor * 0.98:
        xtb_fx_fee = expected_floor
    xtb_net_fx = _r2(xtb - xtb_fx_fee) if xtb_fx_fee else xtb_net
    portfolio_pln = _r2(sum(st["pln_value"] for st in stocks))
    cost_basis_pln = _r2(sum(st["pln_value"] - st["profit_pln"] for st in stocks))
    profit_pln = _r2(portfolio_pln - cost_basis_pln)
    taxable_profit = sum(st["profit_pln"] for st in stocks if _is_taxable(st))
    belka = _r2(max(0.0, taxable_profit) * BELKA_RATE)
    total_after_fx_fee = _r2(total - xtb_fx_fee)
    idle = cash + cash_usd_pln + cash_eur_pln + _r2(portfolio.get("free_usd")) * usdpln + _r2(portfolio.get("free_eur")) * eurpln + _r2(portfolio.get("free_pln")) + _r2(portfolio.get("free_ike"))

    previous = (app_state or {}).get("snapshots") or []
    last = previous[-1] if previous else {}
    expected_return = last.get("expected_return") if isinstance(last, dict) else None

    return {
        "date": when.isoformat(),
        "total": total,
        "total_real": _r2(total_after_fx_fee - belka),
        "loan": loan,
        "xtb": xtb,
        "xtb_gross": xtb,
        "xtb_net_fx": xtb_net_fx,
        "xtb_fx_fee": _r2(xtb_fx_fee),
        "xtb_model": _r2(portfolio.get("xtb_model_pln")),
        "xtb_model_net_fx": _r2(portfolio.get("xtb_model_pln_net")),
        "xtb_broker_equity": portfolio.get("xtb_equity_pln"),
        "xtb_source": portfolio.get("xtb_close_source") or "daily_close",
        **({"xtb_fx_haircut_pln": portfolio["xtb_fx_haircut_pln"],
            "xtb_fx_haircut_rate": portfolio.get("xtb_fx_haircut_rate")}
           if portfolio.get("xtb_fx_haircut_pln") else {}),
        "total_after_fx_fee": total_after_fx_fee,
        "belka_tax": belka,
        "xtb_usd_native": _r2(accounts.get("usd")),
        "xtb_eur_native": _r2(accounts.get("eur")),
        "xtb_pln_native": _r2(accounts.get("pln")),
        "xtb_ike_native": _r2(accounts.get("ike")),
        "tr": tr,
        "cash": cash,
        "cash_usd": cash_usd,
        "cash_eur": cash_eur,
        "free_usd": _r2(portfolio.get("free_usd")),
        "free_eur": _r2(portfolio.get("free_eur")),
        "free_pln": _r2(portfolio.get("free_pln")),
        "free_ike": _r2(portfolio.get("free_ike")),
        "free_tr": _r2(inputs.get("free_tr")),
        "total_working": _r2(total - idle),
        "usdpln": usdpln,
        "eurpln": eurpln,
        "usdpln_net": usdpln_net,
        "eurpln_net": eurpln_net,
        # investment = wplaty netto na XTB: MM ledger (SSOT) > inputs > last snapshot.
        "investment": (_r2(xtb_invested_pln) if xtb_invested_pln and xtb_invested_pln > 0 else 0.0)
        or _r2(inputs.get("investment"))
        or next((_r2(s.get("investment")) for s in reversed(previous) if (s or {}).get("investment")), 0.0),
        "portfolio_pln": portfolio_pln,
        "cost_basis_pln": cost_basis_pln,
        "profit_pln": profit_pln,
        "expected_return": expected_return,
        "stocks": stocks,
    }


def _append_log(line: str) -> None:
    stamp = datetime.now(WARSAW).strftime("%Y-%m-%d %H:%M:%S")
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as handle:
            handle.write(f"{stamp} {line}\n")
    except OSError:
        pass



def write_net_worth_backup(app_state: dict, when: datetime | None = None) -> str:
    """Dump snapshots to net_worth_backup/ after US close (VPS + Syncthing)."""
    when = when or datetime.now(WARSAW)
    if when.tzinfo is None:
        when = when.replace(tzinfo=WARSAW)
    else:
        when = when.astimezone(WARSAW)
    backup_dir = os.path.join(SCRIPT_DIR, "net_worth_backup")
    os.makedirs(backup_dir, exist_ok=True)
    stamp = when.strftime("%Y-%m-%dT%H-%M-%S")
    out = os.path.join(backup_dir, f"net_worth_backup_{stamp}.json")
    payload = {"snapshots": (app_state or {}).get("snapshots") or []}
    import json
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
    try:
        prune_net_worth_backups(backup_dir)
    except Exception:
        pass
    return out


XTB_SUBACCOUNTS = ("USD", "PLN", "IKE")


def _apply_xtb_fx_haircut(portfolio: dict) -> float:
    """2026-10-13: model -> xStation equity. xtb = mid model - (FX-exposed PLN x
    XTB_EQUITY_FX_HAIRCUT); totals shifted by the same amount. xtb_model keeps the mid value."""
    usdpln = float(portfolio.get("usd_pln") or 0)
    exposed = sum(float(st.get("pln_value_brutto") or st.get("pln_value") or 0)
                  for st in portfolio.get("stocks") or []
                  if st.get("subaccount") in XTB_SUBACCOUNTS and (st.get("price_currency") or "USD") != "PLN")
    exposed += float(portfolio.get("free_usd") or 0) * usdpln
    cut = xtb_equity_fx_haircut_pln(exposed)
    for key in ("xtb_total_pln", "xtb_total_pln_net", "total_net_worth", "total_net_worth_net"):
        if portfolio.get(key) is not None:
            portfolio[key] = round(float(portfolio[key]) - cut, 2)
    portfolio["xtb_fx_haircut_pln"] = cut
    portfolio["xtb_fx_haircut_rate"] = XTB_EQUITY_FX_HAIRCUT
    return cut


def compute_close_portfolio(session_day: str, app_state: dict, *, now: datetime | None = None,
                            save: bool = False, live_state: dict | None = None,
                            wait_for_final: bool = True) -> dict:
    """Value the portfolio at the `session_day` US close (2026-10-09).

    - prices: yfinance regular-session daily close for every holding (waits up to
      CLOSE_FINAL_WAIT_MIN after the close for Yahoo to publish the official close);
    - FX: USD/PLN, EUR/PLN 5m bar at 16:00 New York;
    - XTB: broker equity from xtb_live_state.json ONLY if synced after that close on the
      same New York date; otherwise the model (holdings x close x FX + XTB free cash);
    - DadBond: loanDb_v2 accrued to session_day.
    """
    now = (now or datetime.now(WARSAW)).astimezone(WARSAW)
    close_dt = us_close_datetime(session_day)
    is_live_session = now.date().isoformat() == session_day
    holdings = load_holdings_with_source()[0]
    tickers = [h["ticker"] for h in holdings]

    deadline = close_dt + timedelta(minutes=CLOSE_FINAL_WAIT_MIN)
    while True:
        prices, sources, not_final, missing = fetch_session_closes(tickers, session_day)
        if not (wait_for_final and is_live_session and (not_final or missing)):
            break
        if datetime.now(WARSAW) >= deadline:
            break
        _append_log(f"waiting for official closes {session_day}: not_final={sorted(not_final)} missing={sorted(missing)}")
        time.sleep(60)

    notes = []
    if not_final:
        notes.append(f"closes not final: {sorted(not_final)}")
    if missing:
        if not is_live_session:
            raise RuntimeError(f"no {session_day} close for {sorted(missing)}; refusing to use live prices for a past day")
        live_prices, live_sources = fetch_live_prices(missing, force=True)
        for t in missing:
            if t in live_prices:
                prices[t] = live_prices[t]
                sources[t] = {"source": f"LIVE fallback ({(live_sources.get(t) or {}).get('source')})",
                              "at": (live_sources.get(t) or {}).get("at")}
        notes.append(f"no yfinance close, live fallback: {sorted(missing)}")

    fx = fetch_fx_at_close(session_day)
    if not fx:
        if not is_live_session:
            raise RuntimeError(f"no USD/PLN bar at the {session_day} close")
        fx = fetch_fx_rates(force=True)
        notes.append("FX close bar unavailable, live FX used")

    live_state = read_xtb_live_state() if live_state is None else live_state
    broker_ok, broker_reason = xtb_live_state_post_close(live_state, session_day)
    loan = dadbond_value(app_state, session_day)

    overrides = dict(
        prices_override=(prices, sources),
        fx_override=fx,
        xtb_live_override=live_state if broker_ok else {},
        loan_override=loan,
    )
    if save:
        portfolio = sync_portfolio_now(save=True, **overrides)
    else:
        from sync_portfolio import calculate_everything
        portfolio = calculate_everything(None, holdings, **overrides)
    portfolio["xtb_close_source"] = XTB_SOURCE_BROKER if broker_ok else XTB_SOURCE_MODEL
    if not broker_ok:
        _apply_xtb_fx_haircut(portfolio)
        if save:
            from sync_portfolio import PORTFOLIO_DATA_FILE, sanitize_portfolio_data
            atomic_write_json(PORTFOLIO_DATA_FILE, sanitize_portfolio_data(portfolio))
    portfolio["close_meta"] = {
        "session": session_day,
        "us_close_warsaw": close_dt.astimezone(WARSAW).isoformat(),
        "broker_sync": broker_reason,
        "broker_equity_seen": live_state.get("xtb_equity_pln"),
        "fx_sources": fx.get("sources"),
        "fx_at": fx.get("timestamps"),
        "notes": notes,
    }
    return portfolio


def save_daily_net_worth(*, force: bool = False, now: datetime | None = None, fetch=None) -> dict:
    now = now or datetime.now(WARSAW)
    if now.tzinfo is None:
        now = now.replace(tzinfo=WARSAW)
    else:
        now = now.astimezone(WARSAW)
    state = load_app_state()
    snaps = state.get("snapshots") or []
    # Always stamp the last US session whose close (22:00 Warsaw; 21:00 in the DST-gap
    # weeks) has passed. --force at 22:15 on a weekday -> today; never a future timestamp.
    session_day = target_session_date(now)
    if not force and not should_write_daily_snapshot(snaps, now, force=False):
        message = f"skip existing snapshot for {session_day}"
        _append_log(message)
        return {"saved": False, "reason": "already_saved", "day": session_day}
    if not nyse_is_trading_day(session_day):
        message = f"skip {session_day}: NYSE closed (holiday), no close snapshot"
        _append_log(message)
        print(f"[daily_net_worth] {message}")
        return {"saved": False, "reason": "nyse_closed", "day": session_day}

    if fetch is not None:
        portfolio = fetch()
    else:
        portfolio = compute_close_portfolio(session_day, state, now=now, save=True)
    meta = portfolio.get("close_meta") or {}
    if meta:
        _append_log(
            f"close {session_day}: xtb_source={portfolio.get('xtb_close_source')} "
            f"xtb={portfolio.get('xtb_total_pln')} model={portfolio.get('xtb_model_pln')} "
            f"usdpln={portfolio.get('usd_pln')} loan={portfolio.get('loan')} | {meta.get('broker_sync')}"
            + (f" | WARN {'; '.join(meta.get('notes'))}" if meta.get("notes") else "")
        )
    session_dt = datetime.fromisoformat(session_day).replace(
        hour=MARKET_CLOSE_HOUR, minute=15, tzinfo=WARSAW
    )
    snapshot = build_snapshot_from_portfolio(portfolio, state, when=session_dt,
                                             xtb_invested_pln=mm_xtb_invested_pln())
    # One post-close snapshot per session: upsert keyed by the fixed 22:15 timestamp and
    # drop older daily_close duplicates for that day. Intraday/manual snapshots are kept
    # (2026-10-03: snapshot_replace_day used to wipe every same-day snapshot).
    stale_close = [
        str(s.get("date"))
        for s in (state.get("snapshots") or [])
        if isinstance(s, dict)
        and str(s.get("date") or "")[:10] == session_day
        and str(s.get("xtb_source") or "").startswith("daily_close")
        and str(s.get("date")) != snapshot["date"]
    ]
    patch = {"snapshot_upsert": snapshot}
    if stale_close:
        patch["snapshot_delete"] = stale_close
    # DadBond accrues daily: keep inputs.loan at the value for the newest closed session.
    if fetch is None and session_day >= now.date().isoformat():
        fresh_inputs = dict((load_app_state().get("inputs") or {}))
        if fresh_inputs and fresh_inputs.get("loan") != snapshot["loan"]:
            fresh_inputs["loan"] = snapshot["loan"]
            patch["inputs"] = fresh_inputs
    saved = save_app_state(patch)
    message = f"saved {snapshot['total']:.2f} PLN for {session_day}"
    _append_log(message)
    print(f"[daily_net_worth] {message}")
    try:
        import pl_service
        pl = pl_service.get_pl_payload(force=False, persist=False, require_prices=True)
        if not pl.get("success"):
            _append_log(f"pl SKIPPED (keeping prior cache): {pl.get('error')} missing={pl.get('prices_missing')}")
            print(f"[daily_net_worth] P/L skipped, no prices for {pl.get('prices_missing')}")
        else:
            try:
                atomic_write_json(pl_service.PL_CACHE, pl)
            except Exception as exc:
                _append_log(f"pl cache write failed: {exc}")
            tr = (pl or {}).get("total_return") or {}
            _append_log(f"pl total={tr.get('pln')} xirr={tr.get('xirr')} twr={tr.get('twr')}")
    except Exception as exc:
        _append_log(f"pl cache refresh failed: {exc}")
        print(f"[daily_net_worth] P/L cache refresh failed: {exc}")
    backup_path = write_net_worth_backup(saved, when=session_dt)
    _append_log(f"backup {backup_path}")
    print(f"[daily_net_worth] backup {backup_path}")
    # 2026-10-10: refresh 30_Finance/Invest/NW_CURRENT.md for agents (non-fatal).
    if fetch is None:
        try:
            from write_nw_current import write_nw_current, UNVERIFIED
            write_nw_current(UNVERIFIED)
            _append_log("NW_CURRENT.md updated (niezweryfikowane)")
        except Exception as exc:
            _append_log(f"NW_CURRENT.md update failed: {exc}")
    return {
        "saved": True,
        "day": session_day,
        "total": snapshot["total"],
        "snapshots": len(saved.get("snapshots") or []),
        "backup": backup_path,
    }


def _task_xml(name: str, command: str, trigger_xml: str) -> str:
    return f"""<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>{name}: save Fable net-worth snapshot after US market close</Description>
  </RegistrationInfo>
  <Triggers>
    {trigger_xml}
  </Triggers>
  <Principals>
    <Principal id="Author">
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>true</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>false</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>true</WakeToRun>
    <ExecutionTimeLimit>PT30M</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>{command}</Command>
      <WorkingDirectory>{SCRIPT_DIR}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"""


def install_scheduled_task() -> None:
    daily_bat = os.path.join(SCRIPT_DIR, "daily_net_worth.bat")
    catchup_bat = os.path.join(SCRIPT_DIR, "daily_net_worth_catchup.bat")
    xml_dir = os.path.join(SCRIPT_DIR, "scratch")
    os.makedirs(xml_dir, exist_ok=True)

    daily_xml = os.path.join(xml_dir, "fable_daily_net_worth.xml")
    catchup_xml = os.path.join(xml_dir, "fable_daily_net_worth_catchup.xml")

    weekday_trigger = """<CalendarTrigger>
      <StartBoundary>2026-08-25T22:15:00</StartBoundary>
      <Enabled>true</Enabled>
      <ScheduleByWeek>
        <DaysOfWeek>
          <Monday /><Tuesday /><Wednesday /><Thursday /><Friday />
        </DaysOfWeek>
        <WeeksInterval>1</WeeksInterval>
      </ScheduleByWeek>
    </CalendarTrigger>"""
    logon_trigger = """<LogonTrigger>
      <Enabled>true</Enabled>
    </LogonTrigger>"""

    with open(daily_xml, "w", encoding="utf-16") as handle:
        handle.write(_task_xml(TASK_NAME, daily_bat, weekday_trigger))
    with open(catchup_xml, "w", encoding="utf-16") as handle:
        handle.write(_task_xml(CATCHUP_TASK_NAME, catchup_bat, logon_trigger))

    for name, xml_path in ((TASK_NAME, daily_xml), (CATCHUP_TASK_NAME, catchup_xml)):
        args = ["schtasks", "/Create", "/TN", name, "/XML", xml_path, "/F"]
        print(" ".join(args))
        subprocess.run(args, check=True)

    print(f"Installed Windows tasks: {TASK_NAME} (weekdays 22:15) and {CATCHUP_TASK_NAME} (at logon).")
    print("Runs on battery, wakes from sleep, and catches up if 22:15 was missed.")
    print("US market close is 16:00 ET = 22:00 Warsaw; the job waits 15 minutes for last prints.")


def dry_run(session_day: str, now: datetime) -> int:
    """Compute the close snapshot for session_day without writing anything."""
    print(f"target session: {session_day}  (now {now.isoformat(timespec='seconds')})")
    if not nyse_is_trading_day(session_day):
        print(f"NYSE closed on {session_day}: the cron would skip (no snapshot)")
        return 0
    state = load_app_state()
    portfolio = compute_close_portfolio(session_day, state, now=now, save=False, wait_for_final=False)
    session_dt = datetime.fromisoformat(session_day).replace(hour=MARKET_CLOSE_HOUR, minute=15, tzinfo=WARSAW)
    snap = build_snapshot_from_portfolio(portfolio, state, when=session_dt,
                                         xtb_invested_pln=mm_xtb_invested_pln())
    keys = ("date", "total", "total_real", "loan", "xtb", "xtb_model", "xtb_model_net_fx",
            "xtb_broker_equity", "xtb_source", "xtb_fx_haircut_pln", "tr", "cash", "usdpln", "usdpln_net", "eurpln")
    print(json.dumps({k: snap.get(k) for k in keys}, indent=2, ensure_ascii=False))
    print(json.dumps(portfolio.get("close_meta"), indent=2, ensure_ascii=False, default=str))
    for st in portfolio.get("stocks") or []:
        print(f"  {st['ticker']:6s} {st['subaccount']:15s} {st['shares']:>9.4f} x {st['price']:>9.2f} = {st['pln_value_brutto']:>10.2f} PLN  [{st.get('source')}]")
    print("DRY RUN: nothing written")
    return 0


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--force", action="store_true", help="save even if today already has a snapshot")
    parser.add_argument("--catch-up", action="store_true", help="save only if the last closed session is missing")
    parser.add_argument("--install-task", action="store_true", help="register the Windows scheduled tasks")
    parser.add_argument("--dry-run", action="store_true", help="compute the close snapshot and print it; writes nothing")
    parser.add_argument("--date", help="session date YYYY-MM-DD for --dry-run (default: last closed session)")
    return parser.parse_args(argv)


def main(argv=None) -> int:
    args = parse_args(argv)
    if args.install_task:
        install_scheduled_task()
        return 0
    now = datetime.now(WARSAW)
    if args.dry_run:
        return dry_run(args.date or target_session_date(now), now)
    try:
        result = save_daily_net_worth(force=args.force, now=now)
    except Exception as exc:
        _append_log(f"ERROR {exc}")
        print(f"[daily_net_worth] ERROR: {exc}", file=sys.stderr)
        return 1
    if not result.get("saved"):
        print(f"[daily_net_worth] {result.get('reason')} ({result.get('day')})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
