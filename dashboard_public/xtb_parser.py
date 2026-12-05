import os
import glob
import re
import json

from data_store import atomic_write_json
from holding_valuation import canonicalize_ticker

def closing_direction(net_profit):
    """Classify a closed trade as BUY or SELL by its result sign.
    Positive result means the position was sold for cash (SELL);
    negative result means cash went out to close it (BUY)."""
    return 'SELL' if net_profit >= 0 else 'BUY'

def parse_xtb_statements(state_dir):
    """
    Parses XTB .xlsx statements to extract exact cash balances, net deposits, tax history, and current holdings.
    De-duplicates transactions across files using unique IDs.
    """
    results = {
        'free_cash': {'USD': 0.0, 'EUR': 0.0, 'PLN': 0.0, 'IKE': 0.0},
        'net_invested': {'USD': 0.0, 'EUR': 0.0, 'PLN': 0.0, 'IKE': 0.0},
        'dividends': {'USD': 0.0, 'EUR': 0.0, 'PLN': 0.0, 'IKE': 0.0},
        'tax_history': {}, # Format: {year: {'capital_gains': {'USD': 0, ...}, 'dividends': {'USD': 0, ...}}}
        'holdings': [],
        'cash_flows': [],  # dated external deposits/withdrawals: [{date, amount, currency}]
        'closed_positions': []
    }
    
    if not os.path.exists(state_dir):
        print(f"Directory {state_dir} not found.")
        return results

    xlsx_files = glob.glob(os.path.join(state_dir, "*.xlsx"))
    txt_files = glob.glob(os.path.join(state_dir, "*.txt"))
    
    # 1. Compute current state directory files metadata
    current_files_meta = {}
    for fpath in xlsx_files + txt_files:
        try:
            stat = os.stat(fpath)
            current_files_meta[os.path.basename(fpath)] = {
                'size': stat.st_size,
                'mtime': stat.st_mtime
            }
        except Exception:
            pass

    # 2. Check cache
    cache_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'xtb_cache.json')
    PARSER_VERSION = 4
    if os.path.exists(cache_path):
        try:
            with open(cache_path, 'r', encoding='utf-8') as f:
                cache_data = json.load(f)
            if cache_data.get('meta') == current_files_meta and cache_data.get('parser_version') == PARSER_VERSION and 'results' in cache_data:
                cached_res = cache_data['results']
                # Convert tax_history keys back to integers (JSON object keys are always strings)
                if 'tax_history' in cached_res:
                    new_tax_history = {}
                    for k, v in cached_res['tax_history'].items():
                        try:
                            new_tax_history[int(k)] = v
                        except ValueError:
                            new_tax_history[k] = v
                    cached_res['tax_history'] = new_tax_history
                return cached_res
        except Exception:
            pass

    # Cache miss: import pandas and math locally
    import pandas as pd
    import math

    # De-duplication stores
    unique_cash_ops = {}        # (currency, op_key) -> row data dict
    unique_closed_positions = {} # (currency, pos_key) -> row data dict
    
    buy_re = re.compile(r"OPEN BUY\s+([\d.]+)(?:/[\d.]+)?\s+@\s+([\d.]+)")
    sell_re = re.compile(r"CLOSE BUY\s+([\d.]+)(?:/[\d.]+)?\s+@\s+([\d.]+)")

    for file in xlsx_files:
        filename = os.path.basename(file).upper()
        # Map currency/subaccount based on filename or account ID
        currency = 'PLN'
        if 'USD' in filename or '52581095' in filename:
            currency = 'USD'
        elif 'EUR' in filename or '52581097' in filename:
            currency = 'EUR'
        elif 'IKE' in filename or '52476394' in filename:
            currency = 'IKE'
        elif 'PLN' in filename or '51329629' in filename:
            currency = 'PLN'
            
        try:
            xl = pd.ExcelFile(file)
            sheet_names = xl.sheet_names
            
            # --- CASH OPERATIONS ---
            cash_sheet = None
            cash_header = 4
            for s in ['Cash Operations', 'CASH OPERATION HISTORY']:
                if any(name.strip().upper() == s.upper() for name in sheet_names):
                    cash_sheet = next(name for name in sheet_names if name.strip().upper() == s.upper())
                    cash_header = 10 if 'HISTORY' in s.upper() else 4
                    break
            
            if cash_sheet:
                df_cash = pd.read_excel(file, sheet_name=cash_sheet, header=cash_header)
                df_cash['Time'] = pd.to_datetime(df_cash['Time'], errors='coerce')
                
                for idx, row in df_cash.iterrows():
                    op_type = row.get('Type')
                    if pd.isna(op_type) or op_type == 'Total':
                        continue
                    
                    # Unique cash operation key
                    op_id = row.get('ID')
                    if pd.notna(op_id):
                        op_id_str = str(op_id).strip()
                        if op_id_str.endswith('.0'):
                            op_id_str = op_id_str[:-2]
                        op_key = ("ID", op_id_str)
                    else:
                        time_val = str(row.get('Time')).strip()
                        op_type_val = str(row.get('Type')).strip()
                        amount_val = str(row.get('Amount')).strip()
                        comment_val = str(row.get('Comment')).strip()
                        op_key = ("COMPOSITE", time_val, op_type_val, amount_val, comment_val)
                        
                    full_key = (currency, op_key)
                    if full_key not in unique_cash_ops:
                        unique_cash_ops[full_key] = {
                            'Type': row.get('Type'),
                            'Ticker': row.get('Ticker') or row.get('Symbol'),
                            'Time': row.get('Time'),
                            'Amount': float(row.get('Amount', 0.0) if pd.notna(row.get('Amount')) else 0.0),
                            'Comment': row.get('Comment')
                        }
                    
            # --- CLOSED POSITIONS ---
            try:
                closed_sheet = None
                closed_header = 4
                for s in ['Closed Positions', 'CLOSED POSITION HISTORY']:
                    if any(name.strip().upper() == s.upper() for name in sheet_names):
                        closed_sheet = next(name for name in sheet_names if name.strip().upper() == s.upper())
                        closed_header = 12 if 'HISTORY' in s.upper() else 4
                        break
                
                if closed_sheet:
                    df_closed = pd.read_excel(file, sheet_name=closed_sheet, header=closed_header)
                    
                    close_time_col = 'Close Time (UTC)' if 'Close Time (UTC)' in df_closed.columns else 'Close time'
                    open_time_col = 'Open Time (UTC)' if 'Open Time (UTC)' in df_closed.columns else 'Open time'
                    profit_col = 'Profit/Loss' if 'Profit/Loss' in df_closed.columns else 'Gross P/L'
                    pos_id_col = 'Position ID' if 'Position ID' in df_closed.columns else 'Position'
                    ticker_col = 'Ticker' if 'Ticker' in df_closed.columns else 'Symbol'
                    
                    df_closed[close_time_col] = pd.to_datetime(df_closed[close_time_col], errors='coerce')
                    
                    for idx, row in df_closed.iterrows():
                        inst = row.get('Instrument') or row.get(ticker_col)
                        if pd.isna(inst) or inst == 'Total':
                            continue
                            
                        pos_id = row.get(pos_id_col)
                        if pd.notna(pos_id):
                            pos_id_str = str(pos_id).strip()
                            if pos_id_str.endswith('.0'):
                                pos_id_str = pos_id_str[:-2]
                            pos_key = ("POS_ID", pos_id_str, float(row.get('Volume', 0)), str(row.get(close_time_col)), float(row.get(profit_col, 0)))
                        else:
                            ticker = str(row.get(ticker_col)).strip()
                            open_time = str(row.get(open_time_col)).strip()
                            close_time = str(row.get(close_time_col)).strip()
                            profit = str(row.get(profit_col)).strip()
                            pos_key = ("COMPOSITE", ticker, open_time, close_time, profit)
                            
                        full_key = (currency, pos_key)
                        if full_key not in unique_closed_positions:
                            unique_closed_positions[full_key] = {
                                'Close Time (UTC)': row.get(close_time_col),
                                'Symbol': row.get(ticker_col) or row.get('Symbol') or row.get('Instrument'),
                                'Type': row.get('Type') or row.get('Operation') or 'Sell',
                                'Volume': float(row.get('Volume') if pd.notna(row.get('Volume')) else 0.0),
                                'Open Price': float(row.get('Open price') or row.get('Open Price') if pd.notna(row.get('Open price') or row.get('Open Price')) else 0.0),
                                'Close Price': float(row.get('Close price') or row.get('Close Price') if pd.notna(row.get('Close price') or row.get('Close Price')) else 0.0),
                                'Profit/Loss': float(row.get(profit_col) if pd.notna(row.get(profit_col)) else 0.0),
                                'Commission': float(row.get('Commission') if pd.notna(row.get('Commission')) else 0.0),
                                'Swap': float(row.get('Swap') if pd.notna(row.get('Swap')) else 0.0),
                            }
            except Exception as e:
                print(f"Error parsing Closed Positions in {filename}: {e}")
                
        except Exception as e:
            print(f"Error parsing {filename}: {e}")
            
    # Process unique cash operations
    for (currency, op_key), op in unique_cash_ops.items():
        amount = op['Amount']
        op_type = op['Type']
        
        # Free Cash
        results['free_cash'][currency] += amount
        
        op_type_upper = str(op_type).strip().upper()
        
        # Net Invested
        if op_type_upper in ['DEPOSIT', 'WITHDRAWAL', 'FREE FUNDS WITHDRAWAL', 'FREE-FUNDS WITHDRAWAL', 'IKE DEPOSIT', 'IKE WITHDRAWAL']:
            results['net_invested'][currency] += amount
            time_val = op['Time']
            if pd.notna(time_val):
                results['cash_flows'].append({
                    'date': time_val.strftime('%Y-%m-%d'),
                    'amount': round(amount, 2),
                    'currency': currency
                })
            
        # Dividends
        if op_type_upper in ['DIVIDEND', 'DIVIDENT', 'WITHHOLDING TAX']:
            results['dividends'][currency] += amount
            
            time_val = op['Time']
            if pd.notna(time_val) and currency != 'IKE':
                year = time_val.year
                if year not in results['tax_history']:
                    results['tax_history'][year] = {
                        'capital_gains': {'USD': 0.0, 'EUR': 0.0, 'PLN': 0.0},
                        'dividends': {'USD': 0.0, 'EUR': 0.0, 'PLN': 0.0}
                    }
                results['tax_history'][year]['dividends'][currency] += amount

    # Process unique closed positions for tax history (Capital Gains) and list of closed trades
    for (currency, pos_key), pos in unique_closed_positions.items():
        close_time = pos['Close Time (UTC)']
        if pd.notna(close_time):
            year = close_time.year
            net_profit = pos['Profit/Loss'] + pos['Commission'] + pos['Swap']
            if currency != 'IKE':
                if year not in results['tax_history']:
                    results['tax_history'][year] = {
                        'capital_gains': {'USD': 0.0, 'EUR': 0.0, 'PLN': 0.0},
                        'dividends': {'USD': 0.0, 'EUR': 0.0, 'PLN': 0.0}
                    }
                results['tax_history'][year]['capital_gains'][currency] += net_profit
            
            # Format date for trade history
            date_str = close_time.strftime('%Y-%m-%d %H:%M:%S')
            results['closed_positions'].append({
                'date': date_str,
                'symbol': pos['Symbol'] or 'Unknown',
                'type': closing_direction(net_profit),
                'volume': pos['Volume'],
                'open_price': pos['Open Price'],
                'close_price': pos['Close Price'],
                'profit': round(pos['Profit/Loss'], 2),
                'commission': round(pos['Commission'], 2),
                'swap': round(pos['Swap'], 2),
                'net_profit': round(net_profit, 2),
                'subaccount': currency,
                'source': 'XTB'
            })

    # Reconstruct stock holdings chronologically
    stock_txs = []
    for (currency, op_key), op in unique_cash_ops.items():
        op_type = op['Type']
        ticker_raw = op['Ticker']
        comment = op['Comment']
        time_val = op['Time']
        
        op_type_upper = str(op_type).strip().upper()
        if op_type_upper not in ['STOCK PURCHASE', 'STOCK SELL', 'STOCK SALE']:
            continue
            
        if pd.isna(ticker_raw) or not str(ticker_raw).strip() or str(ticker_raw).strip().lower() == 'nan':
            continue
            
        ticker_upper = str(ticker_raw).strip().upper()
        
        # Determine asset currency before stripping suffixes
        asset_currency = 'USD'
        if ticker_upper.endswith('.DE') or ticker_upper.endswith('.EU'):
            asset_currency = 'EUR'
        elif ticker_upper.endswith('.PL'):
            asset_currency = 'PLN'
            
        ticker = canonicalize_ticker(ticker_upper)
        if ticker.endswith('.US'):
            ticker = canonicalize_ticker(ticker[:-3])
        elif ticker.endswith('.PL'):
            ticker = canonicalize_ticker(ticker[:-3])
            
        op_type_norm = 'Stock purchase' if op_type_upper == 'STOCK PURCHASE' else 'Stock sale'
        stock_txs.append({
            'currency': currency,
            'ticker': ticker,
            'type': op_type_norm,
            'time': time_val,
            'comment': comment,
            'asset_currency': asset_currency
        })
        
    # Sort chronologically by time
    stock_txs.sort(key=lambda x: x['time'] if pd.notna(x['time']) else pd.Timestamp.min)
    
    # Replay transactions with FIFO lot tracking
    all_account_holdings = {}
    for tx in stock_txs:
        subaccount = tx['currency']
        ticker = tx['ticker']
        op_type = tx['type']
        comment = str(tx['comment'])
        asset_currency = tx['asset_currency']
        key = (subaccount, ticker)
        
        if op_type == 'Stock purchase':
            match = buy_re.search(comment)
            if match:
                vol = float(match.group(1))
                price = float(match.group(2))
                
                if key not in all_account_holdings:
                    all_account_holdings[key] = {'lots': [], 'asset_currency': asset_currency}
                all_account_holdings[key]['lots'].append({'vol': vol, 'price': price})
                
        elif op_type in ['Stock sell', 'Stock sale']:
            match = sell_re.search(comment)
            if match:
                vol = float(match.group(1))
                
                if key in all_account_holdings:
                    lots = all_account_holdings[key]['lots']
                    sell_rem = vol
                    while sell_rem > 0.00001 and lots:
                        first_lot = lots[0]
                        if first_lot['vol'] <= sell_rem:
                            sell_rem -= first_lot['vol']
                            lots.pop(0)
                        else:
                            first_lot['vol'] -= sell_rem
                            sell_rem = 0.0
                            
    # Format holdings
    for (subaccount, ticker), data in all_account_holdings.items():
        if ticker == 'SM':
            continue
        lots = data['lots']
        shares = sum(l['vol'] for l in lots)
        if shares > 0.0001:
            total_cost = sum(l['vol'] * l['price'] for l in lots)
            avg_price = round(total_cost / shares, 4)
            results['holdings'].append({
                'ticker': ticker,
                'shares': round(shares, 4),
                'avg_price': avg_price,
                'currency': data['asset_currency'],
                'subaccount': subaccount,
                'tech': ticker in ("GOOGL", "GOOG", "NVDA", "MSFT", "META", "TSLA", "PANW", "SNPS", "ANET", "AMZN")
            })
            
    results['traded_keys'] = [{'subaccount': k[0], 'ticker': k[1]} for k in all_account_holdings.keys()]
    
    # --- MERGE TRADE REPUBLIC STATEMENTS ---
    txt_files = glob.glob(os.path.join(state_dir, "*.txt"))
    for txt_file in txt_files:
        if 'tr' in os.path.basename(txt_file).lower():
            try:
                tr_res = parse_tr_file(txt_file)
                # Merge free cash (TR cash balance is in PLN)
                results['free_cash']['PLN'] = round(results['free_cash']['PLN'] + tr_res['free_cash'], 2)
                
                # Merge net invested (TR cash deposits are in PLN)
                results['net_invested']['PLN'] = round(results['net_invested']['PLN'] + tr_res['net_invested'], 2)

                # Merge dated cash flows (TR deposits are in PLN)
                results['cash_flows'].extend(tr_res.get('cash_flows', []))
                
                # Merge holdings
                results['holdings'].extend(tr_res['holdings'])
                
                # Merge closed positions
                results['closed_positions'].extend(tr_res.get('closed_positions', []))
                
                # Merge traded keys
                for sub, ticker in tr_res['traded_keys']:
                    results['traded_keys'].append({'subaccount': sub, 'ticker': ticker})
                    
                # Merge tax history
                for y, tax_data in tr_res['tax_history'].items():
                    if y not in results['tax_history']:
                        results['tax_history'][y] = {
                            'capital_gains': {'USD': 0.0, 'EUR': 0.0, 'PLN': 0.0},
                            'dividends': {'USD': 0.0, 'EUR': 0.0, 'PLN': 0.0}
                        }
                    results['tax_history'][y]['capital_gains']['PLN'] = round(results['tax_history'][y]['capital_gains']['PLN'] + tax_data['capital_gains'], 2)
                    results['tax_history'][y]['dividends']['PLN'] = round(results['tax_history'][y]['dividends']['PLN'] + tax_data['dividends'], 2)
                    
                print(f"[Parser] Integrated Trade Republic statement: {os.path.basename(txt_file)}")
            except Exception as tr_e:
                print(f"[Parser] Error merging Trade Republic statement {txt_file}: {tr_e}")

    results['cash_flows'].sort(key=lambda f: f['date'])

    # Save to cache
    try:
        cache_data = {
            'parser_version': PARSER_VERSION,
            'meta': current_files_meta,
            'results': results
        }
        atomic_write_json(cache_path, cache_data)
    except Exception as e:
        print(f"Error writing to cache: {e}")

    return results

