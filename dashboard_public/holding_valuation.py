"""
Canonical holding valuation rules.

livePrices / Yahoo quotes are always in the *instrument listing* currency
(USD for US names). That is independent of XTB/TR *subaccount* and of the
legacy `holding.currency` field (cost-basis denomination).

Market value PLN = shares × quote_price × fx(instrument_quote_currency)
Cost basis PLN   = shares × avg_price × fx(cost_currency)

US-listed names that were mislabeled currency=PLN (broker display prices in PLN
written into current_price) are coerced back to USD for cost + quotes.
"""
from __future__ import annotations

import json
import os
from typing import Any, Iterable, Mapping, MutableMapping, Optional

# P/L wg 30_Finance/Invest/MEMOS/XIRR_2026-10-12.md (zatwierdzone 2026-10-12):
# koszt w PLN po faktycznym kursie XTB, oplata 0,5% od wartosci (cena netto = cena x 0,995)
# odejmowana przed Belka, Belka 19% od zysku po oplacie, bez IKE.
XTB_FX_FEE_RATE = 0.005
BELKA_RATE = 0.19
COST_BASIS_PLN_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cost_basis_pln.json")

EUR_SUFFIXES = (".DE", ".PA", ".AS", ".MI", ".L", ".SW", ".MC")
VALID_CURRENCIES = frozenset({"USD", "EUR", "PLN"})

# Placeholder entry prices (e.g. MBGL IKE 0.01) are not a real cost basis.
# Below/at this value the monetary P/L is still valid but a percentage return
# would explode (+188 400%). Such rows report profit_pct = None.
MIN_RELIABLE_COST_PER_SHARE = 0.01
COST_BASIS_UNRELIABLE_NOTE = "brak historycznego kosztu (Buy Price <= 0.01)"

# XTB listing for Alphabet in this vault is GOOGL (Class A). Map Class C aliases.
ALPHABET_CANON = "GOOGL"
ALPHABET_ALIASES = {
    "GOOG": ALPHABET_CANON,
    "GOOGL": ALPHABET_CANON,
    "GOOGC": ALPHABET_CANON,
    "GOOG.US": ALPHABET_CANON,
    "GOOGL.US": ALPHABET_CANON,
}

# Explicit USD listings held in this vault (incl. wrappers priced in USD).
USD_LISTED = frozenset({
    "GOOG", "GOOGL", "GOOG.US", "GOOGL.US",
    "NVDA", "PANW", "ANET", "SNPS", "AMZN", "AVGO", "MSFT", "META", "TSLA", "AAPL",
    "LLY", "CI", "UNH", "GILD", "ZTS", "PFE",
    "AXP", "CME", "SPGI", "CBOE", "MA", "V", "MCO", "ICE", "BRK-B", "BRK.B",
    "PWR", "NOC", "EOG", "MRSH", "MMC",
    "MBGL",  # IKE wrapper - vault prices in USD
})


def canonicalize_ticker(ticker: str) -> str:
    t = str(ticker or "").strip().upper()
    if not t:
        return ""
    if t in ALPHABET_ALIASES:
        return ALPHABET_ALIASES[t]
    if t.endswith(".US"):
        base = t[:-3]
        if base in ALPHABET_ALIASES:
            return ALPHABET_ALIASES[base]
        return base
    return t


def ticker_lookup_keys(ticker: str) -> list[str]:
    raw = str(ticker or "").strip().upper()
    canon = canonicalize_ticker(raw)
    keys = [raw, canon]
    if canon == ALPHABET_CANON:
        keys.extend(["GOOG", "GOOGL", "GOOGC", "GOOG.US", "GOOGL.US"])
    if raw.endswith(".US"):
        keys.append(raw[:-3])
    else:
        keys.append(raw + ".US")
        keys.append(canon + ".US")
    seen: set[str] = set()
    out: list[str] = []
    for key in keys:
        if key and key not in seen:
            seen.add(key)
            out.append(key)
    return out


def lookup_price(price_map: Mapping[str, Any], ticker: str) -> Optional[float]:
    if not isinstance(price_map, Mapping):
        return None
    for key in ticker_lookup_keys(ticker):
        val = price_map.get(key)
        if val is None:
            continue
        try:
            px = float(val)
        except (TypeError, ValueError):
            continue
        if px > 0:
            return px
    return None


