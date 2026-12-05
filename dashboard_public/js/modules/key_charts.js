/**
 * Zakladka "Najwazniejsze" - 4 proste wykresy (tylko odczyt).
 *
 * Zrodla danych (bez nowych obliczen NW / P&L, bez zapisu na serwer):
 *  - historia snapshotow: te same rekordy co w net_worth_backup/*.json
 *    (window._allRawSnapshots / LS('snapshots') z /api/app_state),
 *  - budzet miesieczny: LS('budgetData_v2') (wynik parsera Money Managera),
 *  - Bond kapital: getLoanValueAtDate - getLoanProfitAtDate (istniejace funkcje),
 *  - tech %: pole stocks[].tech jak w updateSectorWatchdog().
 * Ten modul NIGDY nie wywoluje persistAppStatePatch / POST /api/app_state.
 */
(function () {
    'use strict';
    var TAB_ID = 'tab-main-key';
    var BTN_ID = 'btn-tab-key';
    var charts = { nw: null, split: null, profit: null, month: null };
    var VALID_VIEWS = ['daily', 'weekly', 'monthly', 'yearly', 'ytd', 'all'];
    var VALID_NW_MODES = ['total', 'components', 'stocks', 'dadbond', 'pl', 'cash'];
    var NW_MODE_BUTTONS = [
        { id: 'total', label: 'Ca\u0142y portfel' },
        { id: 'components', label: 'Sk\u0142ad (Bond / Akcje / Got\u00f3wka)' },
        { id: 'stocks', label: 'Akcje (XTB + TR)' },
        { id: 'dadbond', label: 'Bond' },
        { id: 'pl', label: 'Zysk (P/L)' },
        { id: 'cash', label: 'Got\u00f3wka' }
    ];
    var VIEW_BUTTONS = [
        { id: 'daily', label: 'Dzienny' },
        { id: 'weekly', label: 'Tygodniowy' },
        { id: 'monthly', label: 'Miesi\u0119czny' },
        { id: 'yearly', label: 'Roczny' },
        { id: 'ytd', label: 'YTD' },
        { id: 'all', label: 'Ca\u0142o\u015b\u0107' }
    ];
    function loadView(key, fallback) {
        try {
            var v = localStorage.getItem('key_charts_view_' + key);
            if (VALID_VIEWS.indexOf(v) >= 0) return v;
        } catch (e) {}
        return fallback;
    }
    function loadNwMode() {
        try {
            var m = localStorage.getItem('key_charts_nw_mode');
            if (VALID_NW_MODES.indexOf(m) >= 0) return m;
        } catch (e) {}
        return 'total';
    }
    var nwMode = loadNwMode();
    var views = {
        nw: loadView('nw', 'monthly'),
        profit: loadView('profit', 'monthly'),
        month: loadView('month', 'monthly')
    };
    var lastSig = '';

    function isoWeekKey(iso) {
        var d = new Date(String(iso).slice(0, 10) + 'T12:00:00Z');
        if (!Number.isFinite(d.getTime())) return String(iso).slice(0, 10);
        var day = d.getUTCDay() || 7;
        d.setUTCDate(d.getUTCDate() + 4 - day);
        var yStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
        var wk = Math.ceil((((d - yStart) / 86400000) + 1) / 7);
        return d.getUTCFullYear() + '-W' + String(wk).padStart(2, '0');
    }

    function filterAndBucketSnaps(snaps, view, opts) {
        opts = opts || {};
        if (!snaps.length) return [];
        var latestMs = new Date(snaps[snaps.length - 1].date).getTime();
        var latestDate = new Date(latestMs);
        var cut = null;
        if (view === 'daily') cut = latestMs - 30 * 86400000;
        else if (view === 'weekly') cut = new Date(latestDate.getFullYear(), latestDate.getMonth() - 6, latestDate.getDate()).getTime();
        else if (view === 'monthly') cut = new Date(latestDate.getFullYear() - 1, latestDate.getMonth(), latestDate.getDate()).getTime();
        else if (view === 'ytd') cut = new Date(latestDate.getFullYear(), 0, 1).getTime();

        var rows = snaps.filter(function (s) { return cut === null || new Date(s.date).getTime() >= cut; });
        if (!rows.length) rows = snaps.slice(-1);

        var gran = view;
        if (view === 'ytd') gran = opts.denseYtd ? 'daily' : 'monthly';
        else if (view === 'all') gran = opts.denseAll ? 'daily' : 'monthly';

        if (gran === 'daily') {
            return rows.map(function (s) {
                var iso = String(s.date).slice(0, 10);
                return { key: iso, label: iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(2, 4), snap: s };
            });
        }
        var map = {};
        rows.forEach(function (s) {
            var iso = String(s.date).slice(0, 10);
            var k = gran === 'yearly' ? iso.slice(0, 4) : (gran === 'weekly' ? isoWeekKey(iso) : iso.slice(0, 7));
            map[k] = { key: k, snap: s };
        });
        return Object.keys(map).sort().map(function (k) {
            var item = map[k];
            var iso = String(item.snap.date).slice(0, 10);
            var lbl = gran === 'yearly' ? k : (gran === 'weekly' ? ('T.' + iso.slice(8, 10) + '.' + iso.slice(5, 7)) : (k.slice(5, 7) + '.' + k.slice(2, 4)));
            return { key: k, label: lbl, snap: item.snap };
        });
    }

    function viewBarHtml(chartKey) {
        return '<div class="kc-range" data-kc-chart="' + chartKey + '">'
            + VIEW_BUTTONS.map(function (b) {
                return '<button type="button" data-v="' + b.id + '">' + b.label + '</button>';
            }).join('')
            + '</div>';
    }
    function nwModeBarHtml() {
        return '<div class="kc-mode" id="kcNwMode">'
            + NW_MODE_BUTTONS.map(function (b) {
                return '<button type="button" data-m="' + b.id + '">' + b.label + '</button>';
            }).join('')
            + '</div>';
    }

    // ---------- format 1 234,56 zl ----------
    function num(n, dec) {
        if (dec === undefined) dec = 2;
        if (!Number.isFinite(n)) return '-';
        var neg = n < 0;
        var s = Math.abs(n).toFixed(dec);
        var parts = s.split('.');
        var int = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
        return (neg ? '-' : '') + int + (dec > 0 ? ',' + parts[1] : '');
    }
    function zl(n) { return num(n, 2) + '\u00a0z\u0142'; }
    function zl0(n) { return num(n, 0) + '\u00a0z\u0142'; }
    function pct(n) { return num(n, 1) + '%'; }
    function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

    // ---------- dane ----------
    // Pelna historia snapshotow i budzet czytamy wlasnym GET /api/app_state?snapshots=full
    // (te same rekordy co net_worth_backup/*.json). Tylko odczyt: wynik trzymamy w zmiennej
    // modulu, nie w localStorage i nie wysylamy z powrotem na serwer.
    var remote = null, remoteAt = 0, loading = null;
    function fetchRemote() {
        if (loading) return loading;
        if (!window.location.protocol.startsWith('http') || typeof fetch !== 'function') return Promise.resolve(null);
        var ts = Date.now();
        var pState = fetch('/api/app_state?snapshots=full&t=' + ts, { method: 'GET', cache: 'no-store' })
            .then(function (r) { return r.ok ? r.json() : null; })
            .catch(function () { return null; });
        loading = Promise.all([pState])
            .then(function (arr) {
                var d = arr[0];
                if (d && d.state && Array.isArray(d.state.snapshots)) {
                    remote = {
                        snaps: d.state.snapshots,
                        budget: (d.state.budgetData_v2 && typeof d.state.budgetData_v2 === 'object') ? d.state.budgetData_v2 : null
                    };
                    remoteAt = Date.now();
                    lastSig = '';
                }
                return remote;
            })
            .catch(function () { return null; })
            .then(function (x) { loading = null; render(false); return x; });
        return loading;
    }

    function getSnaps() {
        var src = [];
        try {
            src = (remote && remote.snaps && remote.snaps.length) ? remote.snaps : (window._allRawSnapshots && window._allRawSnapshots.length)
                ? window._allRawSnapshots
                : (typeof LS === 'function' ? LS('snapshots', []) : []);
        } catch (e) { src = []; }
        if (!Array.isArray(src)) return [];
        var rows = src.filter(function (s) { return s && s.date && Number.isFinite(Number(s.total)) && Number(s.total) > 0; })
            .slice()
            .sort(function (a, b) { return new Date(a.date) - new Date(b.date); });
        badInv = flagBadInvestment(rows);
        rawSnaps = rows;
        // ostatni snapshot z kazdego dnia
        var byDay = {};
        var goodByDay = {};
        rows.forEach(function (s) { var k = String(s.date).slice(0, 10); byDay[k] = s; if (invOk(s)) goodByDay[k] = s; });
        dayGood = goodByDay;
        return Object.keys(byDay).sort().map(function (k) { return byDay[k]; });
    }
    var rawSnaps = [];
    // Straznik wplat XTB: zapis, w ktorym investment ~ wartosc XTB (lub XTB + TR - sygnatura
    // bledu saveQuickAdjustXtb w app.js), a obaj najblizsi "zdrowi" sasiedzi roznia sie o > 5 000 zl,
    // traktujemy jako bledny i pomijamy na wykresach 1 i 3. Funkcja czysta - nie zmienia danych.
    var badInv = new Set();
    var dayGood = {};
    function flagBadInvestment(rows) {
        var cand = rows.map(function (s) {
            var inv = Number(s.investment) || 0, x = Number(s.xtb) || 0, tr = Number(s.tr) || 0;
            if (inv <= 0 || x <= 0) return false;
            return Math.abs(inv - x) < 0.01 * x || Math.abs(inv - (x + tr)) < 0.01 * x;
        });
        var bad = new Set();
        for (var i = 0; i < rows.length; i++) {
            if (!cand[i]) continue;
            var inv = Number(rows[i].investment) || 0, p = null, n = null, j;
            for (j = i - 1; j >= 0; j--) { if (!cand[j] && (Number(rows[j].investment) || 0) > 0) { p = Number(rows[j].investment); break; } }
            for (j = i + 1; j < rows.length; j++) { if (!cand[j] && (Number(rows[j].investment) || 0) > 0) { n = Number(rows[j].investment); break; } }
            var farP = p === null || Math.abs(inv - p) > 5000;
            var farN = n === null || Math.abs(inv - n) > 5000;
            if (farP && farN && (p !== null || n !== null)) bad.add(rows[i]);
        }
        return bad;
    }
    function invOk(s) { return !badInv.has(s); }
    function invSource(s) { if (invOk(s)) return s; return dayGood[String(s.date).slice(0, 10)] || null; }

    function newestWithStocks(snaps) {
        for (var i = snaps.length - 1; i >= 0; i--) {
            if (Array.isArray(snaps[i].stocks) && snaps[i].stocks.length) return snaps[i];
        }
        return null;
    }
    function nwNet(s) {
        if (typeof getSnapshotXtbFxFee === 'function' && typeof getSnapshotBelkaTax === 'function') {
            return (Number(s.total) || 0) - getSnapshotXtbFxFee(s) - getSnapshotBelkaTax(s);
        }
        if (Number.isFinite(Number(s.total_real)) && Number(s.total_real) > 0) return Number(s.total_real);
        return Number(s.total) - (Number(s.xtb_fx_fee) || 0) - (Number(s.belka_tax) || 0);
    }
    function computeAth(allSnaps, latest) {
        if (!latest) return null;
        var list = (Array.isArray(allSnaps) && allSnaps.length) ? allSnaps : [latest];
        var grossSnap = latest, grossVal = Number(latest.total) || 0;
        var netSnap = latest, netVal = nwNet(latest);
        list.forEach(function (s) {
            if (!s) return;
            var g = Number(s.total);
            if (Number.isFinite(g) && g >= grossVal) { grossVal = g; grossSnap = s; }
            var n = nwNet(s);
            if (Number.isFinite(n) && n >= netVal) { netVal = n; netSnap = s; }
        });
        var curGross = Number(latest.total) || 0;
        var curNet = nwNet(latest);
        var gapGross = Math.max(0, grossVal - curGross);
        var gapNet = Math.max(0, netVal - curNet);
        var drawdownGrossPct = grossVal > 0 ? (gapGross / grossVal) * 100 : 0;
        var drawdownNetPct = netVal > 0 ? (gapNet / netVal) * 100 : 0;
        var isAtAth = gapGross < 0.01;
        return {
            grossVal: grossVal,
            grossSnap: grossSnap,
            netVal: netVal,
            netSnap: netSnap,
            curGross: curGross,
            curNet: curNet,
            gapGross: gapGross,
            drawdownGrossPct: drawdownGrossPct,
            gapNet: gapNet,
            drawdownNetPct: drawdownNetPct,
            isAtAth: isAtAth
        };
    }
    function liquidCash(s) {
        var usd = Number(s.usdpln) || 1, eur = Number(s.eurpln) || 1;
        return (Number(s.cash) || 0) + (Number(s.cash_usd) || 0) * usd + (Number(s.cash_eur) || 0) * eur;
    }
    function dadBondPrincipal(s) {
        try {
            if (typeof getLoanValueAtDate !== 'function' || typeof getLoanProfitAtDate !== 'function') return null;
            var v = getLoanValueAtDate(s.date), p = getLoanProfitAtDate(s.date);
            if (!Number.isFinite(v) || !Number.isFinite(p) || v <= 0) return null;
            return v - p;
        } catch (e) { return null; }
    }
    function dadBondProfit(s) {
        try {
            if (typeof getLoanProfitAtDate !== 'function') return null;
            var p = getLoanProfitAtDate(s.date);
            return Number.isFinite(p) ? p : null;
        } catch (e) { return null; }
    }
    // Wplacony kapital = gotowka + Bond wplaty (bez odsetek) + XTB wplaty netto (snap.investment, Money Manager) + TR (brak danych o wplatach -> wartosc).
    function contributed(s) {
        var p = dadBondPrincipal(s);
        if (p === null) return null;
        var src = invSource(s);
        if (!src) return null;
        var inv = Number(src.investment) || 0;
        var xtb = Number(s.xtb) || 0;
        if (xtb > 0 && inv <= 0) return null;
        return liquidCash(s) + p + inv + (Number(s.tr) || 0);
    }
    function xtbProfit(s) {
        if (!invOk(s)) return null;
        var inv = Number(s.investment) || 0, xtb = Number(s.xtb) || 0;
        if (inv <= 0 || xtb <= 0) return null;
        return xtb - inv;
    }
    function techStats(s) {
        if (!s || !Array.isArray(s.stocks) || !s.stocks.length) return null;
        var t = 0, all = 0;
        s.stocks.forEach(function (st) { var v = Number(st.pln_value) || 0; all += v; if (st.tech) t += v; });
        if (all <= 0) return null;
        return { tech: t, total: all, pct: t / all * 100 };
    }
    var HEALTH_TICKERS = { CI: 1, LLY: 1, GSK: 1, ZTS: 1, UNH: 1, NVO: 1, BMY: 1, GILD: 1, HCA: 1, ABT: 1, PFE: 1, DVA: 1, IDXX: 1, BSX: 1, ELV: 1, CVS: 1 };
    function aiCapexStats(s) {
        if (!s || !Array.isArray(s.stocks) || !s.stocks.length) return null;
        var ai = 0, all = 0;
        s.stocks.forEach(function (st) {
            var v = Number(st.pln_value) || 0; all += v;
            var tk = String(st.ticker || '').toUpperCase();
            if (st.tech || tk === 'PWR') ai += v;
        });
        if (all <= 0) return null;
        return { ai: ai, total: all, pct: ai / all * 100 };
    }
    function healthStats(s) {
        if (!s || !Array.isArray(s.stocks) || !s.stocks.length) return null;
        var h = 0, all = 0;
        s.stocks.forEach(function (st) {
            var v = Number(st.pln_value) || 0; all += v;
            var tk = String(st.ticker || '').toUpperCase();
            var sec = String(st.sector || '').toLowerCase();
            if (st.health === true || HEALTH_TICKERS[tk] || sec.indexOf('health') >= 0 || sec.indexOf('zdrow') >= 0) h += v;
        });
        if (all <= 0) return null;
        return { health: h, total: all, pct: h / all * 100 };
    }
    function budgetMonthsAll() {
        // Tylko budgetData_v2 - bez danych z Money Manager (/api/mm_monthly), zgodnie z decyzja the owner.
        var b = {};
        if (remote && remote.budget) b = remote.budget;
        else { try { b = (typeof LS === 'function') ? LS('budgetData_v2', {}) : {}; } catch (e) { b = {}; } }
        if (!b || typeof b !== 'object') return [];
        var now = new Date();
        var curKey = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
        return Object.keys(b)
            .filter(function (k) {
                if (!/^\d{4}-\d{2}$/.test(k)) return false;
                // budgetData_v2 trzyma w biezacym miesiacu prognozowane wplywy,
                // wiec bez realizacji z MM biezacy miesiac wykluczamy z paska.
                return k < curKey;
            })
            .sort()
            .map(function (k) {
                var r = b[k];
                if (!r) return { key: k, income: null, expenses: null };
                var inc = (Number(r.renta) || 0) + (Number(r.stypendium) || 0) + (Number(r.otherIncome) || 0);
                return { key: k, income: Math.round(inc * 100) / 100, expenses: Math.round((Number(r.expenses) || 0) * 100) / 100 };
            });
    }

    function budgetForView(view) {
        var all = budgetMonthsAll();
        if (!all.length) return { rows: [], noteExtra: '' };
        var curYear = String(new Date().getFullYear());
        if (view === 'yearly') {
            var byY = {};
            all.forEach(function (r) {
                var y = r.key.slice(0, 4);
                if (!byY[y]) byY[y] = { label: y, income: 0, expenses: 0 };
                byY[y].income = Math.round((byY[y].income + (Number(r.income) || 0)) * 100) / 100;
                byY[y].expenses = Math.round((byY[y].expenses + (Number(r.expenses) || 0)) * 100) / 100;
            });
            return { rows: Object.keys(byY).sort().map(function (y) { return byY[y]; }), noteExtra: ' Suma roczna.' };
        }
        var sliced = all;
        var extra = '';
        if (view === 'daily') {
            sliced = all.slice(-3);
            extra = ' Pokazano ostatnie 3 miesi\u0105ce.';
        } else if (view === 'weekly') {
            sliced = all.slice(-6);
            extra = ' Pokazano ostatnie 6 miesi\u0119cy.';
        } else if (view === 'monthly') {
            sliced = all.slice(-12);
        } else if (view === 'ytd') {
            sliced = all.filter(function (r) { return r.key.slice(0, 4) === curYear; });
        }
        return {
            rows: sliced.map(function (r) {
                return { label: r.key.slice(5, 7) + '.' + r.key.slice(2, 4), income: r.income, expenses: r.expenses };
            }),
            noteExtra: extra
        };
    }

    // ---------- UI ----------
    function injectCss() {
        if (document.getElementById('keyChartsCss')) return;
        var css = ''
            + '.kc-more-wrap{display:none;gap:6px;flex-wrap:wrap;width:100%;}'
            + '.kc-more-wrap.open{display:flex;}'
            + '.kc-big{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:14px;}'
            + '.kc-big-item{background:var(--card-bg);border:1px solid var(--border);border-radius:12px;padding:12px 14px;}'
            + '.kc-big-head{display:flex;align-items:center;justify-content:space-between;gap:8px;}'
            + '.kc-big-label{font-size:.72rem;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;}'
            + '.kc-big-val{font-size:1.35rem;font-weight:700;color:var(--text);margin-top:2px;line-height:1.2;}'
            + '.kc-big-sub{font-size:.78rem;color:var(--muted);margin-top:2px;}'
            + '.kc-big-ath{font-size:.75rem;color:var(--muted);margin-top:6px;line-height:1.3;}'
            + '.kc-big-ath b{color:var(--text);font-weight:600;}'
            + '.kc-ath-wrap{position:relative;display:inline-flex;align-items:center;flex-shrink:0;}'
            + '.kc-ath-wrap:hover,.kc-ath-wrap:focus-within,.kc-ath-wrap.open{z-index:60;}'
            + '.kc-ath-btn{display:inline-flex;align-items:center;gap:4px;font:inherit;font-size:.7rem;font-weight:600;line-height:1;padding:4px 8px;border-radius:999px;cursor:pointer;border:1px solid rgba(239,68,68,.28);background:rgba(239,68,68,.12);color:var(--red);transition:background .15s ease,border-color .15s ease;}'
            + '.kc-ath-btn:hover,.kc-ath-btn:focus-visible{background:rgba(239,68,68,.2);border-color:rgba(239,68,68,.45);outline:none;}'
            + '.kc-ath-btn.is-ath{border-color:rgba(16,185,129,.3);background:rgba(16,185,129,.12);color:var(--green);}'
            + '.kc-ath-btn.is-ath:hover,.kc-ath-btn.is-ath:focus-visible{background:rgba(16,185,129,.22);border-color:rgba(16,185,129,.5);}'
            + '.kc-ath-tip{visibility:hidden;opacity:0;pointer-events:none;position:absolute;top:calc(100% + 6px);right:0;min-width:240px;max-width:min(300px,calc(100vw - 40px));padding:10px 12px;border-radius:10px;background:var(--bg,#09090b);border:1px solid var(--border);box-shadow:0 8px 24px rgba(0,0,0,.55);font-size:.75rem;line-height:1.45;color:var(--text);text-align:left;z-index:1000;transition:opacity .15s ease,visibility .15s ease;}'
            + '.kc-ath-wrap:hover .kc-ath-tip,.kc-ath-wrap:focus-within .kc-ath-tip,.kc-ath-wrap.open .kc-ath-tip{visibility:visible;opacity:1;pointer-events:auto;}'
            + '.kc-ath-tip-title{font-size:.66rem;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;font-weight:700;margin-bottom:6px;}'
            + '.kc-ath-tip-row{display:flex;justify-content:space-between;gap:10px;}'
            + '.kc-ath-tip-date{font-size:.7rem;color:var(--muted);margin-bottom:4px;}'
            + '.kc-ath-tip-sep{margin-top:6px;padding-top:6px;border-top:1px dashed rgba(255,255,255,.12);color:var(--muted);}'
            + '.kc-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;}'
            + '.kc-card{margin:0!important;}'
            + '.kc-card h2{font-size:1.05rem;margin-bottom:6px;}'
            + '.kc-help{font-size:.8rem;color:var(--muted);line-height:1.45;margin-top:8px;}'
            + '.kc-help b{color:var(--text);font-weight:600;}'
            + '.kc-controls{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;}'
            + '.kc-controls .kc-range{margin-bottom:0;}'
            + '.kc-mode{display:flex;gap:5px;flex-wrap:wrap;}'
            + '.kc-mode button{background:rgba(255,255,255,.03);border:1px solid var(--border);color:var(--muted);border-radius:8px;padding:4px 10px;font-size:.76rem;font-weight:500;cursor:pointer;transition:background .15s ease,border-color .15s ease,color .15s ease;}'
            + '.kc-mode button:hover{color:var(--text);border-color:rgba(255,255,255,.2);}'
            + '.kc-mode button.active{background:rgba(34,211,238,.16);border-color:rgba(34,211,238,.5);color:#fff;font-weight:600;}'
            + '.kc-nw-summary{display:flex;flex-wrap:wrap;gap:14px;margin:2px 0 8px;font-size:.8rem;color:var(--muted);}'
            + '.kc-nw-summary b{color:var(--text);}'
            + '.kc-range{display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px;}'
            + '.kc-range button{background:transparent;border:1px solid var(--border);color:var(--muted);border-radius:8px;padding:3px 9px;font-size:.74rem;cursor:pointer;}'
            + '.kc-range button.active{background:rgba(167,139,250,.2);border-color:rgba(167,139,250,.45);color:#fff;}'
            + '.kc-bar{position:relative;height:14px;border-radius:7px;background:rgba(255,255,255,.07);overflow:visible;margin:4px 0 2px;}'
            + '.kc-bar-fill{height:100%;border-radius:7px;}'
            + '.kc-bar-limit{position:absolute;top:-4px;bottom:-4px;width:2px;background:#ef4444;}'
            + '.kc-bar-row{margin-top:10px;font-size:.82rem;}'
            + '.kc-bar-head{display:flex;justify-content:space-between;gap:8px;}'
            + '.kc-nodata{color:var(--muted);font-style:italic;}'
            + '.kc-invest{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-top:6px;padding:8px 10px;border:1px solid rgba(16,185,129,.35);background:rgba(16,185,129,.08);border-radius:10px;}'
            + '.kc-invest-val{font-size:1.2rem;font-weight:700;color:var(--green);}'
            + '.kc-legend-note{font-size:.72rem;color:var(--muted);margin-top:4px;}'
            + '.kc-card-wide{grid-column:1 / -1;}'
            + '.kc-week-summary{display:flex;flex-wrap:wrap;gap:12px;margin:4px 0 10px;font-size:.82rem;color:var(--muted);}'
            + '.kc-week-summary b{color:var(--text);}'
            + '.kc-table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch;}'
            + '.kc-table{width:100%;border-collapse:collapse;font-size:.82rem;white-space:nowrap;}'
            + '.kc-table th,.kc-table td{padding:7px 10px;border-bottom:1px solid rgba(255,255,255,.06);text-align:right;}'
            + '.kc-table th:first-child,.kc-table td:first-child{text-align:left;}'
            + '.kc-table th{font-size:.72rem;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);font-weight:600;}'
            + '.kc-table tbody tr:hover{background:rgba(255,255,255,.03);}'
            + '.kc-table td.kc-pos{color:var(--green);font-weight:600;}'
            + '.kc-table td.kc-neg{color:var(--red);font-weight:600;}'
            + '.kc-table td.kc-zero{color:var(--muted);}'
            + '@media (max-width:1024px){.kc-big{grid-template-columns:repeat(2,minmax(0,1fr));}}'
            + '@media (max-width:860px){.kc-grid{grid-template-columns:1fr;}}'
            + '@media (max-width:600px){.kc-big{grid-template-columns:1fr;}.kc-big-val{font-size:1.25rem;}}';
        var el = document.createElement('style');
        el.id = 'keyChartsCss';
        el.textContent = css;
        document.head.appendChild(el);
    }

    function helpHtml() {
        return '';
    }

    function buildSection() {
        if (document.getElementById(TAB_ID)) return document.getElementById(TAB_ID);
        var overview = document.getElementById('tab-main-overview');
        if (!overview) return null;
        var sec = document.createElement('div');
        sec.id = TAB_ID;
        sec.className = 'main-tab-section';
        sec.innerHTML = ''
            + '<div class="kc-big" id="kcBig"></div>'
            + '<div class="kc-grid">'
            + '  <div class="card kc-card kc-card-wide" id="kcNwCard"><h2>1. Portfel w czasie</h2>'
            + '    <div class="kc-controls">'
            + '      ' + nwModeBarHtml()
            + '      ' + viewBarHtml('nw')
            + '    </div>'
            + '    <div class="kc-nw-summary" id="kcNwSummary"></div>'
            + '    <div id="kcNwChart" style="min-height:310px;"></div>'
            + '    <div class="kc-legend-note" id="kcNwNote"></div>'
            + '    <div id="kcNwHelp"></div>'
            + '  </div>'
            + '  <div class="card kc-card" id="kcSplitCard"><h2>2. Podzia\u0142 maj\u0105tku</h2>'
            + '    <div id="kcSplitChart" style="min-height:250px;"></div>'
            + '    <div id="kcBars"></div>'
            + helpHtml('ko\u0142o pokazuje, ile maj\u0105tku le\u017cy w Bond, w akcjach (XTB + Trade Republic) i w got\u00f3wce; paski pokazuj\u0105 udzia\u0142 Tech, klastra AI-Capex (Tech+PWR) i ochrony zdrowia w samych akcjach (Barbell Growth 2.0).',
                'je\u015bli pasek Tech przekracza 65% lub AI-Capex (Tech+PWR) przekracza 70%, nowa z\u0142ot\u00f3wka idzie spoza tech/AI (a przy zdrowiu powy\u017cej 25% spoza ochrony zdrowia).')
            + '  </div>'
            + '  <div class="card kc-card" id="kcMonthCard"><h2>3. Pieni\u0105dze w miesi\u0105cu</h2>'
            + '    ' + viewBarHtml('month')
            + '    <div id="kcMonthChart" style="min-height:260px;"></div>'
            + '    <div class="kc-invest"><span>Do zainwestowania teraz</span><span class="kc-invest-val" id="kcInvestVal">-</span></div>'
            + '    <div class="kc-legend-note" id="kcMonthNote"></div>'
            + helpHtml('zielone s\u0142upki to wp\u0142ywy (renta, stypendium, inne), czerwone to wydatki z Money Managera z ostatnich 12 miesi\u0119cy; liczba pod spodem to got\u00f3wka z najnowszego snapshotu minus bufor 0 z\u0142.',
                'czy zielony s\u0142upek jest wy\u017cszy od czerwonego w ka\u017cdym miesi\u0105cu; miesi\u0105c, w kt\u00f3rym wydatki przerastaj\u0105 wp\u0142ywy, zjada pieni\u0105dze na inwestycje.')
            + '  </div>'
            + '  <div class="card kc-card kc-card-wide" id="kcProfitCard"><h2>4. Zysk na akcjach w z\u0142</h2>'
            + '    ' + viewBarHtml('profit')
            + '    <div id="kcProfitChart" style="min-height:250px;"></div>'
            + '    <div class="kc-legend-note" id="kcProfitNote"></div>'
            + helpHtml('ka\u017cdy s\u0142upek to warto\u015b\u0107 konta XTB minus pieni\u0105dze netto wp\u0142acone na XTB (wg Money Managera) na koniec okresu, brutto przed podatkiem Belki.',
                'czy s\u0142upki rosn\u0105 i zostaj\u0105 nad zerem; por\u00f3wnaj tempo z Bond - je\u015bli akcje rosn\u0105 wolniej, ryzyko si\u0119 nie op\u0142aca.')
            + '  </div>'
            + '  <div class="card kc-card kc-card-wide" id="kcWeekCard"><h2>5. Ostatni tydzień historii snapshotów</h2>'
            + '    <div class="kc-week-summary" id="kcWeekSummary"></div>'
            + '    <div class="kc-table-wrap" id="kcWeekTable"></div>'
            + '    <div class="kc-legend-note" id="kcWeekNote"></div>'
            + helpHtml('ostatni zapis z każdego z ostatnich 7 dni (najnowszy na górze); zmiana d/d to różnica majątku brutto względem poprzedniego dnia ze snapshotem.',
                'czy większe zmiany wynikają z wyceny akcji, czy z ruchu gotówki oraz czy kolejne dni zapisują się regularnie.')
            + '  </div>'
            + '</div>';
        overview.parentNode.insertBefore(sec, overview);
        sec.querySelectorAll('#kcNwMode button').forEach(function (b) {
            b.addEventListener('click', function () {
                var m = b.getAttribute('data-m');
                if (VALID_NW_MODES.indexOf(m) >= 0) {
                    nwMode = m;
                    try { localStorage.setItem('key_charts_nw_mode', m); } catch (e) {}
                    lastSig = '';
                    render(true);
                }
            });
        });
        sec.querySelectorAll('.kc-range[data-kc-chart] button').forEach(function (b) {
            b.addEventListener('click', function () {
                var bar = b.closest('.kc-range');
                var ck = bar ? bar.getAttribute('data-kc-chart') : '';
                var v = b.getAttribute('data-v');
                if (ck && VALID_VIEWS.indexOf(v) >= 0) {
                    views[ck] = v;
                    try { localStorage.setItem('key_charts_view_' + ck, v); } catch (e) {}
                    lastSig = '';
                    render(true);
                }
            });
        });
        moveSnapHistory(sec);
        return sec;
    }

    function moveSnapHistory(sec) {
        var card = document.getElementById('snapHistoryCard');
        if (!card || !sec || card.parentNode === sec) return;
        sec.appendChild(card);
    }

    function buildNav() {
        var nav = document.querySelector('.main-tabs-nav');
        if (!nav || document.getElementById(BTN_ID)) return;
        var oldBtns = Array.prototype.slice.call(nav.querySelectorAll('.main-tab-btn'));
        var keyBtn = document.createElement('button');
        keyBtn.type = 'button';
        keyBtn.id = BTN_ID;
        keyBtn.className = 'main-tab-btn';
        keyBtn.setAttribute('role', 'tab');
        keyBtn.innerHTML = '<i class="ph ph-star"></i> Najwa\u017cniejsze';
        keyBtn.addEventListener('click', function () { window.switchMainCategoryTab(TAB_ID, keyBtn); });
        var moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.id = 'btn-tab-more';
        moreBtn.className = 'kc-more-btn main-tab-btn-more';
        moreBtn.style.cssText = 'background:transparent;border:1px solid var(--border);color:var(--muted);border-radius:10px;padding:8px 14px;cursor:pointer;font:inherit;font-size:.9rem;';
        moreBtn.innerHTML = '<i class="ph ph-dots-three"></i> Wi\u0119cej <i class="ph ph-caret-down"></i>';
        var wrap = document.createElement('div');
        wrap.className = 'kc-more-wrap';
        wrap.id = 'kcMoreWrap';
        oldBtns.forEach(function (b) { wrap.appendChild(b); });
        moreBtn.addEventListener('click', function () { wrap.classList.toggle('open'); });
        nav.insertBefore(keyBtn, nav.firstChild);
        nav.insertBefore(moreBtn, keyBtn.nextSibling);
        nav.appendChild(wrap);
        nav.style.flexWrap = 'wrap';
    }

    function styleActive(tabId) {
        var keyBtn = document.getElementById(BTN_ID);
        var wrap = document.getElementById('kcMoreWrap');
        var moreBtn = document.getElementById('btn-tab-more');
        var isKey = tabId === TAB_ID;
        if (keyBtn && isKey) {
            keyBtn.classList.add('active');
            keyBtn.setAttribute('aria-selected', 'true');
            keyBtn.style.background = 'rgba(167, 139, 250, 0.2)';
            keyBtn.style.borderColor = 'rgba(167, 139, 250, 0.4)';
            keyBtn.style.color = '#fff';
        }
        if (wrap && !isKey) wrap.classList.add('open');
        if (moreBtn) moreBtn.style.color = isKey ? 'var(--muted)' : '#fff';
    }

    // ---------- wykresy ----------
    var BASE = {
        chart: { background: 'transparent', foreColor: '#94a3b8', toolbar: { show: false }, zoom: { enabled: false }, fontFamily: 'Inter, sans-serif', animations: { enabled: false } },
        theme: { mode: 'dark' },
        grid: { borderColor: 'rgba(255,255,255,0.06)' },
        dataLabels: { enabled: false },
        legend: { position: 'top', horizontalAlign: 'left', fontSize: '12px' },
        tooltip: { theme: 'dark' }
    };
    function merge(a, b) { var o = {}; Object.keys(a).forEach(function (k) { o[k] = a[k]; }); Object.keys(b).forEach(function (k) { o[k] = b[k]; }); return o; }
    function draw(key, elId, opts) {
        var el = document.getElementById(elId);
        if (!el || typeof ApexCharts === 'undefined') return;
        if (charts[key]) { try { charts[key].destroy(); } catch (e) {} charts[key] = null; }
        el.innerHTML = '';
        charts[key] = new ApexCharts(el, opts);
        charts[key].render();
    }
    function yAxisZl() { return { labels: { formatter: function (v) { return Math.abs(v) >= 10000 ? num(v / 1000, 0) + ' tys.' : num(v, 0); } } }; }

    function athHtml(ath) {
        if (!ath) return { btn: '', mention: '' };
        var grossDateFull = ath.grossSnap ? fmtSnapDate(ath.grossSnap.date) : '';
        var grossDateShort = grossDateFull.slice(0, 10);
        var netDateFull = ath.netSnap ? fmtSnapDate(ath.netSnap.date) : '';
        var netSameDate = netDateFull === grossDateFull;
        var btnLabel = ath.isAtAth ? 'Na ATH' : ('ATH -' + pct(ath.drawdownGrossPct));
        var tipHtml = '<div class="kc-ath-tip-title">Szczyt majątku (ATH)</div>'
            + '<div class="kc-ath-tip-row"><span>ATH brutto:</span><b style="color:' + (ath.isAtAth ? 'var(--green)' : 'var(--text)') + '">' + esc(zl(ath.grossVal)) + '</b></div>'
            + (grossDateFull ? '<div class="kc-ath-tip-date">Data: ' + esc(grossDateFull) + '</div>' : '')
            + '<div class="kc-ath-tip-row"><span>ATH netto (Belka + FX XTB):</span><b>' + esc(zl(ath.netVal)) + '</b></div>'
            + (!netSameDate && netDateFull ? '<div class="kc-ath-tip-date">Data netto: ' + esc(netDateFull) + '</div>' : '')
            + '<div class="kc-ath-tip-sep">'
            + (ath.isAtAth
                ? '<span style="color:var(--green);">Jesteś na historycznym szczycie majątku brutto.</span>'
                : ('<div class="kc-ath-tip-row"><span>Teraz brutto:</span><span>' + esc(zl(ath.curGross)) + '</span></div>'
                    + '<div class="kc-ath-tip-row"><span>Do ATH brutto:</span><b style="color:var(--red);">-' + esc(zl(ath.gapGross)) + ' (-' + esc(pct(ath.drawdownGrossPct)) + ')</b></div>'
                    + (ath.gapNet >= 0.01 ? '<div class="kc-ath-tip-row"><span>Do ATH netto:</span><span style="color:var(--red);">-' + esc(zl(ath.gapNet)) + ' (-' + esc(pct(ath.drawdownNetPct)) + ')</span></div>' : '')))
            + '</div>';
        var btn = '<span class="kc-ath-wrap">'
            + '<button type="button" class="kc-ath-btn' + (ath.isAtAth ? ' is-ath' : '') + '" id="kcAthBtn" aria-expanded="false" aria-describedby="kcAthTip">'
            + '<i class="ph ph-trophy" aria-hidden="true"></i> ' + esc(btnLabel)
            + '</button>'
            + '<div class="kc-ath-tip" id="kcAthTip" role="tooltip">' + tipHtml + '</div>'
            + '</span>';
        var mention = '<div class="kc-big-ath">ATH: <b>' + esc(zl(ath.grossVal)) + '</b>'
            + (grossDateShort ? ' (' + esc(grossDateShort) + ')' : '')
            + (ath.isAtAth ? ' - nowy szczyt' : '')
            + '</div>';
        return { btn: btn, mention: mention };
    }

    function renderBig(latest, tStats, ath) {
        var el = document.getElementById('kcBig');
        if (!el) return;
        var xp = latest ? xtbProfit(latest) : null;
        var loanVal = latest ? (Number(latest.loan) || 0) : null;
        var loanP = latest ? dadBondProfit(latest) : null;
        var stocksVal = latest ? ((Number(latest.xtb) || 0) + (Number(latest.tr) || 0)) : null;
        var totVal = latest ? (Number(latest.total) || 0) : 0;
        var stocksDrag = (latest && totVal > 0) ? Math.max(0, totVal - nwNet(latest)) : 0;
        var stocksNetVal = stocksVal !== null ? Math.max(0, stocksVal - stocksDrag) : null;
        var xpNet = xp !== null ? (xp - stocksDrag) : null;
        var loanPct = (totVal > 0 && loanVal !== null) ? pct(loanVal / totVal * 100) : '-';
        var stocksPct = (totVal > 0 && stocksVal !== null) ? pct(stocksVal / totVal * 100) : '-';
        var athParts = athHtml(ath);
        el.innerHTML = ''
            + '<div class="kc-big-item"><div class="kc-big-head"><div class="kc-big-label">Majątek brutto (netto)</div>' + athParts.btn + '</div>'
            + '<div class="kc-big-val">' + (latest ? zl(totVal) : '-') + '</div>'
            + '<div class="kc-big-sub">(' + (latest ? zl(nwNet(latest)) + ' netto: Belka + FX XTB' : 'brak danych') + ')</div>'
            + athParts.mention + '</div>'
            + '<div class="kc-big-item"><div class="kc-big-label">Bond (' + loanPct + ')</div>'
            + '<div class="kc-big-val" style="color:#3b82f6;">' + (loanVal !== null ? zl(loanVal) : '-') + '</div>'
            + '<div class="kc-big-sub">' + (loanP !== null ? ('Odsetki: <b style="color:var(--green);">+' + esc(zl(loanP)) + '</b> (netto)') : 'bezpieczna noga barbell') + '</div></div>'
            + '<div class="kc-big-item"><div class="kc-big-label">Akcje XTB + TR brutto (' + stocksPct + ')</div>'
            + '<div class="kc-big-val" style="color:#a78bfa;">' + (stocksVal !== null ? zl(stocksVal) : '-') + '</div>'
            + '<div class="kc-big-sub">(' + (stocksNetVal !== null ? zl(stocksNetVal) + ' netto: Belka + FX XTB' : 'brak danych') + ')</div>'
            + '<div class="kc-big-sub">Zysk XTB brutto: <b style="color:' + (xp === null ? 'var(--muted)' : (xp >= 0 ? 'var(--green)' : 'var(--red)')) + '">' + (xp === null ? 'brak danych' : ((xp >= 0 ? '+' : '') + esc(zl(xp)))) + '</b>' + (xpNet !== null ? ' <span style="color:var(--muted);">(' + (xpNet >= 0 ? '+' : '') + esc(zl(xpNet)) + ' netto)</span>' : '') + '</div></div>'
            + '<div class="kc-big-item"><div class="kc-big-label">Tech w akcjach</div>'
            + '<div class="kc-big-val" style="color:' + (tStats ? (tStats.pct > 65 ? 'var(--red)' : 'var(--green)') : 'var(--muted)') + '">' + (tStats ? pct(tStats.pct) : 'brak danych') + '</div>'
            + '<div class="kc-big-sub">limit 65% (AI+PWR &le;70%)' + (tStats && tStats.pct > 65 ? ' - kupuj spoza tech' : '') + '</div></div>'
            + (latest ? '<div class="kc-legend-note" style="grid-column:1/-1;">Najnowszy snapshot: ' + esc(String(latest.date).replace('T', ' ').slice(0, 16)) + '</div>' : '');
        var athBtn = document.getElementById('kcAthBtn');
        if (athBtn) {
            athBtn.addEventListener('click', function (ev) {
                ev.stopPropagation();
                var wrap = athBtn.closest('.kc-ath-wrap');
                if (!wrap) return;
                var open = wrap.classList.toggle('open');
                athBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
            });
        }
    }

    function syncViewButtons(chartKey) {
        var v = views[chartKey];
        document.querySelectorAll('.kc-range[data-kc-chart="' + chartKey + '"] button').forEach(function (b) {
            b.classList.toggle('active', b.getAttribute('data-v') === v);
        });
    }

    function syncNwModeButtons() {
        document.querySelectorAll('#kcNwMode button').forEach(function (b) {
            b.classList.toggle('active', b.getAttribute('data-m') === nwMode);
        });
    }

    function r2(v) { return Math.round(v * 100) / 100; }

    function summaryDeltaSpan(label, firstVal, lastVal) {
        if (!Number.isFinite(firstVal) || !Number.isFinite(lastVal)) return '';
        var d = lastVal - firstVal;
        var fd = fmtDelta(d);
        var color = d > 0.005 ? 'var(--green)' : (d < -0.005 ? 'var(--red)' : 'var(--text)');
        return '<span>' + label + ': <b style="color:' + color + ';">' + esc(fd.text) + '</b></span>';
    }

    function renderNw(snaps) {
        var v = views.nw;
        syncNwModeButtons();
        syncViewButtons('nw');
        var buckets = filterAndBucketSnaps(snaps, v, { denseYtd: true, denseAll: true });
        var firstSnap = buckets.length ? buckets[0].snap : null;
        var lastSnap = buckets.length ? buckets[buckets.length - 1].snap : null;

        var series = [];
        var colors = [];
        var widths = [];
        var dashes = [];
        var noteText = '';
        var summaryHtml = '';
        var helpJak = '';
        var helpNaco = '';
        var annotations = {};

        if (nwMode === 'components') {
            var sLoan = [], sStocks = [], sCash = [];
            buckets.forEach(function (b) {
                var s = b.snap, t = new Date(s.date).getTime();
                sLoan.push([t, r2(Number(s.loan) || 0)]);
                sStocks.push([t, r2((Number(s.xtb) || 0) + (Number(s.tr) || 0))]);
                sCash.push([t, r2(liquidCash(s))]);
            });
            series = [
                { name: 'Bond', data: sLoan },
                { name: 'Akcje (XTB + TR)', data: sStocks },
                { name: 'Got\u00f3wka', data: sCash }
            ];
            colors = ['#3b82f6', '#a78bfa', '#10b981'];
            widths = [2.5, 2.5, 2];
            dashes = [0, 0, 0];
            if (lastSnap) {
                var lL = Number(lastSnap.loan) || 0, lS = (Number(lastSnap.xtb) || 0) + (Number(lastSnap.tr) || 0), lC = liquidCash(lastSnap);
                summaryHtml = '<span>Bond: <b>' + esc(zl(lL)) + '</b></span>'
                    + '<span>Akcje: <b>' + esc(zl(lS)) + '</b></span>'
                    + '<span>Got\u00f3wka: <b>' + esc(zl(lC)) + '</b></span>';
            }
            noteText = buckets.length + ' punkt\u00f3w. Warto\u015bci brutto ka\u017cdego r\u0119kawa portfela w czasie.';
            helpJak = 'trzy oddzielne linie: bezpieczna noga (Bond), noga wzrostowa (akcje XTB + TR) i wolna got\u00f3wka.';
            helpNaco = 'jak zmienia si\u0119 proporcja mi\u0119dzy Bond a akcjami i czy wolna got\u00f3wka nie le\u017cy zbyt d\u0142ugo bez pracy.';
        } else if (nwMode === 'stocks') {
            var eqVal = [], eqDep = [], missingEqDep = 0;
            buckets.forEach(function (b) {
                var s = b.snap, t = new Date(s.date).getTime();
                eqVal.push([t, r2((Number(s.xtb) || 0) + (Number(s.tr) || 0))]);
                var src = invSource(s);
                var inv = src ? (Number(src.investment) || 0) : 0;
                if (inv <= 0) { missingEqDep++; eqDep.push([t, null]); }
                else eqDep.push([t, r2(inv)]);
            });
            series = [
                { name: 'Akcje (XTB + TR)', data: eqVal },
                { name: 'Wp\u0142aty netto XTB', data: eqDep }
            ];
            colors = ['#a78bfa', '#f59e0b'];
            widths = [2.5, 2];
            dashes = [0, 5];
            if (lastSnap) {
                var curEq = (Number(lastSnap.xtb) || 0) + (Number(lastSnap.tr) || 0);
                var firstEq = firstSnap ? ((Number(firstSnap.xtb) || 0) + (Number(firstSnap.tr) || 0)) : null;
                var curXp = xtbProfit(lastSnap);
                summaryHtml = '<span>Warto\u015b\u0107 akcji: <b>' + esc(zl(curEq)) + '</b></span>'
                    + (curXp !== null ? ('<span>Zysk XTB: <b style="color:' + (curXp >= 0 ? 'var(--green)' : 'var(--red)') + ';">' + (curXp >= 0 ? '+' : '') + esc(zl(curXp)) + '</b></span>') : '')
                    + summaryDeltaSpan('Zmiana w okresie', firstEq, curEq);
            }
            noteText = buckets.length + ' punkt\u00f3w.' + (missingEqDep ? ' Brak danych o wp\u0142atach dla ' + missingEqDep + ' punkt\u00f3w.' : '') + ' Linia przerywana to wp\u0142aty netto na XTB (wg Money Managera).';
            helpJak = 'fioletowa linia to bie\u017c\u0105ca warto\u015b\u0107 akcji (XTB + TR), a przerywana to Twoje wp\u0142aty netto na XTB - odst\u0119p to zysk brutto na akcjach (razem z FX).';
            helpNaco = 'czy dystans mi\u0119dzy warto\u015bci\u0105 akcji a wp\u0142atami ro\u015bnie i jak szybko akcje odrabiaj\u0105 obsuni\u0119cia.';
        } else if (nwMode === 'dadbond') {
            var dbVal = [], dbPrin = [];
            buckets.forEach(function (b) {
                var s = b.snap, t = new Date(s.date).getTime();
                dbVal.push([t, r2(Number(s.loan) || 0)]);
                var p = dadBondPrincipal(s);
                dbPrin.push([t, p === null ? null : r2(p)]);
            });
            series = [
                { name: 'Bond warto\u015b\u0107', data: dbVal },
                { name: 'Wp\u0142acony kapita\u0142', data: dbPrin }
            ];
            colors = ['#3b82f6', '#f59e0b'];
            widths = [2.5, 2];
            dashes = [0, 5];
            if (lastSnap) {
                var curDb = Number(lastSnap.loan) || 0;
                var firstDb = firstSnap ? (Number(firstSnap.loan) || 0) : null;
                var curPr = dadBondPrincipal(lastSnap);
                var curInt = dadBondProfit(lastSnap);
                summaryHtml = '<span>Warto\u015b\u0107: <b>' + esc(zl(curDb)) + '</b></span>'
                    + (curPr !== null ? ('<span>Kapita\u0142: <b>' + esc(zl(curPr)) + '</b></span>') : '')
                    + (curInt !== null ? ('<span>Odsetki: <b style="color:var(--green);">+' + esc(zl(curInt)) + '</b></span>') : '')
                    + summaryDeltaSpan('Zmiana w okresie', firstDb, curDb);
            }
            noteText = buckets.length + ' punkt\u00f3w. Bond (bez podatku Belki).';
            helpJak = 'niebieska linia to pe\u0142na warto\u015b\u0107 Bond (kapita\u0142 + naros\u0142e odsetki), a przerywana to sam wp\u0142acony kapita\u0142.';
            helpNaco = 'sta\u0142y, przewidywalny wzrost odsetek niezale\u017cnie od waha\u0144 gie\u0142dy - to Twoja bezpieczna baza barbell.';
        } else if (nwMode === 'pl') {
            var plTot = [], plDb = [], plEq = [];
            buckets.forEach(function (b) {
                var s = b.snap, t = new Date(s.date).getTime();
                var dp = dadBondProfit(s);
                var g = invSource(s);
                var ep = g ? xtbProfit(g) : null;
                var tp = (dp !== null && ep !== null) ? (dp + ep) : null;
                plTot.push([t, tp === null ? null : r2(tp)]);
                plDb.push([t, dp === null ? null : r2(dp)]);
                plEq.push([t, ep === null ? null : r2(ep)]);
            });
            series = [
                { name: 'Zysk razem (Bond + XTB)', data: plTot },
                { name: 'Odsetki Bond', data: plDb },
                { name: 'Zysk na akcjach XTB', data: plEq }
            ];
            colors = ['#22d3ee', '#3b82f6', '#a78bfa'];
            widths = [3, 2, 2];
            dashes = [0, 0, 0];
            annotations = { yaxis: [{ y: 0, borderColor: 'rgba(255,255,255,0.28)', strokeDashArray: 4 }] };
            if (lastSnap) {
                var lDp = dadBondProfit(lastSnap);
                var lG = invSource(lastSnap);
                var lEp = lG ? xtbProfit(lG) : null;
                var lTp = (lDp !== null && lEp !== null) ? (lDp + lEp) : null;
                summaryHtml = (lTp !== null ? ('<span>Zysk razem: <b style="color:' + (lTp >= 0 ? 'var(--green)' : 'var(--red)') + ';">' + (lTp >= 0 ? '+' : '') + esc(zl(lTp)) + '</b></span>') : '')
                    + (lDp !== null ? ('<span>Bond: <b style="color:var(--green);">+' + esc(zl(lDp)) + '</b></span>') : '')
                    + (lEp !== null ? ('<span>Akcje XTB: <b style="color:' + (lEp >= 0 ? 'var(--green)' : 'var(--red)') + ';">' + (lEp >= 0 ? '+' : '') + esc(zl(lEp)) + '</b></span>') : '');
            }
            noteText = buckets.length + ' punkt\u00f3w. Sp\u00f3jna definicja na ca\u0142ej osi: odsetki Bond + (warto\u015b\u0107 XTB minus wp\u0142aty netto XTB, brutto razem z FX).';
            helpJak = 'turkusowa linia to ca\u0142kowity zarobek portfela (Bond + akcje XTB, brutto), rozbity na spokojne odsetki Bond i wynik akcji.';
            helpNaco = 'czy ca\u0142kowity zysk ro\u015bnie i jak du\u017c\u0105 cz\u0119\u015b\u0107 wyniku daje noga akcyjna w por\u00f3wnaniu do Bond.';
        } else if (nwMode === 'cash') {
            var cLine = [];
            buckets.forEach(function (b) {
                var s = b.snap, t = new Date(s.date).getTime();
                cLine.push([t, r2(liquidCash(s))]);
            });
            series = [{ name: 'Got\u00f3wka wolna', data: cLine }];
            colors = ['#10b981'];
            widths = [2.5];
            dashes = [0];
            if (lastSnap) {
                var curC = liquidCash(lastSnap);
                var firstC = firstSnap ? liquidCash(firstSnap) : null;
                summaryHtml = '<span>Got\u00f3wka teraz: <b>' + esc(zl(curC)) + '</b></span>'
                    + summaryDeltaSpan('Zmiana w okresie', firstC, curC);
            }
            noteText = buckets.length + ' punkt\u00f3w. Suma got\u00f3wki PLN + USD + EUR z najnowszego snapshotu dnia.';
            helpJak = 'poziom wolnej got\u00f3wki na kontach w czasie (bufor docelowy wg PRINCIPLES = 0 z\u0142).';
            helpNaco = 'czy got\u00f3wka po wp\u0142ywach regularnie trafia na inwestycje zamiast zbiera\u0107 si\u0119 na koncie.';
        } else {
            var gross = [], net = [], dep = [], missingDep = 0;
            buckets.forEach(function (b) {
                var s = b.snap;
                var t = new Date(s.date).getTime();
                gross.push([t, r2(Number(s.total))]);
                net.push([t, r2(nwNet(s))]);
                var c = contributed(s);
                if (c === null) missingDep++;
                dep.push([t, c === null ? null : r2(c)]);
            });
            series = [
                { name: 'Maj\u0105tek brutto', data: gross },
                { name: 'Maj\u0105tek netto (Belka + FX XTB)', data: net },
                { name: 'Wp\u0142acony kapita\u0142', data: dep }
            ];
            colors = ['#a78bfa', '#10b981', '#f59e0b'];
            widths = [2.5, 2, 2];
            dashes = [0, 0, 5];
            if (lastSnap) {
                var curG = Number(lastSnap.total) || 0;
                var firstG = firstSnap ? (Number(firstSnap.total) || 0) : null;
                summaryHtml = '<span>Brutto: <b>' + esc(zl(curG)) + '</b></span>'
                    + '<span>Netto: <b>' + esc(zl(nwNet(lastSnap))) + '</b></span>'
                    + summaryDeltaSpan('Zmiana w okresie', firstG, curG);
            }
            noteText = buckets.length + ' punkt\u00f3w.' + (badInv.size ? ' Pomini\u0119to ' + badInv.size + ' b\u0142\u0119dnych zapis\u00f3w wp\u0142at XTB.' : '') + (missingDep ? ' Brak danych o wp\u0142atach dla ' + missingDep + ' punkt\u00f3w.' : '') + ' Trade Republic liczony po warto\u015bci (brak danych o wp\u0142atach TR).';
            helpJak = 'g\u00f3rna linia to ca\u0142y maj\u0105tek brutto, \u015brodkowa to netto po podatku Belki (XTB bez IKE + TR) i prowizji FX XTB (0,5% USD/EUR, bez TR), a dolna to pieni\u0105dze, kt\u00f3re sam wp\u0142aci\u0142e\u015b (got\u00f3wka, wp\u0142aty do Bond i do XTB) - odst\u0119p mi\u0119dzy nimi to Tw\u00f3j zarobek.';
            helpNaco = 'czy odst\u0119p mi\u0119dzy lini\u0105 netto a lini\u0105 wp\u0142at ro\u015bnie z miesi\u0105ca na miesi\u0105c; je\u015bli maleje, Twoje pieni\u0105dze pracuj\u0105 gorzej ni\u017c zero.';
        }

        var sumEl = document.getElementById('kcNwSummary');
        if (sumEl) sumEl.innerHTML = summaryHtml;
        var note = document.getElementById('kcNwNote');
        if (note) note.textContent = noteText;
        var helpEl = document.getElementById('kcNwHelp');
        if (helpEl) helpEl.innerHTML = helpHtml(helpJak, helpNaco);

        draw('nw', 'kcNwChart', merge(BASE, {
            chart: merge(BASE.chart, { type: 'line', height: 310 }),
            series: series,
            colors: colors,
            stroke: { width: widths, curve: 'straight', dashArray: dashes },
            annotations: annotations,
            xaxis: { type: 'datetime', labels: { datetimeUTC: false } },
            yaxis: yAxisZl(),
            tooltip: { theme: 'dark', shared: true, x: { format: 'dd.MM.yyyy' }, y: { formatter: function (v) { return v === null || v === undefined ? 'brak danych' : zl(v); } } }
        }));
    }

    function renderSplit(latest, tStats) {
        if (!latest) return;
        var loan = Number(latest.loan) || 0;
        var stocks = (Number(latest.xtb) || 0) + (Number(latest.tr) || 0);
        var cash = liquidCash(latest);
        draw('split', 'kcSplitChart', merge(BASE, {
            chart: merge(BASE.chart, { type: 'donut', height: 250 }),
            series: [loan, stocks, cash].map(function (v) { return Math.round(v * 100) / 100; }),
            labels: ['Bond', 'Akcje (XTB + TR)', 'Got\u00f3wka'],
            colors: ['#3b82f6', '#a78bfa', '#10b981'],
            legend: { position: 'bottom', fontSize: '12px', formatter: function (name, o) { var v = o.w.globals.series[o.seriesIndex]; var tot = o.w.globals.seriesTotals.reduce(function (a, b) { return a + b; }, 0); return name + ': ' + zl0(v) + ' (' + pct(v / tot * 100) + ')'; } },
            stroke: { colors: ['#09090b'] },
            plotOptions: { pie: { donut: { size: '62%', labels: { show: true, total: { show: true, label: 'Razem', color: '#94a3b8', fontSize: '12px', formatter: function (w) { return zl0(w.globals.seriesTotals.reduce(function (a, b) { return a + b; }, 0)); } }, value: { fontSize: '15px', color: '#f8fafc', formatter: function (v) { return zl0(Number(v)); } } } } } },
            tooltip: { theme: 'dark', y: { formatter: function (v) { return zl(v); } } }
        }));
        var bars = document.getElementById('kcBars');
        if (!bars) return;
        var ai = aiCapexStats(latest);
        var h = healthStats(latest);
        function bar(label, p, limit, color, extra) {
            if (p === null) {
                return '<div class="kc-bar-row"><div class="kc-bar-head"><span>' + label + '</span><span class="kc-nodata">brak danych</span></div>'
                    + '<div class="kc-bar"><div class="kc-bar-limit" style="left:' + limit + '%;"></div></div>'
                    + (extra ? '<div class="kc-legend-note">' + extra + '</div>' : '') + '</div>';
            }
            var over = p > limit;
            return '<div class="kc-bar-row"><div class="kc-bar-head"><span>' + label + ' (limit ' + limit + '%)</span><span style="font-weight:700;color:' + (over ? 'var(--red)' : 'var(--green)') + '">' + pct(p) + '</span></div>'
                + '<div class="kc-bar"><div class="kc-bar-fill" style="width:' + Math.min(100, Math.max(0, p)) + '%;background:' + (over ? 'rgba(239,68,68,.75)' : color) + ';"></div><div class="kc-bar-limit" style="left:' + limit + '%;"></div></div>'
                + (extra ? '<div class="kc-legend-note">' + extra + '</div>' : '') + '</div>';
        }
        bars.innerHTML = bar('Tech w akcjach', tStats ? tStats.pct : null, 65, 'rgba(167,139,250,.75)', tStats ? 'Tech ' + zl(tStats.tech) + ' z ' + zl(tStats.total) + ' w pozycjach (Barbell Growth 2.0).' : '')
            + bar('Klaster AI-Capex (Tech+PWR)', ai ? ai.pct : null, 70, 'rgba(34,211,238,.75)', ai ? 'AI-Capex ' + zl(ai.ai) + ' z ' + zl(ai.total) + ' w pozycjach.' : '')
            + bar('Ochrona zdrowia w akcjach', h ? h.pct : null, 25, 'rgba(59,130,246,.75)', h ? 'Zdrowie (CI/LLY/...) ' + zl(h.health) + ' z ' + zl(h.total) + ' w pozycjach.' : '');
    }

    function renderProfit(snaps) {
        var v = views.profit;
        syncViewButtons('profit');
        var validSnaps = [];
        snaps.forEach(function (s) {
            var g = invSource(s);
            if (g && xtbProfit(g) !== null) validSnaps.push(g);
        });
        var buckets = filterAndBucketSnaps(validSnaps, v, { denseYtd: false, denseAll: false });
        var cats = buckets.map(function (b) { return b.label; });
        var xtb = buckets.map(function (b) { return Math.round(xtbProfit(b.snap) * 100) / 100; });
        var note = document.getElementById('kcProfitNote');
        if (note) note.textContent = 'XTB: ' + buckets.length + ' okres\u00f3w (ostatni snapshot z okresu).' + (badInv.size ? ' Pomini\u0119to ' + badInv.size + ' b\u0142\u0119dnych zapis\u00f3w wp\u0142at.' : '') + ' Trade Republic: brak danych o wp\u0142atach netto w snapshotach.';
        draw('profit', 'kcProfitChart', merge(BASE, {
            chart: merge(BASE.chart, { type: 'bar', height: 260 }),
            series: [{ name: 'XTB', data: xtb }],
            colors: ['#a78bfa'],
            plotOptions: { bar: { columnWidth: '65%', colors: { ranges: [{ from: -1e9, to: -0.001, color: '#ef4444' }] } } },
            xaxis: { categories: cats, labels: { rotate: -45, rotateAlways: true, hideOverlappingLabels: true, style: { fontSize: '10px' } } },
            yaxis: yAxisZl(),
            tooltip: { theme: 'dark', y: { formatter: function (val) { return val === null || val === undefined ? 'brak danych' : zl(val); } } }
        }));
    }

    function renderMonth(latest) {
        var v = views.month;
        syncViewButtons('month');
        var res = budgetForView(v);
        var m = res.rows;
        var cats = m.map(function (r) { return r.label; });
        var missing = m.filter(function (r) { return r.income === null; }).length;
        draw('month', 'kcMonthChart', merge(BASE, {
            chart: merge(BASE.chart, { type: 'bar', height: 260 }),
            series: [{ name: 'Wp\u0142ywy', data: m.map(function (r) { return r.income; }) }, { name: 'Wydatki', data: m.map(function (r) { return r.expenses; }) }],
            colors: ['#10b981', '#ef4444'],
            plotOptions: { bar: { columnWidth: '70%' } },
            xaxis: { categories: cats, labels: { rotate: -45, rotateAlways: true, hideOverlappingLabels: true, style: { fontSize: '10px' } } },
            yaxis: yAxisZl(),
            tooltip: { theme: 'dark', shared: true, intersect: false, y: { formatter: function (val) { return val === null || val === undefined ? 'brak danych' : zl(val); } } }
        }));
        var inv = document.getElementById('kcInvestVal');
        var bufor = 0; // PRINCIPLES 2026-10-19: bufor gotowkowy 0 PLN (jak updateWaterfallDisplay)
        if (inv) inv.textContent = latest ? zl(Math.max(0, liquidCash(latest) - bufor)) : 'brak danych';
        var note = document.getElementById('kcMonthNote');
        if (note) note.textContent = 'Wp\u0142ywy = renta + stypendium + inne przychody z budgetData_v2.' + res.noteExtra + (missing ? ' Brak danych dla ' + missing + ' okres\u00f3w.' : '');
    }

    function fmtDelta(v) {
        if (v === null || !Number.isFinite(v)) return { text: '-', cls: 'kc-zero' };
        var sign = v > 0.005 ? '+' : '';
        var cls = v > 0.005 ? 'kc-pos' : (v < -0.005 ? 'kc-neg' : 'kc-zero');
        return { text: sign + zl(v), cls: cls };
    }

    function fmtSnapDate(dateStr) {
        var s = String(dateStr || '').replace('T', ' ');
        var m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}:\d{2}))?/);
        if (!m) return esc(s.slice(0, 16));
        return m[3] + '.' + m[2] + '.' + m[1] + (m[4] ? ' ' + m[4] : '');
    }

    function renderWeekHistory(snaps) {
        var box = document.getElementById('kcWeekTable');
        var sumEl = document.getElementById('kcWeekSummary');
        var noteEl = document.getElementById('kcWeekNote');
        if (!box) return [];
        if (!snaps.length) {
            box.innerHTML = '<div class="kc-nodata">Brak snapshotów do wyświetlenia.</div>';
            if (sumEl) sumEl.innerHTML = '';
            if (noteEl) noteEl.textContent = '';
            return [];
        }
        var startIdx = Math.max(0, snaps.length - 7);
        var week = snaps.slice(startIdx);
        var first = week[0];
        var last = week[week.length - 1];
        if (sumEl) {
            var base = startIdx > 0 ? snaps[startIdx - 1] : first;
            var dGross = Number(last.total) - Number(base.total);
            var dNet = nwNet(last) - nwNet(base);
            var fg = fmtDelta(dGross);
            var fn = fmtDelta(dNet);
            var baseLabel = startIdx > 0 ? fmtSnapDate(base.date).slice(0, 10) : fmtSnapDate(first.date).slice(0, 10);
            sumEl.innerHTML = '<span>Okres: <b>' + esc(fmtSnapDate(first.date).slice(0, 10)) + ' - ' + esc(fmtSnapDate(last.date).slice(0, 10)) + '</b></span>'
                + '<span>Zmiana brutto (vs ' + esc(baseLabel) + '): <b style="color:' + (dGross > 0.005 ? 'var(--green)' : (dGross < -0.005 ? 'var(--red)' : 'var(--text)')) + '">' + esc(fg.text) + '</b></span>'
                + '<span>Zmiana netto: <b style="color:' + (dNet > 0.005 ? 'var(--green)' : (dNet < -0.005 ? 'var(--red)' : 'var(--text)')) + '">' + esc(fn.text) + '</b></span>';
        }
        var rowsHtml = '';
        for (var i = snaps.length - 1; i >= startIdx; i--) {
            var s = snaps[i];
            var prev = i > 0 ? snaps[i - 1] : null;
            var delta = prev ? (Number(s.total) - Number(prev.total)) : null;
            var fd = fmtDelta(delta);
            var stocksVal = (Number(s.xtb) || 0) + (Number(s.tr) || 0);
            var loanVal = Number(s.loan) || 0;
            var cashVal = liquidCash(s);
            rowsHtml += '<tr>'
                + '<td>' + esc(fmtSnapDate(s.date)) + '</td>'
                + '<td><b>' + esc(zl(Number(s.total))) + '</b></td>'
                + '<td>' + esc(zl(nwNet(s))) + '</td>'
                + '<td class="' + fd.cls + '">' + esc(fd.text) + '</td>'
                + '<td>' + esc(zl(stocksVal)) + '</td>'
                + '<td>' + esc(zl(loanVal)) + '</td>'
                + '<td>' + esc(zl(cashVal)) + '</td>'
                + '</tr>';
        }
        box.innerHTML = '<table class="kc-table"><thead><tr>'
            + '<th>Data</th><th>Majątek brutto</th><th>Netto (Belka + FX XTB)</th><th>Zmiana d/d</th><th>Akcje (XTB + TR)</th><th>Bond</th><th>Gotówka</th>'
            + '</tr></thead><tbody>' + rowsHtml + '</tbody></table>';
        if (noteEl) noteEl.textContent = 'Pokazano ' + week.length + ' ostatnich dni ze snapshotem (pełna historia i edycja: sekcja Historia majątku poniżej).';
        return week.slice().reverse();
    }

    function isActive() { var s = document.getElementById(TAB_ID); return !!(s && s.classList.contains('active')); }

    function render(force) {
        if (!isActive()) return false;
        var snaps = getSnaps();
        if (!snaps.length) return false;
        var latest = snaps[snaps.length - 1];
        var withStocks = newestWithStocks(snaps);
        var tStats = techStats(withStocks);
        var ath = computeAth(rawSnaps, latest);
        var depReady = contributed(latest) !== null;
        var sig = snaps.length + '|' + rawSnaps.length + '|' + latest.date + '|' + latest.total + '|' + latest.cash + '|' + (ath ? ath.grossVal : '') + '|' + nwMode + '|' + views.nw + '|' + views.profit + '|' + views.month + '|' + remoteAt + '|' + depReady;
        if (!force && sig === lastSig) return depReady;
        lastSig = sig;
        renderBig(latest, tStats, ath);
        renderNw(snaps);
        renderSplit(latest, tStats);
        renderProfit(snaps);
        renderMonth(latest);
        var weekSnaps = renderWeekHistory(snaps);
        window._keyChartsData = { latest: latest, ath: ath, tech: tStats, months: budgetMonthsAll().slice(-12), weekSnaps: weekSnaps, dep: contributed(latest), xtbProfit: xtbProfit(latest), dadPrincipal: dadBondPrincipal(latest), source: remote ? 'api_full' : 'local' };
        return depReady;
    }

    function scheduleRender() {
        var tries = 0;
        if (!remote || Date.now() - remoteAt > 5 * 60000) fetchRemote();
        (function tick() {
            if (render(false)) return;
            if (++tries < 40) setTimeout(tick, 750);
        })();
    }

    var defaultScrollPending = false;
    var defaultScrollCleanup = null;
    var defaultScrollTimer = null;

    function cancelDefaultScroll() {
        defaultScrollPending = false;
        if (defaultScrollTimer) { clearTimeout(defaultScrollTimer); defaultScrollTimer = null; }
        if (defaultScrollCleanup) { defaultScrollCleanup(); defaultScrollCleanup = null; }
    }

    function scrollToSnapHistory() {
        if (!defaultScrollPending || !isActive()) return;
        var card = document.getElementById('snapHistoryCard');
        if (!card) return;
        var rect = card.getBoundingClientRect();
        var topY = Math.max(0, rect.top + (window.scrollY || window.pageYOffset || 0) - 72);
        window.scrollTo({ top: topY, behavior: 'auto' });
        document.querySelectorAll('.quick-nav a').forEach(function (a) {
            a.classList.toggle('active', a.getAttribute('href') === '#snapHistoryCard');
        });
    }

    function startDefaultScroll() {
        if (window.location.hash && window.location.hash !== '#snapHistoryCard') return;
        defaultScrollPending = true;
        var events = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
        events.forEach(function (ev) { window.addEventListener(ev, cancelDefaultScroll, { passive: true, capture: true }); });
        var sec = document.getElementById(TAB_ID);
        var ro = null;
        if (sec && typeof ResizeObserver === 'function') {
            ro = new ResizeObserver(function () {
                if (!defaultScrollPending) return;
                requestAnimationFrame(scrollToSnapHistory);
            });
            ro.observe(sec);
        }
        defaultScrollCleanup = function () {
            events.forEach(function (ev) { window.removeEventListener(ev, cancelDefaultScroll, { capture: true }); });
            if (ro) { try { ro.disconnect(); } catch (e) {} ro = null; }
        };
        requestAnimationFrame(function () { requestAnimationFrame(scrollToSnapHistory); });
        defaultScrollTimer = setTimeout(cancelDefaultScroll, 3000);
    }

    function wrapSwitcher() {
        var orig = window.switchMainCategoryTab;
        if (typeof orig !== 'function' || orig._kcWrapped) return;
        var wrapped = function (tabId, btn, opts) {
            if (tabId && tabId !== TAB_ID) cancelDefaultScroll();
            var r = orig.apply(this, arguments);
            styleActive(tabId || 'tab-main-overview');
            if (tabId === TAB_ID) scheduleRender();
            else setTimeout(function () { try { window.dispatchEvent(new Event('resize')); } catch (e) {} }, 60);
            return r;
        };
        wrapped._kcWrapped = true;
        window.switchMainCategoryTab = wrapped;
    }

    function init() {
        injectCss();
        buildSection();
        buildNav();
        wrapSwitcher();
        var saved = null;
        try { saved = localStorage.getItem('active_main_tab'); } catch (e) {}
        styleActive(saved || TAB_ID);
        if (!saved || saved === TAB_ID) {
            var sec = document.getElementById(TAB_ID);
            document.querySelectorAll('.main-tab-section').forEach(function (s) { s.classList.toggle('active', s === sec); });
            document.querySelectorAll('.main-tab-btn').forEach(function (b) { if (b.id !== BTN_ID) { b.classList.remove('active'); b.style.background = 'transparent'; b.style.borderColor = 'transparent'; b.style.color = 'var(--muted)'; } });
            scheduleRender();
            if (typeof window.ensureTabLoaded === 'function') window.ensureTabLoaded(TAB_ID);
            startDefaultScroll();
        }
        setInterval(function () { if (document.visibilityState !== 'hidden' && isActive()) { if (Date.now() - remoteAt > 5 * 60000) fetchRemote(); else render(false); } }, 60000);
        document.addEventListener('click', function (ev) {
            var openWrap = document.querySelector('#kcBig .kc-ath-wrap.open');
            if (openWrap && !openWrap.contains(ev.target)) {
                openWrap.classList.remove('open');
                var b = openWrap.querySelector('.kc-ath-btn');
                if (b) b.setAttribute('aria-expanded', 'false');
            }
        });
        document.addEventListener('keydown', function (ev) {
            if (ev.key !== 'Escape') return;
            var openWrap = document.querySelector('#kcBig .kc-ath-wrap.open');
            if (openWrap) {
                openWrap.classList.remove('open');
                var b = openWrap.querySelector('.kc-ath-btn');
                if (b) { b.setAttribute('aria-expanded', 'false'); b.blur(); }
            }
        });
    }

    window.KeyCharts = { render: function () { lastSig = ''; return render(true); }, _num: num, _flagBadInvestment: flagBadInvestment, _computeAth: computeAth };
    // Skrypt jest "defer": wykonuje sie po app.min.js (switchMainCategoryTab juz istnieje),
    // ale przed DOMContentLoaded, wiec boot app.js przelacza zakladke juz przez wrapper.
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