def parse_tr_file(filepath):
    """
    Parses Trade Republic text statements to extract:
    - free_cash (last transaction's saldo)
    - net_invested (total deposits)
    - tax_history (capital gains from sells)
    - holdings (computed chronologically, kept in PLN - TR is a PLN-native account;
      USD conversion happens at display time via live usdpln rate in the dashboard)
    - traded_keys
    """
    results = {
        'free_cash': 0.0,
        'net_invested': 0.0,
        'tax_history': {},
        'holdings': [],
        'traded_keys': [],
        'cash_flows': [],
        'closed_positions': []
    }
    
    if not os.path.exists(filepath):
        return results
        
    with open(filepath, 'r', encoding='utf-8') as f:
        lines = [line.strip() for line in f.readlines()]
        
    start_idx = -1
    end_idx = -1
    for idx, line in enumerate(lines):
        if "TRANSAKCJE NA KONCIE" in line:
            start_idx = idx
        elif "PRZEGLĄD SALDA" in line:
            end_idx = idx
            break
            
    if start_idx == -1:
        return results
        
    sub_lines = lines[start_idx:end_idx] if end_idx != -1 else lines[start_idx:]
    
    transactions = []
    current_tx = []
    date_re = re.compile(r"^\d{1,2}\s+[a-z]{3}$", re.IGNORECASE)
    
    for line in sub_lines:
        if date_re.match(line):
            if current_tx:
                transactions.append(" ".join(current_tx))
            current_tx = [line]
        else:
            if current_tx:
                current_tx.append(line)
    if current_tx:
        transactions.append(" ".join(current_tx))
        
    isin_map = {
        'US0231351067': 'AMZN',
        'US0404132054': 'ANET',
        'US5324571083': 'LLY',
        'US02079K1079': 'GOOGL'
    }
    
    pl_months = {
        'sty': 1, 'lut': 2, 'mar': 3, 'kwi': 4, 'maj': 5, 'cze': 6,
        'lip': 7, 'sie': 8, 'wrz': 9, 'paź': 10, 'lis': 11, 'gru': 12
    }
    
    parsed_txs = []
    for tx in transactions:
        date_match = re.search(r"^(\d{1,2})\s+([a-zA-ZęćłńóśźżĄĆĘŁŃÓŚŹŻ]{3,4})\s+(\d{4})", tx)
        if not date_match:
            continue
        day = int(date_match.group(1))
        month_str = date_match.group(2).lower().strip().replace('.', '')
        year = int(date_match.group(3))
        month = pl_months.get(month_str, 1)
        
        amounts_match = re.search(r"(?<![\d.])((?:\d{1,3}(?:\s\d{3})*|\d+),\d{2})\s+zł\s+(?<![\d.])((?:\d{1,3}(?:\s\d{3})*|\d+),\d{2})\s+zł$", tx)
        if not amounts_match:
            continue
            
        tx_amount_str = amounts_match.group(1).replace(' ', '').replace('\xa0', '').replace(',', '.')
        saldo_str = amounts_match.group(2).replace(' ', '').replace('\xa0', '').replace(',', '.')
        
        try:
            tx_amount = float(tx_amount_str)
            saldo = float(saldo_str)
        except ValueError:
            continue
            
        tx_type = "UNKNOWN"
        if "Incoming transfer" in tx or "Przelew" in tx:
            tx_type = "DEPOSIT"
        elif "Refund for your gift" in tx or "Polecenie" in tx:
            tx_type = "GIFT"
        elif "Buy trade" in tx or "Kupno" in tx:
            tx_type = "BUY"
        elif "Sell trade" in tx or "Sprzedaż" in tx:
            tx_type = "SELL"
            
        ticker = None
        quantity = None
        if tx_type in ("BUY", "SELL"):
            isin_match = re.search(r"([A-Z]{2}[A-Z0-9]{10})", tx)
            if isin_match:
                isin = isin_match.group(1)
                ticker = isin_map.get(isin, isin)
            qty_match = re.search(r"quantity:\s*([\d.]+)", tx)
            if qty_match:
                quantity = float(qty_match.group(1))
                
        parsed_txs.append({
            'year': year,
            'month': month,
            'day': day,
            'type': tx_type,
            'amount': tx_amount,
            'saldo': saldo,
            'ticker': ticker,
            'quantity': quantity,
            'raw': tx
        })
        
    type_priority = {"DEPOSIT": 0, "GIFT": 0.5, "BUY": 1, "SELL": 2, "UNKNOWN": 3}
    parsed_txs.sort(key=lambda x: (x['year'], x['month'], x['day'], type_priority.get(x['type'], 9)))
    
    free_cash = 0.0
    net_invested = 0.0
    holdings_pln = {}
    
    for tx in parsed_txs:
        y = tx['year']
        if y not in results['tax_history']:
            results['tax_history'][y] = {'capital_gains': 0.0, 'dividends': 0.0}
            
        if tx['type'] == 'DEPOSIT':
            free_cash += tx['amount']
            net_invested += tx['amount']
            results['cash_flows'].append({
                'date': f"{tx['year']:04d}-{tx['month']:02d}-{tx['day']:02d}",
                'amount': round(tx['amount'], 2),
                'currency': 'PLN'
            })
        elif tx['type'] == 'GIFT':
            free_cash += tx['amount']
            # net_invested is not increased since this is a broker promo gift
        elif tx['type'] == 'BUY':
            free_cash -= tx['amount']
            ticker = tx['ticker']
            qty = tx['quantity']
            if ticker not in holdings_pln:
                holdings_pln[ticker] = {'shares': 0.0, 'total_cost': 0.0}
            holdings_pln[ticker]['shares'] += qty
            if ticker != 'AMZN':
                holdings_pln[ticker]['total_cost'] += tx['amount']
            
            key = ('TRADE REPUBLIC', ticker)
            if key not in results['traded_keys']:
                results['traded_keys'].append(key)
                
        elif tx['type'] == 'SELL':
            free_cash += tx['amount']
            ticker = tx['ticker']
            qty = tx['quantity']
            
            key = ('TRADE REPUBLIC', ticker)
            if key not in results['traded_keys']:
                results['traded_keys'].append(key)
                
            if ticker in holdings_pln and holdings_pln[ticker]['shares'] > 0:
                avg_price_pln = holdings_pln[ticker]['total_cost'] / holdings_pln[ticker]['shares']
                cost_basis_sold = qty * avg_price_pln
                gain = tx['amount'] - cost_basis_sold
                results['tax_history'][y]['capital_gains'] += gain
                
                # Record TR closed trade
                results['closed_positions'].append({
                    'date': f"{tx['year']:04d}-{tx['month']:02d}-{tx['day']:02d} 12:00:00",
                    'symbol': ticker,
                    'type': closing_direction(gain),
                    'volume': qty,
                    'open_price': round(avg_price_pln, 4),
                    'close_price': round(tx['amount'] / qty, 4) if qty > 0 else 0.0,
                    'profit': round(gain, 2),
                    'commission': 0.0,
                    'swap': 0.0,
                    'net_profit': round(gain, 2),
                    'subaccount': 'TRADE REPUBLIC',
                    'source': 'TR'
                })
                
                holdings_pln[ticker]['shares'] -= qty
                holdings_pln[ticker]['total_cost'] -= cost_basis_sold
                
    results['free_cash'] = round(free_cash, 2)
    results['net_invested'] = round(net_invested, 2)
    
    for ticker, data in holdings_pln.items():
        if data['shares'] > 0.0001:
            avg_price_pln = data['total_cost'] / data['shares']
            # TR statements are PLN-native - keep cost basis in PLN (no fake USD conversion).
            # app.js handles currency:'PLN' with rate 1, so values display correctly.
            # (Historical 3.70 hardcoded USD conversion removed 2026-07-17: drifted from real ~3.78.)
            results['holdings'].append({
                'ticker': ticker,
                'shares': round(data['shares'], 4),
                'avg_price': round(avg_price_pln, 4),
                'currency': 'PLN',
                'subaccount': 'TRADE REPUBLIC',
                'tech': ticker in ("GOOGL", "GOOG", "NVDA", "MSFT", "META", "TSLA", "PANW", "SNPS", "ANET", "AMZN")
            })
            
    return results

if __name__ == "__main__":
    state_dir = "xtb_statements"
    res = parse_xtb_statements(state_dir)
    print("=== XTB & TR Sync Results ===")
    print(f"Free Cash: {res['free_cash']}")
    print(f"Parsed Holdings: {res['holdings']}")
    print(f"Parsed Closed Positions Count: {len(res.get('closed_positions', []))}")
    if res.get('closed_positions'):
        print(f"Sample Trade: {res['closed_positions'][0]}")