def instrument_quote_currency(ticker: str) -> str:
    t = canonicalize_ticker(ticker)
    if not t:
        return "USD"
    if any(t.endswith(suf) for suf in EUR_SUFFIXES):
        return "EUR"
    if t.endswith(".WA") or t.endswith(".PL"):
        return "PLN"
    if t in USD_LISTED:
        return "USD"
    # Default: US / Yahoo primary listing
    return "USD"


def settlement_currency(subaccount: str) -> str:
    """
    Account settlement currency (what the broker holds/values the cash in).

    XTB keeps the subaccount currency; IKE and Trade Republic settle in PLN.
    This is separate from the instrument quote currency and from the cost
    currency stored in `holding.currency` (legacy field).
    """
    s = str(subaccount or "").strip().upper()
    if s in ("IKE", "TRADE REPUBLIC"):
        return "PLN"
    if s in VALID_CURRENCIES:
        return s
    return "PLN"


def assess_cost_basis(
    shares: float,
    avg_price: float,
    *,
    cost_override: Any = None,
    cost_pln: float = 0.0,
) -> tuple[bool, str]:
    """
    True when a percentage return can be computed honestly.

    A real lot (cost_pln from cost_basis_pln.json) wins. Otherwise the stored
    avg_price must be above MIN_RELIABLE_COST_PER_SHARE and produce cost > 0.
    """
    if cost_override not in (None, ""):
        try:
            if float(cost_override) > 0:
                return True, ""
        except (TypeError, ValueError):
            pass
    try:
        sh = float(shares or 0.0)
        avg = float(avg_price or 0.0)
    except (TypeError, ValueError):
        return False, COST_BASIS_UNRELIABLE_NOTE
    if sh <= 0:
        return False, "brak akcji w pozycji"
    if avg <= MIN_RELIABLE_COST_PER_SHARE:
        return False, COST_BASIS_UNRELIABLE_NOTE
    if float(cost_pln or 0.0) <= 0:
        return False, "koszt bazowy = 0 PLN"
    return True, ""


def fx_to_pln(currency: str, usdpln: float = 1.0, eurpln: float = 1.0) -> float:
    c = str(currency or "USD").strip().upper() or "USD"
    if c == "USD":
        return float(usdpln or 1.0)
    if c == "EUR":
        return float(eurpln or 1.0)
    return 1.0


def coerce_cost_currency(
    ticker: str,
    currency: str,
    avg_price: float = 0.0,
    subaccount: str = "",
) -> str:
    """
    Cost currency for avg_price. USD-listed vault names are USD, except
    Trade Republic: avg_price there is PLN per share and must stay PLN.

    Historical currency=PLN rows on XTB had USD avg_price with PLN display marks.
    """
    c = str(currency or "USD").strip().upper() or "USD"
    if c not in VALID_CURRENCIES:
        c = "USD"
    if str(subaccount or "").strip().upper() == "TRADE REPUBLIC" and c == "PLN":
        return "PLN"
    quote = instrument_quote_currency(ticker)
    if quote == "USD" and c == "PLN":
        return "USD"
    if quote == "EUR" and c == "PLN" and avg_price > 0:
        # European names mislabeled PLN are uncommon; keep PLN only if explicit.
        return c
    return c


def looks_like_pln_display_of_usd(price: float, usdpln: float) -> bool:
    """True when a stored 'current_price' is broker PLN display of a USD quote."""
    if not (price and usdpln and usdpln > 1):
        return False
    usd_equiv = price / usdpln
    if not (15.0 <= usd_equiv <= 2500.0):
        return False
    if price < usd_equiv * 2.8:
        return False
    # Floor avoids treating normal USD quotes (e.g. GOOGL $374) as PLN marks.
    return price >= 500.0


def normalize_quote_price(
    ticker: str,
    price: float,
    *,
    stored_currency: str = "USD",
    usdpln: float = 1.0,
) -> tuple[float, str]:
    """
    Return (price_in_quote_currency, quote_currency).

    If a PLN-labeled row still holds a broker PLN display price, convert to USD.
    """
    quote_ccy = instrument_quote_currency(ticker)
    p = float(price or 0.0)
    if p <= 0:
        return p, quote_ccy
    stored = str(stored_currency or quote_ccy).upper()
    if quote_ccy == "USD" and looks_like_pln_display_of_usd(p, usdpln):
        return p / float(usdpln), "USD"
    if quote_ccy == "USD" and stored == "PLN":
        # Currency mislabel only - price already in USD.
        return p, "USD"
    return p, quote_ccy


