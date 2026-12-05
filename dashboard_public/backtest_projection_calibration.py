"""backtest_projection_calibration.py - index-level calibration backtest of the dashboard HorizonModel band construction.
Model analogue at start date t (information available at t only):
  mu_t(H)   = rf_t(5y UST, ^FVX) + ERP_{t}   (arithmetic, annual)
  ERP_t     = Damodaran implied ERP (FCFE) at end of the previous calendar year  [variant A]
              or constant 4.5% [variant B]
  sigma_t   = mean(3y, 5y trailing weekly log-return vol, annualised) in the test currency (as generator)
  log W_H   ~ H*(ln(1+mu) - sigma^2/2) + sigma*sqrt(H)*S,  S = normalised sum of 12H monthly unit t(6) shocks
  FX: random walk (PLN return = USD return, sigma from PLN series), as in fxMode=random_walk.
Run: <dashboard venv>/bin/python backtest_projection_calibration.py  (needs network on first run; ~30 s)
Results are documented in PROJECTION_METHOD.md (section "Calibration backtest").
Realised: log total return of S&P 500 TR (USD) or S&P500TR*USDPLN (PLN) over H years."""
import numpy as np, pandas as pd, math, json, sys, os, urllib.request
rng = np.random.default_rng(1)
CACHE = os.environ.get('BT_CACHE', os.path.expanduser('~/.cache/fable_backtest'))
os.makedirs(CACHE, exist_ok=True)
def fetch():
    """Download inputs once into CACHE (yfinance + Damodaran histimpl.xls). Delete CACHE to refresh."""
    import yfinance as yf
    for t, f, start in [('^SP500TR', 'SP500TR.csv', '1985-01-01'), ('PLN=X', 'PLN_X.csv', '1985-01-01'), ('^FVX', 'FVX.csv', '1985-01-01'),
                        ('^GSPC', 'GSPC_long.csv', '1950-01-01'), ('^FVX', 'FVX_long.csv', '1950-01-01')]:
        p = os.path.join(CACHE, f)
        if os.path.exists(p): continue
        df = yf.download(t, start=start, auto_adjust=False, progress=False)
        c = (df['Adj Close'] if 'Adj Close' in df and t == '^SP500TR' else df['Close']).squeeze().dropna()
        c.to_csv(p)
    p = os.path.join(CACHE, 'histimpl.xls')
    if not os.path.exists(p):
        urllib.request.urlretrieve('https://pages.stern.nyu.edu/~adamodar/pc/datasets/histimpl.xls', p)
fetch()
os.chdir(CACHE)
def load(f):
    s = pd.read_csv(f, index_col=0, parse_dates=True).squeeze('columns'); s = pd.to_numeric(s, errors='coerce').dropna()
    return s[~s.index.duplicated()].sort_index()
spx = load('SP500TR.csv'); fx = load('PLN_X.csv'); fvx = load('FVX.csv') / 100
# clean FX spikes (yfinance PLN=X has a few bad prints)
r = np.log(fx).diff(); bad = (r.abs() > 0.06) & (r.shift(-1).abs() > 0.06)
fx = fx[~bad]
spx_pln = (spx * fx.reindex(spx.index).ffill()).dropna()
spx_pln = spx_pln[spx_pln.index >= fx.index[0]]
imp = pd.read_excel('histimpl.xls', header=None); hdr = list(imp.iloc[6, :19]); d = imp.iloc[7:74, :19]; d.columns = hdr
erp_by_year = {int(y): float(e) for y, e in zip(d['Year'], d['Implied ERP (FCFE)']) if pd.notna(y) and pd.notna(e)}
DF = 6
def sum_t_quantiles(n, qs=(0.1, 0.5, 0.9), N=400000):
    # normalised sum of n unit-variance t(DF) shocks
    z = rng.standard_normal((N, 1)); acc = np.zeros(N)
    for _ in range(n):
        chi = rng.chisquare(DF, N); acc += rng.standard_normal(N) / np.sqrt(chi / DF) * math.sqrt((DF - 2) / DF)
    acc /= math.sqrt(n)
    return {q: float(np.quantile(acc, q)) for q in qs}, acc
