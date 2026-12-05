"""Parse the Money Manager HTML export and aggregate by month."""
from html.parser import HTMLParser
import json, sys

class TableParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = []
        self.current_row = []
        self.current_cell = ''
        self.in_td = False
        self.in_tr = False
        self.skip_header = True

    def handle_starttag(self, tag, attrs):
        if tag == 'tr':
            self.in_tr = True
            self.current_row = []
        elif tag == 'td':
            self.in_td = True
            self.current_cell = ''
        elif tag == 'br' and self.in_td:
            self.current_cell += '\n'

    def handle_endtag(self, tag):
        if tag == 'td' and self.in_td:
            self.in_td = False
            self.current_row.append(self.current_cell.strip())
        elif tag == 'tr' and self.in_tr:
            self.in_tr = False
            if self.skip_header:
                self.skip_header = False
            elif len(self.current_row) >= 7:
                self.rows.append(self.current_row)

    def handle_data(self, data):
        if self.in_td:
            self.current_cell += data

# Read the HTML file passed as argument or stdin
html_file = sys.argv[1] if len(sys.argv) > 1 else 'budget_raw.html'
with open(html_file, 'r', encoding='utf-8') as f:
    html = f.read()

parser = TableParser()
parser.feed(html)

# Columns: Date | Account | Category | Subcategory | Note | PLN | Income/Expense | Description | Amount | Currency | Account
months = {}  # key: "YYYY-MM" -> {rain, scholarship, other_income, expenses, income_details, expense_details}

for row in parser.rows:
    date_str = row[0]
    category = row[2]
    pln = float(row[5]) if row[5] else 0
    inc_exp = row[6].strip()

    # Parse date - handle various formats
    # MM/DD/YYYY HH:MM:SS or MM/DD/YYYY
    date_part = date_str.split(' ')[0]
    parts = date_part.split('/')
    if len(parts) == 3:
        month_num = int(parts[0])
        year = int(parts[2])
        key = f"{year}-{month_num:02d}"
    else:
        continue

    if key not in months:
        months[key] = {
            'rain': 0, 'scholarship': 0,
            'other_income': 0, 'expenses': 0,
            'income_items': [], 'expense_items': []
        }

    m = months[key]

    if inc_exp == 'Transfer-Out':
        continue  # Skip transfers between accounts

    note = row[4] if len(row) > 4 else ''
    desc = row[7] if len(row) > 7 else ''
    detail = f"{category}: {pln:.2f} ({note or desc})"

    if inc_exp == 'Income':
        if category == 'Rain':
            m['rain'] += pln
        elif category == 'Scholarship':
            m['scholarship'] += pln
        else:
            m['other_income'] += pln
            m['income_items'].append(detail)
    elif inc_exp == 'Expense':
        m['expenses'] += pln
        m['expense_items'].append(detail)

# Print results sorted by date
print("=" * 80)
print("MONTHLY BUDGET AGGREGATION")
print("=" * 80)

sorted_keys = sorted(months.keys())
js_lines = []
for key in sorted_keys:
    m = months[key]
    total_income = m['rain'] + m['scholarship'] + m['other_income']
    net = total_income - m['expenses']
    print(f"\n{'='*60}")
    print(f"  {key}  |  Rain: {m['rain']:.2f}  |  Scholarship: {m['scholarship']:.2f}")
    print(f"  Other Income: {m['other_income']:.2f}  |  Expenses: {m['expenses']:.2f}")
    print(f"  NET: {net:+.2f}")
    if m['income_items']:
        print(f"  --- Other Income Details ---")
        for item in m['income_items']:
            print(f"    + {item}")
    if m['expense_items']:
        print(f"  --- Expense Details ---")
        for item in m['expense_items']:
            print(f"    - {item}")

    # Describe other income
    # Group income items by category
    cats = {}
    for item in m['income_items']:
        cat = item.split(':')[0]
        cats[cat] = cats.get(cat, 0) + 1
    desc_str = '+'.join(cats.keys()) if cats else ''

    js_lines.append(
        f"            '{key}': {{ renta: {m['rain']}, stypendium: {m['scholarship']}, "
        f"otherIncome: {round(m['other_income'], 2)}, "
        f"otherDesc: '{desc_str}', expenses: {round(m['expenses'], 2)} }},"
    )

with open("parsed_history.js", "w", encoding="utf-8") as out_f:
    for line in js_lines:
        out_f.write(line + "\n")
print("Saved to parsed_history.js")
