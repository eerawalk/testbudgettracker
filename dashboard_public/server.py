import http.server
import re
import socketserver
import subprocess
import json
import gzip
import os
import sys
import glob
import webbrowser
import threading
import time
import urllib.request
import ssl
from urllib.parse import parse_qs, urlparse

# Load environment variables
try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

from data_store import load_app_state, load_holdings_with_source, save_app_state, save_holdings, load_holdings, load_health_logs, save_health_logs, atomic_write_json, PORTFOLIO_DATA_FILE, project_app_state, SNAPSHOT_PAYLOAD_MODES, prune_net_worth_backups, write_net_worth_backup
from price_sources import fetch_live_prices, fetch_fx_rates, fetch_market_bundle, fetch_fundamentals, read_xtb_live_state, warmup_live_market_data, _normalize_capture_fx
from benchmark_data import get_benchmark_history
from server_security import is_safe_static_request_path
from window_focus import focus_dashboard, maybe_focus_after_snapshot
from xtb_sync_service import build_xtb_sync_response
from holding_valuation import canonicalize_ticker, normalize_holding_record, value_holding_pln
from sync_portfolio import sync_portfolio_now


def prefer_xtb_header_equity(req_data):
    """Saldo na stronie xStation to naglowek Total value.

    Skrypt v1.4.15 dopisywal do niego cale IKE (konto PLN ma IKE juz w swoim
    totalu: total - My Trades = saldo IKE). 63630.08 + 2366.25 = 65996.33.
    Zostawiamy naglowek, ktory widac na stronie.
    """
    if not isinstance(req_data, dict):
        return req_data
    parts = req_data.get("equity_parts")
    if not isinstance(parts, dict):
        return req_data
    try:
        header = float(parts.get("header_total"))
        equity = float(req_data.get("equity_pln"))
        ike = float(parts.get("ike_total") or 0)
    except (TypeError, ValueError):
        return req_data
    if header <= 500 or equity <= 500:
        return req_data
    kind = str(req_data.get("equity_source_kind") or "")
    added_ike = kind.endswith("+ike") or (ike > 100 and abs((equity - header) - ike) < 1.5)
    if not (added_ike and equity > header + 100):
        return req_data
    req_data["equity_pln"] = round(header, 2)
    if kind.endswith("+ike"):
        req_data["equity_source_kind"] = kind[:-4] or "accounts"
    parts = dict(parts)
    parts["ike_already_included"] = True
    parts["equity_final"] = req_data["equity_pln"]
    parts["stripped_double_counted_ike"] = round(equity - header, 2)
    req_data["equity_parts"] = parts
    print(f"[+] XTB equity: odrzucono drugie IKE ({equity} -> {req_data['equity_pln']})")
    return req_data
import xtb_parser
import pl_service
from watchlist_service import get_watchlist_triggers, get_portfolio_fills
from state_draft_service import generate_state_draft

FINNHUB_API_KEY = os.getenv("FINNHUB_API_KEY", "")
ALPHA_VANTAGE_KEY = os.getenv("ALPHA_VANTAGE_KEY", "")
AV_CACHE_FILE = 'av_cache.json'
AV_CACHE_DURATION = 14400  # 4 hours in seconds (to respect 25 req/day limit)

PORT = 8000
Handler = http.server.SimpleHTTPRequestHandler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
BACKUP_DIR = os.getenv("DASHBOARD_BACKUP_DIR", os.path.join(SCRIPT_DIR, "net_worth_backup"))
CRON_LOG_FILE = os.path.join(SCRIPT_DIR, "daily_net_worth.log")
# |broker - model| above this on the latest close raises a red drift pill.
DRIFT_ALERT_THRESHOLD_PLN = 500.0
VAULT_SYNC_SCRIPT = os.path.join(os.path.dirname(SCRIPT_DIR), "_tools", "sync_vault_after_scrape.py")


def maybe_sync_vault_after_snapshot(req_data):
    """Odswieza pliki kontekstu finansowego w vaulcie po zapisie snapshotu."""
    if not isinstance(req_data, dict):
        return
    if not any(k in req_data for k in ("snapshots", "snapshot_upsert", "snapshot_replace_day")):
        return
    if not os.path.exists(VAULT_SYNC_SCRIPT):
        return

    def _run():
        try:
            subprocess.run(
                [sys.executable, "-X", "utf8", VAULT_SYNC_SCRIPT],
                cwd=os.path.dirname(SCRIPT_DIR),
                capture_output=True,
                text=True,
                timeout=60,
                check=False,
            )
        except Exception as err:
            print(f"[-] post-scrape vault sync: {err}")

    threading.Thread(target=_run, daemon=True).start()


def snapshots_mode_from_path(path, default="monthly"):
    query = parse_qs(urlparse(path).query)
    mode = (query.get("snapshots") or [default])[0].strip().lower()
    aliases = {"day": "daily", "week": "weekly", "month": "monthly", "quarter": "quarterly", "year": "yearly"}
    mode = aliases.get(mode, mode)
    return mode if mode in SNAPSHOT_PAYLOAD_MODES else default


def app_state_payload(full_state, mode="full"):
    projected = project_app_state(full_state, snapshots_mode=mode)
    return {
        "success": True,
        "state": projected,
        "snapshots_mode": mode,
        "snapshots_total": len((full_state or {}).get("snapshots") or []),
        "snapshots_shown": len((projected or {}).get("snapshots") or []),
    }

def build_bootstrap_payload(path):
    state = load_app_state()
    # Monthly by default: ~40 snapshots instead of ~146 full (~700 KB).
    # Views needing full history (growth analytics, backup export) lazy-fetch
    # /api/app_state?snapshots=full on demand - see js/app.js call sites.
    mode = snapshots_mode_from_path(path, default="monthly")
    state_payload = app_state_payload(state, mode)

    holdings, source = load_holdings_with_source()

    xtb_data = read_xtb_live_state()
    cache_file = 'xtb_last_sync.json'
    if os.path.exists(cache_file):
        try:
            with open(cache_file, 'r', encoding='utf-8') as f:
                cached_xtb = json.load(f)
                cached_xtb.update(xtb_data)
                xtb_data = cached_xtb
        except Exception:
            pass

    try:
        fx = fetch_fx_rates(force=False)
    except Exception:
        fx = {}

    return {
        "success": True,
        "app_state": state_payload,
        "holdings": holdings,
        "holdings_source": source,
        "xtb_last_sync": xtb_data,
        "fx": fx,
    }


