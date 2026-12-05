        // ===== LOAN DATA (DEFAULT TRANSACTIONS) =====
        const LOAN_DATA_DEF = [
            { owner: 'Person A', date: '2022-02-24', amount: 1000, type: 'deposit' },
            { owner: 'Person A', date: '2023-01-23', amount: 1400, type: 'deposit' },
            { owner: 'Person A', date: '2023-01-25', amount: 1400, type: 'deposit' },
            { owner: 'Person A', date: '2023-09-26', amount: 175, type: 'deposit' },
            { owner: 'Person A', date: '2023-10-31', amount: 1000, type: 'deposit' },
            { owner: 'Person A', date: '2023-12-30', amount: 3500, type: 'deposit' },
            { owner: 'Person A', date: '2023-12-30', amount: 1000, type: 'deposit' },
            { owner: 'Person A', date: '2023-12-30', amount: 1000, type: 'deposit' },
            { owner: 'Person A', date: '2024-02-07', amount: 3000, type: 'deposit' },
            { owner: 'Person A', date: '2024-03-03', amount: 4575, type: 'withdrawal' },
            { owner: 'Person A', date: '2024-05-12', amount: 6000, type: 'deposit' },
            { owner: 'Person A', date: '2024-07-30', amount: 3000, type: 'deposit' },
            { owner: 'Person A', date: '2025-04-24', amount: 2500, type: 'deposit' },
            { owner: 'Person A', date: '2025-04-25', amount: 2500, type: 'deposit' },
            { owner: 'Person A', date: '2025-05-23', amount: 3087.26, type: 'deposit' },
            { owner: 'Person A', date: '2025-05-23', amount: 1000, type: 'deposit' },
            { owner: 'Person A', date: '2025-05-23', amount: 1000, type: 'deposit' },
            { owner: 'Person A', date: '2025-05-23', amount: 4912.74, type: 'deposit' },
            { owner: 'Person A', date: '2025-05-30', amount: 1000, type: 'deposit' },
            { owner: 'Person A', date: '2025-05-30', amount: 1000, type: 'deposit' },
            { owner: 'Person A', date: '2025-07-03', amount: 1000, type: 'deposit' },
            { owner: 'Person A', date: '2025-07-03', amount: 1000, type: 'deposit' },
            { owner: 'Person A', date: '2025-07-03', amount: 1000, type: 'deposit' },
            { owner: 'Person A', date: '2025-11-06', amount: 1000, type: 'deposit', isDividend: true },
            { owner: 'Person A', date: '2026-01-23', amount: 2000, type: 'deposit' },
            { owner: 'Person A', date: '2026-02-13', amount: 5928.23, type: 'deposit' },

            { owner: 'Person B', date: '2023-03-03', amount: 5000, type: 'deposit' },
            { owner: 'Person B', date: '2023-03-03', amount: 14400, type: 'deposit' },
            { owner: 'Person B', date: '2023-05-25', amount: 1450, type: 'deposit' },
            { owner: 'Person B', date: '2023-06-22', amount: 1200, type: 'deposit' },
            { owner: 'Person B', date: '2023-08-27', amount: 1000, type: 'deposit' },
            { owner: 'Person B', date: '2023-09-24', amount: 2236, type: 'deposit' }
        ];

        const LOAN_ANNUAL_RATE_DEFAULT = 0.07;
        let loanDb = [];
        let netWorthChart = null;
        let allocationChart = null;
        let attributionChart = null;
        let currentTotalStocksPLN = 0; // Single source of truth for equity value in PLN
        let xtbCalibOffset = parseFloat(localStorage.getItem('xtb_calib_offset')) || 0;
        let trCalibOffset = parseFloat(localStorage.getItem('tr_calib_offset')) || 0;
        let xtbBrokerEquityPLN = parseFloat(localStorage.getItem('xtb_broker_equity_pln'));
        if (!Number.isFinite(xtbBrokerEquityPLN) || xtbBrokerEquityPLN <= 0 || xtbBrokerEquityPLN > 5000000) {
            xtbBrokerEquityPLN = null;
            localStorage.removeItem('xtb_broker_equity_pln');
            localStorage.removeItem('xtb_broker_equity_source');
            localStorage.removeItem('xtb_broker_equity_at');
        }
        let xtbBrokerEquitySource = localStorage.getItem('xtb_broker_equity_source') || '';
        let xtbBrokerEquityAt = localStorage.getItem('xtb_broker_equity_at') || '';
        // Pozycje brokera per ticker (z Tampermonkey positions[]): nadpisuja
        // metryki wiersza wartosciami brokera. Wzorzec jak xtbBrokerEquityPLN.
        // 2026-10-22: capture z xStation jest jedynym zrodlem cen i wartosci -
        // TTL 2 h usuniety, bo po nim dashboard wracal po cichu do Yahoo.
        // Wiek danych pokazuje badge (checkXtbLiveStatus) i pole _at.
        let xtbBrokerPositionsAt = localStorage.getItem('xtb_broker_positions_at') || '';
        let xtbBrokerPositions = [];
        try {
            const cached = JSON.parse(localStorage.getItem('xtb_broker_positions') || '[]');
            if (Array.isArray(cached)) xtbBrokerPositions = cached;
        } catch (e) { xtbBrokerPositions = []; }
        let xtbBrokerLoginCcy = {};
        try {
            const cachedCcy = JSON.parse(localStorage.getItem('xtb_broker_login_ccy') || '{}');
            if (cachedCcy && typeof cachedCcy === 'object') xtbBrokerLoginCcy = cachedCcy;
        } catch (e) { xtbBrokerLoginCcy = {}; }
        function brokerPositionsFresh() {
            return !!(xtbBrokerPositionsAt && xtbBrokerPositions.length > 0);
        }
        function setBrokerPositions(list, at, subs) {
            if (!Array.isArray(list)) return;
            xtbBrokerPositions = list.filter(p => p && (p.symbol || p.name));
            xtbBrokerPositionsAt = at || new Date().toISOString();
            xtbBrokerLoginCcy = {};
            if (Array.isArray(subs)) {
                for (const s of subs) {
                    if (s && s.login && s.currency) xtbBrokerLoginCcy[String(s.login)] = String(s.currency).toUpperCase();
                }
            }
            try {
                localStorage.setItem('xtb_broker_positions', JSON.stringify(xtbBrokerPositions));
                localStorage.setItem('xtb_broker_positions_at', xtbBrokerPositionsAt);
                localStorage.setItem('xtb_broker_login_ccy', JSON.stringify(xtbBrokerLoginCcy));
            } catch (e) {}
        }
        // Dopasowanie pozycji brokera do holdingu: ticker + konto (login->waluta
        // przez subaccounts lub tag IKE). Zwraca sume po pasujacych wpisach.
        function getBrokerFor(ticker, subaccount, loginCcy) {
            if (!brokerPositionsFresh() || !ticker) return null;
            const t = String(ticker).toUpperCase();
            const sub = String(subaccount || '').toUpperCase();
            let pool = xtbBrokerPositions.filter(p => String(p.symbol || '').toUpperCase() === t);
            if (pool.length === 0) {
                pool = xtbBrokerPositions.filter(p => String(p.xtb_symbol || '').split('.')[0].toUpperCase() === t);
            }
            if (pool.length === 0) return null;
            const ccyOf = (p) => {
                const direct = String(p.currency || '').toUpperCase();
                if (direct) return direct;
                if (loginCcy && p.subaccount && loginCcy[p.subaccount]) return loginCcy[p.subaccount];
                return '';
            };
            let exact = pool.filter(p => {
                const c = ccyOf(p);
                if (sub === 'IKE') return String(p.subaccount || '').toUpperCase() === 'IKE' || String(p.account || '').toUpperCase() === 'IKE';
                return c && c === sub;
            });
            const use = exact.length ? exact : pool;
            const num = (v) => (Number.isFinite(v) ? v : 0);
            const out = {
                value: 0, profit: 0, volume: 0, price: null, currency: '', account: '', count: use.length, approx: !exact.length
            };
            for (const p of use) {
                out.value += num(p.market_value);
                out.profit += num(p.net_profit);
                out.volume += num(p.volume);
                if (out.price === null && Number.isFinite(p.current_price) && p.current_price > 0) out.price = p.current_price;
                out.currency = out.currency || ccyOf(p);
                out.account = out.account || String(p.account || p.subaccount || '');
            }
            out.value = Math.round(out.value * 100) / 100;
            out.profit = Math.round(out.profit * 100) / 100;
            // 2026-10-22: konta IKE nie podaja current_price - cena z wartosci capture
            if (out.price === null && out.volume > 0 && out.value > 0) {
                out.price = out.value / out.volume;
            }
            applyCostBasisOverride(out, sub, t);
            return out;
        }

        // 2026-10-28: trwale korekty kosztu (spin-off SPGI->MBGL 2026-07-01, Form 8937:
        // 95.16% / 4.84% kosztu SPGI sprzed podzialu). Zrodlo: cost_basis_overrides.json
        // (to samo czyta build_cost_basis_pln.py). Stosowane tylko gdy XTB pokazuje
        // jeszcze koszt sprzed spin-offu (rodzic ~pre_spin_cost_pln, dziecko ~0).
        let costBasisOverrides = [];
        try {
            const cachedOvr = JSON.parse(localStorage.getItem('cost_basis_overrides') || '[]');
            if (Array.isArray(cachedOvr)) costBasisOverrides = cachedOvr;
        } catch (e) { costBasisOverrides = []; }
        let costBasisOverridesPromise = null;
        function loadCostBasisOverrides() {
            if (!costBasisOverridesPromise) {
                costBasisOverridesPromise = fetch('cost_basis_overrides.json?t=' + Date.now(), { cache: 'no-store' })
                    .then(r => (r.ok ? r.json() : null))
                    .then(j => {
                        if (j && Array.isArray(j.spinoffs)) {
                            costBasisOverrides = j.spinoffs;
                            try { localStorage.setItem('cost_basis_overrides', JSON.stringify(costBasisOverrides)); } catch (e) {}
                        }
                        return costBasisOverrides;
                    })
                    .catch(() => costBasisOverrides);
            }
            return costBasisOverridesPromise;
        }
        try { loadCostBasisOverrides(); } catch (e) {}
        function applyCostBasisOverride(out, sub, t) {
            if (!out || out.approx || !(out.value > 0)) return out;
            const key = String(sub || '').toUpperCase() + ':' + String(t || '').toUpperCase();
            for (const r of costBasisOverrides) {
                if (!r || (r.parent !== key && r.child !== key)) continue;
                const base = Number(r.pre_spin_cost_pln);
                const tol = Number.isFinite(Number(r.tolerance_pln)) ? Number(r.tolerance_pln) : 1;
                const isParent = r.parent === key;
                const shares = Number(r.shares) * (isParent ? 1 : (Number(r.ratio) || 1));
                if (!(base > 0) || Math.abs(out.volume - shares) > 1e-4) continue;
                const brokerCost = out.value - out.profit;
                if (isParent ? Math.abs(brokerCost - base) > tol : brokerCost > 1) continue;
                const cost = Math.round(base * Number(isParent ? r.parent_pct : r.child_pct) * 100) / 100;
                if (!(cost > 0)) continue;
                out.cost_override = cost;
                out.cost_override_id = r.id || '';
                out.profit = Math.round((out.value - cost) * 100) / 100;
                break;
            }
            return out;
        }

        function getLoanRate() {
            const input = document.getElementById('in-loan-rate');
            return input ? (parseFloat(input.value) / 100) : LOAN_ANNUAL_RATE_DEFAULT;
        }

        function getLoanRatePct() {
            return getLoanRate() * 100;
        }

        const SNAPSHOT_DEFAULT_STOCK_YIELD_PCT = 8.3;
        // Cash growth assumption for projections: 0% (the owner, 2026-09-30; was 3.75%). Keep in sync with PortfolioSimulation.CASH_YIELD.
        const LIVE_CASH_YIELD_PCT = 0;
        const BELKA_RATE = 0.19;
        // Fallback only when live XTB BID is missing. xStation equity uses BID, not ASK.
        const XTB_FX_SPREAD = 0.005;

        const DU = () => (typeof DashboardUtils !== 'undefined' ? DashboardUtils : null);
        function isHttpMode() { return window.location.protocol.startsWith('http'); }
        function esc(value) {
            const du = DU();
            return du ? du.escapeHtml(value) : String(value);
        }
        async function fetchJson(url, options, timeoutMs) {
            const isExternal = /^https?:\/\//i.test(url);
            if (!isHttpMode() && isExternal) {
                throw new Error('Offline mode - pomijam ' + url);
            }
            const du = DU();
            if (du) return du.fetchJson(url, options, isHttpMode() ? timeoutMs : 3000);
            const res = await fetch(url, options);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.json();
        }

        let _priceFetchGen = 0;
        let holdingsDirty = false;
        let _bgTimers = [];
        let _simTimer = null;
        let _heavyCalcScheduled = false;
        let _heavyCalcDirty = false;
        let _calcInputsKey = '';
        let _chartsLazyObserver = null;

        function isSectionNearViewport(id, marginPx) {
            const el = document.getElementById(id);
            if (!el) return false;
            const m = marginPx == null ? 120 : marginPx;
            const r = el.getBoundingClientRect();
            const vh = window.innerHeight || document.documentElement.clientHeight || 0;
            return r.bottom > -m && r.top < vh + m;
        }

        function scheduleHeavyCalc() {
            if (_heavyCalcScheduled) {
                _heavyCalcDirty = true;
                return;
            }
            _heavyCalcScheduled = true;
            const run = () => {
                _heavyCalcDirty = false;
                try {
                    _calc({ heavy: true });
                } finally {
                    _heavyCalcScheduled = false;
                    if (_heavyCalcDirty) scheduleHeavyCalc();
                }
            };
            if (typeof requestIdleCallback === 'function') {
                requestIdleCallback(run, { timeout: 4000 });
            } else {
                clearTimeout(_simTimer);
                _simTimer = setTimeout(run, 100);
            }
        }

        function ensureXlsxLoaded() {
            if (typeof XLSX !== 'undefined') return Promise.resolve();
            if (window._xlsxLoadPromise) return window._xlsxLoadPromise;
            window._xlsxLoadPromise = new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
                s.async = true;
                s.onload = () => resolve();
                s.onerror = () => reject(new Error('Failed to load XLSX library'));
                document.head.appendChild(s);
            });
            return window._xlsxLoadPromise;
        }

        function isHoldingTaxable(h) {
            return String(h?.subaccount || '').toUpperCase() !== 'IKE';
        }

        /** Live P/L from holdings (positions only, excludes broker free cash). */
        function computeLiveStocksProfit(d) {
            const fx = {
                usdpln: d?.usdpln || 1,
                eurpln: d?.eurpln || 1,
                usdpln_net: d?.usdpln_net || d?.usdpln || 1,
                eurpln_net: d?.eurpln_net || d?.eurpln || 1
            };
            let profit = 0;
            let cost = 0;
            let value = 0;
            (holdingsDb || []).forEach(h => {
                if (!h?.ticker) return;
                const v = valueHoldingPln(h, fx);
                if (!v.ok) return;
                value += v.plnValueNetFx;
                cost += v.costBasisPln;
                profit += v.profitPln;
            });
            return { profit, cost, value };
        }

        /** Lifetime realized + dividends from XTB/TR statements (/api/pl). Null until the P/L card loads. */
        function getStatementPlBreakdown() {
            const payload = (typeof getLastPlPayload === 'function') ? getLastPlPayload() : null;
            if (!payload) return null;
            const unrealized = Number(payload.unrealized && payload.unrealized.total);
            const realized = Number(payload.realized && payload.realized.total);
            const dividends = Number(payload.dividends && payload.dividends.total);
            const reported = Number(payload.total_return && payload.total_return.pln);
            if (![unrealized, realized, dividends].every(Number.isFinite)) return null;
            // XIRR_2026-10-12: koszt w PLN po kursie XTB, oplata 0,5% przed Belka, zrealizowane = reszta wg MM.
            const u = payload.unrealized || {};
            const resid = payload.xtb_residual || null;
            const trRealized = Number((payload.realized && payload.realized.by_subaccount || {})['TRADE REPUBLIC']) || 0;
            const openNet = Number(u.net);
            const openBelka = Number(u.belka_pln);
            const openFee = Number(u.fee_pln);
            const residRealized = resid ? Number(resid.realized) : NaN;
            return {
                unrealized,
                realized,
                dividends,
                openNet: Number.isFinite(openNet) ? openNet : null,
                openBelka: Number.isFinite(openBelka) ? openBelka : null,
                openFee: Number.isFinite(openFee) ? openFee : null,
                residualRealized: Number.isFinite(residRealized) ? residRealized + trRealized : null,
                residual: resid,
                total: Number.isFinite(reported) ? reported : (unrealized + realized + dividends)
            };
        }

        function computeLiveTaxableStocksProfit(d) {
            const fx = {
                usdpln: d?.usdpln || 1,
                eurpln: d?.eurpln || 1,
                usdpln_net: d?.usdpln_net || d?.usdpln || 1,
                eurpln_net: d?.eurpln_net || d?.eurpln || 1
            };
            return (holdingsDb || []).reduce((sum, h) => {
                if (!isHoldingTaxable(h) || !h?.ticker) return sum;
                const v = valueHoldingPln(h, fx);
                return v.ok ? sum + v.profitPln : sum;
            }, 0);
        }

        /** CAPM expected return for stock positions only (XTB + TR). */
        function getSnapshotStocksExpectedYield(s) {
            if (typeof PortfolioSimulation !== 'undefined' && PortfolioSimulation.computeCapmYieldPct) {
                if (s?.stocks?.length) {
                    return PortfolioSimulation.computeCapmYieldPct(s.stocks, 1.35);
                }
                const pseudo = getSnapshotStocksValue(s) > 0
                    ? [{ ticker: 'SPY', pln_value: getSnapshotStocksValue(s) }]
                    : [];
                return PortfolioSimulation.computeCapmYieldPct(pseudo, 1.35);
            }
            return SNAPSHOT_DEFAULT_STOCK_YIELD_PCT;
        }

        function getStockExpectedReturnInput() {
            const el = document.getElementById('hero-loan-sim-stock-r');
            if (!el) return null;
            const parsed = parseFloat(String(el.value).replace(',', '.'));
            return Number.isFinite(parsed) ? parsed : null;
        }

        /** Blended portfolio yield - charts / legacy only; snapshots use stocks-only rate. */
        function getSnapshotBlendedExpectedYield(s, defaultLoanRate = 7.0) {
            const snapEquityExpectedReturn = getSnapshotStocksExpectedYield(s);
            const cashVal = (s.cash || 0) + ((s.cash_usd || 0) * (s.usdpln || 4.0)) + ((s.cash_eur || 0) * (s.eurpln || 4.3));
            const loanVal = s.loan || 0;
            const stocksVal = getSnapshotStocksValue(s) || ((s.xtb || 0) + (s.tr || 0));
            const totalVal = s.total || (cashVal + loanVal + stocksVal);
            if (totalVal <= 0) return SNAPSHOT_DEFAULT_STOCK_YIELD_PCT;
            const cashYield = LIVE_CASH_YIELD_PCT;
            return ((cashVal * cashYield) + (loanVal * defaultLoanRate) + (stocksVal * snapEquityExpectedReturn)) / totalVal;
        }

        function getSnapshotExpectedYield(s, defaultLoanRate = 7.0) {
            return getSnapshotStocksExpectedYield(s);
        }

        function getEvalDate() {
            const val = document.getElementById('sim-start-date')?.value || document.getElementById('eval-date')?.value;
            return val ? new Date(val + 'T12:00:00') : new Date();
        }

        function setEvalToday() {
            setSimStartToday();
        }

        function onSimStartDateChange(val) {
            if (!val) val = todayStr();
            const startInput = document.getElementById('sim-start-date');
            const evalInput = document.getElementById('eval-date');
            if (startInput && startInput.value !== val) startInput.value = val;
            if (evalInput && evalInput.value !== val) evalInput.value = val;
            window._heroSimCacheKey = null;
            if (typeof updateLoan === 'function') updateLoan({ light: true });
            calc();
        }

        function setSimStartToday() {
            const t = todayStr();
            const startInput = document.getElementById('sim-start-date');
            const evalInput = document.getElementById('eval-date');
            if (startInput) startInput.value = t;
            if (evalInput) evalInput.value = t;
            window._heroSimCacheKey = null;
            if (typeof updateLoan === 'function') updateLoan();
            calc();
        }

        function onSimSplitChange(val) {
            let p = parseFloat(val);
            if (isNaN(p)) p = 50;
            p = Math.max(0, Math.min(100, Math.round(p)));
            const bondInput = document.getElementById('sim-split-bond');
            const stockLabel = document.getElementById('sim-split-stock-label');
            if (bondInput && document.activeElement !== bondInput) bondInput.value = p;
            if (stockLabel) stockLabel.textContent = `${(100 - p)}% Akcje`;
            localStorage.setItem('sim_split_bond', String(p));
            window._heroSimCacheKey = null;
            calc();
        }

        function setSimSplitPreset(p) {
            const bondInput = document.getElementById('sim-split-bond');
            if (bondInput) bondInput.value = p;
            onSimSplitChange(p);
        }

        function onSimCustomBaseInput(val) {
            window._heroSimCacheKey = null;
            calc();
        }

        function resetSimBaseAmount() {
            const input = document.getElementById('sim-custom-base-val');
            if (input) input.value = '';
            window._heroSimCacheKey = null;
            calc();
        }

        window.onSimStartDateChange = onSimStartDateChange;
        window.setSimStartToday = setSimStartToday;
        window.onSimSplitChange = onSimSplitChange;
        window.setSimSplitPreset = setSimSplitPreset;
        window.onSimCustomBaseInput = onSimCustomBaseInput;
        window.resetSimBaseAmount = resetSimBaseAmount;

        function getWarsawDateParts(d = new Date()) {
            const dateObj = (d instanceof Date && !isNaN(d.getTime())) ? d : new Date(d);
            const formatter = new Intl.DateTimeFormat('en-US', {
                timeZone: 'Europe/Warsaw',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hourCycle: 'h23',
                timeZoneName: 'shortOffset'
            });
            return Object.fromEntries(formatter.formatToParts(dateObj).map(p => [p.type, p.value]));
        }

        function getWarsawBackupStamp(d = new Date()) {
            try {
                const p = getWarsawDateParts(d);
                return `${p.year}-${p.month}-${p.day}T${p.hour}-${p.minute}-${p.second}`;
            } catch (e) {
                const dateObj = (d instanceof Date && !isNaN(d.getTime())) ? d : new Date(d);
                const pad = n => String(n).padStart(2, '0');
                return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())}T${pad(dateObj.getHours())}-${pad(dateObj.getMinutes())}-${pad(dateObj.getSeconds())}`;
            }
        }

        function getWarsawIso(d = new Date()) {
            try {
                const p = getWarsawDateParts(d);
                let tz = '+02:00';
                if (p.timeZoneName) {
                    const m = p.timeZoneName.match(/GMT([+-]\d+)(?::(\d+))?/);
                    if (m) {
                        const sign = m[1][0];
                        const hours = Math.abs(parseInt(m[1], 10)).toString().padStart(2, '0');
                        const mins = (m[2] || '00').padStart(2, '0');
                        tz = `${sign}${hours}:${mins}`;
                    }
                }
                return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${tz}`;
            } catch (e) {
                const dateObj = (d instanceof Date && !isNaN(d.getTime())) ? d : new Date(d);
                return dateObj.toISOString();
            }
        }

        function todayStr() {
            try {
                const p = getWarsawDateParts();
                return `${p.year}-${p.month}-${p.day}`;
            } catch (e) {
                const d = new Date();
                return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
            }
        }

        // ===== PER-PERSON INDEPENDENT COMPOUNDING =====
        function calculateStrategy(owner, endStr) {
            let end = new Date(endStr + 'T12:00:00');
            let ops = loanDb.filter(x => x.owner === owner).sort((a, b) => new Date(a.date) - new Date(b.date));
            const rate = getLoanRate();

            let totalVal = 0;
            let totalPrinc = 0;
            let rows = [];

            for (let op of ops) {
                let d = new Date(op.date); d.setHours(12, 0, 0, 0);
                let isFuture = d > end;

                let val = 0;
                let days = 0;
                let orig = parseFloat(op.amount);

                if (!isFuture) {
                    days = typeof PortfolioSimulation !== 'undefined' && PortfolioSimulation.calendarDaysBetween
                        ? PortfolioSimulation.calendarDaysBetween(d, end)
                        : (end - d) / (1000 * 3600 * 24);
                    val = typeof PortfolioSimulation !== 'undefined' && PortfolioSimulation.projectLumpSum
                        ? PortfolioSimulation.projectLumpSum(orig, d, end, rate)
                        : orig * Math.pow(1 + rate, days / 365);

                    if (op.type === 'deposit') {
                        totalVal += val;
                        if (!op.isDividend) totalPrinc += orig;
                    } else {
                        totalVal -= val;
                        totalPrinc -= orig;
                    }
                }

                rows.push({
                    date: op.date, type: op.type, amount: orig,
                    currentValue: val, days: days, isFuture: isFuture,
                    isDiv: op.isDividend, id: loanDb.indexOf(op)
                });
            }

            return { rows, totalVal, totalPrinc };
        }

        function renderLoanTable(tableId, data) {
            let tb = document.querySelector(`#${tableId} tbody`);
            tb.innerHTML = '';

            data.forEach(r => {
                let tr = document.createElement('tr');

                let typeTxt = '';
                let valTxt = '';
                let amtTxt = fmt(r.amount) + ' PLN';
                let timeTxt = '-';

                if (r.isFuture) {
                    tr.style.opacity = '0.5';
                    typeTxt = '(Przyszlosc)';
                    valTxt = '0.00 PLN';
                } else {
                    timeTxt = r.days.toFixed(0) + ' dni';

                    if (r.type === 'deposit') {
                        const profit = r.currentValue - r.amount;
                        const profitPct = (profit / r.amount * 100).toFixed(2);
                        typeTxt = r.isDiv
                            ? '<span class="div-badge"><i class="ph ph-calendar-star"></i> Dywidenda</span>'
                            : '<span class="amt-pos"><i class="ph ph-arrow-circle-down"></i> Wpłata</span>';
                        valTxt = `<span>${amtTxt}</span> <i class="ph ph-arrow-right" style="font-size:0.7rem;opacity:0.5;"></i> <span class="val-grow" title="Profit: +${fmt(profit)} PLN (+${profitPct}%)">${fmt(r.currentValue)} PLN</span>`;
                    } else {
                        const lostInterest = r.currentValue - r.amount;
                        const lostPct = (lostInterest / r.amount * 100).toFixed(2);
                        typeTxt = '<span class="amt-neg"><i class="ph ph-arrow-circle-up"></i> Wypłata</span>';
                        valTxt = `<span>-${amtTxt}</span> <i class="ph ph-arrow-right" style="font-size:0.7rem;opacity:0.5;"></i> <span class="val-loss" title="Lost Interest: -${fmt(lostInterest)} PLN (-${lostPct}%)">-${fmt(r.currentValue)} PLN</span>`;
                        amtTxt = `-${amtTxt}`;
                    }
                }

                let act = `<button class="btn-del" onclick="delLoanTx(${r.id})" title="Usuń"><i class="ph ph-trash"></i></button>`;
                tr.innerHTML = `<td>${r.date}</td><td>${typeTxt}</td><td>${amtTxt}</td><td>${timeTxt}</td><td>${valTxt}</td><td>${act}</td>`;
                tb.appendChild(tr);
            });
        }

        // ===== LOAN MODAL & DATA MANAGEMENT =====
        function openLoanModal() {
            document.getElementById('loanModal').style.display = 'block';
            document.getElementById('mDate').value = todayStr();
            document.getElementById('mAmount').value = '';
            document.getElementById('mDiv').checked = false;
        }

        function closeLoanModal() {
            document.getElementById('loanModal').style.display = 'none';
        }

        function addLoanTx() {
            let o = document.getElementById('mOwner').value;
            let t = document.getElementById('mType').value;
            let d = document.getElementById('mDate').value;
            let a = parseFloat(document.getElementById('mAmount').value);
            let div = document.getElementById('mDiv').checked;
            if (!d || !a) return;
            loanDb.push({ owner: o, type: t, date: d, amount: a, isDividend: (t === 'deposit' && div) });
            loanDb = sanitizeLoanDb(loanDb);
            SS('loanDb_v2', loanDb);
            persistAppStatePatchQuietly({ loanDb_v2: loanDb }, 'Loan state');
            closeLoanModal();
            updateLoan();
        }

        function delLoanTx(i) {
            if (confirm('Czy na pewno chcesz usunąć tę operację?')) {
                loanDb.splice(i, 1);
                loanDb = sanitizeLoanDb(loanDb);
                SS('loanDb_v2', loanDb);
                persistAppStatePatchQuietly({ loanDb_v2: loanDb }, 'Loan state');
                updateLoan();
            }
        }

        function resetLoanData() {
            if (confirm('Przywrocic domyslne dane pozyczki? Utracisz recznie dodane operacje.')) {
                loanDb = JSON.parse(JSON.stringify(LOAN_DATA_DEF));
                SS('loanDb_v2', loanDb);
                persistAppStatePatchQuietly({ loanDb_v2: loanDb }, 'Loan state');
                updateLoan();
            }
        }

        window.addEventListener('click', e => {
            const modal = document.getElementById('loanModal');
            if (e.target === modal) closeLoanModal();
        });

        const DEFAULTS = {
            // Used only when there is no saved "inputs" state yet.
            // After clicking "Zapisz dane", persisted inputs override these defaults.
            cash: 2876.84,
            cash_usd: 0,
            cash_eur: 0,
            free_usd: 22.68,
            free_eur: 0,
            free_pln: 0,
            free_ike: 20.51,
            free_tr: 0,
            xtb_card: 1.21,
            usdpln: 3.7339,
            eurpln: 4.3278,
            usd: 0,
            pln: 0,
            ike: 0,
            eur: 0,
            investment: 53570.4,
            tr: 0
        };

        // Bump when broker free-cash defaults change so localStorage cannot keep stale values after cache clear.
        const FREE_CASH_REV = '2026-08-19-usd22';

        function migrateStaleBrokerFreeCash(inputs) {
            const out = sanitizeInputs(inputs || DEFAULTS);
            return { inputs: out, changed: false };
        }

        /** Keep DOM free-cash fields in sync without clobbering user values. */
        function enforceBrokerFreeCashDom() {
            const current = sanitizeInputs(getInputs ? getInputs() : (LS('inputs', DEFAULTS)));
            return { inputs: current, changed: false };
        }

        const DV = () => (typeof DashboardValuation !== 'undefined' ? DashboardValuation : null);
        function canonicalizeTicker(ticker) {
            const dv = DV();
            return dv ? dv.canonicalizeTicker(ticker) : String(ticker || '').trim().toUpperCase();
        }
        function tickerLookupKeys(ticker) {
            const dv = DV();
            return dv ? dv.tickerLookupKeys(ticker) : [String(ticker || '').trim().toUpperCase()];
        }
        function instrumentQuoteCurrency(ticker) {
            const dv = DV();
            return dv ? dv.instrumentQuoteCurrency(ticker) : 'USD';
        }
        function coerceCostCurrency(ticker, currency, avgPrice, subaccount) {
            const dv = DV();
            return dv ? dv.coerceCostCurrency(ticker, currency, avgPrice, subaccount) : (String(currency || 'USD').toUpperCase());
        }
        function settlementCurrency(subaccount) {
            const dv = DV();
            if (dv && dv.settlementCurrency) return dv.settlementCurrency(subaccount);
            const s = String(subaccount || '').trim().toUpperCase();
            if (s === 'IKE' || s === 'TRADE REPUBLIC') return 'PLN';
            if (['USD', 'EUR', 'PLN'].includes(s)) return s;
            return 'PLN';
        }
        function fxRateToPln(currency, usdpln, eurpln) {
            const dv = DV();
            return dv ? dv.fxRateToPln(currency, usdpln, eurpln) : 1;
        }
        function looksLikePlnDisplayOfUsd(price, usdpln) {
            const dv = DV();
            return dv ? dv.looksLikePlnDisplayOfUsd(price, usdpln) : false;
        }
        function normalizeQuotePrice(ticker, price, storedCurrency, usdpln) {
            const dv = DV();
            return dv ? dv.normalizeQuotePrice(ticker, price, storedCurrency, usdpln) : { price: Number(price) || 0, currency: 'USD' };
        }
        function valueHoldingPln(h, fx, liveMap) {
            const dv = DV();
            const map = liveMap || (typeof livePrices !== 'undefined' ? livePrices : {});
            if (dv) return dv.valueHoldingPln(h, fx, map);
            return { ticker: '', shares: 0, price: 0, ok: false, plnValue: 0, nativeValue: 0, costBasis: 0, profit: 0, profitPln: 0 };
        }

        function getHoldingMarketPrice(h) {
            const fx = {
                usdpln: parseFloat(document.getElementById('in-usdpln')?.value) || 1,
                eurpln: parseFloat(document.getElementById('in-eurpln')?.value) || 1
            };
            const v = valueHoldingPln(h, fx);
            return v.ok ? v.price : null;
        }

        /** Write live instrument quotes onto holdings (always in quote currency, never raw PLN marks). */
        function syncHoldingCurrentPricesFromLive() {
            let changed = false;
            const usdpln = parseFloat(document.getElementById('in-usdpln')?.value) || 1;
            (holdingsDb || []).forEach(h => {
                const ticker = canonicalizeTicker(h?.ticker);
                const live = (DV() && DV().liveQuote(livePrices, ticker)) || livePrices[ticker];
                if (!ticker || !Number.isFinite(live) || live <= 0) return;
                const quoteCcy = instrumentQuoteCurrency(ticker);
                const nextCcy = coerceCostCurrency(ticker, h.currency, h.avg_price, h.subaccount);
                if (h.currency !== nextCcy) {
                    h.currency = nextCcy;
                    changed = true;
                }
                // livePrices are instrument quotes - store as-is in quote currency
                if (h.current_price !== live) {
                    h.current_price = live;
                    changed = true;
                }
                if (quoteCcy === 'USD' && looksLikePlnDisplayOfUsd(h.current_price, usdpln) && h.currency === 'USD') {
                    // belt-and-suspenders if a PLN mark slipped in
                    const fixed = h.current_price / usdpln;
                    if (Math.abs(fixed - live) / live < 0.15) {
                        h.current_price = live;
                        changed = true;
                    }
                }
            });
            if (changed) SS('holdings', holdingsDb);
            return changed;
        }

        window.valueHoldingPln = valueHoldingPln;
        window.instrumentQuoteCurrency = instrumentQuoteCurrency;
        window.coerceCostCurrency = coerceCostCurrency;
        window.fxRateToPln = fxRateToPln;
        window.canonicalizeTicker = canonicalizeTicker;

        function applyBrokerFreeCashInputs(s) {
            const src = sanitizeInputs(s || getInputs());
            const usdEl = document.getElementById('in-free-usd');
            const eurEl = document.getElementById('in-free-eur');
            const plnEl = document.getElementById('in-free-pln');
            const ikeEl = document.getElementById('in-free-ike');
            const trEl = document.getElementById('in-free-tr');
            if (usdEl) usdEl.value = src.free_usd || 0;
            if (eurEl) eurEl.value = src.free_eur || 0;
            if (plnEl) plnEl.value = src.free_pln || 0;
            if (ikeEl) ikeEl.value = src.free_ike || 0;
            if (trEl) trEl.value = src.free_tr || 0;
            const cardEl = document.getElementById('in-xtb-card');
            if (cardEl) cardEl.value = src.xtb_card || 0;
            return src;
        }

        // ===== HOLDINGS EDITOR =====
        let holdingsDb = [];
        let livePrices = {};
        let currentLoanProfit = 0;
        let currentMieszkanie = 615.34;
        let currentInternet = 19;
        let currentDieta = 475;
        let currentPrad = 115;
        let lastSyncTimestamp = null;
        const PERSISTED_STATE_KEYS = ['inputs', 'cashProfile', 'loanDb_v2', 'snapshots', 'scholarshipDb', 'budgetDefaults', 'budgetData_v2', 'taxOverrides'];
        let inputsPersistTimer = null;
        const SNAPSHOT_VIEW_MODES = ['recent7', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly'];
        const SNAPSHOT_PAYLOAD_MODES = SNAPSHOT_VIEW_MODES.concat(['full']);
        const SNAPSHOT_MODE_ALIASES = { '7': 'recent7', '7d': 'recent7', last7: 'recent7', recent: 'recent7', day: 'daily', week: 'weekly', month: 'monthly', quarter: 'quarterly', q: 'quarterly', year: 'yearly', y: 'yearly', yearly: 'yearly' };
        function normalizeSnapshotsMode(mode, fallback) {
            const raw = String(mode || '').trim().toLowerCase();
            const mapped = SNAPSHOT_MODE_ALIASES[raw] || raw;
            if (SNAPSHOT_PAYLOAD_MODES.includes(mapped)) return mapped;
            return fallback || 'recent7';
        }
        try {
            // Domyslnie zawsze startuj od 7 ostatnich snapshotow; localStorage ignorowane przy starcie
            window.snapshotsHistoryMode = 'recent7';
        } catch (e) {
            window.snapshotsHistoryMode = 'recent7';
        }
        window.snapshotsTotalCount = 0;

        function getDefaultHoldings() {
            return sanitizeHoldings([
                { ticker: 'GOOGL', shares: 4.9645, avg_price: 195.53, currency: 'USD', subaccount: 'PLN', tech: true },
                { ticker: 'GOOGL', shares: 10.1662, avg_price: 260.07, currency: 'USD', subaccount: 'USD', tech: true },
                { ticker: 'AXP', shares: 0.9479, avg_price: 335.41, currency: 'USD', subaccount: 'USD', tech: false },
                { ticker: 'CI', shares: 1.9115, avg_price: 282.49, currency: 'USD', subaccount: 'USD', tech: false },
                { ticker: 'GM', shares: 5.0687, avg_price: 85.00, currency: 'USD', subaccount: 'USD', tech: false },
                { ticker: 'NVDA', shares: 9.9495, avg_price: 181.53, currency: 'USD', subaccount: 'USD', tech: true },
                { ticker: 'PWR', shares: 1.9956, avg_price: 564.49, currency: 'USD', subaccount: 'USD', tech: false },
                { ticker: 'LLY', shares: 1.0346, avg_price: 911.04, currency: 'USD', subaccount: 'USD', tech: false },
                { ticker: 'PANW', shares: 3.5556, avg_price: 156.29, currency: 'USD', subaccount: 'USD', tech: true },
                { ticker: 'CME', shares: 4.0794, avg_price: 245.13, currency: 'USD', subaccount: 'USD', tech: false },
                { ticker: 'SNPS', shares: 1.5642, avg_price: 408.94, currency: 'USD', subaccount: 'USD', tech: true },
                { ticker: 'ANET', shares: 3.2306, avg_price: 147.16, currency: 'USD', subaccount: 'USD', tech: true },
                { ticker: 'SPGI', shares: 1.2797, avg_price: 409.9563, currency: 'USD', subaccount: 'IKE', tech: false },
                { ticker: 'MBGL', shares: 1.2797, avg_price: 0.01, currency: 'USD', subaccount: 'IKE', tech: false },
                { ticker: 'LLY', shares: 0.0157, avg_price: 995.4886, currency: 'USD', subaccount: 'TRADE REPUBLIC', tech: false },
                { ticker: 'ANET', shares: 0.479, avg_price: 124.06, currency: 'USD', subaccount: 'TRADE REPUBLIC', tech: true }
            ]);
        }

        function normalizeHolding(holding) {
            const ticker = canonicalizeTicker(holding?.ticker);
            const shares = parseFloat(holding?.shares);
            const avgPrice = parseFloat(holding?.avg_price);
            const rawCurrency = String(holding?.currency || 'USD').trim().toUpperCase() || 'USD';
            const subaccount = String(holding?.subaccount || rawCurrency).trim().toUpperCase() || rawCurrency;
            const currency = coerceCostCurrency(ticker, rawCurrency, avgPrice, subaccount);
            if (!ticker || !Number.isFinite(shares) || shares <= 0 || !Number.isFinite(avgPrice) || avgPrice < 0) return null;
            if (!['USD', 'EUR', 'PLN'].includes(currency)) return null;
            if (!['USD', 'EUR', 'PLN', 'IKE', 'TRADE REPUBLIC'].includes(subaccount)) return null;
            const out = {
                ticker,
                shares,
                avg_price: avgPrice,
                currency,
                // Explicit FX roles (aligned with holding_valuation.normalize_holding_record).
                quote_currency: instrumentQuoteCurrency(ticker),
                base_currency: settlementCurrency(subaccount),
                subaccount,
                tech: !!holding?.tech,
                quality: String(holding?.quality || '').trim().toUpperCase()
            };
            const seeded = parseFloat(holding?.current_price);
            if (Number.isFinite(seeded) && seeded > 0) {
                const usdpln = parseFloat(document.getElementById('in-usdpln')?.value) || 3.75;
                const norm = normalizeQuotePrice(ticker, seeded, rawCurrency, usdpln);
                out.current_price = norm.price;
            }
            return out;
        }

        function sanitizeHoldings(holdings) {
            return Array.isArray(holdings)
                ? holdings.map(normalizeHolding).filter(Boolean)
                : [];
        }

        // Fiduciary Hurdle Rates for Daily Wealth Velocity
        const HURDLE_RATE_BEAR = 0.0350; // 3.50% annual -> +0.009423% / day
        const HURDLE_RATE_BASE = 0.1150; // 11.50% annual -> +0.029813% / day
        const HURDLE_RATE_BULL = 0.1950; // 19.50% annual -> +0.048825% / day

        /**
         * Ścisły wzór dyskontowy przeliczający roczną stopę hurdle na krok dzienny:
         * r_daily = (1 + r_annual)^(1/365) - 1
         */
        function toDailyCompoundRate(annualRate) {
            if (!Number.isFinite(annualRate) || annualRate <= -1) return 0;
            return Math.pow(1 + annualRate, 1 / 365) - 1;
        }

        function applyHurdleScenario(rate, btn) {
            document.getElementById('auditHurdleRate').value = rate;
            updateHurdleRate();
            
            // Close radar if open to ensure sync
            const radar = document.getElementById('velocityRadarPanel');
            if (radar && radar.style.display === 'block') render6MRadar();

            // Update UI buttons
            document.querySelectorAll('.btn-scenario').forEach(b => {
                b.classList.remove('active-scenario');
                b.style.background = 'transparent';
                b.style.color = 'var(--muted)';
                b.style.fontWeight = '400';
            });
            btn.classList.add('active-scenario');
            btn.style.background = 'var(--card-bg)';
            btn.style.color = 'var(--text)';
            btn.style.fontWeight = '600';
        }

        function toggle6MRadar() {
            const panel = document.getElementById('velocityRadarPanel');
            if (panel.style.display === 'none') {
                panel.style.display = 'block';
                render6MRadar();
            } else {
                panel.style.display = 'none';
            }
        }

        function render6MRadar() {
            const container = document.getElementById('radarMilestones');
            const insightEl = document.getElementById('radarInsight');
            if (!container) return;

            const defs = sanitizeBudgetDefaults(LS('budgetDefaults', { hurdleRate: 11.50 }));
            const hr = defs.hurdleRate / 100;
            const loanRate = getLoanRate();
            const savings = 2000;
            
            const currentNW = parseFloat(document.getElementById('totalWealth').textContent.replace(/[^0-9.]/g, '')) || 0;
            const aggrVal = parseFloat(document.getElementById('h-total-stocks').textContent.replace(/[^0-9.]/g, '')) || 0;
            const safeVal = parseFloat(document.getElementById('h-loan').textContent.replace(/[^0-9.]/g, '')) || 0;
            
            const now = new Date();
            let html = '';
            let tempAggr = aggrVal;
            let tempSafe = safeVal;
            
            // We use current month's active/passive as baseline
            const budgetRows = LS('budgetData_v2', {});
            const currentKey = budgetKey(now.getFullYear(), now.getMonth());
            const currentMonthData = budgetRows[currentKey] || { renta: 1800.43, stypendium: 1100, otherIncome: 0 };

            for (let i = 1; i <= 6; i++) {
                const forecastDate = new Date(now.getFullYear(), now.getMonth() + i, 1);
                const key = budgetKey(forecastDate.getFullYear(), forecastDate.getMonth());
                const monthName = forecastDate.toLocaleDateString('pl-PL', { month: 'short' });
                
                // Grow capital
                const mGrowthRate = Math.pow(1 + hr, 1/12) - 1;
                tempAggr = (tempAggr * (1 + mGrowthRate)) + (savings * 0.5); // 50% of savings to stocks
                tempSafe = (tempSafe * (1 + (loanRate / 12))) + (savings * 0.5);

                // Income
                // Renta/stypendium per month from budget schedule (social security 30.10.2026: renta do 2028-10; stypendium wg scholarshipDb).
                const monthInc = getActiveIncomeForMonthKey(key);
                let renta = monthInc.renta;
                let styp = monthInc.stypendium;
                
                const activeDaily = (renta + styp + (currentMonthData.otherIncome || 0)) / 30.41;
                const passiveDaily = (tempSafe * loanRate) / 365;
                const equityDaily = tempAggr * toDailyCompoundRate(hr);
                
                const totalDaily = activeDaily + passiveDaily + equityDaily;
                const automatedTotal = passiveDaily + equityDaily;

                html += `
                    <div style="background:rgba(255,255,255,0.03); border:1px solid var(--border); border-radius:10px; padding:12px; text-align:center;">
                        <div style="font-size:0.65rem; color:var(--muted); text-transform:uppercase; margin-bottom:5px;">${monthName} ${forecastDate.getFullYear().toString().slice(-2)}</div>
                        <div style="font-weight:700; color:var(--text); font-size:0.9rem;">${fmt(totalDaily)}</div>
                        <div style="font-size:0.6rem; color:var(--cyan); margin-top:4px;">${fmt(passiveDaily + activeDaily)} Flow</div>
                        <div style="font-size:0.6rem; color:var(--yellow);">${fmt(equityDaily)} Growth</div>
                    </div>
                `;
            }
            
            container.innerHTML = html;
            
            const totalStart = parseFloat(document.getElementById('totalDailyIncome').textContent) || 0;
            const totalEnd = container.lastElementChild ? parseFloat(container.lastElementChild.querySelector('div:nth-child(2)').textContent) : 0;
            const diff = totalEnd - totalStart;
            
            insightEl.innerHTML = `Your daily wealth production is projected to grow by <b style="color:var(--green);">+${fmt(diff)} PLN</b> over the next 6 months.`;
        }

        function normalizeNumber(value, fallback = 0, minimum = null) {


            const num = parseFloat(value);
            if (!Number.isFinite(num)) return fallback;
            if (minimum !== null && num < minimum) return fallback;
            return num;
        }

        function sanitizeLoanDb(entries) {
            if (!Array.isArray(entries)) return [];
            return entries
                .map(entry => {
                    const owner = String(entry?.owner || '').trim();
                    const type = String(entry?.type || '').trim();
                    const date = String(entry?.date || '').trim();
                    const amount = normalizeNumber(entry?.amount, NaN, 0);
                    if (!['Person A', 'Person B'].includes(owner)) return null;
                    if (!['deposit', 'withdrawal'].includes(type)) return null;
                    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
                    if (!Number.isFinite(amount) || amount <= 0) return null;
                    return { owner, type, date, amount, isDividend: !!entry?.isDividend };
                })
                .filter(Boolean);
        }

        function sanitizeSnapshotStocks(stocks) {
            if (!Array.isArray(stocks)) return [];
            return stocks
                .map(stock => {
                    const ticker = String(stock?.ticker || '').trim().toUpperCase();
                    if (!ticker) return null;
                    const currency = String(stock?.currency || 'USD').trim().toUpperCase() || 'USD';
                    const subaccount = String(stock?.subaccount || currency).trim().toUpperCase() || currency;
                    return {
                        ticker,
                        shares: normalizeNumber(stock?.shares, 0, 0),
                        price: normalizeNumber(stock?.price, 0, 0),
                        entry_price: normalizeNumber(stock?.entry_price, 0, 0),
                        currency,
                        subaccount,
                        tech: !!stock?.tech,
                        fx_rate: normalizeNumber(stock?.fx_rate, 0, 0),
                        fx_rate_net: normalizeNumber(stock?.fx_rate_net, stock?.fx_rate || 0, 0),
                        native_value: normalizeNumber(stock?.native_value, 0, 0),
                        pln_value: normalizeNumber(stock?.pln_value, 0, 0),
                        pln_value_net_fx: normalizeNumber(stock?.pln_value_net_fx, stock?.pln_value || 0, 0),
                        fx_fee_pln: normalizeNumber(stock?.fx_fee_pln, 0),
                        cost_basis: normalizeNumber(stock?.cost_basis, 0, 0),
                        profit: normalizeNumber(stock?.profit, 0),
                        profit_pln: normalizeNumber(stock?.profit_pln, 0),
                        // null = N/A (MBGL placeholder cost) - never coerce to 0
                        profit_pct: (stock?.profit_pct === null || stock?.profit_pct === undefined || stock?.profit_pct === '')
                            ? null
                            : normalizeNumber(stock?.profit_pct, null),
                        cost_basis_reliable: stock?.cost_basis_reliable !== false
                    };
                })
                .filter(Boolean);
        }

        window._fullSnapshotsLoaded = false;
        window._cachedSanitizedSnapshots = null;
        window._cachedSortedSnapshots = null;

        function isMainTabVisible(tabId) {
            if (typeof document === 'undefined') return true;
            const el = document.getElementById(tabId);
            return !!(el && el.classList.contains('active'));
        }
        window.isMainTabVisible = isMainTabVisible;

        function isSnapHistoryVisible() {
            if (typeof document === 'undefined') return true;
            const card = document.getElementById('snapHistoryCard');
            const sec = card ? card.closest('.main-tab-section') : null;
            if (sec) return sec.classList.contains('active');
            return isMainTabVisible('tab-main-analytics') || isMainTabVisible('tab-main-key');
        }
        window.isSnapHistoryVisible = isSnapHistoryVisible;

        function invalidateSnapshotsCache() {
            window._cachedSanitizedSnapshots = null;
            window._cachedSortedSnapshots = null;
        }

        function compactSnapshotsForLocalCache(snaps, keepStocksTail = 5) {
            if (!Array.isArray(snaps)) return [];
            const cutoff = Math.max(0, snaps.length - keepStocksTail);
            return snaps.map((s, idx) => {
                if (!s || typeof s !== 'object' || idx >= cutoff || !('stocks' in s)) return s;
                const copy = {};
                Object.keys(s).forEach((k) => { if (k !== 'stocks') copy[k] = s[k]; });
                return copy;
            });
        }

        function _setAllRawSnapshots(snaps, isFull) {
            const cleaned = Array.isArray(snaps) ? snaps : [];
            window._allRawSnapshots = cleaned;
            window._cachedSanitizedSnapshots = cleaned;
            window._cachedSortedSnapshots = null;
            if (isFull !== undefined) window._fullSnapshotsLoaded = !!isFull;
            return cleaned;
        }

        function getCachedSnapshots() {
            if (Array.isArray(window._cachedSanitizedSnapshots)) {
                return window._cachedSanitizedSnapshots;
            }
            const src = (window._allRawSnapshots && window._allRawSnapshots.length)
                ? window._allRawSnapshots
                : LS('snapshots', []);
            const sanitized = sanitizeSnapshots(src);
            if (window._allRawSnapshots && window._allRawSnapshots.length) {
                window._allRawSnapshots = sanitized;
            }
            window._cachedSanitizedSnapshots = sanitized;
            window._cachedSortedSnapshots = null;
            return sanitized;
        }

        function getSortedSnapshots() {
            if (Array.isArray(window._cachedSortedSnapshots)) {
                return window._cachedSortedSnapshots;
            }
            const sorted = getCachedSnapshots().slice().sort((a, b) => new Date(a.date) - new Date(b.date));
            window._cachedSortedSnapshots = sorted;
            return sorted;
        }

        function getIndexedSnapshots() {
            // Single source for history-row indices (origIdx): memoized O(1) cache.
            return getCachedSnapshots();
        }

        function sanitizeSnapshots(snaps) {
            if (!Array.isArray(snaps)) return [];
            return snaps
                .map(snap => {
                    const date = String(snap?.date || '').trim();
                    if (!date) return null;
                    return {
                        date,
                        total: normalizeNumber(snap?.total, 0),
                        total_real: normalizeNumber(snap?.total_real, 0),
                        loan: normalizeNumber(snap?.loan, 0),
                        xtb: normalizeNumber(snap?.xtb, 0),
                        xtb_gross: normalizeNumber(snap?.xtb_gross, snap?.xtb || 0),
                        xtb_net_fx: normalizeNumber(snap?.xtb_net_fx, snap?.xtb || 0),
                        xtb_fx_fee: normalizeNumber(snap?.xtb_fx_fee, 0),
                        xtb_model: normalizeNumber(snap?.xtb_model, snap?.xtb || 0),
                        xtb_model_net_fx: normalizeNumber(snap?.xtb_model_net_fx, snap?.xtb_net_fx || snap?.xtb || 0),
                        xtb_broker_equity: snap?.xtb_broker_equity !== undefined && snap?.xtb_broker_equity !== null ? normalizeNumber(snap?.xtb_broker_equity, null, 0) : null,
                        xtb_broker_model_diff: snap?.xtb_broker_model_diff !== undefined && snap?.xtb_broker_model_diff !== null ? normalizeNumber(snap?.xtb_broker_model_diff, null) : null,
                        xtb_source: String(snap?.xtb_source || ''),
                        total_after_fx_fee: normalizeNumber(snap?.total_after_fx_fee, snap?.total || 0),
                        belka_tax: normalizeNumber(snap?.belka_tax, 0),
                        xtb_usd_native: normalizeNumber(snap?.xtb_usd_native, 0),
                        xtb_eur_native: normalizeNumber(snap?.xtb_eur_native, 0),
                        xtb_pln_native: normalizeNumber(snap?.xtb_pln_native, 0),
                        xtb_ike_native: normalizeNumber(snap?.xtb_ike_native, 0),
                        usdpln_net: normalizeNumber(snap?.usdpln_net, snap?.usdpln || 1, 0),
                        eurpln_net: normalizeNumber(snap?.eurpln_net, snap?.eurpln || 1, 0),
                        tr: normalizeNumber(snap?.tr, 0),
                        cash: normalizeNumber(snap?.cash, 0),
                        cash_usd: normalizeNumber(snap?.cash_usd, 0),
                        cash_eur: normalizeNumber(snap?.cash_eur, 0),
                        free_usd: normalizeNumber(snap?.free_usd, 0),
                        free_eur: normalizeNumber(snap?.free_eur, 0),
                        free_pln: normalizeNumber(snap?.free_pln, 0),
                        free_ike: normalizeNumber(snap?.free_ike, 0),
                        free_tr: normalizeNumber(snap?.free_tr, 0),
                        total_working: normalizeNumber(snap?.total_working, 0),
                        usdpln: normalizeNumber(snap?.usdpln, 1, 0),
                        eurpln: normalizeNumber(snap?.eurpln, 1, 0),
                        investment: normalizeNumber(snap?.investment, 0),
                        portfolio_pln: normalizeNumber(snap?.portfolio_pln, 0, 0),
                        cost_basis_pln: normalizeNumber(snap?.cost_basis_pln, 0, 0),
                        profit_pln: normalizeNumber(snap?.profit_pln, 0),
                        stocks: sanitizeSnapshotStocks(snap?.stocks),
                        expected_return: snap?.expected_return !== undefined && snap?.expected_return !== null && snap?.expected_return !== '' ? normalizeNumber(snap?.expected_return, null, null) : null,
                        expected_return_timeframe: snap?.expected_return_timeframe ?? null
                    };
                })
                .filter(Boolean)
                .map(snap => reconcileSnapshotTaxFields(snap));
        }

        function sanitizeScholarshipDb(entries) {
            if (!Array.isArray(entries)) return [];
            const byYear = new Map();
            entries.forEach(entry => {
                const startYear = parseInt(entry?.startYear, 10);
                const amount = normalizeNumber(entry?.amount, NaN, 0);
                const endMonth = entry?.endMonth ? String(entry.endMonth) : null;
                if (!Number.isInteger(startYear) || startYear < 2000 || !Number.isFinite(amount) || amount <= 0) return;
                const out = { startYear, amount, endMonth };
                // Optional mid-year rate change (e.g. 1500 -> 1100 from 2028-11 when the social security ruling ends).
                const amountAfter = normalizeNumber(entry?.amountAfter, NaN, 0);
                const amountAfterFrom = entry?.amountAfterFrom ? String(entry.amountAfterFrom) : null;
                if (amountAfterFrom && /^\d{4}-\d{2}$/.test(amountAfterFrom) && Number.isFinite(amountAfter) && amountAfter > 0) {
                    out.amountAfter = amountAfter;
                    out.amountAfterFrom = amountAfterFrom;
                }
                byYear.set(startYear, out);
            });
            return [...byYear.values()].sort((a, b) => a.startYear - b.startYear);
        }

        function sanitizeBudgetDefaults(value) {
            const renta = normalizeNumber(value?.renta, 1800.43, 0);
            const hurdleRate = normalizeNumber(value?.hurdleRate, 11.50, 0);
            return { renta, hurdleRate };
        }

        function sanitizeBudgetData(data) {
            if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
            const out = {};
            Object.entries(data).forEach(([key, value]) => {
                if (!/^\d{4}-\d{2}$/.test(key) || !value || typeof value !== 'object' || Array.isArray(value)) return;
                const entry = {
                    otherIncome: normalizeNumber(value.otherIncome, 0),
                    otherDesc: String(value.otherDesc || ''),
                    expenses: normalizeNumber(value.expenses, 0, 0)
                };
                if (value.renta !== undefined) entry.renta = normalizeNumber(value.renta, 0, 0);
                if (value.stypendium !== undefined) entry.stypendium = normalizeNumber(value.stypendium, 0, 0);
                out[key] = entry;
            });
            return out;
        }

        function sanitizeInputs(inputs) {
            const source = (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) ? {} : inputs;
            const out = {
                cash: normalizeNumber(source.cash, DEFAULTS.cash),
                cash_usd: normalizeNumber(source.cash_usd, 0),
                cash_eur: normalizeNumber(source.cash_eur, 0),
                free_usd: normalizeNumber(source.free_usd, 0),
                free_eur: normalizeNumber(source.free_eur, 0),
                free_pln: normalizeNumber(source.free_pln, 0),
                free_ike: normalizeNumber(source.free_ike, 0),
                free_tr: normalizeNumber(source.free_tr, DEFAULTS.free_tr),
                xtb_card: normalizeNumber(source.xtb_card, 0),
                loan: normalizeNumber(source.loan, 0),
                usdpln: normalizeNumber(source.usdpln, DEFAULTS.usdpln, 0),
                eurpln: normalizeNumber(source.eurpln, DEFAULTS.eurpln, 0),
                usd: normalizeNumber(source.usd, DEFAULTS.usd),
                pln: normalizeNumber(source.pln, DEFAULTS.pln),
                ike: normalizeNumber(source.ike, 0),
                eur: normalizeNumber(source.eur, DEFAULTS.eur),
                investment: normalizeNumber(source.investment, DEFAULTS.investment),
                tr: normalizeNumber(source.tr, DEFAULTS.tr),
                loanRate: normalizeNumber(source.loanRate, 7.0),
                xtbCalibOffset: normalizeNumber(source.xtbCalibOffset, 0),
                trCalibOffset: normalizeNumber(source.trCalibOffset, 0),
                xtbBrokerEquityPLN: normalizeNumber(source.xtbBrokerEquityPLN, 0, 0),
                xtbBrokerEquitySource: String(source.xtbBrokerEquitySource || ''),
                xtbBrokerEquityAt: String(source.xtbBrokerEquityAt || ''),
                last_updated: Math.max(0, parseInt(source.last_updated || 0, 10) || 0)
            };
            if (source.cash_source) out.cash_source = String(source.cash_source);
            const cashTs = parseInt(source.cash_updated_at || 0, 10) || 0;
            if (cashTs > 0) out.cash_updated_at = cashTs;
            return out;
        }

        function markCashInputEdited() {
            window._manualCashUpdatedAt = Date.now();
        }

        function syncInputsCashFromSnapshot(snap, source = 'snapshot') {
            if (!snap || typeof snap !== 'object') return null;
            const now = Date.now();
            const cash = normalizeNumber(snap.cash, 0, 0);
            const cashUsd = normalizeNumber(snap.cash_usd, 0, 0);
            const cashEur = normalizeNumber(snap.cash_eur, 0, 0);
            const cashEl = document.getElementById('in-cash');
            const cashUsdEl = document.getElementById('in-cash-usd');
            const cashEurEl = document.getElementById('in-cash-eur');
            if (cashEl) cashEl.value = cash;
            if (cashUsdEl) cashUsdEl.value = cashUsd;
            if (cashEurEl) cashEurEl.value = cashEur;
            const base = (typeof getInputs === 'function') ? getInputs() : LS('inputs', DEFAULTS);
            const updatedInputs = sanitizeInputs({
                ...base,
                cash,
                cash_usd: cashUsd,
                cash_eur: cashEur,
                cash_source: source,
                cash_updated_at: now,
                last_updated: now
            });
            const updatedProfile = cashProfileFromInputs(updatedInputs);
            SS('inputs', updatedInputs);
            SS('cashProfile', updatedProfile);
            return { inputs: updatedInputs, cashProfile: updatedProfile };
        }

        function formatPriceSource(source, at) {
            if (!source) return 'Unknown';
            if (!at) return source;
            try {
                const timeDiff = Date.now() - new Date(at).getTime();
                const minutes = Math.floor(timeDiff / 60000);
                if (minutes < 0) return source;
                if (minutes < 60) return `${source} (${minutes}m ago)`;
                const hours = Math.floor(minutes / 60);
                if (hours < 24) return `${source} (${hours}h ago)`;
                const days = Math.floor(hours / 24);
                return `${source} (${days}d old)`;
            } catch (e) {
                return `${source} (${at})`;
            }
        }

        function sanitizeLivePrices(prices) {
            if (!prices || typeof prices !== 'object' || Array.isArray(prices)) return {};
            return Object.fromEntries(
                Object.entries(prices)
                    .map(([ticker, price]) => [canonicalizeTicker(ticker), normalizeNumber(price, NaN, 0)])
                    .filter(([ticker, price]) => ticker && Number.isFinite(price))
            );
        }

        function sanitizeTaxOverrides(data) {
            if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
            const out = {};
            Object.entries(data).forEach(([year, val]) => {
                const numVal = parseFloat(val);
                if (!isNaN(numVal)) out[year] = numVal;
            });
            return out;
        }

        function sanitizeCashProfile(value) {
            const source = (!value || typeof value !== 'object' || Array.isArray(value)) ? {} : value;
            const out = {
                locked: !!source.locked,
                bank_pln: normalizeNumber(source.bank_pln, 0, 0),
                free_pln: normalizeNumber(source.free_pln, 0, 0),
                free_ike: normalizeNumber(source.free_ike, 0, 0),
            };
            ['free_usd', 'free_eur', 'free_tr', 'xtb_card', 'cash_usd', 'cash_eur'].forEach((key) => {
                if (source[key] != null && source[key] !== '') {
                    out[key] = normalizeNumber(source[key], 0, 0);
                }
            });
            return out;
        }

        function getCashProfile() {
            return sanitizeCashProfile(LS('cashProfile', null));
        }

        function applyCashProfile() {
            const profile = getCashProfile();
            if (!profile.locked) return false;
            // Liquid Cash (in-cash / in-cash-usd / in-cash-eur) is user-owned. Lock only
            // restores broker free-cash fields after XTB sync / DEFAULTS.
            const map = {
                'in-free-pln': 'free_pln',
                'in-free-ike': 'free_ike',
                'in-free-usd': 'free_usd',
                'in-free-eur': 'free_eur',
                'in-free-tr': 'free_tr',
                'in-xtb-card': 'xtb_card',
            };
            Object.entries(map).forEach(([id, key]) => {
                if (!Object.prototype.hasOwnProperty.call(profile, key)) return;
                const el = document.getElementById(id);
                if (el) el.value = profile[key];
            });
            return true;
        }

        function mergeCashProfileIntoInputs(inputState) {
            const profile = getCashProfile();
            if (!profile.locked) return inputState;
            const merged = { ...inputState };
            // Do not overwrite cash / cash_usd / cash_eur — those are the Liquid Cash fields.
            if (Object.prototype.hasOwnProperty.call(profile, 'free_pln')) merged.free_pln = profile.free_pln;
            if (Object.prototype.hasOwnProperty.call(profile, 'free_ike')) merged.free_ike = profile.free_ike;
            if (Object.prototype.hasOwnProperty.call(profile, 'free_usd')) merged.free_usd = profile.free_usd;
            if (Object.prototype.hasOwnProperty.call(profile, 'free_eur')) merged.free_eur = profile.free_eur;
            if (Object.prototype.hasOwnProperty.call(profile, 'free_tr')) merged.free_tr = profile.free_tr;
            if (Object.prototype.hasOwnProperty.call(profile, 'xtb_card')) merged.xtb_card = profile.xtb_card;
            return merged;
        }

        function cashProfileFromInputs(d, locked) {
            const prev = getCashProfile();
            return sanitizeCashProfile({
                locked: locked != null ? !!locked : prev.locked,
                bank_pln: d.cash,
                cash_usd: d.cash_usd,
                cash_eur: d.cash_eur,
                free_usd: d.free_usd,
                free_eur: d.free_eur,
                free_pln: d.free_pln,
                free_ike: d.free_ike,
                free_tr: d.free_tr,
                xtb_card: d.xtb_card,
            });
        }

        const STATE_SANITIZERS = {
            inputs: sanitizeInputs,
            cashProfile: sanitizeCashProfile,
            loanDb_v2: sanitizeLoanDb,
            snapshots: sanitizeSnapshots,
            scholarshipDb: sanitizeScholarshipDb,
            budgetDefaults: sanitizeBudgetDefaults,
            budgetData_v2: sanitizeBudgetData,
            taxOverrides: sanitizeTaxOverrides
        };

        function sanitizeStateSection(key, value) {
            const sanitizer = STATE_SANITIZERS[key];
            return sanitizer ? sanitizer(value) : value;
        }

        async function loadPersistedAppState(mode) {
            if (!window.location.protocol.startsWith('http')) return null;
            const snapshotsMode = normalizeSnapshotsMode(mode || 'full', 'full');
            const apiSnapshotsMode = snapshotsMode === 'recent7' ? 'daily' : snapshotsMode;
            try {
                let data = null;
                try {
                    data = await fetchJson('/api/app_state?snapshots=' + encodeURIComponent(apiSnapshotsMode) + '&t=' + Date.now(), {}, 15000);
                    if (!data.state || typeof data.state !== 'object') {
                        throw new Error('No state in API response');
                    }
                } catch (apiError) {
                    console.warn('State API error:', apiError.message);
                    return null;
                }
                const state = data?.state && typeof data.state === 'object' ? data.state : null;
                if (!state) return null;
                if (typeof data.snapshots_total === 'number') {
                    window.snapshotsTotalCount = data.snapshots_total;
                } else if (Array.isArray(state.snapshots)) {
                    window.snapshotsTotalCount = state.snapshots.length;
                }
                if (Array.isArray(state.snapshots) && (snapshotsMode === 'full' || snapshotsMode === 'daily')) {
                    _setAllRawSnapshots(sanitizeSnapshots(state.snapshots), snapshotsMode === 'full');
                }
                return state;
            } catch (e) {
                console.warn('App state load error:', e);
                return null;
            }
        }

        function snapshotPeriodKey(snap, mode) {
            const day = String(snap?.date || '').slice(0, 10);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
            const year = Number(day.slice(0, 4));
            const month = Number(day.slice(5, 7));
            if (mode === 'daily') return day;
            if (mode === 'monthly') return day.slice(0, 7);
            if (mode === 'quarterly') {
                const quarter = Math.floor((month - 1) / 3) + 1;
                return year + '-Q' + quarter;
            }
            if (mode === 'weekly') {
                const utc = new Date(Date.UTC(year, month - 1, Number(day.slice(8, 10))));
                const utcDay = utc.getUTCDay() || 7;
                utc.setUTCDate(utc.getUTCDate() + 4 - utcDay);
                const isoYear = utc.getUTCFullYear();
                const yearStart = new Date(Date.UTC(isoYear, 0, 1));
                const week = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
                return isoYear + '-W' + String(week).padStart(2, '0');
            }
            if (mode === 'yearly') return String(year);
            return '';
        }

        function projectSnapshots(snaps, mode) {
            const view = normalizeSnapshotsMode(mode, 'monthly');
            if (view === 'full') return snaps || [];
            if (view === 'recent7') return projectSnapshots(snaps, 'daily').slice(-7);
            const byPeriod = {};
            (snaps || []).forEach((snap) => {
                const key = snapshotPeriodKey(snap, view);
                if (!key) return;
                if (!byPeriod[key] || String(snap.date) > String(byPeriod[key].date)) byPeriod[key] = snap;
            });
            return Object.keys(byPeriod).sort().map((key) => byPeriod[key]);
        }

        function newestSnapshotPerMonth(snaps) {
            return projectSnapshots(snaps, 'monthly');
        }

        function snapshotsContentDiffers(serverSnaps, localSnaps) {
            const latestServer = serverSnaps[serverSnaps.length - 1];
            const latestLocal = localSnaps.length > 0 ? localSnaps[localSnaps.length - 1] : null;
            return !latestLocal || JSON.stringify(latestServer) !== JSON.stringify(latestLocal);
        }

        function mergePersistedAppState(serverState) {
            if (!serverState) return {};
            const patch = {};
            if (serverState.inputs) {
                const serverInputs = sanitizeInputs(serverState.inputs);
                SS('inputs', serverInputs);
                patch.inputs = serverInputs;
            }
            if (serverState.cashProfile) {
                const profile = sanitizeCashProfile(serverState.cashProfile);
                const inputs = patch.inputs || LS('inputs', DEFAULTS);
                if (inputs && inputs.cash != null) profile.bank_pln = inputs.cash;
                if (inputs && inputs.cash_eur != null) profile.cash_eur = inputs.cash_eur;
                if (inputs && inputs.free_usd != null) profile.free_usd = inputs.free_usd;
                if (inputs && inputs.free_eur != null) profile.free_eur = inputs.free_eur;
                if (inputs && inputs.free_pln != null) profile.free_pln = inputs.free_pln;
                if (inputs && inputs.free_ike != null) profile.free_ike = inputs.free_ike;
                if (inputs && inputs.free_tr != null) profile.free_tr = inputs.free_tr;
                if (inputs && inputs.xtb_card != null) profile.xtb_card = inputs.xtb_card;
                SS('cashProfile', profile);
                patch.cashProfile = profile;
            }
            if (serverState.snapshots && serverState.snapshots.length > 0) {
                const localSnaps = LS('snapshots', []);
                const serverSnaps = serverState.snapshots;
                const total = window.snapshotsTotalCount || 0;
                if (window._fullSnapshotsLoaded || (total > 0 && serverSnaps.length >= total)) {
                    if (serverSnaps.length !== localSnaps.length || snapshotsContentDiffers(serverSnaps, localSnaps)) {
                        SS('snapshots', serverSnaps);
                    }
                    _setAllRawSnapshots(sanitizeSnapshots(serverSnaps), true);
                } else {
                    // Compact overview subset: merge into localStorage cache safely without losing newer server rows,
                    // while keeping the compact sanitized subset in RAM until ensureFullSnapshots() is demanded.
                    const byDate = new Map();
                    localSnaps.forEach(s => { if (s && s.date) byDate.set(s.date, s); });
                    serverSnaps.forEach(s => { if (s && s.date) byDate.set(s.date, s); });
                    const merged = Array.from(byDate.values()).sort((x, y) => new Date(x.date) - new Date(y.date));
                    SS('snapshots', merged);
                    if (!window._allRawSnapshots || window._allRawSnapshots.length === 0) {
                        _setAllRawSnapshots(sanitizeSnapshots(serverSnaps), false);
                    }
                }
            }
            if (serverState.loanDb_v2) {
                SS('loanDb_v2', serverState.loanDb_v2);
                patch.loanDb_v2 = serverState.loanDb_v2;
            }
            if (serverState.budgetData_v2) {
                SS('budgetData_v2', serverState.budgetData_v2);
                patch.budgetData_v2 = serverState.budgetData_v2;
            }
            // 2026-11-12: server copy wins for scholarship schedule and default renta too
            // (otherwise an old browser localStorage could re-write 1100 / renta 0 into budgetData_v2).
            if (Array.isArray(serverState.scholarshipDb) && serverState.scholarshipDb.length > 0) {
                SS('scholarshipDb', sanitizeScholarshipDb(serverState.scholarshipDb));
            }
            if (serverState.budgetDefaults && typeof serverState.budgetDefaults === 'object') {
                SS('budgetDefaults', sanitizeBudgetDefaults(serverState.budgetDefaults));
            }
            if (serverState.taxOverrides) {
                SS('taxOverrides', serverState.taxOverrides);
                patch.taxOverrides = serverState.taxOverrides;
            }
            return patch;
        }

        async function persistAppStatePatch(patch, persistOpts) {
            const sanitizedPatch = {};
            Object.entries(patch || {}).forEach(([key, value]) => {
                if (key === 'snapshot_upsert') {
                    const items = Array.isArray(value) ? value : [value];
                    sanitizedPatch.snapshot_upsert = sanitizeSnapshots(items);
                    return;
                }
                if (key === 'snapshot_delete') {
                    sanitizedPatch.snapshot_delete = value;
                    return;
                }
                if (key === 'snapshot_replace_day' && value) {
                    sanitizedPatch.snapshot_replace_day = value;
                    return;
                }
                if (STATE_SANITIZERS[key]) sanitizedPatch[key] = sanitizeStateSection(key, value);
            });
            if (Object.keys(sanitizedPatch).length === 0) return { success: true, state: {} };
            if (!window.location.protocol.startsWith('http')) return { success: true, localOnly: true, state: sanitizedPatch };

            const snapshotsMode = normalizeSnapshotsMode(
                persistOpts?.snapshotsMode || 'full',
                'full'
            );
            const data = await fetchJson('/api/app_state?snapshots=' + encodeURIComponent(snapshotsMode), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(sanitizedPatch)
            }, 15000);
            if (!data.success) throw new Error(data.error || 'Save error');
            Object.keys(sanitizedPatch).forEach((key) => {
                if (!PERSISTED_STATE_KEYS.includes(key)) return;
                if (!data.state || !Object.prototype.hasOwnProperty.call(data.state, key)) return;
                SS(key, sanitizeStateSection(key, data.state[key]));
            });
            if (typeof data.snapshots_total === 'number') {
                window.snapshotsTotalCount = data.snapshots_total;
            }
            if (data.state && Array.isArray(data.state.snapshots)) {
                const fullSnaps = sanitizeSnapshots(data.state.snapshots);
                window._allRawSnapshots = fullSnaps;
                if (sanitizedPatch.snapshot_upsert || sanitizedPatch.snapshot_delete || sanitizedPatch.snapshot_replace_day || sanitizedPatch.snapshots) {
                    SS('snapshots', fullSnaps);
                }
            }
            if (typeof updateSnapshotsHistoryHint === 'function') updateSnapshotsHistoryHint();
            return data;
        }

        function persistAppStatePatchQuietly(patch, label) {
            persistAppStatePatch(patch).catch(e => console.warn(label + ' persist error:', e));
        }

        function queueInputsPersistence(inputState) {
            const prevStored = LS('inputs', {});
            const cashMeta = {};
            if (window._manualCashUpdatedAt) {
                cashMeta.cash_updated_at = window._manualCashUpdatedAt;
                cashMeta.cash_source = 'manual_input';
            } else if (prevStored && prevStored.cash_updated_at) {
                cashMeta.cash_updated_at = prevStored.cash_updated_at;
                if (prevStored.cash_source) cashMeta.cash_source = prevStored.cash_source;
            }
            const payload = sanitizeInputs({ ...inputState, ...cashMeta, last_updated: Date.now() });
            const profile = cashProfileFromInputs(payload);
            SS('inputs', payload);
            SS('cashProfile', profile);
            if (!window.location.protocol.startsWith('http')) return;
            clearTimeout(inputsPersistTimer);
            inputsPersistTimer = setTimeout(() => {
                persistAppStatePatch({ inputs: payload, cashProfile: profile }).catch(e => console.warn('Inputs persist error:', e));
            }, 500);
        }

        let _prevHoldingHash = '';
        function renderHoldingsEditor() {
            const holdJson = JSON.stringify(holdingsDb);
            const priceJson = JSON.stringify(livePrices);
            const valJson = JSON.stringify(valuationData);
            const newHash = holdJson + priceJson + valJson;
            if (newHash === _prevHoldingHash) return;
            _prevHoldingHash = newHash;

            const tbody = document.getElementById('holdingsBody');
            const rateUsd = parseFloat(document.getElementById('in-usdpln').value) || 1;
            const rateEur = parseFloat(document.getElementById('in-eurpln').value) || 1;
            tbody.innerHTML = '';
            holdingsDb.forEach((h, i) => {
                const tr = document.createElement('tr');
                const v = valueHoldingPln(h, { usdpln: rateUsd, eurpln: rateEur });
            const livePrice = livePrices[h.ticker] || livePrices[canonicalizeTicker(h.ticker)] || (v.ok ? v.price : undefined);
                const plnVal = v.ok ? v.plnValue : 0;
                const plnTxt = v.ok ? fmt(plnVal) : '---';
                
                // Compare with previous price for flash highlight animation
                const oldPrice = window.lastLivePrices ? window.lastLivePrices[h.ticker] : undefined;
                let flashClass = '';
                if (oldPrice !== undefined && livePrice !== undefined && oldPrice !== livePrice) {
                    if (livePrice > oldPrice) flashClass = 'price-flash-up';
                    else if (livePrice < oldPrice) flashClass = 'price-flash-down';
                }
                if (flashClass) {
                    tr.className = flashClass;
                    setTimeout(() => { tr.classList.remove(flashClass); }, 1500);
                }
                const tickerValData = valuationData ? valuationData[h.ticker] : null;
                const fcfYieldTxt = (tickerValData && tickerValData.yield !== undefined) ? (tickerValData.yield.toFixed(2) + '%') : '---';
                const livePriceTxt = (livePrice !== undefined && livePrice !== null && !isNaN(livePrice) && Number(livePrice) > 0)
                    ? ((h.currency === 'EUR' ? '€' : (h.currency === 'PLN' ? '' : '$')) + Number(livePrice).toFixed(2) + (h.currency === 'PLN' ? ' zł' : ''))
                    : '---';
                const priceSourceInfo = (window.lastPriceSources && (window.lastPriceSources[h.ticker] || window.lastPriceSources[canonicalizeTicker(h.ticker)])) || 'Cena z rynku (live fetch)';
                
                tr.innerHTML = `
                    <td class="col-ticker"><input type="text" value="${esc(h.ticker)}" data-idx="${i}" data-field="ticker" onchange="updateHoldingField(this)" style="font-weight:600;text-transform:uppercase;width:100%;"></td>
                    <td class="col-shares"><input type="number" step="0.0001" value="${h.shares}" data-idx="${i}" data-field="shares" onchange="updateHoldingField(this)"></td>
                    <td class="col-avg"><input type="number" step="0.01" value="${h.avg_price}" data-idx="${i}" data-field="avg_price" onchange="updateHoldingField(this)"></td>
                    <td class="col-cur">
                        <select data-idx="${i}" data-field="currency" onchange="updateHoldingField(this)" title="Waluta kosztu (avg_price)">
                            <option value="USD" ${h.currency === 'USD' ? 'selected' : ''}>USD</option>
                            <option value="EUR" ${h.currency === 'EUR' ? 'selected' : ''}>EUR</option>
                            <option value="PLN" ${h.currency === 'PLN' ? 'selected' : ''}>PLN</option>
                        </select>
                        <div style="font-size:0.58rem;color:var(--muted);margin-top:2px;line-height:1.2;" title="quote = notowanie gieldowe; base = waluta rozliczeniowa konta">
                            q:${esc(h.quote_currency || instrumentQuoteCurrency(h.ticker))} · b:${esc(h.base_currency || settlementCurrency(h.subaccount))}
                        </div>
                    </td>
                    <td class="col-sub">
                        <select data-idx="${i}" data-field="subaccount" onchange="updateHoldingField(this)">
                            <option value="USD" ${h.subaccount === 'USD' ? 'selected' : ''}>USD (XTB)</option>
                            <option value="EUR" ${h.subaccount === 'EUR' ? 'selected' : ''}>EUR (XTB)</option>
                            <option value="PLN" ${h.subaccount === 'PLN' ? 'selected' : ''}>PLN (XTB)</option>
                            <option value="IKE" ${h.subaccount === 'IKE' ? 'selected' : ''}>IKE (XTB)</option>
                            <option value="TRADE REPUBLIC" ${h.subaccount === 'TRADE REPUBLIC' ? 'selected' : ''}>TRADE REPUBLIC</option>
                        </select>
                    </td>
                    <td class="col-tech" style="text-align:center;"><input type="checkbox" ${h.tech ? 'checked' : ''} data-idx="${i}" data-field="tech" onchange="updateHoldingField(this)" style="width:auto;"></td>
                    <td class="col-quality"><input type="text" value="${esc(h.quality || '')}" placeholder="--" data-idx="${i}" data-field="quality" onchange="updateHoldingField(this)" style="text-align:center; font-weight:bold; width:100%;"></td>
                    <td class="col-live" style="text-align:right;">
                        <div style="display:flex;flex-direction:column;align-items:flex-end;" title="${esc(priceSourceInfo)}">
                            <span class="holdings-live-price-disp" style="font-weight:700;font-size:0.85rem;color:var(--text);font-family:monospace;">${livePriceTxt}</span>
                            <span style="font-size:0.56rem;color:var(--muted);letter-spacing:0.02em;">live market</span>
                        </div>
                    </td>
                    <td class="col-yield" style="text-align:center;color:var(--purple);font-weight:bold;font-size:0.75rem;">${fcfYieldTxt}</td>
                    <td class="col-val"><span class="holdings-live-val">${plnTxt}</span><br><span class="holdings-pln-val">PLN</span></td>
                    <td class="col-act" style="white-space:nowrap;">
                        <button class="btn-reset" onclick="saveHoldingRow(${i})" title="Zapisz tę pozycję" style="padding:3px 8px;font-size:0.72rem;color:var(--muted);"><i class="ph ph-floppy-disk"></i></button>
                        <button class="btn-del" onclick="deleteHoldingRow(${i})" title="Usuń"><i class="ph ph-trash"></i></button>
                    </td>
                `;
                tbody.appendChild(tr);
            });
        }

        function filterPortfolio() {
            const query = document.getElementById('in-portfolio-search').value.toLowerCase().trim();
            
            // Filter editable holdings table
            const holdingsRows = document.querySelectorAll('#holdingsBody tr');
            holdingsRows.forEach(tr => {
                const tickerInput = tr.querySelector('input[data-field="ticker"]');
                if (!tickerInput) return;
                const ticker = tickerInput.value.toLowerCase();
                
                if (query === '' || ticker.includes(query)) {
                    tr.style.display = '';
                } else {
                    tr.style.display = 'none';
                }
            });
            
            // Filter portfolio details table
            const detailsRows = document.querySelectorAll('#portfolioDetails tr');
            detailsRows.forEach(tr => {
                const textContent = tr.textContent.toLowerCase();
                if (query === '' || textContent.includes(query)) {
                    tr.style.display = '';
                } else {
                    tr.style.display = 'none';
                }
            });
        }

        function updateManualPrice(el) {
            // Deprecated: manual price adjustment is strictly restricted to "Historia majątku" snapshots.
            console.info('Manual live price editing is disabled. Use "Historia majątku" snapshots to adjust prices.');
        }

        function updateHoldingField(el) {
            holdingsDirty = true;
            const i = parseInt(el.dataset.idx);
            const f = el.dataset.field;
            if (f === 'tech') {
                holdingsDb[i][f] = el.checked;
            } else if (f === 'shares' || f === 'avg_price') {
                holdingsDb[i][f] = parseFloat(el.value) || 0;
            } else {
                holdingsDb[i][f] = el.value.trim().toUpperCase();
            }
            // Keep quote/base roles in sync when ticker or subaccount changes.
            if (f === 'ticker' || f === 'subaccount' || f === 'currency') {
                const h = holdingsDb[i];
                if (h) {
                    h.quote_currency = instrumentQuoteCurrency(h.ticker);
                    h.base_currency = settlementCurrency(h.subaccount);
                    if (f === 'currency' || f === 'ticker' || f === 'subaccount') {
                        h.currency = coerceCostCurrency(h.ticker, h.currency, h.avg_price, h.subaccount);
                    }
                }
            }
        }

        async function saveHoldingRow(i) {
            const btn = document.querySelectorAll('#holdingsBody tr')[i].querySelector('.ph-floppy-disk').parentElement;
            if (btn) {
                btn.disabled = true;
                btn.innerHTML = '<i class="ph ph-check"></i>';
            }

            try {
                holdingsDb = sanitizeHoldings(holdingsDb);
                SS('holdings', holdingsDb);
                recalcFromHoldings();
                holdingsDirty = false;

                if (window.location.protocol.startsWith('http')) {
                    await fetchJson('/api/holdings', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ holdings: holdingsDb })
                    }, 15000);
                }

                if (btn) {
                    btn.style.color = 'var(--green)';
                    setTimeout(() => {
                        btn.disabled = false;
                        btn.innerHTML = '<i class="ph ph-floppy-disk"></i>';
                        btn.style.color = '';
                    }, 1000);
                }
            } catch (e) {
                console.error('Holding row save error:', e);
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = '<i class="ph ph-warning"></i>';
                    btn.style.color = 'var(--yellow)';
                }
            }
        }

        function addHoldingRow() {
            holdingsDb.push({ ticker: '', shares: 0, avg_price: 0, currency: 'USD', subaccount: 'USD', tech: false });
            renderHoldingsEditor();
            const inputs = document.querySelectorAll('#holdingsBody input[data-field="ticker"]');
            if (inputs.length > 0) inputs[inputs.length - 1].focus();
        }

        function deleteHoldingRow(i) {
            holdingsDb.splice(i, 1);
            renderHoldingsEditor();
        }

        async function saveHoldings() {
            holdingsDb = sanitizeHoldings(holdingsDb);
            const validTickers = new Set(holdingsDb.map(h => h.ticker));
            Object.keys(livePrices).forEach(ticker => {
                if (!validTickers.has(ticker)) delete livePrices[ticker];
            });
            livePrices = sanitizeLivePrices(livePrices);
            SS('holdings', holdingsDb);
            SS('livePrices', livePrices);
            recalcFromHoldings();
            renderHoldingsEditor();
            holdingsDirty = false;
            const el = document.getElementById('holdingsStatus');
            if (window.location.protocol.startsWith('http')) {
                try {
                    const res = await fetch('/api/holdings', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ holdings: holdingsDb })
                    });
                    const data = await res.json();
                    if (!res.ok || !data.success) throw new Error(data.error || 'Save error');
                    el.textContent = `Zapisano ${data.count} pozycji do pliku`;
                    el.style.color = 'var(--green)';
                } catch (e) {
                    console.error('Holdings save error:', e);
                    el.textContent = 'Zapisano tylko lokalnie - brak zapisu do pliku';
                    el.style.color = 'var(--yellow)';
                }
                el.style.color = 'var(--green)';
            }
            setTimeout(() => { el.textContent = ''; }, 3000);
        }

        async function saveAllChanges(btn) {
            if (btn) {
                btn.disabled = true;
                btn.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> Saving...';
            }

            try {
                // 1. Save Holdings
                holdingsDb = sanitizeHoldings(holdingsDb);
                const validTickers = new Set(holdingsDb.map(h => h.ticker));
                Object.keys(livePrices).forEach(ticker => {
                    if (!validTickers.has(ticker)) delete livePrices[ticker];
                });
                livePrices = sanitizeLivePrices(livePrices);
                SS('holdings', holdingsDb);
                SS('livePrices', livePrices);

                if (window.location.protocol.startsWith('http')) {
                    const res = await fetch('/api/holdings', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ holdings: holdingsDb })
                    });
                    const data = await res.json();
                    if (!res.ok || !data.success) throw new Error(data.error || 'Holdings save error');
                }

                // 2. Save Inputs + cashProfile so Liquid Cash survives reload
                const d = getInputs();
                const inputPayload = sanitizeInputs({ ...d, last_updated: Date.now() });
                const profile = cashProfileFromInputs(inputPayload);
                SS('inputs', inputPayload);
                SS('cashProfile', profile);

                if (window.location.protocol.startsWith('http')) {
                    const res = await persistAppStatePatch({ inputs: inputPayload, cashProfile: profile });
                    if (!res || !res.success) throw new Error('Inputs save error');
                }

                recalcFromHoldings();
                renderHoldingsEditor();

                if (btn) {
                    btn.innerHTML = '<i class="ph ph-check-circle"></i> Zapisano';
                    btn.style.color = 'var(--green)';
                    btn.style.background = 'rgba(16, 185, 129, 0.15)';
                    btn.style.borderColor = 'rgba(16, 185, 129, 0.4)';
                    setTimeout(() => {
                        btn.disabled = false;
                        btn.innerHTML = '<i class="ph ph-floppy-disk"></i> Zapisz wszystko';
                        btn.style.color = '';
                        btn.style.background = '';
                        btn.style.borderColor = '';
                    }, 2000);
                }
            } catch (err) {
                console.error('Save all changes error:', err);
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = '<i class="ph ph-warning"></i> Error';
                    btn.style.color = 'var(--red)';
                    btn.style.background = 'rgba(244, 63, 94, 0.15)';
                    btn.style.borderColor = 'rgba(244, 63, 94, 0.4)';
                    setTimeout(() => {
                        btn.innerHTML = '<i class="ph ph-floppy-disk"></i> Zapisz wszystko';
                        btn.style.color = '';
                        btn.style.background = '';
                        btn.style.borderColor = '';
                    }, 2000);
                }
            }
        }
        window.saveAllChanges = saveAllChanges;


        async function loadPersistedHoldings() {
            if (!window.location.protocol.startsWith('http')) return false;
            try {
                const res = await fetch('/api/holdings?t=' + Date.now());
                if (!res.ok) throw new Error('API error');
                const data = await res.json();
                if (data.success && Array.isArray(data.holdings) && data.holdings.length > 0) {
                    holdingsDb = sanitizeHoldings(data.holdings);
                    return true;
                }
                return false;
            } catch (e) {
                console.warn('Holdings load error:', e);
                return false;
            }
        }

        async function resetHoldings() {
            if (!confirm('Przywrocic pozycje z zapisanych danych? Utracisz reczne zmiany.')) return;
            localStorage.removeItem('cc_holdings');
            const el = document.getElementById('holdingsStatus');
            try {
                const loaded = await loadPersistedHoldings();
                if (!loaded) {
                    const res = await fetch('portfolio_data.json?t=' + Date.now());
                    const data = res.ok ? await res.json() : null;
                    if (data && data.stocks) {
                        holdingsDb = sanitizeHoldings(data.stocks.map(s => ({
                            ticker: s.ticker,
                            shares: s.shares,
                            avg_price: s.cost_basis > 0 ? s.cost_basis / s.shares : 0,
                            currency: s.currency,
                            subaccount: s.subaccount,
                            tech: s.tech
                        })));
                    } else {
                        holdingsDb = getDefaultHoldings();
                    }
                }
                SS('holdings', holdingsDb);
                recalcFromHoldings();
                renderHoldingsEditor();
                el.textContent = 'Przywrocono pozycje z chmury';
                el.style.color = 'var(--green)';
                setTimeout(() => { el.textContent = ''; }, 3000);
                
                fetchLivePrices();
            } catch (e) {
                console.error('Reset error:', e);
                holdingsDb = getDefaultHoldings();
                SS('holdings', holdingsDb);
                recalcFromHoldings();
                renderHoldingsEditor();
                el.textContent = 'Błąd resetowania - przywrócono domyślne';
                el.style.color = 'var(--yellow)';
                setTimeout(() => { el.textContent = ''; }, 3000);
            }
        }

        async function fetchLivePrices(fromUserClick) {
            const userRefresh = fromUserClick === true || fromUserClick === 'true'
                || (fromUserClick && fromUserClick.type === 'click');
            const forceRefresh = userRefresh;
            const gen = ++_priceFetchGen;
            const refreshButtons = [
                document.getElementById('btnRefreshPricesHero'),
                document.getElementById('btnRefreshPricesHoldings')
            ].filter(Boolean);
            const statusEl = document.getElementById('holdingsStatus');
            const priceStatusEl = document.getElementById('priceStatus');
            if (userRefresh) {
                refreshButtons.forEach(btn => {
                    btn.disabled = true;
                    btn.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> Odswiezanie...';
                });
            }
            if (statusEl) statusEl.textContent = '';

            const heroEl = document.getElementById('summaryHero');
            if (heroEl && userRefresh) heroEl.classList.add('hero-loading');

            try {
                // Manual refresh: pull latest holdings from disk so TR/XTB rows are not stale in memory.
                if (userRefresh && !holdingsDirty && window.location.protocol.startsWith('http')) {
                    await loadPersistedHoldings();
                }

                const tickers = [...new Set(holdingsDb.map(h => h.ticker).filter(t => t))];
                if (tickers.length === 0) {
                    if (statusEl) {
                        statusEl.textContent = 'Brak tickerow do odswiezenia';
                        statusEl.style.color = 'var(--red)';
                    }
                    return;
                }

                let prices = {};
                let fx = null;

                if (window.location.protocol.startsWith('http')) {
                    try {
                        const fetchOptions = {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ tickers, force: forceRefresh })
                        };

                        let data = null;
                        const pricesTimeoutMs = forceRefresh ? 35000 : 20000;
                        try {
                            data = await fetchJson('/prices', fetchOptions, pricesTimeoutMs);
                        } catch (primaryErr) {
                            if (String(primaryErr.message || '').includes('HTTP 404')) {
                                data = await fetchJson('/.netlify/functions/prices', fetchOptions, pricesTimeoutMs);
                            } else {
                                throw primaryErr;
                            }
                        }

                        if (gen !== _priceFetchGen) return;

                        if (data && data.success) {
                            setXtbBrokerEquity(data);
                            prices = data.prices || {};
                            fx = data.fx;
                            window.lastPriceBatchSource = data.batch_source || '';
                            applyServerFx(fx);

                            if (data.sources) {
                                window.lastPriceSources = {};
                                Object.entries(data.sources).forEach(([ticker, info]) => {
                                    const canon = canonicalizeTicker(ticker);
                                    const label = formatPriceSource(info.source, info.at);
                                    window.lastPriceSources[ticker] = label;
                                    window.lastPriceSources[canon] = label;
                                });
                            } else {
                                window.lastPriceSources = {};
                            }
                        }
                    } catch (e) {
                    }
                }

                if (Object.keys(prices).length === 0) {
                    if (statusEl) statusEl.textContent = 'Ladowanie zapisanych cen...';

                    try {
                        const cacheData = await fetchJson('prices_cache.json?t=' + Date.now(), {}, isHttpMode() ? 8000 : 2000);
                        if (gen !== _priceFetchGen) return;
                        const cachePrices = cacheData.prices || cacheData;
                        if (cachePrices && typeof cachePrices === 'object') {
                            Object.assign(prices, cachePrices);
                        }
                    } catch (e) {
                        console.warn('prices_cache.json fallback failed', e);
                    }

                    try {
                        const fallbackData = await fetchJson('app_state.json?t=' + Date.now(), {}, 8000);
                        if (gen !== _priceFetchGen) return;
                        if (fallbackData && fallbackData.snapshots && fallbackData.snapshots.length > 0) {
                            const lastSnap = fallbackData.snapshots[fallbackData.snapshots.length - 1];
                            if (lastSnap.stocks) {
                                lastSnap.stocks.forEach(s => {
                                    if (s.ticker && s.price != null) prices[s.ticker] = s.price;
                                });
                            }
                        }
                    } catch (e) {
                        console.warn('app_state.json fallback for prices failed', e);
                    }

                    prices = { ...livePrices, ...prices };

                    if (Object.keys(prices).length === 0) {
                        throw new Error('Brak zapisanych cen live.');
                    }
                }

                if (gen !== _priceFetchGen) return;

                window.lastLivePrices = { ...livePrices };
                Object.assign(livePrices, sanitizeLivePrices(prices));
                SS('livePrices', livePrices);
                syncHoldingCurrentPricesFromLive();

                if (fx) applyServerFx(fx);

                const portfolioActive = isMainTabVisible('tab-main-portfolio');
                recalcFromHoldings({ skipCalc: true, forceRender: portfolioActive, skipRender: !portfolioActive });
                if (portfolioActive) {
                    renderHoldingsEditor();
                    window._portfolioNeedsRender = false;
                } else {
                    window._portfolioNeedsRender = true;
                }
                calcImmediate({ heavy: false });
                if (userRefresh) {
                    if (isSnapHistoryVisible()) {
                        renderSnapshots();
                    } else {
                        drawSparkline();
                        window._snapHistoryNeedsRefresh = true;
                        window._analyticsNeedsRefresh = true;
                    }
                }

                // Manual "Odswiez ceny": replace today's wealth snapshot so XTB+TR tooltips match live.
                if (userRefresh) {
                    await saveSnapshot({ replaceToday: true, quiet: true });
                    try {
                        persistAppStatePatchQuietly({
                            inputs: sanitizeInputs(getInputs())
                        }, 'Price refresh');
                    } catch (persistErr) {
                        console.warn('Price refresh state persist skipped:', persistErr);
                    }
                }

                window._lastPriceFetchTime = Date.now();
                if (typeof window.renderPricesPill === 'function') window.renderPricesPill();
                const now = new Date();
                const timeStr = now.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
                if (statusEl) {
                    statusEl.textContent = userRefresh
                        ? `Zaktualizowano ceny + snapshot ${timeStr}`
                        : `Zaktualizowano ${timeStr}`;
                    statusEl.style.color = 'var(--green)';
                }
                if (priceStatusEl) {
                    const batch = window.lastPriceBatchSource ? ` · ${window.lastPriceBatchSource}` : '';
                    priceStatusEl.textContent = `Odswiezono ${timeStr}${batch}`;
                    priceStatusEl.style.color = window.lastPriceBatchSource === 'mixed' ? 'var(--yellow)' : 'var(--green)';
                }

            } catch (e) {
                if (gen !== _priceFetchGen) return;
                console.error('Price fetch error:', e);
                if (statusEl) {
                    statusEl.textContent = 'Blad pobierania cen';
                    statusEl.style.color = 'var(--red)';
                }
                if (priceStatusEl) {
                    priceStatusEl.textContent = 'Blad odswiezania';
                    priceStatusEl.style.color = 'var(--red)';
                }
            } finally {
                if (gen !== _priceFetchGen) return;
                if (heroEl) heroEl.classList.remove('hero-loading');
                refreshButtons.forEach(btn => {
                    btn.disabled = false;
                    btn.innerHTML = '<i class="ph ph-arrows-clockwise"></i> Odswiez ceny';
                });
            }
        }
        window.fetchLivePrices = fetchLivePrices;

        async function fetchValuationMetrics() {
            const btn = document.getElementById('btnRefreshValuation');
            if (btn) {
                btn.disabled = true;
                btn.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> Odswiezanie...';
            }
            try {
                const tickers = [...new Set(holdingsDb.map(h => h.ticker).filter(t => t))];
                if (tickers.length === 0) return;
                
                const res = await fetch('/api/valuation', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ tickers })
                });
                
                if (res.ok) {
                    const data = await res.json();
                    if (data.success && data.valuation) {
                        valuationData = data.valuation;
                        SS('valuationData', valuationData);
                        await persistAppStatePatch({ valuationData });
                        renderHoldingsEditor();
                    }
                }
            } catch (e) {
                console.error("Error fetching valuation metrics:", e);
            } finally {
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = '<i class="ph ph-chart-line-up"></i> Odswiez wyceny 333';
                }
            }
        }
        window.fetchValuationMetrics = fetchValuationMetrics;

        function getBrokerFreeCash() {
            return {
                usd: parseFloat(document.getElementById('in-free-usd')?.value) || 0,
                eur: parseFloat(document.getElementById('in-free-eur')?.value) || 0,
                pln: parseFloat(document.getElementById('in-free-pln')?.value) || 0,
                ike: parseFloat(document.getElementById('in-free-ike')?.value) || 0,
                tr: parseFloat(document.getElementById('in-free-tr')?.value) || 0,
                xtb_card: parseFloat(document.getElementById('in-xtb-card')?.value) || 0,
            };
        }

        /** Wolne środki na kontach XTB/TR (nie bank), w PLN. */
        function getBrokerFreeCashPln(d) {
            return (d.free_usd || 0) * (d.usdpln || 1)
                + (d.free_eur || 0) * (d.eurpln || 1)
                + (d.free_pln || 0)
                + (d.free_ike || 0)
                + (d.free_tr || 0)
                + (d.xtb_card || 0) * (d.usdpln || 1);
        }

        function pickSnapOrLiveFree(snap, liveD, key, isLatest) {
            if (snap && snap[key] !== undefined && snap[key] !== null) {
                const n = Number(snap[key]);
                return Number.isFinite(n) ? n : 0;
            }
            if (isLatest && liveD) {
                const n = Number(liveD[key]);
                return Number.isFinite(n) ? n : 0;
            }
            return 0;
        }

        function getSnapshotFreeFunds(snap, liveD, isLatest) {
            return {
                usd: pickSnapOrLiveFree(snap, liveD, 'free_usd', isLatest),
                eur: pickSnapOrLiveFree(snap, liveD, 'free_eur', isLatest),
                pln: pickSnapOrLiveFree(snap, liveD, 'free_pln', isLatest),
                ike: pickSnapOrLiveFree(snap, liveD, 'free_ike', isLatest),
                tr: pickSnapOrLiveFree(snap, liveD, 'free_tr', isLatest),
                card: pickSnapOrLiveFree(snap, liveD, 'xtb_card', isLatest),
                usdpln: (snap && Number(snap.usdpln) > 0) ? Number(snap.usdpln) : ((liveD && liveD.usdpln) || 1),
                eurpln: (snap && Number(snap.eurpln) > 0) ? Number(snap.eurpln) : ((liveD && liveD.eurpln) || 1),
            };
        }

        function buildFreeFundsCashLinesHtml(ff) {
            const extras = [];
            if (ff.eur > 0) extras.push(`Free EUR: ${fmtRaw(ff.eur)} €`);
            if (ff.ike > 0) extras.push(`IKE: ${fmtRaw(ff.ike)} PLN`);
            if (ff.card > 0) extras.push(`Karta: ${fmtRaw(ff.card)} $`);
            if (ff.tr > 0) extras.push(`TR free: ${fmtRaw(ff.tr)} PLN`);
            const extraHtml = extras.length
                ? `<div style="font-size:0.65rem;color:var(--muted);margin-top:1px;">${extras.join(' · ')}</div>`
                : '';
            return `<div style="font-size:0.68rem;color:var(--cyan);margin-top:3px;line-height:1.35;">
                <div>Free USD: ${fmtRaw(ff.usd)} $ <span style="color:var(--muted);">(${fmt(ff.usd * ff.usdpln)} PLN)</span></div>
                <div>Free PLN: ${fmt(ff.pln)} PLN</div>
                ${extraHtml}
            </div>`;
        }

        function buildFreeFundsTooltipSectionHtml(ff) {
            const extraRows = [];
            if (ff.eur > 0) {
                extraRows.push(`<div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.75rem;"><span style="color:var(--muted);">Free EUR:</span><span>${fmtRaw(ff.eur)} € (${fmt(ff.eur * ff.eurpln)} PLN)</span></div>`);
            }
            if (ff.ike > 0) {
                extraRows.push(`<div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.75rem;"><span style="color:var(--muted);">Free IKE:</span><span>${fmt(ff.ike)} PLN</span></div>`);
            }
            if (ff.card > 0) {
                extraRows.push(`<div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.75rem;"><span style="color:var(--muted);">Karta XTB:</span><span>${fmtRaw(ff.card)} $ (${fmt(ff.card * ff.usdpln)} PLN)</span></div>`);
            }
            if (ff.tr > 0) {
                extraRows.push(`<div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.75rem;"><span style="color:var(--muted);">Free TR:</span><span>${fmt(ff.tr)} PLN</span></div>`);
            }
            return `<div style="margin-top:8px;padding-top:6px;border-top:1px solid var(--border);">
                <div style="font-size:0.65rem;color:var(--muted);text-transform:uppercase;margin-bottom:4px;">Free funds (w XTB, poza Stock P/L)</div>
                <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.75rem;">
                    <span style="color:var(--muted);">Free USD:</span>
                    <span style="font-weight:600;color:var(--cyan);">${fmtRaw(ff.usd)} $ (${fmt(ff.usd * ff.usdpln)} PLN)</span>
                </div>
                <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.75rem;">
                    <span style="color:var(--muted);">Free PLN:</span>
                    <span style="font-weight:600;color:var(--cyan);">${fmt(ff.pln)} PLN</span>
                </div>
                ${extraRows.join('')}
            </div>`;
        }

        /** Gotówka poza brokerem (konto bankowe). */
        function getLiquidCashPln(d) {
            return (d.cash || 0) + (d.cash_usd || 0) * (d.usdpln || 1) + (d.cash_eur || 0) * (d.eurpln || 1);
        }

        function getInvestmentAnchor() {
            const anchor = LS('investment_anchor', null);
            if (anchor && anchor.investment) {
                // Migrate legacy default 41416.43 -> Money Manager SSOT 45416.43 (2026-10-11)
                if (Math.abs(anchor.investment - 41416.43) < 0.20) {
                    anchor.investment = 45416.43;
                    SS('investment_anchor', anchor);
                // Heal slight grosze drift from previous dynamic FX bug
                } else if (Math.abs(anchor.investment - 45416.43) < 0.20 && Math.abs(anchor.investment - 45416.43) > 0.001) {
                    anchor.investment = 45416.43;
                    SS('investment_anchor', anchor);
                }
            }
            return anchor;
        }

        function setInvestmentAnchor(d, investmentOverride) {
            const inv = (investmentOverride !== undefined && investmentOverride !== null && investmentOverride > 0)
                ? investmentOverride
                : ((d && d.investment > 0) ? d.investment : (parseFloat(document.getElementById('in-investment')?.value) || 45416.43));
            const anchor = {
                investment: inv,
                cash: d.cash ?? 0,
                cash_usd: d.cash_usd ?? 0,
                cash_eur: d.cash_eur ?? 0,
                free_usd: d.free_usd ?? 0,
                free_eur: d.free_eur ?? 0,
                free_pln: d.free_pln ?? 0,
                free_ike: d.free_ike ?? 0,
                free_tr: d.free_tr ?? 0,
                usdpln: d.usdpln ?? 1,
                eurpln: d.eurpln ?? 1,
                ts: Date.now()
            };
            SS('investment_anchor', anchor);
            return anchor;
        }

        /** Ustaw punkt odniesienia po sync XTB (free cash ze statementów). */
        function setInvestmentAnchorFromSync(data) {
            const d = getInputs();
            setInvestmentAnchor({
                ...d,
                free_usd: data.free_usd ?? d.free_usd,
                free_eur: data.free_eur ?? d.free_eur,
                free_pln: data.free_pln ?? d.free_pln,
                free_ike: data.free_ike ?? d.free_ike
            }, data.investment);
        }

        function anchorInvestmentBaseline() {
            setInvestmentAnchor(getInputs());
            updateInvestmentDisplay();
        }
        window.anchorInvestmentBaseline = anchorInvestmentBaseline;

        /**
         * Netto wpłacone u brokera (jak Money Manager): bazowe wpłaty ze statementów
         * + przelew bank→XTB (spadek liquid cash + wzrost free cash)
         * + wpłata zewnętrzna (wzrost free bez banku)
         * − wypłata do banku (spadek free + wzrost liquid)
         * Kupno akcji z free cash NIE zmienia tej kwoty.
         * Wycena walut obcych (free_usd/cash_usd) używa stałego kursu z momentu anchoru,
         * aby wahania FX nie zmieniały kwoty zainwestowanej (kosztu historycznego).
         */
        // --- Wplaty netto XTB: SSOT = Money Manager XTB ledger (2026-11-22) ---
        // GET /api/xtb_invested -> money_manager_invested.get_xtb_ledger_pln (server).
        // Cached in memory + localStorage (cc_mm_xtb_ledger), so sync callers
        // (snapshot modal, display) get the ledger value without waiting.
        let _mmXtbLedger = null;
        function getMmXtbLedgerPln() {
            const c = _mmXtbLedger || LS('mm_xtb_ledger', null);
            const v = c ? Number(c.value) : NaN;
            return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null;
        }
        async function refreshMmXtbLedger(timeoutMs) {
            try {
                const res = await fetchJson('/api/xtb_invested', {}, timeoutMs || 4000);
                const v = res && res.success ? Number(res.xtb_ledger_pln) : NaN;
                if (Number.isFinite(v) && v > 0) {
                    _mmXtbLedger = { value: Math.round(v * 100) / 100, filename: res.filename || '', ts: Date.now() };
                    SS('mm_xtb_ledger', _mmXtbLedger);
                    return _mmXtbLedger.value;
                }
            } catch (e) { /* offline / no MM export -> fallback heuristic below */ }
            return null;
        }
        window.refreshMmXtbLedger = refreshMmXtbLedger;
        window.getMmXtbLedgerPln = getMmXtbLedgerPln;

        function getNetBrokerInvestedPln(d) {
            // SSOT: Money Manager XTB ledger (exact PLN paid). The anchor
            // heuristic below is only a fallback when no ledger is available
            // (it counted free-cash increases such as dividends as deposits:
            // 45 449,25 vs 45 416,43).
            const mmLedger = getMmXtbLedgerPln();
            if (mmLedger) return mmLedger;
            const anchor = getInvestmentAnchor();
            const base = (anchor && Number.isFinite(anchor.investment) && anchor.investment > 0)
                ? anchor.investment
                : (d.investment || 45416.43);
            if (!anchor) return Math.round(base * 100) / 100;

            const fxUsd = anchor.usdpln || d.usdpln || 1;
            const fxEur = anchor.eurpln || d.eurpln || 1;

            const freeNow = (d.free_usd || 0) * fxUsd
                + (d.free_eur || 0) * fxEur
                + (d.free_pln || 0)
                + (d.free_ike || 0)
                + (d.free_tr || 0)
                + (d.xtb_card || 0) * fxUsd;
            const freeAnch = (anchor.free_usd || 0) * fxUsd
                + (anchor.free_eur || 0) * fxEur
                + (anchor.free_pln || 0)
                + (anchor.free_ike || 0)
                + (anchor.free_tr || 0)
                + (anchor.xtb_card || 0) * fxUsd;

            const liqNow = (d.cash || 0) + (d.cash_usd || 0) * fxUsd + (d.cash_eur || 0) * fxEur;
            const liqAnch = (anchor.cash || 0) + (anchor.cash_usd || 0) * fxUsd + (anchor.cash_eur || 0) * fxEur;

            const freeUp = Math.max(0, freeNow - freeAnch);
            const freeDown = Math.max(0, freeAnch - freeNow);
            const liqUp = Math.max(0, liqNow - liqAnch);
            const liqDown = Math.max(0, liqAnch - liqNow);

            const deposits = Math.min(freeUp, liqDown) + Math.max(0, freeUp - liqDown);
            const withdrawals = Math.min(freeDown, liqUp);

            return Math.round((base + deposits - withdrawals) * 100) / 100;
        }

        function updateInvestmentDisplay() {
            const d = getInputs();
            const net = getNetBrokerInvestedPln(d);
            const anchor = getInvestmentAnchor();
            const netEl = document.getElementById('netBrokerInvested');
            const deltaEl = document.getElementById('netBrokerInvestedDelta');
            const analEl = document.getElementById('xtbAnalInvest');
            if (netEl) netEl.textContent = fmt(net) + ' PLN';
            if (analEl) analEl.textContent = fmt(net) + ' PLN';
            if (deltaEl && anchor) {
                const manual = net - (anchor.investment || 0);
                if (Math.abs(manual) >= 0.01) {
                    const sign = manual >= 0 ? '+' : '';
                    deltaEl.textContent = `${sign}${fmt(manual)} PLN od ostatniego syncu (przelewy bank↔XTB)`;
                    deltaEl.style.display = 'block';
                } else {
                    deltaEl.textContent = '';
                    deltaEl.style.display = 'none';
                }
            }
            updateFreeFundsBreakdown(d);
        }

        function updateFreeFundsBreakdown(d = getInputs()) {
            const breakdownEl = document.getElementById('freeFundsBreakdown');
            const totalEl = document.getElementById('freeFundsTotal');
            if (!breakdownEl || !totalEl) return;

            const ingPln = Number.isFinite(d.cash) ? d.cash : 0;
            const xtbPln = Number.isFinite(d.free_pln) ? d.free_pln : 0;
            const xtbUsd = Number.isFinite(d.free_usd) ? d.free_usd : 0;
            const xtbEur = Number.isFinite(d.free_eur) ? d.free_eur : 0;
            const xtbIke = Number.isFinite(d.free_ike) ? d.free_ike : 0;
            const trFree = Number.isFinite(d.free_tr) ? d.free_tr : 0;
            const usdpln = Number.isFinite(d.usdpln) ? d.usdpln : 0;
            const eurpln = Number.isFinite(d.eurpln) ? d.eurpln : 0;
            const xtbUsdPln = xtbUsd * usdpln;
            const xtbEurPln = xtbEur * eurpln;
            const total = ingPln + xtbPln + xtbUsdPln + xtbEurPln + xtbIke + trFree;

            breakdownEl.innerHTML = `
                ING bank (PLN): <span style="color:var(--cyan);">${fmt(ingPln)} PLN</span><br>
                XTB free PLN: <span style="color:var(--cyan);">${fmt(xtbPln)} PLN</span><br>
                XTB free USD: <span style="color:var(--cyan);">${fmt(xtbUsd)} $</span>
                <span style="color:var(--muted);">(kurs ${usdpln.toFixed(4)} =&gt; ${fmt(xtbUsdPln)} PLN)</span><br>
                ${xtbEur > 0 ? `XTB free EUR: <span style="color:var(--cyan);">${fmt(xtbEur)} €</span> <span style="color:var(--muted);">(=&gt; ${fmt(xtbEurPln)} PLN)</span><br>` : ''}
                ${xtbIke > 0 ? `XTB free IKE: <span style="color:var(--cyan);">${fmt(xtbIke)} PLN</span><br>` : ''}
                Trade Republic free: <span style="color:var(--yellow);">${fmt(trFree)} PLN</span>
            `;
            totalEl.textContent = `${fmt(total)} PLN`;
            totalEl.title = `ING + free XTB + free TR = ${fmt(total)} PLN`;
            updateWaterfallDisplay(d);
        }

        function updateWaterfallDisplay(d = getInputs()) {
            const surplusEl = document.getElementById('waterfallSurplusDisp');
            const hintEl = document.getElementById('waterfallHint');
            if (!surplusEl) return;
            const ingPln = Number.isFinite(d.cash) ? d.cash : 0;
            const buffer = 0;
            const bankobranieFloat = 0;
            const surplus = Math.max(0, ingPln - buffer);
            const afterFloat = Math.max(0, ingPln - bankobranieFloat);
            surplusEl.textContent = `${fmt(surplus)} PLN`;
            surplusEl.style.color = surplus > 0 ? 'var(--green)' : 'var(--muted)';
            if (hintEl) {
                hintEl.innerHTML = `Reguła PRINCIPLES (Barbell Growth 2.0): Bufor = <strong>0 PLN</strong>, Pływak bankobrania = <strong>0 PLN</strong> (dostępne <strong>${fmt(surplus)} PLN</strong> w ING; przed przelewem zostaw 1 mc rachunków DS4+dieta, na 01.01.2027: <strong>1 478,27 PLN</strong>).`;
            }
        }

        function formatXtbAccountSub(total, freeCash, unit = 'PLN') {
            const market = Math.max(0, total - freeCash);
            return `<div class="mc-sub" style="font-size:0.72rem;color:var(--muted);line-height:1.35;">
                Wolne: <span style="color:var(--cyan);">${fmt(freeCash)}</span>
                · Pozycje: <span style="color:var(--text);">${fmt(market)}</span> ${unit}
            </div>`;
        }

        function renderXtbSyncData(data, isStartup = false) {
            setXtbBrokerEquity(data);
            const profileLocked = getCashProfile().locked;
            // Startup only restores tax/analysis UI - never clobber manual free-cash inputs.
            // Manual sync may update free cash unless cashProfile is locked.
            if (!isStartup) {
                if (!profileLocked) {
                    if (data.free_usd !== undefined) document.getElementById('in-free-usd').value = data.free_usd;
                    if (data.free_eur !== undefined) document.getElementById('in-free-eur').value = data.free_eur;
                    if (data.free_pln !== undefined) document.getElementById('in-free-pln').value = data.free_pln;
                    if (data.free_ike !== undefined && document.getElementById('in-free-ike')) {
                        document.getElementById('in-free-ike').value = data.free_ike;
                    }
                }
                // When locked, keep all free-cash fields as manual SSOT (app_state / user inputs).
                if (profileLocked) applyCashProfile();
            }
            if (data.investment !== undefined && !isStartup) {
                document.getElementById('in-investment').value = data.investment;
            }
            if (data.investment !== undefined) {
                if (!isStartup || !getInvestmentAnchor()) {
                    setInvestmentAnchorFromSync(data);
                }
            }

            const free = getBrokerFreeCash();
            updateInvestmentDisplay();
            // Update XTB Sync Analysis UI
            const elSummary = document.getElementById('xtbAnalysisSummary');
            if (elSummary) {
                elSummary.style.display = 'block';
                document.getElementById('xtbAnalUSD').textContent = fmt(data.free_usd ?? free.usd) + ' $';
                document.getElementById('xtbAnalEUR').textContent = fmt(data.free_eur ?? free.eur) + ' €';
                document.getElementById('xtbAnalPLN').textContent = `${fmt(free.pln)} · IKE: ${fmt(free.ike)}`;
                
                const holdingsCount = data.holdings ? data.holdings.length : 0;
                document.getElementById('xtbAnalHoldingsCount').textContent = `${holdingsCount} positions`;
                
                const holdingsList = data.holdings ? data.holdings.map(h => `${h.ticker} (${h.shares} @ ${h.avg_price})`).join(', ') : 'None';
                document.getElementById('xtbAnalHoldingsList').textContent = holdingsList;
                
                const timeStr = data.timestamp ? data.timestamp : new Date().toLocaleString('pl-PL');
                document.getElementById('xtbAnalTime').textContent = timeStr;
                
                const filesStr = data.processed_files && data.processed_files.length > 0 ? data.processed_files.join(', ') : 'XTB XLSX Statements';
                document.getElementById('xtbAnalFiles').textContent = filesStr;
            }
            
            // Only update active rate inputs on manual sync, not during startup restoration
            if (!isStartup && data.fx) {
                if (data.fx.usd_pln !== undefined) document.getElementById('in-usdpln').value = data.fx.usd_pln;
                if (data.fx.eur_pln !== undefined) document.getElementById('in-eurpln').value = data.fx.eur_pln;
            }
            
            // Render Tax History
            if (data.tax_history && data.tax_history.length > 0) {
                const tbody = document.getElementById('taxHistoryBody');
                if (tbody) {
                    tbody.innerHTML = '';
                    let totalTax = 0;
                    const taxOverrides = LS('taxOverrides', {});
                    
                    data.tax_history.forEach(row => {
                        const tr = document.createElement('tr');
                        
                        const actualTax = taxOverrides[row.year] !== undefined ? taxOverrides[row.year] : row.tax_owed;
                        
                        const shieldAddedStr = row.shield_added > 0 ? `<span class="text-green">+${row.shield_added.toFixed(2)} PLN</span>` : '-';
                        const shieldUsedStr = row.shield_used > 0 ? `<span class="text-red">-${row.shield_used.toFixed(2)} PLN</span>` : '-';
                        const availableShieldStr = row.available_shield > 0 ? `<span style="color:var(--cyan);font-weight:bold;">${row.available_shield.toFixed(2)} PLN</span>` : '0.00 PLN';
                        
                        const taxInputHTML = `<input type="number" class="tax-override-input" data-year="${row.year}" value="${actualTax.toFixed(2)}" step="0.01" style="width:80px;text-align:right;background:transparent;border:1px dashed var(--purple);color:var(--purple);font-weight:bold;padding:2px;" onchange="saveTaxOverride(${row.year}, this.value)"> PLN`;
                        
                        tr.innerHTML = `
                            <td>${row.year}</td>
                            <td style="text-align:right;" class="${row.capital_gains >= 0 ? 'text-green' : 'text-red'}">${row.capital_gains >= 0 ? '+' : ''}${row.capital_gains.toFixed(2)} PLN</td>
                            <td style="text-align:right;color:var(--yellow);">${row.dividends > 0 ? '+' : ''}${row.dividends.toFixed(2)} PLN</td>
                            <td style="text-align:right;">${shieldAddedStr}</td>
                            <td style="text-align:right;">${shieldUsedStr}</td>
                            <td style="text-align:right;background:rgba(167,139,250,0.05);">${taxInputHTML}</td>
                            <td style="text-align:right;background:rgba(34,211,238,0.05);">${availableShieldStr}</td>
                        `;
                        tbody.appendChild(tr);
                        totalTax += actualTax;
                    });
                    
                    const sumTr = document.createElement('tr');
                    sumTr.style.borderTop = '2px solid var(--border)';
                    sumTr.innerHTML = `
                        <td colspan="5" style="text-align:right;font-weight:bold;padding-top:12px;">Total Tax Owed/Paid:</td>
                        <td style="text-align:right;font-weight:bold;color:var(--purple);padding-top:12px;" id="totalTaxOwedDisp">${totalTax.toFixed(2)} PLN</td>
                        <td></td>
                    `;
                    tbody.appendChild(sumTr);
                }
            }
            
            // Render Detailed Trades
            const tradesContainer = document.getElementById('xtbTradesContainer');
            const tradesBody = document.getElementById('xtbTradesBody');
            if (tradesContainer && tradesBody) {
                if (data.closed_positions && data.closed_positions.length > 0) {
                    tradesContainer.style.display = 'block';
                    tradesBody.innerHTML = '';
                    
                    // Sort trades: latest close time first
                    const sortedTrades = [...data.closed_positions].sort((a, b) => b.date.localeCompare(a.date));
                    
                    sortedTrades.forEach(t => {
                        const tr = document.createElement('tr');
                        tr.style.borderBottom = '1px solid rgba(255,255,255,0.03)';
                        
                        const typeClass = t.type.toLowerCase().includes('sell') || t.type.toLowerCase().includes('sale') ? 'text-orange' : 'text-green';
                        const profitClass = t.net_profit >= 0 ? 'text-green' : 'text-red';
                        const totalFees = (t.commission || 0) + (t.swap || 0);
                        
                        let currencySymbol = '';
                        if (t.subaccount === 'USD') currencySymbol = ' $';
                        else if (t.subaccount === 'EUR') currencySymbol = ' €';
                        else currencySymbol = ' PLN';

                        tr.innerHTML = `
                            <td style="padding: 6px 4px; color: var(--muted);">${t.date}</td>
                            <td style="padding: 6px 4px; font-weight: 600;">${t.symbol}</td>
                            <td style="padding: 6px 4px;" class="${typeClass}">${t.type}</td>
                            <td style="padding: 6px 4px; text-align: right;">${t.volume.toFixed(4)}</td>
                            <td style="padding: 6px 4px; text-align: right;">${fmt(t.open_price)}${currencySymbol}</td>
                            <td style="padding: 6px 4px; text-align: right;">${fmt(t.close_price)}${currencySymbol}</td>
                            <td style="padding: 6px 4px; text-align: right; color: var(--muted);">${totalFees !== 0 ? fmt(totalFees) + currencySymbol : '-'}</td>
                            <td style="padding: 6px 4px; text-align: right;" class="${t.profit >= 0 ? 'text-green' : 'text-red'}">${t.profit >= 0 ? '+' : ''}${fmt(t.profit)}${currencySymbol}</td>
                            <td style="padding: 6px 4px; text-align: right; font-weight: bold;" class="${profitClass}">${t.net_profit >= 0 ? '+' : ''}${fmt(t.net_profit)}${currencySymbol}</td>
                            <td style="padding: 6px 4px; text-align: center;"><span class="badge" style="font-size: 0.6rem; padding: 2px 5px; background: rgba(255,255,255,0.08); border-radius: 4px; color: var(--muted);">${t.subaccount}</span></td>
                        `;
                        tradesBody.appendChild(tr);
                    });
                } else {
                    tradesContainer.style.display = 'none';
                }
            }
        }

        async function syncXTB() {
            const btn = document.getElementById('btnSyncXTB');
            const statusEl = document.getElementById('holdingsStatus');
            btn.disabled = true;
            btn.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> Synchronizacja...';
            
            try {
                if (!window.location.protocol.startsWith('http')) {
                    throw new Error('Must run via HTTP server');
                }
                
                const res = await fetch('/api/xtb_sync', { method: 'POST' });
                const data = await res.json();
                
                if (!data.success) throw new Error(data.error || 'Sync failed');
                
                renderXtbSyncData(data, false);
                
                // Reload holdings from server to get merged statement holdings
                await loadPersistedHoldings();
                
                // Trigger recalculation
                recalcFromHoldings();
                
                statusEl.textContent = 'Zsynchronizowano XTB, inwestycje i historie podatkowa';
                statusEl.style.color = 'var(--blue)';
                setTimeout(() => statusEl.textContent = '', 3000);
            } catch (e) {
                console.error('XTB Sync Error:', e);
                statusEl.textContent = 'Blad synchronizacji XTB: ' + e.message;
                statusEl.style.color = 'var(--red)';
            } finally {
                btn.disabled = false;
                btn.innerHTML = '<i class="ph ph-files"></i> Synchronizuj XTB';
            }
        }

        // Pelny auto-sync XTB jednym klikiem (v1.5.0).
        // UWAGA: strona nie moze wyslac Ctrl+2 do chrome przegladarki ani wywolac
        // Bitwarden - syntetyczne KeyboardEvent nie przelaczaja tabow (sandbox).
        // Zamiast tego: otwieramy xStation w nowej karcie, logowanie robisz Ty
        // (Bitwarden odblokowany przez Ciebie), Tampermonkey sam sczytuje
        // Total value + POST na localhost, a my czekamy na swiezy sync i
        // wywolujemy istniejacy saveSnapshot(). Bez hasel w kodzie.
        async function fullAutoXtbSync() {
            const btn = document.getElementById('btnFullAutoXtb');
            const statusEl = document.getElementById('holdingsStatus');
            const setStatus = (msg, color) => {
                if (statusEl) {
                    statusEl.textContent = msg;
                    if (color) statusEl.style.color = color;
                }
            };
            if (btn) {
                btn.disabled = true;
                btn.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> Czekam na xStation...';
            }
            try {
                if (!window.location.protocol.startsWith('http')) {
                    throw new Error('Must run via HTTP server (localhost:8000)');
                }
                // Baseline: znacznik czasu ostatniego live sync, zeby wykryc NOWY odczyt.
                let baselineAt = 0;
                try {
                    const before = await fetchJson('/api/xtb_live_status', {}, 4000);
                    baselineAt = Date.parse(before?.timestamp || '') || 0;
                } catch (e) {
                    console.warn('Full auto-sync baseline check:', e);
                }
                // Otworz xStation w nowej karcie (zamiast Ctrl+2 - strona nie moze
                // sterowac tabami przegladarki). Flaga fable_autosync mowi
                // Tampermonkey, zeby zrobil natychmiastowy sync po zaladowaniu.
                // Znacznik t wymusza pelne przeladowanie karty przy ponownym kliku.
                const xtbUrl = 'https://xstation5.xtb.com/?fable_autosync=1&t=' + Date.now();
                const xtbWin = window.open(xtbUrl, 'fable_xtb_sync');
                if (!xtbWin) {
                    throw new Error('Popup zablokowany - zezwol na wyskakujace okna dla localhost');
                }
                setStatus('xStation otwarte - zaloguj sie (Bitwarden), czekam na live sync...', 'var(--blue)');
                // Polling max ~120 s. Pakiet multi-kontowy (subaccounts z Sync all)
                // wygrywa od razu; pojedynczy akceptujemy po 45 s oczekiwania.
                const POLL_MS = 3000;
                const MAX_TRIES = 40;
                const MULTI_WAIT_MS = 45000;
                let fresh = null;
                let freshSingle = null;
                let singleSince = 0;
                for (let i = 0; i < MAX_TRIES; i++) {
                    await new Promise(r => setTimeout(r, POLL_MS));
                    // Przerwij jesli uzytkownik zamknal karte xStation.
                    if (xtbWin.closed) {
                        if (freshSingle && !fresh) fresh = freshSingle;
                        else setStatus('Karta xStation zamknieta - przerywam.', 'var(--muted)');
                        break;
                    }
                    let st = null;
                    try {
                        st = await fetchJson('/api/xtb_live_status', {}, 4000);
                    } catch (e) {
                        continue;
                    }
                    const at = Date.parse(st?.timestamp || '') || 0;
                    if (st && st.success && st.has_live && at > baselineAt && Number.isFinite(st.equity_pln)) {
                        if (st.subaccounts && st.subaccounts.length > 0) {
                            fresh = st;
                            break;
                        }
                        if (!freshSingle) {
                            freshSingle = st;
                            singleSince = Date.now();
                            setStatus('Sync z 1 widoku, czekam na reszte kont...', 'var(--blue)');
                        } else {
                            freshSingle = st;
                            if (Date.now() - singleSince > MULTI_WAIT_MS) {
                                fresh = freshSingle;
                                break;
                            }
                        }
                        continue;
                    }
                    setStatus(`Czekam na live sync z xStation... (${i + 1}/${MAX_TRIES})`, 'var(--blue)');
                }
                if (!fresh && freshSingle) fresh = freshSingle;
                if (!fresh) {
                    setStatus('Brak swiezego sync z xStation (120 s). Zaloguj sie i kliknij Sync w widgetcie.', 'var(--red)');
                    if (typeof showToast === 'function') showToast('Brak swiezego sync z xStation.', 'warning');
                    return;
                }
                // Mamy swiezy odczyt - przelicz i zapisz snapshot istniejaca sciezka.
                // saveSnapshot() sam dociaga /api/xtb_live_status przed zapisem.
                setStatus(`Sync OK (~${Math.round(fresh.equity_pln).toLocaleString('pl-PL')} zl${fresh.subaccounts && fresh.subaccounts.length ? `, ${fresh.subaccounts.length} kont` : ''}), zapisuje snapshot...`, 'var(--blue)');
                try {
                    if (fresh.positions && fresh.positions.length) setBrokerPositions(fresh.positions, fresh.timestamp, fresh.subaccounts);
                } catch (e) { console.warn('broker positions:', e); }
                try { await loadPersistedHoldings(); } catch (e) { console.warn('holdings reload:', e); }
                try { recalcFromHoldings(); } catch (e) { console.warn('recalc:', e); }
                await saveSnapshot();
                try { window.focus(); } catch (e) {}
                try { if (xtbWin && !xtbWin.closed) xtbWin.close(); } catch (e) {}
                setStatus('Pelny auto-sync zakonczony - snapshot zapisany.', 'var(--green)');
                if (typeof showToast === 'function') showToast('Pelny auto-sync XTB zakonczony.', 'success');
            } catch (e) {
                console.error('Full auto-sync Error:', e);
                setStatus('Blad auto-sync: ' + e.message, 'var(--red)');
            } finally {
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = '<i class="ph ph-lightning"></i> Pelny auto-sync XTB';
                }
                setTimeout(() => { if (statusEl) statusEl.textContent = ''; }, 5000);
            }
        }

        async function saveTaxOverride(year, val) {
            const overrides = LS('taxOverrides', {});
            if (val === '' || isNaN(val)) {
                delete overrides[year];
            } else {
                overrides[year] = parseFloat(val);
            }
            SS('taxOverrides', overrides);
            
            try {
                await persistAppStatePatch({ taxOverrides: overrides });
            } catch (e) {
                console.warn('Tax override persist error:', e);
            }
            
            // Recalculate total immediately without fetching from API
            let total = 0;
            document.querySelectorAll('.tax-override-input').forEach(inp => {
                total += parseFloat(inp.value) || 0;
            });
            const totalEl = document.getElementById('totalTaxOwedDisp');
            if (totalEl) totalEl.textContent = total.toFixed(2) + ' PLN';
        }

        function recalcFromHoldings(opts) {
            opts = opts || {};
            const d = getInputs();
            const fx = {
                usdpln: d.usdpln || 1,
                eurpln: d.eurpln || 1,
                usdpln_net: d.usdpln_net || d.usdpln || 1,
                eurpln_net: d.eurpln_net || d.eurpln || 1
            };

            let accTR = 0;
            let stocks = [];

            holdingsDb.forEach(h => {
                const v = valueHoldingPln(h, fx);
                if (!v.ok && !(h.shares > 0)) return;
                stocks.push({
                    ticker: h.ticker, shares: h.shares, price: v.price,
                    currency: v.costCurrency, price_currency: v.priceCurrency, subaccount: h.subaccount, tech: h.tech,
                    quality: h.quality || '--',
                    native_value: v.nativeValue, pln_value: v.plnValueNetFx, pln_value_brutto: v.plnValue,
                    cost_basis: v.costBasis, cost_basis_pln: v.costBasisPln,
                    cost_basis_reliable: v.costBasisReliable !== false,
                    cost_basis_note: v.costBasisNote || '',
                    profit: v.profit, profit_pln: v.profitPln, profit_pct: v.profitPct,
                    broker: getBrokerFor(h.ticker, h.subaccount, xtbBrokerLoginCcy)
                });

                const sub = String(h.subaccount || '').toUpperCase();
                if (sub === 'TRADE REPUBLIC') accTR += v.plnValue;
            });

            const freeTr = parseFloat(document.getElementById('in-free-tr')?.value) || 0;
            accTR += freeTr;

            const xtbAcc = syncXtbAccountInputs(d);
            document.getElementById('in-tr').value = accTR.toFixed(2);

            const synthData = {
                accounts: { usd: xtbAcc.usd, eur: xtbAcc.eur, pln: xtbAcc.pln, ike: xtbAcc.ike, trade_republic: accTR, xtb_card: d.xtb_card || 0 },
                usd_pln: fx.usdpln, eur_pln: fx.eurpln,
                stocks: stocks,
                concentration: buildConcentration(stocks)
            };
            updateSectorWatchdog(stocks);

            if (!opts.skipRender) {
                renderDetailedPortfolio(synthData);
            } else {
                window._portfolioNeedsRender = true;
            }
            if (!opts.skipCalc) {
                if (opts.immediate) calcImmediate({ heavy: false });
                else calc();
            }
        }

        function updateSectorWatchdog(stocks) {
            const badgeEl = document.getElementById('sectorWatchdogBadge');
            const gapEl = document.getElementById('sectorWatchdogGap');
            const techLabelEl = document.getElementById('techPctLabel');
            const nonTechLabelEl = document.getElementById('nonTechPctLabel');
            const barFillEl = document.getElementById('techBarFill');
            const hintEl = document.getElementById('sectorWatchdogRuleHint');
            if (!badgeEl || !stocks) return;

            let techVal = 0;
            let nonTechVal = 0;
            stocks.forEach(s => {
                const val = s.pln_value || 0;
                if (s.tech) techVal += val;
                else nonTechVal += val;
            });
            const totalStockVal = techVal + nonTechVal;
            if (totalStockVal <= 0) {
                if (techLabelEl) techLabelEl.textContent = 'Tech: 0.0%';
                if (nonTechLabelEl) nonTechLabelEl.textContent = 'Non-Tech: 0.0%';
                if (barFillEl) barFillEl.style.width = '0%';
                badgeEl.textContent = 'Brak pozycji';
                badgeEl.style.background = 'rgba(255,255,255,0.1)';
                badgeEl.style.color = 'var(--muted)';
                badgeEl.style.borderColor = 'var(--border)';
                if (gapEl) gapEl.textContent = '';
                return;
            }

            const techPct = (techVal / totalStockVal) * 100;
            const nonTechPct = (nonTechVal / totalStockVal) * 100;

            if (techLabelEl) techLabelEl.textContent = `Tech: ${techPct.toFixed(1)}% (${fmt(techVal)} PLN)`;
            if (nonTechLabelEl) nonTechLabelEl.textContent = `Non-Tech: ${nonTechPct.toFixed(1)}% (${fmt(nonTechVal)} PLN)`;
            if (barFillEl) barFillEl.style.width = `${Math.min(100, Math.max(0, techPct))}%`;

            if (techPct > 65.0) {
                const gapPln = Math.max(0, techVal / 0.65 - totalStockVal);
                badgeEl.textContent = '🔒 ZAKAZ ZAKUPÓW TECH (Tech > 65%)';
                badgeEl.style.background = 'rgba(239,68,68,0.2)';
                badgeEl.style.color = '#ef4444';
                badgeEl.style.borderColor = 'rgba(239,68,68,0.5)';
                if (gapEl) gapEl.innerHTML = `Luka do 65%: kup <strong style="color:var(--purple);">${fmt(gapPln)} PLN</strong> w Non-Tech`;
                if (hintEl) {
                    hintEl.innerHTML = `<span style="color:#ef4444;font-weight:600;">Reguła PRINCIPLES (Barbell 2.0):</span> Udział Tech wynosi <strong>${techPct.toFixed(1)}%</strong> (&gt;65%). <strong>Nowa złotówka musi iść w Non-Tech/Non-AI</strong> (sprawdź też AI+PWR &le; 70%).`;
                }
            } else {
                const roomPln = Math.max(0, (0.65 * totalStockVal - techVal) / 0.35);
                badgeEl.textContent = '✅ TECH W LIMICIE (Barbell 2.0: ≤ 65%)';
                badgeEl.style.background = 'rgba(16,185,129,0.2)';
                badgeEl.style.color = 'var(--green)';
                badgeEl.style.borderColor = 'rgba(16,185,129,0.5)';
                if (gapEl) gapEl.innerHTML = `Miejsce w Tech do 65%: <strong style="color:var(--green);">${fmt(roomPln)} PLN</strong>`;
                if (hintEl) {
                    hintEl.innerHTML = `<span style="color:var(--green);font-weight:600;">Reguła zachowana (Barbell 2.0):</span> Udział Tech wynosi ${techPct.toFixed(1)}% (&le; 65%). Sprawdź też AI+PWR (&le; 70%), Zdrowie (&le; 25%) i Rule 11 (&le; 20%/spółka).`;
                }
            }
        }

        function buildConcentration(stocks) {
            const agg = {};
            stocks.forEach(s => { agg[s.ticker] = (agg[s.ticker] || 0) + s.pln_value; });
            const nameMap = { 'GOOG': 'Alphabet (GOOGL)', 'GOOGL': 'Alphabet (GOOGL)', 'NVDA': 'Nvidia (NVDA)', 'MSFT': 'Microsoft (MSFT)', 'VWCE.DE': 'FTSE All-World ETF', 'P500.DE': 'S&P 500 ETF', 'SM': 'SM Energy (SM)' };
            const techSet = new Set(['GOOG', 'GOOGL', 'NVDA', 'MSFT', 'META', 'TSLA']);
            return Object.entries(agg).map(([t, v]) => ({ name: nameMap[t] || t, val: Math.round(v * 100) / 100, tech: techSet.has(t) }));
        }

        function LS(key, def) {
            const storageKey = 'cc_' + key;
            const v = localStorage.getItem(storageKey);
            if (v === null) return def;
            try {
                return JSON.parse(v);
            } catch (e) {
                console.warn('localStorage parse error:', storageKey, e);
                localStorage.removeItem(storageKey);
                return def;
            }
        }
        function SS(key, val) {
            try {
                let toStore = val;
                if (key === 'snapshots') {
                    invalidateSnapshotsCache();
                    if (typeof window !== 'undefined' && window.location && window.location.protocol && window.location.protocol.startsWith('http') && Array.isArray(val)) {
                        toStore = compactSnapshotsForLocalCache(val, 5);
                    }
                }
                localStorage.setItem('cc_' + key, JSON.stringify(toStore));
            } catch (e) {
                console.warn('localStorage quota exceeded or blocked for cc_' + key + ':', e && e.message);
            }
        }
        function fmt(n) { return n.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(',', '.'); }
        function fmtRaw(n) {
            const v = Number(n);
            if (!Number.isFinite(v)) return '0';
            if (Math.abs(v - Math.round(v)) < 0.005) return String(Math.round(v));
            return (Math.round(v * 100) / 100).toFixed(2);
        }
        function fmtK(n) { return n >= 10000 ? (n / 1000).toFixed(0) + 'k' : fmt(n); }
        // Placeholder cost (MBGL 0.01) -> null; never show +188400%.
        function fmtProfitPct(pct, digits) {
            const d = digits == null ? 2 : digits;
            if (pct === null || pct === undefined || !Number.isFinite(Number(pct))) return 'N/A';
            const n = Number(pct);
            const sign = n > 0 ? '+' : '';
            return sign + n.toFixed(d) + '%';
        }

        function setXtbBrokerEquity(data) {
            if (!data || typeof data !== 'object') return false;
            const raw = data.xtb_equity_pln ?? data.equity_pln ?? data.total_value_pln ?? data.totalValuePLN;
            const val = normalizeNumber(raw, NaN, 0);
            if (!Number.isFinite(val) || val <= 0) return false;
            xtbBrokerEquityPLN = val;
            xtbBrokerEquitySource = String(data.xtb_equity_source || data.source || 'XTB App Equity');
            xtbBrokerEquityAt = String(data.xtb_equity_at || data.timestamp || new Date().toISOString());
            localStorage.setItem('xtb_broker_equity_pln', String(xtbBrokerEquityPLN));
            localStorage.setItem('xtb_broker_equity_source', xtbBrokerEquitySource);
            localStorage.setItem('xtb_broker_equity_at', xtbBrokerEquityAt);
            persistLiveXtbState();
            return true;
        }

        function persistLiveXtbState() {
            const currentInputs = LS('inputs', {});
            currentInputs.xtbCalibOffset = xtbCalibOffset;
            currentInputs.trCalibOffset = trCalibOffset;
            currentInputs.xtbBrokerEquityPLN = Number.isFinite(xtbBrokerEquityPLN) && xtbBrokerEquityPLN > 0 ? xtbBrokerEquityPLN : 0;
            currentInputs.xtbBrokerEquitySource = xtbBrokerEquitySource || '';
            currentInputs.xtbBrokerEquityAt = xtbBrokerEquityAt || '';
            queueInputsPersistence(currentInputs);
        }

        function computeXtbPositionTotals(d) {
            const fx = { usdpln: d.usdpln || 1, eurpln: d.eurpln || 1 };
            let usdNative = 0;
            let eurNative = 0;
            let plnNative = 0;
            let ikePln = 0;

            (holdingsDb || []).forEach(h => {
                const sub = String(h.subaccount || '').toUpperCase();
                if (sub === 'TRADE REPUBLIC') return;
                const v = valueHoldingPln(h, fx);
                if (!v.ok) return;
                if (sub === 'USD') {
                    // Account bucket is USD-native: convert PLN value back, or use USD quote directly
                    if (v.priceCurrency === 'USD') usdNative += v.nativeValue;
                    else usdNative += v.plnValue / (fx.usdpln || 1);
                } else if (sub === 'EUR') {
                    if (v.priceCurrency === 'EUR') eurNative += v.nativeValue;
                    else eurNative += v.plnValue / (fx.eurpln || 1);
                } else if (sub === 'IKE') {
                    ikePln += (v.plnValueNetFx != null ? v.plnValueNetFx : v.plnValue);
                } else if (sub === 'PLN') {
                    plnNative += (v.plnValueNetFx != null ? v.plnValueNetFx : v.plnValue);
                }
            });

            return { usdNative, eurNative, plnNative, ikePln };
        }

        function computeXtbAccountTotals(d) {
            const pos = computeXtbPositionTotals(d);
            const free = getBrokerFreeCash();
            return {
                usd: pos.usdNative + free.usd,
                eur: pos.eurNative + free.eur,
                pln: pos.plnNative + free.pln,
                ike: pos.ikePln + free.ike
            };
        }

        function xtbFxUsd(d) {
            const net = Number(d && d.usdpln_net);
            if (Number.isFinite(net) && net > 0) return net;
            return Number(d && d.usdpln) || 1;
        }

        function xtbFxEur(d) {
            const net = Number(d && d.eurpln_net);
            if (Number.isFinite(net) && net > 0) return net;
            return Number(d && d.eurpln) || 1;
        }

        function getXtbCardPln(d) {
            return (d.xtb_card || 0) * xtbFxUsd(d);
        }

        function getXtbModelPln(d) {
            const acc = computeXtbAccountTotals(d);
            return (acc.usd * xtbFxUsd(d))
                + (acc.eur * xtbFxEur(d))
                + acc.pln
                + acc.ike
                + getXtbCardPln(d);
        }

        function syncXtbAccountInputs(d) {
            const acc = computeXtbAccountTotals(d);
            const usdEl = document.getElementById('in-usd');
            const eurEl = document.getElementById('in-eur');
            const plnEl = document.getElementById('in-pln');
            const ikeEl = document.getElementById('in-ike');
            if (usdEl) usdEl.value = acc.usd.toFixed(2);
            if (eurEl) eurEl.value = acc.eur.toFixed(2);
            if (plnEl) plnEl.value = acc.pln.toFixed(2);
            if (ikeEl) ikeEl.value = acc.ike.toFixed(2);
            return acc;
        }

        function getXtbValuation(d) {
            const model = getXtbModelPln(d);
            const isFresh = xtbBrokerEquityAt && (Date.now() - new Date(xtbBrokerEquityAt).getTime()) < (2 * 3600 * 1000);
            const hasBrokerEquity = Number.isFinite(xtbBrokerEquityPLN) && xtbBrokerEquityPLN > 0 && isFresh;
            const total = hasBrokerEquity ? xtbBrokerEquityPLN : model + xtbCalibOffset;
            return {
                total,
                model,
                diff: hasBrokerEquity ? (xtbBrokerEquityPLN - model) : xtbCalibOffset,
                usesBrokerEquity: hasBrokerEquity,
                source: hasBrokerEquity ? (xtbBrokerEquitySource || 'XTB App Equity') : 'Model valuation',
                at: hasBrokerEquity ? xtbBrokerEquityAt : ''
            };
        }

        function formatAsOf(iso) {
            if (!iso) return '';
            const d = new Date(iso);
            if (Number.isNaN(d.getTime())) return String(iso);
            return d.toLocaleString('pl-PL', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
        }

        function updateHeroTruthPanel() {}

        function computeXtbFxAudit(usdNative, eurNative, plnNative, ikeNative, usdplnModel, eurplnModel, xtbValuation) {
            const usd = Number.isFinite(usdNative) ? usdNative : 0;
            const eur = Number.isFinite(eurNative) ? eurNative : 0;
            const pln = Number.isFinite(plnNative) ? plnNative : 0;
            const ike = Number.isFinite(ikeNative) ? ikeNative : 0;
            const usdpln = Number.isFinite(usdplnModel) ? usdplnModel : 0;
            const eurpln = Number.isFinite(eurplnModel) ? eurplnModel : 0;
            const nonFxBase = pln + ike;
            const model = (usd * usdpln) + (eur * eurpln) + nonFxBase;
            const brokerTotal = xtbValuation?.usesBrokerEquity ? xtbValuation.total : null;

            const impliedUsdWithModelEur = (Number.isFinite(brokerTotal) && usd > 0)
                ? (brokerTotal - nonFxBase - (eur * eurpln)) / usd
                : null;
            const impliedEurWithModelUsd = (Number.isFinite(brokerTotal) && eur > 0)
                ? (brokerTotal - nonFxBase - (usd * usdpln)) / eur
                : null;

            return {
                model,
                brokerTotal,
                impliedUsdWithModelEur,
                impliedEurWithModelUsd,
                usdDelta: Number.isFinite(impliedUsdWithModelEur) ? (impliedUsdWithModelEur - usdpln) : null,
                eurDelta: Number.isFinite(impliedEurWithModelUsd) ? (impliedEurWithModelUsd - eurpln) : null,
                usdSensitivityPerGrosz: usd * 0.01,
                eurSensitivityPerGrosz: eur * 0.01
            };
        }

        function getIdleCashPLN(d) {
            const cashEurPLN = (d.cash_eur || 0) * (d.eurpln || 1);
            const cashUsdPLN = (d.cash_usd || 0) * (d.usdpln || 1);
            return (d.cash || 0) + cashUsdPLN + cashEurPLN
                + (d.free_usd || 0) * (d.usdpln || 1)
                + (d.free_eur || 0) * (d.eurpln || 1)
                + (d.free_pln || 0)
                + (d.free_ike || 0)
                + (d.free_tr || 0)
                + (d.xtb_card || 0) * (d.usdpln || 1);
        }

        function getPortfolioTotals(d) {
            const xtbValuation = getXtbValuation(d);
            const totalXTB = xtbValuation.total;
            const totalTR = (d.tr || 0) + trCalibOffset;
            return { xtbValuation, totalXTB, totalTR, portfolioTotal: totalXTB + totalTR };
        }

        function getFullNetWorth(d) {
            const { portfolioTotal } = getPortfolioTotals(d);
            const cashEurPLN = (d.cash_eur || 0) * (d.eurpln || 1);
            const cashUsdPLN = (d.cash_usd || 0) * (d.usdpln || 1);
            return (d.cash || 0) + cashUsdPLN + cashEurPLN + (d.loan || 0) + portfolioTotal;
        }

        function getWorkingCapital(d) {
            return getFullNetWorth(d) - getIdleCashPLN(d);
        }

        function getSnapshotIdleCashPLN(snap) {
            if (!snap) return 0;
            const usdpln = snap.usdpln || 1;
            const eurpln = snap.eurpln || 1;
            const cashUsd = (snap.cash_usd || 0) * usdpln;
            const cashEur = (snap.cash_eur || 0) * eurpln;
            const freeUsd = (snap.free_usd || 0) * usdpln;
            const freeEur = (snap.free_eur || 0) * eurpln;
            const freePln = snap.free_pln || 0;
            const freeIke = snap.free_ike || 0;
            const freeTr = snap.free_tr || 0;
            return (snap.cash || 0) + cashUsd + cashEur + freeUsd + freeEur + freePln + freeIke + freeTr;
        }

        function getSnapshotWorkingCapital(snap) {
            if (!snap) return 0;
            if (Number.isFinite(snap.total_working) && snap.total_working > 0) {
                return snap.total_working;
            }
            const total = snap.total || 0;
            return Math.max(0, total - getSnapshotIdleCashPLN(snap));
        }

        function getStandaloneMonthlyCost() {
            const computed = currentMieszkanie + currentPrad + currentInternet + currentDieta;
            if (computed > 0) return computed;
            const visibleCost = parseFloat(document.getElementById('standaloneTotalCost')?.textContent.replace(/[^\d.-]/g, ''));
            if (Number.isFinite(visibleCost) && visibleCost > 0) return visibleCost;
            return 0;
        }

        /** Dynamic FI from live Koszty i cashflow costs × SWR rules. */
        function computeDynamicFI(netWorth, monthlyCost) {
            const monthly = (monthlyCost > 0 ? monthlyCost : getStandaloneMonthlyCost());
            const annual = monthly * 12;
            const fiReq3 = monthly > 0 ? annual / 0.03 : 0;
            const fiReq4 = monthly > 0 ? annual / 0.04 : 0;
            const nw = Math.max(0, netWorth || 0);
            return {
                monthly,
                annual,
                fiReq3,
                fiReq4,
                gap3: Math.max(0, fiReq3 - nw),
                gap4: Math.max(0, fiReq4 - nw),
                progress3: fiReq3 > 0 ? Math.min(100, (nw / fiReq3) * 100) : 0,
                progress4: fiReq4 > 0 ? Math.min(100, (nw / fiReq4) * 100) : 0,
                safeMonthly3: nw * 0.03 / 12,
                safeMonthly4: nw * 0.04 / 12,
            };
        }

        function updateDynamicFIDisplays(netWorth) {
            const fi = computeDynamicFI(netWorth);

            const gapEl = document.getElementById('sim-fi-gap');
            if (gapEl) {
                if (fi.gap3 > 0) {
                    gapEl.textContent = `Brakuje: ${fmt(fi.gap3)} PLN`;
                    gapEl.style.color = 'var(--yellow)';
                } else {
                    gapEl.textContent = 'Cel FI (3%) osiągnięty';
                    gapEl.style.color = 'var(--green)';
                }
            }

            return fi;
        }

        function buildFinancialContext() {
            const d = getInputs();
            const usdPLN = d.usd * d.usdpln;
            const eurPLN = d.eur * d.eurpln;
            const cashEurPLN = d.cash_eur * d.eurpln;
            const xtbValuation = getXtbValuation(d);
            const totalXTB = xtbValuation.total;
            const totalTR = d.tr + trCalibOffset;
            const portfolioTotal = totalXTB + totalTR;
            const total = d.cash + cashEurPLN + d.loan + portfolioTotal;
            const liveStocks = computeLiveStocksProfit(d);
            const totalPL = liveStocks.profit;
            const belkaTax = Math.max(0, computeLiveTaxableStocksProfit(d)) * BELKA_RATE;
            const xtbFxFee = getLiveXtbFxFee(d);
            const totalPLNet = totalPL - xtbFxFee - belkaTax;
            const loanProfit = currentLoanProfit || 0;
            const stmtPl = getStatementPlBreakdown();
            const stockTotalPl = totalPL + (stmtPl ? stmtPl.realized + stmtPl.dividends : 0);
            const combinedPL = stockTotalPl + loanProfit;
            const safeTotal = d.cash + cashEurPLN + d.loan;
            const safePct = total > 0 ? (safeTotal / total * 100) : 0;
            const afterTaxNW = total - xtbFxFee - belkaTax;
            const roi = liveStocks.cost > 0 ? (totalPL / liveStocks.cost * 100) : 0;
            const dateStr = new Date().toLocaleString('pl-PL');

            let text = `==== FINANCIAL CONTEXT (${dateStr}) ====\n\n`;

            text += `SUMMARY\n`;
            text += `- Total Net Worth (brutto): ${fmt(total)} PLN\n`;
            text += `- Net Worth (netto: after 19% Belka -${fmt(belkaTax)} PLN and XTB 0.5% FX -${fmt(xtbFxFee)} PLN; TR = Belka only): ${fmt(afterTaxNW)} PLN\n`;
            text += `- % Safe (loan + cash): ${safePct.toFixed(1)}%\n`;
            text += `- Barbell split: ${document.getElementById('h-barbell-split')?.textContent || '--'}\n\n`;

            text += `PROFIT / LOSS\n`;
            text += `- P/L łącznie = niezrealizowany + zrealizowany + dywidendy\n`;
            text += `- Niezrealizowany (pozycje, MV − koszt): ${totalPL >= 0 ? '+' : ''}${fmt(totalPL)} PLN${belkaTax > 0 ? ` (net po Belce ~${fmt(totalPLNet)} PLN)` : ''}\n`;
            if (stmtPl) {
                text += `- Zrealizowany (Closed Positions): ${stmtPl.realized >= 0 ? '+' : ''}${fmt(stmtPl.realized)} PLN\n`;
                text += `- Dywidendy netto: ${stmtPl.dividends >= 0 ? '+' : ''}${fmt(stmtPl.dividends)} PLN\n`;
                text += `- P/L akcji łącznie: ${stockTotalPl >= 0 ? '+' : ''}${fmt(stockTotalPl)} PLN\n`;
            }
            text += `- ROI vs koszt pozycji (tylko niezrealizowany): ${roi >= 0 ? '+' : ''}${roi.toFixed(2)}%\n`;
            text += `- Private Loan P/L: ${loanProfit >= 0 ? '+' : ''}${fmt(loanProfit)} PLN\n`;
            text += `- Combined P/L (akcje łącznie + pożyczka): ${combinedPL >= 0 ? '+' : ''}${fmt(combinedPL)} PLN\n`;
            text += `- Cost basis (pozycje): ${fmt(liveStocks.cost)} PLN\n\n`;

            text += `ALLOCATION\n`;
            text += `- Private Loan: ${fmt(d.loan)} PLN @ ${d.loanRate}% p.a.\n`;
            text += `- Cash PLN: ${fmt(d.cash)} PLN\n`;
            text += `- Cash EUR: ${fmt(d.cash_eur)} EUR (${fmt(cashEurPLN)} PLN)\n`;
            text += `- XTB total: ${fmt(totalXTB)} PLN\n`;
            text += `  - USD account: ${fmt(d.usd)} USD (${fmt(usdPLN)} PLN brutto)\n`;
            text += `  - EUR account: ${fmt(d.eur)} EUR (${fmt(eurPLN)} PLN brutto)\n`;
            text += `  - PLN account: ${fmt(d.pln)} PLN\n`;
            text += `  - IKE account: ${fmt(d.ike || 0)} PLN\n`;
            text += `- Trade Republic: ${fmt(totalTR)} PLN\n`;
            text += `- Broker free cash: USD ${fmt(d.free_usd)}, EUR ${fmt(d.free_eur)}, PLN ${fmt(d.free_pln)}, IKE ${fmt(d.free_ike || 0)}, TR ${fmt(d.free_tr || 0)}\n`;
            if (xtbValuation.usesBrokerEquity) {
                text += `- XTB broker equity source: ${xtbValuation.source}${xtbValuation.at ? ` @ ${xtbValuation.at}` : ''}\n`;
                text += `- XTB model valuation: ${fmt(xtbValuation.model)} PLN (broker-model diff ${xtbValuation.diff >= 0 ? '+' : ''}${fmt(xtbValuation.diff)} PLN)\n`;
            } else if (xtbCalibOffset !== 0 || trCalibOffset !== 0) {
                text += `- Calibration offsets: XTB ${xtbCalibOffset >= 0 ? '+' : ''}${fmt(xtbCalibOffset)} PLN, TR ${trCalibOffset >= 0 ? '+' : ''}${fmt(trCalibOffset)} PLN\n`;
            }
            text += `\n`;

            text += `FX RATES\n`;
            text += `- USD/PLN: ${d.usdpln.toFixed(4)}\n`;
            text += `- EUR/PLN: ${d.eurpln.toFixed(4)}\n\n`;

            text += `HOLDINGS (${Array.isArray(holdingsDb) ? holdingsDb.length : 0} positions)\n`;
            if (Array.isArray(holdingsDb) && holdingsDb.length) {
                holdingsDb.forEach(h => {
                    const v = valueHoldingPln(h, d);
                    if (!v.ok) return;
                    text += `- ${h.ticker}: ${h.shares.toFixed(4)} sh, entry ${h.avg_price.toFixed(2)} ${v.costCurrency}, live ${v.price.toFixed(2)}, value ${fmt(v.plnValue)} PLN (${h.subaccount}), P/L ${v.profitPln >= 0 ? '+' : ''}${fmt(v.profitPln)} PLN (${fmtProfitPct(v.profitPct, 1)})\n`;
                });
            } else {
                text += `(no holdings loaded)\n`;
            }

            const snaps = sanitizeSnapshots(LS('snapshots', []));
            if (snaps.length) {
                const latest = snaps[snaps.length - 1];
                text += `\nLATEST NET WORTH SNAPSHOT (${new Date(latest.date).toLocaleString('pl-PL')})\n`;
                text += `- Net Worth: ${fmt(latest.total)} PLN\n`;
                text += `- XTB + TR: ${fmt((latest.xtb || 0) + (latest.tr || 0))} PLN\n`;
                text += `- Private Loan: ${fmt(latest.loan)} PLN\n`;
                text += `- Cash: ${fmt(latest.cash)} PLN\n`;
                if (latest.stocks && latest.stocks.length) {
                    text += `- Holdings saved: ${latest.stocks.length} positions\n`;
                }
            }

            return text;
        }

        function copyToClipboard(text) {
            return new Promise((resolve, reject) => {
                if (navigator.clipboard && window.isSecureContext) {
                    navigator.clipboard.writeText(text)
                        .then(() => resolve(true))
                        .catch(err => {
                            try {
                                fallbackCopyText(text);
                                resolve(true);
                            } catch (e) {
                                reject(err);
                            }
                        });
                } else {
                    try {
                        fallbackCopyText(text);
                        resolve(true);
                    } catch (e) {
                        reject(e);
                    }
                }
            });
        }

        function fallbackCopyText(text) {
            const textArea = document.createElement("textarea");
            textArea.value = text;
            textArea.style.position = "fixed";
            textArea.style.top = "0";
            textArea.style.left = "0";
            textArea.style.width = "2em";
            textArea.style.height = "2em";
            textArea.style.padding = "0";
            textArea.style.border = "none";
            textArea.style.outline = "none";
            textArea.style.boxShadow = "none";
            textArea.style.background = "transparent";
            document.body.appendChild(textArea);
            textArea.focus();
            textArea.select();
            try {
                const successful = document.execCommand('copy');
                document.body.removeChild(textArea);
                if (!successful) {
                    throw new Error('Copy command failed');
                }
            } catch (err) {
                document.body.removeChild(textArea);
                throw err;
            }
        }

        async function copyFinancialContextToClipboard(btn) {
            const oldHtml = btn?.innerHTML;
            if (btn) {
                btn.disabled = true;
                btn.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> Kopiowanie...';
            }
            try {
                await copyToClipboard(buildFinancialContext());
                if (btn) {
                    btn.innerHTML = '<i class="ph ph-check"></i> Skopiowano';
                    btn.style.background = 'rgba(16,185,129,0.2)';
                    btn.style.color = 'var(--green)';
                    btn.style.borderColor = 'rgba(16,185,129,0.35)';
                }
            } catch (err) {
                console.error('Clipboard copy failed:', err);
                if (btn) {
                    btn.innerHTML = '<i class="ph ph-warning"></i> Blad';
                    btn.style.background = 'rgba(244,63,94,0.15)';
                    btn.style.color = 'var(--red)';
                }
            }
            setTimeout(() => {
                if (!btn) return;
                btn.innerHTML = oldHtml;
                btn.disabled = false;
                btn.style.background = '';
                btn.style.color = '';
                btn.style.borderColor = '';
            }, 2500);
            text += `📈 Stock Portfolio (${rows.length} Positions)\n`;
            text += `${'Ticker'.padEnd(6)} | ${'Value (PLN)'.padStart(12)} | ${'Profit (PLN)'.padStart(13)} | Return\n`;
            text += `${''.padEnd(6)}-+-${''.padEnd(12)}-+-${''.padEnd(13)}-+--------\n`;
            rows.forEach(r => {
                text += `${r.ticker.padEnd(6)} | ${fmt(r.pln_value).padStart(12)} | ${fmtSign(r.profit_pln).padStart(13)} | ${fmtPct(r.profit_pct)}\n`;
            });

            try {
                await copyToClipboard(text);
                btn.innerHTML = '<i class="ph ph-check"></i> Skopiowano';
                btn.style.color = 'var(--green)';
            } catch (err) {
                console.error('Copy failed', err);
            }
            setTimeout(() => { btn.innerHTML = '<i class="ph ph-copy"></i> LLM Snapshot'; btn.style.color = ''; }, 2500);
        }

        async function generateLLMConsultation(btn) {
            const oldText = btn.innerHTML;
            btn.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> Generowanie...';
            btn.disabled = true;

            const getT = (id) => (document.getElementById(id)?.textContent || '0').replace(/\s*PLN\s*$/gi, '').trim();
            const total = getT('totalWealth');
            const loan = getT('h-loan');
            const cash = getT('h-cash');
            const barbellSplit = document.getElementById('h-barbell-split')?.textContent || '--';
            
            let text = `Jako mój doradca inwestycyjny (Fiduciary CIO), przeanalizuj mój poniższy portfel inwestycyjny i odpowiedz na pytania strategiczne.\n\n`;
            text += `==== STAN PORTFELA (${new Date().toLocaleDateString('pl-PL')}) ====\n`;
            text += `Total Net Worth: ${total} PLN\n`;
            text += `Barbell Split (Debt/Equity): ${barbellSplit}\n`;
            text += `Bond Floor (7% yield): ${loan} PLN\n`;
            text += `Liquid Cash: ${cash} PLN\n\n`;
            
            text += `HOLDINGS:\n`;
            if (typeof holdingsDb !== 'undefined') {
                holdingsDb.forEach(h => {
                    const v = valueHoldingPln(h, {
                        usdpln: parseFloat(document.getElementById('in-usdpln').value) || 1,
                        eurpln: parseFloat(document.getElementById('in-eurpln').value) || 1
                    });
                    if (!v.ok) return;
                    text += `- ${h.ticker}: ${h.shares.toFixed(4)} shares @ ${v.price.toFixed(2)} (Value: ~${v.plnValue.toFixed(0)} PLN)\n`;
                });
            }
            
            text += `\n==== MOJA FILOZOFIA INWESTYCYJNA ====\n`;
            text += `Nie mam sztywnego celu czasowego. Moim jedynym celem jest podejmowanie najlepszych, przemyślanych decyzji matematycznych.\n`;
            text += `Zastanawiam się stale nad optymalną alokacją: kiedy powiększać 'Bond Floor' (bezpieczna pożyczka 7%), a kiedy kupować akcje na giełdzie ('Quality at a Fair Price' / '333 Directive').\n\n`;
            
            text += `==== PYTANIA STRATEGICZNE ====\n`;
            text += `1. Allocation Framework: Biorąc pod uwagę moją filozofię (brak sztywnej daty, maksymalizacja wartości z uwzględnieniem ryzyka), w jakich konkretnych warunkach (np. jakie P/E dla GOOG, jaki FCF yield dla NVDA) powinienem wstrzymać dopłaty do pożyczki (Bond Floor) na rzecz agresywnych zakupów giełdowych?\n`;
            text += `2. Opportunity Cost: Obecnie moja pożyczka daje mi gwarantowane 7%. Przy obecnych, wysokich wycenach na rynku AI (np. PLTR, ANET), czy nie powinienem tymczasowo alokować 100% wolnych środków (ok. 2000 PLN/msc) w Bond Floor i czekać na głębszą korektę na rynku akcji?\n`;
            text += `3. Concentration Risk vs Quality: Moja ekspozycja na NVDA i GOOG jest bardzo wysoka. Czy w kontekście podejścia 'Quality at a Fair Price' powinienem w ogóle uśredniać te pozycje (DCA), czy szukać nowych 'moats' poza sektorem AI (np. PEP, V, TMO)?\n`;

            try {
                await copyToClipboard(text);
                btn.innerHTML = '<i class="ph ph-check"></i> Skopiowano Prompt!';
                btn.style.color = '#fff';
                btn.style.background = 'var(--green)';
            } catch (err) {
                console.error('Failed to copy', err);
                btn.innerHTML = '<i class="ph ph-warning"></i> Błąd kopiowania';
                btn.style.background = 'var(--red)';
                btn.style.color = '#fff';
            }

            setTimeout(() => {
                btn.innerHTML = oldText;
                btn.style.color = '';
                btn.style.background = '';
                btn.disabled = false;
            }, 3000);
        }


        async function generateYieldConsultation(btn) {
            const oldText = btn.innerHTML;
            btn.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> Generowanie...';
            btn.disabled = true;

            let tickers = [];
            if (typeof holdingsDb !== 'undefined') {
                tickers = holdingsDb.map(h => h.ticker);
            }
            const tickersStr = tickers.length > 0 ? tickers.join(', ') : '[PODAJ TICKER]';

            let text = `Jako mój Fiduciary CIO, pomóż mi ustalić bezpieczny i rzetelny "Hurdle Rate" (oczekiwany średnioroczny % zwrotu z części akcyjnej) do mojego modelu Daily Wealth Velocity.\n\n`;
            text += `Mój portfel składa się w większości z wyselekcjonowanych Quality Monopolies. Główne pozycje to: ${tickersStr}.\n\n`;
            text += `Biorąc pod uwagę:\n`;
            text += `1. Obecne środowisko makroekonomiczne i stopy procentowe.\n`;
            text += `2. Historyczne tempo compounding-u oraz zdolność tych konkretnych spółek do generowania i reinwestowania gotówki (wzrost FCF, ROIC, Buybacks).\n`;
            text += `3. Faktu, że skupiam się na inwestowaniu długoterminowym z wysokim Margin of Safety.\n\n`;
            text += `Jakie wartości (w %) powinienem przyjąć do mojego dashboardu dla trzech scenariuszy compoundingowych:\n`;
            text += `- Scenariusz BEAR (pesymistyczny, np. wysoka inflacja, niska wycena tech)\n`;
            text += `- Scenariusz BASE (realistyczny, stabilny rozwój i moat moich spółek)\n`;
            text += `- Scenariusz BULL (optymistyczny, sprzyjające warunki makro, przyspieszony wzrost z AI/Buybacks)\n\n`;
            text += `Zależy mi na twardej opinii i konkretnych spinach liczbowych do wpisania w configu. Uzasadnij swój wybór.`;

            try {
                await copyToClipboard(text);
                btn.innerHTML = '<i class="ph ph-check"></i> Skopiowano Prompt!';
                btn.style.color = '#fff';
                btn.style.background = 'var(--blue)';
                btn.style.border = 'none';
            } catch (err) {
                console.error('Failed to copy', err);
                btn.innerHTML = '<i class="ph ph-warning"></i> Błąd kopiowania';
                btn.style.background = 'var(--red)';
                btn.style.color = '#fff';
            }

            setTimeout(() => {
                btn.innerHTML = oldText;
                btn.disabled = false;
                btn.style.background = '';
                btn.style.color = '';
                btn.style.border = '';
            }, 3000);
        }


        async function generateRadarConsultation(btn) {
            const oldText = btn.innerHTML;
            btn.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> Generowanie...';
            btn.disabled = true;

            let tickers = [];
            if (typeof holdingsDb !== 'undefined') {
                tickers = holdingsDb.map(h => h.ticker);
            }
            const tickersStr = tickers.length > 0 ? tickers.join(', ') : 'brak zdefiniowanych spółek';

            let text = `Jesteś moim analitykiem rynkowym (Fiduciary CIO). Mój portfel akcyjny składa się obecnie z następujących spółek:\n`;
            text += `[${tickersStr}]\n\n`;
            text += `Zadanie: Przeskanuj sieć i najnowsze raporty (stan na ${new Date().toLocaleDateString('pl-PL')}), aby dostarczyć mi "Portfolio Radar" - zestawienie najważniejszych, nadchodzących katalizatorów dla tych spółek.\n\n`;
            text += `Dla każdej spółki znajdź:\n`;
            text += `1. Kiedy dokładnie wypada najbliższy raport finansowy (Earnings Call) i jakie są kluczowe wskaźniki (np. oczekiwania co do zysków, FCF).\n`;
            text += `2. Czy w najbliższych miesiącach planowane są kluczowe konferencje technologiczne, premiery produktów (np. Google I/O, NVIDIA GTC, nowe architektury chipów).\n`;
            text += `3. Potencjalne ryzyka makroekonomiczne lub regulacyjne specyficzne dla danego tickera, które mogą wpłynąć na wycenę (np. śledztwa DOJ, cła).\n\n`;
            text += `Skup się wyłącznie na konkretach, twardych datach i liczbach, ignoruj marketingowy szum. Oceń przewidywaną zmienność (Volatility Warning).`;

            try {
                await copyToClipboard(text);
                btn.innerHTML = '<i class="ph ph-check"></i> Skopiowano Prompt!';
                btn.style.color = '#fff';
                btn.style.background = 'var(--primary)';
            } catch (err) {
                console.error('Failed to copy', err);
                btn.innerHTML = '<i class="ph ph-warning"></i> Błąd kopiowania';
                btn.style.background = 'var(--red)';
                btn.style.color = '#fff';
            }

            setTimeout(() => {
                btn.innerHTML = oldText;
                btn.style.color = '';
                btn.style.background = '';
                btn.disabled = false;
            }, 3000);
        }

        // ===== INPUTS =====
        async function forceSaveInputs(btn) {
            calcImmediate();
            const oldText = btn?.innerHTML;
            if (btn) {
                btn.disabled = true;
                btn.innerHTML = 'Zapisywanie...';
            }

            try {
                const payload = sanitizeInputs({ ...getInputs(), last_updated: Date.now() });
                const profile = cashProfileFromInputs(payload);
                SS('inputs', payload);
                SS('cashProfile', profile);
                if (window.location.protocol.startsWith('http')) {
                    const res = await persistAppStatePatch({ inputs: payload, cashProfile: profile });
                    if (!res || !res.success) throw new Error('Inputs save error');
                }

                if (btn) {
                    btn.innerHTML = 'Zapisano';
                    btn.style.background = 'var(--green)';
                    btn.style.color = '#fff';
                }
            } catch (err) {
                console.error('Inputs save error:', err);
                if (btn) {
                    btn.innerHTML = 'Blad';
                    btn.style.background = 'var(--red)';
                    btn.style.color = '#fff';
                }
            } finally {
                setTimeout(() => {
                    if (!btn) return;
                    btn.innerHTML = oldText;
                    btn.style.background = '';
                    btn.style.color = '';
                    btn.disabled = false;
                }, 1500);
            }
        }

        let _inputCache = null;
        function _ensureInputCache() {
            if (_inputCache) return _inputCache;
            const ids = ['in-cash','in-cash-usd','in-cash-eur','in-free-usd','in-free-eur','in-free-pln','in-free-ike','in-free-tr','in-xtb-card',
                'in-loan','in-usdpln','in-eurpln','in-czkpln','in-usdpln-net',
                'in-eurpln-net','in-czkpln-net','in-loan-rate','in-usd','in-pln','in-ike',
                'in-tr','in-eur','in-investment'];
            _inputCache = Object.fromEntries(ids.map(id => [id, document.getElementById(id)]));
            return _inputCache;
        }
        function safeNum(v, fallback) {
            return Number.isFinite(v) ? v : fallback;
        }
        function getInputs() {
            const e = _ensureInputCache();
            const rawUsdpln = safeNum(parseFloat(e['in-usdpln']?.value), 4.0);
            const rawEurpln = safeNum(parseFloat(e['in-eurpln']?.value), 4.3);
            const rawCzkpln = safeNum(parseFloat(e['in-czkpln']?.value), 0.173);
            const rawUsdplnNet = safeNum(parseFloat(e['in-usdpln-net']?.value), NaN);
            const rawEurplnNet = safeNum(parseFloat(e['in-eurpln-net']?.value), NaN);
            return {
                cash: safeNum(parseFloat(e['in-cash']?.value), 0),
                cash_usd: safeNum(parseFloat(e['in-cash-usd']?.value), 0),
                cash_eur: safeNum(parseFloat(e['in-cash-eur']?.value), 0),
                free_usd: safeNum(parseFloat(e['in-free-usd']?.value), 0),
                free_eur: safeNum(parseFloat(e['in-free-eur']?.value), 0),
                free_pln: safeNum(parseFloat(e['in-free-pln']?.value), 0),
                free_ike: safeNum(parseFloat(e['in-free-ike']?.value), 0),
                free_tr: safeNum(parseFloat(e['in-free-tr']?.value), 0),
                xtb_card: safeNum(parseFloat(e['in-xtb-card']?.value), 0),
                loan: safeNum(parseFloat(e['in-loan']?.value), 0),
                usdpln: rawUsdpln,
                eurpln: rawEurpln,
                czkpln: rawCzkpln,
                usdpln_net: Number.isFinite(rawUsdplnNet) ? rawUsdplnNet : rawUsdpln,
                eurpln_net: Number.isFinite(rawEurplnNet) ? rawEurplnNet : rawEurpln,
                czkpln_net: rawCzkpln,
                loanRate: safeNum(parseFloat(e['in-loan-rate']?.value), 7.0),
                usd: safeNum(parseFloat(e['in-usd']?.value), 0),
                pln: safeNum(parseFloat(e['in-pln']?.value), 0),
                ike: safeNum(parseFloat(e['in-ike']?.value), 0),
                tr: safeNum(parseFloat(e['in-tr']?.value), 0),
                eur: safeNum(parseFloat(e['in-eur']?.value), 0),
                investment: safeNum(parseFloat(e['in-investment']?.value), 0),
            };
        }

        // ===== NET WORTH CALC (debounced) =====
        let _calcTimer = null;
        function calc() {
            clearTimeout(_calcTimer);
            _calcTimer = setTimeout(() => _calc({ heavy: false }), 300);
        }
        function calcImmediate(opts) {
            clearTimeout(_calcTimer);
            _calc(opts || { heavy: false });
        }
        function _calc(opts) {
            opts = opts || {};
            const runHeavy = !!opts.heavy;
            enforceBrokerFreeCashDom();
            const d = getInputs();
            // Growth-forecast data source (live / latest snapshot / chosen snapshot), persisted in localStorage.
            if (runHeavy && typeof syncProjectionPinFromChoice === 'function') syncProjectionPinFromChoice();
            window._initialCalcDone = true;
            if (typeof syncStandaloneActiveFromBudget === 'function') syncStandaloneActiveFromBudget();

            function formatDays(days) {
                if (days === Infinity) return '∞';
                if (days <= 0) return '0d';

                const YEAR = 365;
                const MONTH = 30;
                let y = Math.floor(days / YEAR);
                let remDays = days % YEAR;
                let m = Math.floor(remDays / MONTH);
                let dPart = Math.round(remDays % MONTH);
                if (dPart >= MONTH) {
                    m += 1;
                    dPart = 0;
                }
                if (m >= 12) {
                    y += 1;
                    m = 0;
                }
                
                let parts = [];
                if (y > 0) parts.push(`${y}y`);
                if (m > 0) parts.push(`${m}m`);
                if (dPart > 0 || parts.length === 0) parts.push(`${dPart}d`);
                return parts.join(' ');
            }
            const usdPLN = d.usd * d.usdpln, eurPLN = d.eur * d.eurpln, plnPLN = d.pln, trPLN = d.tr;
            const cashEurPLN = d.cash_eur * d.eurpln;
            const cashUsdPLN = (d.cash_usd || 0) * d.usdpln;
            
            const xtbValuation = getXtbValuation(d);
            const totalXTB = xtbValuation.total;
            const totalTR = trPLN + trCalibOffset;
            const portfolioTotal = totalXTB + totalTR;
            const fullNetWorth = (d.cash || 0) + cashUsdPLN + cashEurPLN + (d.loan || 0) + portfolioTotal;
            const idleCash = getIdleCashPLN(d);
            const liveStocks = computeLiveStocksProfit(d);
            const workingCapital = (liveStocks?.value || 0) + (d.loan || 0);
            const loanProfit = typeof currentLoanProfit !== 'undefined' ? currentLoanProfit : 0;

            const total = fullNetWorth;
            const safeTotal = (d.cash || 0) + cashUsdPLN + cashEurPLN + (d.loan || 0);
            const viewPin = window.projectionPin || null;
            const viewNW = viewPin ? viewPin.total : fullNetWorth;
            const viewXTB = viewPin ? viewPin.xtb : totalXTB;
            const viewTR = viewPin ? viewPin.tr : totalTR;
            // Pinned snapshot view: pracujące/wolne follow the pin, not live inputs.
            // Idle matches getSnapshotIdleCashPLN (bank + free funds); working
            // prefers the snapshot's own total_working (same formula family).
            const viewWorking = viewPin
                ? (viewPin.totalWorking > 0 ? viewPin.totalWorking : (viewPin.totalStocks + viewPin.loan))
                : workingCapital;
            const viewIdle = viewPin ? (viewPin.total - viewWorking) : idleCash;
            window.lastFullNetWorth = viewNW;
            window.lastWorkingCapital = viewWorking;
            window.lastIdleCash = viewIdle;
            window.lastTotalWealth = viewNW;

            // Headline matches the snapshot entry when one was pushed onto the overview.
            try {
                const twEl = document.getElementById('totalWealth');
                if (twEl) twEl.textContent = fmt(viewNW) + ' PLN';
                const hnw = document.getElementById('headerNetWorth');
                if (hnw) hnw.textContent = fmt(viewNW) + ' PLN';
                const heroHeaderLabel = document.getElementById('heroHeaderLabel');
                if (heroHeaderLabel) {
                    if (viewPin && viewPin.date) {
                        const pinWhen = new Date(viewPin.date);
                        const pinLabel = isNaN(pinWhen.getTime())
                            ? 'snapshot'
                            : pinWhen.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
                        heroHeaderLabel.textContent = `NET WORTH ZE SNAPSHOTU ${pinLabel}`;
                    } else {
                        heroHeaderLabel.textContent = 'NET WORTH (PLN)';
                    }
                }

                const heroWorking = document.getElementById('heroWorkingCapital');
                const heroIdle = document.getElementById('heroIdleCash');
                const heroFull = document.getElementById('heroFullNetWorth');
                const heroIdleNbp = document.getElementById('heroIdleCashNbp');
                if (heroWorking) heroWorking.textContent = fmt(viewWorking) + ' PLN';
                if (heroIdle) heroIdle.textContent = fmt(viewIdle) + ' PLN';
                if (heroFull) heroFull.textContent = fmt(fullNetWorth) + ' PLN';
                if (heroIdleNbp) heroIdleNbp.textContent = fmt(viewIdle) + ' PLN';

                const fullBd = document.getElementById('heroFullBreakdown');
                if (fullBd) {
                    fullBd.style.display = 'flex';
                    const setBd = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
                    const bdUsd = viewPin ? viewPin.usdpln : (d.usdpln || 1);
                    const bdCashBank = viewPin
                        ? (viewPin.cashPln + viewPin.cashUsd * bdUsd + viewPin.cashEur * (viewPin.eurpln || 1))
                        : (d.cash + cashUsdPLN + cashEurPLN);
                    const bdFreeUsd = viewPin ? viewPin.freeUsd : (d.free_usd || 0);
                    const bdFreeEur = viewPin ? viewPin.freeEur : (d.free_eur || 0);
                    const bdFreePln = viewPin ? viewPin.freePln : (d.free_pln || 0);
                    const bdFreeIke = viewPin ? viewPin.freeIke : (d.free_ike || 0);
                    const bdFreeTr = viewPin ? viewPin.freeTr : (d.free_tr || 0);
                    setBd('heroBdCashBank', fmt(bdCashBank) + ' PLN');
                    setBd('heroBdFreeUsd', fmt(bdFreeUsd) + ' $ (' + fmt(bdFreeUsd * bdUsd) + ' PLN)');
                    setBd('heroBdFreeEur', fmt(bdFreeEur) + ' € (' + fmt(bdFreeEur * (viewPin ? (viewPin.eurpln || 1) : (d.eurpln || 1))) + ' PLN)');
                    setBd('heroBdFreePln', fmt(bdFreePln) + ' PLN');
                    setBd('heroBdFreeIke', fmt(bdFreeIke) + ' PLN');
                    setBd('heroBdFreeTr', fmt(bdFreeTr) + ' PLN');
                    setBd('heroBdXtbCard', viewPin ? '— (tylko live)' : (fmt(d.xtb_card || 0) + ' $ (' + fmt((d.xtb_card || 0) * (d.usdpln || 1)) + ' PLN)'));
                    setBd('heroBdFreeTotal', fmt(viewIdle) + ' PLN');
                }
            } catch (e) {
                console.error('Hero section update error:', e);
            }

            const stmtPl = getStatementPlBreakdown();
            // /api/pl liczy koszt w PLN po kursie XTB (cost_basis_pln.json); lokalny fallback = stara metoda.
            const useApiOpen = !!(stmtPl && stmtPl.openNet !== null && Number.isFinite(stmtPl.unrealized));
            const totalPL = useApiOpen ? stmtPl.unrealized : liveStocks.profit;
            const useResidual = !!(stmtPl && stmtPl.residualRealized !== null);
            // Reszta wg MM zawiera juz dywidendy, odsetki i koszty FX - nie dodajemy ich drugi raz.
            const realizedPln = stmtPl ? (useResidual ? stmtPl.residualRealized : stmtPl.realized) : 0;
            const dividendPln = stmtPl && !useResidual ? stmtPl.dividends : 0;
            const stockTotalPl = totalPL + realizedPln + dividendPln;
            const taxableProfit = computeLiveTaxableStocksProfit(d);
            const belkaTax = useApiOpen ? stmtPl.openBelka : Math.max(0, taxableProfit) * BELKA_RATE;
            const totalPLNet = useApiOpen ? stmtPl.openNet : totalPL - belkaTax;
            const cashRealizedPln = realizedPln + dividendPln;
            const stockTotalPlNet = totalPLNet + cashRealizedPln;
            const plEl = document.getElementById('totalPL');
            if (plEl) {
                const netPart = belkaTax > 0
                    ? ` <span style="font-size:0.68rem;opacity:0.8;font-weight:normal;">(netto po Belce: ${totalPLNet >= 0 ? '+' : ''}${fmt(totalPLNet)})</span>`
                    : '';
                plEl.innerHTML = (totalPL >= 0 ? '+' : '') + fmt(totalPL) + ' PLN' + netPart;
                plEl.style.color = totalPL >= 0 ? 'var(--green)' : 'var(--red)';
                
                const xtbSourceText = xtbValuation.usesBrokerEquity
                    ? `\nXTB model: ${fmt(xtbValuation.model)} PLN\nBroker-model diff: ${xtbValuation.diff >= 0 ? '+' : ''}${fmt(xtbValuation.diff)} PLN`
                    : (xtbCalibOffset !== 0 ? `\nCalibration: ${xtbCalibOffset >= 0 ? '+' : ''}${fmt(xtbCalibOffset)} PLN` : '');
                plEl.title = [
                    'P/L łącznie = niezrealizowany + zrealizowany + dywidendy',
                    `Niezrealizowany brutto (MV − koszt): ${totalPL >= 0 ? '+' : ''}${fmt(totalPL)} PLN`,
                    `Niezrealizowany netto (po oplacie 0,5% i Belce 19%): ${totalPLNet >= 0 ? '+' : ''}${fmt(totalPLNet)} PLN`,
                    useApiOpen && stmtPl.openFee !== null ? `Oplata 0,5%: ${fmt(stmtPl.openFee)} PLN` : '',
                    stmtPl
                        ? (useResidual
                            ? `Zrealizowany (reszta: XTB + wyplaty MM - wplaty MM - niezreal.): ${realizedPln >= 0 ? '+' : ''}${fmt(realizedPln)} PLN`
                            : `Zrealizowany (Closed Positions): ${realizedPln >= 0 ? '+' : ''}${fmt(realizedPln)} PLN`)
                        : 'Zrealizowany: czekam na wyciągi (/api/pl)',
                    stmtPl && !useResidual
                        ? `Dywidendy netto: ${dividendPln >= 0 ? '+' : ''}${fmt(dividendPln)} PLN`
                        : '',
                    stmtPl
                        ? `Realnie zrealizowane w gotówce: ${cashRealizedPln >= 0 ? '+' : ''}${fmt(cashRealizedPln)} PLN (brutto: zamknięte ${realizedPln >= 0 ? '+' : ''}${fmt(realizedPln)} PLN · dyw. ${dividendPln >= 0 ? '+' : ''}${fmt(dividendPln)} PLN)`
                        : '',
                    stmtPl
                        ? `Łącznie: ${stockTotalPl >= 0 ? '+' : ''}${fmt(stockTotalPl)} PLN (netto po Belce: ${stockTotalPlNet >= 0 ? '+' : ''}${fmt(stockTotalPlNet)} PLN)`
                        : '',
                    `Wartość pozycji: ${fmt(liveStocks.value)} PLN`,
                    `Koszt nabycia: ${fmt(liveStocks.cost)} PLN`,
                    `Belka (szac. od niezrealizowanego): ${fmt(belkaTax)} PLN`,
                    `XTB saldo: ${fmt(totalXTB)} PLN (${xtbValuation.source})`,
                    `TR saldo: ${fmt(totalTR)} PLN${xtbSourceText}`
                ].filter(Boolean).join('\n');
            }
            const formulaEl = document.getElementById('heroPlFormula');
            if (formulaEl) {
                if (stmtPl) {
                    const netTotalPart = belkaTax > 0
                        ? ` <span style="font-size:0.58rem;opacity:0.8;font-weight:normal;">(netto: ${stockTotalPlNet >= 0 ? '+' : ''}${fmt(stockTotalPlNet)})</span>`
                        : '';
                    formulaEl.innerHTML = `łącznie <span style="color:${stockTotalPl >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:600;">${stockTotalPl >= 0 ? '+' : ''}${fmt(stockTotalPl)}</span>${netTotalPart}`
                        + `<br><span style="opacity:0.9;">zreal. gotówka: <b style="color:${cashRealizedPln >= 0 ? 'var(--green)' : 'var(--red)'};">${cashRealizedPln >= 0 ? '+' : ''}${fmt(cashRealizedPln)}</b> (brutto: zamknięte ${realizedPln >= 0 ? '+' : ''}${fmt(realizedPln)} · dyw. ${dividendPln >= 0 ? '+' : ''}${fmt(dividendPln)})</span>`;
                } else {
                    formulaEl.textContent = 'łącznie = niezreal. + zreal. + dywidendy';
                }
            }

            const combinedPL = stockTotalPl + loanProfit;
            const combinedPLNet = totalPLNet + realizedPln + dividendPln + loanProfit;
            const combinedEl = document.getElementById('combinedPL');
            if (combinedEl) {
                const rawTotalPrinc = document.getElementById('loanDepositsTotal')?.textContent || '0';
                const cleanTotalPrinc = parseFloat(rawTotalPrinc.replace(/\s/g, '').replace(',', '.')) || 0;
                const totalInvestCombined = liveStocks.cost + cleanTotalPrinc;
                const roi = totalInvestCombined > 0 ? (combinedPL / totalInvestCombined * 100) : 0;

                const netLabel = belkaTax > 0 ? ` <span style="font-size:0.68rem;opacity:0.8;font-weight:normal;">(Net P/L Total: ${fmt(combinedPLNet)})</span>` : '';
                combinedEl.innerHTML = `${combinedPL >= 0 ? '+' : ''}${fmt(combinedPL)} PLN <span style="font-size:0.75rem;opacity:0.8;margin-left:4px;">(${roi >= 0 ? '+' : ''}${roi.toFixed(1)}%)</span>${netLabel}`;
                combinedEl.style.color = combinedPL >= 0 ? 'var(--green)' : 'var(--red)';
            }

            const gains = Math.max(0, taxableProfit);
            const tax = gains * BELKA_RATE;

            // Update Hero P/L Tooltip
            const heroPLTooltip = document.getElementById('heroPLTooltip');
            const xtbPLTooltip = document.getElementById('xtbPLTooltip');
            if (heroPLTooltip) {
                const xtbROI = liveStocks.cost > 0 ? (totalPL / liveStocks.cost * 100) : 0;
                
                if (xtbPLTooltip) {
                    const rSign = realizedPln >= 0 ? '+' : '';
                    const dSign = dividendPln >= 0 ? '+' : '';
                    const tSign = stockTotalPl >= 0 ? '+' : '';
                    const uSign = totalPL >= 0 ? '+' : '';
                    const cashRealizedSign = cashRealizedPln >= 0 ? '+' : '';
                    xtbPLTooltip.innerHTML = `
                        <div style="text-align:left;min-width:240px;line-height:1.45;font-weight:normal;">
                            <div style="font-size:0.62rem;color:var(--muted);text-transform:uppercase;letter-spacing:0.04em;margin-bottom:6px;">Jak liczyć P/L</div>
                            <div>Niezrealizowany: <b style="color:${totalPL >= 0 ? 'var(--green)' : 'var(--red)'}">${uSign}${fmt(totalPL)}</b> <span style="font-size:0.75rem;color:var(--muted);">(netto po Belce: ${totalPLNet >= 0 ? '+' : ''}${fmt(totalPLNet)})</span></div>
                            <div>Zrealizowany (Closed Positions): <b style="color:${realizedPln >= 0 ? 'var(--green)' : 'var(--red)'}">${stmtPl ? rSign + fmt(realizedPln) : '—'}</b></div>
                            <div>Dywidendy netto: <b style="color:${dividendPln >= 0 ? 'var(--green)' : 'var(--red)'}">${stmtPl ? dSign + fmt(dividendPln) : '—'}</b></div>
                            <div style="border-top:1px dashed var(--border);margin-top:4px;padding-top:4px;color:var(--cyan);">Realnie zrealizowane w gotówce: <b>${stmtPl ? cashRealizedSign + fmt(cashRealizedPln) : '—'}</b> <span style="font-size:0.75rem;color:var(--muted);">(brutto: zamknięte ${rSign}${fmt(realizedPln)} · dyw. ${dSign}${fmt(dividendPln)})</span></div>
                            <div style="border-top:1px dashed var(--border);margin-top:4px;padding-top:4px;">łącznie: <b style="color:${stockTotalPl >= 0 ? 'var(--green)' : 'var(--red)'}">${tSign}${fmt(stockTotalPl)}</b> <span style="font-size:0.75rem;color:var(--muted);">(netto: ${stockTotalPlNet >= 0 ? '+' : ''}${fmt(stockTotalPlNet)})</span></div>
                            <div style="margin-top:6px;color:var(--muted);">ROI vs koszt (tylko niezreal.): <span style="color: ${xtbROI >= 0 ? 'var(--green)' : 'var(--red)'}; font-weight: bold;">${xtbROI >= 0 ? '+' : ''}${xtbROI.toFixed(2)}%</span></div>
                        </div>`;
                }

                heroPLTooltip.innerHTML = `
                    <div style="margin-bottom: 8px; border-bottom: 1px solid var(--border); padding-bottom: 4px;">
                        <span style="font-size: 0.7rem; color: var(--muted); text-transform: uppercase;">Kapitał pracujący (live z pozycji)</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; gap: 20px; margin-bottom: 4px;">
                        <span style="color: var(--muted);">Wartość akcji ("Moje pozycje"):</span>
                        <span style="font-weight: 700; color: var(--primary);">${fmt(liveStocks.value)} PLN</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; gap: 20px; margin-bottom: 4px;">
                        <span style="color: var(--muted);">Prywatna pożyczka:</span>
                        <span style="font-weight: 700; color: var(--green);">${fmt(d.loan || 0)} PLN</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; gap: 20px; margin-top: 6px; border-top: 1px dashed var(--border); padding-top: 6px; font-weight: bold;">
                        <span>Razem Kapitał pracujący:</span>
                        <span style="color: var(--text);">${fmt(workingCapital)} PLN</span>
                    </div>

                    <div style="margin-top: 12px; margin-bottom: 8px; border-bottom: 1px solid var(--border); padding-bottom: 4px;">
                        <span style="font-size: 0.7rem; color: var(--muted); text-transform: uppercase;">Wolne środki (Rozpis live)</span>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 2px; font-size: 0.75rem; padding-left: 5px;">
                        <div style="display:flex; justify-content:space-between;"><span style="color:var(--muted);">↳ Bank account:</span><span>${fmt(d.cash + cashEurPLN)} PLN</span></div>
                        <div style="display:flex; justify-content:space-between;"><span style="color:var(--muted);">↳ Free Cash (USD):</span><span>${fmt(d.free_usd || 0)} $ (${fmt((d.free_usd || 0) * (d.usdpln || 1))} PLN)</span></div>
                        <div style="display:flex; justify-content:space-between;"><span style="color:var(--muted);">↳ Free Cash (EUR):</span><span>${fmt(d.free_eur || 0)} € (${fmt((d.free_eur || 0) * (d.eurpln || 1))} PLN)</span></div>
                        <div style="display:flex; justify-content:space-between;"><span style="color:var(--muted);">↳ Free Cash (PLN Account):</span><span>${fmt(d.free_pln || 0)} PLN</span></div>
                        <div style="display:flex; justify-content:space-between;"><span style="color:var(--muted);">↳ Free Cash (IKE):</span><span>${fmt(d.free_ike || 0)} PLN</span></div>
                        <div style="display:flex; justify-content:space-between;"><span style="color:var(--muted);">↳ Free Cash - Trade Republic:</span><span>${fmt(d.free_tr || 0)} PLN</span></div>
                        <div style="display:flex; justify-content:space-between;"><span style="color:var(--muted);">↳ XTB Card (USD):</span><span>${fmt(d.xtb_card || 0)} $ (${fmt((d.xtb_card || 0) * (d.usdpln || 1))} PLN)</span></div>
                    </div>
                    <div style="display: flex; justify-content: space-between; gap: 20px; margin-top: 8px; border-top: 1px dashed var(--border); padding-top: 6px; font-size: 0.82rem;">
                        <span style="color: var(--muted);">Suma wolnych środków:</span>
                        <span style="font-weight: 700; color: var(--cyan);">${fmt(idleCash)} PLN</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; gap: 20px; margin-top: 4px; font-size: 0.82rem; font-weight: 600;">
                        <span>Pełny majątek (Net Worth):</span>
                        <span>${fmt(fullNetWorth)} PLN</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; gap: 20px; font-size: 0.72rem; color: var(--muted); opacity: 0.85; margin-top: 1px;">
                        <span>↳ w tym wolne po kursie NBP:</span>
                        <span>${fmt(idleCash)} PLN</span>
                    </div>
                    
                    <div style="margin-top: 12px; margin-bottom: 8px; border-bottom: 1px solid var(--border); padding-bottom: 4px;">
                        <span style="font-size: 0.7rem; color: var(--muted); text-transform: uppercase;">P/L akcji = niezreal. + zreal. + dywidendy</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; gap: 20px; margin-bottom: 4px;">
                        <span style="color: var(--muted);">Niezrealizowany (MV − koszt):</span>
                        <span style="color: ${totalPL >= 0 ? 'var(--green)' : 'var(--red)'}; font-weight: 600;">${totalPL >= 0 ? '+' : ''}${fmt(totalPL)} PLN</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; gap: 20px; margin-bottom: 4px; padding-left: 10px; font-size: 0.8rem;">
                        <span style="color: var(--muted);">Zrealizowany (wyciągi):</span>
                        <span style="color: ${realizedPln >= 0 ? 'var(--green)' : 'var(--red)'};">${stmtPl ? ((realizedPln >= 0 ? '+' : '') + fmt(realizedPln)) : '—'}</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; gap: 20px; margin-bottom: 4px; padding-left: 10px; font-size: 0.8rem;">
                        <span style="color: var(--muted);">Dywidendy netto:</span>
                        <span style="color: ${dividendPln >= 0 ? 'var(--green)' : 'var(--red)'};">${stmtPl ? ((dividendPln >= 0 ? '+' : '') + fmt(dividendPln)) : '—'}</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; gap: 20px; margin-bottom: 4px;">
                        <span style="color: var(--muted);">P/L akcji łącznie:</span>
                        <span style="color: ${stockTotalPl >= 0 ? 'var(--green)' : 'var(--red)'}; font-weight: 600;">${stockTotalPl >= 0 ? '+' : ''}${fmt(stockTotalPl)} PLN</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; gap: 20px; margin-bottom: 4px; padding-left: 10px; font-size: 0.8rem;">
                        <span style="color: var(--muted);">↳ ROI vs koszt (niezreal.):</span>
                        <span style="color: ${xtbROI >= 0 ? 'var(--green)' : 'var(--red)'};">${xtbROI >= 0 ? '+' : ''}${xtbROI.toFixed(2)}%</span>
                    </div>
                    ${belkaTax > 0 ? `
                    <div style="display: flex; justify-content: space-between; gap: 20px; margin-bottom: 4px; padding-left: 10px; font-size: 0.8rem;">
                        <span style="color: var(--muted);">↳ Belka (szac.):</span>
                        <span style="color: var(--purple); opacity: 0.9;">-${fmt(belkaTax)} PLN</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; gap: 20px; margin-bottom: 8px; padding-left: 10px; font-size: 0.8rem;">
                        <span style="color: var(--muted);">↳ Net (po Belce):</span>
                        <span style="color: var(--green); opacity: 0.9;">${fmt(totalPLNet)} PLN</span>
                    </div>` : ''}
                    <div style="display: flex; justify-content: space-between; gap: 20px; margin-bottom: 4px;">
                        <span style="color: var(--muted);">Private Loan P/L:</span>
                        <span style="color: ${loanProfit >= 0 ? 'var(--green)' : 'var(--red)'}; font-weight: 600;">${loanProfit >= 0 ? '+' : ''}${fmt(loanProfit)} PLN</span>
                    </div>
                    <div style="margin-top: 8px; border-top: 1px solid var(--border); padding-top: 4px; display: flex; justify-content: space-between; gap: 20px;">
                        <span style="font-weight: bold;">Combined P/L:</span>
                        <span style="color: ${combinedPL >= 0 ? 'var(--green)' : 'var(--red)'}; font-weight: bold;">${combinedPL >= 0 ? '+' : ''}${fmt(combinedPL)} PLN ${belkaTax > 0 ? `<span style="font-weight:normal;opacity:0.85;">(${combinedPLNet >= 0 ? '+' : ''}${fmt(combinedPLNet)} PLN netto)</span>` : ''}</span>
                    </div>
                `;
            }

            queueInputsPersistence({
                cash: d.cash, cash_eur: d.cash_eur, free_usd: d.free_usd, free_eur: d.free_eur, free_pln: d.free_pln, free_ike: d.free_ike, free_tr: d.free_tr,
                xtb_card: d.xtb_card,
                loan: d.loan, usdpln: d.usdpln, eurpln: d.eurpln, loanRate: d.loanRate,
                usd: d.usd, pln: d.pln, ike: d.ike, eur: d.eur, investment: d.investment, tr: d.tr,
                xtbCalibOffset: xtbCalibOffset,
                trCalibOffset: trCalibOffset,
                xtbBrokerEquityPLN: Number.isFinite(xtbBrokerEquityPLN) && xtbBrokerEquityPLN > 0 ? xtbBrokerEquityPLN : 0,
                xtbBrokerEquitySource: xtbBrokerEquitySource || '',
                xtbBrokerEquityAt: xtbBrokerEquityAt || ''
            });

            const snapsForDrawdown = getCachedSnapshots();
            updateDrawdown(viewWorking, snapsForDrawdown);
            updateHeroTwrBadge();
            updateInvestmentDisplay();

            document.getElementById('totalWealth').title =
                `Net worth (gotówka + pożyczka + XTB + TR) = ${fmt(fullNetWorth)} PLN\n` +
                `Kapitał pracujący (pozycje + pożyczka) = ${fmt(workingCapital)} PLN\n` +
                `↳ Pozycje akcyjne: ${fmt(liveStocks.value)} PLN\n` +
                `↳ Prywatna pożyczka: ${fmt(d.loan || 0)} PLN\n` +
                `↳ Gotówka i wolne środki: ${fmt(idleCash)} PLN`;
            document.getElementById('h-loan').textContent = fmt(d.loan) + ' PLN';
            // Consolidated XTB Value
            const hXtbCash = document.getElementById('h-xtb-cash');
            if (hXtbCash) {
                hXtbCash.textContent = fmt(viewXTB) + ' PLN';
                const free = getBrokerFreeCash();
                const pos = computeXtbPositionTotals(d);
                const usdMarket = pos.usdNative;
                const plnMarket = pos.plnNative;
                const ikeMarket = pos.ikePln;
                const cardPln = getXtbCardPln(d);
                const accountsText = [
                    `USD: ${fmt(usdMarket + free.usd)} $ (wolne ${fmt(free.usd)} $, pozycje ${fmt(usdMarket)} $)`,
                    `PLN: ${fmt(plnMarket + free.pln)} PLN (wolne ${fmt(free.pln)}, pozycje ${fmt(plnMarket)})`,
                    `IKE: ${fmt(ikeMarket + free.ike)} PLN (wolne ${fmt(free.ike)}, pozycje ${fmt(ikeMarket)})`,
                    `XTB Card: ${fmt(d.xtb_card || 0)} $ (${fmt(cardPln)} PLN)`,
                ].join('\n');
                const xtbDetailText = xtbValuation.usesBrokerEquity
                    ? `Broker equity: ${fmt(totalXTB)} PLN\nModel z holdings/cash: ${fmt(xtbValuation.model)} PLN\nRóżnica broker-model: ${xtbValuation.diff >= 0 ? '+' : ''}${fmt(xtbValuation.diff)} PLN\nŹródło: ${xtbValuation.source}${xtbValuation.at ? `\nCzas: ${xtbValuation.at}` : ''}`
                    : `Model z holdings/cash: ${fmt(xtbValuation.model)} PLN${xtbCalibOffset !== 0 ? `\nOffset: ${xtbCalibOffset >= 0 ? '+' : ''}${fmt(xtbCalibOffset)} PLN` : ''}`;
                hXtbCash.title = `XTB (jak w aplikacji: pozycje + wolne środki)\n${accountsText}\n\n${xtbDetailText}`;
                hXtbCash.style.cursor = 'help';
            }
            
            // Show calibrated TR value (includes free cash + trCalibOffset) - brutto jak XTB
            const trEl = document.getElementById('h-tr');
            if (trEl) {
                trEl.textContent = fmt(viewTR) + ' PLN';
                const freeTr = d.free_tr || 0;
                const trPositions = Math.max(0, trPLN - freeTr);
                const trOffsetText = trCalibOffset !== 0 ? `\nOffset: ${trCalibOffset >= 0 ? '+' : ''}${fmt(trCalibOffset)} PLN` : '';
                trEl.title = `Trade Republic (brutto jak w apce)\nWolne: ${fmt(freeTr)} PLN\nPozycje: ${fmt(trPositions)} PLN\nRazem: ${fmt(trPLN)} PLN${trOffsetText}`;
                trEl.style.cursor = 'help';
            }
            // Update offset badge in Input Data card
            const trBadge = document.getElementById('tr-offset-badge');
            if (trBadge) {
                trBadge.textContent = trCalibOffset !== 0 ? `(offset: ${trCalibOffset >= 0 ? '+' : ''}${trCalibOffset.toFixed(0)} PLN)` : '';
            }
            
            // Values already calculated in the scope above
            const totalStocks = totalXTB + totalTR;
            currentTotalStocksPLN = totalStocks; // expose to renderIncomeAnalytics
            const totalStocksNet = totalStocks;

            // Recalculate hero-stat simulation table dynamically (heavy - deferred off hot path)
            const heroSimBody = document.getElementById('hero-loan-sim-body');
            const heroSimBaseSelect = document.getElementById('hero-loan-sim-base');
            if (heroSimBody && runHeavy && typeof PortfolioSimulation !== 'undefined') {
                const Sim = PortfolioSimulation;
                const baseType = heroSimBaseSelect ? heroSimBaseSelect.value : 'loan';
                if (heroSimBaseSelect) {
                    localStorage.setItem('hero_loan_sim_base', baseType);
                }

                let equityExpectedReturnPct = Sim.computeEquityExpectedReturn(holdingsDb, livePrices, d) * 100;
                let stockVol = Sim.computeStockVolatility(holdingsDb, livePrices, d);
                const legacyCapmPct = equityExpectedReturnPct;
                const currentCash = d.cash + cashEurPLN;
                const evalIso = document.getElementById('eval-date')?.value || (typeof todayStr === 'function' ? todayStr() : '');
                const simStartDate = (typeof getEvalDate === 'function') ? getEvalDate() : new Date();
                simStartDate.setHours(12, 0, 0, 0);
                const evalIsToday = typeof todayStr === 'function' ? (evalIso === todayStr()) : true;
                let loanAtEval = (typeof getLoanValueAtDate === 'function' && evalIso)
                    ? getLoanValueAtDate(evalIso)
                    : d.loan;
                const projPin = window.projectionPin || null;
                let simStocks = totalStocks;
                let simCash = d.cash;
                let simCashEurPLN = cashEurPLN;
                let simTotal = total;
                if (projPin) {
                    simStocks = projPin.totalStocks;
                    simCash = projPin.cash;
                    simCashEurPLN = projPin.cashEurPLN;
                    simTotal = projPin.total;
                    loanAtEval = projPin.loan;
                }
                // Horizon-aware per-ticker model (js/projection_params.js; PROJECTION_METHOD.md). Falls back to legacy flat CAPM.
                // Weights ALWAYS come from the currently loaded data: the pinned snapshot's positions, else live holdings.
                // projection_params only supplies per-ticker mu/sigma/rho (its snapshot weights are informational).
                const HM = Sim.HorizonModel;
                const hmReady = !!(HM && HM.isReady());
                let horizonWeights = {};
                let horizonWeightsSource = 'live';
                if (hmReady) {
                    if (projPin && Array.isArray(projPin.stocks) && projPin.stocks.length) {
                        horizonWeights = HM.weightsFromStocks(projPin.stocks, { usdpln: projPin.usdpln, eurpln: projPin.eurpln });
                        horizonWeightsSource = 'snapshot';
                    }
                    if (!Object.keys(horizonWeights).length) {
                        horizonWeights = HM.weightsFromHoldings(holdingsDb, livePrices, d);
                        horizonWeightsSource = projPin ? 'live-fallback' : 'live';
                    }
                }
                const horizonModelOn = Object.keys(horizonWeights).length > 0;
                // Absolute PLN per ticker for the per-ticker horizon table (same source as weights above).
                let horizonPln = {};
                if (horizonModelOn) {
                    if (projPin && Array.isArray(projPin.stocks) && projPin.stocks.length) {
                        (projPin.stocks || []).forEach(s => {
                            const v = Number(s && s.pln_value) || 0;
                            if (s && s.ticker && v > 0) horizonPln[s.ticker] = (horizonPln[s.ticker] || 0) + v;
                        });
                    } else if (Array.isArray(typeof holdingsDb !== 'undefined' ? holdingsDb : [])) {
                        (holdingsDb || []).forEach(h => {
                            if (!h || !h.ticker) return;
                            let v = 0;
                            try {
                                if (typeof valueHoldingPln === 'function') {
                                    const r = valueHoldingPln(h, d, livePrices);
                                    v = (r && r.ok) ? Number(r.plnValue) || 0 : 0;
                                } else {
                                    const price = (livePrices && livePrices[h.ticker]) || 0;
                                    const qccy = (typeof instrumentQuoteCurrency === 'function') ? instrumentQuoteCurrency(h.ticker) : 'USD';
                                    const rate = qccy === 'USD' ? d.usdpln : qccy === 'EUR' ? d.eurpln : 1;
                                    v = (h.shares || 0) * price * rate;
                                }
                            } catch (e) { v = 0; }
                            if (v > 0) horizonPln[h.ticker] = (horizonPln[h.ticker] || 0) + v;
                        });
                    }
                }
                const hmLong = horizonModelOn ? HM.portfolioStats(horizonWeights, 30) : null;
                if (hmLong) {
                    // Hero decumulation/survival sims: arithmetic mu (30y) for MC drift, sigma_p for shocks;
                    // deterministic runs get the median-consistent rate (see buildSimParams).
                    equityExpectedReturnPct = hmLong.muArith * 100;
                    stockVol = hmLong.vol;
                }
                window._horizonModelLive = hmLong ? { muPct: hmLong.muArith * 100, medianPct: hmLong.medianAnnual * 100, vol: hmLong.vol, weightsSource: horizonWeightsSource } : null;
                const networthBlendedRate = Sim.computeNetworthBlendedRate(
                    simCash, simCashEurPLN, loanAtEval, simStocks, d.loanRate / 100, equityExpectedReturnPct / 100
                ) * 100;

                // Sync rate inputs from live data when not manually overridden
                const bondRInput = document.getElementById('hero-loan-sim-bond-r');
                const stockRInput = document.getElementById('hero-loan-sim-stock-r');
                const bondRow = document.getElementById('sim-rate-row-bond');
                const stockRow = document.getElementById('sim-rate-row-stock');
                const modelBadge = document.getElementById('sim-model-badge');
                const horizonLocked = ['5', '10', '15'].includes(String(window.currentSimDuration));
                const stockRateOverridden = window.currentSimDuration === 'custom' || horizonLocked;

                if (bondRInput && window.currentSimDuration !== 'custom' && !horizonLocked) {
                    bondRInput.value = d.loanRate.toFixed(2);
                }
                if (stockRInput && window.currentSimDuration !== 'custom' && !horizonLocked) {
                    stockRInput.value = equityExpectedReturnPct.toFixed(2);
                }

                const g5 = localStorage.getItem('expected_growth_5') || '5.50';
                const g10 = localStorage.getItem('expected_growth_10') || '8.80';
                const g15 = localStorage.getItem('expected_growth_15') || '9.80';
                const b5 = document.getElementById('btnSimHorizon5');
                const b10 = document.getElementById('btnSimHorizon10');
                const b15 = document.getElementById('btnSimHorizon15');
                const btnLiveSim = document.getElementById('btnSimHorizonLive');
                if (b5) b5.textContent = `5 lat (${parseFloat(g5).toFixed(1)}%)`;
                if (b10) b10.textContent = `10 lat (${parseFloat(g10).toFixed(1)}%)`;
                if (b15) b15.textContent = `15 lat (${parseFloat(g15).toFixed(1)}%)`;
                if (btnLiveSim) btnLiveSim.textContent = hmLong ? `Model (${equityExpectedReturnPct.toFixed(1)}%)` : `CAPM (${equityExpectedReturnPct.toFixed(1)}%)`;
                if (btnLiveSim && hmLong) btnLiveSim.title = `Model per spółka, horyzont 30 l.: μ arytm. ${equityExpectedReturnPct.toFixed(2)}% (dryf MC), mediana ${(hmLong.medianAnnual * 100).toFixed(2)}%/r (ścieżki deterministyczne), σ ${(hmLong.vol * 100).toFixed(0)}%. Stary płaski CAPM: ${legacyCapmPct.toFixed(2)}%.`;

                document.querySelectorAll('.sim-dur-btn').forEach(b => {
                    b.style.borderColor = 'var(--border)';
                    b.style.color = 'var(--muted)';
                    b.style.background = 'rgba(255,255,255,0.05)';
                });
                const durStr = String(window.currentSimDuration || '');
                if (durStr === '5' && b5) {
                    b5.style.borderColor = 'var(--purple)'; b5.style.color = 'var(--purple)'; b5.style.background = 'rgba(147,51,234,0.18)';
                } else if (durStr === '10' && b10) {
                    b10.style.borderColor = 'var(--purple)'; b10.style.color = 'var(--purple)'; b10.style.background = 'rgba(147,51,234,0.18)';
                } else if (durStr === '15' && b15) {
                    b15.style.borderColor = 'var(--purple)'; b15.style.color = 'var(--purple)'; b15.style.background = 'rgba(147,51,234,0.18)';
                } else if (durStr === 'live' && btnLiveSim) {
                    btnLiveSim.style.borderColor = 'var(--purple)'; btnLiveSim.style.color = 'var(--purple)'; btnLiveSim.style.background = 'rgba(147,51,234,0.25)';
                }

                if (bondRow) bondRow.style.display = (baseType === 'stocks') ? 'none' : 'flex';
                if (stockRow) stockRow.style.display = (baseType === 'loan') ? 'none' : 'flex';

                const modelDesc = Sim.getModelDescription(baseType);
                if (modelBadge) {
                    modelBadge.textContent = modelDesc.method;
                    modelBadge.title = modelDesc.mcNote;
                }

                // Split wpłat (Bond vs Akcje)
                const splitBondInput = document.getElementById('sim-split-bond');
                const splitStockLabel = document.getElementById('sim-split-stock-label');
                let splitBondPct = splitBondInput ? parseFloat(splitBondInput.value) : parseFloat(localStorage.getItem('sim_split_bond') || '50');
                if (isNaN(splitBondPct)) splitBondPct = 50;
                splitBondPct = Math.max(0, Math.min(100, Math.round(splitBondPct)));
                if (splitBondInput && splitBondInput.value !== String(splitBondPct) && document.activeElement !== splitBondInput) {
                    splitBondInput.value = splitBondPct;
                }
                if (splitStockLabel) {
                    splitStockLabel.textContent = `${(100 - splitBondPct)}% Akcje`;
                }
                document.querySelectorAll('.sim-split-btn').forEach(b => {
                    if (b.textContent.trim().startsWith(String(splitBondPct) + '/')) {
                        b.style.borderColor = 'var(--green)';
                        b.style.color = 'var(--green)';
                        b.style.background = 'rgba(16,185,129,0.15)';
                        b.style.fontWeight = 'bold';
                    } else {
                        b.style.borderColor = 'var(--border)';
                        b.style.color = 'var(--muted)';
                        b.style.background = 'rgba(255,255,255,0.05)';
                        b.style.fontWeight = 'normal';
                    }
                });

                // Projekcja bazy i wpłat od dziś do simStartDate
                const todayD = new Date();
                todayD.setHours(12, 0, 0, 0);
                const isFutureStart = simStartDate.getTime() > todayD.getTime();
                const bondRateAnnual = (bondRInput ? parseFloat(bondRInput.value) : d.loanRate) / 100;
                const stockRateAnnual = (stockRInput ? parseFloat(stockRInput.value) : equityExpectedReturnPct) / 100;
                const gStockRate = (hmLong && !stockRateOverridden) ? hmLong.medianAnnual : stockRateAnnual;

                const initBond0 = projPin ? projPin.loan : (typeof getLoanValueAtDate === 'function' && typeof todayStr === 'function' ? getLoanValueAtDate(todayStr()) : d.loan);
                const initStocks0 = simStocks;
                const initCash0 = simCash;
                const initCashEur0 = simCashEurPLN;

                const fwdResult = (typeof Sim.projectForwardToBaseDate === 'function')
                    ? Sim.projectForwardToBaseDate({
                        baseType,
                        startDate: todayD,
                        targetDate: simStartDate,
                        loan: initBond0,
                        cash: initCash0,
                        cashEurPLN: initCashEur0,
                        totalStocks: initStocks0,
                        investment: d.investment,
                        bondRate: bondRateAnnual,
                        equityRate: gStockRate,
                        splitBondPct,
                        getDeposit: (dt) => {
                            let dep = (typeof getBudgetDepositForDate === 'function') ? getBudgetDepositForDate(dt) : 0;
                            if (!(dep > 0)) {
                                const k = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
                                const act = (typeof getActiveIncomeForMonthKey === 'function') ? getActiveIncomeForMonthKey(k) : null;
                                if (act && act.total > 0) dep = act.total;
                            }
                            return dep;
                        },
                        getLoanValueAtDate: (typeof getLoanValueAtDate === 'function') ? getLoanValueAtDate : null,
                        accumulationEnd: new Date('2030-02-28T23:59:59')
                    })
                    : {
                        daysTotal: 0,
                        bondAtTarget: loanAtEval,
                        stocksAtTarget: simStocks,
                        cashAtTarget: simCash + simCashEurPLN,
                        totalAtTarget: loanAtEval + simStocks + simCash + simCashEurPLN,
                        baseAtTarget: (baseType === 'loan') ? loanAtEval : (baseType === 'stocks' ? simStocks : (loanAtEval + simStocks + simCash + simCashEurPLN)),
                        totalDeposits: 0, totalDepositsBond: 0, totalDepositsStock: 0,
                        growthDeposits: 0, growthInitial: 0, monthsCount: 0
                    };

                // Obsługa wyjściowej kwoty (domyślnie wyliczana automatycznie, z możliwością nadpisania)
                const customBaseInput = document.getElementById('sim-custom-base-val');
                const baseModeBadge = document.getElementById('sim-base-mode-badge');
                const baseResetBtn = document.getElementById('btn-sim-base-reset');

                let customBaseValStr = customBaseInput ? customBaseInput.value.trim() : '';
                const isCustomOverridden = customBaseValStr !== '' && !isNaN(parseFloat(customBaseValStr)) && parseFloat(customBaseValStr) > 0;

                let simBaseAtEval;
                if (isCustomOverridden) {
                    const userBase = parseFloat(customBaseValStr);
                    simBaseAtEval = userBase;
                    if (baseType === 'loan') {
                        loanAtEval = userBase;
                        simStocks = 0;
                        simCash = 0;
                    } else if (baseType === 'stocks') {
                        loanAtEval = 0;
                        simStocks = userBase;
                        simCash = 0;
                    } else {
                        const ratio = fwdResult.baseAtTarget > 0 ? (userBase / fwdResult.baseAtTarget) : 1;
                        loanAtEval = fwdResult.bondAtTarget * ratio;
                        simStocks = fwdResult.stocksAtTarget * ratio;
                        simCash = fwdResult.cashAtTarget * ratio;
                    }
                    if (baseModeBadge) {
                        baseModeBadge.textContent = 'Własna';
                        baseModeBadge.style.background = 'rgba(234,179,8,0.18)';
                        baseModeBadge.style.color = 'var(--yellow)';
                    }
                    if (baseResetBtn) baseResetBtn.style.display = 'inline-block';
                } else {
                    simBaseAtEval = fwdResult.baseAtTarget;
                    loanAtEval = fwdResult.bondAtTarget;
                    simStocks = fwdResult.stocksAtTarget;
                    simCash = fwdResult.cashAtTarget;
                    if (customBaseInput && document.activeElement !== customBaseInput) {
                        customBaseInput.placeholder = Math.round(fwdResult.baseAtTarget);
                    }
                    if (baseModeBadge) {
                        baseModeBadge.textContent = 'Auto';
                        baseModeBadge.style.background = 'rgba(16,185,129,0.15)';
                        baseModeBadge.style.color = 'var(--green)';
                    }
                    if (baseResetBtn) baseResetBtn.style.display = 'none';
                }

                const horizonHintEl = document.getElementById('sim-start-horizon-hint');
                if (horizonHintEl) {
                    horizonHintEl.textContent = isFutureStart ? `(za ${formatDays(fwdResult.daysTotal)})` : '';
                }

                const breakdownBox = document.getElementById('sim-proj-breakdown-box');
                const breakdownText = document.getElementById('sim-proj-breakdown-text');
                if (breakdownBox && breakdownText) {
                    const netDepositsText = (fwdResult.growthDepositsNet != null && Math.abs(fwdResult.growthDepositsNet - fwdResult.growthDeposits) > 0.5)
                        ? ` <span style="font-size:0.52rem; color:var(--muted); font-weight:normal;">(netto +${fmt(fwdResult.growthDepositsNet)})</span>`
                        : '';
                    const netInitialText = (fwdResult.growthInitialNet != null && Math.abs(fwdResult.growthInitialNet - fwdResult.growthInitial) > 0.5)
                        ? ` <span style="font-size:0.52rem; color:var(--muted); font-weight:normal;">(netto +${fmt(fwdResult.growthInitialNet)})</span>`
                        : '';
                    const stockDepNetText = (fwdResult.growthDepositsStockNet != null && Math.abs(fwdResult.growthDepositsStockNet - fwdResult.growthDepositsStock) > 0.5)
                        ? ` <span style="font-size:0.50rem; color:var(--muted);">(netto +${fmt(fwdResult.growthDepositsStockNet)})</span>`
                        : '';
                    const stockInitNetText = (fwdResult.growthInitialStockNet != null && Math.abs(fwdResult.growthInitialStockNet - fwdResult.growthInitialStock) > 0.5)
                        ? ` <span style="font-size:0.50rem; color:var(--muted);">(netto +${fmt(fwdResult.growthInitialStockNet)})</span>`
                        : '';

                    if (isFutureStart && fwdResult.totalDeposits > 0) {
                        breakdownBox.style.display = 'block';
                        breakdownText.innerHTML = `
                            <div style="display:flex; justify-content:space-between; margin-bottom:2px; flex-wrap:wrap; gap:4px;">
                                <span>Wpłaty do ${evalIso}: <b style="color:var(--text);">${fmt(fwdResult.totalDeposits)} PLN</b> (${fwdResult.monthsCount} mc)</span>
                                <span style="color:var(--muted);">Bond: <b style="color:var(--green);">${fmt(fwdResult.totalDepositsBond)}</b> · Akcje: <b style="color:var(--purple);">${fmt(fwdResult.totalDepositsStock)}</b></span>
                            </div>
                            <div style="display:flex; justify-content:space-between; color:var(--cyan); flex-wrap:wrap; gap:4px;">
                                <span>Wzrost wpłat: <b>+${fmt(fwdResult.growthDeposits)} PLN</b>${netDepositsText}</span>
                                <span>Wzrost kapitału dziś: <b>+${fmt(fwdResult.growthInitial)} PLN</b>${netInitialText}</span>
                            </div>
                            <div style="display:flex; justify-content:space-between; color:var(--muted); font-size:0.52rem; flex-wrap:wrap; gap:4px; margin-top:2px;">
                                <span>Bond wpłaty: <b style="color:var(--green);">+${fmt(fwdResult.growthDepositsBond || 0)}</b> · Akcje wpłaty: <b style="color:var(--purple);">+${fmt(fwdResult.growthDepositsStock || 0)}</b>${stockDepNetText}</span>
                                <span>Bond dziś: <b style="color:var(--green);">+${fmt(fwdResult.growthInitialBond || 0)}</b> · Akcje dziś: <b style="color:var(--purple);">+${fmt(fwdResult.growthInitialStock || 0)}</b>${stockInitNetText}</span>
                            </div>
                            <div style="margin-top:2px; color:var(--muted); font-size:0.52rem; border-top:1px dashed rgba(255,255,255,0.08); padding-top:2px;">
                                Baza wyliczona: <b style="color:var(--text);">${fmt(fwdResult.baseAtTarget)} PLN</b> (Bond: ${fmt(fwdResult.bondAtTarget)}, Akcje: ${fmt(fwdResult.stocksAtTarget)})
                            </div>
                        `;
                    } else if (isFutureStart) {
                        breakdownBox.style.display = 'block';
                        breakdownText.innerHTML = `
                            <div style="color:var(--cyan);">
                                Wzrost kapitału do ${evalIso}: <b>+${fmt(fwdResult.growthInitial)} PLN</b>${netInitialText} · Baza wyliczona: <b style="color:var(--text);">${fmt(fwdResult.baseAtTarget)} PLN</b>
                            </div>
                            <div style="color:var(--muted); font-size:0.52rem; margin-top:2px;">
                                Bond dziś: <b style="color:var(--green);">+${fmt(fwdResult.growthInitialBond || 0)}</b> · Akcje dziś: <b style="color:var(--purple);">+${fmt(fwdResult.growthInitialStock || 0)}</b>${stockInitNetText}
                            </div>
                        `;
                    } else {
                        breakdownBox.style.display = 'none';
                    }
                }

                const heroBaseVal = document.getElementById('hero-sim-base-val');
                const heroBaseLabel = document.getElementById('hero-sim-base-label');
                if (heroBaseVal) {
                    heroBaseVal.textContent = fmt(simBaseAtEval) + ' PLN';
                    if (heroBaseLabel) {
                        if (evalIsToday) {
                            if (baseType === 'loan') {
                                heroBaseLabel.textContent = `obligacja @ ${bondRInput ? bondRInput.value : d.loanRate}%`;
                            } else if (baseType === 'stocks') {
                                heroBaseLabel.textContent = `akcje @ ${stockRInput ? stockRInput.value : equityExpectedReturnPct.toFixed(2)}% CAPM`;
                            } else {
                                heroBaseLabel.textContent = 'cały majątek · dual-rate';
                            }
                        } else {
                            const modeSuffix = isCustomOverridden ? 'własna kwota startowa' : 'auto: kapitał + wpłaty + wzrost';
                            heroBaseLabel.textContent = `baza na ${evalIso} · ${modeSuffix}`;
                        }
                        if (projPin) {
                            const pinDt = projPin.date ? new Date(projPin.date) : null;
                            const pinWhen = pinDt && !isNaN(pinDt.getTime()) ? pinDt.toLocaleDateString('pl-PL') : '';
                            heroBaseLabel.textContent += pinWhen ? ` · snapshot ${pinWhen}` : ' · snapshot';
                        }
                    }
                }

                const simBaseAmount = simBaseAtEval;

                const suggestedValEl = document.getElementById('hero-loan-sim-suggested-val');
                if (suggestedValEl) {
                    suggestedValEl.textContent = networthBlendedRate.toFixed(2) + '%';
                    suggestedValEl.dataset.value = networthBlendedRate.toFixed(2);
                    suggestedValEl.dataset.equity = equityExpectedReturnPct.toFixed(2);
                }

                const inflationPct = parseFloat(document.getElementById('sim-inflation')?.value) || 0;
                const realMode = !!document.getElementById('sim-real-toggle')?.checked;
                const realSuffix = realMode ? ` real@${inflationPct.toFixed(1)}%` : '';
                const PLAN_BIRTH_YEAR = 2004;
                const PLAN_TO_AGE = 90;
                const horizonEnd = new Date(PLAN_BIRTH_YEAR + PLAN_TO_AGE, 0, 1);
                const yearsTo90 = Math.max(1, (horizonEnd.getTime() - simStartDate.getTime()) / (365.25 * 24 * 3600 * 1000));
                const loanToday = (typeof getLoanValueAtDate === 'function' && typeof todayStr === 'function')
                    ? getLoanValueAtDate(todayStr())
                    : d.loan;
                const simStartLabel = evalIsToday
                    ? 'Dziś'
                    : `${String(simStartDate.getDate()).padStart(2, '0')}.${String(simStartDate.getMonth() + 1).padStart(2, '0')}.${simStartDate.getFullYear()}`;
                const evalBaseHint = evalIsToday ? 'dziś' : simStartLabel;

                // Projection income = avg budget income to 02.2030 (renta do 31.10.2028 wg orzeczenia social security).
                let activeIncomeVal = getProjectionActiveIncome(simStartDate);
                let expensesVal = parseFloat(document.getElementById('standaloneTotalCost')?.textContent.replace(/[^0-9.]/g, '')) || 1272.34;
                const fiEarly = updateDynamicFIDisplays(simTotal);
                expensesVal = expensesVal || fiEarly.monthly;
                let netSurplusVal = Math.max(0, activeIncomeVal - expensesVal);

                const survivalExpenses = parseFloat(document.getElementById('sim-survival-expenses')?.value)
                    || parseFloat(document.getElementById('hero-loan-sim-custom-w')?.value)
                    || expensesVal;
                const survivalEconomics = createSurvivalEconomicsGetter(survivalExpenses);

                function buildSimParams(monthlyWithdrawal, forRealistic) {
                    return Sim.buildSimConfig(baseType, {
                        loan: loanAtEval,
                        cash: simCash,
                        cashEurPLN: simCashEurPLN,
                        totalStocks: simStocks,
                        investment: d.investment,
                        loanRate: d.loanRate,
                        equityRate: equityExpectedReturnPct / 100,
                        bondRateOverride: bondRInput ? parseFloat(bondRInput.value) : d.loanRate,
                        equityRateOverride: stockRInput ? parseFloat(stockRInput.value) : equityExpectedReturnPct,
                        stockVol,
                        // Horizon model: deterministic paths grow at the median rate (volatility drag), MC keeps arithmetic mu.
                        equityRateDetOverride: (hmLong && !stockRateOverridden) ? hmLong.medianAnnual * 100 : undefined,
                        seed: Sim.DEFAULT_MC_SEED, // reproducible MC percentiles
                        monthlyWithdrawal,
                        realMode,
                        inflationPct,
                        accumulationEnd: new Date('2030-02-28T23:59:59'),
                        startDate: simStartDate,
                        horizonEnd,
                        netSurplus: netSurplusVal,
                        splitBondPct,
                        getMonthEconomics: (monthIdx, monthDate) => {
                            const econ = survivalEconomics(monthIdx, monthDate);
                            return {
                                activeIncome: econ.activeIncome,
                                passiveIncome: forRealistic ? 0 : econ.passiveIncome,
                                expenses: forRealistic ? 0 : expensesVal
                            };
                        }
                    });
                }

                function rateHeaderLabel() {
                    if (baseType === 'loan') {
                        const r = bondRInput ? parseFloat(bondRInput.value) : d.loanRate;
                        return `${r.toFixed(2)}% obligacja${realSuffix}`;
                    }
                    if (baseType === 'stocks') {
                        const r = stockRInput ? parseFloat(stockRInput.value) : equityExpectedReturnPct;
                        return `${r.toFixed(2)}% ${(hmLong && !stockRateOverridden) ? 'model' : 'CAPM'}${realSuffix}`;
                    }
                    const b = bondRInput ? parseFloat(bondRInput.value) : d.loanRate;
                    const s = stockRInput ? parseFloat(stockRInput.value) : equityExpectedReturnPct;
                    return `${b.toFixed(1)}% oblig. + ${s.toFixed(1)}% akcje${realSuffix}`;
                }

                function searchMaxWithdrawalMinYears(daysFor, baseAmount, minYears = 30) {
                    if (baseAmount <= 0) return { amount: 0, lastsForever: false, minYears };
                    const minDays = Math.round(minYears * 365);
                    const survives = (w) => {
                        const days = daysFor(w);
                        return days === Infinity || days >= minDays;
                    };
                    let lo = 0;
                    let hi = Math.max(200, baseAmount * 0.012);
                    let guard = 0;
                    while (survives(hi) && guard++ < 28) hi *= 1.5;
                    if (survives(hi) && hi >= baseAmount * 0.2) {
                        return { amount: hi, lastsForever: true, minYears };
                    }
                    for (let i = 0; i < 24; i++) {
                        const mid = (lo + hi) / 2;
                        if (survives(mid)) lo = mid;
                        else hi = mid;
                    }
                    return { amount: lo, lastsForever: false, minYears, actualDays: daysFor(lo) };
                }

                function searchMaxSustainableWithdrawal(daysFor, baseAmount) {
                    return searchMaxWithdrawalMinYears(daysFor, baseAmount, 30).amount;
                }

                const activeTabVal = document.querySelector('.sim-tab.active')?.id || 'tab-sim-std';
                const tranches = [1500, 2000, 2500, 3000];

                const heroSimCached = (() => {
                    const heroSimCacheKey = [
                        baseType, simBaseAmount, loanAtEval, bondRInput?.value, stockRInput?.value,
                        netSurplusVal, expensesVal, inflationPct, realMode, activeTabVal,
                        d.loan, loanToday, simStocks, simTotal, projPin ? projPin.date : '', survivalExpenses,
                        evalIso, simStartDate.toISOString().slice(0, 10), splitBondPct,
                        isCustomOverridden ? customBaseValStr : ''
                    ].join('|');
                    if (window._heroSimCacheKey === heroSimCacheKey && window._heroSimCache) {
                        return window._heroSimCache;
                    }
                    const result = {
                        maxStd: searchMaxWithdrawalMinYears((w) => Sim.runDecumulation(buildSimParams(w, false)), simBaseAmount, 30),
                        maxReal: searchMaxWithdrawalMinYears((w) => Sim.runRealistic(buildSimParams(w, true)), simBaseAtEval, yearsTo90),
                        trancheStd: {},
                        trancheReal: {}
                    };
                    tranches.forEach(w => {
                        result.trancheStd[w] = Sim.runDecumulation(buildSimParams(w, false));
                        result.trancheReal[w] = Sim.runRealistic(buildSimParams(w, true));
                    });
                    window._heroSimCacheKey = heroSimCacheKey;
                    window._heroSimCache = result;
                    return result;
                })();
                const maxStdResult = heroSimCached.maxStd;
                const maxRealResult = heroSimCached.maxReal;
                const maxStdWithdrawal = maxStdResult.amount;
                const maxRealWithdrawal = maxRealResult.amount;

                const headerRateEl = document.getElementById('hero-loan-sim-header-rate');
                if (headerRateEl) headerRateEl.textContent = `Czas (${rateHeaderLabel()})`;
                const headerRateRealEl = document.getElementById('hero-loan-sim-header-rate-real');
                if (headerRateRealEl) {
                    const rOnly = rateHeaderLabel().replace(realSuffix, '');
                    const inflBit = realMode ? ` · infl. ${inflationPct.toFixed(1)}%` : '';
                    if (simStartDate < new Date('2030-02-28T23:59:59')) {
                        headerRateRealEl.textContent = `${simStartLabel}→02.2030 + ${rOnly} → do 90 lat${inflBit}`;
                    } else {
                        headerRateRealEl.textContent = `${simStartLabel} + ${rOnly} → do 90 lat${inflBit}`;
                    }
                }
                if (modelBadge && activeTabVal === 'tab-sim-real') {
                    const splitDesc = `split: ${splitBondPct}% bond / ${(100 - splitBondPct)}% akcje`;
                    if (isFutureStart) {
                        modelBadge.textContent = `Start ${simStartLabel} (baza z uwzględnieniem wpłat i wzrostu do ${simStartLabel}, ${splitDesc}). Dalszy inflow do 02.2030, potem wypłata do 90 lat.`;
                        modelBadge.title = `Do ${simStartLabel}: doliczone wpłaty wg splitu i ich wzrost, oraz wzrost kapitału początkowego.`;
                    } else {
                        modelBadge.textContent = `${simStartLabel}→02.2030: znany inflow (${splitDesc}) + wzrost @ stopie bazy. Potem wypłata do 90 lat. Inflacja na wydatki, zwroty nominalne.`;
                        modelBadge.title = 'Inflow do 02.2030 trafia do Bond i akcji wg wybranego splitu.';
                    }
                }

                function formatRealisticDays(days) {
                    if (days === Infinity) return 'do 90 lat';
                    return formatDays(days);
                }

                function runForTranche(w) {
                    if (activeTabVal === 'tab-sim-real') return heroSimCached.trancheReal[w];
                    return heroSimCached.trancheStd[w];
                }

                let htmlStd = '';
                tranches.forEach(w => {
                    const days = runForTranche(w);
                    htmlStd += `
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.03);">
                            <td style="padding: 3px 4px; font-weight: 500; border: none; font-size: 0.68rem; text-align: left;">po ${w} PLN</td>
                            <td style="padding: 3px 4px; text-align: right; color: var(--green); font-weight: bold; border: none; font-size: 0.68rem;">${formatDays(days)}</td>
                        </tr>
                    `;
                });
                heroSimBody.innerHTML = htmlStd;

                const heroSimRealBody = document.getElementById('hero-loan-sim-real-body');
                if (heroSimRealBody) {
                    let htmlReal = '';
                    tranches.forEach(w => {
                        const days = heroSimCached.trancheReal[w];
                        htmlReal += `
                            <tr style="border-bottom: 1px solid rgba(255,255,255,0.03);">
                                <td style="padding: 3px 4px; font-weight: 500; border: none; font-size: 0.68rem; text-align: left;">po ${w} PLN</td>
                                <td style="padding: 3px 4px; text-align: right; color: var(--green); font-weight: bold; border: none; font-size: 0.68rem;">${formatRealisticDays(days)}</td>
                            </tr>
                        `;
                    });
                    heroSimRealBody.innerHTML = htmlReal;
                }

                const customWInput = document.getElementById('hero-loan-sim-custom-w');
                const survivalExpInput = document.getElementById('sim-survival-expenses');
                const customResEl = document.getElementById('hero-loan-sim-custom-res');
                let customW = 2000;

                const survivalSummaryEl = document.getElementById('sim-survival-summary');
                const survivalBodyEl = document.getElementById('hero-loan-sim-survival-body');
                const survivalFootnoteEl = document.getElementById('sim-survival-footnote');

                function buildSurvivalConfig() {
                    const cfg = buildSimParams(0, false);
                    cfg.monthlyExpenses = survivalExpenses;
                    cfg.realMode = realMode;
                    cfg.inflationPct = inflationPct;
                    const bondNominal = bondRInput ? parseFloat(bondRInput.value) : d.loanRate;
                    const equityNominal = stockRInput ? parseFloat(stockRInput.value) : equityExpectedReturnPct;
                    cfg.bondRate = bondNominal / 100;
                    cfg.equityRate = equityNominal / 100;
                    cfg.getMonthEconomics = (monthIdx, monthDate) => {
                        const econ = survivalEconomics(monthIdx, monthDate);
                        return {
                            activeIncome: econ.activeIncome,
                            passiveIncome: econ.passiveIncome
                        };
                    };
                    return cfg;
                }

                const nowEcon = survivalEconomics(0, new Date((getEvalDate() || new Date()).getFullYear(), (getEvalDate() || new Date()).getMonth(), 1));
                const spendableNow = nowEcon.activeIncome + nowEcon.passiveIncome;
                const netGapNow = Math.max(0, survivalExpenses - spendableNow);
                const surplusNow = Math.max(0, spendableNow - survivalExpenses);

                if (survivalSummaryEl && survivalBodyEl) {
                    const survResult = Sim.runSurvivalSim(buildSurvivalConfig());
                    const totalLabel = survResult.broke ? formatDays(survResult.totalDays) : '∞';
                    const inflNote = realMode ? ` (wydatki +${inflationPct}%/rok)` : '';

                    survivalSummaryEl.innerHTML = `
                        <div style="font-size:0.75rem; font-weight:700; color:var(--green); margin-bottom:4px;">Wytrzymałość: ${totalLabel}${inflNote}</div>
                        <div style="font-size:0.58rem; color:var(--muted);">Wydatki <b style="color:var(--text);">${fmt(survivalExpenses)}</b> PLN/mc · Dochód znany <b style="color:var(--cyan);">${fmt(spendableNow)}</b> PLN/mc</div>
                    `;

                    const rows = [
                        ['Luka netto dziś (z portfela)', netGapNow > 0 ? `${fmt(netGapNow)} PLN/mc` : '0 - pokryte dochodem'],
                        ['Surplus dziś (→ portfel)', surplusNow > 0 ? `+${fmt(surplusNow)} PLN/mc` : '-'],
                        ['Miesięcy: dochód wystarcza', String(survResult.monthsIncomeCovered)],
                        ['Miesięcy: dopłata z portfela', String(survResult.monthsPortfolioUsed)],
                        ['Pierwsza dopłata z portfela', survResult.firstPortfolioMonth || '-'],
                        ['Śr. luka gdy portfel', survResult.avgNetGap > 0 ? `${fmt(survResult.avgNetGap)} PLN/mc` : '-'],
                        ['Majątek na koniec', survResult.broke ? '0 PLN' : `${fmt(survResult.endingNetWorth)} PLN`]
                    ];

                    survivalBodyEl.innerHTML = rows.map(([k, v]) => `
                        <tr style="border-bottom:1px solid rgba(255,255,255,0.04);">
                            <td style="padding:3px 4px; color:var(--muted);">${k}</td>
                            <td style="padding:3px 4px; text-align:right; font-weight:600; color:var(--text);">${v}</td>
                        </tr>
                    `).join('');

                    if (survivalFootnoteEl) {
                        survivalFootnoteEl.innerHTML = `Dochód: renta <b>${fmt(nowEcon.renta)}</b> · stypendium <b>${fmt(nowEcon.stypendium)}</b> · pasywny <b>${fmt(nowEcon.passiveIncome)}</b> (odsetki pożyczki + gotówka). Harmonogram z budżetu - renta do 31.10.2026, potem do 31.10.2028.`;
                    }

                    if (activeTabVal === 'tab-sim-survival' && customResEl) {
                        customResEl.textContent = totalLabel;
                        customResEl.title = `Pokryte dochodem: ${survResult.monthsIncomeCovered} mc · Z portfela: ${survResult.monthsPortfolioUsed} mc`;
                    }
                }

                if (customWInput && customResEl && activeTabVal !== 'tab-sim-survival') {
                    customW = parseFloat(customWInput.value) || 0;
                    if (customW <= 0) {
                        customResEl.textContent = '0d';
                    } else {
                        const cfg = buildSimParams(customW, activeTabVal === 'tab-sim-real');
                        const days = activeTabVal === 'tab-sim-real' ? Sim.runRealistic(cfg) : Sim.runDecumulation(cfg);
                        customResEl.textContent = activeTabVal === 'tab-sim-real' ? formatRealisticDays(days) : formatDays(days);
                    }
                }

                const mcBody = document.getElementById('hero-loan-sim-mc-body');
                if (mcBody) {
                    const activeTab = document.querySelector('.sim-tab.active')?.id || 'tab-sim-std';
                    if (activeTab === 'tab-sim-mc' && customW > 0) {
                        const mcCfg = buildSimParams(customW, false);
                        // MC for stocks/networth: include accumulation until 2030 (surplus → akcje)
                        mcCfg.realistic = baseType !== 'loan';
                        const mcRes = Sim.runMonteCarlo(mcCfg);

                        if (baseType === 'loan') {
                            mcBody.innerHTML = `
                                <tr><td colspan="2" style="text-align:center;color:var(--muted);font-size:0.62rem;padding:8px;line-height:1.3;">
                                    Obligacja @ stałej stopie - wynik deterministyczny (bez zmienności).<br>
                                    <span style="color:var(--green);font-weight:bold;">${formatDays(mcRes.p50)}</span> przy ${customW} PLN/mc
                                </td></tr>`;
                        } else {
                            mcBody.innerHTML = `
                                <tr style="border-bottom: 1px solid rgba(255,255,255,0.03);">
                                    <td style="padding: 3px 4px; font-weight: 500; border: none; font-size: 0.68rem; text-align: left; color: var(--red);">Bezpieczny (90% Conf.)</td>
                                    <td style="padding: 3px 4px; text-align: right; color: var(--red); font-weight: bold; border: none; font-size: 0.68rem;">${formatDays(mcRes.p90)}</td>
                                </tr>
                                <tr style="border-bottom: 1px solid rgba(255,255,255,0.03);">
                                    <td style="padding: 3px 4px; font-weight: 500; border: none; font-size: 0.68rem; text-align: left; color: var(--purple);">Mediana (50% Conf.)</td>
                                    <td style="padding: 3px 4px; text-align: right; color: var(--purple); font-weight: bold; border: none; font-size: 0.68rem;">${formatDays(mcRes.p50)}</td>
                                </tr>
                                <tr style="border-bottom: 1px solid rgba(255,255,255,0.03);">
                                    <td style="padding: 3px 4px; font-weight: 500; border: none; font-size: 0.68rem; text-align: left; color: var(--green);">Optymistyczny (10% Conf.)</td>
                                    <td style="padding: 3px 4px; text-align: right; color: var(--green); font-weight: bold; border: none; font-size: 0.68rem;">${formatDays(mcRes.p10)}</td>
                                </tr>
                                <tr style="border-bottom: 1px solid rgba(255,255,255,0.03); background: rgba(255,255,255,0.02);">
                                    <td style="padding: 3px 4px; font-weight: 500; border: none; font-size: 0.62rem; text-align: left; color: var(--muted);">Szansa na 2 lata:</td>
                                    <td style="padding: 3px 4px; text-align: right; color: var(--cyan); font-weight: bold; border: none; font-size: 0.62rem;">${mcRes.prob2Y.toFixed(1)}%</td>
                                </tr>
                                <tr style="border-bottom: 1px solid rgba(255,255,255,0.03); background: rgba(255,255,255,0.02);">
                                    <td style="padding: 3px 4px; font-weight: 500; border: none; font-size: 0.62rem; text-align: left; color: var(--muted);">Szansa na 5 lat:</td>
                                    <td style="padding: 3px 4px; text-align: right; color: var(--cyan); font-weight: bold; border: none; font-size: 0.62rem;">${mcRes.prob5Y.toFixed(1)}%</td>
                                </tr>
                                <tr style="border-bottom: 1px solid rgba(255,255,255,0.03); background: rgba(255,255,255,0.02);">
                                    <td style="padding: 3px 4px; font-weight: 500; border: none; font-size: 0.62rem; text-align: left; color: var(--muted);">Szansa na 10 lat:</td>
                                    <td style="padding: 3px 4px; text-align: right; color: var(--cyan); font-weight: bold; border: none; font-size: 0.62rem;">${(mcRes.prob10Y ?? 0).toFixed(1)}%</td>
                                </tr>
                                <tr style="border-bottom: 1px solid rgba(255,255,255,0.03); background: rgba(255,255,255,0.02);">
                                    <td style="padding: 3px 4px; font-weight: 500; border: none; font-size: 0.62rem; text-align: left; color: var(--muted);">Szansa na 30 lat:</td>
                                    <td style="padding: 3px 4px; text-align: right; color: var(--cyan); font-weight: bold; border: none; font-size: 0.62rem;">${(mcRes.prob30Y ?? 0).toFixed(1)}%</td>
                                </tr>`;
                        }

                        if (customResEl && baseType !== 'loan') {
                            const detDays = activeTabVal === 'tab-sim-real'
                                ? Sim.runRealistic(buildSimParams(customW, true))
                                : Sim.runDecumulation(buildSimParams(customW, false));
                            customResEl.title = `Deterministycznie: ${formatDays(detDays)}\nMediana (MC): ${formatDays(mcRes.p50)}\nBezpiecznie (MC): ${formatDays(mcRes.p90)}\n\nZmienność akcji: ${mcRes.stockVol.toFixed(1)}%`;
                        }
                    }
                }

                // === Growth Forecast: Multi-Horizon + Scope (Networth / Stocks / Bond) + Inflow switch ===
                const stockGrowthPanel = document.getElementById('sim-stock-growth-panel');
                const stockGrowthBody = document.getElementById('sim-stock-growth-body');
                const stockGrowthCapmInput = document.getElementById('sim-stock-growth-capm');
                const stockGrowthVolInput = document.getElementById('sim-stock-growth-vol');
                const stockGrowthExplainer = document.getElementById('sim-stock-growth-explainer');
                const stockGrowthNwRow = document.getElementById('sim-stock-growth-nw-row');
                const stockGrowthFootnote = document.getElementById('sim-stock-growth-footnote');
                const growthHighlightBox = document.getElementById('sim-growth-highlight-box');
                const liveCapmPct = equityExpectedReturnPct;
                const liveVolPct = stockVol * 100;
                // Per-ticker horizon model is used unless the user typed CAPM or sigma by hand (then legacy flat CAPM path).
                const useHorizonModel = horizonModelOn && !window.simStockCapmTouched && !window.simStockVolTouched;
                const growthEvalDate = (typeof getEvalDate === 'function' ? getEvalDate() : null) || new Date();
                const yearsToDate = (dt) => Math.max(0, (dt.getTime() - growthEvalDate.getTime()) / (365.25 * 86400000));
                const growthKeyYears = (key) => {
                    if (key === 'grad') return yearsToDate(new Date('2030-02-28T23:59:59'));
                    if (key === 'custom') return parseInt(document.getElementById('sim-growth-custom-years')?.value, 10) || 5;
                    const m = /^y(\d+)$/.exec(String(key || 'y5'));
                    return m ? parseInt(m[1], 10) : 5;
                };
                const hmOpts = { realMode, inflationPct: parseFloat(inflationPct) || 0 };
                const hmStatsFor = (years, opts) => useHorizonModel ? HM.portfolioStats(horizonWeights, Math.max(1, years), opts || { realMode: false }) : null;
                const hmSelStats = hmStatsFor(growthKeyYears(window.growthSelectedHorizonKey || 'y5'));

                if (stockGrowthCapmInput && !window.simStockCapmTouched) {
                    const capmFromSim = (stockRInput && stockRInput.value)
                        ? parseFloat(stockRInput.value)
                        : liveCapmPct;
                    stockGrowthCapmInput.value = capmFromSim.toFixed(1);
                }
                if (stockGrowthVolInput && !window.simStockVolTouched) {
                    stockGrowthVolInput.value = liveVolPct.toFixed(0);
                }
                if (hmSelStats) {
                    // Show the model's nominal arithmetic mean for the selected horizon and portfolio sigma (PLN).
                    if (stockGrowthCapmInput) stockGrowthCapmInput.value = (hmSelStats.muArith * 100).toFixed(1);
                    if (stockGrowthVolInput) stockGrowthVolInput.value = (hmSelStats.vol * 100).toFixed(0);
                }

                const growthCapmPct = stockGrowthCapmInput
                    ? parseFloat(stockGrowthCapmInput.value) || liveCapmPct
                    : (stockRInput ? parseFloat(stockRInput.value) : liveCapmPct);
                const growthVolPct = stockGrowthVolInput
                    ? parseFloat(stockGrowthVolInput.value) || liveVolPct
                    : liveVolPct;
                const growthVol = growthVolPct / 100;

                // Scope: 'networth' | 'stocks' | 'loan'
                const scopeSelect = document.getElementById('sim-growth-scope');
                const growthScope = scopeSelect ? scopeSelect.value : (simTotal > simStocks ? 'networth' : 'stocks');

                // Inflow toggle: whether to include net surplus (renta/stypendium/praca) up to 02.2030
                const includeSurplusToggle = document.getElementById('sim-growth-include-surplus');
                const includeSurplus = includeSurplusToggle ? includeSurplusToggle.checked : true;
                const effectiveSurplus = includeSurplus ? netSurplusVal : 0;

                // Custom horizon selection
                if (!window.growthSelectedHorizonKey) window.growthSelectedHorizonKey = 'y5';
                const customYearsInput = document.getElementById('sim-growth-custom-years');
                const customYears = customYearsInput ? parseInt(customYearsInput.value, 10) || 5 : 5;

                if (stockGrowthPanel && (simStocks > 0 || loanAtEval > 0)) {
                    stockGrowthPanel.style.display = 'block';
                    const evalDate = getEvalDate() || new Date();
                    const gradDate = new Date('2030-02-28T23:59:59');
                    const addYears = (y) => {
                        const dt = new Date(evalDate.getTime());
                        dt.setFullYear(dt.getFullYear() + y);
                        return dt;
                    };
                    const bondNominal = bondRInput ? parseFloat(bondRInput.value) : d.loanRate;
                    const isStocksOnly = (growthScope === 'stocks');

                    const growthCfg = {
                        baseType: growthScope,
                        loan: loanAtEval,
                        cash: simCash,
                        cashEurPLN: simCashEurPLN,
                        totalStocks: simStocks,
                        investment: d.investment,
                        bondRate: Sim.toEffectiveRate(bondNominal / 100, inflationPct, realMode),
                        equityRate: Sim.toEffectiveRate(growthCapmPct / 100, inflationPct, realMode),
                        stockVol: growthVol,
                        netSurplus: effectiveSurplus,
                        startDate: evalDate,
                        surplusEnd: gradDate,
                        stocksOnly: isStocksOnly,
                        trials: 400
                    };

                    const horizonDefs = [
                        { key: 'grad', label: '02.2030', endDate: gradDate },
                        { key: 'y3', label: '+3 lata', endDate: addYears(3) },
                        { key: 'y5', label: '+5 lat', endDate: addYears(5) },
                        { key: 'y10', label: '+10 lat', endDate: addYears(10) },
                        { key: 'y15', label: '+15 lat', endDate: addYears(15) }
                    ];

                    if (![3, 5, 10, 15].includes(customYears) && customYears > 0) {
                        horizonDefs.push({
                            key: 'custom',
                            label: `+${customYears} lat`,
                            endDate: addYears(customYears),
                            isCustom: true
                        });
                        horizonDefs.sort((a, b) => a.endDate.getTime() - b.endDate.getTime());
                    }

                    const hmAsOf = (useHorizonModel && window.PROJECTION_PARAMS) ? window.PROJECTION_PARAMS.asOf : '';
                    const hmWeightsKey = useHorizonModel ? Object.keys(horizonWeights).sort().map(k => `${k}:${horizonWeights[k].toFixed(4)}`).join(',') : '';
                    const cacheKey = `${useHorizonModel ? 'HM' + hmAsOf + '|' + hmWeightsKey : 'CAPM|' + growthCapmPct + '|' + growthVolPct}|${growthScope}|${simStocks}|${loanAtEval}|${simCash}|${simTotal}|${projPin ? projPin.date : ''}|${effectiveSurplus}|${bondNominal}|${realMode}|${inflationPct}|${customYears}|${evalDate.toISOString().slice(0, 10)}`;
                    if (useHorizonModel && (window._stockProjCacheKey !== cacheKey || !window._stockProjCache)) {
                        // Horizon model: det = median path (volatility drag), MC = lognormal + Student-t, 400 trials.
                        const hmRes = HM.project({
                            ...growthCfg,
                            weights: horizonWeights,
                            horizons: horizonDefs,
                            getDeposit: includeSurplus ? (typeof getBudgetDepositForDate === 'function' ? getBudgetDepositForDate : null) : null,
                            realMode: hmOpts.realMode,
                            inflationPct: hmOpts.inflationPct
                        });
                        window._stockProjCacheKey = cacheKey;
                        window._stockProjCache = { mc: hmRes.mc, det: {}, breakdown: {}, model: 'horizon' };
                        horizonDefs.forEach(h => {
                            const x = hmRes.det[h.key];
                            if (!x) return;
                            window._stockProjCache.det[h.key] = isStocksOnly ? x.taxable : (growthScope === 'loan' ? x.taxFree : x.netWorth);
                            window._stockProjCache.breakdown[h.key] = x;
                        });
                    } else if (window._stockProjCacheKey !== cacheKey || !window._stockProjCache) {
                        window._stockProjCacheKey = cacheKey;
                        window._stockProjCache = {
                            mc: Sim.projectGrowthHorizonsMC(growthCfg, horizonDefs),
                            det: {},
                            breakdown: {}
                        };
                        horizonDefs.forEach(h => {
                            const acc = Sim.projectAccumulation({
                                ...growthCfg,
                                accumulationEnd: h.endDate,
                                surplusEnd: gradDate
                            });
                            const detVal = isStocksOnly ? acc.taxable : (growthScope === 'loan' ? acc.taxFree : acc.netWorth);
                            window._stockProjCache.det[h.key] = detVal;
                            window._stockProjCache.breakdown[h.key] = acc;
                        });
                    }
                    const mcGrowth = window._stockProjCache.mc;
                    const detRows = window._stockProjCache.det;
                    const breakdownRows = window._stockProjCache.breakdown;

                    const initialVal = isStocksOnly ? simStocks : (growthScope === 'loan' ? loanAtEval : simTotal);

                    let activeH = horizonDefs.find(h => h.key === window.growthSelectedHorizonKey);
                    if (!activeH) {
                        activeH = horizonDefs.find(h => h.key === 'y5') || horizonDefs[0];
                        window.growthSelectedHorizonKey = activeH.key;
                    }

                    // Update Horizon Buttons Style
                    document.querySelectorAll('.sim-horizon-btn').forEach(btn => {
                        const hKey = btn.id.replace('btnGrowthH-', '');
                        if (hKey === window.growthSelectedHorizonKey) {
                            btn.style.background = 'rgba(147,51,234,0.25)';
                            btn.style.borderColor = 'var(--purple)';
                            btn.style.color = 'var(--purple)';
                            btn.style.fontWeight = 'bold';
                        } else {
                            btn.style.background = 'rgba(255,255,255,0.06)';
                            btn.style.borderColor = 'var(--border)';
                            btn.style.color = 'var(--muted)';
                            btn.style.fontWeight = 'normal';
                        }
                    });

                    if (growthHighlightBox) {
                        const r = mcGrowth.horizons[activeH.key];
                        const det = detRows[activeH.key] || (r ? r.p50 : 0);
                        const med = r ? r.p50 : det;
                        const p10 = r ? r.p10 : det;
                        const p90 = r ? r.p90 : det;
                        const gain = med - initialVal;
                        const gainPct = initialVal > 0 ? (gain / initialVal * 100) : 0;
                        const mult = initialVal > 0 ? (med / initialVal) : 1;
                        const bkd = breakdownRows[activeH.key] || {};
                        const dateFormatted = `${String(activeH.endDate.getMonth() + 1).padStart(2, '0')}.${activeH.endDate.getFullYear()}`;

                        let breakdownDetails = '';
                        if (growthScope === 'networth') {
                            breakdownDetails = `Bond: <b>${fmt(bkd.taxFree || 0)}</b> PLN · Akcje: <b>${fmt(bkd.taxable || 0)}</b> PLN`;
                        } else if (growthScope === 'stocks') {
                            breakdownDetails = `Akcje ${useHorizonModel ? '(model per spółka)' : 'CAPM'}: <b>${fmt(bkd.taxable || 0)}</b> PLN`;
                        } else {
                            breakdownDetails = `Bond: <b>${fmt(bkd.taxFree || 0)}</b> PLN`;
                        }
                        const endLimit = (activeH.endDate < gradDate) ? activeH.endDate : gradDate;
                        const surplusDays = Math.max(0, Math.round((endLimit.getTime() - evalDate.getTime()) / 86400000));
                        const surplusMonths = Math.max(0, Math.round(surplusDays / 30));
                        const surplusTotal = (includeSurplus && effectiveSurplus > 0) ? (surplusMonths * effectiveSurplus) : 0;
                        const surplusPart = surplusTotal > 0 ? ` · Wpłaty: <b>+${fmt(surplusTotal)}</b> PLN` : '';

                        growthHighlightBox.innerHTML = `
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                                <span>Wybrany horyzont: <b style="color:var(--text);">${activeH.label} (${dateFormatted})</b></span>
                                <span style="color:var(--cyan); font-weight:700;">Dziś: ${fmt(initialVal)} PLN</span>
                            </div>
                            <div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 3px;">
                                <span style="font-size: 0.72rem; font-weight: 800; color: var(--purple);">Mediana: ${fmt(med)} PLN</span>
                                <span style="font-size: 0.62rem; font-weight: 700; color: ${gain >= 0 ? 'var(--green)' : 'var(--red)'};">
                                    ${gain >= 0 ? '+' : ''}${fmt(gain)} PLN (${gain >= 0 ? '+' : ''}${gainPct.toFixed(1)}% · ×${mult.toFixed(2)})
                                </span>
                            </div>
                            <div style="font-size: 0.52rem; color: var(--muted); display: flex; justify-content: space-between; border-top: 1px solid rgba(255,255,255,0.06); padding-top: 3px;">
                                <span>${breakdownDetails}${surplusPart}</span>
                                <span title="Rozrzut Monte Carlo p10 pesymistyczny do p90 optymistyczny">p10: ${fmt(p10)} · p90: ${fmt(p90)}</span>
                            </div>
                        `;
                    }

                    if (stockGrowthExplainer) {
                        const capmSource = window.simStockCapmTouched ? 'ręcznie' : 'z Modelu CAPM';
                        const volSource = window.simStockVolTouched ? 'ręcznie' : 'z wag portfela';
                        const activeRf = (typeof PortfolioSimulation !== 'undefined' && typeof PortfolioSimulation.getRiskFreeRate === 'function')
                            ? PortfolioSimulation.getRiskFreeRate()
                            : (parseFloat(document.getElementById('capmRfInput')?.value) || 4.68);
                        const activeMrp = (typeof PortfolioSimulation !== 'undefined' && typeof PortfolioSimulation.getMarketPremium === 'function')
                            ? PortfolioSimulation.getMarketPremium()
                            : (parseFloat(document.getElementById('capmMrpInput')?.value) || 5.25);
                        const surplusTxt = (includeSurplus && effectiveSurplus > 0)
                            ? `Inwestowanie nadwyżki <b>${fmt(effectiveSurplus)}</b> PLN/mc średnio w spółki wg CAPM.`
                            : `Czysty wzrost obecnego kapitału (0 PLN nowych dopłat).`;
                        if (useHorizonModel && hmSelStats) {
                            const P = window.PROJECTION_PARAMS || {};
                            const hmd = HM.describe() || {};
                            const selYears = growthKeyYears(window.growthSelectedHorizonKey || 'y5');
                            const rfH = HM.interpMap(P.derived?.rfUSByHorizon || {}, Math.max(1, selYears)) * 100;
                            const erpH = HM.interpMap(P.derived?.erpByHorizon || {}, Math.max(1, selYears)) * 100;
                            const pctPl = (x, dgt = 1) => x.toFixed(dgt).replace('.', ',');
                            stockGrowthExplainer.innerHTML = `<b>Model horyzontowy per spółka</b> (parametry z ${P.asOf || '?'}; szacunki): `
                                + `μ arytm. <b>${pctPl(hmSelStats.muArith * 100)}%</b>/r, mediana <b>${pctPl(hmSelStats.medianAnnual * 100)}%</b>/r (nominalnie, PLN)${realMode ? `, realnie ~${pctPl(hmStatsFor(selYears, hmOpts).medianAnnual * 100)}%/r (infl. ${inflationPct}%)` : ''} dla ~${pctPl(selYears, 0)} l.; `
                                + `<b>σ ${pctPl(hmSelStats.vol * 100, 0)}%</b> (vol per spółka + korelacje 3l, shrink). `
                                + `CAPM: rf UST(H) ${pctPl(rfH, 2)}% (krzywa ${hmd.usCurveDate || '?'}) + β Blume × ERP(H) ${pctPl(erpH, 2)}% (CMA ${hmd.cma10yGeoPct ?? '?'}% geo 10l → ERP implikowane Damodaran ${hmd.erpImpliedPct ?? '?'}%), `
                                + `mieszane z implied return z fundamentów (FCF/E·P + wzrost wygasający do 4%, stockanalysis.com). USD/PLN: błądzenie losowe (0 dryfu). Ogony: t-Student ν=${hmd.studentTDf ?? '?'}. Gotówka 0%. `
                                + `Wagi: ${horizonWeightsSource === 'snapshot' ? 'z wczytanego snapshotu' : (horizonWeightsSource === 'live-fallback' ? 'live (snapshot bez listy pozycji)' : 'z bieżących pozycji')}. `
                                + `Wpisz CAPM/σ ręcznie, aby wrócić do płaskiego CAPM. ${surplusTxt}`;
                        } else {
                        stockGrowthExplainer.innerHTML = `<b>CAPM ${growthCapmPct.toFixed(1)}%</b> (${capmSource}: Rf ${activeRf.toFixed(2).replace('.', ',')}% + β×${activeMrp.toFixed(2).replace('.', ',')}%). <b>σ ${growthVolPct.toFixed(0)}%</b> (${volSource}). ${surplusTxt}`;
                        }
                    }

                    if (stockGrowthBody) {
                        stockGrowthBody.innerHTML = horizonDefs.map(h => {
                            const r = mcGrowth.horizons[h.key];
                            if (!r) return '';
                            const det = detRows[h.key];
                            const hRowStats = useHorizonModel ? hmStatsFor(growthKeyYears(h.key), hmOpts) : null; // same nominal/real mode as the table
                            const detTitle = det ? ` title="${useHorizonModel ? 'Ścieżka medianowa modelu (bez losowości)' : 'Średni CAPM bez losowości'}: ${fmt(det)} PLN"` : '';
                            const rowRateTxt = hRowStats ? ` <span style="font-size:0.5rem; color:var(--muted);" title="Model: mediana %/r ${realMode ? 'realnie' : 'nominalnie'} (μ arytm. ${(hRowStats.muArith * 100).toFixed(1)}%, σ ${(hRowStats.vol * 100).toFixed(0)}%)">~${(hRowStats.medianAnnual * 100).toFixed(1).replace('.', ',')}%/r</span>` : '';
                            const isSelected = (h.key === window.growthSelectedHorizonKey);
                            const rowBg = isSelected ? 'background: rgba(147,51,234,0.12);' : '';
                            return `
                                <tr onclick="setGrowthHorizonKey('${h.key}')" style="border-bottom: 1px solid rgba(255,255,255,0.04); cursor: pointer; ${rowBg}" title="Kliknij, aby ustawić ten horyzont jako aktywny">
                                    <td style="padding: 3px 3px; color: ${isSelected ? 'var(--purple)' : 'var(--muted)'}; font-weight: ${isSelected ? '700' : '500'};">${isSelected ? '▶ ' : ''}${h.label}${rowRateTxt}</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--red); font-weight: 600;"${detTitle}>${fmt(r.p10)}</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--purple); font-weight: 700;">${fmt(r.p50)}</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--green); font-weight: 600;">${fmt(r.p90)}</td>
                                </tr>`;
                        }).join('');
                    }

                    const perTickerBody = document.getElementById('sim-stock-per-ticker-body');
                    const perTickerTitle = document.getElementById('sim-stock-per-ticker-title');
                    if (perTickerBody) {
                        if (useHorizonModel && hmSelStats && HM && typeof HM.perTickerGrowth === 'function') {
                            const selY = growthKeyYears(window.growthSelectedHorizonKey || 'y5');
                            const rows = HM.perTickerGrowth(horizonWeights, selY, horizonPln, hmOpts);
                            const pct1 = x => (x * 100).toFixed(1).replace('.', ',') + '%';
                            const hLbl = (activeH && activeH.label) || (selY + ' l.');
                            if (perTickerTitle) perTickerTitle.textContent = `Per spolka - ${hLbl} (mediana modelu)`;
                            let html = rows.map(r => `
                                <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                                    <td style="padding: 3px 3px; font-weight: 700;">${r.ticker}${r.hasParams ? '' : ' <span title="Brak parametrow - przyblizenie CAPM">≈</span>'}</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--muted);">${pct1(r.weight)}</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--muted);">${pct1(r.muArith)}/r</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--muted);">${pct1(r.medianAnnual)}/r</td>
                                    <td style="padding: 3px 3px; text-align: right;">${fmt(r.plnNow)}</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--purple); font-weight: 700;">${fmt(r.futureMedian)}</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--muted); font-size: 0.52rem;">${fmt(r.p10)}-${fmt(r.p90)}</td>
                                </tr>`).join('');
                            const bondR = (typeof d !== 'undefined' && d && d.loanRate) || 7;
                            if (loanAtEval > 0) {
                                const bf = loanAtEval * Math.pow(1 + bondR / 100, selY);
                                html += `
                                <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                                    <td style="padding: 3px 3px; font-weight: 700;">Bond</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--muted);">-</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--muted);">${pct1(bondR / 100)}/r</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--muted);">${pct1(bondR / 100)}/r</td>
                                    <td style="padding: 3px 3px; text-align: right;">${fmt(loanAtEval)}</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--green); font-weight: 700;">${fmt(bf)}</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--muted); font-size: 0.52rem;">pewne</td>
                                </tr>`;
                            }
                            if (simCash > 0) {
                                html += `
                                <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                                    <td style="padding: 3px 3px; font-weight: 700;">Gotowka</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--muted);">-</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--muted);">0,0%/r</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--muted);">0,0%/r</td>
                                    <td style="padding: 3px 3px; text-align: right;">${fmt(simCash)}</td>
                                    <td style="padding: 3px 3px; text-align: right; font-weight: 700;">${fmt(simCash)}</td>
                                    <td style="padding: 3px 3px; text-align: right; color: var(--muted); font-size: 0.52rem;">0%</td>
                                </tr>`;
                            }
                            perTickerBody.innerHTML = html;
                        } else if (!useHorizonModel) {
                            perTickerBody.innerHTML = `<tr><td colspan="7" style="padding: 3px; color: var(--muted);">Reczny CAPM - tabela per spolka tylko w modelu horyzontowym (Auto).</td></tr>`;
                        }
                    }

                    if (stockGrowthNwRow) {
                        const bkdActive = breakdownRows[activeH.key];
                        if (bkdActive && growthScope !== 'loan' && d.loan > 0) {
                            stockGrowthNwRow.style.display = 'block';
                            stockGrowthNwRow.innerHTML = `Bond: <b style="color:var(--green);">${fmt(bkdActive.taxFree || 0)}</b> PLN · Akcje: <b style="color:var(--purple);">${fmt(bkdActive.taxable || 0)}</b> PLN`;
                        } else {
                            stockGrowthNwRow.style.display = 'none';
                        }
                    }

                    if (stockGrowthFootnote) {
                        const eqLbl = useHorizonModel ? 'model per spółka' : 'CAPM';
                        const scopeLabel = growthScope === 'networth' ? `Cały majątek (dual-rate: Bond + akcje ${eqLbl})` : (growthScope === 'stocks' ? `Tylko portfel akcji (${eqLbl})` : 'Tylko Bond');
                        const mcTxt = useHorizonModel
                            ? `MC ${mcGrowth.trials} symulacji · model per spółka (${(window.PROJECTION_PARAMS || {}).asOf || '?'}; PROJECTION_METHOD.md) · σ ${growthVolPct.toFixed(0)}% · gotówka 0%.`
                            : `MC ${mcGrowth.trials} symulacji @ CAPM ${growthCapmPct.toFixed(1)}% · σ ${growthVolPct.toFixed(0)}% · gotówka 0%.`;
                        stockGrowthFootnote.innerHTML = `${scopeLabel} · ${mcTxt}${realMode ? ` Zwroty realne (−${inflationPct}% infl.).` : ''}${projPin ? ` Baza ze snapshotu ${projPin.date ? new Date(projPin.date).toLocaleDateString('pl-PL') : ''}: XTB ${fmt(projPin.xtb)} + TR ${fmt(projPin.tr)} PLN.` : ''}`;
                    }
                } else if (stockGrowthPanel) {
                    stockGrowthPanel.style.display = 'none';
                }

                // === Top growth forecast table (1/5/10/20 y, p10/p50/p90, nominal + real, NW + stocks) ===
                renderGrowthTopCard({
                    Sim, HM, hmReady, horizonWeights, horizonWeightsSource, projPin,
                    startDate: projPin && projPin.date && !isNaN(new Date(projPin.date).getTime()) ? new Date(projPin.date) : new Date(simStartDate.getTime()),
                    loan: loanAtEval, cash: simCash, cashEurPLN: simCashEurPLN, stocks: simStocks, total: simTotal,
                    investment: d.investment, loanRatePct: d.loanRate, inflationPct, netSurplus: netSurplusVal,
                    activeIncome: activeIncomeVal, expenses: expensesVal
                });

                // Keep legacy hidden field in sync for prompts / setSimDuration
                const legacyRInput = document.getElementById('hero-loan-sim-custom-r');
                if (legacyRInput) {
                    if (baseType === 'loan') legacyRInput.value = (bondRInput ? bondRInput.value : d.loanRate);
                    else if (baseType === 'stocks') legacyRInput.value = (stockRInput ? stockRInput.value : equityExpectedReturnPct.toFixed(2));
                    else legacyRInput.value = networthBlendedRate.toFixed(2);
                }

                const simRateEff = Sim.toEffectiveRate(
                    (baseType === 'loan' ? d.loanRate : equityExpectedReturnPct) / 100,
                    inflationPct, realMode
                );
                const suggestedRate = baseType === 'loan' ? d.loanRate
                    : baseType === 'stocks' ? equityExpectedReturnPct
                    : networthBlendedRate;
                const simRate = (legacyRInput ? parseFloat(legacyRInput.value) : suggestedRate) / 100;

                // === Planning readouts: dynamic FI from live Koszty i cashflow costs ===
                const fi = fiEarly;
                const monthlyNeed = fi.monthly;
                const fiReq3 = fi.fiReq3;
                const fiReq4 = fi.fiReq4;
                const fiReqEl = document.getElementById('sim-fi-required');
                if (fiReqEl) {
                    fiReqEl.textContent = fmtK(fiReq3) + ' / ' + fmtK(fiReq4);
                    fiReqEl.title = `Dynamiczny majątek FI - przeliczany na żywo z Miesięcznych Kosztów (${fmt(monthlyNeed)} PLN/mc):\n3% SWR: ${fmt(fiReq3)} PLN\n4% SWR: ${fmt(fiReq4)} PLN\nZmiana kosztów → natychmiast nowy cel.`;
                }
                const fiFormulaEl = document.getElementById('sim-fi-formula');
                if (fiFormulaEl) {
                    fiFormulaEl.textContent = monthlyNeed > 0
                        ? `${fmt(monthlyNeed)} PLN/mc × 12 ÷ 3% · 4%: ${fmt(fiReq4)} PLN`
                        : 'Ustaw koszty w Samodzielnym Życiu';
                }
                const fiProg = fi.progress3;
                const fiProgEl = document.getElementById('sim-fi-progress');
                if (fiProgEl) fiProgEl.textContent = fiProg.toFixed(0) + '%';
                const fiBar = document.getElementById('sim-fi-bar');
                if (fiBar) fiBar.style.width = Math.min(100, Math.max(0, fiProg)) + '%';

                // Max sustainable monthly withdrawal (30+ year horizon, current sim base)
                const maxSusEl = document.getElementById('sim-max-sustainable');
                let maxSustainableMonthly = maxStdWithdrawal;
                if (maxSusEl) {
                    if (simBaseAmount <= 0 || maxStdWithdrawal <= 0) {
                        maxSusEl.textContent = '0';
                        maxSustainableMonthly = 0;
                    } else {
                        maxSustainableMonthly = maxStdWithdrawal;
                        maxSusEl.textContent = maxStdResult.lastsForever
                            ? `≥${fmt(maxStdWithdrawal)}`
                            : fmt(maxStdWithdrawal);
                        maxSusEl.title = `Maks. wypłata przy której portfel trzyma min. 30 lat (${rateHeaderLabel()})${realSuffix}. Nie jest to gwarancja - patrz 3% SWR.`;
                    }
                }

                // === Withdrawal landscape: phase gate + safe tiers (research CAPM 2026-06-30) ===
                const swr3Monthly = fi.safeMonthly3;
                const swr4Monthly = fi.safeMonthly4;
                const fmtGap = (amount, need) => {
                    const diff = amount - need;
                    if (diff >= 0) return `+${fmt(diff)}`;
                    return `−${fmt(Math.abs(diff))}`;
                };
                const gapColor = (amount, need) => amount >= need ? 'var(--green)' : 'var(--red)';

                const setGap = (id, amount, need) => {
                    const el = document.getElementById(id);
                    if (!el) return;
                    el.textContent = fmtGap(amount, need);
                    el.style.color = gapColor(amount, need);
                };

                const w3El = document.getElementById('sim-withdraw-3pct');
                const w4El = document.getElementById('sim-withdraw-4pct');
                const needEl = document.getElementById('sim-need-monthly');
                if (w3El) w3El.textContent = fmt(swr3Monthly);
                if (w4El) w4El.textContent = fmt(swr4Monthly);
                if (needEl) needEl.textContent = fmt(monthlyNeed);
                setGap('sim-withdraw-3pct-gap', swr3Monthly, monthlyNeed);
                setGap('sim-withdraw-4pct-gap', swr4Monthly, monthlyNeed);
                setGap('sim-max-sustainable-gap', maxSustainableMonthly, monthlyNeed);

                activeIncomeVal = getProjectionActiveIncome(simStartDate); // renta do 31.10.2028 (social security 30.10.2026)
                expensesVal = parseFloat(document.getElementById('standaloneTotalCost')?.textContent.replace(/[^0-9.]/g, '')) || monthlyNeed;
                netSurplusVal = Math.max(0, activeIncomeVal - expensesVal);

                const phaseEndDate = new Date('2030-02-28T23:59:59');
                const evalDate = simStartDate;
                const inAccumulation = evalDate < phaseEndDate;
                const msToPhase = Math.max(0, phaseEndDate.getTime() - evalDate.getTime());
                const monthsToPhase = Math.ceil(msToPhase / (30.4375 * 24 * 3600 * 1000));

                const heroLivingPrimary = document.getElementById('hero-living-primary');
                const heroLivingCompare = document.getElementById('hero-living-compare');
                const heroLivingLines = document.getElementById('hero-living-lines');
                const bondRatePct = bondRInput ? parseFloat(bondRInput.value) : d.loanRate;
                const stockRatePct = stockRInput ? parseFloat(stockRInput.value) : equityExpectedReturnPct;
                const effBond = Sim.toEffectiveRate(bondRatePct / 100, inflationPct, realMode);
                const effCash = Sim.toEffectiveRate(Sim.CASH_YIELD, inflationPct, realMode); // cash 0% since 2026-09-30
                const passiveSafeMonthly = (loanAtEval * effBond + (simCash + simCashEurPLN) * effCash) / 12;
                const fmtMax = (res) => res.lastsForever ? `≥${fmt(res.amount)}` : fmt(res.amount);

                if (heroLivingPrimary && heroLivingCompare && heroLivingLines) {
                    const needColor = (amt) => amt >= monthlyNeed ? 'var(--green)' : 'var(--yellow)';
                    if (inAccumulation) {
                        let projSwr3 = 0;
                        if (simTotal > 0 && horizonModelOn && !stockRateOverridden) {
                            // Median path of the per-ticker horizon model (nominal, cash 0%).
                            const hmProj = HM.project({
                                baseType, loan: loanAtEval, cash: simCash, cashEurPLN: simCashEurPLN, totalStocks: simStocks,
                                investment: d.investment, bondRate: bondRatePct / 100, weights: horizonWeights, startDate: evalDate,
                                horizons: [{ key: 'grad', endDate: phaseEndDate }], netSurplus: netSurplusVal, surplusEnd: phaseEndDate, trials: 0
                            });
                            const g = hmProj.det.grad;
                            projSwr3 = (g ? g.netWorth : 0) * 0.03 / 12; // same basis as legacy proj.netWorth
                        } else if (simTotal > 0) {
                            const proj = Sim.projectAccumulation({
                                baseType,
                                loan: loanAtEval,
                                cash: simCash,
                                cashEurPLN: simCashEurPLN,
                                totalStocks: simStocks,
                                investment: d.investment,
                                bondRate: bondRatePct / 100,
                                equityRate: stockRatePct / 100,
                                accumulationEnd: phaseEndDate,
                                startDate: evalDate,
                                netSurplus: netSurplusVal
                            });
                            projSwr3 = proj.netWorth * 0.03 / 12;
                        }
                        const post2030 = maxRealResult.amount;
                        heroLivingPrimary.innerHTML = `Po 2030 (do 90 lat): <span style="color:${needColor(post2030)}">${fmtMax(maxRealResult)} PLN/mc</span>`;
                        const covers = post2030 >= monthlyNeed;
                        heroLivingCompare.innerHTML = `Twoja potrzeba: <b>${fmt(monthlyNeed)} PLN/mc</b> · `
                            + (covers
                                ? '<span style="color:var(--green);">model pokrywa</span>'
                                : `<span style="color:var(--yellow);">brakuje ~${fmt(monthlyNeed - post2030)}</span>`);
                        heroLivingLines.innerHTML = `
                            <div><b>${evalIsToday ? 'Dziś' : evalIso} (akumulacja):</b> utrzymuj się z pracy - nie z portfela.</div>
                            <div>Bezpiecznie 3% SWR dziś: <b>${fmt(swr3Monthly)} PLN/mc</b> (za mało na samodzielność - normalne)</div>
                            <div>Dochód pasywny oblig.+cash @ ${bondRatePct}% / ${(Sim.CASH_YIELD * 100).toFixed(2).replace('.', ',')}%: <b>${fmt(passiveSafeMonthly)} PLN/mc</b> (bez zjadania kapitału)</div>
                            <div>Po 2030 przy 3% SWR z projekcji: <b>${fmt(projSwr3)} PLN/mc</b></div>
                            <div>Model od ${evalBaseHint} (std, 30 lat): <b>${fmtMax(maxStdResult)} PLN/mc</b></div>`;
                    } else {
                        const primaryAmt = swr3Monthly;
                        heroLivingPrimary.innerHTML = `Bezpiecznie 3% SWR: <span style="color:${needColor(primaryAmt)}">${fmt(primaryAmt)} PLN/mc</span>`;
                        heroLivingCompare.innerHTML = `Klasycznie 4%: <b>${fmt(swr4Monthly)} PLN/mc</b> · potrzeba <b>${fmt(monthlyNeed)} PLN/mc</b>`;
                        heroLivingLines.innerHTML = `
                            <div>Model dual-rate min. 30 lat (std): <b>${fmtMax(maxStdResult)} PLN/mc</b></div>
                            <div>Dochód pasywny oblig.+cash: <b>${fmt(passiveSafeMonthly)} PLN/mc</b></div>
                            <div>Realistyczny plan (do 90 lat): <b>${fmtMax(maxRealResult)} PLN/mc</b></div>`;
                    }
                    heroLivingPrimary.title = 'Kwoty na życie z portfela. 3% SWR = konserwatywna reguła emerytalna. Realistyczny = inflow do 02.2030 + wzrost, potem wypłata do 90 lat z inflacją.';
                }

                const phaseBadge = document.getElementById('sim-phase-badge');
                const phaseCountdown = document.getElementById('sim-phase-countdown');
                const phaseAction = document.getElementById('sim-phase-action');
                const actionSummary = document.getElementById('sim-action-summary');

                if (phaseBadge) {
                    if (inAccumulation) {
                        phaseBadge.textContent = 'AKUMULACJA';
                        phaseBadge.style.background = 'rgba(16,185,129,0.15)';
                        phaseBadge.style.color = 'var(--green)';
                        phaseBadge.style.borderColor = 'rgba(16,185,129,0.35)';
                    } else {
                        phaseBadge.textContent = 'WYPŁATA';
                        phaseBadge.style.background = 'rgba(147,51,234,0.15)';
                        phaseBadge.style.color = 'var(--purple)';
                        phaseBadge.style.borderColor = 'rgba(147,51,234,0.35)';
                    }
                }
                if (phaseCountdown) {
                    if (inAccumulation) {
                        phaseCountdown.textContent = `Do końca fazy akumulacji (28 lut 2030): ~${monthsToPhase} mies. · Dochód aktywny pokrywa koszty - portfel tylko rośnie.`;
                    } else {
                        phaseCountdown.textContent = 'Faza wypłaty: brak dochodu aktywnego - koszty z portfela.';
                    }
                }
                if (phaseAction) {
                    if (inAccumulation) {
                        phaseAction.innerHTML = `<strong style="color:var(--green);">TERAZ: wpłacaj</strong> - kieruj surplus <strong>${fmt(netSurplusVal)} PLN/mc</strong> do IKE/akcji. <strong style="color:var(--yellow);">Nie wypłacaj</strong> z portfela (bezpiecznie dziś tylko ~${fmt(swr3Monthly)} PLN/mc - za mało na samodzielne życie).`;
                        phaseAction.style.borderColor = 'rgba(16,185,129,0.25)';
                    } else {
                        const ready3 = swr3Monthly >= monthlyNeed;
                        const ready4 = swr4Monthly >= monthlyNeed;
                        const readyMax = maxSustainableMonthly >= monthlyNeed;
                        if (ready3) {
                            phaseAction.innerHTML = `<strong style="color:var(--green);">MOŻESZ WYPŁACAĆ</strong> - 3% SWR (${fmt(swr3Monthly)} PLN/mc) pokrywa potrzebę ${fmt(monthlyNeed)} PLN/mc.`;
                            phaseAction.style.borderColor = 'rgba(16,185,129,0.35)';
                        } else if (ready4) {
                            phaseAction.innerHTML = `<strong style="color:var(--cyan);">WYPŁATA OSTROŻNA</strong> - 4% SWR (${fmt(swr4Monthly)} PLN/mc) pokrywa potrzebę, ale 3% (${fmt(swr3Monthly)} PLN/mc) jeszcze nie.`;
                            phaseAction.style.borderColor = 'rgba(34,211,238,0.3)';
                        } else if (readyMax) {
                            phaseAction.innerHTML = `<strong style="color:var(--purple);">MODEL OPTYMISTYCZNY</strong> - dual-rate pozwala na ~${fmt(maxSustainableMonthly)} PLN/mc (30+ lat), ale 3% SWR (${fmt(swr3Monthly)} PLN/mc) jest bezpieczniejszą regułą.`;
                            phaseAction.style.borderColor = 'rgba(147,51,234,0.3)';
                        } else {
                            phaseAction.innerHTML = `<strong style="color:var(--red);">ZA WCZEŚNIE NA PEŁNĄ WYPŁATĘ</strong> - potrzeba ${fmt(monthlyNeed)} PLN/mc, bezpiecznie max ${fmt(swr3Monthly)} PLN/mc. Wróć do pracy lub obniż koszty.`;
                            phaseAction.style.borderColor = 'rgba(239,68,68,0.3)';
                        }
                    }
                }
                if (actionSummary) {
                    actionSummary.classList.remove('landscape-signal--deposit', 'landscape-signal--withdraw');
                    actionSummary.style.background = '';
                    actionSummary.style.borderColor = '';
                    actionSummary.style.color = '';
                    if (inAccumulation) {
                        if (netSurplusVal > 0) {
                            actionSummary.innerHTML = `<strong>Wpłata:</strong> +${fmt(netSurplusVal)} PLN/mc → akcje (IKE). <strong>Wypłata z portfela:</strong> wstrzymana do FI - dziś bezpiecznie ~${fmt(swr3Monthly)} PLN/mc vs potrzeba ${fmt(monthlyNeed)} PLN/mc.`;
                            actionSummary.classList.add('landscape-signal--deposit');
                        } else {
                            actionSummary.innerHTML = `<strong>Uwaga:</strong> brak surplusu (dochód ≤ koszty). Nie wypłacaj z portfela - zwiększ dochód lub obniż koszty.`;
                            actionSummary.style.background = 'rgba(234,179,8,0.08)';
                            actionSummary.style.borderColor = 'rgba(234,179,8,0.25)';
                            actionSummary.style.color = 'var(--yellow)';
                        }
                    } else {
                        const safeTake = Math.min(monthlyNeed, swr3Monthly);
                        if (swr3Monthly >= monthlyNeed) {
                            actionSummary.innerHTML = `<strong>Wypłata:</strong> do ${fmt(monthlyNeed)} PLN/mc miesięcznie - pokryte 3% SWR.`;
                            actionSummary.classList.add('landscape-signal--deposit');
                        } else {
                            actionSummary.innerHTML = `<strong>Wypłata:</strong> max bezpiecznie ~${fmt(safeTake)} PLN/mc (3% SWR). Pełna potrzeba ${fmt(monthlyNeed)} PLN/mc.`;
                            actionSummary.classList.add('landscape-signal--withdraw');
                            actionSummary.style.background = 'rgba(234,179,8,0.08)';
                            actionSummary.style.borderColor = 'rgba(234,179,8,0.25)';
                            actionSummary.style.color = 'var(--yellow)';
                        }
                    }
                }

                // Shared projection config: the 2030 card and Monthly Budget date tooltips use
                // exactly the same Przeglad assumptions (bond/stock rate, growth, inflation, inflow).
                const budgetGrowthTemplate = {
                    baseType: 'networth',
                    loan: loanAtEval,
                    cash: simCash,
                    cashEurPLN: simCashEurPLN,
                    totalStocks: simStocks,
                    investment: d.investment,
                    bondRate: Sim.toEffectiveRate((bondRInput ? parseFloat(bondRInput.value) : d.loanRate) / 100, inflationPct, realMode),
                    equityRate: Sim.toEffectiveRate((stockRInput ? parseFloat(stockRInput.value) : equityExpectedReturnPct) / 100, inflationPct, realMode),
                    startDate: evalDate,
                    netSurplus: netSurplusVal
                };
                // Project net worth + safe withdrawal at end of accumulation phase (dual-rate)
                const projEl = document.getElementById('sim-projection-2030');
                if (projEl && inAccumulation && simTotal > 0 && typeof PortfolioSimulation !== 'undefined') {
                    const proj = PortfolioSimulation.projectAccumulation({ ...budgetGrowthTemplate, accumulationEnd: phaseEndDate, surplusEnd: phaseEndDate });
                    const projNW = proj.netWorth;
                    const projSwr3 = projNW * 0.03 / 12;
                    const projReady = projSwr3 >= monthlyNeed;
                    projEl.innerHTML = `Prognoza 28.02.2030: majątek ~<strong>${fmt(projNW)} PLN</strong> · bezpieczna wypłata (3%) ~<strong>${fmt(projSwr3)} PLN/mc</strong>${projReady ? ' - <span style="color:var(--green);">pokrywa potrzebę</span>' : ` - brakuje ~${fmt(monthlyNeed - projSwr3)} PLN/mc do FI`}.`;
                } else if (projEl) {
                    projEl.textContent = inAccumulation ? '' : 'Faza wypłaty aktywna - patrz poziomy powyżej.';
                }
                if (typeof PortfolioSimulation !== 'undefined' && simTotal > 0) {
                    window._budgetGrowthTemplate = budgetGrowthTemplate;
                    updateBudgetGrowthTooltips();
                }

                const horizonDefaults = { 5: '5.50', 10: '8.80', 15: '9.80' };
                ['5', '10', '15'].forEach(y => {
                    const hint = document.getElementById(`sim-rate-${y}y-hint`);
                    if (hint) hint.textContent = localStorage.getItem(`expected_growth_${y}`) || horizonDefaults[y];
                });

                // Over-optimism guard for stock rate override vs live CAPM
                const rateWarnEl = document.getElementById('sim-rate-warn');
                if (rateWarnEl) {
                    const stockOverride = stockRInput ? parseFloat(stockRInput.value) : equityExpectedReturnPct;
                    if ((baseType === 'stocks' || baseType === 'networth') && stockOverride > equityExpectedReturnPct + 0.3) {
                        rateWarnEl.style.display = 'block';
                        rateWarnEl.textContent = `⚠ Akcje ${stockOverride.toFixed(1)}% > CAPM ${equityExpectedReturnPct.toFixed(1)}% - zawyża wynik. Kliknij sugerowaną stopę.`;
                    } else {
                        rateWarnEl.style.display = 'none';
                    }
                }
            }
            
            const hTotalStocks = document.getElementById('h-total-stocks');
            if (hTotalStocks) {
                const stockTax = Math.max(0, computeLiveTaxableStocksProfit(d)) * BELKA_RATE;
                const xtbFxFee = getLiveXtbFxFee(d);
                const totalStocksFinal = totalStocks - xtbFxFee - stockTax;
                
                hTotalStocks.textContent = fmt(viewPin ? (viewXTB + viewTR) : totalStocks) + ' PLN';
                const calibText = xtbValuation.usesBrokerEquity
                    ? `\nXTB Model: ${fmt(xtbValuation.model)} PLN\nXTB Broker-Model Diff: ${xtbValuation.diff >= 0 ? '+' : ''}${fmt(xtbValuation.diff)} PLN`
                    : (xtbCalibOffset !== 0 ? `\nXTB Offset: ${xtbCalibOffset >= 0 ? '+' : ''}${fmt(xtbCalibOffset)} PLN` : '');
                const trCalibText = trCalibOffset !== 0 ? `\nTR Offset: ${trCalibOffset >= 0 ? '+' : ''}${fmt(trCalibOffset)} PLN` : '';
                const freeAll = getBrokerFreeCashPln(d);
                const positionsOnly = Math.max(0, totalStocks - freeAll);
                hTotalStocks.title = `Brutto (pozycje + wolne u brokerów): ${fmt(totalStocks)} PLN\n↳ Pozycje: ${fmt(positionsOnly)} PLN\n↳ Wolne (XTB+TR): ${fmt(freeAll)} PLN\n↳ Prowizja FX XTB (0,5% USD/EUR, bez TR): -${fmt(xtbFxFee)} PLN\n↳ Szac. Belka (19% XTB bez IKE + TR): -${fmt(stockTax)} PLN\nNetto (po FX XTB i Belce): ${fmt(totalStocksFinal)} PLN\n\nXTB (${xtbValuation.source}): ${fmt(totalXTB)} PLN\nTrade Republic: ${fmt(totalTR)} PLN${calibText}${trCalibText}`;
            }

            // Toggle visibility of the reset icons
            const trResetIcon = document.getElementById('tr-reset-icon');
            if (trResetIcon) {
                trResetIcon.style.display = trCalibOffset !== 0 ? 'inline-block' : 'none';
            }
            const xtbResetIcon = document.getElementById('xtb-reset-icon');
            if (xtbResetIcon) {
                xtbResetIcon.style.display = xtbCalibOffset !== 0 ? 'inline-block' : 'none';
            }

            const cashEl = document.getElementById('h-cash');
            if (cashEl) {
                const totalCashPLN = d.cash + (d.cash_eur * d.eurpln);
                const emergencyFund = 25000;
                const dryPowder = Math.max(0, totalCashPLN - emergencyFund);
                const freeUsd = d.free_usd || 0;
                const freePln = d.free_pln || 0;
                
                cashEl.textContent = fmt(totalCashPLN) + ' PLN';
                cashEl.style.cursor = 'help';
                cashEl.title = `Bank: ${fmt(totalCashPLN)} PLN\n\nFree USD: ${fmt(freeUsd)} $ (${fmt(freeUsd * (d.usdpln || 1))} PLN)\nFree PLN: ${fmt(freePln)} PLN\nIKE: ${fmt(d.free_ike || 0)} PLN\nKarta: ${fmt(d.xtb_card || 0)} $\n\n🛡️ Emergency Fund: ${fmt(Math.min(totalCashPLN, emergencyFund))} PLN\n🔫 Dry Powder: ${fmt(dryPowder)} PLN`;
                const cashFreeEl = document.getElementById('h-cash-free');
                if (cashFreeEl) {
                    cashFreeEl.textContent = `Free USD: ${fmtRaw(freeUsd)} $ · Free PLN: ${fmt(freePln)} PLN`;
                }
            }            
            const safePct = total > 0 ? (safeTotal / total * 100) : 0;
            const aggrPct = total > 0 ? 100 - safePct : 0;

            // Update % Safe hero stat with color coding
            const safePctEl = document.getElementById('h-safe-pct');
            if (safePctEl) {
                safePctEl.textContent = safePct.toFixed(1) + '%';
                safePctEl.style.color = safePct >= 60 ? 'var(--green)' : safePct >= 40 ? 'var(--yellow)' : 'var(--red)';
            }
            
            // Keep Income Analytics in sync when Finance tab is visible; defer otherwise
            if (runHeavy && typeof renderIncomeAnalytics === 'function' && typeof budgetData !== 'undefined') {
                if (isMainTabVisible('tab-main-finance')) {
                    renderIncomeAnalytics(Object.values(budgetData));
                } else {
                    window._financeNeedsRender = true;
                }
            }
            const splitEl = document.getElementById('h-barbell-split');
            if (splitEl) {
                splitEl.textContent = `${safePct.toFixed(1)}% Safe / ${aggrPct.toFixed(1)}% Aggr`;
                const safeBar = document.getElementById('barbell-safe-bar');
                const aggrBar = document.getElementById('barbell-aggr-bar');
                if (safeBar) safeBar.style.width = safePct + '%';
                if (aggrBar) aggrBar.style.width = aggrPct + '%';
            }

            if (typeof renderAssetEarningsTile === 'function') {
                renderAssetEarningsTile(d, liveStocks, idleCash);
            }

            if (!runHeavy) {
                scheduleHeavyCalc();
                return;
            }

            const buildAllocDom = isMainTabVisible('tab-main-portfolio');
            if (!buildAllocDom) window._portfolioNeedsAllocRender = true;
            const allocMode = window.allocViewMode || 'nw';
            let items = [];
            let pieTotal = 0;
            let tHTML = '';

            // Compute holdings values & sleeves
            let techVal = 0;
            let nonTechVal = 0;
            const techItems = [];
            const nonTechItems = [];
            const tickerAgg = {};

            holdingsDb.forEach(h => {
                const v = valueHoldingPln(h, d);
                if (v.ok && v.plnValue > 0) {
                    tickerAgg[h.ticker] = (tickerAgg[h.ticker] || 0) + v.plnValue;
                    if (h.tech) {
                        techVal += v.plnValue;
                        techItems.push({ ticker: h.ticker, val: v.plnValue });
                    } else {
                        nonTechVal += v.plnValue;
                        nonTechItems.push({ ticker: h.ticker, val: v.plnValue });
                    }
                }
            });

            const totalEquity = techVal + nonTechVal;
            const techPct = totalEquity > 0 ? (techVal / totalEquity * 100) : 0;
            const nonTechPct = totalEquity > 0 ? (nonTechVal / totalEquity * 100) : 0;
            const gapPln = Math.max(0, techVal / 0.65 - totalEquity);

            if (allocMode === 'sleeve') {
                // 1. Tech vs Non-Tech Sleeve (Barbell Growth 2.0: Tech <=65%, Non-Tech >=35%)
                items = [
                    { label: `Tech Sleeve`, val: techVal, color: '#22d3ee', type: `Limit ≤65% (${techPct.toFixed(1)}%)`, isTech: true },
                    { label: `Non-Tech Sleeve`, val: nonTechVal, color: '#a855f7', type: `Min ≥35% (${nonTechPct.toFixed(1)}%)`, isTech: false }
                ];
                pieTotal = totalEquity > 0 ? totalEquity : 1;

                const goalBadge = document.getElementById('allocSleeveGoalBadge');
                if (goalBadge) {
                    goalBadge.style.display = 'inline-block';
                    goalBadge.innerHTML = `Barbell 2.0 (≤65% Tech): <strong style="color:var(--cyan);">${techPct.toFixed(1)}% Tech</strong> vs <strong style="color:var(--purple);">${nonTechPct.toFixed(1)}% Non-Tech</strong>` + (gapPln > 0 ? ` (Luka: kup <strong style="color:#ffffff;">${fmt(gapPln)} zł</strong> w Non-Tech)` : ` (<strong style="color:var(--green);">OK</strong>)`);
                }

                // Render table with sleeve rows + constituent tickers
                tHTML += `
                <tr style="background:rgba(34,211,238,0.06); font-weight:700;">
                    <td><span style="display:inline-block;width:10px;height:10px;background:#22d3ee;margin-right:8px;border-radius:2px;"></span>Tech Sleeve</td>
                    <td style="text-align:right;">${fmt(techVal)} PLN</td>
                    <td style="text-align:right;"><strong style="color:var(--cyan);">${techPct.toFixed(1)}%</strong></td>
                    <td style="text-align:right; color:${techPct > 65 ? '#ef4444' : '#10b981'};">≤65.0% (${techPct > 65 ? '+' + (techPct - 65).toFixed(1) + '% OVER' : (65 - techPct).toFixed(1) + '% room'})</td>
                </tr>`;
                
                const techMap = {};
                techItems.forEach(t => { techMap[t.ticker] = (techMap[t.ticker] || 0) + t.val; });
                Object.entries(techMap).sort((a,b) => b[1] - a[1]).forEach(([tk, val]) => {
                    const pct = (val / totalEquity * 100).toFixed(1);
                    tHTML += `<tr style="font-size:0.72rem; color:var(--muted);"><td style="padding-left:24px;">↳ ${tk}</td><td style="text-align:right;">${fmt(val)} PLN</td><td style="text-align:right;">${pct}%</td><td style="text-align:right;">Tech</td></tr>`;
                });

                tHTML += `
                <tr style="background:rgba(168,85,247,0.06); font-weight:700;">
                    <td><span style="display:inline-block;width:10px;height:10px;background:#a855f7;margin-right:8px;border-radius:2px;"></span>Non-Tech Sleeve</td>
                    <td style="text-align:right;">${fmt(nonTechVal)} PLN</td>
                    <td style="text-align:right;"><strong style="color:var(--purple);">${nonTechPct.toFixed(1)}%</strong></td>
                    <td style="text-align:right; color:${nonTechPct < 35 ? '#ef4444' : '#10b981'};">≥35.0% (${nonTechPct < 35 ? (nonTechPct - 35).toFixed(1) + '% UNDER' : 'OK'})</td>
                </tr>`;

                const nonTechMap = {};
                nonTechItems.forEach(t => { nonTechMap[t.ticker] = (nonTechMap[t.ticker] || 0) + t.val; });
                Object.entries(nonTechMap).sort((a,b) => b[1] - a[1]).forEach(([tk, val]) => {
                    const pct = (val / totalEquity * 100).toFixed(1);
                    tHTML += `<tr style="font-size:0.72rem; color:var(--muted);"><td style="padding-left:24px;">↳ ${tk}</td><td style="text-align:right;">${fmt(val)} PLN</td><td style="text-align:right;">${pct}%</td><td style="text-align:right;">Non-Tech</td></tr>`;
                });

                tHTML += `
                <tr style="border-top:2px solid var(--primary);font-weight:700;">
                    <td>RAZEM PORTFEL AKCJI</td>
                    <td style="text-align:right;">${fmt(totalEquity)} PLN</td>
                    <td style="text-align:right;">100%</td>
                    <td style="text-align:right; color:var(--yellow);">Luka do 50/50: <strong>${fmt(gapPln)} PLN</strong></td>
                </tr>`;

            } else if (allocMode === 'stocks') {
                // 2. Only Stocks mode
                const colors = ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#a78bfa', '#f472b6', '#facc15', '#a3e635', '#22d3ee', '#c084fc', '#4ade80'];
                let cIdx = 0;
                for (const [ticker, val] of Object.entries(tickerAgg)) {
                    const isTech = holdingsDb.some(h => h.ticker === ticker && h.tech);
                    items.push({ label: ticker, val: val, color: colors[cIdx % colors.length], type: isTech ? 'Tech' : 'Non-Tech' });
                    cIdx++;
                }
                items.sort((a, b) => b.val - a.val);
                pieTotal = totalEquity > 0 ? totalEquity : 1;

                items.forEach(i => {
                    const pct = (i.val / pieTotal * 100);
                    tHTML += `<tr>
                        <td><span style="display:inline-block;width:10px;height:10px;background:${i.color};margin-right:8px;border-radius:2px;"></span>${i.label}</td>
                        <td style="text-align:right;">${fmt(i.val)} PLN</td>
                        <td style="text-align:right;"><strong>${pct.toFixed(1)}%</strong></td>
                        <td style="text-align:right;">${i.type}</td>
                    </tr>`;
                });
                tHTML += `<tr style="border-top:2px solid var(--primary);font-weight:700;"><td>RAZEM AKCJE</td><td style="text-align:right;">${fmt(pieTotal)} PLN</td><td style="text-align:right;">100%</td><td></td></tr>`;

            } else {
                // 3. Majątek Ogółem (Total Net Worth)
                items = [
                    { label: 'Bond', val: d.loan, color: '#10b981', type: 'Bezpieczne (Safe)' },
                    { label: 'Gotówka PLN (Bank)', val: d.cash, color: '#06b6d4', type: 'Gotówka' },
                ];
                if (cashEurPLN > 0) items.push({ label: 'Gotówka EUR', val: cashEurPLN, color: '#22d3ee', type: 'Gotówka' });

                const freeUsdPln = d.free_usd * d.usdpln;
                const freeEurPln = d.free_eur * d.eurpln;
                const freePln = d.free_pln;
                const freeIke = d.free_ike || 0;
                if (freeUsdPln > 0) items.push({ label: 'Free Cash (USD)', val: freeUsdPln, color: '#818cf8', type: 'Broker' });
                if (freeEurPln > 0) items.push({ label: 'Free Cash (EUR)', val: freeEurPln, color: '#c084fc', type: 'Broker' });
                if (freePln > 0) items.push({ label: 'Free Cash (PLN)', val: freePln, color: '#fb923c', type: 'Broker' });
                if (freeIke > 0) items.push({ label: 'Free Cash (IKE)', val: freeIke, color: '#f472b6', type: 'Broker' });
                if ((d.free_tr || 0) > 0) items.push({ label: 'Free Cash (TR)', val: d.free_tr || 0, color: '#fbbf24', type: 'Broker' });

                const colors = ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#a78bfa', '#f472b6', '#facc15', '#a3e635', '#22d3ee'];
                let cIdx = 0;
                for (const [ticker, val] of Object.entries(tickerAgg)) {
                    items.push({ label: ticker, val: val, color: colors[cIdx % colors.length], type: 'Akcje' });
                    cIdx++;
                }
                items = items.filter(i => i.val > 0.01);
                items.sort((a, b) => b.val - a.val);

                pieTotal = items.reduce((sum, i) => sum + i.val, 0);
                const calibGap = total - pieTotal;
                if (Math.abs(calibGap) > 1) {
                    items.push({
                        label: calibGap > 0 ? 'Broker calib / other' : 'Rounding adj',
                        val: Math.abs(calibGap),
                        color: '#64748b',
                        type: 'Inne'
                    });
                    pieTotal = total;
                } else {
                    pieTotal = total > 0 ? total : pieTotal;
                }

                if (buildAllocDom) {
                    items.forEach(i => {
                        const pct = pieTotal > 0 ? (i.val / pieTotal * 100) : 0;
                        tHTML += `<tr>
                            <td><span style="display:inline-block;width:10px;height:10px;background:${i.color};margin-right:8px;border-radius:2px;"></span>${i.label}</td>
                            <td style="text-align:right;">${fmt(i.val)} PLN</td>
                            <td style="text-align:right;"><strong>${pct.toFixed(1)}%</strong></td>
                            <td style="text-align:right;">${i.type}</td>
                        </tr>`;
                    });
                    tHTML += `<tr style="border-top:2px solid var(--primary);font-weight:700;"><td>RAZEM MAJĄTEK</td><td style="text-align:right;">${fmt(pieTotal)} PLN</td><td style="text-align:right;">100%</td><td></td></tr>`;
                }
            }

            if (buildAllocDom) {
                const allocTableEl = document.getElementById('allocTable');
                if (allocTableEl) allocTableEl.innerHTML = tHTML;
            }

            // Eksportuj wszystkie tryby alokacji dla zunifikowanego Centrum Grafów
            const allocStockColors = ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#a78bfa', '#f472b6', '#facc15', '#a3e635', '#22d3ee', '#c084fc', '#4ade80'];
            const gsStocksItems = Object.entries(tickerAgg)
                .map(([ticker, val], idx) => ({ label: ticker, val: val, color: allocStockColors[idx % allocStockColors.length] }))
                .filter(i => i.val > 0.01)
                .sort((a, b) => b.val - a.val);
            const gsNwItems = [
                { label: 'Bond', val: d.loan, color: '#10b981' },
                { label: 'Gotówka PLN (Bank)', val: d.cash, color: '#06b6d4' }
            ];
            if (cashEurPLN > 0) gsNwItems.push({ label: 'Gotówka EUR', val: cashEurPLN, color: '#22d3ee' });
            const gsFreeUsdPln = d.free_usd * d.usdpln;
            const gsFreeEurPln = d.free_eur * d.eurpln;
            if (gsFreeUsdPln > 0) gsNwItems.push({ label: 'Free Cash (USD)', val: gsFreeUsdPln, color: '#818cf8' });
            if (gsFreeEurPln > 0) gsNwItems.push({ label: 'Free Cash (EUR)', val: gsFreeEurPln, color: '#c084fc' });
            if (d.free_pln > 0) gsNwItems.push({ label: 'Free Cash (PLN)', val: d.free_pln, color: '#fb923c' });
            if ((d.free_ike || 0) > 0) gsNwItems.push({ label: 'Free Cash (IKE)', val: d.free_ike, color: '#f472b6' });
            if ((d.free_tr || 0) > 0) gsNwItems.push({ label: 'Free Cash (TR)', val: d.free_tr, color: '#fbbf24' });
            gsStocksItems.forEach((s, idx) => gsNwItems.push({ label: s.label, val: s.val, color: allocStockColors[idx % allocStockColors.length] }));
            const gsNwFiltered = gsNwItems.filter(i => i.val > 0.01).sort((a, b) => b.val - a.val);
            const gsNwSum = gsNwFiltered.reduce((sum, i) => sum + i.val, 0);
            const gsCalibGap = total - gsNwSum;
            if (Math.abs(gsCalibGap) > 1) {
                gsNwFiltered.push({ label: gsCalibGap > 0 ? 'Broker calib / other' : 'Rounding adj', val: Math.abs(gsCalibGap), color: '#64748b' });
            }
            const gsAccountsItems = [
                { label: 'Bond (Bezpieczne)', val: d.loan, color: '#a78bfa' },
                { label: 'XTB (USD + EUR + PLN + IKE)', val: typeof totalXTB === 'number' ? totalXTB : 0, color: '#22d3ee' },
                { label: 'Trade Republic', val: typeof totalTR === 'number' ? totalTR : 0, color: '#10b981' },
                { label: 'Bank (Gotówka PLN + EUR)', val: (d.cash || 0) + (cashEurPLN || 0), color: '#94a3b8' }
            ].filter(i => i.val > 0.01);
            window._lastAllocData = {
                nw: gsNwFiltered,
                sleeve: [
                    { label: 'Tech Sleeve', val: techVal, color: '#22d3ee' },
                    { label: 'Non-Tech Sleeve', val: nonTechVal, color: '#a855f7' }
                ],
                stocks: gsStocksItems,
                accounts: gsAccountsItems,
                gapPln: gapPln
            };
            if (window.GraphStudio && typeof window.GraphStudio.refreshSource === 'function') {
                window.GraphStudio.refreshSource('alloc');
            }

            if (allocationChart) {
                const labels = items.map(i => i.label);
                const series = items.map(i => i.val);
                const colors = items.map(i => i.color);

                const customDonutTotal = allocMode === 'sleeve' ? {
                    show: true,
                    label: 'Luka do 50/50',
                    color: '#71717a',
                    fontSize: '11px',
                    formatter: () => `${fmt(gapPln)} zł`
                } : {
                    show: true,
                    label: allocMode === 'stocks' ? 'Razem Akcje' : 'Total Net Worth',
                    color: '#71717a',
                    fontSize: '11px',
                    formatter: w => fmt(w.globals.seriesTotals.reduce((a, b) => a + b, 0))
                };

                allocationChart.updateOptions({ 
                    labels, 
                    colors,
                    plotOptions: {
                        pie: {
                            donut: {
                                labels: {
                                    total: customDonutTotal
                                }
                            }
                        }
                    }
                });
                allocationChart.updateSeries(series);
            }

            if (buildAllocDom) {
                if (typeof updateWhatIfSimulator === 'function') {
                    updateWhatIfSimulator();
                }

                if (typeof renderRebalanceTickets === 'function') {
                    renderRebalanceTickets();
                }
            }

            if (isMainTabVisible('tab-main-analytics')) {
                if (typeof updateCharts === 'function' && netWorthChart) {
                    updateCharts();
                }
            } else {
                window._analyticsNeedsRefresh = true;
            }
        }

        window.allocViewMode = 'nw';
        window.setAllocViewMode = function(mode) {
            window.allocViewMode = mode;
            document.querySelectorAll('#allocModeSwitch button').forEach(b => {
                b.classList.toggle('active', b.getAttribute('data-alloc-mode') === mode);
            });
            const titleEl = document.getElementById('allocViewTitle');
            if (titleEl) {
                if (mode === 'sleeve') titleEl.textContent = 'Tech vs Non-Tech Sleeve (Cel 50/50)';
                else if (mode === 'stocks') titleEl.textContent = 'Skład Portfela Akcji';
                else titleEl.textContent = 'Struktura Majątku';
            }
            const goalBadge = document.getElementById('allocSleeveGoalBadge');
            if (goalBadge && mode !== 'sleeve') {
                goalBadge.style.display = 'none';
            }
            if (typeof calc === 'function') {
                calc(true);
            }
        };

        // ===== PORTFOLIO DETAILS =====

        // Per-account rows stay SSOT; "Wedlug tickera" is a display aggregation only.
        window._portfolioDetailsView = localStorage.getItem('cc_portfolioDetailsView') || 'account';
        window.setPortfolioDetailsView = function(mode) {
            const m = (mode === 'ticker') ? 'ticker' : 'account';
            window._portfolioDetailsView = m;
            try { localStorage.setItem('cc_portfolioDetailsView', m); } catch (e) {}
            document.querySelectorAll('#portfolioViewSwitch button').forEach(b => {
                const active = b.getAttribute('data-pf-view') === m;
                b.style.background = active ? 'rgba(99,102,241,0.2)' : 'transparent';
                b.style.color = active ? 'var(--primary)' : 'var(--muted)';
            });
            if (window._lastDetailedPortfolioData && typeof renderDetailedPortfolio === 'function') {
                renderDetailedPortfolio(window._lastDetailedPortfolioData);
            }
        };

        function aggregateStocksByTicker(stocks, totalNw) {
            const DV = () => (typeof window.DashboardValuation !== 'undefined' ? window.DashboardValuation : null);
            const canon = (t) => (DV() && DV().canonicalizeTicker) ? DV().canonicalizeTicker(t) : String(t || '').toUpperCase();
            const map = {};
            (stocks || []).forEach(s => {
                const key = canon(s.ticker) || String(s.ticker || '').toUpperCase();
                if (!key) return;
                if (!map[key]) {
                    map[key] = {
                        ticker: key,
                        shares: 0,
                        cost_basis_pln: 0,
                        cost_basis: 0,
                        pln_value: 0,
                        profit_pln: 0,
                        native_value: 0,
                        price: Number(s.price) || 0,
                        price_currency: s.price_currency,
                        currency: 'PLN',
                        quality: s.quality || '--',
                        tech: !!s.tech,
                        subaccounts: [],
                        cost_basis_reliable: true,
                        cost_basis_note: '',
                        broker: null
                    };
                }
                const row = map[key];
                const sh = Number(s.shares) || 0;
                row.shares += sh;
                row.pln_value += Number(s.pln_value) || 0;
                row.profit_pln += Number(s.profit_pln) || 0;
                row.native_value += Number(s.native_value) || 0;
                const costPln = Number(s.cost_basis_pln);
                if (Number.isFinite(costPln) && costPln > 0) row.cost_basis_pln += costPln;
                else {
                    // Fallback: cost_basis is in cost currency; approximate via pln - profit.
                    row.cost_basis_pln += Math.max(0, (Number(s.pln_value) || 0) - (Number(s.profit_pln) || 0));
                }
                if (s.cost_basis_reliable === false) {
                    row.cost_basis_reliable = false;
                    row.cost_basis_note = s.cost_basis_note || 'brak historycznego kosztu (Buy Price <= 0.01)';
                }
                const sub = String(s.subaccount || '').trim();
                if (sub && row.subaccounts.indexOf(sub) === -1) row.subaccounts.push(sub);
                if (Number(s.price) > 0) row.price = Number(s.price);
                if (s.price_currency) row.price_currency = s.price_currency;
                if (s.quality && s.quality !== '--') row.quality = s.quality;
            });
            return Object.values(map).map(row => {
                row.subaccount = row.subaccounts.join('+') || '--';
                // Weighted avg open shown as cost PLN / shares (common unit across FX accounts).
                row.cost_basis = row.cost_basis_pln;
                row.avg_open_pln = row.shares > 0 ? row.cost_basis_pln / row.shares : 0;
                row.profit_pct = (row.cost_basis_reliable && row.cost_basis_pln > 0)
                    ? (row.profit_pln / row.cost_basis_pln * 100)
                    : null;
                row.nw_weight_pct = (totalNw > 0) ? (row.pln_value / totalNw * 100) : 0;
                row.currency = 'PLN';
                return row;
            });
        }

        function renderTaxOptimizer(stocks) {
            const alertBox = document.getElementById('taxOptimizerAlert');
            const textEl = document.getElementById('taxOptimizerText');
            if (!alertBox || !textEl || !stocks) return;

            const underWater = stocks.filter(s => s.profit_pln < 0).sort((a,b) => a.profit_pln - b.profit_pln);
            if (underWater.length === 0) {
                alertBox.style.display = 'none';
                return;
            }

            const best = underWater[0];
            textEl.innerHTML = `You have unrealized losses in <b>${best.ticker}</b> (${fmt(best.profit_pln)} PLN). Selling and rebuying could harvest this loss to increase your <b>Tax Shield</b>. Total potential harvest: <b>${fmt(underWater.reduce((acc, s) => acc + s.profit_pln, 0))} PLN</b>.`;
            alertBox.style.display = 'block';
        }

        function renderDetailedPortfolio(data) {
            if (!data || !data.accounts) return;
            window._lastDetailedPortfolioData = data;

            const acc = data.accounts;
            const rateUsd = data.usd_pln || parseFloat(document.getElementById('in-usdpln').value) || 0;
            const rateEur = data.eur_pln || parseFloat(document.getElementById('in-eurpln').value) || 0;
            const free = getBrokerFreeCash();
            const dInputs = getInputs();
            const xtbCardUsd = dInputs.xtb_card || 0;
            const xtbCardPln = getXtbCardPln(dInputs);

            const valUsdPln = acc.usd * rateUsd;
            const valEurPln = acc.eur * rateEur;
            const xtbValuation = getXtbValuation(dInputs);
            const totalXtb = xtbValuation.total;
            const totalXtbApp = totalXtb;
            const xtbModel = valUsdPln + valEurPln + acc.pln + (acc.ike || 0) + xtbCardPln;
            const fxAudit = computeXtbFxAudit(acc.usd, acc.eur, acc.pln, acc.ike || 0, rateUsd, rateEur, xtbValuation);
            const usdFxLine = Number.isFinite(fxAudit.impliedUsdWithModelEur)
                ? `USD implied: ${fxAudit.impliedUsdWithModelEur.toFixed(4)} (model ${rateUsd.toFixed(4)}, Δ ${fxAudit.usdDelta >= 0 ? '+' : ''}${fxAudit.usdDelta.toFixed(4)})`
                : `USD implied: n/a`;
            const eurFxLine = Number.isFinite(fxAudit.impliedEurWithModelUsd)
                ? `EUR implied: ${fxAudit.impliedEurWithModelUsd.toFixed(4)} (model ${rateEur.toFixed(4)}, Δ ${fxAudit.eurDelta >= 0 ? '+' : ''}${fxAudit.eurDelta.toFixed(4)})`
                : `EUR implied: n/a`;
            const fxAuditHint = xtbValuation.usesBrokerEquity
                ? `Równanie: USD*kurs + EUR*kurs + PLN + IKE = ${fmt(totalXtb)} PLN\n${usdFxLine}\n${eurFxLine}\nCzułość 0.01 kursu: USD ${fmt(fxAudit.usdSensitivityPerGrosz)} PLN | EUR ${fmt(fxAudit.eurSensitivityPerGrosz)} PLN`
                : `FX audit wymaga podania XTB equity z aplikacji (Sync XTB).`;
            const fxAuditSub = xtbValuation.usesBrokerEquity
                ? `Model: ${fmt(xtbModel)} PLN · Broker: ${fmt(totalXtb)} PLN`
                : `Model: ${fmt(xtbModel)} PLN`;

            const summaryHtml = `
                <div class="metric-card">
                    <div class="mc-label"> USD Account</div>
                    <div class="mc-value">${fmt(acc.usd)} $</div>
                    ${formatXtbAccountSub(acc.usd, free.usd, '$')}
                    <div class="mc-sub">${fmt(valUsdPln)} PLN</div>
                </div>
                <div class="metric-card">
                    <div class="mc-label"> EUR Account</div>
                    <div class="mc-value">${fmt(acc.eur)} €</div>
                    ${formatXtbAccountSub(acc.eur, free.eur, '€')}
                    <div class="mc-sub">${fmt(valEurPln)} PLN</div>
                </div>
                <div class="metric-card">
                    <div class="mc-label"> PLN Account</div>
                    <div class="mc-value">${fmt(acc.pln)} PLN</div>
                    ${formatXtbAccountSub(acc.pln, free.pln, 'PLN')}
                </div>
                <div class="metric-card">
                    <div class="mc-label"> IKE Account</div>
                    <div class="mc-value">${fmt(acc.ike || 0)} PLN</div>
                    ${formatXtbAccountSub(acc.ike || 0, free.ike, 'PLN')}
                    <div class="mc-sub" style="color:var(--text);font-weight:bold;margin-top:4px;" title="${xtbValuation.usesBrokerEquity ? `Broker-model diff: ${xtbValuation.diff >= 0 ? '+' : ''}${fmt(xtbValuation.diff)} PLN` : 'Wartość modelowa'}">Total XTB: ${fmt(totalXtb)} PLN</div>
                </div>
                <div class="metric-card">
                    <div class="mc-label"> Trade Republic</div>
                    <div class="mc-value">${fmt(acc.trade_republic)} PLN</div>
                    <div class="mc-sub">Invested</div>
                </div>
                <div class="metric-card">
                    <div class="mc-label"> XTB Card</div>
                    <div class="mc-value">${fmt(xtbCardUsd)} $</div>
                    <div class="mc-sub">${fmt(xtbCardPln)} PLN · wallet/card</div>
                </div>
                <div class="metric-card">
                    <div class="mc-label"> XTB App Total</div>
                    <div class="mc-value">${fmt(totalXtbApp)} PLN</div>
                    <div class="mc-sub">Konta + karta XTB</div>
                </div>
                <div class="metric-card" title="${fxAuditHint}">
                    <div class="mc-label"> XTB FX audit</div>
                    <div class="mc-value">${xtbValuation.usesBrokerEquity ? 'Implied FX' : 'Model FX'}</div>
                    <div class="mc-sub">${fxAuditSub}</div>
                </div>
            `;
            document.getElementById('portfolioSummary').innerHTML = summaryHtml;

            let rows = '';
            if (data.stocks && Array.isArray(data.stocks) && data.stocks.length > 0) {
                // Total net worth for "% majatku" (plan: GOOGL ~29.6% of NW, not just equity).
                let totalNw = 0;
                try {
                    const el = document.getElementById('totalWealth');
                    const raw = el ? parseFloat(String(el.textContent || '').replace(/[^\d.,-]/g, '').replace(',', '.')) : NaN;
                    if (Number.isFinite(raw) && raw > 0) totalNw = raw;
                } catch (e) {}
                if (!(totalNw > 0)) {
                    try {
                        const di = getInputs();
                        const xtbV = typeof getXtbValuation === 'function' ? getXtbValuation(di) : { total: 0 };
                        totalNw = (di.cash || 0) + (di.cash_usd || 0) * (di.usdpln || 1)
                            + (di.cash_eur || 0) * (di.eurpln || 1)
                            + (typeof getLoanValueAtDate === 'function' ? getLoanValueAtDate(todayStr()) : (di.loan || 0))
                            + (xtbV.total || 0) + (di.tr || 0);
                    } catch (e) { totalNw = 0; }
                }

                const viewMode = window._portfolioDetailsView === 'ticker' ? 'ticker' : 'account';
                const displayStocks = viewMode === 'ticker'
                    ? aggregateStocksByTicker(data.stocks, totalNw)
                    : data.stocks;

                const totalEquityValue = displayStocks.reduce((sum, s) => sum + s.pln_value, 0);
                const sortField = window._portfolioDetailsSortField || 'pln_value';
                const sortAsc = window._portfolioDetailsSortAsc ? 1 : -1;
                const sortedStocks = [...displayStocks].sort((a, b) => {
                    let va = a[sortField] ?? 0;
                    let vb = b[sortField] ?? 0;
                    if (typeof va === 'string') return va.localeCompare(vb) * sortAsc;
                    return (va - vb) * sortAsc;
                });
                
                // Group by ticker for simple allocation bar chart (always by ticker)
                const tickerVal = {};
                let totalStockVal = 0;
                data.stocks.forEach(s => {
                    const tk = (typeof canonicalizeTicker === 'function') ? canonicalizeTicker(s.ticker) : s.ticker;
                    tickerVal[tk] = (tickerVal[tk] || 0) + s.pln_value;
                    totalStockVal += s.pln_value;
                });
                const sortedTickers = Object.entries(tickerVal).sort((a,b) => b[1] - a[1]);
                const barColors = ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#a78bfa', '#f472b6', '#22d3ee', '#818cf8'];
                let barHTML = '';
                let legendHTML = '';
                sortedTickers.forEach(([t, v], idx) => {
                    const pct = totalStockVal > 0 ? (v / totalStockVal * 100) : 0;
                    const color = barColors[idx % barColors.length];
                    if (pct > 0) {
                        barHTML += `<div style="width: ${pct}%; height: 100%; background: ${color};" title="${t}: ${pct.toFixed(1)}% (${fmt(v)} PLN)"></div>`;
                        legendHTML += `<span style="display:flex; align-items:center; gap:4px; font-size:0.68rem; color:var(--muted);"><span style="width:8px; height:8px; background:${color}; border-radius:1px;"></span>${t} (${pct.toFixed(1)}%)</span>`;
                    }
                });
                const progressBarEl = document.getElementById('allocationProgressBar');
                if (progressBarEl) progressBarEl.innerHTML = barHTML;
                const legendEl = document.getElementById('allocationBarLegend');
                if (legendEl) legendEl.innerHTML = legendHTML;

                // Calculate summary stats
                const numPositions = sortedStocks.length;
                const numPosEl = document.getElementById('portfolio-positions-count');
                if (numPosEl) {
                    numPosEl.textContent = viewMode === 'ticker'
                        ? `(${numPositions} tickerow, skonsolidowane)`
                        : `(${numPositions} pozycji)`;
                }

                sortedStocks.forEach(s => {
                    const isProfit = s.profit_pln >= 0;
                    const colorClass = isProfit ? 'text-green' : 'text-red';
                    const sign = isProfit ? '+' : '';
                    const qCls = s.quality === 'L6' ? 'text-green' : 'var(--muted)';
                    // By-ticker: % of total NW; per-account: % of equity book.
                    const weightPct = viewMode === 'ticker'
                        ? (Number.isFinite(s.nw_weight_pct) ? s.nw_weight_pct : (totalNw > 0 ? s.pln_value / totalNw * 100 : 0))
                        : (totalEquityValue > 0 ? (s.pln_value / totalEquityValue * 100) : 0);
                    const isConcentrated = weightPct > 25;
                    const weightColor = isConcentrated ? 'color:var(--red); font-weight:bold;' : 'color:var(--muted);';
                    const weightWarning = isConcentrated ? ' <i class="ph-fill ph-warning" style="color:var(--red);" title="Concentration Warning"></i>' : '';
                    const weightLabel = viewMode === 'ticker' ? `${weightPct.toFixed(1)}% NW` : `${weightPct.toFixed(1)}%`;
                    
                    const buyPrice = viewMode === 'ticker'
                        ? (Number.isFinite(s.avg_open_pln) ? s.avg_open_pln : (s.shares > 0 ? s.cost_basis / s.shares : 0))
                        : (s.shares > 0 ? (s.cost_basis / s.shares) : 0);
                    const costCcy = viewMode === 'ticker' ? 'PLN' : (s.currency || 'USD');
                    const priceCcy = s.price_currency || (DV() ? DV().instrumentQuoteCurrency(s.ticker) : costCcy);
                    const buyColorClass = (s.profit_pln || 0) > 0 ? 'text-green' : ((s.profit_pln || 0) < 0 ? 'text-red' : '');

                    rows += `<tr style="border-bottom:1px solid var(--border);">
                        <td style="padding:12px 8px;">
                            <div style="font-weight:bold;color:var(--text);">${esc(s.ticker)}</div>
                            <div style="font-size:0.75rem;color:var(--muted);">${esc(s.subaccount)}</div>
                        </td>
                        <td style="text-align:center;padding:12px 8px;font-weight:700;color:${qCls}">${s.quality || '--'}</td>
                        <td style="text-align:right;padding:12px 8px;">${s.shares.toFixed(4)}</td>
                        <td style="text-align:right;padding:12px 8px;" class="${buyColorClass}">
                            ${buyPrice.toFixed(2)} <span style="font-size:0.75rem;color:var(--muted);">${costCcy}</span>
                        </td>
                        <td style="text-align:right;padding:12px 8px;">
                            ${s.price.toFixed(2)} <span style="font-size:0.75rem;color:var(--muted);">${priceCcy}</span>
                        </td>
                        <td style="text-align:right;padding:12px 8px;">
                            ${fmt(s.native_value)} <span style="font-size:0.75rem;color:var(--muted);">${priceCcy}</span>
                        </td>
                        <td style="text-align:right;padding:12px 8px;">
                            <div style="font-weight:bold;color:var(--text);" title="Wycena brutto XTB\nCena: ${s.price} (${window.lastPriceSources?.[s.ticker] || 'Unknown'})">${fmt(s.pln_value)}</div>
                            <div style="font-size:0.75rem;${weightColor}">${weightLabel}${weightWarning}</div>
                            ${s.broker ? `<div style="font-size:0.7rem;color:var(--cyan);" title="Broker ${esc(s.broker.account || '')} @ ${formatAsOf(xtbBrokerPositionsAt)}${s.broker.approx ? ' (suma po tickerze)' : ''}">Brk: ${fmt(s.broker.value)}</div>` : ''}
                        </td>
                        <td style="text-align:right;padding:12px 8px;" class="${colorClass}">
                            ${sign}${fmt(s.profit_pln)} PLN<br>
                            <span style="font-size:0.75rem;" title="${esc(s.cost_basis_note || '')}">${fmtProfitPct(s.profit_pct)}</span>
                            ${s.broker ? `<br><span style="font-size:0.7rem;color:var(--cyan);">Brk: ${(s.broker.profit >= 0 ? '+' : '') + fmt(s.broker.profit)}</span>` : ''}
                        </td>
                    </tr>`;
                });
                document.getElementById('portfolioDetails').innerHTML = rows;
                renderTaxOptimizer(data.stocks);
            } else {
                document.getElementById('portfolioDetails').innerHTML = '<tr><td colspan="8" style="text-align:center;padding:12px;color:var(--muted);"> No holdings data. Try sync.bat.</td></tr>';
            }
        }

        // ===== SYNC / IMPORT =====
        async function loadHoldingsFromFile() {
            try {
                if (window.location.protocol.startsWith('http')) {
                    return await loadPersistedHoldings();
                }
                const raw = await fetchJson('holdings.json?t=' + Date.now(), {}, 2000);
                if (!Array.isArray(raw)) return false;
                const fromFile = sanitizeHoldings(raw.filter(h => h && h.ticker));
                if (fromFile.length === 0) return false;
                holdingsDb = fromFile;
                SS('holdings', holdingsDb);
                return true;
            } catch (e) {
                console.warn('Holdings load skipped:', e.message);
                return false;
            }
        }

        async function seedLivePricesFromHoldingsFile() {
            try {
                let raw = holdingsDb;
                if (!Array.isArray(raw) || raw.length === 0) {
                    if (window.location.protocol.startsWith('http')) {
                        const res = await fetch('/api/holdings?t=' + Date.now());
                        if (res.ok) {
                            const data = await res.json();
                            raw = data.holdings;
                        }
                    } else {
                        raw = await fetchJson('holdings.json?t=' + Date.now(), {}, 2000);
                    }
                }
                if (!Array.isArray(raw)) return;
                let changed = false;
                const usdpln = parseFloat(document.getElementById('in-usdpln')?.value) || 3.75;
                raw.forEach(h => {
                    const ticker = String(h?.ticker || '').trim().toUpperCase();
                    const price = parseFloat(h?.current_price);
                    if (!ticker || !Number.isFinite(price) || price <= 0) return;
                    // Never seed broker PLN display marks into livePrices (instrument quotes).
                    const norm = normalizeQuotePrice(ticker, price, h.currency || 'USD', usdpln);
                    if (norm.currency !== instrumentQuoteCurrency(ticker)) return;
                    if (livePrices[ticker] > 0) return; // don't clobber a fresher live quote
                    if (livePrices[ticker] !== norm.price) {
                        livePrices[ticker] = norm.price;
                        changed = true;
                    }
                });
                if (changed) {
                    livePrices = sanitizeLivePrices(livePrices);
                    SS('livePrices', livePrices);
                }
            } catch (e) {
                console.warn('Holdings price seed skipped:', e.message);
            }
        }

        function loadFromJSON(data, options = {}) {
            const applyFreeCash = options.applyFreeCash === true;
            if (!data || typeof data !== 'object' || Array.isArray(data)) {
                const statusEl = document.getElementById('syncStatus');
                if (statusEl) {
                    statusEl.textContent = 'Błąd: niepoprawny format JSON';
                    statusEl.style.color = 'var(--red)';
                }
                return;
            }
            setXtbBrokerEquity(data);
            const currentUsdPln = parseFloat(document.getElementById('in-usdpln').value);
            const currentEurPln = parseFloat(document.getElementById('in-eurpln').value);
            if (data.usd_pln !== undefined) {
                document.getElementById('in-usdpln').value = data.usd_pln;
            }
            if (data.eur_pln !== undefined) {
                document.getElementById('in-eurpln').value = data.eur_pln;
            }
            if (data.usd_pln !== undefined) document.getElementById('in-usdpln-net').value = data.usd_pln;
            if (data.eur_pln !== undefined) document.getElementById('in-eurpln-net').value = data.eur_pln;
            
            if (data.loanRate !== undefined) {
                document.getElementById('in-loan-rate').value = data.loanRate;
            }

            if (data.accounts && typeof data.accounts === 'object') {
                // Account totals are derived live from holdings + free cash (syncXtbAccountInputs).
                // Keep only broker free-cash fields from sync payload.
            }
            // portfolio_data.json ma stare free_* - domyślnie nie nadpisuj pól brokera przy auto-load.
            if (applyFreeCash) {
                if (data.free_usd !== undefined) document.getElementById('in-free-usd').value = data.free_usd;
                if (data.free_eur !== undefined) document.getElementById('in-free-eur').value = data.free_eur;
                if (data.free_pln !== undefined) document.getElementById('in-free-pln').value = data.free_pln;
                if (data.free_ike !== undefined && document.getElementById('in-free-ike')) {
                    document.getElementById('in-free-ike').value = data.free_ike;
                }
            }

            if (data.stocks && Array.isArray(data.stocks)) {
                window.lastPriceSources = window.lastPriceSources || {};
                data.stocks.forEach(s => {
                    livePrices[s.ticker] = s.price;
                    if (s.source) {
                        window.lastPriceSources[s.ticker] = formatPriceSource(s.source, s.at);
                    }
                });
                livePrices = sanitizeLivePrices(livePrices);
                SS('livePrices', livePrices);

                if (!localStorage.getItem('cc_holdings') || holdingsDb.length === 0) {
                    holdingsDb = sanitizeHoldings(data.stocks.map(s => ({
                        ticker: s.ticker, shares: s.shares,
                        avg_price: s.cost_basis > 0 ? s.cost_basis / s.shares : 0,
                        currency: s.currency, subaccount: s.subaccount, tech: s.tech
                    })));
                    SS('holdings', holdingsDb);
                }
                renderHoldingsEditor();
            }

            recalcFromHoldings();

            const statusEl = document.getElementById('syncStatus');
            if (data.timestamp) {
                const d = new Date(data.timestamp);
                statusEl.textContent = ` Loaded data from ${d.toLocaleDateString('pl-PL')} ${d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`;
                statusEl.style.color = 'var(--green)';
                lastSyncTimestamp = data.timestamp;
            }
            const fxEl = document.getElementById('fxStatus');
            if (data.usd_pln && data.eur_pln) {
                fxEl.textContent = ` from sync - USD: ${data.usd_pln}, EUR: ${data.eur_pln}`;
                fxEl.style.color = 'var(--green)';
            }
        }

        function loadFromFile(input) {
            const file = input.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = function (e) {
                try {
                    let text = e.target.result;
                    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
                    const data = JSON.parse(text);
                    loadFromJSON(data, { applyFreeCash: true });
                } catch (err) {
                    console.error('JSON Parse error:', err);
                    const syncEl = document.getElementById('syncStatus');
                    if (syncEl) {
                        syncEl.textContent = ' Błąd JSON: ' + err.message;
                        syncEl.style.color = 'var(--red)';
                    }
                }
            };
            reader.readAsText(file);
            input.value = '';
        }

        function tryAutoLoad() {
            fetchJson('portfolio_data.json?t=' + Date.now(), {}, 10000)
                .then(data => loadFromJSON(data))
                .catch(() => {});
        }

        async function autoSync() {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            const indicator = document.getElementById('refreshIndicator');
            const statusText = document.getElementById('refreshStatus');

            if (holdingsDirty || document.querySelector('#holdingsBody input:focus, #holdingsBody select:focus')) {
                return;
            }

            try {
                if (indicator) indicator.classList.add('refreshing');
                if (isHttpMode()) {
                    try {
                        const stamp = await fetchJson('/api/sync_stamp?t=' + Date.now(), {}, 4000);
                        if (stamp && stamp.timestamp && stamp.timestamp === lastSyncTimestamp) {
                            return;
                        }
                    } catch (stampErr) {
                        console.warn('sync_stamp check failed, falling back to full poll:', stampErr);
                    }
                }
                const data = await fetchJson('portfolio_data.json?t=' + Date.now(), {}, 10000);

                if (data.timestamp && data.timestamp !== lastSyncTimestamp) {
                    const wasEditing = (typeof editingSnapshotIdx !== 'undefined' && editingSnapshotIdx !== -1);
                    if (window.location.protocol.startsWith('http')) {
                        await loadPersistedHoldings();
                    }
                    // Do not apply free_* from portfolio_data.json - it is often stale vs app_state/manual inputs.
                    loadFromJSON(data, { applyFreeCash: false });
                    if (wasEditing) {
                        renderSnapshots(); // This will re-render with the edit inputs
                    }
                    if (statusText) statusText.textContent = 'Updated Just Now';
                    setTimeout(() => { if (statusText) statusText.textContent = 'Live Sync Active'; }, 5000);
                }
            } catch (e) {
                console.warn('Auto-sync background check failed:', e);
            } finally {
                if (indicator) setTimeout(() => indicator.classList.remove('refreshing'), 1000);
            }
        }

        // Apply FX from Manual Capture / xtb_live_status payload (same session as equity).
        // Prefer flat fx.usd_pln; fall back to fx_capture.rates from the server.
        function applyXtbCaptureFx(liveStatus) {
            if (!liveStatus || typeof liveStatus !== 'object') return false;
            const flat = liveStatus.fx && typeof liveStatus.fx === 'object' ? liveStatus.fx : {};
            const nested = liveStatus.fx_capture && liveStatus.fx_capture.rates
                ? liveStatus.fx_capture.rates
                : {};
            const usd = Number(flat.usd_pln != null ? flat.usd_pln : nested.usd_pln);
            const eur = Number(flat.eur_pln != null ? flat.eur_pln : nested.eur_pln);
            if (!(Number.isFinite(usd) && usd > 2 && usd < 6) && !(Number.isFinite(eur) && eur > 2 && eur < 8)) {
                return false;
            }
            const midEl = document.getElementById('in-usdpln');
            const netEl = document.getElementById('in-usdpln-net');
            const eurEl = document.getElementById('in-eurpln');
            const eurNetEl = document.getElementById('in-eurpln-net');
            let changed = false;
            if (Number.isFinite(usd) && usd > 2 && usd < 6) {
                const prev = parseFloat(midEl?.value) || 0;
                if (midEl) midEl.value = usd.toFixed(4);
                if (netEl) netEl.value = usd.toFixed(4);
                if (Math.abs(prev - usd) > 0.00005) changed = true;
            }
            if (Number.isFinite(eur) && eur > 2 && eur < 8) {
                const prev = parseFloat(eurEl?.value) || 0;
                if (eurEl) eurEl.value = eur.toFixed(4);
                if (eurNetEl) eurNetEl.value = eur.toFixed(4);
                if (Math.abs(prev - eur) > 0.00005) changed = true;
            }
            const fxSourceEl = document.getElementById('fxSource');
            const srcLabel = flat.usd_pln_source
                || (liveStatus.fx_capture && liveStatus.fx_capture.source)
                || 'XTB capture';
            if (fxSourceEl) fxSourceEl.innerText = `FX: ${srcLabel}`;
            window._xtbCaptureFxAt = liveStatus.fx_at
                || (liveStatus.fx_capture && liveStatus.fx_capture.at)
                || liveStatus.timestamp
                || new Date().toISOString();
            if (changed && midEl) {
                midEl.dispatchEvent(new Event('input', { bubbles: true }));
                midEl.dispatchEvent(new Event('change', { bubbles: true }));
            }
            return true;
        }

        function applyServerFx(fx) {
            if (!fx) return false;
            // Fresh XTB capture mid locks the session FX - Yahoo/NBP must not clobber it.
            try {
                const lockedAt = window._xtbCaptureFxAt ? Date.parse(window._xtbCaptureFxAt) : 0;
                if (lockedAt && (Date.now() - lockedAt) < 10 * 60 * 1000) {
                    const src = (fx.sources && (fx.sources.usd || fx.sources.USD)) || '';
                    if (src && !/XTB App FX|XTB capture|implied_from/i.test(String(src))) {
                        return false;
                    }
                }
            } catch (e) {}
            const usdEl = document.getElementById('in-usdpln');
            const usdNetEl = document.getElementById('in-usdpln-net');
            const eurEl = document.getElementById('in-eurpln');
            const eurNetEl = document.getElementById('in-eurpln-net');
            if (fx.usd_pln) {
                const mid = Number(fx.usd_pln);
                if (usdEl) usdEl.value = mid.toFixed(4);
                const net = fx.usd_pln_net != null ? Number(fx.usd_pln_net) : mid;
                if (usdNetEl && Number.isFinite(net)) usdNetEl.value = net.toFixed(4);
            }
            if (fx.eur_pln) {
                const mid = Number(fx.eur_pln);
                if (eurEl) eurEl.value = mid.toFixed(4);
                const net = fx.eur_pln_net != null ? Number(fx.eur_pln_net) : mid;
                if (eurNetEl && Number.isFinite(net)) eurNetEl.value = net.toFixed(4);
            }
            if (fx.sources) {
                const srcArr = Object.values(fx.sources);
                const uniqueSources = [...new Set(srcArr)];
                const fxSourceEl = document.getElementById('fxSource');
                if (fxSourceEl) fxSourceEl.innerText = `FX: ${uniqueSources.join(' + ')}`;
            }
            const fxEl = document.getElementById('fxStatus');
            if (fxEl && fx.usd_pln) {
                const usdAsk = fx.usd_pln_ask != null ? Number(fx.usd_pln_ask) : NaN;
                const eurAsk = fx.eur_pln_ask != null ? Number(fx.eur_pln_ask) : NaN;
                const usdTxt = Number.isFinite(usdAsk)
                    ? `USD BID ${Number(fx.usd_pln).toFixed(4)} ASK ${usdAsk.toFixed(4)}`
                    : `USD BID ${Number(fx.usd_pln).toFixed(4)}`;
                const eurTxt = Number.isFinite(eurAsk)
                    ? `EUR BID ${Number(fx.eur_pln || 0).toFixed(4)} ASK ${eurAsk.toFixed(4)}`
                    : `EUR BID ${Number(fx.eur_pln || 0).toFixed(4)}`;
                fxEl.textContent = `${usdTxt}, ${eurTxt}`;
                fxEl.style.color = 'var(--green)';
            }
            return true;
        }

        // ===== FX RATES (server in HTTP mode; NBP only for file://) =====
        async function fetchRates() {
            const statusEl = document.getElementById('fxStatus');
            if (statusEl) {
                statusEl.textContent = 'Pobieranie kursow...';
                statusEl.style.color = 'var(--yellow)';
            }
            try {
                if (isHttpMode()) {
                    await fetchLivePrices(false);
                    return;
                }
                const [usdData, eurData, czkData] = await Promise.all([
                    fetchJson('https://api.nbp.pl/api/exchangerates/rates/a/usd/?format=json', {}, 10000),
                    fetchJson('https://api.nbp.pl/api/exchangerates/rates/a/eur/?format=json', {}, 10000),
                    fetchJson('https://api.nbp.pl/api/exchangerates/rates/a/czk/?format=json', {}, 10000)
                ]);
                applyServerFx({
                    usd_pln: usdData.rates[0].mid,
                    eur_pln: eurData.rates[0].mid,
                    sources: { usd: 'NBP (file:// fallback)', eur: 'NBP (file:// fallback)' }
                });
                if (document.getElementById('in-czkpln')) {
                    document.getElementById('in-czkpln').value = czkData.rates[0].mid.toFixed(4);
                }
                calcImmediate();
            } catch (e) {
                if (statusEl) {
                    statusEl.textContent = ' Fetch error. Enter manually.';
                    statusEl.style.color = 'var(--red)';
                }
                console.error('FX fetch error:', e);
            }
        }

        function triggerLocalDownload(filename, data) {
            const dataToSave = JSON.stringify(data, null, 2);
            const blob = new Blob([dataToSave], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.download = filename;
            a.href = url;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }

        function copyPerplexityPrompt() {
            const d = getInputs();
            const rateUsd = d.usdpln;
            const rateEur = d.eurpln;

            let totalEquitiesPLN = 0;
            const tickerVal = {};
            if (typeof holdingsDb !== 'undefined' && Array.isArray(holdingsDb)) {
                holdingsDb.forEach(h => {
                    const v = valueHoldingPln(h, { usdpln: rateUsd, eurpln: rateEur });
                    if (!v.ok) return;
                    tickerVal[h.ticker] = (tickerVal[h.ticker] || 0) + v.plnValue;
                    totalEquitiesPLN += v.plnValue;
                });
            }

            const totalWealthEl = document.getElementById('totalWealth');
            let netWorth = getFullNetWorth(d);
            if (Number.isFinite(window.lastFullNetWorth) && window.lastFullNetWorth > 0) {
                netWorth = window.lastFullNetWorth;
            } else if (totalWealthEl) {
                const domNw = parseFloat(totalWealthEl.textContent.replace(/[^\d.-]/g, '')) || 0;
                if (domNw > 0) netWorth = domNw;
            }

            const privateLoanPLN = d.loan;
            const actualCashPLN = Math.max(0, netWorth - totalEquitiesPLN - privateLoanPLN);
            
            const cashPct = netWorth > 0 ? (actualCashPLN / netWorth * 100).toFixed(1) : '0';
            const loanPct = netWorth > 0 ? (privateLoanPLN / netWorth * 100).toFixed(1) : '0';
            const equityPct = netWorth > 0 ? (totalEquitiesPLN / netWorth * 100).toFixed(1) : '0';

            let stockLines = '';
            const sortedTickers = Object.entries(tickerVal).sort((a,b) => b[1] - a[1]);
            sortedTickers.forEach(([t, v]) => {
                const pct = totalEquitiesPLN > 0 ? (v / totalEquitiesPLN * 100).toFixed(1) : '0';
                stockLines += `- ${t}: ${pct}% (Wartość: ${fmt(v)} PLN)\n`;
            });

            const promptText = `I have an investment portfolio with a total net worth of ${fmt(netWorth)} PLN. 

Asset Allocation:
- Equities: ${equityPct}% (${fmt(totalEquitiesPLN)} PLN)
- Private Loan Receivable (Note: I gave out this loan, so this is my asset/receivable, not a liability. Treat it as a 7% safe netto return): ${loanPct}% (${fmt(privateLoanPLN)} PLN) - yielding a fixed interest rate of ${d.loanRate}% p.a.
- Cash / Cash Equivalents: ${cashPct}% (${fmt(actualCashPLN)} PLN) - assumed growth 0% p.a. in my projections (conservative; no interest assumed)

My stock portfolio is composed of the following allocations:
${stockLines}
Given current macroeconomic conditions (like the 10-year US Treasury yield of 4.68% and a historical US equity risk premium of 5.25%), please calculate:
1. The estimated CAPM expected return of my stock portfolio (using appropriate betas for each ticker).
2. The overall weighted expected return of my entire portfolio (equities + private loan + cash).
3. A brief analysis of my portfolio concentration and risk.`;

            copyToClipboard(promptText).then(() => {
                showToast("Skopiowano prompt AI do schowka.", "success");
            }).catch(err => {
                console.error("Failed to copy text: ", err);
                showToast("Nie udalo sie skopiowac promptu AI.", "error");
            });
        }

        window.switchSimTab = function(tab) {
            const tabStd = document.getElementById('tab-sim-std');
            const tabMc = document.getElementById('tab-sim-mc');
            const tabReal = document.getElementById('tab-sim-real');
            const tabSurvival = document.getElementById('tab-sim-survival');
            
            const tableStd = document.getElementById('table-sim-std');
            const tableMc = document.getElementById('table-sim-mc');
            const tableReal = document.getElementById('table-sim-real');
            const tableSurvival = document.getElementById('table-sim-survival');
            const expenseLabel = document.getElementById('sim-expense-label');
            const survivalExpInput = document.getElementById('sim-survival-expenses');
            const customWInput = document.getElementById('hero-loan-sim-custom-w');

            if (tabStd) tabStd.classList.remove('active');
            if (tabMc) tabMc.classList.remove('active');
            if (tabReal) tabReal.classList.remove('active');
            if (tabSurvival) tabSurvival.classList.remove('active');
            
            if (tableStd) tableStd.style.display = 'none';
            if (tableMc) tableMc.style.display = 'none';
            if (tableReal) tableReal.style.display = 'none';
            if (tableSurvival) tableSurvival.style.display = 'none';

            const isSurvival = tab === 'survival';
            if (survivalExpInput) survivalExpInput.style.display = isSurvival ? 'inline-block' : 'none';
            if (customWInput) customWInput.style.display = isSurvival ? 'none' : 'inline-block';
            if (expenseLabel) expenseLabel.textContent = isSurvival ? 'Wydatki' : 'Wypłata';

            if (tab === 'std') {
                if (tabStd) tabStd.classList.add('active');
                if (tableStd) tableStd.style.display = 'table';
            } else if (tab === 'mc') {
                if (tabMc) tabMc.classList.add('active');
                if (tableMc) tableMc.style.display = 'table';
            } else if (tab === 'real') {
                if (tabReal) tabReal.classList.add('active');
                if (tableReal) tableReal.style.display = 'table';
            } else if (tab === 'survival') {
                if (tabSurvival) tabSurvival.classList.add('active');
                if (tableSurvival) tableSurvival.style.display = 'block';
            }

            calc();
        };

        window.onSimBaseChange = function() {
            window.currentSimDuration = null;
            calc();
        };

        window.simStockCapmTouched = false;
        window.simStockVolTouched = false;

        window.syncStockGrowthToSim = function() {
            const capmEl = document.getElementById('sim-stock-growth-capm');
            const stockRInput = document.getElementById('hero-loan-sim-stock-r');
            if (capmEl && stockRInput && capmEl.value) {
                stockRInput.value = parseFloat(capmEl.value).toFixed(2);
            }
            window.currentSimDuration = 'custom';
        };

        window.resetStockGrowthAssumptions = function() {
            window.simStockCapmTouched = false;
            window.simStockVolTouched = false;
            window.currentSimDuration = null;
            window._stockProjCacheKey = null;
            calc();
            showToast('Przywrócono CAPM i σ z wag portfela', 'success');
        };

        window.applySuggestedRate = function() {
            const el = document.getElementById('hero-loan-sim-suggested-val');
            const stockRInput = document.getElementById('hero-loan-sim-stock-r');
            const legacyRInput = document.getElementById('hero-loan-sim-custom-r');
            const baseType = document.getElementById('hero-loan-sim-base')?.value || 'loan';
            if (!el) return;

            if (baseType === 'loan') {
                showToast('Obligacja używa stałej stopy z pola Obligacja %', 'info');
                return;
            }

            const capmRate = el.dataset.equity || el.textContent.replace('%', '').trim();
            if (stockRInput) stockRInput.value = parseFloat(capmRate).toFixed(2);
            if (legacyRInput) legacyRInput.value = parseFloat(capmRate).toFixed(2);
            window.simStockCapmTouched = false;
            window._stockProjCacheKey = null;
            window.currentSimDuration = 'calc';
            calc();
            showToast(`Ustawiono CAPM ${capmRate}% na akcje`, 'success');
        };

        window.setGrowthHorizonKey = function(key) {
            window.growthSelectedHorizonKey = key;
            if (typeof calc === 'function') calc();
        };

        window.onCustomGrowthYearsInput = function(val) {
            const y = parseInt(val, 10);
            if (Number.isFinite(y) && y > 0 && y <= 50) {
                window.growthSelectedHorizonKey = 'custom';
                window._stockProjCacheKey = null;
                if (typeof calc === 'function') calc();
            }
        };

        window.currentSimDuration = null;
        window.setSimDuration = function(years) {
            window.currentSimDuration = String(years);

            const stockRInput = document.getElementById('hero-loan-sim-stock-r');
            const legacyRInput = document.getElementById('hero-loan-sim-custom-r');
            const customWInput = document.getElementById('hero-loan-sim-custom-w');
            if (!stockRInput) return;

            const savedRate = localStorage.getItem(`expected_growth_${years}`);
            const defaultRates = { 5: '5.50', 10: '8.80', 15: '9.80' };
            const rate = savedRate || defaultRates[years] || '8.80';
            const rateNum = parseFloat(rate) || 8.80;
            stockRInput.value = rateNum.toFixed(2);
            if (legacyRInput) legacyRInput.value = rateNum.toFixed(2);

            const monthlyCost = getStandaloneMonthlyCost();
            if (customWInput && (!customWInput.value || parseFloat(customWInput.value) <= 0)) {
                customWInput.value = monthlyCost.toFixed(2);
            }

            // Immediately clear decumulation & portfolio growth caches
            window._heroSimCacheKey = null;
            window._heroSimCache = null;
            window._stockProjCacheKey = null;

            // Trigger immediate synchronous heavy recalculation
            if (typeof _calc === 'function') {
                _calc({ heavy: true });
            } else if (typeof calc === 'function') {
                calc();
            }

            if (typeof showToast === 'function') {
                showToast(`Wstawiono stopę akcji ${rateNum.toFixed(1)}% (cykl ${years} lat)`, 'success');
            }
        };

        window.setSimLiveCapm = function() {
            window.currentSimDuration = 'live';
            const stockRInput = document.getElementById('hero-loan-sim-stock-r');
            const legacyRInput = document.getElementById('hero-loan-sim-custom-r');
            const customWInput = document.getElementById('hero-loan-sim-custom-w');
            if (!stockRInput) return;
            const liveCapm = (window._horizonModelLive && Number.isFinite(window._horizonModelLive.muPct))
                ? window._horizonModelLive.muPct // per-ticker horizon model (30y arithmetic mean)
                : (typeof PortfolioSimulation !== 'undefined' && typeof PortfolioSimulation.computeEquityExpectedReturn === 'function')
                    ? (PortfolioSimulation.computeEquityExpectedReturn(portfolioHoldings, livePrices, getFxRates()) * 100)
                    : (window.currentCapmYieldPct || 11.2);
            stockRInput.value = liveCapm.toFixed(2);
            if (legacyRInput) legacyRInput.value = liveCapm.toFixed(2);
            const monthlyCost = getStandaloneMonthlyCost();
            if (customWInput && (!customWInput.value || parseFloat(customWInput.value) <= 0)) {
                customWInput.value = monthlyCost.toFixed(2);
            }
            window.simStockCapmTouched = false;
            window._heroSimCacheKey = null;
            window._heroSimCache = null;
            window._stockProjCacheKey = null;

            if (typeof _calc === 'function') {
                _calc({ heavy: true });
            } else if (typeof calc === 'function') {
                calc();
            }

            if (typeof showToast === 'function') {
                showToast(`Ustawiono ${window._horizonModelLive ? 'model per spółka' : 'żywy CAPM'} ${liveCapm.toFixed(1)}% na akcje`, 'success');
            }
        };

        window.copyPerplexityPromptForSnapshot = function(i, btn) {
            const snaps = getIndexedSnapshots();
            if (!snaps || i < 0 || i >= snaps.length) {
                console.error("Invalid snapshot index for prompt:", i);
                return;
            }
            const s = snaps[i];
            const dateStr = new Date(s.date).toLocaleDateString('pl-PL');

            const totalEquitiesPLN = s.stocks ? s.stocks.reduce((sum, st) => sum + (st.pln_value || 0), 0) : 0;
            const netWorth = s.total;
            const privateLoanPLN = s.loan || 0;
            const actualCashPLN = Math.max(0, netWorth - totalEquitiesPLN - privateLoanPLN);

            const cashPct = netWorth > 0 ? (actualCashPLN / netWorth * 100).toFixed(1) : '0';
            const loanPct = netWorth > 0 ? (privateLoanPLN / netWorth * 100).toFixed(1) : '0';
            const equityPct = netWorth > 0 ? (totalEquitiesPLN / netWorth * 100).toFixed(1) : '0';

            const tickerVal = {};
            if (Array.isArray(s.stocks)) {
                s.stocks.forEach(st => {
                    tickerVal[st.ticker] = (tickerVal[st.ticker] || 0) + (st.pln_value || 0);
                });
            }
            let stockLines = '';
            const sortedTickers = Object.entries(tickerVal).sort((a, b) => b[1] - a[1]);
            sortedTickers.forEach(([t, v]) => {
                const pct = totalEquitiesPLN > 0 ? (v / totalEquitiesPLN * 100).toFixed(1) : '0';
                stockLines += `- ${t}: ${pct}% (Warto: ${fmt(v)} PLN)\n`;
            });

            const currentLoanRate = getInputs().loanRate || 7.0;

            const expectedActiveIncome = parseFloat(document.getElementById('in-standalone-active')?.value) || 0;
            const standaloneTotalCost = document.getElementById('standaloneTotalCost')?.textContent || '0 PLN';
            const standaloneAvgSurplus = document.getElementById('standaloneAvgSurplus')?.textContent || '0 PLN';

            const promptText = `I have an investment portfolio (historical snapshot from ${dateStr}) with a total net worth of ${fmt(netWorth)} PLN.

Asset Allocation:
- Equities: ${equityPct}% (${fmt(totalEquitiesPLN)} PLN)
- Private Loan Receivable (Note: I gave out this loan, so this is my asset/receivable, not a liability. Treat it as a 7% safe netto return): ${loanPct}% (${fmt(privateLoanPLN)} PLN) - yielding a fixed interest rate of ${currentLoanRate}% p.a.
- Cash / Cash Equivalents: ${cashPct}% (${fmt(actualCashPLN)} PLN) - assumed growth 0% p.a. in my projections (conservative; no interest assumed)

My stock portfolio is composed of the following allocations:
${stockLines}

Monthly Budget Context:
- Expected Active Income: ${fmt(expectedActiveIncome)} PLN/month
- Total Monthly Expenses: ${standaloneTotalCost}
- Average Monthly Surplus: ${standaloneAvgSurplus}

Given macroeconomic conditions as of ${dateStr} (like the 10-year US Treasury yield of 4.68% and a historical US equity risk premium of 5.25%), please calculate:
1. The estimated CAPM expected return of my stock portfolio (using appropriate betas for each ticker).
2. The overall weighted expected return of my entire portfolio (equities + private loan + cash).
3. A brief analysis of my portfolio concentration and risk.
4. Projections of my net worth growth and milestone progression over a range of horizons (5, 10, 20, and 30 years). Please model this growth under different savings rate scenarios using my expected active income (e.g. assuming I save/invest 30%, 50%, and 70% of my expected active income of ${fmt(expectedActiveIncome)} PLN/month, compounding at the calculated weighted expected return of my portfolio).`;

            copyToClipboard(promptText).then(() => {
                showToast("Skopiowano prompt AI dla snapshotu.", "success");
                if (btn) {
                    const originalHTML = btn.innerHTML;
                    btn.innerHTML = '<i class="ph ph-check"></i>';
                    setTimeout(() => { btn.innerHTML = originalHTML; }, 2000);
                }
            }).catch(err => {
                console.error("Failed to copy text: ", err);
                showToast("Nie udalo sie skopiowac promptu snapshotu.", "error");
            });
        };

        window.updateSingleSnapshotExpectedReturn = function(i, val) {
            const snaps = sanitizeSnapshots(window._allRawSnapshots && window._allRawSnapshots.length ? window._allRawSnapshots : LS('snapshots', []));
            if (i < 0 || i >= snaps.length) {
                console.error("Invalid snapshot index for expected return:", i);
                return;
            }
            const parsedVal = val !== '' ? parseFloat(String(val).replace(',', '.')) : null;
            const snapRateVal = parsedVal !== null && !isNaN(parsedVal) ? Math.round(parsedVal * 100) / 100 : null;
            snaps[i].expected_return = snapRateVal;
            
            if (snapRateVal !== null) {
                const g5 = parseFloat(localStorage.getItem('expected_growth_5') || "5.50");
                const g10 = parseFloat(localStorage.getItem('expected_growth_10') || "8.30");
                const g15 = parseFloat(localStorage.getItem('expected_growth_15') || "9.00");
                const snapYield = getSnapshotStocksExpectedYield(snaps[i]);

                if (Math.abs(snapRateVal - g5) < 0.01) snaps[i].expected_return_timeframe = 5;
                else if (Math.abs(snapRateVal - g10) < 0.01) snaps[i].expected_return_timeframe = 10;
                else if (Math.abs(snapRateVal - g15) < 0.01) snaps[i].expected_return_timeframe = 15;
                else if (Math.abs(snapRateVal - snapYield) < 0.01) snaps[i].expected_return_timeframe = 'calc';
                else snaps[i].expected_return_timeframe = 'custom';
            } else {
                snaps[i].expected_return_timeframe = null;
            }
            
            SS('snapshots', snaps);
            window._allRawSnapshots = snaps;
            persistAppStatePatchQuietly({ snapshot_upsert: snaps[i] }, 'Snapshots expected return');
            renderSnapshots();
            showToast("Zapisano oczekiwaną stopę zwrotu akcji!", "success");
        };

        window.handleExpectedReturnInput = function(i, inputVal) {
            const snaps = sanitizeSnapshots(window._allRawSnapshots && window._allRawSnapshots.length ? window._allRawSnapshots : LS('snapshots', []));
            const s = snaps[i];
            if (!s) return;

            const capmRate = getSnapshotStocksExpectedYield(s);
            const val = parseFloat(String(inputVal).replace(',', '.'));
            const rate = !isNaN(val) ? val : capmRate;
            const isDefault = isNaN(val);
            
            const inputEl = document.querySelector(`.snap-exp-return-input[data-idx="${i}"]`);
            if (!inputEl) return;
            const container = inputEl.closest('.snap-tooltip-container');
            if (!container) return;
            
            const tooltipTitleEl = container.querySelector('.snap-tooltip-title');
            const tooltipBodyEl = container.querySelector('.snap-tooltip-body');
            
            if (tooltipTitleEl) {
                tooltipTitleEl.textContent = isDefault
                    ? `Projekcja akcji (CAPM ${capmRate.toFixed(2)}%)`
                    : `Projekcja akcji @ ${rate.toFixed(2)}%`;
            }
            
            const stocksBase = getSnapshotStocksValue(s);
            const dt = new Date(s.date);
            const startYear = dt.getFullYear();
            
            const projectionYears = [1, 2, 3, 4, 5, 10, 15, 20, 25, 30];
            let newRowsHtml = '';
            
            projectionYears.forEach(y => {
                const projectedVal = stocksBase * Math.pow(1 + rate / 100, y);
                const gain = projectedVal - stocksBase;
                newRowsHtml += `
                    <tr style="border-bottom:1px solid rgba(255,255,255,0.03);">
                        <td style="padding:4px 0;font-size:0.75rem;color:var(--text);font-weight:600;">+${y}Y (${startYear + y})</td>
                        <td style="padding:4px 0;font-size:0.75rem;text-align:right;font-weight:700;color:var(--text);">${fmt(projectedVal)}</td>
                        <td style="padding:4px 0;font-size:0.75rem;text-align:right;color:var(--green);font-weight:600;">+${fmt(gain)}</td>
                    </tr>`;
            });
            
            if (tooltipBodyEl) {
                tooltipBodyEl.innerHTML = newRowsHtml;
            }
            
            const helperEl = container.querySelector('.snap-tooltip-helper');
            if (helperEl) {
                helperEl.style.display = isDefault ? 'block' : 'none';
            }
        };

        // ===== NET WORTH SNAPSHOTS =====
        function exportSnapshotsToFile() {
            const statusEl = document.getElementById('snapStatus');
            const runExport = (snaps) => {
            if (snaps.length === 0) {
                showToast("Brak danych do wyeksportowania (No data to export)!", "warning");
                return;
            }

            const currentInputs = (typeof getInputs === 'function')
                ? sanitizeInputs({ ...(typeof LS === 'function' ? LS('inputs', {}) : {}), ...getInputs() })
                : (typeof LS === 'function' ? LS('inputs', {}) : {});
            const currentCashProfile = (typeof cashProfileFromInputs === 'function')
                ? cashProfileFromInputs(currentInputs)
                : (typeof LS === 'function' ? LS('cashProfile', {}) : {});

            const dataToSave = {
                snapshots: snaps,
                inputs: currentInputs,
                cashProfile: currentCashProfile,
                loanDb_v2: typeof LS === 'function' ? LS('loanDb_v2', []) : [],
                scholarshipDb: typeof LS === 'function' ? LS('scholarshipDb', []) : [],
                budgetDefaults: typeof LS === 'function' ? LS('budgetDefaults', {}) : {},
                budgetData_v2: typeof LS === 'function' ? LS('budgetData_v2', {}) : {},
                taxOverrides: typeof LS === 'function' ? LS('taxOverrides', {}) : {}
            };
            const backupStamp = getWarsawBackupStamp();
            const filename = `net_worth_backup_${backupStamp}.json`;

            if (window.location.protocol.startsWith('http')) {
                const statusEl = document.getElementById('snapStatus');
                if (statusEl) {
                    statusEl.textContent = ' Saving backup straight to folder...';
                    statusEl.style.color = 'var(--yellow)';
                }
                fetch('/api/save_backup', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ filename, content: dataToSave })
                })
                .then(r => r.json())
                .then(res => {
                    if (res.success) {
                        showToast(res.message, "success");
                        if (statusEl) {
                            statusEl.textContent = ' ' + res.message;
                            statusEl.style.color = 'var(--green)';
                        }
                        if (typeof loadLocalBackupsList === 'function') {
                            loadLocalBackupsList();
                        }
                    } else {
                        throw new Error(res.error || 'Server error');
                    }
                })
                .catch(err => {
                    console.error('Save backup error:', err);
                    showToast('Failed to save to folder, downloading locally instead...', 'error');
                    triggerLocalDownload(filename, dataToSave);
                })
                .finally(() => {
                    setTimeout(() => { if (statusEl) statusEl.textContent = ''; }, 4000);
                });
            } else {
                triggerLocalDownload(filename, dataToSave);
            }
            };

            const localSnaps = getCachedSnapshots();
            if (window._fullSnapshotsLoaded || !window.location.protocol.startsWith('http')) {
                runExport(localSnaps);
                return;
            }
            if (statusEl) {
                statusEl.textContent = 'Pobieranie pełnej historii do backupu...';
                statusEl.style.color = 'var(--yellow)';
            }
            ensureFullSnapshots()
                .then((snaps) => {
                    runExport(Array.isArray(snaps) && snaps.length ? snaps : localSnaps);
                })
                .catch((err) => {
                    console.warn('Full history backup fetch failed, exporting loaded snapshots:', err);
                    runExport(localSnaps);
                });
        }

        window.exportSnapshotsToFile = exportSnapshotsToFile;

        function buildSnapshotLoanAssetNote(s) {
            const loanVal = s.loan || 0;
            const loanRate = getInputs().loanRate || 7.0;
            const dateStr = s.date ? s.date.split('T')[0] : '';
            return [
                `=== SNAPSHOT CONTEXT (${dateStr}) ===`,
                '',
                'IMPORTANT - the JSON field "loan" below is NOT a liability or debt I owe.',
                'It is my PRIVATE LOAN RECEIVABLE (asset I lent out) - the "Bond" / Obligacja Prywatna:',
                `- Lenders: Person A + Person B (family loan ledger; I am the LENDER)`,
                `- Value in this snapshot: ${fmt(loanVal)} PLN`,
                `- Treat as 100% safe asset earning ${loanRate}% p.a. net (Bond Floor / barbell safe leg)`,
                `- Do NOT reclassify as debt, mortgage, or money I borrowed`,
                '',
                '=== SNAPSHOT JSON ===',
                ''
            ].join('\n');
        }

        async function copySingleSnapshotToClipboard(i, btn) {
            const snaps = getIndexedSnapshots();
            if (i < 0 || i >= snaps.length) {
                console.error("Invalid snapshot index for copy:", i);
                return;
            }
            const s = snaps[i];
            const { expected_return: _er, expected_return_timeframe: _ert, ...snapshotForCopy } = s;
            
            const dataToSave = buildSnapshotLoanAssetNote(s) + JSON.stringify(snapshotForCopy, null, 2);
            
            const oldHtml = btn?.innerHTML;
            if (btn) {
                btn.disabled = true;
                btn.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i>';
            }
            
            try {
                await copyToClipboard(dataToSave);
                
                const el = document.getElementById('snapStatus');
                const dateStr = s.date ? s.date.split('T')[0] : '';
                if (el) {
                    el.textContent = ` Skopiowano snapshot z dnia ${dateStr} do schowka!`;
                    el.style.color = 'var(--green)';
                    setTimeout(() => { el.textContent = ''; }, 3000);
                }
                
                if (btn) {
                    btn.innerHTML = '<i class="ph ph-check"></i>';
                    btn.style.color = 'var(--green)';
                }
            } catch (err) {
                console.error('Clipboard copy failed:', err);
                if (btn) {
                    btn.innerHTML = '<i class="ph ph-warning"></i>';
                    btn.style.color = 'var(--red)';
                }
            }
            
            setTimeout(() => {
                if (!btn) return;
                btn.innerHTML = oldHtml;
                btn.disabled = false;
                btn.style.color = '';
            }, 2000);
        }

        async function copySnapshotComparisonPrompt(i, btn) {
            const snaps = getIndexedSnapshots();
            if (i < 0 || i >= snaps.length) {
                console.error("Invalid snapshot index for prompt:", i);
                return;
            }
            const s = snaps[i];
            
            const getT = (id) => (document.getElementById(id)?.textContent || '0').replace(/\s*PLN\s*$/gi, '').trim();
            const liveTotal = getT('totalWealth');
            const liveLoan = getT('h-loan');
            const liveCash = getT('h-cash');
            const liveXtb = getT('h-total-stocks');
            const liveXtbCash = getT('h-xtb-cash');
            const liveTr = getT('h-tr');
            
            const usdpln = document.getElementById('in-usdpln')?.value || '?';
            const eurpln = document.getElementById('in-eurpln')?.value || '?';
            
            let snapStocksText = '';
            if (s.stocks && s.stocks.length > 0) {
                s.stocks.forEach(st => {
                    snapStocksText += `- ${st.ticker} (${st.subaccount}): ${st.shares.toFixed(4)} shares | Avg Price: ${st.entry_price.toFixed(2)} ${st.currency} | Current Price: ${st.price.toFixed(2)} ${st.currency} | Value: ${st.pln_value.toFixed(0)} PLN | P/L: ${st.profit_pln.toFixed(0)} PLN (${fmtProfitPct(st.profit_pct)})\n`;
                });
            } else {
                snapStocksText = 'No stocks recorded.\n';
            }

            let liveStocksText = '';
            if (typeof holdingsDb !== 'undefined') {
                holdingsDb.forEach(h => {
                    const v = valueHoldingPln(h, {
                        usdpln: parseFloat(document.getElementById('in-usdpln').value) || 1,
                        eurpln: parseFloat(document.getElementById('in-eurpln').value) || 1
                    });
                    if (!v.ok) return;
                    liveStocksText += `- ${h.ticker} (${h.subaccount}): ${h.shares.toFixed(4)} shares | Avg Price: ${h.avg_price.toFixed(2)} ${v.costCurrency} | Current Price: ${v.price.toFixed(2)} ${v.priceCurrency} | Value: ${v.plnValue.toFixed(0)} PLN | P/L: ${v.profitPln.toFixed(0)} PLN (${fmtProfitPct(v.profitPct)})\n`;
                });
            } else {
                liveStocksText = 'No stocks recorded.\n';
            }

            const snapDateStr = s.date ? s.date.split('T')[0] : 'Unknown Date';
            const liveDateStr = new Date().toISOString().split('T')[0];

            let prompt = `Act as my expert personal finance advisor and investment analyst. Analyze the differences between two financial snapshots of my portfolio and write a comprehensive, highly insightful "Difference Guide" in Polish (or English).

Your report should focus on comparing:
1. Total Net Worth changes and asset class performance (Bond Floor, XTB Accounts, Trade Republic, Cash).
2. Changes in individual stock positions (shares added/removed, price movements, absolute and percentage profit changes).
3. Changes in portfolio weights/concentrations by ticker.
4. Barbell strategy allocation updates.
5. Actionable strategic recommendations based on these shifts (e.g. rebalancing, trimming, or scaling in).

Here is the data:

==========================================
SNAPSHOT A (Past Date: ${snapDateStr})
==========================================
- TOTAL NET WORTH: ${s.total} PLN (Real Net: ${s.total_real || s.total} PLN)
- Private Loan (Bond Floor): ${s.loan} PLN
- XTB Equity Value: ${s.xtb} PLN
- Trade Republic: ${s.tr || 0} PLN
- Liquid Cash (Bank): ${s.cash + (s.cash_usd ? s.cash_usd * (s.usdpln || 1) : 0) + (s.cash_eur ? s.cash_eur * (s.eurpln || 1) : 0)} PLN
- USD/PLN rate: ${s.usdpln || '?'}
- EUR/PLN rate: ${s.eurpln || '?'}
- Equity Holdings:
${snapStocksText}

==========================================
SNAPSHOT B (Current Date: ${liveDateStr})
==========================================
- TOTAL NET WORTH: ${liveTotal} PLN
- Private Loan (Bond Floor): ${liveLoan} PLN
- XTB Equity Value: ${liveXtb} PLN (XTB Cash: ${liveXtbCash} PLN)
- Trade Republic: ${liveTr} PLN
- Liquid Cash (Bank): ${liveCash} PLN
- USD/PLN rate: ${usdpln}
- EUR/PLN rate: ${eurpln}
- Equity Holdings:
${liveStocksText}

==========================================
INSTRUCTION:
Please synthesize all the above differences into a clear, structured report. Walk through each asset class and stock ticker, detailing exactly what has changed (absolute delta in PLN and percentage change) and explain what these trends mean for my overall portfolio health. Thank you!`;

            const oldHtml = btn?.innerHTML;
            if (btn) {
                btn.disabled = true;
                btn.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i>';
            }
            
            try {
                await copyToClipboard(prompt);
                
                const el = document.getElementById('snapStatus');
                if (el) {
                    el.textContent = ` Prompt dla "Difference Guide" skopiowany do schowka!`;
                    el.style.color = 'var(--green)';
                    setTimeout(() => { el.textContent = ''; }, 3000);
                }
                
                if (btn) {
                    btn.innerHTML = '<i class="ph ph-check"></i>';
                    btn.style.color = 'var(--green)';
                }
            } catch (err) {
                console.error('Clipboard copy failed:', err);
                if (btn) {
                    btn.innerHTML = '<i class="ph ph-warning"></i>';
                    btn.style.color = 'var(--red)';
                }
            }
            
            setTimeout(() => {
                if (!btn) return;
                btn.innerHTML = oldHtml;
                btn.disabled = false;
                btn.style.color = '';
            }, 2000);
        }

        window.copySnapshotComparisonPrompt = copySnapshotComparisonPrompt;

        async function addNewPosition(e) {
            e.preventDefault();
            const ticker = document.getElementById('add-ticker').value.trim().toUpperCase();
            const shares = parseFloat(document.getElementById('add-shares').value);
            const avgPrice = parseFloat(document.getElementById('add-avg-price').value);
            const currency = document.getElementById('add-currency').value;
            const subaccount = document.getElementById('add-subaccount').value;
            const tech = document.getElementById('add-tech').checked;
            const quality = document.getElementById('add-quality').value.trim().toUpperCase();

            const statusEl = document.getElementById('addPositionStatus');
            statusEl.textContent = 'Adding position and running portfolio sync...';
            statusEl.style.color = 'var(--muted)';

            try {
                const res = await fetch('/api/holdings/add', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ticker, shares, avg_price: avgPrice, currency, subaccount, tech, quality })
                });
                const data = await res.json();
                if (data.success) {
                    statusEl.textContent = 'Position added successfully! Reloading...';
                    statusEl.style.color = 'var(--green)';
                    document.getElementById('addPositionForm').reset();
                    
                    // Reload holdings
                    await loadPersistedHoldings();
                    // Fetch live prices and update UI
                    await fetchLivePrices();
                    // Load calculated values
                    tryAutoLoad();
                } else {
                    throw new Error(data.error || 'Failed to add position');
                }
            } catch (err) {
                console.error(err);
                statusEl.textContent = 'Error: ' + err.message;
                statusEl.style.color = 'var(--red)';
            }
            setTimeout(() => { statusEl.textContent = ''; }, 4000);
        }

        window.addNewPosition = addNewPosition;

        window.updateAddBaseCurrency = function() {
            const sub = document.getElementById('add-subaccount')?.value || 'USD';
            const el = document.getElementById('add-base-currency');
            if (el) el.value = settlementCurrency(sub);
        };
        try { window.updateAddBaseCurrency(); } catch (e) {}

        async function deletePositionManually() {
            const ticker = document.getElementById('del-ticker').value.trim().toUpperCase();
            const subaccount = document.getElementById('del-subaccount').value;
            const statusEl = document.getElementById('delPositionStatus');
            
            if (!ticker) {
                statusEl.textContent = 'Ticker is required';
                statusEl.style.color = 'var(--red)';
                setTimeout(() => { statusEl.textContent = ''; }, 3000);
                return;
            }

            if (!confirm(`Are you sure you want to remove ${ticker} (${subaccount})?`)) return;

            statusEl.textContent = 'Removing position and running portfolio sync...';
            statusEl.style.color = 'var(--muted)';

            try {
                const res = await fetch('/api/holdings/delete', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ticker, subaccount })
                });
                const data = await res.json();
                if (data.success) {
                    statusEl.textContent = 'Position removed successfully!';
                    statusEl.style.color = 'var(--green)';
                    document.getElementById('del-ticker').value = '';
                    
                    // Reload holdings
                    await loadPersistedHoldings();
                    // Fetch live prices and update UI
                    await fetchLivePrices();
                    // Load calculated values
                    tryAutoLoad();
                } else {
                    throw new Error(data.error || 'Failed to remove position');
                }
            } catch (err) {
                console.error(err);
                statusEl.textContent = 'Error: ' + err.message;
                statusEl.style.color = 'var(--red)';
            }
            setTimeout(() => { statusEl.textContent = ''; }, 4000);
        }

        window.deletePositionManually = deletePositionManually;

        // v1.4.15 dopisywala saldo IKE do naglowka xStation. Total konta PLN
        // juz zawiera IKE (total - My Trades = saldo IKE), a liczba na stronie
        // to ten naglowek. Sciagamy IKE tylko gdy przyslane equity lezy przy
        // (PLN + USD*kurs + IKE), a nie przy samym (PLN + USD*kurs).
        function undoDoubleCountedIke(equity, opts) {
            const subs = (opts && opts.subaccounts) || [];
            const ike = subs.find(s => String(s.login || '').toUpperCase().indexOf('IKE') === 0);
            const pln = subs.find(s => {
                const login = String(s.login || '').toUpperCase();
                return String(s.currency || '').toUpperCase() === 'PLN' && login.indexOf('IKE') !== 0;
            });
            const usd = subs.find(s => String(s.currency || '').toUpperCase() === 'USD');
            const ikeTotal = ike && Number(ike.total);
            const plnTotal = pln && Number(pln.total);
            const mtv = pln && Number(pln.my_trades_value);
            const usdTotal = usd && Number(usd.total);
            const rate = opts && opts.fx && Number(opts.fx.usd_pln);
            if (!(equity > 500) || !(ikeTotal > 100) || !(plnTotal > 0) || !(usdTotal > 0) || !(rate > 2 && rate < 6)) return equity;
            const tol = Math.max(2, ikeTotal * 0.01);
            if (!(Number.isFinite(mtv) && Math.abs(plnTotal - (mtv + ikeTotal)) <= tol)) return equity;
            const embedded = plnTotal + usdTotal * rate;
            const doubled = embedded + ikeTotal;
            const pageGap = Math.abs(equity - embedded);
            const doubledGap = Math.abs(equity - doubled);
            if (doubledGap + 50 < pageGap && doubledGap < ikeTotal * 0.5) {
                return Math.round((equity - ikeTotal) * 100) / 100;
            }
            return equity;
        }

        async function saveSnapshot(opts) {
            try { await loadCostBasisOverrides(); } catch (e) {}
            // Swiezy ledger MM dla snapshot.investment (fallback: cache / heurystyka).
            try { await refreshMmXtbLedger(3000); } catch (e) {}
            const auto = opts && opts.auto === true;
            const quiet = opts && opts.quiet === true;
            const replaceToday = opts && opts.replaceToday === true;

            // Capture Tampermonkey przekazuje equity/fx w opts - to jest zrodlo prawdy
            // dla tej sesji (unikamy race z GET /api/xtb_live_status = stary 63648).
            const optEquity = undoDoubleCountedIke(Number(opts && opts.equity_pln), opts);
            if (Number.isFinite(optEquity) && optEquity > 500 && optEquity < 5000000) {
                xtbBrokerEquityPLN = optEquity;
                xtbBrokerEquitySource = String((opts && opts.source) || 'Fable Manual XTB Capture (Tampermonkey)');
                xtbBrokerEquityAt = String((opts && opts.timestamp) || new Date().toISOString());
                localStorage.setItem('xtb_broker_equity_pln', String(xtbBrokerEquityPLN));
                localStorage.setItem('xtb_broker_equity_source', xtbBrokerEquitySource);
                localStorage.setItem('xtb_broker_equity_at', xtbBrokerEquityAt);
                if (opts.positions && opts.positions.length) {
                    try { setBrokerPositions(opts.positions, opts.timestamp, opts.subaccounts); } catch (e) {}
                }
                if (opts.fx) {
                    applyXtbCaptureFx({ fx: opts.fx, fx_at: opts.timestamp, timestamp: opts.timestamp });
                }
            }

            // Fallback: live sync tylko gdy zapis BEZ equity z capture (opts).
            try {
                const liveStatus = await fetchJson('/api/xtb_live_status', {}, 2000);
                const haveCaptureEquity = Number.isFinite(optEquity) && optEquity > 500;
                if (!haveCaptureEquity && liveStatus && liveStatus.success && liveStatus.has_live
                    && Number.isFinite(liveStatus.equity_pln) && liveStatus.equity_pln > 500 && liveStatus.equity_pln < 5000000) {
                    xtbBrokerEquityPLN = liveStatus.equity_pln;
                    xtbBrokerEquitySource = liveStatus.source || 'XTB xStation Live Sync';
                    xtbBrokerEquityAt = liveStatus.timestamp || new Date().toISOString();
                    localStorage.setItem('xtb_broker_equity_pln', String(xtbBrokerEquityPLN));
                    localStorage.setItem('xtb_broker_equity_source', xtbBrokerEquitySource);
                    localStorage.setItem('xtb_broker_equity_at', xtbBrokerEquityAt);
                    if (liveStatus.positions && liveStatus.positions.length) {
                        try { setBrokerPositions(liveStatus.positions, liveStatus.timestamp, liveStatus.subaccounts); } catch (e) {}
                    }
                }
                if (!(opts && opts.fx)) applyXtbCaptureFx(liveStatus);
            } catch (e) {
                console.warn('Live status check before snapshot:', e);
            }

            const expected_return = getStockExpectedReturnInput();
            const d = getInputs();
            const usdPLN = d.usd * d.usdpln, eurPLN = d.eur * d.eurpln;
            const snapshotUsdplnNet = (Number.isFinite(d.usdpln_net) && d.usdpln_net > 0) ? d.usdpln_net : d.usdpln;
            const snapshotEurplnNet = (Number.isFinite(d.eurpln_net) && d.eurpln_net > 0) ? d.eurpln_net : d.eurpln;
            const usdPLNNet = d.usd * snapshotUsdplnNet, eurPLNNet = d.eur * snapshotEurplnNet;
            const cashEurPLN = d.cash_eur * d.eurpln;
            const cashUsdPLN = (d.cash_usd || 0) * d.usdpln;
            const liveLoan = getLoanValueAtDate(todayStr());
            const xtbValuation = getXtbValuation(d);
            const xtbModelGross = getXtbModelPln(d);
            const xtbModelNetFx = usdPLNNet + eurPLNNet + d.pln + (d.ike || 0);
            const netRatesEqualGross = snapshotUsdplnNet === d.usdpln && snapshotEurplnNet === d.eurpln;
            // Net rates equal gross -> gross-net is rounding noise; assume XTB 0.5% spread on USD/EUR exposure.
            const modelFxFee = netRatesEqualGross
                ? (usdPLN + eurPLN) * XTB_FX_SPREAD
                : Math.max(0, xtbModelGross - xtbModelNetFx);
            const xtbGross = xtbValuation.total;
            const tr = (d.tr || 0) + trCalibOffset;
            const total = d.cash + cashUsdPLN + cashEurPLN + liveLoan + xtbGross + tr;

            const r2 = n => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
            const stocks = holdingsDb
                .filter(h => h.ticker)
                .map(h => {
                    const v = valueHoldingPln(h, {
                        usdpln: d.usdpln,
                        eurpln: d.eurpln,
                        usdpln_net: snapshotUsdplnNet,
                        eurpln_net: snapshotEurplnNet
                    });
                    const b = getBrokerFor(h.ticker, h.subaccount || v.costCurrency, xtbBrokerLoginCcy);
                    // Swiezy pakiet z xStation = zrodlo prawdy dla wartosci pozycji.
                    // Bez tego snapshot liczyl z Yahoo + kursu rynkowego (GOOGL-PLN
                    // pokazywal 6569.91 zamiast 6466.47 z XTB). Wartosci brokera sa
                    // w walucie widoku konta (PLN dla PLN/IKE, USD dla konta USA).
                    const useBroker = !!(b && !b.approx && Number.isFinite(b.value) && b.value > 0);
                    if (!v.ok && !useBroker) return null;
                    let nativeValue = r2(v.nativeValue);
                    let plnValue = r2(v.plnValue);
                    let plnValueNet = r2(v.plnValueNetFx);
                    let fxFeePln = r2(v.fxFeePln);
                    let costBasis = r2(v.costBasis);
                    let profit = r2(v.profit);
                    let profitPln = r2(v.profitPln);
                    // Keep null for unreliable cost (MBGL) - do not coerce via r2 -> 0.
                    let profitPct = (v.profitPct === null || v.profitPct === undefined || !Number.isFinite(v.profitPct))
                        ? null
                        : r2(v.profitPct);
                    let costReliable = v.costBasisReliable !== false;
                    let valueSource = 'live';
                    if (useBroker) {
                        const isPlnView = String(b.currency || '').toUpperCase() === 'PLN';
                        const rate = isPlnView ? 1 : (Number.isFinite(v.fxRate) && v.fxRate > 0 ? v.fxRate : 1);
                        const rateNet = isPlnView ? 1 : (Number.isFinite(v.fxRateNet) && v.fxRateNet > 0 ? v.fxRateNet : rate);
                        nativeValue = r2(b.value);
                        plnValue = r2(b.value * rate);
                        plnValueNet = r2(b.value * rateNet);
                        fxFeePln = r2(Math.max(0, plnValue - plnValueNet));
                        profit = r2(Number.isFinite(b.profit) ? b.profit : 0);
                        profitPln = r2(profit * rate);
                        costBasis = r2(b.value - profit);
                        // Spin-off override (cost_basis_overrides.json): koszt wiarygodny.
                        if (b.cost_override > 0) { costBasis = r2(b.cost_override); costReliable = true; }
                        // Placeholder buy (avg <= 0.01) or unreliable lot: money P/L only.
                        if (!costReliable || (!(b.cost_override > 0) && !(Number(h.avg_price) > 0.01)) || !(costBasis > 1)) {
                            profitPct = null;
                        } else {
                            profitPct = r2(profit / costBasis * 100);
                        }
                        valueSource = 'broker';
                    }
                    const stockSubaccount = h.subaccount || v.costCurrency;
                    if (isXtbFxExposedStock({ ticker: h.ticker, subaccount: stockSubaccount, currency: v.costCurrency })) {
                        if (!(fxFeePln > 0) && plnValue > 0) {
                            fxFeePln = r2(plnValue * XTB_FX_SPREAD);
                            plnValueNet = r2(plnValue - fxFeePln);
                        }
                    } else {
                        fxFeePln = 0;
                        plnValueNet = plnValue;
                    }
                    return {
                        ticker: h.ticker,
                        shares: v.shares,
                        // 2026-10-22: cena z pakietu xStation (scrap) ma pierwszenstwo
                        // przed Yahoo - scrap jest najbardziej aktualny, a wartosc
                        // i P/L i tak licza sie z wartosci brokera (useBroker).
                        price: r2(useBroker && Number.isFinite(b.price) && b.price > 0 ? b.price
                            : (v.price > 0 ? v.price : (b && Number.isFinite(b.price) ? b.price : 0))),
                        entry_price: r2(h.avg_price || 0),
                        currency: v.costCurrency,
                        subaccount: h.subaccount || v.costCurrency,
                        tech: !!h.tech,
                        fx_rate: v.fxRate,
                        fx_rate_net: v.fxRateNet,
                        native_value: nativeValue,
                        pln_value: plnValue,
                        pln_value_net_fx: plnValueNet,
                        fx_fee_pln: fxFeePln,
                        cost_basis: costBasis,
                        cost_basis_reliable: costReliable,
                        profit: profit,
                        profit_pln: profitPln,
                        profit_pct: profitPct,
                        broker_value: b ? b.value : null,
                        broker_profit: b ? b.profit : null,
                        broker_account: b ? b.account : null,
                        value_source: valueSource,
                        live_pln_value: r2(v.plnValue),
                        live_profit_pln: r2(v.profitPln)
                    };
                })
                .filter(Boolean);
            const stocksFxFee = stocks.reduce((sum, st) => {
                if (!isXtbFxExposedStock(st)) return sum;
                return sum + (st.fx_fee_pln || 0);
            }, 0);
            const freeFxFee = ((d.free_usd || 0) * d.usdpln + (d.free_eur || 0) * d.eurpln) * XTB_FX_SPREAD;
            // Full XTB FX = 0.5% on all XTB USD/EUR-quoted stocks (USD, PLN, IKE subaccounts) + free USD/EUR cash; Trade Republic excluded.
            const xtbFxFee = Math.max(stocksFxFee + freeFxFee, modelFxFee);
            const xtbNetFx = xtbGross - xtbFxFee;
            const xtb = xtbGross;
            const portfolioPln = stocks.reduce((sum, st) => sum + (st.pln_value || 0), 0);
            const costBasisPln = stocks.reduce((sum, st) => sum + ((st.pln_value || 0) - (st.profit_pln || 0)), 0);
            const stocksProfitPln = portfolioPln - costBasisPln;
            const taxableProfitPln = stocks
                .filter(isSnapshotStockTaxable)
                .reduce((sum, st) => sum + (st.profit_pln || 0), 0);

            const totalAfterFxFee = total - xtbFxFee;
            const tax = Math.max(0, taxableProfitPln) * BELKA_RATE;
            const totalRealNet = totalAfterFxFee - tax;
            const netBrokerInvested = getNetBrokerInvestedPln(d);

            let snaps = getCachedSnapshots().slice();
            if (replaceToday) {
                const day = todayStr();
                // Keep the official post-close snapshot: a manual refresh must
                // never wipe the daily_close SSOT (server enforces this too).
                snaps = snaps.filter(s => !(s?.date && String(s.date).substring(0, 10) === day
                    && !String(s?.xtb_source || '').startsWith('daily_close')));
            }
            
            let expected_return_timeframe = window.currentSimDuration;
            const snapRateVal = expected_return !== null && !isNaN(expected_return) ? Math.round(expected_return * 100) / 100 : null;
            if (snapRateVal !== null) {
                const g5 = parseFloat(localStorage.getItem('expected_growth_5') || "5.50");
                const g10 = parseFloat(localStorage.getItem('expected_growth_10') || "8.30");
                const g15 = parseFloat(localStorage.getItem('expected_growth_15') || "9.00");
                const stocksCalcRate = getSnapshotStocksExpectedYield({ stocks });

                if (Math.abs(snapRateVal - g5) < 0.01) expected_return_timeframe = 5;
                else if (Math.abs(snapRateVal - g10) < 0.01) expected_return_timeframe = 10;
                else if (Math.abs(snapRateVal - g15) < 0.01) expected_return_timeframe = 15;
                else if (Math.abs(snapRateVal - stocksCalcRate) < 0.01) expected_return_timeframe = 'calc';
                else if (!expected_return_timeframe) expected_return_timeframe = 'custom';
            } else {
                expected_return_timeframe = null;
            }

            const newSnap = {
                date: getWarsawIso(),
                total: Math.round(total * 100) / 100,
                total_real: Math.round(totalRealNet * 100) / 100,
                loan: r2(liveLoan),
                xtb: Math.round(xtb * 100) / 100,
                xtb_gross: r2(xtbGross),
                xtb_net_fx: r2(xtbNetFx),
                xtb_fx_fee: r2(xtbFxFee),
                xtb_model: r2(xtbModelGross),
                xtb_model_net_fx: r2(xtbModelNetFx),
                xtb_broker_equity: xtbValuation.usesBrokerEquity ? r2(xtbGross) : null,
                xtb_broker_model_diff: xtbValuation.usesBrokerEquity ? r2(xtbValuation.diff) : null,
                xtb_source: xtbValuation.source,
                total_after_fx_fee: r2(totalAfterFxFee),
                belka_tax: r2(tax),
                xtb_usd_native: r2(d.usd),
                xtb_eur_native: r2(d.eur),
                xtb_pln_native: r2(d.pln),
                xtb_ike_native: r2(d.ike || 0),
                tr: Math.round(tr * 100) / 100,
                cash: Math.round(d.cash * 100) / 100,
                cash_usd: Math.round((d.cash_usd || 0) * 100) / 100,
                cash_eur: Math.round(d.cash_eur * 100) / 100,
                free_usd: Math.round(d.free_usd * 100) / 100,
                free_eur: Math.round(d.free_eur * 100) / 100,
                free_pln: Math.round(d.free_pln * 100) / 100,
                free_ike: Math.round((d.free_ike || 0) * 100) / 100,
                free_tr: Math.round((d.free_tr || 0) * 100) / 100,
                total_working: Math.round((total - getIdleCashPLN(d)) * 100) / 100,
                usdpln: d.usdpln,
                eurpln: d.eurpln,
                usdpln_net: snapshotUsdplnNet,
                eurpln_net: snapshotEurplnNet,
                investment: r2(netBrokerInvested),
                investment_statement_baseline: r2(d.investment),
                portfolio_pln: r2(portfolioPln),
                cost_basis_pln: r2(costBasisPln),
                profit_pln: r2(stocksProfitPln),
                realized_pln: (() => {
                    const stmt = getStatementPlBreakdown();
                    return stmt ? r2(stmt.realized) : null;
                })(),
                dividends_pln: (() => {
                    const stmt = getStatementPlBreakdown();
                    return stmt ? r2(stmt.dividends) : null;
                })(),
                expected_return: snapRateVal,
                expected_return_timeframe: expected_return_timeframe,
                stocks: stocks
            };
            reconcileSnapshotTaxFields(newSnap);
            snaps.push(newSnap);
            snaps.sort((a, b) => new Date(a.date) - new Date(b.date));
            _setAllRawSnapshots(snaps);
            SS('snapshots', snaps);
            if (isSnapHistoryVisible()) {
                renderSnapshots();
            } else {
                drawSparkline();
                window._snapHistoryNeedsRefresh = true;
                window._analyticsNeedsRefresh = true;
            }
            const el = document.getElementById('snapStatus');
            try {
                await persistAppStatePatch({
                    snapshot_upsert: newSnap,
                    snapshot_replace_day: replaceToday ? todayStr() : undefined
                });
                if (el && !quiet) {
                    const xtbNote = xtbValuation.usesBrokerEquity ? ` (XTB: ${Math.round(xtb).toLocaleString('pl-PL')} zł)` : '';
                    el.textContent = auto
                        ? 'Auto-snapshot (ostatni dzień roboczy miesiąca)'
                        : (replaceToday ? `Zaktualizowano dzisiejszy snapshot${xtbNote}` : `Zapisano snapshot do pliku${xtbNote}`);
                    el.style.color = 'var(--green)';
                }
                // Automatyczny zrzut backupu majątku do net_worth_backup/
                try {
                    if (typeof exportSnapshotsToFile === 'function') {
                        exportSnapshotsToFile();
                    }
                } catch (backupErr) {
                    console.warn('Auto backup dump after snapshot:', backupErr);
                }
            } catch (e) {
                console.warn('Snapshot persist error:', e);
                if (el && !quiet) {
                    el.textContent = 'Zapisano tylko lokalnie - brak zapisu do pliku';
                    el.style.color = 'var(--yellow)';
                }
            }
            if (typeof updateCharts === 'function' && netWorthChart) {
                if (isMainTabVisible('tab-main-analytics')) {
                    updateCharts();
                } else {
                    window._analyticsNeedsRefresh = true;
                }
            }
            if (el && !quiet) {
                setTimeout(() => { el.textContent = ''; }, 3000);
            }
        }

        window.saveSnapshot = saveSnapshot;

        async function applyLatestSnapshotData(opts = {}) {
            const isStartup = !!opts.isStartup;
            const snaps = getIndexedSnapshots();
            if (!snaps || snaps.length === 0) {
                if (!isStartup) showToast("Brak zapisanych snapshotów w historii!", "warning");
                return false;
            }
            
            let latest = null;
            if (opts.snapshotIdx !== undefined && snaps[opts.snapshotIdx]) {
                latest = snaps[opts.snapshotIdx];
            } else if (opts.snapshot && typeof opts.snapshot === 'object') {
                latest = opts.snapshot;
            } else {
                const sortedSnaps = [...snaps].sort((a, b) => b.date.localeCompare(a.date));
                latest = sortedSnaps[0];
            }
            if (!latest) return false;

            const snapDt = latest.date ? new Date(latest.date) : null;
            const dateStr = snapDt ? (snapDt.toLocaleDateString('pl-PL') + ' ' + snapDt.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })) : 'ostatniego';

            if (!isStartup && !opts.skipConfirm) {
                if (!confirm(`Wczytać dane wejściowe (gotówkę, pożyczkę, kursy FX, wolne środki) ze snapshotu (${dateStr})?`)) {
                    return false;
                }
            }
            
            let pricesUpdated = 0;
            if (latest.stocks && Array.isArray(latest.stocks)) {
                latest.stocks.forEach(st => {
                    if (st.ticker && typeof st.price === 'number' && st.price > 0) {
                        livePrices[st.ticker] = st.price;
                        pricesUpdated++;
                    }
                });
            }
            
            // Save updated prices to cache so they persist
            SS('livePrices', livePrices);
            
            // Update FX rates in DOM inputs
            const usdInput = document.getElementById('in-usdpln');
            const eurInput = document.getElementById('in-eurpln');
            const usdNetInput = document.getElementById('in-usdpln-net');
            const eurNetInput = document.getElementById('in-eurpln-net');
            
            if (latest.usdpln) {
                if (usdInput) usdInput.value = latest.usdpln;
                if (usdNetInput) usdNetInput.value = latest.usdpln_net || latest.usdpln;
            }
            if (latest.eurpln) {
                if (eurInput) eurInput.value = latest.eurpln;
                if (eurNetInput) eurNetInput.value = latest.eurpln_net || latest.eurpln;
            }
            
            // Update cash, loan, and investment inputs in DOM
            const cashInput = document.getElementById('in-cash');
            const cashUsdInput = document.getElementById('in-cash-usd');
            const cashEurInput = document.getElementById('in-cash-eur');
            const loanInput = document.getElementById('in-loan');
            const investInput = document.getElementById('in-investment');
            
            if (latest.cash !== undefined && cashInput) cashInput.value = latest.cash;
            if (latest.cash_usd !== undefined && cashUsdInput) cashUsdInput.value = latest.cash_usd;
            if (latest.cash_eur !== undefined && cashEurInput) cashEurInput.value = latest.cash_eur;
            if (latest.loan !== undefined && loanInput) loanInput.value = latest.loan;
            if (latest.investment !== undefined && investInput) investInput.value = latest.investment;
            if (latest.free_usd !== undefined && document.getElementById('in-free-usd')) document.getElementById('in-free-usd').value = latest.free_usd;
            if (latest.free_eur !== undefined && document.getElementById('in-free-eur')) document.getElementById('in-free-eur').value = latest.free_eur;
            if (latest.free_pln !== undefined && document.getElementById('in-free-pln')) document.getElementById('in-free-pln').value = latest.free_pln;
            if (latest.free_ike !== undefined && document.getElementById('in-free-ike')) document.getElementById('in-free-ike').value = latest.free_ike;
            if (latest.free_tr !== undefined && document.getElementById('in-free-tr')) document.getElementById('in-free-tr').value = latest.free_tr;
            if (latest.xtb_card !== undefined && document.getElementById('in-xtb-card')) document.getElementById('in-xtb-card').value = latest.xtb_card;
            if (latest.expected_return !== undefined && latest.expected_return !== null && latest.expected_return !== '') {
                const stockRInput = document.getElementById('hero-loan-sim-stock-r');
                if (stockRInput) stockRInput.value = parseFloat(latest.expected_return).toFixed(2);
            }
            
            // Recalculate uncalibrated holdings valuation based on the new prices & inputs
            recalcFromHoldings({ forceRender: true, skipCalc: true });
            
            // Keep model valuation pure without artificial calibration offsets
            xtbCalibOffset = 0;
            trCalibOffset = 0;
            xtbBrokerEquityPLN = null;
            xtbBrokerEquitySource = '';
            xtbBrokerEquityAt = '';
            localStorage.setItem('xtb_calib_offset', '0');
            localStorage.setItem('tr_calib_offset', '0');
            localStorage.removeItem('xtb_broker_equity_pln');
            localStorage.removeItem('xtb_broker_equity_source');
            localStorage.removeItem('xtb_broker_equity_at');
            
            // Persist the inputs change to localStorage
            const currentInputs = LS('inputs', {});
            if (latest.usdpln) {
                currentInputs.usdpln = latest.usdpln;
                currentInputs.usdpln_net = latest.usdpln_net || latest.usdpln;
            }
            if (latest.eurpln) {
                currentInputs.eurpln = latest.eurpln;
                currentInputs.eurpln_net = latest.eurpln_net || latest.eurpln;
            }
            if (latest.cash !== undefined) currentInputs.cash = latest.cash;
            if (latest.cash_usd !== undefined) currentInputs.cash_usd = latest.cash_usd;
            if (latest.cash_eur !== undefined) currentInputs.cash_eur = latest.cash_eur;
            if (latest.loan !== undefined) currentInputs.loan = latest.loan;
            if (latest.investment !== undefined) currentInputs.investment = latest.investment;
            if (latest.free_usd !== undefined) currentInputs.free_usd = latest.free_usd;
            if (latest.free_eur !== undefined) currentInputs.free_eur = latest.free_eur;
            if (latest.free_pln !== undefined) currentInputs.free_pln = latest.free_pln;
            if (latest.free_ike !== undefined) currentInputs.free_ike = latest.free_ike;
            if (latest.free_tr !== undefined) currentInputs.free_tr = latest.free_tr;
            if (latest.xtb_card !== undefined) currentInputs.xtb_card = latest.xtb_card;
            
            currentInputs.xtbCalibOffset = xtbCalibOffset;
            currentInputs.trCalibOffset = trCalibOffset;
            
            SS('inputs', currentInputs);
            const restoredProfile = cashProfileFromInputs(sanitizeInputs(currentInputs), true);
            SS('cashProfile', restoredProfile);
            
            if (!isStartup) {
                try {
                    await persistAppStatePatch({
                        inputs: sanitizeInputs(currentInputs),
                        cashProfile: restoredProfile,
                    });
                } catch (e) {
                    console.warn('Persist error while loading snapshot prices:', e);
                }
            }
            
            // Recalculate dashboard overview with the new calibration offsets
            calcImmediate({ heavy: false });
            
            if (typeof updateCharts === 'function' && netWorthChart) {
                if (isMainTabVisible('tab-main-analytics')) {
                    updateCharts();
                } else {
                    window._analyticsNeedsRefresh = true;
                }
            }
            
            if (!isStartup) {
                showToast(`Wczytano gotówkę, wolne środki, kursy FX (${dateStr}) i ${pricesUpdated} cen akcji ze snapshotu!`, "success");
            }
            return true;
        }

        async function loadPricesFromLatestSnapshot(btn) {
            await applyLatestSnapshotData({ isStartup: false });
        }

        async function loadInputsFromLatestSnapshot(btn) {
            const oldHtml = btn?.innerHTML;
            if (btn) {
                btn.disabled = true;
                btn.innerHTML = '<i class="ph ph-spinner ph-spin"></i><br>Wczytywanie...';
            }
            try {
                const res = await applyLatestSnapshotData({ isStartup: false, skipConfirm: false });
                if (btn) {
                    if (res) {
                        btn.innerHTML = '<i class="ph ph-check"></i><br>Wczytano!';
                        btn.style.background = 'var(--green)';
                        btn.style.color = '#fff';
                    } else {
                        btn.innerHTML = oldHtml;
                    }
                }
            } catch (err) {
                console.error('Błąd wczytywania snapshotu:', err);
                if (btn) {
                    btn.innerHTML = '<i class="ph ph-x"></i><br>Błąd!';
                    btn.style.background = 'var(--red)';
                    btn.style.color = '#fff';
                }
            } finally {
                setTimeout(() => {
                    if (!btn) return;
                    btn.innerHTML = oldHtml;
                    btn.style.background = '';
                    btn.style.color = '';
                    btn.disabled = false;
                }, 1500);
            }
        }

        async function loadInputsFromSnapshotIdx(i) {
            return await applyLatestSnapshotData({ isStartup: false, skipConfirm: false, snapshotIdx: i });
        }

        window.applyLatestSnapshotData = applyLatestSnapshotData;
        window.loadPricesFromLatestSnapshot = loadPricesFromLatestSnapshot;
        window.loadInputsFromLatestSnapshot = loadInputsFromLatestSnapshot;
        window.loadInputsFromSnapshotIdx = loadInputsFromSnapshotIdx;

        function deleteSnapshot(i) {
            if (!confirm('Czy na pewno chcesz usunąć ten snapshot?')) return;
            const snaps = getCachedSnapshots().slice();
            if (i < 0 || i >= snaps.length) return;
            const removedDate = snaps[i]?.date;
            snaps.splice(i, 1);
            _setAllRawSnapshots(snaps);
            SS('snapshots', snaps);
            persistAppStatePatchQuietly({ snapshot_delete: removedDate }, 'Snapshots');
            if (isSnapHistoryVisible()) {
                renderSnapshots();
            } else {
                drawSparkline();
                window._snapHistoryNeedsRefresh = true;
            }
            if (isMainTabVisible('tab-main-analytics')) {
                if (typeof updateCharts === 'function' && netWorthChart) updateCharts();
            } else {
                window._analyticsNeedsRefresh = true;
            }
            showToast('Snapshot został usunięty.', 'info');
        }

        function toDateTimeLocalValue(isoString) {
            if (!isoString) return '';
            const d = new Date(isoString);
            if (isNaN(d.getTime())) return '';
            try {
                const p = getWarsawDateParts(d);
                return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
            } catch (e) {
                const pad = n => String(n).padStart(2, '0');
                const yyyy = d.getFullYear();
                const mm = pad(d.getMonth() + 1);
                const dd = pad(d.getDate());
                const hh = pad(d.getHours());
                const min = pad(d.getMinutes());
                const ss = pad(d.getSeconds());
                return `${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}`;
            }
        }

        window._snapModalStocks = [];

        function populateSnapModalStocks(stocksList) {
            const d = (typeof getInputs === 'function') ? getInputs() : {};
            const usdpln = parseFloat(document.getElementById('snapModalUsdPln')?.value) || d.usdpln || 1;
            const eurpln = parseFloat(document.getElementById('snapModalEurPln')?.value) || d.eurpln || 1;

            let stocks = [];
            if (Array.isArray(stocksList) && stocksList.length > 0) {
                stocks = JSON.parse(JSON.stringify(stocksList));
            } else if (Array.isArray(holdingsDb) && holdingsDb.length > 0) {
                stocks = holdingsDb.filter(h => h.ticker).map(h => {
                    const curPx = (typeof livePrices !== 'undefined' && (livePrices[h.ticker] || livePrices[canonicalizeTicker(h.ticker)])) || h.avg_price || 0;
                    const fxRate = h.currency === 'EUR' ? eurpln : (h.currency === 'PLN' ? 1 : usdpln);
                    const plnVal = (h.shares || 0) * curPx * fxRate;
                    return {
                        ticker: h.ticker,
                        subaccount: h.subaccount || h.currency || 'USD',
                        currency: h.currency || 'USD',
                        shares: h.shares || 0,
                        entry_price: h.avg_price || 0,
                        price: curPx,
                        pln_value: Math.round(plnVal * 100) / 100,
                        tech: !!h.tech
                    };
                });
            }

            window._snapModalStocks = stocks;
            renderSnapModalStocksTable();
        }

        function renderSnapModalStocksTable() {
            const tbody = document.getElementById('snapModalStocksTableBody');
            const countBadge = document.getElementById('snapModalStocksCountBadge');
            const sumEl = document.getElementById('snapModalStocksSumPln');
            if (!tbody) return;

            const stocks = window._snapModalStocks || [];
            if (countBadge) countBadge.textContent = `${stocks.length} pozycji`;

            if (stocks.length === 0) {
                tbody.innerHTML = '<tr><td colspan="5" style="padding:12px; text-align:center; color:var(--muted);">Brak pozycji w snapshocie</td></tr>';
                if (sumEl) sumEl.textContent = '0.00 PLN';
                return;
            }

            let totalPln = 0;
            let html = '';
            stocks.forEach((st, idx) => {
                const curSym = st.currency === 'EUR' ? '€' : (st.currency === 'PLN' ? 'zł' : '$');
                const px = Number(st.price) || 0;
                const plnVal = Number(st.pln_value) || 0;
                totalPln += plnVal;

                html += `
                    <tr style="border-bottom:1px solid rgba(255,255,255,0.04);">
                        <td style="padding:6px 8px; font-weight:600; color:var(--text);">${esc(st.ticker)}</td>
                        <td style="padding:6px 8px; font-size:0.7rem; color:var(--muted);">${esc(st.subaccount || st.currency || 'USD')}</td>
                        <td style="padding:6px 8px; text-align:right; font-family:monospace; color:var(--text);">${Number(st.shares).toFixed(4).replace(/0+$/, '').replace(/\\.$/, '')}</td>
                        <td style="padding:4px 8px; text-align:right;">
                            <div style="display:inline-flex; align-items:center; gap:3px; justify-content:flex-end;">
                                <span style="font-size:0.65rem; color:var(--muted);">${curSym}</span>
                                <input type="number" step="0.01" value="${px.toFixed(2)}" 
                                       data-idx="${idx}"
                                       oninput="onSnapModalStockPriceChange(${idx}, this.value)"
                                       style="width:90px; padding:3px 6px; font-size:0.78rem; font-family:monospace; text-align:right; background:rgba(0,0,0,0.35); border:1px solid var(--border); color:var(--text); border-radius:4px;">
                            </div>
                        </td>
                        <td style="padding:6px 8px; text-align:right; font-weight:600; font-family:monospace; color:var(--cyan);" id="snapModalStockPln_${idx}">
                            ${fmt(plnVal)} PLN
                        </td>
                    </tr>
                `;
            });

            tbody.innerHTML = html;
            if (sumEl) sumEl.textContent = `${fmt(totalPln)} PLN`;
        }

        function onSnapModalStockPriceChange(idx, newPriceVal) {
            const stocks = window._snapModalStocks;
            if (!stocks || !stocks[idx]) return;

            const usdpln = parseFloat(document.getElementById('snapModalUsdPln')?.value) || 1;
            const eurpln = parseFloat(document.getElementById('snapModalEurPln')?.value) || 1;

            const newPx = parseFloat(newPriceVal) || 0;
            stocks[idx].price = newPx;

            const st = stocks[idx];
            const fxRate = st.currency === 'EUR' ? eurpln : (st.currency === 'PLN' ? 1 : usdpln);
            const plnVal = (st.shares || 0) * newPx * fxRate;
            st.pln_value = Math.round(plnVal * 100) / 100;

            const rowPlnEl = document.getElementById(`snapModalStockPln_${idx}`);
            if (rowPlnEl) rowPlnEl.textContent = `${fmt(st.pln_value)} PLN`;

            const totalPln = stocks.reduce((sum, s) => sum + (s.pln_value || 0), 0);
            const sumEl = document.getElementById('snapModalStocksSumPln');
            if (sumEl) sumEl.textContent = `${fmt(totalPln)} PLN`;
        }

        function syncSnapModalBrokerFromStocks() {
            const stocks = window._snapModalStocks;
            if (!stocks || stocks.length === 0) return;

            const usdpln = parseFloat(document.getElementById('snapModalUsdPln')?.value) || 1;
            const eurpln = parseFloat(document.getElementById('snapModalEurPln')?.value) || 1;
            const free_pln = parseFloat(document.getElementById('snapModalFreePln')?.value) || 0;
            const free_usd = parseFloat(document.getElementById('snapModalFreeUsd')?.value) || 0;
            const free_eur = parseFloat(document.getElementById('snapModalFreeEur')?.value) || 0;
            const free_ike = parseFloat(document.getElementById('snapModalFreeIke')?.value) || 0;

            // XTB accounts: USD, EUR, PLN, IKE
            const xtbStocks = stocks.filter(s => (s.subaccount || '').toUpperCase() !== 'TRADE REPUBLIC');
            const trStocks = stocks.filter(s => (s.subaccount || '').toUpperCase() === 'TRADE REPUBLIC');

            const xtbStocksPln = xtbStocks.reduce((sum, s) => sum + (s.pln_value || 0), 0);
            const trStocksPln = trStocks.reduce((sum, s) => sum + (s.pln_value || 0), 0);

            const xtbFreePln = free_pln + (free_usd * usdpln) + (free_eur * eurpln) + free_ike;
            const newXtbTotal = Math.round((xtbStocksPln + xtbFreePln) * 100) / 100;
            const newTrTotal = Math.round(trStocksPln * 100) / 100;

            const xtbInput = document.getElementById('snapModalXtb');
            if (xtbInput) xtbInput.value = newXtbTotal.toFixed(2);

            const trInput = document.getElementById('snapModalTr');
            if (trInput) trInput.value = newTrTotal.toFixed(2);

            recalcSnapModal(true);
            showToast('Przeliczono salda XTB i TR na podstawie dostosowanych cen akcji!', 'success');
        }

        function openAddSnapshotModal() {
            const modal = document.getElementById('snapshotEditModal');
            if (!modal) return;
            const d = (typeof getInputs === 'function') ? getInputs() : {};
            const liveLoan = (typeof getLoanValueAtDate === 'function') ? getLoanValueAtDate(todayStr()) : 0;
            const xtbVal = (typeof getXtbValuation === 'function') ? getXtbValuation(d) : { total: 0 };
            const trVal = (d.tr || 0) + (typeof trCalibOffset !== 'undefined' ? trCalibOffset : 0);
            const netBrokerInvested = (typeof getNetBrokerInvestedPln === 'function') ? getNetBrokerInvestedPln(d) : (d.investment || 45416.43);
            const snapRate = (typeof getStockExpectedReturnInput === 'function') ? getStockExpectedReturnInput() : 11.5;

            document.getElementById('snapModalEditIdx').value = '-1';
            document.getElementById('snapModalOrigDate').value = '';
            document.getElementById('snapModalTitle').innerHTML = '<i class="ph ph-plus-circle text-cyan" style="font-size:1.3rem;"></i> <span>Nowy snapshot majątku (z własną datą)</span>';
            document.getElementById('snapModalSubtitle').textContent = 'Zapisz stan majątku dla wybranej daty (np. z przeszłości) z automatyczną weryfikacją sumy';

            // Set date to current time
            const now = new Date();
            document.getElementById('snapModalDate').value = toDateTimeLocalValue(now.toISOString());

            // Prefill with current live values as convenient starting points
            document.getElementById('snapModalLoan').value = (Math.round(liveLoan * 100) / 100).toFixed(2);
            document.getElementById('snapModalCash').value = (d.cash || 0).toFixed(2);
            document.getElementById('snapModalCashUsd').value = (d.cash_usd || 0).toFixed(2);
            document.getElementById('snapModalCashEur').value = (d.cash_eur || 0).toFixed(2);
            document.getElementById('snapModalUsdPln').value = (d.usdpln || 3.7123).toFixed(4);
            document.getElementById('snapModalEurPln').value = (d.eurpln || 4.3106).toFixed(4);

            document.getElementById('snapModalXtb').value = (Math.round((xtbVal.total || 0) * 100) / 100).toFixed(2);
            document.getElementById('snapModalTr').value = (Math.round(trVal * 100) / 100).toFixed(2);

            document.getElementById('snapModalFreePln').value = (d.free_pln || 0).toFixed(2);
            document.getElementById('snapModalFreeUsd').value = (d.free_usd || 0).toFixed(2);
            document.getElementById('snapModalFreeEur').value = (d.free_eur || 0).toFixed(2);
            document.getElementById('snapModalFreeIke').value = (d.free_ike || 0).toFixed(2);

            document.getElementById('snapModalInvestment').value = (netBrokerInvested || 45416.43).toFixed(2);
            document.getElementById('snapModalExpectedReturn').value = (snapRate || 11.5).toFixed(2);

            const deleteBtn = document.getElementById('snapModalDeleteBtn');
            if (deleteBtn) deleteBtn.style.display = 'none';

            populateSnapModalStocks(null);
            recalcSnapModal(true);
            onSnapModalDateChange();
            modal.style.display = 'block';
        }

        async function openSnapshotEditModal(origIdx) {
            const modal = document.getElementById('snapshotEditModal');
            if (!modal) return;
            let snaps = getCachedSnapshots();
            if (origIdx < 0 || origIdx >= snaps.length) {
                showToast('Nie znaleziono wybranego snapshotu', 'error');
                return;
            }
            let s = snaps[origIdx];
            if (!window._fullSnapshotsLoaded && window.location.protocol.startsWith('http') && s && s.date) {
                const targetDate = s.date;
                await ensureFullSnapshots();
                snaps = getCachedSnapshots();
                const resolvedIdx = snaps.findIndex(x => x && x.date === targetDate);
                if (resolvedIdx >= 0) {
                    origIdx = resolvedIdx;
                    s = snaps[origIdx];
                }
            }
            const d = (typeof getInputs === 'function') ? getInputs() : {};

            document.getElementById('snapModalEditIdx').value = String(origIdx);
            document.getElementById('snapModalOrigDate').value = s.date || '';
            document.getElementById('snapModalTitle').innerHTML = '<i class="ph ph-pencil-simple text-cyan" style="font-size:1.3rem;"></i> <span>Edycja snapshotu majątku</span>';
            const dt = new Date(s.date);
            document.getElementById('snapModalSubtitle').textContent = `Modyfikujesz zapis z dnia ${dt.toLocaleDateString('pl-PL')} ${dt.toLocaleTimeString('pl-PL', {hour:'2-digit', minute:'2-digit'})}`;

            document.getElementById('snapModalDate').value = toDateTimeLocalValue(s.date);
            document.getElementById('snapModalLoan').value = (s.loan || 0).toFixed(2);
            document.getElementById('snapModalCash').value = (s.cash || 0).toFixed(2);
            document.getElementById('snapModalCashUsd').value = (s.cash_usd || 0).toFixed(2);
            document.getElementById('snapModalCashEur').value = (s.cash_eur || 0).toFixed(2);
            document.getElementById('snapModalUsdPln').value = (s.usdpln || d.usdpln || 3.7123).toFixed(4);
            document.getElementById('snapModalEurPln').value = (s.eurpln || d.eurpln || 4.3106).toFixed(4);

            document.getElementById('snapModalXtb').value = (s.xtb || 0).toFixed(2);
            document.getElementById('snapModalTr').value = (s.tr || 0).toFixed(2);

            document.getElementById('snapModalFreePln').value = (s.free_pln || 0).toFixed(2);
            document.getElementById('snapModalFreeUsd').value = (s.free_usd || 0).toFixed(2);
            document.getElementById('snapModalFreeEur').value = (s.free_eur || 0).toFixed(2);
            document.getElementById('snapModalFreeIke').value = (s.free_ike || 0).toFixed(2);

            document.getElementById('snapModalInvestment').value = (s.investment || 45416.43).toFixed(2);
            document.getElementById('snapModalExpectedReturn').value = (s.expected_return !== null && s.expected_return !== undefined ? parseFloat(s.expected_return).toFixed(2) : '');

            document.getElementById('snapModalTotal').value = (s.total || 0).toFixed(2);

            const deleteBtn = document.getElementById('snapModalDeleteBtn');
            if (deleteBtn) deleteBtn.style.display = 'inline-flex';

            populateSnapModalStocks(s.stocks);
            recalcSnapModal(false);
            onSnapModalDateChange();
            modal.style.display = 'block';
        }

        function closeSnapshotModal() {
            const modal = document.getElementById('snapshotEditModal');
            if (modal) modal.style.display = 'none';
        }

        function setSnapModalDateNow() {
            document.getElementById('snapModalDate').value = toDateTimeLocalValue(new Date().toISOString());
            onSnapModalDateChange();
        }

        function calcSnapModalLoanFromDate() {
            const dateVal = document.getElementById('snapModalDate').value;
            if (!dateVal) return;
            try {
                const iso = new Date(dateVal).toISOString();
                if (typeof getLoanValueAtDate === 'function') {
                    const loanVal = getLoanValueAtDate(iso);
                    document.getElementById('snapModalLoan').value = (Math.round(loanVal * 100) / 100).toFixed(2);
                    recalcSnapModal();
                    showToast(`Wyliczono pożyczkę na datę ${dateVal.slice(0, 10)}: ${fmt(loanVal)} PLN`, 'info');
                }
            } catch(e) {
                console.warn('Error calculating loan from date:', e);
            }
        }

        function onSnapModalDateChange() {
            const dateVal = document.getElementById('snapModalDate').value;
            const helper = document.getElementById('snapModalLoanHelper');
            if (dateVal && helper && typeof getLoanValueAtDate === 'function') {
                try {
                    const iso = new Date(dateVal).toISOString();
                    const modelLoan = getLoanValueAtDate(iso);
                    helper.textContent = `Model 7%: ${fmt(modelLoan)} PLN`;
                } catch(e) {
                    helper.textContent = '';
                }
            }
        }

        function recalcSnapModal(autoUpdateTotal = false) {
            const cash = parseFloat(document.getElementById('snapModalCash')?.value) || 0;
            const cashUsd = parseFloat(document.getElementById('snapModalCashUsd')?.value) || 0;
            const cashEur = parseFloat(document.getElementById('snapModalCashEur')?.value) || 0;
            const usdpln = parseFloat(document.getElementById('snapModalUsdPln')?.value) || 1;
            const eurpln = parseFloat(document.getElementById('snapModalEurPln')?.value) || 1;

            const cashTotal = cash + (cashUsd * usdpln) + (cashEur * eurpln);
            const cashSubtotalEl = document.getElementById('snapModalCashSubtotal');
            if (cashSubtotalEl) {
                cashSubtotalEl.textContent = `${fmt(cashTotal)} PLN`;
            }

            const loan = parseFloat(document.getElementById('snapModalLoan')?.value) || 0;
            const xtb = parseFloat(document.getElementById('snapModalXtb')?.value) || 0;
            const tr = parseFloat(document.getElementById('snapModalTr')?.value) || 0;

            const calculatedTotal = cashTotal + loan + xtb + tr;

            const calcTotalEl = document.getElementById('snapModalCalculatedTotal');
            if (calcTotalEl) calcTotalEl.textContent = `${fmt(calculatedTotal)} PLN`;

            const calcCashEl = document.getElementById('snapModalCalcCash');
            if (calcCashEl) calcCashEl.textContent = fmt(cashTotal);

            const calcLoanEl = document.getElementById('snapModalCalcLoan');
            if (calcLoanEl) calcLoanEl.textContent = fmt(loan);

            const calcXtbEl = document.getElementById('snapModalCalcXtb');
            if (calcXtbEl) calcXtbEl.textContent = fmt(xtb);

            const calcTrEl = document.getElementById('snapModalCalcTr');
            if (calcTrEl) calcTrEl.textContent = fmt(tr);

            if (autoUpdateTotal) {
                const totalInput = document.getElementById('snapModalTotal');
                if (totalInput) totalInput.value = (Math.round(calculatedTotal * 100) / 100).toFixed(2);
            }

            checkSnapModalDiscrepancy();
        }

        function syncSnapModalTotalWithCalculated() {
            recalcSnapModal(true);
            showToast('Zsynchronizowano Net Worth z sumą składowych', 'info');
        }

        function checkSnapModalDiscrepancy() {
            const cash = parseFloat(document.getElementById('snapModalCash')?.value) || 0;
            const cashUsd = parseFloat(document.getElementById('snapModalCashUsd')?.value) || 0;
            const cashEur = parseFloat(document.getElementById('snapModalCashEur')?.value) || 0;
            const usdpln = parseFloat(document.getElementById('snapModalUsdPln')?.value) || 1;
            const eurpln = parseFloat(document.getElementById('snapModalEurPln')?.value) || 1;
            const loan = parseFloat(document.getElementById('snapModalLoan')?.value) || 0;
            const xtb = parseFloat(document.getElementById('snapModalXtb')?.value) || 0;
            const tr = parseFloat(document.getElementById('snapModalTr')?.value) || 0;
            const cashTotal = cash + (cashUsd * usdpln) + (cashEur * eurpln);
            const calculatedTotal = cashTotal + loan + xtb + tr;

            const totalEntered = parseFloat(document.getElementById('snapModalTotal')?.value) || 0;
            const diff = totalEntered - calculatedTotal;
            const notice = document.getElementById('snapModalDiscrepancyNotice');
            if (!notice) return;

            if (Math.abs(diff) < 0.01) {
                notice.style.display = 'block';
                notice.style.color = 'var(--green)';
                notice.innerHTML = '<i class="ph ph-check-circle"></i> Net Worth jest w 100% zgodny z sumą składowych (Gotówka + Pożyczka + XTB + TR).';
            } else {
                notice.style.display = 'block';
                notice.style.color = 'var(--yellow)';
                notice.innerHTML = `<i class="ph ph-warning"></i> Uwaga: Wpisany Net Worth różni się o <b>${diff > 0 ? '+' : ''}${fmt(diff)} PLN</b> od sumy składowych (${fmt(calculatedTotal)} PLN).`;
            }
        }

        function saveSnapshotModal() {
            const editIdx = parseInt(document.getElementById('snapModalEditIdx').value, 10);
            const origDate = document.getElementById('snapModalOrigDate').value;
            const dateInput = document.getElementById('snapModalDate').value;

            if (!dateInput) {
                showToast('Wybierz poprawną datę i godzinę snapshotu', 'error');
                return;
            }

            const targetDate = getWarsawIso(new Date(dateInput));
            const loan = parseFloat(document.getElementById('snapModalLoan').value) || 0;
            const cash = parseFloat(document.getElementById('snapModalCash').value) || 0;
            const cash_usd = parseFloat(document.getElementById('snapModalCashUsd').value) || 0;
            const cash_eur = parseFloat(document.getElementById('snapModalCashEur').value) || 0;
            const usdpln = parseFloat(document.getElementById('snapModalUsdPln').value) || 1;
            const eurpln = parseFloat(document.getElementById('snapModalEurPln').value) || 1;
            const xtb = parseFloat(document.getElementById('snapModalXtb').value) || 0;
            const tr = parseFloat(document.getElementById('snapModalTr').value) || 0;
            const free_pln = parseFloat(document.getElementById('snapModalFreePln').value) || 0;
            const free_usd = parseFloat(document.getElementById('snapModalFreeUsd').value) || 0;
            const free_eur = parseFloat(document.getElementById('snapModalFreeEur').value) || 0;
            const free_ike = parseFloat(document.getElementById('snapModalFreeIke').value) || 0;
            const investment = parseFloat(document.getElementById('snapModalInvestment').value) || 0;
            const total = parseFloat(document.getElementById('snapModalTotal').value) || 0;
            const expRetStr = document.getElementById('snapModalExpectedReturn').value;
            const expected_return = expRetStr !== '' ? (parseFloat(expRetStr) || null) : null;

            const r2 = n => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
            const snaps = sanitizeSnapshots(window._allRawSnapshots && window._allRawSnapshots.length ? window._allRawSnapshots : LS('snapshots', []));

            let targetSnap = null;
            let dateChanged = false;

            if (editIdx >= 0 && editIdx < snaps.length) {
                targetSnap = snaps[editIdx];
                if (origDate && origDate !== targetDate) {
                    dateChanged = true;
                }
            } else {
                targetSnap = {};
            }

            targetSnap.date = targetDate;
            targetSnap.total = r2(total);
            targetSnap.loan = r2(loan);
            targetSnap.cash = r2(cash);
            targetSnap.cash_usd = r2(cash_usd);
            targetSnap.cash_eur = r2(cash_eur);
            targetSnap.usdpln = usdpln;
            targetSnap.eurpln = eurpln;
            targetSnap.xtb = r2(xtb);
            targetSnap.xtb_gross = r2(xtb);
            targetSnap.tr = r2(tr);
            targetSnap.free_pln = r2(free_pln);
            targetSnap.free_usd = r2(free_usd);
            targetSnap.free_eur = r2(free_eur);
            targetSnap.free_ike = r2(free_ike);
            targetSnap.investment = r2(investment);
            targetSnap.expected_return = expected_return !== null ? r2(expected_return) : null;
            if (window._snapModalStocks && window._snapModalStocks.length > 0) {
                targetSnap.stocks = JSON.parse(JSON.stringify(window._snapModalStocks));
                const stocksSum = targetSnap.stocks.reduce((sum, s) => sum + (s.pln_value || 0), 0);
                targetSnap.portfolio_pln = r2(stocksSum);
                const costBasis = targetSnap.stocks.reduce((sum, s) => {
                    const fx = s.currency === 'EUR' ? eurpln : (s.currency === 'PLN' ? 1 : usdpln);
                    return sum + ((s.shares || 0) * (s.entry_price || s.price || 0) * fx);
                }, 0);
                targetSnap.cost_basis_pln = r2(costBasis);
                targetSnap.profit_pln = r2(stocksSum - costBasis);
            }

            reconcileSnapshotTaxFields(targetSnap);

            if (editIdx >= 0 && editIdx < snaps.length) {
                snaps[editIdx] = targetSnap;
            } else {
                snaps.push(targetSnap);
            }

            snaps.sort((a, b) => new Date(a.date) - new Date(b.date));
            SS('snapshots', snaps);
            window._allRawSnapshots = snaps;

            const patch = { snapshot_upsert: targetSnap };
            if (dateChanged && origDate) {
                patch.snapshot_delete = origDate;
            }
            const latestSnap = snaps[snaps.length - 1];
            if (latestSnap && latestSnap.date === targetSnap.date) {
                const syncedCash = syncInputsCashFromSnapshot(targetSnap, 'snapshot');
                if (syncedCash) {
                    patch.inputs = syncedCash.inputs;
                    patch.cashProfile = syncedCash.cashProfile;
                }
            }
            persistAppStatePatchQuietly(patch, 'Snapshots');

            // Growth forecast source follows an edited snapshot (date change) and recomputes from the new values.
            if (dateChanged && origDate && getProjectionSourceChoice() === origDate) localStorage.setItem(PROJECTION_SOURCE_KEY, targetDate);
            if (getProjectionSourceChoice() !== 'live') {
                window._heroSimCacheKey = null; window._heroSimCache = null;
                window._stockProjCacheKey = null; window._stockProjCache = null; window._growthTopCacheKey = null;
                if (typeof _calc === 'function') setTimeout(() => _calc({ heavy: true }), 0);
            }

            closeSnapshotModal();
            renderSnapshots();
            if (typeof updateCharts === 'function' && netWorthChart) updateCharts();
            showToast('Snapshot został pomyślnie zapisany!', 'success');
        }

        function deleteSnapshotFromModal() {
            const editIdx = parseInt(document.getElementById('snapModalEditIdx').value, 10);
            if (editIdx < 0) return;
            if (!confirm('Czy na pewno chcesz trwale usunąć ten snapshot?')) return;

            const snaps = getCachedSnapshots().slice();
            if (editIdx >= 0 && editIdx < snaps.length) {
                const removedDate = snaps[editIdx]?.date;
                snaps.splice(editIdx, 1);
                _setAllRawSnapshots(snaps);
                SS('snapshots', snaps);
                persistAppStatePatchQuietly({ snapshot_delete: removedDate }, 'Snapshots');
                closeSnapshotModal();
                if (isSnapHistoryVisible()) {
                    renderSnapshots();
                } else {
                    drawSparkline();
                    window._snapHistoryNeedsRefresh = true;
                }
                if (isMainTabVisible('tab-main-analytics')) {
                    if (typeof updateCharts === 'function' && netWorthChart) updateCharts();
                } else {
                    window._analyticsNeedsRefresh = true;
                }
                showToast('Snapshot został usunięty.', 'info');
            }
        }

        function editSnapshot(i) {
            openSnapshotEditModal(i);
        }

        window.openAddSnapshotModal = openAddSnapshotModal;
        window.openSnapshotEditModal = openSnapshotEditModal;
        window.populateSnapModalStocks = populateSnapModalStocks;
        window.onSnapModalStockPriceChange = onSnapModalStockPriceChange;
        window.syncSnapModalBrokerFromStocks = syncSnapModalBrokerFromStocks;
        window.closeSnapshotModal = closeSnapshotModal;
        window.setSnapModalDateNow = setSnapModalDateNow;
        window.calcSnapModalLoanFromDate = calcSnapModalLoanFromDate;
        window.onSnapModalDateChange = onSnapModalDateChange;
        window.recalcSnapModal = recalcSnapModal;
        window.syncSnapModalTotalWithCalculated = syncSnapModalTotalWithCalculated;
        window.checkSnapModalDiscrepancy = checkSnapModalDiscrepancy;
        window.saveSnapshotModal = saveSnapshotModal;
        window.deleteSnapshotFromModal = deleteSnapshotFromModal;
        window.deleteSnapshot = deleteSnapshot;
        window.editSnapshot = editSnapshot;

        function openXtbAuditModal() {
            const modal = document.getElementById('xtbAuditModal');
            if (!modal) return;
            modal.style.display = 'block';
            renderXtbAudit();
        }

        function closeXtbAuditModal() {
            const modal = document.getElementById('xtbAuditModal');
            if (modal) modal.style.display = 'none';
        }

        function renderXtbAudit() {
            const d = getInputs();
            const fx = getValuationFx();
            const usdpln_bid = (Number.isFinite(d.usdpln_net) && d.usdpln_net > 0) ? d.usdpln_net : (d.usdpln || 1);
            
            let totalStocksPln = 0;
            let mbglPln = 0;
            
            (holdingsDb || []).forEach(h => {
                const sub = String(h.subaccount || '').toUpperCase();
                if (sub === 'TRADE REPUBLIC') return;
                const v = valueHoldingPln(h, fx);
                if (!v.ok) return;
                const val = (v.plnValueNetFx != null ? v.plnValueNetFx : v.plnValue);
                totalStocksPln += val;
                if (canonicalizeTicker(h.ticker) === 'MBGL') {
                    mbglPln += val;
                }
            });

            const free = getBrokerFreeCash();
            const freePlnTotal = (free.usd * usdpln_bid) + (free.eur * (d.eurpln_net || d.eurpln || 1)) + free.pln + free.ike;
            const totalModel = totalStocksPln + freePlnTotal;
            const totalExclMbgl = totalModel - mbglPln;

            const setTxt = (id, val) => {
                const el = document.getElementById(id);
                if (el) el.textContent = val;
            };

            setTxt('auditXtbTotal', `${fmt(totalModel)} PLN`);
            setTxt('auditXtbMbgl', `${fmt(mbglPln)} PLN`);
            setTxt('auditXtbExclMbgl', `${fmt(totalExclMbgl)} PLN`);
            setTxt('auditXtbStocks', `${fmt(totalStocksPln)} PLN (w tym MBGL)`);
            setTxt('auditXtbFreeCash', `${fmt(freePlnTotal)} PLN (USD: $${free.usd.toFixed(2)}, PLN: ${free.pln.toFixed(2)})`);

            window._auditCache = { totalModel, totalExclMbgl, mbglPln, totalStocksPln, freePlnTotal };

            const inputEl = document.getElementById('auditInputXtbApp');
            if (inputEl && !inputEl.value) {
                inputEl.value = Math.round(totalExclMbgl);
            }
            recalcXtbAuditDiff();
        }

        function recalcXtbAuditDiff() {
            const inputEl = document.getElementById('auditInputXtbApp');
            const resEl = document.getElementById('auditDiffResult');
            if (!inputEl || !resEl || !window._auditCache) return;

            const userVal = parseFloat(inputEl.value);
            if (isNaN(userVal) || userVal <= 0) {
                resEl.innerHTML = '<span style="color:var(--muted);">Wpisz aktualne saldo Total account value z aplikacji xStation.</span>';
                return;
            }

            const { totalModel, totalExclMbgl, mbglPln } = window._auditCache;
            const diffWithMbgl = totalModel - userVal;
            const diffExclMbgl = totalExclMbgl - userVal;
            const absPctExcl = Math.abs(diffExclMbgl / userVal * 100);

            let statusColor = 'var(--green)';
            let statusIcon = 'ph ph-check-circle';
            let comment = 'Prawie 100% zgodność (różnica ticków na żywo i spreadu)!';

            if (absPctExcl > 1.0) {
                statusColor = 'var(--yellow)';
                statusIcon = 'ph ph-warning-circle';
                comment = 'Odchylenie >1%. Sprawdź wolne środki (free cash) w danych wejściowych.';
            }

            resEl.innerHTML = `
                <div style="display:flex; justify-content:space-between; margin-bottom:4px; font-weight:700; color:${statusColor};">
                    <span><i class="${statusIcon}"></i> Odchyłka bez MBGL:</span>
                    <span>${diffExclMbgl >= 0 ? '+' : ''}${fmt(diffExclMbgl)} PLN (${diffExclMbgl >= 0 ? '+' : ''}${absPctExcl.toFixed(2)}%)</span>
                </div>
                <div style="font-size:0.72rem; color:var(--muted); line-height:1.35;">
                    ${comment}<br>
                    ↳ Z uwzględnieniem MBGL (+${fmt(mbglPln)} PLN): odchyłka wynosi ${diffWithMbgl >= 0 ? '+' : ''}${fmt(diffWithMbgl)} PLN.
                </div>
            `;
        }

        window.openXtbAuditModal = openXtbAuditModal;
        window.closeXtbAuditModal = closeXtbAuditModal;
        window.renderXtbAudit = renderXtbAudit;
        window.recalcXtbAuditDiff = recalcXtbAuditDiff;

        async function checkXtbLiveStatus(showToastMsg = false) {
            try {
                const res = await fetchJson('/api/xtb_live_status', {}, 4000);
                const dotHero = document.getElementById('xtbSyncBadgeDot');
                const indCard = document.getElementById('xtbLiveStatusIndicator');
                const auditDot = document.getElementById('auditSyncDot');
                const auditTime = document.getElementById('auditSyncTime');
                const auditDetail = document.getElementById('auditSyncDetail');

                // 2026-10-22/23: kurs USD/PLN z capture Tampermonkey ma pierwszenstwo
                // przed Yahoo. Capture wycenia konto PLN wlasnym kursem XTB.
                applyXtbCaptureFx(res);

                if (res && res.success && res.has_live) {
                    const age = res.age_seconds;
                    const eq = res.equity_pln ? `${fmt(res.equity_pln)} PLN` : '';
                    let color = '#10b981'; // green
                    let label = `${Math.round(age)}s temu`;
                    if (age > 120) {
                        color = '#f59e0b'; // yellow
                    }

                    if (Number.isFinite(res.equity_pln) && res.equity_pln > 500 && res.equity_pln < 5000000) {
                        xtbBrokerEquityPLN = res.equity_pln;
                        xtbBrokerEquitySource = res.source || 'XTB xStation Live Sync';
                        xtbBrokerEquityAt = res.timestamp || new Date().toISOString();
                        localStorage.setItem('xtb_broker_equity_pln', String(xtbBrokerEquityPLN));
                        localStorage.setItem('xtb_broker_equity_source', xtbBrokerEquitySource);
                        localStorage.setItem('xtb_broker_equity_at', xtbBrokerEquityAt);
                    }

                    if (dotHero) {
                        dotHero.style.background = color;
                        dotHero.style.boxShadow = `0 0 6px ${color}`;
                    }
                    if (indCard) {
                        indCard.innerHTML = `<i class="ph ph-circle-fill" style="color:${color}; font-size:0.6rem;"></i>`;
                        indCard.title = `xStation Live Sync: ${eq} (${label})`;
                    }
                    if (auditDot) auditDot.style.background = color;
                    if (auditTime) auditTime.textContent = `${label} (${res.source || 'xStation'})`;
                    if (auditDetail) {
                        const balances = res.balances || {};
                        const bStr = Object.entries(balances).map(([c, v]) => `${c}: ${v}`).join(' | ');
                        auditDetail.innerHTML = `
                            <strong>Aktywna sesja:</strong> ${eq} &bull; Pozycji: ${res.prices_count || 0}<br>
                            ${bStr ? `<span style="opacity:0.85;">Wolne: ${bStr}</span>` : ''}
                        `;
                    }

                    const inputEl = document.getElementById('auditInputXtbApp');
                    if (inputEl && res.equity_pln && (!inputEl.value || Math.abs(parseFloat(inputEl.value) - res.equity_pln) > 5)) {
                        inputEl.value = Math.round(res.equity_pln);
                        recalcXtbAuditDiff();
                    }

                    if (showToastMsg) {
                        showToast(`xStation zsynchronizowane: ${eq} (${label})`, 'success');
                    }
                    return true;
                } else {
                    if (dotHero) {
                        dotHero.style.background = '#94a3b8';
                        dotHero.style.boxShadow = 'none';
                    }
                    if (indCard) {
                        // 2026-10-22: capture jest zrodlem cen bez terminu, wiec zamiast
                        // "nieaktywny" pokazujemy wiek ostatniego pakietu z Tampermonkey.
                        const staleAge = Number(res && res.age_seconds);
                        if (Number.isFinite(staleAge) && staleAge >= 0) {
                            const hAge = staleAge / 3600;
                            const lblAge = hAge >= 24 ? `${Math.floor(hAge / 24)} d`
                                : hAge >= 1 ? `${Math.floor(hAge)} h`
                                : `${Math.round(staleAge / 60)} min`;
                            indCard.innerHTML = `<i class="ph ph-circle-fill" style="color:#f59e0b; font-size:0.6rem;"></i>`;
                            indCard.title = `xStation: dane sprzed ${lblAge} - wartosci z ostatniego capture Tampermonkey`;
                        } else {
                            indCard.innerHTML = `<i class="ph ph-circle text-muted" style="font-size:0.6rem;"></i>`;
                            indCard.title = 'xStation Live Sync: Nieaktywny (brak danych z Tampermonkey)';
                        }
                    }
                    if (auditDot) auditDot.style.background = '#94a3b8';
                    if (auditTime) auditTime.textContent = 'Brak aktywnego syncu';
                    if (auditDetail) {
                        auditDetail.textContent = 'Oczekiwanie na sygnał ze skryptu Tampermonkey na karcie xStation...';
                    }
                    if (showToastMsg) {
                        showToast('Brak aktywnego syncu z xStation. Upewnij się, że masz otwartą kartę XTB i zainstalowany skrypt.', 'info');
                    }
                    return false;
                }
            } catch (e) {
                return false;
            }
        }

        function openXtbSyncModal() {
            openXtbAuditModal();
            checkXtbLiveStatus(false);
        }

        function applyAuditInputAsXtbEquity() {
            const inputEl = document.getElementById('auditInputXtbApp');
            if (!inputEl) return;
            const val = parseFloat(inputEl.value);
            if (!isNaN(val) && val > 0) {
                xtbBrokerEquityPLN = val;
                xtbBrokerEquitySource = 'XTB xStation Verified';
                xtbBrokerEquityAt = new Date().toISOString();
                localStorage.setItem('xtb_broker_equity_pln', String(val));
                localStorage.setItem('xtb_broker_equity_source', xtbBrokerEquitySource);
                localStorage.setItem('xtb_broker_equity_at', xtbBrokerEquityAt);

                xtbCalibOffset = 0;
                localStorage.setItem('xtb_calib_offset', '0');
                persistLiveXtbState();

                const resetIcon = document.getElementById('xtb-reset-icon');
                if (resetIcon) resetIcon.style.display = 'inline';

                calcImmediate();
                recalcXtbAuditDiff();
                showToast(`Wycena XTB zablokowana na ${fmt(val)} PLN`, 'success');
            }
        }

        window.openXtbSyncModal = openXtbSyncModal;
        window.checkXtbLiveStatus = checkXtbLiveStatus;
        window.applyAuditInputAsXtbEquity = applyAuditInputAsXtbEquity;
        setTimeout(() => { if (document.visibilityState !== 'hidden') checkXtbLiveStatus(false); }, 2000);
        setInterval(() => { if (document.visibilityState !== 'hidden') checkXtbLiveStatus(false); }, 30000);

        let _currentQuickAdjustIdx = -1;
        let _currentQuickAdjustLiveVal = null;
        let _quickAdjustUserEdited = false;
        let _quickAdjustPoll = null;

        function stopQuickAdjustPoll() {
            if (_quickAdjustPoll) {
                clearInterval(_quickAdjustPoll);
                _quickAdjustPoll = null;
            }
        }

        function onQuickAdjustInput() {
            _quickAdjustUserEdited = true;
            recalcQuickAdjustDiff();
        }

        function paintQuickAdjustLive(res) {
            const dot = document.getElementById('quickAdjustLiveDot');
            const timeEl = document.getElementById('quickAdjustLiveTime');
            const textEl = document.getElementById('quickAdjustLiveText');
            const applyBtn = document.getElementById('btnQuickApplyLive');
            const equity = Number(res && res.equity_pln);
            const hasEquity = !!(res && res.success && Number.isFinite(equity) && equity > 500 && equity < 5000000);
            if (!hasEquity) return false;

            _currentQuickAdjustLiveVal = equity;
            const age = Number(res.age_seconds);
            const ageLabel = Number.isFinite(age)
                ? (age < 90 ? `${Math.round(age)}s temu` : `${Math.max(1, Math.round(age / 60))} min temu`)
                : 'odczyt zapisany';
            if (dot) dot.style.background = (res.has_live || (Number.isFinite(age) && age < 300)) ? '#10b981' : '#f59e0b';
            if (timeEl) timeEl.textContent = `${ageLabel} (${res.source || 'xStation'})`;
            if (textEl) {
                textEl.innerHTML = `Wykryto saldo z xStation: <strong style="color:var(--green); font-size:0.95rem;">${fmt(equity)} PLN</strong>`;
            }
            if (applyBtn) {
                applyBtn.style.display = 'inline-flex';
                applyBtn.innerHTML = `<i class="ph ph-check"></i> Wstaw ${fmt(equity)} PLN z xStation`;
            }
            const inputEl = document.getElementById('quickAdjustInputVal');
            if (inputEl && !_quickAdjustUserEdited) {
                inputEl.value = equity.toFixed(2);
                recalcQuickAdjustDiff();
            }
            return true;
        }

        function paintQuickAdjustWaiting() {
            if (_currentQuickAdjustLiveVal) return;
            const dot = document.getElementById('quickAdjustLiveDot');
            const timeEl = document.getElementById('quickAdjustLiveTime');
            const textEl = document.getElementById('quickAdjustLiveText');
            const applyBtn = document.getElementById('btnQuickApplyLive');
            if (dot) dot.style.background = '#94a3b8';
            if (timeEl) timeEl.textContent = 'Czekam na odczyt...';
            if (textEl) textEl.textContent = 'Tampermonkey zapisuje saldo po otwarciu xStation. To okno sprawdza je co 2 s.';
            if (applyBtn) applyBtn.style.display = 'none';
        }

        async function refreshQuickAdjustLive() {
            const modal = document.getElementById('quickAdjustXtbModal');
            if (!modal || modal.style.display === 'none') {
                stopQuickAdjustPoll();
                return;
            }
            try {
                const res = await fetchJson('/api/xtb_live_status', {}, 3000);
                if (!paintQuickAdjustLive(res)) paintQuickAdjustWaiting();
            } catch (e) {
                if (!_currentQuickAdjustLiveVal) {
                    const timeEl = document.getElementById('quickAdjustLiveTime');
                    if (timeEl) timeEl.textContent = 'Serwer nie odpowiada';
                }
            }
        }

        function startQuickAdjustPoll() {
            stopQuickAdjustPoll();
            refreshQuickAdjustLive();
            _quickAdjustPoll = setInterval(refreshQuickAdjustLive, 2000);
        }

        async function quickAdjustSnapshotXtb(idx) {
            const snaps = getIndexedSnapshots();
            if (idx < 0 || idx >= snaps.length) return;
            _currentQuickAdjustIdx = idx;
            const s = snaps[idx];
            
            const modal = document.getElementById('quickAdjustXtbModal');
            if (!modal) return;

            document.getElementById('quickAdjustSnapIdx').value = String(idx);
            const dt = new Date(s.date);
            const dateStr = `${dt.toLocaleDateString('pl-PL')} ${dt.toLocaleTimeString('pl-PL', {hour:'2-digit', minute:'2-digit'})}`;
            document.getElementById('quickAdjustSnapSubtitle').textContent = `Modyfikujesz zapis z dnia: ${dateStr}`;

            const currentXtbVal = s.xtb !== undefined ? s.xtb : (s.investment || 0);
            document.getElementById('quickAdjustCurrentXtb').textContent = `${fmt(currentXtbVal)} PLN`;
            const inputEl = document.getElementById('quickAdjustInputVal');
            inputEl.value = currentXtbVal.toFixed(2);

            modal.style.display = 'block';
            _quickAdjustUserEdited = false;
            _currentQuickAdjustLiveVal = null;
            recalcQuickAdjustDiff();
            paintQuickAdjustWaiting();
            startQuickAdjustPoll();
        }

        function applyLiveValueToQuickAdjust() {
            if (_currentQuickAdjustLiveVal) {
                const inputEl = document.getElementById('quickAdjustInputVal');
                if (inputEl) {
                    inputEl.value = _currentQuickAdjustLiveVal.toFixed(2);
                    recalcQuickAdjustDiff();
                }
            }
        }

        function recalcQuickAdjustDiff() {
            const idx = _currentQuickAdjustIdx;
            const snaps = sanitizeSnapshots(LS('snapshots', []));
            if (idx < 0 || idx >= snaps.length) return;
            const s = snaps[idx];

            const inputVal = parseFloat(document.getElementById('quickAdjustInputVal').value) || 0;
            const currentXtb = s.xtb !== undefined ? s.xtb : (s.investment || 0);
            const diff = inputVal - currentXtb;

            const currentTotal = s.total || 0;
            const newTotal = currentTotal + diff;

            const prevEl = document.getElementById('quickAdjustDiffPreview');
            if (!prevEl) return;

            let diffColor = 'var(--muted)';
            let diffSign = '';
            if (diff > 0.01) { diffColor = 'var(--green)'; diffSign = '+'; }
            else if (diff < -0.01) { diffColor = 'var(--red)'; diffSign = ''; }

            prevEl.innerHTML = `
                <div style="display:flex; justify-content:space-between; margin-bottom:3px;">
                    <span>Różnica XTB:</span>
                    <span style="font-weight:700; color:${diffColor};">${diffSign}${fmt(diff)} PLN</span>
                </div>
                <div style="display:flex; justify-content:space-between; font-weight:600;">
                    <span>Nowy Net Worth snapshotu:</span>
                    <span style="color:var(--cyan);">${fmt(newTotal)} PLN</span>
                </div>
            `;
        }

        function closeQuickAdjustXtbModal() {
            stopQuickAdjustPoll();
            const modal = document.getElementById('quickAdjustXtbModal');
            if (modal) modal.style.display = 'none';
            _currentQuickAdjustIdx = -1;
        }

        function saveQuickAdjustXtb() {
            const idx = _currentQuickAdjustIdx;
            const snaps = sanitizeSnapshots(LS('snapshots', []));
            if (idx < 0 || idx >= snaps.length) return;

            const newVal = parseFloat(document.getElementById('quickAdjustInputVal').value);
            if (isNaN(newVal) || newVal < 0) {
                showToast('Wpisz poprawną kwotę w PLN', 'error');
                return;
            }

            const s = snaps[idx];
            const r2 = n => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

            const oldXtb = s.xtb !== undefined ? s.xtb : (s.investment || 0);
            const diff = newVal - oldXtb;

            s.xtb = r2(newVal);
            s.xtb_gross = r2(newVal);
            // Wplaty netto (investment) NIE zaleza od wyceny XTB - korekta wartosci
            // XTB ich nie zmienia (2026-11-22: wczesniej investment = xtb + tr).
            // Brak wartosci -> ledger Money Managera (SSOT).
            if (!(Number(s.investment) > 0)) {
                const mmLedger = (typeof getMmXtbLedgerPln === 'function') ? getMmXtbLedgerPln() : null;
                if (mmLedger) s.investment = mmLedger;
            }
            s.total = r2((s.total || 0) + diff);
            if (s.total_with_loan !== undefined) {
                s.total_with_loan = r2((s.total_with_loan || 0) + diff);
            }

            SS('snapshots', snaps);
            persistAppStatePatchQuietly({ snapshot_upsert: s }, 'Snapshots');

            closeQuickAdjustXtbModal();
            renderSnapshots();
            if (typeof updateCharts === 'function' && netWorthChart) updateCharts();
            showToast(`Zaktualizowano XTB w wpisie z ${new Date(s.date).toLocaleDateString('pl-PL')} na ${fmt(newVal)} PLN!`, 'success');
        }

        async function fillSnapModalFromXtbLive() {
            try {
                const res = await fetchJson('/api/xtb_live_status', {}, 3000);
                if (res && res.success && res.has_live && res.equity_pln) {
                    const xtbInput = document.getElementById('snapModalXtb');
                    if (xtbInput) {
                        xtbInput.value = res.equity_pln.toFixed(2);
                        if (typeof recalcSnapModal === 'function') recalcSnapModal();
                        showToast(`Pobrano wycenę XTB z xStation: ${fmt(res.equity_pln)} PLN`, 'success');
                    }
                } else {
                    showToast('Brak aktywnego syncu z xStation. Otwórz xStation lub wpisz kwotę ręcznie.', 'info');
                }
            } catch(e) {
                showToast('Nie udało się pobrać danych z serwera', 'error');
            }
        }

        function projectionPinFromSnapshot(s) {
            if (!s) return null;
            const usdpln = Number(s.usdpln) > 0 ? Number(s.usdpln) : 1;
            const eurpln = Number(s.eurpln) > 0 ? Number(s.eurpln) : 1;
            const cashPln = Number(s.cash) || 0;
            const cashUsdPln = (Number(s.cash_usd) || 0) * usdpln;
            const cashEurPLN = (Number(s.cash_eur) || 0) * eurpln;
            const xtb = Number(s.xtb) || 0;
            const tr = Number(s.tr) || 0;
            const loan = Number(s.loan) || 0;
            const totalStocks = xtb + tr;
            const summed = cashPln + cashUsdPln + cashEurPLN + loan + totalStocks;
            const total = Number(s.total) > 0 ? Number(s.total) : summed;
            return {
                date: s.date || '',
                xtb,
                tr,
                loan,
                cash: cashPln + cashUsdPln,
                cashEurPLN,
                cashPln,
                cashUsd: Number(s.cash_usd) || 0,
                cashEur: Number(s.cash_eur) || 0,
                freeUsd: Number(s.free_usd) || 0,
                freeEur: Number(s.free_eur) || 0,
                freePln: Number(s.free_pln) || 0,
                freeIke: Number(s.free_ike) || 0,
                freeTr: Number(s.free_tr) || 0,
                totalStocks,
                total,
                totalWorking: Number(s.total_working) || 0,
                usdpln,
                eurpln,
                stocks: Array.isArray(s.stocks) ? s.stocks : [] // positions -> per-ticker weights for the horizon model
            };
        }

        // ===== Growth-forecast data source: 'live' | 'latest' (newest snapshot) | '<snapshot ISO date>' =====
        const PROJECTION_SOURCE_KEY = 'growth_top_source';
        function getProjectionSourceChoice() {
            return localStorage.getItem(PROJECTION_SOURCE_KEY) || 'live';
        }
        /** Re-derive window.projectionPin from the persisted choice (picks up edits of the chosen snapshot). */
        function syncProjectionPinFromChoice() {
            const choice = getProjectionSourceChoice();
            window._projectionSourceWarning = '';
            if (choice === 'live') { window.projectionPin = null; return; }
            const snaps = sanitizeSnapshots(LS('snapshots', []));
            let snap = null;
            if (choice === 'latest') snap = snaps.length ? snaps[snaps.length - 1] : null;
            else snap = snaps.find(x => x.date === choice) || null;
            const pin = snap ? projectionPinFromSnapshot(snap) : null;
            if (!pin || (pin.totalStocks <= 0 && pin.total <= 0)) {
                window.projectionPin = null;
                window._projectionSourceWarning = snap
                    ? 'Wybrany snapshot nie ma kwot XTB/TR ani majątku - pokazuję dane live.'
                    : `Wybranego snapshotu (${choice}) nie ma już w historii - pokazuję dane live.`;
                return;
            }
            window.projectionPin = pin;
        }
        function setProjectionSource(value) {
            const nextVal = value || 'live';
            localStorage.setItem(PROJECTION_SOURCE_KEY, nextVal);
            syncProjectionPinFromChoice();
            window._heroSimCacheKey = null; window._heroSimCache = null;
            window._stockProjCacheKey = null; window._stockProjCache = null;
            window._growthTopCacheKey = null;
            if (nextVal !== 'live' && nextVal !== 'latest' && !window._fullSnapshotsLoaded && window.location.protocol.startsWith('http')) {
                ensureFullSnapshots().then(() => {
                    window._growthTopCacheKey = null;
                    if (typeof _calc === 'function') _calc({ heavy: true });
                });
            }
            if (typeof _calc === 'function') _calc({ heavy: true });
        }
        window.setProjectionSource = setProjectionSource;
        window.syncProjectionPinFromChoice = syncProjectionPinFromChoice;

        function openXtbAndAdjustSnapshot(idx) {
            window.open('https://xstation5.xtb.com/', '_blank', 'noopener');
        }

        function applySnapshotToProjections(idx) {
            const snaps = getIndexedSnapshots();
            if (idx < 0 || idx >= snaps.length) return;
            const pin = projectionPinFromSnapshot(snaps[idx]);
            if (!pin || (pin.totalStocks <= 0 && pin.total <= 0)) {
                showToast('Ten snapshot nie ma kwot XTB/TR ani majątku.', 'warning');
                return;
            }
            window.projectionPin = pin;
            localStorage.setItem(PROJECTION_SOURCE_KEY, snaps[idx].date); // remembered; change at "Prognoza wzrostu" (top)
            window._heroSimCacheKey = null;
            window._heroSimCache = null;
            window._stockProjCacheKey = null;
            window._stockProjCache = null;
            window._growthTopCacheKey = null;
            if (typeof window.switchMainCategoryTab === 'function' && localStorage.getItem('active_main_tab') !== 'tab-main-overview') {
                window.switchMainCategoryTab('tab-main-overview');
            }
            if (typeof _calc === 'function') _calc({ heavy: true });
            const hero = document.getElementById('growthTopCard') || document.getElementById('summaryHero');
            if (hero) hero.scrollIntoView({ behavior: 'smooth', block: 'start' });
            const when = pin.date ? new Date(pin.date).toLocaleDateString('pl-PL') : '';
            showToast(`Prognozy ze snapshotu ${when}: XTB ${fmt(pin.xtb)} + TR ${fmt(pin.tr)} + gotówka ${fmt(pin.cash + pin.cashEurPLN)} PLN`, 'success');
        }

        window.quickAdjustSnapshotXtb = quickAdjustSnapshotXtb;
        window.onQuickAdjustInput = onQuickAdjustInput;
        window.applySnapshotToProjections = applySnapshotToProjections;
        window.openXtbAndAdjustSnapshot = openXtbAndAdjustSnapshot;
        window.applyLiveValueToQuickAdjust = applyLiveValueToQuickAdjust;
        window.recalcQuickAdjustDiff = recalcQuickAdjustDiff;
        window.closeQuickAdjustXtbModal = closeQuickAdjustXtbModal;
        window.saveQuickAdjustXtb = saveQuickAdjustXtb;
        window.fillSnapModalFromXtbLive = fillSnapModalFromXtbLive;

        function calibrateXTB() {
            const d = getInputs();
            const modelNow = getXtbModelPln(d) + xtbCalibOffset;
            const currentXTB = Number.isFinite(xtbBrokerEquityPLN) && xtbBrokerEquityPLN > 0
                ? xtbBrokerEquityPLN
                : modelNow;

            const userValue = prompt(
                `Wartość XTB z aplikacji (pozycje + wolne środki, PLN):\n` +
                `(Dashboard model: ${fmt(modelNow)} PLN)`,
                currentXTB.toFixed(2)
            );

            if (userValue !== null) {
                const val = parseFloat(String(userValue).replace(',', '.'));
                if (!isNaN(val) && val > 0) {
                    xtbBrokerEquityPLN = val;
                    xtbBrokerEquitySource = 'XTB App (manual)';
                    xtbBrokerEquityAt = new Date().toISOString();
                    localStorage.setItem('xtb_broker_equity_pln', String(val));
                    localStorage.setItem('xtb_broker_equity_source', xtbBrokerEquitySource);
                    localStorage.setItem('xtb_broker_equity_at', xtbBrokerEquityAt);

                    xtbCalibOffset = 0;
                    localStorage.setItem('xtb_calib_offset', '0');
                    persistLiveXtbState();

                    const resetIcon = document.getElementById('xtb-reset-icon');
                    if (resetIcon) resetIcon.style.display = 'inline';

                    calcImmediate();
                    showToast(`XTB ustawione na ${fmt(val)} PLN (z aplikacji)`, 'success');
                }
            }
        }

        function calibrateTR() {
            const currentTR = parseFloat(document.getElementById('h-tr').textContent.replace(/\s/g, '').replace(',', '.')) || 0;
            
            const userValue = prompt(`Aktualna wycena Trade Republic (PLN):\n(Obecnie w dashboardzie: ${fmt(currentTR)} PLN)`, currentTR.toFixed(2));
            
            if (userValue !== null) {
                const val = parseFloat(userValue);
                if (!isNaN(val)) {
                    trCalibOffset = val - currentTR + trCalibOffset;
                    localStorage.setItem('tr_calib_offset', trCalibOffset);
                    
                    const currentInputs = LS('inputs', {});
                    currentInputs.trCalibOffset = trCalibOffset;
                    queueInputsPersistence(currentInputs);
                    
                    calc();
                    // Show brief feedback in the snap status area
                    const sign = trCalibOffset >= 0 ? '+' : '';
                    const statusEl = document.getElementById('snapStatus');
                    if (statusEl) {
                        statusEl.textContent = `TR ustawione: ${fmt(val)} PLN (offset: ${sign}${fmt(trCalibOffset)})`;
                        statusEl.style.color = 'var(--yellow)';
                        setTimeout(() => { statusEl.textContent = ''; }, 4000);
                    }
                }
            }
        }

        function resetTR() {
            if (trCalibOffset === 0) {
                showToast("Trade Republic jest już zsynchronizowane z cenami automatycznymi!", "info");
                return;
            }
            if (confirm("Czy na pewno chcesz zresetować wycenę Trade Republic do wartości pobranej automatycznie?")) {
                trCalibOffset = 0;
                localStorage.setItem('tr_calib_offset', 0);
                
                const currentInputs = LS('inputs', {});
                currentInputs.trCalibOffset = 0;
                queueInputsPersistence(currentInputs);
                
                calc();
                const statusEl = document.getElementById('snapStatus');
                if (statusEl) {
                    statusEl.textContent = `Zresetowano Trade Republic do ceny automatycznej!`;
                    statusEl.style.color = 'var(--green)';
                    setTimeout(() => { statusEl.textContent = ''; }, 4000);
                }
            }
        }

        function resetXTB() {
            const hadBroker = Number.isFinite(xtbBrokerEquityPLN) && xtbBrokerEquityPLN > 0;
            if (!hadBroker && xtbCalibOffset === 0) {
                showToast('XTB jest już na modelu z holdings.', 'info');
                return;
            }
            if (confirm('Przywrócić wycenę XTB z holdings + wolnej gotówki (bez ręcznej wartości z aplikacji)?')) {
                xtbBrokerEquityPLN = null;
                xtbBrokerEquitySource = '';
                xtbBrokerEquityAt = '';
                localStorage.removeItem('xtb_broker_equity_pln');
                localStorage.removeItem('xtb_broker_equity_source');
                localStorage.removeItem('xtb_broker_equity_at');
                xtbCalibOffset = 0;
                localStorage.setItem('xtb_calib_offset', '0');
                persistLiveXtbState();

                const resetIcon = document.getElementById('xtb-reset-icon');
                if (resetIcon) resetIcon.style.display = 'none';

                calcImmediate();
                showToast('Przywrócono model XTB z holdings.', 'success');
            }
        }

        function updateSnapEditDelta(i, prevTotal) {
            if (prevTotal === null || prevTotal === undefined) return;
            const total = parseFloat(document.getElementById(`snap-total-${i}`).value) || 0;
            const diff = total - prevTotal;
            const diffPct = prevTotal > 0 ? (diff / prevTotal * 100) : 0;

            const deltaEl = document.getElementById(`snap-delta-${i}`);
            deltaEl.className = diff >= 0 ? 'text-green' : 'text-red';
            deltaEl.textContent = `${diff >= 0 ? '+' : ''}${fmt(diff)} (${diff >= 0 ? '+' : ''}${diffPct.toFixed(1)}%)`;
        }

        function saveSnapshotEdit(i) {
            const snaps = sanitizeSnapshots(LS('snapshots', []));
            if (i < 0 || i >= snaps.length) {
                console.error('Invalid snapshot index:', i, 'Snaps length:', snaps.length);
                return;
            }

            const totalEl = document.getElementById(`snap-total-${i}`);
            const loanEl = document.getElementById(`snap-loan-${i}`);
            const xtbEl = document.getElementById(`snap-xtb-${i}`);
            const trEl = document.getElementById(`snap-tr-${i}`);
            const cashEl = document.getElementById(`snap-cash-${i}`);
            const cashUsdEl = document.getElementById(`snap-cash-usd-${i}`);
            const cashEurEl = document.getElementById(`snap-cash-eur-${i}`);
            const expectedReturnEl = document.getElementById(`snap-expected-return-${i}`);

            if (!totalEl) {
                console.error('Could not find input element for snapshot edit!');
                return;
            }

            const total = parseFloat(String(totalEl.value).replace(',', '.')) || 0;
            const loan = parseFloat(String(loanEl.value).replace(',', '.')) || 0;
            const xtb = parseFloat(String(xtbEl.value).replace(',', '.')) || 0;
            const tr = parseFloat(String(trEl?.value).replace(',', '.')) || 0;
            const cash = parseFloat(String(cashEl.value).replace(',', '.')) || 0;
            const cash_usd = cashUsdEl ? (parseFloat(String(cashUsdEl.value).replace(',', '.')) || 0) : 0;
            const cash_eur = cashEurEl ? (parseFloat(String(cashEurEl.value).replace(',', '.')) || 0) : 0;
            const expected_return = expectedReturnEl ? (parseFloat(String(expectedReturnEl.value).replace(',', '.')) || null) : null;


            snaps[i].total = Math.round(total * 100) / 100;
            snaps[i].loan = Math.round(loan * 100) / 100;
            snaps[i].xtb = Math.round(xtb * 100) / 100;
            snaps[i].xtb_gross = Math.round(xtb * 100) / 100;
            reconcileSnapshotTaxFields(snaps[i]);
            snaps[i].tr = Math.round(tr * 100) / 100;
            snaps[i].cash = Math.round(cash * 100) / 100;
            snaps[i].cash_usd = Math.round(cash_usd * 100) / 100;
            snaps[i].cash_eur = Math.round(cash_eur * 100) / 100;
            snaps[i].expected_return = expected_return !== null && !isNaN(expected_return) ? Math.round(expected_return * 100) / 100 : null;

            SS('snapshots', snaps);
            const editPatch = { snapshot_upsert: snaps[i] };
            const latestEditSnap = snaps[snaps.length - 1];
            if (latestEditSnap && latestEditSnap.date === snaps[i].date) {
                const syncedCash = syncInputsCashFromSnapshot(snaps[i], 'snapshot');
                if (syncedCash) {
                    editPatch.inputs = syncedCash.inputs;
                    editPatch.cashProfile = syncedCash.cashProfile;
                }
            }
            persistAppStatePatchQuietly(editPatch, 'Snapshots');
            editingSnapshotIdx = -1;
            renderSnapshots();
        }

       function getSnapshotBrokerValue(snap) {
            return (snap?.xtb || 0) + (snap?.tr || 0);
        }

        function isSnapshotStockTaxable(st) {
            return String(st?.subaccount || '').toUpperCase() !== 'IKE';
        }

        function isXtbFxExposedStock(st) {
            const sub = String(st?.subaccount || '').toUpperCase();
            if (sub === 'TRADE REPUBLIC') return false;
            const quote = instrumentQuoteCurrency(st?.ticker);
            if (['USD', 'EUR'].includes(quote)) return true;
            return ['USD', 'EUR'].includes(String(st?.currency || '').toUpperCase());
        }

        function getSnapshotXtbFxExposedPln(snap) {
            return (snap?.stocks || []).reduce((sum, st) => {
                if (!isXtbFxExposedStock(st)) return sum;
                return sum + (st.pln_value || 0);
            }, 0);
        }

        function getSnapshotXtbFreeFxFee(snap) {
            if (!snap) return 0;
            return ((snap.free_usd || 0) * (snap.usdpln || 0) + (snap.free_eur || 0) * (snap.eurpln || 0)) * XTB_FX_SPREAD;
        }

        function getSnapshotXtbFxFee(snap) {
            if (!snap) return 0;
            // Ground truth: 0.5% FX spread on ALL XTB USD/EUR-quoted positions (USD, PLN, IKE) + free USD/EUR cash.
            // Trade Republic is excluded (isXtbFxExposedStock -> false).
            const exposedStockFx = getSnapshotXtbFxExposedPln(snap) * XTB_FX_SPREAD;
            const freeFx = getSnapshotXtbFreeFxFee(snap);
            const expectedFloor = exposedStockFx + freeFx;
            if (Number.isFinite(snap.xtb_fx_fee) && snap.xtb_fx_fee > 0 && snap.xtb_fx_fee >= expectedFloor * 0.98) {
                return snap.xtb_fx_fee;
            }

            const stockFee = (snap.stocks || []).reduce((sum, st) => {
                if (!isXtbFxExposedStock(st)) return sum;
                if (Number.isFinite(st.fx_fee_pln) && st.fx_fee_pln > 0) return sum + st.fx_fee_pln;
                const grossRate = st.fx_rate || 0;
                const netRate = st.fx_rate_net || 0;
                if (grossRate > 0 && netRate > 0 && grossRate > netRate) {
                    return sum + Math.max(0, (st.native_value || 0) * (grossRate - netRate));
                }
                return sum + (st.pln_value || 0) * XTB_FX_SPREAD;
            }, 0);
            if (stockFee + freeFx > 0) return Math.max(stockFee + freeFx, expectedFloor);

            const gross = Number.isFinite(snap.xtb_gross) && snap.xtb_gross > 0 ? snap.xtb_gross : (snap.xtb || 0);
            const net = Number.isFinite(snap.xtb_net_fx) && snap.xtb_net_fx > 0 ? snap.xtb_net_fx : 0;
            if (gross > 0 && net > 0 && gross > net) return gross - net;

            const usdFee = (snap.xtb_usd_native || 0) * Math.max(0, (snap.usdpln || 0) - (snap.usdpln_net ?? snap.usdpln ?? 0));
            const eurFee = (snap.xtb_eur_native || 0) * Math.max(0, (snap.eurpln || 0) - (snap.eurpln_net ?? snap.eurpln ?? 0));
            if (usdFee + eurFee > 0) return usdFee + eurFee;

            return expectedFloor;
        }

        function getLiveXtbFxFee(d) {
            const usdplnNet = d.usdpln_net ?? d.usdpln * (1 - XTB_FX_SPREAD);
            const eurplnNet = d.eurpln_net ?? d.eurpln * (1 - XTB_FX_SPREAD);
            const modelGross = (d.usd * d.usdpln) + (d.eur * d.eurpln) + d.pln + (d.ike || 0);
            const modelNet = (d.usd * usdplnNet) + (d.eur * eurplnNet) + d.pln + (d.ike || 0);
            const modelFxFee = Math.max(0, modelGross - modelNet);
            const holdingsFxFee = (holdingsDb || []).reduce((sum, h) => {
                if (!h?.ticker) return sum;
                if (!isXtbFxExposedStock(h)) return sum;
                const v = valueHoldingPln(h, d);
                return v.ok ? sum + v.plnValue * XTB_FX_SPREAD : sum;
            }, 0);
            const freeFxFee = ((d.free_usd || 0) * (d.usdpln || 0) + (d.free_eur || 0) * (d.eurpln || 0)) * XTB_FX_SPREAD;
            return Math.max(modelFxFee, holdingsFxFee + freeFxFee);
        }

        function getSnapshotStocksValue(snap) {
            if (!snap) return 0;
            if (Number.isFinite(snap.portfolio_pln) && snap.portfolio_pln > 0) return snap.portfolio_pln;
            if (snap.stocks && snap.stocks.length > 0) {
                return snap.stocks.reduce((sum, st) => sum + (st.pln_value || 0), 0);
            }
            const usdpln = snap.usdpln || 1;
            const eurpln = snap.eurpln || 1;
            const broker = (snap.xtb || 0) + (snap.tr || 0);
            const freeCash = (snap.free_usd || 0) * usdpln
                + (snap.free_eur || 0) * eurpln
                + (snap.free_pln || 0)
                + (snap.free_ike || 0)
                + (snap.free_tr || 0);
            return Math.max(0, broker - freeCash);
        }

        function getSnapshotStocksCostBasis(snap) {
            if (!snap) return 0;
            if (Number.isFinite(snap.cost_basis_pln) && snap.cost_basis_pln > 0) return snap.cost_basis_pln;
            if (snap.stocks && snap.stocks.length > 0) {
                return snap.stocks.reduce((sum, st) => sum + ((st.pln_value || 0) - (st.profit_pln || 0)), 0);
            }
            return snap.investment || 0;
        }

        /** Unrealized P/L from stock positions only - excludes broker free cash. */
        function getSnapshotStocksProfit(snap) {
            if (!snap) return 0;
            if (snap.stocks && snap.stocks.length > 0) {
                return snap.stocks.reduce((sum, st) => sum + (st.profit_pln || 0), 0);
            }
            return getSnapshotStocksValue(snap) - getSnapshotStocksCostBasis(snap);
        }

        /** Taxable stock P/L - excludes IKE wrapper and never uses broker-equity minus investment. */
        function getSnapshotTaxableStocksProfit(snap) {
            if (!snap) return 0;
            if (snap.stocks && snap.stocks.length > 0) {
                return snap.stocks
                    .filter(isSnapshotStockTaxable)
                    .reduce((sum, st) => sum + (st.profit_pln || 0), 0);
            }
            return getSnapshotStocksValue(snap) - getSnapshotStocksCostBasis(snap);
        }

        function getSnapshotBelkaTax(snap) {
            return Math.max(0, getSnapshotTaxableStocksProfit(snap)) * BELKA_RATE;
        }

        function reconcileSnapshotTaxFields(snap) {
            if (!snap) return snap;
            const r2 = n => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
            const allProfit = getSnapshotStocksProfit(snap);
            const taxableProfit = getSnapshotTaxableStocksProfit(snap);
            const belka = Math.max(0, taxableProfit) * BELKA_RATE;
            const fxFee = getSnapshotXtbFxFee(snap);
            snap.profit_pln = r2(allProfit);
            snap.belka_tax = r2(belka);
            snap.xtb_fx_fee = r2(fxFee);
            snap.xtb_net_fx = r2((snap.xtb_gross || snap.xtb || 0) - fxFee);
            snap.total_after_fx_fee = r2((snap.total || 0) - fxFee);
            snap.total_real = r2(snap.total_after_fx_fee - belka);
            if (snap.stocks && snap.stocks.length > 0) {
                snap.portfolio_pln = r2(snap.stocks.reduce((sum, st) => sum + (st.pln_value || 0), 0));
                snap.cost_basis_pln = r2(snap.stocks.reduce((sum, st) => sum + ((st.pln_value || 0) - (st.profit_pln || 0)), 0));
            }
            return snap;
        }

        function buildSnapshotRealBreakdownHtml(snap) {
            const total = snap.total || 0;
            const idle = getSnapshotIdleCashPLN(snap);
            const working = getSnapshotWorkingCapital(snap);
            const loan = snap.loan || 0;
            const stocksTotal = (snap.xtb || 0) + (snap.tr || 0);
            const usdpln = snap.usdpln || 1;
            const eurpln = snap.eurpln || 1;
            const bankCash = (snap.cash || 0) + ((snap.cash_usd || 0) * usdpln) + ((snap.cash_eur || 0) * eurpln);
            const freeUsdPln = (snap.free_usd || 0) * usdpln;
            const freeEurPln = (snap.free_eur || 0) * eurpln;
            const freePln = snap.free_pln || 0;
            const freeIke = snap.free_ike || 0;
            const freeTr = snap.free_tr || 0;
            const stocksWorking = Math.max(0, stocksTotal - freeUsdPln - freeEurPln - freePln - freeIke - freeTr);

            const idleRows = [];
            if (bankCash > 0) {
                idleRows.push(`<div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.72rem;padding-left:8px;">
                    <span style="color:var(--muted);">↳ Bank:</span><span>${fmt(bankCash)} PLN</span></div>`);
            }
            idleRows.push(`<div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.72rem;padding-left:8px;">
                <span style="color:var(--muted);">↳ Free USD:</span><span>${fmt(snap.free_usd || 0)} $ (${fmt(freeUsdPln)} PLN)</span></div>`);
            idleRows.push(`<div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.72rem;padding-left:8px;">
                <span style="color:var(--muted);">↳ Free PLN:</span><span>${fmt(freePln)} PLN</span></div>`);
            if (freeIke > 0) {
                idleRows.push(`<div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.72rem;padding-left:8px;">
                    <span style="color:var(--muted);">↳ Wolne IKE:</span><span>${fmt(freeIke)} PLN</span></div>`);
            }
            if ((snap.free_eur || 0) > 0) {
                idleRows.push(`<div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.72rem;padding-left:8px;">
                    <span style="color:var(--muted);">↳ Wolne XTB (EUR):</span><span>${fmt(snap.free_eur)} € (${fmt(freeEurPln)} PLN)</span></div>`);
            }
            if (freeTr > 0) {
                idleRows.push(`<div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.72rem;padding-left:8px;">
                    <span style="color:var(--muted);">↳ Wolne Trade Republic:</span><span>${fmt(freeTr)} PLN</span></div>`);
            }

            return `
                <div style="margin-top:6px;border-top:1px dashed var(--border);padding-top:6px;">
                    <div style="font-size:0.65rem;color:var(--muted);text-transform:uppercase;margin-bottom:5px;font-weight:700;letter-spacing:0.4px;">Ile realnie (skład majątku)</div>
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:3px;font-size:0.75rem;">
                        <span style="color:var(--muted);">Kapitał pracujący:</span>
                        <span style="font-weight:700;color:var(--yellow);">${fmt(working)} PLN</span>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.72rem;padding-left:8px;">
                        <span style="color:var(--muted);">↳ Pożyczka prywatna:</span><span>${fmt(loan)} PLN</span>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.72rem;padding-left:8px;">
                        <span style="color:var(--muted);">↳ Akcje XTB + TR:</span><span>${fmt(stocksWorking)} PLN</span>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:3px;margin-top:4px;font-size:0.75rem;">
                        <span style="color:var(--muted);">Gotówka niepracująca:</span>
                        <span style="font-weight:600;">${fmt(idle)} PLN</span>
                    </div>
                    ${idleRows.join('')}
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:3px;font-size:0.75rem;border-top:1px dashed rgba(255,255,255,0.06);padding-top:4px;margin-top:4px;">
                        <span style="color:var(--muted);">Net Worth brutto (razem):</span>
                        <span style="font-weight:700;color:var(--cyan);">${fmt(total)} PLN</span>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:10px;font-size:0.68rem;color:var(--muted);opacity:0.85;margin-top:1px;">
                        <span>↳ w tym wolna gotówka (kurs NBP):</span>
                        <span>${fmt(idle)} PLN</span>
                    </div>
                </div>`;
        }

        function buildSnapshotWorkingBreakdownHtml(s) {
            if (!s) return '';
            const snapIdle = getSnapshotIdleCashPLN(s);
            const snapWorking = Math.max(0, (s.total || 0) - snapIdle);

            let workingParts = [];
            if (s.loan && s.loan > 0) {
                workingParts.push(`${fmt(s.loan)} PLN pożyczka`);
            }

            if (s.stocks && Array.isArray(s.stocks) && s.stocks.length > 0) {
                let usdNative = 0, usdPln = 0;
                let eurNative = 0, eurPln = 0;
                let plnVal = 0;
                let trPln = 0;
                let usdFx = s.usdpln || 3.80;
                let eurFx = s.eurpln || 4.33;

                s.stocks.forEach(st => {
                    const cur = st.currency || 'USD';
                    const sub = st.subaccount || '';
                    if (sub === 'TRADE REPUBLIC') {
                        trPln += (st.pln_value || 0);
                    } else if (cur === 'USD') {
                        usdNative += (st.native_value || 0);
                        usdPln += (st.pln_value || 0);
                        if (st.fx_rate) usdFx = st.fx_rate;
                    } else if (cur === 'EUR') {
                        eurNative += (st.native_value || 0);
                        eurPln += (st.pln_value || 0);
                        if (st.fx_rate) eurFx = st.fx_rate;
                    } else {
                        plnVal += (st.pln_value || 0);
                    }
                });

                if (usdNative > 0) {
                    workingParts.push(`${usdNative.toFixed(2)} $ (${fmt(usdPln)} PLN @ ${usdFx.toFixed(2)})`);
                }
                if (eurNative > 0) {
                    workingParts.push(`${eurNative.toFixed(2)} € (${fmt(eurPln)} PLN @ ${eurFx.toFixed(2)})`);
                }
                if (trPln > 0) {
                    workingParts.push(`${fmt(trPln)} PLN Trade Republic`);
                }
                if (plnVal > 0) {
                    workingParts.push(`${fmt(plnVal)} PLN akcje`);
                }
            } else {
                const brokerVal = (s.xtb || 0) + (s.tr || 0);
                if (brokerVal > 0) {
                    workingParts.push(`${fmt(brokerVal)} PLN akcje`);
                }
            }

            const detailText = workingParts.length > 0 ? `<div style="font-size:0.62rem; color:var(--muted); opacity:0.85; margin-top:2px;">${workingParts.join(' · ')}</div>` : '';

            return `<div style="font-size:0.68rem; color:var(--muted); font-weight:500; margin-top:2px; text-align:left; line-height:1.35;" title="Wszystko co pracuje brutto (pożyczka + akcje po rynkowym FX, z wyłączeniem wolnej gotówki)">
                <div>pracuje brutto: <span style="font-weight:600; color:var(--muted);">${fmt(snapWorking)} PLN</span> <span style="font-weight:normal; opacity:0.85;">(wolne: ${fmt(snapIdle)} PLN wg NBP)</span></div>
                ${detailText}
            </div>`;
        }

        function buildSnapshotMoneyEarnedHtml(s, prevSnap, ri, fallbackInvestment) {
            const snapLoanProfit = getLoanProfitAtDate(s.date);
            const snapLoanPrincipal = Math.max(0, getLoanValueAtDate(s.date) - snapLoanProfit);
            const loanPct = snapLoanPrincipal > 0 ? (snapLoanProfit / snapLoanPrincipal * 100) : 0;
            const loanSign = snapLoanProfit >= 0 ? '+' : '';
            const loanColor = snapLoanProfit >= 0 ? 'var(--green)' : 'var(--red)';

            const basis = Math.max(0, getSnapshotStocksCostBasis(s) || fallbackInvestment);
            const pl = getSnapshotStocksProfit(s);
            const stockPct = basis > 0 ? (pl / basis * 100) : 0;
            const stockSign = pl >= 0 ? '+' : '';
            const stockColor = pl >= 0 ? 'var(--green)' : 'var(--red)';

            // Statement lifetime realized & dividends (available from snapshot or statement ledger)
            const stmt = getStatementPlBreakdown();
            const realized = Number.isFinite(s.realized_pln) ? s.realized_pln : (stmt && Number.isFinite(stmt.realized) ? stmt.realized : 0);
            const dividends = Number.isFinite(s.dividends_pln) ? s.dividends_pln : (stmt && Number.isFinite(stmt.dividends) ? stmt.dividends : 0);
            const extraRealizedDiv = realized + dividends;

            // Net calculations: XTB = 0.5% FX + 19% Belka (excl. IKE); Trade Republic = 19% Belka only.
            const xtbFxFee = getSnapshotXtbFxFee(s);
            const taxablePl = getSnapshotTaxableStocksProfit(s);
            const stockBelka = Math.max(0, taxablePl) * BELKA_RATE;
            const stockNetPl = pl - xtbFxFee - stockBelka;
            const stockNetPct = basis > 0 ? (stockNetPl / basis * 100) : 0;
            const stockNetSign = stockNetPl >= 0 ? '+' : '';

            const realizedBelka = Math.max(0, realized) * BELKA_RATE;
            const realizedNet = realized - realizedBelka;
            const dividendsBelka = Math.max(0, dividends) * BELKA_RATE;
            const dividendsNet = dividends - dividendsBelka;

            // Bond is 7% net contractually (nie podlega potrąceniom Belki)
            const totalPL = snapLoanProfit + pl + extraRealizedDiv;
            const totalBelka = stockBelka + realizedBelka + dividendsBelka;
            const totalNetPL = totalPL - xtbFxFee - totalBelka;

            const totalBasis = snapLoanPrincipal + basis;
            const totalPct = totalBasis > 0 ? (totalPL / totalBasis * 100) : 0;
            const totalNetPct = totalBasis > 0 ? (totalNetPL / totalBasis * 100) : 0;
            const totalSign = totalPL >= 0 ? '+' : '';
            const totalNetSign = totalNetPL >= 0 ? '+' : '';
            const totalColor = totalPL >= 0 ? 'var(--green)' : 'var(--red)';

            const netWorth = s.total || (totalBasis + totalPL);
            const shareOfNetWorth = netWorth > 0 ? Math.max(0, (totalPL / netWorth * 100)) : 0;
            const snapBelka = getSnapshotBelkaTax(s);
            const netWorthReal = (s.total || netWorth) - xtbFxFee - snapBelka;
            const shareOfNetWorthNet = netWorthReal > 0 ? Math.max(0, (totalNetPL / netWorthReal * 100)) : 0;

            // Delta from previous snapshot (how much extra money was earned between snapshots)
            let deltaHtml = '';
            if (prevSnap) {
                const prevLoanProfit = getLoanProfitAtDate(prevSnap.date);
                const prevPl = getSnapshotStocksProfit(prevSnap);
                const prevTaxablePl = getSnapshotTaxableStocksProfit(prevSnap);
                const prevStockBelka = Math.max(0, prevTaxablePl) * BELKA_RATE;
                const prevXtbFx = getSnapshotXtbFxFee(prevSnap);
                const prevEarned = prevLoanProfit + prevPl;
                const prevEarnedNet = prevLoanProfit + (prevPl - prevXtbFx - prevStockBelka);

                const currentEarnedForDelta = snapLoanProfit + pl;
                const currentEarnedNetForDelta = snapLoanProfit + stockNetPl;

                const dEarned = currentEarnedForDelta - prevEarned;
                const dEarnedNet = currentEarnedNetForDelta - prevEarnedNet;

                const dSign = dEarned >= 0 ? '+' : '';
                const dNetSign = dEarnedNet >= 0 ? '+' : '';
                const dColor = dEarned >= 0 ? 'var(--green)' : 'var(--red)';
                deltaHtml = `
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-top:4px;font-size:0.72rem;border-top:1px dashed rgba(255,255,255,0.06);padding-top:4px;">
                        <span style="color:var(--muted);">Δ wypracowane od poprz. snapshota:</span>
                        <span style="color:${dColor};font-weight:600;">${dSign}${fmt(dEarned)} PLN <span style="font-weight:normal;opacity:0.85;">(${dNetSign}${fmt(dEarnedNet)} PLN netto)</span></span>
                    </div>`;
            }

            let extraRealizedRows = '';
            if (extraRealizedDiv !== 0) {
                const belkaRealizedSubrow = realizedBelka > 0 ? `
                    <div style="display:flex;justify-content:space-between;gap:10px;font-size:0.68rem;padding-left:16px;margin-bottom:2px;color:var(--muted);">
                        <span>↳ podatek Belki (19%, już odliczony w netto):</span>
                        <span style="color:var(--purple);font-weight:600;">-${fmt(realizedBelka)} PLN</span>
                    </div>` : '';
                const belkaDividendsSubrow = dividendsBelka > 0 ? `
                    <div style="display:flex;justify-content:space-between;gap:10px;font-size:0.68rem;padding-left:16px;margin-bottom:2px;color:var(--muted);">
                        <span>↳ podatek Belki (19%, już odliczony w netto):</span>
                        <span style="color:var(--purple);font-weight:600;">-${fmt(dividendsBelka)} PLN</span>
                    </div>` : '';
                extraRealizedRows = `
                    <div style="display:flex;justify-content:space-between;gap:10px;font-size:0.72rem;padding-left:8px;margin-bottom:2px;">
                        <span style="color:var(--muted);">↳ Zrealizowane ze sprzedaży:</span>
                        <span style="color:${realized >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:600;">${realized >= 0 ? '+' : ''}${fmt(realized)} PLN <span style="font-weight:normal;opacity:0.85;">(${realizedNet >= 0 ? '+' : ''}${fmt(realizedNet)} PLN netto)</span></span>
                    </div>
                    ${belkaRealizedSubrow}
                    <div style="display:flex;justify-content:space-between;gap:10px;font-size:0.72rem;padding-left:8px;margin-bottom:2px;">
                        <span style="color:var(--muted);">↳ Otrzymane dywidendy:</span>
                        <span style="color:${dividends >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:600;">${dividends >= 0 ? '+' : ''}${fmt(dividends)} PLN <span style="font-weight:normal;opacity:0.85;">(${dividendsNet >= 0 ? '+' : ''}${fmt(dividendsNet)} PLN netto)</span></span>
                    </div>
                    ${belkaDividendsSubrow}`;
            }

            return `
                <div style="margin-top:8px;background:rgba(16,185,129,0.04);border-radius:6px;padding:8px;border:1px solid rgba(16,185,129,0.18);">
                    <div style="font-size:0.65rem;color:var(--green);text-transform:uppercase;margin-bottom:5px;font-weight:700;letter-spacing:0.4px;display:flex;align-items:center;gap:5px;">
                        <i class="ph ph-trend-up"></i> Wypracowane przez pieniądze (od początku)
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:3px;font-size:0.8rem;">
                        <span style="font-weight:600;color:var(--text);">Łącznie wypracowane:</span>
                        <span style="color:${totalColor};font-weight:800;">${totalSign}${fmt(totalPL)} PLN <span style="font-size:0.72rem;font-weight:600;">(${totalSign}${totalPct.toFixed(1)}%)</span> <span style="font-size:0.72rem;font-weight:600;opacity:0.85;">(${totalNetSign}${fmt(totalNetPL)} PLN netto, ${totalNetSign}${totalNetPct.toFixed(1)}% netto)</span></span>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.7rem;color:var(--muted);padding-bottom:4px;border-bottom:1px dashed rgba(255,255,255,0.08);">
                        <span>Udział w całym Net Worth:</span>
                        <span style="color:var(--yellow);font-weight:700;">${shareOfNetWorth.toFixed(1)}% majątku to zysk <span style="font-size:0.65rem;font-weight:600;opacity:0.85;">(${shareOfNetWorthNet.toFixed(1)}% netto)</span></span>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.72rem;padding-left:8px;">
                        <span style="color:var(--muted);">↳ Odsetki z pożyczki (Bond):</span>
                        <span style="color:${loanColor};font-weight:600;">${loanSign}${fmt(snapLoanProfit)} PLN (${loanSign}${loanPct.toFixed(1)}%) <span style="font-size:0.68rem;font-weight:normal;opacity:0.85;">(${loanSign}${fmt(snapLoanProfit)} PLN netto)</span></span>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;font-size:0.72rem;padding-left:8px;">
                        <span style="color:var(--muted);">↳ Zysk z akcji (niezrealizowany):</span>
                        <span style="color:${stockColor};font-weight:600;">${stockSign}${fmt(pl)} PLN (${stockSign}${stockPct.toFixed(1)}%) <span style="font-size:0.68rem;font-weight:normal;opacity:0.85;">(${stockNetSign}${fmt(stockNetPl)} PLN netto, ${stockNetSign}${stockNetPct.toFixed(1)}% netto)</span></span>
                    </div>
                    ${extraRealizedRows}
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-top:4px;font-size:0.7rem;color:var(--muted);border-top:1px dashed rgba(255,255,255,0.06);padding-top:4px;">
                        <span>Wpłacony kapitał bazowy (wkład):</span>
                        <span style="color:var(--text);font-weight:600;">${fmt(totalBasis)} PLN <span style="font-weight:normal;opacity:0.85;">(${fmt(totalBasis)} PLN netto)</span></span>
                    </div>
                    ${deltaHtml}
                </div>`;
        }

        function buildSnapshotNetWorthCostHtml(snap) {
            const xtbGross = Number.isFinite(snap.xtb_gross) && snap.xtb_gross > 0 ? snap.xtb_gross : (snap.xtb || 0);
            const xtbFxFee = getSnapshotXtbFxFee(snap);
            const xtbAfterFx = xtbGross - xtbFxFee;
            // Derive from the (recomputed) fee instead of trusting stored total_after_fx_fee/
            // total_real - those could be stale (0 fee) for snapshots saved in broker-equity mode.
            const totalAfterFx = (snap.total || 0) - xtbFxFee;
            const belkaTax = getSnapshotBelkaTax(snap);
            const realNet = totalAfterFx - belkaTax;

            return `
                <div style="margin-top:6px;border-top:1px dashed var(--border);padding-top:6px;">
                    <div style="font-size:0.65rem;color:var(--muted);text-transform:uppercase;margin-bottom:5px;font-weight:700;letter-spacing:0.4px;">Koszty ukryte w Net Worth</div>
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:3px;font-size:0.75rem;">
                        <span style="color:var(--muted);">XTB brutto:</span>
                        <span style="font-weight:700;color:var(--yellow);">${fmt(xtbGross)} PLN</span>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:3px;font-size:0.75rem;">
                        <span style="color:var(--muted);">Prowizja FX XTB:</span>
                        <span style="font-weight:700;color:var(--red);">-${fmt(xtbFxFee)} PLN</span>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:3px;font-size:0.75rem;">
                        <span style="color:var(--muted);">XTB po FX:</span>
                        <span style="font-weight:700;">${fmt(xtbAfterFx)} PLN</span>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:3px;font-size:0.75rem;border-top:1px dashed rgba(255,255,255,0.06);padding-top:4px;margin-top:4px;">
                        <span style="color:var(--muted);">Net Worth po FX:</span>
                        <span style="font-weight:700;color:var(--cyan);">${fmt(totalAfterFx)} PLN</span>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:3px;font-size:0.75rem;">
                        <span style="color:var(--muted);">Szac. Belka:</span>
                        <span style="font-weight:700;color:var(--purple);">-${fmt(belkaTax)} PLN</span>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:10px;font-size:0.78rem;border-top:1px solid rgba(255,255,255,0.08);padding-top:5px;margin-top:5px;">
                        <span style="color:var(--muted);">Real Net:</span>
                        <span style="font-weight:800;color:var(--purple);">${fmt(realNet)} PLN</span>
                    </div>
                </div>`;
        }

        function buildSnapshotForecastHtml(snap) {
            const cashVal = (snap.cash || 0) + ((snap.cash_usd || 0) * (snap.usdpln || 1)) + ((snap.cash_eur || 0) * (snap.eurpln || 1));
            const loanVal = snap.loan || 0;
            const stocksVal = getSnapshotStocksValue(snap);
            const loanRate = getLoanRate();
            const loanRatePct = getLoanRatePct();
            const stockRate = Number.isFinite(snap.expected_return) && snap.expected_return > 0
                ? snap.expected_return
                : getSnapshotStocksExpectedYield(snap);
            const horizons = [5, 10, 15];
            const rows = horizons.map(y => {
                const projStocks = stocksVal * Math.pow(1 + stockRate / 100, y);
                const projLoan = loanVal * Math.pow(1 + loanRate, y);
                const projCash = cashVal * Math.pow(1 + LIVE_CASH_YIELD_PCT / 100, y);
                const total = projStocks + projLoan + projCash;
                const gain = total - (stocksVal + loanVal + cashVal);
                return `<tr style="border-bottom:1px solid rgba(255,255,255,0.04);">
                    <td style="padding:3px 0;font-size:0.72rem;font-weight:600;">+${y} lat</td>
                    <td style="padding:3px 0;font-size:0.7rem;text-align:right;color:var(--primary);">${fmt(projStocks)}</td>
                    <td style="padding:3px 0;font-size:0.7rem;text-align:right;color:var(--green);">${fmt(projLoan)}</td>
                    <td style="padding:3px 0;font-size:0.7rem;text-align:right;color:var(--cyan);">${fmt(projCash)}</td>
                    <td style="padding:3px 0;font-size:0.72rem;text-align:right;font-weight:700;">${fmt(total)} <span style="color:var(--green);font-weight:600;">(+${fmt(gain)})</span></td>
                </tr>`;
            }).join('');
            return `
                <div style="margin-top:8px;border-top:1px dashed var(--border);padding-top:6px;">
                    <div style="font-size:0.65rem;color:var(--muted);text-transform:uppercase;margin-bottom:5px;font-weight:700;letter-spacing:0.4px;">Prognoza majątku (klasy osobno)</div>
                    <table style="width:100%;border-collapse:collapse;font-size:0.7rem;">
                        <thead>
                            <tr style="border-bottom:1px solid var(--border);color:var(--muted);font-size:0.62rem;">
                                <th style="text-align:left;padding-bottom:3px;">Horyzont</th>
                                <th style="text-align:right;padding-bottom:3px;">Akcje @ ${stockRate.toFixed(1)}%</th>
                                <th style="text-align:right;padding-bottom:3px;">Poż. @ ${loanRatePct.toFixed(1)}%</th>
                                <th style="text-align:right;padding-bottom:3px;">Cash @ ${LIVE_CASH_YIELD_PCT}%</th>
                                <th style="text-align:right;padding-bottom:3px;">Razem</th>
                            </tr>
                        </thead>
                        <tbody>${rows}</tbody>
                    </table>
                    <div style="font-size:0.6rem;color:var(--muted);margin-top:4px;line-height:1.3;">Prosta kapitalizacja - bez wpłat, wypłat i Belki.</div>
                </div>`;
        }

        function buildSnapshotStockRowsHtml(stocks, prevStocks) {
            if (!stocks || !stocks.length) {
                return '<div style="font-size:0.72rem;color:var(--muted);">Brak zapisanych pozycji w tym snapshocie.</div>';
            }
            // Group and sort prevStocks by ticker, ordered by shares descending
            const prevOccurrences = {};
            const sortedPrev = (prevStocks || []).slice().sort((a, b) => (b.shares || 0) - (a.shares || 0));
            sortedPrev.forEach(st => {
                const ticker = st.ticker;
                if (!prevOccurrences[ticker]) {
                    prevOccurrences[ticker] = [];
                }
                prevOccurrences[ticker].push(st);
            });

            // Track current occurrences as we map (also sorted by shares descending)
            const currentCounts = {};

            return stocks
                .slice()
                .sort((a, b) => (b.shares || 0) - (a.shares || 0))
                .map(st => {
                    const ticker = st.ticker;
                    const idx = currentCounts[ticker] || 0;
                    currentCounts[ticker] = idx + 1;
                    
                    const prevList = prevOccurrences[ticker] || [];
                    const prev = prevList[idx] || null;
                    const delta = prev ? (st.pln_value || 0) - (prev.pln_value || 0) : null;
                    const profitPln = st.profit_pln;
                    let extra = '';
                    if (profitPln !== undefined && profitPln !== null && Number.isFinite(profitPln)) {
                        const pSign = profitPln >= 0 ? '+' : '';
                        extra += `<div style="font-size:0.68rem;color:${profitPln >= 0 ? 'var(--green)' : 'var(--red)'};">P/L: ${pSign}${fmt(profitPln)} PLN</div>`;
                    }
                    if (delta !== null) {
                        const dSign = delta >= 0 ? '+' : '';
                        extra += `<div style="font-size:0.68rem;color:${delta >= 0 ? 'var(--green)' : 'var(--red)'};">vs prev: ${dSign}${fmt(delta)} PLN</div>`;
                    }
                    return `<div style="margin-bottom:6px;padding-bottom:4px;border-bottom:1px solid rgba(255,255,255,0.06);">
                        <div style="font-size:0.75rem;font-weight:600;color:var(--text);">${st.ticker} <span style="color:var(--muted);font-weight:400;">${(st.shares || 0).toFixed(4).replace(/0+$/, '').replace(/\.$/, '')} @ ${fmt(st.price || 0)}</span></div>
                        <div style="font-size:0.72rem;color:var(--muted);">${fmt(st.pln_value || 0)} PLN${st.subaccount ? ` · ${st.subaccount}` : ''}</div>
                        ${extra}
                    </div>`;
                }).join('');
        }

        function isoDateOnly(dateStr) {
            return String(dateStr || '').split('T')[0];
        }

        function shiftIsoDate(dateStr, days) {
            const d = new Date(isoDateOnly(dateStr) + 'T12:00:00');
            d.setDate(d.getDate() + days);
            return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        }

        function getLoanValueAtDate(dateStr) {
            if (!dateStr) return 0;
            const dateOnly = isoDateOnly(dateStr);
            const t = calculateStrategy('Person A', dateOnly);
            const a = calculateStrategy('Person B', dateOnly);
            return t.totalVal + a.totalVal;
        }

        function getLoanProfitAtDate(dateStr) {
            if (!dateStr) return 0;
            const dateOnly = isoDateOnly(dateStr);
            const t = calculateStrategy('Person A', dateOnly);
            const a = calculateStrategy('Person B', dateOnly);
            return (t.totalVal + a.totalVal) - (t.totalPrinc + a.totalPrinc);
        }

        function buildMetricComparisonHtml(metricName, snapVal, todayVal, latestVal, prevVal) {
            // Comparison to Latest Snapshot
            const diffLatest = latestVal - snapVal;
            const pctLatest = snapVal > 0 ? (diffLatest / snapVal * 100) : 0;
            const latestSign = diffLatest >= 0 ? '+' : '';
            const latestColor = diffLatest >= 0 ? 'var(--green)' : 'var(--red)';

            let html = `
            <div style="font-size:0.65rem;color:var(--muted);margin-bottom:6px;text-transform:uppercase;border-bottom:1px solid var(--border);padding-bottom:2px;">${metricName} Comparison</div>
            <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;">
                <span style="color:var(--muted);">vs Latest Snap:</span>
                <span style="color:${latestColor};font-weight:700;">${latestSign}${fmt(diffLatest)} PLN (${latestSign}${pctLatest.toFixed(1)}%)</span>
            </div>`;

            // Comparison to Previous Snapshot
            if (prevVal !== undefined && prevVal !== null) {
                const diffPrev = snapVal - prevVal;
                const pctPrev = prevVal > 0 ? (diffPrev / prevVal * 100) : 0;
                const prevSign = diffPrev >= 0 ? '+' : '';
                const prevColor = diffPrev >= 0 ? 'var(--green)' : 'var(--red)';
                html += `
                <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;border-top:1px dashed rgba(255,255,255,0.06);padding-top:4px;margin-top:4px;">
                    <span style="color:var(--muted);">vs Previous Snap:</span>
                    <span style="color:${prevColor};font-weight:700;">${prevSign}${fmt(diffPrev)} PLN (${prevSign}${pctPrev.toFixed(1)}%)</span>
                </div>`;
            } else {
                html += `
                <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;border-top:1px dashed rgba(255,255,255,0.06);padding-top:4px;margin-top:4px;">
                    <span style="color:var(--muted);">vs Previous Snap:</span>
                    <span style="color:var(--muted);">N/A (First Snap)</span>
                </div>`;
            }
            return html;
        }

        function buildXtbTrTooltipHtml(s, prevSnap, fallbackInvestment, liveXtbTr = 0, latestXtbTr = 0, isLatest = false) {
            const brokerValue = getSnapshotBrokerValue(s);
            const prevBroker = prevSnap ? getSnapshotBrokerValue(prevSnap) : 0;
            let header = '';

            // Add comparison to Latest
            const diffLatest = latestXtbTr - brokerValue;
            const pctLatest = brokerValue > 0 ? (diffLatest / brokerValue * 100) : 0;
            const latestSign = diffLatest >= 0 ? '+' : '';
            const latestColor = diffLatest >= 0 ? 'var(--green)' : 'var(--red)';

            header += `<div style="margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid var(--border);">
                <div style="font-size:0.65rem;color:var(--muted);text-transform:uppercase;margin-bottom:4px;">XTB+TR Comparison</div>
                <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;">
                    <span style="color:var(--muted);">vs Latest Snap:</span>
                    <span style="color:${latestColor};font-weight:700;">${latestSign}${fmt(diffLatest)} PLN (${latestSign}${pctLatest.toFixed(1)}%)</span>
                </div>`;

            if (prevSnap) {
                const brokerDelta = brokerValue - prevBroker;
                const sign = brokerDelta >= 0 ? '+' : '';
                const color = brokerDelta >= 0 ? 'var(--green)' : 'var(--red)';
                const pct = prevBroker > 0 ? (brokerDelta / prevBroker * 100) : 0;
                header += `<div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;border-top:1px dashed rgba(255,255,255,0.06);padding-top:4px;margin-top:4px;">
                    <span style="color:var(--muted);">vs Previous Snap:</span>
                    <span style="color:${color};font-weight:700;">${sign}${fmt(brokerDelta)} PLN (${sign}${pct.toFixed(2)}%)</span>
                </div>`;
            } else {
                header += `<div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;border-top:1px dashed rgba(255,255,255,0.06);padding-top:4px;margin-top:4px;">
                    <span style="color:var(--muted);">vs Previous Snap:</span>
                    <span style="color:var(--muted);">N/A (First Snap)</span>
                </div>`;
            }
            header += `</div>`;

            const snapInvestment = s.investment || 0;
            const basis = getSnapshotStocksCostBasis(s);
            if (basis > 0) {
                const dayPL = getSnapshotStocksProfit(s);
                const sign = dayPL >= 0 ? '+' : '';
                const color = dayPL >= 0 ? 'var(--green)' : 'var(--red)';
                const pct = (dayPL / basis * 100);
                const basisNote = snapInvestment <= 0 && fallbackInvestment > 0
                    ? '<div style="font-size:0.65rem;color:var(--yellow);margin-top:2px;">cost basis z biezacego inputu</div>'
                    : '';
                header += `<div style="margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid var(--border);">
                    <div style="font-size:0.65rem;color:var(--muted);text-transform:uppercase;margin-bottom:4px;">Niezrealizowany P/L (MV − koszt, nie vs wczoraj)</div>
                    <div style="color:${color};font-weight:700;font-size:0.82rem;">${sign}${fmt(dayPL)} PLN (${sign}${pct.toFixed(2)}%)</div>
                    ${basisNote}
                </div>`;
            }

            // Total P/L (z Bond) breakdown in stock tooltip
            const snapLoanProfit = typeof getLoanProfitAtDate === 'function' ? getLoanProfitAtDate(s.date) : 0;
            const snapLoanVal = typeof getLoanValueAtDate === 'function' ? getLoanValueAtDate(s.date) : (s.loan || 0);
            const snapLoanPrincipal = Math.max(0, snapLoanVal - snapLoanProfit);
            const loanPct = snapLoanPrincipal > 0 ? (snapLoanProfit / snapLoanPrincipal * 100) : 0;
            const loanSign = snapLoanProfit >= 0 ? '+' : '';
            const loanColor = snapLoanProfit >= 0 ? 'var(--green)' : 'var(--red)';

            const stockBasis = basis > 0 ? basis : (s.investment || fallbackInvestment || 0);
            const stockPL = typeof getSnapshotStocksProfit === 'function' ? getSnapshotStocksProfit(s) : 0;
            const stockPct = stockBasis > 0 ? (stockPL / stockBasis * 100) : 0;
            const stockSign = stockPL >= 0 ? '+' : '';
            const stockColor = stockPL >= 0 ? 'var(--green)' : 'var(--red)';

            const totalPL = snapLoanProfit + stockPL;
            const totalBasis = snapLoanPrincipal + stockBasis;
            const totalPct = totalBasis > 0 ? (totalPL / totalBasis * 100) : 0;
            const totalSign = totalPL >= 0 ? '+' : '';
            const totalColor = totalPL >= 0 ? 'var(--green)' : 'var(--red)';

            header += `<div style="margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid var(--border);">
                <div style="font-size:0.65rem;color:var(--muted);text-transform:uppercase;margin-bottom:5px;font-weight:700;">Total P/L (z Bond)</div>
                <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;">
                    <span style="color:var(--muted);">Bond P/L:</span>
                    <span style="color:${loanColor};font-weight:700;">${loanSign}${fmt(snapLoanProfit)} PLN (${loanSign}${loanPct.toFixed(1)}%)</span>
                </div>
                <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;">
                    <span style="color:var(--muted);">Stock P/L:</span>
                    <span style="color:${stockColor};font-weight:700;">${stockSign}${fmt(stockPL)} PLN (${stockSign}${stockPct.toFixed(1)}%)</span>
                </div>
                <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;border-top:1px dashed rgba(255,255,255,0.06);padding-top:4px;margin-top:2px;">
                    <span style="color:var(--muted);">Total P/L:</span>
                    <span style="color:${totalColor};font-weight:700;">${totalSign}${fmt(totalPL)} PLN (${totalSign}${totalPct.toFixed(1)}%)</span>
                </div>
            </div>`;

            const stocksHtml = buildSnapshotStockRowsHtml(s.stocks, prevSnap?.stocks);
            const liveD = (typeof getInputs === 'function') ? getInputs() : {};
            const freeSection = buildFreeFundsTooltipSectionHtml(getSnapshotFreeFunds(s, liveD, isLatest));
            return `${header}<div style="font-size:0.65rem;color:var(--muted);text-transform:uppercase;margin-bottom:6px;">Stock snapshot this day</div>${stocksHtml}${freeSection}`;
        }

        function updateSnapshotsHistoryHint() {
            const hint = document.getElementById('snapHistoryHint');
            const allSnaps = sanitizeSnapshots(window._allRawSnapshots && window._allRawSnapshots.length ? window._allRawSnapshots : LS('snapshots', []));
            const mode = normalizeSnapshotsMode(window.snapshotsHistoryMode, 'recent7');
            const projected = projectSnapshots(allSnaps, mode);
            const shown = projected.length;
            const total = Math.max(window.snapshotsTotalCount || 0, allSnaps.length, shown);
            const allDailyCount = mode === 'recent7' ? projectSnapshots(allSnaps, 'daily').length : shown;
            const labels = {
                recent7: 'Ostatnie 7 snapshotów (ostatni zapis z każdego dnia)',
                daily: 'Ostatni zapis z każdego dnia',
                weekly: 'Ostatni zapis z każdego tygodnia',
                monthly: 'Ostatni zapis z każdego miesiąca',
                quarterly: 'Ostatni zapis z każdego kwartału',
                yearly: 'Ostatni zapis z każdego roku (Year-over-Year)',
                full: 'Pełna historia'
            };
            if (hint) {
                const range = labels[mode] || labels.recent7;
                hint.textContent = mode === 'recent7'
                    ? `${range} (${shown} z ${allDailyCount} dni / ${total} zapisów). Pełna historia zostaje na dysku. Stock P/L = MV − koszt (niezrealizowany). Δ P/L akcji = zmiana vs poprzedni zapis. Belka = 19% od zysku z pozycji (bez wolnych środków, bez IKE).`
                    : (mode === 'full' || shown >= total
                        ? `${range}: ${shown} zapisów. Stock P/L = wartość pozycji − koszt nabycia (niezrealizowany, nie vs wczoraj). Δ P/L akcji = zmiana tego niezrealizowanego. Saldo XTB+TR to equity konta, nie P/L. Zrealizowany + dywidendy: karta P/L i Analytics. Belka = 19% od niezrealizowanego zysku z pozycji (bez wolnych środków, bez IKE).`
                        : `${range} (${shown} z ${total}). Pełna historia zostaje na dysku. Stock P/L = MV − koszt (niezrealizowany). Δ P/L akcji = zmiana vs poprzedni zapis. Belka = 19% od zysku z pozycji (bez wolnych środków, bez IKE).`);
            }
            document.querySelectorAll('.snap-view-switch [data-snap-view]').forEach((btn) => {
                const active = btn.getAttribute('data-snap-view') === mode;
                btn.classList.toggle('active', active);
                btn.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
        }

        // --- AI recon snapshots (missing closes) ---------------------------------
        // Read-only overlay fed by /api/nw_recon. Never merged into _allRawSnapshots,
        // so edits/saves never touch these entries (they stay out of app_state.json).
        const RECON_VIS_KEY = 'reconVisible';

        function reconIsVisible() {
            try { return localStorage.getItem(RECON_VIS_KEY) !== '0'; } catch (e) { return true; }
        }

        function setReconVisible(visible) {
            try { localStorage.setItem(RECON_VIS_KEY, visible ? '1' : '0'); } catch (e) { /* ignore */ }
            renderReconSnapshots();
        }
        window.setReconVisible = setReconVisible;

        function reconFmt(v) {
            return Number(v || 0).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }

        function nearestSnapshotBefore(dateStr) {
            const all = (window._allRawSnapshots && window._allRawSnapshots.length)
                ? window._allRawSnapshots : LS('snapshots', []);
            const day = String(dateStr).slice(0, 10);
            let best = null;
            (all || []).forEach((s) => {
                if (!s || !s.date || s.ai_generated) return;
                // compare against an older DAY, not an intraday entry of the same day
                if (String(s.date).slice(0, 10) >= day) return;
                if (!best || String(s.date) > String(best.date)) best = s;
            });
            return best;
        }

        function renderReconSnapshots() {
            const card = document.getElementById('reconCard');
            const body = document.getElementById('reconBody');
            const meta = document.getElementById('reconMeta');
            const toggle = document.getElementById('reconVisibleToggle');
            if (!card || !body) return;
            const data = window._reconData;
            if (!data || !Array.isArray(data.days) || data.days.length === 0) {
                card.style.display = 'none';
                return;
            }
            card.style.display = '';
            if (toggle) toggle.checked = reconIsVisible();
            const notice = document.getElementById('reconNotice');
            if (notice) {
                notice.style.display = '';
                notice.innerHTML = `<i class="ph ph-robot" style="color:var(--purple);"></i> <strong>${data.days.length} dni bez zapisanego zamkniecia</strong> uzupelnione przez AI (${reconIsVisible() ? 'widoczne' : 'ukryte'} ponizej). <a href="#reconCard" style="color:var(--purple);font-weight:700;">Przejdz do wpisow AI</a> - przelacznik "Pokaz snapshoty AI".`;
            }
            if (!reconIsVisible()) {
                body.innerHTML = '<div style="font-size:0.78rem;color:var(--muted);">Snapshoty AI sa ukryte. Przelacznik powyzej je pokaze.</div>';
                if (meta) meta.textContent = '';
                return;
            }
            const rows = data.days.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
            let html = '<table><thead><tr>'
                + '<th style="width:130px;">Data</th>'
                + '<th style="width:40px;text-align:center;">AI</th>'
                + '<th style="text-align:right;">Net Worth</th>'
                + '<th style="text-align:right;">Δ vs poprzedni</th>'
                + '<th style="text-align:right;">Bond</th>'
                + '<th style="text-align:right;">Cash</th>'
                + '<th style="text-align:right;">XTB</th>'
                + '<th style="text-align:center;width:80px;">Pewnosc</th>'
                + '<th>Uwagi</th>'
                + '</tr></thead><tbody>';
            rows.forEach((s) => {
                const dt = new Date(s.date);
                const label = dt.toLocaleDateString('pl-PL');
                const prev = nearestSnapshotBefore(s.date);
                let deltaHtml = '-';
                if (prev && Number.isFinite(prev.total)) {
                    const diff = s.total - prev.total;
                    const pct = prev.total ? diff / prev.total * 100 : 0;
                    const color = diff >= 0 ? 'var(--green)' : 'var(--red)';
                    deltaHtml = `<span style="color:${color};font-weight:700;">${diff >= 0 ? '+' : ''}${reconFmt(diff)}</span>`
                        + `<div style="font-size:0.68rem;color:var(--muted);">${diff >= 0 ? '+' : ''}${pct.toFixed(2)}% vs ${new Date(prev.date).toLocaleDateString('pl-PL')}</div>`;
                }
                const conf = s.recon_confidence === 'high' ? 'wysoka' : (s.recon_confidence === 'medium' ? 'srednia' : 'niska');
                const confColor = s.recon_confidence === 'high' ? 'var(--green)' : 'var(--yellow)';
                const src = s.recon_sources || {};
                const tip = [
                    'holdings: ' + (src.holdings || '-'),
                    'cash: ' + (src.cash || '-'),
                    'prices: ' + (src.prices || '-'),
                    'fx: ' + (src.fx || '-'),
                    'Bond: ' + (src.dadbond || '-')
                ].join(' | ');
                html += '<tr style="background:rgba(167,139,250,0.05);">'
                    + `<td style="font-weight:600;border-left:3px solid rgba(167,139,250,0.6);padding-left:8px;">${label}<div style="font-size:0.68rem;color:var(--muted);">${String(s.date).slice(11, 16)}</div></td>`
                    + '<td style="text-align:center;"><span style="font-size:0.6rem;background:rgba(167,139,250,0.15);border:1px solid rgba(167,139,250,0.35);color:var(--purple);padding:1px 5px;border-radius:4px;font-weight:800;" title="Wpis odtworzony przez AI, nie zapis brokera">AI</span></td>'
                    + `<td style="text-align:right;font-weight:700;">${reconFmt(s.total)}</td>`
                    + `<td style="text-align:right;">${deltaHtml}</td>`
                    + `<td style="text-align:right;">${reconFmt(s.loan)}</td>`
                    + `<td style="text-align:right;">${reconFmt(s.cash)}</td>`
                    + `<td style="text-align:right;">${reconFmt(s.xtb)}</td>`
                    + `<td style="text-align:center;color:${confColor};font-weight:600;font-size:0.75rem;">${conf}</td>`
                    + `<td style="font-size:0.72rem;color:var(--muted);cursor:help;" title="${String(tip).replace(/"/g, '&quot;')}">${s.recon_note || ''}</td>`
                    + '</tr>';
            });
            html += '</tbody></table>';
            body.innerHTML = html;
            if (meta) {
                const gen = data.generated ? new Date(data.generated).toLocaleString('pl-PL') : '-';
                const sc = data.self_check && data.self_check.rows
                    ? data.self_check.rows.filter((r) => typeof r.diff_pln === 'number')
                    : [];
                let extra = '';
                if (sc.length) {
                    const abs = sc.map((r) => Math.abs(r.diff_pln)).sort((a, b) => a - b);
                    const med = abs[Math.floor(abs.length / 2)];
                    extra = ` Kontrola na ${sc.length} zapisanych zamknieciach: mediana ${reconFmt(med)} PLN, max ${reconFmt(abs[abs.length - 1])} PLN.`;
                }
                meta.innerHTML = `Wygenerowano ${gen}. ${data.days_count} dni.${extra} Metoda: ${data.method || '-'}.`;
            }
        }
        window.renderReconSnapshots = renderReconSnapshots;

        async function loadReconSnapshots(force) {
            if (!window.location.protocol.startsWith('http')) return null;
            if (window._reconData && !force) {
                renderReconSnapshots();
                return window._reconData;
            }
            try {
                const data = await fetchJson('/api/nw_recon?t=' + Date.now(), {}, 15000);
                if (data && Array.isArray(data.days)) {
                    window._reconData = data;
                    renderReconSnapshots();
                    return data;
                }
            } catch (e) {
                console.warn('Recon snapshots load failed:', e && e.message);
            }
            return null;
        }
        window.loadReconSnapshots = loadReconSnapshots;

        let _fullSnapshotsPromise = null;
        async function ensureFullSnapshots() {
            if (window._fullSnapshotsLoaded) return getCachedSnapshots();
            if (!window.location.protocol.startsWith('http')) {
                window._fullSnapshotsLoaded = true;
                return getCachedSnapshots();
            }
            if (_fullSnapshotsPromise) return _fullSnapshotsPromise;
            _fullSnapshotsPromise = (async () => {
                try {
                    const serverState = await loadPersistedAppState('full');
                    if (serverState && Array.isArray(serverState.snapshots)) {
                        const fullSnaps = sanitizeSnapshots(serverState.snapshots);
                        _setAllRawSnapshots(fullSnaps, true);
                        SS('snapshots', fullSnaps);
                        invalidateSnapshotsCache();
                        window._heroSimCacheKey = null; window._heroSimCache = null;
                        window._growthTopCacheKey = null;
                        if (isSnapHistoryVisible()) {
                            try { renderSnapshots(); } catch (err) {}
                        } else {
                            window._snapHistoryNeedsRefresh = true;
                        }
                        if (isMainTabVisible('tab-main-analytics')) {
                            if (typeof updateCharts === 'function' && netWorthChart) {
                                try { updateCharts(); } catch (err) {}
                            }
                            if (typeof loadPerformanceAnalytics === 'function') {
                                try { loadPerformanceAnalytics(); } catch (err) {}
                            }
                        } else {
                            window._analyticsNeedsRefresh = true;
                        }
                        if (typeof renderAssetEarningsTile === 'function' && window._lastCalculatedD) {
                            try {
                                renderAssetEarningsTile(window._lastCalculatedD, window._lastLiveStocks || null, window._lastIdleCash || 0);
                            } catch (err) {}
                        }
                        return fullSnaps;
                    }
                } catch (e) {
                    console.warn('Full snapshots fetch failed:', e);
                } finally {
                    _fullSnapshotsPromise = null;
                }
                return getCachedSnapshots();
            })();
            return _fullSnapshotsPromise;
        }
        window.ensureFullSnapshots = ensureFullSnapshots;

        async function backfillFullSnapshots() {
            return ensureFullSnapshots();
        }

        async function setSnapshotHistoryMode(mode) {
            const next = normalizeSnapshotsMode(mode, 'recent7');
            const view = next === 'full' ? 'daily' : next;
            window.snapshotsHistoryMode = view;
            try { localStorage.setItem('snapshotsHistoryMode', view); } catch (e) { /* ignore */ }
            updateSnapshotsHistoryHint();
            renderSnapshots();
            if (typeof updateCharts === 'function' && netWorthChart) {
                try { updateCharts(); } catch (err) { console.warn('updateCharts error:', err); }
            }

            backfillFullSnapshots();
        }

        async function loadFullSnapshotHistory() {
            return setSnapshotHistoryMode('daily');
        }

        async function collapseSnapshotHistory() {
            return setSnapshotHistoryMode('monthly');
        }

        window.setSnapshotHistoryMode = setSnapshotHistoryMode;
        window.loadFullSnapshotHistory = loadFullSnapshotHistory;
        window.collapseSnapshotHistory = collapseSnapshotHistory;

        function snapCompareCash(s) {
            return (s.cash || 0) + (s.cash_usd ? s.cash_usd * (s.usdpln || 1) : 0) + (s.cash_eur ? s.cash_eur * (s.eurpln || 1) : 0);
        }

        function populateSnapshotCompare(allSnaps) {
            const selA = document.getElementById('snapCompareA');
            const selB = document.getElementById('snapCompareB');
            if (!selA || !selB) return;
            const sorted = (allSnaps || []).slice().sort((x, y) => new Date(y.date) - new Date(x.date));
            const opts = sorted.map(s => {
                const dt = new Date(s.date);
                return {
                    date: s.date,
                    label: dt.toLocaleDateString('pl-PL') + ' ' + dt.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
                };
            });
            const prevA = selA.value, prevB = selB.value;
            const html = opts.map(o => `<option value="${o.date}">${o.label}</option>`).join('');
            selA.innerHTML = html;
            selB.innerHTML = html;
            if (opts.length > 0) selA.value = opts.some(o => o.date === prevA) ? prevA : opts[0].date;
            if (opts.length > 1) selB.value = opts.some(o => o.date === prevB) ? prevB : opts[1].date;
            renderSnapshotCompare();
        }

        function renderSnapshotCompare() {
            const box = document.getElementById('snapCompareResult');
            if (!box) return;
            const selA = document.getElementById('snapCompareA');
            const selB = document.getElementById('snapCompareB');
            const allSnaps = sanitizeSnapshots(window._allRawSnapshots && window._allRawSnapshots.length ? window._allRawSnapshots : LS('snapshots', []));
            const a = allSnaps.find(s => s.date === (selA && selA.value));
            const b = allSnaps.find(s => s.date === (selB && selB.value));
            if (!a || !b) {
                box.innerHTML = '<span style="color:var(--muted);font-size:0.78rem;">Wybierz dwa snapshoty do porównania.</span>';
                return;
            }
            const days = Math.round((new Date(a.date) - new Date(b.date)) / 86400000);
            const rows = [
                ['Net Worth', a.total || 0, b.total || 0],
                ['XTB+TR', getSnapshotBrokerValue(a), getSnapshotBrokerValue(b)],
                ['Bond', getLoanValueAtDate(a.date), getLoanValueAtDate(b.date)],
                ['Gotówka', snapCompareCash(a), snapCompareCash(b)],
                ['Niezreal. P/L', getSnapshotStocksProfit(a), getSnapshotStocksProfit(b)]
            ];
            let html = '<table style="font-size:0.78rem;"><thead><tr><th>Składnik</th><th>A (nowszy wybór)</th>'
                + '<th>B</th><th>Δ A−B' + (days !== 0 ? ' (' + days + ' dni)' : '') + '</th></tr></thead><tbody>';
            rows.forEach(r => {
                const diff = (r[1] || 0) - (r[2] || 0);
                const cls = diff > 0 ? 'var(--green)' : (diff < 0 ? 'var(--red)' : 'var(--muted)');
                html += `<tr><td style="color:var(--muted);">${r[0]}</td><td>${fmt(r[1] || 0)}</td>`
                    + `<td>${fmt(r[2] || 0)}</td>`
                    + `<td style="color:${cls};font-weight:700;">${diff >= 0 ? '+' : ''}${fmt(diff)}</td></tr>`;
            });
            box.innerHTML = html + '</tbody></table>';
        }
        window.renderSnapshotCompare = renderSnapshotCompare;

        function renderSnapshots() {
            updateSnapshotsHistoryHint();
            const allSnaps = getCachedSnapshots();
            if (allSnaps.length === 0) {
                document.getElementById('snapHistory').innerHTML = '<p style="color:var(--muted);font-size:0.85rem;">Brak zapisanych snapshotów. Click the button above to save your first.</p>';
                populateSnapshotCompare([]);
                return;
            }

            const mode = normalizeSnapshotsMode(window.snapshotsHistoryMode, 'recent7');
            const projectionMode = mode === 'recent7' ? 'daily' : mode;
            const projected = projectSnapshots(allSnaps, projectionMode);
            if (projected.length === 0) {
                document.getElementById('snapHistory').innerHTML = '<p style="color:var(--muted);font-size:0.85rem;">Brak zapisanych snapshotów dla wybranego widoku.</p>';
                populateSnapshotCompare(allSnaps);
                return;
            }

            // Map each projected snapshot to its index in allSnaps (origIdx)
            // Sort snapshots from newest to oldest
            const displayList = projected
                .map((s) => {
                    const origIdx = allSnaps.findIndex(x => x.date === s.date);
                    return { s, origIdx: origIdx >= 0 ? origIdx : 0 };
                })
                .sort((a, b) => new Date(b.s.date) - new Date(a.s.date));
            const visibleList = mode === 'recent7' ? displayList.slice(0, 7) : displayList;
            const fallbackInvestment = parseFloat(document.getElementById('in-investment')?.value) || 0;
            
            // USE LATEST SAVED SNAPSHOT FOR HOVER COMPARISON
            const latestSnap = displayList[0].s;
            const referenceTotal = latestSnap.total;

            const d = getInputs();
            const usdPLN = d.usd * d.usdpln, eurPLN = d.eur * d.eurpln, plnPLN = d.pln, trPLN = d.tr;
            const cashEurPLN = d.cash_eur * d.eurpln;
            const cashUsdPLN = (d.cash_usd || 0) * d.usdpln;
            
            const totalXTB = getXtbValuation(d).total;
            const totalTR = trPLN + trCalibOffset;
            const liveXtbTr = totalXTB + totalTR;
            const liveLoan = getLoanValueAtDate(todayStr());
            const liveCash = d.cash + cashEurPLN + cashUsdPLN;
            const liveNetWorth = liveCash + liveLoan + liveXtbTr;

            const latestNetWorth = latestSnap.total;
            const latestLoan = getLoanValueAtDate(latestSnap.date);
            const latestXtbTr = latestSnap.xtb + (latestSnap.tr || 0);
            const latestCash = latestSnap.cash + (latestSnap.cash_usd ? latestSnap.cash_usd * (latestSnap.usdpln || 1) : 0) + (latestSnap.cash_eur ? latestSnap.cash_eur * (latestSnap.eurpln || 1) : 0);

            let html = '<table><thead><tr>'
                + '<th class="snap-col-date">Data</th>'
                + '<th class="snap-col-nw">Net Worth</th>'
                + '<th class="snap-col-delta">Δ Change</th>'
                + '<th class="snap-col-loan" title="Bond (bez podatku Belki)">Bond</th>'
                + '<th class="snap-col-pl">Niezreal. P/L</th>'
                + '<th class="snap-col-cash">Cash</th>'
                + '<th class="snap-col-holdings">Holdings</th>'
                + '<th class="snap-col-return" style="text-align:center;width:95px;" title="Oczekiwany zwrot portfela akcji (CAPM).">Akcje %</th>'
                + '<th class="snap-col-actions"></th>'
                + '</tr></thead><tbody>';
            
            visibleList.forEach((item, ri) => {
                const s = item.s;
                const i = item.origIdx;
                const dt = new Date(s.date);
                const snapYield = getSnapshotStocksExpectedYield(s);
                const snapStocksBase = getSnapshotStocksValue(s);
                const snapLoanRatePct = getLoanRatePct();
                const dateStr = dt.toLocaleDateString('pl-PL') + ' ' + dt.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
                let delta = '-', deltaCls = '', deltaDetails = '';
                
                // Δ Change from previous (older) snapshot in the display list
                if (ri < displayList.length - 1) {
                    const prev = displayList[ri + 1].s;
                    const diff = s.total - prev.total;
                    const diffPct = prev.total > 0 ? (diff / prev.total * 100) : 0;
                    deltaCls = diff >= 0 ? 'text-green' : 'text-red';
                    
                    delta = `<div style="font-weight:700;">${diff >= 0 ? '+' : ''}${fmt(diff)} PLN</div>
                             <div style="font-size:0.7rem; opacity:0.85;">(${diff >= 0 ? '+' : ''}${diffPct.toFixed(1)}%)</div>`;

                    const snapCashTotal = s.cash + (s.cash_usd ? s.cash_usd * (s.usdpln || 1) : 0) + (s.cash_eur ? s.cash_eur * (s.eurpln || 1) : 0);
                    const prevCashTotal = prev.cash + (prev.cash_usd ? prev.cash_usd * (prev.usdpln || 1) : 0) + (prev.cash_eur ? prev.cash_eur * (prev.eurpln || 1) : 0);

                    const diffBroker = getSnapshotBrokerValue(s) - getSnapshotBrokerValue(prev);
                    const diffLoan = getLoanValueAtDate(s.date) - getLoanValueAtDate(prev.date);
                    const diffCash = snapCashTotal - prevCashTotal;

                    const snapProfit = getSnapshotStocksProfit(s);
                    const prevProfit = getSnapshotStocksProfit(prev);
                    const diffProfit = snapProfit - prevProfit;

                    deltaDetails = `<div class="monthly-breakdown" style="font-size:0.68rem; color:var(--muted); margin-top:4px; line-height:1.3; text-align:left; border-top:1px dashed rgba(255,255,255,0.06); padding-top:4px; display:inline-block; min-width:110px;">
                        <span style="color:var(--primary); font-weight:600;">Δ P/L akcji:</span> ${diffProfit >= 0 ? '+' : ''}${fmt(diffProfit)} PLN<br>
                        <span style="color:var(--muted); font-weight:600;">Δ saldo XTB+TR:</span> ${diffBroker >= 0 ? '+' : ''}${fmt(diffBroker)} PLN<br>
                        <span style="color:var(--green); font-weight:600;">Pożyczka:</span> ${diffLoan >= 0 ? '+' : ''}${fmt(diffLoan)} PLN<br>
                        <span style="color:var(--cyan); font-weight:600;">Gotówka:</span> ${diffCash >= 0 ? '+' : ''}${fmt(diffCash)} PLN
                    </div>`;
                }

                const prevSnap = (ri < displayList.length - 1) ? displayList[ri + 1].s : null;

                const prevNetWorth = prevSnap ? prevSnap.total : null;
                const prevLoan = prevSnap ? getLoanValueAtDate(prevSnap.date) : null;
                const prevXtbTr = prevSnap ? prevSnap.xtb + (prevSnap.tr || 0) : null;
                const prevCash = prevSnap ? prevSnap.cash + (prevSnap.cash_usd ? prevSnap.cash_usd * (prevSnap.usdpln || 1) : 0) + (prevSnap.cash_eur ? prevSnap.cash_eur * (prevSnap.eurpln || 1) : 0) : null;

                const snapNetWorth = s.total;
                const snapLoan = getLoanValueAtDate(s.date);
                const snapXtbTr = s.xtb + (s.tr || 0);
                const snapCash = s.cash + (s.cash_usd ? s.cash_usd * (s.usdpln || 1) : 0) + (s.cash_eur ? s.cash_eur * (s.eurpln || 1) : 0);

                let stockDetail = '-';
                if (s.stocks && s.stocks.length > 0) {
                    const summary = s.stocks.map(st => `${st.ticker}: ${st.shares.toFixed(4)} @ ${st.price.toFixed(2)} = ${fmt(st.pln_value)} PLN`).join('\n');
                    stockDetail = `<span style="cursor:help;border-bottom:1px dotted var(--muted);" title="${summary}">${s.stocks.length} pozycji</span>`;
                }

                const prevTotal = (ri < displayList.length - 1) ? displayList[ri + 1].s.total : null;
                const snapRate = s.expected_return !== undefined && s.expected_return !== null && s.expected_return !== '' ? parseFloat(s.expected_return) : null;
                const displayRate = snapRate !== null ? snapRate : snapYield;
                const isDefault = snapRate === null;
                    
                    const projectionYears = [1, 2, 3, 4, 5, 10, 15, 20, 25, 30];
                    let projectionRows = '';
                    const startYear = dt.getFullYear();
                    
                    projectionYears.forEach(y => {
                        const projectedVal = snapStocksBase * Math.pow(1 + displayRate / 100, y);
                        const gain = projectedVal - snapStocksBase;
                        projectionRows += `
                            <tr style="border-bottom:1px solid rgba(255,255,255,0.03);">
                                <td style="padding:4px 0;font-size:0.75rem;color:var(--text);font-weight:600;">+${y}Y (${startYear + y})</td>
                                <td style="padding:4px 0;font-size:0.75rem;text-align:right;font-weight:700;color:var(--text);">${fmt(projectedVal)}</td>
                                <td style="padding:4px 0;font-size:0.75rem;text-align:right;color:var(--green);font-weight:600;">+${fmt(gain)}</td>
                            </tr>`;
                    });

                    const tooltipTitle = isDefault
                        ? `Projekcja akcji (CAPM ${snapYield.toFixed(2)}%)`
                        : `Projekcja akcji @ ${displayRate.toFixed(2)}%`;

                    let timeframeLabel = '';
                    const tf = s.expected_return_timeframe;
                    if (tf === 5 || tf === '5') timeframeLabel = '5 lat';
                    else if (tf === 10 || tf === '10') timeframeLabel = '10 lat';
                    else if (tf === 15 || tf === '15') timeframeLabel = '15 lat';
                    else if (tf === 'calc') timeframeLabel = 'Calc';
                    else if (tf === 'custom') timeframeLabel = 'Custom';
                    else {
                        const g5 = parseFloat(localStorage.getItem('expected_growth_5') || "5.50");
                        const g10 = parseFloat(localStorage.getItem('expected_growth_10') || "8.30");
                        const g15 = parseFloat(localStorage.getItem('expected_growth_15') || "9.00");
                        if (snapRate !== null) {
                            if (Math.abs(snapRate - g5) < 0.01) timeframeLabel = '5 lat';
                            else if (Math.abs(snapRate - g10) < 0.01) timeframeLabel = '10 lat';
                            else if (Math.abs(snapRate - g15) < 0.01) timeframeLabel = '15 lat';
                            else if (Math.abs(snapRate - snapYield) < 0.01) timeframeLabel = 'Calc';
                            else timeframeLabel = 'Custom';
                        }
                    }
                    const tfBadge = timeframeLabel ? `<span style="font-size:0.55rem;background:rgba(167,139,250,0.1);border:1px solid rgba(167,139,250,0.25);padding:1px 3px;border-radius:3px;color:var(--purple);font-weight:600;margin-left:2px;display:inline-block;vertical-align:middle;" title="Horyzont czasowy: ${timeframeLabel}">${timeframeLabel}</span>` : '';

                    const returnHtml = `
                        <td class="snap-col-return" style="text-align:center;">
                            <div class="snap-tooltip-container" style="border-bottom:none;cursor:default;display:inline-block;overflow:visible;">
                                <div style="display:flex;align-items:center;gap:3px;justify-content:center;">
                                    <input type="number" 
                                           class="snap-exp-return-input"
                                           data-idx="${i}" 
                                           value="${snapRate !== null ? snapRate.toFixed(2) : ''}" 
                                           placeholder="${snapYield.toFixed(2)}" 
                                           step="0.01" 
                                           oninput="handleExpectedReturnInput(${i}, this.value)"
                                           onchange="updateSingleSnapshotExpectedReturn(${i}, this.value)"
                                           onblur="if(this.value) this.value = parseFloat(this.value).toFixed(2)">
                                    <span style="font-size:0.8rem;color:var(--muted);margin-right:1px;">%</span>
                                    ${tfBadge}
                                    <button type="button" 
                                            class="btn" 
                                            onclick="updateSingleSnapshotExpectedReturn(${i}, document.querySelector('.snap-exp-return-input[data-idx=\\'${i}\\']').value)" 
                                            style="background:rgba(16,185,129,0.18); border:1px solid rgba(16,185,129,0.35); color:var(--green); font-size:0.65rem; padding:2px 5px; border-radius:4px; cursor:pointer; outline:none; display:flex; align-items:center; justify-content:center; height:18px; margin-left:2px;" 
                                            title="Zapisz oczekiwaną stopę zwrotu akcji">
                                        <i class="ph ph-check"></i>
                                    </button>
                                </div>
                                <div style="font-size:0.62rem; color:var(--muted); margin-top:2px; text-align:center;line-height:1.3;">
                                    <span style="cursor:pointer; text-decoration:underline; color:var(--purple);" 
                                          title="CAPM z wag beta spółek w tym snapshocie (tylko akcje)"
                                          onclick="document.querySelector('.snap-exp-return-input[data-idx=\\'${i}\\']').value = '${snapYield.toFixed(2)}'; updateSingleSnapshotExpectedReturn(${i}, '${snapYield.toFixed(2)}');">
                                        CAPM: ${snapYield.toFixed(2)}%
                                    </span>
                                    <div style="font-size:0.58rem;opacity:0.85;margin-top:2px;">Bond: ${snapLoanRatePct.toFixed(2)}%</div>
                                </div>
                                <div class="snap-tooltip snap-tooltip-wide" style="text-align:left;padding:12px;min-width:260px;z-index:9999;">
                                    <div class="snap-tooltip-title" style="font-size:0.65rem;color:var(--muted);margin-bottom:6px;text-transform:uppercase;border-bottom:1px solid var(--border);padding-bottom:4px;font-weight:700;letter-spacing:0.5px;">
                                        ${tooltipTitle}
                                    </div>
                                    <table style="width:100%;border-collapse:collapse;margin-top:4px;">
                                        <thead>
                                            <tr style="border-bottom:1px solid var(--border);">
                                                <th style="text-align:left;font-size:0.65rem;color:var(--muted);padding-bottom:4px;text-transform:uppercase;">Year</th>
                                                <th style="text-align:right;font-size:0.65rem;color:var(--muted);padding-bottom:4px;text-transform:uppercase;">Projected</th>
                                                <th style="text-align:right;font-size:0.65rem;color:var(--muted);padding-bottom:4px;text-transform:uppercase;">Gain</th>
                                            </tr>
                                        </thead>
                                        <tbody class="snap-tooltip-body">
                                            ${projectionRows}
                                        </tbody>
                                    </table>
                                    <div style="font-size:0.62rem;color:var(--muted);margin-top:6px;border-top:1px dashed rgba(255,255,255,0.08);padding-top:5px;line-height:1.35;">
                                        Baza: ${fmt(snapStocksBase)} PLN akcji · nie obejmuje pożyczki (${fmt(s.loan)} PLN @ ${snapLoanRatePct.toFixed(2)}%)
                                    </div>
                                    <div class="snap-tooltip-helper" style="font-size:0.65rem;color:var(--yellow);margin-top:8px;border-top:1px dashed rgba(255,255,255,0.1);padding-top:6px;white-space:normal;line-height:1.2;display:${isDefault ? 'block' : 'none'};">
                                        💡 Wpisz stopę zwrotu akcji lub kliknij CAPM.
                                    </div>
                                </div>
                            </div>
                        </td>`;

                    const snapWorking = Math.max(0, snapNetWorth - snapCash);
                    const snapFxFee = getSnapshotXtbFxFee(s);
                    const snapBelkaTax = getSnapshotBelkaTax(s);
                    const snapRealNet = (s.total || 0) - snapFxFee - snapBelkaTax;
                    const isReconstructed = String(s.xtb_source || '').includes('ANTIGRAVITY') || s.generated_by === 'antigravity';
                    const sourceBadge = isReconstructed 
                        ? ` <span style="display:inline-block;font-size:0.6rem;padding:1px 4px;border-radius:3px;background:rgba(59,130,246,0.15);color:#60a5fa;border:1px solid rgba(59,130,246,0.3);vertical-align:middle;margin-left:3px;" title="Wygenerowane przez Antigravity (${s.xtb_source || 'Reconstructed'})">[AI]</span>` 
                        : '';

                    html += `<tr class="monthly-row">
                        <td class="snap-col-date" style="white-space:nowrap;">${dateStr}${sourceBadge}</td>
                        <td class="snap-col-nw">
                            <div class="snap-tooltip-container">
                                <strong>${fmt(s.total)} PLN</strong>
                                <div style="font-size:0.7rem; color:var(--muted); font-weight:500; margin-top:2px; line-height:1.3;" title="Net Net Worth (po prowizji FX XTB -${fmt(snapFxFee)} PLN i podatku Belki -${fmt(snapBelkaTax)} PLN)">Net Net Worth: <span style="font-weight:600; color:var(--muted);">${fmt(snapRealNet)} PLN</span></div>
                                ${buildSnapshotWorkingBreakdownHtml(s)}
                                <div class="snap-tooltip" style="text-align: left; padding: 12px; min-width: 240px;">
                                    ${buildMetricComparisonHtml('Net Worth', snapNetWorth, liveNetWorth, latestNetWorth, prevNetWorth)}
                                    ${buildSnapshotMoneyEarnedHtml(s, prevSnap, ri, fallbackInvestment)}
                                    ${buildSnapshotRealBreakdownHtml(s)}
                                    ${buildSnapshotNetWorthCostHtml(s)}
                                    ${buildSnapshotForecastHtml(s)}
                                    ${(() => {
                                        const totalCash = s.cash + (s.cash_usd ? s.cash_usd * (s.usdpln || 1) : 0) + (s.cash_eur ? s.cash_eur * (s.eurpln || 1) : 0);
                                        const totalLoan = s.loan || 0;
                                        const totalStocks = (s.xtb || 0) + (s.tr || 0);
                                        const totalAll = s.total || (totalCash + totalLoan + totalStocks);
                                        
                                        const cashPct = totalAll > 0 ? (totalCash / totalAll * 100) : 0;
                                        const loanPct = totalAll > 0 ? (totalLoan / totalAll * 100) : 0;
                                        const stocksPct = totalAll > 0 ? (totalStocks / totalAll * 100) : 0;
                                        const safePct = cashPct + loanPct;
                                        const aggrPct = stocksPct;
                                        
                                        return `
                                        <div style="margin: 10px 0 6px 0; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 8px;">
                                            <div style="font-size:0.65rem;color:var(--muted);text-transform:uppercase;margin-bottom:6px;font-weight:700;letter-spacing:0.5px;">Asset Breakdown & Barbell</div>
                                            <div style="display:flex; height:6px; border-radius:3px; overflow:hidden; background:rgba(255,255,255,0.1); margin-bottom:6px;">
                                                <div style="width:${cashPct}%; background:var(--cyan);" title="Cash: ${cashPct.toFixed(1)}%"></div>
                                                <div style="width:${loanPct}%; background:var(--green);" title="Private Loan: ${loanPct.toFixed(1)}%"></div>
                                                <div style="width:${stocksPct}%; background:var(--primary);" title="Stocks: ${stocksPct.toFixed(1)}%"></div>
                                            </div>
                                            <div style="font-size:0.65rem; display:flex; flex-direction:column; gap:2px; color:var(--muted);">
                                                <div style="display:flex; justify-content:space-between;"><span>Cash:</span><span style="color:var(--cyan);font-weight:600;">${cashPct.toFixed(1)}%</span></div>
                                                <div style="display:flex; justify-content:space-between;"><span>Private Loan:</span><span style="color:var(--green);font-weight:600;">${loanPct.toFixed(1)}%</span></div>
                                                <div style="display:flex; justify-content:space-between;"><span>Stocks:</span><span style="color:var(--primary);font-weight:600;">${stocksPct.toFixed(1)}%</span></div>
                                            </div>
                                            <div style="border-top:1px dashed rgba(255,255,255,0.06); margin-top:6px; padding-top:6px; font-size:0.68rem; display:flex; justify-content:space-between; font-weight:700;">
                                                <span style="color:var(--green);">Safe: ${safePct.toFixed(1)}%</span>
                                                <span style="color:var(--yellow);">Aggressive: ${aggrPct.toFixed(1)}%</span>
                                            </div>
                                        </div>
                                        `;
                                    })()}
                                </div>
                            </div>
                        </td>
                        <td class="snap-col-delta ${deltaCls}">${delta}${deltaDetails}</td>
                        <td class="snap-col-loan">
                            <div class="snap-tooltip-container">
                                <strong>${fmt(getLoanValueAtDate(s.date))} PLN</strong>
                                ${(() => {
                                    const snapLoanProfit = getLoanProfitAtDate(s.date);
                                    const prevLoanProfit = prevSnap ? getLoanProfitAtDate(prevSnap.date) : null;
                                    const loanInterestSincePrev = prevLoanProfit !== null ? Math.max(0, snapLoanProfit - prevLoanProfit) : null;
                                    if (loanInterestSincePrev !== null && loanInterestSincePrev > 0) {
                                        const daysDiff = Math.max(1, Math.round((new Date(s.date) - new Date(prevSnap.date)) / (1000 * 3600 * 24)));
                                        return `<div style="font-size:0.68rem; color:var(--green); font-weight:500; margin-top:2px;" title="Nominalne odsetki z pożyczki bez inflacji od poprzedniego snapshotu (${daysDiff} dni @ 7%), które można było wypłacić">wypłata od poprz.: +${fmt(loanInterestSincePrev)} PLN</div>`;
                                    }
                                    return `<div style="font-size:0.68rem; color:var(--muted); font-weight:500; margin-top:2px;" title="Skumulowane odsetki nominalne pożyczki">odsetki: +${fmt(snapLoanProfit)} PLN</div>`;
                                })()}
                                <div class="snap-tooltip" style="text-align: left; padding: 10px; min-width: 240px;">
                                    ${(() => {
                                        const snapLoanProfit = getLoanProfitAtDate(s.date);
                                        const prevLoanProfit = prevSnap ? getLoanProfitAtDate(prevSnap.date) : null;
                                        const latestLoanProfit = getLoanProfitAtDate(latestSnap.date);
                                        const liveLoanProfit = getLoanProfitAtDate(document.getElementById('eval-date')?.value || todayStr());
                                        const snapLoanVal = getLoanValueAtDate(s.date);
                                        const snapLoanPrincipal = snapLoanVal - snapLoanProfit;
                                        const loanRate = getLoanRate();
                                        const snapMonthlyGain = snapLoanVal * loanRate / 12;
  
                                        const diffTodayProfit = liveLoanProfit - snapLoanProfit;
                                        const todaySignProfit = diffTodayProfit >= 0 ? '+' : '';
                                        const todayColorProfit = diffTodayProfit >= 0 ? 'var(--green)' : 'var(--red)';
  
                                        const diffLatestProfit = latestLoanProfit - snapLoanProfit;
                                        const latestSignProfit = diffLatestProfit >= 0 ? '+' : '';
                                        const latestColorProfit = diffLatestProfit >= 0 ? 'var(--green)' : 'var(--red)';
  
                                        let prevProfitSection = '';
                                        if (prevLoanProfit !== null) {
                                            const diffPrevProfit = snapLoanProfit - prevLoanProfit;
                                            const prevSignProfit = diffPrevProfit >= 0 ? '+' : '';
                                            const prevColorProfit = diffPrevProfit >= 0 ? 'var(--green)' : 'var(--red)';
                                            prevProfitSection = `
                                            <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;border-top:1px dashed rgba(255,255,255,0.06);padding-top:4px;margin-top:4px;">
                                                <span style="color:var(--muted);">vs Previous Snap:</span>
                                                <span style="color:${prevColorProfit};font-weight:700;">${prevSignProfit}${fmt(diffPrevProfit)} PLN</span>
                                            </div>`;
                                        } else {
                                            prevProfitSection = `
                                            <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;border-top:1px dashed rgba(255,255,255,0.06);padding-top:4px;margin-top:4px;">
                                                <span style="color:var(--muted);">vs Previous Snap:</span>
                                                <span style="color:var(--muted);">N/A (First Snap)</span>
                                            </div>`;
                                        }
  
                                        const loanPct = snapLoanPrincipal > 0 ? (snapLoanProfit / snapLoanPrincipal * 100) : 0;
                                        const loanSign = snapLoanProfit >= 0 ? '+' : '';
                                        const loanColor = snapLoanProfit >= 0 ? 'var(--green)' : 'var(--red)';

                                        let totalPlSection = '';
                                        if (s.xtb !== undefined) {
                                            const stockBasis = getSnapshotStocksCostBasis(s) || fallbackInvestment;
                                            const stockPL = getSnapshotStocksProfit(s);
                                            const stockPct = stockBasis > 0 ? (stockPL / stockBasis * 100) : 0;
                                            const stockSign = stockPL >= 0 ? '+' : '';
                                            const stockColor = stockPL >= 0 ? 'var(--green)' : 'var(--red)';
                                            const totalPL = snapLoanProfit + stockPL;
                                            const totalBasis = snapLoanPrincipal + stockBasis;
                                            const totalPct = totalBasis > 0 ? (totalPL / totalBasis * 100) : 0;
                                            const totalSign = totalPL >= 0 ? '+' : '';
                                            const totalColor = totalPL >= 0 ? 'var(--green)' : 'var(--red)';

                                            totalPlSection = `
                                            <div style="font-size:0.65rem;color:var(--muted);margin-bottom:6px;text-transform:uppercase;border-top:1px solid var(--border);padding-top:6px;margin-top:6px;">Total P/L (z Bond)</div>
                                            <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;">
                                                <span style="color:var(--muted);">Bond P/L:</span>
                                                <span style="color:${loanColor};font-weight:700;">${loanSign}${fmt(snapLoanProfit)} PLN (${loanSign}${loanPct.toFixed(1)}%)</span>
                                            </div>
                                            <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;">
                                                <span style="color:var(--muted);">Stock P/L:</span>
                                                <span style="color:${stockColor};font-weight:700;">${stockSign}${fmt(stockPL)} PLN (${stockSign}${stockPct.toFixed(1)}%)</span>
                                            </div>
                                            <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;border-top:1px dashed rgba(255,255,255,0.06);padding-top:4px;margin-top:2px;">
                                                <span style="color:var(--muted);">Total P/L:</span>
                                                <span style="color:${totalColor};font-weight:700;">${totalSign}${fmt(totalPL)} PLN (${totalSign}${totalPct.toFixed(1)}%)</span>
                                            </div>`;
                                        }

                                        return `
                                        <div style="font-size:0.65rem;color:var(--muted);margin-bottom:6px;text-transform:uppercase;border-bottom:1px solid var(--border);padding-bottom:2px;">Private Loan Profit Analysis</div>
                                        <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;">
                                            <span style="color:var(--muted);">Total Loan Value:</span>
                                            <span style="font-weight:600;">${fmt(getLoanValueAtDate(s.date))} PLN</span>
                                        </div>
                                        <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;">
                                            <span style="color:var(--muted);">↳ Principal (Deposits):</span>
                                            <span>${fmt(snapLoanPrincipal)} PLN</span>
                                        </div>
                                        <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;">
                                            <span style="color:var(--muted);">↳ Accrued Profit:</span>
                                            <span style="color:var(--green);font-weight:700;">${fmt(snapLoanProfit)} PLN</span>
                                        </div>
                                        <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:8px;font-size:0.75rem;">
                                            <span style="color:var(--muted);">↳ Monthly Generation:</span>
                                            <span style="color:var(--cyan);font-weight:700;">+${fmt(snapMonthlyGain)} PLN</span>
                                        </div>
                                        
                                        <div style="font-size:0.65rem;color:var(--muted);margin-bottom:6px;text-transform:uppercase;border-top:1px solid var(--border);padding-top:6px;margin-top:6px;">Profit Comparison</div>
                                        <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:4px;font-size:0.75rem;">
                                            <span style="color:var(--muted);">vs Latest Snap:</span>
                                            <span style="color:${latestColorProfit};font-weight:700;">${latestSignProfit}${fmt(diffLatestProfit)} PLN</span>
                                        </div>
                                        ${prevProfitSection}
                                        ${totalPlSection}`;
                                    })()}
                                </div>
                            </div>
                        </td>
                        <td class="snap-col-pl">
                            <div class="snap-tooltip-container">
                                ${(() => {
                                    const basis = getSnapshotStocksCostBasis(s) || fallbackInvestment;
                                    const pl = getSnapshotStocksProfit(s);
                                    const xtbFx = getSnapshotXtbFxFee(s);
                                    const belka = getSnapshotBelkaTax(s);
                                    const plNet = pl - xtbFx - belka;
                                    const pct = basis > 0 ? (pl / basis * 100) : 0;
                                    const plNetPct = basis > 0 ? (plNet / basis * 100) : 0;
                                    const plNetSign = plNet >= 0 ? '+' : '';
                                    const sign = pl >= 0 ? '+' : '';
                                    const color = pl >= 0 ? 'var(--green)' : 'var(--red)';
                                    const prevPl = prevSnap ? getSnapshotStocksProfit(prevSnap) : null;
                                    const dUnreal = prevPl !== null ? pl - prevPl : null;
                                    const stmt = (ri === 0) ? getStatementPlBreakdown() : null;
                                    const netLine = (belka > 0 || xtbFx > 0)
                                        ? `<div style="font-size:0.68rem;color:var(--purple);margin-top:2px;">Net: ${plNetSign}${fmt(plNet)} (${plNetSign}${plNetPct.toFixed(1)}% netto, −${fmt(xtbFx)} FX XTB, −${fmt(belka)} Belka)</div>`
                                        : '';
                                    const deltaLine = dUnreal !== null
                                        ? `<div style="font-size:0.68rem;margin-top:2px;color:${dUnreal >= 0 ? 'var(--green)' : 'var(--red)'};">Δ niezreal.: ${dUnreal >= 0 ? '+' : ''}${fmt(dUnreal)}</div>`
                                        : '';
                                    const lifeLine = stmt
                                        ? `<div style="font-size:0.65rem;color:var(--muted);margin-top:3px;line-height:1.3;">zreal. ${stmt.realized >= 0 ? '+' : ''}${fmt(stmt.realized)} · dyw. ${stmt.dividends >= 0 ? '+' : ''}${fmt(stmt.dividends)}<br><span style="color:${stmt.total >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:600;">łącznie ${stmt.total >= 0 ? '+' : ''}${fmt(stmt.total)}</span></div>`
                                        : '';
                                    return `<div style="font-weight:600;color:${color};">${sign}${fmt(pl)} PLN <span style="font-size:0.7rem;opacity:0.8;font-weight:normal;">(${sign}${pct.toFixed(1)}%)</span></div>${deltaLine}${netLine}${lifeLine}`;
                                })()}
                                ${s.xtb !== undefined ? `<div style="font-size:0.7rem;color:var(--muted);display:flex;align-items:center;gap:4px;flex-wrap:wrap;"><span>saldo XTB ${fmt(s.xtb)} | TR ${fmt(s.tr || 0)}</span> <button type="button" class="btn btn-reset" onclick="window.open('https://xstation5.xtb.com/', '_blank')" style="padding:1px 5px;font-size:0.68rem;background:rgba(249,115,22,0.14);border:1px solid rgba(249,115,22,0.35);border-radius:4px;color:var(--orange);cursor:pointer;line-height:1.2;" title="Otwórz xStation"><i class="ph ph-arrow-square-out"></i> XTB</button></div>` : ''}
                                <div class="snap-tooltip snap-tooltip-wide" style="text-align:left;padding:10px;">
                                    ${buildXtbTrTooltipHtml(s, prevSnap, fallbackInvestment, liveXtbTr, latestXtbTr, ri === 0)}
                                </div>
                            </div>
                        </td>
                        <td class="snap-col-cash">
                            <div class="snap-tooltip-container">
                                <div style="font-weight:600;">${fmt(snapCash)} PLN</div>
                                ${(() => {
                                    const parts = [];
                                    if (s.cash_usd || s.cash_eur) {
                                        parts.push(`PLN: ${fmt(s.cash)} PLN`);
                                        if (s.cash_usd) parts.push(`USD: $${fmt(s.cash_usd)}`);
                                        if (s.cash_eur) parts.push(`EUR: ${fmt(s.cash_eur)} €`);
                                        return `<div style="font-size:0.7rem;color:var(--muted);">${parts.join(' | ')}</div>`;
                                    }
                                    return '';
                                })()}
                                ${buildFreeFundsCashLinesHtml(getSnapshotFreeFunds(s, d, ri === 0))}
                                <div class="snap-tooltip" style="text-align: left; padding: 10px; min-width: 220px;">
                                    ${buildMetricComparisonHtml('Cash', snapCash, liveCash, latestCash, prevCash)}
                                    ${buildFreeFundsTooltipSectionHtml(getSnapshotFreeFunds(s, d, ri === 0))}
                                </div>
                            </div>
                        </td>
                        <td class="snap-col-holdings">${stockDetail}</td>
                        ${returnHtml}
                        <td class="snap-col-actions" style="white-space:nowrap;">
                            <button type="button" class="btn btn-reset" style="padding:3px 8px;font-size:0.75rem;color:var(--orange);" onclick="quickAdjustSnapshotXtb(${i})" title="Dostosuj XTB tego snapshotu"><i class="ph ph-arrow-square-out"></i></button>
                            <button type="button" class="btn btn-reset" style="padding:3px 8px;font-size:0.72rem;color:var(--green);font-weight:700;" onclick="applySnapshotToProjections(${i})" title="Wstaw XTB, TR, gotówkę i pożyczkę z tego snapshotu do prognoz wzrostu"><i class="ph ph-chart-line-up"></i></button>
                            <button type="button" class="btn btn-reset" style="padding:3px 8px;font-size:0.72rem;color:var(--cyan);" onclick="loadInputsFromSnapshotIdx(${i})" title="Wczytaj ten snapshot do Danych wejściowych i kursów"><i class="ph ph-clock-counter-clockwise"></i></button>
                            <button type="button" class="btn btn-reset" style="padding:3px 8px;font-size:0.72rem;color:var(--green);" onclick="copySingleSnapshotToClipboard(${i}, this)" title="Skopiuj snapshot do schowka (z wyjasnieniem: loan = moja pożyczka u Person A/Person B, aktywo 7% netto, NIE zobowiązanie)"><i class="ph ph-copy"></i></button>
                            <button type="button" class="btn btn-reset" style="padding:3px 8px;font-size:0.72rem;color:var(--purple);" onclick="copySnapshotComparisonPrompt(${i}, this)" title="Copy LLM Difference Guide Prompt"><i class="ph ph-chat-text"></i></button>
                            <button type="button" class="btn btn-reset" style="padding:3px 8px;font-size:0.72rem;color:var(--purple);" onclick="copyPerplexityPromptForSnapshot(${i}, this)" title="Consult Expected Return (CAPM Prompt) for this snapshot (Loan = asset I gave out, 7% safe netto return)"><i class="ph ph-cpu"></i></button>
                            <button type="button" class="btn btn-reset" style="padding:3px 8px;font-size:0.72rem;" onclick="openSnapshotEditModal(${i})" title="Edytuj snapshot"><i class="ph ph-pencil-simple"></i></button>
                            <button type="button" class="btn btn-reset" style="padding:3px 8px;font-size:0.72rem;" onclick="deleteSnapshot(${i})" title="Usuń"><i class="ph ph-trash"></i></button>
                        </td>
                    </tr>`;
            });
            html += '</tbody></table>';
            if (mode === 'recent7' && displayList.length > visibleList.length) {
                html += `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px;font-size:0.78rem;color:var(--muted);">
                    <span>Pokazano ${visibleList.length} z ${displayList.length} dni ze snapshotem (domyślnie 7 ostatnich).</span>
                    <button type="button" class="btn btn-secondary" onclick="setSnapshotHistoryMode('daily')" style="padding:5px 12px;font-size:0.76rem;">Pokaż wszystkie dzienne (${displayList.length})</button>
                </div>`;
            }
            document.getElementById('snapHistory').innerHTML = html;
            window._snapHistoryNeedsRefresh = false;
            drawSparkline();
            populateSnapshotCompare(allSnaps);
        }

        function updateHeroTwrBadge() {
            const el = document.getElementById('heroTwrBadge');
            if (!el) return;
            const plPayload = (typeof getLastPlPayload === 'function') ? getLastPlPayload() : null;
            let cashFlows = null;
            if (plPayload && plPayload.cash_flows && Array.isArray(plPayload.cash_flows.timeline)) {
                cashFlows = plPayload.cash_flows.timeline
                    .filter(r => r && (r.type === 'deposit' || r.type === 'withdrawal'))
                    .map(r => ({ date: r.date, amount: r.amount_pln, amount_pln: r.amount_pln, currency: 'PLN' }));
            }
            const snaps = getGrowthSnapshotsBase();
            const stats = computePerformanceStats(snaps, cashFlows, window._cachedBenchmarkSeries || null, 'barbell');
            if (!stats || !Number.isFinite(stats.twrCum)) {
                el.style.display = 'none';
                el.textContent = '';
                return;
            }
            el.style.display = 'block';
            const annual = stats.twrAnnual !== null ? ` · ${fmtPct(stats.twrAnnual)} p.a.` : '';
            const eqInfo = Number.isFinite(stats.equityTwrCum) ? ` (Akcje ${fmtPct(stats.equityTwrCum)})` : '';
            el.textContent = `TWR ${fmtPct(stats.twrCum)}${annual}${eqInfo}`;
            colorizePerf(el, stats.twrCum);
        }

        function updateXtbSyncAlert() {}

        function drawSparkline() {
            const snaps = getCachedSnapshots();
            const canvas = document.getElementById('wealthSparkline');
            if (!canvas || snaps.length < 2) return;
            const ctx = canvas.getContext('2d');
            const data = snaps.slice(-14).map(s => s.total);
            const min = Math.min(...data);
            const max = Math.max(...data);
            const range = max - min || 1;
            
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.beginPath();
            ctx.strokeStyle = '#a78bfa';
            ctx.lineWidth = 1.5;
            ctx.lineJoin = 'round';
            
            data.forEach((val, i) => {
                const x = (i / (data.length - 1)) * canvas.width;
                const y = canvas.height - ((val - min) / range) * canvas.height;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            });
            ctx.stroke();
            updateHeroTwrBadge();
        }

        // ===== UPDATE LOAN (MAIN) =====
        function formatLoanWithdrawDuration(days) {
            if (days === Infinity) return 'Nigdy (odsetki > wypłaty)';
            const MONTH = 30;
            let mCompound = Math.floor(days / MONTH);
            let dCompound = Math.round(days % MONTH);
            if (dCompound >= MONTH) {
                mCompound += 1;
                dCompound = 0;
            }
            const yCompound = (days / 365).toFixed(1);
            return `${mCompound} m-cy ${dCompound} dni <span style="font-size:0.75rem; font-weight: normal;">(~${yCompound} l.)</span>`;
        }

        function simulateLoanWithdrawDays(totalVal, monthlyW, simRate, totalPrinc) {
            if (!(monthlyW > 0) || !(totalVal > 0)) return Infinity;
            if (typeof PortfolioSimulation !== 'undefined') {
                const cfg = PortfolioSimulation.buildSimConfig('loan', {
                    loan: totalVal,
                    cash: 0,
                    cashEurPLN: 0,
                    totalStocks: 0,
                    investment: totalPrinc,
                    loanRate: simRate * 100,
                    equityRate: 0,
                    stockVol: 0,
                    monthlyWithdrawal: monthlyW
                });
                return PortfolioSimulation.runDecumulation(cfg);
            }
            const w_d = monthlyW / 30;
            let bal = totalVal;
            let days = 0;
            while (bal > 0) {
                bal = bal * Math.pow(1 + simRate, 1 / 365) - w_d;
                days++;
                if (days > 36500) return Infinity;
            }
            return days;
        }

        function refreshLoanCustomWithdrawSim() {
            const resEl = document.getElementById('loan-withdraw-custom-res');
            const input = document.getElementById('loan-withdraw-custom');
            if (!resEl || !input) return;
            const w = parseFloat(input.value);
            const cache = window._lastLoanWithdrawSim;
            if (!(w > 0) || !cache) {
                resEl.textContent = '—';
                return;
            }
            const days = simulateLoanWithdrawDays(cache.totalVal, w, cache.simRate, cache.totalPrinc);
            resEl.innerHTML = formatLoanWithdrawDuration(days);
        }

        function updateLoan(opts) {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden' && opts && opts.light) return;
            opts = opts || {};
            const light = !!opts.light;
            const ed = document.getElementById('eval-date').value;
            const t = calculateStrategy('Person A', ed);
            const a = calculateStrategy('Person B', ed);

            if (!light) {
                renderLoanTable('tabPerson A', t.rows);
                renderLoanTable('tabPerson B', a.rows);
            }

            document.getElementById('sumPerson A').textContent = fmt(t.totalVal) + ' PLN';
            document.getElementById('sumPerson B').textContent = fmt(a.totalVal) + ' PLN';
            
            const totalLoanVal = t.totalVal + a.totalVal;
            const rateVal = getLoanRate();
            const nextYearInterest = totalLoanVal * Math.pow(1 + rateVal, 1) - totalLoanVal;
            const projEl = document.getElementById('loanInterest12m');
            if (projEl) projEl.textContent = fmt(nextYearInterest) + ' PLN';

            const totalVal = t.totalVal + a.totalVal;
            const totalPrinc = t.totalPrinc + a.totalPrinc;
            const totalProfit = totalVal - totalPrinc;
            const rate = getLoanRate();
            const dailyGain = getLoanValueAtDate(shiftIsoDate(ed, 1)) - totalVal;
            const monthlyGain = getLoanValueAtDate(shiftIsoDate(ed, 30)) - totalVal;

            const isToday = ed === todayStr();
            let todayVal = totalVal;
            let todayProfit = totalProfit;
            if (!isToday) {
                const tToday = calculateStrategy('Person A', todayStr());
                const aToday = calculateStrategy('Person B', todayStr());
                todayVal = tToday.totalVal + aToday.totalVal;
                todayProfit = todayVal - (tToday.totalPrinc + aToday.totalPrinc);
            }

            if (document.getElementById('in-loan')) {
                document.getElementById('in-loan').value = todayVal.toFixed(2);
            }

            document.getElementById('loanValue').textContent = fmt(totalVal) + ' PLN';

            document.getElementById('loanValueSub').textContent = isToday
                ? `+${fmt(dailyGain)} PLN/dzien`
                : `projekcja na ${new Date(ed + 'T12:00:00').toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`;

            document.getElementById('loanDepositsTotal').textContent = fmt(totalPrinc) + ' PLN';
            document.getElementById('loanDepositsSub').textContent = `Person A: ${fmt(t.totalPrinc)} | Person B: ${fmt(a.totalPrinc)}`;

            document.getElementById('loanInterest').textContent = fmt(totalProfit) + ' PLN';
            currentLoanProfit = todayProfit;

            const lpEl = document.getElementById('heroLoanProfit');
            if (lpEl) {
                lpEl.textContent = (todayProfit >= 0 ? '+' : '') + fmt(todayProfit) + ' PLN';
                lpEl.style.color = todayProfit >= 0 ? 'var(--green)' : 'var(--red)';
            }

            const couponPrefix = isToday ? '' : `Od ${ed} kupon: `;
            document.getElementById('loanAccrualInfo').textContent =
                `${couponPrefix}+${fmt(dailyGain)} PLN/dzien | ${fmt(monthlyGain)} PLN/mies | ${fmt(totalVal * rate)} PLN/rok`;

            const nextYearEl = document.getElementById('loanNextYearProj');
            if (nextYearEl) {
                nextYearEl.title = isToday
                    ? 'Odsetki przez najbliższe 12 miesięcy od dziś, kapitał nienaruszony.'
                    : `Odsetki przez 12 miesięcy licząc od ${ed}, kapitał nienaruszony (to jest „ile będzie generował”).`;
            }

            const withdrawNote = document.getElementById('loanWithdrawSimNote');
            if (withdrawNote) {
                withdrawNote.textContent = isToday
                    ? `Kupon dziś: ${fmt(monthlyGain)} PLN/mc (miesiąc = 30 dni) przy nienaruszonym kapitale. Tabela = wypłata > kupon (zjadanie nominału). Rok = 365 dni.`
                    : `Od ${ed} kupon = ${fmt(monthlyGain)} PLN/mc (30 dni; kapitał ${fmt(totalVal)} PLN @ ${(rate * 100).toFixed(2)}%). Tabela = wypłata > kupon. Rok = 365 dni.`;
            }

            // Update rate projection label in simulation table
            const ratePercentSpan = document.getElementById('proj-loan-rate');
            const loanRatePct = getLoanRatePct();
            if (ratePercentSpan) {
                ratePercentSpan.textContent = loanRatePct.toFixed(1);
            }

            // Calculate withdrawal periods dynamically (skip on light timer ticks)
            const simBody = document.getElementById('loanWithdrawSimBody');
            const simRate = getLoanRate();
            window._lastLoanWithdrawSim = { totalVal, simRate, totalPrinc };
            if (simBody && !light) {
                const tranches = [1500, 2000, 2500, 3000];
                let html = '';
                tranches.forEach(w => {
                    const days = simulateLoanWithdrawDays(totalVal, w, simRate, totalPrinc);
                    html += `
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.02);">
                            <td style="padding: 6px; font-weight: 500;">po ${fmt(w)} PLN/m</td>
                            <td style="padding: 6px; text-align: right; color: var(--green); font-weight: bold;">${formatLoanWithdrawDuration(days)}</td>
                        </tr>
                    `;
                });
                simBody.innerHTML = html;
                refreshLoanCustomWithdrawSim();
            }

            const displayLoanVal = totalVal;
            const prevLoan = window._lastLoanDisplay;
            window._lastLoanDisplay = displayLoanVal;
            const loanChanged = prevLoan === undefined || Math.abs(prevLoan - displayLoanVal) > 0.005;
            if (!light || loanChanged) {
                window._heroSimCacheKey = null;
                calc();
            }
        }

        // ===== MONTHLY BUDGET TRACKER =====
        const BUDGET_START = new Date(2019, 9, 1);
        const BUDGET_END = new Date(2030, 2, 1);
        let budgetData = {};

        // ===== Czynsz (rent) toggle - 720 PLN/mc dodawane do "Expenses" w budzecie =====
        // Przełącznik mieszka w karcie "Monthly Budget" (budgetCard).
        // Efekt: tymczasowa nadwyżka 720 PLN nad zapisanymi wydatkami w miesiącach
        // 2026-12 -> 2027-06. Nie modyfikuje budgetData_v2 ani app_state.json.
        const RENT_EXPENSE_START = '2026-12';
        const RENT_EXPENSE_END = '2027-06';
        const RENT_EXPENSE_AMOUNT = 720;
        const RENT_EXPENSE_STORAGE_KEY = 'rentExpenseToggle_v1';
        // Domyślnie WŁĄCZONY - okres najmu jest realny od 2026-12 do 2027-06.
        let rentExpenseEnabled = (function () {
            try {
                const saved = localStorage.getItem(RENT_EXPENSE_STORAGE_KEY);
                return saved === null ? true : saved === '1';
            } catch (e) { return true; }
        })();

        function isRentExpenseMonth(key) {
            return typeof key === 'string' && key >= RENT_EXPENSE_START && key <= RENT_EXPENSE_END;
        }

        function getRentExpenseForMonth(key) {
            return (rentExpenseEnabled && isRentExpenseMonth(key)) ? RENT_EXPENSE_AMOUNT : 0;
        }

        function rentExpenseMonthKeys() {
            const keys = [];
            let y = Number(RENT_EXPENSE_START.slice(0, 4));
            let m = Number(RENT_EXPENSE_START.slice(5, 7));
            for (;;) {
                const key = y + '-' + String(m).padStart(2, '0');
                keys.push(key);
                if (key === RENT_EXPENSE_END || keys.length > 120) break;
                m += 1;
                if (m > 12) { m = 1; y += 1; }
            }
            return keys;
        }

        function syncRentExpenseControls() {
            const el = document.getElementById('rent-expense-toggle');
            if (el) el.checked = rentExpenseEnabled;
            const panel = document.getElementById('rentExpensePanel');
            if (!panel) return;
            panel.style.display = rentExpenseEnabled ? 'block' : 'none';
            if (!rentExpenseEnabled) { panel.textContent = ''; return; }
            const keys = rentExpenseMonthKeys();
            panel.innerHTML = '<b style="color:var(--red);">Czynsz w wydatkach:</b> '
                + keys.length + ' miesięcy x ' + RENT_EXPENSE_AMOUNT + ' PLN = <b>'
                + (keys.length * RENT_EXPENSE_AMOUNT) + ' PLN</b> &middot; ' + keys.join(', ');
        }

        window.setRentExpenseToggle = function (enabled) {
            rentExpenseEnabled = !!enabled;
            try { localStorage.setItem(RENT_EXPENSE_STORAGE_KEY, rentExpenseEnabled ? '1' : '0'); } catch (e) { /* ignore */ }
            syncRentExpenseControls();
            if (typeof renderBudget === 'function') renderBudget();
        };

        const BUDGET_HISTORY = {
            '2019-10': { renta: 0, stypendium: 0, otherIncome: 21.38, otherDesc: 'Return', expenses: 21.38 },
            '2019-11': { renta: 0, stypendium: 0, otherIncome: 550.0, otherDesc: 'Return+Bonus', expenses: 341.0 },
            '2019-12': { renta: 0, stypendium: 0, otherIncome: 400.0, otherDesc: 'Bonus', expenses: 598.45 },
            '2020-01': { renta: 0, stypendium: 0, otherIncome: 450.0, otherDesc: 'Bonus', expenses: 323.31 },
            '2020-02': { renta: 0, stypendium: 0, otherIncome: 271.9, otherDesc: 'Bonus+Return', expenses: 292.51 },
            '2020-03': { renta: 0, stypendium: 0, otherIncome: 7.0, otherDesc: 'Return', expenses: 34.45 },
            '2020-04': { renta: 0, stypendium: 0, otherIncome: 5.29, otherDesc: 'Refund', expenses: 80.86 },
            '2020-05': { renta: 0, stypendium: 0, otherIncome: 4.0, otherDesc: 'Refund', expenses: 13.0 },
            '2020-06': { renta: 0, stypendium: 0, otherIncome: 639.0, otherDesc: 'Return+Bonus', expenses: 638.0 },
            '2020-07': { renta: 0, stypendium: 0, otherIncome: 38.99, otherDesc: 'Refund+Return', expenses: 44.18 },
            '2020-08': { renta: 0, stypendium: 0, otherIncome: 41.5, otherDesc: 'Return', expenses: 33.0 },
            '2020-09': { renta: 0, stypendium: 0, otherIncome: 688.0, otherDesc: 'Return+Bonus', expenses: 463.14 },
            '2020-10': { renta: 0, stypendium: 0, otherIncome: 106.91, otherDesc: 'Bonus+Return+Refund', expenses: 252.02 },
            '2020-11': { renta: 0, stypendium: 0, otherIncome: 210.0, otherDesc: 'Return', expenses: 295.49 },
            '2020-12': { renta: 0, stypendium: 0, otherIncome: 34.0, otherDesc: 'Return+Refund', expenses: 36.0 },
            '2021-01': { renta: 0, stypendium: 0, otherIncome: 116.0, otherDesc: 'Return', expenses: 117.18 },
            '2021-02': { renta: 0, stypendium: 0, otherIncome: 72.24, otherDesc: 'Refund', expenses: 69.5 },
            '2021-03': { renta: 0, stypendium: 0, otherIncome: 37.0, otherDesc: 'Return', expenses: 39.0 },
            '2021-04': { renta: 0, stypendium: 0, otherIncome: 449.22, otherDesc: 'Return+Bonus', expenses: 391.23 },
            '2021-05': { renta: 0, stypendium: 0, otherIncome: 0, otherDesc: '', expenses: 47.18 },
            '2021-12': { renta: 0, stypendium: 0, otherIncome: 5000.0, otherDesc: 'Bonus', expenses: 0 },
            '2022-01': { renta: 0, stypendium: 0, otherIncome: 144.98, otherDesc: 'Return+Bonus', expenses: 115.9 },
            '2022-02': { renta: 431.68, stypendium: 0, otherIncome: 53.0, otherDesc: 'Refund+Bonus', expenses: 73.38 },
            '2022-03': { renta: 215.84, stypendium: 0, otherIncome: 0, otherDesc: '', expenses: 0 },
            '2022-04': { renta: 215.84, stypendium: 0, otherIncome: 0, otherDesc: '', expenses: 0 },
            '2022-05': { renta: 215.84, stypendium: 0, otherIncome: 0, otherDesc: '', expenses: 0 },
            '2022-06': { renta: 215.84, stypendium: 0, otherIncome: 0, otherDesc: '', expenses: 0 },
            '2022-07': { renta: 215.84, stypendium: 0, otherIncome: 0, otherDesc: '', expenses: 0 },
            '2022-08': { renta: 215.84, stypendium: 0, otherIncome: 0, otherDesc: '', expenses: 0 },
            '2022-09': { renta: 215.84, stypendium: 0, otherIncome: 0, otherDesc: '', expenses: 0 },
            '2022-10': { renta: 215.84, stypendium: 0, otherIncome: 29.01, otherDesc: 'Bonus+Refund', expenses: 598.57 },
            '2022-11': { renta: 14451.41, stypendium: 0, otherIncome: 342.1, otherDesc: 'Refund', expenses: 1999.67 },
            '2022-12': { renta: 1649.6599999999999, stypendium: 0, otherIncome: 0, otherDesc: '', expenses: 0 },
            '2023-01': { renta: 1433.82, stypendium: 0, otherIncome: 0, otherDesc: '', expenses: 257.6 },
            '2023-02': { renta: 1433.82, stypendium: 0, otherIncome: 290.0, otherDesc: 'Bonus', expenses: 363.23 },
            '2023-03': { renta: 1661.32, stypendium: 0, otherIncome: 10.58, otherDesc: 'Refund', expenses: 642.34 },
            '2023-04': { renta: 3025.8, stypendium: 0, otherIncome: 39.02, otherDesc: 'Refund', expenses: 442.08 },
            '2023-05': { renta: 1661.32, stypendium: 0, otherIncome: 60.29, otherDesc: 'Refund+Return', expenses: 5059.8 },
            '2023-06': { renta: 1661.32, stypendium: 0, otherIncome: 210.0, otherDesc: 'Refund+Bonus', expenses: 462.39 },
            '2023-07': { renta: 1661.32, stypendium: 0, otherIncome: 17.73, otherDesc: 'Refund', expenses: 368.7 },
            '2023-08': { renta: 1661.32, stypendium: 0, otherIncome: 1002.46, otherDesc: 'Bonus+Refund', expenses: 3283.87 },
            '2023-09': { renta: 3863.82, stypendium: 0, otherIncome: 60.0, otherDesc: 'Bonus', expenses: 712.52 },
            '2023-10': { renta: 1661.32, stypendium: 0, otherIncome: 25.6, otherDesc: 'Return', expenses: 1058.7 },
            '2023-11': { renta: 1661.32, stypendium: 0, otherIncome: 541.49, otherDesc: 'Refund+Return+Bonus', expenses: 2048.47 },
            '2023-12': { renta: 1661.32, stypendium: 4500.0, otherIncome: 113.5, otherDesc: 'Return+Bonus', expenses: 1109.14 },
            '2024-01': { renta: 1661.32, stypendium: 1500.0, otherIncome: 645.0, otherDesc: 'Bonus', expenses: 866.61 },
            '2024-02': { renta: 1661.32, stypendium: 1500.0, otherIncome: 154.8, otherDesc: 'Refund+Bonus', expenses: 1171.48 },
            '2024-03': { renta: 1836.51, stypendium: 1500.0, otherIncome: 11.5, otherDesc: 'Bonus', expenses: 5200.42 },
            '2024-04': { renta: 3330.1800000000003, stypendium: 1500.0, otherIncome: 291.0, otherDesc: 'Return+Bonus', expenses: 740.67 },
            '2024-05': { renta: 1836.51, stypendium: 0, otherIncome: 141.06, otherDesc: 'Return+Bonus', expenses: 1196.23 },
            '2024-06': { renta: 1836.51, stypendium: 0, otherIncome: 100.0, otherDesc: 'Bonus', expenses: 1065.17 },
            '2024-07': { renta: 1836.51, stypendium: 0, otherIncome: 1954.98, otherDesc: 'Bonus+Refund+Pay', expenses: 1273.27 },
            '2024-08': { renta: 1836.51, stypendium: 0, otherIncome: 2641.02, otherDesc: 'Refund+Return+Pay+Bonus', expenses: 4205.43 },
            '2024-09': { renta: 3330.1800000000003, stypendium: 0, otherIncome: 296.27, otherDesc: 'Refund+Bonus', expenses: 927.15 },
            '2024-10': { renta: 1836.51, stypendium: 0, otherIncome: 245.78, otherDesc: 'Pay+Bonus+Refund', expenses: 1093.05 },
            '2024-11': { renta: 1836.51, stypendium: 0, otherIncome: 193.62, otherDesc: 'Return+Bonus+Refund', expenses: 1270.55 },
            '2024-12': { renta: 1620.67, stypendium: 4000.0, otherIncome: 1523.86, otherDesc: 'Bonus+Refund+Return', expenses: 1050.4 },
            '2025-01': { renta: 1620.67, stypendium: 0, otherIncome: 50.0, otherDesc: 'Return', expenses: 868.16 },
            '2025-02': { renta: 1620.67, stypendium: 0, otherIncome: 20.56, otherDesc: 'Bonus', expenses: 917.34 },
            '2025-03': { renta: 1709.81, stypendium: 0, otherIncome: 354.55, otherDesc: 'Pay+Bonus+Return', expenses: 778.63 },
            '2025-04': { renta: 3268.62, stypendium: 8000.0, otherIncome: 51.85, otherDesc: 'Return+Refund', expenses: 848.74 },
            '2025-05': { renta: 1709.81, stypendium: 1600.0, otherIncome: 378.21, otherDesc: 'Refund+Bonus+Pay', expenses: 725.89 },
            '2025-06': { renta: 1709.81, stypendium: 1600.0, otherIncome: 441.46, otherDesc: 'Refund+Return+Bonus', expenses: 555.76 },
            '2025-07': { renta: 1709.81, stypendium: 0, otherIncome: 1820.44, otherDesc: 'Bonus+Refund+Pay+Return', expenses: 457.8 },
            '2025-08': { renta: 1709.81, stypendium: 0, otherIncome: 659.97, otherDesc: 'Pay+Refund', expenses: 382.97 },
            '2025-09': { renta: 3268.62, stypendium: 0, otherIncome: 435.0, otherDesc: 'Pay+Bonus+Return', expenses: 691.08 },
            '2025-10': { renta: 1709.81, stypendium: 0, otherIncome: 145.94, otherDesc: 'Return+Bonus+Invest', expenses: 386.36 },
            '2025-11': { renta: 1709.81, stypendium: 0, otherIncome: 107.96, otherDesc: 'Bonus+Refund+Return+Invest', expenses: 181.62 },
            '2025-12': { renta: 1709.81, stypendium: 3300.0, otherIncome: 1206.56, otherDesc: 'Bonus+Invest', expenses: 80.78 },
            '2026-01': { renta: 1709.81, stypendium: 1100.0, otherIncome: 150.0, otherDesc: 'Bonus+Return', expenses: 78.84 },
            '2026-02': { renta: 1709.81, stypendium: 1100.0, otherIncome: 908.94, otherDesc: 'Return+Refund+Bonus', expenses: 1105.33 },
            '2026-03': { renta: 1800.43, stypendium: 1100.0, otherIncome: 7528.34, otherDesc: 'Return+PFRON+Refund+Bonus+PIT', expenses: 3117.93 },
            '2026-04': { renta: 0, stypendium: 0, otherIncome: 168.01, otherDesc: 'Refund+Bonus', expenses: 1536.87 }
        };

        // ===== SCHOLARSHIP DB =====
        // 2026-11-12 (the owner): social security 30.10.2026 = calkowita condition do 31.10.2028 -> stopien umiarkowany
        // (Zarz. 74/2026 the university § 24 ust. 5) -> 1500 PLN/mc do 2028-10, potem 1100 PLN/mc do 2030-02.
        // 1500 czeka na potwierdzenie CWON. Aby wrocic do 1100: zmien amount 1500 -> 1100 ponizej
        // (i w Budzet -> Stypendium, bo zapisany scholarshipDb ma pierwszenstwo).
        // 9 platnych mies./rok: X-VI, X-XII wyplacane lacznie w grudniu (wzorzec z MM 2023-2026).
        const DEFAULT_SCHOLARSHIP = [
            { startYear: 2024, amount: 1600 },
            { startYear: 2025, amount: 1100 },
            { startYear: 2026, amount: 1500 },
            { startYear: 2027, amount: 1500 },
            { startYear: 2028, amount: 1500, amountAfterFrom: '2028-11', amountAfter: 1100 },
            { startYear: 2029, amount: 1100, endMonth: '2030-02' }
        ];

        function scholarshipRateForMonth(s, key) {
            if (s.amountAfterFrom && s.amountAfter > 0 && key >= s.amountAfterFrom) return s.amountAfter;
            return s.amount;
        }
        let scholarshipDb = [];

        const REMOVED_SCHOLARSHIP_YEARS_KEY = 'removedScholarshipYears';
        let removedScholarshipYears = (() => {
            try {
                const raw = JSON.parse(localStorage.getItem(REMOVED_SCHOLARSHIP_YEARS_KEY) || '[]');
                return new Set(Array.isArray(raw) ? raw.map(Number).filter(n => Number.isInteger(n)) : []);
            } catch (e) { return new Set(); }
        })();
        function persistRemovedScholarshipYears() {
            try { localStorage.setItem(REMOVED_SCHOLARSHIP_YEARS_KEY, JSON.stringify([...removedScholarshipYears])); } catch (e) { /* ignore */ }
        }

        // Months where the user deliberately saved Scholarship = 0 in the Monthly
        // Budget table. Neither the boot sync nor the render fail-safe may restore them.
        const ZEROED_SCHOLARSHIP_MONTHS_KEY = 'zeroedScholarshipMonths';
        let zeroedScholarshipMonths = (() => {
            try {
                const raw = JSON.parse(localStorage.getItem(ZEROED_SCHOLARSHIP_MONTHS_KEY) || '[]');
                return new Set(Array.isArray(raw) ? raw.filter(k => /^\d{4}-\d{2}$/.test(k)) : []);
            } catch (e) { return new Set(); }
        })();
        function persistZeroedScholarshipMonths() {
            try { localStorage.setItem(ZEROED_SCHOLARSHIP_MONTHS_KEY, JSON.stringify([...zeroedScholarshipMonths])); } catch (e) { /* ignore */ }
        }
        function setScholarshipMonthZeroed(key, zeroed) {
            let changed = false;
            if (zeroed) {
                if (!zeroedScholarshipMonths.has(key)) { zeroedScholarshipMonths.add(key); changed = true; }
            } else if (zeroedScholarshipMonths.delete(key)) {
                changed = true;
            }
            if (changed) persistZeroedScholarshipMonths();
        }
        function markSemesterScholarshipMonths(startYear, zeroed) {
            const apply = (y, m) => {
                const key = `${y}-${String(m).padStart(2, '0')}`;
                if (key in BUDGET_HISTORY) return;
                setScholarshipMonthZeroed(key, zeroed);
            };
            for (let m = 10; m <= 12; m++) apply(startYear, m);
            for (let m = 1; m <= 6; m++) apply(startYear + 1, m);
        }

        function getScholarshipForMonth(key) {
            const [y, mStr] = key.split('-');
            for (const s of scholarshipDb) {
                const startKey = `${s.startYear}-10`;
                const endKey = s.endMonth || `${s.startYear + 1}-06`;
                if (key >= startKey && key <= endKey) {
                    if (key === `${s.startYear}-10` || key === `${s.startYear}-11`) {
                        return 0;
                    }
                    if (key === `${s.startYear}-12`) {
                        return scholarshipRateForMonth(s, `${s.startYear}-10`)
                            + scholarshipRateForMonth(s, `${s.startYear}-11`)
                            + scholarshipRateForMonth(s, `${s.startYear}-12`);
                    }
                    return scholarshipRateForMonth(s, key);
                }
            }
            return 0;
        }

        function syncScholarshipBudgetData() {
            if (!scholarshipDb.length) return;
            const toSave = sanitizeBudgetData(LS('budgetData_v2', {}));
            let updated = false;
            scholarshipDb.forEach(s => {
                const startYear = s.startYear;
                const overrideMonth = (y, m) => {
                    const key = `${y}-${String(m).padStart(2, '0')}`;
                    if (!(key in BUDGET_HISTORY) && !zeroedScholarshipMonths.has(key)) {
                        const activeAmt = getScholarshipForMonth(key);
                        if (!budgetData[key]) budgetData[key] = {};
                        if (budgetData[key].stypendium !== activeAmt) {
                            budgetData[key].stypendium = activeAmt;
                            if (!toSave[key]) toSave[key] = {};
                            toSave[key].stypendium = activeAmt;
                            updated = true;
                        }
                    }
                };
                for (let m = 10; m <= 12; m++) overrideMonth(startYear, m);
                for (let m = 1; m <= 6; m++) overrideMonth(startYear + 1, m);
            });
            if (updated) {
                SS('budgetData_v2', toSave);
                persistAppStatePatch({ budgetData_v2: toSave }).catch(() => {});
            }
        }

        // ===== RENTA SOCJALNA (social security) =====
        // Orzeczenie social security 30.10.2026: "calkowita condition do pracy", okres do 31.10.2028.
        // Okres swiadczenia 01.11.2026 - 31.10.2028 = 24 raty po 1 800,43 netto
        // (1 978,49 brutto od 01.03.2026; wplywy MM 03-08.2026 = 1 800,43).
        // IV i IX: wypłata 3 425,86 = 1 800,43 + 1 625,43 (wzorzec MM 2023-2026).
        // X 2026: brak wypłaty (luka miedzy okresami); wyrównanie za X-XI 2026 (3 600,86)
        // nie jest modelowane - do potwierdzenia na PUE social security.
        // Po 31.10.2028 renty nie ma. Wniosek o przedluzenie ~2028.
        const RENTA_START_MONTH = '2026-11';
        const RENTA_END_MONTH = '2028-10';
        const RENTA_MONTHLY_NET_PLN = 1800.43;
        const RENTA_APR_SEP_EXTRA_PLN = 1625.43;
        const RENTA_GAP_MONTHS = ['2026-10'];

        // Baza stawki renty: 1 800,43 netto (social security 1 978,49 brutto od 01.03.2026).
        // Stawki sprzed waloryzacji 01.03.2026 (1 620,67 i 1 709,81) sa przeterminowane -
        // migrujemy je na stawke obowiazujaca. Kazda inna wartosc (wyzsza lub nizsza)
        // to scenariusz the ownera i zostaje.
        const RENTA_LEGACY_DEFAULT_PLNS = [1620.67, 1709.81];
        function getRentaBasePln() {
            const stored = parseFloat((LS('budgetDefaults', {}) || {}).renta);
            const input = parseFloat(document.getElementById('budget-default-renta')?.value);
            const candidate = (Number.isFinite(stored) && stored > 0) ? stored : input;
            if (!Number.isFinite(candidate)) return RENTA_MONTHLY_NET_PLN;
            if (RENTA_LEGACY_DEFAULT_PLNS.some(v => Math.abs(v - candidate) < 0.005)) return RENTA_MONTHLY_NET_PLN;
            return candidate;
        }

        // Harmonogram renty dla miesiaca (0 poza okresem swiadczenia).
        function getDefaultRenta(key) {
            if (key < RENTA_START_MONTH || key > RENTA_END_MONTH) return 0;
            if (RENTA_GAP_MONTHS.includes(key)) return 0;
            const base = getRentaBasePln();
            if (!base) return 0;
            const mm = key.slice(5, 7);
            return base + ((mm === '04' || mm === '09') ? RENTA_APR_SEP_EXTRA_PLN : 0);
        }

        // Wartosc renty dla miesiaca: zapisana w budgetData_v2 ma pierwszenstwo,
        // ale 0 w miesiacu okresu swiadczenia oznacza "nie wypelniono" (stan sprzed
        // orzeczenia social security) -> bierzemy harmonogram. Poza okresem zostaje zapisane 0.
        function getRentaForMonthKey(key) {
            const d = (typeof budgetData !== 'undefined' && budgetData[key]) ? budgetData[key] : null;
            const stored = (d && typeof d.renta === 'number') ? d.renta : null;
            if (stored !== null && stored > 0) return stored;
            if (key >= RENTA_START_MONTH && key <= RENTA_END_MONTH) return getDefaultRenta(key);
            return stored !== null ? stored : 0;
        }

        // Wpisuje harmonogram renty do budgetData_v2 dla miesiecy okresu swiadczenia,
        // gdzie wartosc nadal jest 0 (np. stan sprzed orzeczenia social security). Wartosci ustawione
        // recznie przez the ownera (niezerowe) zostaja nietkniete.
        function syncRentaBudgetData() {
            const toSave = sanitizeBudgetData(LS('budgetData_v2', {}));
            let updated = false;
            for (let y = 2026; y <= 2030; y++) {
                for (let m = 1; m <= 12; m++) {
                    const key = `${y}-${String(m).padStart(2, '0')}`;
                    if (key < RENTA_START_MONTH || key > RENTA_END_MONTH) continue;
                    if (key in BUDGET_HISTORY) continue;
                    const amount = getDefaultRenta(key);
                    if (!amount) continue;
                    if (!budgetData[key]) budgetData[key] = {};
                    if (budgetData[key].renta) continue;
                    budgetData[key].renta = amount;
                    if (!toSave[key]) toSave[key] = {};
                    toSave[key].renta = amount;
                    updated = true;
                }
            }
            if (updated) {
                SS('budgetData_v2', toSave);
                persistAppStatePatch({ budgetData_v2: toSave }).catch(() => {});
            }
        }

        const PFRON_SEMESTER_PLN = 2000;
        const PFRON_SEMESTER_MONTHS = [2, 9]; // Mar, Oct (0-indexed)
        const PFRON_LAST_SEMESTER = new Date(2030, 2, 1);

        function getPfronAmountForBudgetRow(d) {
            if (!(d?.otherDesc || '').toUpperCase().includes('PFRON')) return 0;
            if ((d.otherDesc || '').toUpperCase() === 'PFRON') return d.otherIncome || PFRON_SEMESTER_PLN;
            return PFRON_SEMESTER_PLN;
        }

        // ===== "Prognoza wzrostu" card at the top of Przegląd (per-ticker horizon model, 2026-09-30) =====
        // Always computed from the CURRENTLY LOADED data (live inputs or the snapshot chosen in #growthTopSource):
        // NW parts, loan, cash and per-ticker weights; projection_params.json only supplies mu/sigma/rho per ticker.
        const GROWTH_TOP_TRIALS = 4000; // antithetic pairs + quantile control variate, fixed seed -> reproducible, MC error < ~1%
        const GROWTH_TOP_HORIZONS = [1, 5, 10, 20];
        function fmtSnapDateShort(iso) {
            const dt = new Date(iso);
            if (isNaN(dt.getTime())) return String(iso || '');
            return dt.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        }
        function renderGrowthTopCard(ctx) {
            const card = document.getElementById('growthTopCard');
            const body = document.getElementById('growthTopBody');
            if (!card || !body) return;
            const f0 = n => Number.isFinite(n) ? Math.round(n).toLocaleString('pl-PL') : '–';
            const pc = (x, dgt = 1) => Number.isFinite(x) ? (x * 100).toFixed(dgt).replace('.', ',') + '%' : '–';
            const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

            // Source selector (live / latest / any snapshot)
            const sel = document.getElementById('growthTopSource');
            const snaps = getCachedSnapshots();
            const choice = getProjectionSourceChoice();
            if (sel) {
                const opts = [['live', 'Dane bieżące (live)']];
                opts.push(['latest', 'Najnowszy snapshot' + (snaps.length ? ` (${fmtSnapDateShort(snaps[snaps.length - 1].date)})` : ' (brak)')]);
                snaps.slice().reverse().slice(0, 90).forEach(x => opts.push([x.date, `Snapshot ${fmtSnapDateShort(x.date)} · ${f0(x.total)} PLN`]));
                if (!opts.some(o => o[0] === choice)) opts.push([choice, `(usunięty) ${choice}`]);
                const html = opts.map(o => `<option value="${esc(o[0])}">${esc(o[1])}</option>`).join('');
                if (sel._lastHtml !== html) { sel.innerHTML = html; sel._lastHtml = html; }
                sel.value = choice;
            }

            if (!ctx.hmReady) {
                body.innerHTML = `<div style="color:var(--yellow);">Brak parametrów modelu (js/projection_params.js nie wczytany) - tabela niedostępna. Uruchom refresh_projection_params.py.</div>`;
                return;
            }
            const HM = ctx.HM;
            const P = window.PROJECTION_PARAMS || {};
            const w = ctx.horizonWeights || {};
            window._growthTopWeights = w;
            const start = new Date(ctx.startDate.getTime());
            const addY = y => { const dt = new Date(start.getTime()); dt.setFullYear(dt.getFullYear() + y); return dt; };
            const H = GROWTH_TOP_HORIZONS.map(y => ({ key: 'y' + y, years: y, endDate: addY(y) }));
            const infl = parseFloat(ctx.inflationPct) || 0;
            const bondRate = (Number(ctx.loanRatePct) || 7) / 100;
            const surplusEnd = new Date('2030-02-28T23:59:59');

            const includeSurplusToggle = document.getElementById('sim-growth-include-surplus');
            const includeSurplus = includeSurplusToggle ? includeSurplusToggle.checked : true;

            // Dynamic deposits from Monthly Budget (budgetData / budgetData_v2)
            let totalFutureSurplus = 0, firstYearSurplus = 0, futureMonthsCount = 0;
            const end1Y = addY(1);
            let checkD = new Date(start.getFullYear(), start.getMonth() + 1, 1, 12, 0, 0);
            while (checkD <= surplusEnd) {
                futureMonthsCount++;
                const dep = (typeof getBudgetDepositForDate === 'function') ? getBudgetDepositForDate(checkD) : 0;
                totalFutureSurplus += dep;
                if (checkD <= end1Y) firstYearSurplus += dep;
                checkD = new Date(checkD.getFullYear(), checkD.getMonth() + 1, 1, 12, 0, 0);
            }
            const avgSurplusMonthly = futureMonthsCount > 0 ? (totalFutureSurplus / futureMonthsCount) : 0;

            const cacheKey = [P.generated, start.toISOString(), ctx.loan, ctx.cash, ctx.cashEurPLN, ctx.stocks, bondRate,
                includeSurplus ? totalFutureSurplus : 0, includeSurplus,
                Object.keys(w).sort().map(k => k + ':' + w[k].toFixed(5)).join(',')].join('|');
            if (window._growthTopCacheKey !== cacheKey || !window._growthTopCache) {
                const t0 = (typeof performance !== 'undefined') ? performance.now() : Date.now();
                window._growthTopCache = HM.project({
                    baseType: 'networth', loan: ctx.loan, cash: ctx.cash, cashEurPLN: ctx.cashEurPLN, totalStocks: ctx.stocks,
                    investment: ctx.investment, bondRate, weights: w, startDate: start, horizons: H,
                    getDeposit: includeSurplus ? (typeof getBudgetDepositForDate === 'function' ? getBudgetDepositForDate : null) : null,
                    netSurplus: includeSurplus ? avgSurplusMonthly : 0,
                    surplusEnd, trials: GROWTH_TOP_TRIALS, seed: HM.DEFAULT_MC_SEED
                });
                window._growthTopCache.ms = ((typeof performance !== 'undefined') ? performance.now() : Date.now()) - t0;
                window._growthTopCacheKey = cacheKey;
            }
            const res = window._growthTopCache;
            const nw0 = ctx.loan + ctx.cash + ctx.cashEurPLN + ctx.stocks;

            // ---- warnings (visible, never silent)
            const warns = [];
            if (window._projectionSourceWarning) warns.push(esc(window._projectionSourceWarning));
            if (ctx.horizonWeightsSource === 'live-fallback') warns.push('Snapshot nie ma listy pozycji - wagi spółek z bieżących pozycji (live).');
            const cov = HM.coverage(w);
            cov.unknown.forEach(u => warns.push(`<b>${esc(u.ticker)}</b> (${pc(u.weight)} portfela): <b>brak parametrów - przybliżenie</b> (CAPM: β ${u.beta.toFixed(2)} - ${esc(u.betaSource)}; σ ${Math.round(u.vol * 100)}% - ${esc(u.volSource)}; E[r] 10 l. ≈ ${pc(u.expected10)}). Parametry dolicza cotygodniowe odświeżenie (cron), jeśli spółka jest w holdings.json lub najnowszym snapshocie.`));
            if (!Object.keys(w).length && ctx.stocks > 0) warns.push('Brak wag spółek - akcje liczone tylko jako kwota bez modelu per spółka.');
            const st = HM.staleness(P);
            (st?.warnings || []).forEach(t => warns.push(esc(t)));
            if (Object.keys(w).length) {
                const saved = [5, 10, 15].map(y => ({ y, v: parseFloat(localStorage.getItem('expected_growth_' + y)), m: HM.portfolioStats(w, y).muArith * 100 }));
                const stale = saved.filter(g => Number.isFinite(g.v) && Math.abs(g.v - g.m) > 0.5);
                if (stale.length) {
                    warns.push(`Zapisane stopy przycisków „5/10/15 lat” w Prognozie Wypłat: ${saved.map(g => Number.isFinite(g.v) ? g.v.toFixed(1) : '–').join(' / ')}% ≠ model μ ${saved.map(g => g.m.toFixed(1)).join(' / ')}% (dotyczą tylko po kliknięciu tych przycisków). `
                        + `<button type="button" class="btn btn-reset" onclick="resetSavedGrowthToModel()" style="padding:1px 6px;font-size:0.62rem;color:var(--purple);border:1px solid rgba(147,51,234,0.4);">Ustaw z modelu</button>`);
                }
            }
            const capmRf = (typeof ctx.Sim.getRiskFreeRate === 'function') ? ctx.Sim.getRiskFreeRate() : null;
            const rf10 = (P.derived?.rf10 || 0) * 100;
            const capmNote = (Number.isFinite(capmRf) && Math.abs(capmRf - rf10) > 0.25)
                ? ` · Rf/MRP z panelu CAPM (${capmRf.toFixed(2)}%) nie są używane przez model (UST10Y ${rf10.toFixed(2)}%, ${esc(P.config?.usCurve?.date || '?')}) - dotyczą tylko ręcznego CAPM.`
                : '';

            // ---- inputs used (sanity check)
            const srcLabel = ctx.projPin
                ? `snapshot <b>${esc(fmtSnapDateShort(ctx.projPin.date))}</b>${choice === 'latest' ? ' (najnowszy)' : ''}`
                : `<b>dane bieżące</b> (Dane wejściowe + pozycje + ceny live)`;
            const nWeights = Object.keys(w).length;
            const wSrc = ctx.horizonWeightsSource === 'snapshot' ? `z pozycji snapshotu (${nWeights} spółek)` : `z bieżących pozycji (${nWeights} spółek)`;
            const totalDiff = Number.isFinite(ctx.total) && Math.abs(ctx.total - nw0) > 1
                ? ` <span title="Pole 'total' ≠ suma składników (np. inne pozycje)">(total w danych: ${f0(ctx.total)})</span>` : '';
            const surplusHtml = includeSurplus && totalFutureSurplus > 0
                ? `Dopłaty dynamiczne (Monthly Budget): <b>+${f0(totalFutureSurplus)}</b> PLN do 02.2030 (śr. <b>${f0(avgSurplusMonthly)}</b> PLN/mc; +1 rok: <b>+${f0(firstYearSurplus)}</b> PLN)`
                : (includeSurplus
                    ? `Nadwyżka inwestowana: <b>0</b> PLN/mc do 02.2030 (brak dodatnich nadwyżek w budżecie)`
                    : `Dopłaty do 02.2030: <b>wyłączone</b> (0 PLN/mc dopłat)`);

            const inputsHtml = [
                `Źródło: ${srcLabel} · start ${start.toLocaleDateString('pl-PL')}`,
                `Majątek: <b>${f0(nw0)}</b> PLN${totalDiff} = akcje <b>${f0(ctx.stocks)}</b> + Bond <b>${f0(ctx.loan)}</b> (${(bondRate * 100).toFixed(2)}%) + gotówka <b>${f0(ctx.cash + ctx.cashEurPLN)}</b> (0%)`,
                surplusHtml,
                `Inflacja (kolumny realne): <b>${infl.toFixed(2).replace('.', ',')}%</b> · wagi ${wSrc} · σ portfela ${pc(res.stats?.vol, 0)}`
            ].map(x => `<div>${x}</div>`).join('');

            // ---- tables
            const yearsOf = h => (h.endDate - start) / (365.25 * 86400000);
            const defl = h => Math.pow(1 + infl / 100, yearsOf(h));
            const table = (scope, title, base) => {
                const rows = H.map(h => {
                    const r = res.mc.byScope[scope][h.key];
                    if (!r) return '';
                    const k = defl(h);
                    const cagr = base > 0 ? Math.pow(r.p50 / base, 1 / h.years) - 1 : NaN;
                    const dateTxt = `${String(h.endDate.getMonth() + 1).padStart(2, '0')}.${h.endDate.getFullYear()}`;
                    return `<tr>
                        <td style="text-align:left;color:var(--muted);white-space:nowrap;">+${h.years} ${h.years === 1 ? 'rok' : (h.years < 5 ? 'lata' : 'lat')} <span style="opacity:0.7;">(${dateTxt})</span></td>
                        <td style="color:var(--red);">${f0(r.p10)}</td><td style="color:var(--purple);font-weight:700;">${f0(r.p50)}</td><td style="color:var(--green);">${f0(r.p90)}</td>
                        <td style="color:var(--red);border-left:1px solid var(--border);">${f0(r.p10 / k)}</td><td style="color:var(--purple);font-weight:700;">${f0(r.p50 / k)}</td><td style="color:var(--green);">${f0(r.p90 / k)}</td>
                        <td style="color:var(--muted);" title="Roczne tempo wzrostu mediany (nominalnie; z dopłatami, jeśli są)">${pc(cagr)}</td>
                    </tr>`;
                }).join('');
                return `<div style="flex:1 1 100%;min-width:0;overflow-x:auto;">
                    <div style="font-weight:700;font-size:0.72rem;margin:4px 0 2px 0;">${title} <span style="color:var(--muted);font-weight:400;">dziś ${f0(base)} PLN</span></div>
                    <table class="growth-top-table" style="width:100%;border-collapse:collapse;font-size:0.66rem;text-align:right;">
                        <thead><tr style="color:var(--muted);font-size:0.58rem;">
                            <th style="text-align:left;">Horyzont</th><th colspan="3" style="text-align:center;">Nominalnie (PLN)</th><th colspan="3" style="text-align:center;border-left:1px solid var(--border);">Realnie (dzisiejsze PLN)</th><th>Mediana/r</th>
                        </tr><tr style="color:var(--muted);font-size:0.56rem;"><th></th><th>p10</th><th>p50</th><th>p90</th><th style="border-left:1px solid var(--border);">p10</th><th>p50</th><th>p90</th><th></th></tr></thead>
                        <tbody>${rows}</tbody>
                    </table></div>`;
            };
            const paramsLine = `Parametry modelu: <b>${esc(st?.paramsDate || P.generated || '?')}</b>${st && st.paramsAgeDays != null ? ` (${st.paramsAgeDays} dni temu)` : ''} · krzywa UST ${esc(P.config?.usCurve?.date || '?')} · ERP Damodaran ${esc(P.config?.erpImpliedDate || '?')} (${P.config?.erpImpliedPct ?? '?'}%) · mediana CMA ${esc(P.config?.cma10yGeoDate || '?')} (${P.config?.cma10yGeoPct ?? '?'}%)`;
            body.innerHTML = `
                <style>#growthTopCard .growth-top-table th, #growthTopCard .growth-top-table td { padding: 2px 6px !important; font-size: inherit !important; text-transform: none !important; letter-spacing: 0 !important; white-space: nowrap; line-height: 1.35 !important; height: auto !important; } #growthTopCard .growth-top-table tbody tr:nth-child(odd) { background: rgba(255,255,255,0.025); } #growthTopCard .growth-top-table thead tr:nth-child(2) th { text-align: right !important; }</style>
                <div class="growth-top-inputs" style="font-size:0.62rem;color:var(--muted);line-height:1.5;margin-bottom:4px;">${inputsHtml}</div>
                ${warns.length ? `<div class="growth-top-warn" style="font-size:0.62rem;color:var(--yellow);background:rgba(251,191,36,0.08);border:1px solid rgba(251,191,36,0.3);border-radius:6px;padding:4px 8px;margin-bottom:4px;line-height:1.45;">${warns.map(x => `<div>⚠ ${x}</div>`).join('')}</div>` : ''}
                <div style="display:flex;gap:12px;flex-wrap:wrap;">${table('netWorth', 'Majątek netto', nw0)}${table('stocks', 'Akcje (XTB + TR)', ctx.stocks)}</div>
                <div class="growth-top-foot" style="font-size:0.56rem;color:var(--muted);margin-top:4px;line-height:1.45;">
                    ${paramsLine}${capmNote}<br>
                    MC ${res.mc.trials} ścieżek, seed ${res.mc.seed} (te same dane → te same liczby), t-Student ν=${res.mc.studentTDf}, pary antytetyczne + zmienna kontrolna (błąd MC ≲1%).
                    p10/p90 = 10% szans na gorszy / lepszy wynik <i>w ramach modelu</i>. Realnie = nominalnie ÷ (1+inflacja)^lata. Przed podatkiem Belki. Szacunki, nie gwarancja - PROJECTION_METHOD.md.
                </div>`;
        }

        window.assetEarningsMode = localStorage.getItem('asset_earnings_mode') || 'model';
        window.setAssetEarningsMode = function (mode) {
            window.assetEarningsMode = (mode === 'history') ? 'history' : 'model';
            try { localStorage.setItem('asset_earnings_mode', window.assetEarningsMode); } catch (e) {}
            const btnM = document.getElementById('btnAssetEarnModel');
            const btnH = document.getElementById('btnAssetEarnHistory');
            if (btnM) btnM.classList.toggle('active', window.assetEarningsMode === 'model');
            if (btnH) btnH.classList.toggle('active', window.assetEarningsMode === 'history');
            if (window.assetEarningsMode === 'history' && !window._fullSnapshotsLoaded && window.location.protocol.startsWith('http')) {
                ensureFullSnapshots();
            }
            if (window._lastCalculatedD) {
                renderAssetEarningsTile(window._lastCalculatedD, window._lastLiveStocks || 0, window._lastIdleCash || 0);
            }
        };

        function renderAssetEarningsTile(d, liveStocks, idleCash) {
            if (!d) return;
            window._lastCalculatedD = d;
            window._lastLiveStocks = liveStocks;
            window._lastIdleCash = idleCash;

            const tile = document.getElementById('assetEarningsTile');
            const body = document.getElementById('assetEarningsBody');
            const noteEl = document.getElementById('assetEarningsNote');
            if (!tile || !body) return;

            const mode = (window.assetEarningsMode === 'history') ? 'history' : 'model';
            const btnM = document.getElementById('btnAssetEarnModel');
            const btnH = document.getElementById('btnAssetEarnHistory');
            if (btnM) btnM.classList.toggle('active', mode === 'model');
            if (btnH) btnH.classList.toggle('active', mode === 'history');

            const horizons = [
                { label: '1D', days: 1 },
                { label: '7D', days: 7 },
                { label: '30D', days: 30 },
                { label: '3M', days: 90 },
                { label: '1R', days: 365 }
            ];
            const fmtS = (v) => {
                if (!Number.isFinite(v)) return '–';
                const abs = Math.abs(Math.round(v));
                const sign = v > 0.4 ? '+' : (v < -0.4 ? '-' : '');
                return sign + abs.toLocaleString('pl-PL') + ' zł';
            };
            const clr = (v) => !Number.isFinite(v) ? 'var(--muted)' : (v > 0.4 ? 'var(--green)' : (v < -0.4 ? 'var(--red)' : 'var(--muted)'));

            if (mode === 'model') {
                const bondBase = Number(d.loan) || 0;
                const bondRate = (Number(d.loanRate) || 7) / 100;
                const stocksBase = Number(liveStocks) || 0;
                const cashBase = Number(idleCash) || 0;

                let eqRate = 0.08;
                let eqSource = 'CAPM';
                const HM = (typeof PortfolioSimulation !== 'undefined') ? PortfolioSimulation.HorizonModel : null;
                const w = window._growthTopWeights;
                if (HM && w && Object.keys(w).length > 0 && typeof HM.portfolioStats === 'function') {
                    try {
                        const stats1y = HM.portfolioStats(w, 1);
                        if (stats1y && Number.isFinite(stats1y.muArith)) {
                            eqRate = stats1y.muArith;
                            eqSource = 'HorizonModel p.a.';
                        }
                    } catch (e) {}
                } else if (typeof calcPortfolioCapmYield === 'function') {
                    const capmVal = calcPortfolioCapmYield();
                    if (Number.isFinite(capmVal) && capmVal > -0.5) {
                        eqRate = capmVal / 100;
                    }
                } else if (Number.isFinite(Number(d.expected_return))) {
                    eqRate = Number(d.expected_return) / 100;
                }

                const bondVals = horizons.map(h => bondBase * (Math.pow(1 + bondRate, h.days / 365) - 1));
                const stockVals = horizons.map(h => stocksBase * (Math.pow(1 + eqRate, h.days / 365) - 1));
                const cashVals = horizons.map(() => 0);
                const totalVals = horizons.map((_, i) => bondVals[i] + stockVals[i] + cashVals[i]);

                const mkRow = (label, base, vals, bold) => {
                    const st = bold ? 'font-weight:700;border-top:1px solid rgba(255,255,255,0.12);' : '';
                    const cells = vals.map(v => `<td style="text-align:right;color:${clr(v)};${st}">${fmtS(v)}</td>`).join('');
                    return `<tr><td style="color:${bold ? '#fff' : 'var(--text)'};${st}">${label} <span style="color:var(--muted);font-size:0.62rem;">(${Math.round(base).toLocaleString('pl-PL')} zł)</span></td>${cells}</tr>`;
                };

                body.innerHTML = `<table class="asset-earnings-table">
                    <thead><tr><th>Aktywo</th>${horizons.map(h => `<th style="text-align:right;">${h.label}</th>`).join('')}</tr></thead>
                    <tbody>
                        ${mkRow('Bond', bondBase, bondVals, false)}
                        ${mkRow(`Akcje (${(eqRate * 100).toFixed(1)}% ${eqSource})`, stocksBase, stockVals, false)}
                        ${mkRow('Gotówka (0%)', cashBase, cashVals, false)}
                        ${mkRow('Razem', bondBase + stocksBase + cashBase, totalVals, true)}
                    </tbody></table>`;
                if (noteEl) {
                    noteEl.textContent = `Tryb: model oczekiwany (procent składany z bieżącego kapitału; bez dopłat; akcje wg ${eqSource} ${(eqRate * 100).toFixed(1)}%/r).`;
                }
                return;
            }

            const snaps = getSortedSnapshots();
            if (snaps.length < 2) {
                body.innerHTML = '<div style="font-size:0.74rem;color:var(--muted);padding:4px 0;">Za mało snapshotów do porównania historycznego.</div>';
                if (noteEl) noteEl.textContent = '';
                return;
            }
            const latest = snaps[snaps.length - 1];
            const latestMs = new Date(latest.date).getTime();
            const findAnchor = (days) => {
                const targetMs = latestMs - days * 86400000;
                const tolMs = Math.max(2, Math.round(days * 0.25)) * 86400000;
                let best = null;
                let bestDist = Infinity;
                for (let i = snaps.length - 2; i >= 0; i--) {
                    const ms = new Date(snaps[i].date).getTime();
                    const dist = Math.abs(ms - targetMs);
                    if (dist < bestDist) {
                        bestDist = dist;
                        best = snaps[i];
                    }
                }
                return (best && bestDist <= tolMs) ? best : null;
            };

            const currBondProfit = getLoanProfitAtDate(latest.date);
            const currStockProfit = (typeof getSnapshotStocksProfit === 'function') ? getSnapshotStocksProfit(latest) : (latest.profit_pln || 0);
            const bondHist = [];
            const stockHist = [];
            const cashHist = [];
            const totalHist = [];

            horizons.forEach(h => {
                const prev = findAnchor(h.days);
                if (!prev) {
                    bondHist.push(NaN);
                    stockHist.push(NaN);
                    cashHist.push(NaN);
                    totalHist.push(NaN);
                    return;
                }
                const db = currBondProfit - getLoanProfitAtDate(prev.date);
                const prevStockProfit = (typeof getSnapshotStocksProfit === 'function') ? getSnapshotStocksProfit(prev) : (prev.profit_pln || 0);
                const ds = currStockProfit - prevStockProfit;
                const dc = 0;
                bondHist.push(db);
                stockHist.push(ds);
                cashHist.push(dc);
                totalHist.push(db + ds + dc);
            });

            const mkHistRow = (label, vals, bold) => {
                const st = bold ? 'font-weight:700;border-top:1px solid rgba(255,255,255,0.12);' : '';
                return `<tr><td style="color:${bold ? '#fff' : 'var(--text)'};${st}">${label}</td>${vals.map(v => `<td style="text-align:right;color:${clr(v)};${st}">${fmtS(v)}</td>`).join('')}</tr>`;
            };

            body.innerHTML = `<table class="asset-earnings-table">
                <thead><tr><th>Aktywo (zysk z kapitału)</th>${horizons.map(h => `<th style="text-align:right;">${h.label}</th>`).join('')}</tr></thead>
                <tbody>
                    ${mkHistRow('Bond (odsetki netto)', bondHist, false)}
                    ${mkHistRow('Akcje (zmiana P/L)', stockHist, false)}
                    ${mkHistRow('Gotówka (odsetki 0%)', cashHist, false)}
                    ${mkHistRow('Razem zysk z aktywów', totalHist, true)}
                </tbody></table>`;
            if (noteEl) {
                noteEl.textContent = `Tryb: historia snapshotów do ${fmtSnapDateShort(latest.date)} (odsetki Bond + delta P/L akcji, bez wpływu nowych wpłat). "–" = brak snapshotu w oknie.`;
            }
        }
        window.renderAssetEarningsTile = renderAssetEarningsTile;
        window.resetSavedGrowthToModel = function () {
            const HM = (typeof PortfolioSimulation !== 'undefined') ? PortfolioSimulation.HorizonModel : null;
            const w = window._growthTopWeights || {};
            if (!HM || !Object.keys(w).length) { showToast('Model niedostępny', 'warning'); return; }
            const vals = [5, 10, 15].map(y => {
                const v = (HM.portfolioStats(w, y).muArith * 100).toFixed(2);
                localStorage.setItem('expected_growth_' + y, v);
                return v;
            });
            ['growth-5y', 'growth-10y', 'growth-15y'].forEach((id, i) => { const el = document.getElementById(id); if (el) el.value = vals[i]; });
            window.simStockCapmTouched = false;
            window.simStockVolTouched = false;
            window.currentSimDuration = null;
            window._heroSimCacheKey = null; window._heroSimCache = null; window._stockProjCacheKey = null; window._growthTopCacheKey = null;
            if (typeof _calc === 'function') _calc({ heavy: true });
            showToast(`Stopy 5/10/15 lat ustawione z modelu: ${vals.join(' / ')}%`, 'success');
        };

        window.refreshProjectionModel = async function () {
            const btns = Array.from(document.querySelectorAll('.btn-refresh-proj, #btnRefreshProjection'));
            const origHtmlMap = new Map();
            btns.forEach(b => {
                origHtmlMap.set(b, b.innerHTML);
                b.disabled = true;
                b.innerHTML = '<i class="ph ph-arrows-clockwise" style="display:inline-block;animation:spin 1s linear infinite;"></i> Pobieranie…';
            });
            if (typeof showToast === 'function') {
                showToast('Pobieram świeże wyceny FCF, stopy UST i zmienności dla każdej pozycji… (ok. 15-25s)', 'info');
            }
            let fetched = false;
            try {
                const url = window.location.protocol === 'file:'
                    ? 'http://localhost:8000/api/refresh_projection_params'
                    : '/api/refresh_projection_params';
                const res = await fetch(url, { method: 'POST' });
                if (!res.ok) throw new Error('Błąd serwera: ' + res.status);
                const data = await res.json();
                if (!data.success) throw new Error(data.error || 'Nieznany błąd');
                if (data.params) {
                    window.PROJECTION_PARAMS = data.params;
                }
                fetched = true;
            } catch (e) {
                console.error('Refresh projection error:', e);
                if (typeof showToast === 'function') {
                    showToast('Nie udało się odświeżyć przez serwer (' + e.message + '). Uruchom w terminalu: python dashboard/refresh_projection_params.py', 'error');
                }
            }
            if (fetched) {
                try {
                    window._growthTopCacheKey = null;
                    window._stockProjCacheKey = null;
                    window._heroSimCacheKey = null;
                    if (typeof _calc === 'function') _calc({ heavy: true });
                    if (typeof renderCapmModelTable === 'function') renderCapmModelTable();
                    if (typeof showToast === 'function') {
                        showToast('Prognozy dla wszystkich pozycji w portfelu zostały zaktualizowane!', 'success');
                    }
                } catch (e) {
                    console.error('Refresh projection render error:', e);
                    if (typeof showToast === 'function') {
                        showToast('Parametry pobrane, ale przeliczenie widoku padło (' + e.message + '). Odśwież stronę.', 'error');
                    }
                }
            }
            btns.forEach(b => {
                b.disabled = false;
                if (origHtmlMap.has(b)) b.innerHTML = origHtmlMap.get(b);
            });
        };

        /** PFRON amount per payment as identified in INCOME_DO_2030-02.md ([MM] 2026-03-06 "PFRON" 1 992,75). */
        const PFRON_PAYMENT_PLN = 1992.75;
        /**
         * Sum of future PFRON payments from budget rows (after the current month, up to 02.2030):
         * rows with otherDesc containing "PFRON" or otherIncome == 1 992,75 (INCOME_DO_2030-02.md identification).
         * No synthetic 2000 PLN semesters any more (2026-09-30).
         */
        function getRemainingPfronTotal(now) {
            const curKey = budgetKey(now.getFullYear(), now.getMonth());
            let total = 0;
            Object.keys(typeof budgetData !== 'undefined' ? budgetData : {}).forEach(key => {
                if (key <= curKey || key > '2030-02') return;
                const d = budgetData[key] || {};
                const amt = parseFloat(d.otherIncome) || 0;
                if ((d.otherDesc || '').toUpperCase().includes('PFRON') || Math.abs(amt - PFRON_PAYMENT_PLN) < 0.005) total += amt;
            });
            return total;
        }

        function getActiveIncomeForMonthKey(key) {
            const d = (typeof budgetData !== 'undefined' ? budgetData[key] : null) || {};
            const renta = getRentaForMonthKey(key);
            let stypendium = d.stypendium !== undefined ? d.stypendium : getScholarshipForMonth(key);
            if (stypendium === 0 && getScholarshipForMonth(key) > 0 && !(key in BUDGET_HISTORY)) {
                stypendium = getScholarshipForMonth(key);
            }
            // PFRON: taken only from budget rows (they already hold the 1 992,75 PLN payments listed in
            // INCOME_DO_2030-02.md). The former automatic +2000 PLN in empty Mar/Oct months double-counted
            // (e.g. 2027-09 row + auto 2027-10) and was removed on 2026-09-30.
            const otherIncome = d.otherIncome || 0;
            return { renta, stypendium, otherIncome, total: renta + stypendium + otherIncome };
        }

        function getBudgetDepositForDate(dt) {
            const pad = n => String(n).padStart(2, '0');
            const k = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}`;
            const inc = getActiveIncomeForMonthKey(k).total;
            const d = (typeof budgetData !== 'undefined' ? budgetData[k] : null) || {};
            const exp = d.expenses || 0;
            return Math.max(0, inc - exp);
        }
        window.getBudgetDepositForDate = getBudgetDepositForDate;

        function getLoanValueAtDateStr(dateStr) {
            if (typeof calculateStrategy !== 'function') {
                return parseFloat(document.getElementById('in-loan')?.value) || 0;
            }
            const loanT = calculateStrategy('Person A', dateStr);
            const loanA = calculateStrategy('Person B', dateStr);
            return (loanT?.totalVal || 0) + (loanA?.totalVal || 0);
        }

        function getPassiveIncomeForMonth(y, m, loanRate) {
            const daysInMonth = new Date(y, m + 1, 0).getDate();
            const monthStartStr = `${y}-${String(m + 1).padStart(2, '0')}-01`;
            const loanVal = getLoanValueAtDateStr(monthStartStr);
            const loanInterest = loanVal * loanRate * daysInMonth / 365;
            const d = getInputs();
            const cashPLN = (d.cash || 0) + ((d.cash_eur || 0) * (d.eurpln || 1));
            const cashInterest = cashPLN * PortfolioSimulation.CASH_YIELD * daysInMonth / 365;
            return loanInterest + cashInterest;
        }

        function createSurvivalEconomicsGetter(baseMonthlyExpenses) {
            const loanRate = (typeof getLoanRate === 'function' ? getLoanRate() : 0.07);
            return function getMonthEconomics(monthIdx, monthDate) {
                const y = monthDate.getFullYear();
                const m = monthDate.getMonth();
                const key = budgetKey(y, m);
                const active = getActiveIncomeForMonthKey(key);
                return {
                    activeIncome: active.total,
                    passiveIncome: getPassiveIncomeForMonth(y, m, loanRate),
                    expenses: baseMonthlyExpenses,
                    renta: active.renta,
                    stypendium: active.stypendium,
                    otherIncome: active.otherIncome
                };
            };
        }

        window.simSurvivalExpensesTouched = false;

        /** Active income for the current calendar month from budget (renta + stypendium + other). */
        function getCurrentMonthBudgetIncome() {
            const now = new Date();
            const key = budgetKey(now.getFullYear(), now.getMonth());
            const d = (typeof budgetData !== 'undefined' ? budgetData[key] : null) || {};
            const renta = getRentaForMonthKey(key);
            let stypendium = d.stypendium !== undefined ? d.stypendium : getScholarshipForMonth(key);
            if (stypendium === 0 && getScholarshipForMonth(key) > 0 && !(key in BUDGET_HISTORY)) {
                stypendium = getScholarshipForMonth(key);
            }
            const otherIncome = d.otherIncome || 0;
            const total = renta + stypendium + otherIncome;
            const monthLabel = now.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
            return { key, renta, stypendium, otherIncome, total, monthLabel };
        }

        /**
         * Default monthly ACTIVE income assumed by projections during accumulation (10.2026-02.2030).
         * Orzeczenie social security 30.10.2026: renta do 31.10.2028 (okres 11.2026-10.2028, 24 raty).
         * Deliberately NOT the raw budgetData_v2 average, because budget rows also
         * contain items the file classifies as "niepewne" (PFRON 2027-03/2027-09/2028-09/2029-09, stypendium 2029/30 = 13 471 PLN).
         * Update this constant when the social security period or INCOME_DO_2030-02.md changes.
         */
        // 2026-11-12: renta wrocila (social security 30.10.2026, do 2028-10) + stypendium 1500 do 2028-10, potem 1100 do 2030-02.
        // 10.2026-02.2030 (41 mies.): renta 49 712,04 (24 x 1800,43 + 4 x 1625,43, 11.2026-10.2028)
        // + stypendium 42 800 (2026/27 9x1500, 2027/28 9x1500, 2028/29 1500+8x1100, 2029/30 5x1100)
        // + PFRON pewne/prawdopodobne 5 978,25 = 98 490,29 / 41 = 2 402,20 PLN/mc. Was 870.20 (renta 0, styp. 29 700).
        const ACCUMULATION_INCOME_FALLBACK_PLN = 2402.20;
        function getProjectionActiveIncome(_fromDate) {
            return ACCUMULATION_INCOME_FALLBACK_PLN;
        }
        window.getProjectionActiveIncome = getProjectionActiveIncome; // used by js/modules/llm_prompts.js

        function formatActiveIncomeBreakdown(inc) {
            const label = inc.monthLabel || (inc.y !== undefined
                ? new Date(inc.y, inc.m, 1).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' })
                : 'bieżący miesiąc');
            return `<span style="color:var(--muted);">${label}:</span> Renta <b>${fmt(inc.renta)}</b> · Stypendium <b>${fmt(inc.stypendium)}</b> · Inne <b>${fmt(inc.otherIncome)}</b> · <b style="color:var(--blue);">${fmt(inc.renta + inc.stypendium + inc.otherIncome)} PLN/mc</b>`;
        }

        function syncStandaloneActiveFromBudget() {
            const inc = getCurrentMonthBudgetIncome();
            const el = document.getElementById('in-standalone-active');
            if (el) el.value = String(inc.total);
            const sub = document.getElementById('standaloneActiveSub');
            if (sub) {
                sub.innerHTML = formatActiveIncomeBreakdown(inc) +
                    ` · <button type="button" onclick="scrollToSection('budgetCard')" style="background:none;border:none;color:var(--cyan);cursor:pointer;font-size:inherit;padding:0;text-decoration:underline;">Edytuj budżet</button>`;
            }
            const strip = document.getElementById('incomeActiveMonthStrip');
            if (strip) strip.innerHTML = formatActiveIncomeBreakdown(inc);
            const monthLbl = document.getElementById('auditActiveMonthLabel');
            if (monthLbl) monthLbl.textContent = `(${inc.monthLabel})`;
            return inc;
        }

        function ensureScholarshipThroughGraduation() {
            const known = scholarshipDb.filter(s => s.startYear >= 2024).sort((a, b) => a.startYear - b.startYear);
            const lastAmt = known.length ? known[known.length - 1].amount : 1100;
            for (let y = 2026; y <= 2029; y++) {
                if (scholarshipDb.some(s => s.startYear === y)) continue;
                if (removedScholarshipYears.has(y)) continue;
                scholarshipDb.push({
                    startYear: y,
                    amount: lastAmt,
                    endMonth: y === 2029 ? '2030-02' : null
                });
            }
            scholarshipDb = sanitizeScholarshipDb(scholarshipDb);
        }

        function loadScholarship() {
            const saved = sanitizeScholarshipDb(LS('scholarshipDb', DEFAULT_SCHOLARSHIP));
            scholarshipDb = saved.length ? saved : JSON.parse(JSON.stringify(DEFAULT_SCHOLARSHIP));
            ensureScholarshipThroughGraduation();
            syncScholarshipBudgetData();
            renderScholarshipList();
            populateScholarYearSelect();
        }

        function populateScholarYearSelect() {
            const sel = document.getElementById('schol-year');
            sel.innerHTML = '';
            const currentYear = new Date().getFullYear();
            for (let y = currentYear - 1; y <= currentYear + 5; y++) {
                const opt = document.createElement('option');
                opt.value = y;
                opt.textContent = `${y}/${y + 1}`;
                if (y === currentYear) opt.selected = true;
                sel.appendChild(opt);
            }
        }

        async function addScholarshipYear() {
            const startYear = parseInt(document.getElementById('schol-year').value);
            const amount = parseFloat(document.getElementById('schol-amount').value) || 0;
            const endMonthVal = document.getElementById('schol-end-month').value; // e.g. "01", "02", or ""
            
            if (!startYear || amount <= 0) return;

            let endMonth = null;
            if (endMonthVal) {
                const isNextYear = ["01", "02", "03", "04", "05"].includes(endMonthVal);
                const year = isNextYear ? startYear + 1 : startYear;
                endMonth = `${year}-${endMonthVal}`;
            }
            
            // 1. Update the Scholarship Database
            scholarshipDb = scholarshipDb.filter(s => s.startYear !== startYear);
            scholarshipDb.push({ startYear, amount, endMonth });
            scholarshipDb = sanitizeScholarshipDb(scholarshipDb);
            SS('scholarshipDb', scholarshipDb);
            removedScholarshipYears.delete(startYear);
            persistRemovedScholarshipYears();
            markSemesterScholarshipMonths(startYear, false);
            renderScholarshipList();
            
            // Reset the end month select in the UI
            document.getElementById('schol-end-month').value = "";
            
            // 2. Force-update any saved budget rows so the new value overrides the saved 0s / handles cutoff
            const toSave = sanitizeBudgetData(LS('budgetData_v2', {}));
            let updated = false;
            
            const overrideMonth = (y, m) => {
                const key = `${y}-${String(m).padStart(2, '0')}`;
                if (!(key in BUDGET_HISTORY)) {
                    const activeAmt = getScholarshipForMonth(key);
                    if (!toSave[key]) toSave[key] = {};
                    toSave[key].stypendium = activeAmt;
                    if (!budgetData[key]) budgetData[key] = {};
                    budgetData[key].stypendium = activeAmt;
                    updated = true;
                }
            };

            // Oct, Nov, Dec of the starting year
            for (let m = 10; m <= 12; m++) overrideMonth(startYear, m);
            // Jan through Jun of the next year
            for (let m = 1; m <= 6; m++) overrideMonth(startYear + 1, m);
            
            if (updated) SS('budgetData_v2', toSave);
            
            // 3. Re-render the budget table with the new numbers
            renderBudget();
            
            // 4. Save to backend and show visual success message
            const el = document.getElementById('scholStatus');
            try { 
                await persistAppStatePatch({ scholarshipDb, budgetData_v2: toSave }); 
                if (el) { el.textContent = 'Zaktualizowano budżet!'; el.style.color = 'var(--green)'; setTimeout(()=>el.textContent='', 3000); }
            } catch (e) {
                if (el) { el.textContent = 'Zapisano lokalnie'; el.style.color = 'var(--yellow)'; setTimeout(()=>el.textContent='', 3000); }
            }
        }

        async function deleteScholarshipYear(startYear) {
            if (!confirm(`Czy usunąć stypendium ${startYear}/${startYear + 1}?`)) return;
            scholarshipDb = scholarshipDb.filter(s => s.startYear !== startYear);
            SS('scholarshipDb', scholarshipDb);
            removedScholarshipYears.add(startYear);
            persistRemovedScholarshipYears();
            markSemesterScholarshipMonths(startYear, true);
            const toSave = sanitizeBudgetData(LS('budgetData_v2', {}));
            let updated = false;
            const clearMonth = (y, m) => {
                const key = `${y}-${String(m).padStart(2, '0')}`;
                if (!(key in BUDGET_HISTORY)) {
                    const activeAmt = getScholarshipForMonth(key);
                    if (toSave[key]) toSave[key].stypendium = activeAmt;
                    if (budgetData[key]) budgetData[key].stypendium = activeAmt;
                    updated = true;
                }
            };
            for (let m = 10; m <= 12; m++) clearMonth(startYear, m);
            for (let m = 1; m <= 6; m++) clearMonth(startYear + 1, m);
            if (updated) SS('budgetData_v2', toSave);
            try {
                await persistAppStatePatch({ scholarshipDb, budgetData_v2: toSave });
            } catch (e) {
                console.warn('Scholarship persist error:', e);
            }
            renderScholarshipList();
            renderBudget();
        }

        function formatScholarshipRange(s) {
            const startText = `Paz ${s.startYear}`;
            let endText = `Cze ${s.startYear + 1}`;
            if (s.endMonth) {
                const [ey, em] = s.endMonth.split('-');
                const monthsMap = {
                    "10": `Paz ${ey}`,
                    "11": `Lis ${ey}`,
                    "12": `Gru ${ey}`,
                    "01": `Sty ${ey}`,
                    "02": `Lut ${ey}`,
                    "03": `Mar ${ey}`,
                    "04": `Kwi ${ey}`,
                    "05": `Maj ${ey}`,
                    "06": `Cze ${ey}`
                };
                endText = monthsMap[em] || endText;
            }
            return `${startText}  ${endText}`;
        }

        function renderScholarshipList() {
            const el = document.getElementById('scholList');
            if (!el) return;
            if (scholarshipDb.length === 0) {
                el.innerHTML = '<p style="color:var(--muted);">Brak wpisw. Add rok szkolny powyzej.</p>';
                return;
            }
            let html = '<table style="border-collapse:collapse;width:auto;"><thead><tr>'
                + '<th style="text-align:left;padding:5px 12px;font-size:0.7rem;color:var(--muted);text-transform:uppercase;"><i class="ph ph-calendar-blank"></i> Rok szkolny</th>'
                + '<th style="text-align:left;padding:5px 12px;font-size:0.7rem;color:var(--muted);text-transform:uppercase;"><i class="ph ph-timer"></i> Zakres miesiecy</th>'
                + '<th style="text-align:right;padding:5px 12px;font-size:0.7rem;color:var(--muted);text-transform:uppercase;"><i class="ph ph-money"></i> Kwota/mies.</th>'
                + '<th></th></tr></thead><tbody>';
            scholarshipDb.forEach(s => {
                let amtFmt = s.amount.toLocaleString('pl-PL', { minimumFractionDigits: 2 }).replace(',', '.');
                if (s.amountAfterFrom && s.amountAfter > 0) {
                    amtFmt += ` → ${s.amountAfter.toLocaleString('pl-PL', { minimumFractionDigits: 2 }).replace(',', '.')} od ${s.amountAfterFrom}`;
                }
                const rangeLabel = formatScholarshipRange(s);
                const endKey = s.endMonth || `${s.startYear + 1}-06`;
                html += `<tr style="border-bottom:1px solid var(--border);">
                    <td style="padding:5px 12px;font-weight:600;">${rangeLabel}</td>
                    <td style="padding:5px 12px;color:var(--muted);">${s.startYear}-10 <i class="ph ph-arrow-right" style="font-size:0.7rem;"></i> ${endKey}</td>
                    <td style="padding:5px 12px;text-align:right;color:var(--purple);font-weight:600;">${amtFmt} PLN</td>
                    <td style="padding:5px 8px;"><button class="btn-del" onclick="deleteScholarshipYear(${s.startYear})"><i class="ph ph-trash"></i></button></td>
                    </tr>`;
            });
            html += '</tbody></table>';
            el.innerHTML = html;
        }

        function budgetKey(y, m) {
            return `${y}-${String(m + 1).padStart(2, '0')}`;
        }

        function loadBudget() {
            budgetData = JSON.parse(JSON.stringify(BUDGET_HISTORY));
            const saved = sanitizeBudgetData(LS('budgetData_v2', {}));
            for (const k in saved) {
                const s = saved[k];
                if (k in BUDGET_HISTORY) {
                    budgetData[k] = s;
                } else {
                    budgetData[k] = {
                        renta: s.renta,
                        stypendium: s.stypendium,
                        otherIncome: s.otherIncome || 0,
                        otherDesc: s.otherDesc || '',
                        expenses: s.expenses || 0
                    };
                }
            }
            // Harmonogram renty (okres swiadczenia social security) wypelnia puste miesiace
            // w budgetData_v2 i zapisuje go na serwer.
            const defs = sanitizeBudgetDefaults(LS('budgetDefaults', { renta: RENTA_MONTHLY_NET_PLN, hurdleRate: 11.50 }));
            // Pole "Domyslna Renta" pokazuje stawke obowiazujaca 1 800,43 netto.
            // Stawki sprzed 01.03.2026 (1 620,67 / 1 709,81) sa przeterminowane -> migracja.
            const storedRenta = Number(defs.renta);
            const staleRenta = !Number.isFinite(storedRenta)
                || RENTA_LEGACY_DEFAULT_PLNS.some(v => Math.abs(v - storedRenta) < 0.005);
            const effectiveRenta = staleRenta ? RENTA_MONTHLY_NET_PLN : storedRenta;
            document.getElementById('budget-default-renta').value = effectiveRenta;
            if (staleRenta) {
                const nextDefs = { ...defs, renta: RENTA_MONTHLY_NET_PLN };
                SS('budgetDefaults', nextDefs);
                persistAppStatePatchQuietly({ budgetDefaults: nextDefs }, 'Renta domyslna');
            }
            syncRentaBudgetData();
            if (document.getElementById('auditHurdleRate')) {
                document.getElementById('auditHurdleRate').value = defs.hurdleRate !== undefined && defs.hurdleRate !== null ? parseFloat(defs.hurdleRate).toFixed(2) : '11.50';
            }
        }

        function setHurdlePreset(val) {
            document.getElementById('auditHurdleRate').value = val.toFixed(2);
            updateHurdleRate();
        }

        function updateHurdleRate() {
            const hr = parseFloat(document.getElementById('auditHurdleRate').value) || 11.50;
            const defs = sanitizeBudgetDefaults(LS('budgetDefaults', {}));
            defs.hurdleRate = hr;
            SS('budgetDefaults', defs);
            persistAppStatePatchQuietly({ budgetDefaults: defs }, 'Hurdle Rate');
            renderBudget(); // Re-trigger analytics
        }

        function toggleDataAudit() {
            const p = document.getElementById('dataAuditPanel');
            p.style.display = (p.style.display === 'none') ? 'block' : 'none';
        }

        function scrollToSection(id) {
            const el = document.getElementById(id);
            if (el) el.scrollIntoView({ behavior: 'smooth' });
        }

        async function scanForCatalysts(btn) {
            const oldHtml = btn.innerHTML;
            btn.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> Scanning Portfolio...';
            btn.disabled = true;
            
            // Simulating "AI Intelligence" scan
            await new Promise(resolve => setTimeout(resolve, 1500));
            
            btn.innerHTML = '<i class="ph ph-check"></i> Analysis Complete';
            btn.style.color = 'var(--green)';
            
            setTimeout(() => {
                btn.innerHTML = '<i class="ph ph-magnifying-glass"></i> Rescan Tickers';
                btn.style.color = '';
                btn.disabled = false;
            }, 3000);
        }

        function saveBudgetDefaults() {
            const renta = parseFloat(document.getElementById('budget-default-renta').value) || 0;
            const defaults = sanitizeBudgetDefaults({ renta });
            SS('budgetDefaults', defaults);
            persistAppStatePatchQuietly({ budgetDefaults: defaults }, 'Budget defaults');
        }

        async function saveBudget() {
            const rows = document.querySelectorAll('#budgetBody tr[data-key]');
            const toSave = sanitizeBudgetData(LS('budgetData_v2', {}));

            rows.forEach(tr => {
                const key = tr.dataset.key;
                const renta = parseFloat(tr.querySelector('.bud-renta').value) || 0;
                const stypendium = parseFloat(tr.querySelector('.bud-styp').value) || 0;
                const otherIncome = parseFloat(tr.querySelector('.bud-other').value) || 0;
                const otherDesc = tr.querySelector('.bud-desc').value || '';
                // Czynsz z przełącznika to tymczasowa nadwyżka - nie zapisujemy jej do danych źródłowych.
                const expenses = Math.max(0, (parseFloat(tr.querySelector('.bud-exp').value) || 0) - (parseFloat(tr.dataset.rentAdd) || 0));

                toSave[key] = { renta, stypendium, otherIncome, otherDesc, expenses };
                budgetData[key] = toSave[key];
                if (getScholarshipForMonth(key) > 0) setScholarshipMonthZeroed(key, stypendium === 0);
            });

            const budgetDefaults = sanitizeBudgetDefaults({ renta: parseFloat(document.getElementById('budget-default-renta').value) || 0 });
            SS('budgetData_v2', toSave);
            SS('budgetDefaults', budgetDefaults);
            renderBudget();
            const el = document.getElementById('budgetSaveStatus');
            try {
                await persistAppStatePatch({ budgetData_v2: toSave, budgetDefaults });
                el.textContent = 'Zapisano caly budzet do pliku!';
                el.style.color = 'var(--green)';
            } catch (e) {
                console.warn('Budget persist error:', e);
                el.textContent = 'Zapisano tylko lokalnie';
                el.style.color = 'var(--yellow)';
            }
            setTimeout(() => { el.textContent = ''; }, 3000);
        }

        async function saveBudgetRow(key) {
            const tr = document.querySelector(`#budgetBody tr[data-key="${key}"]`);
            if (!tr) return;

            const btn = tr.querySelector('.btn-save-row');
            const renta = parseFloat(tr.querySelector('.bud-renta').value) || 0;
            const stypendium = parseFloat(tr.querySelector('.bud-styp').value) || 0;
            const otherIncome = parseFloat(tr.querySelector('.bud-other').value) || 0;
            const otherDesc = tr.querySelector('.bud-desc').value || '';
            // Czynsz z przełącznika to tymczasowa nadwyżka - nie zapisujemy jej do danych źródłowych.
            const expenses = Math.max(0, (parseFloat(tr.querySelector('.bud-exp').value) || 0) - (parseFloat(tr.dataset.rentAdd) || 0));

            const rowData = { renta, stypendium, otherIncome, otherDesc, expenses };
            budgetData[key] = rowData;
            if (getScholarshipForMonth(key) > 0) setScholarshipMonthZeroed(key, stypendium === 0);

            const fullData = sanitizeBudgetData(LS('budgetData_v2', {}));
            fullData[key] = rowData;
            SS('budgetData_v2', fullData);

            if (btn) {
                btn.disabled = true;
                btn.innerHTML = '<i class="ph ph-check"></i>';
            }

            try {
                await persistAppStatePatch({ budgetData_v2: fullData });
                if (btn) {
                    btn.style.color = 'var(--green)';
                    setTimeout(() => {
                        btn.disabled = false;
                        btn.innerHTML = '<i class="ph ph-floppy-disk"></i>';
                        btn.style.color = '';
                        renderBudget();
                    }, 1000);
                }
            } catch (e) {
                console.warn('Budget row persist error:', e);
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = '<i class="ph ph-warning"></i>';
                    btn.style.color = 'var(--yellow)';
                }
            }
        }

        window.recalcBudgetLocal = function() {
            const rows = document.querySelectorAll('#budgetBody tr[data-key]');
            
            // Map to hold current input values
            const tempInputs = {};
            rows.forEach(tr => {
                const key = tr.dataset.key;
                const renta = parseFloat(tr.querySelector('.bud-renta').value) || 0;
                const styp = parseFloat(tr.querySelector('.bud-styp').value) || 0;
                const other = parseFloat(tr.querySelector('.bud-other').value) || 0;
                const expenses = parseFloat(tr.querySelector('.bud-exp').value) || 0;
                tempInputs[key] = { renta, styp, other, expenses };
            });

            let cumulative = 0;
            let y = BUDGET_START.getFullYear(), m = BUDGET_START.getMonth();
            while (new Date(y, m, 1) < BUDGET_END) {
                const key = budgetKey(y, m);
                const isHistorical = key in BUDGET_HISTORY;
                
                let renta = 0;
                let styp = 0;
                let other = 0;
                let expenses = 0;
                
                if (tempInputs[key]) {
                    renta = tempInputs[key].renta;
                    styp = tempInputs[key].styp;
                    other = tempInputs[key].other;
                    expenses = tempInputs[key].expenses;
                } else {
                    const d = budgetData[key] || {};
                    renta = getRentaForMonthKey(key);
                    styp = d.stypendium !== undefined ? d.stypendium : getScholarshipForMonth(key);
                    other = d.otherIncome || 0;
                    expenses = (d.expenses || 0) + getRentExpenseForMonth(key);
                }

                const net = renta + styp + other - expenses;
                cumulative += net;

                // Update row Net and Cumulative values dynamically
                const tr = document.querySelector(`#budgetBody tr[data-key="${key}"]`);
                if (tr) {
                    const netTd = tr.querySelector('td:nth-child(7)');
                    const cumTd = tr.querySelector('td:nth-child(10)');
                    if (netTd) {
                        netTd.textContent = (net >= 0 ? '+' : '') + net.toFixed(2);
                        netTd.style.color = net >= 0 ? 'var(--green)' : 'var(--red)';
                    }
                    if (cumTd) {
                        cumTd.textContent = cumulative.toLocaleString('pl-PL', { minimumFractionDigits: 2 }).replace(',', '.');
                        cumTd.style.color = cumulative >= 0 ? 'var(--green)' : 'var(--red)';
                    }
                }

                m++;
                if (m > 11) { m = 0; y++; }
            }
        }

        // ===== MONTHLY BUDGET: PORTFOLIO GROWTH TOOLTIP ON EACH DATE =====
        // Uses the same config as the "Prognoza 28.02.2030" card in Przeglad:
        // bond + stocks + cash + inflows, net shown after estimated Belka 19%.
        const BUDGET_TOOLTIP_BELKA_RATE = 0.19;
        const BUDGET_TOOLTIP_MONTHS = ['Sty', 'Lut', 'Mar', 'Kwi', 'Maj', 'Cze', 'Lip', 'Sie', 'Wrz', 'Paz', 'Lis', 'Gru'];

        function budgetTooltipSigned(v) {
            return (v >= 0 ? '+' : '') + fmt(v);
        }

        function budgetTooltipMonthIndex(d) {
            return d.getFullYear() * 12 + d.getMonth();
        }

        function budgetGrowthTooltipForKey(key, tmpl, snapByMonth) {
            const [yStr, mStr] = key.split('-');
            const y = parseInt(yStr, 10), m = parseInt(mStr, 10) - 1;
            const label = `${BUDGET_TOOLTIP_MONTHS[m]} ${y}`;
            const monthEnd = new Date(y, m + 1, 0, 23, 59, 59);
            const startDate = tmpl.startDate instanceof Date ? tmpl.startDate : new Date(tmpl.startDate);

            if (!(monthEnd > startDate)) {
                const snap = snapByMonth[key];
                if (!snap) return `${label} (historyczne)&#10;Brak snapshotu z tego miesiąca`;
                const gross = Number(snap.total) || 0;
                const net = Number(snap.total_real) || gross;
                return `${label} (historyczne)&#10;Brutto: ${fmt(gross)} PLN&#10;Netto po Belce: ${fmt(net)} PLN`;
            }

            const proj = PortfolioSimulation.projectAccumulation({
                ...tmpl,
                accumulationEnd: monthEnd,
                surplusEnd: monthEnd
            });
            const gross = proj.netWorth || 0;
            const belka = BUDGET_TOOLTIP_BELKA_RATE * Math.max(0, (proj.taxable || 0) - (proj.basis || 0));
            const net = gross - belka;
            const startGross = (tmpl.loan || 0) + (tmpl.totalStocks || 0) + (tmpl.cash || 0) + (tmpl.cashEurPLN || 0);
            const startNet = startGross - BUDGET_TOOLTIP_BELKA_RATE * Math.max(0, (tmpl.totalStocks || 0) - (tmpl.investment || 0));
            const months = Math.max(1, budgetTooltipMonthIndex(monthEnd) - budgetTooltipMonthIndex(startDate));
            const avgGross = (gross - startGross) / months;
            const avgNet = (net - startNet) / months;
            return `${label} (prognoza)&#10;Brutto: ${fmt(gross)} PLN (${budgetTooltipSigned(avgGross)} PLN/mc)&#10;Netto po Belce: ${fmt(net)} PLN (${budgetTooltipSigned(avgNet)} PLN/mc)&#10;wg ustawien z Przegladu`;
        }

        function refreshBudgetTooltipTitles() {
            const tips = window._budgetGrowthTooltips || {};
            document.querySelectorAll('#budgetBody tr[data-key]').forEach(tr => {
                const td = tr.querySelector('td');
                if (td) td.title = String(tips[tr.dataset.key] || '').replace(/"/g, '&quot;');
            });
        }

        function updateBudgetGrowthTooltips(force) {
            const tmpl = window._budgetGrowthTemplate;
            if (!tmpl || typeof PortfolioSimulation === 'undefined') return;
            const startIso = tmpl.startDate instanceof Date ? tmpl.startDate.toISOString().slice(0, 10) : String(tmpl.startDate || '');
            const sig = JSON.stringify([tmpl.loan, tmpl.cash, tmpl.cashEurPLN, tmpl.totalStocks, tmpl.investment, tmpl.bondRate, tmpl.equityRate, tmpl.netSurplus, startIso]);
            if (!force && sig === window._budgetGrowthTooltipSig) {
                refreshBudgetTooltipTitles();
                return;
            }
            window._budgetGrowthTooltipSig = sig;
            const snapByMonth = {};
            const snaps = LS('snapshots', []);
            if (Array.isArray(snaps)) {
                snaps.forEach(s => {
                    if (!s || typeof s !== 'object') return;
                    const key = String(s.date || '').slice(0, 7);
                    if (/^\d{4}-\d{2}$/.test(key) && (!snapByMonth[key] || String(s.date) > String(snapByMonth[key].date))) {
                        snapByMonth[key] = s;
                    }
                });
            }
            const out = {};
            let y = BUDGET_START.getFullYear(), m = BUDGET_START.getMonth();
            while (new Date(y, m, 1) < BUDGET_END) {
                const key = budgetKey(y, m);
                out[key] = budgetGrowthTooltipForKey(key, tmpl, snapByMonth);
                m++;
                if (m > 11) { m = 0; y++; }
            }
            window._budgetGrowthTooltips = out;
            refreshBudgetTooltipTitles();
        }
        window.updateBudgetGrowthTooltips = updateBudgetGrowthTooltips;

        function renderBudget() {
            const now = new Date();
            const tbody = document.getElementById('budgetBody');
            if (!tbody) return;
            if (!window._budgetGrowthTooltips) updateBudgetGrowthTooltips();
            const growthTips = window._budgetGrowthTooltips || {};
            tbody.innerHTML = '';

            let totalIncome = 0, totalExpenses = 0, totalMonths = 0, totalScholarship = 0, totalScholarshipRemaining = 0, totalRentaRemaining = 0;
            const monthNames = ['Sty', 'Lut', 'Mar', 'Kwi', 'Maj', 'Cze', 'Lip', 'Sie', 'Wrz', 'Paz', 'Lis', 'Gru'];

            const rows = [];
            let cumulative = 0;
            let y = BUDGET_START.getFullYear(), m = BUDGET_START.getMonth();
            while (new Date(y, m, 1) < BUDGET_END) {
                totalMonths++;
                const key = budgetKey(y, m);
                const isHistorical = key in BUDGET_HISTORY;
                const d = budgetData[key] || {};
                const renta = getRentaForMonthKey(key);
                
                // --- THE FIX IS HERE ---
                let stypendium = d.stypendium !== undefined ? d.stypendium : getScholarshipForMonth(key);
                // Fail-safe: restore an old accidental 0, but never a 0 the user saved on purpose.
                if (stypendium === 0 && getScholarshipForMonth(key) > 0 && !isHistorical && !zeroedScholarshipMonths.has(key)) {
                    stypendium = getScholarshipForMonth(key);
                }

                const otherIncome = d.otherIncome || 0;
                const otherDesc = d.otherDesc || '';
                const rentAdd = getRentExpenseForMonth(key);
                const expenses = (d.expenses || 0) + rentAdd;
                const income = renta + stypendium + otherIncome;
                const net = income - expenses;
                cumulative += net;
                totalIncome += income;
                totalExpenses += expenses;
                totalScholarship += stypendium;
                const isCurrentOrFuture = new Date(y, m, 1) >= new Date(now.getFullYear(), now.getMonth(), 1);
                const isFutureMonth = new Date(y, m, 1) > new Date(now.getFullYear(), now.getMonth(), 1);
                if (isFutureMonth) {
                    totalScholarshipRemaining += stypendium;
                    if (key >= RENTA_START_MONTH && key <= RENTA_END_MONTH) totalRentaRemaining += renta;
                }
                const daysInMonth = new Date(y, m + 1, 0).getDate();
                const monthEndStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
                const loanT = calculateStrategy('Person A', monthEndStr);
                const loanA = calculateStrategy('Person B', monthEndStr);
                const loanValAtMonth = loanT.totalVal + loanA.totalVal;
                const monthlyLoanInterest = loanValAtMonth * getLoanRate() * daysInMonth / 365;
                const dailyEarn = (income + monthlyLoanInterest) / daysInMonth;
                const dailyGain = (net + monthlyLoanInterest) / daysInMonth;
                rows.push({ key, y, m, renta, stypendium, otherIncome, otherDesc, expenses, rentAdd, net, dailyEarn, dailyGain, cumulative, isHistorical, monthlyLoanInterest });
                m++;
                if (m > 11) { m = 0; y++; }
            }

            window._lastBudgetRows = rows;
            if (window.GraphStudio && typeof window.GraphStudio.refreshSource === 'function') {
                window.GraphStudio.refreshSource('budget');
            }
            renderIncomeAnalytics(rows);
            syncStandaloneActiveFromBudget();

            for (let i = rows.length - 1; i >= 0; i--) {
                const r = rows[i];
                const isCurrent = (r.y === now.getFullYear() && r.m === now.getMonth());
                const isPast = new Date(r.y, r.m + 1, 0) < now;
                const isNewYear = (r.m === 11 && i < rows.length - 1);
                const monthLabel = `${monthNames[r.m]} ${r.y}`;
                const tipAttr = String(growthTips[r.key] || '').replace(/"/g, '&quot;');
                const netColor = r.net >= 0 ? 'var(--green)' : 'var(--red)';
                const cumColor = r.cumulative >= 0 ? 'var(--green)' : 'var(--red)';
                const rowBg = isCurrent ? 'rgba(99,102,241,0.08)' : isPast ? 'rgba(255,255,255,0.02)' : '';

                const tr = document.createElement('tr');
                tr.dataset.key = r.key;
                tr.dataset.rentAdd = String(r.rentAdd || 0);
                tr.style.borderBottom = '1px solid var(--border)';
                if (rowBg) tr.style.background = rowBg;
                if (isNewYear) tr.style.borderTop = '2px solid var(--primary)';
                if (isPast) tr.style.opacity = '0.7';

                tr.innerHTML = `
                    <td title="${tipAttr}" style="padding:4px 8px;white-space:nowrap;${isCurrent ? 'font-weight:bold;color:var(--primary);' : ''}">${isCurrent ? '<i class="ph ph-arrow-right"></i> ' : ''}${monthLabel} ${r.isSynced ? '<i class="ph ph-arrows-clockwise" title="Zsynchronizowano z Money Manager" style="font-size:0.7rem;color:var(--purple);opacity:0.7;"></i>' : ''}</td>
                    <td style="text-align:right;padding:4px 3px;"><input type="number" class="bud-renta" value="${r.renta}" step="0.01" style="width:75px;padding:2px 4px;font-size:0.8rem;text-align:right;" oninput="recalcBudgetLocal()"></td>
                    <td style="text-align:right;padding:4px 3px;"><input type="number" class="bud-styp" value="${r.stypendium}" step="0.01" style="width:70px;padding:2px 4px;font-size:0.8rem;text-align:right;" placeholder="0" oninput="recalcBudgetLocal()"></td>
                    <td style="text-align:right;padding:4px 3px;"><input type="number" class="bud-other" value="${r.otherIncome}" step="0.01" style="width:70px;padding:2px 4px;font-size:0.8rem;text-align:right;" placeholder="0" oninput="recalcBudgetLocal()"></td>
                    <td style="padding:4px 3px;"><input type="text" class="bud-desc" value="${r.otherDesc}" style="width:80px;padding:2px 4px;font-size:0.75rem;text-transform:none;" placeholder="description" oninput="recalcBudgetLocal()"></td>
                    <td style="text-align:right;padding:4px 3px;"><input type="number" class="bud-exp" value="${r.expenses}" step="0.01" style="width:70px;padding:2px 4px;font-size:0.8rem;text-align:right;${r.rentAdd ? 'color:var(--red);font-weight:700;' : ''}" title="${r.rentAdd ? 'Zawiera czynsz 720 PLN (przełącznik Czynsz w budżecie)' : ''}" placeholder="0" oninput="recalcBudgetLocal()"></td>
                    <td style="text-align:right;padding:4px 8px;font-weight:600;color:${netColor};">${r.net >= 0 ? '+' : ''}${fmt(r.net)}</td>
                    <td style="text-align:right;padding:4px 8px;font-weight:600;color:var(--primary);">${fmt(r.dailyEarn)}</td>
                    <td style="text-align:right;padding:4px 8px;font-weight:600;color:var(--green);">${fmt(r.dailyGain)}</td>
                    <td style="text-align:right;padding:4px 8px;font-weight:600;color:${cumColor};">${fmt(r.cumulative)}</td>
                    <td style="padding:4px 4px; text-align:center;"><button class="btn-save-row" onclick="saveBudgetRow('${r.key}')" title="Save this month" style="background:transparent; border:none; color:var(--muted); cursor:pointer; font-size:0.9rem;"><i class="ph ph-floppy-disk"></i></button></td>
            `;
                tbody.appendChild(tr);
            }

            const years = Math.floor(totalMonths / 12);
            const remM = totalMonths % 12;
            const setT = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
            
            setT('bud-months', totalMonths);
            setT('bud-months-sub', years > 0 ? `${years} lat ${remM} mies.` : `${remM} mies.`);
            setT('bud-total-net', fmt(cumulative) + ' PLN');
            setT('bud-total-income', fmt(totalIncome) + ' PLN');
            
            setT('bud-total-expense', `Expenses: ${fmt(totalExpenses)} PLN`);

            const savingsRate = totalIncome > 0 ? (cumulative / totalIncome * 100).toFixed(1) : 0;
            setT('bud-savings-rate', savingsRate + '%');
            setT('bud-total-styp', fmt(totalScholarshipRemaining) + ' PLN');

            const totalPfronRemaining = getRemainingPfronTotal(now);
            const totalFutureIncome = totalScholarshipRemaining + totalRentaRemaining + totalPfronRemaining;
            setT('bud-total-future', fmt(totalFutureIncome) + ' PLN');
            const breakdownEl = document.getElementById('bud-total-future-breakdown');
            if (breakdownEl) {
                breakdownEl.innerHTML = `Styp: <b>${fmt(totalScholarshipRemaining)}</b> · Renta: <b>${fmt(totalRentaRemaining)}</b> · PFRON: <b>${fmt(totalPfronRemaining)}</b>`;
            }

            if (typeof updateCharts === 'function' && netWorthChart) {
                if (isMainTabVisible('tab-main-analytics')) {
                    updateCharts();
                } else {
                    window._analyticsNeedsRefresh = true;
                }
            }
        }

        function renderIncomeAnalytics(budgetRows) {
            const now = new Date();
            const currentMonthKey = budgetKey(now.getFullYear(), now.getMonth());
            let currentMonth = null;

            if (budgetRows && budgetRows.length > 0 && budgetRows[0].key !== undefined) {
                currentMonth = budgetRows.find(r => r.key === currentMonthKey);
            } else {
                // Compute current month on the fly if called from calc() without proper rows
                const d = (typeof budgetData !== 'undefined' ? budgetData[currentMonthKey] : null) || {};
                const renta = getRentaForMonthKey(currentMonthKey);
                let stypendium = d.stypendium !== undefined ? d.stypendium : getScholarshipForMonth(currentMonthKey);
                const otherIncome = d.otherIncome || 0;
                
                const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
                const monthEndStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
                
                let loanValAtMonth = 0;
                if (typeof calculateStrategy === 'function') {
                    const loanT = calculateStrategy('Person A', monthEndStr);
                    const loanA = calculateStrategy('Person B', monthEndStr);
                    loanValAtMonth = loanT.totalVal + loanA.totalVal;
                }
                const loanRate = typeof getLoanRate === 'function' ? getLoanRate() : 0.07;
                const monthlyLoanInterest = loanValAtMonth * loanRate * daysInMonth / 365;

                currentMonth = { y: now.getFullYear(), m: now.getMonth(), renta, stypendium, otherIncome, monthlyLoanInterest };
            }
            
            const usdRate = parseFloat(document.getElementById('in-usdpln').value) || 1;
            const eurRate = parseFloat(document.getElementById('in-eurpln').value) || 1;
            const trVal = parseFloat(document.getElementById('in-tr')?.value || 0) || 0;
            const safeVal = parseFloat(document.getElementById('in-loan').value) || 0;

            // Use shared JS variable set by calc() - avoids all locale text parsing issues
            const aggrVal = currentTotalStocksPLN || 0;
            
            const defs = sanitizeBudgetDefaults(LS('budgetDefaults', { renta: 1800.43, hurdleRate: 11.50 }));
            const hrValue = (defs && defs.hurdleRate) ? defs.hurdleRate : 11.50;
            const hr = hrValue / 100;
            const rDaily = toDailyCompoundRate(hr);
            const equityDailyNow = aggrVal * rDaily;
            
            if (document.getElementById('displayHurdle')) document.getElementById('displayHurdle').textContent = defs.hurdleRate;

            if (currentMonth) {
                const daysInMonth = new Date(currentMonth.y, currentMonth.m + 1, 0).getDate();
                const activeDaily = (currentMonth.renta + currentMonth.stypendium + currentMonth.otherIncome) / daysInMonth;
                const passiveDaily = currentMonth.monthlyLoanInterest / daysInMonth;
                const total = activeDaily + passiveDaily + equityDailyNow;

                const setH = (id, val) => { const el = document.getElementById(id); if (el) el.innerHTML = val; };
                const setT = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };

                setH('totalDailyIncome', fmt(total) + ' <span style="font-size:1rem; color:var(--muted); font-weight:400;">PLN / day</span>');
                setT('passiveDailyIncome', fmt(passiveDaily) + ' PLN');
                setT('equityDailyIncome', fmt(equityDailyNow) + ' PLN');
                setT('activeDailyIncome', fmt(activeDaily) + ' PLN');

                // Bar Breakdown
                const safeTotal = total > 0 ? total : 0.0001;
                const activePct = (activeDaily / safeTotal * 100).toFixed(1);
                const passivePct = (passiveDaily / safeTotal * 100).toFixed(1);
                const equityPct = (equityDailyNow / safeTotal * 100).toFixed(1);

                const barActive = document.getElementById('bar-active');
                const barPassive = document.getElementById('bar-passive');
                const barEquity = document.getElementById('bar-equity');
                if (barActive) barActive.style.width = activePct + '%';
                if (barPassive) barPassive.style.width = passivePct + '%';
                if (barEquity) barEquity.style.width = equityPct + '%';

                const automatedTotal = passiveDaily + equityDailyNow;
                const spendableTotal = activeDaily + passiveDaily;
                const automatedPct = (automatedTotal / safeTotal * 100).toFixed(1);
                
                setH('velocityVerdict', `
                    <div style="display:flex; gap:20px; margin-top:5px; flex-wrap:wrap;">
                        <div>
                            <span style="font-size:0.7rem; color:var(--muted); text-transform:uppercase;">Spendable Cashflow</span>
                            <div style="font-weight:700; color:var(--cyan); font-size:1.1rem;">${fmt(spendableTotal)} PLN <span style="font-size:0.7rem; font-weight:400; opacity:0.7;">/ d</span></div>
                        </div>
                        <div style="border-left: 1px solid var(--border); padding-left:20px;">
                            <span style="font-size:0.7rem; color:var(--purple); text-transform:uppercase;">Automated Production</span>
                            <div style="font-weight:700; color:var(--purple); font-size:1.1rem;">${fmt(automatedTotal)} PLN <span style="font-size:0.7rem; font-weight:400; opacity:0.7;">/ d</span></div>
                            <div style="font-size:0.65rem; color:var(--green); margin-top:2px;" title="Tax Efficiency (Belka avoided on equity growth)">+${fmt(equityDailyNow * 0.19)} PLN tax saved / d</div>
                        </div>
                    </div>
                `);

                renderStandaloneLife(passiveDaily, equityDailyNow);


                // Audit Details
                const safeValAudit = parseFloat(document.getElementById('in-loan').value) || 0;
                setH('auditActiveDetails', formatActiveIncomeBreakdown(currentMonth));
                setH('auditPassiveDetails', 
                    `<span style="color:var(--muted);">Principal:</span> <b>${fmt(safeValAudit)}</b><br>` +
                    `<span style="color:var(--muted);">Monthly:</span> <b>${fmt(currentMonth.monthlyLoanInterest)}</b>`);
                setH('auditEquityDetails', 
                    `<span style="color:var(--muted);">Portfolio:</span> <b>${fmt(aggrVal)}</b><br>` +
                    `<span style="color:var(--muted);">Hurdle:</span> <b>${hrValue}%</b> (${(rDaily * 100).toFixed(6)}%/d)`);

                // legacy fi progress hooks removed with Plan portfela card
            }

            // Trend - last 12 months
            const trendBody = document.getElementById('incomeTrendBody');
            if (trendBody) {
                trendBody.innerHTML = '';
                const monthNames = ['Sty', 'Lut', 'Mar', 'Kwi', 'Maj', 'Cze', 'Lip', 'Sie', 'Wrz', 'Paz', 'Lis', 'Gru'];
                
                const currentIndex = budgetRows.findIndex(r => r.key === currentMonthKey);
                const startIndex = Math.max(0, currentIndex - 11);
                const trendRows = budgetRows.slice(startIndex, currentIndex + 1).reverse();
                
                trendRows.forEach((r, i) => {
                    const daysInMonth = new Date(r.y, r.m + 1, 0).getDate();
                    const activeDaily = (r.renta + r.stypendium + r.otherIncome) / daysInMonth;
                    const passiveDaily = r.monthlyLoanInterest / daysInMonth;
                    
                    const isCurrentMonth = (r.key === currentMonthKey);
                    const equityDaily = isCurrentMonth ? equityDailyNow : 0;
                    const totalDaily = activeDaily + passiveDaily + equityDaily;
                    
                    let delta = '', deltaCls = '';
                    if (i < trendRows.length - 1) {
                        const prev = trendRows[i + 1];
                        const prevDays = new Date(prev.y, prev.m + 1, 0).getDate();
                        const prevActive = (prev.renta + prev.stypendium + prev.otherIncome) / prevDays;
                        const prevPassive = prev.monthlyLoanInterest / prevDays;
                        // Passive only for historical for now to keep comparison consistent
                        const prevTotal = prevActive + prevPassive; 
                        
                        const diff = totalDaily - prevTotal;
                        deltaCls = diff >= 0 ? 'text-green' : 'text-red';
                        delta = `${diff >= 0 ? '+' : ''}${fmt(diff)}`;
                    }

                    const tr = document.createElement('tr');
                    tr.style.borderBottom = '1px solid rgba(255,255,255,0.04)';
                    if (r.key === currentMonthKey) tr.style.background = 'rgba(99,102,241,0.05)';
                    
                    tr.innerHTML = `
                        <td style="padding:12px; font-weight:600;">${monthNames[r.m]} ${r.y}</td>
                        <td style="text-align:right; padding:12px; color:var(--muted);">${fmt(activeDaily)}</td>
                        <td style="text-align:right; padding:12px; color:var(--muted);">${fmt(passiveDaily)}</td>
                        <td style="text-align:right; padding:12px; color:var(--yellow);">${equityDaily > 0 ? fmt(equityDaily) : '-'}</td>
                        <td style="text-align:right; padding:12px; font-weight:700;">${fmt(totalDaily)}</td>
                        <td style="text-align:right; padding:12px;" class="${deltaCls}">${delta}</td>
                    `;
                    trendBody.appendChild(tr);
                });
            }
        }

        // Money Manager phone backup (.mmbak / SQLite): converted server-side to the same
        // XLSX the rest of the pipeline already understands (POST /api/mm_convert).
        async function convertMmbakToXlsxBuffer(file) {
            let body = await file.arrayBuffer();
            const headers = { 'Content-Type': 'application/octet-stream' };
            // nginx in front of the VPS dashboard caps request bodies (~1 MB); SQLite gzips well.
            if (typeof CompressionStream === 'function') {
                try {
                    const gz = new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'));
                    body = await new Response(gz).arrayBuffer();
                    headers['X-File-Encoding'] = 'gzip';
                } catch (e) { /* fall back to raw body */ }
            }
            const res = await fetch('/api/mm_convert', { method: 'POST', headers, body });
            if (!res.ok) {
                let msg = 'HTTP ' + res.status;
                try { const j = await res.json(); if (j && j.error) msg = j.error; } catch (e) {}
                if (res.status === 413) msg = 'Plik za duży dla serwera (413)';
                throw new Error(msg);
            }
            const hdrCash = res.headers.get('X-MM-Total-Cash');
            const hdrXtb = res.headers.get('X-MM-Xtb-Invested');
            const mmCash = hdrCash !== null && hdrCash !== '' ? parseFloat(hdrCash) : null;
            const mmXtb = hdrXtb !== null && hdrXtb !== '' ? parseFloat(hdrXtb) : null;
            return {
                buffer: await res.arrayBuffer(),
                mmCash: Number.isFinite(mmCash) ? mmCash : null,
                mmXtb: Number.isFinite(mmXtb) ? mmXtb : null,
            };
        }

        async function processMoneyManagerFile(event) {
            const file = event.target.files[0];
            if (!file) return;
            if (/\.(mmbak|sqlite3?|db)$/i.test(file.name || '')) {
                const statusEl = document.getElementById('budgetSaveStatus');
                try {
                    if (statusEl) { statusEl.textContent = `Konwertuję ${file.name}...`; statusEl.style.color = 'var(--yellow)'; }
                    const converted = await convertMmbakToXlsxBuffer(file);
                    await processXLSXData(converted.buffer, { mmCash: converted.mmCash, mmXtb: converted.mmXtb });
                    if (statusEl) {
                        statusEl.textContent = `Zsynchronizowano z ${file.name}!`;
                        statusEl.style.color = 'var(--green)';
                        setTimeout(() => { statusEl.textContent = ''; }, 5000);
                    }
                } catch (error) {
                    console.error('MMBAK import error', error);
                    showToast('Błąd importu .mmbak: ' + error.message, 'error');
                    if (statusEl) { statusEl.textContent = 'Błąd importu .mmbak'; statusEl.style.color = 'var(--red)'; }
                } finally {
                    event.target.value = '';
                }
                return;
            }
            const reader = new FileReader();
            reader.onload = async function(e) {
                await processXLSXData(e.target.result);
            };
            reader.readAsArrayBuffer(file);
        }

        async function syncLatestMoneyManager() {
            const statusEl = document.getElementById('budgetSaveStatus');
            if (statusEl) {
                statusEl.textContent = 'Szukam pliku...';
                statusEl.style.color = 'var(--yellow)';
            }

            try {
                const res = await fetch('/api/latest_mm_filename');
                if (!res.ok) throw new Error('Nie znaleziono plików Money Manager w folderze.');
                const data = await res.json();
                if (!data.success) throw new Error(data.error);

                const filename = data.filename;
                if (!/^[\w./ -]+\.(json|xlsx|xls)$/i.test(filename)) {
                    throw new Error('Niepoprawna nazwa pliku z serwera');
                }
                if (statusEl) statusEl.textContent = `Pobieram ${filename}...`;

                const fileRes = await fetch(encodeURI(filename));
                if (!fileRes.ok) throw new Error('Nie udało się pobrać pliku.');
                const arrayBuffer = await fileRes.arrayBuffer();
                
                await processXLSXData(arrayBuffer, {
                    mmCash: typeof data.total_cash === 'number' && Number.isFinite(data.total_cash) ? data.total_cash : null,
                    mmXtb: typeof data.xtb_invested === 'number' && Number.isFinite(data.xtb_invested) ? data.xtb_invested : null,
                });
                
                if (statusEl) {
                    statusEl.textContent = `Zsynchronizowano z ${filename}!`;
                    statusEl.style.color = 'var(--green)';
                    setTimeout(() => { statusEl.textContent = ''; }, 5000);
                }
            } catch (error) {
                console.error("Sync error", error);
                showToast("Błąd synchronizacji: " + error.message, "error");
                if (statusEl) {
                    statusEl.textContent = 'Błąd synchronizacji';
                    statusEl.style.color = 'var(--red)';
                }
            }
        }

        async function processXLSXData(arrayBuffer, mmOverrides = null) {
            await ensureXlsxLoaded();
            const data = new Uint8Array(arrayBuffer);
            try {
                const workbook = XLSX.read(data, {type: 'array'});
                const firstSheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[firstSheetName];
                const json = XLSX.utils.sheet_to_json(worksheet, {header: 1});
                
                if (json.length < 2) {
                    showToast("Plik wydaje się być pusty lub nie ma nagłówków.", "error");
                    return;
                }

                // Identify column indices from headers (more robustly)
                const headers = json[0].map(h => String(h || "").toLowerCase().trim());
                const findIdx = (names) => headers.findIndex(h => names.some(n => h.includes(n.toLowerCase())));
                
                const idxDate = findIdx(["date", "data"]);
                const idxCategory = findIdx(["category", "kategoria"]);
                const idxType = findIdx(["income/expense", "typ", "rodzaj"]);
                const idxPLN = findIdx(["pln"]);
                const idxAmount = findIdx(["amount", "kwota"]);
                const idxCurrency = findIdx(["currency", "waluta"]);
                const idxAccount = findIdx(["account", "konto"]);

                if (idxDate === -1 || (idxPLN === -1 && idxAmount === -1)) {
                    showToast("Nie znaleziono wymaganych kolumn (Date, PLN/Amount).", "error");
                    return;
                }

                // Current FX rates from dashboard
                const fx = {
                    USD: parseFloat(document.getElementById('in-usdpln')?.value) || 4.0,
                    EUR: parseFloat(document.getElementById('in-eurpln')?.value) || 4.3,
                    CZK: parseFloat(document.getElementById('in-czkpln')?.value) || 0.17,
                    PLN: 1.0
                };

                const budgetToUpdate = LS('budgetData_v2', {});
                let updatedCount = 0;
                const monthlyAggregates = {};
                // Liquid Cash (bank) balances derived from full Money Manager ledger.
                // Transfer-Out rows are double-entry: Account (source) -> Category (dest).
                // Broker + Bond accounts are excluded - they are not bank cash.
                const EXCLUDED_CASH_ACCOUNTS = new Set(['xtb', 'pln xtb', 'traderepublic', 'bond']);
                const accountBalances = {};
                const displayNameFor = {};
                const knownAccountNorms = new Set();
                const normAcc = (s) => String(s || "").trim().toLowerCase();

                for (let i = 1; i < json.length; i++) {
                    const row = json[i];
                    if (!row || row.length < 3) continue;

                    const dateRaw = row[idxDate];
                    const category = String(row[idxCategory] || "").trim();
                    const type = String(row[idxType] || "").trim();
                    const account = String(row[idxAccount] || "").trim();
                    const rowStr = JSON.stringify(row);
                    
                    // Detect currency (Aggressive)
                    let currency = "PLN";
                    if (idxCurrency !== -1 && row[idxCurrency]) {
                        currency = String(row[idxCurrency]).trim().toUpperCase();
                    } else if (rowStr.includes("Kč") || rowStr.includes("CZK")) {
                        currency = "CZK";
                    } else if (rowStr.includes("$") || rowStr.includes("USD")) {
                        currency = "USD";
                    } else if (rowStr.includes("€") || rowStr.includes("EUR")) {
                        currency = "EUR";
                    }
                    
                    // Determine amount in PLN
                    let amountPLN = 0;
                    const valPLN = (idxPLN !== -1) ? parseFloat(String(row[idxPLN]).replace(',', '.')) : 0;
                    const valAmount = (idxAmount !== -1) ? parseFloat(String(row[idxAmount]).replace(',', '.')) : 0;

                    if (!isNaN(valPLN) && valPLN !== 0) {
                        // If currency is non-PLN and PLN matches Amount, it's definitely unconverted
                        if (currency !== "PLN" && Math.abs(Math.abs(valPLN) - Math.abs(valAmount)) < 0.01) {
                            const rate = fx[currency] || 1.0;
                            amountPLN = Math.abs(valPLN) * rate;
                        } else {
                            amountPLN = Math.abs(valPLN);
                        }
                    } else if (!isNaN(valAmount) && valAmount !== 0) {
                        const rate = fx[currency] || 1.0;
                        amountPLN = Math.abs(valAmount) * rate;
                    }

                    // --- Liquid Cash ledger (date-independent, uses every row with amount) ---
                    if (amountPLN !== 0) {
                        const lowerTypeCash = type.toLowerCase();
                        const srcNorm = normAcc(account);
                        const dstNorm = normAcc(category);
                        if (srcNorm) {
                            knownAccountNorms.add(srcNorm);
                            if (!displayNameFor[srcNorm]) displayNameFor[srcNorm] = account;
                        }
                        if (lowerTypeCash.includes("transfer")) {
                            const src = srcNorm || "__unknown__";
                            accountBalances[src] = (accountBalances[src] || 0) - amountPLN;
                            if (dstNorm) {
                                accountBalances[dstNorm] = (accountBalances[dstNorm] || 0) + amountPLN;
                                if (!displayNameFor[dstNorm]) displayNameFor[dstNorm] = category;
                            }
                        } else if (lowerTypeCash.includes("income")) {
                            const acc = srcNorm || "__unknown__";
                            accountBalances[acc] = (accountBalances[acc] || 0) + amountPLN;
                        } else if (lowerTypeCash.includes("expense")) {
                            const acc = srcNorm || "__unknown__";
                            accountBalances[acc] = (accountBalances[acc] || 0) - amountPLN;
                        }
                    }

                    if (!dateRaw || amountPLN === 0) continue;

                    let date;
                    if (typeof dateRaw === 'number') {
                        date = new Date((dateRaw - 25569) * 86400 * 1000);
                    } else {
                        const dStr = String(dateRaw);
                        date = new Date(dStr);
                        if (isNaN(date.getTime())) {
                            const parts = dStr.split(/[\.\-\/]/);
                            if (parts.length === 3) {
                                if (parts[0].length === 4) {
                                    date = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
                                } else if (parts[2].length === 4) {
                                    date = new Date(parseInt(parts[2]), parseInt(parts[1]) - 1, parseInt(parts[0]));
                                }
                            }
                        }
                    }

                    if (isNaN(date.getTime())) continue;

                    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

                    if (!monthlyAggregates[key]) {
                        monthlyAggregates[key] = { renta: 0, stypendium: 0, otherIncome: 0, expenses: 0 };
                    }

                    const lowerType = type.toLowerCase();
                    const lowerCat = category.toLowerCase();

                    if (lowerType.includes("income")) {
                        if (lowerCat === "rain") {
                            monthlyAggregates[key].renta += amountPLN;
                        } else if (lowerCat === "scholarship") {
                            monthlyAggregates[key].stypendium += amountPLN;
                        } else {
                            monthlyAggregates[key].otherIncome += amountPLN;
                            if (row[idxCategory]) {
                                const desc = String(row[idxCategory]);
                                if (!monthlyAggregates[key].descs) monthlyAggregates[key].descs = [];
                                if (!monthlyAggregates[key].descs.includes(desc)) monthlyAggregates[key].descs.push(desc);
                            }
                        }
                    } else if (lowerType.includes("expense")) {
                        monthlyAggregates[key].expenses += amountPLN;
                    }
                }

                for (const [key, vals] of Object.entries(monthlyAggregates)) {
                    if (!budgetToUpdate[key]) budgetToUpdate[key] = {};
                    budgetToUpdate[key].renta = vals.renta || budgetToUpdate[key].renta || 0;
                    budgetToUpdate[key].stypendium = vals.stypendium || budgetToUpdate[key].stypendium || 0;
                    budgetToUpdate[key].otherIncome = vals.otherIncome || budgetToUpdate[key].otherIncome || 0;
                    if (vals.descs && vals.descs.length > 0) {
                        budgetToUpdate[key].otherDesc = vals.descs.join(", ");
                    }
                    budgetToUpdate[key].expenses = vals.expenses || budgetToUpdate[key].expenses || 0;
                    budgetToUpdate[key].isSynced = true;
                    updatedCount++;
                }

                SS('budgetData_v2', budgetToUpdate);

                // --- Sync Liquid Cash (PLN) from Money Manager Total cash ---
                // Total cash = sum of ledger balances of all bank/cash accounts
                // (every known Account except brokers XTB/TR and Bond loan).
                // Dest-only Category values that never appear as Account are ignored.
                let totalLiquidCash = 0;
                const cashBreakdown = [];
                for (const [norm, bal] of Object.entries(accountBalances)) {
                    if (norm === "__unknown__") continue;
                    if (!knownAccountNorms.has(norm)) continue;
                    if (EXCLUDED_CASH_ACCOUNTS.has(norm)) continue;
                    totalLiquidCash += bal;
                    cashBreakdown.push({ acc: displayNameFor[norm] || norm, bal });
                }
                totalLiquidCash = Math.round(totalLiquidCash * 100) / 100;
                cashBreakdown.sort((a, b) => b.bal - a.bal);

                // --- Sync Wplaty netto (XTB ledger) - Money Manager is SSOT ---
                // "Ile wplacilem na XTB" w PLN: saldo konta XTB (+PLN XTB) z ledgera.
                // Statements show different values (spot FX revaluation + kantor
                // conversions counted as flows), so they are NOT used here.
                let mmXtbInvested = 0;
                for (const brokerNorm of ['xtb', 'pln xtb']) {
                    if (knownAccountNorms.has(brokerNorm) && accountBalances[brokerNorm]) {
                        mmXtbInvested += accountBalances[brokerNorm];
                    }
                }
                mmXtbInvested = Math.round(mmXtbInvested * 100) / 100;

                if (mmOverrides && typeof mmOverrides.mmCash === 'number' && Number.isFinite(mmOverrides.mmCash)) {
                    totalLiquidCash = Math.round(mmOverrides.mmCash * 100) / 100;
                }
                if (mmOverrides && typeof mmOverrides.mmXtb === 'number' && Number.isFinite(mmOverrides.mmXtb) && mmOverrides.mmXtb > 0) {
                    mmXtbInvested = Math.round(mmOverrides.mmXtb * 100) / 100;
                }

                const cashInput = document.getElementById('in-cash');
                if (cashInput) cashInput.value = totalLiquidCash.toFixed(2);
                const investInput = document.getElementById('in-investment');
                if (investInput && mmXtbInvested > 0) investInput.value = mmXtbInvested.toFixed(2);
                const nowMs = Date.now();
                const freshInputs = sanitizeInputs({
                    ...getInputs(),
                    cash: totalLiquidCash,
                    cash_source: 'money_manager',
                    cash_updated_at: nowMs,
                    ...(mmXtbInvested > 0 ? { investment: mmXtbInvested } : {}),
                    last_updated: nowMs,
                });
                const freshProfile = cashProfileFromInputs(freshInputs);
                SS('inputs', freshInputs);
                SS('cashProfile', freshProfile);
                if (mmXtbInvested > 0 && typeof setInvestmentAnchor === 'function') {
                    setInvestmentAnchor(freshInputs, mmXtbInvested);
                }

                // --- Sync Cash w Historia majatku (najnowszy snapshot) ---
                const patchPayload = { budgetData_v2: budgetToUpdate, inputs: freshInputs, cashProfile: freshProfile };
                let snapCashUpdated = false;
                try {
                    const snaps = sanitizeSnapshots(LS('snapshots', []));
                    if (snaps.length > 0) {
                        const latestSnap = snaps[snaps.length - 1];
                        const oldSnapCash = Number(latestSnap.cash) || 0;
                        const deltaCash = Math.round((totalLiquidCash - oldSnapCash) * 100) / 100;
                        const invChanged = mmXtbInvested > 0 && Math.abs(mmXtbInvested - (Number(latestSnap.investment) || 0)) >= 0.01;
                        if (Math.abs(deltaCash) >= 0.01 || invChanged) {
                            latestSnap.cash = totalLiquidCash;
                            if (Math.abs(deltaCash) >= 0.01) {
                                latestSnap.total = Math.round(((Number(latestSnap.total) || 0) + deltaCash) * 100) / 100;
                                if (typeof reconcileSnapshotTaxFields === 'function') {
                                    reconcileSnapshotTaxFields(latestSnap);
                                } else {
                                    if (latestSnap.total_after_fx_fee != null) {
                                        latestSnap.total_after_fx_fee = Math.round((Number(latestSnap.total_after_fx_fee) + deltaCash) * 100) / 100;
                                    }
                                    if (latestSnap.total_real != null) {
                                        latestSnap.total_real = Math.round((Number(latestSnap.total_real) + deltaCash) * 100) / 100;
                                    }
                                }
                            }
                            if (mmXtbInvested > 0) latestSnap.investment = mmXtbInvested;
                            SS('snapshots', snaps);
                            patchPayload.snapshot_upsert = latestSnap;
                            snapCashUpdated = true;
                        }
                    }
                } catch (snapErr) {
                    console.warn('Snapshot cash sync warning:', snapErr);
                }

                await persistAppStatePatch(patchPayload);

                loadBudget();
                renderBudget();
                if (snapCashUpdated) {
                    if (typeof isMainTabVisible === 'function' && isMainTabVisible('tab-main-key') && typeof renderSnapshots === 'function') {
                        renderSnapshots();
                    } else {
                        window._snapHistoryNeedsRefresh = true;
                    }
                }
                if (typeof calc === 'function') calc();
                if (typeof updateInvestmentDisplay === 'function') updateInvestmentDisplay();
                showToast(`Budzet: ${updatedCount} mies. | Cash (i Historia majątku) = ${totalLiquidCash.toFixed(2)} | Wplaty XTB = ${mmXtbInvested.toFixed(2)} (Money Manager)`, "success");
            } catch(error) {
                console.error("Error parsing XLSX", error);
                throw new Error("Błąd podczas odczytu pliku XLSX: " + error.message);
            }
        }

        async function copyLLMSnapshot() {
            const btn = document.getElementById('btnCopyLLM');

            // ── helpers ──────────────────────────────────────────────────────────
            const r2 = n => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
            const fmt = (n, dec = 2) => Number(n).toLocaleString('pl-PL', { minimumFractionDigits: dec, maximumFractionDigits: dec });
            const fmtSign = (n) => (n >= 0 ? '+' : '') + fmt(n);
            const fmtPct  = (n) => {
                if (n === null || n === undefined || !Number.isFinite(Number(n))) return 'N/A';
                const v = Number(n);
                return (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
            };
            const now = new Date();
            const dateStr = `${String(now.getDate()).padStart(2,'0')}.${String(now.getMonth()+1).padStart(2,'0')}.${now.getFullYear()} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;

            // ── raw inputs ───────────────────────────────────────────────────────
            const d = getInputs();
            const usdpln = d.usdpln || parseFloat(document.getElementById('in-usdpln')?.value) || 1;
            const eurpln = d.eurpln || parseFloat(document.getElementById('in-eurpln')?.value) || 1;

            const loanVal  = r2(d.loan   || 0);
            const cashVal  = r2(d.cash   || 0);
            const usdPLN   = r2((d.usd   || 0) * usdpln);
            const eurPLN   = r2((d.eur   || 0) * eurpln);
            const plnVal   = r2(d.pln    || 0);
            const calibXT  = (typeof xtbCalibOffset !== 'undefined' ? xtbCalibOffset : 0);
            const calibTR  = (typeof trCalibOffset  !== 'undefined' ? trCalibOffset  : 0);
            const xtbTotal = r2(usdPLN + eurPLN + plnVal + calibXT);
            const trTotal  = r2((d.tr   || 0) + calibTR);
            const totalVal = r2(cashVal + (d.cash_eur || 0) * eurpln + loanVal + xtbTotal + trTotal);

            // ── stock positions ──────────────────────────────────────────────────
            const stocks = (typeof holdingsDb !== 'undefined' ? holdingsDb : [])
                .filter(h => h.ticker)
                .map(h => {
                    const v = valueHoldingPln(h, { usdpln, eurpln });
                    if (!v.ok) return null;
                    return {
                        ticker: h.ticker,
                        pln_value: r2(v.plnValue),
                        cost_pln: r2(v.costBasisPln),
                        cost_reliable: v.costBasisReliable !== false
                    };
                })
                .filter(Boolean);

            // aggregate by ticker (multiple subaccounts → one row)
            const byTicker = {};
            stocks.forEach(s => {
                if (!byTicker[s.ticker]) byTicker[s.ticker] = { pln_value: 0, cost_pln: 0, cost_reliable: true };
                byTicker[s.ticker].pln_value += s.pln_value;
                byTicker[s.ticker].cost_pln  += s.cost_pln;
                if (!s.cost_reliable) byTicker[s.ticker].cost_reliable = false;
            });
            const rows = Object.entries(byTicker)
                .map(([tk, v]) => {
                    const profitPln = r2(v.pln_value - v.cost_pln);
                    return {
                        ticker:     tk,
                        pln_value:  r2(v.pln_value),
                        profit_pln: profitPln,
                        profit_pct: (v.cost_reliable && v.cost_pln > 0)
                            ? (v.pln_value - v.cost_pln) / v.cost_pln * 100
                            : null
                    };
                })
                .sort((a, b) => b.pln_value - a.pln_value);

            const portfolioPLN  = r2(rows.reduce((s, r) => s + r.pln_value,  0));
            const portfolioProf = r2(rows.reduce((s, r) => s + r.profit_pln, 0));
            // Average % excludes unreliable lots (MBGL placeholder cost).
            let reliableCost = 0, reliableProfit = 0;
            stocks.forEach(s => {
                if (!s.cost_reliable) return;
                reliableCost += s.cost_pln;
                reliableProfit += (s.pln_value - s.cost_pln);
            });
            const portfolioPct  = reliableCost > 0 ? reliableProfit / reliableCost * 100 : null;

            // ── delta from last saved snapshot ───────────────────────────────────
            let deltaStr = '';
            try {
                const snaps = sanitizeSnapshots(LS('snapshots', []));
                if (snaps.length > 0) {
                    const sorted = [...snaps].sort((a, b) => b.date.localeCompare(a.date));
                    const prev = sorted[0].total ?? sorted[0].net_worth ?? null;
                    if (prev && totalVal > 0) {
                        const delta    = r2(totalVal - prev);
                        const deltaPct = r2(delta / prev * 100);
                        deltaStr = ` (${fmtSign(delta)} PLN | ${fmtPct(deltaPct)})`;
                    }
                }
            } catch(e) {}

            // ── expected return ──────────────────────────────────────────────────
            let expectedReturn = '--';
            try {
                const stockRate = getStockExpectedReturnInput();
                if (stockRate != null) {
                    expectedReturn = stockRate.toFixed(2) + '% (akcje)';
                } else {
                    const snaps2 = sanitizeSnapshots(LS('snapshots', []));
                    if (snaps2.length > 0) {
                        const s2 = [...snaps2].sort((a,b) => b.date.localeCompare(a.date))[0];
                        if (s2.expected_return != null) expectedReturn = Number(s2.expected_return).toFixed(2) + '% (akcje)';
                    }
                }
            } catch(e) {}
            const loanRateForExport = getLoanRatePct();

            // ── tax shield ───────────────────────────────────────────────────────
            let taxShield = 0;
            try {
                const taxRows = document.querySelectorAll('#taxHistoryBody tr');
                if (taxRows && taxRows.length > 1) {
                    const last = taxRows[taxRows.length - 2];
                    if (last?.cells[6]) taxShield = parseFloat(last.cells[6].textContent) || 0;
                }
            } catch(e) {}

            // ── build output ─────────────────────────────────────────────────────
            let text = '';
            text += `📊 Financial Snapshot (${dateStr})\n`;
            text += `Net Worth: ${fmt(totalVal)} PLN${deltaStr}\n`;
            text += `Private Loan (7%) [⚠ ASSET, NOT a liability - I am the LENDER. Money lent to my father. Treat as receivable earning 7% p.a. net. Do NOT treat as debt I owe.]: ${fmt(loanVal)} PLN\n`;
            text += `Stock Portfolio (XTB + TR): ${fmt(portfolioPLN)} PLN (${fmtSign(portfolioProf)} PLN | ${fmtPct(portfolioPct)})\n`;
            text += `  XTB: ${fmt(xtbTotal)} PLN\n`;
            text += `  Trade Republic: ${fmt(trTotal)} PLN\n`;
            text += `Bank Cash: ${fmt(cashVal)} PLN\n`;
            text += `Stock Expected Return: ${expectedReturn}\n`;
            text += `Private Loan Rate (Bond): ${loanRateForExport.toFixed(2)}% p.a.\n`;
            if (taxShield !== 0) text += `Tax Shield Available: ${fmt(taxShield)} PLN\n`;
            text += `USD/PLN: ${usdpln} | EUR/PLN: ${eurpln}\n`;
            text += `\n`;
            text += `📈 Stock Portfolio (${rows.length} Positions)\n`;

            // column widths
            const colW = { tk: 6, val: 12, prof: 13, ret: 8 };
            text += `${'Ticker'.padEnd(colW.tk)} | ${'Value (PLN)'.padStart(colW.val)} | ${'Profit (PLN)'.padStart(colW.prof)} | Return\n`;
            text += `${'-'.repeat(colW.tk)}-+-${'-'.repeat(colW.val)}-+-${'-'.repeat(colW.prof)}-+--------\n`;
            rows.forEach(r => {
                text += `${r.ticker.padEnd(colW.tk)} | ${fmt(r.pln_value).padStart(colW.val)} | ${fmtSign(r.profit_pln).padStart(colW.prof)} | ${fmtPct(r.profit_pct)}\n`;
            });

            try {
                await copyToClipboard(text);
                btn.innerHTML = '<i class="ph ph-check"></i> Skopiowano';
                btn.style.color = 'var(--green)';
                setTimeout(() => {
                    btn.innerHTML = '<i class="ph ph-copy"></i> Kopiuj snapshot AI';
                    btn.style.color = '';
                }, 2000);
            } catch (err) {
                console.error('Copy failed:', err);
                showToast('Nie udalo sie skopiowac snapshotu AI. Sprawdz uprawnienia schowka.', 'error');
            }
        }



        // ===== CHARTS =====
        function initCharts() {
            if (typeof ApexCharts === 'undefined') {
                console.error("ApexCharts library is not loaded!");
                return;
            }
            [netWorthChart, allocationChart, attributionChart].forEach(ch => {
                if (ch && typeof ch.destroy === 'function') {
                    try { ch.destroy(); } catch (e) {}
                }
            });
            netWorthChart = allocationChart = attributionChart = null;
            if (!document.querySelector('#netWorthChart') && !document.querySelector('#allocPie')) {
                // Wykresy są obsługiwane przez zunifikowane Centrum Grafów (GraphStudio); marker pozwala innym wywołaniom wyzwalać updateCharts().
                netWorthChart = { _studioProxy: true, updateOptions() {}, updateSeries() {} };
                if (window.GraphStudio && typeof window.GraphStudio.refreshAll === 'function') {
                    window.GraphStudio.refreshAll();
                }
                return;
            }

            const commonOptions = {
                chart: {
                    height: 280,
                    toolbar: { show: false },
                    zoom: { enabled: false },
                    foreColor: '#71717a',
                    fontFamily: 'Inter, sans-serif',
                    animations: {
                        enabled: false
                    }
                },
                grid: {
                    borderColor: 'rgba(255,255,255,0.05)',
                    strokeDashArray: 4,
                    xaxis: { lines: { show: true } }
                },
                stroke: { curve: 'smooth', width: 3 },
                dataLabels: { enabled: false },
                tooltip: { 
                    theme: 'dark',
                    x: { show: true },
                    style: { fontSize: '12px', fontFamily: 'Inter, sans-serif' }
                },
                legend: { 
                    show: true, 
                    position: 'top', 
                    horizontalAlign: 'right',
                    labels: { colors: '#71717a' },
                    onItemHover: { toggleDataSeries: false },
                    onItemClick: { toggleDataSeries: true }
                },
                states: {
                    hover: {
                        filter: { type: 'lighten', value: 0.15 }
                    },
                    active: {
                        allowMultipleDataPointsSelection: false,
                        filter: { type: 'none' }
                    }
                }
            };

            // Net Worth Momentum & Portfolio Growth (Brutto vs Real Belka by default)
            const netWorthEl = document.querySelector("#netWorthChart");
            if (netWorthEl) {
                netWorthChart = new ApexCharts(netWorthEl, {
                    ...commonOptions,
                    chart: { ...commonOptions.chart, type: 'line', stacked: false },
                    series: [
                        { name: 'Total Net Worth (Brutto)', data: [] },
                        { name: 'Net po Belce (Real ~19%)', data: [] }
                    ],
                    colors: ['#22d3ee', '#a78bfa'],
                    stroke: { curve: 'smooth', width: [3, 2.5], dashArray: [0, 5] },
                    xaxis: { type: 'datetime' },
                    yaxis: {
                        labels: { 
                            formatter: val => (typeof val === 'number' ? fmt(val) : val) + ' PLN',
                            style: { colors: '#22d3ee' }
                        }
                    },
                    markers: { size: 0, hover: { size: 5 } },
                    tooltip: { 
                        ...commonOptions.tooltip,
                        shared: true,
                        intersect: false,
                        x: { format: 'dd MMM yyyy' },
                        y: {
                            formatter: (val) => val !== null && val !== undefined ? `<b>${fmt(val)} PLN</b>` : ''
                        }
                    }
                });
                netWorthChart._mode = 'line';
                netWorthChart.render();
            }

            // Capital Allocation
            const allocEl = document.querySelector("#allocPie");
            if (allocEl) {
                allocationChart = new ApexCharts(allocEl, {
                    ...commonOptions,
                    chart: { ...commonOptions.chart, type: 'donut', height: 320 },
                    series: [],
                    labels: [],
                    legend: { 
                        show: true,
                        position: 'bottom',
                        labels: { colors: '#71717a' }
                    },
                    stroke: { show: true, width: 2, colors: ['#09090b'] },
                    plotOptions: {
                        pie: {
                            donut: {
                                size: '75%',
                                labels: {
                                    show: true,
                                    name: { show: true, color: '#71717a', fontSize: '12px' },
                                    value: { show: true, color: '#ffffff', fontSize: '20px', fontWeight: 700, formatter: val => fmt(val) },
                                    total: {
                                        show: true,
                                        label: 'Total Net Worth',
                                        color: '#71717a',
                                        fontSize: '11px',
                                        formatter: w => fmt(w.globals.seriesTotals.reduce((a, b) => a + b, 0))
                                    }
                                }
                            }
                        }
                    },
                    tooltip: {
                        y: { formatter: (val, { seriesIndex, w }) => {
                            const total = w.globals.seriesTotals.reduce((a, b) => a + b, 0);
                            const pct = ((val / total) * 100).toFixed(1);
                            return `<b>${fmt(val)} PLN</b> <span style="color:var(--muted); font-size:0.75rem; margin-left:5px;">(${pct}%)</span>`;
                        }}
                    },
                    states: {
                        hover: { filter: { type: 'lighten', value: 0.15 } }
                    }
                });
                allocationChart.render();
            }

            // Performance / PnL chart is rendered on demand in updateGrowthCharts() with active growthPnlMode
            attributionChart = null;
        }

        // ===== PORTFOLIO GROWTH ANALYTICS ENGINE =====
        window.growthAnalyticsGranularity = localStorage.getItem('growth_granularity') || 'monthly';
        window.growthAnalyticsHorizon = localStorage.getItem('growth_horizon') || 'all';
        if (!['all', 'equity', '1y', 'ytd', '6m', '3m'].includes(window.growthAnalyticsHorizon)) window.growthAnalyticsHorizon = 'all';
        window.growthChartViewMode = localStorage.getItem('growth_chart_mode') || 'line';
        if (!['area', 'line', 'invested'].includes(window.growthChartViewMode)) window.growthChartViewMode = 'line';
        window.growthPnlMode = localStorage.getItem('growth_pnl_mode') || 'pure';
        if (!['net', 'stocks', 'pure', 'attribution', 'cum'].includes(window.growthPnlMode)) window.growthPnlMode = 'pure';

        function setGrowthPnlMode(mode) {
            if (!['net', 'stocks', 'pure', 'attribution', 'cum'].includes(mode)) mode = 'pure';
            window.growthPnlMode = mode;
            try { localStorage.setItem('growth_pnl_mode', mode); } catch (e) {}
            
            document.querySelectorAll('.growth-pnl-mode-switch button[data-pnl-mode]').forEach(btn => {
                const active = btn.getAttribute('data-pnl-mode') === mode;
                btn.classList.toggle('active', active);
            });
            
            updateGrowthAnalytics();
        }
        window.setGrowthPnlMode = setGrowthPnlMode;

        async function setGrowthAnalyticsGranularity(mode) {
            if (!['daily', 'monthly', 'quarterly'].includes(mode)) mode = 'monthly';
            window.growthAnalyticsGranularity = mode;
            try { localStorage.setItem('growth_granularity', mode); } catch (e) {}
            
            document.querySelectorAll('.growth-view-switch button').forEach(btn => {
                const active = btn.getAttribute('data-granularity') === mode;
                btn.classList.toggle('active', active);
            });
            const stepMap = { daily: 'dzień', monthly: 'miesiąc', quarterly: 'kwartał' };
            const tableMap = { daily: 'Dzienny', monthly: 'Miesięczny', quarterly: 'Kwartalny' };
            const granLabel = document.getElementById('growthAttrGranularityLabel');
            if (granLabel) granLabel.textContent = 'Krok: ' + (stepMap[mode] || mode);
            const tableHdr = document.getElementById('growthTablePeriodHeader');
            if (tableHdr) tableHdr.textContent = tableMap[mode] || mode;

            if (!window._fullSnapshotsLoaded && window.location.protocol.startsWith('http')) {
                await ensureFullSnapshots();
            }
            
            updateGrowthAnalytics();
        }

        function setGrowthAnalyticsHorizon(horizon) {
            if (!['all', 'equity', '1y', 'ytd', '6m', '3m'].includes(horizon)) horizon = 'all';
            window.growthAnalyticsHorizon = horizon;
            try { localStorage.setItem('growth_horizon', horizon); } catch (e) {}
            
            document.querySelectorAll('.growth-horizon-switch button').forEach(btn => {
                const active = btn.getAttribute('data-horizon') === horizon;
                btn.classList.toggle('active', active);
            });
            const labelMap = {
                all: 'Cała historia',
                equity: 'Od akcji',
                '1y': '1 rok',
                ytd: 'Ten rok',
                '6m': '6 mies.',
                '3m': '3 mies.'
            };
            const horizLabel = document.getElementById('growthKpiHorizonLabel');
            if (horizLabel) horizLabel.textContent = labelMap[horizon] || horizon;
            
            updateGrowthAnalytics();
        }

        function setGrowthChartMode(mode) {
            if (!['area', 'line', 'invested'].includes(mode)) mode = 'line';
            window.growthChartViewMode = mode;
            try { localStorage.setItem('growth_chart_mode', mode); } catch (e) {}
            
            document.querySelectorAll('.growth-chart-mode-switch button[data-chart-mode]').forEach(btn => {
                const active = btn.getAttribute('data-chart-mode') === mode;
                btn.classList.toggle('active', active);
            });
            
            updateGrowthAnalytics();
        }

        function getGrowthSnapshotsBase() {
            return getSortedSnapshots();
        }

        function filterSnapshotsByHorizon(snaps, horizon) {
            if (!Array.isArray(snaps) || snaps.length <= 1) return snaps || [];
            if (horizon === 'all') return snaps;
            if (horizon === 'equity') {
                const firstEqIdx = snaps.findIndex(s => ((s.xtb || 0) + (s.tr || 0)) > 0 || (s.stocks && s.stocks.length > 0));
                if (firstEqIdx <= 0) return snaps;
                const sliced = snaps.slice(firstEqIdx - 1);
                sliced[0] = Object.assign({}, sliced[0], { _growthAnchor: true });
                return sliced;
            }
            
            const now = new Date();
            let cutoff = null;
            if (horizon === '1y') {
                cutoff = new Date(now.getTime() - 365 * 24 * 3600 * 1000);
            } else if (horizon === 'ytd') {
                cutoff = new Date(now.getFullYear(), 0, 1);
            } else if (horizon === '6m') {
                cutoff = new Date(now.getTime() - 182 * 24 * 3600 * 1000);
            } else if (horizon === '3m') {
                cutoff = new Date(now.getTime() - 91 * 24 * 3600 * 1000);
            }
            
            if (!cutoff) return snaps;
            
            const filtered = snaps.filter(s => new Date(s.date) >= cutoff);
            if (filtered.length < snaps.length) {
                const preCutoff = snaps.filter(s => new Date(s.date) < cutoff);
                if (preCutoff.length > 0) {
                    filtered.unshift(Object.assign({}, preCutoff[preCutoff.length - 1], { _growthAnchor: true }));
                }
            }
            return filtered.length > 0 ? filtered : snaps;
        }

        function isUnpricedSnapshotStock(st) {
            if (!st) return true;
            const shares = Number(st.shares) || 0;
            const price = Number(st.price);
            const mv = Number(st.pln_value) || 0;
            // Quote missing while shares remain: profit_pln becomes minus the
            // whole cost (TSLA.DE -3997 with value 0). That is not a fill.
            return shares > 0 && (!Number.isFinite(price) || price <= 0) && mv <= 1;
        }

        function historicalPlnCostForSnapshotStock(st) {
            const plPayload = (typeof getLastPlPayload === 'function') ? getLastPlPayload() : null;
            const positions = plPayload && plPayload.unrealized && Array.isArray(plPayload.unrealized.positions)
                ? plPayload.unrealized.positions
                : null;
            if (!positions || !st) return null;
            const ticker = String(st.ticker || '').toUpperCase();
            const sub = String(st.subaccount || '').toUpperCase();
            const shares = Number(st.shares) || 0;
            if (!ticker || !(shares > 0)) return null;
            const hit = positions.find(p =>
                p
                && String(p.ticker || '').toUpperCase() === ticker
                && String(p.subaccount || '').toUpperCase() === sub
                && Math.abs((Number(p.shares) || 0) - shares) < 0.00015
            );
            if (!hit) return null;
            const cost = Number(hit.cost_basis_pln);
            return (Number.isFinite(cost) && cost > 0) ? cost : null;
        }

        // Growth charts only. Drops unpriced rows. When the open lot still
        // matches /api/pl, P/L is market value minus historical PLN cost
        // (same basis as the P/L panel), not broker profit times spot FX.
        function growthStockUnrealized(snap) {
            if (!snap) return 0;
            if (snap.stocks && snap.stocks.length > 0) {
                return snap.stocks.reduce((sum, st) => {
                    if (!st || isUnpricedSnapshotStock(st)) return sum;
                    const hist = historicalPlnCostForSnapshotStock(st);
                    const mv = Number(st.pln_value);
                    if (hist !== null && Number.isFinite(mv)) return sum + (mv - hist);
                    return sum + (Number(st.profit_pln) || 0);
                }, 0);
            }
            if (typeof getSnapshotStocksProfit === 'function') return getSnapshotStocksProfit(snap);
            return Number(snap.profit_pln) || 0;
        }

        function getCumulativeRealizedAndDividendsAtDate(dateStr) {
            const day = String(dateStr || '').slice(0, 10);
            if (!day) return { realized: 0, dividends: 0, netDeposits: null };
            const plPayload = (typeof getLastPlPayload === 'function') ? getLastPlPayload() : null;
            if (!plPayload) return { realized: 0, dividends: 0, netDeposits: null };

            let realized = 0;
            const rTimeline = plPayload.realized && Array.isArray(plPayload.realized.timeline)
                ? plPayload.realized.timeline
                : null;
            if (rTimeline) {
                rTimeline.forEach(t => {
                    if (t && t.date && String(t.date).slice(0, 10) <= day) {
                        realized += Number(t.net_profit_pln || 0);
                    }
                });
            } else if (plPayload.realized && Array.isArray(plPayload.realized.detail)) {
                plPayload.realized.detail.forEach(d => {
                    const closeDay = String(d.last_close || d.first_close || '').slice(0, 10);
                    if (closeDay && closeDay <= day) {
                        realized += Number(d.realized_pln || 0);
                    }
                });
            }

            let dividends = 0;
            let netDeposits = 0;
            let hasDeposits = false;
            const cTimeline = plPayload.cash_flows && Array.isArray(plPayload.cash_flows.timeline)
                ? plPayload.cash_flows.timeline
                : [];
            cTimeline.forEach(ev => {
                if (!ev || !ev.date || String(ev.date).slice(0, 10) > day) return;
                const tp = String(ev.type || '').toLowerCase();
                const amt = Number(ev.amount_pln || 0);
                if (tp === 'dividend' || tp === 'withholding_tax') {
                    dividends += amt;
                } else if (tp === 'deposit' || tp === 'withdrawal') {
                    netDeposits += amt;
                    hasDeposits = true;
                }
            });

            return {
                realized: Math.round(realized * 100) / 100,
                dividends: Math.round(dividends * 100) / 100,
                netDeposits: hasDeposits ? Math.round(netDeposits * 100) / 100 : null
            };
        }

        const GROWTH_MONTHS_PL = {
            '01': 'Sty', '02': 'Lut', '03': 'Mar', '04': 'Kwi',
            '05': 'Maj', '06': 'Cze', '07': 'Lip', '08': 'Sie',
            '09': 'Wrz', '10': 'Paź', '11': 'Lis', '12': 'Gru'
        };

        function growthMonthIndex(ym) {
            return Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7));
        }

        function growthAddMonths(ym, delta) {
            const idx = growthMonthIndex(ym) - 1 + delta;
            const year = Math.floor(idx / 12);
            const month = idx - year * 12 + 1;
            return year + '-' + String(month).padStart(2, '0');
        }

        function growthQuarterIndex(key) {
            return Number(key.slice(0, 4)) * 4 + Number(key.slice(6));
        }

        function growthMonthLabel(ym, compact) {
            const name = GROWTH_MONTHS_PL[ym.slice(5, 7)] || ym.slice(5, 7);
            return compact ? name + " '" + ym.slice(2, 4) : name + ' ' + ym.slice(0, 4);
        }

        function growthSpanLabel(startYm, endYm, compact) {
            const startName = GROWTH_MONTHS_PL[startYm.slice(5, 7)] || startYm.slice(5, 7);
            const endName = GROWTH_MONTHS_PL[endYm.slice(5, 7)] || endYm.slice(5, 7);
            if (compact) {
                if (startYm.slice(0, 4) === endYm.slice(0, 4)) return startName + '–' + endName + " '" + endYm.slice(2, 4);
                return startName + " '" + startYm.slice(2, 4) + '–' + endName + " '" + endYm.slice(2, 4);
            }
            if (startYm.slice(0, 4) === endYm.slice(0, 4)) return startName + '–' + growthMonthLabel(endYm, false);
            return growthMonthLabel(startYm, false) + '–' + growthMonthLabel(endYm, false);
        }

        function growthQuarterLabel(key) {
            return key.slice(0, 4) + ' Q' + key.slice(6);
        }

        function growthDayLabel(day) {
            return day.slice(8, 10) + '.' + day.slice(5, 7) + '.' + day.slice(2, 4);
        }

        function growthShiftDay(day, delta) {
            const d = new Date(day + 'T12:00:00');
            d.setDate(d.getDate() + delta);
            return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        }

        function growthPeriodLabel(granularity, key, startSnap, endSnap, compact) {
            if (granularity === 'yearly') {
                return String(key || '').slice(0, 4);
            }
            if (granularity === 'weekly') {
                const endDayW = String((endSnap && endSnap.date) || key).slice(0, 10);
                if (/^\d{4}-\d{2}-\d{2}$/.test(endDayW)) {
                    return compact ? growthDayLabel(endDayW) : ('Tydz. ' + growthDayLabel(endDayW));
                }
                return String(key || '');
            }
            if (granularity === 'monthly') {
                const endYm = key;
                const startYm = startSnap && startSnap.date ? String(startSnap.date).slice(0, 7) : endYm;
                const diff = growthMonthIndex(endYm) - growthMonthIndex(startYm);
                if (diff > 1) return growthSpanLabel(growthAddMonths(startYm, 1), endYm, compact);
                return growthMonthLabel(endYm, compact);
            }
            if (granularity === 'quarterly') {
                const startQ = startSnap && startSnap.date ? snapshotPeriodKey(startSnap, 'quarterly') : key;
                const endLabel = compact
                    ? key.slice(2, 4) + ' Q' + key.slice(6)
                    : growthQuarterLabel(key);
                if (startQ && growthQuarterIndex(key) - growthQuarterIndex(startQ) > 1) {
                    const from = growthQuarterIndex(startQ) + 1;
                    const year = Math.floor((from - 1) / 4);
                    const quarter = ((from - 1) % 4) + 1;
                    const fromKey = year + '-Q' + quarter;
                    const fromLabel = compact
                        ? fromKey.slice(2, 4) + ' Q' + fromKey.slice(6)
                        : growthQuarterLabel(fromKey);
                    return fromLabel + '–' + endLabel;
                }
                return endLabel;
            }
            const endDay = String((endSnap && endSnap.date) || key).slice(0, 10);
            const startDay = startSnap && startSnap.date ? String(startSnap.date).slice(0, 10) : endDay;
            const gapDays = Math.round((new Date(endDay + 'T12:00:00') - new Date(startDay + 'T12:00:00')) / 86400000);
            if (gapDays > 7) return growthDayLabel(growthShiftDay(startDay, 1)) + '–' + growthDayLabel(endDay);
            return growthDayLabel(endDay);
        }

        function growthStockBasis(rawBasis, netDeposits) {
            if (netDeposits !== null && netDeposits > 0 && rawBasis > 0) return netDeposits;
            return Math.max(0, rawBasis || 0);
        }

        function aggregateGrowthPeriods(snaps, granularity) {
            if (!Array.isArray(snaps) || snaps.length === 0) return [];
            
            const periodBuckets = {};
            snaps.forEach(s => {
                const key = snapshotPeriodKey(s, granularity);
                if (!key) return;
                if (!periodBuckets[key]) periodBuckets[key] = [];
                periodBuckets[key].push(s);
            });
            
            const sortedKeys = Object.keys(periodBuckets).sort();
            const periods = [];
            let emitKeys = sortedKeys;
            let baselineSnap = null;
            const firstBucket = periodBuckets[sortedKeys[0]] || [];
            if (emitKeys.length > 1 && firstBucket.length === 1 && firstBucket[0] && firstBucket[0]._growthAnchor) {
                baselineSnap = firstBucket[0];
                emitKeys = emitKeys.slice(1);
            }
            let runningPure = 0;

            emitKeys.forEach((key, idx) => {
                const bSnaps = periodBuckets[key];
                const endSnap = bSnaps[bSnaps.length - 1];
                let startSnap = null;
                if (idx > 0) {
                    const prevKey = emitKeys[idx - 1];
                    const prevSnaps = periodBuckets[prevKey];
                    startSnap = prevSnaps[prevSnaps.length - 1];
                } else if (baselineSnap) {
                    startSnap = baselineSnap;
                } else {
                    startSnap = bSnaps[0];
                }
                const samePoint = !startSnap || startSnap === endSnap || String(startSnap.date || '') === String(endSnap.date || '');
                
                const startNW = startSnap ? (startSnap.total || 0) : (endSnap.total || 0);
                const endNW = endSnap.total || 0;
                const deltaNW = samePoint ? 0 : Math.round((endNW - startNW) * 100) / 100;
                const pctReturn = !samePoint && startNW > 0 ? (deltaNW / startNW * 100) : 0;
                
                // Bond cumulative interest & principal from loanDb_v2 SSOT
                const endLoanVal = endSnap.loan || 0;
                const startLoanVal = startSnap ? (startSnap.loan || 0) : 0;
                const endLoanProfit = Math.round(((typeof getLoanProfitAtDate === 'function' ? getLoanProfitAtDate(endSnap.date) : 0) || 0) * 100) / 100;
                const startLoanProfit = startSnap
                    ? Math.round(((typeof getLoanProfitAtDate === 'function' ? getLoanProfitAtDate(startSnap.date) : 0) || 0) * 100) / 100
                    : 0;
                const endLoanPrincipal = Math.max(0, Math.round((endLoanVal - endLoanProfit) * 100) / 100);
                const startLoanPrincipal = startSnap ? Math.max(0, Math.round((startLoanVal - startLoanProfit) * 100) / 100) : 0;

                // Pure Bond interest earned in this period (excluding principal deposits/withdrawals!)
                const loanInterest = samePoint ? 0 : Math.round((endLoanProfit - startLoanProfit) * 100) / 100;
                const loanPrincipalDelta = samePoint ? 0 : Math.round((endLoanPrincipal - startLoanPrincipal) * 100) / 100;

                // Stock cumulative P/L (unrealized + realized + dividends)
                const startUnreal = startSnap ? growthStockUnrealized(startSnap) : 0;
                const endUnreal = growthStockUnrealized(endSnap);
                const startExtra = startSnap ? getCumulativeRealizedAndDividendsAtDate(startSnap.date) : { realized: 0, dividends: 0, netDeposits: null };
                const endExtra = getCumulativeRealizedAndDividendsAtDate(endSnap.date);

                const startStockTotalPL = Math.round((startUnreal + startExtra.realized + startExtra.dividends) * 100) / 100;
                const endStockTotalPL = Math.round((endUnreal + endExtra.realized + endExtra.dividends) * 100) / 100;

                const totalStockGain = samePoint
                    ? 0
                    : Math.round((endStockTotalPL - startStockTotalPL) * 100) / 100;
                const stockPriceGain = totalStockGain;
                const stockFxGain = 0;
                
                // True investment profit (stock total return delta + pure Bond interest delta)
                const pureGain = Math.round((totalStockGain + loanInterest) * 100) / 100;
                
                // Cash & liquidity delta (idle cash change across bank & brokers)
                const startIdleCash = startSnap ? getSnapshotIdleCashPLN(startSnap) : 0;
                const endIdleCash = getSnapshotIdleCashPLN(endSnap);
                const cashDelta = samePoint ? 0 : Math.round((endIdleCash - startIdleCash) * 100) / 100;
                
                // Asset breakdown at period end
                const idleCash = endIdleCash;
                const loanVal = endLoanVal;
                const equityVal = Math.max(0, endNW - loanVal - idleCash);
                
                // Belka tax estimate & real NW (after 19% Belka reserve)
                const snapBelka = (typeof getSnapshotBelkaTax === 'function' ? getSnapshotBelkaTax(endSnap) : null) || (endSnap.belka_tax || 0);
                const realNetWorth = Math.round((endNW - snapBelka) * 100) / 100;
                
                // Cumulative metrics at snapshot date (Bond, Stock, Total)
                const endLoanPct = endLoanPrincipal > 0 ? (endLoanProfit / endLoanPrincipal * 100) : 0;

                const rawStockBasis = Math.max(0, (typeof getSnapshotStocksCostBasis === 'function' ? getSnapshotStocksCostBasis(endSnap) : 0) || (endSnap.investment || 0));
                const endStockBasis = growthStockBasis(rawStockBasis, endExtra.netDeposits);
                const endStockPct = endStockBasis > 0 ? (endStockTotalPL / endStockBasis * 100) : 0;
                const rawStartBasis = startSnap
                    ? Math.max(0, (typeof getSnapshotStocksCostBasis === 'function' ? getSnapshotStocksCostBasis(startSnap) : 0) || (startSnap.investment || 0))
                    : 0;
                const startStockBasis = growthStockBasis(rawStartBasis, startExtra.netDeposits);
                const startTotalBasis = Math.round((startLoanPrincipal + startStockBasis) * 100) / 100;

                const endTotalPL = Math.round((endLoanProfit + endStockTotalPL) * 100) / 100;
                const endTotalBasis = Math.round((endLoanPrincipal + endStockBasis) * 100) / 100;
                const endTotalPct = endTotalBasis > 0 ? (endTotalPL / endTotalBasis * 100) : 0;
                const endInvestedVal = Math.round((equityVal + loanVal) * 100) / 100;
                const endTotalContributedNW = Math.round((endTotalBasis + idleCash) * 100) / 100;

                // Capital flow in period (new deposits into Bond/brokers + cash change = deltaNW - pureGain)
                const capitalFlowDelta = samePoint ? 0 : Math.round((deltaNW - pureGain) * 100) / 100;
                runningPure = Math.round((runningPure + pureGain) * 100) / 100;

                const displayLabel = growthPeriodLabel(granularity, key, startSnap, endSnap, false);
                const shortLabel = growthPeriodLabel(granularity, key, startSnap, endSnap, true);
                // Value change of equities. Together with interest, principal and cash it equals deltaNW.
                const equityDelta = samePoint ? 0 : Math.round((deltaNW - loanInterest - loanPrincipalDelta - cashDelta) * 100) / 100;

                let driver = samePoint ? 'Ten sam punkt' : 'Bez większego ruchu';
                if (!samePoint) {
                    const shiftCap = (a, b) => Math.abs(deltaNW) < Math.max(Math.abs(a), Math.abs(b)) * 0.4;
                    const eqCashShift = Math.abs(equityDelta) > 200 && Math.abs(cashDelta) > 200
                        && equityDelta * cashDelta < 0 && shiftCap(equityDelta, cashDelta);
                    const loanCashShift = Math.abs(loanPrincipalDelta) > 200 && Math.abs(cashDelta) > 200
                        && loanPrincipalDelta * cashDelta < 0 && shiftCap(loanPrincipalDelta, cashDelta);
                    if (eqCashShift && Math.abs(equityDelta) >= Math.abs(loanPrincipalDelta)) {
                        driver = equityDelta > 0 ? 'Gotówka poszła w akcje' : 'Akcje wróciły do gotówki';
                    } else if (loanCashShift) {
                        driver = loanPrincipalDelta > 0 ? 'Gotówka poszła w Bond' : 'Bond wrócił do gotówki';
                    } else {
                        const ranked = [
                            { abs: Math.abs(equityDelta), text: equityDelta >= 0 ? `Akcje w górę (+${fmt(equityDelta)} zł)` : `Akcje w dół (${fmt(equityDelta)} zł)` },
                            { abs: Math.abs(loanPrincipalDelta), text: loanPrincipalDelta >= 0 ? `Dopłata Bond (+${fmt(loanPrincipalDelta)} zł)` : `Wypłata Bond (${fmt(loanPrincipalDelta)} zł)` },
                            { abs: Math.abs(cashDelta), text: cashDelta >= 0 ? `Wpływ na gotówkę (+${fmt(cashDelta)} zł)` : `Wypływ gotówki (${fmt(cashDelta)} zł)` },
                            { abs: Math.abs(loanInterest), text: `Odsetki Bond (+${fmt(loanInterest)} zł)` }
                        ].sort((a, b) => b.abs - a.abs);
                        if (ranked[0].abs > 50) driver = ranked[0].text;
                    }
                }
                
                periods.push({
                    key: key,
                    label: displayLabel,
                    shortLabel: shortLabel,
                    date: endSnap.date,
                    measuredFrom: startSnap ? startSnap.date : endSnap.date,
                    timestamp: new Date(endSnap.date).getTime(),
                    startNW: startNW,
                    endNW: endNW,
                    belkaTax: Math.round(snapBelka * 100) / 100,
                    realNW: realNetWorth,
                    deltaNW: deltaNW,
                    pctReturn: Math.round(pctReturn * 100) / 100,
                    cashDelta: cashDelta,
                    capitalFlowDelta: capitalFlowDelta,
                    loanPrincipalDelta: loanPrincipalDelta,
                    stockPriceGain: stockPriceGain,
                    equityDelta: equityDelta,
                    stockFxGain: stockFxGain,
                    cashFxGain: 0,
                    loanGrowth: loanInterest,
                    pureGain: pureGain,
                    equity: Math.round(equityVal * 100) / 100,
                    loan: Math.round(loanVal * 100) / 100,
                    cash: Math.round(endIdleCash * 100) / 100,
                    investedVal: endInvestedVal,
                    loanPrincipal: endLoanPrincipal,
                    stockBasis: endStockBasis,
                    totalBasis: endTotalBasis,
                    returnBasis: startTotalBasis,
                    windowPure: runningPure,
                    contributedNW: endTotalContributedNW,
                    usdpln: endSnap.usdpln || 1,
                    driver: driver,
                    loanTotalProfit: endLoanProfit,
                    loanTotalPct: endLoanPct,
                    stockTotalProfit: endStockTotalPL,
                    stockTotalUnrealized: Math.round(endUnreal * 100) / 100,
                    stockTotalRealized: Math.round((endExtra.realized + endExtra.dividends) * 100) / 100,
                    stockTotalPct: endStockPct,
                    totalPL: endTotalPL,
                    totalPct: endTotalPct
                });
            });
            
            return periods;
        }

        function growthSignedZl(n) {
            const v = Number(n) || 0;
            return (v > 0 ? '+' : '') + fmt(v) + ' zł';
        }

        function updateGrowthKPIs(periods, horizon, granularity) {
            if (!periods || periods.length === 0) return;

            const first = periods[0];
            const last = periods[periods.length - 1];
            const totalGain = last.endNW - first.startNW;
            const sumKey = (key) => periods.reduce((s, p) => s + (Number(p[key]) || 0), 0);
            const dEq = sumKey('equityDelta');
            const dInt = sumKey('loanGrowth');
            const dPrin = sumKey('loanPrincipalDelta');
            const dCash = sumKey('cashDelta');
            const paint = (id, text, color) => {
                const el = document.getElementById(id);
                if (!el) return;
                el.textContent = text;
                if (color) el.style.color = color;
            };

            paint('growthKpiTotalGain', fmt(last.endNW) + ' zł', 'var(--cyan)');
            paint(
                'growthKpiTotalPct',
                `${growthSignedZl(totalGain)} od ${fmt(first.startNW)} zł. To zmiana licznika, razem z wpłatami.`,
                totalGain >= 0 ? 'var(--green)' : 'var(--red)'
            );
            paint('growthKpiPureGain', growthSignedZl(dEq), dEq >= 0 ? 'var(--green)' : 'var(--red)');
            paint('growthKpiPureSub', 'cena, waluta i zakupy razem');
            paint('growthKpiInvestedCap', growthSignedZl(dInt), 'var(--purple)');
            paint('growthKpiInvestedSub', 'dopłaty kapitału ' + growthSignedZl(dPrin));
            paint('growthKpiAvgGain', growthSignedZl(dCash), dCash >= 0 ? '#e2e8f0' : 'var(--red)');
            paint('growthKpiAvgSub', 'bank i wolne środki u brokera');
        }

        window.toggleNwFills = function() {};

        function renderReadableGrowthCharts(periods) {
            if (!periods || !periods.length || typeof ApexCharts === 'undefined') return;
            const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
            const baseChart = {
                height: 300,
                toolbar: { show: false },
                zoom: { enabled: false },
                animations: { enabled: false },
                foreColor: '#71717a',
                fontFamily: 'Inter, sans-serif'
            };
            const grid = { borderColor: 'rgba(255,255,255,0.05)', strokeDashArray: 4 };

            const netWorthEl = document.querySelector('#netWorthChart');
            if (netWorthEl) {
                if (netWorthChart) {
                    try { netWorthChart.destroy(); } catch (e) {}
                    netWorthChart = null;
                }
                const markerSize = periods.length > 36 ? 0 : 3;
                netWorthChart = new ApexCharts(netWorthEl, {
                    chart: Object.assign({}, baseChart, { type: 'area', stacked: true }),
                    colors: ['#a78bfa', '#10b981', '#38bdf8'],
                    stroke: { curve: 'straight', width: 1.5 },
                    fill: { type: 'solid', opacity: 0.55 },
                    dataLabels: { enabled: false },
                    grid: grid,
                    markers: { size: markerSize, hover: { size: markerSize + 2 } },
                    series: [
                        { name: 'Bond', data: periods.map(p => ({ x: p.timestamp, y: round2(p.loan) })) },
                        { name: 'Akcje', data: periods.map(p => ({ x: p.timestamp, y: round2(p.equity) })) },
                        { name: 'Gotówka', data: periods.map(p => ({ x: p.timestamp, y: round2(p.cash) })) }
                    ],
                    xaxis: { type: 'datetime', labels: { datetimeUTC: false } },
                    yaxis: {
                        labels: {
                            formatter: (val) => (typeof val === 'number' ? fmt(val) : val) + ' zł',
                            style: { colors: '#71717a' }
                        }
                    },
                    legend: { position: 'top', horizontalAlign: 'left', labels: { colors: '#a1a1aa' } },
                    tooltip: {
                        theme: 'dark',
                        shared: true,
                        intersect: false,
                        x: { format: 'dd MMM yyyy' },
                        y: { formatter: (val) => (val === null || val === undefined ? '' : fmt(val) + ' zł') }
                    }
                });
                netWorthChart._mode = 'composition';
                netWorthChart.render();
            }

            const attrEl = document.querySelector('#attributionChart');
            if (!attrEl) return;
            if (attributionChart) {
                try { attributionChart.destroy(); } catch (e) {}
                attributionChart = null;
            }
            const categories = periods.map(p => p.shortLabel || p.label);
            const moveTip = (idx) => {
                const p = periods[idx];
                if (!p) return '';
                const row = (name, val, color) => `<div style="display:flex;justify-content:space-between;gap:16px;"><span style="color:#a1a1aa;">${name}</span><span style="font-weight:700;color:${color};">${growthSignedZl(val)}</span></div>`;
                return `<div style="padding:10px 12px;background:#18181b;border:1px solid rgba(255,255,255,0.12);border-radius:8px;font-family:Inter,sans-serif;min-width:240px;">
                    <div style="font-weight:700;color:#fff;margin-bottom:6px;">${esc(p.label)}</div>
                    ${row('Akcje', p.equityDelta, '#22d3ee')}
                    ${row('Odsetki Bond', p.loanGrowth, '#a78bfa')}
                    ${row('Dopłata Bond', p.loanPrincipalDelta, '#fbbf24')}
                    ${row('Gotówka', p.cashDelta, '#94a3b8')}
                    <div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.08);">${row('Zmiana majątku', p.deltaNW, '#fff')}</div>
                    <div style="margin-top:6px;font-size:11px;color:#22d3ee;">${esc(p.driver || '')}</div>
                </div>`;
            };
            attributionChart = new ApexCharts(attrEl, {
                chart: Object.assign({}, baseChart, { type: 'line', stacked: true, stackOnlyBar: true }),
                colors: ['#22d3ee', '#a78bfa', '#fbbf24', '#94a3b8', '#ffffff'],
                stroke: { width: [0, 0, 0, 0, 3], curve: 'straight' },
                dataLabels: { enabled: false },
                grid: grid,
                plotOptions: { bar: { columnWidth: periods.length > 40 ? '70%' : '46%', borderRadius: 2 } },
                series: [
                    { name: 'Akcje', type: 'column', data: periods.map(p => round2(p.equityDelta)) },
                    { name: 'Odsetki Bond', type: 'column', data: periods.map(p => round2(p.loanGrowth)) },
                    { name: 'Dopłata Bond', type: 'column', data: periods.map(p => round2(p.loanPrincipalDelta)) },
                    { name: 'Gotówka', type: 'column', data: periods.map(p => round2(p.cashDelta)) },
                    { name: 'Zmiana majątku', type: 'line', data: periods.map(p => round2(p.deltaNW)) }
                ],
                xaxis: {
                    type: 'category',
                    categories: categories,
                    tickAmount: Math.min(periods.length, periods.length > 24 ? 8 : 6),
                    labels: { rotate: -40, hideOverlappingLabels: true, style: { colors: '#71717a', fontSize: '10px' } }
                },
                yaxis: {
                    labels: {
                        formatter: (val) => (typeof val === 'number' ? (val > 0 ? '+' : '') + fmt(val) : val) + ' zł',
                        style: { colors: '#71717a' }
                    }
                },
                legend: { position: 'top', horizontalAlign: 'left', labels: { colors: '#a1a1aa' } },
                tooltip: { theme: 'dark', custom: ({ dataPointIndex }) => moveTip(dataPointIndex) }
            });
            attributionChart._mode = 'move';
            attributionChart.render();
        }

        function updateGrowthCharts(periods, granularity, chartMode) {
            if (window.GraphStudio && typeof window.GraphStudio.refreshAll === 'function') {
                window.GraphStudio.refreshAll();
            }
            if (!periods || periods.length === 0) return;
            renderReadableGrowthCharts(periods);
        }

        function renderGrowthBreakdownTable(periods, granularity) {
            const tbody = document.getElementById('growthBreakdownTableBody');
            const countBadge = document.getElementById('growthTableCountBadge');
            if (!tbody) return;
            
            if (countBadge) {
                countBadge.textContent = `${periods.length} okresów`;
            }
            
            if (!periods || periods.length === 0) {
                tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; color:var(--muted); padding:16px;">Brak danych do wyświetlenia dla wybranego zakresu.</td></tr>';
                return;
            }

            const cell = (val) => {
                const n = Number(val) || 0;
                if (Math.abs(n) < 0.5) return '<span style="color:var(--muted);">—</span>';
                const color = n > 0 ? 'var(--green)' : 'var(--red)';
                return `<span style="color:${color}; font-weight:600;">${growthSignedZl(n)}</span>`;
            };

            const rows = periods.slice().reverse().map(p => {
                const isPos = p.deltaNW >= 0;
                return `
                <tr class="growth-table-row" style="border-bottom:1px solid rgba(255,255,255,0.04);">
                    <td style="padding:8px 6px; font-weight:700; color:var(--text); white-space:nowrap;">
                        ${esc(p.label)}
                        <span style="display:block; font-size:0.62rem; color:var(--muted); font-weight:normal;">${esc(String(p.date || '').slice(0, 10))}</span>
                    </td>
                    <td style="padding:8px 6px; text-align:right; font-weight:600; color:var(--text);">${fmt(p.endNW)} zł</td>
                    <td style="padding:8px 6px; text-align:right; color:${isPos ? 'var(--cyan)' : 'var(--red)'}; font-weight:700;">${growthSignedZl(p.deltaNW)}</td>
                    <td style="padding:8px 6px; text-align:right;">${cell(p.equityDelta)}</td>
                    <td style="padding:8px 6px; text-align:right;">${cell(p.loanGrowth)}</td>
                    <td style="padding:8px 6px; text-align:right;">${cell(p.loanPrincipalDelta)}</td>
                    <td style="padding:8px 6px; text-align:right;">${cell(p.cashDelta)}</td>
                    <td style="padding:8px 6px; color:var(--text); font-size:0.72rem;">${esc(p.driver)}</td>
                </tr>`;
            });
            
            tbody.innerHTML = rows.join('');
        }

        function syncGrowthUIButtons() {
            const gran = window.growthAnalyticsGranularity || 'monthly';
            const horiz = window.growthAnalyticsHorizon || 'all';
            const mode = window.growthChartViewMode || 'line';
            
            document.querySelectorAll('.growth-view-switch button').forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-granularity') === gran);
            });
            document.querySelectorAll('.growth-horizon-switch button').forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-horizon') === horiz);
            });
            document.querySelectorAll('.growth-chart-mode-switch button').forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-chart-mode') === mode);
            });
            const pnlMode = window.growthPnlMode || 'pure';
            document.querySelectorAll('.growth-pnl-mode-switch button').forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-pnl-mode') === pnlMode);
            });
            
            const stepMap = { daily: 'dzień', monthly: 'miesiąc', quarterly: 'kwartał' };
            const tableMap = { daily: 'Dzienny', monthly: 'Miesięczny', quarterly: 'Kwartalny' };
            const granLabel = document.getElementById('growthAttrGranularityLabel');
            if (granLabel) granLabel.textContent = 'Krok: ' + (stepMap[gran] || gran);
            const tableHdr = document.getElementById('growthTablePeriodHeader');
            if (tableHdr) tableHdr.textContent = tableMap[gran] || gran;
            
            const horizMap = {
                all: 'Cała historia',
                equity: 'Od akcji',
                '1y': '1 rok',
                ytd: 'Ten rok',
                '6m': '6 mies.',
                '3m': '3 mies.'
            };
            const horizLabel = document.getElementById('growthKpiHorizonLabel');
            if (horizLabel) horizLabel.textContent = horizMap[horiz] || horiz;
        }

        function describeGrowthHistory(snaps) {
            const el = document.getElementById('growthHistoryNote');
            if (!el || !Array.isArray(snaps) || snaps.length === 0) return;
            const days = [];
            const seen = new Set();
            snaps.forEach(s => {
                const d = String((s && s.date) || '').slice(0, 10);
                if (/^\d{4}-\d{2}-\d{2}$/.test(d) && !seen.has(d)) {
                    seen.add(d);
                    days.push(d);
                }
            });
            days.sort();
            if (days.length < 2) {
                el.textContent = 'Za mało snapshotów, żeby narysować historię.';
                return;
            }
            const months = [];
            const monthSeen = new Set();
            const counts = {};
            days.forEach(d => {
                const m = d.slice(0, 7);
                counts[m] = (counts[m] || 0) + 1;
                if (!monthSeen.has(m)) {
                    monthSeen.add(m);
                    months.push(m);
                }
            });
            const monthIndex = (ym) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7));
            const monthName = (ym) => {
                const names = {
                    '01': 'sty', '02': 'lut', '03': 'mar', '04': 'kwi', '05': 'maj', '06': 'cze',
                    '07': 'lip', '08': 'sie', '09': 'wrz', '10': 'paź', '11': 'lis', '12': 'gru'
                };
                return (names[ym.slice(5, 7)] || ym.slice(5, 7)) + ' ' + ym.slice(0, 4);
            };
            let quarterSpans = 0;
            const holes = [];
            for (let i = 1; i < months.length; i++) {
                const gap = monthIndex(months[i]) - monthIndex(months[i - 1]) - 1;
                if (gap === 1) {
                    const missingIdx = monthIndex(months[i - 1]) + 1;
                    const y = Math.floor((missingIdx - 1) / 12);
                    const m = missingIdx - y * 12;
                    holes.push(y + '-' + String(m).padStart(2, '0'));
                } else if (gap > 1) {
                    quarterSpans += 1;
                }
            }
            const dense = Object.keys(counts).filter(m => counts[m] >= 8).sort();
            let text = `Punkty: ${days.length} dni, od ${days[0]} do ${days[days.length - 1]}.`;
            if (quarterSpans) {
                text += ` ${quarterSpans} odcinków łączy końce kwartałów albo rzadsze miesiące. Linia między nimi nie jest codziennym kursem.`;
            }
            if (dense.length) text += ` Niemal codziennie od ${monthName(dense[0])}.`;
            if (holes.length) text += ` Brak jednego miesiąca: ${holes.map(monthName).join(', ')}.`;
            el.textContent = text;
        }

        function updateGrowthAnalytics() {
            syncGrowthUIButtons();
            const rawSnaps = getGrowthSnapshotsBase();
            if (rawSnaps.length === 0) return;
            
            const horizon = window.growthAnalyticsHorizon || 'all';
            const granularity = window.growthAnalyticsGranularity || 'monthly';
            const chartMode = window.growthChartViewMode || 'line';
            describeGrowthHistory(rawSnaps);
            
            const filteredSnaps = filterSnapshotsByHorizon(rawSnaps, horizon);
            const periods = aggregateGrowthPeriods(filteredSnaps, granularity);
            
            updateGrowthKPIs(periods, horizon, granularity);
            if (!netWorthChart) {
                initCharts();
            }
            updateGrowthCharts(periods, granularity, chartMode);
            renderGrowthBreakdownTable(periods, granularity);
            if (typeof renderSevenDayTrend === 'function') {
                renderSevenDayTrend();
            }
        }

        window.sevenDayDeltaChart = null;

        function renderSevenDayTrend() {
            const container = document.getElementById('sevenDayDeltaChart');
            try {
                const snaps = getGrowthSnapshotsBase();
                if (!snaps || snaps.length < 2) return;
                const dayMap = new Map();
                snaps.forEach(s => {
                    if (s && s.date) dayMap.set(String(s.date).slice(0, 10), s);
                });
                const daily = Array.from(dayMap.values()).sort((a, b) => new Date(a.date) - new Date(b.date));
                const recent = daily.slice(-8);
                if (recent.length < 2) return;
                const dayNames = ['Nd', 'Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'Sb'];
                const rows = [];
                for (let i = 1; i < recent.length; i++) {
                    const prev = recent[i - 1];
                    const curr = recent[i];
                    const deltaNW = Math.round(((curr.total || 0) - (prev.total || 0)) * 100) / 100;
                    const dLoan = Math.round(((curr.loan || 0) - (prev.loan || 0)) * 100) / 100;
                    const dCash = Math.round((getSnapshotIdleCashPLN(curr) - getSnapshotIdleCashPLN(prev)) * 100) / 100;
                    const dEq = Math.round((deltaNW - dLoan - dCash) * 100) / 100;
                    const when = new Date(curr.date);
                    rows.push({
                        label: String(curr.date).slice(8, 10) + '.' + String(curr.date).slice(5, 7) + ' (' + dayNames[when.getDay()] + ')',
                        deltaNW: deltaNW,
                        dLoan: dLoan,
                        dCash: dCash,
                        dEq: dEq
                    });
                }
                window._lastSevenDayRows = rows;
                const sum = (key) => rows.reduce((acc, row) => acc + row[key], 0);
                const net = sum('deltaNW');
                const eq = sum('dEq');
                const cash = sum('dCash');
                const loan = sum('dLoan');
                const paint = (id, text, color) => {
                    const el = document.getElementById(id);
                    if (!el) return;
                    el.textContent = text;
                    if (color) el.style.color = color;
                };
                paint('sevenDayNetDelta', growthSignedZl(net), net >= 0 ? 'var(--green)' : 'var(--red)');
                paint('sevenDayEquityDelta', growthSignedZl(eq), eq >= 0 ? 'var(--green)' : 'var(--red)');
                paint('sevenDayCashDelta', growthSignedZl(cash), Math.abs(cash) < 1 ? 'var(--muted)' : (cash >= 0 ? '#e2e8f0' : 'var(--red)'));
                paint('sevenDayLoanPerDay', growthSignedZl(loan / Math.max(1, rows.length)), 'var(--purple)');
                const verdict = document.getElementById('sevenDaySignalVerdict');
                if (verdict) {
                    let extra = '';
                    if (Math.abs(cash) > 400 && Math.abs(eq) > 400) {
                        extra = ' Akcje i gotówka ruszyły się naraz. Suma ich nie rozdziela - patrz słupek dnia.';
                    } else if (Math.abs(cash) > 400 && Math.abs(eq) < Math.abs(cash) * 0.5) {
                        extra = ' Większy ruch zrobiła gotówka, nie kurs akcji.';
                    } else if (Math.abs(eq) > 400) {
                        extra = ' Większy ruch zrobiły akcje.';
                    } else if (Math.abs(eq) > 300 && Math.abs(cash) > 300 && eq * cash < 0) {
                        extra = ' Część ruchu to przesunięcie między gotówką a akcjami.';
                    }
                    verdict.textContent = 'W tych ' + rows.length + ' dniach majątek ' + growthSignedZl(net) + '. Akcje ' + growthSignedZl(eq) + ', Bond ' + growthSignedZl(loan) + ', gotówka ' + growthSignedZl(cash) + '.' + extra;
                }
                if (window.GraphStudio && typeof window.GraphStudio.refreshSource === 'function') {
                    window.GraphStudio.refreshSource('daily');
                }
                if (!container || typeof ApexCharts === 'undefined') return;
                const tip = (idx) => {
                    const row = rows[idx];
                    if (!row) return '';
                    const line = (name, val, color) => '<div style="display:flex;justify-content:space-between;gap:14px;"><span style="color:#a1a1aa;">' + name + '</span><b style="color:' + color + ';">' + growthSignedZl(val) + '</b></div>';
                    return '<div style="padding:8px 10px;background:#18181b;border:1px solid rgba(255,255,255,0.12);border-radius:8px;min-width:210px;">'
                        + '<div style="font-weight:700;margin-bottom:4px;">' + esc(row.label) + '</div>'
                        + line('Akcje', row.dEq, '#22d3ee')
                        + line('Bond', row.dLoan, '#a78bfa')
                        + line('Gotówka', row.dCash, '#94a3b8')
                        + '<div style="margin-top:4px;padding-top:4px;border-top:1px solid rgba(255,255,255,0.08);">' + line('Majątek', row.deltaNW, '#fff') + '</div>'
                        + '</div>';
                };
                const options = {
                    chart: { type: 'bar', height: 220, stacked: true, toolbar: { show: false }, animations: { enabled: false }, foreColor: '#71717a', fontFamily: 'Inter, sans-serif' },
                    series: [
                        { name: 'Akcje', data: rows.map(r => Math.round(r.dEq * 100) / 100) },
                        { name: 'Bond', data: rows.map(r => Math.round(r.dLoan * 100) / 100) },
                        { name: 'Gotówka', data: rows.map(r => Math.round(r.dCash * 100) / 100) }
                    ],
                    colors: ['#22d3ee', '#a78bfa', '#94a3b8'],
                    plotOptions: { bar: { columnWidth: '52%', borderRadius: 3 } },
                    xaxis: { categories: rows.map(r => r.label), labels: { style: { colors: '#71717a', fontSize: '11px' } } },
                    yaxis: { labels: { formatter: (val) => (val > 0 ? '+' : '') + fmt(val) + ' zł', style: { colors: '#71717a', fontSize: '10px' } } },
                    grid: { borderColor: 'rgba(255,255,255,0.06)', strokeDashArray: 4 },
                    dataLabels: { enabled: false },
                    legend: { position: 'top', horizontalAlign: 'left', labels: { colors: '#a1a1aa' } },
                    tooltip: { theme: 'dark', custom: ({ dataPointIndex }) => tip(dataPointIndex) }
                };
                if (window.sevenDayDeltaChart) {
                    try { window.sevenDayDeltaChart.destroy(); } catch (e) {}
                    window.sevenDayDeltaChart = null;
                }
                window.sevenDayDeltaChart = new ApexCharts(container, options);
                window.sevenDayDeltaChart.render();
            } catch (e) {
                console.error('Error rendering 7-day trend:', e);
            }
        }

        window.renderSevenDayTrend = renderSevenDayTrend;
        window.setGrowthAnalyticsGranularity = setGrowthAnalyticsGranularity;
        window.setGrowthAnalyticsHorizon = setGrowthAnalyticsHorizon;
        window.setGrowthChartMode = setGrowthChartMode;
        window.updateGrowthAnalytics = updateGrowthAnalytics;
        window.getGrowthSnapshotsBase = getGrowthSnapshotsBase;
        window.filterSnapshotsByHorizon = filterSnapshotsByHorizon;
        window.aggregateGrowthPeriods = aggregateGrowthPeriods;
        window.getSnapshotIdleCashPLN = getSnapshotIdleCashPLN;
        window.fmt = fmt;

        function updateCharts() {
            if (!isMainTabVisible('tab-main-analytics')) {
                window._analyticsNeedsRefresh = true;
                return;
            }
            if (!netWorthChart) {
                initCharts();
            }

            // 1. Update Portfolio Growth Analytics
            updateGrowthAnalytics();
        }

        // ===== INIT =====
        async function resetFromCloud() {
            if (!confirm('Czy na pewno chcesz zastąpić lokalne dane danymi z pliku app_state.json?')) return;
            try {
                const serverState = await loadPersistedAppState();
                if (serverState) {
                    if (serverState.inputs) SS('inputs', serverState.inputs);
                    if (serverState.snapshots) SS('snapshots', serverState.snapshots);
                    if (serverState.loanDb_v2) SS('loanDb_v2', serverState.loanDb_v2);
                    if (serverState.budgetData_v2) SS('budgetData_v2', serverState.budgetData_v2);
                    if (serverState.taxOverrides) SS('taxOverrides', serverState.taxOverrides);
                    showToast('Dane zostały zsynchronizowane z chmurą!', 'success');
                    location.reload();
                } else {
                    showToast('Nie udało się pobrać danych z serwera.', 'error');
                }
            } catch (e) {
                console.error('Cloud reset error:', e);
                showToast('Błąd podczas resetowania danych.', 'error');
            }
        }

        function initXtbDropzone() {
            const dropzone = document.getElementById('xtbDropzone');
            const fileInput = document.getElementById('xtbFileInput');
            const statusEl = document.getElementById('holdingsStatus');

            if (!dropzone || !fileInput) return;

            const defaultHtml = dropzone.innerHTML;

            dropzone.addEventListener('click', (e) => {
                if (e.target.tagName !== 'INPUT') {
                    fileInput.click();
                }
            });

            fileInput.addEventListener('change', (e) => {
                const file = e.target.files[0];
                if (file) handleXtbFile(file);
            });

            ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
                dropzone.addEventListener(eventName, preventDefaults, false);
            });

            ['dragenter', 'dragover'].forEach(eventName => {
                dropzone.addEventListener(eventName, () => dropzone.classList.add('dragover'), false);
            });

            ['dragleave', 'drop'].forEach(eventName => {
                dropzone.addEventListener(eventName, () => dropzone.classList.remove('dragover'), false);
            });

            dropzone.addEventListener('drop', (e) => {
                const dt = e.dataTransfer;
                const file = dt.files[0];
                if (file) handleXtbFile(file);
            });

            function preventDefaults(e) {
                e.preventDefault();
                e.stopPropagation();
            }

            function setDropzoneStatus(state, title, subtitle) {
                dropzone.className = 'xtb-dropzone ' + state;
                let iconClass = 'ph-cloud-arrow-up';
                if (state === 'uploading') iconClass = 'ph-spinner-gap ph-spin';
                else if (state === 'success') iconClass = 'ph-check-circle';
                else if (state === 'error') iconClass = 'ph-warning-circle';

                dropzone.innerHTML = `
                    <i class="ph ${iconClass}"></i>
                    <span style="font-weight:600; font-size:0.85rem;">${title}</span>
                    <span style="color:var(--muted); font-size:0.72rem;">${subtitle}</span>
                    <input type="file" id="xtbFileInput" accept=".xlsx,.txt" style="display:none;">
                `;
                
                const newFileInput = document.getElementById('xtbFileInput');
                newFileInput.addEventListener('change', (e) => {
                    const file = e.target.files[0];
                    if (file) handleXtbFile(file);
                });
            }

            async function handleXtbFile(file) {
                const lowerName = file.name.toLowerCase();
                if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.txt')) {
                    showToast('Only .xlsx and .txt files are allowed for statements.', 'error');
                    return;
                }

                const upperName = file.name.toUpperCase();
                if (!upperName.includes('USD') && !upperName.includes('EUR') && !upperName.includes('PLN') && !upperName.includes('TR')) {
                    if (!confirm('Warning: The filename does not contain "USD", "EUR", "PLN", or "TR". Do you want to continue?')) {
                        return;
                    }
                }

                setDropzoneStatus('uploading', `Uploading ${file.name}...`, 'Reading file content & uploading to server...');

                if (statusEl) {
                    statusEl.textContent = `Uploading ${file.name}...`;
                    statusEl.style.color = 'var(--yellow)';
                }

                try {
                    const reader = new FileReader();
                    reader.onload = async function(event) {
                        const arrayBuffer = event.target.result;
                        
                        try {
                            const uploadRes = await fetch('/api/xtb_upload', {
                                method: 'POST',
                                headers: {
                                    'Content-Type': 'application/octet-stream',
                                    'X-File-Name': file.name
                                },
                                body: arrayBuffer
                            });
                            
                            const uploadData = await uploadRes.json();
                            if (!uploadData.success) {
                                throw new Error(uploadData.error || 'Blad importu pliku');
                            }
                            
                            setDropzoneStatus('uploading', 'Import zakonczony. Trwa synchronizacja XTB...', 'Przeliczam gotowke, podatki i ceny wejscia pozycji...');
                            
                            if (statusEl) {
                                statusEl.textContent = 'Import zakonczony. Trwa synchronizacja XTB...';
                                statusEl.style.color = 'var(--green)';
                            }
                            
                            await syncXTB();
                            
                            setDropzoneStatus('success', 'Synchronizacja zakonczona.', `${file.name} zostal przetworzony, scalony i portfel zostal przeliczony.`);
                            
                            if (statusEl) {
                                statusEl.textContent = `Zsynchronizowano XTB z plikiem ${file.name}.`;
                                statusEl.style.color = 'var(--green)';
                                setTimeout(() => { statusEl.textContent = ''; }, 5000);
                            }

                            setTimeout(() => {
                                dropzone.className = 'xtb-dropzone';
                                dropzone.innerHTML = defaultHtml;
                                const newFileInput = document.getElementById('xtbFileInput');
                                newFileInput.addEventListener('change', (e) => {
                                    const file = e.target.files[0];
                                    if (file) handleXtbFile(file);
                                });
                            }, 5000);

                        } catch (err) {
                            console.error(err);
                            setDropzoneStatus('error', 'Upload / Sync Error', err.message);
                            if (statusEl) {
                                statusEl.textContent = `Upload error: ${err.message}`;
                                statusEl.style.color = 'var(--red)';
                            }
                        }
                    };
                    reader.readAsArrayBuffer(file);
                } catch (err) {
                    console.error(err);
                    setDropzoneStatus('error', 'File Read Error', err.message);
                    if (statusEl) {
                        statusEl.textContent = `Error reading file: ${err.message}`;
                        statusEl.style.color = 'var(--red)';
                    }
                }
            }
        }

        async function bootstrapDashboardData() {
            if (!window.location.protocol.startsWith('http')) return null;
            try {
                const boot = await fetchJson('/api/bootstrap?snapshots=overview&t=' + Date.now(), {}, 10000);
                if (boot && boot.success) {
                    return boot;
                }
            } catch (e) {
                console.warn('Bootstrap API error, falling back to individual endpoints:', e.message);
            }
            return null;
        }

        function timeAgoPl(when) {
            if (when === null || when === undefined) return '--';
            const t = (typeof when === 'number') ? when : Date.parse(when);
            if (!Number.isFinite(t)) return '--';
            const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
            if (s < 90) return 'przed chwilą';
            const m = Math.floor(s / 60);
            if (m < 60) return m + ' min temu';
            const h = Math.floor(m / 60);
            if (h < 48) return h + ' godz. temu';
            const d = Math.floor(h / 24);
            return d + (d === 1 ? ' dzień temu' : ' dni temu');
        }

        function renderPricesPill() {
            const el = document.getElementById('freshPrices');
            if (!el) return;
            if (window._lastPriceFetchTime) {
                el.textContent = 'ceny: ' + timeAgoPl(window._lastPriceFetchTime);
            } else if (window._systemStatus && typeof window._systemStatus.prices_cache_age_s === 'number') {
                el.textContent = 'ceny: ' + timeAgoPl(Date.now() - window._systemStatus.prices_cache_age_s * 1000);
            }
        }

        async function refreshSystemStatus() {
            let data = null;
            try {
                const res = await fetch('/api/system_status');
                if (res.ok) data = await res.json();
            } catch (e) {
                return;
            }
            if (!data || !data.success) return;
            window._systemStatus = data;
            renderPricesPill();
            const set = (id, txt, color) => {
                const el = document.getElementById(id);
                if (!el) return;
                el.textContent = txt;
                if (color) el.style.color = color;
            };
            if (data.pl && data.pl.as_of) {
                set('freshPL', 'P/L: ' + timeAgoPl(data.pl.as_of),
                    data.pl.prices_complete === false ? 'var(--red)' : undefined);
            }
            if (data.xtb_sync_at) set('freshXTB', 'XTB sync: ' + timeAgoPl(data.xtb_sync_at));
            const close = data.latest_close || {};
            if (close.date) {
                const diffTxt = (typeof close.diff === 'number') ? Math.abs(close.diff).toFixed(0) + ' PLN' : '--';
                set('freshDrift', 'Δ broker-model: ' + diffTxt + ' (' + String(close.date).slice(0, 10) + ')',
                    close.drift_alert ? 'var(--red)' : 'var(--green)');
            }
            const line = document.getElementById('systemStatusLine');
            if (line) {
                const cron = data.cron || {};
                const cronColor = cron.kind === 'ok' ? 'var(--green)' : (cron.kind === 'warn' ? 'var(--yellow)' : 'var(--red)');
                line.textContent = 'status systemu: cron ' + (cron.at || '--') + ' ' + (cron.text || '')
                    + ' · backupów: ' + data.backups_count;
                line.style.color = cronColor;
            }
        }
        window.refreshSystemStatus = refreshSystemStatus;
        window.renderPricesPill = renderPricesPill;

        async function init() {
            document.getElementById('currentDate').textContent =
                new Date().toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
            document.getElementById('eval-date').value = todayStr();
            syncRentExpenseControls();

            (function () {
                const el = document.getElementById('eval-date');
                let sectionIdx = 0;
                let digitCount = 0;
                const maxDigits = [4, 2, 2];
                const segStart = [0, 5, 8];
                const segEnd = [4, 7, 10];

                function selectSegment(i) {
                    try { el.setSelectionRange(segStart[i], segEnd[i]); } catch (err) { }
                }

                el.addEventListener('focus', () => { sectionIdx = 0; digitCount = 0; });

                el.addEventListener('keydown', function (e) {
                    if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) {
                        sectionIdx = Math.min(2, sectionIdx + 1);
                        digitCount = 0;
                        selectSegment(sectionIdx);
                    } else if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) {
                        sectionIdx = Math.max(0, sectionIdx - 1);
                        digitCount = 0;
                        selectSegment(sectionIdx);
                    } else if (e.key === 'Backspace' || e.key === 'Delete') {
                        digitCount = 0;
                    } else if (e.key >= '0' && e.key <= '9') {
                        digitCount++;
                        if (digitCount >= maxDigits[sectionIdx]) {
                            digitCount = 0;
                            if (sectionIdx < 2) {
                                sectionIdx++;
                                setTimeout(() => selectSegment(sectionIdx), 0);
                            }
                        }
                    }
                });
            })();

            // 1. Unified bootstrap: 1 single request for app_state, holdings, xtb_last_sync, fx
            const bootData = await bootstrapDashboardData();
            let serverState = null;
            let xtbSyncDataFromBoot = null;

            if (bootData) {
                if (bootData.app_state && bootData.app_state.state) {
                    const asData = bootData.app_state;
                    window.snapshotsTotalCount = asData.snapshots_total;
                    // Domyslnie zawsze startuj od 7 ostatnich snapshotow
                    window.snapshotsHistoryMode = 'recent7';
                    if (Array.isArray(asData.state.snapshots)) {
                        _setAllRawSnapshots(sanitizeSnapshots(asData.state.snapshots), asData.snapshots_mode === 'full');
                    }
                    serverState = asData.state;
                }
                if (Array.isArray(bootData.holdings) && bootData.holdings.length > 0) {
                    holdingsDb = sanitizeHoldings(bootData.holdings);
                    SS('holdings', holdingsDb);
                }
                if (bootData.xtb_last_sync && bootData.xtb_last_sync.success) {
                    xtbSyncDataFromBoot = bootData.xtb_last_sync;
                    if (Array.isArray(bootData.xtb_last_sync.positions) && bootData.xtb_last_sync.positions.length) {
                        try { setBrokerPositions(bootData.xtb_last_sync.positions, bootData.xtb_last_sync.timestamp, bootData.xtb_last_sync.subaccounts); } catch (e) {}
                    }
                }
            } else {
                serverState = await loadPersistedAppState('full');
                if (serverState && Array.isArray(serverState.snapshots)) {
                    _setAllRawSnapshots(sanitizeSnapshots(serverState.snapshots), true);
                }
                if (window.location.protocol.startsWith('http')) {
                    const loadedFromApi = await loadPersistedHoldings();
                    if (!loadedFromApi && (!holdingsDb || holdingsDb.length === 0)) {
                        holdingsDb = getDefaultHoldings();
                    }
                } else {
                    await loadHoldingsFromFile();
                }
            }

            const migrationPatch = mergePersistedAppState(serverState);
            if (!window._allRawSnapshots || window._allRawSnapshots.length === 0) {
                _setAllRawSnapshots(sanitizeSnapshots(LS('snapshots', [])), false);
            }
            const migratedEarly = migrateStaleBrokerFreeCash(LS('inputs', DEFAULTS));
            const migrationPatchOut = { ...migrationPatch };
            if (migratedEarly.changed) migrationPatchOut.inputs = migratedEarly.inputs;
            if (Object.keys(migrationPatchOut).length > 0) {
                persistAppStatePatchQuietly(migrationPatchOut, 'Initial app state migration');
            }

            const savedLoanDb = sanitizeLoanDb(LS('loanDb_v2', null));
            loanDb = savedLoanDb.length ? savedLoanDb : JSON.parse(JSON.stringify(LOAN_DATA_DEF));

            if (!holdingsDb || holdingsDb.length === 0) {
                const savedHoldings = LS('holdings', null);
                const sanitizedSavedHoldings = sanitizeHoldings(savedHoldings);
                holdingsDb = sanitizedSavedHoldings.length ? sanitizedSavedHoldings : getDefaultHoldings();
            }

            livePrices = sanitizeLivePrices(LS('livePrices', {}));
            await seedLivePricesFromHoldingsFile();

            const s = migrateStaleBrokerFreeCash(sanitizeInputs(LS('inputs', DEFAULTS))).inputs;
            
            // Synchronize global calibration offsets with inputs loaded from server
            xtbCalibOffset = s.xtbCalibOffset;
            trCalibOffset = s.trCalibOffset;
            localStorage.setItem('xtb_calib_offset', xtbCalibOffset);
            localStorage.setItem('tr_calib_offset', trCalibOffset);
            if (Number(s.xtbBrokerEquityPLN) > 0) {
                xtbBrokerEquityPLN = Number(s.xtbBrokerEquityPLN);
                xtbBrokerEquitySource = s.xtbBrokerEquitySource || 'XTB App Equity';
                xtbBrokerEquityAt = s.xtbBrokerEquityAt || '';
                localStorage.setItem('xtb_broker_equity_pln', String(xtbBrokerEquityPLN));
                localStorage.setItem('xtb_broker_equity_source', xtbBrokerEquitySource);
                localStorage.setItem('xtb_broker_equity_at', xtbBrokerEquityAt);
            }

            const snaps = getCachedSnapshots();

            const bankVal = s.cash != null ? s.cash : ((snaps && snaps.length > 0) ? (snaps[snaps.length - 1].cash ?? DEFAULTS.cash) : DEFAULTS.cash);
            if (document.getElementById('in-cash')) document.getElementById('in-cash').value = bankVal;
            if (document.getElementById('in-cash-usd')) document.getElementById('in-cash-usd').value = s.cash_usd || 0;
            if (document.getElementById('in-cash-eur')) document.getElementById('in-cash-eur').value = s.cash_eur || 0;
            if (document.getElementById('in-free-usd')) document.getElementById('in-free-usd').value = s.free_usd != null ? s.free_usd : 0;
            if (document.getElementById('in-free-eur')) document.getElementById('in-free-eur').value = s.free_eur != null ? s.free_eur : 0;
            if (document.getElementById('in-free-pln')) document.getElementById('in-free-pln').value = s.free_pln != null ? s.free_pln : 0;
            if (document.getElementById('in-free-ike')) document.getElementById('in-free-ike').value = s.free_ike != null ? s.free_ike : 0;
            if (document.getElementById('in-free-tr')) document.getElementById('in-free-tr').value = s.free_tr != null ? s.free_tr : 0;
            if (document.getElementById('in-xtb-card')) document.getElementById('in-xtb-card').value = s.xtb_card != null ? s.xtb_card : 0;
            if (document.getElementById('in-usdpln')) document.getElementById('in-usdpln').value = s.usdpln || DEFAULTS.usdpln;
            if (document.getElementById('in-eurpln')) document.getElementById('in-eurpln').value = s.eurpln || DEFAULTS.eurpln;
            if (document.getElementById('in-investment')) document.getElementById('in-investment').value = s.investment != null && s.investment !== '' ? s.investment : '';
            valuationData = LS('valuationData', {});

            // Apply XTB last sync data if available from bootstrap or fetch
            if (xtbSyncDataFromBoot) {
                renderXtbSyncData(xtbSyncDataFromBoot, true);
                applyCashProfile();
            } else if (window.location.protocol.startsWith('http')) {
                try {
                    const xtbRes = await fetch('/api/xtb_last_sync');
                    if (xtbRes.ok) {
                        const xtbData = await xtbRes.json();
                        if (xtbData && xtbData.success) {
                            renderXtbSyncData(xtbData, true);
                            applyCashProfile();
                        }
                    }
                } catch (e) {
                    console.warn('Failed to load last XTB sync state:', e);
                }
            }

            const savedTab = localStorage.getItem('active_main_tab') || 'tab-main-overview';
            const isPortfolioBoot = savedTab === 'tab-main-portfolio';
            const isAnalyticsBoot = savedTab === 'tab-main-analytics';
            const isKeyBoot = savedTab === 'tab-main-key';
            const isFinanceBoot = savedTab === 'tab-main-finance';

            recalcFromHoldings({ forceRender: true, skipCalc: true, skipRender: !isPortfolioBoot });
            if (isPortfolioBoot) {
                renderHoldingsEditor();
            } else {
                window._portfolioNeedsRender = true;
            }
            updateLoan({ light: !isFinanceBoot });
            if (!isFinanceBoot) window._financeNeedsRender = true;

            const resetIcon = document.getElementById('xtb-reset-icon');
            if (resetIcon) {
                resetIcon.style.display = (Number.isFinite(xtbBrokerEquityPLN) && xtbBrokerEquityPLN > 0) || xtbCalibOffset !== 0 ? 'inline' : 'none';
            }
            
            const savedBase = localStorage.getItem('hero_loan_sim_base');
            const heroSimBaseSelect = document.getElementById('hero-loan-sim-base');
            if (heroSimBaseSelect && savedBase) {
                heroSimBaseSelect.value = savedBase;
            }

            loadScholarship();
            loadBudget();

            calcImmediate({ heavy: false });
            drawSparkline();
            if (isAnalyticsBoot) {
                renderSnapshots();
                if (typeof loadReconSnapshots === 'function') loadReconSnapshots().catch(() => {});
                if (typeof ApexCharts !== 'undefined') {
                    if (!netWorthChart) initCharts();
                    updateCharts();
                }
            } else {
                if (isKeyBoot) {
                    renderSnapshots();
                    if (typeof loadReconSnapshots === 'function') loadReconSnapshots().catch(() => {});
                    if (window.location.protocol.startsWith('http') && typeof loadLocalBackupsList === 'function') loadLocalBackupsList();
                }
                window._analyticsNeedsRefresh = true;
            }
            if (isFinanceBoot) {
                renderBudget();
                if (window.location.protocol.startsWith('http')) loadLocalBackupsList();
            }
            initXtbDropzone();

            const runWhenIdle = (fn) => {
                if (typeof requestIdleCallback === 'function') requestIdleCallback(() => fn(), { timeout: 4000 });
                else setTimeout(fn, 1500);
            };

            // Pre-warm only the currently active tab in idle time after first paint
            runWhenIdle(() => {
                const currentTab = localStorage.getItem('active_main_tab') || 'tab-main-overview';
                if (typeof ensureTabLoaded === 'function') ensureTabLoaded(currentTab);
            });

            _bgTimers.push(setInterval(() => updateLoan({ light: true }), 300000));
            _bgTimers.push(setInterval(autoSync, 60000));
            _bgTimers.push(setInterval(() => {
                if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
                fetchLivePrices(false).catch(e => console.warn('Periodic price refresh failed:', e));
            }, 60000));

            // Force XTB FX + live stock prices on every dashboard/page start (no snapshot rewrite).
            if (window.location.protocol.startsWith('http')) {
                fetchLivePrices('startup').catch(e => console.warn('Startup price refresh failed:', e));
            }

            // Auto-refresh prices when network / gateway comes online or tab becomes visible again
            // 2026-11-28: false (nie true) - zdarzenie online po wybudzeniu S3 nie moze nadpisywac
            // app_state.json modelem przed synchronizacja Syncthinga z VPS (przyczyna konfliktow).
            window.addEventListener('online', () => {
                fetchLivePrices(false).catch(e => console.warn('Online price refresh failed:', e));
            });
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible') {
                    const elapsed = (Date.now() - (window._lastPriceFetchTime || 0)) / 1000;
                    if (elapsed > 60) {
                        fetchLivePrices(false).catch(e => console.warn('Visibility price refresh failed:', e));
                    }
                }
            });

            window.addEventListener('pagehide', () => _bgTimers.forEach(clearInterval));

            // ===== STALE SNAPSHOT REMINDER =====
            setTimeout(() => {
                const snaps = getCachedSnapshots();
                if (snaps.length > 0) {
                    const lastDate = new Date(snaps[snaps.length - 1].date);
                    const daysSince = (Date.now() - lastDate.getTime()) / (1000 * 60 * 60 * 24);
                    if (daysSince > 7) {
                        const el = document.getElementById('snapStatus');
                        if (el) {
                            el.innerHTML = `<span style="color:var(--yellow);">⚠ Ostatni snapshot: ${Math.floor(daysSince)} dni temu. Rozważ zapisanie aktualnej wartości.</span>`;
                            setTimeout(() => { if (el.querySelector('span')) el.textContent = ''; }, 15000);
                        }
                    }
                }
            }, 8000);

            // ===== QUICK NAV ACTIVE LINK HIGHLIGHTING (rAF-throttled) =====
            let _navScrollRaf = null;
            const navSections = [
                'summaryHero',
                'assetEarningsTile',
                'growthTopCard',
                'allocatorCard',
                'holdingsCard',
                'portfolioDetailsCard',
                'graphsCard',
                'performanceCard',
                'plEngineCard',
                'snapHistoryCard',
                'loanCard',
                'budgetCard',
                'scholarshipCard',
                'independentLifeCard',
                'incomeAnalyticsCard',
                'capmModelCard',
                'inputDataCard',
                'xtbTaxesCard'
            ];
            window.addEventListener('scroll', () => {
                if (_navScrollRaf) return;
                _navScrollRaf = requestAnimationFrame(() => {
                    _navScrollRaf = null;
                    let current = '';
                    const y = window.pageYOffset || document.documentElement.scrollTop || 0;
                    for (let i = 0; i < navSections.length; i++) {
                        const section = document.getElementById(navSections[i]);
                        if (section && section.offsetParent !== null && y >= section.offsetTop - 120) {
                            current = navSections[i];
                        }
                    }
                    document.querySelectorAll('.quick-nav a').forEach(a => {
                        const active = a.getAttribute('href') === `#${current}`;
                        a.classList.toggle('active', active);
                    });
                });
            }, { passive: true });
        }



        function applyBudgetVariant(val, customInputId, setter) {
            const customEl = document.getElementById(customInputId);
            if (val === 'custom') {
                if (customEl) {
                    customEl.style.display = '';
                    setter(parseFloat(customEl.value) || 0);
                }
            } else {
                if (customEl) customEl.style.display = 'none';
                setter(parseFloat(val) || 0);
            }
            calc();
        }

        function applyBudgetCustom(val, setter) {
            setter(parseFloat(val) || 0);
            calc();
        }

        function setMieszkanieVariant(val) {
            applyBudgetVariant(val, 'mieszkanieCustomInput', v => { currentMieszkanie = v; });
        }

        function setMieszkanieCustom(val) {
            applyBudgetCustom(val, v => { currentMieszkanie = v; });
        }

        function setInternetVariant(val) {
            applyBudgetVariant(val, 'internetCustomInput', v => { currentInternet = v; });
        }

        function setInternetCustom(val) {
            applyBudgetCustom(val, v => { currentInternet = v; });
        }

        function setPradVariant(val) {
            applyBudgetVariant(val, 'pradCustomInput', v => { currentPrad = v; });
        }

        function setPradCustom(val) {
            applyBudgetCustom(val, v => { currentPrad = v; });
        }

        function setDietaVariant(val) {
            applyBudgetVariant(val, 'dietaCustomInput', v => { currentDieta = v; });
        }

        function setDietaCustom(val) {
            applyBudgetCustom(val, v => { currentDieta = v; });
        }

        function renderStandaloneLife(passiveDaily, equityDaily) {
            const mieszkanie = currentMieszkanie;
            const prad = currentPrad;
            const internet = currentInternet;
            const totalMonthlyCost = mieszkanie + prad + internet + currentDieta;
            
            const elTotal = document.getElementById('standaloneTotalCost');
            if (elTotal) elTotal.textContent = fmt(totalMonthlyCost) + ' PLN';
            const heroWithdrawalInput = document.getElementById('hero-loan-sim-custom-w');
            if (heroWithdrawalInput) {
                heroWithdrawalInput.value = totalMonthlyCost.toFixed(2);
                heroWithdrawalInput.title = 'Miesięczna wypłata z portfela (Standard / Realistyczny / MC)';
            }
            const survivalExpInput = document.getElementById('sim-survival-expenses');
            if (survivalExpInput && !window.simSurvivalExpensesTouched) {
                survivalExpInput.value = totalMonthlyCost.toFixed(2);
            }
            
            const elMieszkanieLabel = document.getElementById('mieszkanieLabel');
            if (elMieszkanieLabel) elMieszkanieLabel.textContent = Math.round(mieszkanie);

            const elPradLabel = document.getElementById('pradLabel');
            if (elPradLabel) elPradLabel.textContent = Math.round(prad);

            const elInternetLabel = document.getElementById('internetLabel');
            if (elInternetLabel) elInternetLabel.textContent = Math.round(internet);

            const elDietaLabel = document.getElementById('dietaLabel');
            if (elDietaLabel) elDietaLabel.textContent = Math.round(currentDieta);

            const elBreakdownMieszkanie = document.getElementById('breakdownMieszkanie');
            if (elBreakdownMieszkanie) elBreakdownMieszkanie.textContent = fmt(mieszkanie) + ' PLN';

            const elBreakdownDieta = document.getElementById('breakdownDieta');
            if (elBreakdownDieta) elBreakdownDieta.textContent = fmt(currentDieta) + ' PLN';

            if (typeof window.updateBiedronkaShoppingList === 'function') {
                window.updateBiedronkaShoppingList(currentDieta);
            }
            if (typeof window.renderBiedronkaBasketTable === 'function') {
                window.renderBiedronkaBasketTable(currentDieta);
            }

            const elBreakdownPrad = document.getElementById('breakdownPrad');
            if (elBreakdownPrad) elBreakdownPrad.textContent = fmt(prad) + ' PLN';

            const elBreakdownInternet = document.getElementById('breakdownInternet');
            if (elBreakdownInternet) elBreakdownInternet.textContent = fmt(internet) + ' PLN';

            const activeIncome = parseFloat(document.getElementById('in-standalone-active')?.value) || 0;
            const activePct = ((activeIncome / totalMonthlyCost) * 100).toFixed(1);
            const elActivePct = document.getElementById('standaloneActivePct');
            if (elActivePct) {
                elActivePct.textContent = activePct + '%';
                elActivePct.style.color = activeIncome >= totalMonthlyCost ? 'var(--blue)' : 'var(--yellow)';
            }

            const monthlyPassive = (passiveDaily + equityDaily) * 30.41;
            const passivePct = ((monthlyPassive / totalMonthlyCost) * 100).toFixed(1);
            
            const elCoveragePct = document.getElementById('standaloneCoveragePct');
            if (elCoveragePct) {
                elCoveragePct.textContent = passivePct + '%';
                elCoveragePct.style.color = monthlyPassive >= totalMonthlyCost ? 'var(--green)' : 'var(--yellow)';
            }
            
            const elCoverageSub = document.getElementById('standaloneCoverageSub');
            if (elCoverageSub) elCoverageSub.textContent = fmt(monthlyPassive) + ' PLN / mies.';

            // Total surplus = (Active + Passive) - Costs
            const totalMonthlyIncome = activeIncome + monthlyPassive;
            const currentSurplusMonthly = totalMonthlyIncome - totalMonthlyCost;
            const dailySurplus = currentSurplusMonthly / 30.41;

            const elAvgSurplus = document.getElementById('standaloneAvgSurplus');
            if (elAvgSurplus) {
                elAvgSurplus.innerHTML = `${currentSurplusMonthly >= 0 ? '+' : ''}${fmt(dailySurplus)} PLN <span style="font-size:0.7rem; opacity:0.7;">/ d</span>`;
                elAvgSurplus.style.color = currentSurplusMonthly >= 0 ? 'var(--purple)' : 'var(--red)';
            }

            // Global Progress Bar (Total Coverage)
            const totalCoveragePct = Math.min(100, ((totalMonthlyIncome / totalMonthlyCost) * 100)).toFixed(1);
            const elProgressPct = document.getElementById('standaloneProgressPct');
            if (elProgressPct) elProgressPct.textContent = totalCoveragePct + '%';
            
            const elProgressBar = document.getElementById('standaloneProgressBar');
            if (elProgressBar) elProgressBar.style.width = totalCoveragePct + '%';

            // Projections - sredni miesięczny dochód aktywny (renta + stypendium)
            // liczony z harmonogramu budżetu, nie na sztywno.
            const periods = [
                { label: 'Maj – Wrzesień 2026', from: '2026-05', to: '2026-09' },
                { label: 'Październik – Listopad 2026', from: '2026-10', to: '2026-11' },
                { label: 'Grudzień 2026 – Czerwiec 2027', from: '2026-12', to: '2027-06' },
                { label: 'Lipiec – Wrzesień 2027', from: '2027-07', to: '2027-09' },
                { label: 'Październik 2027 – Czerwiec 2028', from: '2027-10', to: '2028-06' },
                { label: 'Lipiec – Wrzesień 2028', from: '2028-07', to: '2028-09' },
                { label: 'Październik 2028 – Luty 2030', from: '2028-10', to: '2030-02' }
            ];

            const avgActiveIncome = (fromKey, toKey) => {
                let sum = 0, n = 0;
                let y = parseInt(fromKey.slice(0, 4), 10);
                let m = parseInt(fromKey.slice(5, 7), 10);
                while (true) {
                    const key = `${y}-${String(m).padStart(2, '0')}`;
                    if (key > toKey) break;
                    const inc = getActiveIncomeForMonthKey(key);
                    sum += inc.renta + inc.stypendium;
                    n++;
                    m++;
                    if (m > 12) { m = 1; y++; }
                }
                return n ? sum / n : 0;
            };

            const tbody = document.getElementById('standaloneProjectionBody');
            if (tbody) {
                tbody.innerHTML = '';
                periods.forEach(p => {
                    const income = avgActiveIncome(p.from, p.to);
                    const surplus = income - totalMonthlyCost;
                    const row = document.createElement('tr');
                    row.style.borderBottom = '1px solid var(--border)';
                    row.innerHTML = `
                        <td style="padding:8px;">${p.label}</td>
                        <td style="padding:8px; text-align:right;">${fmt(income)}</td>
                        <td style="padding:8px; text-align:right; color:var(--muted);">${totalMonthlyCost}</td>
                        <td style="padding:8px; text-align:right; font-weight:bold; color:${surplus >= 0 ? 'var(--green)' : 'var(--red)'}">${surplus >= 0 ? '+' : ''}${fmt(surplus)}</td>
                    `;
                    tbody.appendChild(row);
                });
            }

            renderStandaloneRoadmap(totalMonthlyCost);
        }

        function renderStandaloneRoadmap(monthlyCost) {
            const tbody = document.getElementById('standaloneRoadmapBody');
            if (!tbody) return;
            
            tbody.innerHTML = '';
            
            let nw = parseFloat(document.getElementById('totalWealth').textContent.replace(/[^0-9.]/g, '')) || 0;
            const hr = (parseFloat(document.getElementById('auditHurdleRate').value) || 11.50) / 100;
            const loanRate = getLoanRate();
            
            // Estimate split based on current data
            const loanVal = parseFloat(document.getElementById('in-loan').value) || 0;
            const equityVal = nw - loanVal;
            
            let currentNW = nw;
            let currentLoan = loanVal;
            let currentEquity = equityVal;

            const start = new Date(2026, 4, 1); // Maj 2026
            const end = new Date(2030, 11, 1); // Grudzień 2030
            
            const careerStartStr = document.getElementById('careerStartMonth')?.value || '2027-07';
            const careerIncome = parseFloat(document.getElementById('careerActiveIncome')?.value) || 2000;

            let curr = new Date(start);
            while (curr <= end) {
                const y = curr.getFullYear();
                const m = curr.getMonth();
                const key = `${y}-${String(m + 1).padStart(2, '0')}`;
                
                let active = 1100;
                if (key >= careerStartStr) {
                    active = careerIncome;
                } else {
                    // 2026-11-12: renta + stypendium per month from budget schedule (was hardcoded, renta 0 after 09.2026).
                    const incM = getActiveIncomeForMonthKey(key);
                    active = incM.renta + incM.stypendium;
                }

                const passiveLoan = (currentLoan * loanRate) / 12;
                const passiveEquity = (currentEquity * hr) / 12;
                const totalPassive = passiveLoan + passiveEquity;
                const totalCashflow = active + totalPassive;
                const monthlySurplus = totalCashflow - monthlyCost;
                
                const row = document.createElement('tr');
                row.style.borderBottom = '1px solid var(--border)';
                row.innerHTML = `
                    <td style="padding:6px; color:var(--muted);">${key}</td>
                    <td style="padding:6px; text-align:right;">${fmt(active)}</td>
                    <td style="padding:6px; text-align:right; color:var(--green);">${fmt(totalPassive)}</td>
                    <td style="padding:6px; text-align:right; font-weight:bold;">${fmt(totalCashflow)}</td>
                    <td style="padding:6px; text-align:right; color:var(--cyan);">${fmt(currentNW)}</td>
                `;
                tbody.appendChild(row);
                
                // Reinvest surplus into NW (simplified 50/50 reinvestment or all to equity)
                currentNW += monthlySurplus;
                currentEquity += monthlySurplus; // Assuming surplus goes to stocks
                
                curr.setMonth(curr.getMonth() + 1);
            }

            // Update career 2030 wealth summary badge
            const el2030Wealth = document.getElementById('career2030Wealth');
            if (el2030Wealth) {
                el2030Wealth.textContent = fmt(currentNW) + ' PLN';
            }
            
            // Build dynamic text for lektor milestones
            const elMilestoneDesc = document.getElementById('careerMilestoneDesc');
            if (elMilestoneDesc) {
                const yearStart = careerStartStr.split('-')[0];
                const monthNames = ["Styczniu", "Lutym", "Marcu", "Kwietniu", "Maju", "Czerwcu", "Lipcu", "Sierpniu", "Wrześniu", "Październiku", "Listopadzie", "Grudniu"];
                const monthIdx = parseInt(careerStartStr.split('-')[1]) - 1;
                const monthName = monthNames[monthIdx] || careerStartStr.split('-')[1];
                elMilestoneDesc.innerHTML = `Rozpoczęcie pracy w <strong>${monthName} ${yearStart} r.</strong> z docelowymi zarobkami aktywnymi <strong>${fmt(careerIncome)} PLN/miesięcznie</strong> pozwoli Ci zgromadzić szacunkowo <strong>${fmt(currentNW)} PLN</strong> do końca 2030 roku, realizując założenia planu FI.`;
            }
        }

        init();

        // Bind interactive upgrade helpers globally to window for HTML click/change bindings
        window.updateAllocatorTarget = function(val) {
            const safeEl = document.getElementById('safeTargetVal');
            if (safeEl) safeEl.textContent = val + '%';
            
            const targetSafeEl = document.getElementById('allocTargetSafe');
            if (targetSafeEl) targetSafeEl.textContent = val + '%';
            
            const aggr = 100 - parseFloat(val);
            const targetAggrEl = document.getElementById('allocTargetAggr');
            if (targetAggrEl) targetAggrEl.textContent = aggr + '%';
            
            if (typeof window.renderRebalanceTickets === 'function') {
                window.renderRebalanceTickets();
            }
        };

        window.renderRebalanceTickets = function() {
            const ticketEl = document.getElementById('allocRebalanceTickets');
            if (!ticketEl) return;
            
            const wealthEl = document.getElementById('totalWealth');
            if (!wealthEl) return;
            const total = parseFloat(wealthEl.textContent.replace(/[^0-9.]/g, '')) || 0;
            if (total <= 0) return;
            
            const targetSafePct = parseFloat(document.getElementById('allocSafeSlider')?.value) || 60;
            const targetAggrPct = 100 - targetSafePct;
            
            const targetSafeVal = total * (targetSafePct / 100);
            const targetAggrVal = total * (targetAggrPct / 100);
            
            // Gather safe assets from current input values
            const d = getInputs();
            const loanVal = d.loan;
            const cashVal = d.cash;
            const cashEurPLN = (d.cash_eur || 0) * d.eurpln;
            const freeUsdPln = (d.free_usd || 0) * d.usdpln;
            const freeEurPln = (d.free_eur || 0) * d.eurpln;
            const freePln = d.free_pln || 0;
            const freeIke = d.free_ike || 0;
            const loanRatePct = getLoanRatePct();
            
            const safeSum = loanVal + cashVal + cashEurPLN + freeUsdPln + freeEurPln + freePln + freeIke;
            const aggrSum = total - safeSum;
            
            const safeDiff = targetSafeVal - safeSum;
            
            let html = '';
            if (Math.abs(safeDiff) < 100) {
                html = `
                <div style="text-align:center; padding:15px; color:var(--green); font-weight:600;">
                    <i class="ph ph-check-circle" style="font-size:1.5rem; display:block; margin-bottom:5px;"></i>
                    Portfolio is Perfectly Balanced! (Deviation &lt; 100 PLN)
                </div>`;
            } else if (safeDiff > 0) {
                html = `
                <div class="alloc-order-item" style="border-left: 4px solid var(--green); display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.01); border-radius:8px; padding:10px; margin-bottom:8px; border-top:1px solid rgba(255,255,255,0.02); border-right:1px solid rgba(255,255,255,0.02); border-bottom:1px solid rgba(255,255,255,0.02);">
                    <div>
                        <div style="font-weight:700; color:var(--green); font-size:0.8rem;">DODAJ DO BEZPIECZNYCH (Person A/Person B Loan)</div>
                        <div style="font-size:0.65rem; color:var(--muted); margin-top:2px;">Przelej kapitał na bezpieczny procent ${loanRatePct.toFixed(2)}%</div>
                    </div>
                    <div style="text-align:right;">
                        <div style="font-weight:800; font-size:1rem; color:#fff;">+${fmt(safeDiff)} PLN</div>
                        <div style="font-size:0.6rem; color:var(--green); margin-top:1px;">+${fmt((safeDiff * loanRatePct / 100)/365)} PLN/dzień</div>
                    </div>
                </div>
                <div class="alloc-order-item" style="border-left: 4px solid var(--red); display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.01); border-radius:8px; padding:10px; border-top:1px solid rgba(255,255,255,0.02); border-right:1px solid rgba(255,255,255,0.02); border-bottom:1px solid rgba(255,255,255,0.02);">
                    <div>
                        <div style="font-weight:700; color:var(--red); font-size:0.8rem;">REDUKCJA Z GIEŁDY / AKTYWÓW WZROSTOWYCH</div>
                        <div style="font-size:0.65rem; color:var(--muted); margin-top:2px;">Wypłata wolnej gotówki lub częściowa sprzedaż</div>
                    </div>
                    <div style="text-align:right;">
                        <div style="font-weight:800; font-size:1rem; color:#fff;">-${fmt(safeDiff)} PLN</div>
                    </div>
                </div>`;
            } else {
                const aggrDiff = Math.abs(safeDiff);
                const usdVal = aggrDiff / d.usdpln * (1 - XTB_FX_SPREAD);
                const eurVal = aggrDiff / d.eurpln * (1 - XTB_FX_SPREAD);
                
                html = `
                <div class="alloc-order-item" style="border-left: 4px solid var(--primary); display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.01); border-radius:8px; padding:10px; margin-bottom:8px; border-top:1px solid rgba(255,255,255,0.02); border-right:1px solid rgba(255,255,255,0.02); border-bottom:1px solid rgba(255,255,255,0.02);">
                    <div>
                        <div style="font-weight:700; color:var(--primary); font-size:0.8rem;">DOKUP AKTYWA GIEŁDOWE (Watchlist)</div>
                        <div style="font-size:0.65rem; color:var(--muted); margin-top:2px;">Zasil XTB i dokup spółki z Monopoly Watchlist</div>
                    </div>
                    <div style="text-align:right;">
                        <div style="font-weight:800; font-size:1rem; color:#fff;">+${fmt(aggrDiff)} PLN</div>
                        <div style="font-size:0.65rem; color:var(--muted); margin-top:2px;">~ $${fmt(usdVal)} USD | €${fmt(eurVal)} EUR</div>
                    </div>
                </div>
                <div class="alloc-order-item" style="border-left: 4px solid var(--red); display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.01); border-radius:8px; padding:10px; border-top:1px solid rgba(255,255,255,0.02); border-right:1px solid rgba(255,255,255,0.02); border-bottom:1px solid rgba(255,255,255,0.02);">
                    <div>
                        <div style="font-weight:700; color:var(--red); font-size:0.8rem;">REDUKCJA Z BOND</div>
                        <div style="font-size:0.65rem; color:var(--muted); margin-top:2px;">Zmniejszenie salda Bond</div>
                    </div>
                    <div style="text-align:right;">
                        <div style="font-weight:800; font-size:1rem; color:#fff;">-${fmt(aggrDiff)} PLN</div>
                    </div>
                </div>`;
            }
            ticketEl.innerHTML = html;
            
            // Populate Allocation visual comparator
            const tableEl = document.getElementById('allocTable');
            if (tableEl) {
                const safePct = (safeSum / total * 100).toFixed(2);
                const aggrPct = (aggrSum / total * 100).toFixed(2);
                tableEl.innerHTML = `
                <tr style="border-bottom:1px solid var(--border);">
                    <td style="padding:10px 8px;"><span style="display:inline-block;width:10px;height:10px;background:var(--green);margin-right:8px;border-radius:2px;"></span>Safe Assets (Loan & Cash Floor)</td>
                    <td style="text-align:right; padding:10px 8px;">${fmt(safeSum)} PLN</td>
                    <td style="text-align:right; padding:10px 8px; font-weight:700; color:var(--green);">${safePct}%</td>
                    <td style="text-align:right; padding:10px 8px; font-weight:700; color:var(--green);">${targetSafePct}%</td>
                </tr>
                <tr style="border-bottom:1px solid var(--border);">
                    <td style="padding:10px 8px;"><span style="display:inline-block;width:10px;height:10px;background:var(--red);margin-right:8px;border-radius:2px;"></span>Growth Assets (Monopoly Equities)</td>
                    <td style="text-align:right; padding:10px 8px;">${fmt(aggrSum)} PLN</td>
                    <td style="text-align:right; padding:10px 8px; font-weight:700; color:var(--red);">${aggrPct}%</td>
                    <td style="text-align:right; padding:10px 8px; font-weight:700; color:var(--red);">${targetAggrPct}%</td>
                </tr>
                <tr style="font-weight:bold; border-top:2px solid var(--primary); background:rgba(255,255,255,0.01);">
                    <td style="padding:12px 8px;">SUMA PORTFELA</td>
                    <td style="text-align:right; padding:12px 8px;">${fmt(total)} PLN</td>
                    <td style="text-align:right; padding:12px 8px;">100.00%</td>
                    <td style="text-align:right; padding:12px 8px;">100.00%</td>
                </tr>
                `;
            }
        };

        window.switchSimulatorTab = function(tabId, btn) {
            document.querySelectorAll('#independentLifeCard .tab-content').forEach(tab => {
                tab.classList.remove('active');
            });
            document.querySelectorAll('#independentLifeCard .tab-btn').forEach(b => {
                b.classList.remove('active');
            });
            
            const activeTab = document.getElementById(tabId);
            if (activeTab) activeTab.classList.add('active');
            if (btn) btn.classList.add('active');
            if (tabId === 'tab-income-sim' && window.IncomeSim && typeof window.IncomeSim.init === 'function') {
                window.IncomeSim.init();
            }
            setTimeout(() => window.dispatchEvent(new Event('resize')), 50);
        };


        // ===== HISTORY BACKUP LOADING & IMPORTING =====
        window.loadLocalBackupsList = async function() {
            const selectEl = document.getElementById('localBackupSelect');
            const containerEl = document.getElementById('localBackupSelectorContainer');
            if (!selectEl || !containerEl) return;
            
            try {
                const res = await fetch('/api/backups?t=' + Date.now());
                if (!res.ok) return;
                const data = await res.json();
                if (data.success && Array.isArray(data.backups) && data.backups.length > 0) {
                    selectEl.innerHTML = '<option value="">-- Wybierz lokalny backup --</option>';
                    data.backups.forEach(filename => {
                        const opt = document.createElement('option');
                        opt.value = filename;
                        let label = filename.replace('net_worth_backup_', '').replace('.json', '');
                        opt.textContent = label;
                        selectEl.appendChild(opt);
                    });
                    containerEl.style.display = 'inline-flex';
                } else {
                    containerEl.style.display = 'none';
                }
            } catch (err) {
                console.warn('Failed to list backups:', err);
                containerEl.style.display = 'none';
            }
        };

        window.restoreLocalBackup = async function() {
            const filename = document.getElementById('localBackupSelect').value;
            if (!filename) {
                showToast('Proszę wybrać plik backupu z listy!', 'warning');
                return;
            }

            if (!confirm(`Czy na pewno chcesz przywrócić historię z wybranego backupu (${filename})?\nObecne dane snapshotów zostaną zastąpione!`)) {
                return;
            }

            const statusEl = document.getElementById('snapStatus');
            try {
                statusEl.textContent = 'Przywracanie backupu...';
                statusEl.style.color = 'var(--yellow)';
                
                const res = await fetch('/api/restore_backup', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ filename })
                });
                
                const data = await res.json();
                if (res.ok && data.success) {
                    window.snapshotsTotalCount = (data.snapshots || []).length;
                    const fullSnaps = sanitizeSnapshots(data.snapshots || []);
                    window._allRawSnapshots = fullSnaps;
                    SS('snapshots', fullSnaps);

                    if (data.inputs) {
                        const cleanInputs = sanitizeInputs(data.inputs);
                        SS('inputs', cleanInputs);
                        const prof = data.cashProfile || (typeof cashProfileFromInputs === 'function' ? cashProfileFromInputs(cleanInputs) : null);
                        if (prof) SS('cashProfile', prof);
                        
                        if (document.getElementById('in-cash')) document.getElementById('in-cash').value = cleanInputs.cash;
                        if (document.getElementById('in-cash-usd')) document.getElementById('in-cash-usd').value = cleanInputs.cash_usd || 0;
                        if (document.getElementById('in-cash-eur')) document.getElementById('in-cash-eur').value = cleanInputs.cash_eur || 0;
                        if (document.getElementById('in-free-usd')) document.getElementById('in-free-usd').value = cleanInputs.free_usd || 0;
                        if (document.getElementById('in-free-eur')) document.getElementById('in-free-eur').value = cleanInputs.free_eur || 0;
                        if (document.getElementById('in-free-pln')) document.getElementById('in-free-pln').value = cleanInputs.free_pln || 0;
                        if (document.getElementById('in-free-ike')) document.getElementById('in-free-ike').value = cleanInputs.free_ike || 0;
                        if (document.getElementById('in-free-tr')) document.getElementById('in-free-tr').value = cleanInputs.free_tr || 0;
                        if (document.getElementById('in-xtb-card')) document.getElementById('in-xtb-card').value = cleanInputs.xtb_card || 0;
                        if (document.getElementById('in-usdpln')) document.getElementById('in-usdpln').value = cleanInputs.usdpln;
                        if (document.getElementById('in-eurpln')) document.getElementById('in-eurpln').value = cleanInputs.eurpln;
                        if (document.getElementById('in-investment')) document.getElementById('in-investment').value = cleanInputs.investment || '';
                        
                        if (typeof applyCashProfile === 'function') applyCashProfile();
                        if (typeof recalcFromHoldings === 'function') recalcFromHoldings({ forceRender: true });
                        if (typeof calc === 'function') calc();
                    }

                    renderSnapshots();
                    if (netWorthChart) {
                        updateCharts();
                    }
                    
                    statusEl.textContent = `Przywrócono ${data.count} snapshotów!`;
                    statusEl.style.color = 'var(--green)';
                } else {
                    throw new Error(data.error || 'Restore failed');
                }
            } catch (err) {
                console.error(err);
                statusEl.textContent = 'Błąd przywracania: ' + err.message;
                statusEl.style.color = 'var(--red)';
            }
            setTimeout(() => { statusEl.textContent = ''; }, 5000);
        };

        window.importSnapshotsFromFile = async function(input) {
            const file = input.files[0];
            if (!file) return;

            if (!confirm('Czy na pewno chcesz zaimportować historię z tego pliku JSON?\nObecne dane snapshotów zostaną zastąpione!')) {
                input.value = '';
                return;
            }

            const statusEl = document.getElementById('snapStatus');
            const reader = new FileReader();
            reader.onload = async function (e) {
                try {
                    let text = e.target.result;
                    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
                    const data = JSON.parse(text);
                    
                    const source = (data.data && typeof data.data === 'object') ? data.data : data;
                    const snaps = sanitizeSnapshots(source.snapshots || data.snapshots);
                    if (snaps.length === 0) {
                        throw new Error('Brak poprawnych snapshotów w pliku!');
                    }

                    SS('snapshots', snaps);
                    window._allRawSnapshots = snaps;
                    window.snapshotsTotalCount = snaps.length;
                    
                    const patch = { snapshots: snaps };
                    if (source.inputs || data.inputs) {
                        const cleanInputs = sanitizeInputs(source.inputs || data.inputs);
                        SS('inputs', cleanInputs);
                        patch.inputs = cleanInputs;
                        const prof = source.cashProfile || data.cashProfile || (typeof cashProfileFromInputs === 'function' ? cashProfileFromInputs(cleanInputs) : null);
                        if (prof) {
                            SS('cashProfile', prof);
                            patch.cashProfile = prof;
                        }
                        
                        if (document.getElementById('in-cash')) document.getElementById('in-cash').value = cleanInputs.cash;
                        if (document.getElementById('in-cash-usd')) document.getElementById('in-cash-usd').value = cleanInputs.cash_usd || 0;
                        if (document.getElementById('in-cash-eur')) document.getElementById('in-cash-eur').value = cleanInputs.cash_eur || 0;
                        if (document.getElementById('in-free-usd')) document.getElementById('in-free-usd').value = cleanInputs.free_usd || 0;
                        if (document.getElementById('in-free-eur')) document.getElementById('in-free-eur').value = cleanInputs.free_eur || 0;
                        if (document.getElementById('in-free-pln')) document.getElementById('in-free-pln').value = cleanInputs.free_pln || 0;
                        if (document.getElementById('in-free-ike')) document.getElementById('in-free-ike').value = cleanInputs.free_ike || 0;
                        if (document.getElementById('in-free-tr')) document.getElementById('in-free-tr').value = cleanInputs.free_tr || 0;
                        if (document.getElementById('in-xtb-card')) document.getElementById('in-xtb-card').value = cleanInputs.xtb_card || 0;
                        if (document.getElementById('in-usdpln')) document.getElementById('in-usdpln').value = cleanInputs.usdpln;
                        if (document.getElementById('in-eurpln')) document.getElementById('in-eurpln').value = cleanInputs.eurpln;
                        if (document.getElementById('in-investment')) document.getElementById('in-investment').value = cleanInputs.investment || '';
                        
                        if (typeof applyCashProfile === 'function') applyCashProfile();
                        if (typeof recalcFromHoldings === 'function') recalcFromHoldings({ forceRender: true });
                        if (typeof calc === 'function') calc();
                    }

                    if (window.location.protocol.startsWith('http')) {
                        statusEl.textContent = 'Zapisywanie na serwerze...';
                        statusEl.style.color = 'var(--yellow)';
                        await persistAppStatePatch(patch, { snapshotsMode: 'full' });
                    }

                    renderSnapshots();
                    if (netWorthChart) {
                        updateCharts();
                    }

                    statusEl.textContent = `Zaimportowano ${snaps.length} snapshotów z pliku!`;
                    statusEl.style.color = 'var(--green)';
                } catch (err) {
                    console.error(err);
                    statusEl.textContent = 'Błąd importu: ' + err.message;
                    statusEl.style.color = 'var(--red)';
                }
                input.value = '';
                setTimeout(() => { statusEl.textContent = ''; }, 5000);
            };
            reader.readAsText(file);
        };

        window.exportBudgetToFile = function() {
            const budgetDataVal = sanitizeBudgetData(LS('budgetData_v2', {}));
            const budgetDefaultsVal = sanitizeBudgetDefaults(LS('budgetDefaults', {}));
            
            const dataToSave = JSON.stringify({ budgetData_v2: budgetDataVal, budgetDefaults: budgetDefaultsVal }, null, 2);
            const blob = new Blob([dataToSave], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            
            const dateStr = new Date().toISOString().split('T')[0];
            a.download = `money_manager_backup_${dateStr}.json`;
            a.href = url;

            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            
            const el = document.getElementById('budgetSaveStatus');
            if (el) {
                el.textContent = ' Pobrano kopię budżetu!';
                el.style.color = 'var(--green)';
                setTimeout(() => { el.textContent = ''; }, 3000);
            }
        };

        window.importMoneyManagerData = function(input) {
            const file = input.files[0];
            if (!file) return;

            if (!confirm('Czy na pewno chcesz zaimportować dane budżetu z tego pliku JSON?\nObecne dane zostaną zastąpione!')) {
                input.value = '';
                return;
            }

            const statusEl = document.getElementById('mmImportStatus');
            const reader = new FileReader();
            reader.onload = async function (e) {
                try {
                    let text = e.target.result;
                    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
                    const data = JSON.parse(text);
                    
                    if (!data.budgetData_v2) {
                        throw new Error('Niepoprawny format pliku backupu budżetu!');
                    }
                    
                    const budgetDataVal = sanitizeBudgetData(data.budgetData_v2);
                    const budgetDefaultsVal = sanitizeBudgetDefaults(data.budgetDefaults || {});
                    
                    SS('budgetData_v2', budgetDataVal);
                    SS('budgetDefaults', budgetDefaultsVal);
                    
                    // Set inputs in UI
                    if (document.getElementById('budget-default-renta')) {
                        document.getElementById('budget-default-renta').value = budgetDefaultsVal.renta;
                    }
                    
                    if (window.location.protocol.startsWith('http')) {
                        if (statusEl) {
                            statusEl.textContent = 'Zapisywanie na serwerze...';
                            statusEl.style.color = 'var(--yellow)';
                        }
                        await persistAppStatePatch({ budgetData_v2: budgetDataVal, budgetDefaults: budgetDefaultsVal });
                    }
                    
                    budgetData = JSON.parse(JSON.stringify(BUDGET_HISTORY));
                    for (const k in budgetDataVal) {
                        if (k in BUDGET_HISTORY) continue;
                        budgetData[k] = budgetDataVal[k];
                    }

                    renderBudget();
                    
                    if (statusEl) {
                        statusEl.textContent = 'Zaimportowano budżet z pliku!';
                        statusEl.style.color = 'var(--green)';
                    }
                } catch (err) {
                    console.error(err);
                    if (statusEl) {
                        statusEl.textContent = 'Błąd importu: ' + err.message;
                        statusEl.style.color = 'var(--red)';
                    }
                }
                input.value = '';
                setTimeout(() => { if (statusEl) statusEl.textContent = ''; }, 5000);
            };
            reader.readAsText(file);
        };

        window.exportAllValuesToFile = function() {
            const currentInputs = (typeof getInputs === 'function')
                ? sanitizeInputs({ ...(typeof LS === 'function' ? LS('inputs', {}) : {}), ...getInputs() })
                : (typeof LS === 'function' ? LS('inputs', {}) : {});
            const currentCashProfile = (typeof cashProfileFromInputs === 'function')
                ? cashProfileFromInputs(currentInputs)
                : (typeof LS === 'function' ? LS('cashProfile', {}) : {});

            const backupData = {
                inputs: currentInputs,
                cashProfile: currentCashProfile,
                loanDb_v2: LS('loanDb_v2', []),
                snapshots: LS('snapshots', []),
                scholarshipDb: LS('scholarshipDb', []),
                budgetDefaults: LS('budgetDefaults', {}),
                budgetData_v2: LS('budgetData_v2', {}),
                taxOverrides: LS('taxOverrides', {}),
                holdings: (window.holdingsDb && window.holdingsDb.length > 0) ? window.holdingsDb : LS('holdings', []),
                holdingsDb: (window.holdingsDb && window.holdingsDb.length > 0) ? window.holdingsDb : LS('holdings', []),
                livePrices: LS('livePrices', {}),
                valuationData: LS('valuationData', {}),
                xtbCalibOffset: parseFloat(localStorage.getItem('xtb_calib_offset')) || 0,
                trCalibOffset: parseFloat(localStorage.getItem('tr_calib_offset')) || 0,
                userCustomBetas: window.userCustomBetas || {},
                biedronka_custom_basket_prices: (typeof window.getBiedronkaBasketItems === 'function' ? window.getBiedronkaBasketItems() : []),
                expected_growth_5: localStorage.getItem('expected_growth_5') || "5.50",
                expected_growth_10: localStorage.getItem('expected_growth_10') || "8.80",
                expected_growth_15: localStorage.getItem('expected_growth_15') || "9.80"
            };
            
            const payload = {
                version: "1.0",
                timestamp: getWarsawIso(),
                data: backupData
            };
            
            const filename = `dashboard_all_values_backup_${todayStr()}.json`;
            const el = document.getElementById('globalBackupStatus');

            if (window.location.protocol.startsWith('http')) {
                if (el) {
                    el.textContent = ' Saving full backup straight to folder...';
                    el.style.color = 'var(--yellow)';
                }
                fetch('/api/save_backup', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ filename, content: payload })
                })
                .then(r => r.json())
                .then(res => {
                    if (res.success) {
                        showToast(res.message, "success");
                        if (el) {
                            el.textContent = ' ' + res.message;
                            el.style.color = 'var(--green)';
                        }
                    } else {
                        throw new Error(res.error || 'Server error');
                    }
                })
                .catch(err => {
                    console.error('Save full backup error:', err);
                    showToast('Failed to save full backup to folder, downloading locally...', 'error');
                    triggerLocalDownload(filename, payload);
                })
                .finally(() => {
                    setTimeout(() => { if (el) el.textContent = ''; }, 4000);
                });
            } else {
                triggerLocalDownload(filename, payload);
                if (el) {
                    el.textContent = ' Backup created successfully!';
                    el.style.color = 'var(--green)';
                    setTimeout(() => { el.textContent = ''; }, 3000);
                }
            }
        };

        window.importAllValuesFromFile = function(input) {
            const file = input.files[0];
            if (!file) return;

            if (!confirm('Are you sure you want to restore ALL values from this backup file?\nThis will overwrite all current inputs, snapshots, stock positions, private loan data, and budget configurations!')) {
                input.value = '';
                return;
            }

            const statusEl = document.getElementById('globalBackupStatus');
            const reader = new FileReader();
            reader.onload = async function (e) {
                try {
                    let text = e.target.result;
                    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
                    const parsed = JSON.parse(text);
                    
                    const d = (parsed.data && typeof parsed.data === 'object') ? parsed.data : parsed;
                    
                    // Restore LocalStorage values
                    if (d.inputs) {
                        const cleanInputs = sanitizeInputs(d.inputs);
                        SS('inputs', cleanInputs);
                        const prof = d.cashProfile || (typeof cashProfileFromInputs === 'function' ? cashProfileFromInputs(cleanInputs) : null);
                        if (prof) SS('cashProfile', prof);
                    } else if (d.cashProfile) {
                        SS('cashProfile', d.cashProfile);
                    }
                    if (d.loanDb_v2) SS('loanDb_v2', sanitizeLoanDb(d.loanDb_v2));
                    if (d.snapshots) SS('snapshots', sanitizeSnapshots(d.snapshots));
                    if (d.scholarshipDb) SS('scholarshipDb', sanitizeScholarshipDb(d.scholarshipDb));
                    if (d.budgetDefaults) SS('budgetDefaults', sanitizeBudgetDefaults(d.budgetDefaults));
                    if (d.budgetData_v2) SS('budgetData_v2', sanitizeBudgetData(d.budgetData_v2));
                    if (d.taxOverrides) SS('taxOverrides', d.taxOverrides);
                    const holdingsToRestore = d.holdings || d.holdingsDb;
                    if (holdingsToRestore) {
                        const cleanHoldings = sanitizeHoldings(holdingsToRestore);
                        window.holdingsDb = cleanHoldings;
                        SS('holdings', cleanHoldings);
                        localStorage.setItem('holdingsDb', JSON.stringify(cleanHoldings));
                    }
                    if (d.livePrices) SS('livePrices', sanitizeLivePrices(d.livePrices));
                    if (d.valuationData) SS('valuationData', d.valuationData);
                    
                    if (d.xtbCalibOffset !== undefined) {
                        localStorage.setItem('xtb_calib_offset', parseFloat(d.xtbCalibOffset) || 0);
                    }
                    if (d.trCalibOffset !== undefined) {
                        localStorage.setItem('tr_calib_offset', parseFloat(d.trCalibOffset) || 0);
                    }
                    if (d.userCustomBetas) {
                        window.userCustomBetas = d.userCustomBetas;
                    }
                    if (Array.isArray(d.biedronka_custom_basket_prices)) {
                        localStorage.setItem('biedronka_custom_basket_prices', JSON.stringify(d.biedronka_custom_basket_prices));
                    }
                    if (d.expected_growth_5) localStorage.setItem('expected_growth_5', d.expected_growth_5);
                    if (d.expected_growth_10) localStorage.setItem('expected_growth_10', d.expected_growth_10);
                    if (d.expected_growth_15) localStorage.setItem('expected_growth_15', d.expected_growth_15);
                    
                    // If server mode is active, persist to backend
                    if (window.location.protocol.startsWith('http')) {
                        if (statusEl) {
                            statusEl.textContent = ' Synchronizacja z serwerem...';
                            statusEl.style.color = 'var(--yellow)';
                        }
                        
                        // Sync main app state to /api/app_state
                        const appStatePatch = {};
                        if (d.inputs) {
                            const cleanInputs = sanitizeInputs(d.inputs);
                            appStatePatch.inputs = cleanInputs;
                            appStatePatch.cashProfile = d.cashProfile || (typeof cashProfileFromInputs === 'function' ? cashProfileFromInputs(cleanInputs) : null);
                        } else if (d.cashProfile) {
                            appStatePatch.cashProfile = d.cashProfile;
                        }
                        if (d.loanDb_v2) appStatePatch.loanDb_v2 = sanitizeLoanDb(d.loanDb_v2);
                        if (d.snapshots) appStatePatch.snapshots = sanitizeSnapshots(d.snapshots);
                        if (d.scholarshipDb) appStatePatch.scholarshipDb = sanitizeScholarshipDb(d.scholarshipDb);
                        if (d.budgetDefaults) appStatePatch.budgetDefaults = sanitizeBudgetDefaults(d.budgetDefaults);
                        if (d.budgetData_v2) appStatePatch.budgetData_v2 = sanitizeBudgetData(d.budgetData_v2);
                        if (d.taxOverrides) appStatePatch.taxOverrides = d.taxOverrides;
                        
                        if (Object.keys(appStatePatch).length > 0) {
                            await fetch('/api/app_state', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify(appStatePatch)
                            });
                        }
                        
                        // Sync holdings to /api/holdings
                        if (holdingsToRestore) {
                            await fetch('/api/holdings', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ holdings: sanitizeHoldings(holdingsToRestore) })
                            });
                        }
                    }
                    
                    if (statusEl) {
                        statusEl.textContent = ' Backup restored successfully! Reloading...';
                        statusEl.style.color = 'var(--green)';
                    }
                    
                    setTimeout(() => {
                        location.reload();
                    }, 1500);
                    
                } catch (err) {
                    console.error('Import error:', err);
                    if (statusEl) {
                        statusEl.textContent = ' Restore failed: ' + err.message;
                        statusEl.style.color = 'var(--red)';
                    }
                }
                input.value = '';
            };
            reader.readAsText(file);
        };

        window.fetchLiveFXOnly = async function(btn) {
            const oldHtml = btn.innerHTML;
            btn.disabled = true;
            btn.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> Odswiezanie...';
            try {
                let fx = null;
                if (window.location.protocol.startsWith('http')) {
                    const res = await fetch('/prices', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ tickers: [] })
                    });
                    if (res.ok) {
                        const data = await res.json();
                        if (data.success) {
                            fx = data.fx;
                            if (data.batch_source) window.lastPriceBatchSource = data.batch_source;
                        }
                    }
                } else {
                    const [usdRes, eurRes] = await Promise.all([
                        fetch('https://api.nbp.pl/api/exchangerates/rates/a/usd/?format=json'),
                        fetch('https://api.nbp.pl/api/exchangerates/rates/a/eur/?format=json')
                    ]);
                    if (usdRes.ok && eurRes.ok) {
                        const usdData = await usdRes.json();
                        const eurData = await eurRes.json();
                        fx = {
                            usd_pln: usdData.rates[0].mid,
                            eur_pln: eurData.rates[0].mid,
                            sources: { usd: 'NBP (file:// fallback)', eur: 'NBP (file:// fallback)' }
                        };
                    }
                }

                if (fx) {
                    applyServerFx(fx);
                    calc();
                    
                    btn.innerHTML = '<i class="ph ph-check"></i> Gotowe';
                    btn.style.color = 'var(--green)';
                    btn.style.borderColor = 'rgba(16,185,129,0.3)';
                } else {
                    throw new Error('Nie udalo sie pobrac kursow FX');
                }
            } catch (err) {
                console.error(err);
                btn.innerHTML = '<i class="ph ph-warning"></i> Blad';
                btn.style.color = 'var(--red)';
                btn.style.borderColor = 'rgba(239,68,68,0.3)';
            }
            setTimeout(() => {
                btn.disabled = false;
                btn.innerHTML = oldHtml;
                btn.style.color = '';
                btn.style.borderColor = '';
            }, 2500);
        };

        window.updateUsdNetRate = function() {
            const mid = parseFloat(document.getElementById('in-usdpln').value) || 0;
            const netEl = document.getElementById('in-usdpln-net');
            if (netEl) netEl.value = mid ? mid.toFixed(4) : '';
        };

        window.updateEurNetRate = function() {
            const mid = parseFloat(document.getElementById('in-eurpln').value) || 0;
            const netEl = document.getElementById('in-eurpln-net');
            if (netEl) netEl.value = mid ? mid.toFixed(4) : '';
        };

                // [EXTRACTED to js/modules/llm_prompts.js] FIDUCIARY PROMPT COPILOT SYSTEM
        // [EXTRACTED to js/modules/biedronka.js] BIEDRONKA SHOPPING LIST AUTO-ALIGNMENT
// ===== NEW UI UTILITIES =====
        function showToast(message, type = 'success') {
            window.showToast = showToast;
            let container = document.querySelector('.toast-container');
            if (!container) {
                container = document.createElement('div');
                container.className = 'toast-container';
                document.body.appendChild(container);
            }
            const toast = document.createElement('div');
            toast.className = `toast toast-${type}`;
            
            let icon = '<i class="ph ph-info"></i>';
            if (type === 'success') icon = '<i class="ph ph-check-circle"></i>';
            else if (type === 'error') icon = '<i class="ph ph-x-circle"></i>';
            else if (type === 'warning') icon = '<i class="ph ph-warning"></i>';
            else if (type === 'info') icon = '<i class="ph ph-info"></i>';
            
            toast.innerHTML = `
                <span class="toast-icon">${icon}</span>
                <span class="toast-msg">${message}</span>
                <button class="toast-close" onclick="this.parentElement.remove()">&times;</button>
            `;
            container.appendChild(toast);
            
            setTimeout(() => {
                toast.classList.add('toast-leaving');
                toast.addEventListener('transitionend', () => toast.remove());
            }, 4000);
        }

        function animateValue(id, start, end, duration, suffix = ' PLN') {
            const obj = document.getElementById(id);
            if (!obj) return;
            const range = end - start;
            if (isNaN(range) || Math.abs(range) < 0.01) {
                obj.textContent = fmt(end) + suffix;
                return;
            }
            let startTimestamp = null;
            const step = (timestamp) => {
                if (!startTimestamp) startTimestamp = timestamp;
                const progress = Math.min((timestamp - startTimestamp) / duration, 1);
                const current = start + progress * range;
                obj.textContent = fmt(current) + suffix;
                if (progress < 1) {
                    window.requestAnimationFrame(step);
                } else {
                    obj.textContent = fmt(end) + suffix;
                }
            };
            window.requestAnimationFrame(step);
        }

        function updateDrawdown(currentWorkingCapital, snaps) {
            let maxWorking = currentWorkingCapital;
            let athSnap = null;
            (snaps || []).forEach(s => {
                const w = getSnapshotWorkingCapital(s);
                if (w > maxWorking) {
                    maxWorking = w;
                    athSnap = s;
                }
            });

            const badgeEl = document.getElementById('drawdownBadge');
            const tipEl = document.getElementById('drawdownTooltip');
            if (!badgeEl) return;

            const drawdownPct = maxWorking > 0 ? ((maxWorking - currentWorkingCapital) / maxWorking) * 100 : 0;
            const gapPln = maxWorking - currentWorkingCapital;
            const athTotal = athSnap ? (athSnap.total || maxWorking) : null;
            const athDateStr = athSnap && athSnap.date
                ? (() => {
                    const dt = new Date(athSnap.date);
                    if (isNaN(dt.getTime())) return String(athSnap.date);
                    return `${dt.toLocaleDateString('pl-PL')} ${dt.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`;
                })()
                : null;

            if (currentWorkingCapital >= maxWorking || drawdownPct.toFixed(1) === '0.0') {
                badgeEl.textContent = 'At All-Time High';
                badgeEl.className = 'drawdown-badge at-ath';
                if (tipEl) {
                    tipEl.innerHTML =
                        `<div style="font-size:0.65rem;color:var(--muted);text-transform:uppercase;letter-spacing:0.04em;margin-bottom:6px;font-weight:700;">Peak finansowy</div>` +
                        `<div>Pracuje (ATH): <b style="color:var(--green);">${fmt(maxWorking)} PLN</b></div>` +
                        `<div style="margin-top:4px;font-size:0.72rem;color:var(--muted);">Teraz jestes na szczycie (working capital).</div>`;
                }
            } else {
                badgeEl.textContent = `-${drawdownPct.toFixed(1)}% from ATH`;
                badgeEl.className = 'drawdown-badge';
                if (tipEl) {
                    tipEl.innerHTML =
                        `<div style="font-size:0.65rem;color:var(--muted);text-transform:uppercase;letter-spacing:0.04em;margin-bottom:6px;font-weight:700;">Peak finansowy (ATH)</div>` +
                        `<div>Pracuje: <b style="color:var(--text);">${fmt(maxWorking)} PLN</b></div>` +
                        (athTotal != null ? `<div>Net Worth wtedy: <b style="color:var(--text);">${fmt(athTotal)} PLN</b></div>` : '') +
                        (athDateStr ? `<div style="margin-top:4px;">Data peaku: <b>${athDateStr}</b></div>` : '') +
                        `<div style="margin-top:6px;padding-top:6px;border-top:1px dashed rgba(255,255,255,0.12);font-size:0.72rem;color:var(--muted);">` +
                        `Teraz pracuje: ${fmt(currentWorkingCapital)} PLN<br>` +
                        `Do ATH: <span style="color:var(--red);">−${fmt(gapPln)} PLN (−${drawdownPct.toFixed(1)}%)</span>` +
                        `</div>`;
                }
            }
        }

        // ===== PERFORMANCE VS BENCHMARK (XIRR / TWR / S&P 500) =====
        let performanceChart = null;
        window.performanceScope = localStorage.getItem('performance_scope') || 'barbell';
        if (!['barbell', 'equity'].includes(window.performanceScope)) window.performanceScope = 'barbell';

        function setPerformanceScope(scope) {
            if (!['barbell', 'equity'].includes(scope)) scope = 'barbell';
            window.performanceScope = scope;
            try { localStorage.setItem('performance_scope', scope); } catch (e) {}

            document.querySelectorAll('.perf-scope-switch button[data-perf-scope]').forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-perf-scope') === scope);
            });
            const subEl = document.getElementById('perfScopeSubtitle');
            if (subEl) {
                subEl.innerHTML = scope === 'barbell'
                    ? 'Prawdziwa stopa zwrotu całego portfela inwestycyjnego od początku inwestowania (Bond od 2022 + Akcje XTB/TR od 2024) liczona z datowanych wpłat (XIRR i Modified Dietz TWR) i porównana z identycznymi wpłatami w S&amp;P 500.'
                    : 'Prawdziwa stopa zwrotu rękawa akcyjnego (XTB + Trade Republic od XI/XII 2024) liczona z datowanych wpłat (XIRR i Modified Dietz TWR) i porównana z identycznymi wpłatami w S&amp;P 500.';
            }
            loadPerformanceAnalytics();
        }
        window.setPerformanceScope = setPerformanceScope;

        function xirrSolve(flows) {
            // flows: [{date: Date, amount: number}] - investor convention:
            // deposits negative, withdrawals/terminal value positive.
            if (!flows || flows.length < 2) return null;
            const t0 = flows[0].date.getTime();
            const yrs = flows.map(f => (f.date.getTime() - t0) / (365.25 * 24 * 3600 * 1000));
            const npv = r => flows.reduce((acc, f, i) => acc + f.amount / Math.pow(1 + r, yrs[i]), 0);
            let lo = -0.9999, hi = 10;
            let fLo = npv(lo), fHi = npv(hi);
            if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || fLo * fHi > 0) return null;
            for (let i = 0; i < 200; i++) {
                const mid = (lo + hi) / 2;
                const fMid = npv(mid);
                if (!Number.isFinite(fMid)) return null;
                if (Math.abs(fMid) < 1e-7) return mid;
                if (fLo * fMid < 0) { hi = mid; } else { lo = mid; fLo = fMid; }
            }
            return (lo + hi) / 2;
        }

        function bmIndexFor(series, dateStr) {
            // Last benchmark index with date <= dateStr (dates sorted ISO strings)
            const dates = series.dates;
            let lo = 0, hi = dates.length - 1, ans = 0;
            while (lo <= hi) {
                const mid = (lo + hi) >> 1;
                if (dates[mid] <= dateStr) { ans = mid; lo = mid + 1; } else { hi = mid - 1; }
            }
            return ans;
        }

        function flowToPln(flow, series) {
            if (Number.isFinite(flow.amount_pln)) return flow.amount_pln;
            if (flow.currency === 'PLN' || !series) return flow.amount;
            const idx = bmIndexFor(series, flow.date);
            if (flow.currency === 'USD') return flow.amount * series.usdpln[idx];
            if (flow.currency === 'EUR') return flow.amount * series.eurpln[idx];
            return flow.amount;
        }

        function computeModifiedDietzTwrPoints(portSnaps, ledgerPln, valOf) {
            if (!portSnaps || portSnaps.length < 2) return { twrCum: null, twrAnnual: null, twrPoints: [], windowDays: 0 };
            const dayOf = s => String(s.date).slice(0, 10);
            let twr = 1;
            const firstSnap = portSnaps[0];
            const lastSnap = portSnaps[portSnaps.length - 1];
            const twrPoints = [{ x: new Date(firstSnap.date).getTime(), y: 100 }];

            for (let i = 1; i < portSnaps.length; i++) {
                const prev = portSnaps[i - 1], cur = portSnaps[i];
                const d0Str = dayOf(prev), d1Str = dayOf(cur);
                const d0 = new Date(d0Str + 'T12:00:00');
                const d1 = new Date(d1Str + 'T12:00:00');
                const periodDays = Math.max(1, (d1 - d0) / (24 * 3600 * 1000));
                const v0 = valOf(prev), v1 = valOf(cur);

                if (v0 > 0) {
                    if (Array.isArray(ledgerPln) && ledgerPln.length > 0) {
                        const pFlows = ledgerPln.filter(f => f.date > d0Str && f.date <= d1Str);
                        const fSum = pFlows.reduce((a, f) => a + f.pln, 0);
                        const wSum = pFlows.reduce((a, f) => {
                            const fd = new Date(f.date + 'T12:00:00');
                            const remDays = Math.max(0, Math.min(periodDays, (d1 - fd) / (24 * 3600 * 1000)));
                            return a + f.pln * (remDays / periodDays);
                        }, 0);
                        const denom = v0 + wSum;
                        if (denom > 0) {
                            const r = (v1 - v0 - fSum) / denom;
                            if (1 + r > 0 && Number.isFinite(r)) twr *= (1 + r);
                        }
                    } else {
                        let F = (cur.investment || 0) - (prev.investment || 0);
                        if (Math.abs(F) < 50) F = 0;
                        const r = (v1 - F) / v0;
                        if (r > 0 && Number.isFinite(r)) twr *= r;
                    }
                }
                twrPoints.push({ x: new Date(cur.date).getTime(), y: twr * 100 });
            }

            const windowStart = new Date(firstSnap.date);
            const windowEnd = new Date(lastSnap.date);
            const windowDays = (windowEnd - windowStart) / (24 * 3600 * 1000);
            const twrAnnual = windowDays >= 30 ? Math.pow(twr, 365.25 / windowDays) - 1 : null;
            return { twrCum: twr - 1, twrAnnual, twrPoints, windowDays, windowStart, windowEnd };
        }

        function computePerformanceStats(snaps, cashFlows, series, scope) {
            const activeScope = scope || window.performanceScope || 'barbell';
            const isBarbell = activeScope === 'barbell';
            const out = { scope: activeScope };

            const valOf = isBarbell
                ? (s => (s.xtb || 0) + (s.tr || 0) + (s.loan || 0))
                : (s => (s.xtb || 0) + (s.tr || 0));
            const eqValOf = s => (s.xtb || 0) + (s.tr || 0);
            const dayOf = s => String(s.date).slice(0, 10);

            const portSnaps = (snaps || []).filter(s => valOf(s) > 0);
            if (portSnaps.length < 2) return null;

            const lastSnap = portSnaps[portSnaps.length - 1];
            const firstSnap = portSnaps[0];
            out.windowStart = new Date(firstSnap.date);
            out.windowEnd = new Date(lastSnap.date);
            out.currentValue = valOf(lastSnap);

            // External broker flows (deposits +, withdrawals -)
            const brokerFlows = Array.isArray(cashFlows) ? cashFlows.slice() : [];
            const brokerLedgerPln = brokerFlows
                .map(f => ({ date: String(f.date || '').slice(0, 10), pln: flowToPln(f, series) }))
                .filter(f => f.date && Number.isFinite(f.pln) && f.pln !== 0);

            // Bond external flows from loanDb_v2
            const loanFlowsPln = [];
            if (isBarbell && Array.isArray(loanDb)) {
                loanDb.forEach(op => {
                    if (!op || !op.date || op.isDividend) return;
                    const amt = Number(op.amount || 0);
                    if (!Number.isFinite(amt) || amt <= 0) return;
                    loanFlowsPln.push({
                        date: String(op.date).slice(0, 10),
                        pln: op.type === 'deposit' ? amt : -amt
                    });
                });
            }

            const activeLedgerPln = (isBarbell ? [...loanFlowsPln, ...brokerLedgerPln] : brokerLedgerPln)
                .sort((a, b) => a.date.localeCompare(b.date));

            // --- TWR chain over snapshots (Modified Dietz) ---
            const mainTwr = computeModifiedDietzTwrPoints(portSnaps, activeLedgerPln, valOf);
            out.twrCum = mainTwr.twrCum;
            out.windowDays = mainTwr.windowDays;
            out.twrAnnual = mainTwr.twrAnnual;
            out.twrPoints = mainTwr.twrPoints;

            // If in Barbell mode, also compute Equity sleeve TWR rebased to the common chart timeline
            if (isBarbell) {
                const eqSnaps = (snaps || []).filter(s => eqValOf(s) > 0);
                if (eqSnaps.length >= 2) {
                    const eqTwr = computeModifiedDietzTwrPoints(eqSnaps, brokerLedgerPln, eqValOf);
                    out.equityTwrPoints = eqTwr.twrPoints;
                    out.equityTwrCum = eqTwr.twrCum;
                    out.equityTwrAnnual = eqTwr.twrAnnual;
                }
            }

            // --- XIRR: actual portfolio (since first recorded deposit) ---
            if (activeLedgerPln.length > 0) {
                const flows = activeLedgerPln
                    .map(f => ({ date: new Date(f.date + 'T12:00:00'), amount: -f.pln }))
                    .filter(f => Number.isFinite(f.amount));
                flows.push({ date: out.windowEnd, amount: out.currentValue });
                out.xirr = xirrSolve(flows);
                out.inceptionDate = new Date(activeLedgerPln[0].date + 'T12:00:00');

                // --- Shadow portfolio: identical PLN flows buy the S&P 500 ---
                if (series) {
                    let units = 0;
                    for (const f of activeLedgerPln) {
                        const idx = bmIndexFor(series, f.date);
                        const pricePln = series.spx[idx] * series.usdpln[idx];
                        if (pricePln > 0) units += f.pln / pricePln;
                    }
                    const endIdx = bmIndexFor(series, dayOf(lastSnap));
                    out.shadowValue = units * series.spx[endIdx] * series.usdpln[endIdx];
                    const shadowFlows = activeLedgerPln
                        .map(f => ({ date: new Date(f.date + 'T12:00:00'), amount: -f.pln }));
                    shadowFlows.push({ date: out.windowEnd, amount: out.shadowValue });
                    out.xirrSpx = xirrSolve(shadowFlows);
                }
            }

            // --- Indexed benchmark series over the snapshot window ---
            if (series) {
                const startDay = dayOf(firstSnap);
                const endDay = dayOf(lastSnap);
                const i0 = bmIndexFor(series, startDay);
                const basePln = series.spx[i0] * series.usdpln[i0];
                const baseUsd = series.spx[i0];
                const spxPln = [], spxUsd = [];
                for (let i = i0; i < series.dates.length && series.dates[i] <= endDay; i++) {
                    const ts = new Date(series.dates[i] + 'T12:00:00').getTime();
                    spxPln.push({ x: ts, y: (series.spx[i] * series.usdpln[i] / basePln) * 100 });
                    spxUsd.push({ x: ts, y: (series.spx[i] / baseUsd) * 100 });
                }
                out.spxPlnPoints = spxPln;
                out.spxUsdPoints = spxUsd;
                out.spxPlnWindowReturn = spxPln.length ? spxPln[spxPln.length - 1].y / 100 - 1 : null;
            }

            return out;
        }

        function fmtPct(v, digits = 2) {
            if (v === null || v === undefined || !Number.isFinite(v)) return '--';
            const sign = v >= 0 ? '+' : '';
            return `${sign}${(v * 100).toFixed(digits)}%`;
        }

        function colorizePerf(el, v) {
            if (!el) return;
            el.style.color = (v === null || v === undefined || !Number.isFinite(v)) ? 'var(--text)' : (v >= 0 ? 'var(--green)' : 'var(--red)');
        }

        async function loadPerformanceAnalytics() {
            const statusEl = document.getElementById('perfStatus');
            const activeScope = window.performanceScope || 'barbell';
            document.querySelectorAll('.perf-scope-switch button[data-perf-scope]').forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-perf-scope') === activeScope);
            });
            try {
                let series = window._cachedBenchmarkSeries || null;
                let cashFlows = null;
                const plPayload = (typeof getLastPlPayload === 'function') ? getLastPlPayload() : null;
                if (plPayload && plPayload.cash_flows && Array.isArray(plPayload.cash_flows.timeline)) {
                    cashFlows = plPayload.cash_flows.timeline
                        .filter(r => r && (r.type === 'deposit' || r.type === 'withdrawal'))
                        .map(r => ({ date: r.date, amount: r.amount_pln, amount_pln: r.amount_pln, currency: 'PLN' }));
                }
                if (!series && window.location.protocol.startsWith('http')) {
                    try {
                        const bmRes = await fetch('/api/benchmark');
                        if (bmRes.ok) {
                            const bm = await bmRes.json();
                            if (bm && bm.success) {
                                series = bm.series;
                                window._cachedBenchmarkSeries = series;
                            }
                        }
                    } catch (e) { console.warn('Benchmark fetch failed:', e); }
                }
                if (!cashFlows && window.location.protocol.startsWith('http')) {
                    try {
                        const xtbRes = await fetch('/api/xtb_last_sync');
                        if (xtbRes.ok) {
                            const xtb = await xtbRes.json();
                            if (xtb && Array.isArray(xtb.cash_flows) && xtb.cash_flows.length) cashFlows = xtb.cash_flows;
                        }
                    } catch (e) { console.warn('Cash flow fetch failed:', e); }
                }

                const snaps = getGrowthSnapshotsBase();
                const statsBarbell = computePerformanceStats(snaps, cashFlows, series, 'barbell');
                const statsEquity = computePerformanceStats(snaps, cashFlows, series, 'equity');
                const stats = activeScope === 'equity' ? statsEquity : statsBarbell;
                window._perfStatsByScope = { barbell: statsBarbell, equity: statsEquity };
                window._lastPerformanceStats = stats;
                if (!stats) {
                    if (statusEl) statusEl.textContent = 'NEED >=2 SNAPSHOTS';
                    return;
                }

                const xirrEl = document.getElementById('perfXirr');
                if (xirrEl) xirrEl.textContent = fmtPct(stats.xirr);
                colorizePerf(xirrEl, stats.xirr);
                const xirrSub = document.getElementById('perfXirrSub');
                if (xirrSub && stats.inceptionDate) {
                    const scopeLbl = activeScope === 'barbell' ? 'Bond+Akcje' : 'Akcje XTB+TR';
                    xirrSub.textContent = `${scopeLbl} · od ${stats.inceptionDate.toLocaleDateString('pl-PL')}`;
                }

                const spxEl = document.getElementById('perfXirrSpx');
                if (spxEl) spxEl.textContent = fmtPct(stats.xirrSpx);
                colorizePerf(spxEl, stats.xirrSpx);

                const alpha = (Number.isFinite(stats.xirr) && Number.isFinite(stats.xirrSpx))
                    ? stats.xirr - stats.xirrSpx : null;
                const alphaEl = document.getElementById('perfAlpha');
                if (alphaEl) alphaEl.textContent = alpha === null ? '--' : `${alpha >= 0 ? '+' : ''}${(alpha * 100).toFixed(2)} pp`;
                colorizePerf(alphaEl, alpha);

                const shadowEl = document.getElementById('perfShadowValue');
                const shadowDiffEl = document.getElementById('perfShadowDiff');
                if (shadowEl && Number.isFinite(stats.shadowValue)) {
                    shadowEl.textContent = `${fmt(stats.shadowValue)} PLN`;
                    const diff = stats.currentValue - stats.shadowValue;
                    if (shadowDiffEl) {
                        shadowDiffEl.innerHTML = `Ty: <b>${fmt(stats.currentValue)} PLN</b> (<span style="color:${diff >= 0 ? 'var(--green)' : 'var(--red)'};">${diff >= 0 ? '+' : ''}${fmt(diff)} PLN</span>)`;
                    }
                }

                const twrEl = document.getElementById('perfTwr');
                if (twrEl) twrEl.textContent = fmtPct(stats.twrCum);
                colorizePerf(twrEl, stats.twrCum);
                const twrSub = document.getElementById('perfTwrSub');
                if (twrSub) {
                    const since = stats.windowStart.toLocaleDateString('pl-PL');
                    const eqExtra = (activeScope === 'barbell' && Number.isFinite(stats.equityTwrCum))
                        ? ` · Akcje TWR ${fmtPct(stats.equityTwrCum)}`
                        : '';
                    twrSub.textContent = stats.twrAnnual !== null
                        ? `${fmtPct(stats.twrAnnual)} p.a. · od ${since}${eqExtra}`
                        : `od ${since}${eqExtra}`;
                }

                const summaryEl = document.getElementById('perfWindowSummary');
                if (summaryEl && Number.isFinite(stats.spxPlnWindowReturn)) {
                    const lead = stats.twrCum - stats.spxPlnWindowReturn;
                    const eqSummary = (activeScope === 'barbell' && Number.isFinite(stats.equityTwrCum))
                        ? ` · Rękaw akcyjny XTB+TR (od XII 2024): <b style="color:${stats.equityTwrCum >= 0 ? 'var(--green)' : 'var(--red)'};">${fmtPct(stats.equityTwrCum)}</b> (${fmtPct(stats.equityTwrAnnual)} p.a.)`
                        : '';
                    summaryEl.innerHTML = `Od ${stats.windowStart.toLocaleDateString('pl-PL')}: ` +
                        `Portfel <b style="color:${stats.twrCum >= 0 ? 'var(--green)' : 'var(--red)'};">${fmtPct(stats.twrCum)}</b> vs ` +
                        `S&amp;P 500 (PLN) <b>${fmtPct(stats.spxPlnWindowReturn)}</b> — ` +
                        `<b style="color:${lead >= 0 ? 'var(--green)' : 'var(--red)'};">${lead >= 0 ? 'przewaga +' : 'strata −'}${Math.abs(lead * 100).toFixed(2)} pp</b>${eqSummary}`;
                }

                renderPerformanceChart(stats);
                if (window.GraphStudio && typeof window.GraphStudio.refreshSource === 'function') {
                    window.GraphStudio.refreshSource('benchmark');
                }
                if (statusEl) statusEl.textContent = series ? 'LIVE' : 'NO BENCHMARK DATA';
            } catch (e) {
                console.error('Performance analytics failed:', e);
                if (statusEl) statusEl.textContent = 'ERROR';
            }
        }

        function renderPerformanceChart(stats) {
            const el = document.querySelector('#performanceChart');
            if (!el || typeof ApexCharts === 'undefined') return;

            const isBarbell = stats.scope === 'barbell';
            const seriesData = [{
                name: isBarbell ? 'Cały Portfel (Bond + Akcje TWR)' : 'Portfel Akcji XTB+TR (TWR)',
                data: stats.twrPoints
            }];
            const colors = ['#10b981'];
            const widths = [3];
            const dashes = [0];

            if (isBarbell && stats.equityTwrPoints && stats.equityTwrPoints.length > 1) {
                seriesData.push({ name: 'Rękaw Akcyjny XTB+TR (od 2024)', data: stats.equityTwrPoints });
                colors.push('#a78bfa');
                widths.push(2.5);
                dashes.push(0);
            }
            if (stats.spxPlnPoints) {
                seriesData.push({ name: 'S&P 500 (PLN)', data: stats.spxPlnPoints });
                colors.push('#22d3ee');
                widths.push(2);
                dashes.push(0);
            }
            if (stats.spxUsdPoints) {
                seriesData.push({ name: 'S&P 500 (USD)', data: stats.spxUsdPoints });
                colors.push('#71717a');
                widths.push(2);
                dashes.push(4);
            }

            const options = {
                chart: {
                    type: 'line', height: 300, background: 'transparent',
                    toolbar: { show: false }, zoom: { enabled: false },
                    fontFamily: 'Inter, sans-serif'
                },
                theme: { mode: 'dark' },
                series: seriesData,
                xaxis: { type: 'datetime', labels: { style: { colors: '#71717a' } } },
                yaxis: {
                    labels: { formatter: v => (v !== null && v !== undefined && Number.isFinite(v)) ? v.toFixed(0) : '', style: { colors: '#71717a' } },
                    forceNiceScale: true
                },
                colors: colors,
                stroke: { curve: 'smooth', width: widths, dashArray: dashes },
                grid: { borderColor: 'rgba(255,255,255,0.05)', strokeDashArray: 4 },
                dataLabels: { enabled: false },
                markers: { size: 0, hover: { size: 5 } },
                legend: { show: true, position: 'top', horizontalAlign: 'right', labels: { colors: '#71717a' } },
                tooltip: {
                    theme: 'dark', shared: true, intersect: false,
                    x: { format: 'dd MMM yyyy' },
                    y: { formatter: v => (v === null || v === undefined || !Number.isFinite(v)) ? '' : `${(v - 100 >= 0 ? '+' : '')}${(v - 100).toFixed(2)}% (indeks ${v.toFixed(1)})` }
                }
            };

            if (performanceChart) {
                try { performanceChart.destroy(); } catch (e) {}
                performanceChart = null;
            }
            performanceChart = new ApexCharts(el, options);
            performanceChart.render();
        }




// [EXTRACTED to js/modules/llm_prompts.js] EXPORT/PROMPT AUTOMATION FOR OUTSIDE LLM
// --- EXPECTED GROWTH MODAL HANDLERS ---
window.openGrowthModal = function() {
    document.getElementById('growth-5y').value = localStorage.getItem('expected_growth_5') || "5.50";
    document.getElementById('growth-10y').value = localStorage.getItem('expected_growth_10') || "8.80";
    document.getElementById('growth-15y').value = localStorage.getItem('expected_growth_15') || "9.80";
    document.getElementById('growthModal').style.display = 'block';
};

window.closeGrowthModal = function() {
    document.getElementById('growthModal').style.display = 'none';
};

window.saveExpectedGrowth = function() {
    localStorage.setItem('expected_growth_5', document.getElementById('growth-5y').value);
    localStorage.setItem('expected_growth_10', document.getElementById('growth-10y').value);
    localStorage.setItem('expected_growth_15', document.getElementById('growth-15y').value);
    window.closeGrowthModal();
    
    // Automatically re-apply logic if a timeframe is currently selected
    if (window.currentSimDuration) {
        window.setSimDuration(window.currentSimDuration);
    }
    calc(); // update calculations immediately
};

// --- MAIN CATEGORY TAB SWITCHER & PORTFOLIO DETAILS SORTING ---
const _lazyLoadedTabs = {};
function _flushTabDirtyState(tabId) {
    if (tabId === 'tab-main-portfolio') {
        if (window._portfolioNeedsRender) {
            window._portfolioNeedsRender = false;
            try { if (typeof recalcFromHoldings === 'function') recalcFromHoldings({ forceRender: true, skipCalc: true }); } catch (e) {}
            try { if (typeof renderHoldingsEditor === 'function') renderHoldingsEditor(); } catch (e) {}
        }
        if (window._portfolioNeedsAllocRender) {
            window._portfolioNeedsAllocRender = false;
            try { if (typeof _calc === 'function') _calc({ heavy: true }); } catch (e) {}
        }
    } else if (tabId === 'tab-main-key') {
        if (window._snapHistoryNeedsRefresh || !document.querySelector('#snapHistory table')) {
            window._snapHistoryNeedsRefresh = false;
            try { if (typeof renderSnapshots === 'function') renderSnapshots(); } catch (e) {}
        }
    } else if (tabId === 'tab-main-analytics') {
        if (window._analyticsNeedsRefresh) {
            window._analyticsNeedsRefresh = false;
            try { if (typeof renderSnapshots === 'function') renderSnapshots(); } catch (e) {}
            try {
                if (typeof ApexCharts !== 'undefined') {
                    if (!netWorthChart && typeof initCharts === 'function') initCharts();
                    if (typeof updateCharts === 'function') updateCharts();
                }
            } catch (e) {}
        }
        if (window.GraphStudio && typeof window.GraphStudio.onTabActivated === 'function') {
            try { window.GraphStudio.onTabActivated(); } catch (e) {}
        }
        if (window.PlAnalytics && typeof window.PlAnalytics.onTabActivated === 'function') {
            try { window.PlAnalytics.onTabActivated(); } catch (e) {}
        }
    } else if (tabId === 'tab-main-finance') {
        if (window._financeNeedsRender) {
            window._financeNeedsRender = false;
            try { if (typeof updateLoan === 'function') updateLoan(); } catch (e) {}
            try { if (typeof renderBudget === 'function') renderBudget(); } catch (e) {}
            try {
                if (typeof renderIncomeAnalytics === 'function' && typeof budgetData !== 'undefined') {
                    renderIncomeAnalytics(Object.values(budgetData));
                }
            } catch (e) {}
        }
    }
}

async function ensureTabLoaded(tabId) {
    if (!tabId) return;
    const firstLoad = !_lazyLoadedTabs[tabId];
    if (firstLoad) {
        _lazyLoadedTabs[tabId] = true;
        if (tabId === 'tab-main-key') {
            if (!window._fullSnapshotsLoaded && window.location.protocol.startsWith('http') && typeof ensureFullSnapshots === 'function') {
                await ensureFullSnapshots();
            }
            if (typeof loadReconSnapshots === 'function' && !window._reconData) {
                loadReconSnapshots().catch(() => {});
            }
            if (window.location.protocol.startsWith('http') && typeof loadLocalBackupsList === 'function') {
                loadLocalBackupsList();
            }
        } else if (tabId === 'tab-main-analytics') {
            if (!window._fullSnapshotsLoaded && window.location.protocol.startsWith('http') && typeof ensureFullSnapshots === 'function') {
                await ensureFullSnapshots();
            }
            if (typeof loadPerformanceAnalytics === 'function') loadPerformanceAnalytics();
            if (typeof loadPlAnalytics === 'function') loadPlAnalytics(false);
            if (typeof loadReconSnapshots === 'function' && !window._reconData) {
                loadReconSnapshots().catch(() => {});
            }
        } else if (tabId === 'tab-main-portfolio') {
            if (typeof loadPortfolioFills === 'function') loadPortfolioFills();
        } else if (tabId === 'tab-main-finance') {
            if (typeof window.renderCapmModelTable === 'function') window.renderCapmModelTable();
            if (typeof window.renderBiedronkaBasketTable === 'function') window.renderBiedronkaBasketTable();
            if (window.location.protocol.startsWith('http') && typeof loadLocalBackupsList === 'function') loadLocalBackupsList();
        }
    }
    _flushTabDirtyState(tabId);
}
window.ensureTabLoaded = ensureTabLoaded;

window.switchMainCategoryTab = function(tabId, btn, opts) {
    if (!tabId) tabId = 'tab-main-overview';
    localStorage.setItem('active_main_tab', tabId);

    document.querySelectorAll('.main-tab-section').forEach(sec => {
        sec.classList.toggle('active', sec.id === tabId);
    });

    document.querySelectorAll('.main-tab-btn').forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
        b.style.background = 'transparent';
        b.style.borderColor = 'transparent';
        b.style.color = 'var(--muted)';
    });

    let activeBtn = btn;
    if (!activeBtn) {
        if (tabId === 'tab-main-overview') activeBtn = document.getElementById('btn-tab-overview');
        else if (tabId === 'tab-main-portfolio') activeBtn = document.getElementById('btn-tab-portfolio');
        else if (tabId === 'tab-main-analytics') activeBtn = document.getElementById('btn-tab-analytics');
        else if (tabId === 'tab-main-finance') activeBtn = document.getElementById('btn-tab-finance');
    }
    if (activeBtn) {
        activeBtn.classList.add('active');
        activeBtn.setAttribute('aria-selected', 'true');
        activeBtn.style.background = 'rgba(167, 139, 250, 0.2)';
        activeBtn.style.borderColor = 'rgba(167, 139, 250, 0.4)';
        activeBtn.style.color = '#fff';
    }

    let highlightedVisible = false;
    document.querySelectorAll('.quick-nav a').forEach(a => {
        const aTab = a.getAttribute('data-tab');
        const isCurrentTab = !aTab || aTab === tabId;
        a.classList.toggle('qnav-inactive-tab', !isCurrentTab);
        if (!isCurrentTab) {
            a.classList.remove('active');
        } else if (a.classList.contains('active')) {
            highlightedVisible = true;
        }
    });
    if (!highlightedVisible) {
        const firstActiveNav = document.querySelector(`.quick-nav a[data-tab="${tabId}"]`);
        if (firstActiveNav) firstActiveNav.classList.add('active');
    }

    ensureTabLoaded(tabId);

    if (opts && opts.scrollToTab) {
        const target = document.getElementById(tabId);
        if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }
};

window._portfolioDetailsSortField = 'pln_value';
window._portfolioDetailsSortAsc = false;

window.sortPortfolioDetailsTable = function(field) {
    if (window._portfolioDetailsSortField === field) {
        window._portfolioDetailsSortAsc = !window._portfolioDetailsSortAsc;
    } else {
        window._portfolioDetailsSortField = field;
        window._portfolioDetailsSortAsc = false;
    }
    if (typeof recalcFromHoldings === 'function') {
        recalcFromHoldings({ forceRender: true });
    }
};

document.addEventListener('DOMContentLoaded', () => {
    // Wplaty netto XTB z ledgera Money Managera (read-only GET, nie zapisuje app_state).
    try {
        if (typeof window.refreshMmXtbLedger === 'function') {
            window.refreshMmXtbLedger().then(v => { if (v && typeof updateInvestmentDisplay === 'function') updateInvestmentDisplay(); });
        }
    } catch (e) {}
    const savedTab = localStorage.getItem('active_main_tab') || 'tab-main-overview';
    window.switchMainCategoryTab(savedTab, null, { scrollToTab: false });
    try {
        if (typeof window.setPortfolioDetailsView === 'function') {
            window.setPortfolioDetailsView(window._portfolioDetailsView || 'account');
        }
        if (typeof window.updateAddBaseCurrency === 'function') {
            window.updateAddBaseCurrency();
        }
    } catch (e) {}
    if (typeof window.refreshSystemStatus === 'function') {
        window.refreshSystemStatus();
        setInterval(() => {
            if (document.visibilityState === 'hidden') return;
            window.refreshSystemStatus();
        }, 5 * 60 * 1000);
    }

    document.querySelectorAll('.quick-nav a').forEach(a => {
        a.addEventListener('click', (e) => {
            const href = a.getAttribute('href') || '';
            if (!href.startsWith('#')) return;
            e.preventDefault();
            const targetId = href.slice(1);
            if (!targetId) return;
            window.quickJumpTo(targetId);
        });
    });

    const pasteEl = document.getElementById('capmPasteInput');
    if (pasteEl && !pasteEl.dataset.bound) {
        pasteEl.dataset.bound = '1';
        pasteEl.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                if (typeof window.applyPerplexityCapmPaste === 'function') window.applyPerplexityCapmPaste();
            }
        });
    }
    ['5', '10', '15'].forEach(yrs => {
        const glive = localStorage.getItem(`expected_growth_${yrs}`);
        const btn = document.getElementById(`btnSimHorizon${yrs}`);
        if (btn && glive) btn.textContent = `${yrs} lat (${parseFloat(glive).toFixed(1)}%)`;
    });
});

// ===== DYNAMIC CAPM MODEL & PERPLEXITY PROMPT ENGINE =====
window.userCustomBetas = {};
try {
    const savedBetas = JSON.parse(localStorage.getItem('capm_custom_betas') || '{}');
    if (savedBetas && typeof savedBetas === 'object') window.userCustomBetas = savedBetas;
} catch (e) { /* ignore corrupt cache */ }

// Early hydration of saved Rf and MRP into PortfolioSimulation
try {
    const savedRf = parseFloat(localStorage.getItem('capm_rf'));
    const savedMrp = parseFloat(localStorage.getItem('capm_mrp'));
    if (typeof PortfolioSimulation !== 'undefined') {
        if (Number.isFinite(savedRf)) {
            if (typeof PortfolioSimulation.setRiskFreeRate === 'function') PortfolioSimulation.setRiskFreeRate(savedRf);
            else PortfolioSimulation.RISK_FREE_RATE = savedRf;
        }
        if (Number.isFinite(savedMrp)) {
            if (typeof PortfolioSimulation.setMarketPremium === 'function') PortfolioSimulation.setMarketPremium(savedMrp);
            else PortfolioSimulation.MARKET_PREMIUM = savedMrp;
        }
    }
} catch (e) { /* ignore */ }

const CAPM_HORIZON_SEED = { asof: '2026-08-28', 5: '5.50' };
if (localStorage.getItem('capm_horizon_seed_asof') !== CAPM_HORIZON_SEED.asof) {
    localStorage.setItem('expected_growth_5', CAPM_HORIZON_SEED[5]);
    localStorage.setItem('capm_horizon_seed_asof', CAPM_HORIZON_SEED.asof);
}

// Single source of truth for CAPM inputs lives in js/simulation-engine.js.
const CAPM_RF_DEFAULT = (typeof PortfolioSimulation !== 'undefined' && PortfolioSimulation.RISK_FREE_RATE != null) ? PortfolioSimulation.RISK_FREE_RATE : 4.68;
const CAPM_MRP_DEFAULT = (typeof PortfolioSimulation !== 'undefined' && PortfolioSimulation.MARKET_PREMIUM != null) ? PortfolioSimulation.MARKET_PREMIUM : 5.25;
const CAPM_BETA_DEFAULT = 1.00;
const CAPM_BETAS = (typeof PortfolioSimulation !== 'undefined' && PortfolioSimulation.STOCK_BETAS)
    ? PortfolioSimulation.STOCK_BETAS
    : { GOOG: 1.24, GOOGL: 1.24, PANW: 0.89, NVDA: 2.21, PWR: 1.22, LLY: 0.51, SNPS: 1.21, ANET: 1.61, AVGO: 1.26, AMZN: 1.15, SPGI: 1.07, AXP: 1.05, CME: 0.27, CI: 0.32, GM: 1.18, MBGL: 1.00 };
const CAPM_FALLBACK_YIELD = CAPM_RF_DEFAULT + CAPM_MRP_DEFAULT; // beta=1 market return

applyBetasToSimulationEngine(window.userCustomBetas);

window.updateCapmModelFromUI = function() {
    const rfEl = document.getElementById('capmRfInput');
    const mrpEl = document.getElementById('capmMrpInput');
    const rfVal = parseFloat(rfEl?.value);
    const mrpVal = parseFloat(mrpEl?.value);
    const rf = Number.isFinite(rfVal) ? rfVal : CAPM_RF_DEFAULT;
    const mrp = Number.isFinite(mrpVal) ? mrpVal : CAPM_MRP_DEFAULT;

    if (typeof PortfolioSimulation !== 'undefined') {
        if (typeof PortfolioSimulation.setRiskFreeRate === 'function') PortfolioSimulation.setRiskFreeRate(rf);
        else PortfolioSimulation.RISK_FREE_RATE = rf;
        if (typeof PortfolioSimulation.setMarketPremium === 'function') PortfolioSimulation.setMarketPremium(mrp);
        else PortfolioSimulation.MARKET_PREMIUM = mrp;
    }

    document.querySelectorAll('.capm-beta-in').forEach(inp => {
        const ticker = inp.dataset.ticker;
        const val = parseFloat(inp.value);
        if (ticker && Number.isFinite(val)) {
            window.userCustomBetas[ticker] = val;
        }
    });

    applyBetasToSimulationEngine(window.userCustomBetas);
    persistCapmModelState();
    window.renderCapmModelTable(rf, mrp);

    // Invalidate simulation cache so MC recomputes with new CAPM drift
    window._stockProjCacheKey = null;
    window.simStockCapmTouched = false;
    if (typeof calc === 'function') {
        calc();
    }
};

window.renderCapmModelTable = function(overrideRf, overrideMrp) {
    const tbody = document.getElementById('capmTableBody');
    const badge = document.getElementById('capmSummaryBadge');
    if (!tbody) return;

    if (!window._capmMacroHydrated) {
        const savedRf = parseFloat(localStorage.getItem('capm_rf'));
        const savedMrp = parseFloat(localStorage.getItem('capm_mrp'));
        const rfEl = document.getElementById('capmRfInput');
        const mrpEl = document.getElementById('capmMrpInput');
        if (rfEl && Number.isFinite(savedRf)) rfEl.value = savedRf.toFixed(2);
        if (mrpEl && Number.isFinite(savedMrp)) mrpEl.value = savedMrp.toFixed(2);
        window._capmMacroHydrated = true;
        ['5', '10', '15'].forEach((yrs) => {
            const saved = localStorage.getItem(`expected_growth_${yrs}`);
            const el = document.getElementById(`capmHorizon${yrs}Rate`);
            if (el && saved) el.textContent = `${parseFloat(saved).toFixed(2)}%`;
        });
    }

    const rf = overrideRf !== undefined ? overrideRf : (parseFloat(document.getElementById('capmRfInput')?.value) || CAPM_RF_DEFAULT);
    const mrp = overrideMrp !== undefined ? overrideMrp : (parseFloat(document.getElementById('capmMrpInput')?.value) || CAPM_MRP_DEFAULT);

    const defaultEquities = [
        { ticker: 'GOOGL', pln_value: 19272 },
        { ticker: 'NVDA', pln_value: 7998 },
        { ticker: 'PWR', pln_value: 4995 },
        { ticker: 'LLY', pln_value: 4969 },
        { ticker: 'PANW', pln_value: 4726 },
        { ticker: 'CME', pln_value: 4024 },
        { ticker: 'ANET', pln_value: 2556 },
        { ticker: 'SNPS', pln_value: 2319 },
        { ticker: 'SPGI', pln_value: 2017 },
        { ticker: 'CI', pln_value: 1960 },
        { ticker: 'GM', pln_value: 1591 },
        { ticker: 'AXP', pln_value: 1190 },
        { ticker: 'MBGL', pln_value: 98 }
    ];

    let stocks = [];
    let totalPln = 0;

    if (Array.isArray(holdingsDb) && holdingsDb.length > 0) {
        const stockMap = {};
        holdingsDb.forEach(h => {
            if (!h.ticker) return;
            let val = 0;
            if (typeof valueHoldingPln === 'function') {
                const v = valueHoldingPln(h, {
                    usdpln: (livePrices && livePrices['USDPLN']) || 4.0,
                    eurpln: (livePrices && livePrices['EURPLN']) || 4.3
                });
                if (!v.ok) return;
                val = v.plnValue;
            } else {
                const p = (livePrices && livePrices[h.ticker]) || h.avg_price || 0;
                const quote = (typeof instrumentQuoteCurrency === 'function') ? instrumentQuoteCurrency(h.ticker) : 'USD';
                const fxRate = quote === 'USD' ? (livePrices['USDPLN'] || 4.0) : quote === 'EUR' ? (livePrices['EURPLN'] || 4.3) : 1;
                val = (h.shares || 0) * p * fxRate;
            }
            stockMap[h.ticker] = (stockMap[h.ticker] || 0) + val;
            totalPln += val;
        });
        stocks = Object.entries(stockMap).map(([t, val]) => ({ ticker: t, pln_value: val }));
    }

    if (stocks.length === 0 || totalPln <= 0) {
        stocks = defaultEquities;
        totalPln = stocks.reduce((acc, s) => acc + s.pln_value, 0);
    }

    stocks.sort((a, b) => b.pln_value - a.pln_value);

    let weightedBetaSum = 0;
    let rowsHtml = '';

    const defaultBetas = CAPM_BETAS;

    stocks.forEach(st => {
        const pct = totalPln > 0 ? (st.pln_value / totalPln * 100) : 0;
        const beta = window.userCustomBetas[st.ticker] !== undefined 
            ? window.userCustomBetas[st.ticker] 
            : (defaultBetas[st.ticker] || 1.00);
        
        const capmReturn = rf + beta * mrp;
        weightedBetaSum += (pct / 100) * beta;

        rowsHtml += `
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.03);">
                <td style="padding: 5px 8px; font-weight: 700; color: var(--text);">${st.ticker}</td>
                <td style="padding: 5px 8px; text-align: right; color: var(--muted);">${pct.toFixed(1)}%</td>
                <td style="padding: 5px 8px; text-align: right;">
                    <input type="number" class="capm-beta-in" data-ticker="${st.ticker}" value="${beta.toFixed(2)}" step="0.05" oninput="updateCapmModelFromUI()" style="width: 52px; background: rgba(0,0,0,0.3); border: 1px solid var(--border); color: var(--text); border-radius: 4px; padding: 1px 4px; text-align: right; font-size: 0.72rem; outline: none; font-weight: bold;">
                </td>
                <td style="padding: 5px 8px; text-align: right; font-weight: 700; color: var(--purple);">${capmReturn.toFixed(2)}%</td>
            </tr>
        `;
    });

    tbody.innerHTML = rowsHtml;

    const weightedCapm = rf + weightedBetaSum * mrp;
    window.currentCapmYieldPct = weightedCapm;

    if (badge) {
        badge.innerHTML = `Ważona Beta Portfela: <strong>${weightedBetaSum.toFixed(3)}</strong> &#8594; Nominalny CAPM = <strong style="color:var(--purple); font-size:0.85rem;">${weightedCapm.toFixed(2)}%</strong>`;
    }
    const headerBadge = document.getElementById('capmHeaderBadge');
    if (headerBadge) {
        headerBadge.innerHTML = `<i class="ph ph-shield-check"></i> CAPM Weighted: ${weightedCapm.toFixed(2)}% (Beta ${weightedBetaSum.toFixed(3)})`;
    }
};

window.setCapmTimeframe = function(tf) {
    const inp = document.getElementById('capmTimeframeInput');
    if (inp) inp.value = tf;
};

window.applyCapmToBudget = function() {
    const capm = window.currentCapmYieldPct || CAPM_FALLBACK_YIELD;
    const hurdleInp = document.getElementById('auditHurdleRate');
    if (hurdleInp) {
        hurdleInp.value = capm.toFixed(2);
        if (typeof updateHurdleRate === 'function') {
            updateHurdleRate();
        }
    }
    if (typeof showToast === 'function') {
        showToast(`Zastosowano stopę CAPM ${capm.toFixed(2)}% do budżetu!`, 'success');
    }
};

window.applyCapmToSim = function() {
    const capm = window.currentCapmYieldPct || CAPM_FALLBACK_YIELD;
    window.simStockCapmTouched = false;
    window.simStockVolTouched = false;
    window.currentSimDuration = null;
    window._stockProjCacheKey = null;
    const stockRInput = document.getElementById('hero-loan-sim-stock-r');
    if (stockRInput) stockRInput.value = capm.toFixed(2);
    const capmEl = document.getElementById('sim-stock-growth-capm');
    if (capmEl) capmEl.value = capm.toFixed(1);
    if (typeof calc === 'function') calc();
    if (typeof showToast === 'function') {
        showToast(`Zastosowano stopę CAPM ${capm.toFixed(2)}% do symulacji!`, 'success');
    }
};

function persistCapmModelState() {
    try {
        localStorage.setItem('capm_custom_betas', JSON.stringify(window.userCustomBetas || {}));
        const rf = parseFloat(document.getElementById('capmRfInput')?.value);
        const mrp = parseFloat(document.getElementById('capmMrpInput')?.value);
        if (Number.isFinite(rf)) localStorage.setItem('capm_rf', String(rf));
        if (Number.isFinite(mrp)) localStorage.setItem('capm_mrp', String(mrp));
    } catch (e) {
        console.warn('CAPM persist skipped:', e);
    }
}

function applyBetasToSimulationEngine(betas) {
    if (typeof PortfolioSimulation === 'undefined' || !PortfolioSimulation.STOCK_BETAS) return;
    Object.entries(betas || {}).forEach(([ticker, beta]) => {
        if (!ticker || !Number.isFinite(beta)) return;
        PortfolioSimulation.STOCK_BETAS[ticker] = beta;
        if (ticker === 'GOOGL') PortfolioSimulation.STOCK_BETAS.GOOG = beta;
        if (ticker === 'GOOG') PortfolioSimulation.STOCK_BETAS.GOOGL = beta;
    });
}

window.clearCapmPasteInput = function() {
    const el = document.getElementById('capmPasteInput');
    const status = document.getElementById('capmPasteStatus');
    if (el) el.value = '';
    if (status) status.textContent = '';
};

window.applyPerplexityCapmPaste = function() {
    const ta = document.getElementById('capmPasteInput');
    const status = document.getElementById('capmPasteStatus');
    const parser = (typeof DashboardCapmPaste !== 'undefined') ? DashboardCapmPaste : null;
    if (!parser || typeof parser.parseCapmPaste !== 'function') {
        if (typeof showToast === 'function') showToast('Parser CAPM niezaładowany.', 'error');
        return;
    }
    const text = ta?.value || '';
    if (!String(text).trim()) {
        if (status) {
            status.textContent = 'Pole wklejki jest puste.';
            status.style.color = 'var(--yellow)';
        }
        if (typeof showToast === 'function') showToast('Wklej najpierw cały output z Perplexity.', 'error');
        return;
    }
    const known = [];
    const liveHoldings = (typeof holdingsDb !== 'undefined' && Array.isArray(holdingsDb)) ? holdingsDb : (window.holdingsDb || []);
    liveHoldings.forEach((h) => { if (h?.ticker) known.push(h.ticker); });
    const parsed = parser.parseCapmPaste(text, { knownTickers: known });
    const summary = parser.summarizeParse(parsed);
    if (!summary.ok) {
        if (status) {
            status.textContent = 'Nie znalazłem Rf, MRP ani bet. Szukam etykiet Rf/MRP, tabeli z Beta albo bloku DASHBOARD_UPDATE.';
            status.style.color = 'var(--yellow)';
        }
        if (typeof showToast === 'function') showToast('Nie rozpoznałem danych CAPM w wklejce.', 'error');
        return;
    }

    if (parsed.rf != null) {
        const rfEl = document.getElementById('capmRfInput');
        if (rfEl) rfEl.value = parsed.rf.toFixed(2);
        if (typeof PortfolioSimulation !== 'undefined') {
            if (typeof PortfolioSimulation.setRiskFreeRate === 'function') PortfolioSimulation.setRiskFreeRate(parsed.rf);
            else PortfolioSimulation.RISK_FREE_RATE = parsed.rf;
        }
    }
    if (parsed.mrp != null) {
        const mrpEl = document.getElementById('capmMrpInput');
        if (mrpEl) mrpEl.value = parsed.mrp.toFixed(2);
        if (typeof PortfolioSimulation !== 'undefined') {
            if (typeof PortfolioSimulation.setMarketPremium === 'function') PortfolioSimulation.setMarketPremium(parsed.mrp);
            else PortfolioSimulation.MARKET_PREMIUM = parsed.mrp;
        }
    }
    window.userCustomBetas = window.userCustomBetas || {};
    Object.entries(parsed.betas || {}).forEach(([t, b]) => {
        window.userCustomBetas[t] = b;
    });
    applyBetasToSimulationEngine(window.userCustomBetas);

    Object.entries(parsed.horizons || {}).forEach(([yrs, rate]) => {
        localStorage.setItem(`expected_growth_${yrs}`, String(rate.toFixed(2)));
        const el = document.getElementById(`capmHorizon${yrs}Rate`);
        if (el) el.textContent = `${rate.toFixed(2)}%`;
        const btn = document.getElementById(`btnSimHorizon${yrs}`);
        if (btn) btn.textContent = `${yrs} lat (${rate.toFixed(1)}%)`;
    });

    persistCapmModelState();
    window.renderCapmModelTable();
    window.simStockCapmTouched = false;
    window._stockProjCacheKey = null;
    if (typeof calc === 'function') calc();

    if (status) {
        status.textContent = `Zastosowano: ${summary.label}`;
        status.style.color = 'var(--green)';
    }
    if (typeof showToast === 'function') {
        showToast(`Zaktualizowano model CAPM (${summary.label}).`, 'success');
    }
};

// [EXTRACTED to js/modules/llm_prompts.js] copyCapmPerplexityPromptWithTimeframe
// [EXTRACTED to js/modules/biedronka.js] INTERACTIVE BIEDRONKA SHOPPING BASKET & TEST PARAGONU ENGINE
// ===== DASHBOARD UTILITIES, DEBOUNCING, BACKUP JSON & KEYBOARD SHORTCUTS =====
window.debounce = function(func, delay = 150) {
    let timeout;
    return function(...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(this, args), delay);
    };
};

window.quickJumpTo = async function(elementId) {
    const el = document.getElementById(elementId);
    if (!el) return;
    const parentTab = el.closest('.main-tab-section');
    if (parentTab && typeof window.switchMainCategoryTab === 'function') {
        window.switchMainCategoryTab(parentTab.id, null, { scrollToTab: false });
    }
    let det = el.closest('details');
    while (det) {
        det.open = true;
        det = det.parentElement ? det.parentElement.closest('details') : null;
    }
    document.querySelectorAll('.quick-nav a').forEach(a => {
        a.classList.toggle('active', a.getAttribute('href') === `#${elementId}`);
    });
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            const rect = el.getBoundingClientRect();
            const topY = Math.max(0, rect.top + (window.scrollY || window.pageYOffset || 0) - 72);
            window.scrollTo({ top: topY, behavior: 'smooth' });
        });
    });
};

window.exportAppStateJson = async function() {
    try {
        if (!window._fullSnapshotsLoaded && window.location.protocol.startsWith('http') && typeof ensureFullSnapshots === 'function') {
            await ensureFullSnapshots();
        }
        const currentInputs = (typeof getInputs === 'function')
            ? sanitizeInputs({ ...(typeof LS === 'function' ? LS('inputs', {}) : {}), ...getInputs() })
            : (typeof LS === 'function' ? LS('inputs', {}) : {});
        const currentCashProfile = (typeof cashProfileFromInputs === 'function')
            ? cashProfileFromInputs(currentInputs)
            : (typeof LS === 'function' ? LS('cashProfile', {}) : {});

        const backupData = {
            version: "2026.09",
            exportDate: getWarsawIso(),
            inputs: currentInputs,
            cashProfile: currentCashProfile,
            snapshots: typeof getCachedSnapshots === 'function' ? getCachedSnapshots() : (typeof LS === 'function' ? sanitizeSnapshots(LS('snapshots', [])) : []),
            loanDb_v2: typeof LS === 'function' ? sanitizeLoanDb(LS('loanDb_v2', [])) : [],
            scholarshipDb: typeof LS === 'function' ? sanitizeScholarshipDb(LS('scholarshipDb', [])) : [],
            budgetDefaults: typeof LS === 'function' ? sanitizeBudgetDefaults(LS('budgetDefaults', {})) : {},
            budgetData_v2: typeof LS === 'function' ? sanitizeBudgetData(LS('budgetData_v2', {})) : {},
            taxOverrides: typeof LS === 'function' ? LS('taxOverrides', {}) : {},
            holdingsDb: window.holdingsDb || (typeof LS === 'function' ? sanitizeHoldings(LS('holdings', [])) : []),
            holdings: window.holdingsDb || (typeof LS === 'function' ? sanitizeHoldings(LS('holdings', [])) : []),
            livePrices: typeof LS === 'function' ? sanitizeLivePrices(LS('livePrices', {})) : {},
            valuationData: typeof LS === 'function' ? LS('valuationData', {}) : {},
            xtbCalibOffset: parseFloat(localStorage.getItem('xtb_calib_offset')) || 0,
            trCalibOffset: parseFloat(localStorage.getItem('tr_calib_offset')) || 0,
            userCustomBetas: window.userCustomBetas || {},
            biedronka_custom_basket_prices: (typeof window.getBiedronkaBasketItems === 'function' ? window.getBiedronkaBasketItems() : []),
            expected_growth_5: localStorage.getItem('expected_growth_5') || "5.50",
            expected_growth_10: localStorage.getItem('expected_growth_10') || "8.80",
            expected_growth_15: localStorage.getItem('expected_growth_15') || "9.80"
        };

        const jsonStr = JSON.stringify(backupData, null, 2);
        const blob = new Blob([jsonStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        
        const dateStr = todayStr();
        const a = document.createElement('a');
        a.href = url;
        a.download = `fable_dashboard_backup_${dateStr}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        if (typeof showToast === 'function') {
            showToast("Pobrano pełny backup dashboardu w pliku JSON!", "success");
        }
    } catch(e) {
        console.error("Error exporting app state:", e);
        if (typeof showToast === 'function') showToast("Błąd podczas eksportu kopii JSON.", "error");
    }
};

window.importAppStateJson = function(inputEl) {
    const file = inputEl?.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async function(e) {
        try {
            let text = e.target.result;
            if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
            const data = JSON.parse(text);
            if (!data) throw new Error("Plik JSON jest pusty.");

            const source = (data.data && typeof data.data === 'object') ? data.data : data;
            const patch = {};

            if (source.inputs) {
                const cleanInputs = sanitizeInputs(source.inputs);
                patch.inputs = cleanInputs;
                if (typeof SS === 'function') SS('inputs', cleanInputs);
                const prof = source.cashProfile || (typeof cashProfileFromInputs === 'function' ? cashProfileFromInputs(cleanInputs) : null);
                if (prof) {
                    patch.cashProfile = prof;
                    if (typeof SS === 'function') SS('cashProfile', prof);
                }
            } else if (source.cashProfile) {
                patch.cashProfile = source.cashProfile;
                if (typeof SS === 'function') SS('cashProfile', source.cashProfile);
            }

            if (source.loanDb_v2) {
                patch.loanDb_v2 = sanitizeLoanDb(source.loanDb_v2);
                if (typeof SS === 'function') SS('loanDb_v2', patch.loanDb_v2);
            }
            if (source.snapshots) {
                patch.snapshots = sanitizeSnapshots(source.snapshots);
                if (typeof SS === 'function') SS('snapshots', patch.snapshots);
            }
            if (source.scholarshipDb) {
                patch.scholarshipDb = sanitizeScholarshipDb(source.scholarshipDb);
                if (typeof SS === 'function') SS('scholarshipDb', patch.scholarshipDb);
            }
            if (source.budgetDefaults) {
                patch.budgetDefaults = sanitizeBudgetDefaults(source.budgetDefaults);
                if (typeof SS === 'function') SS('budgetDefaults', patch.budgetDefaults);
            }
            if (source.budgetData_v2) {
                patch.budgetData_v2 = sanitizeBudgetData(source.budgetData_v2);
                if (typeof SS === 'function') SS('budgetData_v2', patch.budgetData_v2);
            }
            if (source.taxOverrides) {
                patch.taxOverrides = source.taxOverrides;
                if (typeof SS === 'function') SS('taxOverrides', patch.taxOverrides);
            }

            const holdingsToRestore = source.holdingsDb || source.holdings || data.holdingsDb || data.holdings;
            if (Array.isArray(holdingsToRestore) && holdingsToRestore.length > 0) {
                const cleanHoldings = sanitizeHoldings(holdingsToRestore);
                window.holdingsDb = cleanHoldings;
                localStorage.setItem('holdingsDb', JSON.stringify(cleanHoldings));
                if (typeof SS === 'function') SS('holdings', cleanHoldings);
            }

            if (source.livePrices || data.livePrices) {
                if (typeof SS === 'function') SS('livePrices', sanitizeLivePrices(source.livePrices || data.livePrices));
            }
            if (source.valuationData || data.valuationData) {
                if (typeof SS === 'function') SS('valuationData', source.valuationData || data.valuationData);
            }
            if (source.xtbCalibOffset !== undefined || data.xtbCalibOffset !== undefined) {
                localStorage.setItem('xtb_calib_offset', parseFloat(source.xtbCalibOffset ?? data.xtbCalibOffset) || 0);
            }
            if (source.trCalibOffset !== undefined || data.trCalibOffset !== undefined) {
                localStorage.setItem('tr_calib_offset', parseFloat(source.trCalibOffset ?? data.trCalibOffset) || 0);
            }
            if (source.userCustomBetas || data.userCustomBetas) {
                window.userCustomBetas = source.userCustomBetas || data.userCustomBetas;
            }
            if (Array.isArray(source.biedronka_custom_basket_prices || data.biedronka_custom_basket_prices)) {
                localStorage.setItem('biedronka_custom_basket_prices', JSON.stringify(source.biedronka_custom_basket_prices || data.biedronka_custom_basket_prices));
            }
            if (source.expected_growth_5 || data.expected_growth_5) localStorage.setItem('expected_growth_5', source.expected_growth_5 || data.expected_growth_5);
            if (source.expected_growth_10 || data.expected_growth_10) localStorage.setItem('expected_growth_10', source.expected_growth_10 || data.expected_growth_10);
            if (source.expected_growth_15 || data.expected_growth_15) localStorage.setItem('expected_growth_15', source.expected_growth_15 || data.expected_growth_15);

            if (window.location.protocol.startsWith('http')) {
                if (Object.keys(patch).length > 0) {
                    await fetch('/api/app_state', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(patch),
                    });
                }
                if (Array.isArray(holdingsToRestore) && holdingsToRestore.length > 0) {
                    await fetch('/api/holdings', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ holdings: sanitizeHoldings(holdingsToRestore) }),
                    });
                }
            }

            if (typeof showToast === 'function') {
                showToast("Pomyślnie przywrócono pełny backup z pliku JSON! Odświeżam…", "success");
            }
            setTimeout(() => location.reload(), 400);
        } catch(err) {
            console.error("Error importing JSON backup:", err);
            if (typeof showToast === 'function') showToast("Błąd odczytu pliku backupu JSON: " + err.message, "error");
        } finally {
            if (inputEl) inputEl.value = '';
        }
    };
    reader.readAsText(file);
};

// Global Keyboard Shortcuts (Alt+1, Alt+2, Alt+3, Alt+4, Ctrl+S, Esc)
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        if (typeof closeSnapshotModal === 'function') closeSnapshotModal();
        if (typeof closeXtbAuditModal === 'function') closeXtbAuditModal();
        if (typeof closeGrowthModal === 'function') closeGrowthModal();
        if (typeof closeLoanEditModal === 'function') closeLoanEditModal();
        return;
    }
    if (e.altKey && e.key === '1') {
        e.preventDefault();
        window.quickJumpTo('summaryHero');
    } else if (e.altKey && e.key === '2') {
        e.preventDefault();
        window.quickJumpTo('holdingsCard');
    } else if (e.altKey && e.key === '3') {
        e.preventDefault();
        window.quickJumpTo('capmSummaryBadge');
    } else if (e.altKey && e.key === '4') {
        e.preventDefault();
        window.quickJumpTo('independentLifeCard');
    } else if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        const btnSave = document.getElementById('btnSaveChangesGlobal');
        if (btnSave && typeof window.saveAllChanges === 'function') {
            window.saveAllChanges(btnSave);
        }
    }
});

// Brave & Chromium optimization: blur number inputs on mouse wheel to prevent accidental value alterations while scrolling
document.addEventListener('wheel', (e) => {
    if (document.activeElement && document.activeElement.type === 'number') {
        document.activeElement.blur();
    }
}, { passive: true });

// Close modals when clicking outside dialog box
window.addEventListener('click', (e) => {
    const snapModal = document.getElementById('snapshotEditModal');
    if (snapModal && e.target === snapModal && typeof closeSnapshotModal === 'function') {
        closeSnapshotModal();
    }
    const xtbAuditModal = document.getElementById('xtbAuditModal');
    if (xtbAuditModal && e.target === xtbAuditModal && typeof closeXtbAuditModal === 'function') {
        closeXtbAuditModal();
    }
    const growthModal = document.getElementById('growthModal');
    if (growthModal && e.target === growthModal && typeof closeGrowthModal === 'function') {
        closeGrowthModal();
    }
});

