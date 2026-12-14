/* Budget: reading statement files (PDF, CSV, OFX/QFX) into purchases.
   Everything happens in the browser; the file itself is never uploaded or saved.
   Each row: { date: 'YYYY-MM-DD', description, amount, kind: 'purchase'|'refund'|'payment', fingerprint }
   amount > 0 is spending; amount < 0 is a refund or credit. */
(function (root) {
  'use strict';

  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const PAYMENT_RE = /\b(payment|autopay|auto[- ]?pay|thank you|pymt|ach\s+pmt|online\s+pmt|epayment|e-payment)\b/i;
  const SUMMARY_RE = /\b(new balance|previous balance|statement balance|minimum payment|payment due|credit limit|available credit|total (fees|interest|purchases|payments|credits|balance)|balance transfer limit|year-to-date|ytd)\b/i;

  const pad = n => String(n).padStart(2, '0');
  const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const tidy = s => String(s || '').replace(/\s+/g, ' ').trim();
  const fullYear = y => (y < 100 ? 2000 + y : y);

  function validDate(y, m, d) {
    if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1990 && y <= 2100)) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }

  // "$1,234.56", "-12.00", "(12.00)", "12.00 CR", "12.00-" -> number (negative for credits)
  function parseMoney(text) {
    let t = tidy(text).replace(/\u2212/g, '-');
    if (!t) return NaN;
    let neg = false;
    const flip = () => { neg = !neg; return ''; };
    if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1).trim(); }
    if (/\s*cr$/i.test(t)) { neg = true; t = t.replace(/\s*cr$/i, ''); }
    if (/-$/.test(t)) { neg = true; t = t.slice(0, -1).trim(); }
    t = t.replace(/^\+/, '').replace(/^-\s*/, flip).replace(/^\$\s*/, '').replace(/^-\s*/, flip).replace(/,/g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN;
    const v = Math.round(parseFloat(t) * 100) / 100;
    return neg ? -v : v;
  }

  // Dates in CSV/OFX: 2026-12-03, 12/03/2026, 12/3/26, 20261203
  function parseDate(text) {
    const t = tidy(text);
    let m;
    if ((m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return validDate(+m[1], +m[2], +m[3]) ? iso(+m[1], +m[2], +m[3]) : null;
    if ((m = t.match(/^(\d{4})(\d{2})(\d{2})/))) return validDate(+m[1], +m[2], +m[3]) ? iso(+m[1], +m[2], +m[3]) : null;
    if ((m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/))) {
      const y = fullYear(+m[3]);
      return validDate(y, +m[1], +m[2]) ? iso(y, +m[1], +m[2]) : null;
    }
    if ((m = t.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/))) {
      const mo = MONTHS.indexOf(m[1].toLowerCase()) + 1;
      return mo && validDate(+m[3], mo, +m[2]) ? iso(+m[3], mo, +m[2]) : null;
    }
    return null;
  }

  function kindOf(description, amount) {
    if (amount < 0 && PAYMENT_RE.test(description)) return 'payment';
    return amount < 0 ? 'refund' : 'purchase';
  }

  // Stable ID per transaction, so importing the same statement twice skips repeats.
  function fnv(str, seed) {
    let h = seed >>> 0;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(16).padStart(8, '0');
  }
  function withFingerprints(rows) {
    const seen = new Map();
    return rows.map(r => {
      const key = `${r.date}|${r.amount.toFixed(2)}|${r.description.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
      const n = (seen.get(key) || 0) + 1;
      seen.set(key, n);
      const k = `${key}|${n}`;
      return { ...r, fingerprint: `imp:${fnv(k, 2166136261)}${fnv(k, 33554467)}` };
    });
  }

  // Most cards list charges as positive. Some exports list them as negative; flip those.
  function normaliseSigns(rows) {
    const nonPay = rows.filter(r => !PAYMENT_RE.test(r.description));
    const negatives = nonPay.filter(r => r.amount < 0).length;
    const flipped = nonPay.length > 0 && negatives > nonPay.length / 2;
    const out = flipped ? rows.map(r => ({ ...r, amount: -r.amount })) : rows;
    return { rows: out.map(r => ({ ...r, kind: kindOf(r.description, r.amount) })), flipped };
  }

  /* ---------- PDF ---------- */

  // pdf.js text items -> lines of text, top to bottom, left to right.
  function linesFromItems(items) {
    const rows = [];
    for (const it of items) {
      const str = it.str;
      if (!str || !str.trim()) continue;
      const x = it.transform[4], y = it.transform[5], w = it.width || 0;
      let row = rows.find(r => Math.abs(r.y - y) < 2.5);
      if (!row) { row = { y, parts: [] }; rows.push(row); }
      row.parts.push({ x, w, str });
    }
    rows.sort((a, b) => b.y - a.y);
    return rows.map(r => {
      r.parts.sort((a, b) => a.x - b.x);
      let out = '', end = null;
      for (const p of r.parts) {
        if (end !== null && p.x - end > 1.5 && !out.endsWith(' ') && !p.str.startsWith(' ')) out += ' ';
        out += p.str;
        end = p.x + p.w;
      }
      return tidy(out);
    });
  }

  const D_NUM = '(\\d{1,2})\\/(\\d{1,2})(?:\\/(\\d{2,4}))?\\*?';
  const D_TXT = '(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?\\s+(\\d{1,2})(?:,?\\s+(\\d{4}))?';
  const AMOUNT = '(\\(?[-\\u2212+]?\\s?\\$?\\s?[-\\u2212]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)\\.\\d{2}\\)?(?:\\s?(?:CR|cr|-))?)';
  const LINE_NUM = new RegExp(`^${D_NUM}(?:\\s+${D_NUM})?\\s+(.+?)\\s+${AMOUNT}$`);
  const LINE_TXT = new RegExp(`^${D_TXT}(?:\\s+${D_TXT})?\\s+(.+?)\\s+${AMOUNT}$`, 'i');

  // The statement's closing date tells us the year for dates printed without one.
  function findClosingDate(text) {
    const found = [];
    let m;
    const reNum = /\b(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/g;
    while ((m = reNum.exec(text))) {
      const y = fullYear(+m[3]);
      if (validDate(y, +m[1], +m[2])) found.push(iso(y, +m[1], +m[2]));
    }
    const reTxt = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})\b/gi;
    while ((m = reTxt.exec(text))) {
      const mo = MONTHS.indexOf(m[1].toLowerCase().slice(0, 3)) + 1;
      if (validDate(+m[3], mo, +m[2])) found.push(iso(+m[3], mo, +m[2]));
    }
    // Prefer a date labelled as the closing or statement date.
    const labelled = text.match(/(closing date|statement date|statement closing|billing period|opening\/closing date)[^0-9A-Za-z]{0,20}([^\n]{0,60})/i);
    if (labelled) {
      const inLabel = findClosingDateIn(labelled[2]);
      if (inLabel) return inLabel;
    }
    found.sort();
    return found.length ? found[found.length - 1] : null;
  }
  function findClosingDateIn(s) {
    const all = [];
    let m;
    const reNum = /(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})/g;
    while ((m = reNum.exec(s))) { const y = fullYear(+m[3]); if (validDate(y, +m[1], +m[2])) all.push(iso(y, +m[1], +m[2])); }
    const reTxt = /(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})/gi;
    while ((m = reTxt.exec(s))) { const mo = MONTHS.indexOf(m[1].toLowerCase().slice(0, 3)) + 1; if (validDate(+m[3], mo, +m[2])) all.push(iso(+m[3], mo, +m[2])); }
    all.sort();
    return all.length ? all[all.length - 1] : null;
  }

  function resolveDate(mo, d, y, closing) {
    let year;
    if (y) year = fullYear(+y);
    else if (closing) {
      const cy = +closing.slice(0, 4), cm = +closing.slice(5, 7);
      year = mo > cm + 1 ? cy - 1 : cy;   // a December charge on a January statement
    } else year = new Date().getFullYear();
    return validDate(year, mo, d) ? iso(year, mo, d) : null;
  }

  function parseStatementLines(lines) {
    const text = lines.join('\n');
    const closing = findClosingDate(text);
    const rows = [];
    for (const raw of lines) {
      const line = tidy(raw);
      let m, date = null, desc, amt;
      if ((m = line.match(LINE_NUM))) {
        date = resolveDate(+m[1], +m[2], m[3], closing);
        desc = m[7]; amt = m[8];
      } else if ((m = line.match(LINE_TXT))) {
        const mo = MONTHS.indexOf(m[1].toLowerCase().slice(0, 3)) + 1;
        date = resolveDate(mo, +m[2], m[3], closing);
        desc = m[7]; amt = m[8];
      }
      if (!date) continue;
      desc = tidy(desc);
      if (!desc || SUMMARY_RE.test(desc) || /^[\d\s/.,$-]+$/.test(desc)) continue;
      const amount = parseMoney(amt);
      if (!Number.isFinite(amount) || amount === 0) continue;
      rows.push({ date, description: desc, amount });
    }
    const { rows: signed } = normaliseSigns(rows);
    return { rows: withFingerprints(signed), closing };
  }

  async function readPdf(file) {
    if (!Promise.withResolvers) {
      Promise.withResolvers = function () { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
    }
    const base = document.baseURI;
    const pdfjs = await import(new URL('vendor/pdfjs/pdf.min.mjs', base).href);
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', base).href;
    const data = new Uint8Array(await file.arrayBuffer());
    let doc;
    try {
      doc = await pdfjs.getDocument({ data, isEvalSupported: false, disableFontFace: true, useSystemFonts: false }).promise;
    } catch (ex) {
      if (ex && ex.name === 'PasswordException') throw new Error('This PDF is password-protected. Download an unprotected copy from your card’s website and try again.');
      throw new Error('This file couldn’t be read as a PDF.');
    }
    const lines = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      lines.push(...linesFromItems(tc.items));
    }
    if (!lines.length) throw new Error('This PDF has no readable text (it may be a scan). Try the CSV download from your card’s website instead.');
    return parseStatementLines(lines);
  }

  /* ---------- CSV ---------- */

  function splitCsv(text) {
    const rows = [];
    let row = [], cell = '', q = false;
    const delim = (text.split('\n')[0].match(/\t/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? '\t' : ',';
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.some(v => v.trim() !== '')) rows.push(row);
        row = [];
      } else cell += c;
    }
    row.push(cell);
    if (row.some(v => v.trim() !== '')) rows.push(row);
    return rows;
  }

  function parseCsv(text) {
    const table = splitCsv(String(text).replace(/^﻿/, ''));
    const hi = table.findIndex(r => r.some(c => /date/i.test(c)) && r.some(c => /amount|debit|credit/i.test(c)));
    if (hi < 0) throw new Error('Couldn’t find the date and amount columns in this CSV.');
    const head = table[hi].map(c => tidy(c).toLowerCase());
    const pick = (...tests) => { for (const t of tests) { const i = head.findIndex(h => t.test(h)); if (i >= 0) return i; } return -1; };
    const di = pick(/^trans(action)?\.? date/, /^date$/, /date/);
    const ni = pick(/description/, /merchant/, /payee/, /^name$/, /memo/, /details/);
    const ai = pick(/^amount/, /amount/);
    const dbi = pick(/^debit/, /debit/);
    const cri = pick(/^credit$/, /^credit(?! card)/);
    if (di < 0 || (ai < 0 && dbi < 0)) throw new Error('Couldn’t find the date and amount columns in this CSV.');
    const rows = [];
    let debitCredit = false;
    for (const r of table.slice(hi + 1)) {
      const date = parseDate(r[di] || '');
      if (!date) continue;
      let amount;
      if (ai >= 0 && tidy(r[ai])) amount = parseMoney(r[ai]);
      else {
        const deb = dbi >= 0 ? parseMoney(r[dbi] || '') : NaN;
        const cre = cri >= 0 ? parseMoney(r[cri] || '') : NaN;
        amount = Number.isFinite(deb) && deb !== 0 ? Math.abs(deb) : Number.isFinite(cre) ? -Math.abs(cre) : NaN;
        debitCredit = true;
      }
      if (!Number.isFinite(amount) || amount === 0) continue;
      rows.push({ date, description: tidy(ni >= 0 ? r[ni] : '') || 'Purchase', amount });
    }
    const out = debitCredit ? { rows: rows.map(r => ({ ...r, kind: kindOf(r.description, r.amount) })) } : normaliseSigns(rows);
    return { rows: withFingerprints(out.rows) };
  }

  /* ---------- OFX / QFX ---------- */

  function parseOfx(text) {
    const blocks = String(text).split(/<STMTTRN>/i).slice(1);
    const tag = (b, t) => { const m = b.match(new RegExp(`<${t}>([^<\\r\\n]*)`, 'i')); return m ? tidy(m[1]) : ''; };
    const rows = [];
    for (const b of blocks) {
      const date = parseDate(tag(b, 'DTPOSTED')) || parseDate(tag(b, 'DTUSER'));
      const amount = parseMoney(tag(b, 'TRNAMT'));
      if (!date || !Number.isFinite(amount) || amount === 0) continue;
      const desc = tidy(tag(b, 'NAME') || tag(b, 'MEMO')) || 'Purchase';
      rows.push({ date, description: desc.replace(/&amp;/g, '&'), amount });
    }
    if (!rows.length) throw new Error('No transactions were found in this file.');
    return { rows: withFingerprints(normaliseSigns(rows).rows) };
  }

  /* ---------- Entry point ---------- */

  async function readFile(file) {
    const name = (file.name || '').toLowerCase();
    const type = file.type || '';
    if (name.endsWith('.pdf') || type === 'application/pdf') return { format: 'PDF', ...(await readPdf(file)) };
    const text = await file.text();
    if (name.endsWith('.ofx') || name.endsWith('.qfx') || /<OFX>/i.test(text)) return { format: 'OFX', ...parseOfx(text) };
    if (name.endsWith('.csv') || name.endsWith('.tsv') || name.endsWith('.txt') || /csv|text\/plain/.test(type)) return { format: 'CSV', ...parseCsv(text) };
    throw new Error('Choose a PDF statement, or a CSV, OFX, or QFX download from your card’s website.');
  }

  const api = { readFile, parseCsv, parseOfx, parseStatementLines, linesFromItems, parseMoney, parseDate, merchantKey };

  // "TRADER JOE'S #552 ANN ARBOR MI" -> "trader joe s": a rough key for remembering categories.
  function merchantKey(desc) {
    return tidy(String(desc).toLowerCase()
      .replace(/^(sq \*|tst\* |sp |pp\*|paypal \*|amzn mktp us\*?.*|amazon mktpl.*)/, m => (/amzn|amazon/.test(m) ? 'amazon ' : ''))
      .replace(/[#*][\w-]+/g, ' ')
      .replace(/\d+/g, ' ')
      .replace(/[^a-z& ]/g, ' '))
      .split(' ').filter(Boolean).slice(0, 2).join(' ');
  }

  root.BudgetImport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