QCACHE = {}
def vol_at(series, t, years):
    w = series[(series.index > t - pd.DateOffset(years=years)) & (series.index <= t)].resample('W-FRI').last().dropna()
    lr = np.log(w).diff().dropna()
    return float(lr.std() * math.sqrt(52)) if len(lr) > 52 * years * 0.8 else np.nan
def run(series, label, H, erp_mode, vol_mult=1.0, first=None, last_end='2026-09-29'):
    last_end = pd.Timestamp(last_end)
    months = pd.date_range(series.index[0] + pd.DateOffset(years=5), last_end - pd.DateOffset(years=H), freq='ME')
    if first: months = months[months >= pd.Timestamp(first)]
    if H not in QCACHE: QCACHE[H] = sum_t_quantiles(12 * H)
    q, draws = QCACHE[H]
    rows = []
    for t in months:
        s0 = series[:t]
        if s0.empty: continue
        t0 = s0.index[-1]; p0 = s0.iloc[-1]
        e = series[:t0 + pd.DateOffset(years=H)]; p1 = e.iloc[-1]
        rf = float(fvx[:t0].iloc[-1])
        erp = erp_by_year.get(t0.year - 1) if erp_mode == 'damodaran' else 0.045
        v3, v5 = vol_at(series, t0, 3), vol_at(series, t0, 5)
        sig = np.nanmean([v3, v5]) * vol_mult
        mu = rf + erp
        g = math.log(1 + mu) - sig ** 2 / 2
        realised = math.log(p1 / p0)
        med = g * H; sd = sig * math.sqrt(H)
        zr = (realised - med) / sd
        pit = float((draws < zr).mean())
        rows.append(dict(start=t0.date().isoformat(), mu=mu, sig=sig, p10=med + q[0.1] * sd, p50=med, p90=med + q[0.9] * sd,
                         realised=realised, z=zr, pit=pit, below=realised < med + q[0.1] * sd, above=realised > med + q[0.9] * sd))
    df = pd.DataFrame(rows)
    return df
