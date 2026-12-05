# Finance Dashboard (public demo)

A personal finance & portfolio dashboard: net-worth tracking, budget
projections, holdings valuation, P&L engine, price charts and a projection
simulator. Built with vanilla JS + ApexCharts frontend and a Python
(`http.server`) backend.

> **All data in this repo is synthetic demo data.** No real balances,
> accounts, names or documents. API keys go in `.env` (see `.env.example`),
> which is git-ignored.

## Run

```bash
pip install -r requirements.txt
python server.py        # serves http://localhost:8787
```

## Layout

- `index.html`, `js/`, `*.css` - frontend (vanilla JS, ApexCharts)
- `server.py`, `data_store.py`, `price_sources.py`, ... - backend & data layer
- `app_state.json`, `holdings.json`, ... - demo data files (replace with your own)

## Features

- Net worth history with multi-account breakdown (PLN / USD / EUR / IKE)
- Holdings valuation with live prices (Yahoo / Finnhub / TwelveData / AlphaVantage)
- Budget engine with monthly income/expenses and 2030 projection
- P&L ledger and tax (Belka 19%) calculations
- Portfolio simulation / projection charts
