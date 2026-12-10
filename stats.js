/* CSI Scene Log — statistics, period report, CSV export */
(function () {
  'use strict';
  const S = window.CSL, CFG = window.APP_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const { el, EV } = S.helpers;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const WEEK_START = Number(CFG.WEEK_START || 0);   // 0 = Sunday

  /* ---------------- periods ---------------- */
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = (s) => { const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return new Date(+m[1], +m[2] - 1, +m[3]); const d = s ? new Date(s) : null; return d && !isNaN(d) ? new Date(d.getFullYear(), d.getMonth(), d.getDate()) : null; };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const daysBetween = (a, b) => Math.round((b - a) / 864e5);

  const P = { p: 'month', anchor: new Date() };

  function range(p, anchor) {
    const d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
    if (p === 'day') return [d, d];
    if (p === 'week') { const s = addDays(d, -((d.getDay() - WEEK_START + 7) % 7)); return [s, addDays(s, 6)]; }
    if (p === 'month') return [new Date(d.getFullYear(), d.getMonth(), 1), new Date(d.getFullYear(), d.getMonth() + 1, 0)];
    if (p === 'year') return [new Date(d.getFullYear(), 0, 1), new Date(d.getFullYear(), 11, 31)];
    const f = parse($('fromDate').value) || d, t = parse($('toDate').value) || d;
    return f <= t ? [f, t] : [t, f];
  }
  function shift(p, anchor, dir) {
    if (p === 'day') return addDays(anchor, dir);
    if (p === 'week') return addDays(anchor, 7 * dir);
    if (p === 'month') return new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1);
    if (p === 'year') return new Date(anchor.getFullYear() + dir, 0, 1);
    return anchor;
  }
  function prevRange(p, r) {
    if (p === 'custom') { const len = daysBetween(r[0], r[1]) + 1; return [addDays(r[0], -len), addDays(r[0], -1)]; }
    return range(p, shift(p, r[0], -1));
  }
  function label(p, r) {
    const [a, b] = r;
    if (p === 'day') return DAY[a.getDay()] + ' ' + a.getDate() + ' ' + MON[a.getMonth()] + ' ' + a.getFullYear();
    if (p === 'month') return MONTH[a.getMonth()] + ' ' + a.getFullYear();
    if (p === 'year') return String(a.getFullYear());
    const same = a.getFullYear() === b.getFullYear();
    return a.getDate() + ' ' + MON[a.getMonth()] + (same ? '' : ' ' + a.getFullYear()) + ' – ' + b.getDate() + ' ' + MON[b.getMonth()] + ' ' + b.getFullYear();
  }
  function current() { const r = range(P.p, P.anchor); return { r, prev: prevRange(P.p, r), label: label(P.p, r) }; }

  /* ---------------- numbers ---------------- */
  function dayKey(v) {
    const s = String(v || '');
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const d = new Date(s); return isNaN(d) ? '' : iso(d);
  }
  function inRange(r) {
    const a = iso(r[0]), b = iso(r[1]);
    return S.liveScenes().filter(s => { const d = dayKey(s.Date); return d >= a && d <= b; });
  }
  function minutes(a, b) {
    if (!a || !b) return null;
    const x = new Date(a), y = new Date(b);
    const m = Math.round((y - x) / 60000);
    return isFinite(m) && m > 0 && m <= 7 * 24 * 60 ? m : null;   // 0 = not changed from the call time yet
  }
  function summary(list) {
    const v = list.filter(x => x != null).sort((a, b) => a - b);
    if (!v.length) return null;
    const mid = Math.floor(v.length / 2);
    return { n: v.length, avg: v.reduce((a, b) => a + b, 0) / v.length, med: v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2, min: v[0], max: v[v.length - 1] };
  }
  function countBy(list, fn) {
    const m = new Map();
    list.forEach(s => { const k = fn(s) || 'Not set'; m.set(k, (m.get(k) || 0) + 1); });
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  }

  function compute(scenes, r) {
    const ids = new Set(scenes.map(s => s.ID));
    const ev = Object.values(S.logs).filter(l => ids.has(l.SceneID) && l.Kind === 'evidence' && l.Deleted !== 'true' && l.Deleted !== true);
    const evByType = {}, scenesWith = {};
    EV.forEach(t => { evByType[t] = 0; scenesWith[t] = new Set(); });
    ev.forEach(l => { if (evByType[l.EvType] != null) { evByType[l.EvType]++; scenesWith[l.EvType].add(l.SceneID); } });
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const open = scenes.filter(s => s.ReportStatus === 'Requested' || s.ReportStatus === 'Finished')
      .map(s => ({ s, age: daysBetween(parse(s.Date) || today, today) }))
      .sort((a, b) => b.age - a.age);
    const turn = scenes.filter(s => s.ReportStatus === 'Issued').map(s => {
      const a = parse(s.Date), b = parse(s.ReportIssuedAt);
      return a && b && b >= a ? daysBetween(a, b) : null;
    });
    // trend: per day up to 62 days, else per month
    const days = daysBetween(r[0], r[1]) + 1;
    let trend = [];
    if (days <= 62) {
      for (let i = 0; i < days; i++) { const d = addDays(r[0], i); trend.push({ key: iso(d), label: String(d.getDate()), n: 0 }); }
      const idx = {}; trend.forEach((t, i) => { idx[t.key] = i; });
      scenes.forEach(s => { const k = dayKey(s.Date); if (idx[k] != null) trend[idx[k]].n++; });
    } else {
      for (let d = new Date(r[0].getFullYear(), r[0].getMonth(), 1); d <= r[1]; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
        trend.push({ key: d.getFullYear() + '-' + pad(d.getMonth() + 1), label: MON[d.getMonth()], n: 0 });
      }
      const idx = {}; trend.forEach((t, i) => { idx[t.key] = i; });
      scenes.forEach(s => { const k = dayKey(s.Date).slice(0, 7); if (idx[k] != null) trend[idx[k]].n++; });
    }
    return {
      total: scenes.length,
      evTotal: ev.length, evByType, scenesWith,
      response: summary(scenes.map(s => minutes(s.CalledAt, s.AttendedAt))),
      onScene: summary(scenes.map(s => minutes(s.AttendedAt, s.EndAt))),
      byOffence: countBy(scenes, s => s.Offence), byRequest: countBy(scenes, s => s.Request),
      byAtoll: countBy(scenes, s => s.Atoll), byIsland: countBy(scenes, s => s.Island),
      byCaller: countBy(scenes.filter(s => s.Caller || s.SVS), s => [s.Caller, s.SVS].filter(Boolean).join(' · ')),
      byCase: countBy(scenes, s => s.CaseStatus), byReport: countBy(scenes, s => s.ReportStatus),
      open, turnaround: summary(turn), trend
    };
  }

  /* ---------------- rendering helpers ---------------- */
  function dur(m) {
    if (m == null) return '—';
    m = Math.round(m);
    if (m < 60) return m + ' min';
    const h = Math.floor(m / 60), r = m % 60;
    return h + ' h' + (r ? ' ' + pad(r) + ' min' : '');
  }
  function kpi(value, lab, delta) {
    const k = el('div', 'kpi');
    k.appendChild(el('div', 'v', value)); k.appendChild(el('div', 'l', lab));
    if (delta) k.appendChild(delta);
    return k;
  }
  function deltaEl(now, before, word) {
    const d = now - before;
    const e = el('div', 'd ' + (d > 0 ? 'up' : d < 0 ? 'down' : 'same'),
      (d > 0 ? '▲ ' + d : d < 0 ? '▼ ' + (-d) : 'same as') + ' ' + (d ? 'vs ' : '') + word + ' (' + before + ')');
    return e;
  }
  function card(title) { const c = el('div', 'card'); c.appendChild(el('h3', null, title)); return c; }
  function bars(c, rows, total, colorFn, max) {
    if (!rows.length) { c.appendChild(el('div', 'empty-note', 'No data in this period.')); return c; }
    const top = Math.max.apply(null, rows.map(r => r[1]));
    rows.slice(0, max || 12).forEach(([name, n]) => {
      const row = el('div', 'hbar');
      row.appendChild(el('div', 'name', name)).title = name;
      const tr = el('div', 'track'), f = el('div', 'fill');
      f.style.width = (top ? (n / top) * 100 : 0) + '%';
      if (colorFn) f.style.background = colorFn(name);
      tr.appendChild(f); row.appendChild(tr);
      row.appendChild(el('div', 'num', n + (total ? ' · ' + Math.round(n / total * 100) + '%' : '')));
      c.appendChild(row);
    });
    if (rows.length > (max || 12)) c.appendChild(el('div', 'empty-note', '+ ' + (rows.length - (max || 12)) + ' more'));
    return c;
  }
  function trendCard(t) {
    const c = card(t.length > 62 || (t[0] && t[0].label.length === 3) ? 'Scenes per month' : 'Scenes per day');
    const top = Math.max(1, Math.max.apply(null, t.map(x => x.n)));
    const box = el('div', 'trend');
    t.forEach(x => {
      const col = el('div', 'col'); col.title = x.key + ': ' + x.n;
      const b = el('div', 'colbar'); b.style.height = (x.n / top * 100) + '%';
      col.appendChild(b); box.appendChild(col);
    });
    c.appendChild(box);
    const ax = el('div', 'trend-axis');
    ax.appendChild(el('span', null, t.length ? t[0].label : ''));
    ax.appendChild(el('span', null, 'max ' + top));
    ax.appendChild(el('span', null, t.length ? t[t.length - 1].label : ''));
    c.appendChild(ax);
    return c;
  }
  function timeTable(st) {
    const c = card('Times');
    const t = el('table', 'tbl');
    const head = el('tr'); ['', 'Average', 'Median', 'Min', 'Max', 'Scenes'].forEach(h => head.appendChild(el('th', null, h)));
    t.appendChild(head);
    [['Response (called → attended)', st.response], ['At scene (attended → end)', st.onScene], ['Report: scene → issued (days)', st.turnaround, true]]
      .forEach(([name, s, isDays]) => {
        const tr = el('tr'); tr.appendChild(el('td', null, name));
        const f = (v) => v == null ? '—' : isDays ? (Math.round(v * 10) / 10) + ' d' : dur(v);
        [s && s.avg, s && s.med, s && s.min, s && s.max].forEach(v => tr.appendChild(el('td', 'n', f(v))));
        tr.appendChild(el('td', 'n', s ? String(s.n) : '0'));
        t.appendChild(tr);
      });
    c.appendChild(t);
    return c;
  }
  function openReports(st, clickable) {
    const c = card('Open reports (' + st.open.length + ')');
    if (!st.open.length) { c.appendChild(el('div', 'empty-note', 'None — all requested reports in this period are issued.')); return c; }
    const t = el('table', 'tbl');
    st.open.slice(0, 50).forEach(({ s, age }) => {
      const tr = el('tr');
      tr.appendChild(el('td', null, S.helpers.fmtDT(s.Date).replace(/ \d\d:\d\d$/, '')));
      tr.appendChild(el('td', null, (s.Offence || '') + ' · ' + (s.Island || '')));
      tr.appendChild(el('td', null, s.ReportStatus));
      tr.appendChild(el('td', 'n', age + ' d'));
      if (clickable) { tr.style.cursor = 'pointer'; tr.addEventListener('click', () => S.openScene(s.ID)); }
      t.appendChild(tr);
    });
    c.appendChild(t);
    return c;
  }
  const evColor = (name) => 'var(--ev-' + name + ')';

  function buildStats(container, forReport) {
    const cur = current();
    const scenes = inRange(cur.r);
    const st = compute(scenes, cur.r);
    const before = inRange(cur.prev).length;
    container.textContent = '';
    const k = el('div', 'kpis');
    const word = { day: 'yesterday', week: 'last week', month: 'last month', year: 'last year', custom: 'previous period' }[P.p];
    k.appendChild(kpi(String(st.total), 'Scenes', deltaEl(st.total, before, word)));
    k.appendChild(kpi(String(st.evTotal), 'Evidence items'));
    k.appendChild(kpi(st.response ? dur(st.response.avg) : '—', 'Avg response'));
    k.appendChild(kpi(st.onScene ? dur(st.onScene.avg) : '—', 'Avg time at scene'));
    container.appendChild(k);
    if (!st.total) {
      const c = card('No scenes in this period'); c.appendChild(el('div', 'empty-note', 'Pick another period, or tap ＋ New to log a scene.'));
      container.appendChild(c); return { cur, scenes, st };
    }
    container.appendChild(trendCard(st.trend));
    container.appendChild(bars(card('By offence type'), st.byOffence, st.total));
    container.appendChild(bars(card('By request'), st.byRequest, st.total));
    const evRows = EV.map(t => [t, st.evByType[t]]);
    const ec = bars(card('Evidence items by type'), evRows.some(r => r[1]) ? evRows : [], 0, evColor);
    if (st.evTotal) ec.appendChild(el('div', 'empty-note', 'Scenes with: ' + EV.map(t => t + ' ' + st.scenesWith[t].size).join(' · ')));
    container.appendChild(ec);
    container.appendChild(bars(card('By island'), st.byIsland, st.total));
    if (st.byAtoll.length > 1) container.appendChild(bars(card('By atoll'), st.byAtoll, st.total));
    container.appendChild(bars(card('Case status'), st.byCase, st.total, n => n === 'Registered' ? 'var(--good)' : n === 'Unregistered' ? 'var(--warn)' : 'var(--muted)'));
    container.appendChild(bars(card('Report status'), st.byReport, st.total));
    container.appendChild(timeTable(st));
    container.appendChild(openReports(st, !forReport));
    container.appendChild(bars(card('Callers'), st.byCaller, st.total, null, 8));
    return { cur, scenes, st };
  }

  /* ---------------- statistics screen ---------------- */
  function render() {
    document.querySelectorAll('#periodChips button').forEach(b => b.classList.toggle('on', b.dataset.p === P.p));
    $('customRange').hidden = P.p !== 'custom';
    $('prevPeriod').style.visibility = $('nextPeriod').style.visibility = P.p === 'custom' ? 'hidden' : 'visible';
    const res = buildStats($('statsBody'), false);
    $('periodLabel').textContent = res.cur.label;
  }
  document.querySelectorAll('#periodChips button').forEach(b => b.addEventListener('click', () => {
    P.p = b.dataset.p; P.anchor = new Date();
    if (P.p === 'custom' && !$('fromDate').value) {
      const t = new Date(); $('toDate').value = iso(t); $('fromDate').value = iso(addDays(t, -29));
    }
    render();
  }));
  $('prevPeriod').addEventListener('click', () => { P.anchor = shift(P.p, range(P.p, P.anchor)[0], -1); render(); });
  $('nextPeriod').addEventListener('click', () => { P.anchor = shift(P.p, range(P.p, P.anchor)[0], 1); render(); });
  $('fromDate').addEventListener('change', render);
  $('toDate').addEventListener('change', render);

  /* ---------------- report ---------------- */
  function renderReport() {
    const body = $('reportBody'); body.textContent = '';
    const wrap = el('div', 'report');
    const head = el('div');
    head.appendChild(el('h2', null, 'CSI Scene Log — period report'));
    const cur = current();
    head.appendChild(el('p', 'sub', cur.label + ' · generated ' + S.helpers.fmtDT(S.helpers.localStamp()) + (S.email ? ' · ' + S.email : '')));
    wrap.appendChild(head);
    const statsBox = el('div');
    const res = buildStats(statsBox, true);
    wrap.appendChild(statsBox);
    if (res.scenes.length) {
      const c = card('Scenes (' + res.scenes.length + ')');
      const t = el('table', 'tbl');
      const h = el('tr'); ['Date', 'Offence', 'Island', 'Request', 'Folder', 'Case ID', 'Status', 'Report'].forEach(x => h.appendChild(el('th', null, x)));
      t.appendChild(h);
      res.scenes.slice().sort((a, b) => String(a.Date).localeCompare(String(b.Date))).forEach(s => {
        const tr = el('tr');
        [S.helpers.fmtDT(s.Date), s.Offence, s.Island, s.Request, s.Folder, s.CaseID, s.CaseStatus, s.ReportStatus]
          .forEach(v => tr.appendChild(el('td', null, v || '')));
        t.appendChild(tr);
      });
      c.appendChild(t); wrap.appendChild(c);
    }
    body.appendChild(wrap);
  }
  $('printBtn').addEventListener('click', () => window.print());

  /* ---------------- CSV ---------------- */
  const CSV_COLS = ['Date', 'Caller', 'SVS', 'CalledAt', 'Request', 'Atoll', 'Island', 'Address', 'Offence', 'AttendedAt',
    'PersonsMet', 'EndAt', 'Folder', 'CaseStatus', 'SCN', 'CaseID', 'ReportStatus', 'ReportNo', 'ReportIssuedAt', 'ReceivedBy',
    'BIO', 'FP', 'CH', 'PHY', 'DG'];
  function csvCell(v) {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@]/.test(s)) s = "'" + s;                 // safe to open in Excel/Sheets
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(scenes) {
    const lines = [CSV_COLS.concat(['Scene log']).join(',')];
    scenes.slice().sort((a, b) => String(a.Date).localeCompare(String(b.Date))).forEach(s => {
      const log = S.logsFor(s.ID).map(l => S.helpers.fmtTime(l.Time) + ' ' + (l.Kind === 'evidence' ? '[' + l.EvType + '] ' : '') + l.Text).join(' | ');
      lines.push(CSV_COLS.map(c => csvCell(s[c])).concat([csvCell(log)]).join(','));
    });
    return '\ufeff' + lines.join('\r\n');
  }
  $('csvBtn').addEventListener('click', () => {
    const cur = current();
    const scenes = inRange(cur.r);
    if (!scenes.length) { S.helpers.toast('No scenes in this period.'); return; }
    const blob = new Blob([toCSV(scenes)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'csi-scenes_' + iso(cur.r[0]) + '_to_' + iso(cur.r[1]) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });

  window.CSLStats = { render, renderReport, _test: { range, prevRange, label, compute, toCSV, P } };
  if (S.view === 'stats') render();
})();
