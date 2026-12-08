/* ═══════════════════════════════════════════════════════════════════════
   JORIS — the Rooming List's way in

   The Rooming List's own code (app.js, taken as it is from the JOR Rooming
   List folder by tools/rooming.js) does all the work, in this browser: the
   operator's file is read here and the Word document is made here. Nothing
   of the guests' is sent anywhere. This file is what makes it a part of
   JORIS:

     1. the JORIS sign-in, before anything is shown;
     2. the letterhead — JOR's photograph, logo, mark and badge — asked of
        the server once and kept on this computer, because it is JOR's own
        artwork and must not sit in the pages. Without it the list comes
        out in the plain style;
     3. the footer contact starts as whoever is signed in;
     4. opened from a file (rooming/#ref=26/1002), the reference and the
        tour line are filled in from that file.
   ═══════════════════════════════════════════════════════════════════════ */
(async function () {
  'use strict';
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = id => document.getElementById(id);
  const say = t => { const m = $('jwaitmsg'); if (m) m.textContent = t; };
  const stop = html => { $('jwaitbox').innerHTML = html + '<p style="margin-top:18px"><a href="' + esc(JOR.ROOT) + '">Back to JORIS</a></p>'; };

  let me;
  try { me = await JOR.me(); } catch (e) { return; }           /* not signed in: JOR.me has sent them to the sign-in page */
  if (!me.perms['rooming.use']) { stop('<h1>Rooming list</h1><p>Your login does not include the rooming list. An admin can change that in People &amp; settings.</p>'); return; }

  /* Opened from a file: asked for at once, alongside the letterhead. */
  const REF = new URLSearchParams(location.hash.slice(1)).get('ref') || '';
  const fileP = REF ? JOR.call('rooming.file', { ref: REF }, { silent: true }).then(r => ({ r: r }), e => ({ e: e })) : null;

  /* ── the letterhead, kept in this browser between visits ── */
  const idb = () => new Promise((ok, no) => { const r = indexedDB.open('joris-rooming', 1); r.onupgradeneeded = () => r.result.createObjectStore('packs', { keyPath: 'name' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const kept = async () => { try { const db = await idb(); return await new Promise(ok => { const q = db.transaction('packs').objectStore('packs').get('letterhead'); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); } catch (e) { return null; } };
  const keep = async row => { try { const db = await idb(); await new Promise(ok => { const t = db.transaction('packs', 'readwrite'); t.objectStore('packs').put(row); t.oncomplete = ok; t.onerror = ok; t.onabort = ok; }); } catch (e) { /* a browser that keeps nothing asks again next time */ } };
  let head = null, why = '';
  try {
    say('Getting the letterhead…');
    const k = await kept();
    const r = await JOR.call('rooming.pack', { hash: k ? k.hash : '' }, { silent: true });
    if (r.same && k) head = JSON.parse(k.text);
    else if (r.text) { await keep({ name: 'letterhead', hash: r.hash, text: r.text }); head = JSON.parse(r.text); }
    else why = 'missing';
  } catch (e) { head = null; why = e.message || 'not reached'; }
  ['JOR_PHOTO', 'JOR_MARK', 'JOR_BADGE', 'JOR_LOGO'].forEach(k => { window[k] = (head && head[k]) || ''; });

  /* ── the Rooming List itself ── */
  say('Opening the rooming list…');
  try {
    await new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = 'app.js?v=' + encodeURIComponent(document.documentElement.getAttribute('data-app') || '');
      s.onload = ok; s.onerror = () => no(new Error('load'));
      document.body.appendChild(s);
    });
  } catch (e) { stop('<h1>Rooming list</h1><p>It did not load. Press Ctrl+F5 to try again.</p>'); return; }

  /* the way back, in the bar */
  const bar = document.querySelector('.topbar');
  if (bar) { const a = document.createElement('a'); a.id = 'jback'; a.href = JOR.ROOT; a.textContent = '‹ JORIS'; bar.insertBefore(a, bar.firstChild); }

  /* no letterhead on the server yet: the plain style, and say why */
  const strip = document.createElement('div'); strip.id = 'jfile';
  const app = $('app');
  if (app && bar) app.insertBefore(strip, bar.nextSibling);
  const notes = [];
  if (!head) {
    const st = $('fStyle'); if (st) st.value = 'plain';
    notes.push(why === 'missing' ? 'The letterhead has not been brought in to JORIS yet, so the list comes out in the plain style. ' +
      (me.admin === 'yes' ? '<a href="' + esc(JOR.ROOT) + 'admin/#settings">Bring it in under People &amp; settings › Settings › Studio library</a>.' : 'An admin brings it in once, from People &amp; settings › Settings.')
      : 'The letterhead could not be fetched just now, so the list comes out in the plain style. Reload the page to try again.');
  }

  /* the footer contact starts as whoever is signed in; what this computer already keeps is left alone */
  const contact = $('fContact');
  if (contact && !contact.value.trim()) contact.value = 'Rep: ' + me.name + (me.email ? ' · ' + me.email : '') + ' · +353 21 4385 700';

  window.JORIS_ROOMING = { letterhead: !!head, file: REF, keep: null };

  /* opened from a file */
  if (fileP) {
    const got = await fileP;
    if (got.e) notes.push('File <b>' + esc(REF.replace('/', ' ')) + '</b> was not brought in: ' + esc(got.e.message));
    else {
      const f = got.r.file, d = s => s ? s.split('-').reverse().join('/') : '';
      const ref = $('fRef'), sub = $('fSub');
      const line = [f.tourName || f.agent, f.arrival ? d(f.arrival) + (f.departure ? ' – ' + d(f.departure) : '') : ''].filter(Boolean).join(' · ');
      if (ref) ref.value = f.ref;
      if (sub) sub.value = line;
      window.JORIS_ROOMING.keep = { ref: f.ref, sub: line };       /* a list loaded afterwards keeps them */
      notes.unshift('File <a href="' + esc(JOR.ROOT + 'register/#ref=' + encodeURIComponent(f.ref)) + '"><b>' + esc(f.refName) + '</b> ' + esc(f.agent) + '</a>' +
        (f.arrival ? ' · arriving ' + esc(d(f.arrival)) : '') + (f.pax !== '' ? ' · ' + esc(f.pax) + ' pax' : '') + '. Its reference and tour line are filled in below.');
    }
  }
  if (notes.length) strip.innerHTML = notes.map(n => '<span>' + n + '</span>').join(''); else strip.remove();

  window.JORIS_ROOMING.ready = true;
  const w = $('jwait'); if (w) w.remove();
})();