def parse_cron_tail(log_path=CRON_LOG_FILE, max_lines=60):
    """Last nightly-job outcome from daily_net_worth.log."""
    try:
        with open(log_path, "r", encoding="utf-8") as handle:
            tail = handle.read().splitlines()[-max_lines:]
    except OSError:
        return {"at": None, "kind": "unknown", "text": "brak logu"}
    outcome = {"at": None, "kind": "unknown", "text": "brak wpisów"}
    for line in tail:
        match = re.match(r"(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\s+(.*)", line)
        if not match:
            continue
        at, msg = match.group(1), match.group(2)
        if msg.startswith("saved "):
            outcome = {"at": at, "kind": "ok", "text": msg}
        elif msg.startswith(("skip ", "pl SKIPPED")):
            outcome = {"at": at, "kind": "warn", "text": msg}
        elif "ERROR" in msg or "failed" in msg:
            outcome = {"at": at, "kind": "error", "text": msg}
    return outcome


def get_system_status():
    """One cheap payload for the hero freshness pills + system footer."""
    now = time.time()

    def age_of(path):
        try:
            return round(now - os.path.getmtime(path), 1)
        except OSError:
            return None

    pl_meta = {"as_of": None, "total": None, "prices_complete": None}
    try:
        with open(os.path.join(SCRIPT_DIR, "pl_cache.json"), encoding="utf-8") as handle:
            cached = json.load(handle)
        total_return = (cached or {}).get("total_return") or {}
        pl_meta = {
            "as_of": cached.get("as_of"),
            "total": total_return.get("pln"),
            "prices_complete": cached.get("prices_complete"),
        }
    except (OSError, ValueError):
        pass

    try:
        names = os.listdir(BACKUP_DIR)
        backups_count = sum(1 for n in names if n.startswith("net_worth_backup_") and n.endswith(".json"))
    except OSError:
        backups_count = 0

    latest_close = {"date": None, "diff": None, "source": None, "drift_alert": False}
    try:
        snaps = load_app_state().get("snapshots") or []
        closes = [s for s in snaps if str((s or {}).get("xtb_source") or "").startswith("daily_close")]
        if closes:
            last = closes[-1]
            try:
                diff = float(last.get("xtb_broker_model_diff") or 0)
            except (TypeError, ValueError):
                diff = 0.0
            latest_close = {
                "date": last.get("date"),
                "diff": diff,
                "source": last.get("xtb_source"),
                "drift_alert": abs(diff) > DRIFT_ALERT_THRESHOLD_PLN,
            }
    except Exception:
        pass

    live = read_xtb_live_state() or {}
    return {
        "success": True,
        "now": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "cron": parse_cron_tail(),
        "backups_count": backups_count,
        "prices_cache_age_s": age_of(os.path.join(SCRIPT_DIR, "prices_cache.json")),
        "pl": pl_meta,
        "latest_close": latest_close,
        "xtb_sync_at": live.get("xtb_equity_at") or live.get("timestamp"),
    }


