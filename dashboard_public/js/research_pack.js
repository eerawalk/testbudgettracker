// ===== RESEARCH PACK EXPORTS =====
// One-click markdown files to drag into an AI research agent (Claude / Gemini / Perplexity).
// Loaded after app.js - uses its globals: getInputs(), holdingsDb, livePrices, LS(), showToast().

function rpDownloadText(filename, text) {
    // Copy to clipboard only (no file download)
    copyToClipboard(text).then(() => {
        if (typeof showToast === 'function') {
            showToast(`Skopiowano prompt do schowka.`, 'success');
        }
    }).catch(err => {
        console.error('Clipboard copy failed: ', err);
        if (typeof showToast === 'function') {
            showToast(`Nie udalo sie skopiowac promptu.`, 'error');
        }
    });
}

function rpToday() { return new Date().toISOString().split('T')[0]; }
function rpFmt(n) { return (Math.round(n * 100) / 100).toLocaleString('pl-PL'); }

const RP_RULES = `## My 8 Investment Rules (the agent MUST check every suggestion against these)
1. No single stock > 20% of equities.
2. Tech <= 50% of equities - until then, every new zloty goes NON-tech (currently violated: enforce hard).
3. Minimum holding period 6 months. I am a holder, not a trader (my 124-trade history: 180d+ holds win 66.7%, <30d trades win 33%).
4. Never average down on a loser.
5. No purchase without a written one-page memo (bear case first).
6. Strike zone only: FCF yield > 3.5%, profitable, no dilution.
7. Speculative bets capped at 5% of equities.
8. Macro gate: VIX > 30 or free-falling market = pause buys for 2 weeks.

## My tax context (Poland)
19% flat Belka tax on realized gains, annual PIT-38 netting; losses offset gains in the same year; FIFO per account.
US dividends: 15% US withholding + 4% top-up to Poland.
Strategy core: Private loan at 7% netto ("Bond", safe barbell leg - note: I am the lender, I gave out this loan, so it is my asset, not a debt; 0% Belka tax; see live amount below) paired with quality growth equities. Cash buffer rule (PRINCIPLES.md): 0 PLN (separate bankobranie float: 2,000 PLN).`;

