/**
 * Portfolio simulation engine - separate models for private bond vs stock portfolio.
 * Bond: deterministic compound interest (fixed rate, no volatility).
 * Stocks: deterministic + Monte Carlo (CAPM drift, portfolio vol, Belka 19%).
 * Net worth: dual-rate (safe leg + equity leg).
 */
(function (global) {
    'use strict';

    // Cash growth assumption for projections: 0% (the owner, 2026-09-30; was 3.75%).
    const CASH_YIELD = 0;
    const BELKA_RATE = 0.19;
    const DAYS_PER_YEAR = 365;
    const DAYS_PER_MONTH = 30;
    const MC_TRIALS = 1000;
    const MAX_DAYS = 36500;

    // 5Y monthly betas vs S&P 500 (source: S&P Global via stockanalysis.com, 2026-08-13).
    const STOCK_BETAS = {
        GOOG: 1.24, GOOGL: 1.24, PANW: 0.89, NVDA: 2.21, PWR: 1.22,
        LLY: 0.51, SNPS: 1.21, ANET: 1.61, AVGO: 1.26, AMZN: 1.15, SPGI: 1.07,
        AXP: 1.05, CME: 0.27, CI: 0.32, GM: 1.18, MBGL: 1.00
    };

    // Annualized realized volatility — 1y daily returns × √252 (yfinance, 2026-08-13).
    const STOCK_VOLATILITIES = {
        GOOG: 0.33, GOOGL: 0.33, PANW: 0.41, NVDA: 0.37, PWR: 0.43,
        LLY: 0.36, SNPS: 0.57, ANET: 0.54, AVGO: 0.48, AMZN: 0.35, SPGI: 0.30,
        AXP: 0.27, CME: 0.23, CI: 0.33, GM: 0.38, MBGL: 0.30
    };

    // US 10Y Treasury yield (^TNX) default (can be updated dynamically from CAPM model).
    let currentRiskFreeRate = 4.68;
    // Long-run US equity risk premium default (Damodaran-style assumption, can be updated dynamically).
    let currentMarketPremium = 5.25;
    const DEFAULT_EQUITY_VOL = 0.30;
    const VOL_CORRELATION_DISCOUNT = 0.85;

    function setRiskFreeRate(rate) {
        const n = parseFloat(rate);
        if (Number.isFinite(n) && n >= 0 && n <= 30) {
            currentRiskFreeRate = n;
        }
    }

    function setMarketPremium(mrp) {
        const n = parseFloat(mrp);
        if (Number.isFinite(n) && n >= 0 && n <= 40) {
            currentMarketPremium = n;
        }
    }

    function getRiskFreeRate() {
        return currentRiskFreeRate;
    }

    function getMarketPremium() {
        return currentMarketPremium;
    }

    function calendarDaysBetween(startDate, endDate) {
        const s = new Date(startDate);
        const e = new Date(endDate);
        s.setHours(0, 0, 0, 0);
        e.setHours(0, 0, 0, 0);
        return Math.round((e.getTime() - s.getTime()) / 86400000);
    }

    /** Lump-sum compound - matches sync_portfolio.py calculate_projection(). */
    function projectLumpSum(principal, startDate, endDate, annualRate) {
        const p = Number(principal);
        const r = Number(annualRate);
        if (!Number.isFinite(p) || !Number.isFinite(r)) return 0;
        if (endDate < startDate) return p;
        const days = calendarDaysBetween(startDate, endDate);
        return p * Math.pow(1 + r, days / DAYS_PER_YEAR);
    }

    function randomNormal() {
        let u = 0, v = 0;
        while (u === 0) u = Math.random();
        while (v === 0) v = Math.random();
        return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
    }

    /** Small fast seeded PRNG (mulberry32) -> uniform [0,1). Same seed => same sequence (reproducible MC). */
    function mulberry32(seed) {
        let a = (seed >>> 0) || 1;
        return function () {
            a = (a + 0x6D2B79F5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }
    /** Seeded standard normal generator (Box-Muller). */
    function seededNormal(seed) {
        const rng = mulberry32(seed);
        return function () {
            let u = 0, v = 0;
            while (u === 0) u = rng();
            while (v === 0) v = rng();
            return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
        };
    }
    const DEFAULT_MC_SEED = 20260930;

    function toEffectiveRate(nominal, inflationPct, realMode) {
        if (!realMode || !inflationPct) return nominal;
        return (1 + nominal) / (1 + inflationPct / 100) - 1;
    }

    function capmPctFromWeightedBeta(weightedBeta) {
        return currentRiskFreeRate + weightedBeta * currentMarketPremium;
    }

    function computeCapmYieldPct(stocks, defaultBeta) {
        const fallbackBeta = Number.isFinite(defaultBeta) ? defaultBeta : 1.35;
        if (!Array.isArray(stocks) || stocks.length === 0) {
            return capmPctFromWeightedBeta(fallbackBeta);
        }
        let totalEquitiesPLN = 0;
        let weightedBetaSum = 0;
        stocks.forEach(st => {
            const plnVal = st.pln_value || 0;
            const beta = STOCK_BETAS[st.ticker] || 1.0;
            weightedBetaSum += plnVal * beta;
            totalEquitiesPLN += plnVal;
        });
        const weightedBeta = totalEquitiesPLN > 0 ? weightedBetaSum / totalEquitiesPLN : fallbackBeta;
        return capmPctFromWeightedBeta(weightedBeta);
    }

    function computeEquityExpectedReturn(holdingsDb, livePrices, fx) {
        if (!Array.isArray(holdingsDb)) return (currentRiskFreeRate + currentMarketPremium) / 100;
        const valueFn = typeof global.valueHoldingPln === 'function' ? global.valueHoldingPln : null;
        const stocks = holdingsDb
            .filter(h => h?.ticker)
            .map(h => {
                if (valueFn) {
                    const v = valueFn(h, fx, livePrices);
                    return v.ok ? { ticker: h.ticker, pln_value: v.plnValue } : null;
                }
                const price = (livePrices && livePrices[h.ticker]) || 0;
                const quoteCcy = (typeof global.instrumentQuoteCurrency === 'function')
                    ? global.instrumentQuoteCurrency(h.ticker) : 'USD';
                const rate = quoteCcy === 'USD' ? fx.usdpln : quoteCcy === 'EUR' ? fx.eurpln : 1;
                return { ticker: h.ticker, pln_value: h.shares * price * rate };
            })
            .filter(Boolean);
        return computeCapmYieldPct(stocks, 1.0) / 100;
    }

    function computeStockVolatility(holdingsDb, livePrices, fx) {
        let totalEquitiesPLN = 0;
        let weightedVolSum = 0;
        if (!Array.isArray(holdingsDb)) return DEFAULT_EQUITY_VOL;
        const valueFn = typeof global.valueHoldingPln === 'function' ? global.valueHoldingPln : null;

        holdingsDb.forEach(h => {
            let plnVal = 0;
            if (valueFn) {
                const v = valueFn(h, fx, livePrices);
                if (!v.ok) return;
                plnVal = v.plnValue;
            } else {
                const price = (livePrices && livePrices[h.ticker]) || 0;
                const quoteCcy = (typeof global.instrumentQuoteCurrency === 'function')
                    ? global.instrumentQuoteCurrency(h.ticker) : 'USD';
                const rate = quoteCcy === 'USD' ? fx.usdpln : quoteCcy === 'EUR' ? fx.eurpln : 1;
                plnVal = h.shares * price * rate;
            }
            const vol = STOCK_VOLATILITIES[h.ticker] || DEFAULT_EQUITY_VOL;
            weightedVolSum += plnVal * vol;
            totalEquitiesPLN += plnVal;
        });

        return totalEquitiesPLN > 0
            ? (weightedVolSum / totalEquitiesPLN) * VOL_CORRELATION_DISCOUNT
            : DEFAULT_EQUITY_VOL;
    }

    function computeBlendedSafeRate(cashPLN, cashEurPLN, loanPLN, bondRate) {
        const cashTotal = cashPLN + cashEurPLN;
        const loanTotal = loanPLN;
        const safeTotal = cashTotal + loanTotal;
        if (safeTotal <= 0) return bondRate;
        return ((cashTotal * CASH_YIELD) + (loanTotal * bondRate)) / safeTotal;
    }

    function computeNetworthBlendedRate(cashPLN, cashEurPLN, loanPLN, totalStocks, bondRate, equityRate) {
        const total = cashPLN + cashEurPLN + loanPLN + totalStocks;
        if (total <= 0) return bondRate;
        const safeRate = computeBlendedSafeRate(cashPLN, cashEurPLN, loanPLN, bondRate);
        const safeTotal = cashPLN + cashEurPLN + loanPLN;
        return ((safeTotal * safeRate) + (totalStocks * equityRate)) / total;
    }

    function initBuckets(baseType, params) {
        const taxFree = baseType === 'loan'
            ? params.loan
            : baseType === 'stocks'
                ? 0
                : params.loan + params.cash + params.cashEurPLN;
        const taxable = baseType === 'stocks' ? params.totalStocks : baseType === 'loan' ? 0 : params.totalStocks;
        const basis = taxable > 0 ? params.investment : 0;
        return { taxFree, taxable, basis };
    }

    function growBucketsOneDay(buckets, rates, options) {
        const { baseType, cashPLN, cashEurPLN, loanPLN, stockVol, mcRandom } = options;
        const bondRate = rates.bondRate;
        const equityRate = rates.equityRate;
        // Deterministic (no shock) paths use equityRateDet when given: median growth = (1+mu)*exp(-sigma^2/2)-1
        // (horizon model). MC paths keep the arithmetic equityRate (drift) + shocks.
        const equityRateDet = rates.equityRateDet != null ? rates.equityRateDet : equityRate;

        if (baseType === 'loan') {
            buckets.taxFree *= Math.pow(1 + bondRate, 1 / DAYS_PER_YEAR);
            return;
        }

        if (baseType === 'stocks') {
            if (mcRandom != null) {
                const rDaily = (equityRate / DAYS_PER_YEAR) + stockVol * Math.sqrt(1 / DAYS_PER_YEAR) * mcRandom;
                buckets.taxable *= (1 + rDaily);
            } else {
                buckets.taxable *= Math.pow(1 + equityRateDet, 1 / DAYS_PER_YEAR);
            }
            return;
        }

        // networth - dual rate
        const safeRate = computeBlendedSafeRate(cashPLN, cashEurPLN, loanPLN, bondRate);
        buckets.taxFree *= Math.pow(1 + safeRate, 1 / DAYS_PER_YEAR);
        if (mcRandom != null) {
            const rDaily = (equityRate / DAYS_PER_YEAR) + stockVol * Math.sqrt(1 / DAYS_PER_YEAR) * mcRandom;
            buckets.taxable *= (1 + rDaily);
        } else {
            buckets.taxable *= Math.pow(1 + equityRateDet, 1 / DAYS_PER_YEAR);
        }
    }

    function applyWithdrawalOneDay(buckets, dailyWithdrawal) {
        const w_d = dailyWithdrawal;
        const totalBal = buckets.taxFree + buckets.taxable;
        if (totalBal <= 0 || w_d <= 0) return false;

        const taxFreeFrac = buckets.taxFree / totalBal;
        const taxableFrac = buckets.taxable / totalBal;

        let netFromTaxFree = w_d * taxFreeFrac;
        let netFromTaxable = w_d * taxableFrac;

        if (buckets.taxFree < netFromTaxFree) {
            const diff = netFromTaxFree - buckets.taxFree;
            netFromTaxable += diff;
            netFromTaxFree = buckets.taxFree;
        }

        const p = buckets.taxable > 0 ? Math.max(0, (buckets.taxable - buckets.basis) / buckets.taxable) : 0;
        const gross = netFromTaxable / (1 - BELKA_RATE * p);

        if (buckets.taxable >= gross) {
            const taxableBefore = buckets.taxable;
            buckets.taxable -= gross;
            if (taxableBefore > 0) {
                buckets.basis *= (buckets.taxable / taxableBefore);
            }
            buckets.taxFree -= netFromTaxFree;
        } else {
            const netFromTaxableAvail = buckets.taxable * (1 - BELKA_RATE * p);
            buckets.taxable = 0;
            buckets.basis = 0;
            const remainder = w_d - netFromTaxFree - netFromTaxableAvail;
            buckets.taxFree -= (netFromTaxFree + remainder);
        }

        return (buckets.taxFree + buckets.taxable) > 0 && buckets.taxFree >= 0;
    }

    function runDecumulation(config) {
        const buckets = initBuckets(config.baseType, config);
        const dailyW = config.monthlyWithdrawal / DAYS_PER_MONTH;
        const growOpts = {
            baseType: config.baseType,
            cashPLN: config.cash,
            cashEurPLN: config.cashEurPLN,
            loanPLN: config.loan,
            stockVol: config.stockVol || DEFAULT_EQUITY_VOL
        };
        const rates = { bondRate: config.bondRate, equityRate: config.equityRate, equityRateDet: config.equityRateDet };

        if ((buckets.taxFree + buckets.taxable) <= 0 || config.monthlyWithdrawal <= 0) return 0;

        let days = 0;
        while ((buckets.taxFree + buckets.taxable) > 0) {
            growBucketsOneDay(buckets, rates, growOpts);
            const alive = applyWithdrawalOneDay(buckets, dailyW);
            if (!alive) break;
            days++;
            if (days > MAX_DAYS) return Infinity;
        }
        return days;
    }

    /** Inflow earns the selected base rate (unknown future allocation → keep current mix or user split). */
    function applyCashflowSurplus(buckets, baseType, surplus, splitBondPct) {
        if (!(surplus > 0)) return;
        if (baseType === 'loan') {
            buckets.taxFree += surplus;
            return;
        }
        if (baseType === 'stocks') {
            buckets.taxable += surplus;
            buckets.basis += surplus;
            return;
        }
        const total = buckets.taxFree + buckets.taxable;
        let bondFrac;
        if (splitBondPct != null && Number.isFinite(Number(splitBondPct))) {
            bondFrac = Math.max(0, Math.min(1, Number(splitBondPct) / 100));
        } else {
            bondFrac = total > 0 ? (buckets.taxFree / total) : 0.5;
        }
        if (total <= 0 && (splitBondPct == null || !Number.isFinite(Number(splitBondPct)))) {
            buckets.taxable += surplus;
            buckets.basis += surplus;
            return;
        }
        const toFree = surplus * bondFrac;
        const toTaxable = surplus - toFree;
        buckets.taxFree += toFree;
        buckets.taxable += toTaxable;
        buckets.basis += toTaxable;
    }

    function runMonthCashflow(buckets, rates, growOpts, daysInMonth, netMonthly) {
        const dailyNet = netMonthly / DAYS_PER_MONTH;
        for (let d = 0; d < daysInMonth; d++) {
            growBucketsOneDay(buckets, rates, growOpts);
            if (netMonthly > 0) {
                if (!applyWithdrawalOneDay(buckets, dailyNet)) return false;
            } else if (netMonthly < 0) {
                applyCashflowSurplus(buckets, growOpts.baseType, -dailyNet, growOpts.splitBondPct);
            }
        }
        return (buckets.taxFree + buckets.taxable) > 0;
    }

    /**
     * Two-phase plan:
     * 1) Today → accumulationEnd: known active inflow is saved; capital grows at NOMINAL rates.
     *    Bond coupon is NOT added as cash (it is already the growth of the loan bucket).
     * 2) After that → horizonEnd (age 90): withdraw, optionally inflate expenses, nominal growth.
     * Surviving to horizon returns Infinity.
     */
    function runRealistic(config) {
        const buckets = initBuckets(config.baseType, config);
        const growOpts = {
            baseType: config.baseType,
            cashPLN: config.cash,
            cashEurPLN: config.cashEurPLN,
            loanPLN: config.loan,
            stockVol: config.stockVol || DEFAULT_EQUITY_VOL,
            splitBondPct: config.splitBondPct
        };
        const rates = {
            bondRate: config.bondRateNominal != null ? config.bondRateNominal : config.bondRate,
            equityRate: config.equityRateNominal != null ? config.equityRateNominal : config.equityRate,
            equityRateDet: config.equityRateDetNominal != null ? config.equityRateDetNominal : config.equityRateDet
        };
        const endWorkDate = config.accumulationEnd || new Date('2030-02-28T23:59:59');
        const startDate = config.startDate || new Date();
        const horizonEnd = config.horizonEnd
            || new Date(startDate.getFullYear() + 90, startDate.getMonth(), startDate.getDate());
        const netSurplus = Math.max(0, config.netSurplus || 0);

        if ((buckets.taxFree + buckets.taxable) <= 0 || config.monthlyWithdrawal <= 0) return 0;

        let days = 0;
        let currDate = new Date(startDate.getTime());
        let monthIdx = 0;

        while (currDate < endWorkDate && currDate < horizonEnd) {
            const y = currDate.getFullYear();
            const m = currDate.getMonth();
            const daysInMonth = new Date(y, m + 1, 0).getDate();
            const daysLeft = Math.ceil((endWorkDate.getTime() - currDate.getTime()) / (24 * 3600 * 1000));
            const chunkDays = Math.min(daysInMonth - currDate.getDate() + 1, daysLeft);

            let activeIncome = netSurplus;
            if (typeof config.getMonthEconomics === 'function') {
                const econ = config.getMonthEconomics(monthIdx, new Date(y, m, 1));
                activeIncome = econ.activeIncome || 0;
            }
            const netMonthly = -activeIncome;

            const alive = runMonthCashflow(buckets, rates, growOpts, chunkDays, netMonthly);
            if (!alive) return days;
            days += chunkDays;
            currDate.setDate(currDate.getDate() + chunkDays);
            monthIdx++;
            if (days > MAX_DAYS) return Infinity;
        }

        let monthExpenses = config.monthlyWithdrawal;
        const inflationMonthly = (config.realMode && config.inflationPct)
            ? Math.pow(1 + config.inflationPct / 100, 1 / 12) - 1
            : 0;
        let decMonthIdx = 0;

        while ((buckets.taxFree + buckets.taxable) > 0 && currDate < horizonEnd) {
            const y = currDate.getFullYear();
            const m = currDate.getMonth();
            const daysInMonth = new Date(y, m + 1, 0).getDate();
            const chunkDays = Math.min(
                daysInMonth - currDate.getDate() + 1,
                Math.ceil((horizonEnd.getTime() - currDate.getTime()) / (24 * 3600 * 1000))
            );
            if (chunkDays <= 0) break;

            const alive = runMonthCashflow(buckets, rates, growOpts, chunkDays, monthExpenses);
            if (!alive) break;
            days += chunkDays;
            currDate = new Date(y, m + 1, 1);
            decMonthIdx++;
            if (inflationMonthly) monthExpenses *= (1 + inflationMonthly);
            if (days > MAX_DAYS) return Infinity;
        }

        if (currDate >= horizonEnd && (buckets.taxFree + buckets.taxable) > 0) return Infinity;
        return days;
    }

    /**
     * Full survival simulation: expenses vs known income (budget schedule + loan interest).
     * Net gap each month is withdrawn from / deposited to portfolio (dual-rate + Belka).
     */
    function runSurvivalSim(config) {
        const buckets = initBuckets(config.baseType, config);
        const growOpts = {
            baseType: config.baseType,
            cashPLN: config.cash,
            cashEurPLN: config.cashEurPLN,
            loanPLN: config.loan,
            stockVol: config.stockVol || DEFAULT_EQUITY_VOL
        };
        const rates = { bondRate: config.bondRate, equityRate: config.equityRate, equityRateDet: config.equityRateDet };
        const startDate = config.startDate || new Date();
        const inflationMonthly = config.inflationPct ? Math.pow(1 + config.inflationPct / 100, 1 / 12) - 1 : 0;

        const empty = {
            totalDays: 0, broke: true, monthsIncomeCovered: 0, monthsPortfolioUsed: 0,
            endingNetWorth: 0, firstPortfolioMonth: null, avgNetGap: 0
        };
        if ((buckets.taxFree + buckets.taxable) <= 0 || !config.monthlyExpenses) return empty;

        let days = 0;
        let monthExpenses = config.monthlyExpenses;
        let monthIdx = 0;
        let monthsIncomeCovered = 0;
        let monthsPortfolioUsed = 0;
        let firstPortfolioMonth = null;
        let totalNetGap = 0;
        let currDate = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());

        while (days < MAX_DAYS) {
            const y = currDate.getFullYear();
            const m = currDate.getMonth();
            const daysInMonth = new Date(y, m + 1, 0).getDate();
            const chunkDays = daysInMonth - currDate.getDate() + 1;

            let activeIncome = 0;
            let passiveIncome = 0;
            if (typeof config.getMonthEconomics === 'function') {
                const econ = config.getMonthEconomics(monthIdx, new Date(y, m, 1));
                activeIncome = econ.activeIncome || 0;
                passiveIncome = econ.passiveIncome || 0;
            }

            const income = activeIncome + passiveIncome;
            const netMonthly = monthExpenses - income;
            totalNetGap += Math.max(0, netMonthly);

            if (netMonthly <= 0) {
                monthsIncomeCovered++;
                const alive = runMonthCashflow(buckets, rates, growOpts, chunkDays, netMonthly);
                if (!alive) {
                    days += chunkDays;
                    return {
                        totalDays: days, broke: true, monthsIncomeCovered, monthsPortfolioUsed,
                        endingNetWorth: buckets.taxFree + buckets.taxable, firstPortfolioMonth,
                        avgNetGap: monthsPortfolioUsed > 0 ? totalNetGap / monthsPortfolioUsed : 0
                    };
                }
            } else {
                monthsPortfolioUsed++;
                if (firstPortfolioMonth === null) {
                    firstPortfolioMonth = `${y}-${String(m + 1).padStart(2, '0')}`;
                }
                const alive = runMonthCashflow(buckets, rates, growOpts, chunkDays, netMonthly);
                if (!alive) {
                    days += chunkDays;
                    return {
                        totalDays: days, broke: true, monthsIncomeCovered, monthsPortfolioUsed,
                        endingNetWorth: 0, firstPortfolioMonth,
                        avgNetGap: monthsPortfolioUsed > 0 ? totalNetGap / monthsPortfolioUsed : 0
                    };
                }
            }

            days += chunkDays;
            currDate = new Date(y, m + 1, 1);
            monthIdx++;
            if (config.realMode) monthExpenses *= (1 + inflationMonthly);
            if (days > MAX_DAYS) {
                return {
                    totalDays: Infinity,
                    broke: false,
                    monthsIncomeCovered,
                    monthsPortfolioUsed,
                    endingNetWorth: buckets.taxFree + buckets.taxable,
                    firstPortfolioMonth,
                    avgNetGap: monthsPortfolioUsed > 0 ? totalNetGap / monthsPortfolioUsed : 0
                };
            }
        }

        return {
            totalDays: Infinity,
            broke: false,
            monthsIncomeCovered,
            monthsPortfolioUsed,
            endingNetWorth: buckets.taxFree + buckets.taxable,
            firstPortfolioMonth,
            avgNetGap: monthsPortfolioUsed > 0 ? totalNetGap / monthsPortfolioUsed : 0
        };
    }

    function runMonteCarlo(config) {
        if (config.baseType === 'loan') {
            const days = runDecumulation(config);
            return {
                p90: days, p50: days, p10: days,
                prob2Y: days >= 2 * DAYS_PER_YEAR ? 100 : 0,
                prob5Y: days >= 5 * DAYS_PER_YEAR ? 100 : 0,
                prob10Y: days >= 10 * DAYS_PER_YEAR ? 100 : 0,
                prob30Y: days >= 30 * DAYS_PER_YEAR ? 100 : 0,
                stockVol: 0,
                deterministic: true
            };
        }

        const numTrials = config.trials || MC_TRIALS;
        const nrm = config.seed != null ? seededNormal(config.seed) : randomNormal; // seed => reproducible percentiles
        const dailyW = config.monthlyWithdrawal / DAYS_PER_MONTH;
        const stockVol = config.stockVol || DEFAULT_EQUITY_VOL;
        const survivalDays = [];

        for (let t = 0; t < numTrials; t++) {
            const buckets = initBuckets(config.baseType, config);
            const growOpts = {
                baseType: config.baseType,
                cashPLN: config.cash,
                cashEurPLN: config.cashEurPLN,
                loanPLN: config.loan,
                stockVol
            };
            const rates = { bondRate: config.bondRate, equityRate: config.equityRate };
            let days = 0;

            if (config.realistic) {
                const endWorkDate = config.accumulationEnd || new Date('2030-02-28T23:59:59');
                const startDate = config.startDate || new Date();
                const netSurplus = Math.max(0, config.netSurplus || 0);
                let currDate = new Date(startDate.getTime());
                let lastAddedMonth = currDate.getMonth();

                while (currDate < endWorkDate) {
                    growBucketsOneDay(buckets, rates, { ...growOpts, mcRandom: nrm() });
                    currDate.setDate(currDate.getDate() + 1);
                    days++;
                    if (currDate.getMonth() !== lastAddedMonth) {
                        buckets.taxable += netSurplus;
                        buckets.basis += netSurplus;
                        lastAddedMonth = currDate.getMonth();
                    }
                }
            }

            while ((buckets.taxFree + buckets.taxable) > 0) {
                growBucketsOneDay(buckets, rates, { ...growOpts, mcRandom: nrm() });
                const alive = applyWithdrawalOneDay(buckets, dailyW);
                if (!alive) break;
                days++;
                if (days > MAX_DAYS) { days = MAX_DAYS; break; }
            }
            survivalDays.push(days);
        }

        survivalDays.sort((a, b) => a - b);
        return {
            p90: survivalDays[Math.floor(numTrials * 0.10)],
            p50: survivalDays[Math.floor(numTrials * 0.50)],
            p10: survivalDays[Math.floor(numTrials * 0.90)],
            prob2Y: (survivalDays.filter(d => d >= 2 * DAYS_PER_YEAR).length / numTrials) * 100,
            prob5Y: (survivalDays.filter(d => d >= 5 * DAYS_PER_YEAR).length / numTrials) * 100,
            prob10Y: (survivalDays.filter(d => d >= 10 * DAYS_PER_YEAR).length / numTrials) * 100,
            prob30Y: (survivalDays.filter(d => d >= 30 * DAYS_PER_YEAR).length / numTrials) * 100,
            stockVol: stockVol * 100,
            deterministic: false
        };
    }

    function projectAccumulation(config) {
        const buckets = initBuckets(config.baseType || 'networth', config);
        const growOpts = {
            baseType: config.baseType || 'networth',
            cashPLN: config.cash,
            cashEurPLN: config.cashEurPLN,
            loanPLN: config.loan,
            stockVol: config.stockVol || DEFAULT_EQUITY_VOL
        };
        const rates = { bondRate: config.bondRate, equityRate: config.equityRate, equityRateDet: config.equityRateDet };
        const endDate = config.accumulationEnd || new Date('2030-02-28T23:59:59');
        const startDate = config.startDate || new Date();
        const netSurplus = Math.max(0, config.netSurplus || 0);
        const surplusEnd = config.surplusEnd || endDate;

        let currDate = new Date(startDate.getTime());
        let lastAddedMonth = currDate.getMonth();

        while (currDate < endDate) {
            growBucketsOneDay(buckets, rates, growOpts);
            currDate.setDate(currDate.getDate() + 1);
            if (currDate.getMonth() !== lastAddedMonth) {
                if (currDate <= surplusEnd && netSurplus > 0) {
                    buckets.taxable += netSurplus;
                    buckets.basis += netSurplus;
                }
                lastAddedMonth = currDate.getMonth();
            }
        }

        return {
            netWorth: buckets.taxFree + buckets.taxable,
            taxFree: buckets.taxFree,
            taxable: buckets.taxable,
            basis: buckets.basis
        };
    }

    function mcPercentile(sorted, p) {
        if (!sorted.length) return 0;
        return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
    }

    /**
     * Multi-horizon growth projection with Monte Carlo (single pass per trial).
     * horizons: [{ key, endDate, label? }]
     * stocksOnly: report taxable bucket only (stock sleeve).
     */
    function projectGrowthHorizonsMC(config, horizons) {
        const numTrials = config.trials || 500;
        const stockVol = config.stockVol || DEFAULT_EQUITY_VOL;
        const startDate = new Date((config.startDate || new Date()).getTime());
        const surplusEnd = config.surplusEnd || new Date('2030-02-28T23:59:59');
        const netSurplus = Math.max(0, config.netSurplus || 0);
        const baseType = config.baseType || 'stocks';
        const stocksOnly = config.stocksOnly != null ? !!config.stocksOnly : baseType === 'stocks';
        const sortedHorizons = [...horizons]
            .filter(h => h.endDate > startDate)
            .sort((a, b) => a.endDate.getTime() - b.endDate.getTime());

        const valuesByKey = {};
        sortedHorizons.forEach(h => { valuesByKey[h.key] = []; });

        const growOptsBase = {
            baseType,
            cashPLN: config.cash,
            cashEurPLN: config.cashEurPLN,
            loanPLN: config.loan,
            stockVol
        };
        const rates = { bondRate: config.bondRate, equityRate: config.equityRate };

        for (let t = 0; t < numTrials; t++) {
            const buckets = initBuckets(baseType, config);
            let currDate = new Date(startDate.getTime());
            let lastAddedMonth = currDate.getMonth();

            for (let hIdx = 0; hIdx < sortedHorizons.length; hIdx++) {
                const target = sortedHorizons[hIdx].endDate;
                while (currDate < target) {
                    growBucketsOneDay(buckets, rates, { ...growOptsBase, mcRandom: randomNormal() });
                    currDate.setDate(currDate.getDate() + 1);
                    if (currDate.getMonth() !== lastAddedMonth) {
                        if (currDate <= surplusEnd && netSurplus > 0) {
                            buckets.taxable += netSurplus;
                            buckets.basis += netSurplus;
                        }
                        lastAddedMonth = currDate.getMonth();
                    }
                }
                const val = stocksOnly ? buckets.taxable : (buckets.taxFree + buckets.taxable);
                valuesByKey[sortedHorizons[hIdx].key].push(val);
            }
        }

        const horizonResults = {};
        sortedHorizons.forEach(h => {
            const arr = valuesByKey[h.key].sort((a, b) => a - b);
            horizonResults[h.key] = {
                label: h.label || h.key,
                p10: mcPercentile(arr, 0.10),
                p50: mcPercentile(arr, 0.50),
                p90: mcPercentile(arr, 0.90)
            };
        });

        return {
            horizons: horizonResults,
            stockVol: stockVol * 100,
            trials: numTrials,
            stocksOnly,
            baseType
        };
    }

    function getModelDescription(baseType) {
        if (baseType === 'loan') {
            return {
                label: 'Private Bond',
                method: 'Deterministyczny - stała stopa, procent składany dzienny',
                mcNote: 'Obligacja ma stałą stopę - MC nie dodaje informacji'
            };
        }
        if (baseType === 'stocks') {
            return {
                label: 'Portfel Akcji',
                method: 'CAPM + losowa zmienność (MC) - uwzględnia gorsze lata',
                mcNote: 'Patrz percentyle MC - mediana to środek, p90 to konserwatywny scenariusz'
            };
        }
        return {
            label: 'Cały Majątek',
            method: 'Dual-rate: obligacja/gotówka @ stała stopa, akcje @ CAPM + MC',
            mcNote: 'Bezpieczna część rośnie deterministycznie, akcje losowo'
        };
    }

    function buildSimConfig(baseType, params) {
        const bondNominal = params.bondRateOverride != null ? params.bondRateOverride / 100 : params.loanRate / 100;
        const equityNominal = params.equityRateOverride != null ? params.equityRateOverride / 100 : params.equityRate;
        const realMode = !!params.realMode;
        const inflationPct = params.inflationPct || 0;

        return {
            baseType,
            loan: params.loan,
            cash: params.cash,
            cashEurPLN: params.cashEurPLN,
            totalStocks: params.totalStocks,
            investment: params.investment,
            bondRate: toEffectiveRate(bondNominal, inflationPct, realMode),
            equityRate: toEffectiveRate(equityNominal, inflationPct, realMode),
            bondRateNominal: bondNominal,
            equityRateNominal: equityNominal,
            equityRateDet: params.equityRateDetOverride != null ? toEffectiveRate(params.equityRateDetOverride / 100, inflationPct, realMode) : undefined,
            equityRateDetNominal: params.equityRateDetOverride != null ? params.equityRateDetOverride / 100 : undefined,
            seed: params.seed,
            stockVol: params.stockVol,
            monthlyWithdrawal: params.monthlyWithdrawal,
            accumulationEnd: params.accumulationEnd,
            startDate: params.startDate,
            horizonEnd: params.horizonEnd,
            netSurplus: params.netSurplus,
            splitBondPct: params.splitBondPct,
            realMode,
            inflationPct,
            getMonthEconomics: params.getMonthEconomics
        };
    }

    /**
     * Projects portfolio forward from startDate to targetDate (e.g. from today to 2028-07-07).
     * Calculates:
     * - Compounding of initial loan, stocks, cash
     * - Compounding of monthly inflows (surplus/deposits) up to accumulationEnd (2030-02-28)
     * - Inflows are allocated between loan and stocks according to splitBondPct
     */
    function projectForwardToBaseDate(options) {
        const startDate = new Date(options.startDate || new Date());
        startDate.setHours(12, 0, 0, 0);
        const targetDate = new Date(options.targetDate || startDate);
        targetDate.setHours(12, 0, 0, 0);
        const baseType = options.baseType || 'networth';

        const initialLoan = Number(options.loan) || 0;
        const initialCash = Number(options.cash) || 0;
        const initialCashEurPLN = Number(options.cashEurPLN) || 0;
        const initialStocks = Number(options.totalStocks) || 0;
        const initialBasis = Number(options.investment) || 0;

        const bondRate = Number(options.bondRate) || 0.07;
        const equityRate = Number(options.equityRate) || 0.0934;
        const splitBondPct = (options.splitBondPct != null && Number.isFinite(Number(options.splitBondPct)))
            ? Math.max(0, Math.min(100, Number(options.splitBondPct)))
            : 50;
        const accumulationEnd = options.accumulationEnd || new Date('2030-02-28T23:59:59');

        if (targetDate <= startDate) {
            return {
                daysTotal: 0,
                initialBondGrown: initialLoan,
                initialStocksGrown: initialStocks,
                initialCashGrown: initialCash + initialCashEurPLN,
                totalDeposits: 0,
                totalDepositsBond: 0,
                totalDepositsStock: 0,
                grownDepositsBond: 0,
                grownDepositsStock: 0,
                growthDeposits: 0,
                growthDepositsBond: 0,
                growthDepositsStock: 0,
                growthDepositsStockNet: 0,
                growthDepositsNet: 0,
                growthInitial: 0,
                growthInitialBond: 0,
                growthInitialStock: 0,
                growthInitialStockNet: 0,
                growthInitialCash: 0,
                growthInitialNet: 0,
                bondAtTarget: initialLoan,
                stocksAtTarget: initialStocks,
                cashAtTarget: initialCash + initialCashEurPLN,
                totalAtTarget: initialLoan + initialStocks + initialCash + initialCashEurPLN,
                baseAtTarget: (baseType === 'loan') ? initialLoan : (baseType === 'stocks' ? initialStocks : (initialLoan + initialStocks + initialCash + initialCashEurPLN)),
                basisAtTarget: initialBasis,
                monthsCount: 0
            };
        }

        const daysTotal = Math.max(0, calendarDaysBetween(startDate, targetDate));
        const yearsTotal = daysTotal / DAYS_PER_YEAR;

        // 1. Initial capital growth
        let initialBondGrown;
        if (typeof options.getLoanValueAtDate === 'function') {
            const iso = targetDate.toISOString().slice(0, 10);
            initialBondGrown = options.getLoanValueAtDate(iso);
        } else {
            initialBondGrown = initialLoan * Math.pow(1 + bondRate, yearsTotal);
        }
        const initialStocksGrown = initialStocks * Math.pow(1 + equityRate, yearsTotal);
        const cashTotal0 = initialCash + initialCashEurPLN;
        const initialCashGrown = cashTotal0 * Math.pow(1 + CASH_YIELD, yearsTotal);

        // 2. Monthly deposits between startDate and targetDate
        let totalDeposits = 0;
        let totalDepositsBond = 0;
        let totalDepositsStock = 0;
        let grownDepositsBond = 0;
        let grownDepositsStock = 0;
        let basisAdded = 0;
        let monthsCount = 0;

        let curMonth = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 1, 12, 0, 0);
        while (curMonth <= targetDate) {
            if (curMonth <= accumulationEnd) {
                let dep = 0;
                if (typeof options.getDeposit === 'function') {
                    dep = options.getDeposit(curMonth);
                } else if (Number.isFinite(options.netSurplus)) {
                    dep = options.netSurplus;
                }
                if (dep > 0) {
                    monthsCount++;
                    totalDeposits += dep;
                    let dBond = dep * (splitBondPct / 100);
                    let dStock = dep - dBond;
                    if (baseType === 'loan') { dBond = dep; dStock = 0; }
                    else if (baseType === 'stocks') { dBond = 0; dStock = dep; }

                    totalDepositsBond += dBond;
                    totalDepositsStock += dStock;
                    basisAdded += dStock;

                    const daysLeft = Math.max(0, calendarDaysBetween(curMonth, targetDate));
                    const yearsLeft = daysLeft / DAYS_PER_YEAR;
                    grownDepositsBond += dBond * Math.pow(1 + bondRate, yearsLeft);
                    grownDepositsStock += dStock * Math.pow(1 + equityRate, yearsLeft);
                }
            }
            curMonth = new Date(curMonth.getFullYear(), curMonth.getMonth() + 1, 1, 12, 0, 0);
        }

        const bondAtTarget = initialBondGrown + grownDepositsBond;
        const stocksAtTarget = initialStocksGrown + grownDepositsStock;
        const cashAtTarget = initialCashGrown;
        const totalAtTarget = bondAtTarget + stocksAtTarget + cashAtTarget;

        const growthDepositsBond = grownDepositsBond - totalDepositsBond;
        const growthDepositsStock = grownDepositsStock - totalDepositsStock;
        const growthDepositsStockNet = Math.max(0, growthDepositsStock) * (1 - 0.19);
        const growthDepositsNet = growthDepositsBond + growthDepositsStockNet;

        const growthInitialBond = initialBondGrown - initialLoan;
        const growthInitialStock = initialStocksGrown - initialStocks;
        const growthInitialStockNet = Math.max(0, growthInitialStock) * (1 - 0.19);
        const growthInitialCash = initialCashGrown - cashTotal0;
        const growthInitialNet = growthInitialBond + growthInitialStockNet + growthInitialCash;

        const growthDeposits = growthDepositsBond + growthDepositsStock;
        const growthInitial = growthInitialBond + growthInitialStock + growthInitialCash;

        let baseAtTarget = totalAtTarget;
        if (baseType === 'loan') baseAtTarget = bondAtTarget;
        else if (baseType === 'stocks') baseAtTarget = stocksAtTarget;

        return {
            daysTotal,
            initialBondGrown,
            initialStocksGrown,
            initialCashGrown,
            totalDeposits,
            totalDepositsBond,
            totalDepositsStock,
            grownDepositsBond,
            grownDepositsStock,
            growthDeposits,
            growthDepositsBond,
            growthDepositsStock,
            growthDepositsStockNet,
            growthDepositsNet,
            growthInitial,
            growthInitialBond,
            growthInitialStock,
            growthInitialStockNet,
            growthInitialCash,
            growthInitialNet,
            bondAtTarget,
            stocksAtTarget,
            cashAtTarget,
            totalAtTarget,
            baseAtTarget,
            basisAtTarget: initialBasis + basisAdded,
            monthsCount
        };
    }


    // =====================================================================================
    // HORIZON-AWARE EXPECTED-RETURN MODEL (added 2026-09-30; method: PROJECTION_METHOD.md)
    // Parameters live in projection_params.json -> js/projection_params.js (window.PROJECTION_PARAMS),
    // regenerated by refresh_projection_params.py. Per ticker: expected ARITHMETIC annual return in PLN
    // for horizons H (CAPM with horizon-matched US Treasury rf(H), Blume beta, ERP(H), blended with a
    // per-stock implied return from fundamentals), PLN volatility and a shrunk correlation matrix.
    // Portfolio: mu_p(H) = sum w_i mu_i(H) (live PLN weights), sigma_p = sqrt(w' Sigma w).
    // Median (typical) path: log growth g(H) = ln(1+mu_p(H)) - sigma_p^2/2 (volatility drag).
    // Monte Carlo: monthly lognormal steps with the same drift curve + unit-variance Student-t shocks.
    // Legacy flat-CAPM functions above are untouched and remain the fallback.
    // =====================================================================================
    const HorizonModel = (function () {
        function getParams(p) {
            if (p) return p;
            return (typeof global !== 'undefined' && global.PROJECTION_PARAMS) ? global.PROJECTION_PARAMS : null;
        }
        function isReady(p) {
            const P = getParams(p);
            return !!(P && P.tickers && P.corr && Array.isArray(P.config?.horizons));
        }
        /** Linear interpolation on a {"1":v,"5":v,...} map; flat beyond the ends. */
        function interpMap(map, h) {
            const pts = Object.keys(map || {}).map(k => [parseFloat(k), map[k]])
                .filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]))
                .sort((a, b) => a[0] - b[0]);
            if (!pts.length) return NaN;
            if (h <= pts[0][0]) return pts[0][1];
            for (let i = 1; i < pts.length; i++) {
                if (h <= pts[i][0]) {
                    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
                    return y0 + (y1 - y0) * (h - x0) / (x1 - x0);
                }
            }
            return pts[pts.length - 1][1];
        }
        /** Parameters used for a ticker that is NOT in projection_params (new buy etc.): flagged approximation. */
        function fallbackInfo(P, ticker) {
            const fb = P.config.fallback || {};
            const hasLegacyBeta = Object.prototype.hasOwnProperty.call(STOCK_BETAS, ticker);
            const hasLegacyVol = Object.prototype.hasOwnProperty.call(STOCK_VOLATILITIES, ticker);
            const beta = hasLegacyBeta ? STOCK_BETAS[ticker] : (fb.beta || 1.0);
            const vol = hasLegacyVol ? STOCK_VOLATILITIES[ticker] : ((fb.volPct || 30) / 100);
            return {
                ticker, beta, vol,
                betaSource: hasLegacyBeta ? 'STOCK_BETAS (simulation-engine.js)' : `domyślna β=${beta} (rynek)`,
                volSource: hasLegacyVol ? 'STOCK_VOLATILITIES (simulation-engine.js)' : `domyślna σ=${Math.round(vol * 100)}%`,
                corr: fb.corr ?? 0.3
            };
        }
        /** Fallback expected return: CAPM with Blume beta, rf(H), ERP(H) (no fundamentals). */
        function fallbackExpected(P, ticker, h) {
            const fi = fallbackInfo(P, ticker);
            const blume = P.config.blume || [0.67, 0.33];
            const rf = interpMap(P.derived.rfUSByHorizon, h);
            const erp = interpMap(P.derived.erpByHorizon, h);
            return rf + (blume[0] * fi.beta + blume[1]) * erp;
        }
        function tickerExpected(P, ticker, h) {
            const t = P.tickers[ticker];
            return t ? interpMap(t.expectedArith, h) : fallbackExpected(P, ticker, h);
        }
        function tickerVol(P, ticker) {
            const t = P.tickers[ticker];
            return t && Number.isFinite(t.volPLN) ? t.volPLN : fallbackInfo(P, ticker).vol;
        }
        function corrOf(P, a, b) {
            if (a === b) return 1;
            const idx = P.corr.tickers;
            const i = idx.indexOf(a), j = idx.indexOf(b);
            if (i < 0 || j < 0) return P.config.fallback?.corr ?? 0.3;
            return P.corr.matrix[i][j];
        }
        /**
         * stocks: [{ticker, pln_value}] or [{ticker, shares, price, fx_rate|currency}] -> normalized weights {ticker: w}.
         * Merges duplicate tickers (XTB + TR). fx: optional {usdpln, eurpln} used when pln_value is missing.
         */
        function weightsFromStocks(stocks, fx) {
            const w = {};
            let tot = 0;
            (stocks || []).forEach(s => {
                if (!s || !s.ticker) return;
                let v = Number(s.pln_value);
                if (!(v > 0)) {
                    const ccy = String(s.currency || 'USD').toUpperCase();
                    const rate = Number(s.fx_rate) > 0 ? Number(s.fx_rate)
                        : ccy === 'PLN' ? 1 : ccy === 'EUR' ? Number(fx?.eurpln) || 0 : Number(fx?.usdpln) || 0;
                    v = (Number(s.shares) || 0) * (Number(s.price) || 0) * rate;
                }
                if (!(v > 0)) return;
                w[s.ticker] = (w[s.ticker] || 0) + v;
                tot += v;
            });
            if (tot <= 0) return {};
            Object.keys(w).forEach(k => { w[k] /= tot; });
            return w;
        }
        /** Same valuation path as computeEquityExpectedReturn -> weights (live holdings + live prices). */
        function weightsFromHoldings(holdingsDb, livePrices, fx) {
            if (!Array.isArray(holdingsDb)) return {};
            const valueFn = typeof global.valueHoldingPln === 'function' ? global.valueHoldingPln : null;
            const stocks = holdingsDb.filter(h => h && h.ticker).map(h => {
                if (valueFn) {
                    const v = valueFn(h, fx, livePrices);
                    return v.ok ? { ticker: h.ticker, pln_value: v.plnValue } : null;
                }
                const price = (livePrices && livePrices[h.ticker]) || 0;
                const quoteCcy = (typeof global.instrumentQuoteCurrency === 'function') ? global.instrumentQuoteCurrency(h.ticker) : 'USD';
                const rate = quoteCcy === 'USD' ? fx.usdpln : quoteCcy === 'EUR' ? fx.eurpln : 1;
                return { ticker: h.ticker, pln_value: (h.shares || 0) * price * rate };
            }).filter(Boolean);
            return weightsFromStocks(stocks);
        }
        /** Which weights have per-ticker parameters and which use the flagged CAPM fallback. */
        function coverage(weights, params) {
            const P = getParams(params);
            const out = { coveredWeight: 0, unknown: [], known: [] };
            if (!P) return out;
            Object.keys(weights || {}).sort((a, b) => weights[b] - weights[a]).forEach(k => {
                if (P.tickers[k]) { out.coveredWeight += weights[k]; out.known.push(k); }
                else out.unknown.push({ ...fallbackInfo(P, k), weight: weights[k], expected10: fallbackExpected(P, k, 10) });
            });
            return out;
        }
        function daysBetweenIso(iso, now) {
            const d = iso ? new Date(String(iso).slice(0, 10) + 'T12:00:00') : null;
            if (!d || isNaN(d.getTime())) return null;
            return Math.floor((now.getTime() - d.getTime()) / 86400000);
        }
        /** Staleness of params (auto-refreshed weekly) and of manual macro inputs (ERP, CMA median). */
        function staleness(params, now) {
            const P = getParams(params);
            now = now || new Date();
            if (!P) return null;
            const C = P.config || {};
            const lim = C.staleness || { paramsDays: 14, manualDays: 90 };
            const r = {
                paramsDate: P.generated || P.asOf, paramsAgeDays: daysBetweenIso(P.generated || P.asOf, now),
                curveDate: C.usCurve?.date, curveAgeDays: daysBetweenIso(C.usCurve?.date, now),
                erpDate: C.erpImpliedDate || null, erpAgeDays: daysBetweenIso(C.erpImpliedDate, now),
                cmaDate: C.cma10yGeoDate || null, cmaAgeDays: daysBetweenIso(C.cma10yGeoDate, now),
                limits: lim, warnings: []
            };
            if (r.paramsAgeDays == null || r.paramsAgeDays > lim.paramsDays) {
                r.warnings.push(`Parametry modelu z ${r.paramsDate || '?'} (${r.paramsAgeDays ?? '?'} dni) - starsze niż ${lim.paramsDays} dni; sprawdź cron refresh_projection_params.py`);
            }
            if (r.curveAgeDays != null && r.curveAgeDays > lim.paramsDays) {
                r.warnings.push(`Krzywa UST z ${r.curveDate} (${r.curveAgeDays} dni) - nie odświeżyła się automatycznie`);
            }
            if (r.erpAgeDays == null || r.erpAgeDays > lim.manualDays) {
                r.warnings.push(`ERP Damodaran z ${r.erpDate || '?'} (${r.erpAgeDays ?? '?'} dni) - wpis ręczny starszy niż ${lim.manualDays} dni`);
            }
            if (r.cmaAgeDays == null || r.cmaAgeDays > lim.manualDays) {
                r.warnings.push(`Mediana CMA z ${r.cmaDate || '?'} (${r.cmaAgeDays ?? '?'} dni) - wpis ręczny starszy niż ${lim.manualDays} dni`);
            }
            return r;
        }
        function portfolioVol(P, weights) {
            const ks = Object.keys(weights);
            let v = 0;
            for (const a of ks) for (const b of ks) {
                v += weights[a] * weights[b] * tickerVol(P, a) * tickerVol(P, b) * corrOf(P, a, b);
            }
            return Math.sqrt(Math.max(0, v));
        }
        /**
         * Portfolio stats at horizon h (years). opts: {realMode, inflationPct}.
         * Returns arithmetic mean muArith, vol, logGrowth (median, per year) and medianAnnual = e^g - 1.
         */
        function portfolioStats(weights, h, opts, params) {
            const P = getParams(params);
            opts = opts || {};
            const ks = Object.keys(weights || {});
            if (!P || !ks.length) return null;
            const hh = Math.max(1, h); // below 1y use the 1y estimate
            let mu = 0, covered = 0;
            ks.forEach(k => {
                mu += weights[k] * tickerExpected(P, k, hh);
                if (P.tickers[k]) covered += weights[k];
            });
            const vol = portfolioVol(P, weights);
            const infl = (opts.realMode && opts.inflationPct) ? Math.log(1 + opts.inflationPct / 100) : 0;
            const logGrowth = Math.log(1 + mu) - vol * vol / 2 - infl;
            const muOut = infl ? (1 + mu) / (1 + opts.inflationPct / 100) - 1 : mu;
            return { muArith: muOut, muArithNominal: mu, vol, logGrowth, medianAnnual: Math.exp(logGrowth) - 1, coverage: covered, horizon: h };
        }
        /** Cumulative median log growth G(t) = t * g(t) for t years (t<=1 uses the 1y rate). */
        function cumLogGrowth(weights, t, opts, params) {
            if (t <= 0) return 0;
            const s = portfolioStats(weights, t, opts, params);
            return s ? s.logGrowth * t : 0;
        }
        /**
         * Per-ticker growth for a chosen horizon h (years): median path + p10/p90 band per name.
         * weights: {ticker: w} (live PLN weights). plnValues: {ticker: PLN now} optional -
         * falls back to weight shares of 1 (then future* are growth multiples, not PLN).
         * Same math as portfolioStats but per ticker (own vol, no correlation).
         * Returns rows sorted by futureMedian desc.
         */
        function perTickerGrowth(weights, h, plnValues, opts, params) {
            const P = getParams(params);
            opts = opts || {};
            const ks = Object.keys(weights || {});
            if (!P || !ks.length) return [];
            const hh = Math.max(1, h);
            const infl = (opts.realMode && opts.inflationPct) ? Math.log(1 + opts.inflationPct / 100) : 0;
            const Z = 1.2815515655446004; // 90th percentile of N(0,1)
            const rows = ks.map(k => {
                const muNom = tickerExpected(P, k, hh);
                const vol = tickerVol(P, k);
                const muOut = infl ? (1 + muNom) / (1 + opts.inflationPct / 100) - 1 : muNom;
                const g = Math.log(1 + muNom) - vol * vol / 2 - infl;
                const medianAnnual = Math.exp(g) - 1;
                const now = (plnValues && Number(plnValues[k]) > 0) ? Number(plnValues[k])
                    : (weights[k] || 0);
                const tot = g * hh, band = Z * vol * Math.sqrt(hh);
                return {
                    ticker: k, weight: weights[k] || 0, plnNow: now,
                    muArith: muOut, muArithNominal: muNom, vol, medianAnnual,
                    futureMedian: now * Math.exp(tot),
                    p10: now * Math.exp(tot - band), p90: now * Math.exp(tot + band),
                    hasParams: !!P.tickers[k], horizon: h
                };
            });
            rows.sort((a, b) => b.futureMedian - a.futureMedian);
            return rows;
        }
        function makeNormal(rng) {
            let spare = null;
            return function () {
                if (spare !== null) { const s = spare; spare = null; return s; }
                let u = 0, v = 0;
                while (u === 0) u = rng();
                while (v === 0) v = rng();
                const r = Math.sqrt(-2 * Math.log(u));
                spare = r * Math.sin(2 * Math.PI * v);
                return r * Math.cos(2 * Math.PI * v);
            };
        }
        /** Unit-variance Student-t (df>2); df<=2 or falsy -> standard normal. */
        function makeShock(rng, df) {
            const normal = makeNormal(rng);
            if (!df || df <= 2) return normal;
            const scale = Math.sqrt((df - 2) / df);
            const n = Math.round(df);
            return function () {
                let chi = 0;
                for (let i = 0; i < n; i++) { const z = normal(); chi += z * z; }
                return normal() / Math.sqrt(chi / n) * scale;
            };
        }
        const YEAR_MS = 365.25 * 24 * 3600 * 1000;
        /** Event grid: start, every 1st-of-month (surplus days) and each horizon end date, sorted. */
        function buildGrid(start, horizons) {
            const endMax = new Date(Math.max(...horizons.map(h => h.endDate.getTime())));
            const pts = [{ date: new Date(start.getTime()), monthStart: false }];
            let d = new Date(start.getFullYear(), start.getMonth() + 1, 1, 12, 0, 0);
            while (d <= endMax) {
                pts.push({ date: new Date(d.getTime()), monthStart: true });
                d = new Date(d.getFullYear(), d.getMonth() + 1, 1, 12, 0, 0);
            }
            horizons.forEach(h => pts.push({ date: new Date(h.endDate.getTime()), horizonKey: h.key }));
            pts.sort((a, b) => a.date - b.date || (a.monthStart ? -1 : 1));
            return pts;
        }
        function pct3(arr) {
            arr.sort((a, b) => a - b);
            return { p10: mcPercentile(arr, 0.10), p50: mcPercentile(arr, 0.50), p90: mcPercentile(arr, 0.90) };
        }
        /**
         * Horizon projection. config: {baseType:'stocks'|'networth'|'loan', loan, cash, cashEurPLN, totalStocks,
         *   investment, bondRate (effective annual), weights, startDate, horizons:[{key,endDate}], netSurplus,
         *   surplusEnd, realMode, inflationPct, trials, seed (default DEFAULT_MC_SEED), rng, antithetic (default true),
         *   stocksOnly, params}
         * Returns {det:{key:{netWorth,taxFree,taxable,basis}}, mc:{horizons:{key:{p10,p50,p90}}, byScope:{netWorth,stocks,safe}}, stats}
         * det = median path (no shocks). Surplus is added to stocks on each 1st of month <= surplusEnd.
         * MC is reproducible: same inputs + same seed => identical percentiles (antithetic pairs reduce noise).
         */
        function project(config) {
            const P = getParams(config.params);
            const baseType = config.baseType || 'networth';
            const start = new Date((config.startDate || new Date()).getTime());
            const horizons = (config.horizons || []).filter(h => h.endDate > start);
            const weights = config.weights || {};
            const opts = { realMode: !!config.realMode, inflationPct: config.inflationPct || 0 };
            const surplusEnd = config.surplusEnd || new Date('2030-02-28T23:59:59');
            const netSurplus = Math.max(0, config.netSurplus || 0);
            const stats1 = portfolioStats(weights, 1, opts, P);
            const vol = stats1 ? stats1.vol : DEFAULT_EQUITY_VOL;
            const safeRate = baseType === 'networth'
                ? computeBlendedSafeRate(config.cash || 0, config.cashEurPLN || 0, config.loan || 0, config.bondRate)
                : config.bondRate;
            const safeLog = Math.log(1 + safeRate);
            const stocksOnly = config.stocksOnly != null ? !!config.stocksOnly : baseType === 'stocks';
            const grid = horizons.length ? buildGrid(start, horizons) : [];
            const n = grid.length;
            // Precompute per-step arrays (fast inner loop)
            const dG = new Float64Array(n), sdt = new Float64Array(n), safeF = new Float64Array(n), dep = new Float64Array(n);
            const hKey = new Array(n).fill(null);
            let Gprev = 0;
            for (let i = 1; i < n; i++) {
                const tYears = (grid[i].date - start) / YEAR_MS;
                const Gi = cumLogGrowth(weights, tYears, opts, P);
                const dt = Math.max(0, (grid[i].date - grid[i - 1].date) / YEAR_MS);
                dG[i] = Gi - Gprev; Gprev = Gi;
                sdt[i] = vol * Math.sqrt(dt);
                safeF[i] = Math.exp(safeLog * dt);
                const stepSurplus = (typeof config.getDeposit === 'function')
                    ? config.getDeposit(grid[i].date)
                    : netSurplus;
                dep[i] = (grid[i].monthStart && grid[i].date <= surplusEnd && stepSurplus > 0 && baseType !== 'loan') ? stepSurplus : 0;
                hKey[i] = grid[i].horizonKey || null;
            }
            const b0 = initBuckets(baseType, config);
            if (baseType === 'loan') { b0.taxable = 0; b0.basis = 0; }

            // Cumulative shock variance to each horizon (for the control-variate correction below)
            const s2At = {};
            { let s2 = 0; for (let i = 1; i < n; i++) { s2 += sdt[i] * sdt[i]; if (hKey[i]) s2At[hKey[i]] = s2; } }
            function runPath(z, sign) {
                let taxFree = b0.taxFree, taxable = b0.taxable, basis = b0.basis, cz = 0;
                const out = {};
                for (let i = 1; i < n; i++) {
                    taxFree *= safeF[i];
                    const e = z ? sign * sdt[i] * z[i] : 0;
                    cz += e;
                    if (baseType !== 'loan' && taxable > 0) {
                        taxable *= Math.exp(dG[i] + e);
                    }
                    if (dep[i] > 0) { taxable += dep[i]; basis += dep[i]; }
                    if (hKey[i]) out[hKey[i]] = { netWorth: taxFree + taxable, taxFree, taxable, basis, cz };
                }
                return out;
            }
            const det = runPath(null, 0);
            const trials = Math.max(0, Math.round(config.trials || 0));
            const seed = config.seed != null ? config.seed : DEFAULT_MC_SEED;
            const antithetic = config.antithetic !== false;
            const df = P?.config?.studentTDf || 0;
            const controlVariate = config.controlVariate !== false && baseType !== 'loan';
            const mc = { horizons: {}, byScope: { netWorth: {}, stocks: {}, safe: {} }, byScopeRaw: { netWorth: {}, stocks: {}, safe: {} }, trials, seed, antithetic, controlVariate, stockVol: vol * 100, stocksOnly, baseType, studentTDf: df };
            if (trials > 0 && horizons.length) {
                const shock = makeShock(config.rng || mulberry32(seed), df);
                const vals = { netWorth: {}, stocks: {}, safe: {}, cz: {} };
                horizons.forEach(h => { vals.netWorth[h.key] = []; vals.stocks[h.key] = []; vals.safe[h.key] = []; vals.cz[h.key] = []; });
                const z = new Float64Array(n);
                const push = r => horizons.forEach(h => {
                    const x = r[h.key];
                    vals.netWorth[h.key].push(x.netWorth); vals.stocks[h.key].push(x.taxable); vals.safe[h.key].push(x.taxFree); vals.cz[h.key].push(x.cz);
                });
                for (let t = 0; t < trials; t++) {
                    const pairSecond = antithetic && (t % 2 === 1);
                    if (!pairSecond) for (let i = 1; i < n; i++) z[i] = shock();
                    push(runPath(z, pairSecond ? -1 : 1));
                }
                ['netWorth', 'stocks', 'safe'].forEach(scope => horizons.forEach(h => {
                    mc.byScopeRaw[scope][h.key] = { label: h.label || h.key, ...pct3(vals[scope][h.key]) };
                    mc.byScope[scope][h.key] = { ...mc.byScopeRaw[scope][h.key] };
                }));
                if (controlVariate) {
                    // Quantile control variate: the cumulative shock cz(h) has a known distribution
                    // (~N(0, s2(h)); sum of many unit-variance t shocks). Rescale the stock quantile by the ratio
                    // exact/sampled quantile of exp(cz). With no deposits this is exact (removes MC noise);
                    // with deposits it removes most of it. Safe bucket is deterministic, so NW = safe + stocks quantile.
                    const Z = { p10: -1.2815515655446004, p50: 0, p90: 1.2815515655446004 };
                    horizons.forEach(h => {
                        const czq = pct3(vals.cz[h.key]);
                        const sd = Math.sqrt(s2At[h.key] || 0);
                        const st = mc.byScopeRaw.stocks[h.key];
                        const safeH = det[h.key] ? det[h.key].taxFree : 0;
                        const adj = {};
                        ['p10', 'p50', 'p90'].forEach(q => { adj[q] = st[q] * Math.exp(Z[q] * sd - czq[q]); });
                        mc.byScope.stocks[h.key] = { label: h.label || h.key, ...adj };
                        mc.byScope.netWorth[h.key] = { label: h.label || h.key, p10: safeH + adj.p10, p50: safeH + adj.p50, p90: safeH + adj.p90 };
                    });
                }
                horizons.forEach(h => {
                    const scope = stocksOnly ? 'stocks' : (baseType === 'loan' ? 'safe' : 'netWorth');
                    mc.horizons[h.key] = mc.byScope[scope][h.key];
                });
            }
            return { det, mc, stats: stats1 };
        }
        function describe(params) {
            const P = getParams(params);
            if (!P) return null;
            return {
                asOf: P.asOf,
                generated: P.generated,
                usCurveDate: P.config?.usCurve?.date,
                erpImpliedPct: P.config?.erpImpliedPct,
                erpImpliedDate: P.config?.erpImpliedDate,
                cma10yGeoPct: P.config?.cma10yGeoPct,
                cma10yGeoDate: P.config?.cma10yGeoDate,
                fxMode: P.config?.fxMode,
                studentTDf: P.config?.studentTDf,
                rf10Pct: (P.derived?.rf10 || 0) * 100
            };
        }
        return { isReady, interpMap, tickerExpected, weightsFromStocks, weightsFromHoldings, coverage, staleness, portfolioVol, portfolioStats, cumLogGrowth, perTickerGrowth, makeShock, mulberry32, project, describe, DEFAULT_MC_SEED };
    })();

    const simApi = {
        DAYS_PER_YEAR,
        DAYS_PER_MONTH,
        CASH_YIELD,
        STOCK_BETAS,
        STOCK_VOLATILITIES,
        calendarDaysBetween,
        projectLumpSum,
        toEffectiveRate,
        setRiskFreeRate,
        setMarketPremium,
        getRiskFreeRate,
        getMarketPremium,
        capmPctFromWeightedBeta,
        computeCapmYieldPct,
        computeEquityExpectedReturn,
        computeStockVolatility,
        computeBlendedSafeRate,
        computeNetworthBlendedRate,
        initBuckets,
        runDecumulation,
        runRealistic,
        runSurvivalSim,
        runMonteCarlo,
        projectAccumulation,
        projectGrowthHorizonsMC,
        mcPercentile,
        getModelDescription,
        buildSimConfig,
        projectForwardToBaseDate,
        HorizonModel,
        mulberry32,
        DEFAULT_MC_SEED
    };

    Object.defineProperty(simApi, 'RISK_FREE_RATE', {
        get() { return currentRiskFreeRate; },
        set(v) { setRiskFreeRate(v); },
        enumerable: true,
        configurable: true
    });
    Object.defineProperty(simApi, 'MARKET_PREMIUM', {
        get() { return currentMarketPremium; },
        set(v) { setMarketPremium(v); },
        enumerable: true,
        configurable: true
    });

    global.PortfolioSimulation = simApi;
})(typeof window !== 'undefined' ? window : globalThis);
