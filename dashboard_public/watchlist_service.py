import os
import re
import json
from typing import Dict, Any, List, Optional

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
FABLE_ROOT = os.path.dirname(SCRIPT_DIR)
WATCHLIST_PATH = os.path.join(FABLE_ROOT, "30_Finance", "Invest", "WATCHLIST.md")
EXEC_PATH = os.path.join(FABLE_ROOT, "30_Finance", "Invest", "EXEC_CHECKLIST.md")

COMPANY_NAMES = {
    "DECK": "Deckers Outdoor",
    "GSK": "GlaxoSmithKline",
    "CI": "The Cigna Group",
    "TPR": "Tapestry Inc.",
    "LII": "Lennox International",
    "BBY": "Best Buy Co.",
    "CF": "CF Industries",
    "BAH": "Booz Allen Hamilton",
    "BMY": "Bristol Myers Squibb",
    "LMT": "Lockheed Martin",
    "GD": "General Dynamics",
    "ZTS": "Zoetis",
    "CBOE": "Cboe Global Markets",
    "GILD": "Gilead Sciences",
    "LOW": "Lowe's Companies",
    "TGT": "Target Corp.",
    "EOG": "EOG Resources",
    "AXP": "American Express",
    "GM": "General Motors",
    "GOOGL": "Alphabet",
    "NVDA": "NVIDIA",
    "PWR": "Quanta Services",
    "PANW": "Palo Alto Networks",
    "LLY": "Eli Lilly",
    "CME": "CME Group",
    "ANET": "Arista Networks",
    "SNPS": "Synopsys",
    "SPGI": "S&P Global",
    "MBGL": "Mercedes-Benz Group",
}