class SyncHandler(Handler):
    def _set_cors_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With, Accept, X-File-Name')

    def send_json(self, status_code, payload):
        data = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        accept_encoding = self.headers.get('Accept-Encoding', '') if hasattr(self, 'headers') and self.headers else ''
        self.send_response(status_code)
        self.send_header('Content-type', 'application/json; charset=utf-8')
        # FIX: Add Cache-Control headers to prevent stale data on refresh
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self._set_cors_headers()
        if 'gzip' in accept_encoding and len(data) > 1024:
            compressed = gzip.compress(data, compresslevel=6)
            self.send_header('Content-Encoding', 'gzip')
            self.send_header('Content-Length', str(len(compressed)))
            self.end_headers()
            self.wfile.write(compressed)
        else:
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    MAX_BODY_BYTES = 10 * 1024 * 1024  # 10 MB

    def read_raw_body(self):
        content_len = int(self.headers.get('Content-Length', 0))
        if content_len > self.MAX_BODY_BYTES:
            raise ValueError(f'Request body too large ({content_len} bytes, max {self.MAX_BODY_BYTES})')
        return self.rfile.read(content_len) if content_len > 0 else b''

    def read_json_body(self):
        body = self.read_raw_body().decode('utf-8') if self.headers.get('Content-Length', '0') != '0' else '{}'
        return json.loads(body)

    def do_OPTIONS(self):
        self.send_response(200)
        self._set_cors_headers()
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_POST(self):
        request_path = urlparse(self.path).path

        if request_path == '/api/holdings':
            try:
                req_data = self.read_json_body()
                raw_holdings = req_data.get('holdings') if isinstance(req_data, dict) else req_data
                if raw_holdings is None:
                    raise ValueError('No holdings payload provided')
                holdings = save_holdings(raw_holdings)
                self.send_json(200, {'success': True, 'holdings': holdings, 'count': len(holdings)})
            except ValueError as e:
                self.send_json(400, {'success': False, 'error': str(e)})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})

        elif request_path == '/api/holdings/add':
            try:
                req_data = self.read_json_body()
                ticker = req_data.get('ticker', '').strip().upper()
                shares = float(req_data.get('shares', 0))
                avg_price = float(req_data.get('avg_price', 0))
                currency = req_data.get('currency', 'USD').strip().upper()
                subaccount = req_data.get('subaccount', 'USD').strip().upper()
                tech = bool(req_data.get('tech', False))
                quality = req_data.get('quality', '').strip().upper()
                
                if not ticker or shares <= 0 or avg_price <= 0:
                    raise ValueError('Ticker, shares, and avg_price are required and must be positive')
                
                holdings = load_holdings()
                found = False
                for h in holdings:
                    if h['ticker'] == ticker and h['subaccount'] == subaccount:
                        total_shares = h['shares'] + shares
                        total_cost = (h['shares'] * h['avg_price']) + (shares * avg_price)
                        h['shares'] = total_shares
                        h['avg_price'] = round(total_cost / total_shares, 4)
                        h['currency'] = currency
                        h['tech'] = tech
                        h['quality'] = quality
                        found = True
                        break
                
                if not found:
                    holdings.append({
                        'ticker': ticker,
                        'shares': shares,
                        'avg_price': avg_price,
                        'currency': currency,
                        'subaccount': subaccount,
                        'tech': tech,
                        'quality': quality
                    })
                # Persist quote_currency / base_currency on every write.
                for h in holdings:
                    try:
                        normalize_holding_record(h)
                    except Exception:
                        pass
                
                save_holdings(holdings)
                
                try:
                    sync_portfolio_now(save=True)
                except Exception as sync_e:
                    print(f"[-] Error running sync_portfolio_now: {sync_e}")
                
                self.send_json(200, {'success': True, 'message': 'Position added successfully', 'holdings': holdings})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})

        elif request_path == '/api/holdings/delete':
            try:
                req_data = self.read_json_body()
                ticker = req_data.get('ticker', '').strip().upper()
                subaccount = req_data.get('subaccount', '').strip().upper()
                
                if not ticker or not subaccount:
                    raise ValueError('Ticker and subaccount are required')
                
                holdings = load_holdings()
                new_holdings = [h for h in holdings if not (h['ticker'] == ticker and h['subaccount'] == subaccount)]
                
                save_holdings(new_holdings)
                
                try:
                    sync_portfolio_now(save=True)
                except Exception as sync_e:
                    print(f"[-] Error running sync_portfolio_now: {sync_e}")
                
                self.send_json(200, {'success': True, 'message': 'Position deleted successfully', 'holdings': new_holdings})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})

        elif request_path == '/api/mm_convert':
            # Money Manager .mmbak / .sqlite (SQLite) -> canonical "Money Manager" XLSX bytes.
            # Reuses _tools/mm_auto_sync.convert_mmbak_to_xlsx. Read-only for the vault:
            # works in a temp dir, writes nothing to app_state.json / money_manager/.
            try:
                import tempfile as _tf
                from pathlib import Path
                raw = self.read_raw_body()
                if raw[:2] == b'\x1f\x8b':
                    raw = gzip.decompress(raw)
                if len(raw) > 60 * 1024 * 1024:
                    raise ValueError('Plik zbyt duzy')
                if not raw.startswith(b'SQLite format 3\x00'):
                    raise ValueError('To nie jest backup Money Manager (.mmbak/SQLite)')
                tools_dir = os.path.join(os.path.dirname(SCRIPT_DIR), '_tools')
                if tools_dir not in sys.path:
                    sys.path.insert(0, tools_dir)
                import mm_auto_sync as _mm
                with _tf.TemporaryDirectory() as tmpdir:
                    src = os.path.join(tmpdir, 'upload.mmbak')
                    out = os.path.join(tmpdir, 'Money Manager_upload.xlsx')
                    with open(src, 'wb') as fh:
                        fh.write(raw)
                    info = _mm.convert_mmbak_to_xlsx(Path(src), Path(out))
                    cash_info = _mm.compute_cash_and_xtb_from_mmbak(Path(src))
                    with open(out, 'rb') as fh:
                        xlsx_bytes = fh.read()
                self.send_response(200)
                self.send_header('Content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
                self.send_header('Cache-Control', 'no-store')
                self.send_header('X-MM-Rows', str(info.get('rows', 0)))
                self.send_header('X-MM-Max-Tx', str(info.get('max_tx_dt', '')))
                self.send_header('X-MM-Total-Cash', f"{cash_info.get('total_liquid_cash', 0.0):.2f}")
                self.send_header('X-MM-Xtb-Invested', f"{cash_info.get('xtb_invested', 0.0):.2f}")
                self._set_cors_headers()
                self.send_header('Access-Control-Expose-Headers', 'X-MM-Rows, X-MM-Max-Tx, X-MM-Total-Cash, X-MM-Xtb-Invested')
                self.send_header('Content-Length', str(len(xlsx_bytes)))
                self.end_headers()
                self.wfile.write(xlsx_bytes)
            except ValueError as e:
                self.send_json(400, {'success': False, 'error': str(e)})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})

        elif request_path == '/api/save_backup':
            try:
                req_data = self.read_json_body()
                filename = req_data.get('filename')
                content = req_data.get('content')
                
                if not filename or not content:
                    raise ValueError('Filename and content are required')
                
                filename = os.path.basename(filename)
                os.makedirs(BACKUP_DIR, exist_ok=True)
                dest_path = os.path.join(BACKUP_DIR, filename)

                with open(dest_path, 'w', encoding='utf-8') as f:
                    json.dump(content, f, ensure_ascii=False, indent=2)
                try:
                    prune_net_worth_backups(BACKUP_DIR)
                except Exception:
                    pass
                rel_path = os.path.join('net_worth_backup', filename).replace('\\', '/')
                self.send_json(200, {
                    'success': True,
                    'message': f'Backup saved to {rel_path}',
                    'path': dest_path,
                    'relative_path': rel_path,
                })
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})

        elif request_path == '/api/app_state':
            try:
                req_data = self.read_json_body()
                current_state = save_app_state(req_data)
                # Po zapisie snapshotu z XTB podnies karte dashboardu na wierzch
                # (strona nie moze tego zrobic sama - patrz window_focus.py).
                try:
                    maybe_focus_after_snapshot(req_data)
                except Exception as focus_err:
                    print(f"[-] focus dashboard: {focus_err}")
                try:
                    if isinstance(req_data, dict) and any(k in req_data for k in ("snapshots", "snapshot_upsert", "snapshot_replace_day")):
                        write_net_worth_backup(state=current_state, backup_dir=BACKUP_DIR)
                except Exception as backup_err:
                    print(f"[-] snapshot backup: {backup_err}")
                try:
                    maybe_sync_vault_after_snapshot(req_data)
                except Exception as sync_err:
                    print(f"[-] vault sync hook: {sync_err}")
                mode = snapshots_mode_from_path(self.path, default="full")
                self.send_json(200, app_state_payload(current_state, mode))
            except ValueError as e:
                self.send_json(400, {'success': False, 'error': str(e)})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})

        elif request_path == '/xtb_dump':
            try:
                body = self.read_raw_body().decode('utf-8')
                with open('xtb_dump.html', 'w', encoding='utf-8') as f:
                    f.write(body)
                self.send_json(200, {'success': True})
                print("\n[+] XTB DOM dump received and saved to xtb_dump.html!")
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
                print(f"Error saving XTB dump: {e}")

        elif request_path == '/api/xtb_dom_sync':
            try:
                req_data = self.read_json_body()
                # Zabezpieczenie przed numerami kont (np. 51329629)
                raw_equity = req_data.get('equity_pln')
                if raw_equity is not None:
                    try:
                        val = float(raw_equity)
                        if val > 5_000_000 or val <= 0:
                            print(f"[-] Odrzucono nieprawidłowe saldo XTB ({val}) - prawdopodobnie numer konta")
                            req_data['equity_pln'] = None
                        else:
                            req_data['equity_pln'] = round(val, 2)
                    except (ValueError, TypeError):
                        req_data['equity_pln'] = None
                req_data = prefer_xtb_header_equity(req_data)
                # Scalanie: singiel bez pozycji nie kasuje swiezego pakietu multi
                # (auto-sync co 15 s nadpisywalby combo z Sync-all).
                try:
                    prev_path = 'xtb_live_state.json'
                    if os.path.exists(prev_path):
                        with open(prev_path, 'r', encoding='utf-8') as pf:
                            prev = json.load(pf)
                        try:
                            prev_age = time.time() - os.path.getmtime(prev_path)
                        except OSError:
                            prev_age = 1e9
                        if prev_age < 1800:
                            if not req_data.get('positions') and prev.get('positions'):
                                req_data['positions'] = prev['positions']
                            if not req_data.get('subaccounts') and prev.get('subaccounts'):
                                req_data['subaccounts'] = prev['subaccounts']
                            if not req_data.get('diag') and prev.get('diag'):
                                req_data['diag'] = prev['diag']
                except Exception as me:
                    print(f"[-] live-state merge: {me}")
                atomic_write_json('xtb_live_state.json', req_data)
                # Kopia capture dla the ownera: Documents\scrape\xtb_capture_<data>.json
                try:
                    scrape_dir = os.path.join(os.path.expanduser('~'), 'Documents', 'scrape')
                    os.makedirs(scrape_dir, exist_ok=True)
                    stamp = time.strftime('%Y-%m-%d_%H%M')
                    dump_path = os.path.join(scrape_dir, f'xtb_capture_{stamp}.json')
                    with open(dump_path, 'w', encoding='utf-8') as dump_f:
                        json.dump(req_data, dump_f, ensure_ascii=False, indent=2)
                    print(f"[+] Kopia capture -> {dump_path}")
                except Exception as dump_e:
                    print(f"[-] scrape dump: {dump_e}")
                try:
                    sync_portfolio_now(save=True)
                except Exception as sync_e:
                    print(f"[-] Warning: sync_portfolio_now after dom sync: {sync_e}")
                try:
                    backup_path = write_net_worth_backup(backup_dir=BACKUP_DIR)
                    print(f"[+] Backup po scrape -> {backup_path}")
                except Exception as backup_e:
                    print(f"[-] Warning: net_worth_backup after dom sync: {backup_e}")
                self.send_json(200, {'success': True, 'message': 'Ceny i stan XTB zsynchronizowane!'})
                print("\n[+] Zsynchronizowano stan portfela bezpośrednio z DOM XTB!")
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
                print(f"[-] Blad zapisu xtb_live_state.json: {e}")

        elif request_path == '/api/xtb_upload':
            try:
                raw_data = self.read_raw_body()
                
                filename = self.headers.get('X-File-Name', 'statement.xlsx')
                filename = os.path.basename(filename)
                
                if not (filename.lower().endswith('.xlsx') or filename.lower().endswith('.txt')):
                    raise ValueError('Only .xlsx and .txt files are allowed')
                
                state_dir = "xtb_statements"
                if not os.path.exists(state_dir):
                    os.makedirs(state_dir)
                
                file_path = os.path.join(state_dir, filename)
                with open(file_path, 'wb') as f:
                    f.write(raw_data)
                
                print(f"\n[+] received XTB statement uploaded to: {file_path}")
                self.send_json(200, {'success': True, 'message': f'Uploaded {filename}'})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})

        elif request_path == '/sync':
            try:
                result = subprocess.run(["sync_auto.bat"], capture_output=True, text=True, shell=True)
                if result.returncode == 0:
                    self.send_json(200, {'success': True, 'message': 'Sync complete'})
                else:
                    self.send_json(500, {'success': False, 'error': result.stderr})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})

        elif request_path == '/prices':
            try:
                raw = self.read_raw_body()
                req_data = json.loads(raw.decode()) if raw else {}
                tickers = req_data.get('tickers', [])
                force = bool(req_data.get('force', False))
                if 'SPY' not in tickers: tickers.append('SPY')
                if 'QQQ' not in tickers: tickers.append('QQQ')

                if not tickers:
                    self.send_json(400, {'error': 'No tickers provided'})
                    return

                prices, stock_sources, fx = fetch_market_bundle(tickers, force=force)
                xtb_live_state = read_xtb_live_state()
                unique_sources = sorted({
                    info.get("source") for info in stock_sources.values()
                    if isinstance(info, dict) and info.get("source")
                })
                batch_source = unique_sources[0] if len(unique_sources) == 1 else (
                    "mixed" if unique_sources else "none"
                )

                payload = {
                    'success': True,
                    'prices': prices,
                    'sources': stock_sources,
                    'batch_source': batch_source,
                    'fx': {
                        'usd_pln': fx['mid']['usd'], 
                        'eur_pln': fx['mid']['eur'], 
                        'usd_pln_net': fx['broker']['usd'],
                        'eur_pln_net': fx['broker']['eur'],
                        'usd_pln_ask': (fx.get('ask') or {}).get('usd'),
                        'eur_pln_ask': (fx.get('ask') or {}).get('eur'),
                        'sources': fx['sources']
                    },
                    'timestamp': time.strftime('%Y-%m-%dT%H:%M:%S')
                }
                payload.update(xtb_live_state)
                self.send_json(200, payload)
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})

        elif request_path == '/api/valuation':
            try:
                raw = self.read_raw_body()
                req_data = json.loads(raw.decode()) if raw else {}
                tickers = req_data.get('tickers', [])
                results = fetch_fundamentals(tickers)
                self.send_json(200, {'success': True, 'valuation': results})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})

        elif request_path == '/api/xtb_sync':
            try:
                state_dir = "xtb_statements"

                res = xtb_parser.parse_xtb_statements(state_dir)
                
                # Merge stock holdings
                current_holdings = load_holdings_with_source()[0]
                parsed_holdings = res.get('holdings', [])
                traded_keys_list = res.get('traded_keys', [])
                traded_keys = { (k['subaccount'], k['ticker']) for k in traded_keys_list }
                
                new_holdings = []
                for item in current_holdings:
                    key = (item['subaccount'], item['ticker'])
                    if key not in traded_keys:
                        new_holdings.append(item)
                
                ENTRY_PRICE_OVERRIDES = {}
                overrides_path = 'entry_price_overrides.json'
                if os.path.exists(overrides_path):
                    try:
                        with open(overrides_path, 'r', encoding='utf-8') as f:
                            raw_ovr = json.load(f)
                        for sub, tickers in raw_ovr.items():
                            for ticker, price in tickers.items():
                                ENTRY_PRICE_OVERRIDES[(sub.upper(), ticker.upper())] = float(price)
                    except Exception as e:
                        print(f"[-] Error loading entry_price_overrides.json: {e}")
                
                for item in parsed_holdings:
                    # Apply entry price override if defined
                    override_key = (item['subaccount'], item['ticker'])
                    if override_key in ENTRY_PRICE_OVERRIDES:
                        item['avg_price'] = ENTRY_PRICE_OVERRIDES[override_key]
                    new_holdings.append(item)
                
                save_holdings(new_holdings)
                print(f"[+] Merged holdings saved with manual price overrides. Total positions: {len(new_holdings)}")
                
                # Trigger sync_portfolio_now to update calculations and cache prices
                try:
                    sync_portfolio_now(save=True)
                    print("[+] Portfolio sync completed successfully.")
                except Exception as sync_e:
                    print(f"[-] Error running sync_portfolio_now: {sync_e}")
                
                fx = fetch_fx_rates()

                response_data = build_xtb_sync_response(
                    res, fx, state_dir=state_dir, read_live_state=read_xtb_live_state
                )

                try:
                    atomic_write_json('xtb_last_sync.json', response_data)
                except Exception as e:
                    print(f"[-] Error saving xtb_last_sync.json: {e}")
                
                self.send_json(200, response_data)
            except Exception as e:
                import traceback
                traceback.print_exc()
                self.send_json(500, {'success': False, 'error': str(e)})

        elif request_path == '/api/restore_backup':
            try:
                req_data = self.read_json_body()
                filename = req_data.get('filename')
                if not filename:
                    raise ValueError('No filename provided')
                
                # Sanity/security check: prevent directory traversal
                filename = os.path.basename(filename)
                backup_path = os.path.join(BACKUP_DIR, filename)
                
                if not os.path.exists(backup_path):
                    self.send_json(404, {'success': False, 'error': 'Backup file not found'})
                    return
                
                with open(backup_path, 'r', encoding='utf-8') as f:
                    backup_data = json.load(f)
                
                # Backup might be { snapshots: [...] } or { data: { snapshots: [...], inputs: {...} } } or root-level
                source_data = backup_data.get('data') if isinstance(backup_data.get('data'), dict) else backup_data
                snapshots = source_data.get('snapshots')
                if snapshots is None and isinstance(backup_data.get('snapshots'), list):
                    snapshots = backup_data.get('snapshots')
                if snapshots is None:
                    raise ValueError('No snapshots field found in backup file')
                
                patch = {'snapshots': snapshots}
                for key in ('inputs', 'cashProfile', 'loanDb_v2', 'scholarshipDb', 'budgetDefaults', 'budgetData_v2', 'taxOverrides'):
                    if key in source_data and source_data[key] is not None:
                        patch[key] = source_data[key]
                    elif key in backup_data and backup_data[key] is not None:
                        patch[key] = backup_data[key]

                saved_state = save_app_state(patch)
                
                self.send_json(200, {
                    'success': True,
                    'message': 'Backup przywrócony pomyślnie!',
                    'count': len(snapshots),
                    'snapshots': snapshots,
                    'inputs': saved_state.get('inputs'),
                    'cashProfile': saved_state.get('cashProfile'),
                })
                print(f"\n[+] Przywrócono {len(snapshots)} snapshotów z backupu {filename}!")
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})

        elif request_path == '/api/health':
            try:
                req_data = self.read_json_body()
                raw_logs = req_data.get('logs')
                if raw_logs is None:
                    raise ValueError('No logs payload provided')
                save_health_logs(raw_logs)
                self.send_json(200, {'success': True, 'logs': raw_logs})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})

        elif request_path == '/api/refresh_projection_params':
            try:
                script_path = os.path.join(SCRIPT_DIR, 'refresh_projection_params.py')
                res = subprocess.run([sys.executable, script_path], capture_output=True, text=True, cwd=SCRIPT_DIR, timeout=90)
                if res.returncode == 0:
                    params_file = os.path.join(SCRIPT_DIR, 'projection_params.json')
                    params_data = {}
                    if os.path.exists(params_file):
                        with open(params_file, 'r', encoding='utf-8') as pf:
                            params_data = json.load(pf)
                    self.send_json(200, {'success': True, 'params': params_data, 'stdout': res.stdout})
                else:
                    self.send_json(500, {'success': False, 'error': res.stderr or res.stdout})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})

        else:
            super().do_POST()

    def do_GET(self):
        request_path = urlparse(self.path).path
        if request_path == '/api/sync_stamp':
            try:
                stamp = None
                mtime = None
                if os.path.exists(PORTFOLIO_DATA_FILE):
                    mtime = os.path.getmtime(PORTFOLIO_DATA_FILE)
                    try:
                        with open(PORTFOLIO_DATA_FILE, 'r', encoding='utf-8') as f:
                            stamp = json.load(f).get('timestamp')
                    except (OSError, json.JSONDecodeError, TypeError, AttributeError):
                        stamp = None
                self.send_json(200, {'success': True, 'timestamp': stamp, 'mtime': mtime})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})

        elif request_path == '/api/state_draft':
            try:
                res = generate_state_draft()
                self.send_json(200, res)
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})

        elif request_path == '/xtb_tampermonkey_sync.user.js':
            user_script_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'xtb_tampermonkey_sync.user.js')
            if os.path.exists(user_script_path):
                with open(user_script_path, 'rb') as f:
                    content = f.read()
                self.send_response(200)
                self.send_header('Content-Type', 'text/javascript; charset=utf-8')
                self.send_header('Content-Length', str(len(content)))
                self.send_header('Cache-Control', 'no-cache')
                self._set_cors_headers()
                self.end_headers()
                self.wfile.write(content)
                return
            else:
                self.send_error(404, "Userscript not found")
                return

        elif request_path == '/fable_xtb_manual_snapshot.user.js':
            # 2026-10-22: instalacja skryptu snapshotu jednym klikiem (Tampermonkey
            # nie przyjmuje plikow z file://, a magazyn TM moze zostac wyczyszczony)
            user_script_path = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                            'skrypt', 'fable_xtb_manual_snapshot.user.js')
            if os.path.exists(user_script_path):
                with open(user_script_path, 'rb') as f:
                    content = f.read()
                self.send_response(200)
                self.send_header('Content-Type', 'text/javascript; charset=utf-8')
                self.send_header('Content-Length', str(len(content)))
                self.send_header('Cache-Control', 'no-cache')
                self._set_cors_headers()
                self.end_headers()
                self.wfile.write(content)
                return
            else:
                self.send_error(404, "Userscript not found")
                return

        if request_path == '/api/xtb_live_status':
            try:
                live_file = os.path.join(SCRIPT_DIR, 'xtb_live_state.json')
                if os.path.exists(live_file):
                    mtime = os.path.getmtime(live_file)
                    age = time.time() - mtime
                    with open(live_file, 'r', encoding='utf-8') as f:
                        live_data = json.load(f)
                    self.send_json(200, {
                        'success': True,
                        'has_live': age < 300,
                        'age_seconds': round(age, 1),
                        'equity_pln': live_data.get('equity_pln') or live_data.get('xtb_equity_pln'),
                        'balances': live_data.get('balances', {}),
                        'fx': live_data.get('fx', {}),
                        'fx_at': (live_data.get('fx') or {}).get('usd_pln_at') or live_data.get('timestamp'),
                        'fx_capture': _normalize_capture_fx(live_data),
                        'prices_count': len(live_data.get('prices', {})),
                        'positions': live_data.get('positions', []),
                        'subaccounts': live_data.get('subaccounts', []),
                        'source': live_data.get('source', 'Unknown'),
                        'timestamp': live_data.get('timestamp')
                    })
                else:
                    self.send_json(200, {'success': True, 'has_live': False, 'message': 'No live state yet'})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/valuation-holdings':
            try:
                holdings, source = load_holdings_with_source()
                tickers = [h.get("ticker") for h in holdings if h.get("ticker")]
                try:
                    prices, price_sources = fetch_live_prices(tickers)
                except TypeError:
                    # fallback if price_sources signature still expects no args
                    prices, price_sources = {}, {}
                    try:
                        fallback = fetch_live_prices()
                        if isinstance(fallback, tuple) and len(fallback) == 2:
                            prices, price_sources = fallback
                        elif isinstance(fallback, dict):
                            prices = fallback.get('prices', fallback)
                    except Exception:
                        prices, price_sources = {}, {}
                fx = fetch_fx_rates()
                # price_sources fetch returns nested {mid,broker,ask,sources}
                if isinstance(fx, dict) and 'mid' in fx:
                    usd_pln = (fx.get('mid') or {}).get('usd') or 1.0
                    eur_pln = (fx.get('mid') or {}).get('eur') or 1.0
                    usd_pln_net = (fx.get('broker') or {}).get('usd') or round(usd_pln * 0.995, 4)
                    eur_pln_net = (fx.get('broker') or {}).get('eur') or round(eur_pln * 0.995, 4)
                else:
                    usd_pln = fx.get('usd_pln', 1.0)
                    eur_pln = fx.get('eur_pln', 1.0)
                    usd_pln_net = fx.get('usd_pln_net', usd_pln)
                    eur_pln_net = fx.get('eur_pln_net', eur_pln)
                # compatibility alias for downstream uses
                live_data = {'prices': prices, 'sources': price_sources}

                evaluated_holdings = []
                total_mv_pln = 0.0
                total_cost_pln = 0.0
                total_profit_pln = 0.0
                total_fx_fee_pln = 0.0

                for h in holdings:
                    ticker = canonicalize_ticker(h.get('ticker') or '')
                    price = prices.get(ticker) or prices.get(h.get('ticker'))
                    val = value_holding_pln(
                        h,
                        live_price=price,
                        usdpln=usd_pln,
                        eurpln=eur_pln,
                        usdpln_net=usd_pln_net,
                        eurpln_net=eur_pln_net,
                    )
                    row = dict(h)
                    row.update(val)
                    evaluated_holdings.append(row)

                    total_mv_pln += float(val.get('pln_value') or 0.0)
                    total_cost_pln += float(val.get('cost_basis_pln') or 0.0)
                    total_profit_pln += float(val.get('profit_pln') or 0.0)
                    total_fx_fee_pln += float(val.get('fx_fee_pln') or 0.0)

                total_profit_pct = (total_profit_pln / total_cost_pln * 100.0) if total_cost_pln > 0 else 0.0

                self.send_json(200, {
                    'success': True,
                    'holdings': evaluated_holdings,
                    'summary': {
                        'total_market_value_pln': round(total_mv_pln, 2),
                        'total_cost_basis_pln': round(total_cost_pln, 2),
                        'total_profit_pln': round(total_profit_pln, 2),
                        'total_profit_pct': round(total_profit_pct, 2),
                        'total_fx_fee_pln': round(total_fx_fee_pln, 2),
                        'positions_count': len(evaluated_holdings),
                    },
                    'fx': fx,
                    'source': source,
                    'as_of': live_data.get('as_of') if isinstance(live_data, dict) else None,
                })
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/holdings':
            try:
                holdings, source = load_holdings_with_source()
                self.send_json(200, {'success': True, 'holdings': holdings, 'source': source})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/research':
            try:
                research_file = 'equity_research.json'
                research_data = {}
                if os.path.exists(research_file):
                    with open(research_file, 'r', encoding='utf-8') as f:
                        research_data = json.load(f)
                self.send_json(200, {'success': True, 'research': research_data})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/watchlist_triggers':
            try:
                data = get_watchlist_triggers()
                self.send_json(200, data)
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/fills':
            try:
                fills = get_portfolio_fills()
                self.send_json(200, {'success': True, 'fills': fills})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/bootstrap':
            try:
                payload = build_bootstrap_payload(self.path)
                self.send_json(200, payload)
            except Exception as e:
                import traceback
                traceback.print_exc()
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/nw_recon':
            # AI-reconstructed snapshots for days without a close. Read-only:
            # build with `python build_nw_recon.py`; never written to app_state.json.
            try:
                recon_path = os.path.join(SCRIPT_DIR, 'nw_recon.json')
                if not os.path.exists(recon_path):
                    self.send_json(200, {
                        'success': True,
                        'days': [],
                        'days_count': 0,
                        'message': 'nw_recon.json missing - run dashboard/build_nw_recon.py',
                    })
                    return
                with open(recon_path, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                data['success'] = True
                self.send_json(200, data)
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/app_state':
            try:
                state = load_app_state()
                mode = snapshots_mode_from_path(self.path)
                self.send_json(200, app_state_payload(state, mode))
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/xtb_last_sync':
            try:
                cache_file = 'xtb_last_sync.json'
                if os.path.exists(cache_file):
                    with open(cache_file, 'r', encoding='utf-8') as f:
                        data = json.load(f)
                    data.update(read_xtb_live_state())
                    self.send_json(200, data)
                else:
                    # Construct on the fly if statements exist (lightweight parse)
                    state_dir = "xtb_statements"
                    if os.path.exists(state_dir) and (glob.glob(os.path.join(state_dir, "*.xlsx")) or glob.glob(os.path.join(state_dir, "*.txt"))):
                        res = xtb_parser.parse_xtb_statements(state_dir)
                        fx = fetch_fx_rates()

                        xtb_data = build_xtb_sync_response(
                            res, fx, state_dir=state_dir, read_live_state=read_xtb_live_state
                        )

                        # Save the cache
                        atomic_write_json(cache_file, xtb_data)

                        self.send_json(200, xtb_data)
                    else:
                        self.send_json(200, {'success': False, 'message': 'No statements synced yet'})
            except Exception as e:
                import traceback
                traceback.print_exc()
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/benchmark':
            try:
                data = get_benchmark_history()
                self.send_json(200 if data.get('success') else 502, data)
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/pl':
            try:
                force = (parse_qs(urlparse(self.path).query).get('force') or ['0'])[0] in ('1', 'true', 'yes')
                self.send_json(200, pl_service.get_pl_payload(force=force))
            except Exception as e:
                import traceback
                traceback.print_exc()
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/analytics':
            try:
                force = (parse_qs(urlparse(self.path).query).get('force') or ['0'])[0] in ('1', 'true', 'yes')
                self.send_json(200, pl_service.get_analytics_payload(force=force))
            except Exception as e:
                import traceback
                traceback.print_exc()
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/cashflows':
            try:
                force = (parse_qs(urlparse(self.path).query).get('force') or ['0'])[0] in ('1', 'true', 'yes')
                self.send_json(200, pl_service.get_cashflows_payload(force=force))
            except Exception as e:
                import traceback
                traceback.print_exc()
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/system_status':
            try:
                self.send_json(200, get_system_status())
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/focus_dashboard':
            # Podniesienie karty dashboardu na wierzch (tylko lokalny serwer).
            try:
                force = 'force=1' in self.path
                self.send_json(200, {'success': True, 'result': focus_dashboard(force=force)})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/backups':
            try:
                if not os.path.exists(BACKUP_DIR):
                    os.makedirs(BACKUP_DIR)
                files = glob.glob(os.path.join(BACKUP_DIR, "net_worth_backup_*.json"))
                # sort descending by modification time
                files.sort(key=os.path.getmtime, reverse=True)
                basenames = [os.path.basename(f) for f in files]
                self.send_json(200, {'success': True, 'backups': basenames})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
            return
        
        if request_path == '/api/xtb_invested':
            # Read-only SSOT for "wplaty netto XTB" (Money Manager XTB ledger).
            # success=False (200) when no usable export -> frontend falls back.
            try:
                from money_manager_invested import get_xtb_ledger_pln
                self.send_json(200, get_xtb_ledger_pln())
            except Exception as e:
                self.send_json(200, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/mm_monthly':
            try:
                files = glob.glob("money_manager/Money Manager_*.xlsx")
                if not files:
                    self.send_json(200, {'success': False, 'months': {}})
                    return
                latest_file = max(files, key=os.path.getmtime)
                mtime = os.path.getmtime(latest_file)
                cache = getattr(self.__class__, '_mm_monthly_cache', None)
                if cache and cache.get('path') == latest_file and cache.get('mtime') == mtime:
                    self.send_json(200, cache['payload'])
                    return
                tools_dir = os.path.join(os.path.dirname(SCRIPT_DIR), '_tools')
                if tools_dir not in sys.path:
                    sys.path.insert(0, tools_dir)
                import mm_auto_sync as _mm
                from pathlib import Path as _Path
                monthly = _mm.compute_monthly_budget_from_xlsx(_Path(latest_file))
                payload = {
                    'success': True,
                    'source': latest_file.replace('\\', '/'),
                    'months': monthly,
                }
                self.__class__._mm_monthly_cache = {'path': latest_file, 'mtime': mtime, 'payload': payload}
                self.send_json(200, payload)
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/latest_mm_filename':
            try:
                mm_cash_info = None
                # Jesli w 30_Finance/mmbackup/ pojawil sie nowy backup z Syncthing, skonwertuj go od razu.
                try:
                    tools_dir = os.path.join(os.path.dirname(SCRIPT_DIR), '_tools')
                    if tools_dir not in sys.path:
                        sys.path.insert(0, tools_dir)
                    import mm_auto_sync as _mm
                    if _mm.MMBACKUP_DIR.exists():
                        with _mm.FileLock(str(_mm.LOCK_PATH), timeout=5):
                            _st = _mm._load_state(_mm.STATE_PATH)
                            _ing = _mm.ingest_from_auto_backup(
                                _mm.AUTO_BACKUP_DIR,
                                _mm.MM_DIR,
                                _st,
                                extra_dirs=[_mm.MMBACKUP_DIR, _mm.GDRIVE_BACKUP_DIR],
                            )
                            if _ing:
                                _mm._save_state(_mm.STATE_PATH, _st)
                    latest_mmbak = _mm.find_latest_mmbak([_mm.MMBACKUP_DIR, _mm.AUTO_BACKUP_DIR, _mm.GDRIVE_BACKUP_DIR, _mm.MM_DIR])
                    if latest_mmbak is not None:
                        mm_cash_info = _mm.compute_cash_and_xtb_from_mmbak(latest_mmbak)
                except Exception:
                    pass
                files = glob.glob("money_manager/Money Manager_*.xlsx")
                if not files:
                    self.send_json(404, {'success': False, 'error': 'No XLSX files found in money_manager folder'})
                    return
                # Sort by modification time to get the latest
                latest_file = max(files, key=os.path.getmtime)
                # Normalize path for web fetch
                web_path = latest_file.replace('\\', '/')
                resp = {'success': True, 'filename': web_path}
                if mm_cash_info is not None:
                    resp['total_cash'] = mm_cash_info.get('total_liquid_cash')
                    resp['xtb_invested'] = mm_cash_info.get('xtb_invested')
                self.send_json(200, resp)
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        if request_path == '/api/health':
            try:
                logs = load_health_logs()
                self.send_json(200, {'success': True, 'logs': logs})
            except Exception as e:
                self.send_json(500, {'success': False, 'error': str(e)})
            return

        # Prevent browser from caching HTML/JS - always serve fresh
        if not is_safe_static_request_path(request_path):
            self.send_error(404, 'File not found')
            return
        import mimetypes
        path = self.translate_path(request_path)
        if os.path.isdir(path):
            path = os.path.join(path, 'index.html')
        try:
            with open(path, 'rb') as f:
                content = f.read()
            ctype = mimetypes.guess_type(path)[0] or 'application/octet-stream'
            self.send_response(200)
            self.send_header('Content-type', ctype)
            # JSON / HTML stay fresh; hashed JS/CSS can be cached briefly
            # JSON / HTML stay fresh; versioned (?v=) JS/CSS/fonts/images are
            # immutable - cache a year. Unversioned statics stay no-store so
            # edits are picked up without a manual hard-refresh.
            lower_path = path.lower().replace('\\', '/')
            is_fresh_payload = (
                lower_path.endswith(('.json',))
                or lower_path.endswith('/index.html')
                or lower_path.endswith('.html')
            )
            is_cacheable_static = lower_path.endswith(
                ('.js', '.css', '.woff', '.woff2', '.ttf', '.png', '.jpg', '.svg', '.ico')
            )
            has_version_tag = bool(parse_qs(urlparse(self.path).query).get('v'))
            if is_fresh_payload or not (is_cacheable_static and has_version_tag):
                self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
                self.send_header('Pragma', 'no-cache')
            else:
                self.send_header('Cache-Control', 'public, max-age=31536000, immutable')
            accept_encoding = self.headers.get('Accept-Encoding', '') if hasattr(self, 'headers') and self.headers else ''
            if 'gzip' in accept_encoding and len(content) > 1024:
                compressed = gzip.compress(content, compresslevel=6)
                self.send_header('Content-Encoding', 'gzip')
                self.send_header('Content-Length', str(len(compressed)))
                self.end_headers()
                self.wfile.write(compressed)
            else:
                self.send_header('Content-Length', str(len(content)))
                self.end_headers()
                self.wfile.write(content)
        except FileNotFoundError:
            self.send_error(404, 'File not found')
        except Exception:
            self.send_error(500, 'Internal server error')

def open_browser(url, delay=0.8):
    """Open the dashboard in the OS default browser after the server is listening."""
    if os.environ.get("DASHBOARD_NO_BROWSER", "").strip() in {"1", "true", "yes"}:
        return
    time.sleep(delay)
    try:
        webbrowser.open(url, new=0, autoraise=True)
        print(f"[*] Opened {url} in default browser")
    except Exception as exc:
        print(f"[-] Could not open browser: {exc}")

def warmup_market_data_on_start():
    """Force-refresh XTB FX + stock prices as soon as the dashboard process starts."""
    try:
        holdings = load_holdings()
        tickers = [h.get("ticker") for h in holdings if h.get("ticker")]
        print("[*] Refreshing XTB FX and live stock prices...")
        result = warmup_live_market_data(tickers, force=True)
        fx = result.get("fx") or {}
        mid = fx.get("mid") or {}
        src = fx.get("sources") or {}
        print(
            f"[+] FX USD/PLN={mid.get('usd')} ({src.get('usd')}) "
            f"EUR/PLN={mid.get('eur')} ({src.get('eur')})"
        )
        print(f"[+] Stock prices: {result.get('ticker_count', 0)} tickers")
    except Exception as e:
        print(f"[-] Startup market warmup failed: {e}")

def kill_process_on_port(port):
    """Find and kill the process listening on the given port (Windows + Linux)."""
    # Try Windows first
    try:
        result = subprocess.check_output(f"netstat -ano | findstr :{port}", shell=True, text=True)
        for line in result.strip().split("\n"):
            if "LISTENING" in line:
                pid = line.strip().split()[-1]
                if pid and pid != "0" and pid.isdigit():
                    print(f"[*] Found existing process (PID {pid}) on port {port}. Terminating...")
                    subprocess.run(f"taskkill /PID {pid} /F", shell=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    time.sleep(1)
                    return
    except Exception:
        pass
    # Fallback Linux/Unix
    try:
        result = subprocess.run(["fuser", "-k", f"{port}/tcp"], capture_output=True, text=True)
        if result.returncode == 0:
            print(f"[*] Killed process on port {port} (fuser)")
            time.sleep(1)
    except Exception:
        pass

if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))

    os.makedirs(BACKUP_DIR, exist_ok=True)
    kill_process_on_port(PORT)
    # Also allow immediate port reuse
    socketserver.TCPServer.allow_reuse_address = True

    with socketserver.ThreadingTCPServer(("127.0.0.1", PORT), SyncHandler) as httpd:
        print("=" * 60)
        print(f"[*] Dashboard running!")
        print(f"[*] URL: http://localhost:{PORT}")
        print("=" * 60)
        print("Press Ctrl+C to stop.")

        dashboard_url = f"http://localhost:{PORT}"
        threading.Thread(target=open_browser, args=(dashboard_url,), daemon=True).start()
        threading.Thread(target=warmup_market_data_on_start, daemon=True).start()

        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down...")
            httpd.shutdown()
