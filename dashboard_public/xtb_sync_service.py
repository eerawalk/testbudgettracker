"""Shared XTB sync response builder.

Both POST /api/xtb_sync and GET /api/xtb_last_sync previously duplicated ~120
lines of tax-shield / FX / response-shaping logic that had already started to
diverge (the GET rebuild path was missing `closed_positions`). This module is
the single source of truth for that logic.
"""
import os
import json
import glob
import datetime


def _load_tax_overrides():
    state_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'app_state.json')
    if os.path.exists(state_file):
        try:
            with open(state_file, 'r', encoding='utf-8') as f:
                data = json.load(f)
                return data.get('taxOverrides', {})
        except Exception:
            pass
    return {}


def process_tax_history(tax_history, rates):
    """Convert per-year USD/EUR/PLN gains+dividends to PLN and apply the
    Polish capital-loss carryforward "shield". Returns a list sorted newest-first.

    NOTE: `rates` are spot mid rates. Converting historical years at today's FX
    is a known limitation (see IMPROVEMENT_PLAN.md, item C2). Years with overrides
    in `taxOverrides` preserve the locked paid amount."""
    processed_tax = []
    available_shield = 0.0
    overrides = _load_tax_overrides()

    for year in sorted(tax_history.keys()):
        data = tax_history[year]

        cg_pln = data['capital_gains']['PLN'] + (data['capital_gains']['USD'] * rates['usd']) + (data['capital_gains']['EUR'] * rates['eur'])
        div_pln = data['dividends']['PLN'] + (data['dividends']['USD'] * rates['usd']) + (data['dividends']['EUR'] * rates['eur'])

        cg_pln = round(cg_pln, 2)
        div_pln = round(div_pln, 2)

        tax_owed = 0.0
        shield_used = 0.0
        shield_added = 0.0

        if cg_pln < 0:
            shield_added = abs(cg_pln)
            available_shield += shield_added
        elif cg_pln > 0:
            shield_used = min(cg_pln, available_shield)
            available_shield -= shield_used
            taxable = cg_pln - shield_used
            tax_owed = taxable * 0.19

        override_val = overrides.get(str(year))
        if override_val is None:
            override_val = overrides.get(int(year))
        if override_val is not None:
            try:
                tax_owed = float(override_val)
            except (ValueError, TypeError):
                pass

        processed_tax.append({
            'year': year,
            'capital_gains': cg_pln,
            'dividends': div_pln,
            'shield_added': round(shield_added, 2),
            'shield_used': round(shield_used, 2),
            'tax_owed': round(tax_owed, 2),
            'available_shield': round(available_shield, 2),
        })

    # Newest year first for the UI
    processed_tax.reverse()
    return processed_tax


def _read_live_balances(res, state_file=None):
    """Prefer free-cash balances from an active xStation session, falling back
    to the parsed statement values."""
    free_usd = res['free_cash']['USD']
    free_eur = res['free_cash']['EUR']
    free_pln = res['free_cash']['PLN']
    free_ike = res['free_cash'].get('IKE', 0.0)

    if state_file is None:
        dash_dir = os.path.dirname(os.path.abspath(__file__))
        cand = os.path.join(dash_dir, 'xtb_live_state.json')
        state_file = cand if os.path.exists(cand) else 'xtb_live_state.json'

    if os.path.exists(state_file):
        try:
            with open(state_file, 'r', encoding='utf-8') as f:
                xtb_data = json.load(f)
            balances = xtb_data.get('balances', {})

            def pick(cur):
                if cur.upper() in balances:
                    return balances[cur.upper()]
                if cur.lower() in balances:
                    return balances[cur.lower()]
                return None

            if pick('USD') is not None:
                free_usd = float(pick('USD'))
            if pick('EUR') is not None:
                free_eur = float(pick('EUR'))
            if pick('PLN') is not None:
                free_pln = float(pick('PLN'))
            if pick('IKE') is not None:
                free_ike = float(pick('IKE'))
            print("[+] Uzywam wolnych srodkow z aktywnej sesji XTB!")
        except Exception as e:
            print(f"[-] Blad wczytywania sald z xtb_live_state.json: {e}")

    return free_usd, free_eur, free_pln, free_ike


def statement_investment_historical_pln(res, fx_table, spot_rates):
    """Net deposits from XTB statements in PLN at the FX rate of each flow's day.

    PLN/IKE flows are taken as-is. USD/EUR flows listed in res['cash_flows']
    (date, amount, currency) are converted with fx_table.to_pln(amount, ccy, day)
    (historical NBP/benchmark series), not at today's spot rate. Any part of
    net_invested not covered by dated flows (should be ~0) falls back to spot.
    Returns (value_pln, covered_fraction).
    """
    net = res.get('net_invested') or {}
    total = float(net.get('PLN', 0.0) or 0.0) + float(net.get('IKE', 0.0) or 0.0)
    covered = 0.0
    foreign = 0.0
    for ccy, spot in (('USD', spot_rates.get('usd')), ('EUR', spot_rates.get('eur'))):
        native = float(net.get(ccy, 0.0) or 0.0)
        dated = [f for f in (res.get('cash_flows') or [])
                 if str(f.get('currency') or '').upper() == ccy and f.get('date')]
        dated_sum = sum(float(f.get('amount') or 0.0) for f in dated)
        for f in dated:
            total += fx_table.to_pln(float(f.get('amount') or 0.0), ccy, str(f.get('date'))[:10])
        residual = native - dated_sum
        total += residual * float(spot or 0.0)
        covered += abs(dated_sum)
        foreign += abs(dated_sum) + abs(residual)
    return round(total, 2), (covered / foreign if foreign else 1.0)