def get_live_price_cache() -> Dict[str, float]:
    cache_path = os.path.join(SCRIPT_DIR, "prices_live.json")
    if os.path.exists(cache_path):
        try:
            with open(cache_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                return data.get("prices", {})
        except Exception:
            pass
    return {}

def parse_number(text: str) -> Optional[float]:
    if not text:
        return None
    cleaned = text.replace(",", ".").strip()
    match = re.search(r"([0-9]+\.?[0-9]*)", cleaned)
    if match:
        try:
            return float(match.group(1))
        except ValueError:
            return None
    return None

def get_watchlist_triggers() -> Dict[str, Any]:
    live_prices = get_live_price_cache()
    exec_items = {}

    if os.path.exists(EXEC_PATH):
        try:
            with open(EXEC_PATH, "r", encoding="utf-8") as f:
                exec_text = f.read()
            # Parse table: | Ticker | Live | Ceiling | Max shares @ $910 | Cost | Status |
            for line in exec_text.splitlines():
                line = line.strip()
                if line.startswith("|") and not line.startswith("|---") and not line.startswith("| Ticker"):
                    cols = [c.strip() for c in line.split("|")[1:-1]]
                    if len(cols) >= 6:
                        tk = cols[0].replace("*", "").strip().upper()
                        live_val = parse_number(cols[1])
                        ceil_val = parse_number(cols[2])
                        shares_val = parse_number(cols[3])
                        cost_val = parse_number(cols[4])
                        status_str = cols[5].replace("*", "").strip()
                        exec_items[tk] = {
                            "live": live_val,
                            "ceiling": ceil_val,
                            "max_shares": int(shares_val) if shares_val else None,
                            "cost": cost_val,
                            "status": status_str,
                        }
        except Exception as e:
            print(f"[-] Error reading EXEC_CHECKLIST: {e}")

    items = []
    section_found = None
    if os.path.exists(WATCHLIST_PATH):
        try:
            with open(WATCHLIST_PATH, "r", encoding="utf-8") as f:
                wl_text = f.read()

            # Current section (2026-09-26): "## CZYSTA DRABINKA KANDYDATÓW".
            # Legacy fallback: "## PEŁNA DRABINKA" (pre-2026-09-26 schema).
            match = re.search(r"## CZYSTA DRABINKA[^\n]*\n\n(.*?)(?=\n## |\n---|\Z)", wl_text, re.DOTALL)
            if match:
                section_found = "CZYSTA DRABINKA"
            else:
                match = re.search(r"## PEŁNA DRABINKA[^\n]*\n\n(.*?)(?=\n## |\n---|\Z)", wl_text, re.DOTALL)
                if match:
                    section_found = "PEŁNA DRABINKA"
            if match:
                lines = [l.strip() for l in match.group(1).strip().splitlines() if l.strip().startswith("|")]
                if len(lines) > 2:
                    header_cols = [c.strip().lower() for c in lines[1].split("|")[1:-1]]
                    legacy = any("drabinki" in c or "in-zone" in c or "in_zone" in c for c in header_cols)
                    for row in lines[2:]:
                        cols = [c.strip() for c in row.split("|")[1:-1]]
                        if legacy:
                            if len(cols) < 6:
                                continue
                            raw_ticker = cols[1].replace("*", "").strip()
                            if raw_ticker in ["Pozycje", "-", ""]:
                                continue
                            live_col = cols[2].replace("*", "").strip()
                            trig_col = cols[3].replace("*", "").strip()
                            in_zone_col = cols[5].replace("*", "").strip()
                            priority = cols[6].replace("*", "").strip() if len(cols) > 6 else ""
                            notes = cols[7].replace("*", "").strip() if len(cols) > 7 else ""
                        else:
                            # | # | Ticker | Live | Trigger GTC | FCF Yield | Status / Tor | Priorytet & Akcja |
                            if len(cols) < 6:
                                continue
                            raw_ticker = cols[1].replace("*", "").strip()
                            if raw_ticker in ["Pozycje", "-", ""]:
                                continue
                            live_col = cols[2].replace("*", "").strip()
                            trig_col = cols[3].replace("*", "").strip()
                            in_zone_col = cols[5].replace("*", "").strip()
                            priority = cols[6].replace("*", "").strip() if len(cols) > 6 else ""
                            notes = priority
                            
                            # Clean ticker symbol (e.g. "CI top-up" -> "CI")
                            ticker = raw_ticker.split()[0].upper()
                            label = raw_ticker

                            # Check live price priority: live_prices cache > exec_items > table
                            live_val = live_prices.get(ticker)
                            if not live_val and ticker in exec_items and exec_items[ticker].get("live"):
                                live_val = exec_items[ticker]["live"]
                            if not live_val:
                                live_val = parse_number(live_col)

                            # Trigger price: exec_items ceiling > table trigger
                            trig_val = None
                            table_trig = parse_number(trig_col)
                            exec_ceil = exec_items[ticker].get("ceiling") if ticker in exec_items else None
                            
                            if exec_ceil and (live_val is None or exec_ceil > 0.3 * live_val):
                                trig_val = exec_ceil
                            elif table_trig:
                                trig_val = table_trig
                            elif exec_ceil:
                                trig_val = exec_ceil

                            gap_pct = None
                            if live_val is not None and trig_val is not None and trig_val > 0:
                                gap_pct = round(((live_val - trig_val) / trig_val) * 100, 2)

                            # Determine in_zone
                            is_in_zone = False
                            if gap_pct is not None:
                                is_in_zone = gap_pct <= 0.0
                            elif "TAK" in in_zone_col.upper() or "POD" in in_zone_col.upper():
                                is_in_zone = True

                            # Status label
                            zone_text = (in_zone_col + " " + notes).upper()
                            if ticker in exec_items and "BUY OK" in exec_items[ticker]["status"]:
                                status = "BUY OK"
                            elif "TAK" in in_zone_col.upper() or (gap_pct is not None and gap_pct <= 0):
                                status = "IN-ZONE"
                            elif "WATCH" in zone_text:
                                status = "WATCH READY"
                            elif "HOLD" in zone_text:
                                status = "HOLD"
                            elif "OVER" in in_zone_col.upper() or (gap_pct is not None and gap_pct > 0):
                                status = "OVER"
                            else:
                                status = "WAIT"

                            exec_info = exec_items.get(ticker, {})

                            items.append({
                                "ticker": ticker,
                                "label": label,
                                "name": COMPANY_NAMES.get(ticker, label),
                                "live_price": live_val,
                                "trigger_price": trig_val,
                                "gap_pct": gap_pct,
                                "in_zone": is_in_zone,
                                "status": status,
                                "priority": priority,
                                "notes": notes,
                                "max_shares": exec_info.get("max_shares"),
                                "max_cost": exec_info.get("cost"),
                                "raw_trigger": trig_col,
                            })
        except Exception as e:
            print(f"[-] Error reading WATCHLIST: {e}")

    # Sort: items with numeric gap_pct first (ascending gap: lowest / most in-zone first), then others
    items.sort(key=lambda x: (
        0 if x["in_zone"] else 1,
        x["gap_pct"] if x["gap_pct"] is not None else 999
    ))

    in_zone_count = sum(1 for i in items if i["in_zone"])

    return {
        "success": True,
        "section_found": section_found,
        "deployable_usd": 910.0,
        "max_positions": 1,
        "in_zone_count": in_zone_count,
        "total_count": len(items),
        "items": items,
    }

def get_portfolio_fills() -> List[Dict[str, Any]]:
    """Returns milestone trade fills and upcoming targets for chart annotations."""
    return [
        {
            "id": "fill_axp",
            "date": "2026-07-30",
            "timestamp": 1785456000000,  # 2026-07-30
            "ticker": "AXP",
            "name": "American Express",
            "shares": 0.9479,
            "price_usd": 335.41,
            "cost_usd": 317.93,
            "cost_pln": 1273.0,
            "subaccount": "XTB USD",
            "sleeve": "Non-Tech",
            "type": "fill",
            "label": "AXP Fill: 0.95 sh @ $335.41",
            "tooltip": "Zakup 30.07: 0.9479 sh @ $335.41 ($318 / 1 273 PLN). Financials (Non-Tech). FCF yield 6.8%."
        },
        {
            "id": "fill_ci",
            "date": "2026-08-03",
            "timestamp": 1785801600000,  # 2026-08-03
            "ticker": "CI",
            "name": "The Cigna Group",
            "shares": 1.9115,
            "price_usd": 282.49,
            "cost_usd": 539.98,
            "cost_pln": 2100.0,
            "subaccount": "XTB USD",
            "sleeve": "Non-Tech",
            "type": "fill",
            "label": "CI Fill: 1.91 sh @ $282.49",
            "tooltip": "Zakup 03.08: 1.9115 sh @ $282.49 ($540 / ~2 100 PLN). Healthcare (Non-Tech). FCF yield > 11%."
        },
        {
            "id": "fill_gm",
            "date": "2026-08-14",
            "timestamp": 1786752000000,  # 2026-08-14
            "ticker": "GM",
            "name": "General Motors",
            "shares": 5.0687,
            "price_usd": 85.00,
            "cost_usd": 430.84,
            "cost_pln": 1680.0,
            "subaccount": "XTB USD",
            "sleeve": "Non-Tech",
            "type": "fill",
            "label": "GM Fill: 5.07 sh @ $85.00",
            "tooltip": "Zakup 14.08: 5.0687 sh @ $85.00 ($431 / ~1 680 PLN). Cons. Disc. (Non-Tech). FCF yield > 18%."
        },
        {
            "id": "target_gsk",
            "date": "2026-09-12",
            "timestamp": 1789228800000,  # 2026-09-12
            "ticker": "GSK",
            "name": "GlaxoSmithKline",
            "shares": 18.0,
            "price_usd": 50.00,
            "cost_usd": 866.0,
            "cost_pln": 3220.0,
            "subaccount": "XTB USD",
            "sleeve": "Non-Tech",
            "type": "target",
            "label": "GSK Cel: 18 sh ≤ $50.00",
            "tooltip": "Cel GTC / EXEC 11.09: Limit ≤$50.00 (live $48.12, IN-ZONE!). Max 18 sh @ $866 (~3 220 PLN). Non-Tech value."
        }
    ]
