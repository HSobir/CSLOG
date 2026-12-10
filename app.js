/* CSI Scene Log — core: storage, sync, sign-in, scenes, lists */
(function () {
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const EV = ['BIO', 'FP', 'CH', 'PHY', 'DG'];
  const SCENE_FIELDS = ['ID', 'Date', 'Caller', 'SVS', 'CalledAt', 'Request', 'Atoll', 'Island', 'Address',
    'Offence', 'AttendedAt', 'PersonsMet', 'EndAt', 'Folder', 'CaseStatus', 'SCN', 'CaseID',
    'ReportStatus', 'ReportRequestedAt', 'ReportIssuedAt', 'BIO', 'FP', 'CH', 'PHY', 'DG',
    'Deleted', 'CreatedAt', 'UpdatedAt', 'ReportNo', 'ReceivedBy'];
  const FORM_FIELDS = ['Date', 'Caller', 'SVS', 'CalledAt', 'Request', 'Atoll', 'Island', 'Address', 'Offence',
    'AttendedAt', 'PersonsMet', 'EndAt', 'Folder', 'CaseStatus', 'SCN', 'CaseID',
    'ReportStatus', 'ReportNo', 'ReportIssuedAt', 'ReceivedBy'];
  const DATE_FOLLOWERS = ['f_CalledAt', 'f_AttendedAt', 'f_EndAt'];   // start from the call date & time

  /* ---------------- small helpers ---------------- */
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
    del(k) { try { localStorage.removeItem(k); } catch (_) {} }
  };
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function toast(msg, ms) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, ms || 2600);
  }
  function uid(prefix) {
    const r = (crypto.randomUUID ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)));
    return prefix + '-' + r.replace(/[^A-Za-z0-9-]/g, '').slice(0, 40);
  }
  const pad = (n) => String(n).padStart(2, '0');
  function localStamp(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDT(s) {
    if (!s) return '';
    const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
    if (!m) return s;
    return (+m[3]) + ' ' + MON[+m[2] - 1] + ' ' + m[1] + (m[4] ? ' ' + m[4] + ':' + m[5] : '');
  }
  function fmtTime(s) { const m = String(s || '').match(/T(\d{2}:\d{2})/); return m ? m[1] : fmtDT(s); }
  function decodeJwt(t) {
    try {
      const p = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(decodeURIComponent(atob(p).split('').map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join('')));
    } catch (_) { return {}; }
  }

  /* ---------------- on-phone database (IndexedDB key/value) ---------------- */
  const DB = {
    db: null,
    open() {
      return new Promise((res) => {
        if (!window.indexedDB) return res(null);
        const rq = indexedDB.open('csi-scene-log', 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
        rq.onsuccess = () => { this.db = rq.result; res(this.db); };
        rq.onerror = () => res(null);
      });
    },
    get(k) {
      if (!this.db) { const v = ls.get('csl_' + k); return Promise.resolve(v ? JSON.parse(v) : undefined); }
      return new Promise((res) => {
        const rq = this.db.transaction('kv').objectStore('kv').get(k);
        rq.onsuccess = () => res(rq.result); rq.onerror = () => res(undefined);
      });
    },
    set(k, v) {
      if (!this.db) { ls.set('csl_' + k, JSON.stringify(v)); return Promise.resolve(); }
      return new Promise((res, rej) => {
        const tx = this.db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k);
        tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
      });
    },
    clear() {
      ['scenes', 'logs', 'lists', 'outbox', 'listOps'].forEach(k => ls.del('csl_' + k));
      if (!this.db) return Promise.resolve();
      return new Promise((res) => { const tx = this.db.transaction('kv', 'readwrite'); tx.objectStore('kv').clear(); tx.oncomplete = () => res(); tx.onerror = () => res(); });
    }
  };

  /* ---------------- state ---------------- */
  const S = {
    session: ls.get('csl_session'),
    email: ls.get('csl_email') || '',
    scenes: {}, logs: {}, lists: { requests: [], offences: [], islands: [] },
    outbox: {}, listOps: [],
    view: 'signin', editing: null, dirty: false, evType: '', syncing: false, needSignIn: false
  };
  window.CSL = S;   // shared with stats.js

  async function loadLocal() {
    S.scenes = (await DB.get('scenes')) || {};
    S.logs = (await DB.get('logs')) || {};
    S.lists = (await DB.get('lists')) || { requests: [], offences: [], islands: [] };
    S.outbox = (await DB.get('outbox')) || {};
    S.listOps = (await DB.get('listOps')) || [];
  }
  function saveLocal() {
    return Promise.all([DB.set('scenes', S.scenes), DB.set('logs', S.logs), DB.set('lists', S.lists),
      DB.set('outbox', S.outbox), DB.set('listOps', S.listOps)]).catch(() => toast('Could not save on this phone — storage full?', 5000));
  }
  const pendingCount = () => Object.keys(S.outbox).length + S.listOps.length;

  /* every change: save on phone first, then queue for the server */
  function putScene(sc) {
    sc.UpdatedAt = Math.max(Date.now(), (+sc.UpdatedAt || 0) + 1);
    S.scenes[sc.ID] = sc;
    S.outbox['s:' + sc.ID] = { kind: 'scene', rec: Object.assign({}, sc) };
    updatePill();
  }
  function putLog(lg) {
    lg.UpdatedAt = Math.max(Date.now(), (+lg.UpdatedAt || 0) + 1);
    S.logs[lg.ID] = lg;
    S.outbox['l:' + lg.ID] = { kind: 'log', rec: Object.assign({}, lg) };
    updatePill();
  }
  async function commit() { await saveLocal(); updatePill(); scheduleSync(); }

  /* ---------------- sync ---------------- */
  class ApiError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
  async function post(payload) {
    const fd = new FormData(); fd.append('payload', JSON.stringify(payload));
    let res, text, data;
    try { res = await fetch(CFG.API_URL, { method: 'POST', body: fd }); }
    catch (e) { throw new ApiError('network', navigator.onLine ? 'Could not reach the server (check API_URL in config.js).' : 'No connection.'); }
    try { text = await res.text(); data = JSON.parse(text); }
    catch (e) {
      // The server answered, but not with app data: show what it said, so the cause is visible
      const said = String(text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
      throw new ApiError('network', 'Server replied with an error (HTTP ' + res.status + '): ' + (said || 'empty reply') + '.');
    }
    if (!data.ok) throw new ApiError(data.error, data.message || data.error);
    return data;
  }

  let syncTimer;
  function scheduleSync(ms) { clearTimeout(syncTimer); syncTimer = setTimeout(sync, ms == null ? 1500 : ms); }

  async function sync(manual) {
    if (S.syncing) return;
    if (!S.session) { if (manual) toast('Sign in to sync'); return; }
    if (!navigator.onLine) { updatePill(); if (manual) toast('No connection — changes are saved on this phone'); return; }
    S.syncing = true; updatePill();
    try {
      // 1. send local changes
      const sent = Object.keys(S.outbox).map(k => [k, S.outbox[k].rec.UpdatedAt]);
      const ops = S.listOps.slice();
      if (sent.length || ops.length) {
        const changes = { scenes: [], logs: [], listOps: ops };
        sent.forEach(([k]) => { const o = S.outbox[k]; (o.kind === 'scene' ? changes.scenes : changes.logs).push(o.rec); });
        const r = await post({ action: 'push', session: S.session, changes });
        const done = new Set([].concat(r.scenes.accepted, r.scenes.skipped).map(id => 's:' + id)
          .concat([].concat(r.logs.accepted, r.logs.skipped).map(id => 'l:' + id)));
        const rejected = [].concat(r.scenes.rejected.map(x => ['s:' + x.id, x.message]), r.logs.rejected.map(x => ['l:' + x.id, x.message]));
        sent.forEach(([k, at]) => {                 // only clear if not changed again while sending
          if ((done.has(k)) && S.outbox[k] && S.outbox[k].rec.UpdatedAt === at) delete S.outbox[k];
        });
        rejected.forEach(([k, msg]) => { delete S.outbox[k]; toast('A change was refused by the server: ' + msg, 6000); });
        S.listOps.splice(0, ops.length);
        S.lists = r.lists;
        await saveLocal();
      }
      // 2. download everything and merge (local unsent changes always win)
      const d = await post({ action: 'pull', session: S.session });
      d.scenes.forEach(sc => {
        if (S.outbox['s:' + sc.ID]) return;
        const cur = S.scenes[sc.ID];
        if (!cur || +sc.UpdatedAt >= +cur.UpdatedAt) S.scenes[sc.ID] = sc;
      });
      d.logs.forEach(lg => {
        if (S.outbox['l:' + lg.ID]) return;
        const cur = S.logs[lg.ID];
        if (!cur || +lg.UpdatedAt >= +cur.UpdatedAt) S.logs[lg.ID] = lg;
      });
      if (!S.listOps.length) S.lists = d.lists;
      await saveLocal();
      S.needSignIn = false; $('signinBanner').hidden = true;
      ls.set('csl_lastSync', String(Date.now()));
      if (manual) toast('All synced');
      refreshView();
    } catch (e) {
      if (e.code === 'auth') { S.needSignIn = true; $('signinBanner').hidden = false; }
      else if (e.code === 'forbidden') { S.needSignIn = true; $('signinBanner').hidden = false; toast('This account no longer has access.', 5000); }
      else if (manual) toast(e.message + ' Changes stay on this phone.', 4000);
    } finally {
      S.syncing = false; updatePill();
    }
  }

  function updatePill() {
    const p = $('syncPill');
    if (!S.session && !pendingCount()) { p.hidden = true; return; }
    p.hidden = false;
    const n = pendingCount();
    p.className = 'pill ' + (S.syncing ? 'wait' : !navigator.onLine ? 'off' : n ? 'wait' : 'ok');
    p.textContent = S.syncing ? '↻ Syncing' : !navigator.onLine ? (n ? '⦸ Offline · ' + n + ' waiting' : '⦸ Offline')
      : n ? '↑ ' + n + ' waiting' : '✓ Synced';
  }
  $('syncPill').addEventListener('click', () => sync(true));
  $('syncBtn').addEventListener('click', () => { $('menu').hidden = true; sync(true); });
  window.addEventListener('online', () => { updatePill(); sync(); });
  window.addEventListener('offline', updatePill);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  setInterval(() => { if (!document.hidden) sync(); }, 3 * 60 * 1000);   // also picks up edits made on another device

  /* ---------------- theme ---------------- */
  const THEMES = ['dark', 'light', 'system'];
  function applyTheme(m) {
    const sys = window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    document.documentElement.dataset.theme = m === 'system' ? sys : m;
    ls.set('csl_theme', m);
  }
  $('themeBtn').addEventListener('click', () => {
    const cur = ls.get('csl_theme') || 'dark', next = THEMES[(THEMES.indexOf(cur) + 1) % 3];
    applyTheme(next); toast('Theme: ' + next);
  });
  applyTheme(ls.get('csl_theme') || 'dark');

  /* ---------------- navigation ---------------- */
  const TITLES = { signin: 'CSI Scene Log', noaccess: 'CSI Scene Log', stats: 'Statistics', scenes: 'Scenes', scene: 'Scene', detail: 'Scene', lists: 'Lists', report: 'Period report' };
  function show(view, title) {
    document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== 'v-' + view; });
    S.view = view;
    $('title').textContent = title || TITLES[view];
    const app = view !== 'signin' && view !== 'noaccess';
    $('tabs').hidden = !app; $('menuBtn').hidden = !app;
    $('backBtn').hidden = !(view === 'scene' || view === 'detail' || view === 'report');
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === view));
    $('menu').hidden = true;
    window.scrollTo(0, 0);
  }
  function leaveEditor() {
    if (S.view === 'scene' && S.dirty && !confirm('Discard the changes you haven\'t saved?')) return false;
    S.dirty = false; return true;
  }
  function go(view) {
    if (!leaveEditor()) return;
    if (view === 'new') return openScene(null);
    if (view === 'detail') return openDetail(S.detailId, S.detailFrom);
    show(view);
    refreshView();
  }
  function refreshView() {
    if (S.view === 'stats' && window.CSLStats) window.CSLStats.render();
    if (S.view === 'report' && window.CSLStats) window.CSLStats.renderReport();
    if (S.view === 'scenes') renderScenes();
    if (S.view === 'lists') renderLists();
    if (S.view === 'scene' && S.editing && !S.dirty) renderLog();
    if (S.view === 'detail' && S.detailId) renderDetail(S.detailId);
  }
  S.refreshView = refreshView;
  document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => go(b.dataset.v)));
  $('backBtn').addEventListener('click', () => {
    if (S.view === 'report') return go('stats');
    if (S.view === 'detail') return go(S.detailFrom || 'scenes');
    go(S.backTo || 'scenes');
  });
  $('menuBtn').addEventListener('click', (e) => { e.stopPropagation(); $('menu').hidden = !$('menu').hidden; $('menuUser').textContent = S.email; });
  document.addEventListener('click', (e) => { if (!$('menu').contains(e.target)) $('menu').hidden = true; });
  $('reportBtn').addEventListener('click', () => { if (!leaveEditor()) return; show('report'); refreshView(); });
  window.addEventListener('beforeunload', (e) => { if (S.view === 'scene' && S.dirty) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------------- sign-in ---------------- */
  function initGsi() {
    if (!window.google || !google.accounts || !google.accounts.id) { setTimeout(initGsi, 200); return; }
    google.accounts.id.initialize({ client_id: CFG.CLIENT_ID, callback: onCredential, auto_select: false });
    google.accounts.id.renderButton($('gsiBtn'), { theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with' });
  }
  async function onCredential(resp) {
    const t = resp && resp.credential; if (!t) return;
    const email = (decodeJwt(t).email || '').toLowerCase();
    if (S.email && email && email !== S.email && (Object.keys(S.scenes).length || pendingCount())) {
      if (!confirm('This phone holds data for ' + S.email + '. Signing in as ' + email + ' will remove it from this phone. Continue?')) return;
      await wipeLocal();
    }
    $('signinMsg').textContent = 'Signing in…';
    try {
      const d = await post({ action: 'login', idToken: t });
      S.session = d.session; ls.set('csl_session', d.session);
      S.email = email; ls.set('csl_email', email);
      $('signinMsg').textContent = '';
      S.needSignIn = false; $('signinBanner').hidden = true;
      show('stats'); refreshView();
      await sync(true);
    } catch (e) {
      if (e.code === 'forbidden') { $('noaccessEmail').textContent = email; show('noaccess'); }
      else $('signinMsg').textContent = e.message;
    }
  }
  $('bannerSignIn').addEventListener('click', () => { if (!leaveEditor()) return; show('signin'); $('signinMsg').textContent = 'Your entries stay on this phone while you sign in.'; });

  async function wipeLocal() {
    S.scenes = {}; S.logs = {}; S.outbox = {}; S.listOps = []; S.lists = { requests: [], offences: [], islands: [] };
    await DB.clear();
  }
  async function signOut() {
    const n = pendingCount();
    if (n && !confirm(n + ' change(s) have not been synced yet and will be lost. Sign out anyway?')) return;
    if (!n && !confirm('Sign out? Scene data will be removed from this phone (it stays in your Sheet).')) return;
    const key = S.session;
    S.session = null; ls.del('csl_session'); ls.del('csl_email'); S.email = '';
    await wipeLocal();
    try { google.accounts.id.disableAutoSelect(); } catch (_) {}
    if (key) post({ action: 'logout', session: key }).catch(() => {});
    $('signinBanner').hidden = true;
    show('signin'); $('signinMsg').textContent = 'Signed out.'; updatePill();
  }
  $('signOutBtn').addEventListener('click', signOut);
  $('otherAccountBtn').addEventListener('click', () => show('signin'));

  /* ---------------- scenes list ---------------- */
  const liveScenes = () => Object.values(S.scenes).filter(s => s.Deleted !== 'true' && s.Deleted !== true);
  S.liveScenes = liveScenes;
  S.logsFor = (id) => Object.values(S.logs).filter(l => l.SceneID === id && l.Deleted !== 'true' && l.Deleted !== true)
    .sort((a, b) => String(a.Time).localeCompare(String(b.Time)) || (+a.UpdatedAt - +b.UpdatedAt));

  function fillSelect(sel, values, first, addNew) {
    const keep = sel.value;
    sel.length = 0;
    sel.add(new Option(first, ''));
    values.forEach(v => sel.add(new Option(v, v)));
    if (keep && values.indexOf(keep) < 0 && keep !== '__new__') sel.add(new Option(keep, keep));   // value no longer in list
    if (addNew) sel.add(new Option('＋ Add new…', '__new__'));
    sel.value = keep === '__new__' ? '' : keep;
  }

  function renderScenes() {
    fillSelect($('fOffence'), S.lists.offences.slice().sort(), 'All offences');
    const q = $('q').value.trim().toLowerCase();
    const off = $('fOffence').value, rep = $('fReport').value;
    const pool = rep === '__deleted' ? Object.values(S.scenes).filter(s => s.Deleted === 'true' || s.Deleted === true) : liveScenes();
    const list = pool.filter(s => {
      if (off && s.Offence !== off) return false;
      if (rep === '__open') { if (s.ReportStatus === 'Issued' || !s.ReportStatus || s.ReportStatus === 'Not requested') return false; }
      else if (rep && rep !== '__deleted' && s.ReportStatus !== rep) return false;
      if (!q) return true;
      const hay = [s.Caller, s.SVS, s.Request, s.Atoll, s.Island, s.Address, s.Offence, s.PersonsMet, s.Folder, s.SCN, s.CaseID]
        .concat(S.logsFor(s.ID).map(l => l.Text)).join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    }).sort((a, b) => String(b.Date).localeCompare(String(a.Date)));
    $('sceneCount').textContent = list.length + (list.length === 1 ? ' scene' : ' scenes');
    const ul = $('sceneList'); ul.textContent = '';
    if (!list.length) { ul.appendChild(el('li', 'empty-note', pool.length ? 'No scene matches.' : 'No scenes yet — tap ＋ New.')); return; }
    list.slice(0, 300).forEach(s => {
      const li = el('li');
      const top = el('div', 'top');
      const t1 = el('div', 't1');
      if (S.outbox['s:' + s.ID]) { const d = el('span', 'dot'); d.title = 'Not synced yet'; t1.appendChild(d); }
      t1.appendChild(document.createTextNode((s.Offence || 'No offence') + ' · ' + (s.Island || '—')));
      top.appendChild(t1);
      if (s.ReportStatus) top.appendChild(el('span', 'badge ' + s.ReportStatus.replace(/\s/g, ''), s.ReportStatus));
      li.appendChild(top);
      li.appendChild(el('div', 't2', fmtDT(s.Date) + (s.Caller ? ' · ' + s.Caller : '') + (s.Folder ? ' · Folder ' + s.Folder : '') + (s.CaseID ? ' · ' + s.CaseID : '')));
      const info = el('div'); while (li.firstChild) info.appendChild(li.firstChild); li.appendChild(info);
      const ed = el('button', 'edit-ic', '✎'); ed.title = 'Edit scene'; ed.setAttribute('aria-label', 'Edit scene');
      ed.addEventListener('click', (e) => { e.stopPropagation(); S.backTo = 'scenes'; openScene(s.ID); });
      li.appendChild(ed);
      li.addEventListener('click', () => openDetail(s.ID, 'scenes'));
      ul.appendChild(li);
    });
  }
  $('q').addEventListener('input', renderScenes);
  $('fOffence').addEventListener('change', renderScenes);
  $('fReport').addEventListener('change', renderScenes);

  /* ---------------- scene editor ---------------- */
  function atolls() { return Array.from(new Set(S.lists.islands.map(i => i.atoll).filter(Boolean))).sort(); }
  function fillFormLists() {
    const dl = $('requestList'); dl.textContent = '';
    S.lists.requests.forEach(r => dl.appendChild(new Option(r)));
    fillSelect($('f_Offence'), S.lists.offences.slice().sort(), 'Select offence…', true);
    fillSelect($('f_Atoll'), atolls(), 'Select atoll…', false);
    fillIslandSelect();
  }
  function fillIslandSelect() {
    const a = $('f_Atoll').value;
    fillSelect($('f_Island'), S.lists.islands.filter(i => !a || i.atoll === a).map(i => i.island).sort(), 'Select island…', true);
  }
  $('f_Atoll').addEventListener('change', () => { $('f_Island').value = ''; fillIslandSelect(); });

  function openScene(id) {
    const sc = id ? S.scenes[id] : null;
    S.editing = sc ? sc.ID : null;
    S.dirty = false; S.evType = '';
    show('scene', sc ? (sc.Offence || 'Scene') : 'New scene');
    $('formMsg').textContent = '';
    FORM_FIELDS.forEach(f => { $('f_' + f).value = ''; });
    fillFormLists();
    if (sc) {
      $('f_Atoll').value = sc.Atoll || ''; fillIslandSelect();
      FORM_FIELDS.forEach(f => {
        const e = $('f_' + f);
        if (e.tagName === 'SELECT' && sc[f] && ![].some.call(e.options, o => o.value === sc[f])) e.add(new Option(sc[f], sc[f]), e.options.length - (e.dataset.list ? 1 : 0));
        e.value = sc[f] || '';
      });
    } else {
      $('f_Date').value = localStamp();
      const ats = atolls(); if (ats.length === 1) { $('f_Atoll').value = ats[0]; fillIslandSelect(); }
    }
    DATE_FOLLOWERS.forEach(id => { $(id).dataset.auto = $(id).value ? '' : '1'; });
    followDate();
    const deleted = sc && (sc.Deleted === 'true' || sc.Deleted === true);
    $('deleteBtn').hidden = !sc || deleted; $('restoreBtn').hidden = !deleted;
    $('saveBtn').textContent = sc ? 'Save changes' : 'Save scene';
    $('noteTime').value = localStamp(); $('noteText').value = ''; $('evText').value = '';
    document.querySelectorAll('#evTypes button').forEach(b => { b.classList.remove('on'); b.style.background = ''; b.style.borderColor = ''; });
    renderLog();
  }
  S.openScene = (id) => { if (!leaveEditor()) return; openDetail(id, S.view === 'stats' ? 'stats' : 'scenes'); };

  // Called / attended / end times follow the call date & time until you change them yourself
  function followDate() {
    const d = $('f_Date').value; if (!d) return;
    DATE_FOLLOWERS.forEach(id => { if ($(id).dataset.auto === '1') $(id).value = d; });
  }
  $('f_Date').addEventListener('input', followDate);
  $('f_Date').addEventListener('change', followDate);
  DATE_FOLLOWERS.forEach(id => {
    $(id).addEventListener('input', () => { $(id).dataset.auto = ''; });
    $(id).addEventListener('change', () => { $(id).dataset.auto = ''; });
  });

  $('sceneForm').addEventListener('input', (e) => { if (e.target.id.indexOf('f_') === 0) S.dirty = true; });
  $('sceneForm').addEventListener('change', (e) => { if (e.target.id.indexOf('f_') === 0) S.dirty = true; });
  document.querySelectorAll('.now').forEach(b => b.addEventListener('click', () => { $(b.dataset.now).value = localStamp(); $(b.dataset.now).dataset.auto = ''; S.dirty = true; }));
  $('f_ReportStatus').addEventListener('change', () => {
    const v = $('f_ReportStatus').value;
    if (v === 'Issued' && !$('f_ReportIssuedAt').value) $('f_ReportIssuedAt').value = localStamp();
  });

  // "＋ Add new…" in Request / Offence / Island
  ['f_Offence', 'f_Island'].forEach(id => $(id).addEventListener('change', () => {
    const sel = $(id);
    if (sel.value !== '__new__') return;
    sel.value = '';
    const list = sel.dataset.list;
    if (list === 'islands') {
      let atoll = $('f_Atoll').value;
      if (!atoll) atoll = (prompt('Atoll name (e.g. Haa Alif):') || '').trim();
      if (!atoll) return;
      const name = (prompt('New island in ' + atoll + ':') || '').trim();
      if (!name) return;
      addListItem('islands', { atoll: atoll, island: name });
      $('f_Atoll').value = ''; fillFormLists(); $('f_Atoll').value = atoll; fillIslandSelect(); sel.value = name;
    } else {
      const name = (prompt(list === 'offences' ? 'New offence type:' : 'New request type:') || '').trim();
      if (!name) return;
      addListItem(list, name);
      fillFormLists(); sel.value = (S.lists[list].find(x => x.toLowerCase() === name.toLowerCase())) || name;
    }
    S.dirty = true;
  }));

  function readForm() {
    const v = {};
    FORM_FIELDS.forEach(f => { v[f] = $('f_' + f).value.trim ? $('f_' + f).value.trim() : $('f_' + f).value; });
    return v;
  }
  function validate(v) {
    if (!v.Date) return 'Enter the date and time.';
    if (!v.Request) return 'Select the request.';
    if (!v.Island) return 'Select the island.';
    if (!v.Offence) return 'Select the offence type.';
    if (v.ReportStatus === 'Issued' && !v.ReportIssuedAt) return 'Enter the report issued time.';
    return '';
  }
  function evCounts(id) {
    const c = { BIO: 0, FP: 0, CH: 0, PHY: 0, DG: 0 };
    S.logsFor(id).forEach(l => { if (l.Kind === 'evidence' && c[l.EvType] != null) c[l.EvType]++; });
    return c;
  }
  function timeWarnings(v) {
    const order = [['CalledAt', 'called'], ['AttendedAt', 'attended'], ['EndAt', 'end']].filter(([f]) => v[f]);
    for (let i = 1; i < order.length; i++) if (order[i][0] && v[order[i][0]] < v[order[i - 1][0]]) return 'Note: ' + order[i][1] + ' time is before ' + order[i - 1][1] + ' time.';
    return '';
  }

  /** Save the form. Returns the scene ID, or null if the form isn't valid. */
  async function saveScene() {
    const v = readForm();
    const err = validate(v);
    if (err) { $('formMsg').textContent = err; return null; }
    const now = Date.now();
    if (v.Request && !S.lists.requests.some(r => r.toLowerCase() === v.Request.toLowerCase())) addListItem('requests', v.Request);
    const sc = S.editing ? Object.assign({}, S.scenes[S.editing]) : { ID: uid('sc'), CreatedAt: now, Deleted: '' };
    Object.assign(sc, v, evCounts(sc.ID));
    putScene(sc);
    S.editing = sc.ID; S.dirty = false;
    await commit();
    $('deleteBtn').hidden = false; $('saveBtn').textContent = 'Save changes';
    $('title').textContent = sc.Offence;
    const warn = timeWarnings(v);
    $('formMsg').textContent = warn;
    return sc.ID;
  }
  $('sceneForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = await saveScene();
    if (!id) return;
    const warn = $('formMsg').textContent;
    toast(warn ? 'Saved. ' + warn : navigator.onLine ? 'Saved' : 'Saved on this phone — will sync when online', warn ? 5000 : 2600);
    go('scenes');
  });
  $('deleteBtn').addEventListener('click', async () => {
    if (!S.editing || !confirm('Delete this scene? You can restore it from Scenes → Deleted scenes.')) return;
    const sc = Object.assign({}, S.scenes[S.editing], { Deleted: 'true' });
    putScene(sc); S.dirty = false; await commit(); toast('Deleted'); go('scenes');
  });
  $('restoreBtn').addEventListener('click', async () => {
    const sc = Object.assign({}, S.scenes[S.editing], { Deleted: '' });
    putScene(sc); await commit(); toast('Restored'); openScene(sc.ID);
  });

  /* ---------------- scene details (read-only, like a note) ---------------- */
  function openDetail(id, from) {
    if (!S.scenes[id]) return go('scenes');
    S.detailId = id; S.detailFrom = from || 'scenes';
    show('detail', S.scenes[id].Offence || 'Scene');
    renderDetail(id);
  }
  function renderDetail(id) {
    const s = S.scenes[id]; if (!s) return;
    const box = $('detailBody'); box.textContent = '';
    const head = el('div', 'note-card');
    head.appendChild(el('h2', null, (s.Offence || 'Scene') + ' · ' + (s.Island || '')));
    head.appendChild(el('p', 'sub', fmtDT(s.Date) + (s.ReportStatus ? ' · Report: ' + s.ReportStatus : '') +
      ((s.Deleted === 'true' || s.Deleted === true) ? ' · DELETED' : '') + (S.outbox['s:' + id] ? ' · not synced yet' : '')));
    box.appendChild(head);
    const section = (title, rows) => {
      rows = rows.filter(r => r[1]);
      if (!rows.length) return;
      const c = el('div', 'note-card'); c.appendChild(el('h3', null, title));
      const dl = el('dl', 'kv');
      rows.forEach(([k, v]) => { dl.appendChild(el('dt', null, k)); dl.appendChild(el('dd', null, v)); });
      c.appendChild(dl); box.appendChild(c);
    };
    section('Call', [['Call date & time', fmtDT(s.Date)], ['Caller', s.Caller], ['SVS no', s.SVS], ['Called', fmtDT(s.CalledAt)], ['Request', s.Request]]);
    section('Location', [['Atoll', s.Atoll], ['Island', s.Island], ['Address', s.Address]]);
    section('Attendance', [['Offence', s.Offence], ['Attended', fmtDT(s.AttendedAt)], ['Persons met', s.PersonsMet], ['End', fmtDT(s.EndAt)]]);
    const logs = S.logsFor(id);
    const lc = el('div', 'note-card'); lc.appendChild(el('h3', null, 'Scene log'));
    const c = evCounts(id), evLine = EV.filter(t => c[t]).map(t => t + ' ' + c[t]).join(' · ');
    if (evLine) lc.appendChild(el('p', 'muted small', 'Evidence: ' + evLine));
    const ul = el('ul', 'log');
    if (!logs.length) ul.appendChild(el('li', 'empty-note', 'No notes.'));
    logs.forEach(l => {
      const li = el('li'); li.style.gridTemplateColumns = 'auto 1fr';
      li.appendChild(el('span', 'tm', fmtTime(l.Time)));
      const tx = el('span', 'tx'); tx.style.cursor = 'default';
      if (l.Kind === 'evidence') { const tg = el('span', 'evtag', l.EvType); tg.style.background = 'var(--ev-' + l.EvType + ')'; tx.appendChild(tg); }
      tx.appendChild(document.createTextNode(l.Text));
      li.appendChild(tx); ul.appendChild(li);
    });
    lc.appendChild(ul); box.appendChild(lc);
    section('Records', [['Folder no', s.Folder], ['Status', s.CaseStatus], ['SCN ID', s.SCN], ['Case ID', s.CaseID]]);
    section('Report', [['Status', s.ReportStatus], ['Report no', s.ReportNo], ['Issued', fmtDT(s.ReportIssuedAt)], ['Received by', s.ReceivedBy]]);
  }
  $('detailEditBtn').addEventListener('click', () => { S.backTo = 'detail'; openScene(S.detailId); });

  /* ---------------- scene log & evidence ---------------- */
  function renderLog() {
    const ul = $('logList'); ul.textContent = '';
    const id = S.editing;
    const items = id ? S.logsFor(id) : [];
    if (!items.length) ul.appendChild(el('li', 'empty-note', id ? 'No notes yet.' : 'Notes and evidence you add will appear here (the scene is saved automatically).'));
    items.forEach(l => {
      const li = el('li');
      li.appendChild(el('span', 'tm', fmtTime(l.Time)));
      const tx = el('span', 'tx');
      if (l.Kind === 'evidence') { const tg = el('span', 'evtag', l.EvType); tg.style.background = 'var(--ev-' + l.EvType + ')'; tx.appendChild(tg); }
      tx.appendChild(document.createTextNode(l.Text));
      if (S.outbox['l:' + l.ID]) { const d = el('span', 'dot'); d.title = 'Not synced yet'; d.style.marginLeft = '6px'; tx.appendChild(d); }
      tx.title = 'Tap to edit';
      tx.addEventListener('click', async () => {
        const t = prompt('Edit entry:', l.Text);
        if (t == null || !t.trim() || t === l.Text) return;
        putLog(Object.assign({}, l, { Text: t.trim() })); await commit(); renderLog();
      });
      const x = el('button', 'x', '×'); x.type = 'button'; x.title = 'Delete entry';
      x.addEventListener('click', async () => {
        if (!confirm('Delete this ' + (l.Kind === 'evidence' ? 'evidence item' : 'note') + '?')) return;
        putLog(Object.assign({}, l, { Deleted: 'true' }));
        if (l.Kind === 'evidence') await refreshEvCounts();
        await commit(); renderLog();
      });
      li.appendChild(tx); li.appendChild(x);
      ul.appendChild(li);
    });
    const c = id ? evCounts(id) : null;
    $('evCounts').textContent = c ? EV.filter(t => c[t]).map(t => t + ' ' + c[t]).join(' · ') : '';
  }
  async function refreshEvCounts() {
    const sc = S.scenes[S.editing]; if (!sc) return;
    const c = evCounts(sc.ID);
    if (EV.some(t => String(sc[t] || 0) !== String(c[t]))) putScene(Object.assign({}, sc, c));
  }
  async function ensureSaved() {
    if (S.editing && !S.dirty) return S.editing;
    const id = await saveScene();
    if (!id) toast('Fill in the required fields (*) first.');
    return id;
  }
  $('addNoteBtn').addEventListener('click', async () => {
    const text = $('noteText').value.trim();
    if (!text) { $('noteText').focus(); return; }
    const sid = await ensureSaved(); if (!sid) return;
    putLog({ ID: uid('lg'), SceneID: sid, Time: $('noteTime').value || localStamp(), Text: text, Kind: 'note', EvType: '', Deleted: '' });
    await commit();
    $('noteText').value = ''; $('noteTime').value = localStamp(); renderLog();
  });
  document.querySelectorAll('#evTypes button').forEach(b => b.addEventListener('click', () => {
    S.evType = b.dataset.t;
    document.querySelectorAll('#evTypes button').forEach(x => {
      const on = x === b; x.classList.toggle('on', on);
      x.style.background = on ? 'var(--ev-' + x.dataset.t + ')' : ''; x.style.borderColor = on ? 'var(--ev-' + x.dataset.t + ')' : '';
    });
  }));
  $('addEvBtn').addEventListener('click', async () => {
    const text = $('evText').value.trim();
    if (!S.evType) { toast('Tick the evidence type (BIO, FP, CH, PHY or DG).'); return; }
    if (!text) { $('evText').focus(); return; }
    const sid = await ensureSaved(); if (!sid) return;
    putLog({ ID: uid('lg'), SceneID: sid, Time: localStamp(), Text: text, Kind: 'evidence', EvType: S.evType, Deleted: '' });
    await refreshEvCounts();
    await commit();
    $('evText').value = ''; renderLog(); toast(S.evType + ' added to the log');
  });

  /* ---------------- lists ---------------- */
  function addListItem(list, item) {
    if (list === 'islands') {
      if (S.lists.islands.some(i => i.atoll.toLowerCase() === item.atoll.toLowerCase() && i.island.toLowerCase() === item.island.toLowerCase())) return;
      S.lists.islands.push(item);
      S.listOps.push({ list: 'islands', op: 'add', atoll: item.atoll, island: item.island });
    } else {
      if (S.lists[list].some(x => x.toLowerCase() === item.toLowerCase())) return;
      S.lists[list].push(item);
      S.listOps.push({ list: list, op: 'add', value: item });
    }
    commit();
  }
  function removeListItem(list, item) {
    if (list === 'islands') {
      S.lists.islands = S.lists.islands.filter(i => !(i.atoll === item.atoll && i.island === item.island));
      S.listOps.push({ list: 'islands', op: 'remove', atoll: item.atoll, island: item.island });
    } else {
      S.lists[list] = S.lists[list].filter(x => x !== item);
      S.listOps.push({ list: list, op: 'remove', value: item });
    }
    commit(); renderLists();
  }
  function chip(text, onRemove) {
    const li = el('li'); li.appendChild(document.createTextNode(text));
    const b = el('button', null, '×'); b.title = 'Remove';
    b.addEventListener('click', () => { if (confirm('Remove "' + text + '" from the list? Scenes already saved keep it.')) onRemove(); });
    li.appendChild(b); return li;
  }
  function renderLists() {
    [['offences', 'lsOffences'], ['requests', 'lsRequests']].forEach(([list, id]) => {
      const ul = $(id); ul.textContent = '';
      const items = list === 'offences' ? S.lists[list].slice().sort() : S.lists[list];
      if (!items.length) ul.appendChild(el('li', 'empty-note', 'Empty — add below.'));
      items.forEach(v => ul.appendChild(chip(v, () => removeListItem(list, v))));
    });
    const box = $('lsIslands'); box.textContent = '';
    atolls().forEach(a => {
      box.appendChild(el('div', 'atoll-name', a));
      const ul = el('ul', 'chiplist');
      S.lists.islands.filter(i => i.atoll === a).sort((x, y) => x.island.localeCompare(y.island))
        .forEach(i => ul.appendChild(chip(i.island, () => removeListItem('islands', i))));
      box.appendChild(ul);
    });
  }
  document.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => {
    const list = b.dataset.add;
    if (list === 'islands') {
      const a = $('newAtoll').value.trim(), i = $('newIsland').value.trim();
      if (!a || !i) { toast('Enter both atoll and island.'); return; }
      addListItem('islands', { atoll: a, island: i }); $('newIsland').value = '';
    } else {
      const inp = list === 'offences' ? $('newOffence') : $('newRequest');
      const v = inp.value.trim(); if (!v) return;
      addListItem(list, v); inp.value = '';
    }
    renderLists();
  }));

  /* ---------------- start ---------------- */
  async function start() {
    await DB.open();
    await loadLocal();
    updatePill();
    if (S.session || Object.keys(S.scenes).length) {
      show('stats'); refreshView();
      if (!S.session) { S.needSignIn = true; $('signinBanner').hidden = false; }
      sync();
    } else {
      show('signin');
      if (!CFG.CLIENT_ID || /PASTE_/.test(CFG.CLIENT_ID) || !CFG.API_URL || /PASTE_/.test(CFG.API_URL)) {
        $('signinMsg').textContent = 'Setup needed: fill in config.js (see README).';
      }
    }
    initGsi();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }
  S.helpers = { fmtDT, fmtTime, localStamp, el, toast, EV, SCENE_FIELDS };
  S.ready = start();
})();
