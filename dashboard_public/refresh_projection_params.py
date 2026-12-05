#!/usr/bin/env python3
"""
Refresh dashboard/projection_params.json (+ js/projection_params.js) for the horizon-aware
expected-return model used by js/simulation-engine.js (PortfolioSimulation.HorizonModel).

Method: see PROJECTION_METHOD.md. All inputs below are dated and sourced; edit the CONFIG block
when refreshing macro inputs. Per-ticker market data (prices, vol, correlation, beta) is pulled
with yfinance; per-ticker fundamentals are scraped from stockanalysis.com /statistics/ pages
(S&P Global Market Intelligence data) with yfinance as cross-check.

Usage (needs: yfinance pandas numpy):
    python3 refresh_projection_params.py            # writes projection_params.json + js/projection_params.js
    python3 refresh_projection_params.py --dry-run  # print only
    python3 refresh_projection_params.py --out-dir /tmp/x   # write into another dir (used by refresh_projection_params_cron.sh)
Tickers = latest net_worth_backup snapshot + holdings.json (read-only), so new buys get parameters at the next refresh.
Nothing here edits STATE.md, holdings.json, app_state.json or net_worth_backup (read-only).
"""
import glob, hashlib, html, json, math, os, re, sys, urllib.request
from datetime import date, datetime

HERE = os.path.dirname(os.path.abspath(__file__))

# =====================================================================================
# CONFIG - macro assumptions (update these with date + source when refreshing)
# =====================================================================================
CONFIG = {
    "asOf": "2026-12-04",  # date the macro inputs below were last checked (market data/fundamentals are always pulled fresh)
    # US Treasury par yield curve (CMT), % - U.S. Treasury "Daily Treasury Par Yield Curve Rates", 2026-12-03.
    # Script tries to refresh this automatically from home.treasury.gov; these are the fallback values.
    "usCurve": {"date": "2026-12-03", "source": "home.treasury.gov daily par yield curve",
                "points": {"0.25": 4.34, "1": 4.71, "2": 4.86, "3": 4.89, "5": 4.92, "7": 4.99, "10": 5.08, "20": 5.47, "30": 5.42}},
    # Polish government curve, % - GPW Benchmark WIBOR 3M 3.87 (early Dec 2026); PL 2Y/5Y/10Y yields pb.pl (early Dec 2026); NBP ref 3.75.
    "plCurve": {"date": "2026-12-04", "source": "pb.pl Polish gov bond yields (2Y/5Y/10Y) & GPW Benchmark WIBOR 3M (early Dec 2026)",
                "points": {"0.25": 3.87, "2": 4.66, "5": 5.56, "10": 6.13}},
    # Damodaran implied ERP for S&P 500, 2026-12-01 (trailing 12m cash flows, adjusted payout), over US T-bond 4.96%.
    # Script tries to refresh this automatically from pages.stern.nyu.edu/~adamodar; these are the fallback values.
    "erpImpliedPct": 4.62, "erpImpliedSource": "Damodaran, pages.stern.nyu.edu/~adamodar (Implied ERP on 2026-12-01)",
    "erpImpliedDate": "2026-12-01",   # auto-refreshed from NYU Stern with manual fallback (dashboard warns after 90 days)
    # Valuation-aware 10-year US equity forecasts (geometric, nominal USD). Central value = 14-firm survey median.
    "cma10yGeoPct": 6.3,
    "cma10yGeoDate": "2026-12-04",    # MANUAL input - date the CMA survey median was verified (dashboard warns after 90 days)
    "cmaSources": {
        "survey_median_14_firms": [6.3, "portfoliolab.app CMA comparison (14 houses), verified 2026-12-04"],
        "JPM_LTCMA_2027_US_large_cap_10_15y": [7.5, "J.P. Morgan AM 2027 LTCMA (via portfoliolab.app, verified 2026-12-04)"],
        "Vanguard_VCMM_US_equities_10y_range": ["4.8-6.8", "Vanguard VCMM Q3 2026 (via portfoliolab.app, verified 2026-12-04)"],
        "Research_Affiliates_AAI_US_large_10y": [3.3, "Research Affiliates AAI (via portfoliolab.app, verified 2026-12-04)"],
        "BlackRock_US_large_10y": [9.0, "BlackRock CMA 2026 (via portfoliolab.app, verified 2026-12-04)"],
    },
    "marketVolPct": 15.1,          # Vanguard VCMM median volatility US equities (10y) - used for geo->arith (+sigma^2/2)
    "histErpGeoPct_1928_2025": 5.48, "histErpArithPct_1928_2025": 7.03,  # computed from Damodaran histretSP (Jan 2026), info only
    "erpBlendFromYears": 10, "erpBlendToYears": 30,   # ERP(H): valuation-aware until 10y, linear to implied ERP by 30y
    "gInfPct": 4.0,                # long-run nominal growth (~1.8% real potential + 2% inflation target) - ASSUMPTION
    "gCapPct": 20.0,               # cap on consensus 3y EPS CAGR used as starting growth (analyst optimism) - ASSUMPTION
    "fadeYears": 10,               # linear fade of growth from g0 to gInf - ASSUMPTION
    "iccClampOverRf10Pct": 10.0,   # ICC clamped to [rf10, rf10 + 10pp] - ASSUMPTION (guards value traps / data errors)
    "blume": [0.67, 0.33],         # Blume (1975) beta adjustment: 0.67*beta + 0.33
    "iccWeightMax": 0.5, "iccWeightFullAtYears": 5,   # w(H)=0.5*min(1,H/5): valuation info matters more at 5-10y - ASSUMPTION
    "tgtWeightMax": 0.20, "tgtFadeYears": 5,         # w_tgt(H)=0.20*max(0,1-(H-1)/4): 12M price target matters at 1-2y, zero from 5y - ASSUMPTION
    "tgtHaircutPp": 5.0, "tgtClampPp": 30.0,          # analyst targets are optimistic: -5pp haircut, then clamp to +-30% - ASSUMPTION
    "dilutionCapPct": 5.0,                          # yearly per-share dilution drag subtracted from ICC, capped (one-off issuances do not repeat) - ASSUMPTION
    "fxMode": "random_walk",       # 'random_walk' (0 drift, Meese-Rogoff) or 'uip' (drift = PL rf - US rf)
    "corrShrink": 0.5,             # shrink sample correlations 50% toward average pairwise corr (Ledoit-Wolf style) - ASSUMPTION
    "studentTDf": 6,               # fat tails for monthly MC shocks (unit-variance Student-t) - ASSUMPTION
    "fallback": {"beta": 1.0, "volPct": 30.0, "corr": 0.3},  # tickers not in this file
    "horizons": [1, 2, 3, 5, 7, 10, 15, 20, 30],
    "staleness": {"paramsDays": 14, "manualDays": 90},   # dashboard warning thresholds
    # Tickers whose reported FCF is not comparable (captive finance / card lender): use forward E/P only.
    "fcfNotComparable": ["AXP", "GM"],
    # Proxy history for recent spin-offs (correlations): MBGL (Mobility Global, spun from SPGI 2026-06) -> SPGI
    "historyProxy": {"MBGL": "SPGI"},
}

UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36"}


def http_get(url, timeout=30):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", errors="ignore")


def latest_snapshot():
    backup_dir = os.path.join(HERE, "net_worth_backup")
    # Prefer ISO-timestamped backups so non-timestamped files like net_worth_backup_CUSTOM.json don't win lexicographically.
    dated = sorted(
        p for p in glob.glob(os.path.join(backup_dir, "net_worth_backup_*.json"))
        if re.search(r"net_worth_backup_\d{4}-\d{2}-\d{2}", os.path.basename(p))
    )
    files = dated or sorted(glob.glob(os.path.join(backup_dir, "net_worth_backup_*.json")), key=os.path.getmtime)
    if not files:
        raise SystemExit("no net_worth_backup snapshot found")
    with open(files[-1], encoding="utf-8") as f:
        d = json.load(f)
    return os.path.basename(files[-1]), d["snapshots"][-1]


def holdings_tickers():
    """Tickers from holdings.json (read-only) so new buys are covered even before a new backup exists."""
    try:
        with open(os.path.join(HERE, "holdings.json"), encoding="utf-8") as f:
            h = json.load(f)
        return {x["ticker"] for x in h if isinstance(x, dict) and x.get("ticker")}
    except Exception as e:
        print("[warn] holdings.json not readable:", e)
        return set()


