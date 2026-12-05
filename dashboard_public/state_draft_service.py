from datetime import datetime
from data_store import load_app_state, load_holdings
from holding_valuation import canonicalize_ticker

def generate_state_draft(state=None, holdings=None):
    if state is None:
        state = load_app_state()
    if holdings is None:
        holdings = load_holdings()

    snaps = state.get('snapshots', [])
    latest_snap = snaps[-1] if snaps else {}
    inputs = state.get('inputs', {})

    snap_date_str = (latest_snap.get('date') or datetime.now().isoformat())[:10]
    usdpln = float(latest_snap.get('usdpln') or inputs.get('usdpln') or 3.73)

    loan_val = float(latest_snap.get('loan') or inputs.get('loan') or 0.0)
    xtb_val = float(latest_snap.get('xtb') or 0.0)
    tr_val = float(latest_snap.get('tr') or 0.0)
    equity_val = xtb_val + tr_val
    cash_val = float(latest_snap.get('cash') or inputs.get('cash') or 0.0)
    total_gross = loan_val + equity_val + cash_val
    belka_tax = float(latest_snap.get('belka_tax') or 0.0)
    xtb_fx_fee = float(latest_snap.get('xtb_fx_fee') or 0.0)
    total_real = total_gross - xtb_fx_fee - belka_tax

    loan_pct = (loan_val / total_gross * 100) if total_gross else 0
    equity_pct = (equity_val / total_gross * 100) if total_gross else 0
    cash_pct = (cash_val / total_gross * 100) if total_gross else 0

    cost_basis = float(latest_snap.get('cost_basis_pln') or 0.0)
    unrealized_profit = float(latest_snap.get('profit_pln') or 0.0)
    free_usd = float(latest_snap.get('free_usd') or inputs.get('free_usd') or 0.0)

    snap_stocks = {canonicalize_ticker(st.get('ticker')): st for st in (latest_snap.get('stocks') or [])}

    agg = {}
    for h in holdings:
        t = canonicalize_ticker(h.get('ticker'))
        if not t:
            continue
        shares = float(h.get('shares') or 0)
        sub = str(h.get('subaccount') or 'USD').upper()
        tech = bool(h.get('tech', False))
        if t not in agg:
            agg[t] = {
                'shares': 0.0,
                'tech': tech,
                'subaccounts': set(),
                'price': 0.0,
                'pln_value': 0.0
            }
        agg[t]['shares'] += shares
        agg[t]['subaccounts'].add(sub)
        if tech:
            agg[t]['tech'] = True

        st_snap = snap_stocks.get(t)
        if st_snap:
            agg[t]['price'] = float(st_snap.get('price') or 0.0)
            agg[t]['pln_value'] += float(st_snap.get('pln_value') or 0.0)

    sorted_tickers = sorted(agg.keys(), key=lambda t: agg[t]['pln_value'], reverse=True)

    tech_pln = sum(agg[t]['pln_value'] for t in sorted_tickers if agg[t]['tech'])
    non_tech_pln = sum(agg[t]['pln_value'] for t in sorted_tickers if not agg[t]['tech'])
    total_agg_equity = tech_pln + non_tech_pln or equity_val
    tech_pct = (tech_pln / total_agg_equity * 100) if total_agg_equity else 0
    non_tech_pct = (non_tech_pln / total_agg_equity * 100) if total_agg_equity else 0

    holdings_rows = []
    for t in sorted_tickers:
        item = agg[t]
        sh = item['shares']
        price = item['price']
        mv = item['pln_value']
        pct = (mv / total_agg_equity * 100) if total_agg_equity else 0
        sec = 'Tech' if item['tech'] else 'Non-tech'
        acc = '+'.join(sorted(item['subaccounts']))
        holdings_rows.append(f"| {t} | {sh:.4f} | ${price:.2f} | {mv:,.2f} | {pct:.1f}% | {sec} | {acc} |")

    holdings_table = chr(10).join(holdings_rows)
    daily_interest = (loan_val * 0.07) / 365
    deployable_cash = max(0.0, cash_val - 100.0)
    snap_date_full = latest_snap.get('date', '')

    lines = [
        f'# STATE, Portfolio SSOT ({snap_date_str})',
        '',
        f'**Data:** {snap_date_str} | **USD/PLN:** {usdpln:.4f} | **Source:** dashboard/app_state.json snap {snap_date_full}',
        '',
        f'> Equity SSOT = **xtb + tr** ({equity_val:,.2f} PLN). Do **not** use portfolio_pln as equity.',
        f'> loan = DadBond receivable (asset), NOT debt. Rate 7% net. Accrued value: **{loan_val:,.2f} PLN**.',
        '',
        '**Strategia:** Growth Barbell (DadBond safe + equity growth + cash buffer)',
        '',
        '---',
        '',
        '## NET WORTH',
        '',
        '| Kategoria | PLN | % NW |',
        '|-----------|-----|------|',
        f'| DadBond (7% net) | **{loan_val:,.2f}** | {loan_pct:.1f}% |',
        f'| Equity (xtb+tr) | **{equity_val:,.2f}** | {equity_pct:.1f}% |',
        f'|  - XTB | {xtb_val:,.2f} | |',
        f'|  - Trade Republic | {tr_val:,.2f} | |',
        f'| Bank / cash | {cash_val:,.2f} | {cash_pct:.1f}% |',
        f'| **NET WORTH (brutto, DadBond-updated)** | **{total_gross:,.2f}** | **100%** |',
        f'| XTB FX 0.5% est. (bez TR) | {xtb_fx_fee:,.2f} | |',
        f'| Belka est. (z ostatniego snapu) | {belka_tax:,.2f} | |',
        f'| **NET WORTH real (po FX XTB + Belka est.)** | **{total_real:,.2f}** | |',
        '',
        f'> Cost basis (snap): {cost_basis:,.2f} PLN · Unrealized profit (snap): **{unrealized_profit:,.2f} PLN**',
        f'> Free USD broker: ${free_usd:.2f}. No pre-fund; PLN in bank until GTC fill day.',
        '',
        '---',
        '',
        '## EQUITY HOLDINGS (aggregated)',
        '',
        '| Ticker | Shares | Price | MV PLN | % Equity | Sector | Account |',
        '|--------|--------|-------|--------|----------|--------|---------|',
        holdings_table,
        '',
        '---',
        '',
        '## SECTOR ALLOCATION (Equity sleeve)',
        '',
        '| Sector | PLN | % Equity |',
        '|--------|-----|----------|',
        f'| **Tech** | {tech_pln:,.2f} | **{tech_pct:.1f}%** |',
        f'| **Non-tech** | {non_tech_pln:,.2f} | **{non_tech_pct:.1f}%** |',
        '',
        'Repair path: non-tech GTC only (no new tech buys).',
        '',
        '---',
        '',
        '## DADBOND',
        '',
        '| Item | Value |',
        '|------|-------|',
        f'| Value (inputs.loan, {snap_date_str}) | **{loan_val:,.2f} PLN** |',
        '| Rate | 7% net |',
        f'| Approx daily interest | ~{daily_interest:.2f} PLN/d |',
        '| Status | Active; renegotiation window ~Jan 2027 |',
        '| JSON field | `loan` = receivable |',
        '',
        '---',
        '',
        '## FREE CASH / BUFFER',
        '',
        '| Source | Amount |',
        '|--------|--------|',
        f'| Bank + cash (snap) | {cash_val:,.2f} PLN |',
        '| Standing buffer | 100.00 PLN |',
        f'| Deployable (approx) | ~{deployable_cash:,.2f} PLN |',
        f'| XTB free USD | ${free_usd:.2f} |',
        '',
        'RULE: all free funds sit in bank PLN. Deployable = bank_pln - 100 PLN buffer.',
        '',
        '---',
        '',
        '## NOTES',
        '',
        '- Generated automatically via dashboard /api/state_draft.',
        '- This file is curated SSOT for agents.',
        ''
    ]

    return {
        'success': True,
        'as_of': snap_date_str,
        'snapshot_date': snap_date_full,
        'markdown': chr(10).join(lines)
    }
