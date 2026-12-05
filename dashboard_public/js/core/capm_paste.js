/**
 * Parse a pasted Perplexity (or any LLM) CAPM reply into dashboard fields.
 * Tolerates markdown/TSV/HTML tables, citations, Polish/English prose,
 * DASHBOARD_UPDATE blocks, and company names like "Alphabet (GOOGL)".
 */
(function (global) {
    'use strict';

    const STOPWORDS = new Set([
        'THE', 'AND', 'FOR', 'FROM', 'WITH', 'THIS', 'THAT', 'YOUR', 'MY', 'OUR',
        'USD', 'PLN', 'EUR', 'CAPM', 'MRP', 'BETA', 'BETAS', 'WEIGHT', 'WAGA',
        'RETURN', 'ZWROT', 'RISK', 'RATE', 'PREMIA', 'HORIZON', 'HORYZONT',
        'TABLE', 'YES', 'NO', 'HOLD', 'Q1', 'Q2', 'Q3', 'Q4', 'AI', 'US', 'UK',
        'ETF', 'NYSE', 'NASDAQ', 'SPX', 'SPY', 'QQQ', 'TIPS', 'NOTE', 'NOTES',
        'INC', 'CORP', 'COMPANY', 'VS', 'SP', 'YEAR', 'LAT', 'LATA'
    ]);

    const DEFAULT_KNOWN = [
        'GOOG', 'GOOGL', 'GOOGC', 'NVDA', 'PANW', 'PWR', 'LLY', 'CME', 'ANET',
        'SNPS', 'SPGI', 'CI', 'GM', 'AXP', 'MBGL', 'AMZN', 'AVGO', 'MSFT', 'META',
        'TSLA', 'AAPL', 'UNH', 'GILD', 'ZTS', 'PFE', 'CBOE', 'MA', 'V', 'MCO',
        'ICE', 'BRK-B', 'BRK.B', 'NOC', 'EOG', 'MRSH', 'MMC'
    ];

    function toNum(value) {
        if (value == null || value === '') return null;
        let s = String(value)
            .replace(/[\u00a0\u202f\u2007\u2009\u200a]/g, '')
            .replace(/\s/g, '')
            .replace(/\[(?:\d+|citation:[^\]]*)\]/gi, '')
            .replace('%', '')
            .replace(',', '.');
        if (/^x+(\.x+)?$/i.test(s)) return null;
        const n = parseFloat(s);
        return Number.isFinite(n) ? n : null;
    }

    function canonTicker(raw, known) {
        let t = String(raw || '').trim().toUpperCase();
        if (!t) return '';
        t = t.replace(/^[*$`]+|[*$`,:]+$/g, '');
        if (t.endsWith('.US')) t = t.slice(0, -3);
        if (t === 'GOOG' || t === 'GOOGC') t = 'GOOGL';
        if (STOPWORDS.has(t)) return '';
        if (!/^[A-Z]{1,5}(?:[.-][A-Z]{1,2})?$/.test(t)) return '';
        if (known && known.size && !known.has(t) && t.length === 1) return '';
        return t;
    }

    function extractTicker(raw, known) {
        const s = String(raw || '').trim();
        if (!s) return '';
        const paren = s.match(/\(([A-Za-z][A-Za-z.-]{0,8})\)/);
        if (paren) {
            const t = canonTicker(paren[1], known);
            if (t) return t;
        }
        const direct = canonTicker(s, known);
        if (direct) return direct;
        const parts = s.split(/[\s/,]+/);
        for (let i = parts.length - 1; i >= 0; i--) {
            const t = canonTicker(parts[i], known);
            if (t) return t;
        }
        return '';
    }

    function buildKnownSet(extra) {
        const known = new Set(DEFAULT_KNOWN);
        (extra || []).forEach((t) => {
            const c = extractTicker(t, null) || canonTicker(t, null);
            if (c) known.add(c);
        });
        known.add('GOOGL');
        return known;
    }

    function setBeta(out, ticker, beta, known) {
        const t = extractTicker(ticker, known) || canonTicker(ticker, known);
        const b = toNum(beta);
        if (!t || b == null) return;
        if (b < 0.05 || b > 4.5) return;
        out.betas[t] = Math.round(b * 1000) / 1000;
        if (t === 'GOOGL') out.betas.GOOG = out.betas[t];
    }

    function setReturn(out, ticker, ret, known) {
        const t = extractTicker(ticker, known) || canonTicker(ticker, known);
        const r = toNum(ret);
        if (!t || r == null) return;
        if (r < 2 || r > 40) return;
        out.capmReturns[t] = Math.round(r * 100) / 100;
    }

    function lastMatchNum(text, patterns, min, max) {
        let found = null;
        for (const re of patterns) {
            const flags = re.flags.includes('g') ? re.flags : re.flags + 'g';
            const global = new RegExp(re.source, flags);
            let m;
            while ((m = global.exec(text))) {
                const n = toNum(m[1]);
                if (n != null && n >= min && n <= max) found = n;
            }
        }
        return found;
    }

    function splitTableRow(line, sep) {
        if (sep === '\t') {
            return String(line || '').split('\t').map((c) => c.trim()).filter((c, i, arr) => c !== '' || (i > 0 && i < arr.length - 1));
        }
        const raw = String(line || '').split('|');
        const start = raw[0] != null && raw[0].trim() === '' ? 1 : 0;
        const end = raw.length && raw[raw.length - 1].trim() === '' ? raw.length - 1 : raw.length;
        return raw.slice(start, end).map((c) => c.trim());
    }

    function htmlTablesToMarkdown(text) {
        if (!/<table/i.test(text)) return text;
        return String(text).replace(/<table[\s\S]*?<\/table>/gi, (tbl) => {
            const rows = [];
            String(tbl).replace(/<tr[\s\S]*?<\/tr>/gi, (tr) => {
                const cells = [];
                String(tr).replace(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi, (_, c) => {
                    cells.push(String(c).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
                    return '';
                });
                if (cells.length) rows.push('| ' + cells.join(' | ') + ' |');
            });
            return '\n' + rows.join('\n') + '\n';
        }).replace(/<[^>]+>/g, ' ');
    }

    function normalizePaste(text) {
        return htmlTablesToMarkdown(String(text || ''))
            .replace(/\r\n/g, '\n')
            .replace(/\[\d+\]/g, '')
            .replace(/\[citation:[^\]]*\]/gi, '')
            .replace(/[\u00a0\u202f\u2007\u2009\u200a]/g, ' ')
            .replace(/[–—]/g, '-')
            .replace(/[“”„]/g, '"');
    }

    function parseTableBlock(lines, startIdx, sep, out, known) {
        const header = lines[startIdx];
        const heads = splitTableRow(header, sep).map((h) => h.toLowerCase());
        if (heads.length < 2) return startIdx;
        const betaIdx = heads.findIndex((h) => /\bbeta\b|\bβ\b/.test(h));
        const tickerIdx = heads.findIndex((h) => /ticker|symbol|sp[oó]łka|name|company/.test(h));
        const capmIdx = heads.findIndex((h) => /capm|oczekiw|expected|e\(r/.test(h));
        if (betaIdx < 0 && tickerIdx < 0) return startIdx;
        let j = startIdx + 1;
        if (j < lines.length && /^\s*\|?\s*[-:| ]+\s*$/.test(lines[j])) j++;
        for (; j < lines.length; j++) {
            const line = lines[j];
            if (sep === '|') {
                if (!line.includes('|')) break;
            } else if (!line.includes('\t')) {
                break;
            }
            const cols = splitTableRow(line, sep);
            if (cols.length < 2) continue;
            const ticker = tickerIdx >= 0 ? cols[tickerIdx] : cols[0];
            if (betaIdx >= 0 && cols[betaIdx] != null) setBeta(out, ticker, cols[betaIdx], known);
            if (capmIdx >= 0 && cols[capmIdx] != null) setReturn(out, ticker, cols[capmIdx], known);
            if (betaIdx < 0) {
                cols.slice(1).forEach((c) => setBeta(out, ticker, c, known));
            }
        }
        return j - 1;
    }

    function parseMarkdownTables(text, out, known) {
        const lines = text.split(/\n/);
        for (let i = 0; i < lines.length; i++) {
            if (lines[i].includes('|')) i = parseTableBlock(lines, i, '|', out, known);
        }
    }

    function parseTsvTables(text, out, known) {
        const lines = text.split(/\n/);
        for (let i = 0; i < lines.length; i++) {
            if (!lines[i].includes('\t') || lines[i].includes('|')) continue;
            i = parseTableBlock(lines, i, '\t', out, known);
        }
    }

    function parseLabeledBetas(text, out, known) {
        const lines = String(text || '').split(/\n/);
        const patterns = [
            /^\s*[-*]?\s*(?:\d+[.)]\s*)?`?([A-Za-z][A-Za-z.-]{0,6}|\([^)]{2,12}\)|[A-Za-z].{0,40}\([A-Za-z][A-Za-z.-]{0,6}\))`?[ \t]*[:|-][ \t]*(?:waga[^,\n]*,[ \t]*)?(?:Beta|β)[ \t]*[:=]?[ \t]*(-?\d+[.,]\d+)/i,
            /^\s*[-*]?\s*`?([A-Za-z][A-Za-z.-]{0,6})`?[ \t]+beta[ \t]*[:=]?[ \t]*(-?\d+[.,]\d+)/i
        ];
        const prose = /beta(?:[ \t]+of)?[ \t]+`?([A-Za-z][A-Za-z.-]{0,6})`?[ \t]*(?:is|=|:)?[ \t]*(-?\d+[.,]\d+)/gi;
        lines.forEach((line) => {
            for (const re of patterns) {
                const m = re.exec(line);
                if (m) setBeta(out, m[1], m[2], known);
            }
        });
        let m;
        while ((m = prose.exec(text))) {
            setBeta(out, m[1], m[2], known);
        }
    }

    function parseBetasBlock(text, out, known) {
        const lines = String(text || '').split(/\n/);
        let inBlock = false;
        lines.forEach((line) => {
            if (/^\s*(?:BETAS?|BETY)\s*:?\s*$/i.test(line)) {
                inBlock = true;
                return;
            }
            if (inBlock && /^\s*(?:HORYZONT|HORIZON|KWARTA|DASHBOARD|===|###|##)/i.test(line)) {
                inBlock = false;
            }
            const m = /^\s*[-*]?\s*`?([A-Za-z][A-Za-z.-]{0,6})`?[ \t]*[:=][ \t]*(-?\d+[.,]\d+)/.exec(line);
            if (!m) return;
            const t = extractTicker(m[1], known);
            const n = toNum(m[2]);
            if (!t || n == null) return;
            if (inBlock || (known.has(t) && n >= 0.05 && n <= 4.5)) {
                setBeta(out, t, n, known);
            }
        });
    }

    function parseKnownTickerLines(text, out, known) {
        String(text || '').split(/\n/).forEach((line) => {
            const m = /^\s*(?:[-*]|\d+[.)])?\s*`?([A-Za-z][A-Za-z.-]{0,6})`?\b/.exec(line);
            if (!m) return;
            const t = extractTicker(m[1], known);
            if (!t || !known.has(t)) return;
            const labeled = /(?:beta|β)[ \t]*[:=]?[ \t]*(-?\d+[.,]\d+)/i.exec(line);
            if (labeled) {
                setBeta(out, t, labeled[1], known);
                return;
            }
            const re = /(-?\d+[.,]\d+)\s*(%)?/g;
            let num;
            const bare = [];
            while ((num = re.exec(line))) {
                const n = toNum(num[1]);
                if (n == null) continue;
                if (!num[2] && n >= 0.05 && n <= 4.5) bare.push(n);
            }
            if (bare.length === 1) setBeta(out, t, bare[0], known);
        });
    }

    function parseHorizons(text, out) {
        const patterns = [
            /(^|\n)[ \t]*(5|10|15)[ \t]*(?:lat|lata|years?|y)[ \t]*[:=][ \t]*(-?\d+[.,]\d+)[ \t]*%/gi,
            /(^|\n)[ \t]*(5|10|15)[-\s]*(?:year|lat|lata)[ \t]*(?:horizon|horyzont)?[ \t]*[:=][ \t]*(-?\d+[.,]\d+)[ \t]*%/gi
        ];
        patterns.forEach((re) => {
            let m;
            while ((m = re.exec(text))) {
                const yrs = m[2];
                const n = toNum(m[3]);
                if (n != null && n >= 2 && n <= 25) out.horizons[yrs] = Math.round(n * 100) / 100;
            }
        });
    }

    function backOutBetas(out) {
        const rf = out.rf;
        const mrp = out.mrp;
        if (rf == null || mrp == null || mrp === 0) return;
        Object.keys(out.capmReturns).forEach((t) => {
            if (out.betas[t] != null) return;
            const beta = (out.capmReturns[t] - rf) / mrp;
            setBeta(out, t, beta, null);
        });
    }

    function parseMacros(text, out) {
        const rf = lastMatchNum(text, [
            /(?:Rf|R_f|risk[-\s]?free(?:\s+rate)?|stopa wolna(?: od ryzyka)?|US Treasury(?:\s*10Y)?|10[-\s]?year[\s\S]{0,20}?Treasury(?: yield)?)[\s\S]{0,160}?(\d+[.,]\d+|\d+)\s*(?:%|percent|proc)/i,
            /(?:Treasury yield)[\s\S]{0,80}?(\d+[.,]\d+|\d+)\s*(?:%|percent|proc)/i,
            /(?:^|\n)\s*\*{0,2}Rf\*{0,2}\s*[:=]\s*(\d+[.,]\d+|\d+)\s*%/i
        ], 2.0, 8.0);
        if (rf != null) out.rf = rf;

        const mrp = lastMatchNum(text, [
            /(?:MRP|equity risk premium|implied ERP|market(?: risk)? premium|premia rynkowa(?: za ryzyko(?: akcji)?)?)[\s\S]{0,160}?(\d+[.,]\d+|\d+)\s*(?:%|percent|proc)/i,
            /(?:^|\n)\s*\*{0,2}MRP\*{0,2}\s*[:=]\s*(\d+[.,]\d+|\d+)\s*%/i
        ], 2.0, 10.0);
        if (mrp != null) out.mrp = mrp;

        const wb = lastMatchNum(text, [
            /(?:weighted(?:\s+portfolio)?\s+beta|wa[żz]ona beta(?: portfela)?|Weighted_beta)[\s\S]{0,80}?(\d+[.,]\d+)/i
        ], 0.2, 3.5);
        if (wb != null) out.weightedBeta = wb;

        const pc = lastMatchNum(text, [
            /(?:portfolio(?:\s+weighted)?\s+CAPM|nominalny CAPM(?: portfela)?|Portfolio_CAPM)[\s\S]{0,80}?(\d+[.,]\d+)\s*%/i,
            /(?:implied|implying)\s+CAPM[\s\S]{0,40}?(\d+[.,]\d+)\s*%/i
        ], 4.0, 25.0);
        if (pc != null) out.portfolioCapm = pc;
    }

    function parseBody(text, out, known) {
        parseMacros(text, out);
        parseMarkdownTables(text, out, known);
        parseTsvTables(text, out, known);
        parseLabeledBetas(text, out, known);
        parseBetasBlock(text, out, known);
        parseKnownTickerLines(text, out, known);
        parseHorizons(text, out);
        backOutBetas(out);
    }

    function parseCapmPaste(text, opts) {
        const raw = normalizePaste(text);
        const known = buildKnownSet(opts && opts.knownTickers);
        const out = {
            rf: null,
            mrp: null,
            weightedBeta: null,
            portfolioCapm: null,
            betas: {},
            capmReturns: {},
            horizons: {}
        };
        if (!raw.trim()) return out;

        parseBody(raw, out, known);

        const dash = raw.match(/DASHBOARD_UPDATE[\s\S]*$/i);
        if (dash && dash[0].length > 20) {
            parseBody(dash[0], out, known);
        }

        return out;
    }

    function summarizeParse(parsed) {
        const betaCount = Object.keys(parsed.betas || {}).filter((t) => t !== 'GOOG').length;
        const parts = [];
        if (parsed.rf != null) parts.push(`Rf ${parsed.rf.toFixed(2)}%`);
        if (parsed.mrp != null) parts.push(`MRP ${parsed.mrp.toFixed(2)}%`);
        if (betaCount) parts.push(`${betaCount} bet`);
        const hz = Object.keys(parsed.horizons || {});
        if (hz.length) parts.push(`horyzonty ${hz.join('/')}`);
        return {
            betaCount,
            horizonCount: hz.length,
            hasMacro: parsed.rf != null || parsed.mrp != null,
            ok: betaCount > 0 || parsed.rf != null || parsed.mrp != null || hz.length > 0,
            label: parts.join(', ')
        };
    }

    global.DashboardCapmPaste = {
        parseCapmPaste,
        summarizeParse,
        canonTicker,
        extractTicker,
        DEFAULT_KNOWN
    };
})(typeof window !== 'undefined' ? window : globalThis);