function rpPortfolioContext() {
    const d = getInputs();
    const snaps = LS('snapshots', []);
    const usdPLN = d.usd * d.usdpln, eurPLN = d.eur * d.eurpln;
    const totalXTB = usdPLN + eurPLN + d.pln + (d.ike || 0) + (typeof xtbCalibOffset !== 'undefined' ? xtbCalibOffset : 0);
    const totalTR = d.tr + (typeof trCalibOffset !== 'undefined' ? trCalibOffset : 0);
    const portfolio = totalXTB + totalTR;
    const netWorth = d.cash + d.cash_eur * d.eurpln + d.loan + portfolio;

    // Holdings table with live values + concentration
    let rows = '', totalEq = 0, perTicker = {};
    (holdingsDb || []).forEach(h => {
        let val;
        if (typeof valueHoldingPln === 'function') {
            const v = valueHoldingPln(h, d);
            if (!v.ok) return;
            val = v.plnValue;
            rows += `| ${h.ticker} | ${h.shares} | ${h.avg_price} | ${v.price} | ${rpFmt(val)} | ${v.profitPct >= 0 ? '+' : ''}${v.profitPct.toFixed(1)}% | ${h.subaccount} | ${h.tech ? 'tech' : 'non-tech'} |\n`;
        } else {
            const px = (livePrices || {})[h.ticker] || h.avg_price;
            const quoteCcy = (typeof instrumentQuoteCurrency === 'function') ? instrumentQuoteCurrency(h.ticker) : (h.currency || 'USD');
            const rate = quoteCcy === 'USD' ? d.usdpln : (quoteCcy === 'EUR' ? d.eurpln : 1);
            val = h.shares * px * rate;
            const pl = (px - h.avg_price) / h.avg_price * 100;
            rows += `| ${h.ticker} | ${h.shares} | ${h.avg_price} | ${px} | ${rpFmt(val)} | ${pl >= 0 ? '+' : ''}${pl.toFixed(1)}% | ${h.subaccount} | ${h.tech ? 'tech' : 'non-tech'} |\n`;
        }
        totalEq += val;
        perTicker[h.ticker] = (perTicker[h.ticker] || 0) + val;
    });
    let conc = Object.entries(perTicker).sort((a, b) => b[1] - a[1])
        .map(([t, v]) => `${t}: ${(v / totalEq * 100).toFixed(1)}%`).join(' · ');
    const techVal = (holdingsDb || []).reduce((s, h) => {
        if (!h.tech) return s;
        if (typeof valueHoldingPln === 'function') {
            const v = valueHoldingPln(h, d);
            return s + (v.ok ? v.plnValue : 0);
        }
        const px = (livePrices || {})[h.ticker] || h.avg_price;
        const quoteCcy = (typeof instrumentQuoteCurrency === 'function') ? instrumentQuoteCurrency(h.ticker) : (h.currency || 'USD');
        const rate = quoteCcy === 'USD' ? d.usdpln : (quoteCcy === 'EUR' ? d.eurpln : 1);
        return s + h.shares * px * rate;
    }, 0);

    // Last 12 snapshots
    let hist = (snaps || []).slice(-12).map(s =>
        `| ${s.date} | ${rpFmt(s.total)} | ${rpFmt(s.loan)} | ${rpFmt((s.xtb || 0) + (s.tr || 0))} | ${rpFmt(s.profit_pln || 0)} |`).join('\n');

    return `# PORTFOLIO CONTEXT - generated ${rpToday()} from my live dashboard

## Net worth (live)
- **Total net worth: ${rpFmt(netWorth)} PLN**
- Private loan (Asset - loan I gave out, 7% safe netto return): ${rpFmt(d.loan)} PLN (${(d.loan / netWorth * 100).toFixed(1)}%)
- Equities (XTB ${rpFmt(totalXTB)} + TR ${rpFmt(totalTR)}): ${rpFmt(portfolio)} PLN (${(portfolio / netWorth * 100).toFixed(1)}%)
- Cash: ${rpFmt(d.cash + d.cash_eur * d.eurpln)} PLN | Free broker cash: $${d.free_usd}, PLN ${d.free_pln}, IKE ${d.free_ike || 0}, TR ${d.free_tr || 0}
- Cost basis: ${rpFmt(d.investment)} PLN | USD/PLN: ${d.usdpln} | EUR/PLN: ${d.eurpln}

## Holdings (live prices from dashboard)
| Ticker | Shares | Avg Cost | Live Price | Value PLN | P/L % | Account | Sector |
|---|---|---|---|---|---|---|---|
${rows}
**Concentration:** ${conc}
**Tech share of equities: ${(techVal / totalEq * 100).toFixed(1)}%** (Rule 2 limit: 50%)

## Net worth history (last ${Math.min(12, (snaps || []).length)} snapshots)
| Date | Total | Loan | Brokers | Stock P/L |
|---|---|---|---|---|
${hist}

## Income context
~3,300 PLN/mo (renta socjalna 1,800.43 PLN/mo through 2028-10 per social security ruling 30.10.2026; scholarship 1,500 PLN/mo until 2028-10, then 1,100 PLN/mo through 2030-02; PFRON 2,200 PLN/semester). Living costs ~0 (with parents). 100% savings rate.

${RP_RULES}`;
}

// ---- BUTTON 1: Full research pack ----
function exportResearchPack() {
    const md = `${rpPortfolioContext()}

---
# YOUR TASK (research agent)
You are my quantitative portfolio analyst. Using the context above and LIVE web data:
1. Verify my concentration and flag any rule violations.
2. Screen my watchlist for current FCF yields (>3.5% = strike zone): SPGI, ICE, UNH, MA, V, CME, TMO, MCO, FICO, ADBE, EOG - plus my current holdings.
3. Give me 2–4 PATHS I can take with my next available cash, each with: exact allocation, expected return math vs my 7% loan benchmark (after 19% tax + 0.5% FX), risks, and what would make it wrong.
4. End with ONE recommended action and its trigger conditions. Verify every number against a primary source before using it.`;
    rpDownloadText(`research_pack_${rpToday()}.md`, md);
}

