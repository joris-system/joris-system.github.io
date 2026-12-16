/* ═══════════════════════════════════════════════════════════════════════
   JORIS — the TTD sheet
   A person's things to do in the columns JOR keeps in Excel ("TTD Official"):
   date added, priority, working on today, days on TTD, completion date,
   client, date of travel, reference, date of comment, comment. JORIS fills
   in what it knows; a person gives the priority, the tick, a date, a comment.
   The same sheet opens for a colleague or a team the person may see, prints,
   and comes out in Excel in JOR's own layout.
   ═══════════════════════════════════════════════════════════════════════ */
(async function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = UI.esc, I = UI.icon, RU = window.JOR_RULES, D = UI.D;
  const me = await JOR.me();
  UI.topBar('Things to do', 'JORIS', me);
  const hash = () => new URLSearchParams(location.hash.slice(1));
  let d = null, people = [], filter = 'all', who = hash().get('who') || '';

  $('#add').innerHTML = I('plus', 'sm') + 'Add a TTD';
  $('#xl').innerHTML = I('down', 'sm') + 'Excel';
  $('#pr').innerHTML = I('print', 'sm') + 'Print';
  if (!me.perms['tasks.give']) $('#add').classList.add('hidden');

  const irish = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : (iso || '');
  /* Short dates, so the comment is on the screen without scrolling: 19 Nov, and the year where it isn't this one. */
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const short = (iso, year) => /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? +iso.slice(8, 10) + ' ' + MON[+iso.slice(5, 7) - 1] + (year || (d && iso.slice(0, 4) !== d.today.slice(0, 4)) ? ' ' + iso.slice(0, 4) : '') : (iso || '');
  const dayOrText = v => short(v, true);
  function hrefOf(x) {
    const g = x.go || {};
    if (x.part === 'home' || !x.part) return '';
    const base = JOR.ROOT + x.part + '/';
    if (g.complaint) return base + '#complaint=' + encodeURIComponent(g.complaint);
    if (g.ref) return base + '#ref=' + encodeURIComponent(g.ref);
    if (g.invoice) return base + '#id=' + encodeURIComponent(g.invoice);
    if (g.chase) return base + '#chase';
    return base;
  }
  const shown = () => (d ? d.rows : []).filter(r => filter === 'all' || (filter === 'today' ? r.today === 'yes' : filter === 'late' ? (r.target && r.target < d.today) : true));

  async function load(quiet) {
    try {
      const r = await JOR.call('ttd.list', who ? { who: who } : {});
      d = r; who = r.who.id;
    } catch (e) {
      if (who && who !== me.id && !quiet) { who = ''; return load(true); }       // a list they may not open: their own instead
      $('#view').innerHTML = '<div class="card pad empty">' + esc(e.message) + '</div>'; return;
    }
    draw();
  }

  function rowHtml(r, team) {
    const href = hrefOf(r), mine = r.who === me.id;
    const pr = '<select class="pr p' + esc(r.priority) + (r.prioritySet ? '' : ' auto') + '" data-pr="' + esc(r.key) + '" aria-label="Priority" title="' + (r.prioritySet ? 'Priority' : 'Priority as JORIS has it, from how pressing it is. Change it to make it yours.') + '">' +
      UI.options([['1', '1'], ['2', '2'], ['3', '3']], r.priority) + '</select>';
    const late = r.target && r.target < d.today;
    return '<tr data-key="' + esc(r.key) + '" class="p' + esc(r.priority) + (r.today === 'yes' ? ' on' : '') + '">' +
      (team ? '<td class="whoc">' + esc(r.whoName.split(' ')[0]) + '</td>' : '') +
      '<td class="nw">' + (r.added ? esc(short(r.added)) : '<span class="mini">—</span>') + '</td>' +
      '<td class="c">' + pr + '</td>' +
      '<td class="c"><input type="checkbox" class="tick" data-today="' + esc(r.key) + '"' + (r.today === 'yes' ? ' checked' : '') + ' aria-label="Actively working on today"></td>' +
      '<td class="num days">' + (r.days === '' ? '' : '<span class="dy' + (+r.days > 30 ? ' d3' : +r.days > 7 ? ' d2' : '') + '">' + r.days + '</span>') + '</td>' +
      '<td><input type="date" class="dt' + (late ? ' late' : '') + (r.targetSet || r.task ? ' mine' : '') + '" data-target="' + esc(r.key) + '" value="' + esc(r.target) + '" aria-label="Completion date"></td>' +
      '<td class="what">' + (href ? '<a href="' + esc(href) + '">' + esc(r.what) + '</a>' : '<a>' + esc(r.what) + '</a>') + (r.detail ? '<span>' + esc(r.detail) + '</span>' : '') +
        (r.cover ? '<span>covering for ' + esc(r.cover) + '</span>' : '') +
        (r.task ? '<div class="acts"><button class="btn sm" data-done="' + esc(r.task) + '">Done</button><button class="btn sm" data-edit="' + esc(r.task) + '">Change</button></div>' : '') + '</td>' +
      '<td>' + esc(r.client || '') + '</td>' +
      '<td class="nw">' + esc(dayOrText(r.dot)) + '</td>' +
      '<td class="nw">' + (r.ref ? '<a class="ref" href="' + esc(JOR.ROOT + 'register/#ref=' + encodeURIComponent(r.ref)) + '">' + esc(r.ref) + '</a>' : '') + '</td>' +
      '<td class="nw" data-cat="' + esc(r.key) + '">' + catHtml(r) + '</td>' +
      '<td><textarea class="cm" rows="1" maxlength="600" data-comment="' + esc(r.key) + '" placeholder="Where it stands" aria-label="Comment">' + esc(r.comment) + '</textarea>' +
        (!r.comment && r.note ? '<span class="onfile" title="' + esc(r.note.text) + '">On the file, ' + esc(short(r.note.at)) + (r.note.by ? ' (' + esc(r.note.by.split(' ')[0]) + ')' : '') + ': ' + esc(r.note.text) + '</span>' : '') + '</td></tr>';
  }
  function catHtml(r) { return r.commentAt ? esc(short(r.commentAt)) + (r.commentBy && r.commentBy !== (d.who.team ? r.whoName : d.who.name) ? '<div class="mini">' + esc(r.commentBy.split(' ')[0]) + '</div>' : '') : ''; }

  function draw() {
    const sel = $('#who');
    sel.innerHTML = d.lists.map(l => '<option value="' + esc(l.id) + '"' + (l.id === d.who.id ? ' selected' : '') + '>' + esc(l.id === me.id ? 'My TTD' : l.team ? l.name : l.name + '’s TTD') + '</option>').join('');
    sel.classList.toggle('hidden', d.lists.length < 2);
    const n = { all: d.rows.length, today: d.rows.filter(r => r.today === 'yes').length, late: d.rows.filter(r => r.target && r.target < d.today).length };
    $('#chips').innerHTML = [['all', 'Everything'], ['today', 'Working on today'], ['late', 'Past its date']].map(c => '<button data-f="' + c[0] + '" class="' + (filter === c[0] ? 'on' : '') + '">' + c[1] + '<b>' + n[c[0]] + '</b></button>').join('');
    const rows = shown(), team = d.who.team;
    const own = d.who.id === me.id;
    $('#view').innerHTML = rows.length ? '<div class="card tw"><table class="t ttd"><thead><tr>' + (team ? '<th>Who</th>' : '') +
      '<th>Date added</th><th class="c">Priority</th><th class="c">Working on today</th><th class="num">Days on TTD</th><th>Completion date</th><th>To do</th><th>Client</th><th>D.O.T</th><th>Reference</th><th>Date of comment</th><th>Comment</th></tr></thead><tbody>' +
      rows.map(r => rowHtml(r, team)).join('') + '</tbody></table></div>'
      : '<div class="card pad empty">' + (d.rows.length ? 'Nothing under that heading.' : own ? 'Nothing on your TTD. “Add a TTD” puts something on it; the rest comes from your files.' : 'Nothing on this TTD just now.') + '</div>';
    $('#hint').textContent = d.rows.length ? 'A line JORIS made goes by itself when the thing is done. One you or a colleague added goes when it is ticked Done.' : '';
    document.querySelectorAll('.cm').forEach(fit);
  }
  const fit = el => { el.style.height = 'auto'; el.style.height = Math.min(160, el.scrollHeight + 2) + 'px'; };
  const rowOf = key => d.rows.find(r => r.key === key);

  async function mark(key, set, el) {
    const r = rowOf(key);
    if (!r) return;
    try {
      const out = (await JOR.call('ttd.mark', { key: key, set: set })).mark;
      if ('priority' in set) { r.prioritySet = out.priority ? 'yes' : ''; if (out.priority) r.priority = out.priority; }
      if ('today' in set) r.today = out.today;
      if ('target' in set) { r.target = set.target; r.targetSet = r.task ? '' : out.target ? 'yes' : ''; }
      if ('comment' in set) { r.comment = out.comment; r.commentAt = out.commentAt; r.commentBy = out.comment ? me.name : ''; }
      return true;
    } catch (e) { UI.toast(e.message); if (/gone from the list/.test(e.message)) load(); return false; }
  }

  document.addEventListener('change', async e => {
    const t = e.target;
    if (t.id === 'who') { who = t.value; history.replaceState(null, '', who === me.id ? location.pathname : '#who=' + encodeURIComponent(who)); filter = 'all'; $('#view').innerHTML = '<div class="empty">Working it out…</div>'; load(); return; }
    if (t.dataset.pr) { if (await mark(t.dataset.pr, { priority: t.value })) { d.rows.sort((a, b) => (+a.priority - +b.priority) || ((b.today === 'yes') - (a.today === 'yes')) || ((a.added || '9') < (b.added || '9') ? -1 : (a.added || '9') > (b.added || '9') ? 1 : 0)); draw(); } return; }
    if (t.dataset.today) { const ok = await mark(t.dataset.today, { today: t.checked }); if (ok) { t.closest('tr').classList.toggle('on', t.checked); const c = $('#chips [data-f=today] b'); if (c) c.textContent = d.rows.filter(r => r.today === 'yes').length; if (filter === 'today') draw(); } else t.checked = !t.checked; return; }
    if (t.dataset.target) {
      /* Taken off: the date JORIS works out for that line comes back, so the sheet is asked for again. */
      if (await mark(t.dataset.target, { target: t.value })) { if (t.value) { t.classList.add('mine'); t.classList.toggle('late', t.value < d.today); const c = $('#chips [data-f=late] b'); if (c) c.textContent = d.rows.filter(r => r.target && r.target < d.today).length; } else await load(); }
      return;
    }
    if (t.dataset.comment) {
      const key = t.dataset.comment, r = rowOf(key);
      if (!r || t.value.trim() === (r.comment || '')) return;
      if (await mark(key, { comment: t.value.trim() })) {
        const c = document.querySelector('[data-cat="' + (window.CSS && CSS.escape ? CSS.escape(key) : key) + '"]');
        if (c) c.innerHTML = catHtml(r);
        t.classList.add('saved'); setTimeout(() => t.classList.remove('saved'), 1200);
        const nf = t.parentNode.querySelector('.onfile'); if (nf && r.comment) nf.remove();
      }
    }
  });
  document.addEventListener('input', e => { if (e.target.classList && e.target.classList.contains('cm')) fit(e.target); });
  document.addEventListener('click', async e => {
    const f = e.target.closest('[data-f]');
    if (f) { filter = f.dataset.f; draw(); return; }
    const dn = e.target.closest('[data-done]');
    if (dn) { dn.disabled = true; try { await JOR.call('task.done', { id: dn.dataset.done }); UI.toast('Done.'); await load(); } catch (x) { UI.toast(x.message); dn.disabled = false; } return; }
    const ed = e.target.closest('[data-edit]');
    if (ed) { const r = d.rows.find(x => x.task === ed.dataset.edit); if (r) form(r); return; }
  });
  window.addEventListener('hashchange', () => { const w = hash().get('who') || me.id; if (d && w !== d.who.id) { who = w; load(); } });

  /* Add a TTD, or change one that was added. The client and date of travel come from the file when there is a reference. */
  async function form(r) {
    if (!people.length) { try { people = (await JOR.call('settings.get')).people || []; } catch (e) { people = []; } }
    const forWho = r ? r.who : (d && !d.who.team && d.who.id !== me.id ? d.who.id : me.id);
    UI.dialog({
      title: r ? 'Change this TTD' : 'Add a TTD',
      body: (r ? '' : UI.field('Whose TTD', '<select class="in" name="who">' + UI.options(people.map(p => [p.id, p.name + (p.id === me.id ? ' (me)' : '')]), forWho) + '</select>')) +
        UI.field('What needs doing', '<textarea class="in" name="title" data-focus>' + esc(r ? r.what : '') + '</textarea>') +
        '<div class="g3">' + UI.field('Priority', '<select class="in" name="priority">' + UI.options([['1', '1 — first'], ['2', '2'], ['3', '3 — when you can']], r ? r.priority : '2') + '</select>') +
        UI.field('Completion date', '<input class="in" type="date" name="due" value="' + esc(r ? r.target : '') + '">') +
        UI.field('Reference', '<input class="in" name="ref" placeholder="e.g. 27/1001" value="' + esc(r ? r.ref : '') + '">', 'With a reference, the client and date of travel fill themselves in.') + '</div>' +
        '<div class="g2">' + UI.field('Client (no reference)', '<input class="in" name="client" value="' + esc(r && !r.ref ? r.client : '') + '">') +
        UI.field('Date of travel (no reference)', '<input class="in" name="dot" placeholder="e.g. 2027, or May 2027" value="' + esc(r && !r.ref ? r.dot : '') + '">') + '</div><div class="err" data-err></div>',
      foot: '<button class="btn" data-x>Cancel</button><button class="btn p" data-ok>' + (r ? 'Save' : 'Add it') + '</button>',
      on: (el, close) => el.querySelector('[data-ok]').addEventListener('click', async () => {
        const v = n => { const x = el.querySelector('[name=' + n + ']'); return x ? x.value.trim() : ''; };
        const p = RU.parseRef(v('ref'));
        const task = { title: v('title'), due: v('due'), priority: v('priority'), ref: v('ref') ? (p ? p.ref : v('ref')) : '', client: v('client'), dot: v('dot') };
        try {
          if (r) { await JOR.call('task.save', { task: Object.assign({ id: r.task }, task) }); }
          else { await JOR.call('task.add', { task: Object.assign({ who: v('who') }, task) }); }
          close(); UI.toast(r ? 'Saved.' : 'On the TTD.'); load();
        } catch (x) { el.querySelector('[data-err]').textContent = x.message; }
      })
    });
  }
  $('#add').addEventListener('click', () => form(null));

  /* Excel, in the layout of JOR's own "TTD Official" sheet, with what needs doing in a column of its own. */
  function excelRows() {
    const team = d.who.team, rows = shown();
    const head = ['Date added', 'Priority', 'Actively working on today', 'Days on TTD', 'Completion date', 'Client', 'D.O.T', 'Reference', 'Date of Comment', 'Comment', 'To do'].concat(team ? ['Who'] : []);
    return [['Name:', d.who.name, '', '', '', '', '', '', '', 'Date: ' + irish(d.today)], head].concat(rows.map(r =>
      [irish(r.added), +r.priority, r.today === 'yes' ? 'TRUE' : 'FALSE', r.days === '' ? '' : +r.days, irish(r.target), r.client || 'N/A', irish(r.dot) || 'N/A', r.ref || 'N/A', irish(r.commentAt), r.comment || '', r.what + (r.detail ? ' — ' + r.detail : '')].concat(team ? [r.whoName] : [])));
  }
  $('#xl').addEventListener('click', () => { if (d) UI.download('TTD Official - ' + d.who.name + '.xlsx', SHEET.write([{ name: (d.who.name.split(' ')[0] + ' TTD').slice(0, 31), rows: excelRows() }])); });
  $('#pr').addEventListener('click', () => {
    if (!d) return;
    const x = excelRows();
    UI.printSheet('<div class="ttdp"><h2>TTD — ' + esc(d.who.name) + '</h2><p>' + esc(UI.nice(d.today, true)) + ' · ' + (x.length - 2) + ' line' + (x.length - 2 === 1 ? '' : 's') + '</p><table><thead><tr>' + x[1].map(h => '<th>' + esc(h) + '</th>').join('') +
      '</tr></thead><tbody>' + x.slice(2).map(r => '<tr>' + r.map((c, i) => '<td>' + esc(i === 2 ? (c === 'TRUE' ? 'Yes' : '') : c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>', true);
  });

  await load();
})();