def refresh_us_curve():
    ym = date.today().strftime("%Y%m")
    url = ("https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/"
           f"all/{ym}?type=daily_treasury_yield_curve&field_tdr_date_value_month={ym}&page&_format=csv")
    try:
        txt = http_get(url).strip().splitlines()
        hdr = [h.strip('"') for h in txt[0].split(",")]
        row = [c.strip('"') for c in txt[1].split(",")]  # newest first
        m = dict(zip(hdr, row))
        mp = {"0.25": "3 Mo", "1": "1 Yr", "2": "2 Yr", "3": "3 Yr", "5": "5 Yr", "7": "7 Yr", "10": "10 Yr", "20": "20 Yr", "30": "30 Yr"}
        pts = {k: float(m[v]) for k, v in mp.items() if m.get(v) not in (None, "", "N/A")}
        if len(pts) >= 7:
            mm, dd, yy = m["Date"].split("/")
            CONFIG["usCurve"] = {"date": f"{yy}-{mm}-{dd}", "source": "home.treasury.gov daily par yield curve (auto)", "points": pts}
            return True
    except Exception as e:  # keep fallback
        print("[warn] treasury curve refresh failed:", e)
    return False


def refresh_damodaran_erp():
    """Auto-refresh Damodaran implied ERP (trailing 12m, adjusted payout) from NYU Stern home page."""
    url = "https://pages.stern.nyu.edu/~adamodar/New_Home_Page/home.htm"
    try:
        raw = http_get(url, timeout=20)
        clean = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", raw)))
        m = re.search(
            r"Implied ERP on ([A-Za-z]+ \d{1,2}, \d{4})\s*=\s*([\d.]+)\s*%\s*\(Trailing 12 month,\s*with adjusted payout\)",
            clean,
            re.I,
        )
        if m:
            dt_iso = datetime.strptime(m.group(1).strip(), "%B %d, %Y").date().isoformat()
            erp_val = float(m.group(2))
            if 1.0 <= erp_val <= 15.0:
                CONFIG["erpImpliedPct"] = erp_val
                CONFIG["erpImpliedDate"] = dt_iso
                CONFIG["erpImpliedSource"] = f"Damodaran, pages.stern.nyu.edu/~adamodar (Implied ERP on {dt_iso}, auto)"
                return True
    except Exception as e:  # keep fallback
        print("[warn] damodaran erp refresh failed:", e)
    return False


SA_FIELDS = ["Forward PE", "PE Ratio", "FCF Yield", "Earnings Yield", "Dividend Yield", "Buyback Yield",
             "Shares Change (YoY)", "Beta (5Y)", "EPS Growth Forecast (3Y)", "Revenue Growth Forecast (3Y)", "Price Target"]


def pct(s):
    if s in (None, "n/a", "-"):
        return None
    s = s.replace(",", "").replace("$", "").replace("+", "")
    return float(s.rstrip("%")) / 100 if s.endswith("%") else float(s)


def scrape_stockanalysis(ticker):
    txt = http_get(f"https://stockanalysis.com/stocks/{ticker.lower()}/statistics/")
    txt = html.unescape(re.sub(r"<[^>]+>", " | ", txt))
    txt = re.sub(r"(\s*\|\s*)+", " | ", txt)
    out = {}
    for f in SA_FIELDS:
        m = re.search(r"\| " + re.escape(f) + r" \| ([^|]+) \|", txt)
        out[f] = pct(m.group(1).strip()) if m else None
    m = re.search(r"Last updated:?\s*\|?\s*([A-Z][a-z]{2} \d+, \d{4})", txt)
    out["lastUpdated"] = m.group(1) if m else None
    return out


def interp(points, h):
    xs = sorted((float(k), v) for k, v in points.items())
    if h <= xs[0][0]:
        return xs[0][1]
    for (x0, y0), (x1, y1) in zip(xs, xs[1:]):
        if h <= x1:
            return y0 + (y1 - y0) * (h - x0) / (x1 - x0)
    return xs[-1][1]


def dcf_irr(y0, g0, ginf, n):
    """IRR r such that price(=1) = PV of cash flows: y0 grows at g_t (linear fade g0->ginf over n yrs), Gordon terminal."""
    def pv(r):
        cf, v = y0, 0.0
        for t in range(1, n + 1):
            g = g0 + (ginf - g0) * (t - 1) / (n - 1)
            cf *= 1 + g
            v += cf / (1 + r) ** t
        return v + cf * (1 + ginf) / (r - ginf) / (1 + r) ** n
    lo, hi = ginf + 1e-4, 0.80
    if y0 <= 0:
        return None
    for _ in range(200):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if pv(mid) > 1 else (lo, mid)
    return (lo + hi) / 2


