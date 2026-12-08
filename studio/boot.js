/* ═══════════════════════════════════════════════════════════════════════
   JORIS — the Studio's way in

   JOR Studio's own code (app.js, built from the JOR Studio folder by
   tools/studio.js) runs here unchanged in what it does. This file is what
   makes it a part of JORIS:

     1. the JORIS sign-in, before anything is shown;
     2. the library the Studio starts from — JOR's days, extras, photographs
        and marks — asked of the server and kept on this computer, because
        it is JOR's own work and its prices and must not sit in the pages;
     3. the shared library and the jobs go through JORIS, as the person
        signed in, in place of the Studio's own secret address;
     4. opened from a file (studio/#ref=26/1002), the proposal starts with
        that file's client, reference, first day and numbers, and is kept
        on the file.
   ═══════════════════════════════════════════════════════════════════════ */
(async function () {
  'use strict';
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const wait = document.getElementById('jwait'), say = t => { const m = document.getElementById('jwaitmsg'); if (m) m.textContent = t; };
  const stop = html => { document.getElementById('jwaitbox').innerHTML = html + '<p style="margin-top:18px"><a href="' + esc(JOR.ROOT) + '">Back to JORIS</a></p>'; };

  let me;
  try { me = await JOR.me(); } catch (e) { return; }           /* not signed in: JOR.me has sent them to the sign-in page */
  if (!me.perms['studio.use']) { stop('<h1>The Studio</h1><p>Your login does not include the Studio. An admin can change that in People &amp; settings.</p>'); return; }

  /* Opened from a file: the file is asked for at once, alongside the library, so its details are there as the Studio opens. */
  const REF = new URLSearchParams(location.hash.slice(1)).get('ref') || '';
  const fileP = REF ? JOR.call('studio.file', { ref: REF }, { silent: true }).then(r => ({ r: r }), e => ({ e: e })) : null;

  /* ── the library packs, kept in this browser between visits ── */
  const idb = () => new Promise((ok, no) => { const r = indexedDB.open('joris-studio-library', 1); r.onupgradeneeded = () => r.result.createObjectStore('packs', { keyPath: 'name' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const kept = async name => { try { const db = await idb(); return await new Promise(ok => { const q = db.transaction('packs').objectStore('packs').get(name); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); } catch (e) { return null; } };
  const keep = async row => { try { const db = await idb(); await new Promise(ok => { const t = db.transaction('packs', 'readwrite'); t.objectStore('packs').put(row); t.oncomplete = ok; t.onerror = ok; t.onabort = ok; }); } catch (e) { /* a browser that keeps nothing asks again next time */ } };
  let list;
  try { list = (await JOR.call('studio.packs')).packs || []; }
  catch (e) { stop('<h1>The Studio</h1><p>' + esc(e.message) + '</p>'); return; }
  const have = {}; list.forEach(p => { have[p.name] = p; });
  const NAMES = { marks: 'the JOR marks', core: 'the places and starting itineraries', photos: 'the photographs', extras: 'the optional extras', film: 'the opening film', archive: 'JOR’s past days' };
  async function pack(name) {
    const p = have[name];
    if (!p) throw new Error('missing');
    const k = await kept(name);
    if (k && k.hash === p.hash) return JSON.parse(k.text);
    say('Getting ' + (NAMES[name] || name) + '. This is once on this computer…');
    const r = await JOR.call('studio.pack', { name: name });
    await keep({ name: name, hash: r.hash, text: r.text });
    return JSON.parse(r.text);
  }
  const NEEDED = ['marks', 'core', 'photos', 'extras'];
  const missing = NEEDED.filter(n => !have[n]);
  if (missing.length) {
    stop('<h1>The Studio is not ready yet</h1><p>Its library — JOR’s days, extras and photographs — has not been brought in to JORIS.</p>' +
      (me.admin === 'yes' ? '<p>You can do it now: <a href="' + esc(JOR.ROOT) + 'admin/#settings">People &amp; settings › Settings › Studio library</a>, then choose the library files.</p>' : '<p>An admin brings it in once, from People &amp; settings › Settings.</p>'));
    return;
  }
  try {
    say('Opening the Studio…');
    const got = await Promise.all(NEEDED.map(pack));
    got.forEach(g => { Object.keys(g).forEach(k => { if (/^JOR_[A-Z_]+$/.test(k)) window[k] = g[k]; }); });
  } catch (e) { stop('<h1>The Studio</h1><p>The library did not arrive: ' + esc(e.message) + '</p><p>Try again in a moment.</p>'); return; }

  /* ── what the Studio's own code talks to ── */
  let syncedOk;
  const syncedP = new Promise(ok => { syncedOk = ok; });
  const S = window.JORIS_STUDIO = {
    me: me, ref: REF, file: null, jobs: [], startRef: '', inside: null,
    rpc: async (action, payload) => (await JOR.call('studio.rpc', { action: action, payload: payload || {} })).data,
    pack: pack,
    /* app.js hands over the few things of its own this file needs */
    hook(x) { S.inside = x; },
    /* the shared library has been brought in: the jobs are known now */
    synced() { syncedOk(); }
  };

  await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'app.js?v=' + (document.documentElement.dataset.app || ''); s.onload = ok; s.onerror = () => no(new Error('app')); document.body.appendChild(s); })
    .catch(() => { stop('<h1>The Studio</h1><p>The Studio did not load. Refresh the page.</p>'); });
  if (!S.inside) return;
  wait.remove();

  /* ── a way back, and who is signed in ── */
  const bar = document.querySelector('.topbar .brandmark');
  if (bar) {
    const a = document.createElement('a');
    a.id = 'jback'; a.href = JOR.ROOT; a.title = 'Back to JORIS'; a.textContent = '‹ JORIS';
    bar.parentNode.insertBefore(a, bar);
  }
  /* the film is large and only matters when a website is made: it follows behind */
  if (have.film) pack('film').then(f => { if (f && f.JOR_FILM && S.inside.film) S.inside.film(f.JOR_FILM); }).catch(() => { });

  /* ── opened from a file ── */
  function strip() {
    let c = document.getElementById('jfile');
    if (!c) { c = document.createElement('div'); c.id = 'jfile'; document.querySelector('.topbar').insertAdjacentElement('afterend', c); }
    return c;
  }
  function chip(note) {
    const c = strip(), f = S.file, n = S.jobs.length;
    c.innerHTML = '<span>File <a href="' + esc(JOR.ROOT + 'register/#ref=' + encodeURIComponent(f.ref)) + '"><b>' + esc(f.refName) + '</b> ' + esc(f.agent) + '</a>' +
      (f.arrival ? ' · arriving ' + esc(f.arrival.split('-').reverse().join('/')) : '') + (f.pax !== '' ? ' · ' + esc(f.pax) + ' pax' : '') + (note ? ' · <i id="jnote">' + esc(note) + '</i>' : '') + '</span>' +
      '<span class="jsp"></span>' + (n ? '<label>' + (n === 1 ? 'Its proposal' : 'Its ' + n + ' proposals') + ' <select id="jpick">' + S.jobs.map(j => '<option value="' + esc(j.id) + '">' + esc(j.name) + (j.byName ? ' — ' + esc(j.byName.split(' ')[0]) : '') + '</option>').join('') + '</select></label>' : '') +
      '<button id="jnew" type="button">' + (n ? 'Another proposal for this file' : 'Start its proposal') + '</button>';
    const pick = document.getElementById('jpick');
    if (pick) { const cur = S.inside.doc().meta._tripId; if (S.jobs.some(j => j.id === cur)) pick.value = cur; pick.onchange = () => openJob(pick.value); }
    document.getElementById('jnew').onclick = startNew;
  }
  /* The jobs come with the shared library, which is asked for as the Studio opens. On a slow day that
     takes a while, and it can fail: say which, never leave the screen as if nothing was asked. */
  async function jobsReady() {
    for (;;) {
      const st = S.inside.status ? S.inside.status() : 'on';
      if (st === 'on') return true;
      if (st !== 'syncing') return false;
      await Promise.race([syncedP, new Promise(r => setTimeout(r, 500))]);
    }
  }
  async function openJob(id) {
    if (!(await jobsReady())) { S.inside.toast('The shared library did not answer' + (S.inside.message && S.inside.message() ? ': ' + S.inside.message() : '') + '. Press Library › Sync now, then choose the proposal again.'); return false; }
    let t = null;
    /* the list is read from this computer a moment after the library arrives */
    for (let i = 0; i < 20 && !t; i++) { t = S.inside.trips().find(x => x.id === id); if (!t) await new Promise(r => setTimeout(r, 200)); }
    if (!t) { S.inside.toast('That proposal is not on this computer yet. Press Library › Sync now.'); return false; }
    if (S.inside.doc().meta._tripId === id) return true;
    await S.inside.flushJob();
    await S.inside.withTripDoc(t, S.inside.useTrip);
    return true;
  }
  const setIn = (id, v) => { const e = document.getElementById(id); if (e && v !== '' && v !== undefined && v !== null) e.value = v; };
  /* The file's kind of trip in the Studio's own words; a French agent's proposal is written in French. */
  const KIND = { Leisure: 'touring', ARTI: 'touring', Golf: 'golf', Rugby: 'rugby', MICE: 'mice', Pilgrimage: 'religious', 'FAM trip': 'other', Other: 'other' };
  /* The file's account manager is the consultant. The Studio keeps its own list of people on this computer:
     someone already in it (by name or email) is chosen; someone new is added with what JORIS holds. */
  function consultant(am) {
    const sel = document.getElementById('nwWho');
    if (!sel || !am || !String(am.name || '').trim()) return;
    const name = String(am.name).trim(), key = name.toLowerCase(), mail = String(am.email || '').trim().toLowerCase();
    let team;
    try { team = JSON.parse(localStorage.getItem('jor.studio.team') || '[]'); } catch (e) { team = []; }
    if (!Array.isArray(team)) team = [];
    let p = team.find(x => String(x.name || '').trim().toLowerCase() === key || (mail && String(x.email || '').trim().toLowerCase() === mail));
    if (!p) {
      p = { id: 'joris-' + key.replace(/[^a-z0-9]+/g, '-'), name: name, role: 'Account manager', email: am.email || '', phone: am.phone || '', photo: '' };
      team.push(p);
      try { localStorage.setItem('jor.studio.team', JSON.stringify(team)); } catch (e) { return; }
    }
    if (![...sel.options].some(o => o.value === p.id)) { const o = document.createElement('option'); o.value = p.id; o.textContent = p.name + (p.role ? ' \u2014 ' + p.role : ''); sel.appendChild(o); }
    sel.value = p.id;
  }
  function fill(f) {
    setIn('nwClient', f.agent); setIn('nwRef', f.ref); setIn('nwGroup', f.pax === '' ? '' : String(f.pax)); setIn('nwDate', f.arrival);
    if (KIND[f.type]) setIn('nwType', KIND[f.type]);
    if (f.country === 'FR') setIn('nwLang', 'fr');
    consultant(f.am);
  }
  function startNew() {
    const f = S.file;
    S.startRef = f.ref;
    S.inside.openNew();
    fill(f);
    refNote();
  }
  async function fromFile() {
    strip().innerHTML = '<span>Bringing in file <b>' + esc(REF.replace('/', ' ')) + '</b>…</span>';
    const got = await fileP;
    if (got.e) { strip().innerHTML = '<span>File <b>' + esc(REF.replace('/', ' ')) + '</b> was not brought in: ' + esc(got.e.message) + '</span>'; return; }
    S.file = got.r.file; S.jobs = got.r.jobs || [];
    const cur = S.inside.doc().meta;
    if (cur._ref === S.file.ref && cur._tripId) { chip(); return; }      /* this file's proposal is already on the screen */
    if (!S.jobs.length) { chip(); startNew(); return; }
    chip('opening its proposal…');
    const ok = await openJob(S.jobs[0].id);
    chip(ok ? '' : 'its proposal did not open');
  }
  /* a job kept for a file shows on the file from then on */
  S.kept = () => { if (S.file && S.inside.doc().meta._ref === S.file.ref) JOR.call('studio.file', { ref: S.file.ref }, { quiet: true }).then(r => { S.jobs = r.jobs || []; chip(); }).catch(() => { }); };

  /* ── a new job, with the file's reference typed in ──
     "Our reference" in the Studio's own new-job box: a reference JORIS knows brings the client, the
     first day and the group size with it, and the proposal is kept on that file. */
  const refIn = document.getElementById('nwRef'), box = document.getElementById('mNew');
  let note = null, asked = 0;
  const parseRef = v => { const m = String(v || '').match(/^\s*(\d{2})\s*[\/\-. ]?\s*(\d{3,5})\s*$/); return m ? m[1] + '/' + (+m[2]) : ''; };
  function refNote(html, bad) {
    if (!note) return;
    if (html === undefined) {
      const f = S.file;
      html = S.startRef && f && f.ref === S.startRef ? 'File <b>' + esc(f.refName) + '</b> ' + esc(f.agent) + '. This proposal will be kept on that file.'
        : 'Type a file’s reference and its client, kind of trip, first day, group size and consultant fill in.';
    }
    note.innerHTML = html; note.style.color = bad ? '#A8410B' : '#4A5F58';
  }
  async function lookUp() {
    const ref = parseRef(refIn.value), n = ++asked;
    if (!ref) { if (S.startRef) { S.startRef = ''; } refNote(refIn.value.trim() ? 'Not a JORIS file reference, so this proposal will not be kept on a file.' : undefined); return; }
    if (S.startRef === ref && S.file && S.file.ref === ref) { refNote(); return; }
    refNote('Looking for file ' + esc(ref.replace('/', ' ')) + '…');
    let r;
    try { r = await JOR.call('studio.file', { ref: ref }); }
    catch (e) { if (n !== asked) return; S.startRef = ''; refNote(esc(/^No file/.test(e.message) ? 'There is no file ' + ref.replace('/', ' ') + ' in JORIS, so this proposal will not be kept on a file.' : e.message), true); return; }
    if (n !== asked || !box.classList.contains('on')) return;
    S.file = r.file; S.jobs = r.jobs || []; S.startRef = r.file.ref;
    fill(r.file); chip();
    refNote(S.jobs.length ? 'File <b>' + esc(r.file.refName) + '</b> ' + esc(r.file.agent) + ' already has ' + (S.jobs.length === 1 ? 'a proposal' : S.jobs.length + ' proposals') +
      '. <a href="#" id="jopen">Open it</a>, or carry on for another.' : undefined);
    const o = document.getElementById('jopen');
    if (o) o.onclick = async e => { e.preventDefault(); S.startRef = ''; box.classList.remove('on'); chip('opening its proposal…'); const ok = await openJob(S.jobs[0].id); chip(ok ? '' : 'its proposal did not open'); };
  }
  if (refIn && box) {
    note = document.createElement('small'); note.id = 'jrefnote'; note.style.cssText = 'display:block;margin-top:4px;font-size:12px;line-height:1.35';
    refIn.insertAdjacentElement('afterend', note);
    refIn.addEventListener('change', lookUp);
    refIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); lookUp(); } });
    new MutationObserver(() => { if (box.classList.contains('on')) { asked++; refNote(); } }).observe(box, { attributes: true, attributeFilter: ['class'] });
    refNote();
  }

  if (fileP) fromFile().catch(e => S.inside.toast(e.message));
})();
