/* =========================================================================
   Income simulator: renta socjalna ("Rain" w Money Manager) + stypendium.
   Izolowany feature: brak zaleznosci od app.js poza opcjonalnym globalnym
   ensureXlsxLoaded() i globalnym ApexCharts. Wystawia tylko window.IncomeSim.
   ========================================================================= */
(function () {
    'use strict';

    var STORAGE_KEY = 'incomeSim_v1';
    var ACTUAL_START = '2024-01';
    var XLSX_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';

    var DEFAULT_SETTINGS = {
        rentaEnabled: true,
        rentaAmount: 1800.43,
        rentaEnd: '2028-10',
        higherAprSep: true,
        surcharge: 1625.43,
        schEnabled: true,
        schRate: '1500',
        schCustom: 1500,
        schMonths: [10, 11, 12, 1, 2, 3, 4, 5, 6],
        skreslenie: false,
        skreslenieFrom: '2027-02',
        horizon: '2030-12'
    };

    var state = {
        started: false,
        loading: false,
        loadedOnce: false,
        parsed: null,
        filename: '',
        charts: {},
        bound: false
    };

    /* ------------------------------- helpers ------------------------------ */

    function byId(id) {
        return document.getElementById(id);
    }

    function pad2(n) {
        return (n < 10 ? '0' : '') + n;
    }

    function ymd(y, m, d) {
        return String(y) + '-' + pad2(m) + '-' + pad2(d);
    }

    function round2(v) {
        return Math.round((Number(v) || 0) * 100) / 100;
    }

    function toNum(v, fallback) {
        var n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(',', '.'));
        return isFinite(n) ? n : fallback;
    }

    function validYm(v) {
        return (typeof v === 'string' && /^\d{4}-\d{2}$/.test(v)) ? v : null;
    }

    function ymIndex(ym) {
        var p = String(ym).split('-');
        return Number(p[0]) * 12 + (Number(p[1]) - 1);
    }

    function indexToYm(i) {
        return String(Math.floor(i / 12)) + '-' + pad2((i % 12) + 1);
    }

    function monthFromIndex(i) {
        return ((i % 12) + 12) % 12 + 1;
    }

    function monthOf(ym) {
        return Number(String(ym).split('-')[1]);
    }

    function currentYm() {
        var d = new Date();
        return String(d.getFullYear()) + '-' + pad2(d.getMonth() + 1);
    }

    var plnFmt = null;
    function formatPLN(v) {
        if (!plnFmt) {
            try {
                plnFmt = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            } catch (e) {
                plnFmt = null;
            }
        }
        var n = isFinite(v) ? Number(v) : 0;
        var txt = plnFmt ? plnFmt.format(n) : n.toFixed(2).replace('.', ',');
        return txt + ' zł';
    }

    function formatDatePL(iso) {
        var p = String(iso || '').split('-');
        if (p.length !== 3) return String(iso || '');
        return p[2] + '.' + p[1] + '.' + p[0];
    }

    /* ------------------------------- parsing ------------------------------ */

    function normHeader(v) {
        return String(v == null ? '' : v).trim().toLowerCase().replace(/\s*\/\s*/g, '/');
    }

    function findHeaderRow(rows) {
        var limit = Math.min(rows.length, 10);
        for (var i = 0; i < limit; i++) {
            var names = (rows[i] || []).map(normHeader);
            if (names.indexOf('date') >= 0 && names.indexOf('category') >= 0) return i;
        }
        return 0;
    }

    function buildColumnIndex(headerRow) {
        var idx = {};
        (headerRow || []).forEach(function (h, i) {
            var key = normHeader(h);
            if (key && !Object.prototype.hasOwnProperty.call(idx, key)) idx[key] = i;
        });
        return idx;
    }

    function toISODate(v) {
        if (v === null || v === undefined || v === '') return null;
        if (v instanceof Date) {
            if (isNaN(v.getTime())) return null;
            return ymd(v.getFullYear(), v.getMonth() + 1, v.getDate());
        }
        if (typeof v === 'number' && isFinite(v)) {
            var d = new Date((v - 25569) * 86400000);
            if (isNaN(d.getTime())) return null;
            return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
        }
        var s = String(v).trim();
        var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (m) return m[1] + '-' + m[2] + '-' + m[3];
        m = s.match(/^(\d{2})[./-](\d{2})[./-](\d{4})/);
        if (m) return m[3] + '-' + m[2] + '-' + m[1];
        if (/^\d{5}(?:\.\d+)?$/.test(s)) return toISODate(parseFloat(s));
        var d2 = new Date(s);
        if (!isNaN(d2.getTime())) return ymd(d2.getFullYear(), d2.getMonth() + 1, d2.getDate());
        return null;
    }

    /**
     * Pure function. `rows` = tablica tablic z arkusza MM (z wierszem naglowka).
     * Zwraca { rain, scholarship, monthly }.
     */
    function parseRows(rows) {
        var out = { rain: [], scholarship: [], monthly: {} };
        if (!Array.isArray(rows) || rows.length === 0) return out;

        var headerRow = findHeaderRow(rows);
        var idx = buildColumnIndex(rows[headerRow]);
        if (idx.date === undefined || idx.category === undefined) return out;

        var rain = [];
        var sch = [];

        for (var i = headerRow + 1; i < rows.length; i++) {
            var r = rows[i];
            if (!r || !r.length) continue;

            var iso = toISODate(r[idx.date]);
            if (!iso) continue;

            var cat = String(r[idx.category] == null ? '' : r[idx.category]).trim().toLowerCase();
            var isRain = cat === 'rain';
            var isSch = cat === 'scholarship';
            if (!isRain && !isSch) continue;

            var ie = idx['income/expense'] === undefined ? '' : String(r[idx['income/expense']] == null ? '' : r[idx['income/expense']]).trim().toLowerCase();
            if (ie.indexOf('income') < 0) continue;

            var amount = NaN;
            if (idx.pln !== undefined) amount = Number(r[idx.pln]);
            if (!isFinite(amount) && idx.amount !== undefined) amount = Number(r[idx.amount]);
            if (!isFinite(amount)) amount = 0;

            var rec = {
                date: iso,
                account: r[idx.account] === undefined || r[idx.account] === null ? '' : String(r[idx.account]).trim(),
                amount: round2(Math.abs(amount))
            };
            if (isRain) rain.push(rec);
            else sch.push(rec);
        }

        function byDateAsc(a, b) {
            return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0);
        }

        rain.sort(byDateAsc);
        sch.sort(byDateAsc);

        function addMonthly(rec, key) {
            var ym = rec.date.slice(0, 7);
            if (!out.monthly[ym]) out.monthly[ym] = { rain: 0, scholarship: 0 };
            out.monthly[ym][key] = round2(out.monthly[ym][key] + rec.amount);
        }

        rain.forEach(function (rec) { addMonthly(rec, 'rain'); });
        sch.forEach(function (rec) { addMonthly(rec, 'scholarship'); });

        out.rain = rain;
        out.scholarship = sch;
        return out;
    }

    /* ----------------------------- projection ----------------------------- */

    function normalizeSettings(s) {
        s = s || {};
        var d = DEFAULT_SETTINGS;
        var out = {};

        out.rentaEnabled = s.rentaEnabled === undefined ? d.rentaEnabled : !!s.rentaEnabled;
        out.rentaAmount = toNum(s.rentaAmount, d.rentaAmount);
        out.rentaEnd = validYm(s.rentaEnd) || d.rentaEnd;
        out.higherAprSep = s.higherAprSep === undefined ? d.higherAprSep : !!s.higherAprSep;
        out.surcharge = toNum(s.surcharge, d.surcharge);

        out.schEnabled = s.schEnabled === undefined ? d.schEnabled : !!s.schEnabled;
        out.schRate = (s.schRate === 'custom' || s.schRate === '1100' || s.schRate === '1500') ? s.schRate : d.schRate;
        out.schCustom = toNum(s.schCustom, d.schCustom);
        out.schMonths = Array.isArray(s.schMonths)
            ? s.schMonths.map(Number).filter(function (m) { return m >= 1 && m <= 12; })
            : d.schMonths.slice();

        out.skreslenie = s.skreslenie === undefined ? d.skreslenie : !!s.skreslenie;
        out.skreslenieFrom = validYm(s.skreslenieFrom) || d.skreslenieFrom;
        out.horizon = validYm(s.horizon) || d.horizon;
        return out;
    }

    function projectedRenta(s, mi, rentaEndIdx) {
        if (!s.rentaEnabled) return 0;
        if (mi > rentaEndIdx) return 0;
        var month = monthFromIndex(mi);
        var value = s.rentaAmount;
        if (s.higherAprSep && (month === 4 || month === 9)) value += s.surcharge;
        return round2(value);
    }

    function projectedScholarship(s, mi, skreslenieIdx) {
        if (!s.schEnabled) return 0;
        if (s.skreslenie && mi >= skreslenieIdx) return 0;
        if (s.schMonths.indexOf(monthFromIndex(mi)) < 0) return 0;
        var rate = s.schRate === 'custom' ? s.schCustom : parseFloat(s.schRate);
        return isFinite(rate) ? round2(rate) : 0;
    }

    /**
     * Pure function. Zwraca wspolna os miesiecy, serie actual/proj oraz
     * indeks pierwszego miesiaca projekcji (-1 gdy horyzont juz minal).
     * `mm` i `baseline.total` to aliasy zgodne z kontraktem Graph Studio
     * (mm = historyczne sumy z MM, baseline = 0 dla kazdego miesiaca).
     */
    function projectMonths(settings, actualMonthly, todayYYYYMM) {
        var s = normalizeSettings(settings);
        var am = actualMonthly || {};
        var today = validYm(todayYYYYMM) || currentYm();

        var startIdx = ymIndex(ACTUAL_START);
        var lastIdx = ymIndex(today);
        var horizonIdx = ymIndex(s.horizon);
        var endIdx = Math.max(horizonIdx, lastIdx);

        var result = {
            months: [],
            actual: { rain: [], sch: [] },
            proj: { rain: [], sch: [] },
            firstProjIdx: -1,
            mm: { rain: [], sch: [] },
            baseline: { total: [] }
        };
        if (endIdx < startIdx) return result;

        var i;
        for (i = startIdx; i <= endIdx; i++) result.months.push(indexToYm(i));

        var n = result.months.length;
        var lastActualIdx = lastIdx - startIdx;
        var rentaEndIdx = ymIndex(s.rentaEnd);
        var skreslenieIdx = ymIndex(s.skreslenieFrom);

        for (i = 0; i < n; i++) {
            var mi = startIdx + i;
            var ym = result.months[i];
            var bucket = am[ym] || null;

            var actualRain = bucket ? toNum(bucket.rain, 0) : 0;
            var actualSch = bucket ? toNum(bucket.scholarship, 0) : 0;

            result.actual.rain[i] = mi <= lastIdx ? round2(actualRain) : 0;
            result.actual.sch[i] = mi <= lastIdx ? round2(actualSch) : 0;
            result.proj.rain[i] = 0;
            result.proj.sch[i] = 0;

            if (mi > lastIdx && mi <= horizonIdx) {
                result.proj.rain[i] = projectedRenta(s, mi, rentaEndIdx);
                result.proj.sch[i] = projectedScholarship(s, mi, skreslenieIdx);
            }
        }

        // Biezacy miesiac bez zaksięgowanego wpisu = oczekiwana wyplata w projekcji.
        var currentIdx = lastIdx - startIdx;
        if (currentIdx >= 0 && currentIdx < n) {
            if (s.rentaEnabled && lastIdx <= rentaEndIdx && !(result.actual.rain[currentIdx] > 0)) {
                result.proj.rain[currentIdx] = projectedRenta(s, lastIdx, rentaEndIdx);
            }
            if (s.schEnabled && !(result.actual.sch[currentIdx] > 0)) {
                result.proj.sch[currentIdx] = projectedScholarship(s, lastIdx, skreslenieIdx);
            }
        }

        result.firstProjIdx = (lastIdx + 1 <= endIdx) ? (lastIdx + 1 - startIdx) : -1;
        result.mm = {
            rain: result.actual.rain.slice(),
            sch: result.actual.sch.slice()
        };
        result.baseline = {
            total: result.months.map(function () { return 0; })
        };
        return result;
    }

    /* ------------------------------ controls ------------------------------ */

    function isChecked(id) {
        var el = byId(id);
        return !!(el && el.checked);
    }

    function readSettings() {
        var months = [];
        for (var m = 1; m <= 12; m++) {
            if (isChecked('isim-sch-month-' + m)) months.push(m);
        }
        return normalizeSettings({
            rentaEnabled: isChecked('isim-renta-enabled'),
            rentaAmount: toNum(byId('isim-renta-amount') && byId('isim-renta-amount').value, DEFAULT_SETTINGS.rentaAmount),
            rentaEnd: byId('isim-renta-end') ? byId('isim-renta-end').value : DEFAULT_SETTINGS.rentaEnd,
            higherAprSep: isChecked('isim-renta-higher'),
            surcharge: toNum(byId('isim-renta-surcharge') && byId('isim-renta-surcharge').value, DEFAULT_SETTINGS.surcharge),
            schEnabled: isChecked('isim-sch-enabled'),
            schRate: byId('isim-sch-rate') ? byId('isim-sch-rate').value : DEFAULT_SETTINGS.schRate,
            schCustom: toNum(byId('isim-sch-custom') && byId('isim-sch-custom').value, DEFAULT_SETTINGS.schCustom),
            schMonths: months,
            skreslenie: isChecked('isim-skreslenie'),
            skreslenieFrom: byId('isim-skreslenie-from') ? byId('isim-skreslenie-from').value : DEFAULT_SETTINGS.skreslenieFrom,
            horizon: byId('isim-horizon') ? byId('isim-horizon').value : DEFAULT_SETTINGS.horizon
        });
    }

    function applySettings(settings) {
        var s = normalizeSettings(settings);

        function setChecked(id, value) {
            var el = byId(id);
            if (el) el.checked = !!value;
        }
        function setValue(id, value) {
            var el = byId(id);
            if (el) el.value = value;
        }

        setChecked('isim-renta-enabled', s.rentaEnabled);
        setValue('isim-renta-amount', s.rentaAmount);
        setValue('isim-renta-end', s.rentaEnd);
        setChecked('isim-renta-higher', s.higherAprSep);
        setValue('isim-renta-surcharge', s.surcharge);

        setChecked('isim-sch-enabled', s.schEnabled);
        setValue('isim-sch-rate', s.schRate);
        setValue('isim-sch-custom', s.schCustom);
        for (var m = 1; m <= 12; m++) setChecked('isim-sch-month-' + m, s.schMonths.indexOf(m) >= 0);
        setChecked('isim-skreslenie', s.skreslenie);
        setValue('isim-skreslenie-from', s.skreslenieFrom);

        setValue('isim-horizon', s.horizon);
    }

    function loadSavedSettings() {
        try {
            var raw = window.localStorage.getItem(STORAGE_KEY);
            if (!raw) return null;
            var parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object') return null;
            return normalizeSettings(parsed);
        } catch (e) {
            return null;
        }
    }

    function saveSettings(settings) {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
        } catch (e) { /* localStorage moze byc zablokowany - ignorujemy */ }
    }

    function toggleCustomAmount() {
        var rate = byId('isim-sch-rate');
        var custom = byId('isim-sch-custom');
        if (!custom) return;
        var customActive = !rate || rate.value === 'custom';
        custom.disabled = !customActive;
        custom.style.opacity = customActive ? '1' : '0.5';
    }

    /* ------------------------------ rendering ----------------------------- */

    function clearError() {
        var el = byId('isim-error');
        if (!el) return;
        el.textContent = '';
        el.style.display = 'none';
    }

    function showError(message) {
        var el = byId('isim-error');
        if (!el) return;
        el.textContent = message;
        el.style.display = 'block';
    }

    function setStatusText(text) {
        var el = byId('isim-status');
        if (el) el.textContent = text;
    }

    function updateStatus() {
        if (!state.parsed) {
            setStatusText('Nie wczytano danych MM.');
            return;
        }
        setStatusText(
            'Wczytano: ' + state.filename +
            ' · Rain: ' + state.parsed.rain.length + ' wpisów' +
            ' · Stypendium: ' + state.parsed.scholarship.length + ' wpisów'
        );
    }

    function setTile(id, value) {
        var el = byId(id);
        if (el) el.textContent = value;
    }

    function renderHistory(tbodyId, records, emptyText, color) {
        var tbody = byId(tbodyId);
        if (!tbody) return;
        tbody.textContent = '';

        if (!records.length) {
            var trEmpty = document.createElement('tr');
            var tdEmpty = document.createElement('td');
            tdEmpty.colSpan = 3;
            tdEmpty.style.color = 'var(--muted)';
            tdEmpty.style.padding = '8px 6px';
            tdEmpty.textContent = emptyText;
            trEmpty.appendChild(tdEmpty);
            tbody.appendChild(trEmpty);
            return;
        }

        var fragment = document.createDocumentFragment();
        records.forEach(function (rec) {
            var tr = document.createElement('tr');
            tr.style.borderBottom = '1px solid rgba(255,255,255,0.04)';

            var tdDate = document.createElement('td');
            tdDate.style.padding = '6px';
            tdDate.style.whiteSpace = 'nowrap';
            tdDate.textContent = formatDatePL(rec.date);

            var tdAcc = document.createElement('td');
            tdAcc.style.padding = '6px';
            tdAcc.style.color = 'var(--muted)';
            tdAcc.textContent = rec.account || '-';

            var tdAmt = document.createElement('td');
            tdAmt.style.padding = '6px';
            tdAmt.style.textAlign = 'right';
            tdAmt.style.fontWeight = '700';
            tdAmt.style.color = color;
            tdAmt.textContent = formatPLN(rec.amount);

            tr.appendChild(tdDate);
            tr.appendChild(tdAcc);
            tr.appendChild(tdAmt);
            fragment.appendChild(tr);
        });
        tbody.appendChild(fragment);
    }

    function chartAOptions(p) {
        var annotations = { xaxis: [] };
        var annIdx = p.firstProjIdx >= 0 ? cumulativeStartIndex(p) : -1;
        if (annIdx >= 0 && annIdx < p.months.length) {
            annotations.xaxis.push({
                x: p.months[annIdx],
                borderColor: '#94a3b8',
                strokeDashArray: 4,
                label: {
                    text: 'Projekcja',
                    style: {
                        color: '#e2e8f0',
                        background: 'rgba(15,23,42,0.85)',
                        fontSize: '10px'
                    }
                }
            });
        }

        return {
            chart: {
                type: 'bar',
                stacked: true,
                height: 340,
                background: 'transparent',
                foreColor: '#94a3b8',
                toolbar: { show: false },
                animations: { enabled: false },
                fontFamily: 'inherit'
            },
            theme: { mode: 'dark' },
            series: [
                { name: 'Renta (MM)', data: p.actual.rain.slice() },
                { name: 'Stypendium (MM)', data: p.actual.sch.slice() },
                { name: 'Renta (projekcja)', data: p.proj.rain.slice() },
                { name: 'Stypendium (projekcja)', data: p.proj.sch.slice() }
            ],
            colors: ['#06b6d4', '#a855f7', 'rgba(6,182,212,0.45)', 'rgba(168,85,247,0.45)'],
            plotOptions: { bar: { columnWidth: '68%', borderRadius: 2 } },
            dataLabels: { enabled: false },
            stroke: { width: 0 },
            legend: { show: true, position: 'top', horizontalAlign: 'left', fontSize: '11px', labels: { colors: '#94a3b8' } },
            xaxis: {
                categories: p.months.slice(),
                tickAmount: 12,
                labels: { rotate: -45, rotateAlways: false, trim: true, style: { fontSize: '9px', colors: '#94a3b8' } },
                axisBorder: { color: 'rgba(148,163,184,0.2)' },
                axisTicks: { color: 'rgba(148,163,184,0.2)' }
            },
            yaxis: {
                labels: { formatter: function (v) { return formatPLN(v); }, style: { fontSize: '9px', colors: '#94a3b8' } }
            },
            grid: { borderColor: 'rgba(148,163,184,0.12)', strokeDashArray: 3 },
            tooltip: {
                theme: 'dark',
                y: { formatter: function (v) { return formatPLN(v); } }
            },
            annotations: annotations,
            noData: { text: 'Brak danych' }
        };
    }

    function cumulativeStartIndex(p) {
        var start = p.firstProjIdx >= 0 ? p.firstProjIdx : p.months.length - 1;
        var curIdx = p.months.indexOf(currentYm());
        if (curIdx >= 0 && (p.proj.rain[curIdx] > 0 || p.proj.sch[curIdx] > 0)) {
            start = Math.min(start, curIdx);
        }
        if (start < 0) start = 0;
        return start;
    }

    function chartBOptions(p) {
        var start = cumulativeStartIndex(p);
        var categories = p.months.slice(start);
        var scenario = [];
        var baseline = [];
        var cumulative = 0;
        var i;

        for (i = start; i < p.months.length; i++) {
            cumulative = round2(cumulative + p.proj.rain[i] + p.proj.sch[i]);
            scenario.push(cumulative);
            baseline.push(0);
        }
        if (!categories.length) {
            categories = [p.months.length ? p.months[p.months.length - 1] : 'brak'];
            scenario = [0];
            baseline = [0];
        }

        return {
            chart: {
                type: 'area',
                height: 280,
                background: 'transparent',
                foreColor: '#94a3b8',
                toolbar: { show: false },
                animations: { enabled: false },
                fontFamily: 'inherit'
            },
            theme: { mode: 'dark' },
            series: [
                { name: 'Skumulowane: scenariusz', data: scenario },
                { name: 'Bazowo (0 zł)', data: baseline }
            ],
            colors: ['#22c55e', '#64748b'],
            stroke: { width: [2, 1], curve: 'smooth', dashArray: [0, 4] },
            fill: { type: ['gradient', 'solid'], opacity: [0.25, 0] },
            dataLabels: { enabled: false },
            legend: { show: true, position: 'top', horizontalAlign: 'left', fontSize: '11px', labels: { colors: '#94a3b8' } },
            xaxis: {
                categories: categories,
                tickAmount: 10,
                labels: { rotate: -45, trim: true, style: { fontSize: '9px', colors: '#94a3b8' } },
                axisBorder: { color: 'rgba(148,163,184,0.2)' },
                axisTicks: { color: 'rgba(148,163,184,0.2)' }
            },
            yaxis: {
                labels: { formatter: function (v) { return formatPLN(v); }, style: { fontSize: '9px', colors: '#94a3b8' } }
            },
            grid: { borderColor: 'rgba(148,163,184,0.12)', strokeDashArray: 3 },
            tooltip: {
                theme: 'dark',
                y: { formatter: function (v) { return formatPLN(v); } }
            },
            noData: { text: 'Brak danych' }
        };
    }

    function renderChart(key, containerId, options) {
        if (typeof window.ApexCharts === 'undefined') {
            showError('Brak biblioteki ApexCharts - wykresy nie mogą się wyrenderować.');
            return;
        }
        var el = byId(containerId);
        if (!el) return;

        if (state.charts[key]) {
            state.charts[key].updateOptions(options);
            return;
        }
        try {
            var chart = new window.ApexCharts(el, options);
            state.charts[key] = chart;
            chart.render();
        } catch (e) {
            delete state.charts[key];
            el.textContent = 'Nie udało się narysować wykresu.';
        }
    }

    /* ----------------------------- main compute --------------------------- */

    function recompute() {
        try {
            clearError();
            var settings = readSettings();
            saveSettings(settings);
            toggleCustomAmount();

            var parsed = state.parsed || { rain: [], scholarship: [], monthly: {} };
            var today = currentYm();
            var p = projectMonths(settings, parsed.monthly, today);
            state.lastProjection = p;
            if (typeof window !== 'undefined') {
                window._lastIncomeSimData = {
                    filename: state.filename,
                    parsed: parsed,
                    projection: p
                };
            }

            var rentaSum = 0;
            var schSum = 0;
            var i;
            for (i = 0; i < p.months.length; i++) {
                rentaSum += p.proj.rain[i];
                schSum += p.proj.sch[i];
            }
            rentaSum = round2(rentaSum);
            schSum = round2(schSum);
            var total = round2(rentaSum + schSum);

            var start = cumulativeStartIndex(p);
            var monthCount = Math.max(1, p.months.length - start);
            var avg = round2(total / monthCount);

            setTile('isim-tile-renta', formatPLN(rentaSum));
            setTile('isim-tile-sch', formatPLN(schSum));
            setTile('isim-tile-total', formatPLN(total));
            setTile('isim-tile-avg', formatPLN(avg));

            renderChart('monthly', 'isim-chart-monthly', chartAOptions(p));
            renderChart('cumulative', 'isim-chart-cumulative', chartBOptions(p));

            renderHistory('isim-rain-body', parsed.rain.slice().reverse(), 'Brak wpisów Rain w MM.', 'var(--cyan)');
            renderHistory('isim-sch-body', parsed.scholarship.slice().reverse(), 'Brak wpisów stypendium w MM.', 'var(--purple)');
            if (typeof window !== 'undefined' && window.GraphStudio && typeof window.GraphStudio.refreshSource === 'function') {
                window.GraphStudio.refreshSource('income_sim');
            }
        } catch (err) {
            showError('Błąd symulacji: ' + (err && err.message ? err.message : String(err)));
        }
    }

    /* ------------------------------- loading ------------------------------ */

    function ensureXlsxReady() {
        if (typeof window.XLSX !== 'undefined') return Promise.resolve();
        if (typeof window.ensureXlsxLoaded === 'function') {
            try {
                return Promise.resolve(window.ensureXlsxLoaded());
            } catch (e) { /* fallback nizej */ }
        }
        if (window.__isimXlsxPromise) return window.__isimXlsxPromise;

        window.__isimXlsxPromise = new Promise(function (resolve, reject) {
            var script = document.createElement('script');
            script.src = XLSX_CDN;
            script.async = true;
            script.onload = function () {
                if (typeof window.XLSX === 'undefined') reject(new Error('Biblioteka XLSX nie wczytała się poprawnie'));
                else resolve();
            };
            script.onerror = function () {
                reject(new Error('Nie udało się wczytać biblioteki XLSX z CDN'));
            };
            document.head.appendChild(script);
        });
        return window.__isimXlsxPromise;
    }

    function basename(path) {
        var parts = String(path).split('/');
        return parts[parts.length - 1] || String(path);
    }

    function fetchLatestMM() {
        var loadedFilename = '';

        return fetch('/api/latest_mm_filename?t=' + Date.now(), { cache: 'no-store' })
            .then(function (resp) {
                if (!resp.ok) throw new Error('API zwróciło HTTP ' + resp.status);
                return resp.json();
            })
            .then(function (api) {
                if (!api || api.success !== true || !api.filename) {
                    throw new Error((api && api.error) || 'Brak informacji o najnowszym eksporcie MM');
                }
                var filename = String(api.filename);
                if (!/^[\w./ -]+\.xlsx$/i.test(filename)) {
                    throw new Error('Nieprawidłowa nazwa pliku eksportu MM');
                }
                loadedFilename = basename(filename);
                return fetch(encodeURI(filename), { cache: 'no-store' });
            })
            .then(function (resp) {
                if (!resp.ok) throw new Error('Nie udało się pobrać pliku MM (HTTP ' + resp.status + ')');
                return resp.arrayBuffer();
            })
            .then(function (buffer) {
                var wb = window.XLSX.read(buffer, { type: 'array', cellDates: true });
                var sheetName = wb.SheetNames && wb.SheetNames[0];
                var ws = sheetName ? wb.Sheets[sheetName] : null;
                if (!ws) throw new Error('Eksport MM nie zawiera arkusza z danymi');
                var rows = window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: true });
                return { parsed: parseRows(rows), filename: loadedFilename };
            });
    }

    function loadData() {
        if (state.loading) return;
        state.loading = true;
        clearError();
        setStatusText('Wczytywanie danych z Money Managera...');

        ensureXlsxReady()
            .then(fetchLatestMM)
            .then(function (result) {
                state.parsed = result.parsed;
                state.filename = result.filename;
                state.loadedOnce = true;
                updateStatus();
                recompute();
            })
            .catch(function (err) {
                var detail = err && err.message ? err.message : String(err);
                showError('Nie udało się wczytać danych Money Managera: ' + detail);
                setStatusText('Błąd wczytywania danych MM.');
                recompute();
            })
            .then(function () {
                state.loading = false;
            });
    }

    /* ------------------------------- UI wiring ---------------------------- */

    function resetControls() {
        try {
            window.localStorage.removeItem(STORAGE_KEY);
        } catch (e) { /* ignorujemy */ }
        applySettings(normalizeSettings(DEFAULT_SETTINGS));
        toggleCustomAmount();
        recompute();
    }

    function keepTabVisible() {
        var button = document.querySelector('[onclick*="tab-income-sim"]');

        if (button) {
            button.addEventListener('click', function () {
                setTimeout(function () {
                    if (typeof window !== 'undefined' && window.dispatchEvent) {
                        window.dispatchEvent(new Event('resize'));
                    }
                }, 50);
            });
        }
    }

    function bindOnce() {
        if (state.bound) return;
        state.bound = true;

        var resetBtn = byId('isim-reset');
        if (resetBtn) resetBtn.addEventListener('click', resetControls);

        var refreshBtn = byId('isim-refresh');
        if (refreshBtn) refreshBtn.addEventListener('click', function () { init(true); });

        var rateSelect = byId('isim-sch-rate');
        if (rateSelect) rateSelect.addEventListener('change', toggleCustomAmount);

        keepTabVisible();
    }

    function init(force) {
        if (!byId('tab-income-sim')) return;

        bindOnce();

        if (!state.started) {
            var saved = loadSavedSettings();
            applySettings(saved || normalizeSettings(DEFAULT_SETTINGS));
            toggleCustomAmount();
            state.started = true;
        }

        if (state.loadedOnce && force !== true) {
            recompute();
            return;
        }

        loadData();
    }

    /* ------------------------------- exports ------------------------------ */

    if (typeof window !== 'undefined') {
        window.IncomeSim = {
            init: init,
            recompute: recompute,
            parseRows: parseRows,
            getProjectionData: function () { return state.lastProjection || null; }
        };
    }

    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('DOMContentLoaded', function () {
            var tab = byId('tab-income-sim');
            if (tab && tab.classList.contains('active')) init();
        });
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { parseRows: parseRows, projectMonths: projectMonths };
    }
})();
