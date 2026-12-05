/**
 * Fable Dashboard - Fiduciary Prompt Copilot & LLM Export Automation Module
 * Extracted from app.js for modularity and performance.
 */
(function(window) {
'use strict';

// ===== FIDUCIARY PROMPT COPILOT SYSTEM =====
        window.copilotActiveTab = 'gate';

        window.openPromptCopilot = function(initialTicker) {
            const overlay = document.getElementById('promptCopilotOverlay');
            const selectEl = document.getElementById('copilotTickerSelect');
            if (!overlay || !selectEl) return;

            // Gather all unique tickers (holdings + watchlist)
            const ownedTickers = holdingsDb.map(h => h.ticker).filter(t => t);
            const watchlistTickers = window.watchlistDb ? window.watchlistDb.map(w => w.ticker) : [];
            const allTickers = [...new Set([...ownedTickers, ...watchlistTickers])].sort();

            selectEl.innerHTML = '';
            allTickers.forEach(t => {
                const opt = document.createElement('option');
                opt.value = t;
                opt.textContent = t;
                selectEl.appendChild(opt);
            });

            if (initialTicker && allTickers.includes(initialTicker)) {
                selectEl.value = initialTicker;
            } else if (allTickers.length > 0) {
                selectEl.value = allTickers[0];
            }

            // Reset active tab to 'gate'
            window.copilotActiveTab = 'gate';
            document.querySelectorAll('.btn-copilot-tab').forEach(b => b.classList.remove('active'));
            const firstTab = document.getElementById('btn-tab-gate');
            if (firstTab) firstTab.classList.add('active');

            overlay.classList.add('open');
            window.updateGeneratedPrompt();
        };

        window.closePromptCopilotModal = function() {
            const overlay = document.getElementById('promptCopilotOverlay');
            if (overlay) overlay.classList.remove('open');
        };

        window.switchCopilotTab = function(tabId, btn) {
            window.copilotActiveTab = tabId;
            document.querySelectorAll('.btn-copilot-tab').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            window.updateGeneratedPrompt();
        };

        window.copyCopilotPrompt = async function(btn) {
            const textEl = document.getElementById('copilotPromptTextArea');
            if (!textEl) return;
            
            const oldText = btn.innerHTML;
            try {
                await copyToClipboard(textEl.value);
                btn.innerHTML = '<i class="ph ph-check"></i> Skopiowano';
                btn.style.background = 'var(--green)';
                btn.style.color = '#fff';
                btn.style.borderColor = 'rgba(16,185,129,0.3)';
            } catch (err) {
                console.error('Failed to copy', err);
                btn.innerHTML = '<i class="ph ph-warning"></i> Blad';
                btn.style.background = 'var(--red)';
                btn.style.color = '#fff';
            }

            setTimeout(() => {
                btn.innerHTML = oldText;
                btn.style.background = '';
                btn.style.color = '';
                btn.style.borderColor = '';
            }, 2500);
        };

        window.updateGeneratedPrompt = function() {
            const selectEl = document.getElementById('copilotTickerSelect');
            const textEl = document.getElementById('copilotPromptTextArea');
            if (!selectEl || !textEl) return;

            const ticker = selectEl.value;
            if (!ticker) {
                textEl.value = 'Select a ticker to generate a prompt.';
                return;
            }

            // 1. Gather live portfolio and holdings data
            const rateUsd = parseFloat(document.getElementById('in-usdpln').value) || 3.98;
            const rateEur = parseFloat(document.getElementById('in-eurpln').value) || 4.28;
            const freeUsd = parseFloat(document.getElementById('in-free-usd').value) || 0;
            const freeEur = parseFloat(document.getElementById('in-free-eur').value) || 0;
            const freePln = parseFloat(document.getElementById('in-free-pln').value) || 0;
            const bankCash = parseFloat(document.getElementById('in-cash').value) || 0;
            const totalCashPLN = Math.round(bankCash + (freeUsd * rateUsd) + (freeEur * rateEur) + freePln);

            // Detailed holdings calculation
            const stocksMap = {};
            let totalStockValPLN = 0;
            holdingsDb.forEach(h => {
                if (!h.ticker) return;
                const v = valueHoldingPln(h, { usdpln: rateUsd, eurpln: rateEur });
                if (!v.ok) return;
                
                if (!stocksMap[h.ticker]) {
                    stocksMap[h.ticker] = {
                        ticker: h.ticker,
                        shares: 0,
                        valPLN: 0,
                        costBasisPLN: 0,
                        avgPriceNative: h.avg_price,
                        currency: v.costCurrency
                    };
                }
                stocksMap[h.ticker].shares += h.shares;
                stocksMap[h.ticker].valPLN += v.plnValue;
                stocksMap[h.ticker].costBasisPLN += v.costBasisPln;
            });

            const stocksList = Object.values(stocksMap);
            stocksList.forEach(s => {
                totalStockValPLN += s.valPLN;
            });

            // Calculate concentrations
            let googVal = 0;
            let itVal = 0;
            const itTickers = ['NVDA', 'PANW', 'ANET', 'SNPS'];
            stocksList.forEach(s => {
                if (s.ticker === 'GOOG' || s.ticker === 'GOOGL') googVal += s.valPLN;
                if (itTickers.includes(s.ticker)) itVal += s.valPLN;
            });

            const googWeight = totalStockValPLN > 0 ? (googVal / totalStockValPLN * 100) : 0;
            const itWeight = totalStockValPLN > 0 ? (itVal / totalStockValPLN * 100) : 0;
            const combinedWeight = googWeight + itWeight;

            // 2. Gather target ticker details
            const ownedItem = stocksMap[ticker];
            const watchlistLoc = window.watchlistDb ? window.watchlistDb.find(w => w.ticker === ticker) : null;

            const name = watchlistLoc ? watchlistLoc.name : (ownedItem ? ticker : ticker);
            const strikePrice = watchlistLoc ? watchlistLoc.strike_price : (ownedItem ? ownedItem.avgPriceNative : 'N/A');
            const fcfYield = watchlistLoc ? watchlistLoc.fcf_yield : 'N/A';
            const verdict = watchlistLoc ? watchlistLoc.verdict : 'N/A';
            
            let currentPrice = 'N/A';
            if (livePrices[ticker]) {
                currentPrice = livePrices[ticker];
            } else if (watchlistLoc && watchlistLoc.upside !== undefined) {
                currentPrice = Math.round((watchlistLoc.strike_price / (1 + watchlistLoc.upside / 100)) * 100) / 100;
            }

            const isOwned = !!ownedItem;
            const currentWeight = totalStockValPLN > 0 && ownedItem ? (ownedItem.valPLN / totalStockValPLN * 100) : 0;
            const avgEntryPrice = ownedItem ? ownedItem.avgPriceNative : 'N/A';
            const valPLN = ownedItem ? ownedItem.valPLN : 0;

            // 3. Compile prompt based on active tab
            let prompt = '';
            const tab = window.copilotActiveTab || 'gate';

            if (tab === 'gate') {
                prompt = `Read the following SSOT files in this exact order:
1. 30_Finance/Invest/PRINCIPLES.md - the owner's investment system rules (barbell, limits, cash buffer)
2. 30_Finance/Invest/HOWTO.md - Execution & order rules
3. 30_Finance/Invest/NW_CURRENT.md - Current net worth & portfolio state

Your Role: You are my Fiduciary CIO. Run a strict Trade Gate Audit for buying ${ticker} (${name}) at the current price of $${currentPrice}.

Here is my current live portfolio state:
- Total Stock Portfolio Value: ${totalStockValPLN.toFixed(0)} PLN
- Tech Basket Weight: ${itWeight.toFixed(1)}% (Limit: <= 50% per PRINCIPLES.md; if >50%, 100% of new buys go Non-Tech)
- GOOG Weight: ${googWeight.toFixed(1)}% (Single-stock cap: 20%)
- Tech + GOOG Combined: ${combinedWeight.toFixed(1)}%
- Available Deployable Cash: ${totalCashPLN} PLN (Cash buffer SSOT: 0 PLN; separate bankobranie float: 2,000 PLN)
- VIX Index: [Please check current VIX value online]

Verify:
1. **Macro Gate:** Check if VIX < 20 (or > 30 pause gate), Fed rate direction is cutting/neutral, and SPY is above its 200-day moving average.
2. **Sector Concentration:** Will adding ${ticker} push Tech basket > 50% or any single stock > 20%? If Tech > 50%, flag that Non-Tech takes 100% priority.
3. **Cash Reserve & Inflow Gate:** Verify stable inflows vs expenses (age 22, zero expenses, monthly inflow ~3,300 PLN: renta 1,800.43 PLN through 2028-10 + scholarship 1,500 PLN).
4. **Anti-Fragility Check:** Ensure the maximum loss per position stays within portfolio risk limits (< 10% of total wealth).
5. **Behavioral Edge:** Am I repeating past mistakes? Confirm I am NOT averaging down on a losing position, buying a commodity with no moat (like SM Energy), or overtrading.

State clearly: **PASS** or **FAIL** on each gate, and give a final trade recommendation. End your response with: "Forward?"`;
            } 
            else if (tab === 'moat') {
                prompt = `Read the following SSOT files in this exact order:
1. 30_Finance/Invest/PRINCIPLES.md - the owner's investment system rules
2. 30_Finance/Invest/HOWTO.md - Execution & screening criteria

Your Role: You are my Fiduciary CIO. Run a Qualitative Moat & Business Quality Audit (L1-L3) for ${ticker} (${name}).

Analyze:
1. **Qualitative Moat Analysis:** Evaluate if ${ticker} has a structural monopoly moat. Does it possess strong switching costs (like GOOG search or Cegid ERP) or powerful network effects (like Visa payments or ANET networking)?
2. **AI Disruption Risk:** How vulnerable is ${ticker}'s moat to disruption by Artificial Intelligence or new tech-adjacent competitors?
3. **Revenue Quality (L2):** Are their revenues predictable, recurring, and resistant to macroeconomic cycles? What is their estimated recurring revenue percentage?
4. **Capital Allocation (L3):** Evaluate their ROIC and how management allocates capital (buybacks vs dividends vs M&A). Does this optimize for Polish tax rules (Flat 19% Belka drag, where buybacks are tax-deferred)?

Provide a clear moat grade (Strong Moat, Moderate, or Weak/Skip) and explain your reasoning. End your response with: "Forward?"`;
            }
            else if (tab === 'valuation') {
                prompt = `Read the following SSOT files in this exact order:
1. 30_Finance/Invest/PRINCIPLES.md - the owner's investment system rules
2. 30_Finance/Invest/HOWTO.md - Execution & strike zone criteria

Your Role: You are my Fiduciary CIO. Run a Financial Scorecard & Valuation Audit (L4-L6) for ${ticker} (${name}) at the current price of $${currentPrice}.

Tasks:
1. **Financial Scorecard:** Score ${ticker} from 1 to 5 on each of the following 5 criteria (Max 25 points):
   - Revenue Growth (>15% = 5, 10-15% = 3, <10% = 1)
   - Operating Margin (>25% = 5, 15-25% = 3, <15% = 1)
   - Balance Sheet (net cash = 5, moderate debt = 3, heavy debt = 1)
   - Valuation (PEG <1 = 5, 1-2 = 3, >2 = 1)
   - FCF Conversion (>80% = 5, 50-80% = 3, <50% = 1)
   
   State the total score. Rubric:
   - 20-25: Full position
   - 16-19: Half position
   - 12-15: Watch/Wait
   - <12: Skip

2. **Smart Money Check:** Check recent insider transactions (SEC Form 4). Are insiders buying or selling? Is short interest rising?
3. **Valuation & Strike Price:**
   - Check the current FCF Yield (Free Cash Flow Yield) vs historical averages.
   - Propose a target "Strike Price" (or entry zone) where FCF Yield offers a sufficient Margin of Safety (target: >3.5% FCF Yield for monopoly candidates per PRINCIPLES.md).
4. **Tax Efficiency Check:** Check their dividend yield. High dividends lead to an immediate 19% Belka tax drag. Does this company prioritize tax-efficient buybacks or reinvestment instead?

Recommend whether to BUY, HOLD, or SKIP based on the score and zone. End your response with: "Forward?"`;
            }
            else if (tab === 'thesis') {
                prompt = `Read the following SSOT files in this exact order:
1. 30_Finance/Invest/PRINCIPLES.md - the owner's investment system rules
2. 30_Finance/Invest/HOWTO.md - Execution rules
3. 30_Finance/Invest/NW_CURRENT.md - Current net worth & portfolio state

Your Role: You are my Fiduciary CIO. Run a Thesis Preservation Audit for ${ticker} (${name}).
${isOwned ? `I currently hold ${ticker} (Weight: ${currentWeight.toFixed(1)}% of stock portfolio, average entry price $${avgEntryPrice}, current value ${valPLN.toFixed(0)} PLN).` : `I am watching ${ticker} (FCF Yield ${fcfYield}%, Strike Price $${strikePrice}, verdict ${verdict}).`}

Tasks:
1. **Fundamentals Review:** Have the business fundamentals changed since the purchase or recent scoring? (Check recent revenue, operating margins, competitive position).
2. **Moat Check:** Is the competitive moat intact? Any new disruptive threat or market share loss?
3. **Valuation Check:** Is the current price movement noise, or is it fundamentally justified?
4. **Behavioral Gate:** Verify that this is not an emotional reaction. Ensure we do NOT average down on a loser. If the thesis is intact but the stock is down, we hold or wait for the strike zone. If the thesis is broken, we cut.

Provide a clear recommendation: HOLD (thesis intact), ADD (in strike zone, thesis intact), or SELL (thesis cracked, cut loss). End your response with: "Forward?"`;
            }
            else if (tab === 'trim') {
                prompt = `Read the following SSOT files in this exact order:
1. 30_Finance/Invest/PRINCIPLES.md - the owner's investment system rules
2. 30_Finance/Invest/HOWTO.md - Execution rules
3. 30_Finance/Invest/NW_CURRENT.md - Current net worth & portfolio state

Your Role: You are my Fiduciary CIO. Evaluate a potential TRIM or SELL decision for ${ticker} (${name}) at the current price of $${currentPrice}.
${isOwned ? `Context: In my current portfolio, ${ticker} is valued at ${valPLN.toFixed(0)} PLN, which is ${currentWeight.toFixed(1)}% of my stock portfolio. The average entry price is $${avgEntryPrice}.` : `Context: I do not currently own ${ticker}, but I want to evaluate if I should set a sell strategy if I buy it.`}

Verify:
1. **Valuation Check:** Is the P/E or PEG ratio extremely stretched compared to historical margins and growth drivers?
2. **Rebalancing & Sizing:** Does ${ticker} breach the 20% single-stock cap or contribute to Tech > 50%? Should we reduce this position to rebalance?
3. **Tax Loss Harvesting / Efficiency:** How should we execute this trim to minimize capital gains tax (19% Belka, annual PIT-38 netting, IKE wrapper exempt)? Do we have any losses to offset?
4. **Behavioral Edge:** Are we locking in gains systematically vs panic-selling or cutting a genuine thesis crack?

Provide a step-by-step rebalancing recommendation. End your response with: "Forward?"`;
            }

            textEl.value = prompt;
        };

// ===== EXPORT/PROMPT AUTOMATION FOR OUTSIDE LLM =====
function buildHorizonRatesPromptContext() {
    const d = getInputs();
    const rateUsd = d.usdpln;
    const rateEur = d.eurpln;
    const cashEurPLN = d.cash_eur * rateEur;

    let totalEquitiesPLN = 0;
    const tickerVal = {};
    const tickerShares = {};
    const tickerAvgPrice = {};
    const tickerPrice = {};
    const tickerCurrency = {};

    const stockBetas = typeof PortfolioSimulation !== 'undefined'
        ? PortfolioSimulation.STOCK_BETAS
        : { GOOG: 1.24, GOOGL: 1.24, PANW: 0.89, NVDA: 2.21, PWR: 1.22, LLY: 0.51, SNPS: 1.21, ANET: 1.61, AVGO: 1.26, AMZN: 1.15, SPGI: 1.07, AXP: 1.05, CME: 0.27, CI: 0.32, GM: 1.18, MBGL: 1.00 };

    if (typeof holdingsDb !== 'undefined' && Array.isArray(holdingsDb)) {
        holdingsDb.forEach(h => {
            const v = valueHoldingPln(h, { usdpln: rateUsd, eurpln: rateEur });
            if (!v.ok) return;
            tickerVal[h.ticker] = (tickerVal[h.ticker] || 0) + v.plnValue;
            tickerShares[h.ticker] = (tickerShares[h.ticker] || 0) + h.shares;
            tickerAvgPrice[h.ticker] = h.avg_price || 0;
            tickerPrice[h.ticker] = v.price;
            tickerCurrency[h.ticker] = v.costCurrency;
            totalEquitiesPLN += v.plnValue;
        });
    }

    let netWorth = getFullNetWorth(d);
    if (Number.isFinite(window.lastFullNetWorth) && window.lastFullNetWorth > 0) {
        netWorth = window.lastFullNetWorth;
    }

    const privateLoanPLN = d.loan;
    const actualCashPLN = Math.max(0, netWorth - totalEquitiesPLN - privateLoanPLN);
    const equityPct = netWorth > 0 ? (totalEquitiesPLN / netWorth * 100).toFixed(1) : '0';
    const loanPct = netWorth > 0 ? (privateLoanPLN / netWorth * 100).toFixed(1) : '0';

    let stockLines = '';
    Object.entries(tickerVal).sort((a, b) => b[1] - a[1]).forEach(([t, v]) => {
        const pct = totalEquitiesPLN > 0 ? (v / totalEquitiesPLN * 100).toFixed(1) : '0';
        const beta = stockBetas[t] || 1.0;
        stockLines += `- ${t}: ${pct}% (${fmt(v)} PLN) | Beta: ${beta} | Shares: ${(tickerShares[t] || 0).toFixed(4)} | Avg: ${tickerAvgPrice[t]} ${tickerCurrency[t]} | Now: ${tickerPrice[t]} ${tickerCurrency[t]}\n`;
    });

    const capmPct = typeof PortfolioSimulation !== 'undefined'
        ? (PortfolioSimulation.computeEquityExpectedReturn(holdingsDb, livePrices, d) * 100).toFixed(2)
        : (document.getElementById('hero-loan-sim-suggested-val')?.dataset?.equity || '--');

    const assetSelect = document.getElementById('hero-loan-sim-base');
    const assetBase = assetSelect?.options[assetSelect.selectedIndex]?.text || 'Obligacja Prywatna';
    const bondRate = document.getElementById('hero-loan-sim-bond-r')?.value || String(d.loanRate);
    const stockRate = document.getElementById('hero-loan-sim-stock-r')?.value || '8.30';
    const withdrawalVal = parseFloat(document.getElementById('hero-loan-sim-custom-w')?.value) || 1272.34;
    const duration = document.getElementById('hero-loan-sim-custom-res')?.textContent?.trim() || '--';
    const realMode = document.getElementById('sim-real-toggle')?.checked ? 'ON' : 'OFF';
    const inflationPct = document.getElementById('sim-inflation')?.value || '3.50';
    const investmentBasis = d.investment;

    // Do 31.10.2028 wg orzeczenia social security (renta 1800,43/mc + stypendium 1500 do 2028-10);
    // 10.2026-02.2030 = 2 402,20 PLN/mc (ACCUMULATION_INCOME_FALLBACK_PLN w js/app.js).
    const activeIncomeVal = (typeof getProjectionActiveIncome === 'function') ? getProjectionActiveIncome(new Date()) : 2402.20;
    const expensesVal = parseFloat(document.getElementById('standaloneTotalCost')?.textContent.replace(/[^0-9.]/g, '')) || 1272.34;
    const netSurplusVal = Math.max(0, activeIncomeVal - expensesVal);

    const saved5 = localStorage.getItem('expected_growth_5') || '5.50';
    const saved10 = localStorage.getItem('expected_growth_10') || '8.30';
    const saved15 = localStorage.getItem('expected_growth_15') || '9.00';

    return {
        d, netWorth, totalEquitiesPLN, privateLoanPLN, actualCashPLN, equityPct, loanPct,
        stockLines, capmPct, assetBase, bondRate, stockRate, withdrawalVal, duration,
        realMode, inflationPct, investmentBasis, activeIncomeVal, expensesVal, netSurplusVal,
        saved5, saved10, saved15
    };
}

function getNextQuarterLabel(fromDate = new Date()) {
    const month = fromDate.getMonth();
    const year = fromDate.getFullYear();
    const currentQ = Math.floor(month / 3) + 1;
    if (currentQ === 4) return `Q1 ${year + 1}`;
    return `Q${currentQ + 1} ${year}`;
}

function buildHorizonRatesPrompt(mode) {
    const c = buildHorizonRatesPromptContext();
    const nextQuarter = getNextQuarterLabel();
    const intros = {
        consult: `Act as my personal finance advisor. I need help choosing the correct expected return rates for my withdrawal simulator's three time-horizon preset buttons.`,
        growth: `Act as my investment analyst. Calculate CAPM-based expected returns and recommend precise nominal annual rates for my stock portfolio across three planning horizons. Also give a near-term outlook for the next calendar quarter.`,
        tax: `Act as my Polish tax-aware finance advisor. I need expected return rates for my simulator that correctly account for Poland's 19% Belka tax on stock gains during withdrawals.`
    };
    const extras = {
        consult: `Also briefly flag the top 3 risks for my plan (sequence of returns, PLN inflation, USD/PLN FX) and whether my current simulator assumptions look reasonable.`,
        growth: `Show your CAPM math: weighted beta, per-ticker expected return (Rf=4.68%, MRP=5.25%), and how stock concentration affects shorter vs longer horizons.

=== MY LIFE PLAN (context) ===
- Until Feb 2030: accumulation phase - active income covers most living costs; surplus goes to stocks.
- After 2030 (and gradually before): I want light, flexible work - NOT full-time employment.
- Living costs should be covered by a mix of: (1) portfolio withdrawals (dual-rate: private bond @ ${c.bondRate}% + stocks @ CAPM), (2) flexible/part-time work income.
- Monthly living costs in simulator: ~${fmt(c.expensesVal)} PLN/mo. Tested withdrawal: ${fmt(c.withdrawalVal)} PLN/mo.
- I am NOT trying to maximize returns - I want sustainability: maintain lifestyle with low stress.

=== NEAREST QUARTER OUTLOOK (${nextQuarter}) ===
Using current macro data and my holdings, estimate for ${nextQuarter}:
1. Expected nominal return for my stock portfolio this quarter (not annualized - quarterly %).
2. USD/PLN and EUR/PLN: base case and ±3% sensitivity impact on my PLN net worth.
3. Can I sustainably cover ~${fmt(c.withdrawalVal)} PLN/mo from portfolio + light flexible work this quarter? (YES / CAUTION / NO)
4. Biggest near-term risk to my plan this quarter (one sentence).
5. One actionable adjustment if any (or "hold course").`,
        tax: `Explain whether each recommended rate should be entered as nominal pre-tax portfolio return (simulator applies Belka on withdrawals separately) or adjusted down. Note: private loan (${c.bondRate}%) and cash (0% growth assumed) withdrawals are tax-free in the simulator.`
    };

    return `${intros[mode] || intros.consult}

=== MY PORTFOLIO (live snapshot) ===
- Total net worth: ${fmt(c.netWorth)} PLN
- Private bond (Bond): ${fmt(c.privateLoanPLN)} PLN @ ${c.bondRate}% p.a. fixed (${c.loanPct}% of NW) - tax-free on withdrawal
- Cash: ${fmt(c.actualCashPLN)} PLN @ 0% (no growth assumed) - tax-free on withdrawal
- Stock portfolio (XTB/TR): ${fmt(c.totalEquitiesPLN)} PLN (${c.equityPct}% of NW) - 19% Belka on gains when withdrawing
- Stock cost basis (Investment): ${fmt(c.investmentBasis)} PLN
- Live CAPM weighted equity return: ${c.capmPct}%

Stock positions:
${c.stockLines || '(no holdings loaded)'}

=== SIMULATOR SETUP ===
- Forecast base selected: ${c.assetBase}
- Bond rate field ("Obligacja %"): ${c.bondRate}% - separate, do NOT include in horizon answers
- Stock rate field ("Akcje CAPM %"): currently ${c.stockRate}%
- Monthly withdrawal tested: ${fmt(c.withdrawalVal)} PLN/mo → funds last ${c.duration}
- Real mode (inflation-adjusted): ${c.realMode} @ ${c.inflationPct}% inflation
- Phase 1 accumulation until 28 Feb 2030: active income ${fmt(c.activeIncomeVal)}/mo, expenses ${fmt(c.expensesVal)}/mo, surplus ${fmt(c.netSurplusVal)}/mo to stocks
- Phase 2 decumulation after 2030: withdraw ${fmt(c.withdrawalVal)} PLN/mo

=== WHAT I NEED YOU TO ANSWER ===

My dashboard has three buttons directly above the rate fields:
  [5 lat]  [10 lat]  [15 lat]

Clicking each button fills the "Akcje CAPM %" field with a saved nominal annual expected return for that planning horizon. The bond rate stays at ${c.bondRate}% separately (dual-rate model).

Current saved placeholders:
  5 lat → ${c.saved5}%
  10 lat → ${c.saved10}%
  15 lat → ${c.saved15}%

These are STOCK PORTFOLIO returns only (not blended net worth, not bond).

${extras[mode] || extras.consult}

=== REQUIRED OUTPUT FORMAT (copy-paste ready) ===
${mode === 'growth' ? `Reply with this structure:

HORYZONTY (nominal annual % for stock portfolio - wpisz w przyciski 5/10/15 lat):
5 lat: X.XX%
10 lat: X.XX%
15 lat: X.XX%
(one sentence justification per horizon)

KWARTAŁ ${nextQuarter}:
Zwrot akcji (kwartalny, nominalny): +X.X%
USD/PLN baza: X.XX | wpływ ±3% na mój NW: ±X XXX PLN
Utrzymanie ${fmt(c.withdrawalVal)} PLN/mc (portfel + lekka praca): YES/CAUTION/NO - [1 zdanie]
Ryzyko kwartału: [1 zdanie]
Rekomendacja: [1 zdanie lub "hold course"]` : `Reply with exactly these three lines I can type into my dashboard (or save via the gear icon):

5 lat: X.XX%
10 lat: X.XX%
15 lat: X.XX%`}

Rules:
- X.XX = nominal annual % expected return for my stock portfolio over that horizon
- Shorter horizon → more conservative (higher volatility discount)
- Longer horizon → can approach CAPM mean
- One sentence justification per horizon
- If real-mode testing is advised, say so separately (do not bake inflation into X.XX unless you label them as real returns)`;
}

function openPerplexityWithPrompt(promptText, btn, toastMsg) {
    copyToClipboard(promptText).then(() => {
        showToast(toastMsg || 'Skopiowano prompt i otwarto Perplexity.', 'success');
        if (btn) {
            const originalHTML = btn.innerHTML;
            btn.innerHTML = '<i class="ph ph-check"></i> Skopiowano';
            setTimeout(() => { btn.innerHTML = originalHTML; }, 2000);
        }
        window.open('https://www.perplexity.ai', '_blank');
    }).catch(err => {
        console.error('Failed to copy to clipboard: ', err);
        showToast('Nie udalo sie skopiowac promptu.', 'error');
    });
}

window.copyPerplexityHorizonRatesPrompt = function(mode, btn) {
    const promptText = buildHorizonRatesPrompt(mode || 'consult');
    const labels = { consult: 'konsultacji', growth: 'wzrostu', tax: 'stóp z Belką' };
    openPerplexityWithPrompt(promptText, btn, `Skopiowano prompt ${labels[mode] || 'horyzontów'} - wklej w Perplexity.`);
};

function askOutsideLLM() {
    window.copyPerplexityHorizonRatesPrompt('consult');
}
window.askOutsideLLM = askOutsideLLM;

window.copyPerplexityGrowthPrompt = function(btn) {
    window.copyPerplexityHorizonRatesPrompt('growth', btn);
};

window.copyCapmPerplexityPromptWithTimeframe = function() {
    const tf = document.getElementById('capmTimeframeInput')?.value || '5 lat';
    const rf = parseFloat(document.getElementById('capmRfInput')?.value) || CAPM_RF_DEFAULT;
    const mrp = parseFloat(document.getElementById('capmMrpInput')?.value) || CAPM_MRP_DEFAULT;
    const capm = window.currentCapmYieldPct || CAPM_FALLBACK_YIELD;

    const rows = [];
    document.querySelectorAll('#capmTableBody tr').forEach(tr => {
        const tds = tr.querySelectorAll('td');
        if (tds.length >= 4) {
            const ticker = tds[0].textContent.trim();
            const weight = tds[1].textContent.trim();
            const beta = tr.querySelector('.capm-beta-in')?.value || '1.0';
            const ret = tds[3].textContent.trim();
            rows.push(`- ${ticker}: waga ${weight}, Beta ${beta}, CAPM ${ret}`);
        }
    });

    const stockLines = rows.join('\n');
    const nwEl = document.getElementById('totalWealth');
    const nw = nwEl ? parseFloat(nwEl.textContent.replace(/[^0-9.]/g, '')) || 0 : 0;

    const promptText = `Działaj jako mój główny analityk inwestycyjny (Senior Portfolio Manager). Przeanalizuj wycenę, stopy zwrotu i ryzyko mojego portfela akcji na horyzont czasowy: **${tf}**.

### 1. Założenia Makroekonomiczne & Model CAPM:
- **Horyzont czasowy (Time Frame):** ${tf}
- **Stopa wolna od ryzyka (Rf, US Treasury 10Y):** ${rf.toFixed(2)}%
- **Premia rynkowa za ryzyko akcji (MRP):** ${mrp.toFixed(2)}%
- **Wyznaczona ważona Beta portfela:** ${((capm - rf) / mrp).toFixed(3)}
- **Wyliczony nominalny CAPM portfela:** ${capm.toFixed(2)}% w skali roku

### 2. Skład Portfela Akcji, Wagi i Bety:
${stockLines}

### 3. Całkowity Majątek i Alokacja:
- Majątek całkowity netto: ~${fmt(nw)} PLN

### 4. Pytania i Zadania dla Perplexity AI:
1. **Weryfikacja stopy CAPM:** Czy nominalna stopa CAPM ${capm.toFixed(2)}% jest realna i osiągalna w horyzoncie **${tf}**, biorąc pod uwagę aktualne wyceny (P/E, EV/EBITDA) spółek technologicznych (GOOG, NVDA, PANW) oraz MedTech (LLY)?
2. **Korekta o ryzyka:** Uwzględnij inflację, podatek od zysków kapitałowych (19% Belki) oraz ewentualne osłabienie/umocnienie kursu USD/PLN. Jaki powinien być realny oczekiwany zwrot netto?
3. **Analiza koncentracji & Dyskont bezpieczeństwa:** Biorąc pod uwagę dużą wagę Alphabet (GOOG) i Nvidia (NVDA), jaki margines bezpieczeństwa (dyskont vs CAPM) rekomendujesz zastosować przy wyliczaniu bezpiecznych corocznych wypłat pasywnych w horyzoncie **${tf}**?
4. **Scenariusze:** Przedstaw 3 scenariusze dla tego portfela na horyzont **${tf}**: Pesymistyczny (Bear), Bazowy (Base) oraz Optymistyczny (Bull).
5. **Aktualne bety:** Podaj aktualną 5Y beta vs S&P 500 dla KAŻDEGO tickera z sekcji 2 (nie kopiuj bet z promptu jeśli masz nowsze). Zaktualizuj też Rf (US 10Y) i MRP jeśli dzisiejsze dane się różnią.

=== DASHBOARD_UPDATE (wymagane na końcu odpowiedzi; wklejam CAŁY output z powrotem do dashboardu) ===
Rf: X.XX%
MRP: X.XX%
Weighted_beta: X.XXX
Portfolio_CAPM: X.XX%
BETAS:
TICKER: X.XX
(powtórz każdy ticker z portfela, jedna linia)
HORYZONTY:
5 lat: X.XX%
10 lat: X.XX%
15 lat: X.XX%`;

    if (typeof openPerplexityWithPrompt === 'function') {
        openPerplexityWithPrompt(promptText, null, `Skopiowano prompt Perplexity AI dla horyzontu: ${tf}!`);
    } else {
        copyToClipboard(promptText).then(() => {
            if (typeof showToast === 'function') showToast(`Skopiowano prompt Perplexity AI dla horyzontu: ${tf}!`, 'success');
        });
    }
};

})(typeof window !== 'undefined' ? window : this);
