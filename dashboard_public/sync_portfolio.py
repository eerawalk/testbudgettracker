"""
sync_portfolio.py - Automatyczny Sync Portfela
================================================
Pobiera ceny akcji (Yahoo Finance) + kursy walut (NBP) + wylicza depozyty.
Generuje portfolio_data.json, który command_center.html wczytuje automatycznie.

Użycie:
    python sync_portfolio.py                    # standardowy sync
    python sync_portfolio.py --cash 2500        # sync + ustaw liquid cash
    python sync_portfolio.py --show             # pokaż aktualne dane bez zapisu
"""

import json, os, sys
from datetime import datetime
from decimal import Decimal, getcontext

if hasattr(sys.stdout, 'reconfigure'):
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass

from data_store import (
    PORTFOLIO_DATA_FILE,
    atomic_write_json,
    load_holdings_with_source,
    load_json_file,
    save_holdings,
    APP_STATE_FILE,
)
from price_sources import fetch_live_prices, fetch_fx_rates, read_xtb_live_state
from holding_valuation import (
    apply_cost_basis_pln,
    assess_cost_basis,
    coerce_cost_currency,
    instrument_quote_currency,
    settlement_currency,
)

getcontext().prec = 50

# ============ DEPOSIT CALCULATION (matches dashboard.py exactly) ============
def calculate_projection(principal, start_date, eval_date, annual_rate=Decimal("0.07")):
    if eval_date < start_date:
        return float(principal)
    time_diff_ms = (datetime.combine(eval_date, datetime.min.time()) -
                    datetime.combine(start_date, datetime.min.time())).total_seconds() * 1000
    total_days = float(time_diff_ms) / 86400000.0
    
    # Continuous compound interest matching JS Math.pow(1 + rate, days / 365)
    compounded = float(principal) * ((1.0 + float(annual_rate)) ** (total_days / 365.0))
    return float(compounded)

def get_loan_value():
    try:
        state = load_json_file(APP_STATE_FILE, {})
        loan = state.get("inputs", {}).get("loan")
        if loan is not None:
            return round(float(loan), 2)
    except Exception:
        pass
    logger_msg = "⚠️  No loan in app_state.inputs - using 0 (will not invent 80513.06)"
    print(logger_msg)
    return 0.0

# ============ CALCULATE ============
def get_calib_offsets():
    try:
        state = load_json_file(APP_STATE_FILE, {})
        inputs = state.get("inputs", {})
        xtb_offset = inputs.get("xtbCalibOffset", 0.0)
        tr_offset = inputs.get("trCalibOffset", 0.0)
        return float(xtb_offset), float(tr_offset)
    except Exception:
        return 0.0, 0.0

