/**
 * graph_studio.js - Zunifikowane centrum grafów i pełny kreator wykresów dla Fable Dashboard.
 * Korzysta wyłącznie z lokalnego ApexCharts oraz rzeczywistych danych z app.js, pl_analytics.js i income_sim.js.
 */
(function (global) {
    'use strict';

    var STORAGE_KEY = 'fable_graph_studio_v1';
    var SCHEMA_VERSION = 2;

    var PALETTE = [
        '#22d3ee', '#a78bfa', '#10b981', '#f59e0b', '#ec4899',
        '#3b82f6', '#ef4444', '#94a3b8', '#f97316', '#14b8a6'
    ];

    /* ------------------------ katalog źródeł danych ----------------------- */

    var SERIES_CATALOG = [
        // 1. Majątek i historia (Snapshots - poziom)
        {
            id: 'snap_nw_gross',
            group: 'Majątek i historia (Snapshots)',
            name: 'Majątek brutto (PLN)',
            source: 'snapshots',
            field: 'endNW',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#22d3ee',
            belkaEligible: true,
            isSigned: false
        },
        {
            id: 'snap_nw_real',
            group: 'Majątek i historia (Snapshots)',
            name: 'Majątek netto (po szac. Belce)',
            source: 'snapshots',
            field: 'realNW',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#10b981',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'snap_loan',
            group: 'Majątek i historia (Snapshots)',
            name: 'Bond wartość (PLN)',
            source: 'snapshots',
            field: 'loan',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#a78bfa',
            belkaEligible: true,
            isSigned: false
        },
        {
            id: 'snap_equity',
            group: 'Majątek i historia (Snapshots)',
            name: 'Akcje XTB + TR (PLN)',
            source: 'snapshots',
            field: 'equity',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#22d3ee',
            belkaEligible: true,
            isSigned: false
        },
        {
            id: 'snap_cash',
            group: 'Majątek i historia (Snapshots)',
            name: 'Gotówka wolna (PLN)',
            source: 'snapshots',
            field: 'cash',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#94a3b8',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'snap_invested',
            group: 'Majątek i historia (Snapshots)',
            name: 'Zainwestowano (Bond + Akcje)',
            source: 'snapshots',
            field: 'investedVal',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#3b82f6',
            belkaEligible: true,
            isSigned: false
        },
        {
            id: 'snap_basis',
            group: 'Majątek i historia (Snapshots)',
            name: 'Koszt bazowy kapitału (PLN)',
            source: 'snapshots',
            field: 'totalBasis',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#f59e0b',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'snap_contributed',
            group: 'Majątek i historia (Snapshots)',
            name: 'Wkład własny netto (PLN)',
            source: 'snapshots',
            field: 'contributedNW',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#64748b',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'snap_total_pl',
            group: 'Majątek i historia (Snapshots)',
            name: 'Zysk całkowity P/L narastająco (PLN)',
            source: 'snapshots',
            field: 'totalPL',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#10b981',
            belkaEligible: true,
            isSigned: true
        },
        {
            id: 'snap_stock_pl',
            group: 'Majątek i historia (Snapshots)',
            name: 'Zysk akcji narastająco (PLN)',
            source: 'snapshots',
            field: 'stockTotalProfit',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#22d3ee',
            belkaEligible: true,
            isSigned: true
        },
        {
            id: 'snap_loan_pl',
            group: 'Majątek i historia (Snapshots)',
            name: 'Odsetki Bond narastająco (PLN)',
            source: 'snapshots',
            field: 'loanTotalProfit',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#a78bfa',
            belkaEligible: false,
            isSigned: true
        },
        {
            id: 'snap_belka_est',
            group: 'Majątek i historia (Snapshots)',
            name: 'Szacowany podatek Belki (PLN)',
            source: 'snapshots',
            field: 'belkaTax',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#ef4444',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'snap_usdpln',
            group: 'Majątek i historia (Snapshots)',
            name: 'Kurs USD/PLN',
            source: 'snapshots',
            field: 'usdpln',
            unit: 'kurs',
            agg: 'last',
            defaultColor: '#f59e0b',
            belkaEligible: false,
            isSigned: false
        },

        // 2. Zmiany okresowe i atrybucja (Snapshots - przepływy)
        {
            id: 'snap_delta_nw',
            group: 'Zmiany okresowe (Atrybucja)',
            name: 'Zmiana majątku Δ NW (PLN)',
            source: 'snapshots',
            field: 'deltaNW',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#ffffff',
            belkaEligible: false,
            isSigned: true
        },
        {
            id: 'snap_delta_equity',
            group: 'Zmiany okresowe (Atrybucja)',
            name: 'Zmiana akcji w okresie (PLN)',
            source: 'snapshots',
            field: 'equityDelta',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#22d3ee',
            belkaEligible: false,
            isSigned: true
        },
        {
            id: 'snap_loan_interest',
            group: 'Zmiany okresowe (Atrybucja)',
            name: 'Odsetki Bond w okresie (PLN)',
            source: 'snapshots',
            field: 'loanGrowth',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#a78bfa',
            belkaEligible: false,
            isSigned: true
        },
        {
            id: 'snap_loan_principal_delta',
            group: 'Zmiany okresowe (Atrybucja)',
            name: 'Dopłata/wypłata Bond (PLN)',
            source: 'snapshots',
            field: 'loanPrincipalDelta',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#f59e0b',
            belkaEligible: false,
            isSigned: true
        },
        {
            id: 'snap_delta_cash',
            group: 'Zmiany okresowe (Atrybucja)',
            name: 'Zmiana gotówki w okresie (PLN)',
            source: 'snapshots',
            field: 'cashDelta',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#94a3b8',
            belkaEligible: false,
            isSigned: true
        },
        {
            id: 'snap_pure_gain',
            group: 'Zmiany okresowe (Atrybucja)',
            name: 'Czysty zysk w okresie - Pure Gain (PLN)',
            source: 'snapshots',
            field: 'pureGain',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#10b981',
            belkaEligible: true,
            isSigned: true
        },
        {
            id: 'snap_window_pure',
            group: 'Zmiany okresowe (Atrybucja)',
            name: 'Skumulowany czysty zysk w oknie (PLN)',
            source: 'snapshots',
            field: 'windowPure',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#34d399',
            belkaEligible: true,
            isSigned: true
        },
        {
            id: 'snap_capital_flow',
            group: 'Zmiany okresowe (Atrybucja)',
            name: 'Przepływ kapitału w okresie (PLN)',
            source: 'snapshots',
            field: 'capitalFlowDelta',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#ec4899',
            belkaEligible: false,
            isSigned: true
        },
        {
            id: 'snap_stock_price_gain',
            group: 'Zmiany okresowe (Atrybucja)',
            name: 'Zysk cenowy akcji (PLN)',
            source: 'snapshots',
            field: 'stockPriceGain',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#38bdf8',
            belkaEligible: false,
            isSigned: true
        },
        {
            id: 'snap_stock_fx_gain',
            group: 'Zmiany okresowe (Atrybucja)',
            name: 'Wpływ FX na akcje (PLN)',
            source: 'snapshots',
            field: 'stockFxGain',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#fbbf24',
            belkaEligible: false,
            isSigned: true
        },
        {
            id: 'snap_pct_return',
            group: 'Zmiany okresowe (Atrybucja)',
            name: 'Zwrot okresu (%)',
            source: 'snapshots',
            field: 'pctReturn',
            unit: '%',
            agg: 'last',
            defaultColor: '#10b981',
            belkaEligible: false,
            isSigned: true
        },

        // 3. Trend dzienny (Ostatnie dni - dokładne delta dzień-do-dnia)
        {
            id: 'daily_delta_nw',
            group: 'Trend dzienny (dzień po dniu)',
            name: 'Dziennie Δ NW (PLN)',
            source: 'daily',
            field: 'deltaNW',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#ffffff',
            belkaEligible: false,
            isSigned: true
        },
        {
            id: 'daily_delta_equity',
            group: 'Trend dzienny (dzień po dniu)',
            name: 'Dziennie Δ Akcje (PLN)',
            source: 'daily',
            field: 'dEq',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#22d3ee',
            belkaEligible: false,
            isSigned: true
        },
        {
            id: 'daily_delta_loan',
            group: 'Trend dzienny (dzień po dniu)',
            name: 'Dziennie Δ Bond (PLN)',
            source: 'daily',
            field: 'dLoan',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#a78bfa',
            belkaEligible: false,
            isSigned: true
        },
        {
            id: 'daily_delta_cash',
            group: 'Trend dzienny (dzień po dniu)',
            name: 'Dziennie Δ Gotówka (PLN)',
            source: 'daily',
            field: 'dCash',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#94a3b8',
            belkaEligible: false,
            isSigned: true
        },

        // 4. Krzywa P/L (/api/pl)
        {
            id: 'pl_total',
            group: 'Krzywa P/L (/api/pl)',
            name: 'P/L razem - Barbell (PLN)',
            source: 'pl',
            field: 'total',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#22d3ee',
            belkaEligible: true,
            isSigned: true
        },
        {
            id: 'pl_dadbond',
            group: 'Krzywa P/L (/api/pl)',
            name: 'Bond odsetki (PLN)',
            source: 'pl',
            field: 'dadbond',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#10b981',
            belkaEligible: false,
            isSigned: true
        },
        {
            id: 'pl_equity',
            group: 'Krzywa P/L (/api/pl)',
            name: 'Akcje P/L łącznie (PLN)',
            source: 'pl',
            field: 'equity',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#38bdf8',
            belkaEligible: true,
            isSigned: true
        },
        {
            id: 'pl_unrealized',
            group: 'Krzywa P/L (/api/pl)',
            name: 'Akcje Unrealized P/L (PLN)',
            source: 'pl',
            field: 'unrealized',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#a78bfa',
            belkaEligible: true,
            isSigned: true
        },
        {
            id: 'pl_realized',
            group: 'Krzywa P/L (/api/pl)',
            name: 'Akcje Realized P/L (PLN)',
            source: 'pl',
            field: 'realized',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#f59e0b',
            belkaEligible: true,
            isSigned: true
        },
        {
            id: 'pl_dividends',
            group: 'Krzywa P/L (/api/pl)',
            name: 'Dywidendy netto (PLN)',
            source: 'pl',
            field: 'dividends',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#ec4899',
            belkaEligible: false,
            isSigned: true
        },

        // 5. Benchmark vs S&P 500 (/api/benchmark)
        {
            id: 'bench_barbell_twr',
            group: 'Benchmark vs S&P 500',
            name: 'Cały Portfel Barbell TWR (Baza 100)',
            source: 'benchmark',
            field: 'barbellTwr',
            unit: 'pkt',
            agg: 'last',
            defaultColor: '#10b981',
            belkaEligible: false,
            isIndex: true,
            isSigned: false
        },
        {
            id: 'bench_equity_twr',
            group: 'Benchmark vs S&P 500',
            name: 'Rękaw Akcyjny XTB+TR TWR (Baza 100)',
            source: 'benchmark',
            field: 'equityTwr',
            unit: 'pkt',
            agg: 'last',
            defaultColor: '#a78bfa',
            belkaEligible: false,
            isIndex: true,
            isSigned: false
        },
        {
            id: 'bench_spx_pln',
            group: 'Benchmark vs S&P 500',
            name: 'S&P 500 PLN (Baza 100)',
            source: 'benchmark',
            field: 'spxPln',
            unit: 'pkt',
            agg: 'last',
            defaultColor: '#22d3ee',
            belkaEligible: false,
            isIndex: true,
            isSigned: false
        },
        {
            id: 'bench_spx_usd',
            group: 'Benchmark vs S&P 500',
            name: 'S&P 500 USD (Baza 100)',
            source: 'benchmark',
            field: 'spxUsd',
            unit: 'pkt',
            agg: 'last',
            defaultColor: '#71717a',
            belkaEligible: false,
            isIndex: true,
            isSigned: false
        },

        // 6. Budżet miesięczny (budgetData_v2)
        {
            id: 'budget_income_total',
            group: 'Budżet miesięczny (budgetData_v2)',
            name: 'Wpływy razem miesięcznie (PLN)',
            source: 'budget',
            field: 'incomeTotal',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#10b981',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'budget_expenses',
            group: 'Budżet miesięczny (budgetData_v2)',
            name: 'Wydatki miesięczne (PLN)',
            source: 'budget',
            field: 'expenses',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#ef4444',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'budget_net',
            group: 'Budżet miesięczny (budgetData_v2)',
            name: 'Saldo netto miesiąca (PLN)',
            source: 'budget',
            field: 'net',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#22d3ee',
            belkaEligible: false,
            isSigned: true
        },
        {
            id: 'budget_cumulative',
            group: 'Budżet miesięczny (budgetData_v2)',
            name: 'Skumulowany bilans budżetu (PLN)',
            source: 'budget',
            field: 'cumulative',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#a78bfa',
            belkaEligible: false,
            isSigned: true
        },
        {
            id: 'budget_renta',
            group: 'Budżet miesięczny (budgetData_v2)',
            name: 'Renta w budżecie (PLN)',
            source: 'budget',
            field: 'renta',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#06b6d4',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'budget_stypendium',
            group: 'Budżet miesięczny (budgetData_v2)',
            name: 'Stypendium w budżecie (PLN)',
            source: 'budget',
            field: 'stypendium',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#8b5cf6',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'budget_other',
            group: 'Budżet miesięczny (budgetData_v2)',
            name: 'Inne wpływy / bankobranie (PLN)',
            source: 'budget',
            field: 'otherIncome',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#f59e0b',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'budget_loan_interest',
            group: 'Budżet miesięczny (budgetData_v2)',
            name: 'Odsetki Bond miesięcznie (PLN)',
            source: 'budget',
            field: 'monthlyLoanInterest',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#ec4899',
            belkaEligible: false,
            isSigned: false
        },

        // 7. Symulator Renty i Stypendium (IncomeSim)
        {
            id: 'isim_mm_rain',
            group: 'Symulator Renta + Stypendium',
            name: 'MM historycznie: Renta (PLN)',
            source: 'income_sim',
            field: 'mmRain',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#0891b2',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'isim_mm_sch',
            group: 'Symulator Renta + Stypendium',
            name: 'MM historycznie: Stypendium (PLN)',
            source: 'income_sim',
            field: 'mmSch',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#7c3aed',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'isim_proj_rain',
            group: 'Symulator Renta + Stypendium',
            name: 'Projekcja: Renta (PLN)',
            source: 'income_sim',
            field: 'projRain',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#22d3ee',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'isim_proj_sch',
            group: 'Symulator Renta + Stypendium',
            name: 'Projekcja: Stypendium (PLN)',
            source: 'income_sim',
            field: 'projSch',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#c084fc',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'isim_proj_total',
            group: 'Symulator Renta + Stypendium',
            name: 'Projekcja: Renta + Stypendium razem (PLN)',
            source: 'income_sim',
            field: 'projTotal',
            unit: 'PLN',
            agg: 'sum',
            defaultColor: '#10b981',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'isim_proj_cum',
            group: 'Symulator Renta + Stypendium',
            name: 'Skumulowany dochód z projekcji (PLN)',
            source: 'income_sim',
            field: 'projCum',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#10b981',
            belkaEligible: false,
            isSigned: false
        },
        {
            id: 'isim_baseline_cum',
            group: 'Symulator Renta + Stypendium',
            name: 'Skumulowany dochód - baza bez scenariusza (PLN)',
            source: 'income_sim',
            field: 'baseCum',
            unit: 'PLN',
            agg: 'last',
            defaultColor: '#94a3b8',
            belkaEligible: false,
            isSigned: false
        }
    ];

    var ALLOCATION_MODES = [
        { id: 'nw', label: 'Majątek ogółem (Bond, Gotówka, Tech, Non-Tech)' },
        { id: 'sleeve', label: 'Rękaw akcyjny: Tech vs Non-Tech (cel 50/50)' },
        { id: 'stocks', label: 'Spółki w portfelu wg wartości (PLN)' },
        { id: 'accounts', label: 'Podział na konta (Bond, XTB, Trade Republic, Gotówka)' },
        { id: 'stocks_pl', label: 'Zysk / strata P/L per spółka (PLN)' }
    ];

    var SERIES_BY_ID = {};
    SERIES_CATALOG.forEach(function (s) { SERIES_BY_ID[s.id] = s; });

    /* ----------------------- presety i domyślny zestaw --------------------- */

    function makeSeriesCfg(id, overrides) {
        var meta = SERIES_BY_ID[id] || SERIES_CATALOG[0];
        var cfg = {
            sourceId: meta.id,
            label: meta.name,
            color: meta.defaultColor || '#22d3ee',
            seriesType: 'auto',
            strokeWidth: 2.5,
            dashArray: 0,
            markerSize: 0,
            yAxis: 'left',
            visible: true
        };
        if (overrides) {
            Object.keys(overrides).forEach(function (k) { cfg[k] = overrides[k]; });
        }
        return cfg;
    }

    var PRESET_DEFINITIONS = [
        {
            presetId: 'nw_composition',
            menuLabel: 'Z czego składa się majątek (Stacked Area)',
            category: 'Majątek',
            widget: {
                id: 'w_nw_composition',
                title: 'Z czego składa się majątek',
                subtitle: 'Każdy punkt to ostatni snapshot okresu. Skumulowane warstwy pokazują udział Bond, akcji i gotówki.',
                kind: 'timeseries',
                type: 'area',
                stackMode: 'normal',
                horizon: 'global',
                granularity: 'global',
                valueMode: 'raw',
                xAxisMode: 'category',
                span: 1,
                height: 310,
                curve: 'smooth',
                fillOpacity: 32,
                fillGradient: true,
                showDataLabels: false,
                showGrid: true,
                showToolbar: true,
                legendPosition: 'top',
                yForceZero: 'auto',
                yMin: '',
                yMax: '',
                yRightTitle: '',
                refLineEnabled: false,
                refLineValue: 0,
                refLineLabel: '',
                refLineColor: '#f59e0b',
                tooltipShared: true,
                series: [
                    makeSeriesCfg('snap_loan', { label: 'Bond', color: '#a78bfa', strokeWidth: 2 }),
                    makeSeriesCfg('snap_equity', { label: 'Akcje', color: '#22d3ee', strokeWidth: 2 }),
                    makeSeriesCfg('snap_cash', { label: 'Gotówka', color: '#94a3b8', strokeWidth: 1.5 })
                ]
            }
        },
        {
            presetId: 'nw_attribution',
            menuLabel: 'Co ruszyło majątek (Atrybucja)',
            category: 'Majątek',
            widget: {
                id: 'w_nw_attribution',
                title: 'Co ruszyło majątek',
                subtitle: 'Słupki to składniki zmiany okresu. Biała linia to ich suma, czyli zmiana majątku Δ NW.',
                kind: 'timeseries',
                type: 'mixed',
                stackMode: 'normal',
                horizon: 'global',
                granularity: 'global',
                valueMode: 'raw',
                xAxisMode: 'category',
                span: 1,
                height: 310,
                curve: 'straight',
                fillOpacity: 88,
                fillGradient: false,
                showDataLabels: false,
                showGrid: true,
                showToolbar: true,
                legendPosition: 'top',
                yForceZero: 'auto',
                yMin: '',
                yMax: '',
                yRightTitle: '',
                refLineEnabled: true,
                refLineValue: 0,
                refLineLabel: '0 zł',
                refLineColor: 'rgba(255,255,255,0.22)',
                tooltipShared: true,
                series: [
                    makeSeriesCfg('snap_delta_equity', { label: 'Zmiana akcji', color: '#22d3ee', seriesType: 'column', strokeWidth: 0 }),
                    makeSeriesCfg('snap_loan_interest', { label: 'Odsetki Bond', color: '#a78bfa', seriesType: 'column', strokeWidth: 0 }),
                    makeSeriesCfg('snap_loan_principal_delta', { label: 'Dopłata/wypłata Bond', color: '#f59e0b', seriesType: 'column', strokeWidth: 0 }),
                    makeSeriesCfg('snap_delta_cash', { label: 'Zmiana gotówki', color: '#94a3b8', seriesType: 'column', strokeWidth: 0 }),
                    makeSeriesCfg('snap_delta_nw', { label: 'Zmiana majątku (suma)', color: '#ffffff', seriesType: 'line', strokeWidth: 2.5, markerSize: 3 })
                ]
            }
        },
        {
            presetId: 'seven_day_trend',
            menuLabel: 'Ostatnie dni: co ruszyło majątek (Dzienny Δ)',
            category: 'Majątek',
            widget: {
                id: 'w_7d_trend',
                title: 'Ostatnie dni: co ruszyło majątek',
                subtitle: 'Każdy słupek to jeden dzień. Trzy kolory sumują się do dziennej zmiany majątku.',
                kind: 'timeseries',
                type: 'bar',
                stackMode: 'normal',
                horizon: '7d',
                granularity: 'daily',
                valueMode: 'raw',
                xAxisMode: 'category',
                span: 1,
                height: 290,
                curve: 'straight',
                fillOpacity: 92,
                fillGradient: false,
                showDataLabels: false,
                showGrid: true,
                showToolbar: true,
                legendPosition: 'top',
                yForceZero: 'zero',
                yMin: '',
                yMax: '',
                yRightTitle: '',
                refLineEnabled: true,
                refLineValue: 0,
                refLineLabel: '0 zł',
                refLineColor: 'rgba(255,255,255,0.22)',
                tooltipShared: true,
                series: [
                    makeSeriesCfg('daily_delta_equity', { label: 'Akcje (Δ)', color: '#22d3ee' }),
                    makeSeriesCfg('daily_delta_loan', { label: 'Bond (Δ)', color: '#a78bfa' }),
                    makeSeriesCfg('daily_delta_cash', { label: 'Gotówka (Δ)', color: '#64748b' })
                ]
            }
        },
        {
            presetId: 'allocation',
            menuLabel: 'Struktura portfela i alokacja',
            category: 'Alokacja',
            widget: {
                id: 'w_alloc',
                title: 'Alokacja i struktura portfela',
                subtitle: 'Bieżący podział kapitału. Zmień widok na Tech vs Non-Tech, spółki, konta lub P/L w kreatorze.',
                kind: 'allocation',
                allocMode: 'nw',
                type: 'donut',
                span: 1,
                height: 290,
                topN: 0,
                donutSize: 72,
                donutTotalMode: 'total',
                sortDesc: true,
                showDataLabels: true,
                showGrid: true,
                showToolbar: true,
                legendPosition: 'bottom',
                customColors: {}
            }
        },
        {
            presetId: 'pl_curve',
            menuLabel: 'Krzywa P/L w czasie (Bond + akcje)',
            category: 'Wyniki i P/L',
            widget: {
                id: 'w_pl_curve',
                title: 'Krzywa P/L w czasie (Bond + akcje)',
                subtitle: 'Krzywe P/L pokazują brutto (dywidendy po withholding netto). Tooltip podaje jednocześnie brutto i netto.',
                kind: 'timeseries',
                type: 'line',
                stackMode: 'none',
                horizon: 'all',
                granularity: 'daily',
                valueMode: 'raw',
                xAxisMode: 'datetime',
                span: 2,
                height: 330,
                curve: 'smooth',
                fillOpacity: 15,
                fillGradient: false,
                showDataLabels: false,
                showGrid: true,
                showToolbar: true,
                legendPosition: 'top',
                yForceZero: 'auto',
                yMin: '',
                yMax: '',
                yRightTitle: '',
                refLineEnabled: true,
                refLineValue: 0,
                refLineLabel: 'Próg 0 zł',
                refLineColor: 'rgba(255,255,255,0.28)',
                tooltipShared: true,
                series: [
                    makeSeriesCfg('pl_total', { label: 'P/L razem (Barbell)', color: '#22d3ee', strokeWidth: 3 }),
                    makeSeriesCfg('pl_dadbond', { label: 'Bond (odsetki)', color: '#10b981', strokeWidth: 2 }),
                    makeSeriesCfg('pl_unrealized', { label: 'Akcje unrealized', color: '#a78bfa', strokeWidth: 2 }),
                    makeSeriesCfg('pl_realized', { label: 'Akcje realized', color: '#f59e0b', strokeWidth: 2 }),
                    makeSeriesCfg('pl_dividends', { label: 'Dywidendy netto', color: '#ec4899', strokeWidth: 1.5, dashArray: 4 })
                ]
            }
        },
        {
            presetId: 'benchmark_spx',
            menuLabel: 'Wynik vs S&P 500 (TWR Baza 100)',
            category: 'Wyniki i P/L',
            widget: {
                id: 'w_benchmark',
                title: 'Wynik vs S&P 500 (Indexed Race, baza 100)',
                subtitle: 'Porównanie TWR całego portfela i rękawa akcyjnego z indeksem S&P 500 w PLN i USD.',
                kind: 'timeseries',
                type: 'line',
                stackMode: 'none',
                horizon: 'all',
                granularity: 'daily',
                valueMode: 'raw',
                xAxisMode: 'datetime',
                span: 1,
                height: 310,
                curve: 'smooth',
                fillOpacity: 10,
                fillGradient: false,
                showDataLabels: false,
                showGrid: true,
                showToolbar: true,
                legendPosition: 'top',
                yForceZero: 'auto',
                yMin: '',
                yMax: '',
                yRightTitle: '',
                refLineEnabled: true,
                refLineValue: 100,
                refLineLabel: 'Start = 100',
                refLineColor: 'rgba(255,255,255,0.25)',
                tooltipShared: true,
                series: [
                    makeSeriesCfg('bench_barbell_twr', { label: 'Cały Portfel (Barbell TWR)', color: '#10b981', strokeWidth: 3 }),
                    makeSeriesCfg('bench_equity_twr', { label: 'Rękaw Akcyjny (TWR)', color: '#a78bfa', strokeWidth: 2.5 }),
                    makeSeriesCfg('bench_spx_pln', { label: 'S&P 500 (PLN)', color: '#22d3ee', strokeWidth: 2 }),
                    makeSeriesCfg('bench_spx_usd', { label: 'S&P 500 (USD)', color: '#71717a', strokeWidth: 2, dashArray: 4 })
                ]
            }
        },
        {
            presetId: 'income_sim_monthly',
            menuLabel: 'Wpływy miesięcznie: Renta + Stypendium (MM vs projekcja)',
            category: 'Budżet i Renta',
            widget: {
                id: 'w_isim_monthly',
                title: 'Wpływy miesięcznie: MM vs projekcja',
                subtitle: 'Historyczne wpływy z Money Managera oraz projekcja wg ustawień z karty Renta + stypendium.',
                kind: 'timeseries',
                type: 'bar',
                stackMode: 'normal',
                horizon: 'all',
                granularity: 'monthly',
                valueMode: 'raw',
                xAxisMode: 'category',
                span: 1,
                height: 310,
                curve: 'straight',
                fillOpacity: 90,
                fillGradient: false,
                showDataLabels: false,
                showGrid: true,
                showToolbar: true,
                legendPosition: 'top',
                yForceZero: 'zero',
                yMin: '',
                yMax: '',
                yRightTitle: '',
                refLineEnabled: false,
                refLineValue: 0,
                refLineLabel: '',
                refLineColor: '#f59e0b',
                tooltipShared: true,
                series: [
                    makeSeriesCfg('isim_mm_rain', { label: 'MM historycznie: Renta', color: '#0891b2' }),
                    makeSeriesCfg('isim_mm_sch', { label: 'MM historycznie: Stypendium', color: '#7c3aed' }),
                    makeSeriesCfg('isim_proj_rain', { label: 'Projekcja: Renta', color: '#22d3ee' }),
                    makeSeriesCfg('isim_proj_sch', { label: 'Projekcja: Stypendium', color: '#c084fc' })
                ]
            }
        },
        {
            presetId: 'income_sim_cumulative',
            menuLabel: 'Skumulowany dochód z projekcji (Renta + Stypendium)',
            category: 'Budżet i Renta',
            widget: {
                id: 'w_isim_cum',
                title: 'Skumulowany dochód z projekcji',
                subtitle: 'Porównanie skumulowanych wypłat scenariusza oraz linii bazowej.',
                kind: 'timeseries',
                type: 'area',
                stackMode: 'none',
                horizon: 'all',
                granularity: 'monthly',
                valueMode: 'raw',
                xAxisMode: 'category',
                span: 2,
                height: 280,
                curve: 'smooth',
                fillOpacity: 24,
                fillGradient: true,
                showDataLabels: false,
                showGrid: true,
                showToolbar: true,
                legendPosition: 'top',
                yForceZero: 'zero',
                yMin: '',
                yMax: '',
                yRightTitle: '',
                refLineEnabled: false,
                refLineValue: 0,
                refLineLabel: '',
                refLineColor: '#10b981',
                tooltipShared: true,
                series: [
                    makeSeriesCfg('isim_proj_cum', { label: 'Skumulowany (scenariusz)', color: '#10b981', strokeWidth: 3 }),
                    makeSeriesCfg('isim_baseline_cum', { label: 'Baza (domyślna)', color: '#94a3b8', strokeWidth: 2, dashArray: 4 })
                ]
            }
        },
        {
            presetId: 'budget_cashflow',
            menuLabel: 'Budżet miesięczny: Wpływy vs Wydatki',
            category: 'Budżet i Renta',
            widget: {
                id: 'w_budget_cashflow',
                title: 'Budżet miesięczny: wpływy vs wydatki',
                subtitle: 'Miesięczne wpływy i wydatki z budgetData_v2 oraz linia salda netto.',
                kind: 'timeseries',
                type: 'mixed',
                stackMode: 'none',
                horizon: 'all',
                granularity: 'monthly',
                valueMode: 'raw',
                xAxisMode: 'category',
                span: 2,
                height: 310,
                curve: 'smooth',
                fillOpacity: 85,
                fillGradient: false,
                showDataLabels: false,
                showGrid: true,
                showToolbar: true,
                legendPosition: 'top',
                yForceZero: 'auto',
                yMin: '',
                yMax: '',
                yRightTitle: '',
                refLineEnabled: true,
                refLineValue: 0,
                refLineLabel: '0 zł',
                refLineColor: 'rgba(255,255,255,0.25)',
                tooltipShared: true,
                series: [
                    makeSeriesCfg('budget_income_total', { label: 'Wpływy', color: '#10b981', seriesType: 'column', strokeWidth: 0 }),
                    makeSeriesCfg('budget_expenses', { label: 'Wydatki', color: '#ef4444', seriesType: 'column', strokeWidth: 0 }),
                    makeSeriesCfg('budget_net', { label: 'Saldo netto', color: '#22d3ee', seriesType: 'line', strokeWidth: 2.5, markerSize: 3 })
                ]
            }
        },
        {
            presetId: 'nw_vs_basis',
            menuLabel: 'Majątek brutto vs Koszt bazowy + Zysk P/L',
            category: 'Majątek',
            widget: {
                id: 'w_nw_basis',
                title: 'Majątek brutto vs Koszt bazowy (kapitał własny)',
                subtitle: 'Porównanie wartości rynkowej majątku i kapitału bazowego.',
                kind: 'timeseries',
                type: 'line',
                stackMode: 'none',
                horizon: 'global',
                granularity: 'global',
                valueMode: 'raw',
                xAxisMode: 'category',
                span: 1,
                height: 310,
                curve: 'smooth',
                fillOpacity: 15,
                fillGradient: false,
                showDataLabels: false,
                showGrid: true,
                showToolbar: true,
                legendPosition: 'top',
                yForceZero: 'auto',
                yMin: '',
                yMax: '',
                yRightTitle: '',
                refLineEnabled: false,
                refLineValue: 0,
                refLineLabel: '',
                refLineColor: '#f59e0b',
                tooltipShared: true,
                series: [
                    makeSeriesCfg('snap_nw_gross', { label: 'Majątek brutto', color: '#22d3ee', strokeWidth: 3 }),
                    makeSeriesCfg('snap_nw_real', { label: 'Netto po szac. Belce', color: '#10b981', strokeWidth: 2 }),
                    makeSeriesCfg('snap_basis', { label: 'Koszt bazowy', color: '#f59e0b', strokeWidth: 2, dashArray: 4 })
                ]
            }
        },
        {
            presetId: 'stocks_treemap',
            menuLabel: 'Mapa spółek w portfelu (Treemap)',
            category: 'Alokacja',
            widget: {
                id: 'w_stocks_treemap',
                title: 'Spółki w portfelu - mapa udziału',
                subtitle: 'Rozmiar kafelka odpowiada wartości pozycji PLN.',
                kind: 'allocation',
                allocMode: 'stocks',
                type: 'treemap',
                span: 1,
                height: 310,
                topN: 0,
                donutSize: 72,
                donutTotalMode: 'total',
                sortDesc: true,
                showDataLabels: true,
                showGrid: true,
                showToolbar: true,
                legendPosition: 'bottom',
                customColors: {}
            }
        },
        {
            presetId: 'stocks_pl_bar',
            menuLabel: 'Zysk / strata P/L per spółka (Słupki poziome)',
            category: 'Alokacja',
            widget: {
                id: 'w_stocks_pl_bar',
                title: 'Zysk / strata P/L per spółka (PLN)',
                subtitle: 'Łączny P/L per ticker z silnika P/L (unrealized + realized + dywidendy).',
                kind: 'allocation',
                allocMode: 'stocks_pl',
                type: 'bar_h',
                span: 1,
                height: 330,
                topN: 15,
                donutSize: 72,
                donutTotalMode: 'total',
                sortDesc: true,
                showDataLabels: true,
                showGrid: true,
                showToolbar: true,
                legendPosition: 'hidden',
                customColors: {}
            }
        }
    ];

    var DEFAULT_PRESET_IDS = [
        'nw_composition',
        'nw_attribution',
        'pl_curve',
        'benchmark_spx',
        'allocation'
    ];

    var TIME_VIEW_OPTIONS = [
        { id: 'daily', label: 'Dzienny' },
        { id: 'weekly', label: 'Tygodniowy' },
        { id: 'monthly', label: 'Miesięczny' },
        { id: 'yearly', label: 'Roczny' },
        { id: 'ytd', label: 'YTD' },
        { id: 'all', label: 'Całość' }
    ];

    function widgetUsesDenseCurve(w) {
        if (!w || !Array.isArray(w.series)) return false;
        return w.series.some(function (s) {
            var m = SERIES_BY_ID[s.sourceId];
            return m && (m.source === 'pl' || m.source === 'benchmark');
        });
    }

    function detectWidgetTimeView(w) {
        if (!w || w.kind !== 'timeseries') return '';
        if (w.timeView && ['daily', 'weekly', 'monthly', 'yearly', 'ytd', 'all'].indexOf(w.timeView) >= 0) {
            return w.timeView;
        }
        var h = resolveHorizon(w.horizon);
        var g = resolveGranularity(w.granularity);
        if (h === 'ytd') return 'ytd';
        if (g === 'yearly') return 'yearly';
        if (g === 'daily' && (h === '7d' || h === '14d' || h === '30d')) return 'daily';
        if (g === 'weekly' && (h === '3m' || h === '6m')) return 'weekly';
        if (g === 'monthly' && h === '1y') return 'monthly';
        if (h === 'all') return 'all';
        return '';
    }

    /* ------------------------------- stan UI ------------------------------ */

    var state = {
        columns: 2,
        categoryFilter: 'Wszystkie',
        widgets: [],
        charts: {},
        previewChart: null,
        editingIndex: -1,
        draft: null,
        presetMenuOpen: false,
        modalTab: 'data',
        requestedLazyLoads: { analytics: false, incomeSim: false }
    };

    /* -------------------------- pomocnicze funkcje ------------------------ */

    function clone(obj) {
        return JSON.parse(JSON.stringify(obj));
    }

    function round2(n) {
        var v = Number(n);
        if (!Number.isFinite(v)) return 0;
        return Math.round(v * 100) / 100;
    }

    function esc(v) {
        if (global.DashboardUtils && typeof global.DashboardUtils.escapeHtml === 'function') {
            return global.DashboardUtils.escapeHtml(v);
        }
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function fmtPln(v) {
        var n = Number(v) || 0;
        if (typeof global.fmt === 'function') return global.fmt(n);
        return n.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(',', '.');
    }

    function uid(prefix) {
        return (prefix || 'w') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    }

    function normalizeWidgetConfig(raw) {
        var w = raw && typeof raw === 'object' ? clone(raw) : {};
        var kind = (w.kind === 'allocation') ? 'allocation' : 'timeseries';
        var validTsTypes = ['line', 'area', 'bar', 'bar_h', 'mixed'];
        var validAllocTypes = ['donut', 'pie', 'bar_h', 'bar', 'treemap', 'radar'];

        w.id = String(w.id || uid('w')).replace(/[^a-zA-Z0-9_-]/g, '_');
        w.title = String(w.title || (kind === 'allocation' ? 'Struktura portfela' : 'Nowy wykres')).slice(0, 90);
        w.subtitle = String(w.subtitle || '').slice(0, 220);
        w.kind = kind;
        if (kind === 'allocation') {
            w.type = validAllocTypes.indexOf(w.type) >= 0 ? w.type : 'donut';
            var allocIds = ALLOCATION_MODES.map(function (m) { return m.id; });
            w.allocMode = allocIds.indexOf(w.allocMode) >= 0 ? w.allocMode : 'nw';
            w.topN = Math.max(0, Math.min(30, parseInt(w.topN, 10) || 0));
            w.donutSize = Math.max(40, Math.min(88, parseInt(w.donutSize, 10) || 72));
            w.donutTotalMode = (['total', 'gap', 'none'].indexOf(w.donutTotalMode) >= 0) ? w.donutTotalMode : 'total';
            w.sortDesc = w.sortDesc !== false;
            w.customColors = (w.customColors && typeof w.customColors === 'object') ? w.customColors : {};
        } else {
            w.type = validTsTypes.indexOf(w.type) >= 0 ? w.type : 'line';
            w.stackMode = (['none', 'normal', 'percent'].indexOf(w.stackMode) >= 0) ? w.stackMode : 'none';
            var validHorizons = ['global', '7d', '14d', '30d', '3m', '6m', 'ytd', '1y', 'equity', 'all', 'custom'];
            w.horizon = validHorizons.indexOf(w.horizon) >= 0 ? w.horizon : 'all';
            w.dateFrom = typeof w.dateFrom === 'string' ? w.dateFrom.slice(0, 10) : '';
            w.dateTo = typeof w.dateTo === 'string' ? w.dateTo.slice(0, 10) : '';
            var validGrans = ['global', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly'];
            w.granularity = validGrans.indexOf(w.granularity) >= 0 ? w.granularity : 'monthly';
            w.timeView = (['daily', 'weekly', 'monthly', 'yearly', 'ytd', 'all'].indexOf(w.timeView) >= 0) ? w.timeView : '';
            var validValModes = ['raw', 'net_belka', 'delta', 'indexed_100', 'pct_change'];
            w.valueMode = validValModes.indexOf(w.valueMode) >= 0 ? w.valueMode : 'raw';
            w.xAxisMode = (['category', 'datetime', 'auto'].indexOf(w.xAxisMode) >= 0) ? w.xAxisMode : 'auto';
            var rawSeries = Array.isArray(w.series) ? w.series : [];
            w.series = rawSeries.map(function (s, idx) {
                var meta = (s && SERIES_BY_ID[s.sourceId]) ? SERIES_BY_ID[s.sourceId] : SERIES_CATALOG[0];
                return {
                    sourceId: meta.id,
                    label: String((s && s.label) || meta.name).slice(0, 70),
                    color: String((s && s.color) || meta.defaultColor || PALETTE[idx % PALETTE.length]),
                    seriesType: (['auto', 'line', 'area', 'column'].indexOf(s && s.seriesType) >= 0) ? s.seriesType : 'auto',
                    strokeWidth: Math.max(0, Math.min(6, Number(s && s.strokeWidth != null ? s.strokeWidth : 2.5))),
                    dashArray: Math.max(0, Math.min(12, parseInt(s && s.dashArray, 10) || 0)),
                    markerSize: Math.max(0, Math.min(8, parseInt(s && s.markerSize, 10) || 0)),
                    yAxis: (s && s.yAxis === 'right') ? 'right' : 'left',
                    visible: !s || s.visible !== false
                };
            });
            if (!w.series.length) {
                w.series = [makeSeriesCfg('snap_nw_gross')];
            }
        }

        w.span = w.span === 2 ? 2 : 1;
        w.height = Math.max(200, Math.min(640, parseInt(w.height, 10) || 300));
        w.curve = (['smooth', 'straight', 'steplight'].indexOf(w.curve) >= 0) ? w.curve : 'smooth';
        w.fillOpacity = Math.max(0, Math.min(100, Number(w.fillOpacity != null ? w.fillOpacity : 25)));
        w.fillGradient = Boolean(w.fillGradient);
        w.showDataLabels = Boolean(w.showDataLabels);
        w.showGrid = w.showGrid !== false;
        w.showToolbar = w.showToolbar !== false;
        w.legendPosition = (['top', 'bottom', 'right', 'left', 'hidden'].indexOf(w.legendPosition) >= 0) ? w.legendPosition : (kind === 'allocation' ? 'bottom' : 'top');
        w.yForceZero = (['auto', 'zero', 'tight'].indexOf(w.yForceZero) >= 0) ? w.yForceZero : 'auto';
        w.yMin = (w.yMin === '' || w.yMin === null || w.yMin === undefined) ? '' : Number(w.yMin);
        if (w.yMin !== '' && !Number.isFinite(w.yMin)) w.yMin = '';
        w.yMax = (w.yMax === '' || w.yMax === null || w.yMax === undefined) ? '' : Number(w.yMax);
        if (w.yMax !== '' && !Number.isFinite(w.yMax)) w.yMax = '';
        w.yRightTitle = String(w.yRightTitle || '').slice(0, 40);
        w.refLineEnabled = Boolean(w.refLineEnabled);
        w.refLineValue = Number.isFinite(Number(w.refLineValue)) ? Number(w.refLineValue) : 0;
        w.refLineLabel = String(w.refLineLabel || '').slice(0, 40);
        w.refLineColor = String(w.refLineColor || '#f59e0b');
        w.tooltipShared = w.tooltipShared !== false;
        w.category = String(w.category || 'Własne');
        return w;
    }

    function buildDefaultWidgets() {
        var list = [];
        DEFAULT_PRESET_IDS.forEach(function (pid) {
            var p = PRESET_DEFINITIONS.find(function (item) { return item.presetId === pid; });
            if (p) {
                var w = clone(p.widget);
                w.category = p.category;
                list.push(normalizeWidgetConfig(w));
            }
        });
        return list;
    }

    /* ---------------- czysta logika szeregów i transformacji -------------- */

    function resolveHorizon(horizon) {
        if (horizon === 'global') {
            return (typeof global.growthAnalyticsHorizon === 'string' && global.growthAnalyticsHorizon)
                ? global.growthAnalyticsHorizon
                : 'all';
        }
        return horizon || 'all';
    }

    function resolveGranularity(granularity) {
        if (granularity === 'global') {
            return (typeof global.growthAnalyticsGranularity === 'string' && global.growthAnalyticsGranularity)
                ? global.growthAnalyticsGranularity
                : 'monthly';
        }
        return granularity || 'monthly';
    }

    function computeHorizonBounds(horizon, dateFrom, dateTo, maxDateIso) {
        var h = resolveHorizon(horizon);
        if (h === 'custom') {
            return {
                fromMs: dateFrom ? new Date(dateFrom + 'T00:00:00').getTime() : null,
                toMs: dateTo ? new Date(dateTo + 'T23:59:59').getTime() : null
            };
        }
        if (h === 'all') return { fromMs: null, toMs: null };
        var refMs = maxDateIso ? new Date(String(maxDateIso).slice(0, 10) + 'T12:00:00').getTime() : Date.now();
        if (!Number.isFinite(refMs)) refMs = Date.now();
        var refDate = new Date(refMs);
        var fromDate = null;
        if (h === '7d') {
            fromDate = new Date(refDate.getTime() - 7 * 86400000);
        } else if (h === '14d') {
            fromDate = new Date(refDate.getTime() - 14 * 86400000);
        } else if (h === '30d') {
            fromDate = new Date(refDate.getTime() - 30 * 86400000);
        } else if (h === '3m') {
            fromDate = new Date(refDate.getFullYear(), refDate.getMonth() - 3, refDate.getDate());
        } else if (h === '6m') {
            fromDate = new Date(refDate.getFullYear(), refDate.getMonth() - 6, refDate.getDate());
        } else if (h === '1y') {
            fromDate = new Date(refDate.getFullYear() - 1, refDate.getMonth(), refDate.getDate());
        } else if (h === 'ytd') {
            fromDate = new Date(refDate.getFullYear(), 0, 1);
        } else if (h === 'equity') {
            fromDate = new Date(2024, 0, 1);
        }
        return {
            fromMs: fromDate ? fromDate.getTime() : null,
            toMs: null
        };
    }

    function filterPointsByHorizon(points, horizon, dateFrom, dateTo, allowFuture) {
        if (!Array.isArray(points) || !points.length) return [];
        var h = resolveHorizon(horizon);
        if (h === 'all') return points.slice();

        var latestPast = null;
        var todayIso = new Date().toISOString().slice(0, 10);
        for (var i = points.length - 1; i >= 0; i--) {
            var iso = String(points[i].date || '').slice(0, 10);
            if (!allowFuture || iso <= todayIso) {
                latestPast = iso;
                break;
            }
        }
        if (!latestPast) latestPast = String(points[points.length - 1].date || '').slice(0, 10);

        var bounds = computeHorizonBounds(h, dateFrom, dateTo, latestPast);
        return points.filter(function (pt) {
            var ts = Number(pt.ts);
            if (!Number.isFinite(ts) && pt.date) ts = new Date(String(pt.date).slice(0, 10) + 'T12:00:00').getTime();
            if (!Number.isFinite(ts)) return true;
            if (bounds.fromMs !== null && ts < bounds.fromMs) return false;
            if (bounds.toMs !== null && ts > bounds.toMs) return false;
            return true;
        });
    }

    var MONTHS_PL = ['Sty', 'Lut', 'Mar', 'Kwi', 'Maj', 'Cze', 'Lip', 'Sie', 'Wrz', 'Paź', 'Lis', 'Gru'];

    function formatIsoPeriodLabel(dateStr, gran) {
        var iso = String(dateStr || '').slice(0, 10);
        if (!iso || iso.length < 7) return iso;
        var y = iso.slice(0, 4);
        var mIdx = parseInt(iso.slice(5, 7), 10) - 1;
        var mName = MONTHS_PL[mIdx] || iso.slice(5, 7);
        if (gran === 'yearly') return y;
        if (gran === 'quarterly') {
            var q = Math.floor(Math.max(0, mIdx) / 3) + 1;
            return 'Q' + q + ' ' + y;
        }
        if (gran === 'monthly') return mName + ' ' + y;
        if (gran === 'weekly') return 'Tydz. ' + iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + y.slice(2);
        return iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + y.slice(2);
    }

    function bucketKeyForDate(dateStr, gran) {
        var iso = String(dateStr || '').slice(0, 10);
        if (!iso) return 'unknown';
        if (gran === 'yearly') return iso.slice(0, 4);
        if (gran === 'quarterly') {
            var m = parseInt(iso.slice(5, 7), 10) || 1;
            var q = Math.floor((m - 1) / 3) + 1;
            return iso.slice(0, 4) + '-Q' + q;
        }
        if (gran === 'monthly') return iso.slice(0, 7);
        if (gran === 'weekly') {
            var d = new Date(iso + 'T12:00:00');
            if (!Number.isFinite(d.getTime())) return iso;
            var day = d.getDay() || 7;
            d.setDate(d.getDate() - day + 1);
            return d.toISOString().slice(0, 10);
        }
        return iso;
    }

    function bucketizePoints(points, gran, aggMode) {
        if (!Array.isArray(points) || !points.length) return [];
        var g = resolveGranularity(gran);
        if (g === 'daily') {
            return points.map(function (p) {
                return {
                    key: String(p.date || '').slice(0, 10),
                    date: String(p.date || '').slice(0, 10),
                    ts: p.ts || new Date(String(p.date || '').slice(0, 10) + 'T12:00:00').getTime(),
                    label: p.label || formatIsoPeriodLabel(p.date, 'daily'),
                    y: Number(p.y) || 0,
                    belkaY: p.belkaY !== undefined ? p.belkaY : undefined,
                    grossY: p.grossY !== undefined ? p.grossY : undefined,
                    netY: p.netY !== undefined ? p.netY : undefined,
                    primaryKind: p.primaryKind
                };
            });
        }
        var map = new Map();
        points.forEach(function (p) {
            var dStr = String(p.date || '').slice(0, 10);
            var key = bucketKeyForDate(dStr, g);
            var val = Number(p.y);
            if (!Number.isFinite(val)) val = 0;
            var ts = Number(p.ts) || new Date(dStr + 'T12:00:00').getTime();
            if (!map.has(key)) {
                map.set(key, {
                    key: key,
                    date: dStr,
                    ts: ts,
                    label: (g === 'monthly' && p.label && !/^\d{2}\.\d{2}/.test(p.label)) ? p.label : formatIsoPeriodLabel(dStr, g),
                    y: val,
                    count: 1,
                    belkaY: p.belkaY !== undefined ? p.belkaY : undefined,
                    grossY: p.grossY !== undefined ? p.grossY : undefined,
                    netY: p.netY !== undefined ? p.netY : undefined,
                    primaryKind: p.primaryKind
                });
            } else {
                var cur = map.get(key);
                cur.count += 1;
                if (aggMode === 'sum') {
                    cur.y = round2(cur.y + val);
                    if (p.belkaY !== undefined && cur.belkaY !== undefined) cur.belkaY = round2(cur.belkaY + p.belkaY);
                    if (p.grossY !== undefined && cur.grossY !== undefined) cur.grossY = round2(cur.grossY + p.grossY);
                    if (p.netY !== undefined && cur.netY !== undefined) cur.netY = round2(cur.netY + p.netY);
                } else {
                    cur.y = val;
                    cur.belkaY = p.belkaY !== undefined ? p.belkaY : cur.belkaY;
                    cur.grossY = p.grossY !== undefined ? p.grossY : cur.grossY;
                    cur.netY = p.netY !== undefined ? p.netY : cur.netY;
                    if (p.primaryKind) cur.primaryKind = p.primaryKind;
                }
                if (ts >= cur.ts) {
                    cur.ts = ts;
                    cur.date = dStr;
                    if (g !== 'monthly' && g !== 'quarterly' && g !== 'yearly') {
                        cur.label = formatIsoPeriodLabel(dStr, g);
                    }
                }
            }
        });
        return Array.from(map.values()).sort(function (a, b) { return a.ts - b.ts; });
    }

    function applyValueTransform(points, valueMode, meta) {
        if (!Array.isArray(points) || !points.length) return [];
        var mode = valueMode || 'raw';
        if (mode === 'raw') {
            return points.map(function (p) {
                return {
                    key: p.key,
                    date: p.date,
                    ts: p.ts,
                    label: p.label,
                    y: round2(p.y),
                    grossY: p.grossY !== undefined ? round2(p.grossY) : undefined,
                    netY: p.netY !== undefined ? round2(p.netY) : undefined,
                    primaryKind: p.primaryKind
                };
            });
        }
        if (mode === 'net_belka') {
            return points.map(function (p) {
                var val = p.y;
                if (p.belkaY !== undefined && Number.isFinite(Number(p.belkaY))) {
                    val = Number(p.belkaY);
                } else if (p.netY !== undefined && Number.isFinite(Number(p.netY))) {
                    val = Number(p.netY);
                } else if (meta && meta.belkaEligible) {
                    val = val > 0 ? round2(val * 0.81) : round2(val);
                }
                var grossBase = p.grossY !== undefined ? round2(p.grossY) : (meta && meta.belkaEligible ? round2(p.y) : undefined);
                var netRounded = round2(val);
                return {
                    key: p.key,
                    date: p.date,
                    ts: p.ts,
                    label: p.label,
                    y: netRounded,
                    grossY: grossBase,
                    netY: netRounded,
                    primaryKind: (grossBase !== undefined) ? 'net' : p.primaryKind
                };
            });
        }
        if (mode === 'delta') {
            return points.map(function (p, idx) {
                var d = idx === 0 ? 0 : round2((Number(p.y) || 0) - (Number(points[idx - 1].y) || 0));
                return { key: p.key, date: p.date, ts: p.ts, label: p.label, y: d };
            });
        }
        var base = null;
        for (var i = 0; i < points.length; i++) {
            if (Math.abs(Number(points[i].y) || 0) > 1e-6) {
                base = Number(points[i].y);
                break;
            }
        }
        if (mode === 'indexed_100') {
            return points.map(function (p) {
                if (!base) return { key: p.key, date: p.date, ts: p.ts, label: p.label, y: 100 };
                var ratio = (Number(p.y) || 0) / base;
                return { key: p.key, date: p.date, ts: p.ts, label: p.label, y: round2(ratio * 100) };
            });
        }
        if (mode === 'pct_change') {
            return points.map(function (p) {
                if (!base) return { key: p.key, date: p.date, ts: p.ts, label: p.label, y: 0 };
                var pct = (((Number(p.y) || 0) - base) / Math.abs(base)) * 100;
                return { key: p.key, date: p.date, ts: p.ts, label: p.label, y: round2(pct) };
            });
        }
        return points.slice();
    }

    function resolveAxisMode(widget, seriesMetas) {
        if (widget.xAxisMode === 'category' || widget.xAxisMode === 'datetime') {
            return widget.xAxisMode;
        }
        if (widget.type === 'bar' || widget.type === 'bar_h' || widget.type === 'mixed') {
            return 'category';
        }
        var sources = {};
        seriesMetas.forEach(function (m) { if (m && m.source) sources[m.source] = true; });
        var hasDenseDaily = Boolean(sources.pl || sources.benchmark);
        return hasDenseDaily ? 'datetime' : 'category';
    }

    /* ---------------------- pobieranie danych z aplikacji ----------------- */

    function fetchSnapshotPeriods(horizon, granularity, dateFrom, dateTo) {
        if (typeof global.getGrowthSnapshotsBase !== 'function' ||
            typeof global.aggregateGrowthPeriods !== 'function') {
            return [];
        }
        var base = global.getGrowthSnapshotsBase();
        if (!Array.isArray(base) || !base.length) return [];

        var h = resolveHorizon(horizon);
        var g = resolveGranularity(granularity);
        var snaps;

        if (h === 'custom') {
            var fromMs = dateFrom ? new Date(dateFrom + 'T00:00:00').getTime() : null;
            var toMs = dateTo ? new Date(dateTo + 'T23:59:59').getTime() : null;
            snaps = base.filter(function (s) {
                var t = new Date(s.date).getTime();
                if (fromMs !== null && t < fromMs) return false;
                if (toMs !== null && t > toMs) return false;
                return true;
            });
        } else if (h === '7d' || h === '14d' || h === '30d') {
            var days = h === '7d' ? 7 : (h === '14d' ? 14 : 30);
            var latestTs = new Date(base[base.length - 1].date).getTime();
            var cutoff = latestTs - days * 86400000;
            snaps = base.filter(function (s) { return new Date(s.date).getTime() >= cutoff; });
        } else if (typeof global.filterSnapshotsByHorizon === 'function') {
            snaps = global.filterSnapshotsByHorizon(base, h);
        } else {
            snaps = base;
        }

        if (!snaps.length) return [];
        return global.aggregateGrowthPeriods(snaps, g) || [];
    }

    function fetchDailyDeltaRows(horizon, dateFrom, dateTo) {
        if (typeof global.getGrowthSnapshotsBase !== 'function') return [];
        var snaps = global.getGrowthSnapshotsBase();
        if (!Array.isArray(snaps) || snaps.length < 2) return [];

        var dayMap = new Map();
        snaps.forEach(function (s) {
            if (s && s.date) dayMap.set(String(s.date).slice(0, 10), s);
        });
        var dailySnaps = Array.from(dayMap.values()).sort(function (a, b) {
            return String(a.date).localeCompare(String(b.date));
        });
        if (dailySnaps.length < 2) return [];

        var h = resolveHorizon(horizon);
        var maxCount = null;
        if (h === '7d') maxCount = 8;
        else if (h === '14d') maxCount = 15;
        else if (h === '30d') maxCount = 31;

        var slice;
        if (maxCount !== null && h !== 'custom') {
            slice = dailySnaps.slice(-maxCount);
        } else if (h === 'custom') {
            var fromStr = dateFrom || '0000-00-00';
            var toStr = dateTo || '9999-12-31';
            slice = dailySnaps.filter(function (s) {
                var d = String(s.date).slice(0, 10);
                return d >= fromStr && d <= toStr;
            });
        } else {
            var pts = dailySnaps.map(function (s) {
                return { date: String(s.date).slice(0, 10), ts: new Date(s.date).getTime(), snap: s };
            });
            slice = filterPointsByHorizon(pts, h, dateFrom, dateTo, false).map(function (p) { return p.snap; });
        }

        if (slice.length < 2) return [];
        var dayNames = ['Nie', 'Pon', 'Wto', 'Śro', 'Czw', 'Pią', 'Sob'];
        var idleCashFn = typeof global.getSnapshotIdleCashPLN === 'function'
            ? global.getSnapshotIdleCashPLN
            : function (s) { return Number(s.cash || 0); };

        var rows = [];
        for (var i = 1; i < slice.length; i++) {
            var prev = slice[i - 1];
            var curr = slice[i];
            var dIso = String(curr.date).slice(0, 10);
            var dNW = round2((curr.total || 0) - (prev.total || 0));
            var dLoan = round2((curr.loan || 0) - (prev.loan || 0));
            var dCash = round2(idleCashFn(curr) - idleCashFn(prev));
            var dEq = round2(dNW - dLoan - dCash);
            var when = new Date(dIso + 'T12:00:00');
            var dayTag = Number.isFinite(when.getTime()) ? (' (' + dayNames[when.getDay()] + ')') : '';
            rows.push({
                key: dIso,
                date: dIso,
                ts: when.getTime(),
                label: dIso.slice(8, 10) + '.' + dIso.slice(5, 7) + dayTag,
                deltaNW: dNW,
                dLoan: dLoan,
                dCash: dCash,
                dEq: dEq
            });
        }
        return rows;
    }

    function ensureLazySourceLoaded(sourcesNeeded) {
        if (sourcesNeeded.pl || sourcesNeeded.benchmark) {
            if (!state.requestedLazyLoads.analytics) {
                state.requestedLazyLoads.analytics = true;
                if (typeof global.ensureTabLoaded === 'function') {
                    try { global.ensureTabLoaded('tab-main-analytics'); } catch (e) {}
                } else {
                    if (typeof global.loadPerformanceAnalytics === 'function') {
                        try { global.loadPerformanceAnalytics(); } catch (e) {}
                    }
                    if (typeof global.loadPlAnalytics === 'function') {
                        try { global.loadPlAnalytics(false); } catch (e) {}
                    }
                }
            }
        }
        if (sourcesNeeded.income_sim) {
            if (!state.requestedLazyLoads.incomeSim && global.IncomeSim && typeof global.IncomeSim.init === 'function') {
                state.requestedLazyLoads.incomeSim = true;
                try { global.IncomeSim.init(false); } catch (e) {}
            }
        }
    }

    function getRawSeriesPoints(meta, widget) {
        var h = resolveHorizon(widget.horizon);
        var g = resolveGranularity(widget.granularity);

        if (meta.source === 'snapshots') {
            var periods = fetchSnapshotPeriods(h, g, widget.dateFrom, widget.dateTo);
            return periods.map(function (p) {
                var yVal = Number(p[meta.field]) || 0;
                var grossY, netY, primaryKind, belkaVal;
                if (meta.field === 'endNW' || meta.field === 'realNW') {
                    grossY = Number(p.endNW) || 0;
                    netY = Number(p.realNW !== undefined ? p.realNW : p.endNW) || 0;
                    primaryKind = meta.field === 'realNW' ? 'net' : 'gross';
                    belkaVal = netY;
                } else if (meta.field === 'equity' || meta.field === 'investedVal') {
                    var bTax = Number(p.belkaTax) || 0;
                    grossY = yVal;
                    netY = round2(Math.max(0, yVal - bTax));
                    primaryKind = 'gross';
                    belkaVal = netY;
                } else if (meta.field === 'loan' || meta.field === 'loanTotalProfit' || meta.field === 'loanGrowth') {
                    grossY = yVal;
                    netY = yVal;
                    primaryKind = 'both_equal';
                    belkaVal = yVal;
                }
                return {
                    key: p.key,
                    date: String(p.date || '').slice(0, 10),
                    ts: Number(p.timestamp) || new Date(p.date).getTime(),
                    label: p.shortLabel || p.label || String(p.date || '').slice(0, 10),
                    y: yVal,
                    belkaY: belkaVal,
                    grossY: grossY,
                    netY: netY,
                    primaryKind: primaryKind
                };
            });
        }

        if (meta.source === 'daily') {
            var dailyRows = fetchDailyDeltaRows(h, widget.dateFrom, widget.dateTo);
            var mapped = dailyRows.map(function (r) {
                var val = Number(r[meta.field]) || 0;
                return {
                    key: r.key,
                    date: r.date,
                    ts: r.ts,
                    label: r.label,
                    y: val,
                    grossY: meta.field === 'dLoan' ? val : undefined,
                    netY: meta.field === 'dLoan' ? val : undefined,
                    primaryKind: meta.field === 'dLoan' ? 'both_equal' : undefined
                };
            });
            return bucketizePoints(mapped, g, 'sum');
        }

        if (meta.source === 'pl') {
            var pts = (typeof global.getPlHistoryPoints === 'function') ? (global.getPlHistoryPoints() || []) : [];
            var rawPl = pts.map(function (p) {
                var d = String(p.date || '').slice(0, 10);
                var val, grossY, netY, primaryKind, belkaVal;
                if (meta.field === 'equity') {
                    grossY = round2((Number(p.unrealized) || 0) + (Number(p.realized) || 0) + (Number(p.dividends) || 0));
                    netY = round2((Number(p.unrealizedNet) || 0) + (Number(p.realizedNet) || 0) + (Number(p.dividends) || 0));
                    val = grossY;
                    primaryKind = 'gross';
                    belkaVal = netY;
                } else if (meta.field === 'total') {
                    grossY = Number(p.total) || 0;
                    netY = Number(p.totalNet !== undefined ? p.totalNet : grossY);
                    val = grossY;
                    primaryKind = 'gross';
                    belkaVal = netY;
                } else if (meta.field === 'dadbond') {
                    grossY = Number(p.dadbond) || 0;
                    netY = Number(p.dadbondNet !== undefined ? p.dadbondNet : grossY);
                    val = grossY;
                    primaryKind = 'both_equal';
                    belkaVal = netY;
                } else if (meta.field === 'unrealized') {
                    grossY = Number(p.unrealized) || 0;
                    netY = Number(p.unrealizedNet !== undefined ? p.unrealizedNet : grossY);
                    val = grossY;
                    primaryKind = 'gross';
                    belkaVal = netY;
                } else if (meta.field === 'realized') {
                    grossY = Number(p.realized) || 0;
                    netY = Number(p.realizedNet !== undefined ? p.realizedNet : grossY);
                    val = grossY;
                    primaryKind = 'gross';
                    belkaVal = netY;
                } else if (meta.field === 'dividends') {
                    netY = Number(p.dividends) || 0;
                    grossY = Number(p.dividendsGross !== undefined ? p.dividendsGross : netY);
                    val = netY;
                    primaryKind = 'net';
                    belkaVal = netY;
                } else {
                    val = Number(p[meta.field]) || 0;
                }
                return {
                    key: d,
                    date: d,
                    ts: Number(p.t) || new Date(d + 'T12:00:00').getTime(),
                    label: d,
                    y: val,
                    belkaY: belkaVal,
                    grossY: grossY,
                    netY: netY,
                    primaryKind: primaryKind
                };
            });
            var slicedPl = filterPointsByHorizon(rawPl, h, widget.dateFrom, widget.dateTo, false);
            return bucketizePoints(slicedPl, g, 'last');
        }

        if (meta.source === 'benchmark') {
            var byScope = global._perfStatsByScope || {};
            var statsBarbell = byScope.barbell || global._lastPerformanceStats || null;
            var statsEq = byScope.equity || null;
            var arr = null;
            if (meta.field === 'barbellTwr' && statsBarbell) arr = statsBarbell.twrPoints;
            else if (meta.field === 'equityTwr') {
                if (statsBarbell && Array.isArray(statsBarbell.equityTwrPoints) && statsBarbell.equityTwrPoints.length > 1) {
                    arr = statsBarbell.equityTwrPoints;
                } else if (statsEq) {
                    arr = statsEq.twrPoints;
                }
            } else if (meta.field === 'spxPln' && (statsBarbell || statsEq)) {
                arr = (statsBarbell && statsBarbell.spxPlnPoints) || (statsEq && statsEq.spxPlnPoints);
            } else if (meta.field === 'spxUsd' && (statsBarbell || statsEq)) {
                arr = (statsBarbell && statsBarbell.spxUsdPoints) || (statsEq && statsEq.spxUsdPoints);
            }
            if (!Array.isArray(arr) || !arr.length) return [];
            var rawBm = arr.map(function (pt) {
                var d = new Date(pt.x).toISOString().slice(0, 10);
                return { key: d, date: d, ts: pt.x, label: d, y: Number(pt.y) || 0 };
            });
            var slicedBm = filterPointsByHorizon(rawBm, h, widget.dateFrom, widget.dateTo, false);
            return bucketizePoints(slicedBm, g, 'last');
        }

        if (meta.source === 'budget') {
            var rows = Array.isArray(global._lastBudgetRows) ? global._lastBudgetRows : [];
            var rawBg = rows.map(function (r) {
                var incomeTotal = round2((Number(r.renta) || 0) + (Number(r.stypendium) || 0) + (Number(r.otherIncome) || 0));
                var val = meta.field === 'incomeTotal' ? incomeTotal : (Number(r[meta.field]) || 0);
                var iso = r.key + '-01';
                return {
                    key: r.key,
                    date: iso,
                    ts: new Date(iso + 'T12:00:00').getTime(),
                    label: (MONTHS_PL[r.m] || '') + ' ' + r.y,
                    y: val
                };
            });
            var slicedBg = filterPointsByHorizon(rawBg, h, widget.dateFrom, widget.dateTo, true);
            return bucketizePoints(slicedBg, g, meta.agg || 'last');
        }

        if (meta.source === 'income_sim') {
            var p = (global.IncomeSim && typeof global.IncomeSim.getProjectionData === 'function')
                ? global.IncomeSim.getProjectionData()
                : (global._lastIncomeSimData ? global._lastIncomeSimData.projection : null);
            if (!p || !Array.isArray(p.months)) return [];
            var cumProj = 0;
            var cumBase = 0;
            var rawIsim = p.months.map(function (ym, idx) {
                var startIdx = (p.firstProjIdx >= 0) ? p.firstProjIdx : p.months.length;
                var inCumWindow = idx >= Math.max(0, startIdx - 2);
                if (inCumWindow) {
                    cumProj = round2(cumProj + (Number(p.proj.rain[idx]) || 0) + (Number(p.proj.sch[idx]) || 0));
                    cumBase = round2(cumBase + (Number(p.baseline.total[idx]) || 0));
                }
                var val = 0;
                if (meta.field === 'mmRain') val = Number(p.mm.rain[idx]) || 0;
                else if (meta.field === 'mmSch') val = Number(p.mm.sch[idx]) || 0;
                else if (meta.field === 'projRain') val = Number(p.proj.rain[idx]) || 0;
                else if (meta.field === 'projSch') val = Number(p.proj.sch[idx]) || 0;
                else if (meta.field === 'projTotal') val = round2((Number(p.proj.rain[idx]) || 0) + (Number(p.proj.sch[idx]) || 0));
                else if (meta.field === 'projCum') val = inCumWindow ? cumProj : null;
                else if (meta.field === 'baseCum') val = inCumWindow ? cumBase : null;
                if (val === null) return null;
                var iso = ym + '-01';
                var yNum = parseInt(ym.slice(0, 4), 10);
                var mIdx = parseInt(ym.slice(5, 7), 10) - 1;
                return {
                    key: ym,
                    date: iso,
                    ts: new Date(iso + 'T12:00:00').getTime(),
                    label: (MONTHS_PL[mIdx] || '') + ' ' + yNum,
                    y: round2(val)
                };
            }).filter(Boolean);
            var slicedIsim = filterPointsByHorizon(rawIsim, h, widget.dateFrom, widget.dateTo, true);
            return bucketizePoints(slicedIsim, g, meta.agg || 'last');
        }

        return [];
    }

    function getAllocationDataset(widget) {
        var data = global._lastAllocData || {};
        var mode = widget.allocMode || 'nw';
        var items = [];
        var centerLabel = 'Razem';
        var centerCustomText = null;

        if (mode === 'nw') {
            items = Array.isArray(data.nw) ? data.nw.slice() : [];
            centerLabel = 'Majątek ogółem';
        } else if (mode === 'sleeve') {
            items = Array.isArray(data.sleeve) ? data.sleeve.slice() : [];
            centerLabel = 'Luka do 50/50';
            if (Number.isFinite(data.gapPln)) centerCustomText = fmtPln(data.gapPln) + ' zł';
        } else if (mode === 'stocks') {
            items = Array.isArray(data.stocks) ? data.stocks.slice() : [];
            centerLabel = 'Razem Akcje';
        } else if (mode === 'accounts') {
            items = Array.isArray(data.accounts) ? data.accounts.slice() : [];
            centerLabel = 'Konta razem';
        } else if (mode === 'stocks_pl') {
            var plPayload = typeof global.getLastPlPayload === 'function' ? global.getLastPlPayload() : null;
            if (plPayload && Array.isArray(plPayload.per_ticker)) {
                items = plPayload.per_ticker.map(function (t) {
                    var pl = round2((Number(t.unrealized_pln) || 0) + (Number(t.realized_pln) || 0) + (Number(t.dividends_pln) || 0));
                    return {
                        label: t.ticker || t.name || '?',
                        val: pl,
                        color: pl >= 0 ? '#10b981' : '#ef4444'
                    };
                });
            }
            centerLabel = 'P/L spółek';
        }

        items = items.map(function (it, idx) {
            var customCol = widget.customColors && widget.customColors[it.label];
            return {
                label: String(it.label || ('Pozycja ' + (idx + 1))),
                val: round2(Number(it.val) || 0),
                color: customCol || it.color || PALETTE[idx % PALETTE.length]
            };
        });

        var isPieLike = (widget.type === 'donut' || widget.type === 'pie' || widget.type === 'treemap');
        if (isPieLike) {
            items = items.filter(function (i) { return i.val > 0.01; });
        }

        if (widget.sortDesc !== false) {
            items.sort(function (a, b) {
                return (widget.allocMode === 'stocks_pl' && isPieLike)
                    ? (Math.abs(b.val) - Math.abs(a.val))
                    : (b.val - a.val);
            });
        }

        if (widget.topN > 0 && items.length > widget.topN) {
            var head = items.slice(0, widget.topN);
            var restSum = items.slice(widget.topN).reduce(function (acc, cur) { return round2(acc + cur.val); }, 0);
            if (Math.abs(restSum) > 0.01) {
                head.push({
                    label: 'Pozostałe (' + (items.length - widget.topN) + ')',
                    val: restSum,
                    color: '#64748b'
                });
            }
            items = head;
        }

        return {
            items: items,
            centerLabel: centerLabel,
            centerCustomText: centerCustomText
        };
    }

    /* ---------------- budowanie opcji ApexCharts dla widgetu -------------- */

    function inferWidgetUnit(widget, activeSeriesMetas) {
        if (widget.valueMode === 'pct_change') return '%';
        if (widget.valueMode === 'indexed_100') return 'pkt';
        if (widget.stackMode === 'percent') return '%';
        var units = {};
        activeSeriesMetas.forEach(function (m) {
            if (m && m.unit) units[m.unit] = true;
        });
        var keys = Object.keys(units);
        if (keys.length === 1) return keys[0];
        return 'PLN';
    }

    function formatValueWithUnit(val, unit, isSigned) {
        if (val === null || val === undefined || !Number.isFinite(Number(val))) return '-';
        var n = Number(val);
        if (unit === '%') return (n > 0 ? '+' : '') + n.toFixed(2).replace('.', ',') + '%';
        if (unit === 'pkt') return n.toFixed(2).replace('.', ',') + ' pkt';
        if (unit === 'kurs') return n.toFixed(4).replace('.', ',');
        return (isSigned && n > 0 ? '+' : '') + fmtPln(n) + ' zł';
    }

    function formatPointTooltipValue(val, pointMeta, unit, isSigned) {
        var mainStr = formatValueWithUnit(val, unit, isSigned);
        if (unit !== 'PLN' || !pointMeta) return mainStr;
        var grossY = pointMeta.grossY;
        var netY = pointMeta.netY;
        if (!Number.isFinite(grossY) || !Number.isFinite(netY)) return mainStr;

        if (Math.abs(grossY - netY) >= 0.01) {
            if (pointMeta.primaryKind === 'net') {
                return formatValueWithUnit(netY, 'PLN', isSigned) + ' netto (brutto ' + formatValueWithUnit(grossY, 'PLN', isSigned) + ')';
            }
            return formatValueWithUnit(grossY, 'PLN', isSigned) + ' brutto (netto ' + formatValueWithUnit(netY, 'PLN', isSigned) + ')';
        }
        return mainStr + ' (brutto = netto)';
    }

    function buildTimeseriesApexOptions(widget) {
        var visibleSeries = (widget.series || []).filter(function (s) { return s.visible !== false; });
        var sourcesNeeded = {};
        visibleSeries.forEach(function (s) {
            var meta = SERIES_BY_ID[s.sourceId];
            if (meta) sourcesNeeded[meta.source] = true;
        });
        ensureLazySourceLoaded(sourcesNeeded);

        var metas = visibleSeries.map(function (s) { return SERIES_BY_ID[s.sourceId] || SERIES_CATALOG[0]; });
        var xMode = resolveAxisMode(widget, metas);
        var computed = visibleSeries.map(function (sCfg, idx) {
            var meta = metas[idx];
            var raw = getRawSeriesPoints(meta, widget);
            var pts = applyValueTransform(raw, widget.valueMode, meta);
            return { cfg: sCfg, meta: meta, points: pts };
        });

        var hasData = computed.some(function (c) { return c.points.length > 0; });
        if (!hasData) {
            return { hasData: false, sourcesNeeded: sourcesNeeded };
        }

        // Dopasowanie kategorii gdy oś jest kategorialna
        var categories = [];
        var seriesArr = [];
        var strokeWidths = [];
        var dashArrays = [];
        var markerSizes = [];
        var colors = [];
        var leftSeriesIndices = [];
        var rightSeriesIndices = [];
        var alignedPointMeta = [];
        var datetimePointMaps = [];

        if (xMode === 'category') {
            var bucketOrder = [];
            var bucketLabelMap = {};
            var bucketMetaMap = {};
            computed.forEach(function (c) {
                c.points.forEach(function (p) {
                    var k = p.key || p.date || p.label;
                    if (!bucketLabelMap[k]) {
                        bucketOrder.push(k);
                        bucketLabelMap[k] = p.label || k;
                        bucketMetaMap[k] = p.ts || new Date((p.date || k) + 'T12:00:00').getTime() || 0;
                    }
                });
            });
            bucketOrder.sort(function (a, b) {
                var ta = bucketMetaMap[a] || 0;
                var tb = bucketMetaMap[b] || 0;
                if (ta !== tb) return ta - tb;
                return String(a).localeCompare(String(b));
            });
            categories = bucketOrder.map(function (k) { return bucketLabelMap[k]; });

            computed.forEach(function (c, idx) {
                var ptByKey = {};
                c.points.forEach(function (p) {
                    ptByKey[p.key || p.date || p.label] = p;
                });
                var dataVec = bucketOrder.map(function (k) {
                    return ptByKey.hasOwnProperty(k) ? ptByKey[k].y : null;
                });
                alignedPointMeta[idx] = bucketOrder.map(function (k) {
                    return ptByKey.hasOwnProperty(k) ? ptByKey[k] : null;
                });
                var sType = 'line';
                if (widget.type === 'mixed') {
                    sType = (c.cfg.seriesType && c.cfg.seriesType !== 'auto') ? c.cfg.seriesType : 'line';
                } else if (widget.type === 'bar' || widget.type === 'bar_h') {
                    sType = 'column';
                } else if (widget.type === 'area') {
                    sType = 'area';
                }
                seriesArr.push({
                    name: c.cfg.label || c.meta.name,
                    type: widget.type === 'mixed' ? sType : undefined,
                    data: dataVec
                });
                colors.push(c.cfg.color || c.meta.defaultColor || PALETTE[idx % PALETTE.length]);
                strokeWidths.push(sType === 'column' ? 0 : (Number(c.cfg.strokeWidth) || 0));
                dashArrays.push(Number(c.cfg.dashArray) || 0);
                markerSizes.push(Number(c.cfg.markerSize) || 0);
                if (c.cfg.yAxis === 'right') rightSeriesIndices.push(idx);
                else leftSeriesIndices.push(idx);
            });
        } else {
            computed.forEach(function (c, idx) {
                var tsMap = {};
                c.points.forEach(function (p) {
                    if (Number.isFinite(p.ts)) tsMap[p.ts] = p;
                });
                alignedPointMeta[idx] = c.points;
                datetimePointMaps[idx] = tsMap;
                var sType = 'line';
                if (widget.type === 'mixed') {
                    sType = (c.cfg.seriesType && c.cfg.seriesType !== 'auto') ? c.cfg.seriesType : 'line';
                } else if (widget.type === 'bar' || widget.type === 'bar_h') {
                    sType = 'column';
                } else if (widget.type === 'area') {
                    sType = 'area';
                }
                seriesArr.push({
                    name: c.cfg.label || c.meta.name,
                    type: widget.type === 'mixed' ? sType : undefined,
                    data: c.points.map(function (p) { return { x: p.ts, y: p.y }; })
                });
                colors.push(c.cfg.color || c.meta.defaultColor || PALETTE[idx % PALETTE.length]);
                strokeWidths.push(sType === 'column' ? 0 : (Number(c.cfg.strokeWidth) || 0));
                dashArrays.push(Number(c.cfg.dashArray) || 0);
                markerSizes.push(Number(c.cfg.markerSize) || 0);
                if (c.cfg.yAxis === 'right') rightSeriesIndices.push(idx);
                else leftSeriesIndices.push(idx);
            });
        }

        // Wylicz wartości min/max dla skali Y
        var leftMetas = leftSeriesIndices.map(function (i) { return metas[i]; });
        var rightMetas = rightSeriesIndices.map(function (i) { return metas[i]; });
        var leftUnit = inferWidgetUnit(widget, leftMetas.length ? leftMetas : metas);
        var rightUnit = rightMetas.length ? inferWidgetUnit(widget, rightMetas) : leftUnit;

        var allYs = [];
        computed.forEach(function (c) {
            c.points.forEach(function (p) {
                if (Number.isFinite(p.y)) allYs.push(p.y);
            });
        });

        var apexChartType = widget.type === 'mixed' ? 'line' : (widget.type === 'bar_h' ? 'bar' : widget.type);
        var isStacked = (widget.stackMode === 'normal' || widget.stackMode === 'percent') && widget.type !== 'line' && widget.type !== 'bar_h';
        var isMixedOrBar = (widget.type === 'mixed' || widget.type === 'bar' || widget.type === 'bar_h');

        function makeYAxisCfg(isRight, titleText, unit) {
            var cfg = {
                opposite: Boolean(isRight),
                labels: {
                    style: { colors: isRight ? '#f59e0b' : '#94a3b8', fontSize: '11px' },
                    formatter: function (v) {
                        if (!Number.isFinite(v)) return '';
                        if (unit === '%') return v.toFixed(1) + '%';
                        if (unit === 'kurs') return v.toFixed(2);
                        if (unit === 'pkt') return v.toFixed(0);
                        if (Math.abs(v) >= 1000000) return (v / 1000000).toFixed(2) + 'M';
                        if (Math.abs(v) >= 1000) return (v / 1000).toFixed(0) + 'k';
                        return v.toFixed(0);
                    }
                }
            };
            if (titleText) {
                cfg.title = { text: titleText, style: { color: isRight ? '#f59e0b' : '#94a3b8', fontSize: '11px' } };
            }
            if (!isRight) {
                if (widget.yMin !== '' && Number.isFinite(widget.yMin)) cfg.min = widget.yMin;
                else if (widget.yForceZero === 'zero') {
                    var minY = allYs.length ? Math.min.apply(null, allYs) : 0;
                    cfg.min = minY < 0 ? undefined : 0;
                }
                if (widget.yMax !== '' && Number.isFinite(widget.yMax)) cfg.max = widget.yMax;
                else if (widget.stackMode === 'percent') {
                    cfg.min = 0;
                    cfg.max = 100;
                }
            }
            return cfg;
        }

        var yaxisCfg;
        if (rightSeriesIndices.length > 0 && leftSeriesIndices.length > 0) {
            yaxisCfg = seriesArr.map(function (s, idx) {
                var isR = visibleSeries[idx] && visibleSeries[idx].yAxis === 'right';
                var yCfg = makeYAxisCfg(isR, isR ? (widget.yRightTitle || s.name) : '', isR ? rightUnit : leftUnit);
                yCfg.seriesName = s.name;
                // Tylko pierwsza seria lewa i pierwsza prawa pokazują etykiety osi
                var firstLeft = leftSeriesIndices[0];
                var firstRight = rightSeriesIndices[0];
                yCfg.show = (idx === firstLeft || idx === firstRight);
                return yCfg;
            });
        } else {
            yaxisCfg = makeYAxisCfg(rightSeriesIndices.length > 0 && leftSeriesIndices.length === 0, '', leftUnit);
        }

        var annotations = {};
        if (widget.refLineEnabled && Number.isFinite(widget.refLineValue)) {
            annotations.yaxis = [{
                y: widget.refLineValue,
                borderColor: widget.refLineColor || '#f59e0b',
                strokeDashArray: 4,
                label: widget.refLineLabel ? {
                    text: widget.refLineLabel,
                    borderColor: widget.refLineColor || '#f59e0b',
                    style: { color: '#fff', background: 'rgba(15,23,42,0.85)', fontSize: '10px' }
                } : undefined
            }];
        }

        var fillOpacity = Math.max(0, Math.min(1, (Number(widget.fillOpacity) || 0) / 100));
        var perSeriesOpacity = seriesArr.map(function (s, i) {
            var st = s.type || apexChartType;
            if (st === 'column' || apexChartType === 'bar') return Math.max(0.75, fillOpacity);
            if (st === 'area' || apexChartType === 'area') return fillOpacity || 0.25;
            return 1;
        });

        var options = {
            chart: {
                type: apexChartType,
                height: widget.height || 300,
                stacked: isStacked,
                stackType: widget.stackMode === 'percent' ? '100%' : 'normal',
                background: 'transparent',
                foreColor: '#94a3b8',
                fontFamily: 'Inter, sans-serif',
                animations: { enabled: false },
                toolbar: {
                    show: widget.showToolbar !== false,
                    tools: {
                        download: true,
                        selection: true,
                        zoom: true,
                        zoomin: true,
                        zoomout: true,
                        pan: true,
                        reset: true
                    }
                },
                zoom: { enabled: widget.showToolbar !== false && xMode === 'datetime' }
            },
            theme: { mode: 'dark' },
            series: seriesArr,
            colors: colors,
            stroke: {
                curve: widget.curve || 'smooth',
                width: isMixedOrBar ? strokeWidths : (strokeWidths.length ? strokeWidths : 2.5),
                dashArray: dashArrays
            },
            fill: {
                type: widget.fillGradient && apexChartType === 'area' ? 'gradient' : 'solid',
                opacity: perSeriesOpacity,
                gradient: { shadeIntensity: 1, opacityFrom: Math.max(0.25, fillOpacity), opacityTo: 0.03, stops: [0, 95, 100] }
            },
            markers: {
                size: markerSizes.some(function (m) { return m > 0; }) ? markerSizes : 0,
                hover: { sizeOffset: 3 }
            },
            plotOptions: {
                bar: {
                    horizontal: widget.type === 'bar_h',
                    borderRadius: 4,
                    columnWidth: categories.length > 25 ? '75%' : '58%'
                }
            },
            dataLabels: {
                enabled: Boolean(widget.showDataLabels),
                style: { fontSize: '10px', colors: ['#e2e8f0'] },
                formatter: function (v) {
                    if (v === null || v === undefined || !Number.isFinite(v)) return '';
                    return Math.abs(v) >= 1000 ? (v / 1000).toFixed(1) + 'k' : round2(v);
                }
            },
            xaxis: xMode === 'category' ? {
                type: 'category',
                categories: categories,
                labels: {
                    style: { colors: '#94a3b8', fontSize: '10px' },
                    rotate: -30,
                    hideOverlappingLabels: true
                },
                axisBorder: { color: 'rgba(255,255,255,0.08)' },
                axisTicks: { show: false }
            } : {
                type: 'datetime',
                labels: {
                    style: { colors: '#94a3b8', fontSize: '10px' },
                    datetimeUTC: false
                },
                axisBorder: { color: 'rgba(255,255,255,0.08)' }
            },
            yaxis: yaxisCfg,
            grid: {
                show: widget.showGrid !== false,
                borderColor: 'rgba(255,255,255,0.06)',
                strokeDashArray: 4,
                padding: { right: 14 }
            },
            legend: {
                show: widget.legendPosition !== 'hidden' && seriesArr.length > 1,
                position: widget.legendPosition === 'hidden' ? 'top' : (widget.legendPosition || 'top'),
                horizontalAlign: 'left',
                fontSize: '11px',
                labels: { colors: '#cbd5e1' },
                markers: { radius: 3 }
            },
            tooltip: {
                theme: 'dark',
                shared: widget.type === 'bar_h' ? false : (widget.tooltipShared !== false),
                intersect: widget.type === 'bar_h',
                x: { format: 'dd MMM yyyy' },
                y: {
                    formatter: function (val, opts) {
                        if (val === null || val === undefined || !Number.isFinite(val)) return 'brak';
                        var sIdx = opts && typeof opts.seriesIndex === 'number' ? opts.seriesIndex : 0;
                        var dIdx = opts && typeof opts.dataPointIndex === 'number' ? opts.dataPointIndex : -1;
                        var m = metas[sIdx];
                        var u = widget.valueMode === 'pct_change' ? '%'
                            : (widget.valueMode === 'indexed_100' ? 'pkt'
                                : (widget.stackMode === 'percent' ? '%' : ((m && m.unit) || 'PLN')));
                        var ptMeta = null;
                        if (dIdx >= 0) {
                            if (xMode === 'datetime' && opts && opts.w && opts.w.globals && opts.w.globals.seriesX && opts.w.globals.seriesX[sIdx]) {
                                var tsVal = opts.w.globals.seriesX[sIdx][dIdx];
                                if (datetimePointMaps[sIdx] && datetimePointMaps[sIdx][tsVal]) {
                                    ptMeta = datetimePointMaps[sIdx][tsVal];
                                }
                            }
                            if (!ptMeta && alignedPointMeta[sIdx] && alignedPointMeta[sIdx][dIdx]) {
                                ptMeta = alignedPointMeta[sIdx][dIdx];
                            }
                        }
                        if (widget.stackMode === 'percent' || widget.valueMode === 'delta' || widget.valueMode === 'indexed_100' || widget.valueMode === 'pct_change') {
                            return formatValueWithUnit(val, u, Boolean(m && m.isSigned));
                        }
                        return formatPointTooltipValue(val, ptMeta, u, Boolean(m && m.isSigned));
                    }
                }
            },
            annotations: annotations,
            noData: { text: 'Brak danych w wybranym zakresie' }
        };

        return { hasData: true, options: options, pointCount: xMode === 'category' ? categories.length : computed[0].points.length };
    }

    function buildAllocationApexOptions(widget) {
        if (widget.allocMode === 'stocks_pl' && typeof global.getLastPlPayload === 'function' && !global.getLastPlPayload()) {
            ensureLazySourceLoaded({ pl: true });
        }
        var res = getAllocationDataset(widget);
        var items = res.items;
        if (!items.length) return { hasData: false };

        var labels = items.map(function (i) { return i.label; });
        var vals = items.map(function (i) { return i.val; });
        var colors = items.map(function (i) { return i.color; });
        var totalPositive = vals.reduce(function (a, b) { return a + Math.max(0, b); }, 0);
        var sumSigned = vals.reduce(function (a, b) { return a + b; }, 0);

        var t = widget.type || 'donut';
        if (t === 'donut' || t === 'pie') {
            return {
                hasData: true,
                pointCount: items.length,
                options: {
                    chart: {
                        type: t,
                        height: widget.height || 300,
                        background: 'transparent',
                        foreColor: '#94a3b8',
                        fontFamily: 'Inter, sans-serif',
                        animations: { enabled: false },
                        toolbar: { show: widget.showToolbar !== false }
                    },
                    theme: { mode: 'dark' },
                    series: vals,
                    labels: labels,
                    colors: colors,
                    stroke: { show: true, width: 2, colors: ['#09090b'] },
                    dataLabels: {
                        enabled: Boolean(widget.showDataLabels),
                        formatter: function (pct) { return pct.toFixed(1) + '%'; },
                        style: { fontSize: '11px' }
                    },
                    legend: {
                        show: widget.legendPosition !== 'hidden',
                        position: widget.legendPosition === 'hidden' ? 'bottom' : (widget.legendPosition || 'bottom'),
                        fontSize: '11px',
                        labels: { colors: '#cbd5e1' }
                    },
                    plotOptions: {
                        pie: {
                            donut: {
                                size: String(widget.donutSize || 72) + '%',
                                labels: {
                                    show: t === 'donut' && widget.donutTotalMode !== 'none',
                                    name: { show: true, color: '#94a3b8', fontSize: '12px' },
                                    value: {
                                        show: true,
                                        color: '#ffffff',
                                        fontSize: '18px',
                                        fontWeight: 700,
                                        formatter: function (v) { return fmtPln(v); }
                                    },
                                    total: {
                                        show: t === 'donut' && widget.donutTotalMode !== 'none',
                                        label: res.centerLabel || 'Razem',
                                        color: '#94a3b8',
                                        fontSize: '11px',
                                        formatter: function (w) {
                                            if (res.centerCustomText) return res.centerCustomText;
                                            var tot = w.globals.seriesTotals.reduce(function (a, b) { return a + b; }, 0);
                                            return fmtPln(tot) + ' zł';
                                        }
                                    }
                                }
                            }
                        }
                    },
                    tooltip: {
                        theme: 'dark',
                        y: {
                            formatter: function (val, ctx) {
                                var tot = ctx.globals.seriesTotals.reduce(function (a, b) { return a + b; }, 0);
                                var pct = tot > 0 ? ((val / tot) * 100).toFixed(1) : '0.0';
                                return fmtPln(val) + ' zł (' + pct + '%)';
                            }
                        }
                    }
                }
            };
        }

        if (t === 'treemap') {
            return {
                hasData: true,
                pointCount: items.length,
                options: {
                    chart: {
                        type: 'treemap',
                        height: widget.height || 310,
                        background: 'transparent',
                        foreColor: '#94a3b8',
                        fontFamily: 'Inter, sans-serif',
                        animations: { enabled: false },
                        toolbar: { show: widget.showToolbar !== false }
                    },
                    theme: { mode: 'dark' },
                    series: [{
                        data: items.map(function (i) {
                            return { x: i.label, y: round2(i.val), fillColor: i.color };
                        })
                    }],
                    legend: { show: false },
                    dataLabels: {
                        enabled: true,
                        style: { fontSize: '11px', fontWeight: 700 },
                        formatter: function (txt, op) {
                            var pct = totalPositive > 0 ? ((op.value / totalPositive) * 100).toFixed(1) : '';
                            return pct ? [txt, fmtPln(op.value) + ' zł (' + pct + '%)'] : [txt, fmtPln(op.value) + ' zł'];
                        }
                    },
                    plotOptions: {
                        treemap: { distributed: true, enableShades: false }
                    },
                    tooltip: {
                        theme: 'dark',
                        y: {
                            formatter: function (v) { return fmtPln(v) + ' zł'; }
                        }
                    }
                }
            };
        }

        if (t === 'radar') {
            return {
                hasData: true,
                pointCount: items.length,
                options: {
                    chart: {
                        type: 'radar',
                        height: widget.height || 320,
                        background: 'transparent',
                        foreColor: '#94a3b8',
                        fontFamily: 'Inter, sans-serif',
                        animations: { enabled: false },
                        toolbar: { show: widget.showToolbar !== false }
                    },
                    theme: { mode: 'dark' },
                    series: [{ name: res.centerLabel || 'Wartość', data: vals }],
                    labels: labels,
                    colors: ['#22d3ee'],
                    fill: { opacity: 0.28 },
                    stroke: { width: 2 },
                    markers: { size: 3 },
                    yaxis: {
                        labels: { formatter: function (v) { return Math.abs(v) >= 1000 ? (v / 1000).toFixed(0) + 'k' : round2(v); } }
                    },
                    tooltip: {
                        theme: 'dark',
                        y: { formatter: function (v) { return fmtPln(v) + ' zł'; } }
                    }
                }
            };
        }

        // Słupki poziome / pionowe
        var isHoriz = t === 'bar_h';
        return {
            hasData: true,
            pointCount: items.length,
            options: {
                chart: {
                    type: 'bar',
                    height: Math.max(widget.height || 300, isHoriz ? Math.min(540, 90 + items.length * 26) : 260),
                    background: 'transparent',
                    foreColor: '#94a3b8',
                    fontFamily: 'Inter, sans-serif',
                    animations: { enabled: false },
                    toolbar: { show: widget.showToolbar !== false }
                },
                theme: { mode: 'dark' },
                series: [{ name: res.centerLabel || 'PLN', data: vals }],
                colors: colors,
                plotOptions: {
                    bar: {
                        horizontal: isHoriz,
                        distributed: true,
                        borderRadius: 4,
                        columnWidth: '62%'
                    }
                },
                dataLabels: {
                    enabled: Boolean(widget.showDataLabels),
                    style: { fontSize: '10px', colors: ['#e2e8f0'] },
                    formatter: function (v) {
                        if (Math.abs(v) >= 1000) return (v / 1000).toFixed(1) + 'k';
                        return fmtPln(v);
                    }
                },
                xaxis: {
                    categories: labels,
                    labels: {
                        style: { colors: '#94a3b8', fontSize: '11px' },
                        formatter: isHoriz ? function (v) {
                            return (typeof v === 'number' && Math.abs(v) >= 1000) ? (v / 1000).toFixed(0) + 'k' : v;
                        } : undefined
                    }
                },
                yaxis: {
                    labels: {
                        style: { colors: '#cbd5e1', fontSize: '11px' },
                        formatter: !isHoriz ? function (v) {
                            return Math.abs(v) >= 1000 ? (v / 1000).toFixed(0) + 'k' : round2(v);
                        } : undefined
                    }
                },
                grid: {
                    show: widget.showGrid !== false,
                    borderColor: 'rgba(255,255,255,0.06)',
                    strokeDashArray: 4
                },
                legend: { show: false },
                tooltip: {
                    theme: 'dark',
                    y: {
                        formatter: function (v) {
                            var baseTot = widget.allocMode === 'stocks_pl' ? Math.abs(sumSigned) : totalPositive;
                            var pct = baseTot > 0 && widget.allocMode !== 'stocks_pl' ? ' (' + ((v / baseTot) * 100).toFixed(1) + '%)' : '';
                            return fmtPln(v) + ' zł' + pct;
                        }
                    }
                }
            }
        };
    }

    function buildChartSpec(widget) {
        if (!widget) return { hasData: false };
        if (widget.kind === 'allocation') {
            return buildAllocationApexOptions(widget);
        }
        return buildTimeseriesApexOptions(widget);
    }

    /* -------------------------- trwałość w localStorage ------------------- */

    function loadSavedState() {
        var loaded = false;
        try {
            if (typeof global.localStorage !== 'undefined') {
                var raw = global.localStorage.getItem(STORAGE_KEY);
                if (raw) {
                    var parsed = JSON.parse(raw);
                    if (parsed && Array.isArray(parsed.widgets) && parsed.widgets.length > 0) {
                        var ver = Number(parsed.version) || 1;
                        state.columns = parsed.columns === 1 ? 1 : 2;
                        if (ver < SCHEMA_VERSION) {
                            // Migracja v1 -> v2: zostaw tylko 5 głównych wykresów + zachowaj wykresy Własne użytkownika
                            var customWidgets = parsed.widgets
                                .filter(function (w) { return w && w.category === 'Własne'; })
                                .map(normalizeWidgetConfig);
                            state.widgets = buildDefaultWidgets().concat(customWidgets);
                            saveState();
                        } else {
                            state.widgets = parsed.widgets.map(normalizeWidgetConfig);
                        }
                        loaded = true;
                    }
                }
            }
        } catch (e) { /* fallback do domyślnych */ }
        if (!loaded) {
            state.columns = 2;
            state.widgets = buildDefaultWidgets();
        }
    }

    function saveState() {
        try {
            if (typeof global.localStorage !== 'undefined') {
                global.localStorage.setItem(STORAGE_KEY, JSON.stringify({
                    version: SCHEMA_VERSION,
                    columns: state.columns,
                    widgets: state.widgets
                }));
            }
        } catch (e) { /* ignore quota */ }
    }

    function encodeExportPayload() {
        var exportWidgets = (state.widgets && state.widgets.length) ? state.widgets : buildDefaultWidgets();
        return JSON.stringify({
            version: SCHEMA_VERSION,
            exportedAt: new Date().toISOString(),
            columns: state.columns,
            widgets: exportWidgets
        }, null, 2);
    }

    function parseImportPayload(jsonText) {
        var obj = JSON.parse(String(jsonText || ''));
        var arr = Array.isArray(obj) ? obj : (obj && Array.isArray(obj.widgets) ? obj.widgets : null);
        if (!arr || !arr.length) throw new Error('Plik nie zawiera listy wykresów (widgets).');
        return {
            columns: (obj && obj.columns === 1) ? 1 : 2,
            widgets: arr.map(normalizeWidgetConfig)
        };
    }

    /* ---------------------- renderowanie siatki grafów -------------------- */

    function destroyWidgetChart(widgetId) {
        if (state.charts[widgetId]) {
            try { state.charts[widgetId].destroy(); } catch (e) {}
            delete state.charts[widgetId];
        }
    }

    function destroyAllCharts() {
        Object.keys(state.charts).forEach(destroyWidgetChart);
    }

    function widgetMetaBadges(w) {
        var badges = [];
        var typeNames = {
            line: 'Linia',
            area: 'Obszar',
            bar: 'Słupki',
            bar_h: 'Słupki poz.',
            mixed: 'Mieszany',
            donut: 'Donut',
            pie: 'Kołowy',
            treemap: 'Treemap',
            radar: 'Radar'
        };
        badges.push(typeNames[w.type] || w.type);
        if (w.kind === 'timeseries') {
            var hLbl = w.horizon === 'global' ? ('Zakres: ' + resolveHorizon('global').toUpperCase()) : w.horizon.toUpperCase();
            var gMap = { daily: 'Dzień', weekly: 'Tydzień', monthly: 'Miesiąc', quarterly: 'Kwartał', yearly: 'Rok' };
            var gVal = resolveGranularity(w.granularity);
            badges.push(hLbl + ' / ' + (gMap[gVal] || gVal));
            var vmMap = { net_belka: 'Po Belce', delta: 'Zmiana Δ', indexed_100: 'Indeks 100', pct_change: 'Zmiana %' };
            if (vmMap[w.valueMode]) badges.push(vmMap[w.valueMode]);
            if (w.stackMode === 'normal') badges.push('Stos');
            if (w.stackMode === 'percent') badges.push('100%');
        } else {
            var am = ALLOCATION_MODES.find(function (m) { return m.id === w.allocMode; });
            if (am) badges.push(am.label.split('(')[0].trim());
        }
        return badges;
    }

    function getFilteredWidgetPairs() {
        var pairs = [];
        state.widgets.forEach(function (w, idx) {
            if (state.categoryFilter === 'Wszystkie' || w.category === state.categoryFilter) {
                pairs.push({ widget: w, index: idx });
            }
        });
        return pairs;
    }

    function renderGrid() {
        if (typeof document === 'undefined') return;
        var grid = document.getElementById('graphStudioGrid');
        if (!grid) return;

        grid.classList.toggle('gs-grid-1col', state.columns === 1);
        grid.classList.toggle('gs-grid-2col', state.columns !== 1);

        var colBtn1 = document.getElementById('gsColBtn1');
        var colBtn2 = document.getElementById('gsColBtn2');
        if (colBtn1) colBtn1.classList.toggle('active', state.columns === 1);
        if (colBtn2) colBtn2.classList.toggle('active', state.columns !== 1);

        // Aktualizuj pigułki filtrów kategorii
        document.querySelectorAll('#gsCategoryFilter .btn-chart-mode').forEach(function (b) {
            b.classList.toggle('active', b.getAttribute('data-gscat') === state.categoryFilter);
        });

        destroyAllCharts();

        var pairs = getFilteredWidgetPairs();
        if (!pairs.length) {
            grid.innerHTML = '<div class="gs-empty-state">Brak wykresów w tej kategorii. Kliknij <b>+ Nowy graf</b> lub zmień filtr.</div>';
            return;
        }

        var html = pairs.map(function (pair) {
            var w = pair.widget;
            var idx = pair.index;
            var spanClass = (state.columns === 1 || w.span === 2) ? 'gs-card gs-span-2' : 'gs-card';
            var badges = widgetMetaBadges(w).map(function (b) {
                return '<span class="gs-badge">' + esc(b) + '</span>';
            }).join('');

            var quickSwitch = '';
            if (w.kind === 'allocation') {
                quickSwitch = '<div class="gs-quick-pills" title="Szybkie przełączenie widoku alokacji">'
                    + ['nw', 'sleeve', 'stocks', 'accounts', 'stocks_pl'].map(function (mId) {
                        var labels = { nw: 'Ogółem', sleeve: '50/50', stocks: 'Spółki', accounts: 'Konta', stocks_pl: 'P/L' };
                        return '<button type="button" class="gs-mini-pill ' + (w.allocMode === mId ? 'active' : '') + '" onclick="GraphStudio.quickSetAllocMode(' + idx + ',\'' + mId + '\')">' + labels[mId] + '</button>';
                    }).join('')
                    + '</div>';
            } else if (w.kind === 'timeseries') {
                var activeTv = detectWidgetTimeView(w);
                quickSwitch = '<div class="gs-quick-pills" title="Zmień widok czasu dla tego wykresu">'
                    + TIME_VIEW_OPTIONS.map(function (opt) {
                        return '<button type="button" class="gs-mini-pill ' + (activeTv === opt.id ? 'active' : '') + '" onclick="GraphStudio.quickSetTimeView(' + idx + ',\'' + opt.id + '\')">' + opt.label + '</button>';
                    }).join('')
                    + '</div>';
            }

            return '<div class="' + spanClass + '" data-widget-id="' + esc(w.id) + '">'
                + '<div class="gs-card-head">'
                + '  <div class="gs-card-titles">'
                + '    <h3>' + esc(w.title) + '</h3>'
                + (w.subtitle ? '    <p class="gs-card-sub">' + esc(w.subtitle) + '</p>' : '')
                + '    <div class="gs-badges-row">' + badges + quickSwitch + '</div>'
                + '  </div>'
                + '  <div class="gs-card-actions">'
                + '    <button type="button" class="gs-act-btn gs-act-primary" title="Dostosuj w pełni" onclick="GraphStudio.openCustomizer(' + idx + ')"><i class="ph ph-sliders-horizontal"></i> Dostosuj</button>'
                + (state.columns === 2 ? '    <button type="button" class="gs-act-btn" title="Szerokość 1 lub 2 kolumny" onclick="GraphStudio.toggleSpan(' + idx + ')">' + (w.span === 2 ? '2/2' : '1/2') + '</button>' : '')
                + '    <button type="button" class="gs-act-btn" title="Przesuń w górę" onclick="GraphStudio.moveWidget(' + idx + ', -1)"><i class="ph ph-arrow-up"></i></button>'
                + '    <button type="button" class="gs-act-btn" title="Przesuń w dół" onclick="GraphStudio.moveWidget(' + idx + ', 1)"><i class="ph ph-arrow-down"></i></button>'
                + '    <button type="button" class="gs-act-btn" title="Duplikuj graf" onclick="GraphStudio.duplicateWidget(' + idx + ')"><i class="ph ph-copy"></i></button>'
                + '    <button type="button" class="gs-act-btn gs-act-danger" title="Usuń graf" onclick="GraphStudio.deleteWidget(' + idx + ')"><i class="ph ph-trash"></i></button>'
                + '  </div>'
                + '</div>'
                + '<div id="gs-chart-' + esc(w.id) + '" class="gs-chart-slot" style="min-height:' + (w.height || 300) + 'px;"></div>'
                + '<div id="gs-note-' + esc(w.id) + '" class="gs-card-footnote"></div>'
                + '</div>';
        }).join('');

        grid.innerHTML = html;

        pairs.forEach(function (pair) {
            renderSingleWidgetChart(pair.widget);
        });
    }

    function renderSingleWidgetChart(w) {
        if (typeof document === 'undefined' || typeof global.ApexCharts === 'undefined') return;
        var slot = document.getElementById('gs-chart-' + w.id);
        var note = document.getElementById('gs-note-' + w.id);
        if (!slot) return;

        destroyWidgetChart(w.id);

        var spec = buildChartSpec(w);
        if (!spec || !spec.hasData) {
            slot.innerHTML = '<div class="gs-no-data">Brak danych do narysowania (trwa ładowanie z API lub pusty zakres).</div>';
            if (note) note.textContent = '';
            return;
        }

        slot.innerHTML = '';
        try {
            var chart = new global.ApexCharts(slot, spec.options);
            state.charts[w.id] = chart;
            chart.render();
            if (note) {
                var extraNote = '';
                if (w.kind === 'timeseries' && w.series.some(function (s) { return s.sourceId && s.sourceId.indexOf('pl_') === 0; }) && global._lastPlHistoryDiff) {
                    extraNote = global._lastPlHistoryDiff;
                }
                note.textContent = extraNote;
            }
        } catch (err) {
            slot.innerHTML = '<div class="gs-no-data">Nie udało się wyrenderować wykresu: ' + esc(err && err.message ? err.message : String(err)) + '</div>';
        }
    }

    /* --------------------------- akcje na siatce -------------------------- */

    function setColumns(cols) {
        state.columns = cols === 1 ? 1 : 2;
        saveState();
        renderGrid();
    }

    function setCategoryFilter(cat) {
        state.categoryFilter = cat || 'Wszystkie';
        renderGrid();
    }

    function toggleSpan(idx) {
        var w = state.widgets[idx];
        if (!w) return;
        w.span = w.span === 2 ? 1 : 2;
        saveState();
        renderGrid();
    }

    function moveWidget(idx, dir) {
        var target = idx + dir;
        if (idx < 0 || idx >= state.widgets.length || target < 0 || target >= state.widgets.length) return;
        var tmp = state.widgets[idx];
        state.widgets[idx] = state.widgets[target];
        state.widgets[target] = tmp;
        saveState();
        renderGrid();
    }

    function duplicateWidget(idx) {
        var orig = state.widgets[idx];
        if (!orig) return;
        var copy = normalizeWidgetConfig(clone(orig));
        copy.id = uid('w');
        copy.title = orig.title + ' (kopia)';
        copy.category = 'Własne';
        state.widgets.splice(idx + 1, 0, copy);
        saveState();
        renderGrid();
    }

    function deleteWidget(idx) {
        var w = state.widgets[idx];
        if (!w) return;
        if (state.widgets.length <= 1) {
            if (!global.confirm || global.confirm('Usunąć ostatni wykres? Zostanie pusta sekcja, dopóki nie dodasz nowego.')) {
                destroyWidgetChart(w.id);
                state.widgets.splice(idx, 1);
                saveState();
                renderGrid();
            }
            return;
        }
        destroyWidgetChart(w.id);
        state.widgets.splice(idx, 1);
        saveState();
        renderGrid();
    }

    function quickSetAllocMode(idx, mode) {
        var w = state.widgets[idx];
        if (!w) return;
        w.allocMode = mode;
        saveState();
        renderGrid();
    }

    function quickSetTimeView(idx, mode) {
        var w = state.widgets[idx];
        if (!w || w.kind !== 'timeseries') return;
        var dense = widgetUsesDenseCurve(w);
        if (mode === 'daily') {
            w.horizon = '30d';
            w.granularity = 'daily';
        } else if (mode === 'weekly') {
            w.horizon = '6m';
            w.granularity = 'weekly';
        } else if (mode === 'monthly') {
            w.horizon = '1y';
            w.granularity = 'monthly';
        } else if (mode === 'yearly') {
            w.horizon = 'all';
            w.granularity = 'yearly';
        } else if (mode === 'ytd') {
            w.horizon = 'ytd';
            w.granularity = dense ? 'weekly' : 'monthly';
        } else {
            mode = 'all';
            w.horizon = 'all';
            w.granularity = dense ? 'daily' : 'monthly';
        }
        w.timeView = mode;
        w.dateFrom = '';
        w.dateTo = '';
        saveState();
        renderGrid();
    }

    function addFromPreset(presetId) {
        var p = PRESET_DEFINITIONS.find(function (item) { return item.presetId === presetId; });
        if (!p) return;
        var w = normalizeWidgetConfig(clone(p.widget));
        w.id = uid('w');
        w.category = p.category;
        state.widgets.push(w);
        state.categoryFilter = 'Wszystkie';
        closePresetMenu();
        saveState();
        renderGrid();
    }

    function resetToDefaults() {
        if (typeof global.confirm === 'function' && !global.confirm('Przywrócić domyślny zestaw 5 głównych wykresów? Twoje własne modyfikacje w układzie zostaną nadpisane.')) {
            return;
        }
        state.columns = 2;
        state.categoryFilter = 'Wszystkie';
        state.widgets = buildDefaultWidgets();
        saveState();
        renderGrid();
    }

    /* ---------------------- kreator / modal dostosowania ------------------ */

    function openCustomizer(idx) {
        var isNew = (idx === undefined || idx === null || idx < 0 || !state.widgets[idx]);
        state.editingIndex = isNew ? -1 : idx;
        if (isNew) {
            state.draft = normalizeWidgetConfig({
                id: uid('w'),
                title: 'Nowy własny wykres',
                subtitle: '',
                kind: 'timeseries',
                type: 'line',
                stackMode: 'none',
                horizon: 'all',
                granularity: 'monthly',
                valueMode: 'raw',
                xAxisMode: 'auto',
                span: 2,
                height: 320,
                category: 'Własne',
                series: [
                    makeSeriesCfg('snap_nw_gross'),
                    makeSeriesCfg('snap_basis', { dashArray: 4 })
                ]
            });
        } else {
            state.draft = normalizeWidgetConfig(clone(state.widgets[idx]));
        }
        state.modalTab = 'data';
        renderCustomizerModal();
        var overlay = document.getElementById('graphCustomizerOverlay');
        if (overlay) overlay.classList.add('open');
        document.body.style.overflow = 'hidden';
        renderPreview();
    }

    function closeCustomizer() {
        var overlay = document.getElementById('graphCustomizerOverlay');
        if (overlay) overlay.classList.remove('open');
        document.body.style.overflow = '';
        if (state.previewChart) {
            try { state.previewChart.destroy(); } catch (e) {}
            state.previewChart = null;
        }
        state.draft = null;
        state.editingIndex = -1;
    }

    function saveCustomizer(asNewCopy) {
        if (!state.draft) return;
        var clean = normalizeWidgetConfig(state.draft);
        if (asNewCopy || state.editingIndex < 0) {
            clean.id = uid('w');
            if (asNewCopy && state.editingIndex >= 0) {
                clean.title = clean.title + ' (kopia)';
            }
            if (clean.category === 'Majątek' || clean.category === 'Alokacja' || clean.category === 'Wyniki i P/L' || clean.category === 'Budżet i Renta') {
                // zachowaj kategorię lub oznacz jako Własne
            } else {
                clean.category = 'Własne';
            }
            state.widgets.push(clean);
            state.categoryFilter = 'Wszystkie';
        } else {
            state.widgets[state.editingIndex] = clean;
        }
        saveState();
        closeCustomizer();
        renderGrid();
    }

    function setModalTab(tab) {
        state.modalTab = tab;
        renderCustomizerModal();
    }

    function buildSeriesSelectOptionsHtml(selectedId) {
        var groups = [];
        var byGroup = {};
        SERIES_CATALOG.forEach(function (s) {
            if (!byGroup[s.group]) {
                byGroup[s.group] = [];
                groups.push(s.group);
            }
            byGroup[s.group].push(s);
        });
        return groups.map(function (g) {
            return '<optgroup label="' + esc(g) + '">'
                + byGroup[g].map(function (s) {
                    return '<option value="' + esc(s.id) + '"' + (s.id === selectedId ? ' selected' : '') + '>' + esc(s.name) + '</option>';
                }).join('')
                + '</optgroup>';
        }).join('');
    }

    function renderCustomizerModal() {
        var d = state.draft;
        if (!d) return;

        var modalTitle = document.getElementById('gsModalTitle');
        if (modalTitle) {
            modalTitle.textContent = state.editingIndex < 0
                ? 'Kreator nowego wykresu'
                : ('Dostosuj graf: ' + d.title);
        }

        document.querySelectorAll('#gsModalTabs .gs-tab-btn').forEach(function (btn) {
            btn.classList.toggle('active', btn.getAttribute('data-tab') === state.modalTab);
        });

        var body = document.getElementById('gsModalControls');
        if (!body) return;

        var html = '';

        if (state.modalTab === 'data') {
            html += '<div class="gs-field-group">'
                + '<label>Tytuł wykresu</label>'
                + '<input type="text" class="gs-input" value="' + esc(d.title) + '" oninput="GraphStudio.updateDraftField(\'title\', this.value)">'
                + '</div>';

            html += '<div class="gs-field-group">'
                + '<label>Podtytuł / opis pod nagłówkiem</label>'
                + '<input type="text" class="gs-input" value="' + esc(d.subtitle) + '" placeholder="np. Porównanie kapitału bazowego z wartością rynkową" oninput="GraphStudio.updateDraftField(\'subtitle\', this.value)">'
                + '</div>';

            html += '<div class="gs-field-row">'
                + '  <div class="gs-field-group">'
                + '    <label>Typ danych</label>'
                + '    <select class="gs-select" onchange="GraphStudio.switchDraftKind(this.value)">'
                + '      <option value="timeseries"' + (d.kind === 'timeseries' ? ' selected' : '') + '>Szereg czasowy (wszystkie źródła + dowolne miksowanie)</option>'
                + '      <option value="allocation"' + (d.kind === 'allocation' ? ' selected' : '') + '>Struktura / Alokacja / Spółki (Donut, Pie, Treemap, Bar, Radar)</option>'
                + '    </select>'
                + '  </div>'
                + '  <div class="gs-field-group">'
                + '    <label>Kategoria w filtrze</label>'
                + '    <select class="gs-select" onchange="GraphStudio.updateDraftField(\'category\', this.value)">'
                + ['Majątek', 'Wyniki i P/L', 'Alokacja', 'Budżet i Renta', 'Własne'].map(function (c) {
                    return '<option value="' + esc(c) + '"' + (d.category === c ? ' selected' : '') + '>' + esc(c) + '</option>';
                }).join('')
                + '    </select>'
                + '  </div>'
                + '</div>';

            if (d.kind === 'allocation') {
                html += '<div class="gs-field-row">'
                    + '  <div class="gs-field-group">'
                    + '    <label>Źródło struktury</label>'
                    + '    <select class="gs-select" onchange="GraphStudio.updateDraftField(\'allocMode\', this.value)">'
                    + ALLOCATION_MODES.map(function (m) {
                        return '<option value="' + esc(m.id) + '"' + (d.allocMode === m.id ? ' selected' : '') + '>' + esc(m.label) + '</option>';
                    }).join('')
                    + '    </select>'
                    + '  </div>'
                    + '  <div class="gs-field-group">'
                    + '    <label>Limit pozycji (Top N, 0 = wszystkie)</label>'
                    + '    <input type="number" class="gs-input" min="0" max="30" value="' + d.topN + '" onchange="GraphStudio.updateDraftField(\'topN\', Number(this.value))">'
                    + '  </div>'
                    + '</div>';

                var allocItems = getAllocationDataset(d).items;
                if (allocItems.length) {
                    html += '<div class="gs-section-subtitle">Kolory pozycji w bieżącym podglądzie</div>'
                        + '<div class="gs-color-chips">'
                        + allocItems.map(function (it) {
                            return '<label class="gs-color-chip">'
                                + '<input type="color" value="' + esc(it.color) + '" onchange="GraphStudio.updateAllocColor(\'' + esc(it.label).replace(/'/g, '&#39;') + '\', this.value)">'
                                + '<span>' + esc(it.label) + '</span>'
                                + '</label>';
                        }).join('')
                        + '</div>';
                }
            } else {
                html += '<div class="gs-section-head-inline">'
                    + '<span class="gs-section-subtitle">Serie na wykresie (' + d.series.length + ')</span>'
                    + '<button type="button" class="gs-act-btn gs-act-primary" onclick="GraphStudio.addDraftSeries()"><i class="ph ph-plus"></i> Dodaj serię</button>'
                    + '</div>';

                html += '<div class="gs-series-list">'
                    + d.series.map(function (s, idx) {
                        return '<div class="gs-series-row">'
                            + '  <div class="gs-series-row-top">'
                            + '    <input type="checkbox"' + (s.visible !== false ? ' checked' : '') + ' title="Widoczna" onchange="GraphStudio.updateSeriesField(' + idx + ',\'visible\', this.checked)">'
                            + '    <select class="gs-select" onchange="GraphStudio.changeSeriesSource(' + idx + ', this.value)">'
                            +        buildSeriesSelectOptionsHtml(s.sourceId)
                            + '    </select>'
                            + '    <input type="color" class="gs-color-input" value="' + esc(s.color || '#22d3ee') + '" title="Kolor serii" onchange="GraphStudio.updateSeriesField(' + idx + ',\'color\', this.value)">'
                            + '    <button type="button" class="gs-act-btn" title="W górę" onclick="GraphStudio.moveDraftSeries(' + idx + ', -1)"><i class="ph ph-arrow-up"></i></button>'
                            + '    <button type="button" class="gs-act-btn gs-act-danger" title="Usuń serię" onclick="GraphStudio.removeDraftSeries(' + idx + ')"><i class="ph ph-x"></i></button>'
                            + '  </div>'
                            + '  <div class="gs-series-row-opts">'
                            + '    <input type="text" class="gs-input gs-input-sm" value="' + esc(s.label) + '" placeholder="Własna nazwa w legendzie" oninput="GraphStudio.updateSeriesField(' + idx + ',\'label\', this.value)">'
                            + (d.type === 'mixed'
                                ? '<select class="gs-select gs-select-sm" title="Typ w trybie mieszanym" onchange="GraphStudio.updateSeriesField(' + idx + ',\'seriesType\', this.value)">'
                                    + '<option value="line"' + (s.seriesType === 'line' ? ' selected' : '') + '>Linia</option>'
                                    + '<option value="column"' + (s.seriesType === 'column' ? ' selected' : '') + '>Słupek</option>'
                                    + '<option value="area"' + (s.seriesType === 'area' ? ' selected' : '') + '>Obszar</option>'
                                    + '</select>'
                                : '')
                            + '    <select class="gs-select gs-select-sm" title="Grubość linii" onchange="GraphStudio.updateSeriesField(' + idx + ',\'strokeWidth\', Number(this.value))">'
                            +        [0, 1, 1.5, 2, 2.5, 3, 4, 5].map(function (w) {
                                        return '<option value="' + w + '"' + (Number(s.strokeWidth) === w ? ' selected' : '') + '>' + (w === 0 ? 'Brak linii' : ('Grubość ' + w + 'px')) + '</option>';
                                    }).join('')
                            + '    </select>'
                            + '    <select class="gs-select gs-select-sm" title="Styl linii" onchange="GraphStudio.updateSeriesField(' + idx + ',\'dashArray\', Number(this.value))">'
                            +        '<option value="0"' + (Number(s.dashArray) === 0 ? ' selected' : '') + '>Ciągła</option>'
                            +        '<option value="4"' + (Number(s.dashArray) === 4 ? ' selected' : '') + '>Przerywana</option>'
                            +        '<option value="8"' + (Number(s.dashArray) === 8 ? ' selected' : '') + '>Długa kreska</option>'
                            +        '<option value="2"' + (Number(s.dashArray) === 2 ? ' selected' : '') + '>Kropkowana</option>'
                            + '    </select>'
                            + '    <select class="gs-select gs-select-sm" title="Punkty / Markery" onchange="GraphStudio.updateSeriesField(' + idx + ',\'markerSize\', Number(this.value))">'
                            +        [0, 2, 3, 4, 6].map(function (m) {
                                        return '<option value="' + m + '"' + (Number(s.markerSize) === m ? ' selected' : '') + '>' + (m === 0 ? 'Bez punktów' : ('Punkty ' + m + 'px')) + '</option>';
                                    }).join('')
                            + '    </select>'
                            + '    <select class="gs-select gs-select-sm" title="Oś Y" onchange="GraphStudio.updateSeriesField(' + idx + ',\'yAxis\', this.value)">'
                            +        '<option value="left"' + (s.yAxis !== 'right' ? ' selected' : '') + '>Oś Y: Lewa</option>'
                            +        '<option value="right"' + (s.yAxis === 'right' ? ' selected' : '') + '>Oś Y: Prawa</option>'
                            + '    </select>'
                            + '  </div>'
                            + '</div>';
                    }).join('')
                    + '</div>';
            }
        } else if (state.modalTab === 'transform') {
            var typeOpts = d.kind === 'allocation'
                ? [
                    { v: 'donut', l: 'Pierścień (Donut)' },
                    { v: 'pie', l: 'Kołowy (Pie)' },
                    { v: 'bar_h', l: 'Słupki poziome' },
                    { v: 'bar', l: 'Słupki pionowe' },
                    { v: 'treemap', l: 'Mapa kafelkowa (Treemap)' },
                    { v: 'radar', l: 'Radar' }
                ]
                : [
                    { v: 'line', l: 'Linia' },
                    { v: 'area', l: 'Obszar (Area)' },
                    { v: 'bar', l: 'Słupki pionowe' },
                    { v: 'bar_h', l: 'Słupki poziome' },
                    { v: 'mixed', l: 'Mieszany (Linie + Słupki + Obszary)' }
                ];

            html += '<div class="gs-field-row">'
                + '  <div class="gs-field-group">'
                + '    <label>Typ wykresu</label>'
                + '    <select class="gs-select" onchange="GraphStudio.updateDraftField(\'type\', this.value)">'
                + typeOpts.map(function (o) {
                    return '<option value="' + o.v + '"' + (d.type === o.v ? ' selected' : '') + '>' + esc(o.l) + '</option>';
                }).join('')
                + '    </select>'
                + '  </div>';

            if (d.kind === 'timeseries') {
                html += '  <div class="gs-field-group">'
                    + '    <label>Tryb stosu (Stacking)</label>'
                    + '    <select class="gs-select" onchange="GraphStudio.updateDraftField(\'stackMode\', this.value)">'
                    + '      <option value="none"' + (d.stackMode === 'none' ? ' selected' : '') + '>Niezależne (obok / nałożone)</option>'
                    + '      <option value="normal"' + (d.stackMode === 'normal' ? ' selected' : '') + '>Skumulowane (Stacked PLN)</option>'
                    + '      <option value="percent"' + (d.stackMode === 'percent' ? ' selected' : '') + '>Udział 100% (Stacked %)</option>'
                    + '    </select>'
                    + '  </div>'
                    + '</div>';

                html += '<div class="gs-field-row">'
                    + '  <div class="gs-field-group">'
                    + '    <label>Przeliczenie wartości</label>'
                    + '    <select class="gs-select" onchange="GraphStudio.updateDraftField(\'valueMode\', this.value)">'
                    + '      <option value="raw"' + (d.valueMode === 'raw' ? ' selected' : '') + '>Wartość źródłowa (brutto / bazowa)</option>'
                    + '      <option value="net_belka"' + (d.valueMode === 'net_belka' ? ' selected' : '') + '>Netto po szac. 19% Belce (gdzie dotyczy)</option>'
                    + '      <option value="delta"' + (d.valueMode === 'delta' ? ' selected' : '') + '>Zmiana okres do okresu (Δ)</option>'
                    + '      <option value="indexed_100"' + (d.valueMode === 'indexed_100' ? ' selected' : '') + '>Indeks (start okna = 100)</option>'
                    + '      <option value="pct_change"' + (d.valueMode === 'pct_change' ? ' selected' : '') + '>Zmiana % od startu okna</option>'
                    + '    </select>'
                    + '  </div>'
                    + '  <div class="gs-field-group">'
                    + '    <label>Oś czasu (X)</label>'
                    + '    <select class="gs-select" onchange="GraphStudio.updateDraftField(\'xAxisMode\', this.value)">'
                    + '      <option value="auto"' + (d.xAxisMode === 'auto' ? ' selected' : '') + '>Auto (optymalnie dla typu)</option>'
                    + '      <option value="category"' + (d.xAxisMode === 'category' ? ' selected' : '') + '>Równe kubełki okresów (Category)</option>'
                    + '      <option value="datetime"' + (d.xAxisMode === 'datetime' ? ' selected' : '') + '>Skala dat proporcjonalna (Datetime)</option>'
                    + '    </select>'
                    + '  </div>'
                    + '</div>';

                html += '<div class="gs-field-row">'
                    + '  <div class="gs-field-group">'
                    + '    <label>Horyzont czasu</label>'
                    + '    <select class="gs-select" onchange="GraphStudio.updateDraftField(\'horizon\', this.value)">'
                    + [
                        { v: 'global', l: 'Z paska głównego (Globalny)' },
                        { v: '7d', l: 'Ostatnie 7 dni' },
                        { v: '14d', l: 'Ostatnie 14 dni' },
                        { v: '30d', l: 'Ostatnie 30 dni' },
                        { v: '3m', l: '3 miesiące (3M)' },
                        { v: '6m', l: '6 miesięcy (6M)' },
                        { v: 'ytd', l: 'Od początku roku (YTD)' },
                        { v: '1y', l: '1 rok (1Y)' },
                        { v: 'equity', l: 'Od wejścia w akcje (2024+)' },
                        { v: 'all', l: 'Cała dostępna historia (ALL)' },
                        { v: 'custom', l: 'Własny zakres dat od - do' }
                    ].map(function (o) {
                        return '<option value="' + o.v + '"' + (d.horizon === o.v ? ' selected' : '') + '>' + esc(o.l) + '</option>';
                    }).join('')
                    + '    </select>'
                    + '  </div>'
                    + '  <div class="gs-field-group">'
                    + '    <label>Granulacja (krok czasu)</label>'
                    + '    <select class="gs-select" onchange="GraphStudio.updateDraftField(\'granularity\', this.value)">'
                    + [
                        { v: 'global', l: 'Z paska głównego (Globalna)' },
                        { v: 'daily', l: 'Dziennie' },
                        { v: 'weekly', l: 'Tygodniowo' },
                        { v: 'monthly', l: 'Miesięcznie' },
                        { v: 'quarterly', l: 'Kwartalnie' },
                        { v: 'yearly', l: 'Rocznie' }
                    ].map(function (o) {
                        return '<option value="' + o.v + '"' + (d.granularity === o.v ? ' selected' : '') + '>' + esc(o.l) + '</option>';
                    }).join('')
                    + '    </select>'
                    + '  </div>'
                    + '</div>';

                if (d.horizon === 'custom') {
                    html += '<div class="gs-field-row">'
                        + '  <div class="gs-field-group">'
                        + '    <label>Data od</label>'
                        + '    <input type="date" class="gs-input" value="' + esc(d.dateFrom) + '" onchange="GraphStudio.updateDraftField(\'dateFrom\', this.value)">'
                        + '  </div>'
                        + '  <div class="gs-field-group">'
                        + '    <label>Data do</label>'
                        + '    <input type="date" class="gs-input" value="' + esc(d.dateTo) + '" onchange="GraphStudio.updateDraftField(\'dateTo\', this.value)">'
                        + '  </div>'
                        + '</div>';
                }
            } else {
                html += '  <div class="gs-field-group">'
                    + '    <label>Sortowanie pozycji</label>'
                    + '    <select class="gs-select" onchange="GraphStudio.updateDraftField(\'sortDesc\', this.value === \'1\')">'
                    + '      <option value="1"' + (d.sortDesc !== false ? ' selected' : '') + '>Od największej wartości</option>'
                    + '      <option value="0"' + (d.sortDesc === false ? ' selected' : '') + '>Kolejność domyślna</option>'
                    + '    </select>'
                    + '  </div>'
                    + '</div>';

                if (d.type === 'donut') {
                    html += '<div class="gs-field-row">'
                        + '  <div class="gs-field-group">'
                        + '    <label>Wycięcie środka Donut (' + d.donutSize + '%)</label>'
                        + '    <input type="range" min="40" max="86" value="' + d.donutSize + '" oninput="GraphStudio.updateDraftField(\'donutSize\', Number(this.value))">'
                        + '  </div>'
                        + '  <div class="gs-field-group">'
                        + '    <label>Etykieta w środku</label>'
                        + '    <select class="gs-select" onchange="GraphStudio.updateDraftField(\'donutTotalMode\', this.value)">'
                        + '      <option value="total"' + (d.donutTotalMode !== 'none' ? ' selected' : '') + '>Pokaż sumę / cel</option>'
                        + '      <option value="none"' + (d.donutTotalMode === 'none' ? ' selected' : '') + '>Ukryj sumę w środku</option>'
                        + '    </select>'
                        + '  </div>'
                        + '</div>';
                }
            }
        } else {
            // Wygląd, osie i dodatki
            html += '<div class="gs-field-row">'
                + '  <div class="gs-field-group">'
                + '    <label>Szerokość kafelka w siatce 2-kol.</label>'
                + '    <select class="gs-select" onchange="GraphStudio.updateDraftField(\'span\', Number(this.value))">'
                + '      <option value="1"' + (d.span === 1 ? ' selected' : '') + '>1/2 szerokości (pół wiersza)</option>'
                + '      <option value="2"' + (d.span === 2 ? ' selected' : '') + '>Pełna szerokość (2/2)</option>'
                + '    </select>'
                + '  </div>'
                + '  <div class="gs-field-group">'
                + '    <label>Wysokość wykresu: ' + d.height + ' px</label>'
                + '    <input type="range" min="220" max="620" step="10" value="' + d.height + '" oninput="GraphStudio.updateDraftField(\'height\', Number(this.value))">'
                + '  </div>'
                + '</div>';

            if (d.kind === 'timeseries') {
                html += '<div class="gs-field-row">'
                    + '  <div class="gs-field-group">'
                    + '    <label>Kształt linii</label>'
                    + '    <select class="gs-select" onchange="GraphStudio.updateDraftField(\'curve\', this.value)">'
                    + '      <option value="smooth"' + (d.curve === 'smooth' ? ' selected' : '') + '>Wygładzona (Smooth)</option>'
                    + '      <option value="straight"' + (d.curve === 'straight' ? ' selected' : '') + '>Odcinki proste (Straight)</option>'
                    + '      <option value="steplight"' + (d.curve === 'steplight' ? ' selected' : '') + '>Schodkowa (Steplight)</option>'
                    + '    </select>'
                    + '  </div>'
                    + '  <div class="gs-field-group">'
                    + '    <label>Przezroczystość wypełnienia: ' + d.fillOpacity + '%</label>'
                    + '    <input type="range" min="0" max="100" step="5" value="' + d.fillOpacity + '" oninput="GraphStudio.updateDraftField(\'fillOpacity\', Number(this.value))">'
                    + '  </div>'
                    + '</div>';

                html += '<div class="gs-field-row">'
                    + '  <div class="gs-field-group">'
                    + '    <label>Skala osi Y</label>'
                    + '    <select class="gs-select" onchange="GraphStudio.updateDraftField(\'yForceZero\', this.value)">'
                    + '      <option value="auto"' + (d.yForceZero === 'auto' ? ' selected' : '') + '>Automatyczna</option>'
                    + '      <option value="zero"' + (d.yForceZero === 'zero' ? ' selected' : '') + '>Zacznij od 0 (gdy brak ujemnych)</option>'
                    + '      <option value="tight"' + (d.yForceZero === 'tight' ? ' selected' : '') + '>Dopasuj ciasno do danych</option>'
                    + '    </select>'
                    + '  </div>'
                    + '  <div class="gs-field-group">'
                    + '    <label>Etykieta prawej osi Y (gdy używana)</label>'
                    + '    <input type="text" class="gs-input" value="' + esc(d.yRightTitle) + '" placeholder="np. Kurs USD/PLN" oninput="GraphStudio.updateDraftField(\'yRightTitle\', this.value)">'
                    + '  </div>'
                    + '</div>';

                html += '<div class="gs-field-row">'
                    + '  <div class="gs-field-group">'
                    + '    <label>Ręczne minimum osi Y (puste = auto)</label>'
                    + '    <input type="number" class="gs-input" value="' + (d.yMin === '' ? '' : d.yMin) + '" placeholder="auto" oninput="GraphStudio.updateDraftField(\'yMin\', this.value === \'\' ? \'\' : Number(this.value))">'
                    + '  </div>'
                    + '  <div class="gs-field-group">'
                    + '    <label>Ręczne maksimum osi Y (puste = auto)</label>'
                    + '    <input type="number" class="gs-input" value="' + (d.yMax === '' ? '' : d.yMax) + '" placeholder="auto" oninput="GraphStudio.updateDraftField(\'yMax\', this.value === \'\' ? \'\' : Number(this.value))">'
                    + '  </div>'
                    + '</div>';

                html += '<div class="gs-section-subtitle">Linia celu / odniesienia (pozioma)</div>'
                    + '<div class="gs-field-row gs-field-row-3">'
                    + '  <label class="gs-check"><input type="checkbox"' + (d.refLineEnabled ? ' checked' : '') + ' onchange="GraphStudio.updateDraftField(\'refLineEnabled\', this.checked)"> Pokaż linię</label>'
                    + '  <input type="number" class="gs-input" value="' + d.refLineValue + '" placeholder="Wartość np. 100000" onchange="GraphStudio.updateDraftField(\'refLineValue\', Number(this.value))">'
                    + '  <input type="text" class="gs-input" value="' + esc(d.refLineLabel) + '" placeholder="Opis np. Cel FI" oninput="GraphStudio.updateDraftField(\'refLineLabel\', this.value)">'
                    + '</div>';
            }

            html += '<div class="gs-field-row">'
                + '  <div class="gs-field-group">'
                + '    <label>Pozycja legendy</label>'
                + '    <select class="gs-select" onchange="GraphStudio.updateDraftField(\'legendPosition\', this.value)">'
                + '      <option value="top"' + (d.legendPosition === 'top' ? ' selected' : '') + '>Góra</option>'
                + '      <option value="bottom"' + (d.legendPosition === 'bottom' ? ' selected' : '') + '>Dół</option>'
                + '      <option value="right"' + (d.legendPosition === 'right' ? ' selected' : '') + '>Prawa strona</option>'
                + '      <option value="left"' + (d.legendPosition === 'left' ? ' selected' : '') + '>Lewa strona</option>'
                + '      <option value="hidden"' + (d.legendPosition === 'hidden' ? ' selected' : '') + '>Ukryta</option>'
                + '    </select>'
                + '  </div>'
                + '  <div class="gs-field-group gs-checks-col">'
                + '    <label class="gs-check"><input type="checkbox"' + (d.showDataLabels ? ' checked' : '') + ' onchange="GraphStudio.updateDraftField(\'showDataLabels\', this.checked)"> Etykiety wartości na wykresie</label>'
                + '    <label class="gs-check"><input type="checkbox"' + (d.showGrid !== false ? ' checked' : '') + ' onchange="GraphStudio.updateDraftField(\'showGrid\', this.checked)"> Siatka pomocnicza</label>'
                + '    <label class="gs-check"><input type="checkbox"' + (d.showToolbar !== false ? ' checked' : '') + ' onchange="GraphStudio.updateDraftField(\'showToolbar\', this.checked)"> Pasek narzędzi (Zoom + Eksport PNG/SVG/CSV)</label>'
                + (d.kind === 'timeseries' ? '<label class="gs-check"><input type="checkbox"' + (d.fillGradient ? ' checked' : '') + ' onchange="GraphStudio.updateDraftField(\'fillGradient\', this.checked)"> Gradient wypełnienia (Area)</label>' : '')
                + '  </div>'
                + '</div>';
        }

        body.innerHTML = html;
    }

    function updateDraftField(field, val) {
        if (!state.draft) return;
        var needFullReRender = (field === 'horizon' || field === 'type' || field === 'allocMode' || field === 'topN' || field === 'fillOpacity' || field === 'height' || field === 'donutSize');
        state.draft[field] = val;
        if (field === 'horizon' && val !== 'custom') {
            state.draft.dateFrom = '';
            state.draft.dateTo = '';
        }
        if (needFullReRender) renderCustomizerModal();
        renderPreview();
    }

    function switchDraftKind(newKind) {
        if (!state.draft) return;
        state.draft.kind = newKind === 'allocation' ? 'allocation' : 'timeseries';
        if (state.draft.kind === 'allocation') {
            state.draft.type = 'donut';
            state.draft.allocMode = 'nw';
            state.draft.legendPosition = 'bottom';
            state.draft.showDataLabels = true;
        } else {
            state.draft.type = 'line';
            state.draft.legendPosition = 'top';
            state.draft.showDataLabels = false;
        }
        state.draft = normalizeWidgetConfig(state.draft);
        renderCustomizerModal();
        renderPreview();
    }

    function updateAllocColor(label, color) {
        if (!state.draft) return;
        if (!state.draft.customColors) state.draft.customColors = {};
        state.draft.customColors[label] = color;
        renderPreview();
    }

    function addDraftSeries() {
        if (!state.draft || !Array.isArray(state.draft.series)) return;
        var nextIdx = state.draft.series.length;
        var usedIds = {};
        state.draft.series.forEach(function (s) { usedIds[s.sourceId] = true; });
        var pick = SERIES_CATALOG.find(function (s) { return !usedIds[s.id]; }) || SERIES_CATALOG[0];
        state.draft.series.push(makeSeriesCfg(pick.id, { color: PALETTE[nextIdx % PALETTE.length] }));
        renderCustomizerModal();
        renderPreview();
    }

    function removeDraftSeries(idx) {
        if (!state.draft || !Array.isArray(state.draft.series) || state.draft.series.length <= 1) return;
        state.draft.series.splice(idx, 1);
        renderCustomizerModal();
        renderPreview();
    }

    function moveDraftSeries(idx, dir) {
        if (!state.draft || !Array.isArray(state.draft.series)) return;
        var t = idx + dir;
        if (t < 0 || t >= state.draft.series.length) return;
        var tmp = state.draft.series[idx];
        state.draft.series[idx] = state.draft.series[t];
        state.draft.series[t] = tmp;
        renderCustomizerModal();
        renderPreview();
    }

    function changeSeriesSource(idx, sourceId) {
        if (!state.draft || !state.draft.series[idx]) return;
        var meta = SERIES_BY_ID[sourceId];
        if (!meta) return;
        state.draft.series[idx].sourceId = meta.id;
        state.draft.series[idx].label = meta.name;
        state.draft.series[idx].color = meta.defaultColor || state.draft.series[idx].color;
        renderCustomizerModal();
        renderPreview();
    }

    function updateSeriesField(idx, field, val) {
        if (!state.draft || !state.draft.series[idx]) return;
        state.draft.series[idx][field] = val;
        renderPreview();
    }

    function renderPreview() {
        if (typeof document === 'undefined' || !state.draft) return;
        var slot = document.getElementById('gsPreviewChart');
        var status = document.getElementById('gsPreviewMeta');
        if (!slot || typeof global.ApexCharts === 'undefined') return;

        if (state.previewChart) {
            try { state.previewChart.destroy(); } catch (e) {}
            state.previewChart = null;
        }

        var cleanDraft = normalizeWidgetConfig(state.draft);
        var spec = buildChartSpec(cleanDraft);
        if (!spec || !spec.hasData) {
            slot.innerHTML = '<div class="gs-no-data">Brak punktów dla tej konfiguracji. Sprawdź zakres dat lub poczekaj na pobranie danych.</div>';
            if (status) status.textContent = '0 punktów';
            return;
        }
        slot.innerHTML = '';
        spec.options.chart.height = Math.min(360, cleanDraft.height || 300);
        state.previewChart = new global.ApexCharts(slot, spec.options);
        state.previewChart.render();
        if (status) {
            status.textContent = 'Podgląd na żywo · punktów: ' + (spec.pointCount || 0)
                + (cleanDraft.span === 2 ? ' · szerokość 2/2' : ' · szerokość 1/2');
        }
    }

    /* ------------------- menu presetów i import/eksport JSON -------------- */

    function togglePresetMenu() {
        var menu = document.getElementById('gsPresetDropdown');
        if (!menu) return;
        state.presetMenuOpen = !state.presetMenuOpen;
        if (state.presetMenuOpen) {
            menu.innerHTML = PRESET_DEFINITIONS.map(function (p) {
                return '<button type="button" class="gs-preset-item" onclick="GraphStudio.addFromPreset(\'' + esc(p.presetId) + '\')">'
                    + '<span class="gs-preset-cat">' + esc(p.category) + '</span>'
                    + '<span>' + esc(p.menuLabel) + '</span>'
                    + '</button>';
            }).join('');
            menu.classList.add('open');
        } else {
            menu.classList.remove('open');
        }
    }

    function closePresetMenu() {
        state.presetMenuOpen = false;
        var menu = document.getElementById('gsPresetDropdown');
        if (menu) menu.classList.remove('open');
    }

    function exportConfigJson() {
        var json = encodeExportPayload();
        try {
            var blob = new Blob([json], { type: 'application/json' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = 'fable_graphs_' + new Date().toISOString().slice(0, 10) + '.json';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        } catch (e) {
            if (typeof global.prompt === 'function') {
                global.prompt('Skopiuj konfigurację JSON:', json);
            }
        }
    }

    function triggerImportConfig() {
        var input = document.getElementById('gsImportFileInput');
        if (input) input.click();
    }

    function handleImportFile(inputEl) {
        var file = inputEl && inputEl.files && inputEl.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function (ev) {
            try {
                var parsed = parseImportPayload(ev.target.result);
                state.columns = parsed.columns;
                state.widgets = parsed.widgets;
                state.categoryFilter = 'Wszystkie';
                saveState();
                renderGrid();
            } catch (err) {
                if (typeof global.alert === 'function') {
                    global.alert('Niepoprawny plik konfiguracji grafów: ' + (err && err.message ? err.message : String(err)));
                }
            } finally {
                inputEl.value = '';
            }
        };
        reader.readAsText(file);
    }

    /* -------------------------- odświeżanie i inicjalizacja --------------- */

    var _refreshTimer = null;
    var _needsRender = false;
    var _listenersAttached = false;

    function isContainerVisible() {
        if (typeof document === 'undefined') return true;
        var grid = document.getElementById('graphStudioGrid');
        if (!grid) return false;
        var tab = grid.closest ? grid.closest('.main-tab-section') : null;
        if (tab && !tab.classList.contains('active')) return false;
        return grid.offsetParent !== null;
    }

    function refreshAll() {
        if (typeof document === 'undefined') return;
        if (!isContainerVisible()) {
            _needsRender = true;
            return;
        }
        if (_refreshTimer) clearTimeout(_refreshTimer);
        _refreshTimer = setTimeout(function () {
            _needsRender = false;
            renderGrid();
            if (state.draft) renderPreview();
        }, 40);
    }

    function onTabActivated() {
        if (typeof document === 'undefined') return;
        if (!isContainerVisible()) return;
        var grid = document.getElementById('graphStudioGrid');
        if (_needsRender || (grid && grid.children.length === 0)) {
            _needsRender = false;
            if (typeof requestAnimationFrame === 'function') {
                requestAnimationFrame(function () {
                    renderGrid();
                    if (state.draft) renderPreview();
                });
            } else {
                renderGrid();
                if (state.draft) renderPreview();
            }
        }
    }

    function refreshSource(sourceName) {
        // Jeśli żaden aktywny wykres nie korzysta z tego źródła, pomiń niepotrzebny re-render
        var needs = state.widgets.some(function (w) {
            if (sourceName === 'alloc' && w.kind === 'allocation') return true;
            if (sourceName === 'pl' && w.kind === 'allocation' && w.allocMode === 'stocks_pl') return true;
            if (w.kind !== 'timeseries') return false;
            return (w.series || []).some(function (s) {
                var m = SERIES_BY_ID[s.sourceId];
                if (!m) return false;
                if (sourceName === 'snapshots' && (m.source === 'snapshots' || m.source === 'daily')) return true;
                return m.source === sourceName;
            });
        });
        if (!needs) return;
        refreshAll();
    }

    function init() {
        loadSavedState();
        if (isContainerVisible()) {
            _needsRender = false;
            renderGrid();
        } else {
            _needsRender = true;
        }
        if (typeof document !== 'undefined' && !_listenersAttached) {
            _listenersAttached = true;
            document.addEventListener('click', function (e) {
                if (state.presetMenuOpen) {
                    var wrap = document.getElementById('gsPresetWrap');
                    if (wrap && !wrap.contains(e.target)) closePresetMenu();
                }
            });
            document.addEventListener('keydown', function (e) {
                if (e.key === 'Escape' && state.draft) {
                    closeCustomizer();
                }
            });
        }
    }

    var api = {
        init: init,
        refreshAll: refreshAll,
        refreshSource: refreshSource,
        onTabActivated: onTabActivated,
        setColumns: setColumns,
        setCategoryFilter: setCategoryFilter,
        toggleSpan: toggleSpan,
        moveWidget: moveWidget,
        duplicateWidget: duplicateWidget,
        deleteWidget: deleteWidget,
        quickSetAllocMode: quickSetAllocMode,
        quickSetTimeView: quickSetTimeView,
        addFromPreset: addFromPreset,
        togglePresetMenu: togglePresetMenu,
        resetToDefaults: resetToDefaults,
        openCustomizer: openCustomizer,
        closeCustomizer: closeCustomizer,
        saveCustomizer: saveCustomizer,
        setModalTab: setModalTab,
        updateDraftField: updateDraftField,
        switchDraftKind: switchDraftKind,
        updateAllocColor: updateAllocColor,
        addDraftSeries: addDraftSeries,
        removeDraftSeries: removeDraftSeries,
        moveDraftSeries: moveDraftSeries,
        changeSeriesSource: changeSeriesSource,
        updateSeriesField: updateSeriesField,
        exportConfigJson: exportConfigJson,
        triggerImportConfig: triggerImportConfig,
        handleImportFile: handleImportFile,
        // Czyste helpery także do testów
        SERIES_CATALOG: SERIES_CATALOG,
        PRESET_DEFINITIONS: PRESET_DEFINITIONS,
        normalizeWidgetConfig: normalizeWidgetConfig,
        buildDefaultWidgets: buildDefaultWidgets,
        applyValueTransform: applyValueTransform,
        filterPointsByHorizon: filterPointsByHorizon,
        bucketizePoints: bucketizePoints,
        resolveAxisMode: resolveAxisMode,
        encodeExportPayload: encodeExportPayload,
        parseImportPayload: parseImportPayload,
        formatPointTooltipValue: formatPointTooltipValue,
        formatValueWithUnit: formatValueWithUnit
    };

    if (typeof global !== 'undefined') {
        global.GraphStudio = api;
    }

    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('DOMContentLoaded', function () {
            if (!state.widgets.length) init();
        });
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
