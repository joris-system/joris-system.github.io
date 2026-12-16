/* ═══════════════════════════════════════════════════════════════════════
   JORIS — suppliers' invoices: finding the numbers, and the checks
   What an invoice calls a tour varies: "27/1001", "27 / 1002", "27-1003",
   "BLGR100001", "Voucher: 12345", "#12346". These find them however they are
   written, read the list copied from Tourplan's "Select Vouchers" screen,
   share a net line out with its VAT, and say what doesn't add up. The page
   uses them as a person types; the server uses the same ones as it saves.
   ═══════════════════════════════════════════════════════════════════════ */
(function (root) {
  'use strict';
  const r2 = n => Math.round((+n + Number.EPSILON) * 100) / 100;
  const uniq = l => l.filter((x, i) => x && l.indexOf(x) === i);

  /* JOR's own references in a piece of text. 20 to 39 for the year, so a date such as 12/2026 or 10-2026 is never one. */
  function refsIn(s) {
    const out = [], re = /(^|[^\d\/.\-])((?:2|3)\d)\s?[\/\-]\s?(\d{3,5})(?![\d\/\-]|\.\d)/g;
    let m;
    while ((m = re.exec(String(s || '')))) { out.push(m[2] + '/' + (+m[3])); re.lastIndex = m.index + m[0].length; }
    return uniq(out);
  }
  /* Tourplan's own booking references: BLGR100001, "BL GR 100001". */
  function tpRefsIn(s) {
    const out = [];
    String(s || '').replace(/\bBL\s?([A-Z]{2})\s?(\d{5,7})\b/gi, (m, a, n) => { out.push('BL' + a.toUpperCase() + n); return m; });
    return uniq(out);
  }
  /* The same booking, whatever letters came before its number. */
  const tpKey = s => { const m = String(s || '').match(/(\d{5,7})\s*$/); return m ? m[1] : ''; };
  /* Voucher numbers in running text: only ones the text calls a voucher, or that follow a #. */
  function vouchersIn(s) {
    const out = [];
    String(s || '').replace(/(?:vouchers?|vch)\s*(?:no|nos|number|numbers|num)?\.?\s*[:#]?\s*((?:\d{5,6}|\d{2,3},\d{3})(?:\s*(?:,|&|and|\/)\s*(?:\d{5,6}|\d{2,3},\d{3})(?!\d))*)/gi, (m, l) => { vouchers(l).forEach(v => out.push(v)); return m; })
      .replace(/#\s?(\d{5,6})\b/g, (m, v) => { out.push(v); return m; });
    return uniq(out);
  }
  /* Voucher numbers as typed in a box: "12,345 12346; 12347" (Tourplan shows them with a comma). */
  function vouchers(s) {
    return uniq((Array.isArray(s) ? s.join(' ') : String(s || '')).match(/\d{1,3},\d{3}(?!\d)|\d{4,7}/g) || []).map(v => v.replace(/,/g, ''));
  }

  const MON = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
  const MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  /* A date the way Tourplan shows one: 16-Dec-2026. */
  function tpDate(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? m[3] + '-' + MONS[+m[2] - 1] + '-' + m[1] : ''; }

  /* What was copied from the results of Tourplan's "Select Vouchers": voucher, date, booking name, reference,
     supplier, currency, amount. The cells may come with tabs, spaces or a line each. */
  function voucherList(text) {
    const out = [], re = /(\d{1,3},\d{3}|\d{4,7})\s+(\d{1,2})-([A-Za-z]{3})-(\d{4})\s+([\s\S]{1,60}?)\s+(BL[A-Z]{0,3}\s?\d{5,7})\s+([A-Z0-9]{2,10})\s+([A-Z]{3})\s+(-?[\d,]+\.\d{2})/g;
    let m;
    while ((m = re.exec(String(text || '')))) {
      const mo = MON[m[3].toLowerCase()];
      if (!mo) continue;
      const name = m[5].trim();
      out.push({ voucher: m[1].replace(/,/g, ''), date: m[4] + '-' + mo + '-' + ('0' + m[2]).slice(-2), name: name, ref: refsIn(name)[0] || '', tp: tpRefsIn(m[6])[0] || m[6].replace(/\s/g, ''), supplier: m[7], cur: m[8], amount: r2(m[9].replace(/,/g, '')) });
    }
    return out;
  }

  /* Lines that were printed before VAT, brought up to what is to be paid: each takes its share, and the
     last one the odd cent, so they always add to the total. Lines that already add up are left as they are. */
  function grossUp(amounts, total) {
    const l = amounts.map(x => +x || 0), sum = r2(l.reduce((a, b) => a + b, 0));
    total = r2(total);
    if (!l.length || !sum || !total || Math.abs(sum - total) < 0.03) return l.map(r2);
    const ratio = total / sum;
    if (ratio < 1 || ratio > 1.3) return l.map(r2);                 // not a VAT difference: left for a person to see
    const out = l.map(x => r2(x * ratio));
    out[out.length - 1] = r2(out[out.length - 1] + total - out.reduce((a, b) => a + b, 0));
    return out;
  }

  /* Does Tourplan agree? Yes only when every line has its voucher and the cost Tourplan holds is the invoice's, to the cent. */
  function agrees(inv) {
    const l = inv.lines || [];
    return !!l.length && l.every(x => x.ref && (x.vouchers || []).length && !blank(x.cost) && Math.abs(r2(+x.amount - +x.cost)) < 0.005);
  }
  /* Tourplan's own bulk import (Financials › Accounting › Accounts Payable › Import Invoices) takes a .csv with these fields, in
     this order: help.tourplan.com, "How do I use the import supplier invoice function", read 16 Dec 2026. A row for each voucher.
     The page doesn't give a sample line, so the heading row and the date as 2026-12-16 are to be checked on Tourplan's example. */
  const UPLOAD = ['SupplierCode', 'InvoiceReference', 'InvoiceDate', 'InvoiceCurrency', 'VoucherNumber', 'AmountTaxExclusive', 'AmountTax', 'CloseVoucher', 'RemittanceNotes1', 'RemittanceNotes2'];
  /* Why an invoice can't go in that file, in words; '' when it can. `vat`: 'split' gives the VAT its own column, 'whole' puts it all in the first. */
  function blocked(v, vat) {
    const l = v.lines || [];
    if (v.kind === 'credit') return 'a credit note, which is typed in by hand';
    if (!/^[A-Z0-9]{6}$/i.test(v.tpCode || '')) return v.tpCode ? 'its Tourplan supplier code should be 6 characters' : 'no Tourplan supplier code';
    if (!l.length || l.some(x => !(x.vouchers || []).length)) return 'a tour on it has no voucher number';
    if (l.some(x => x.vouchers.length > 1)) return 'two vouchers on one line: give each its own line and amount';
    if (uniq(l.map(x => x.vouchers[0])).length < l.length) return 'the same voucher is on it twice';
    if (vat !== 'whole' && (blank(v.net) || blank(v.vat))) return 'no net and VAT on it';
    return '';
  }
  function uploadRows(list, vat) {
    return [UPLOAD].concat(list.flatMap(v => {
      let net = vat === 'whole' ? r2(v.total) : r2(v.net);
      return v.lines.map((l, i) => {
        const last = i === v.lines.length - 1, ex = last ? r2(net) : r2(vat === 'whole' ? l.amount : l.amount * v.net / v.total);
        net -= ex;
        return [v.tpCode.toUpperCase(), v.invoiceNo, v.invoiceDate, v.currency, l.vouchers[0], ex.toFixed(2), r2(l.amount - ex).toFixed(2), 'Y', [l.ref, l.tp].filter(Boolean).join(' '), v.tp && v.tp.batch ? 'JORIS batch ' + v.tp.batch : ''];
      });
    }));
  }
  /* A cell that a spreadsheet would run as a formula goes in as text. */
  const csv = rows => rows.map(r => r.map(c => { c = String(c === undefined || c === null ? '' : c); if (/^[=+@\t]|^-(?!\d)/.test(c)) c = "'" + c; return /[",\r\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(',')).join('\r\n') + '\r\n';

  const cash = (n, cur) => {
    const v = (+n || 0).toLocaleString('en-IE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (cur === 'GBP' ? '£' : cur === 'USD' ? '$' : !cur || cur === 'EUR' ? '€' : cur + ' ') + v;
  };
  const blank = v => v === '' || v === undefined || v === null;

  /* Everything worth saying about an invoice. `known(ref)` says whether the tour is in JORIS.
     stop = the sum is wrong; look = a person should look; fix = Tourplan has a different cost. */
  function check(inv, known) {
    const out = [], lines = inv.lines || [], cur = inv.currency || 'EUR', total = blank(inv.total) ? '' : +inv.total;
    const sum = r2(lines.reduce((a, l) => a + (+l.amount || 0), 0));
    if (total !== '' && lines.length && Math.abs(sum - total) > 0.02) out.push({ k: 'sum', sev: 'stop', t: 'The tours add up to ' + cash(sum, cur) + ', and the invoice is ' + cash(total, cur) + ': ' + cash(Math.abs(r2(total - sum)), cur) + (total > sum ? ' still to put against a tour.' : ' too much.') });
    if (total !== '' && !blank(inv.net) && !blank(inv.vat) && Math.abs(r2(+inv.net + +inv.vat) - total) > 0.02) out.push({ k: 'vat', sev: 'stop', t: 'Net ' + cash(inv.net, cur) + ' and VAT ' + cash(inv.vat, cur) + ' come to ' + cash(+inv.net + +inv.vat, cur) + ', not ' + cash(total, cur) + '.' });
    const noTour = lines.filter(l => !l.ref).length;
    if (noTour || !lines.length) out.push({ k: 'tour', sev: 'look', t: noTour > 1 ? noTour + ' lines have no tour yet.' : 'No tour yet. Their invoice doesn’t say which one it is for.' });
    if (known) uniq(lines.map(l => l.ref)).filter(r => !known(r)).forEach(r => out.push({ k: 'nofile', sev: 'look', t: r + ' isn’t in JORIS, so no account manager is asked to check it.' }));
    const noV = lines.filter(l => !(l.vouchers || []).length).length;
    if (noV) out.push({ k: 'voucher', sev: 'note', t: lines.length === 1 ? 'No voucher number yet.' : noV + ' of ' + lines.length + ' tours have no voucher number yet.' });
    lines.filter(l => !blank(l.cost) && Math.abs(r2(+l.amount - +l.cost)) > 0.005).forEach(l => {
      const d = r2(+l.amount - +l.cost);
      out.push({ k: 'cost', sev: 'fix', t: (l.ref ? l.ref + ': ' : '') + 'Tourplan has ' + cash(l.cost, cur) + ', the invoice says ' + cash(l.amount, cur) + ', ' + cash(Math.abs(d), cur) + (d > 0 ? ' more' : ' less') + '. Change it in Creditors to ' + cash(l.amount, cur) + '.' });
    });
    if (cur !== 'EUR' && blank(inv.euro)) out.push({ k: 'euro', sev: 'look', t: 'This one is in ' + (cur === 'GBP' ? 'sterling' : cur) + '. Put in what it comes to in euro, so it can go on the tour’s bills.' });
    return out;
  }

  /* A supplier's own sheet behind a monthly invoice: each row that names one of JOR's tours is a line. The columns are
     found by their headings; the amount is the Total column, or people × rate where that is empty. */
  const fold = s => String(s === undefined || s === null ? '' : s).toLowerCase().trim();
  function fromSheet(tabs) {
    const out = [], n = x => { const s = String(x === undefined || x === null ? '' : x).replace(/[€£,\s]/g, ''); return s === '' || isNaN(s) ? '' : +s; };
    (tabs || []).forEach(t => {
      let head = null;
      (t.rows || []).forEach(r => {
        r = Array.from(r || []);
        const low = r.map(fold);
        if (low.filter(c => /^(total|amount|net|rate|price|booked pax|pax|bookingref|booking ?ref|ref(erence)?|actual pax.*)$/.test(c)).length >= 2) {
          const find = re => low.findIndex(c => re.test(c));
          head = { total: find(/^(total|amount)/), pax: find(/^actual pax/) >= 0 ? find(/^actual pax/) : find(/pax|people|qty|quantity/), rate: find(/^(rate|price|unit price)/), date: find(/date/) };
          return;
        }
        const cell = r.find(c => typeof c === 'string' && refsIn(c).length);
        if (!cell || !head) return;
        const pax = head.pax >= 0 ? n(r[head.pax]) : '', rate = head.rate >= 0 ? n(r[head.rate]) : '', tot = head.total >= 0 ? n(r[head.total]) : '';
        const day = head.date >= 0 ? String(r[head.date] || '').split(' ')[0] : '';
        out.push({ ref: refsIn(cell)[0], tp: tpRefsIn(r.join(' '))[0] || '', vouchers: [], what: /\d[\/-]/.test(day) ? 'Visit ' + day : '', pax: pax, amount: tot !== '' ? r2(tot) : pax !== '' && rate !== '' ? r2(pax * rate) : '', cost: '' });
      });
    });
    return out;
  }

  /* What was read, against what a person then confirmed: how often each thing needed no change. */
  const SCORED = [['invoiceNo', 'invoice number'], ['invoiceDate', 'date'], ['total', 'total'], ['tours', 'tours'], ['vouchers', 'vouchers']];
  function score(read, kept) {
    const set = (l, k) => uniq((l || []).flatMap(x => k === 'ref' ? [x.ref] : x.vouchers || [])).sort().join();
    return { invoiceNo: String(read.invoiceNo || '').replace(/\s/g, '') === String(kept.invoiceNo || '').replace(/\s/g, ''), invoiceDate: read.invoiceDate === kept.invoiceDate, total: read.total !== '' && Math.abs(read.total - kept.total) < 0.005,
      tours: set(read.lines, 'ref') === set(kept.lines, 'ref'), vouchers: set(read.lines, 'v') === set(kept.lines, 'v') };
  }

  /* Where an invoice stands, in the order things are done. */
  const STATE = { new: 'Just in', tour: 'Needs a tour', euro: 'Needs its euro amount', query: 'Query', tocheck: 'To check', nofile: 'Not in JORIS', ok: 'Ready to pay', paid: 'Paid' };

  root.JOR_INV = { refsIn, tpRefsIn, tpKey, vouchersIn, vouchers, voucherList, grossUp, agrees, blocked, uploadRows, csv, fromSheet, score, SCORED, check, cash, tpDate, r2, STATE };
})(typeof window !== 'undefined' ? window : globalThis);