def calculate_everything(cash=None, portfolio=None, *, prices_override=None, fx_override=None,
                         xtb_live_override=None, loan_override=None):
    """Overrides (2026-10-09) let daily_net_worth.py value the portfolio at the US close
    (closing prices, close FX, post-close-only broker sync, DadBond for that date).
    Without overrides the live behaviour is unchanged."""
    portfolio = apply_cost_basis_pln(portfolio or load_holdings_with_source()[0])
    fx = fx_override if fx_override is not None else fetch_fx_rates()
    tickers = [p["ticker"] for p in portfolio]
    if prices_override is not None:
        prices, price_sources = prices_override
    else:
        prices, price_sources = fetch_live_prices(tickers)
    loan = round(float(loan_override), 2) if loan_override is not None else get_loan_value()
    xtb_offset, tr_offset = get_calib_offsets()

    usd_pln = fx['mid']['usd']
    eur_pln = fx['mid']['eur']
    usd_pln_net = fx['broker']['usd']
    eur_pln_net = fx['broker']['eur']

    # Calculate per-stock values
    stocks = []
    account_totals_net = {}
    account_totals_brutto = {}

    for p in portfolio:
        price_raw = prices.get(p["ticker"])
        if price_raw is None:
            print(f"⚠️  Brak ceny dla {p['ticker']} - pomijam")
            continue
            
        price = price_raw
        native_val = p["shares"] * price
        quote_ccy = instrument_quote_currency(p["ticker"])
        rate_mid = usd_pln if quote_ccy == "USD" else eur_pln if quote_ccy == "EUR" else 1
        rate_net = usd_pln_net if quote_ccy == "USD" else eur_pln_net if quote_ccy == "EUR" else 1
        
        pln_val = round(native_val * rate_net, 2)
        pln_val_brutto = round(native_val * rate_mid, 2)

        cost = p["shares"] * p["avg_price"]
        cost_ccy = coerce_cost_currency(
            p["ticker"], p.get("currency") or "USD", p["avg_price"], p.get("subaccount") or ""
        )
        if cost_ccy == "PLN":
            cost_fx = 1.0
        elif cost_ccy == "EUR":
            cost_fx = eur_pln
        else:
            cost_fx = usd_pln
        cost_override = p.get("cost_pln")
        cost_source = "avg_price_x_fx"
        cost_pln = round(cost * cost_fx, 2)
        if cost_override not in (None, ""):
            try:
                if float(cost_override) > 0:
                    cost_pln = round(float(cost_override), 2)
                    cost_source = "cost_basis_pln"
            except (TypeError, ValueError):
                pass
        profit_pln = round(pln_val_brutto - cost_pln, 2)
        cost_reliable, cost_note = assess_cost_basis(
            p["shares"], p["avg_price"], cost_override=p.get("cost_pln"), cost_pln=cost_pln
        )
        if cost_ccy == quote_ccy:
            profit = native_val - cost
            profit_pct = round((profit / cost * 100) if cost > 0 else 0, 2)
        else:
            profit = profit_pln
            profit_pct = round((profit_pln / cost_pln * 100) if cost_pln > 0 else 0, 2)
        if not cost_reliable:
            # Placeholder entry price (e.g. MBGL IKE 0.01): keep money P/L,
            # never publish a +188 400% percentage.
            profit_pct = None

        stocks.append({
            "ticker": p["ticker"],
            "shares": p["shares"],
            "price": round(price, 2),
            "currency": cost_ccy,
            "price_currency": quote_ccy,
            "quote_currency": quote_ccy,
            "base_currency": settlement_currency(p.get("subaccount") or ""),
            "subaccount": p["subaccount"],
            "tech": p["tech"],
            "quality": p.get("quality", "--"),
            "native_value": round(native_val, 2),
            "pln_value": pln_val,
            "pln_value_brutto": pln_val_brutto,
            "cost_basis": round(cost, 2),
            "cost_basis_pln": cost_pln,
            "cost_source": cost_source,
            "profit": round(profit, 2),
            "profit_pln": profit_pln,
            "profit_pct": profit_pct,
            "cost_basis_reliable": cost_reliable,
            "cost_basis_note": cost_note,
            "source": price_sources.get(p["ticker"], {}).get("source", "Unknown"),
            "at": price_sources.get(p["ticker"], {}).get("at", ""),
        })
        
        # Increment dynamic subaccount total
        sub = p["subaccount"]
        account_totals_net[sub] = account_totals_net.get(sub, 0) + pln_val
        account_totals_brutto[sub] = account_totals_brutto.get(sub, 0) + pln_val_brutto

    # Load previous cash and app_state inputs
    prev_data = load_json_file(PORTFOLIO_DATA_FILE, {}) or {}
    state_data = load_json_file(APP_STATE_FILE, {}) or {}
    state_inputs = state_data.get("inputs", {})

    if cash is None:
        cash = state_inputs.get("cash")
        if cash is None:
            cash = prev_data.get("cash", 0)

    # Broker free cash (wolne środki XTB) - must count into account and total sums
    cash_profile = state_data.get("cashProfile", {})

    def _free(key):
        val = state_inputs.get(key)
        if val is None:
            val = cash_profile.get(key)
        try:
            return float(val or 0)
        except (TypeError, ValueError):
            return 0.0

    free_usd = _free("free_usd")
    free_eur = _free("free_eur")
    free_pln = _free("free_pln")
    free_ike = _free("free_ike")

    for sub, amount, rate_net, rate_mid in (
        ("USD", free_usd, usd_pln_net, usd_pln),
        ("EUR", free_eur, eur_pln_net, eur_pln),
        ("PLN", free_pln, 1, 1),
        ("IKE", free_ike, 1, 1),
    ):
        if amount:
            account_totals_net[sub] = account_totals_net.get(sub, 0) + amount * rate_net
            account_totals_brutto[sub] = account_totals_brutto.get(sub, 0) + amount * rate_mid

    xtb_model_net = account_totals_net.get("USD", 0) + account_totals_net.get("PLN", 0) + account_totals_net.get("IKE", 0)
    xtb_model_brutto = account_totals_brutto.get("USD", 0) + account_totals_brutto.get("PLN", 0) + account_totals_brutto.get("IKE", 0)
    xtb_live_state = read_xtb_live_state() if xtb_live_override is None else xtb_live_override
    broker_xtb_equity = xtb_live_state.get("xtb_equity_pln")
    xtb_total_net = broker_xtb_equity if broker_xtb_equity else xtb_model_net + xtb_offset
    xtb_total_brutto = broker_xtb_equity if broker_xtb_equity else xtb_model_brutto + xtb_offset

    tr_total_net = account_totals_net.get("TRADE REPUBLIC", 0) + tr_offset
    tr_total_brutto = account_totals_brutto.get("TRADE REPUBLIC", 0) + tr_offset

    eur_total_net = account_totals_net.get("EUR", 0)
    eur_total_brutto = account_totals_brutto.get("EUR", 0)

    total_net = cash + loan + xtb_total_net + eur_total_net + tr_total_net
    total_brutto = cash + loan + xtb_total_brutto + eur_total_brutto + tr_total_brutto

    result = {
        "timestamp": datetime.now().isoformat(),
        "cash": cash,
        "loan": loan,
        "usd_pln": usd_pln,
        "eur_pln": eur_pln,
        "usd_pln_net": usd_pln_net,
        "eur_pln_net": eur_pln_net,
        "accounts": {
            "usd": round(sum(s["native_value"] for s in stocks if s["subaccount"] == "USD" and s["currency"] == "USD") + free_usd, 2),
            "eur": round(sum(s["native_value"] for s in stocks if s["subaccount"] == "EUR" and s["currency"] == "EUR") + free_eur, 2),
            "pln": round(account_totals_brutto.get("PLN", 0), 2),
            "ike": round(account_totals_brutto.get("IKE", 0), 2),
            "trade_republic": round(tr_total_brutto, 2),
            "trade_republic_net": round(tr_total_net, 2),
        },
        "free_usd": round(free_usd, 2),
        "free_eur": round(free_eur, 2),
        "free_pln": round(free_pln, 2),
        "free_ike": round(free_ike, 2),
        "xtb_total_pln": round(xtb_total_brutto, 2),
        "xtb_total_pln_net": round(xtb_total_net, 2),
        "xtb_model_pln": round(xtb_model_brutto, 2),
        "xtb_model_pln_net": round(xtb_model_net, 2),
        "xtb_equity_pln": round(broker_xtb_equity, 2) if broker_xtb_equity else None,
        "xtb_equity_source": xtb_live_state.get("xtb_equity_source"),
        "xtb_equity_at": xtb_live_state.get("xtb_equity_at"),
        # Broker snapshot FX from the same capture as the equity. Kept verbatim
        # (rate + source + time) so no consumer has to imply it after the fact.
        "xtb_fx_capture": xtb_live_state.get("xtb_fx") or None,
        "xtb_fx_capture_at": xtb_live_state.get("xtb_fx_at") or None,
        "total_net_worth": round(total_brutto, 2),
        "total_net_worth_net": round(total_net, 2),
        "stocks": stocks,
        "concentration": [
            {"name": _agg_name(t), "val": round(v, 2), "tech": _is_tech(t)}
            for t, v in _aggregate_stocks(stocks).items()
        ],
    }
    return result


