/* ═══════════════════════════════════════════════════════════════════════
   JORIS — suppliers' invoices
   One table, coloured by where each invoice stands, found by client, tour,
   Tourplan number, voucher, invoice number, supplier or amount. Accounts put
   one in with the document beside the form; what Tourplan's Creditors screen
   asks for comes out ready to copy; each tour's share is checked by its
   account manager. One that came in by email waits as "Just in", read and with
   its document beside it, until accounts confirm it.
   ═══════════════════════════════════════════════════════════════════════ */
(async function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = UI.esc, I = UI.icon, RU = window.JOR_RULES, V = window.JOR_INV, D = window.JORWF_DATES;
  const me = await JOR.me();
  UI.topBar('Supplier invoices', 'JORIS', me);
  const edit = !!me.perms['invoices.edit'], pays = !!me.perms['money.receive'];
  const can = (perm, f) => RU.can(Object.assign({}, me, { status: 'active' }), perm, f);
  const TYPE = { hotel: 'Hotel', visit: 'Visit', restaurant: 'Restaurant', coach: 'Coach', guide: 'Guide', other: 'Other' };
  const hash = () => new URLSearchParams(location.hash.slice(1));
  let data = null, openId = null, sort = { k: 'date', up: false };
  const filt = { q: '', st: 'all', ty: '', cl: '', mo: '' };

  $('#add').innerHTML = I('plus', 'sm') + 'Invoice in';
  $('#xl').innerHTML = I('down', 'sm') + 'Excel';
  $('#pr').innerHTML = I('print', 'sm') + 'Print';
  if (edit) $('#add').classList.remove('hidden');

  const fileOf = ref => data.files.find(f => f.ref === ref) || null;
  const clientOf = ref => (fileOf(ref) || {}).agent || '';
  const nameOf = id => (data.people.find(p => p.id === id) || {}).name || '';
  const first = id => nameOf(id).split(' ')[0];
  const cash = (v, inv) => (inv.kind === 'credit' ? '−' : '') + V.cash(v, inv.currency);
  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const month = m => MON[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);
  const late = v => v.dueOn && v.dueOn < data.today && v.state !== 'paid' && v.state !== 'new';
  const uniq = l => l.filter((x, i) => x && l.indexOf(x) === i);
  const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, '');

  async function load() { data = await JOR.call('invoice.list'); JOR.keep('invoice.list', null, data); }

  /* ══ Finding ════════════════════════════════════════════════════════ */
  /* Everything an invoice can be found by, in one line of text. A number is found with or without its commas, "27 1001" as 27/1001. */
  function textOf(v) {
    if (v._t) return v._t;
    const l = v.lines;
    return (v._t = fold([v.supplier, v.invoiceNo, v.notes, V.cash(v.total, v.currency), v.total === '' ? '' : (+v.total).toFixed(2), V.tpDate(v.invoiceDate), TYPE[v.type]]
      .concat(l.map(x => [x.ref, x.ref.replace('/', ' '), x.ref.replace('/', '-'), clientOf(x.ref), (fileOf(x.ref) || {}).tourName, x.tp, x.vouchers.join(' '), x.vouchers.map(n => n.replace(/(\d)(\d{3})$/, '$1,$2')).join(' '), x.what, x.amount === '' ? '' : (+x.amount).toFixed(2)].join(' '))).join(' | ')));
  }
  const words = () => fold(filt.q).replace(/(\d\d)\s*\/\s*(\d{3,5})/g, '$1/$2').replace(/[€£]/g, '').split(/\s+/).filter(Boolean);
  function base() {
    const w = words();
    return data.invoices.filter(v => (!filt.ty || v.type === filt.ty) && (!filt.mo || v.invoiceDate.slice(0, 7) === filt.mo) && (!filt.cl || v.lines.some(l => clientOf(l.ref) === filt.cl)) && (!w.length || w.every(x => textOf(v).includes(x))));
  }
  const inState = (v, st) => st === 'all' ? true : st === 'late' ? late(v) : st.slice(0, 3) === 'tp-' ? tpOf(v) === st.slice(3) : v.state === st;
  /* Where it is with Tourplan: not looked at, ticked and waiting to go, with someone, back from them, gone. */
  const tpOf = v => v.state === 'new' ? 'new' : v.tp ? 'gone' : v.match ? { yes: 'go', no: 'no', back: 'back' }[v.match.s] : 'none';
  const SORT = { no: v => fold(v.invoiceNo).padStart(20, '0'), date: v => v.invoiceDate, sup: v => fold(v.supplier), cl: v => fold(clientOf((v.lines[0] || {}).ref) || '~'), ref: v => (v.lines[0] || {}).ref || '~', total: v => (v.kind === 'credit' ? -1 : 1) * v.total, due: v => v.dueOn || '9', st: v => Object.keys(V.STATE).indexOf(v.state) };
  function rows() {
    const key = SORT[sort.k];
    return base().filter(v => inState(v, filt.st)).sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : a.created < b.created ? 1 : -1) * (sort.up ? 1 : -1); });
  }
  function lit(s) {
    let h = esc(s);
    words().filter(w => w.length > 1 && !/[&<>"']/.test(w)).forEach(w => { const at = fold(s).indexOf(w); if (at >= 0 && fold(s).length === String(s).length && h === esc(s)) h = esc(String(s).slice(0, at)) + '<mark>' + esc(String(s).slice(at, at + w.length)) + '</mark>' + esc(String(s).slice(at + w.length)); });
    return h;
  }

  /* ══ The table ══════════════════════════════════════════════════════ */
  function bars() {
    const clients = uniq(data.invoices.flatMap(v => v.lines.map(l => clientOf(l.ref)))).sort((a, b) => a.localeCompare(b)), months = uniq(data.invoices.map(v => v.invoiceDate.slice(0, 7))).sort().reverse();
    $('#ty').innerHTML = UI.options([['', 'Every kind']].concat(Object.keys(TYPE).map(k => [k, TYPE[k]])), filt.ty);
    $('#cl').innerHTML = UI.options([['', 'Every client']].concat(clients.map(c => [c, c])), filt.cl);
    $('#mo').innerHTML = UI.options([['', 'Every month']].concat(months.map(m => [m, month(m)])), filt.mo);
  }
  const HEADS = [['no', 'Invoice no.'], ['date', 'Invoice date'], ['sup', 'Supplier'], ['cl', 'Client'], ['ref', 'Tour'], ['', 'Voucher'], ['total', 'Total', 'num'], ['due', 'Due'], ['st', 'Where it stands'], ['', 'Tourplan'], ['', 'Invoice', 'c']];
  function render() {
    const b = base(), list = rows();
    const chip = (k, t, cls) => { const n = b.filter(v => inState(v, k)).length; return n || k === 'all' || filt.st === k ? '<button data-st="' + k + '" class="' + (cls || '') + (filt.st === k ? ' on' : '') + '">' + (cls ? '<i></i>' : '') + esc(t) + '<b>' + n + '</b></button>' : ''; };
    $('#chips').innerHTML = chip('all', 'Everything') + Object.keys(V.STATE).map(k => chip(k, V.STATE[k], 's-' + k)).join('') + chip('late', 'Past due');
    $('#tpchips').innerHTML = pays ? '<span class="lab">Tourplan</span>' + [['tp-none', 'Not matched yet'], ['tp-no', 'Doesn’t match'], ['tp-back', 'Sorted out, to tick'], ['tp-go', 'Matches, waiting to go'], ['tp-gone', 'Gone']].map(k => chip(k[0], k[1])).join('') + '<span class="sp"></span><button class="btn p" id="tpgo">' + I('upload', 'sm') + 'To Tourplan' + (data.invoices.some(v => tpOf(v) === 'go') ? ' <b class="cnt">' + data.invoices.filter(v => tpOf(v) === 'go').length + '</b>' : '') + '</button>' : '';
    $('#tpchips').classList.toggle('hidden', !pays);
    const sums = {};
    list.forEach(v => { sums[v.currency] = V.r2((sums[v.currency] || 0) + (v.kind === 'credit' ? -1 : 1) * v.total); });
    $('#view').innerHTML = list.length ? '<div class="card tw"><table class="t inv"><thead><tr>' + HEADS.map(h => '<th class="' + (h[2] || '') + '"' + (h[0] && sort.k === h[0] ? ' aria-sort="' + (sort.up ? 'ascending' : 'descending') + '"' : '') + '>' + (h[0] ? '<button data-sort="' + h[0] + '">' + h[1] + (sort.k === h[0] ? '<span aria-hidden="true">' + (sort.up ? '▲' : '▼') + '</span>' : '') + '</button>' : h[1]) + '</th>').join('') + '</tr></thead><tbody>' +
      list.map(rowHtml).join('') + '</tbody><tfoot><tr><td colspan="6">' + list.length + ' invoice' + (list.length === 1 ? '' : 's') + '</td><td class="num">' + Object.keys(sums).sort().map(c => '<div>' + (sums[c] < 0 ? '−' : '') + esc(V.cash(Math.abs(sums[c]), c)) + '</div>').join('') + '</td><td colspan="4"></td></tr></tfoot></table></div>'
      : '<div class="card pad empty">' + (data.invoices.length ? 'No invoice matches that.' : edit ? 'No invoices yet. Press “Invoice in”, or drop one on this page.' : 'No invoices for your files yet.') + '</div>';
    $('#hint').textContent = me.role === 'account' && data.invoices.some(v => v.part) ? 'Where an invoice covers other people’s tours too, you see only the part for yours.' : data.score && data.score.n ? 'Read from email so far: ' + data.score.n + '. Right with nothing changed: ' + V.SCORED.map(s => s[1] + ' ' + data.score.right[s[0]]).join(', ') + '.' : '';
  }
  function rowHtml(v) {
    const refs = v.lines, show = refs.length > 3 ? refs.slice(0, 2) : refs, more = refs.length - show.length;
    const cl = uniq(refs.map(l => clientOf(l.ref))), vs = uniq(refs.flatMap(l => l.vouchers)), flag = v.bills.some(b => b.flag);
    return '<tr class="s-' + esc(v.state) + '" data-open="' + esc(v.id) + '" tabindex="0"><td class="nw"><b>' + lit(v.invoiceNo || 'not read') + '</b>' + (v.kind === 'credit' ? '<div class="mini">credit note</div>' : '') + '</td>' +
      '<td class="nw">' + esc(UI.nice(v.invoiceDate, true)) + '</td><td class="sup"><b>' + lit(v.supplier || (v.mailFrom ? 'From ' + v.mailFrom : 'not read')) + '</b><span class="ty ' + esc(v.type) + '">' + esc(TYPE[v.type] || 'Other') + '</span></td>' +
      '<td>' + (cl.length ? cl.slice(0, 2).map(lit).join('<br>') + (cl.length > 2 ? '<div class="mini">and ' + (cl.length - 2) + ' more</div>' : '') : '<span class="mini">—</span>') + '</td>' +
      '<td>' + show.map(l => '<span class="tr">' + (l.ref ? '<span class="ref">' + lit(l.ref) + '</span>' : '<span class="late">no tour</span>') + '</span>').join('') + (more ? '<span class="mini">and ' + more + ' more</span>' : '') + '</td>' +
      '<td>' + (vs.length ? vs.slice(0, 2).map(lit).join('<br>') + (vs.length > 2 ? '<div class="mini">and ' + (vs.length - 2) + ' more</div>' : '') : '<span class="mini">—</span>') + '</td>' +
      '<td class="num nw"><b>' + (v.total === '' ? '—' : esc(cash(v.total, v))) + '</b>' + (v.part ? '<div class="mini">your tours</div>' : '') + '</td><td class="nw' + (late(v) ? ' late' : '') + '">' + esc(v.dueOn ? UI.nice(v.dueOn, true) : '') + '</td>' +
      '<td><span class="st s-' + esc(v.state) + '">' + esc(V.STATE[v.state]) + '</span>' + (v.copy ? ' <span class="pill err">Looks like a copy</span>' : '') + (v.ibanNew ? ' <span class="pill err">Bank details changed</span>' : '') + (flag && v.state !== 'paid' ? ' <span class="pill err">Flagged</span>' : '') + '</td>' +
      '<td class="nw">' + tpCell(v) + '</td>' +
      '<td class="c">' + (v.file && !v.part ? '<button class="btn sm" data-doc="' + esc(v.id) + '">Open</button>' : v.link ? '<a class="btn sm" href="' + esc(v.link) + '" target="_blank" rel="noopener noreferrer">Open</a>' : edit ? '<button class="btn sm ghost" data-adddoc="' + esc(v.id) + '" title="Put the invoice’s PDF or photo on it">Add</button>' : '<span class="mini">—</span>') + '</td></tr>';
  }

  function tpCell(v) {
    const k = tpOf(v);
    if (k === 'new') return '<span class="mini">—</span>';
    if (k === 'gone') return '<span class="yes">' + I('check', 'sm') + '</span> Gone' + (v.tp.batch ? '<div class="mini">batch ' + esc(v.tp.batch) + '</div>' : '');
    if (k === 'no') return '<span class="pill err">' + (v.mine ? 'With you' : 'With ' + esc(first(v.match.to) || 'someone')) + '</span>';
    const tick = pays ? '<label class="mt"><input type="checkbox" data-match="' + esc(v.id) + '"' + (k === 'go' ? ' checked' : '') + (v.state === 'tour' ? ' disabled' : '') + '> Matches</label>' : k === 'go' ? 'Matches' : '<span class="mini">—</span>';
    return tick + (k === 'back' ? '<div class="mini">' + esc(first(v.match.noteBy)) + ' has sorted it</div>' : '');
  }

  /* ══ One invoice ════════════════════════════════════════════════════ */
  function openOne(id) {
    const v = data.invoices.find(x => x.id === id);
    if (!v) { UI.toast('That invoice isn’t here any more.'); return; }
    if (v.state === 'new') { if (edit) form(v); return; }
    openId = id; history.replaceState(null, '', '#id=' + encodeURIComponent(id));
    const side = $('#side'), vs = uniq(v.lines.flatMap(l => l.vouchers)), known = r => !!fileOf(r);
    const says = V.check(v, v.part ? null : known), copy = (label, val, plain) => '<div><span>' + label + '</span><b>' + (val ? esc(val) : '<span class="mini">none yet</span>') + '</b>' + (val ? '<button class="btn sm" data-copy="' + esc(plain || val) + '">' + I('copy', 'sm') + 'Copy</button>' : '') + '</div>';
    const bill = r => v.bills.find(b => b.ref === r);
    const toCheck = v.bills.filter(b => (b.status === 'tocheck' || b.status === 'query') && can('money.check', fileOf(b.ref)));
    let h = '<div class="sh"><div class="tt"><b>' + esc(v.supplier) + '</b><span class="mini"><span class="st s-' + esc(v.state) + '">' + esc(V.STATE[v.state]) + '</span> ' + esc((v.kind === 'credit' ? 'Credit note ' : 'Invoice ') + v.invoiceNo + ' · ' + cash(v.total, v) + (v.part ? ' for your tours' : '')) + '</span></div><button class="btn ghost" data-close title="Close">' + I('x') + '</button></div><div class="sb">';
    if (v.ibanNew) h += '<div class="errbox">' + I('flag', 'sm') + ' <b>The bank details are not the ones on their last invoice.</b> Ring the supplier on a number you already have before it is paid.</div>';
    if (pays) h += '<h4>For Tourplan’s Creditors screen</h4><div class="tp">' + copy('Reference', v.invoiceNo) + copy('Transaction date', V.tpDate(v.invoiceDate)) + copy('Voucher no.', vs.join(', ')) + copy('Expected total', (+v.total).toLocaleString('en-IE', { minimumFractionDigits: 2 }), (+v.total).toFixed(2)) +
      (v.currency !== 'EUR' ? copy('Currency', v.currency) : '') + (v.dueOn ? copy('Payment due date', V.tpDate(v.dueOn)) : '') + '</div>';
    h += '<div class="says">' + (says.length ? says.map(s => '<div class="' + s.sev + '">' + esc(s.t) + '</div>').join('') : '<div class="good">Everything on it adds up.</div>') + '</div>';
    const costs = v.lines.some(l => l.cost !== '');
    h += '<h4>' + (v.part ? 'Your tours on it' : v.lines.length === 1 ? 'The tour' : 'The ' + v.lines.length + ' tours') + '</h4><table class="tl"><thead><tr><th>Tour</th><th>What for</th><th>Voucher</th>' + (costs ? '<th class="num">Tourplan</th>' : '') + '<th class="num">Invoice</th><th></th></tr></thead><tbody>' + v.lines.map(l => {
      const b = bill(l.ref), f = fileOf(l.ref);
      return '<tr><td>' + (l.ref ? (f ? '<a class="ref" href="../money/#ref=' + encodeURIComponent(l.ref) + '">' + esc(l.ref) + '</a>' : '<b>' + esc(l.ref) + '</b>') : '<span class="late">no tour</span>') + (f ? '<div class="mini">' + esc(f.agent) + (f.am ? ', ' + esc(first(f.am)) : '') + '</div>' : '') + (l.tp ? '<div class="mini">' + esc(l.tp) + '</div>' : '') + '</td><td>' + esc(l.what) + (l.pax !== '' ? '<div class="mini">' + l.pax + ' people</div>' : '') + '</td><td>' + l.vouchers.map(esc).join('<br>') + '</td>' +
        (costs ? '<td class="num">' + (l.cost === '' ? '' : esc(V.cash(l.cost, v.currency))) + '</td>' : '') + '<td class="num' + (l.cost !== '' && Math.abs(l.cost - l.amount) > .005 ? ' late' : '') + '">' + esc(V.cash(l.amount, v.currency)) + '</td><td>' + (b ? '<span class="pill ' + ({ tocheck: 'warn', query: 'err', ok: 'quoted', paid: 'confirmed' }[b.status]) + '">' + esc(RU.BILL_STATUS[b.status]) + '</span>' + (b.status === 'query' ? '<div class="mini">' + esc(b.query) + '</div>' : b.checkedBy ? '<div class="mini">' + esc(first(b.checkedBy)) + '</div>' : '') : '') + '</td></tr>';
    }).join('') + '</tbody></table>';
    const m = v.match;
    if (m && m.s !== 'yes' && !v.tp) h += '<div class="says" style="margin-top:14px"><div class="look"><b>Doesn’t match Tourplan.</b> ' + esc(m.why) + '<div class="mini">' + esc(first(m.by)) + ' gave it to ' + esc(nameOf(m.to)) + ', ' + esc(UI.when(m.at)) + '</div></div>' + (m.note ? '<div class="good"><b>' + esc(first(m.noteBy)) + ':</b> ' + esc(m.note) + '</div>' : '') + '</div>';
    const bits = [v.net !== '' ? 'net ' + V.cash(v.net, v.currency) : '', v.vat !== '' ? 'VAT ' + V.cash(v.vat, v.currency) : '', v.euro !== '' ? V.cash(v.euro, 'EUR') + ' in euro' : '', 'in on ' + UI.nice(v.receivedOn, true), v.tp ? 'gone to Tourplan' + (v.tp.batch ? ' in batch ' + v.tp.batch : '') + ', ' + UI.when(v.tp.at) + ' by ' + first(v.tp.by) : '', v.paidOn ? 'paid ' + UI.nice(v.paidOn, true) : ''].filter(Boolean);
    h += '<p class="mini">' + esc(bits.join(' · ')) + '</p>' + (v.notes ? '<p>' + esc(v.notes) + '</p>' : '');
    h += '<div class="acts">' + (v.file && !v.part ? '<button class="btn" data-do="doc">' + I('doc', 'sm') + 'Open the invoice</button>' : v.link ? '<a class="btn" href="' + esc(v.link) + '" target="_blank" rel="noopener noreferrer">' + I('link', 'sm') + 'Open the invoice</a>' : '') + (toCheck.length ? '<button class="btn p" data-do="right">' + (toCheck.length === 1 ? 'It’s right' : 'All ' + toCheck.length + ' are right') + '</button><button class="btn dngr" data-do="query">Query it</button>' : '') +
      (pays && !v.tp ? (m && m.s === 'yes' ? '<button class="btn" data-do="unmatch">Take the tick off</button>' : (v.state === 'tour' ? '' : '<button class="btn p" data-do="match">' + I('check', 'sm') + 'Matches Tourplan</button>') + '<button class="btn" data-do="nomatch">' + (m && m.s === 'no' ? 'Give it to someone else' : 'Doesn’t match') + '</button>') + '<button class="btn" data-do="tp">I’ve typed it into Tourplan</button>' : pays ? '<button class="btn" data-do="tp">Take it back out of Tourplan</button>' : '') + (v.mine ? '<button class="btn p" data-do="sorted">It’s sorted out</button>' : '') + (pays && (v.state === 'ok' || v.state === 'nofile') ? '<button class="btn p" data-do="paid">Paid</button>' : '') +
      (edit && v.state !== 'paid' ? '<button class="btn" data-do="edit">Change</button><button class="btn dngr" data-do="remove">Remove</button>' : '') + '</div></div>';
    side.innerHTML = h; side.classList.remove('hidden');
    side.querySelector('[data-close]').addEventListener('click', closeOne);
    side.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); b.innerHTML = I('check', 'sm') + 'Copied'; setTimeout(() => { b.innerHTML = I('copy', 'sm') + 'Copy'; }, 1500); } catch (e) { UI.toast('Copy it by hand: ' + b.dataset.copy, 6000); }
    }));
    side.querySelectorAll('[data-do]').forEach(b => b.addEventListener('click', () => {
      const a = b.dataset.do;
      if (a === 'edit') form(v);
      else if (a === 'doc') openDoc(v, b);
      else if (a === 'match') act(b, () => JOR.call('invoice.match', { id: v.id, rev: v.rev, s: 'yes' }), 'Ticked. It goes with the next batch.');
      else if (a === 'unmatch') act(b, () => JOR.call('invoice.match', { id: v.id, rev: v.rev, s: '' }), 'The tick is off.');
      else if (a === 'nomatch') ask('Doesn’t match Tourplan', '<p>' + esc(v.supplier + ' ' + v.invoiceNo) + ' goes on their list, and comes back to you when they have sorted it out.</p>' + UI.field('Who is to sort it out?', '<select class="in" name="to">' + UI.options([['', 'Choose…']].concat(data.givers.map(p => [p.id, p.name + (p.id === me.id ? ' (me)' : '')])), (fileOf((v.lines[0] || {}).ref) || {}).am || '') + '</select>') + UI.field('What doesn’t match?', '<textarea class="in" name="why" data-focus>' + esc(V.check(v).filter(s => s.k === 'cost').map(s => s.t).join(' ')) + '</textarea>'), 'Give it to them', el => JOR.call('invoice.match', { id: v.id, rev: v.rev, s: 'no', to: el.querySelector('[name=to]').value, why: el.querySelector('[name=why]').value }), 'It’s on their list.');
      else if (a === 'sorted') ask('It’s sorted out', UI.field('What did you find, or change?', '<textarea class="in" name="why" data-focus placeholder="e.g. Voucher changed to 23 people in Tourplan"></textarea>'), 'Send it back', el => JOR.call('invoice.match', { id: v.id, rev: v.rev, s: 'back', why: el.querySelector('[name=why]').value }).then(() => { openId = null; }), 'Back with accounts.');
      else if (a === 'tp') act(b, () => JOR.call('invoice.tourplan', { id: v.id, rev: v.rev, on: !v.tp }), v.tp ? 'Out again. It can be changed, or go in another batch.' : 'Marked as gone to Tourplan.');
      else if (a === 'right') act(b, async () => { for (const x of toCheck) await JOR.call('bill.check', { id: x.id, rev: x.rev, ok: true }); }, 'Checked. Accounts can pay it.');
      else if (a === 'query') ask('Query ' + v.supplier + ' ' + v.invoiceNo, (toCheck.length > 1 ? UI.field('Which tour', '<select class="in" name="b">' + UI.options(toCheck.map(x => [x.id, x.ref + ' ' + clientOf(x.ref)]), toCheck[0].id) + '</select>') : '') + UI.field('What’s wrong with it?', '<textarea class="in" name="why" data-focus placeholder="e.g. Charged for 27, we had 25"></textarea>'), 'Query it', el => {
        const x = toCheck.length > 1 ? toCheck.find(y => y.id === el.querySelector('[name=b]').value) : toCheck[0];
        return JOR.call('bill.check', { id: x.id, rev: x.rev, ok: false, query: el.querySelector('[name=why]').value });
      }, 'Queried.');
      else if (a === 'paid') ask('Paid ' + v.supplier + ' ' + v.invoiceNo + '?', '<p>' + esc(cash(v.total, v)) + (v.lines.length > 1 ? ', for ' + v.lines.length + ' tours. Each tour’s bill is marked paid with it.' : '.') + '</p>' + UI.field('Paid on', '<input class="in" type="date" name="on" value="' + data.today + '" data-focus>'), 'Mark it paid', el => JOR.call('invoice.paid', { id: v.id, rev: v.rev, paidOn: el.querySelector('[name=on]').value }), 'Marked paid.');
      else if (a === 'remove') ask('Remove ' + v.supplier + ' ' + v.invoiceNo + '?', '<p>It comes off this list and off the tours’ bills. The log keeps who removed it.</p>', 'Remove it', async () => { await JOR.call('invoice.remove', { id: v.id }); openId = null; }, 'Removed.', true);
    }));
  }
  function closeOne() { openId = null; $('#side').classList.add('hidden'); $('#side').innerHTML = ''; history.replaceState(null, '', '#'); }
  async function refresh(msg) { await load(); bars(); render(); if (openId && data.invoices.some(v => v.id === openId)) openOne(openId); else closeOne(); if (msg) UI.toast(msg); }
  async function act(btn, fn, msg) { btn.disabled = true; try { await fn(); await refresh(msg); } catch (e) { btn.disabled = false; await refresh(); UI.toast(e.message, 6000); } }
  const ask = (title, body, ok, run, msg, danger) => UI.dialog({ title: title, body: body + '<div class="err" data-err></div>', foot: '<button class="btn" data-x>Cancel</button><button class="btn ' + (danger ? 'dngr' : 'p') + '" data-ok>' + esc(ok) + '</button>',
    on: (el, close) => el.querySelector('[data-ok]').addEventListener('click', async e => { e.target.disabled = true; try { await run(el); close(); await refresh(msg); } catch (x) { e.target.disabled = false; if (x.stale) { close(); await refresh(); UI.toast(x.message, 6000); } else el.querySelector('[data-err]').textContent = x.message; } }) });

  /* The document that came with the email. */
  async function docOf(v) { const r = await JOR.call('invoice.file', { id: v.id }); return new File([Uint8Array.from(atob(r.data), c => c.charCodeAt(0))], r.name, { type: r.type }); }
  async function keepDoc(id, f) {
    if (f.size > 12 * 1024 * 1024) throw new Error(f.name + ' is over 12 MB. Save a smaller copy and try again.');
    const b = new Uint8Array(await f.arrayBuffer());
    let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
    return JOR.call('invoice.attach', { id: id, name: f.name, data: btoa(s) });
  }
  function addDoc(id) {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.pdf,.jpg,.jpeg,.png,.webp';
    i.addEventListener('change', async () => { if (!i.files[0]) return; try { await keepDoc(id, i.files[0]); await refresh('The invoice is on it.'); } catch (x) { UI.toast(x.message, 6000); } });
    i.click();
  }
  async function openDoc(v, btn) {
    const w = window.open('', '_blank'); btn.disabled = true;                 // opened on the click itself, so it isn't taken for a pop-up
    try { const u = URL.createObjectURL(await docOf(v)); if (w) w.location.href = u; else location.href = u; setTimeout(() => URL.revokeObjectURL(u), 60000); } catch (e) { if (w) w.close(); UI.toast(e.message, 6000); }
    btn.disabled = false;
  }

  /* ══ To Tourplan ════════════════════════════════════════════════════ */
  const total = l => { const s = {}; l.forEach(v => { s[v.currency] = V.r2((s[v.currency] || 0) + (v.kind === 'credit' ? -1 : 1) * v.total); }); return Object.keys(s).sort().map(c => (s[c] < 0 ? '−' : '') + V.cash(Math.abs(s[c]), c)).join(' and '); };
  const n_ = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  function saveBatch(b) {
    const list = data.invoices.filter(v => v.tp && +v.tp.batch === +b);
    UI.download('Tourplan import - batch ' + b + '.csv', new Blob([V.csv(V.uploadRows(list, list[0].tp.vat))], { type: 'text/csv' }));
  }
  let vatWay = 'split'; try { vatWay = localStorage.getItem('jor.inv.vat') === 'whole' ? 'whole' : 'split'; } catch (e) { }
  function toTourplan() {
    const waiting = data.invoices.filter(v => tpOf(v) === 'go'), go = waiting.filter(v => !V.blocked(v, vatWay)), held = waiting.filter(v => V.blocked(v, vatWay)), same = data.invoices.filter(v => (tpOf(v) === 'none' || tpOf(v) === 'back') && V.agrees(v));
    const past = {}; data.invoices.forEach(v => { if (v.tp && v.tp.batch) (past[v.tp.batch] = past[v.tp.batch] || []).push(v); });
    UI.dialog({ title: 'To Tourplan', wide: true, body: (same.length ? '<div class="okbox">' + n_(same.length, 'more invoice') + ' not ticked yet ' + (same.length === 1 ? 'has' : 'have') + ' a voucher for every tour and the same cost in Tourplan as on the invoice. <button class="btn sm" data-same>Tick ' + (same.length === 1 ? 'it' : 'them') + '</button></div>' : '') +
      (go.length ? '<p><b>' + n_(go.length, 'invoice') + '</b> ' + (go.length === 1 ? 'is' : 'are') + ' ready: <b>' + esc(total(go)) + '</b>. The file is for Tourplan’s own Import Invoices (Financials › Accounting › Accounts Payable), a row for each voucher. They are marked as gone as it downloads, so none can go twice.</p>' : waiting.length ? '<p>None of the ticked invoices can go in the file yet.</p>' : '<p>Nothing is waiting to go. Tick “Matches” on an invoice and it waits here.</p>') +
      (waiting.length ? UI.field('VAT', '<select class="in" name="vat">' + UI.options([['split', 'In its own column'], ['whole', 'Left in the cost: one amount, no tax']], vatWay) + '</select>') : '') +
      (held.length ? '<div class="warnbox"><b>' + n_(held.length, 'ticked invoice') + ' can’t go in the file, and ' + (held.length === 1 ? 'stays' : 'stay') + ' here:</b>' + held.slice(0, 12).map(v => '<div>' + esc(v.supplier + ' ' + v.invoiceNo + ': ' + V.blocked(v, vatWay)) + '</div>').join('') + (held.length > 12 ? '<div>and ' + (held.length - 12) + ' more</div>' : '') + '</div>' : '') +
      (Object.keys(past).length ? '<h3 class="fh">Gone already</h3><table class="tl"><tbody>' + Object.keys(past).sort((a, b) => b - a).slice(0, 30).map(b => '<tr><td><b>Batch ' + esc(b) + '</b><div class="mini">' + esc(UI.when(past[b][0].tp.at)) + ', ' + esc(first(past[b][0].tp.by)) + '</div></td><td>' + n_(past[b].length, 'invoice') + '</td><td class="num">' + esc(total(past[b])) + '</td><td class="num"><button class="btn sm" data-again="' + esc(b) + '">Download again</button> <button class="btn sm" data-undo="' + esc(b) + '">Put it back</button></td></tr>').join('') + '</tbody></table>' : '') + '<div class="err" data-err></div>',
      foot: '<button class="btn" data-x>Close</button>' + (go.length ? '<button class="btn p" data-ok>' + I('down', 'sm') + 'Download ' + n_(go.length, 'invoice') + '</button>' : ''),
      on: (el, close) => {
        const sel = el.querySelector('[name=vat]');
        if (sel) sel.addEventListener('change', () => { vatWay = sel.value; try { localStorage.setItem('jor.inv.vat', vatWay); } catch (e) { } close(); toTourplan(); });
        const run = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (x) { btn.disabled = false; el.querySelector('[data-err]').textContent = x.message; } };
        const ok = el.querySelector('[data-ok]'), sm = el.querySelector('[data-same]');
        if (ok) ok.addEventListener('click', () => run(ok, async () => { const r = await JOR.call('invoice.batch', { vat: vatWay }); close(); await refresh('Batch ' + r.batch + ': ' + n_(r.n, 'invoice') + ', marked as gone.'); saveBatch(r.batch); }));
        if (sm) sm.addEventListener('click', () => run(sm, async () => { await JOR.call('invoice.match', { ids: same.map(v => v.id) }); close(); await refresh(); toTourplan(); }));
        el.querySelectorAll('[data-again]').forEach(b => b.addEventListener('click', () => saveBatch(b.dataset.again)));
        el.querySelectorAll('[data-undo]').forEach(b => b.addEventListener('click', async () => { if (await UI.confirm('Put batch ' + b.dataset.undo + ' back?', 'Only if the upload did not go in. All of it waits to go again, so anything that did reach Tourplan would go twice.', 'Put it back', true)) run(b, async () => { await JOR.call('invoice.unbatch', { batch: +b.dataset.undo }); close(); await refresh('Batch ' + b.dataset.undo + ' is waiting again.'); toTourplan(); }); }));
      } });
  }

  /* ══ Putting one in ═════════════════════════════════════════════════ */
  const emptyLine = () => ({ ref: '', tp: '', vouchers: [], what: '', pax: '', amount: '', cost: '' });
  function form(v, file) {
    v = v || {};
    let doc = null, lines = (v.lines && v.lines.length ? v.lines : [emptyLine()]).map(l => Object.assign(emptyLine(), l)), url = '';
    const isNew = !v.id, sups = data.suppliers.map(s => ({ v: s.name, t: s.name, h: s.town || '' }));
    if (v.supplier && !sups.some(s => s.v === v.supplier)) sups.push({ v: v.supplier, t: v.supplier, h: '' });
    const dlg = UI.dialog({
      title: isNew ? 'An invoice in' : v.state === 'new' ? 'Confirm this invoice' : 'Change ' + v.supplier + ' ' + v.invoiceNo, wide: true,
      body: '<div class="left"><div class="drop" data-drop>' + (v.file ? 'JORIS has this invoice. Drop another here to replace it' : 'Drop the invoice here. It shows beside the form and is kept with it') + ', or <button class="btn sm" data-pickfile>choose it</button><input type="file" accept=".pdf,image/*" class="hidden" data-file></div>' + (v.state === 'new' ? '<div class="says" style="margin:0 0 14px"><div class="fix">Read from the email' + (v.mailFrom ? ' ' + esc(v.mailFrom) + ' sent' : '') + '. Check each figure against the invoice, then confirm it.' + (v.unsure ? ' Not sure about: ' + esc(v.unsure) : '') + '</div>' + (v.copy ? '<div class="stop">This supplier’s invoice with this number is already in. It looks like a copy.</div>' : '') + '</div>' : '') +
        '<div class="g2">' + UI.field('Supplier', UI.pick('supplier', sups, v.supplier || '', { free: true, focus: isNew, placeholder: 'Start typing the supplier' })) + UI.field('What they are', '<select class="in" name="type">' + UI.options(Object.keys(TYPE).map(k => [k, TYPE[k]]), v.type || 'other') + '</select>') + '</div>' +
        '<div class="g3">' + UI.field('Invoice number', '<input class="in" name="invoiceNo" autocomplete="off" value="' + esc(v.invoiceNo || '') + '">', 'Reference in Tourplan') + UI.field('Invoice date', '<input class="in" type="date" name="invoiceDate" value="' + esc(v.invoiceDate || '') + '">', 'Transaction date in Tourplan') + UI.field('Payment due', '<input class="in" type="date" name="dueOn" value="' + esc(v.dueOn || '') + '">') + '</div>' +
        '<div class="g3">' + UI.field('Total to pay', UI.moneyIn('total', v.total), 'Expected total in Tourplan') + UI.field('Net', UI.moneyIn('net', v.net)) + UI.field('VAT', UI.moneyIn('vat', v.vat)) + '</div>' +
        '<div class="g3">' + UI.field('Currency', '<select class="in" name="currency">' + UI.options([['EUR', 'Euro'], ['GBP', 'Sterling'], ['USD', 'US dollars'], ['CHF', 'Swiss francs'], ['CAD', 'Canadian dollars']], v.currency || 'EUR') + '</select>') + '<div data-euro>' + UI.field('What it comes to in euro', UI.moneyIn('euro', v.euro)) + '</div>' + UI.field('This is', '<select class="in" name="kind">' + UI.options([['invoice', 'An invoice'], ['credit', 'A credit note']], v.kind || 'invoice') + '</select>') + '</div>' +
        '<h3 class="fh">Which tours it is for</h3><div class="lh"><span>Tour</span><span>Tourplan ref</span><span>Voucher numbers</span><span>People</span><span>On the invoice</span><span>In Tourplan</span><span></span></div><div data-lines></div>' +
        '<div class="more"><button class="btn sm" data-addline>' + I('plus', 'sm') + 'Another tour</button><button class="btn sm" data-paste>Paste from Tourplan</button><button class="btn sm" data-sheet>From a spreadsheet</button><input type="file" accept=".xlsx,.csv" class="hidden" data-sheetfile></div>' +
        '<div class="says" data-says></div><h3 class="fh">If you want them</h3><div class="g3">' + UI.field('Their bank account (IBAN)', '<input class="in" name="iban" autocomplete="off" value="' + esc(v.iban || '') + '">', 'JORIS says if it changes from one invoice to the next.') + UI.field('Their code in Tourplan', '<input class="in" name="tpCode" autocomplete="off" value="' + esc(v.tpCode || '') + '">', 'Filled in when you paste from Select Vouchers.') + UI.field('Where the invoice is kept (link)', '<input class="in" name="link" placeholder="https://" value="' + esc(v.link || '') + '">', 'Only if it is kept somewhere else. One dropped on this form is kept in JORIS.') + '</div>' + UI.field('Note', '<input class="in" name="notes" value="' + esc(v.notes || '') + '">') + '</div><div class="right"><p data-name></p><div class="pic hidden"></div></div>',
      foot: '<div class="err" data-err style="flex:1;align-self:center"></div>' + (v.state === 'new' ? '<button class="btn dngr" data-bin>Not one to keep</button>' : '') + '<button class="btn" data-x>Cancel</button><button class="btn p" data-ok>' + (isNew ? 'Put it in' : v.state === 'new' ? 'Confirm' : 'Save') + '</button>'
    });
    const el = dlg.el, q = s => el.querySelector(s), val = n => q('[name=' + n + ']').value.trim();
    el.classList.add('inform');
    UI.money(el);
    const set = (n, x) => { const e = q('[name=' + n + ']'); if (!e || x === undefined || x === null) return; e.value = e.hasAttribute('data-money') && x !== '' ? UI.groupDigits((+x).toFixed(2)) : x; };
    const cur = () => val('currency');

    function drawLines() {
      q('[data-lines]').innerHTML = lines.map((l, i) => '<div class="rows" data-i="' + i + '"><div class="r1"><input class="in" data-l="ref" placeholder="27/1001" aria-label="Tour reference" value="' + esc(l.ref) + '"><input class="in" data-l="tp" placeholder="BLGR…" aria-label="Tourplan reference" value="' + esc(l.tp) + '"><input class="in" data-l="vouchers" placeholder="e.g. 12345, 12346" aria-label="Voucher numbers" value="' + esc(l.vouchers.join(', ')) + '">' +
        '<input class="in num" data-l="pax" inputmode="numeric" aria-label="People" value="' + esc(l.pax) + '"><input class="in num" data-l="amount" data-money aria-label="Amount on the invoice"' + (lines.length === 1 ? ' placeholder="all of it"' : '') + ' value="' + esc(l.amount === '' ? '' : (+l.amount).toFixed(2)) + '"><input class="in num" data-l="cost" data-money aria-label="Cost in Tourplan" value="' + esc(l.cost === '' ? '' : (+l.cost).toFixed(2)) + '"><button class="btn ghost sm" data-del title="Take this line off">' + I('x', 'sm') + '</button></div>' +
        '<div class="r2"><span class="who"></span><input class="in" data-l="what" placeholder="What it is for, e.g. Lunch, 2 December" aria-label="What it is for" value="' + esc(l.what) + '"><span></span></div></div>').join('');
      UI.money(q('[data-lines]')); whoes(); says();
    }
    function whoes() { el.querySelectorAll('.rows').forEach(r => { const l = lines[+r.dataset.i], f = l.ref && fileOf(l.ref), w = r.querySelector('.who'); w.textContent = f ? f.agent : l.ref ? 'not in JORIS' : ''; w.title = w.textContent; w.classList.toggle('bad', !!l.ref && !f); }); }
    const gather = () => { const ls = lines.filter(l => l.ref || l.tp || l.vouchers.length || l.what || l.amount !== '').map(l => Object.assign({}, l)); if (ls.length === 1 && ls[0].amount === '') ls[0].amount = UI.num(val('total')); return { total: UI.num(val('total')), net: UI.num(val('net')), vat: UI.num(val('vat')), euro: UI.num(val('euro')), currency: cur(), lines: ls }; };
    function says() {
      const g = gather();
      q('[data-euro]').style.visibility = cur() === 'EUR' ? 'hidden' : 'visible';
      if (g.total === '') { q('[data-says]').innerHTML = ''; return; }
      const list = V.check(g, r => !!fileOf(r));
      q('[data-says]').innerHTML = list.length ? list.map(s => '<div class="' + s.sev + '">' + esc(s.t) + '</div>').join('') : '<div class="good">Everything on it adds up.</div>';
    }
    /* A line as it is typed: a reference is tidied, a Tourplan number finds its tour, and a tour its Tourplan number. */
    q('[data-lines]').addEventListener('input', e => { const k = e.target.dataset.l, r = e.target.closest('.rows'); if (!k || !r) return; const l = lines[+r.dataset.i]; l[k] = k === 'vouchers' ? V.vouchers(e.target.value) : k === 'amount' || k === 'cost' ? UI.num(e.target.value) : e.target.value.trim(); if (k === 'ref') { const p = RU.parseRef(l.ref); if (p) l.ref = p.ref; whoes(); } says(); });
    q('[data-lines]').addEventListener('change', e => {
      const k = e.target.dataset.l, r = e.target.closest('.rows'); if (!r) return;
      const l = lines[+r.dataset.i], put = (n, x) => { l[n] = x; r.querySelector('[data-l=' + n + ']').value = x; };
      if (k === 'ref' && l.ref) { const p = RU.parseRef(l.ref); if (p) put('ref', p.ref); const f = fileOf(l.ref); if (f && f.bl && !l.tp) put('tp', V.tpRefsIn(f.bl)[0] || f.bl); }
      if (k === 'tp' && l.tp) { put('tp', V.tpRefsIn(l.tp)[0] || l.tp); const t = data.tours[V.tpKey(l.tp)]; if (t && !l.ref) put('ref', t); }
      whoes(); says();
    });
    q('[data-lines]').addEventListener('click', e => { const b = e.target.closest('[data-del]'); if (!b) return; lines.splice(+b.closest('.rows').dataset.i, 1); if (!lines.length) lines = [emptyLine()]; drawLines(); });
    q('[data-addline]').addEventListener('click', () => { lines.push(emptyLine()); drawLines(); const all = el.querySelectorAll('[data-l=ref]'); all[all.length - 1].focus(); });
    ['total', 'net', 'vat', 'euro', 'currency'].forEach(n => q('[name=' + n + ']').addEventListener('input', says));
    q('[name=supplier]').addEventListener('change', () => { const s = data.suppliers.find(x => x.name === val('supplier')); if (s && TYPE[s.type]) set('type', s.type); });

    /* The rows copied from Tourplan's Select Vouchers: a voucher goes to the line for its tour, and its cost is set against the invoice. */
    q('[data-paste]').addEventListener('click', () => UI.dialog({ title: 'Paste from Tourplan', body: '<p>In Tourplan’s Creditors, open <b>Select Vouchers</b>, select the rows that belong to this invoice, copy them and paste them here.</p>' + UI.field('The rows', '<textarea class="in" name="rows" rows="8" data-focus></textarea>') + '<div class="err" data-err></div>', foot: '<button class="btn" data-x>Cancel</button><button class="btn p" data-ok>Use them</button>',
      on: (d, close) => d.querySelector('[data-ok]').addEventListener('click', () => {
        const got = V.voucherList(d.querySelector('[name=rows]').value);
        if (!got.length) { d.querySelector('[data-err]').textContent = 'No voucher rows in that. Each row needs its voucher, date, booking name, reference, supplier, currency and amount.'; return; }
        useVouchers(got); close(); UI.toast(got.length + ' voucher' + (got.length === 1 ? '' : 's') + ' in.');
      }) }));
    function useVouchers(got) {
      lines = lines.filter(l => l.ref || l.tp || l.vouchers.length || l.what || l.amount !== '');
      const seen = [], codes = uniq(got.map(x => x.supplier));
      if (codes.length === 1) set('tpCode', codes[0]);
      /* A line for each voucher. Where one tour has several, its amount on the invoice is shared out by what Tourplan has for each, and any difference is left on the last, where it shows. */
      got.forEach(x => {
        const ref = x.ref || data.tours[V.tpKey(x.tp)] || '', mine = y => (ref && y.ref === ref) || (x.tp && V.tpKey(y.tp) === V.tpKey(x.tp));
        let l = lines.find(y => y.vouchers.includes(x.voucher)) || lines.find(y => !seen.includes(y) && mine(y) && (!y.vouchers.length || y.cost === '')) || (got.length === 1 && lines.length === 1 && !lines[0].ref ? lines[0] : null);
        if (!l) { l = emptyLine(); const near = lines.filter(mine).pop(); if (near) { l.what = near.what; lines.splice(lines.indexOf(near) + 1, 0, l); } else lines.push(l); }
        seen.push(l);
        if (!l.ref) l.ref = ref;
        if (!l.tp) l.tp = x.tp;
        l.vouchers = [x.voucher]; l.cost = x.amount;
      });
      uniq(seen.map(l => l.ref || l.tp)).forEach(k => {
        const g = lines.filter(l => seen.includes(l) && (l.ref || l.tp) === k); if (g.length < 2) return;
        const all = V.r2(g.reduce((s, l) => s + (+l.amount || 0), 0)) || (lines.length === g.length ? UI.num(val('total')) : 0); if (!all) return;
        let left = all; g.forEach((l, i) => { l.amount = i === g.length - 1 ? V.r2(left) : Math.min(l.cost, V.r2(left)); left -= l.amount; });
      });
      drawLines();
    }
    /* A supplier's own sheet behind a monthly invoice: each row that names one of JOR's tours is a line. */
    q('[data-sheet]').addEventListener('click', () => q('[data-sheetfile]').click());
    q('[data-sheetfile]').addEventListener('change', async e => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      try { const got = fromSheet(await SHEET.read(f)); if (!got.length) throw new Error('No tour references like 27/1001 in ' + f.name + '.'); lines = got; drawLines(); UI.toast(got.length + ' tours from ' + f.name + '.'); } catch (x) { UI.toast(x.message, 6000); }
    });
    drawLines();

    async function show(f) {
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(f);
      el.classList.add('beside');
      const right = q('.right'), old = right.querySelector('iframe'), pic = right.querySelector('.pic');
      if (old) old.remove();
      q('[data-name]').textContent = f.name;
      if (/^image\//.test(f.type)) { pic.innerHTML = '<img alt="The invoice">'; pic.firstChild.src = url; pic.classList.remove('hidden'); }
      else { pic.classList.add('hidden'); const fr = document.createElement('iframe'); fr.title = 'The invoice'; fr.src = url + '#navpanes=0&view=FitH'; right.appendChild(fr); }
      q('[data-drop]').classList.add('hidden');
    }
    const dz = q('[data-drop]');
    q('[data-pickfile]').addEventListener('click', () => q('[data-file]').click());
    q('[data-file]').addEventListener('change', e => { if (e.target.files[0]) { doc = e.target.files[0]; show(doc); } });
    el.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('over'); });
    el.addEventListener('dragleave', () => dz.classList.remove('over'));
    el.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); document.body.classList.remove('drop'); dz.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) /\.(xlsx|csv)$/i.test(f.name) ? SHEET.read(f).then(t => { const g = fromSheet(t); if (g.length) { lines = g; drawLines(); } }).catch(x => UI.toast(x.message)) : show(doc = f); });
    q('[data-ok]').addEventListener('click', async e => {
      const g = gather(), s = data.suppliers.find(x => x.name === val('supplier'));
      e.target.disabled = true; q('[data-err]').textContent = '';
      try {
        const r = await JOR.call('invoice.save', { invoice: Object.assign(g, { id: v.id, rev: v.rev, supplierId: s ? s.id : '', supplier: val('supplier'), type: val('type'), kind: val('kind'), invoiceNo: val('invoiceNo'), invoiceDate: val('invoiceDate'), dueOn: val('dueOn'), receivedOn: v.receivedOn || '', iban: val('iban'), tpCode: val('tpCode'), link: val('link'), notes: val('notes') }) });
        let kept = '';
        if (doc) try { await keepDoc(r.invoice.id, doc); } catch (x) { kept = x.message; }        // the invoice is in either way
        if (url) URL.revokeObjectURL(url);
        dlg.close(); openId = r.invoice.id; await refresh(isNew ? 'It’s in.' : v.state === 'new' ? 'Confirmed.' : 'Saved.'); if (kept) UI.toast('The invoice is in, but its document wasn’t kept: ' + kept, 8000);
      } catch (x) { e.target.disabled = false; q('[data-err]').textContent = x.message; }
    });
    if (file) show(doc = file);
    const bin = q('[data-bin]');
    if (bin) bin.addEventListener('click', async () => { if (!await UI.confirm('Take it off the list?', 'For an email that isn’t an invoice, or a copy of one. The email itself stays in the mailbox.', 'Take it off', true)) return; try { await JOR.call('invoice.remove', { id: v.id }); dlg.close(); openId = null; await refresh('Taken off.'); } catch (x) { q('[data-err]').textContent = x.message; } });
    if (v.file && v.state === 'new') docOf(v).then(f => { if (document.body.contains(el)) show(f); }).catch(x => UI.toast(x.message, 6000));
    return { vouchers: useVouchers, show: show };
  }
  const fromSheet = V.fromSheet;

  /* ══ Out ════════════════════════════════════════════════════════════ */
  /* A row for each tour, so the sheet can be filtered by client; the invoice's own total only on its first row, so a column adds up. */
  function sheetRows() {
    const out = [['Invoice number', 'Invoice date', 'Supplier', 'Kind', 'Client', 'Tour', 'Tourplan ref', 'Vouchers', 'What for', 'People', 'Currency', 'This tour', 'In Tourplan', 'Invoice total', 'Due', 'Where it stands', 'Tourplan', 'Paid on', 'Link']];
    rows().forEach(v => { const sg = v.kind === 'credit' ? -1 : 1; (v.lines.length ? v.lines : [emptyLine()]).forEach((l, i) => out.push([v.invoiceNo, V.tpDate(v.invoiceDate), v.supplier, TYPE[v.type] || 'Other', clientOf(l.ref), l.ref, l.tp, l.vouchers.join(', '), l.what, l.pax, v.currency, l.amount === '' ? '' : sg * l.amount, l.cost === '' ? '' : sg * l.cost, i ? '' : sg * v.total, V.tpDate(v.dueOn), V.STATE[v.state], { new: '', none: '', go: 'Matches', no: 'Doesn’t match', back: 'Sorted out', gone: 'Gone' + (v.tp && v.tp.batch ? ', batch ' + v.tp.batch : '') }[tpOf(v)], V.tpDate(v.paidOn), v.link])); });
    return out;
  }
  $('#xl').addEventListener('click', () => UI.download('Supplier invoices ' + data.today + '.xlsx', SHEET.write([{ name: 'Supplier invoices', rows: sheetRows() }])));
  $('#pr').addEventListener('click', () => { const x = sheetRows(), keep = [0, 1, 2, 4, 5, 7, 10, 11, 14, 15]; UI.printSheet('<div class="invp"><h2>Supplier invoices</h2><p>' + esc(UI.nice(data.today, true)) + '</p><table><thead><tr>' + keep.map(k => '<th>' + esc(x[0][k]) + '</th>').join('') + '</tr></thead><tbody>' + x.slice(1).map(r => '<tr>' + keep.map(k => '<td>' + esc(k === 11 && r[k] !== '' ? (+r[k]).toFixed(2) : r[k]) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>', true); });

  /* ══ Wiring ═════════════════════════════════════════════════════════ */
  $('#add').addEventListener('click', () => form());
  $('#q').addEventListener('input', e => { filt.q = e.target.value; render(); });
  [['#ty', 'ty'], ['#cl', 'cl'], ['#mo', 'mo']].forEach(x => $(x[0]).addEventListener('change', e => { filt[x[1]] = e.target.value; render(); }));
  $('#tpchips').addEventListener('click', e => { if (e.target.closest('#tpgo')) { toTourplan(); return; } const b = e.target.closest('[data-st]'); if (b) { filt.st = filt.st === b.dataset.st ? 'all' : b.dataset.st; render(); } });
  $('#view').addEventListener('change', async e => {
    const c = e.target.closest('[data-match]'); if (!c) return;
    const v = data.invoices.find(x => x.id === c.dataset.match); c.disabled = true;
    try { const r = await JOR.call('invoice.match', { id: v.id, rev: v.rev, s: c.checked ? 'yes' : '' }); data.invoices[data.invoices.indexOf(v)] = r.invoice; render(); if (openId === v.id) openOne(v.id); }
    catch (x) { await refresh(); UI.toast(x.message, 6000); }
  });
  $('#chips').addEventListener('click', e => { const b = e.target.closest('[data-st]'); if (b) { filt.st = b.dataset.st; render(); } });
  $('#view').addEventListener('click', e => {
    const s = e.target.closest('[data-sort]');
    if (s) { const k = s.dataset.sort; sort = { k: k, up: sort.k === k ? !sort.up : k !== 'date' && k !== 'total' }; render(); return; }
    const dc = e.target.closest('[data-doc]');
    const ad = e.target.closest('[data-adddoc]');
    if (ad) { addDoc(ad.dataset.adddoc); return; }
    if (dc) { openDoc(data.invoices.find(x => x.id === dc.dataset.doc), dc); return; }
    if (e.target.closest('a') || e.target.closest('.mt')) return;
    const o = e.target.closest('[data-open]'); if (o) openOne(o.dataset.open);
  });
  $('#view').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.open) openOne(e.target.dataset.open); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && openId && !document.querySelector('.scrim')) closeOne(); });
  /* An invoice dropped anywhere on the page opens the form with it. */
  if (edit) {
    document.addEventListener('dragover', e => { e.preventDefault(); if (!document.querySelector('.scrim')) document.body.classList.add('drop'); });
    document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
    document.addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drop'); const f = e.dataTransfer.files[0]; if (f && data && !document.querySelector('.scrim')) form(null, f); });
  }
  window.addEventListener('hashchange', () => { const id = hash().get('id'); if (id && id !== openId && data) openOne(id); });

  try { await JOR.live('invoice.list', null, r => { data = r; bars(); render(); if (openId) { if (data.invoices.some(v => v.id === openId)) openOne(openId); else closeOne(); } }); } catch (e) { $('#view').innerHTML = '<div class="card pad empty">' + esc(e.message) + '</div>'; return; }
  if (hash().get('id')) openOne(hash().get('id'));
  if (hash().get('q')) { filt.q = hash().get('q'); $('#q').value = filt.q; render(); }
  window.JORINV = { data: () => data, form: form, fromSheet: fromSheet };
})();