def _historical_fx_table(rates):
    """FxTable over the cached benchmark USD/EUR-PLN daily series (lazy import)."""
    from pl_engine import FxTable
    series = None
    try:
        from benchmark_data import get_benchmark_history
        bm = get_benchmark_history()
        series = (bm or {}).get('series') if (bm or {}).get('success') else None
    except Exception as e:
        print(f"[-] Brak historycznych kursow FX dla fallbacku wplat: {e}")
    return FxTable(series, spot_usd=rates['usd'], spot_eur=rates['eur']), bool(series)


def build_xtb_sync_response(res, fx, state_dir="xtb_statements", read_live_state=None,
                            fx_history=None):
    """Build the unified /api/xtb_sync response payload from a parsed result
    (`res`) and FX rates (`fx`).

    `read_live_state` is an optional callable returning extra live-state fields
    to merge in (injected so this module stays import-light for tests)."""
    rates = fx['mid']

    free_usd, free_eur, free_pln, free_ike = _read_live_balances(res)

    inv_usd = res['net_invested']['USD'] * rates['usd']
    inv_eur = res['net_invested']['EUR'] * rates['eur']
    inv_pln = res['net_invested']['PLN'] + res['net_invested'].get('IKE', 0.0)
    # Informational only: USD/EUR deposits revalued at TODAY's spot rate.
    # Never used as "investment" (2026-11-22: caused 46 285,66 vs 45 416,43).
    statement_investment_pln = round(inv_usd + inv_eur + inv_pln, 2)

    try:
        from money_manager_invested import parse_money_manager_invested
        mm_res = parse_money_manager_invested(state_dir=state_dir)
    except Exception:
        mm_res = None
    try:
        from money_manager_invested import get_xtb_ledger_pln
        ledger_res = get_xtb_ledger_pln(state_dir=state_dir)
    except Exception:
        ledger_res = None

    statement_hist_pln = None
    if ledger_res and ledger_res.get('success'):
        # Money Manager XTB ledger is SSOT for "ile wplacilem na XTB" (exact PLN
        # paid). Statements revalue FX deposits at spot and count internal
        # kantor conversions as fresh flows, so they drift from real paid PLN.
        total_investment_pln = ledger_res['xtb_ledger_pln']
        inv_source = 'money_manager'
    elif mm_res and mm_res.get('success') and (mm_res.get('net_invested_pln') or 0) > 0:
        total_investment_pln = mm_res['net_invested_pln']
        inv_source = 'money_manager_net'
    else:
        # No usable Money Manager export: statements, but each USD/EUR flow at
        # the FX rate of its own day (historical PLN cost), not today's spot.
        if fx_history is None:
            has_dated_fx = any(str(f.get('currency') or '').upper() in ('USD', 'EUR') and f.get('date')
                               for f in (res.get('cash_flows') or []))
            if has_dated_fx:
                fx_history, _has_series = _historical_fx_table(rates)
            else:
                from pl_engine import FxTable
                fx_history = FxTable(None, spot_usd=rates['usd'], spot_eur=rates['eur'])
        statement_hist_pln, _cov = statement_investment_historical_pln(res, fx_history, rates)
        total_investment_pln = statement_hist_pln
        inv_source = 'statements_historical_fx'

    processed_tax = process_tax_history(res['tax_history'], rates)

    processed_files = [
        os.path.basename(f)
        for f in glob.glob(os.path.join(state_dir, "*.xlsx")) + glob.glob(os.path.join(state_dir, "*.txt"))
    ]

    response_data = {
        'success': True,
        'free_usd': round(free_usd, 2),
        'free_eur': round(free_eur, 2),
        'free_pln': round(free_pln, 2),
        'free_ike': round(free_ike, 2),
        'investment': total_investment_pln,
        'investment_source': inv_source,
        'investment_mm': mm_res if mm_res and mm_res.get('success') else None,
        'investment_statement_fallback': statement_investment_pln,
        'investment_statement_historical': statement_hist_pln,
        'investment_ledger': ledger_res,
        'tax_history': processed_tax,
        'holdings': res.get('holdings', []),
        'closed_positions': res.get('closed_positions', []),
        'cash_flows': res.get('cash_flows', []),
        'processed_files': processed_files,
        'timestamp': datetime.datetime.now().strftime("%d.%m.%Y, %H:%M:%S"),
        'fx': {
            'usd_pln': fx['mid']['usd'],
            'eur_pln': fx['mid']['eur'],
            'usd_pln_net': fx['broker']['usd'],
            'eur_pln_net': fx['broker']['eur'],
            'sources': fx['sources'],
        },
    }

    if read_live_state is not None:
        try:
            response_data.update(read_live_state())
        except Exception as e:
            print(f"[-] Error merging live XTB state: {e}")

    return response_data