def _aggregate_stocks(stocks):
    """Aggregate same ticker across subaccounts for concentration view"""
    agg = {}
    for s in stocks:
        t = s["ticker"]
        agg[t] = agg.get(t, 0) + s["pln_value"]
    return agg

def _agg_name(ticker):
    names = {
        "GOOG": "Alphabet (GOOG)",
        "NVDA": "Nvidia (NVDA)",
        "MSFT": "Microsoft (MSFT)",
        "META": "Meta (META)",
        "TSLA": "Tesla (TSLA)",
        "VWCE.DE": "FTSE All-World ETF",
        "P500.DE": "S&P 500 ETF",
        "PANW": "Palo Alto (PANW)",
        "LLY": "Eli Lilly (LLY)",
        "GLBE": "Global-E (GLBE)",
        "SNPS": "Synopsys (SNPS)",
        "PWR": "Quanta Services (PWR)",
        "ANET": "Arista Networks (ANET)",
        "AMZN": "Amazon (AMZN)",
        "EXEL": "Exelixis (EXEL)",
        "SPGI": "S&P Global (SPGI)",
        "MBGL": "Mobility Global (MBGL)",
    }
    return names.get(ticker, ticker)

def _is_tech(ticker):
    return ticker in ("GOOG", "NVDA", "MSFT", "META", "TSLA", "PANW", "SNPS", "ANET", "AMZN")

