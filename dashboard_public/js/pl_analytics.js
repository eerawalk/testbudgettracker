/**
 * P/L + Analytics panel: fetches /api/pl and renders overview, per-ticker,
 * analytics, and cash-flow tabs.
 */
(function (global) {
    'use strict';

    const esc = (global.DashboardUtils && global.DashboardUtils.escapeHtml)
        ? global.DashboardUtils.escapeHtml
        : (v) => String(v);

    let lastPayload = null;

    // --- Interactive P/L history chart (unrealized + realized + dividends) ---
    let plHistoryChart = null;
    let plHistorySnapshots = null;
    let plHistoryLoan = null;
    let plHistoryPoints = null;
    let plHistoryRange = 'all';
    let plHistoryLoading = false;
    // Points currently plotted (same order as series data) - tooltip needs them
    // to pair each gross value with its net-after-Belka equivalent.
    let plChartVisible = null;

    function fmtPln(n, digits) {
        const d = Number.isFinite(digits) ? digits : 2;
        const v = Number(n);
        if (!Number.isFinite(v)) return '--';
        return v.toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d }) + ' PLN';
    }

    function fmtSigned(n) {
        const v = Number(n);
        if (!Number.isFinite(v)) return '--';
        const sign = v > 0 ? '+' : '';
        return sign + v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function fmtPct(v, digits) {
        if (v === null || v === undefined || !Number.isFinite(Number(v))) return '--';
        const n = Number(v);
        const sign = n >= 0 ? '+' : '';
        return sign + (n * 100).toFixed(digits == null ? 2 : digits) + '%';
    }

    function colorClass(v) {
        const n = Number(v);
        if (!Number.isFinite(n) || n === 0) return '';
        return n > 0 ? 'text-green' : 'text-red';
    }

    function setText(id, text, cls) {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = text;
        if (cls !== undefined) el.className = cls;
    }

    global.switchPlEngineTab = function (tabId, btn) {
        document.querySelectorAll('#plEngineCard .tab-content').forEach((el) => el.classList.remove('active'));
        document.querySelectorAll('#plEngineCard .tab-btn').forEach((el) => el.classList.remove('active'));
        const target = document.getElementById(tabId);
        if (target) target.classList.add('active');
        if (btn) btn.classList.add('active');
        // ApexCharts rendered inside a hidden tab has zero width - resize when shown again.
        if (tabId === 'tab-pl-overview' && plHistoryChart) {
            requestAnimationFrame(() => {
                try { plHistoryChart.resize(); } catch (e) { /* ignore */ }
            });
        }
    };

    function renderOverview(data) {
        const tr = data.total_return || {};
        const cf = data.cash_flows || {};
        setText('plUnrealVal', fmtSigned(data.unrealized && data.unrealized.total), colorClass(data.unrealized && data.unrealized.total));
        setText('plRealVal', fmtSigned(data.realized && data.realized.total), colorClass(data.realized && data.realized.total));
        setText('plDivVal', fmtSigned(data.dividends && data.dividends.total), colorClass(data.dividends && data.dividends.total));
        setText('plTotalVal', fmtSigned(tr.pln), colorClass(tr.pln));
        const pct = tr.pct != null ? (Number(tr.pct) >= 0 ? '+' : '') + Number(tr.pct).toFixed(1) + '%' : '--';
        setText('plTotalSub', `na zainwestowane ${fmtPln(tr.invested)}  ·  ${pct}`);
        setText('plCfVal', fmtPln(cf.net_invested));
        setText('plCfSub', `wpłaty ${fmtPln(cf.deposits)}  ·  wypłaty ${fmtPln(cf.withdrawals)}`);
        setText('plXirrVal', fmtPct(tr.xirr), colorClass(tr.xirr));
        setText('plTwrVal', fmtPct(tr.twr), colorClass(tr.twr));

        const bySub = (data.unrealized && data.unrealized.by_subaccount) || {};
        const realSub = (data.realized && data.realized.by_subaccount) || {};
        const divSub = (data.dividends && data.dividends.by_subaccount) || {};
        const body = document.getElementById('plSubBody');
        if (body) {
            const keys = Array.from(new Set([
                ...Object.keys(bySub), ...Object.keys(realSub), ...Object.keys(divSub),
                ...Object.keys((cf.by_subaccount) || {}),
            ])).sort();
            body.innerHTML = keys.map((k) => {
                const u = bySub[k] || 0;
                const r = realSub[k] || 0;
                const d = divSub[k] || 0;
                const subInfo = (cf.by_subaccount || {})[k] || {};
                const inv = subInfo.net_invested || 0;
                const trTip = subInfo.transfers ? ` · transfery: ${fmtSigned(subInfo.transfers)}` : '';
                const tip = `Wpłaty: ${fmtSigned(subInfo.deposits || 0)} · wypłaty: ${fmtSigned(subInfo.withdrawals || 0)}${trTip}`;
                return `<tr>
                    <td>${esc(k)}</td>
                    <td class="${colorClass(u)}" style="text-align:right;">${fmtSigned(u)}</td>
                    <td class="${colorClass(r)}" style="text-align:right;">${fmtSigned(r)}</td>
                    <td class="${colorClass(d)}" style="text-align:right;">${fmtSigned(d)}</td>
                    <td class="${colorClass(u + r + d)}" style="text-align:right;font-weight:700;">${fmtSigned(u + r + d)}</td>
                    <td style="text-align:right;color:var(--muted);" title="${tip}">${fmtSigned(inv)}</td>
                </tr>`;
            }).join('') || '<tr><td colspan="6" style="color:var(--muted);">Brak danych</td></tr>';
        }
    }

    function renderPerTicker(data) {
        const body = document.getElementById('plTickerBody');
        if (!body) return;
        const rows = data.per_ticker || [];
        body.innerHTML = rows.map((r) => `<tr>
            <td style="font-weight:700;">${esc(r.ticker)}</td>
            <td style="text-align:right;">${Number(r.shares || 0).toFixed(4)}</td>
            <td style="text-align:right;">${r.avg_price != null ? Number(r.avg_price).toFixed(2) : '--'}</td>
            <td style="text-align:right;">${r.current_price != null ? Number(r.current_price).toFixed(2) : '--'}</td>
            <td class="${colorClass(r.unrealized_pln)}" style="text-align:right;">${fmtSigned(r.unrealized_pln)}</td>
            <td class="${colorClass(r.realized_pln)}" style="text-align:right;">${fmtSigned(r.realized_pln)}</td>
            <td class="${colorClass(r.dividends_pln)}" style="text-align:right;">${fmtSigned(r.dividends_pln)}</td>
            <td class="${colorClass(r.total_pln)}" style="text-align:right;font-weight:700;">${fmtSigned(r.total_pln)}</td>
            <td style="text-align:center;color:var(--muted);font-size:0.68rem;">${esc((r.subaccounts || []).join(', '))}</td>
        </tr>`).join('') || '<tr><td colspan="9" style="color:var(--muted);">Brak pozycji</td></tr>';
    }

    function renderAnalytics(data) {
        const bm = data.benchmark || {};
        const attr = data.attribution || {};
        const risk = data.risk || {};
        const conc = data.concentration || {};
        const rolling = data.rolling || {};
        setText('plBmSpy', fmtPct(bm.spy), colorClass(bm.spy));
        setText('plBmVwce', fmtPct(bm.vwce), colorClass(bm.vwce));
        setText('plBmQqq', fmtPct(bm.qqq), colorClass(bm.qqq));
        setText('plBmSpyPln', fmtPct(bm.spy_pln), colorClass(bm.spy_pln));
        setText('plAttrTech', fmtPct(attr.tech), colorClass(attr.tech));
        setText('plAttrNonTech', fmtPct(attr.non_tech), colorClass(attr.non_tech));
        setText('plAttrFx', fmtPct(attr.currency), colorClass(attr.currency));
        setText('plAttrSel', fmtPct(attr.selection), colorClass(attr.selection));
        setText('plRiskDd', fmtPct(risk.max_dd), colorClass(risk.max_dd));
        setText('plRiskVol', fmtPct(risk.vol), '');
        setText('plRiskSharpe', risk.sharpe != null ? Number(risk.sharpe).toFixed(2) : '--', '');
        setText('plConcHhi', conc.hhi != null ? Number(conc.hhi).toFixed(3) : '--');
        setText('plConcTop5', conc.top5_pct != null ? Number(conc.top5_pct).toFixed(1) + '%' : '--');
        setText('plConcTop10', conc.top10_pct != null ? Number(conc.top10_pct).toFixed(1) + '%' : '--');

        const rollBody = document.getElementById('plRollingBody');
        if (rollBody) {
            const order = ['1M', '3M', '6M', 'YTD', '1Y', '3Y', 'ALL'];
            rollBody.innerHTML = `<tr>${order.map((k) =>
                `<td style="text-align:center;" class="${colorClass(rolling[k])}">${fmtPct(rolling[k])}</td>`
            ).join('')}</tr>`;
        }

        const mismatches = (data.open_check || []).filter((r) => !r.ok);
        const alert = document.getElementById('plOpenCheck');
        if (alert) {
            if (!mismatches.length) {
                alert.style.display = 'none';
            } else {
                alert.style.display = 'block';
                alert.textContent = 'Open vs holdings: ' + mismatches.map((r) =>
                    `${r.subaccount} ${r.ticker} stmt=${r.statement_shares} hold=${r.holdings_shares}`
                ).join(' · ');
            }
        }
    }

    function renderCashFlows(data) {
        const timeline = ((data.cash_flows || {}).timeline) || [];
        const body = document.getElementById('plCashBody');
        if (!body) return;
        const interesting = timeline.filter((r) =>
            r.type === 'deposit' || r.type === 'withdrawal' || r.type === 'transfer'
            || r.type === 'dividend' || r.type === 'withholding_tax'
        );
        const recent = interesting.slice().reverse().slice(0, 80);
        body.innerHTML = recent.map((r) => `<tr>
            <td style="color:var(--muted);">${esc(r.date || '')}</td>
            <td>${esc(r.type || '')}</td>
            <td>${esc(r.ticker || '')}</td>
            <td class="${colorClass(r.amount_pln)}" style="text-align:right;">${fmtSigned(r.amount_pln)}</td>
            <td style="text-align:center;"><span class="badge" style="font-size:0.6rem;padding:2px 5px;background:rgba(255,255,255,0.08);border-radius:4px;color:var(--muted);">${esc(r.subaccount || '')}</span></td>
            <td style="color:var(--muted);font-size:0.68rem;max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(r.comment || '')}">${esc(r.comment || '')}</td>
        </tr>`).join('') || '<tr><td colspan="6" style="color:var(--muted);">Brak przepływów</td></tr>';
        setText('plCashCount', `${interesting.length} zdarzeń (pokazuję ${recent.length} najnowszych)`);
    }

    function renderSold(data) {
        const detail = (data.realized && data.realized.detail) || [];
        const profits = detail.filter((r) => r.realized_pln > 0);
        const losses  = detail.filter((r) => r.realized_pln <= 0);

        const sumP = profits.reduce((s, r) => s + r.realized_pln, 0);
        const sumL = losses.reduce((s, r) => s + r.realized_pln, 0);
        const total = sumP + sumL;

        // KPI bar
        const kpi = document.getElementById('plSoldKpi');
        if (kpi) {
            const belka = total > 0 ? total * 0.19 : 0;
            const netto = total - belka;
            kpi.innerHTML = `
              <div class="pl-kpi ${total >= 0 ? '' : ''}">
                <div class="pl-kpi-label">Suma zysk&oacute;w brutto</div>
                <div class="pl-kpi-val text-green">${fmtSigned(sumP)}</div>
              </div>
              <div class="pl-kpi">
                <div class="pl-kpi-label">Suma strat brutto</div>
                <div class="pl-kpi-val text-red">${fmtSigned(sumL)}</div>
              </div>
              <div class="pl-kpi pl-kpi-accent">
                <div class="pl-kpi-label">Wynik zrealizowany (brutto)</div>
                <div class="pl-kpi-val ${colorClass(total)}">${fmtSigned(total)}</div>
              </div>
              <div class="pl-kpi">
                <div class="pl-kpi-label">Podatek Belki (19%, est.)</div>
                <div class="pl-kpi-val text-red">${total > 0 ? '-' + fmtPln(belka) : 'brak'}</div>
              </div>
              <div class="pl-kpi">
                <div class="pl-kpi-label">Wynik netto (est.)</div>
                <div class="pl-kpi-val ${colorClass(netto)}">${fmtSigned(netto)}</div>
              </div>
              <div class="pl-kpi">
                <div class="pl-kpi-label">Walory / pozycje</div>
                <div class="pl-kpi-val">${profits.length} zysk / ${losses.length} strata</div>
              </div>`;
        }

        function buildTable(rows, containerId) {
            const tbody = document.getElementById(containerId);
            if (!tbody) return;
            if (!rows.length) {
                tbody.innerHTML = '<tr><td colspan="7" style="color:var(--muted);">Brak pozycji</td></tr>';
                return;
            }
            tbody.innerHTML = rows.map((r) => {
                const sign = r.realized_pln > 0 ? '+' : '';
                const cls  = r.realized_pln > 0 ? 'text-green' : 'text-red';
                const dateStr = (r.first_close && r.last_close && r.first_close !== r.last_close)
                    ? r.first_close + ' &ndash; ' + r.last_close
                    : (r.last_close || r.first_close || '--');
                const subs = (r.subaccounts || []).join(', ');
                return `<tr>
                    <td style="font-weight:700;">${esc(r.ticker)}</td>
                    <td style="color:var(--muted);font-size:0.75rem;">${esc(r.name || '')}</td>
                    <td class="${cls}" style="text-align:right;font-weight:700;">${sign}${r.realized_pln.toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2})}</td>
                    <td style="text-align:right;color:var(--muted);">${Number(r.volume_sold||0).toFixed(3)}</td>
                    <td style="text-align:center;font-size:0.68rem;color:var(--muted);">${r.trades || '--'}</td>
                    <td style="text-align:right;font-size:0.7rem;color:var(--muted);white-space:nowrap;">${dateStr}</td>
                    <td style="text-align:center;font-size:0.62rem;"><span class="badge" style="padding:2px 5px;background:rgba(255,255,255,0.08);border-radius:4px;color:var(--muted);">${esc(subs)}</span></td>
                </tr>`;
            }).join('');
        }

        buildTable(profits, 'plSoldProfitsBody');
        buildTable(losses,  'plSoldLossesBody');

        const profCount = document.getElementById('plSoldProfitCount');
        if (profCount) profCount.textContent = `(${profits.length} walor${profits.length === 1 ? '' : profits.length < 5 ? 'y' : 'ów'}, suma: +${sumP.toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2})} PLN)`;
        const lossCount = document.getElementById('plSoldLossCount');
        if (lossCount) lossCount.textContent = `(${losses.length} walor${losses.length === 1 ? '' : losses.length < 5 ? 'y' : 'ów'}, suma: ${sumL.toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2})} PLN)`;
    }

    // ===== P/L history chart =====

    function round2(v) {
        return Math.round(Number(v) * 100) / 100;
    }

    // Tax on profit only (Belka 19%, paid on realized gains; for open positions it is
    // the "what would be left after selling" estimate used by /api/pl).
    const BELKA_RATE = 0.19;

    function netAfterBelka(gross) {
        const g = Number(gross);
        if (!Number.isFinite(g)) return 0;
        return round2(g - (g > 0 ? g * BELKA_RATE : 0));
    }

    function dayMs(raw) {
        if (raw === null || raw === undefined || raw === '') return null;
        const s = String(raw).trim();
        const t = Date.parse(s.length <= 10 ? s + 'T00:00:00Z' : s);
        return Number.isFinite(t) ? t : null;
    }

    function fmtAxisPln(v) {
        const n = Number(v);
        if (!Number.isFinite(n)) return '';
        const abs = Math.abs(n);
        if (abs >= 1000000) return (n / 1000000).toFixed(1) + 'M';
        if (abs >= 10000) return (n / 1000).toFixed(0) + 'k';
        if (abs >= 1000) return (n / 1000).toFixed(1) + 'k';
        return n.toFixed(0);
    }

    function fmtPlPln(v) {
        const n = Number(v);
        if (!Number.isFinite(n)) return '--';
        return (n > 0 ? '+' : '') + n.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' PLN';
    }

    // Tooltip suffix: every series that has a gross value gets its net-as-well view.
    // Series order: 0 P/L razem, 1 Bond, 2 unrealized, 3 realized, 4 dywidendy.
    // Series 0-3 plot gross -> suffix is net; series 4 plots net -> suffix is gross.
    function plNetHint(seriesIndex, idx) {
        const p = plChartVisible && plChartVisible[idx];
        if (!p) return '';
        if (seriesIndex === 4) {
            const g = Number(p.dividendsGross);
            if (!Number.isFinite(g) || Math.abs(g - p.dividends) < 0.01) return '';
            return ` (brutto ${fmtPlPln(g)})`;
        }
        let gross = null;
        let net = null;
        if (seriesIndex === 0) { gross = p.total; net = p.totalNet; }
        else if (seriesIndex === 1) { gross = p.dadbond; net = p.dadbondNet; }
        else if (seriesIndex === 2) { gross = p.unrealized; net = p.unrealizedNet; }
        else if (seriesIndex === 3) { gross = p.realized; net = p.realizedNet; }
        if (gross === null || net === null || !Number.isFinite(gross) || !Number.isFinite(net)) return '';
        if (Math.abs(gross - net) < 0.01) return '';
        return ` (netto ${fmtPlPln(net)})`;
    }

    function dayKey(t) {
        const d = new Date(t);
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${d.getFullYear()}-${m}-${day}`;
    }

    function dayStartMs(key) {
        const [y, m, d] = key.split('-').map(Number);
        return new Date(y, m - 1, d).getTime();
    }

    // Calendar-day difference between two local-midnight timestamps (DST-safe),
    // matching app.js PortfolioSimulation.calendarDaysBetween.
    function calendarDaysBetween(t1, t2) {
        const a = new Date(t1);
        const b = new Date(t2);
        const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
        const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
        return Math.max(0, (ub - ua) / 86400000);
    }

    // Bond (private loan): same model as app.js calculateStrategy -
    // each operation compounds at inputs.loanRate since its date; P/L = value - principal.
    // isDividend deposits are interest credits (value only, no principal).
    function normalizeLoanOps(state) {
        const ops = state && Array.isArray(state.loanDb_v2) ? state.loanDb_v2 : [];
        const ratePct = Number((state && state.inputs && state.inputs.loanRate) || 7.0);
        return {
            rate: (Number.isFinite(ratePct) ? ratePct : 7.0) / 100,
            ops: ops
                .map((o) => {
                    const rawDay = dayMs(o && o.date);
                    return {
                        t: rawDay === null ? null : dayStartMs(dayKey(rawDay)),
                        amount: Number(o && o.amount),
                        sign: o && o.type === 'withdrawal' ? -1 : 1,
                        isDividend: !!(o && o.isDividend),
                    };
                })
                .filter((o) => o.t !== null && Number.isFinite(o.amount) && o.amount > 0),
        };
    }

    function dadBondPlAt(t, loan) {
        if (!loan || !loan.ops.length) return 0;
        let value = 0;
        let principal = 0;
        loan.ops.forEach((o) => {
            if (o.t > t) return;
            const years = calendarDaysBetween(o.t, t) / 365;
            const grown = o.amount * Math.pow(1 + loan.rate, years);
            value += o.sign * grown;
            if (!o.isDividend) principal += o.sign * o.amount;
        });
        return value - principal;
    }

    // Build one point per calendar day: realized + dividends summed per day,
    // unrealized = last snapshot of that day (carried forward between snapshots),
    // dadbond = accrued interest from loanDb_v2 at that date.
    function buildPlHistory(data, snapshots, loan) {
        const realizedByDay = new Map();
        (((data.realized || {}).timeline) || []).forEach((r) => {
            const t = dayMs(r.date);
            const v = Number(r.net_profit_pln);
            if (t === null || !Number.isFinite(v)) return;
            const k = dayKey(t);
            realizedByDay.set(k, (realizedByDay.get(k) || 0) + v);
        });

        const divByDay = new Map();
        const divGrossByDay = new Map();
        (((data.cash_flows || {}).timeline) || []).forEach((r) => {
            if (!r || (r.type !== 'dividend' && r.type !== 'withholding_tax')) return;
            const t = dayMs(r.date);
            const v = Number(r.amount_pln);
            if (t === null || !Number.isFinite(v)) return;
            const k = dayKey(t);
            divByDay.set(k, (divByDay.get(k) || 0) + v);
            // Gross dividend = payout before withholding; the tax row is negative.
            // Dividend corrections (negative rows) stay in, so gross - tax == net.
            if (r.type === 'dividend') {
                divGrossByDay.set(k, (divGrossByDay.get(k) || 0) + v);
            }
        });

        // Snapshots: keep the last one of each day (multiple intraday captures happen).
        const snapByDay = new Map();
        (snapshots || []).forEach((s) => {
            const t = dayMs(s && s.date);
            const v = Number(s && s.profit_pln);
            if (t === null || !Number.isFinite(v)) return;
            const k = dayKey(t);
            const prev = snapByDay.get(k);
            if (!prev || t >= prev.t) snapByDay.set(k, { t, v });
        });

        const days = new Set([...realizedByDay.keys(), ...divByDay.keys(), ...snapByDay.keys()]);
        if (!days.size) return [];

        const todayKey = dayKey(Date.now());
        if (!days.has(todayKey)) days.add(todayKey);

        // Keep one consistent unrealized P/L definition across the entire timeline:
        // snapshots store profit_pln (spot FX). Overwriting only the last day with
        // /api/pl's historical-cost-basis unrealized_total (which includes FX gain)
        // created a fake vertical jump on the final point. Fall back to liveUnreal
        // only when there are no snapshots at all.
        const liveUnreal = Number((data.unrealized || {}).total);
        const sortedDays = Array.from(days).sort();
        const lastDayKey = sortedDays[sortedDays.length - 1];

        let realizedCum = 0;
        let divCum = 0;
        let divGrossCum = 0;
        let unrealized = 0;
        const points = [];
        sortedDays.forEach((k) => {
            realizedCum += realizedByDay.get(k) || 0;
            divCum += divByDay.get(k) || 0;
            divGrossCum += divGrossByDay.get(k) || 0;
            if (snapByDay.has(k)) unrealized = snapByDay.get(k).v;
            else if (k === lastDayKey && !snapByDay.size && Number.isFinite(liveUnreal)) {
                unrealized = liveUnreal;
            }
            const t = dayStartMs(k);
            const dadbond = dadBondPlAt(t, loan);
            const equity = unrealized + realizedCum + divCum;
            // Bond is 7% netto (0% Belka tax).
            const dadbondNet = round2(dadbond);
            const unrealizedNet = netAfterBelka(unrealized);
            const realizedNet = netAfterBelka(realizedCum);
            points.push({
                date: k,
                t,
                dadbond: round2(dadbond),
                unrealized: round2(unrealized),
                realized: round2(realizedCum),
                dividends: round2(divCum),
                dividendsGross: round2(divGrossCum),
                equity: round2(equity),
                total: round2(equity + dadbond),
                dadbondNet,
                unrealizedNet,
                realizedNet,
                totalNet: round2(dadbondNet + unrealizedNet + realizedNet + divCum),
            });
        });
        return points;
    }

    function plRangeCutoff(range) {
        const now = new Date();
        if (range === '3m') return new Date(now.getFullYear(), now.getMonth() - 3, now.getDate()).getTime();
        if (range === '6m') return new Date(now.getFullYear(), now.getMonth() - 6, now.getDate()).getTime();
        if (range === '1y') return new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()).getTime();
        if (range === 'ytd') return new Date(now.getFullYear(), 0, 1).getTime();
        return null;
    }

    function renderPlHistoryChart() {
        const el = document.getElementById('plHistoryChart');
        const empty = document.getElementById('plHistoryEmpty');
        if (!el) return;
        if (typeof ApexCharts === 'undefined') {
            if (empty) empty.style.display = 'block';
            return;
        }

        const all = plHistoryPoints || [];
        const cutoff = plRangeCutoff(plHistoryRange);
        let visible = cutoff ? all.filter((p) => p.t >= cutoff) : all;
        // Keep the point right before the window so the line starts at the edge.
        if (cutoff && visible.length && all.indexOf(visible[0]) > 0) {
            visible = [all[all.indexOf(visible[0]) - 1]].concat(visible);
        }

        if (visible.length < 2) {
            if (empty) empty.style.display = 'block';
            if (plHistoryChart) el.style.display = 'none';
            return;
        }
        if (empty) empty.style.display = 'none';
        el.style.display = '';
        plChartVisible = visible;

        const series = [
            { name: 'P/L razem', data: visible.map((p) => [p.t, p.total]) },
            { name: 'Bond (odsetki)', data: visible.map((p) => [p.t, p.dadbond]) },
            { name: 'Akcje unrealized', data: visible.map((p) => [p.t, p.unrealized]) },
            { name: 'Akcje realized', data: visible.map((p) => [p.t, p.realized]) },
            { name: 'Dywidendy netto', data: visible.map((p) => [p.t, p.dividends]) },
        ];

        const options = {
            chart: {
                type: 'line',
                height: 340,
                background: 'transparent',
                fontFamily: 'Inter, sans-serif',
                foreColor: '#71717a',
                animations: { enabled: false },
                zoom: { enabled: true, type: 'x', autoScaleYaxis: true },
                toolbar: {
                    show: true,
                    tools: {
                        download: true,
                        selection: true,
                        zoom: true,
                        zoomin: true,
                        zoomout: true,
                        pan: true,
                        reset: true,
                    },
                },
            },
            theme: { mode: 'dark' },
            series: series,
            colors: ['#22d3ee', '#f472b6', '#10b981', '#a78bfa', '#fbbf24'],
            stroke: { curve: 'straight', width: [3, 2.4, 1.8, 1.8, 1.8] },
            markers: { size: 0, hover: { size: 5 } },
            dataLabels: { enabled: false },
            grid: { borderColor: 'rgba(255,255,255,0.05)', strokeDashArray: 4 },
            legend: {
                show: true,
                position: 'top',
                horizontalAlign: 'left',
                offsetY: 0,
                labels: { colors: '#a1a1aa' },
                onItemClick: { toggleDataSeries: true },
                onItemHover: { highlightDataSeries: true },
            },
            xaxis: {
                type: 'datetime',
                labels: { style: { colors: '#71717a', fontSize: '11px' }, datetimeUTC: false },
                tooltip: { enabled: false },
            },
            yaxis: {
                labels: {
                    formatter: (v) => fmtAxisPln(v),
                    style: { colors: '#71717a', fontSize: '11px' },
                },
                forceNiceScale: true,
            },
            annotations: {
                yaxis: [{
                    y: 0,
                    borderColor: 'rgba(255,255,255,0.22)',
                    strokeDashArray: 4,
                }],
            },
            tooltip: {
                theme: 'dark',
                shared: true,
                intersect: false,
                x: { format: 'dd MMM yyyy' },
                y: {
                    formatter: (v, opts) => fmtPlPln(v) + plNetHint(opts && opts.seriesIndex, opts && opts.dataPointIndex),
                },
            },
            noData: { text: 'Brak danych', style: { color: '#71717a', fontSize: '13px' } },
        };

        if (plHistoryChart) {
            try {
                plHistoryChart.updateOptions(options, false, false, true);
                return;
            } catch (e) {
                try { plHistoryChart.destroy(); } catch (e2) { /* ignore */ }
                plHistoryChart = null;
            }
        }
        plHistoryChart = new ApexCharts(el, options);
        plHistoryChart.render();
    }

    global.setPlChartRange = function (range) {
        plHistoryRange = ['3m', '6m', 'ytd', '1y', 'all'].indexOf(range) >= 0 ? range : 'all';
        document.querySelectorAll('#plEngineCard [data-plrange]').forEach((btn) => {
            btn.classList.toggle('active', btn.getAttribute('data-plrange') === plHistoryRange);
        });
        try { localStorage.setItem('pl_chart_range', plHistoryRange); } catch (e) { /* ignore */ }
        renderPlHistoryChart();
    };

    let plNeedsFullRender = false;

    function isAnalyticsTabActive() {
        if (typeof document === 'undefined') return true;
        const tab = document.getElementById('tab-main-analytics');
        return !!(tab && tab.classList.contains('active'));
    }

    async function loadPlHistory(data, force) {
        if (plHistoryLoading) return;
        if (!plHistorySnapshots || force) {
            plHistoryLoading = true;
            try {
                if (String(global.location.protocol).startsWith('http')) {
                    if (typeof global.ensureFullSnapshots === 'function') {
                        const snaps = await global.ensureFullSnapshots();
                        plHistorySnapshots = Array.isArray(snaps) ? snaps : [];
                        const cachedState = global._lastFullAppState || {
                            loanDb_v2: typeof global.LS === 'function' ? global.LS('loanDb_v2', []) : [],
                            inputs: typeof global.LS === 'function' ? global.LS('inputs', {}) : {},
                        };
                        plHistoryLoan = normalizeLoanOps(cachedState);
                    } else {
                        const fetchJson = (global.DashboardUtils && global.DashboardUtils.fetchJson)
                            ? global.DashboardUtils.fetchJson
                            : async (url) => (await fetch(url)).json();
                        const res = await fetchJson('/api/app_state?snapshots=full&t=' + Date.now(), {}, 20000);
                        const snaps = res && res.state && res.state.snapshots;
                        plHistorySnapshots = Array.isArray(snaps) ? snaps : [];
                        plHistoryLoan = normalizeLoanOps(res && res.state);
                    }
                } else {
                    plHistorySnapshots = [];
                    plHistoryLoan = normalizeLoanOps(null);
                }
            } catch (err) {
                console.warn('P/L history snapshots failed:', err);
                plHistorySnapshots = [];
                plHistoryLoan = normalizeLoanOps(null);
            } finally {
                plHistoryLoading = false;
            }
        }

        plHistoryPoints = buildPlHistory(data, plHistorySnapshots, plHistoryLoan);
        const sub = document.getElementById('plHistorySub');
        const diffEl = document.getElementById('plHistoryDiff');
        if (sub) {
            if (!plHistoryPoints.length) {
                sub.textContent = 'brak danych';
            } else {
                const last = plHistoryPoints[plHistoryPoints.length - 1];
                const first = plHistoryPoints[0];
                const d0 = new Date(first.t);
                const d1 = new Date(last.t);
                const fmtD = (d) => d.toLocaleDateString('pl-PL', { day: '2-digit', month: 'short', year: '2-digit' });
                sub.textContent = `${fmtD(d0)} - ${fmtD(d1)} · razem ${fmtPlPln(last.total)} = Bond ${fmtSigned(last.dadbond)} + akcje ${fmtSigned(last.equity)} (unreal. ${fmtSigned(last.unrealized)}, real. ${fmtSigned(last.realized)}, dyw. ${fmtSigned(last.dividends)})`;
            }
        }
        const kpiTotal = Number((data.total_return || {}).pln);
        const lastPt = plHistoryPoints.length ? plHistoryPoints[plHistoryPoints.length - 1] : null;
        const diff = Number.isFinite(kpiTotal) && lastPt ? kpiTotal - lastPt.equity : 0;
        const diffMsg = Math.abs(diff) >= 1
            ? `KONFLIKT danych: KPI "Total return" (${fmtPlPln(kpiTotal)}) vs akcje na wykresie (${fmtPlPln(lastPt.equity)}) = ${fmtPlPln(diff)} - snapshot liczy koszt z holdings, /api/pl z wyciągów.`
            : '';
        global._lastPlHistoryDiff = diffMsg;
        if (diffEl) {
            if (diffMsg) {
                diffEl.textContent = diffMsg;
                diffEl.style.display = 'block';
            } else {
                diffEl.textContent = '';
                diffEl.style.display = 'none';
            }
        }
        renderPlHistoryChart();
        if (global.GraphStudio && typeof global.GraphStudio.refreshSource === 'function') {
            global.GraphStudio.refreshSource('pl');
        }
    }

    function renderAll(data, force) {
        lastPayload = data;
        plNeedsFullRender = false;
        renderOverview(data);
        renderPerTicker(data);
        renderAnalytics(data);
        renderCashFlows(data);
        renderSold(data);
        loadPlHistory(data, !!force);
        const status = document.getElementById('plEngineStatus');
        if (status) {
            const asOf = (data.as_of || '').replace('T', ' ').replace('Z', ' UTC');
            status.textContent = asOf ? `as of ${asOf}` : 'LIVE';
        }
    }

    let plAnalyticsInFlight = false;
    async function loadPlAnalytics(force, opts) {
        opts = opts || {};
        const summaryOnly = !force && (!!opts.summaryOnly || !isAnalyticsTabActive());
        if (!force && (plAnalyticsInFlight || (lastPayload && (!summaryOnly ? !plNeedsFullRender : true)))) {
            if (lastPayload && !summaryOnly && plNeedsFullRender) {
                renderAll(lastPayload, false);
            }
            if (lastPayload && !summaryOnly && global.GraphStudio && typeof global.GraphStudio.refreshSource === 'function') {
                global.GraphStudio.refreshSource('pl');
            }
            return;
        }
        plAnalyticsInFlight = true;
        const status = document.getElementById('plEngineStatus');
        if (status && !summaryOnly) status.textContent = 'LOADING...';
        try {
            if (!String(global.location.protocol).startsWith('http')) {
                if (status) status.textContent = 'NEED HTTP';
                return;
            }
            const fetchJson = (global.DashboardUtils && global.DashboardUtils.fetchJson)
                ? global.DashboardUtils.fetchJson
                : async (url) => (await fetch(url)).json();
            const url = '/api/pl?t=' + Date.now() + (force ? '&force=1' : '');
            const data = await fetchJson(url, {}, 60000);
            if (!data || data.success === false) throw new Error((data && data.error) || 'P/L failed');
            lastPayload = data;
            if (summaryOnly && !isAnalyticsTabActive()) {
                plNeedsFullRender = true;
                if (typeof calcImmediate === 'function') {
                    try { calcImmediate({ heavy: false }); } catch (e) { /* ignore */ }
                }
                return;
            }
            renderAll(data, force);
            if (typeof calcImmediate === 'function') {
                try { calcImmediate({ heavy: false }); } catch (e) { /* ignore */ }
            }
            if (typeof renderSnapshots === 'function') {
                try { renderSnapshots(); } catch (e) { /* ignore */ }
            }
            if (typeof global.updateGrowthAnalytics === 'function') {
                try { global.updateGrowthAnalytics(); } catch (e) { /* ignore */ }
            }
            if (typeof global.loadPerformanceAnalytics === 'function') {
                try { global.loadPerformanceAnalytics(); } catch (e) { /* ignore */ }
            }
        } catch (err) {
            console.error('P/L analytics failed:', err);
            if (status) status.textContent = 'ERROR';
        } finally {
            plAnalyticsInFlight = false;
        }
    }

    function onPlTabActivated() {
        if (!isAnalyticsTabActive()) return;
        if (lastPayload && plNeedsFullRender) {
            renderAll(lastPayload, false);
            return;
        }
        if (!lastPayload) {
            loadPlAnalytics(false);
        }
    }

    global.loadPlAnalytics = loadPlAnalytics;
    global.onPlTabActivated = onPlTabActivated;
    global.getLastPlPayload = () => lastPayload;
    global.getPlHistoryPoints = () => plHistoryPoints;

    document.addEventListener('DOMContentLoaded', () => {
        try {
            const saved = localStorage.getItem('pl_chart_range');
            if (saved) global.setPlChartRange(saved);
        } catch (e) { /* ignore */ }
        const run = () => {
            const active = isAnalyticsTabActive();
            loadPlAnalytics(false, { summaryOnly: !active });
        };
        if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 6000 });
        else setTimeout(run, 800);
    });
})(typeof window !== 'undefined' ? window : globalThis);
