/**
 * Canonical ticker + holding valuation (JS kernel).
 * Must stay aligned with dashboard/holding_valuation.py.
 */
(function (global) {
    'use strict';

    const ALPHABET_CANON = 'GOOGL';
    const ALPHABET_ALIASES = {
        GOOG: ALPHABET_CANON,
        GOOGL: ALPHABET_CANON,
        GOOGC: ALPHABET_CANON,
        'GOOG.US': ALPHABET_CANON,
        'GOOGL.US': ALPHABET_CANON
    };

    const USD_LISTED_TICKERS = new Set([
        'GOOG', 'GOOGL', 'NVDA', 'PANW', 'ANET', 'SNPS', 'AMZN', 'AVGO', 'MSFT', 'META', 'TSLA', 'AAPL',
        'LLY', 'CI', 'UNH', 'GILD', 'ZTS', 'PFE',
        'AXP', 'CME', 'SPGI', 'CBOE', 'MA', 'V', 'MCO', 'ICE', 'BRK-B', 'BRK.B',
        'PWR', 'NOC', 'EOG', 'MRSH', 'MMC', 'MBGL'
    ]);
    const EUR_TICKER_RE = /\.(DE|PA|AS|MI|L|SW|MC)$/i;
    // Placeholder entry prices (e.g. MBGL IKE 0.01) are not a real cost basis.
    // Money P/L stays valid; the percentage return becomes N/A (null).
    const MIN_RELIABLE_COST_PER_SHARE = 0.01;
    const COST_BASIS_UNRELIABLE_NOTE = 'brak historycznego kosztu (Buy Price <= 0.01)';

    function canonicalizeTicker(ticker) {
        let t = String(ticker || '').trim().toUpperCase();
        if (!t) return '';
        if (ALPHABET_ALIASES[t]) return ALPHABET_ALIASES[t];
        if (t.endsWith('.US')) {
            const base = t.slice(0, -3);
            if (ALPHABET_ALIASES[base]) return ALPHABET_ALIASES[base];
            return base;
        }
        return t;
    }

    function tickerLookupKeys(ticker) {
        const raw = String(ticker || '').trim().toUpperCase();
        const canon = canonicalizeTicker(raw);
        const keys = [raw, canon];
        if (canon === ALPHABET_CANON) {
            keys.push('GOOG', 'GOOGL', 'GOOGC', 'GOOG.US', 'GOOGL.US');
        }
        if (raw.endsWith('.US')) keys.push(raw.slice(0, -3));
        else keys.push(raw + '.US', canon + '.US');
        const seen = new Set();
        const out = [];
        keys.forEach((k) => {
            if (k && !seen.has(k)) {
                seen.add(k);
                out.push(k);
            }
        });
        return out;
    }

    function liveQuote(map, ticker) {
        if (!map || typeof map !== 'object') return undefined;
        for (const k of tickerLookupKeys(ticker)) {
            const v = Number(map[k]);
            if (Number.isFinite(v) && v > 0) return v;
        }
        return undefined;
    }

    function instrumentQuoteCurrency(ticker) {
        const t = canonicalizeTicker(ticker);
        if (!t) return 'USD';
        if (EUR_TICKER_RE.test(t)) return 'EUR';
        if (/\.(WA|PL)$/i.test(t)) return 'PLN';
        if (USD_LISTED_TICKERS.has(t) || USD_LISTED_TICKERS.has(String(ticker || '').trim().toUpperCase())) return 'USD';
        return 'USD';
    }

    function coerceCostCurrency(ticker, currency, avgPrice, subaccount) {
        const c = String(currency || 'USD').trim().toUpperCase() || 'USD';
        const sub = String(subaccount || '').trim().toUpperCase();
        if (sub === 'TRADE REPUBLIC' && c === 'PLN') return 'PLN';
        if (instrumentQuoteCurrency(ticker) === 'USD' && c === 'PLN') return 'USD';
        return ['USD', 'EUR', 'PLN'].includes(c) ? c : 'USD';
    }

    // Account settlement currency (what the broker holds/values cash in).
    // Separate from the instrument quote and the legacy cost `currency`.
    function settlementCurrency(subaccount) {
        const s = String(subaccount || '').trim().toUpperCase();
        if (s === 'IKE' || s === 'TRADE REPUBLIC') return 'PLN';
        if (['USD', 'EUR', 'PLN'].includes(s)) return s;
        return 'PLN';
    }

    function assessCostBasis(shares, avgPrice, costOverride, costPln) {
        if (costOverride !== null && costOverride !== undefined && costOverride !== '') {
            const ov = Number(costOverride);
            if (Number.isFinite(ov) && ov > 0) return { reliable: true, note: '' };
        }
        const sh = Number(shares);
        const avg = Number(avgPrice);
        if (!(sh > 0)) return { reliable: false, note: 'brak akcji w pozycji' };
        if (!(avg > MIN_RELIABLE_COST_PER_SHARE)) {
            return { reliable: false, note: COST_BASIS_UNRELIABLE_NOTE };
        }
        if (!(Number(costPln) > 0)) return { reliable: false, note: 'koszt bazowy = 0 PLN' };
        return { reliable: true, note: '' };
    }

    function fxRateToPln(currency, usdpln, eurpln) {
        const c = String(currency || 'USD').toUpperCase();
        if (c === 'USD') return Number(usdpln) || 1;
        if (c === 'EUR') return Number(eurpln) || 1;
        return 1;
    }

    function looksLikePlnDisplayOfUsd(price, usdpln) {
        const p = Number(price);
        const fx = Number(usdpln);
        if (!(p > 0) || !(fx > 1)) return false;
        const usdEquiv = p / fx;
        if (!(usdEquiv >= 15 && usdEquiv <= 2500)) return false;
        if (p < usdEquiv * 2.8) return false;
        return p >= 500;
    }

    function normalizeQuotePrice(ticker, price, storedCurrency, usdpln) {
        const quoteCcy = instrumentQuoteCurrency(ticker);
        const p = Number(price) || 0;
        if (p <= 0) return { price: p, currency: quoteCcy };
        const stored = String(storedCurrency || quoteCcy).toUpperCase();
        if (quoteCcy === 'USD' && looksLikePlnDisplayOfUsd(p, usdpln)) {
            return { price: p / (Number(usdpln) || 1), currency: 'USD' };
        }
        if (quoteCcy === 'USD' && stored === 'PLN') {
            return { price: p, currency: 'USD' };
        }
        return { price: p, currency: quoteCcy };
    }

    function valueHoldingPln(h, fx, liveMap) {
        const ticker = canonicalizeTicker(h?.ticker);
        const shares = Number(h?.shares) || 0;
        const avgPrice = Number(h?.avg_price) || 0;
        const storedCcy = String(h?.currency || 'USD').trim().toUpperCase() || 'USD';
        const subaccount = String(h?.subaccount || '');
        const costCcy = coerceCostCurrency(ticker, storedCcy, avgPrice, subaccount);
        const live = liveQuote(liveMap, ticker);
        const midUsd = Number(fx?.usdpln) || 1;
        const midEur = Number(fx?.eurpln) || 1;
        const netUsd = Number(fx?.usdpln_net != null ? fx.usdpln_net : midUsd) || midUsd;
        const netEur = Number(fx?.eurpln_net != null ? fx.eurpln_net : midEur) || midEur;

        let price = 0;
        let priceCcy = instrumentQuoteCurrency(ticker);
        if (Number.isFinite(live) && live > 0) {
            price = live;
            priceCcy = instrumentQuoteCurrency(ticker);
        } else {
            const seeded = parseFloat(h?.current_price);
            if (Number.isFinite(seeded) && seeded > 0) {
                const norm = normalizeQuotePrice(ticker, seeded, storedCcy, midUsd);
                price = norm.price;
                priceCcy = norm.currency;
            }
        }

        const fxMid = fxRateToPln(priceCcy, midUsd, midEur);
        const fxNet = fxRateToPln(priceCcy, netUsd, netEur);
        const costFx = fxRateToPln(costCcy, midUsd, midEur);
        const native = shares * price;
        const pln = native * fxMid;
        const plnNet = native * fxNet;
        const costNative = shares * avgPrice;
        const costOverride = Number(h?.cost_pln);
        const costPln = (Number.isFinite(costOverride) && costOverride > 0) ? costOverride : (costNative * costFx);
        const profitNative = native - costNative;
        const profitPln = pln - costPln;
        const costCheck = assessCostBasis(shares, avgPrice, h?.cost_pln, costPln);
        return {
            ticker,
            shares,
            price,
            priceCurrency: priceCcy,
            costCurrency: costCcy,
            settlementCurrency: settlementCurrency(subaccount),
            fxRate: fxMid,
            fxRateNet: fxNet,
            nativeValue: native,
            plnValue: pln,
            plnValueNetFx: plnNet,
            fxFeePln: Math.max(0, pln - plnNet),
            costBasis: costNative,
            costBasisPln: costPln,
            costBasisReliable: costCheck.reliable,
            costBasisNote: costCheck.note,
            profit: profitNative,
            profitPln: profitPln,
            profitPct: (costCheck.reliable && costPln > 0) ? (profitPln / costPln * 100) : null,
            ok: price > 0 && shares > 0
        };
    }

    global.DashboardValuation = {
        canonicalizeTicker,
        tickerLookupKeys,
        liveQuote,
        instrumentQuoteCurrency,
        coerceCostCurrency,
        settlementCurrency,
        assessCostBasis,
        fxRateToPln,
        looksLikePlnDisplayOfUsd,
        normalizeQuotePrice,
        valueHoldingPln
    };
})(typeof window !== 'undefined' ? window : globalThis);