def sanitize_portfolio_data(obj):
    if isinstance(obj, float):
        import math
        if math.isnan(obj) or math.isinf(obj):
            return 0.0
        return obj
    if isinstance(obj, dict):
        return {k: sanitize_portfolio_data(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [sanitize_portfolio_data(v) for v in obj]
    return obj


def sync_portfolio_now(cash=None, save=True, **overrides):
    """Calculate and optionally save portfolio data in-process."""
    portfolio, source = load_holdings_with_source()
    if save and source != 'holdings.json':
        save_holdings(portfolio)
    data = calculate_everything(cash, portfolio, **overrides)
    if save:
        data = sanitize_portfolio_data(data)
        atomic_write_json(PORTFOLIO_DATA_FILE, data)
    return data


# ============ MAIN ============
def main():
    cash = None
    show_only = False

    args = sys.argv[1:]
    i = 0
    while i < len(args):
        if args[i] == "--cash" and i + 1 < len(args):
            cash = float(args[i + 1])
            i += 2
        elif args[i] == "--show":
            show_only = True
            i += 1
        else:
            i += 1

    print("=" * 50)
    print("📊 SYNC PORTFOLIO")
    print("=" * 50)

    if show_only:
        portfolio, source = load_holdings_with_source()
        data = calculate_everything(cash, portfolio)
        print(f"\n💰 Net Worth: {data['total_net_worth']:,.2f} PLN (Net: {data['total_net_worth_net']:,.2f} PLN)")
        print(f"   🏦 Pożyczka: {data['loan']:,.2f} PLN")
        print(f"   📈 XTB: {data['xtb_total_pln']:,.2f} PLN (Net: {data['xtb_total_pln_net']:,.2f} PLN)")
        print(f"   🏦 Trade Republic: {data['accounts']['trade_republic']:,.2f} PLN (Net: {data['accounts']['trade_republic_net']:,.2f} PLN)")
        print(f"   💵 Cash: {data['cash']:,.2f} PLN")
        print(f"\n   USD/PLN: {data['usd_pln']}")
        print(f"   EUR/PLN: {data['eur_pln']}")
        print(f"\n📊 Pozycje:")
        for s in data['stocks']:
            emoji = "🟢" if s['profit'] >= 0 else "🔴"
            pct_txt = f"{s['profit_pct']:+.1f}%" if s.get('profit_pct') is not None else "N/A"
            print(f"   {emoji} {s['ticker']:8s} {s['shares']:>8.4f} × {s['price']:>8.2f} {s['currency']} = {s['pln_value']:>10,.2f} PLN ({pct_txt})")
        return

    data = sync_portfolio_now(cash=cash, save=True)

    print(f"\n✅ Zapisano do {PORTFOLIO_DATA_FILE}")
    print(f"💰 Net Worth: {data['total_net_worth']:,.2f} PLN (Net: {data['total_net_worth_net']:,.2f} PLN)")
    print(f"   🏦 Pożyczka: {data['loan']:,.2f} PLN")
    print(f"   📈 XTB: {data['xtb_total_pln']:,.2f} PLN (Net: {data['xtb_total_pln_net']:,.2f} PLN)")
    print(f"   🏦 Trade Republic: {data['accounts']['trade_republic']:,.2f} PLN (Net: {data['accounts']['trade_republic_net']:,.2f} PLN)")
    print(f"   💵 Cash: {data['cash']:,.2f} PLN")
    print(f"\n🔄 Otwórz command_center.html - dane wczytają się automatycznie.")


if __name__ == "__main__":
    main()

