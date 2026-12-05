"""Portfolio P/L engine: unrealized, realized, dividends, cash flows, XIRR, TWR.

All output amounts are PLN. Native-currency statement rows are converted with
historical USD/PLN and EUR/PLN (Yahoo/NBP-proxy series), falling back to spot.
Shares use Decimal internally; JSON payloads are floats.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Iterable, Mapping, Sequence

from holding_valuation import (
    apply_cost_basis_pln,
    canonicalize_ticker,
    lookup_price,
    open_pl_summary,
    realized_residual,
    value_holding_pln,
)

EXTERNAL_FLOW_TYPES = frozenset({"deposit", "withdrawal"})
DIVIDEND_TYPES = frozenset({"dividend", "withholding_tax"})


def _f(value: Any, ndigits: int = 2) -> float:
    try:
        return round(float(value or 0), ndigits)
    except (TypeError, ValueError):
        return 0.0


def _date(value: Any) -> date | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = str(value).strip()
    if len(text) >= 10:
        try:
            return date.fromisoformat(text[:10])
        except ValueError:
            return None
    return None


def _parse_dt(value: Any) -> datetime | None:
    d = _date(value)
    if d is None:
        return None
    return datetime(d.year, d.month, d.day, 12, 0, 0)


class FxTable:
    """Forward-filled daily USD/PLN and EUR/PLN lookup."""

    def __init__(
        self,
        series: Mapping[str, Sequence[Any]] | None = None,
        *,
        spot_usd: float = 3.75,
        spot_eur: float = 4.30,
    ) -> None:
        self.spot_usd = float(spot_usd or 3.75)
        self.spot_eur = float(spot_eur or 4.30)
        self._usd: dict[str, float] = {}
        self._eur: dict[str, float] = {}
        if not series:
            return
        dates = list(series.get("dates") or [])
        usd = list(series.get("usdpln") or [])
        eur = list(series.get("eurpln") or [])
        last_usd, last_eur = None, None
        for i, day in enumerate(dates):
            if i < len(usd) and usd[i]:
                last_usd = float(usd[i])
            if i < len(eur) and eur[i]:
                last_eur = float(eur[i])
            if last_usd:
                self._usd[str(day)[:10]] = last_usd
            if last_eur:
                self._eur[str(day)[:10]] = last_eur
        self._usd_keys = sorted(self._usd)
        self._eur_keys = sorted(self._eur)

    def _lookup(self, table: dict[str, float], keys: list[str], day: str, fallback: float) -> float:
        if day in table:
            return table[day]
        if not keys:
            return fallback
        lo, hi, ans = 0, len(keys) - 1, 0
        while lo <= hi:
            mid = (lo + hi) // 2
            if keys[mid] <= day:
                ans = mid
                lo = mid + 1
            else:
                hi = mid - 1
        if keys[ans] <= day:
            return table[keys[ans]]
        return table[keys[0]]

    def usd(self, day: str | None) -> float:
        if not day:
            return self.spot_usd
        return self._lookup(self._usd, getattr(self, "_usd_keys", []), day[:10], self.spot_usd)

    def eur(self, day: str | None) -> float:
        if not day:
            return self.spot_eur
        return self._lookup(self._eur, getattr(self, "_eur_keys", []), day[:10], self.spot_eur)

    def to_pln(self, amount: float, currency: str, day: str | None) -> float:
        ccy = str(currency or "PLN").upper()
        if ccy in {"PLN", "IKE"}:
            return float(amount or 0)
        if ccy == "USD":
            return float(amount or 0) * self.usd(day)
        if ccy == "EUR":
            return float(amount or 0) * self.eur(day)
        return float(amount or 0)


def xirr(cash_flows: Sequence[Mapping[str, Any]], guess: float = 0.1) -> float | None:
    """Newton-Raphson XIRR. Flows: ``{date, amount}`` with deposits negative."""
    parsed: list[tuple[datetime, float]] = []
    for flow in cash_flows:
        dt = flow.get("date") if isinstance(flow, Mapping) else None
        amount = flow.get("amount") if isinstance(flow, Mapping) else None
        if isinstance(flow, (tuple, list)) and len(flow) >= 2:
            dt, amount = flow[0], flow[1]
        when = _parse_dt(dt)
        try:
            amt = float(amount)
        except (TypeError, ValueError):
            continue
        if when is None or not (amt == amt):  # NaN check
            continue
        parsed.append((when, amt))
    if len(parsed) < 2:
        return None
    parsed.sort(key=lambda item: item[0])
    t0 = parsed[0][0]
    times = [(item[0] - t0).total_seconds() / (365.25 * 24 * 3600) for item in parsed]
    amounts = [item[1] for item in parsed]
    if all(a >= 0 for a in amounts) or all(a <= 0 for a in amounts):
        return None

    def npv(rate: float) -> float:
        total = 0.0
        for amt, t in zip(amounts, times):
            denom = (1.0 + rate) ** t
            if denom == 0:
                return float("inf")
            total += amt / denom
        return total

    def dnpv(rate: float) -> float:
        total = 0.0
        for amt, t in zip(amounts, times):
            denom = (1.0 + rate) ** (t + 1.0)
            if denom == 0:
                return float("inf")
            total += -t * amt / denom
        return total

    for start in (guess, 0.0, 0.2, -0.5, 0.5, 1.0, -0.2):
        rate = start
        ok = True
        for _ in range(80):
            if rate <= -0.999999:
                rate = -0.999999
            f_val = npv(rate)
            df_val = dnpv(rate)
            if abs(df_val) < 1e-14:
                ok = False
                break
            nxt = rate - f_val / df_val
            if abs(nxt - rate) < 1e-10:
                if abs(npv(nxt)) < 1e-6:
                    return nxt
                break
            rate = nxt
        else:
            if abs(npv(rate)) < 1e-5:
                return rate
        if not ok:
            continue

    lo, hi = -0.9999, 10.0
    f_lo, f_hi = npv(lo), npv(hi)
    if not (f_lo == f_lo and f_hi == f_hi) or f_lo * f_hi > 0:
        return None
    for _ in range(200):
        mid = (lo + hi) / 2.0
        f_mid = npv(mid)
        if abs(f_mid) < 1e-8:
            return mid
        if f_lo * f_mid < 0:
            hi = mid
        else:
            lo = mid
            f_lo = f_mid
    return (lo + hi) / 2.0


def twr(
    snapshots: Sequence[Mapping[str, Any]],
    cash_flows: Sequence[Mapping[str, Any]] | None = None,
    *,
    value_keys: tuple[str, ...] = ("xtb", "tr"),
) -> dict[str, Any]:
    """Linked time-weighted return from dated snapshots and external cash flows."""
    rows = []
    for snap in snapshots or []:
        day = str(snap.get("date") or "")[:10]
        if not day:
            continue
        value = sum(float(snap.get(k) or 0) for k in value_keys)
        if value <= 0:
            continue
        rows.append({"date": day, "value": value})
    rows.sort(key=lambda r: r["date"])
    if len(rows) < 2:
        return {"twr": None, "twr_annual": None, "points": [], "window_days": 0}

    ledger = []
    for flow in cash_flows or []:
        if str(flow.get("type") or "") not in EXTERNAL_FLOW_TYPES:
            continue
        day = str(flow.get("date") or "")[:10]
        if day:
            ledger.append({"date": day, "pln": float(flow.get("amount_pln") or flow.get("amount") or 0)})

    factor = 1.0
    points = [{"date": rows[0]["date"], "index": 100.0}]
    for i in range(1, len(rows)):
        prev, cur = rows[i - 1], rows[i]
        flow_sum = sum(
            f["pln"] for f in ledger
            if prev["date"] < f["date"] <= cur["date"]
        )
        v0 = prev["value"]
        if v0 <= 0:
            points.append({"date": cur["date"], "index": factor * 100.0})
            continue
        r = (cur["value"] - flow_sum) / v0
        if r > 0 and r == r:
            factor *= r
        points.append({"date": cur["date"], "index": factor * 100.0})

    start = date.fromisoformat(rows[0]["date"])
    end = date.fromisoformat(rows[-1]["date"])
    days = max((end - start).days, 1)
    twr_cum = factor - 1.0
    twr_ann = (factor ** (365.25 / days) - 1.0) if days >= 30 else None
    return {
        "twr": twr_cum,
        "twr_annual": twr_ann,
        "points": points,
        "window_days": days,
        "start": rows[0]["date"],
        "end": rows[-1]["date"],
    }


class PLEngine:
    """Combine holdings, XTB ledger, TR ledger, FX, and snapshots into one P/L view."""

    def __init__(
        self,
        *,
        holdings: Sequence[Mapping[str, Any]],
        prices: Mapping[str, Any] | None = None,
        xtb_closed: Sequence[Mapping[str, Any]] | None = None,
        tr_closed: Sequence[Mapping[str, Any]] | None = None,
        xtb_cash: Sequence[Mapping[str, Any]] | None = None,
        tr_cash: Sequence[Mapping[str, Any]] | None = None,
        fx: FxTable | None = None,
        snapshots: Sequence[Mapping[str, Any]] | None = None,
        cash_balances_pln: float = 0.0,
        usdpln: float = 3.75,
        eurpln: float = 4.30,
        usdpln_net: float | None = None,
        eurpln_net: float | None = None,
        as_of: str | None = None,
        cost_basis_lots: Mapping[str, Any] | None = None,
        mm_flows: Mapping[str, Any] | None = None,
        xtb_value_pln: float | None = None,
        xtb_free_cash_pln: float | None = None,
    ) -> None:
        self.holdings = apply_cost_basis_pln(
            [h for h in holdings or [] if isinstance(h, Mapping) and h.get("ticker")], cost_basis_lots
        )
        # mm_flows: {"deposits_pln", "withdrawals_pln"} z Money Manager (tylko XTB)
        self.mm_flows = dict(mm_flows or {})
        self.xtb_value_pln = xtb_value_pln
        self.xtb_free_cash_pln = xtb_free_cash_pln
        self.prices = dict(prices or {})
        self.xtb_closed = list(xtb_closed or [])
        self.tr_closed = list(tr_closed or [])
        self.xtb_cash = list(xtb_cash or [])
        self.tr_cash = list(tr_cash or [])
        self.fx = fx or FxTable(spot_usd=usdpln, spot_eur=eurpln)
        self.snapshots = list(snapshots or [])
        self.cash_balances_pln = float(cash_balances_pln or 0)
        self.usdpln = float(usdpln)
        self.eurpln = float(eurpln)
        self.usdpln_net = float(usdpln_net if usdpln_net is not None else usdpln)
        self.eurpln_net = float(eurpln_net if eurpln_net is not None else eurpln)
        self.as_of = as_of or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    def _pln(self, amount: float, currency: str, day: str | None) -> float:
        return self.fx.to_pln(amount, currency, day)

    def compute_unrealized(self) -> dict[str, Any]:
        by_ticker: dict[str, float] = defaultdict(float)
        by_sub: dict[str, float] = defaultdict(float)
        rows = []
        total = 0.0
        cost = 0.0
        mv = 0.0
        vals: list[Mapping[str, Any]] = []
        subs: list[str] = []
        xtb_vals: list[Mapping[str, Any]] = []
        xtb_subs: list[str] = []
        xtb_mv = 0.0
        for holding in self.holdings:
            live_px = holding.get("current_price")
            if (live_px is None or float(live_px or 0) <= 0) and self.prices:
                live_px = lookup_price(self.prices, holding.get("ticker"))
            val = value_holding_pln(
                holding,
                live_price=live_px,
                usdpln=self.usdpln,
                eurpln=self.eurpln,
                usdpln_net=self.usdpln_net,
                eurpln_net=self.eurpln_net,
            )
            ticker = canonicalize_ticker(holding.get("ticker") or "") or str(holding.get("ticker") or "")
            sub = str(holding.get("subaccount") or "").upper() or "USD"
            profit = _f(val.get("profit_pln"))
            vals.append(val)
            subs.append(sub)
            if sub != "TRADE REPUBLIC":
                xtb_mv += _f(val.get("pln_value"))
                xtb_vals.append(val)
                xtb_subs.append(sub)
            by_ticker[ticker] += profit
            by_sub[sub] += profit
            total += profit
            cost += _f(val.get("cost_basis_pln"))
            mv += _f(val.get("pln_value"))
            rows.append({
                "ticker": ticker,
                "subaccount": sub,
                "shares": _f(val.get("shares"), 8),
                "avg_price": _f(holding.get("avg_price"), 4),
                "current_price": _f(val.get("price"), 4),
                "currency": val.get("cost_currency") or holding.get("currency") or "USD",
                "tech": bool(holding.get("tech")),
                "market_value_pln": _f(val.get("pln_value")),
                "cost_basis_pln": _f(val.get("cost_basis_pln")),
                "unrealized_pln": profit,
                "unrealized_pct": _f(val.get("profit_pct")),
                "cost_source": val.get("cost_source"),
                "sell_fee_pln": _f(val.get("sell_fee_pln")),
            })
        summ = open_pl_summary(vals, subs)
        xsum = open_pl_summary(xtb_vals, xtb_subs)
        return {
            "total": _f(total),
            "fee_pln": _f(summ["fee"]),
            "belka_pln": _f(summ["belka"]),
            "net": _f(summ["net"]),
            "xtb": {**{k: _f(v) for k, v in xsum.items()}, "market_value_pln": _f(xtb_mv)},
            "cost_basis_pln": _f(cost),
            "market_value_pln": _f(mv),
            "by_ticker": {k: _f(v) for k, v in sorted(by_ticker.items())},
            "by_subaccount": {k: _f(v) for k, v in sorted(by_sub.items())},
            "positions": rows,
        }

    def compute_realized(self) -> dict[str, Any]:
        by_ticker: dict[str, float] = defaultdict(float)
        by_sub: dict[str, float] = defaultdict(float)
        trades = []
        total = 0.0
        for src in (self.xtb_closed, self.tr_closed):
            for row in src:
                day = str(row.get("date") or (row.get("close_time") or "")[:10])
                native = _f(row.get("net_profit") if row.get("net_profit") is not None else row.get("profit"))
                pln = self._pln(native, str(row.get("currency") or "PLN"), day)
                ticker = canonicalize_ticker(row.get("ticker") or row.get("symbol") or "")
                sub = str(row.get("subaccount") or "").upper()
                by_ticker[ticker or "UNKNOWN"] += pln
                by_sub[sub or "UNKNOWN"] += pln
                total += pln
                trades.append({
                    **{k: row[k] for k in row if k not in {"net_profit"}},
                    "ticker": ticker or row.get("symbol") or "UNKNOWN",
                    "subaccount": sub,
                    "date": day,
                    "net_profit": native,
                    "net_profit_pln": _f(pln),
                })
        return {
            "total": _f(total),
            "by_ticker": {k: _f(v) for k, v in sorted(by_ticker.items(), key=lambda kv: -abs(kv[1]))},
            "by_subaccount": {k: _f(v) for k, v in sorted(by_sub.items())},
            "trades": sorted(trades, key=lambda r: r.get("date") or "", reverse=True),
        }

    def compute_realized_residual(self, unreal: dict[str, Any] | None = None) -> dict[str, Any] | None:
        """Zrealizowane XTB jako reszta (wartosc XTB + wyplaty MM - wplaty MM - niezrealizowane XTB brutto)."""
        if "deposits_pln" not in self.mm_flows:
            return None
        unreal = unreal or self.compute_unrealized()
        if self.xtb_value_pln is not None:
            xtb_value, value_src = float(self.xtb_value_pln), "given"
        elif self.xtb_free_cash_pln is not None:
            xtb_value = float(unreal["xtb"]["market_value_pln"]) + float(self.xtb_free_cash_pln)
            value_src = "positions+free_cash"
        else:
            return None
        gross = float(unreal["xtb"]["gross"])
        dep = float(self.mm_flows.get("deposits_pln") or 0)
        wd = float(self.mm_flows.get("withdrawals_pln") or 0)
        res = realized_residual(xtb_value, dep, wd, gross)
        return {
            "realized": _f(res),
            "unrealized_gross": _f(gross),
            "unrealized_net": unreal["xtb"]["net"],
            "total": _f(res + gross),
            "xtb_value_pln": _f(xtb_value),
            "xtb_value_source": value_src,
            "mm_deposits_pln": _f(dep),
            "mm_withdrawals_pln": _f(wd),
            "mm_file": self.mm_flows.get("filename"),
        }

    def compute_dividends(self) -> dict[str, Any]:
        by_ticker: dict[str, float] = defaultdict(float)
        by_sub: dict[str, float] = defaultdict(float)
        events = []
        total = 0.0
        for src in (self.xtb_cash, self.tr_cash):
            for row in src:
                kind = str(row.get("type") or "").lower()
                if kind not in DIVIDEND_TYPES:
                    continue
                day = str(row.get("date") or "")[:10]
                pln = self._pln(_f(row.get("amount")), str(row.get("currency") or "PLN"), day)
                ticker = canonicalize_ticker(row.get("ticker") or "") or "UNKNOWN"
                sub = str(row.get("subaccount") or "").upper()
                by_ticker[ticker] += pln
                by_sub[sub] += pln
                total += pln
                events.append({
                    "date": day,
                    "ticker": ticker,
                    "type": kind,
                    "amount": _f(row.get("amount")),
                    "amount_pln": _f(pln),
                    "subaccount": sub,
                    "currency": row.get("currency"),
                    "source": row.get("source"),
                })
        return {
            "total": _f(total),
            "by_ticker": {k: _f(v) for k, v in sorted(by_ticker.items(), key=lambda kv: -kv[1])},
            "by_subaccount": {k: _f(v) for k, v in sorted(by_sub.items())},
            "events": sorted(events, key=lambda r: r.get("date") or "", reverse=True),
        }

    def compute_cash_flows(self) -> dict[str, Any]:
        by_sub: dict[str, dict[str, float]] = defaultdict(
            lambda: {"deposits": 0.0, "withdrawals": 0.0, "transfers": 0.0, "net_invested": 0.0, "other": 0.0}
        )
        timeline = []
        deposits = withdrawals = 0.0
        for src in (self.xtb_cash, self.tr_cash):
            for row in src:
                kind = str(row.get("type") or "").lower()
                if kind in {"trade", "skip"}:
                    continue
                day = str(row.get("date") or "")[:10]
                pln = self._pln(_f(row.get("amount")), str(row.get("currency") or "PLN"), day)
                sub = str(row.get("subaccount") or "").upper() or "UNKNOWN"
                bucket = by_sub[sub]
                if kind == "deposit":
                    deposits += max(pln, 0.0)
                    bucket["deposits"] += max(pln, 0.0)
                    bucket["net_invested"] += pln
                elif kind == "withdrawal":
                    withdrawals += abs(min(pln, 0.0)) if pln < 0 else abs(pln)
                    # XTB withdrawals are negative; TR outbound may also be negative
                    signed = pln if pln < 0 else -abs(pln)
                    bucket["withdrawals"] += abs(signed)
                    bucket["net_invested"] += signed
                    pln = signed
                elif kind == "transfer":
                    bucket["transfers"] += pln
                    bucket["net_invested"] += pln
                elif kind not in DIVIDEND_TYPES:
                    bucket["other"] += pln
                timeline.append({
                    "date": day,
                    "type": kind,
                    "ticker": canonicalize_ticker(row.get("ticker") or "") or None,
                    "amount": _f(row.get("amount")),
                    "amount_pln": _f(pln),
                    "currency": row.get("currency"),
                    "subaccount": sub,
                    "comment": row.get("comment") or "",
                    "source": row.get("source"),
                    "id": row.get("id"),
                })
        net = deposits - withdrawals
        return {
            "deposits": _f(deposits),
            "withdrawals": _f(withdrawals),
            "net_invested": _f(net),
            "by_subaccount": {
                k: {ik: _f(iv) for ik, iv in v.items()}
                for k, v in sorted(by_sub.items())
            },
            "timeline": sorted(timeline, key=lambda r: (r.get("date") or "", r.get("id") or "")),
        }

    def total_return(self) -> dict[str, Any]:
        unreal = self.compute_unrealized()
        realized = self.compute_realized()
        divs = self.compute_dividends()
        flows = self.compute_cash_flows()
        total = unreal["total"] + realized["total"] + divs["total"]
        invested = flows["net_invested"]
        cost = unreal["cost_basis_pln"]
        pct = (total / invested * 100.0) if invested else None
        xirr_val, twr_val = self._returns(unreal, flows)
        return {
            "pln": _f(total),
            "pct": _f(pct) if pct is not None else None,
            "xirr": xirr_val,
            "twr": twr_val,
            "unrealized": unreal["total"],
            "realized": realized["total"],
            "dividends": divs["total"],
            "cost_basis": cost,
            "invested": invested,
            "market_value_pln": unreal["market_value_pln"],
        }

    def _returns(self, unreal: dict[str, Any], flows: dict[str, Any]) -> tuple[float | None, float | None]:
        terminal = unreal["market_value_pln"] + self.cash_balances_pln
        xirr_flows = []
        for row in flows["timeline"]:
            if row["type"] not in EXTERNAL_FLOW_TYPES:
                continue
            xirr_flows.append({"date": row["date"], "amount": -float(row["amount_pln"])})
        if xirr_flows:
            last_day = max(r["date"] for r in xirr_flows)
            as_of_day = str(self.as_of)[:10] if self.as_of else last_day
            xirr_flows.append({"date": as_of_day, "amount": terminal})
        xirr_val = xirr(xirr_flows)
        twr_res = twr(self.snapshots, flows["timeline"])
        return (
            round(xirr_val, 6) if xirr_val is not None else None,
            round(twr_res["twr"], 6) if twr_res.get("twr") is not None else None,
        )

    def per_ticker(self) -> list[dict[str, Any]]:
        unreal = self.compute_unrealized()
        realized = self.compute_realized()
        divs = self.compute_dividends()
        tickers = sorted(
            set(unreal["by_ticker"]) | set(realized["by_ticker"]) | set(divs["by_ticker"])
        )
        pos_by_ticker: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for row in unreal["positions"]:
            pos_by_ticker[row["ticker"]].append(row)

        out = []
        for ticker in tickers:
            positions = pos_by_ticker.get(ticker, [])
            shares = sum(p["shares"] for p in positions)
            mv = sum(p["market_value_pln"] for p in positions)
            cost = sum(p["cost_basis_pln"] for p in positions)
            avg = None
            current = None
            if positions:
                current = positions[0]["current_price"]
                currencies = {p.get("currency") for p in positions}
                total_sh = sum(p["shares"] for p in positions)
                if total_sh and len(currencies) == 1:
                    avg = sum(p["avg_price"] * p["shares"] for p in positions) / total_sh
                elif total_sh:
                    usd_lots = [p for p in positions if p.get("currency") == "USD" and p["shares"] > 0]
                    usd_sh = sum(p["shares"] for p in usd_lots)
                    if usd_sh:
                        avg = sum(p["avg_price"] * p["shares"] for p in usd_lots) / usd_sh
                        current = usd_lots[0]["current_price"]
            u = unreal["by_ticker"].get(ticker, 0.0)
            r = realized["by_ticker"].get(ticker, 0.0)
            d = divs["by_ticker"].get(ticker, 0.0)
            out.append({
                "ticker": ticker,
                "shares": _f(shares, 8),
                "avg_price": _f(avg, 4) if avg is not None else None,
                "current_price": _f(current, 4) if current is not None else None,
                "market_value_pln": _f(mv),
                "cost_basis_pln": _f(cost),
                "unrealized_pln": _f(u),
                "realized_pln": _f(r),
                "dividends_pln": _f(d),
                "total_pln": _f(u + r + d),
                "subaccounts": sorted({p["subaccount"] for p in positions}) if positions else [],
            })
        out.sort(key=lambda r: -abs(r["total_pln"]))
        return out

    def payload(self) -> dict[str, Any]:
        unreal = self.compute_unrealized()
        realized = self.compute_realized()
        divs = self.compute_dividends()
        flows = self.compute_cash_flows()
        total = self.total_return()
        return {
            "as_of": self.as_of,
            "unrealized": {
                "total": unreal["total"],
                "by_ticker": unreal["by_ticker"],
                "by_subaccount": unreal["by_subaccount"],
                "positions": unreal["positions"],
                "cost_basis_pln": unreal["cost_basis_pln"],
                "market_value_pln": unreal["market_value_pln"],
                "fee_pln": unreal["fee_pln"],
                "belka_pln": unreal["belka_pln"],
                "net": unreal["net"],
                "xtb": unreal["xtb"],
            },
            "xtb_residual": self.compute_realized_residual(unreal),
            "realized": {
                "total": realized["total"],
                "by_ticker": realized["by_ticker"],
                "by_subaccount": realized["by_subaccount"],
            },
            "dividends": {
                "total": divs["total"],
                "by_ticker": divs["by_ticker"],
                "by_subaccount": divs["by_subaccount"],
            },
            "cash_flows": {
                "deposits": flows["deposits"],
                "withdrawals": flows["withdrawals"],
                "net_invested": flows["net_invested"],
                "by_subaccount": flows["by_subaccount"],
                "timeline": flows["timeline"],
            },
            "total_return": total,
            "per_ticker": self.per_ticker(),
        }