// ---- BUTTON 2: Ticker deep-dive brief ----
function exportTickerBrief() {
    const t = (prompt('Ticker do analizy (np. ICE):') || '').trim().toUpperCase();
    if (!t) return;
    const md = `${rpPortfolioContext()}

---
# YOUR TASK: deep-dive memo on ${t}
Write an investment memo on **${t}** using this exact structure - BEAR CASE BEFORE BULL CASE:
1. What they do (2 sentences, simple).
2. The moat - evidence, not vibes.
3. Numbers (verify live: price, P/E, fwd P/E, FCF yield, ROIC, debt/EBITDA, share count trend, margins).
4. Bear case FIRST: what kills this company? Latest negative news? Short interest?
5. Bull case.
6. Valuation: what FCF yield am I getting, what growth is priced in?
7. Portfolio fit: check ALL 8 rules above against my current holdings. Compute Polish tax impact if any sale is needed.
8. Verdict: BUY / WAIT / NEVER + exact price trigger + thesis-break conditions.
Be adversarial. I already like this stock or I wouldn't ask.`;
    rpDownloadText(`research_${t}_${rpToday()}.md`, md);
}

// ---- BUTTON 3: Monthly decision brief ----
function exportDecisionBrief() {
    const amt = prompt('Ile PLN chcesz ulokowac w tym miesiacu?', '3000');
    if (!amt) return;
    const md = `${rpPortfolioContext()}

---
# YOUR TASK: where should ${amt} PLN go this month?
1. Pull LIVE FCF yields and prices for: ICE, UNH, CME, SPGI, EOG, MA, TMO, MCO, V, FICO, ADBE.
2. Apply my 8 rules (especially Rule 2: non-tech only, and Rule 6: strike zone > 3.5% FCF yield).
3. Present 2–3 allocation paths for the ${amt} PLN, each with one-line reasoning and the math vs my 7% benchmark.
4. Check: is there a tax-free harvesting move available this month (losses to pair with trimming my biggest position)?
5. One final recommendation, sized exactly, with limit-price suggestions.`;
    rpDownloadText(`decision_brief_${rpToday()}.md`, md);
}