def summarise(df, H, label):
    n = len(df); below = df.below.mean(); above = df.above.mean(); cov = 1 - below - above
    # non-overlapping subsample(s): every 12H months, all offsets
    step = 12 * H
    offs = [df.iloc[o::step] for o in range(min(step, n))]
    cov_no = [1 - s.below.mean() - s.above.mean() for s in offs if len(s)]
    # block bootstrap CI for coverage (block = 12H months)
    b = []; arr = (~df.below & ~df.above).values.astype(float)
    nb = max(1, n // step)
    for _ in range(4000):
        idx = np.concatenate([np.arange(s, min(s + step, n)) for s in rng.integers(0, max(1, n - step), nb)])
        b.append(arr[idx].mean())
    lo, hi = np.percentile(b, [5, 95])
    return dict(series=label, H=H, n_starts=n, first=df.start.iloc[0], last=df.start.iloc[-1], indep_windows=round(n / step, 1),
                coverage_p10_p90=round(cov, 3), below_p10=round(below, 3), above_p90=round(above, 3),
                coverage_block_boot_90ci=[round(lo, 3), round(hi, 3)], coverage_nonoverlap_range=[round(min(cov_no), 3), round(max(cov_no), 3)],
                z_mean=round(df.z.mean(), 3), z_sd=round(df.z.std(), 3), mean_sigma=round(df.sig.mean(), 3), mean_mu=round(df.mu.mean(), 4))
if __name__ == '__main__':
    res = []; frames = {}
    for label, ser in [('SP500TR_USD', spx), ('SP500TR_PLN', spx_pln)]:
        for H in (1, 5):
            for em in ('damodaran', 'const4.5'):
                df = run(ser, label, H, em); frames[(label, H, em)] = df
                s = summarise(df, H, label); s['erp'] = em; res.append(s)
    pd.set_option('display.width', 250)
    print(pd.DataFrame(res).to_string())
    # the owner's example dates, 5y, PLN and USD
    for label in ('SP500TR_USD', 'SP500TR_PLN'):
        df = frames[(label, 5, 'damodaran')]
        for d0 in ('2016-09', '2019-09', '2021-09'):
            r = df[df.start.str.startswith(d0)]
            if len(r):
                r = r.iloc[-1]
                ex = lambda x: f"{math.exp(x):.2f}x"
                print(label, r.start, f"mu {r.mu*100:.1f}% sig {r.sig*100:.1f}% band p10 {ex(r.p10)} p50 {ex(r.p50)} p90 {ex(r.p90)} realised {ex(r.realised)} PIT {r.pit:.2f}")

# ---------- Long US history (1960-): S&P 500 price + Damodaran year-end dividend yield (approx. total return) ----------
def long_tr():
    px = load('GSPC_long.csv'); px = px[px.index >= '1960-01-01']
    dy = {int(y): float(v) for y, v in zip(d['Year'], d['Dividend Yield']) if pd.notna(y) and pd.notna(v)}
    idx = px.index
    # interpolate yield between year-ends (realised series only; forecasts never use it)
    ye = pd.Series({pd.Timestamp(f'{y}-12-31'): v for y, v in dy.items()}).sort_index()
    dyd = ye.reindex(ye.index.union(idx)).interpolate('time').reindex(idx).ffill().bfill()
    lr = np.log(px).diff().fillna(0) + dyd / 252
    return np.exp(lr.cumsum()) * 100
def run_examples(series, label, dates, H=5):
    q, draws = QCACHE[H]
    for d0 in dates:
        t0 = series[:d0].index[-1]; p0 = series[:t0].iloc[-1]; p1 = series[:t0 + pd.DateOffset(years=H)].iloc[-1]
        end = series[:t0 + pd.DateOffset(years=H)].index[-1]
        rf = float(fvx[:t0].iloc[-1]); erp = erp_by_year.get(t0.year - 1); mu = rf + erp
        sig = np.nanmean([vol_at(series, t0, 3), vol_at(series, t0, 5)]); med = (math.log(1 + mu) - sig ** 2 / 2) * H; sd = sig * math.sqrt(H)
        real = math.log(p1 / p0); pit = float((draws < (real - med) / sd).mean())
        print(f"  {label} {t0.date()}->{end.date()}: mu {mu*100:.1f}% sig {sig*100:.1f}% | p10 {math.exp(med+q[0.1]*sd):.2f}x p50 {math.exp(med):.2f}x p90 {math.exp(med+q[0.9]*sd):.2f}x | realised {math.exp(real):.2f}x (PIT {pit:.2f})")
if __name__ == '__main__':
    fvx_short = fvx
    fvx = load('FVX_long.csv') / 100
    lt = long_tr()
    res2 = []
    for H in (1, 5, 10):
        for vm in (1.0,):
            df = run(lt, 'SPX_TR_long', H, 'damodaran', vm, first='1967-01-01'); frames[('SPX_TR_long', H, 'damodaran')] = df
            s = summarise(df, H, 'SPX_TR_long_USD'); s['erp'] = 'damodaran'; res2.append(s)
    print(pd.DataFrame(res2).to_string())
    # calibration by decade (5y)
    df5 = frames[('SPX_TR_long', 5, 'damodaran')]; df5['dec'] = df5.start.str[:3] + '0s'
    print(df5.groupby('dec').agg(n=('z', 'size'), cov=('below', lambda s: 1 - s.mean() - df5.loc[s.index, 'above'].mean()), below=('below', 'mean'), above=('above', 'mean'), z_mean=('z', 'mean'), z_sd=('z', 'std')).round(3).to_string())
    # PIT histogram (deciles) for 5y long
    print('PIT deciles 5y long:', np.histogram(df5.pit, bins=10, range=(0, 1))[0].tolist())
    print('Examples (5y):')
    fvx = fvx_short
    run_examples(spx, 'SP500TR_USD', ['2016-09-30', '2019-09-30', '2021-09-29'])
    run_examples(spx_pln, 'SP500TR_PLN', ['2016-09-30', '2019-09-30', '2021-09-29'])
    json.dump(res + res2, open(os.path.join(CACHE, 'backtest_summary.json'), 'w'), indent=1, default=str)
    print('summary ->', os.path.join(CACHE, 'backtest_summary.json'))