def value_holding_pln(
    holding: Mapping[str, Any],
    *,
    live_price: Optional[float] = None,
    usdpln: float = 1.0,
    eurpln: float = 1.0,
    usdpln_net: Optional[float] = None,
    eurpln_net: Optional[float] = None,
) -> dict[str, float | str | bool]:
    """
    Value one holding. Prefer live_price (instrument quote). Else current_price.
    """
    ticker = canonicalize_ticker(holding.get("ticker") or "")
    shares = float(holding.get("shares") or 0.0)
    avg_price = float(holding.get("avg_price") or 0.0)
    stored_ccy = str(holding.get("currency") or "USD").strip().upper() or "USD"
    subaccount = str(holding.get("subaccount") or "")
    cost_ccy = coerce_cost_currency(ticker, stored_ccy, avg_price, subaccount)

    mid_usd = float(usdpln or 1.0)
    mid_eur = float(eurpln or 1.0)
    net_usd = float(usdpln_net if usdpln_net is not None else mid_usd)
    net_eur = float(eurpln_net if eurpln_net is not None else mid_eur)

    seeded = holding.get("current_price")
    seeded_f = float(seeded) if seeded not in (None, "") else None

    if live_price is not None and float(live_price) > 0:
        price = float(live_price)
        price_ccy = instrument_quote_currency(ticker)
    elif seeded_f is not None and seeded_f > 0:
        price, price_ccy = normalize_quote_price(
            ticker, seeded_f, stored_currency=stored_ccy, usdpln=mid_usd
        )
    else:
        price, price_ccy = 0.0, instrument_quote_currency(ticker)

    fx_mid = fx_to_pln(price_ccy, mid_usd, mid_eur)
    fx_net = fx_to_pln(price_ccy, net_usd, net_eur)
    cost_fx = fx_to_pln(cost_ccy, mid_usd, mid_eur)

    native = shares * price
    pln = native * fx_mid
    pln_net = native * fx_net
    cost_native = shares * avg_price
    cost_pln = cost_native * cost_fx
    cost_override = holding.get("cost_pln")
    cost_source = "avg_price_x_fx"
    if cost_override not in (None, ""):
        try:
            if float(cost_override) > 0:
                cost_pln = float(cost_override)
                cost_source = "cost_basis_pln"
        except (TypeError, ValueError):
            pass
    profit_native = native - cost_native
    profit_pln = pln - cost_pln
    # Percent follows the PLN result. Same-currency lots match the native
    # return. TR lots (PLN cost, USD quote) must not mix the two units.
    # Placeholder cost (MBGL 0.01) -> None: money P/L stays, percent is N/A.
    cost_reliable, cost_note = assess_cost_basis(
        shares, avg_price, cost_override=cost_override, cost_pln=cost_pln
    )
    profit_pct = (profit_pln / cost_pln * 100.0) if (cost_reliable and cost_pln > 0) else None
    # Oplata 0,5% przy sprzedazy/przewalutowaniu: tylko XTB, notowania USD/EUR.
    is_tr = subaccount.strip().upper() == "TRADE REPUBLIC"
    sell_fee = pln * XTB_FX_FEE_RATE if (not is_tr and price_ccy in ("USD", "EUR")) else 0.0

    return {
        "ticker": ticker,
        "shares": shares,
        "price": price,
        "price_currency": price_ccy,
        "cost_currency": cost_ccy,
        "settlement_currency": settlement_currency(subaccount),
        "fx_rate": fx_mid,
        "fx_rate_net": fx_net,
        "native_value": native,
        "pln_value": pln,
        "pln_value_net_fx": pln_net,
        "fx_fee_pln": max(0.0, pln - pln_net),
        "cost_basis": cost_native,
        "cost_basis_pln": cost_pln,
        "cost_basis_reliable": cost_reliable,
        "cost_basis_note": cost_note,
        "profit": profit_native,
        "profit_pln": profit_pln,
        "profit_pct": profit_pct,
        "cost_source": cost_source,
        "sell_fee_pln": sell_fee,
        "profit_after_fee_pln": profit_pln - sell_fee,
        "ok": price > 0 and shares > 0,
    }