// ---- BUTTON 4: draft stanu (STATE.md wycofany, SSOT NW_CURRENT.md) ----
function exportStateMdDraft() {
    const snaps = (typeof LS === 'function') ? LS('snapshots', []) : [];
    const d = (typeof getInputs === 'function') ? getInputs() : {};
    const snap = (snaps && snaps.length > 0) ? snaps[snaps.length - 1] : null;

    const dateStr = snap && snap.date ? snap.date.split('T')[0] : rpToday();
    const snapTime = snap && snap.date ? snap.date : new Date().toISOString();
    const usdpln = snap && snap.usdpln ? snap.usdpln : (d.usdpln || 3.75);
    const eurpln = snap && snap.eurpln ? snap.eurpln : (d.eurpln || 4.25);

    const totalNW = snap ? (snap.total || 0) : ((d.loan || 0) + (d.cash || 0) + (d.xtb || 0) + (d.tr || 0));
    const realNW = snap && snap.total_real ? snap.total_real : (typeof getSnapshotRealTotal === 'function' && snap ? getSnapshotRealTotal(snap) : totalNW);
    const loan = snap ? (snap.loan || 0) : (d.loan || 0);
    const bankCash = snap ? (snap.cash || 0) : (d.cash || 0);
    const freeUsd = snap ? (snap.free_usd || 0) : (d.free_usd || 0);
    const freePln = snap ? (snap.free_pln || 0) : (d.free_pln || 0);
    const portfolioPln = snap && snap.portfolio_pln ? snap.portfolio_pln : (typeof getSnapshotPortfolioPln === 'function' && snap ? getSnapshotPortfolioPln(snap) : 0);
    const costBasisPln = snap && snap.cost_basis_pln ? snap.cost_basis_pln : (typeof getSnapshotCostBasisPln === 'function' && snap ? getSnapshotCostBasisPln(snap) : 0);
    const profitPln = snap && snap.profit_pln !== undefined ? snap.profit_pln : (portfolioPln - costBasisPln);
    const belkaTax = snap ? (typeof getSnapshotBelkaTax === 'function' ? getSnapshotBelkaTax(snap) : (snap.belka_tax || 0)) : Math.max(0, profitPln) * 0.19;

    const dadBondPct = totalNW > 0 ? (loan / totalNW) * 100 : 0;
    const equityPct = totalNW > 0 ? (portfolioPln / totalNW) * 100 : 0;
    const cashPct = totalNW > 0 ? (bankCash / totalNW) * 100 : 0;

    let stocksList = (snap && snap.stocks && snap.stocks.length > 0) ? snap.stocks : [];
    if (stocksList.length === 0 && typeof holdingsDb !== 'undefined' && holdingsDb) {
        stocksList = holdingsDb.map(h => {
            const v = (typeof valueHoldingPln === 'function') ? valueHoldingPln(h, { usdpln, eurpln, usdpln_net: usdpln, eurpln_net: eurpln }) : {};
            return {
                ticker: h.ticker,
                shares: h.shares,
                price: v.price || h.avg_price,
                pln_value: v.plnValue || 0,
                tech: !!h.tech,
                subaccount: h.subaccount || 'XTB'
            };
        });
    }

    let techVal = 0;
    let nonTechVal = 0;
    let holdingsRows = '';

    stocksList.forEach(st => {
        const mv = st.pln_value || 0;
        const isTech = !!st.tech;
        if (isTech) techVal += mv;
        else nonTechVal += mv;
        const eqPct = portfolioPln > 0 ? (mv / portfolioPln) * 100 : 0;
        const curSym = (st.currency === 'EUR' || String(st.ticker).endsWith('.DE')) ? '€' : '$';
        const pxStr = typeof st.price === 'number' ? `${curSym}${st.price.toFixed(2)}` : '--';
        holdingsRows += `| ${st.ticker} | ${st.shares} | ${pxStr} | ${rpFmt(mv)} | ${eqPct.toFixed(1)}% | ${isTech ? 'Tech' : 'Non-tech'} | ${st.subaccount || 'XTB'} |\n`;
    });

    const totalStocks = techVal + nonTechVal;
    const techPct = totalStocks > 0 ? (techVal / totalStocks) * 100 : 0;
    const nonTechPct = totalStocks > 0 ? (nonTechVal / totalStocks) * 100 : 0;
    const gapPln = Math.max(0, techVal / 0.65 - totalStocks);
    const gapMsg = techPct > 65
        ? `Tech > 65% akcji (Barbell Growth 2.0); zejście do <=65% wymaga **${rpFmt(gapPln)} PLN** zakupów non-tech.`
        : `Tech w limicie Barbell Growth 2.0 (<= 65% akcji; sprawdź klaster AI+PWR <= 70%).`;

    const waterfallBuffer = 0;
    const waterfallFloat = 0;
    const waterfallSurplus = Math.max(0, bankCash - waterfallBuffer);
    const waterfallAfterFloat = Math.max(0, bankCash - waterfallFloat);

    const md = `# STATE, Portfolio SSOT (${dateStr})

**Data:** ${dateStr} | **USD/PLN:** ${usdpln.toFixed(4)} | **EUR/PLN:** ${eurpln.toFixed(4)} | **Source:** dashboard snapshot ${snapTime} (bank ${rpFmt(bankCash)} PLN; Bond daily accrual ${rpFmt(loan)} @7%)

> 📌 **\`loan\` w JSON = Bond receivable (asset), NIE dług.** Pożyczkodawca: the owner. Ledger: Person A + Person B. 7.00% net (0% Belka), safe-leg portfela.
> 📌 **Bond:** odsetki liczone codziennie wg stałej stopy 7.00% netto rocznie.

**Strategia:** Growth Barbell (Bond safe ${dadBondPct.toFixed(1)}% + equity growth ${equityPct.toFixed(1)}% + cash ${cashPct.toFixed(1)}%)

---

## NET WORTH

| Kategoria | Kwota (native) | PLN | % NW |
|-----------|----------------|-----|------|
| Equity (stocks) | Akcje XTB + TR | ${rpFmt(portfolioPln)} | ${equityPct.toFixed(1)}% |
| Free cash - XTB USD | $${rpFmt(freeUsd)} | ~${rpFmt(freeUsd * usdpln)} | ${totalNW > 0 ? ((freeUsd * usdpln / totalNW) * 100).toFixed(1) : 0}% |
| Free cash - XTB PLN | ${rpFmt(freePln)} PLN | ${rpFmt(freePln)} | ${totalNW > 0 ? ((freePln / totalNW) * 100).toFixed(1) : 0}% |
| Bank accounts + cash | ${rpFmt(bankCash)} PLN | ${rpFmt(bankCash)} | ${cashPct.toFixed(1)}% |
| Bond (accrued 7% net) | ${rpFmt(loan)} PLN | ${rpFmt(loan)} | ${dadBondPct.toFixed(1)}% |
| **NET WORTH (total, brutto)** | - | **${rpFmt(totalNW)}** | **100%** |
| **NET WORTH (real, po FX fee/Belka est.)** | - | **${rpFmt(realNW)}** | - |

> Cost basis: ${rpFmt(costBasisPln)} PLN · Unrealized profit: **+${rpFmt(profitPln)} PLN**
> Belka tax estimate na equity (19% zysku z akcji): ~${rpFmt(belkaTax)} PLN (Bond bez podatku Belki)

---

## EQUITY HOLDINGS

| Ticker | Shares | Price | MV PLN | % Equity | Sector | Account |
|--------|--------|-------|--------|----------|--------|---------|
${holdingsRows}
---

## SECTOR ALLOCATION (Equity)

| Sector | PLN | % Equity |
|--------|-----|----------|
| **Tech** | ${rpFmt(techVal)} | **${techPct.toFixed(1)}%** |
| **Non-tech** | ${rpFmt(nonTechVal)} | **${nonTechPct.toFixed(1)}%** |

**Gap do 50/50:** ${gapMsg}

---

## WATERFALL PŁYNNOŚCI (PRINCIPLES)

- **Konto bankowe ING:** ${rpFmt(bankCash)} PLN
- **Bufor gotówkowy (SSOT PRINCIPLES 2026-10-19):** ${rpFmt(waterfallBuffer)} PLN (osobny pływak bankobrania: ${rpFmt(waterfallFloat)} PLN)
- **Dostępne na inwestycje (ING, ponad bufor 0 PLN):** ${rpFmt(waterfallSurplus)} PLN (po odjęciu pływaka: ${rpFmt(waterfallAfterFloat)} PLN)
`;

    if (typeof copyToClipboard === 'function') {
        copyToClipboard(md).then(() => {
            if (typeof showToast === 'function') {
                showToast('Skopiowano draft stanu (snapshot; STATE.md wycofany) do schowka!', 'success');
            } else {
                alert('Skopiowano draft stanu (snapshot; STATE.md wycofany) do schowka!');
            }
        }).catch(err => {
            console.error('Clipboard copy failed:', err);
            if (typeof showToast === 'function') showToast('Nie udało się skopiować draftu STATE.md', 'error');
        });
    } else {
        rpDownloadText(`STATE_${dateStr}.md`, md);
    }
}
window.exportStateMdDraft = exportStateMdDraft;