def main(dry=False, out_dir=None):
    import numpy as np
    import pandas as pd
    import yfinance as yf

    refresh_us_curve()
    refresh_damodaran_erp()
    snap_file, snap = latest_snapshot()
    tickers = sorted({s["ticker"] for s in snap.get("stocks", []) if s.get("ticker")} | holdings_tickers())
    weights = {}
    for s in snap.get("stocks", []):
        weights[s["ticker"]] = weights.get(s["ticker"], 0) + float(s.get("pln_value") or 0)
    tot = sum(weights.values()) or 1
    weights = {k: v / tot for k, v in weights.items()}

    # ---- prices (USD) + USDPLN
    dl = yf.download(tickers + ["SPY", "PLN=X"] + list(set(CONFIG["historyProxy"].values())),
                     period="6y", interval="1d", auto_adjust=True, progress=False)["Close"]
    fx = dl["PLN=X"].ffill()
    skipped = {}
    for t in list(tickers):
        n_obs = int(dl[t].count()) if t in dl else 0
        if n_obs < 40 and t not in CONFIG["historyProxy"]:
            skipped[t] = f"no/short yfinance price history ({n_obs} obs) - dashboard uses flagged CAPM fallback"
            tickers.remove(t)
    if skipped:
        print("[warn] skipped tickers:", skipped)
    if not tickers:
        raise SystemExit("no tickers with price history - aborting (previous params kept)")
    px = dl[tickers + ["SPY"]].dropna(how="all")
    for t, proxy in CONFIG["historyProxy"].items():
        if t in px:
            first = px[t].first_valid_index()
            px.loc[px.index < first, t] = px.loc[px.index < first, proxy] * (px[t].loc[first] / px[proxy].loc[first])
    end = px.index.max()
    pln = px.mul(fx.reindex(px.index).ffill(), axis=0)

    def wk(frame, years):
        f = frame.loc[end - pd.DateOffset(years=years):].resample("W-FRI").last()
        return np.log(f).diff().dropna(how="all")

    vol = {}
    for t in tickers:
        v3 = wk(pln, 3)[t].std() * math.sqrt(52)
        v5 = wk(pln, 5)[t].std() * math.sqrt(52)
        vu3 = wk(px, 3)[t].std() * math.sqrt(52)
        vol[t] = {"volPLN": float(np.nanmean([v3, v5])), "volPLN3y": float(v3), "volPLN5y": float(v5), "volUSD3y": float(vu3)}
    fxvol = float(np.log(fx.loc[end - pd.DateOffset(years=3):].resample("W-FRI").last()).diff().std() * math.sqrt(52))
    r3 = wk(pln, 3)[tickers]
    corr = r3.corr(min_periods=40).fillna(CONFIG["fallback"]["corr"])
    off = corr.values[~np.eye(len(tickers), dtype=bool)]
    avg_corr = float(off.mean())
    s = CONFIG["corrShrink"]
    arr = corr.values * (1 - s) + avg_corr * s
    np.fill_diagonal(arr, 1.0)
    corr_sh = pd.DataFrame(arr, index=corr.index, columns=corr.columns)
    m = px.loc[end - pd.DateOffset(years=5):].resample("ME").last()
    rm = np.log(m).diff().dropna(how="all")
    beta = {t: float(rm[t].cov(rm["SPY"]) / rm["SPY"].var()) if rm[t].count() > 24 else None for t in tickers}

    # ---- fundamentals
    fund = {}
    for t in tickers:
        row = {"source": f"stockanalysis.com/stocks/{t.lower()}/statistics (S&P Global MI)"}
        try:
            row.update(scrape_stockanalysis(t))
        except Exception as e:
            row["error"] = str(e)
        try:
            tk = yf.Ticker(t)
            info = tk.info
            row["yf_forwardPE"] = info.get("forwardPE")
            ge = tk.growth_estimates
            row["yf_growth_next_year"] = float(ge.loc["+1y", "stockTrend"]) if ge is not None and "+1y" in ge.index else None
            q = tk.quarterly_cashflow
            key = [k for k in q.index if "Stock Based Compensation" in k]
            sbc = q.loc[key[0]].iloc[:4] if key else None
            row["sbcTTM"] = float(sbc.sum()) if sbc is not None and sbc.notna().sum() == 4 else None
            row["marketCap"] = info.get("marketCap")
            row["sbcYield"] = (row["sbcTTM"] / row["marketCap"]) if row.get("sbcTTM") and row.get("marketCap") else 0.0
            row["yf_targetMeanPrice"] = info.get("targetMeanPrice")
            row["yf_currentPrice"] = info.get("currentPrice") or info.get("regularMarketPrice")
        except Exception as e:
            row["yf_error"] = str(e)
        fund[t] = row

    C = CONFIG
    us = C["usCurve"]["points"]; pl = C["plCurve"]["points"]
    rf10 = interp(us, 10) / 100
    sig_m = C["marketVolPct"] / 100
    m10_arith = C["cma10yGeoPct"] / 100 + sig_m ** 2 / 2
    erp10 = m10_arith - rf10
    erp_long = C["erpImpliedPct"] / 100

    def erp(h):
        a, b = C["erpBlendFromYears"], C["erpBlendToYears"]
        if h <= a:
            return erp10
        if h >= b:
            return erp_long
        return erp10 + (erp_long - erp10) * (h - a) / (b - a)

    def w_icc(h):
        return C["iccWeightMax"] * min(1.0, h / C["iccWeightFullAtYears"])

    def fx_drift(h):
        return (interp(pl, h) - interp(us, h)) / 100 if C["fxMode"] == "uip" else 0.0

    ginf = C["gInfPct"] / 100
    per = {}
    for t in tickers:
        f = fund[t]; notes = []
        b = beta[t] if beta[t] is not None else (f.get("Beta (5Y)") or C["fallback"]["beta"])
        if beta[t] is None:
            notes.append("beta: short history -> stockanalysis/ fallback")
        bb = C["blume"][0] * b + C["blume"][1]
        ep = 1 / f["Forward PE"] if f.get("Forward PE") else None
        fcfy = f.get("FCF Yield")
        sbcy = f.get("sbcYield") or 0.0
        if t in C["fcfNotComparable"] or fcfy is None:
            y0 = ep; notes.append("owner yield = forward E/P only (FCF not comparable)" if t in C["fcfNotComparable"] else "no FCF -> forward E/P")
        elif ep is None:
            y0 = fcfy; notes.append("no forward PE -> FCF yield")
        else:
            y0 = (ep + fcfy) / 2
        y0 = (y0 or 0) - sbcy
        g3 = f.get("EPS Growth Forecast (3Y)")
        if g3 is None:
            g0 = ginf; notes.append("no consensus EPS growth -> g0 = gInf")
        else:
            g0 = max(ginf, min(g3, C["gCapPct"] / 100))
            if g3 > C["gCapPct"] / 100:
                notes.append(f"consensus 3y EPS CAGR {g3*100:.1f}% capped at {C['gCapPct']:.0f}%")
        if f.get("error") and not f.get("Forward PE") and not f.get("FCF Yield"):
            notes.append("fundamentals unavailable (scrape failed) -> CAPM only")
        if t in C["historyProxy"]:
            notes.append(f"price history too short -> vol/corr use {C['historyProxy'][t]} history as proxy (estimate)")
        sh = f.get("Shares Change (YoY)")
        # Dilution drag: per-share growth lags company growth by the issuance rate.
        # SBC dollars are already subtracted in y0, so net out their share-rate part.
        # YoY spikes (e.g. Ansys deal) do not repeat yearly -> cap the drag.
        drag_cap = C["dilutionCapPct"] / 100
        drag = min(max((sh or 0.0) - sbcy, 0.0), drag_cap)
        if sh is not None and sh > 0.03:
            notes.append(f"share count +{sh*100:.1f}% YoY -> dilution drag -{drag*100:.1f}pp/yr on ICC (net of SBC, capped at {C['dilutionCapPct']:.0f}pp)")
        icc_raw = dcf_irr(y0, g0, ginf, C["fadeYears"]) if y0 and y0 > 0 else None
        lo, hi = rf10, rf10 + C["iccClampOverRf10Pct"] / 100
        icc = None if icc_raw is None else min(max(icc_raw, lo), hi)
        icc_adj = None if icc is None else icc - drag
        if icc_raw is not None and icc != icc_raw:
            notes.append(f"ICC {icc_raw*100:.1f}% clamped to {icc*100:.1f}%")
        # 12M analyst price target -> implied 1y return. SA "Price Target" primary, yfinance targetMeanPrice fallback.
        px_now = float(px[t].loc[end]) if t in px and pd.notna(px[t].loc[end]) else None
        tgt_px = f.get("Price Target") or f.get("yf_targetMeanPrice")
        tgt_src = "stockanalysis Price Target" if f.get("Price Target") else ("yfinance targetMeanPrice" if f.get("yf_targetMeanPrice") else None)
        tgt1y = None
        if tgt_px and px_now and px_now > 0:
            raw = tgt_px / px_now - 1.0
            # Analyst targets skew optimistic: fixed haircut, then clamp (same spirit as the EPS-growth cap).
            adj = raw - C["tgtHaircutPp"] / 100
            tgt1y = min(max(adj, -C["tgtClampPp"] / 100), C["tgtClampPp"] / 100)
            notes.append(f"12M target {tgt_px:.0f} vs {px_now:.0f} ({tgt_src}) -> impl. 1y {tgt1y*100:.1f}% (raw {raw*100:.1f}% -{C['tgtHaircutPp']:.0f}pp haircut, clamp +- {C['tgtClampPp']:.0f}%)")
        elif tgt_src is None:
            notes.append("no analyst price target -> CAPM+ICC only")
        def w_tgt(h):
            return C["tgtWeightMax"] * max(0.0, 1.0 - (h - 1.0) / (C["tgtFadeYears"] - 1.0)) if tgt1y is not None else 0.0
        exp = {}
        capm = {}
        for h in C["horizons"]:
            c = interp(us, h) / 100 + bb * erp(h)
            capm[str(h)] = c
            wi, wt = w_icc(h), w_tgt(h)
            base = c if icc_adj is None else (1 - wi) * c + wi * icc_adj
            e = base if tgt1y is None else (1 - wt) * base + wt * tgt1y
            exp[str(h)] = e + fx_drift(h)
        per[t] = {
            "weightSnapshot": weights.get(t, 0), "beta5yMonthly": b, "betaStockanalysis5y": f.get("Beta (5Y)"), "betaBlume": bb,
            "volPLN": vol[t]["volPLN"], "volPLN3y": vol[t]["volPLN3y"], "volPLN5y": vol[t]["volPLN5y"], "volUSD3y": vol[t]["volUSD3y"],
            "forwardPE": f.get("Forward PE"), "yf_forwardPE": f.get("yf_forwardPE"), "fcfYield": fcfy, "earningsYieldFwd": ep,
            "sbcYield": sbcy, "ownerYield": y0, "epsGrowth3y": g3, "yf_growthNextYear": f.get("yf_growth_next_year"), "g0": g0,
            "iccRaw": icc_raw, "icc": icc, "iccAdj": icc_adj, "capmArith": capm, "expectedArith": exp,
            "priceTarget": tgt_px, "priceTargetSource": tgt_src, "priceAtRefresh": px_now,
            "tgtImplied1y": tgt1y, "dilutionDragPp": drag * 100,
            "sharesChangeYoY": f.get("Shares Change (YoY)"), "dividendYield": f.get("Dividend Yield"),
            "fundamentalsDate": f.get("lastUpdated"), "notes": notes, "estimate": True,
        }

    # portfolio summary at snapshot weights
    W = np.array([weights.get(t, 0) for t in tickers]); S = np.array([per[t]["volPLN"] for t in tickers])
    cov = np.outer(S, S) * corr_sh.values
    port_vol = float(math.sqrt(W @ cov @ W))
    port = {}
    for h in C["horizons"]:
        mu = float(sum(weights.get(t, 0) * per[t]["expectedArith"][str(h)] for t in tickers))
        g = math.log(1 + mu) - port_vol ** 2 / 2
        port[str(h)] = {"muArith": mu, "medianAnnual": math.exp(g) - 1}

    out = {
        "schema": 1, "asOf": date.today().isoformat(), "macroInputsAsOf": C["asOf"], "generated": date.today().isoformat(), "snapshot": snap_file,
        "model": "horizon-aware CAPM(Blume beta, rf(H), ERP(H)) blended with per-stock implied return (DCF IRR) and 12M analyst price target (short horizons); dilution drag capped; lognormal median; see PROJECTION_METHOD.md",
        "config": C,
        "derived": {"rf10": rf10, "erp10": erp10, "erpLong": erp_long, "market10yArith": m10_arith,
                    "erpByHorizon": {str(h): erp(h) for h in C["horizons"]},
                    "rfUSByHorizon": {str(h): interp(us, h) / 100 for h in C["horizons"]},
                    "rfPLByHorizon": {str(h): interp(pl, h) / 100 for h in C["horizons"]},
                    "iccWeightByHorizon": {str(h): w_icc(h) for h in C["horizons"]},
                    "usdplnVol3y": fxvol, "avgPairwiseCorr3y": avg_corr},
        "tickers": per,
        "corr": {"tickers": tickers, "matrix": [[round(float(x), 4) for x in r] for r in corr_sh.values],
                 "method": f"3y weekly log returns in PLN, shrunk {int(s*100)}% toward avg pairwise corr {avg_corr:.3f}"},
        "portfolioAtSnapshot": {"volPLN": port_vol, "byHorizon": port},
        "skippedTickers": skipped,
    }
    # ---- sanity checks: refuse to write implausible output (cron keeps the previous file)
    problems = []
    for t, p in per.items():
        if not (0.05 <= p["volPLN"] <= 1.5) or p["volPLN"] != p["volPLN"]:
            problems.append(f"{t} vol {p['volPLN']}")
        for h, e in p["expectedArith"].items():
            if not (-0.05 <= e <= 0.30):
                problems.append(f"{t} E[{h}]={e}")
    if not (0.03 <= rf10 <= 0.12):
        problems.append(f"rf10 {rf10}")
    eig = np.linalg.eigvalsh(corr_sh.values)
    if eig.min() < -1e-8:
        problems.append(f"corr not PSD (min eig {eig.min():.4f})")
    if problems:
        raise SystemExit("sanity check failed - not writing: " + "; ".join(problems))
    txt = json.dumps(out, indent=1, ensure_ascii=False, default=float)
    print(json.dumps({"portfolioAtSnapshot": out["portfolioAtSnapshot"], "derived": out["derived"]}, indent=1, default=float))
    for t in tickers:
        p = per[t]
        print(f"{t:6s} w={p['weightSnapshot']:.3f} b={p['beta5yMonthly']:.2f} bB={p['betaBlume']:.2f} vol={p['volPLN']:.3f} "
              f"y0={p['ownerYield']*100 if p['ownerYield'] else float('nan'):.2f}% g0={p['g0']*100:.1f}% "
              f"icc={(p['icc'] or float('nan'))*100:.2f}% E1={p['expectedArith']['1']*100:.2f} E5={p['expectedArith']['5']*100:.2f} "
              f"E10={p['expectedArith']['10']*100:.2f} E20={p['expectedArith']['20']*100:.2f} E30={p['expectedArith']['30']*100:.2f} {p['notes']}")
    if dry:
        return
    out_dir = out_dir or HERE
    os.makedirs(os.path.join(out_dir, "js"), exist_ok=True)
    with open(os.path.join(out_dir, "projection_params.json"), "w", encoding="utf-8") as f:
        f.write(txt)
    with open(os.path.join(out_dir, "js", "projection_params.js"), "w", encoding="utf-8") as f:
        f.write("// AUTO-GENERATED by refresh_projection_params.py from projection_params.json - do not edit by hand.\n")
        f.write(f"// asOf {C['asOf']} · generated {out['generated']} · see PROJECTION_METHOD.md\n")
        f.write("window.PROJECTION_PARAMS = " + txt + ";\n")
    min_txt = json.dumps(out, separators=(",", ":"), ensure_ascii=False, default=float)
    min_js = "window.PROJECTION_PARAMS=" + min_txt + ";\n"
    min_path = os.path.join(out_dir, "js", "projection_params.min.js")
    with open(min_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(min_js)
    if os.path.abspath(out_dir) == os.path.abspath(HERE):
        html_path = os.path.join(HERE, "index.html")
        if os.path.exists(html_path):
            h = hashlib.sha256(min_js.encode("utf-8")).hexdigest()[:8]
            with open(html_path, "r", encoding="utf-8", newline="") as hf:
                html_src = hf.read()
            html_new = re.sub(r'("js/projection_params\.min\.js\?v=)[^"]*(")', rf'\1mh-{h}\2', html_src)
            if html_new != html_src:
                with open(html_path, "w", encoding="utf-8", newline="") as hf:
                    hf.write(html_new)
    print(f"wrote {out_dir}/projection_params.json, js/projection_params.js and js/projection_params.min.js")


if __name__ == "__main__":
    _out = sys.argv[sys.argv.index("--out-dir") + 1] if "--out-dir" in sys.argv else None
    main(dry="--dry-run" in sys.argv, out_dir=_out)