def load_cost_basis_pln(path: str = COST_BASIS_PLN_PATH) -> dict[str, Any]:
    """Lots from cost_basis_pln.json (build_cost_basis_pln.py). Empty dict when missing."""
    try:
        with open(path, encoding="utf-8") as handle:
            return dict((json.load(handle) or {}).get("lots") or {})
    except (OSError, ValueError):
        return {}


def apply_cost_basis_pln(
    holdings: Iterable[Mapping[str, Any]],
    lots: Optional[Mapping[str, Any]] = None,
) -> list[dict[str, Any]]:
    """Copy holdings, set cost_pln where SUBKONTO:TICKER matches and shares agree (+-0.0001)."""
    lots = load_cost_basis_pln() if lots is None else lots
    out = []
    for h in holdings or []:
        row = dict(h)
        key = "%s:%s" % (str(row.get("subaccount") or "").strip().upper(), canonicalize_ticker(row.get("ticker") or ""))
        lot = lots.get(key) if lots else None
        if lot and row.get("cost_pln") in (None, ""):
            try:
                if abs(float(lot.get("shares") or 0) - float(row.get("shares") or 0)) < 1e-4:
                    row["cost_pln"] = float(lot["cost_pln"])
            except (TypeError, ValueError, KeyError):
                pass
        out.append(row)
    return out


def open_pl_summary(values: Iterable[Mapping[str, Any]], subaccounts: Iterable[str]) -> dict[str, float]:
    """Brutto, oplata, Belka (bez IKE, od zysku po oplacie), netto dla listy wynikow value_holding_pln."""
    gross = fee = taxable = 0.0
    for val, sub in zip(values, subaccounts):
        g = float(val.get("profit_pln") or 0.0)
        f = float(val.get("sell_fee_pln") or 0.0)
        gross += g
        fee += f
        if str(sub or "").strip().upper() != "IKE":
            taxable += g - f
    belka = max(0.0, taxable) * BELKA_RATE
    return {
        "gross": gross,
        "fee": fee,
        "after_fee": gross - fee,
        "taxable": taxable,
        "belka": belka,
        "net": gross - fee - belka,
    }


def realized_residual(xtb_value_pln: float, deposits_pln: float, withdrawals_pln: float, unrealized_gross_pln: float) -> float:
    """Zrealizowane jako reszta: wartosc XTB + wyplaty MM - wplaty MM - niezrealizowane brutto."""
    return float(xtb_value_pln) + float(withdrawals_pln) - float(deposits_pln) - float(unrealized_gross_pln)


def normalize_holding_record(
    item: MutableMapping[str, Any],
    *,
    usdpln: float = 3.75,
) -> MutableMapping[str, Any]:
    """In-place normalize currency + current_price for persistence."""
    ticker = canonicalize_ticker(item.get("ticker") or "")
    item["ticker"] = ticker
    avg = float(item.get("avg_price") or 0.0)
    raw_ccy = str(item.get("currency") or "USD").strip().upper() or "USD"
    subaccount = str(item.get("subaccount") or "")
    item["currency"] = coerce_cost_currency(ticker, raw_ccy, avg, subaccount=subaccount)
    # Currency roles (2026-10-23): keep legacy `currency` (cost basis) but make
    # the instrument quote and the account settlement explicit, so an external
    # broker (Trade Republic) never mixes USD quotes with a PLN account view.
    item["quote_currency"] = instrument_quote_currency(ticker)
    item["base_currency"] = settlement_currency(subaccount)

    if "current_price" in item and item["current_price"] not in (None, ""):
        px, _ = normalize_quote_price(
            ticker,
            float(item["current_price"]),
            stored_currency=raw_ccy,
            usdpln=usdpln,
        )
        item["current_price"] = round(px, 4)
        if item["currency"] == "USD" and shares_mv_ok(item, usdpln):
            item["market_value"] = round(float(item["shares"]) * px, 2)
    return item


def shares_mv_ok(item: Mapping[str, Any], usdpln: float) -> bool:
    try:
        return float(item.get("shares") or 0) > 0 and float(usdpln or 0) > 0
    except (TypeError, ValueError):
        return False
