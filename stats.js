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
      responseList: scenes.map(s => minutes(s.CalledAt, s.AttendedAt)).filter(m => m != null),
      onScene: summary(scenes.map(s => minutes(s.AttendedAt, s.EndAt))),
      byOffence: countBy(scenes, s => s.Offence), byRequest: countBy(scenes, s => s.Request),
      byAtoll: countBy(scenes, s => s.Atoll), byIsland: countBy(scenes, s => s.Island),
      byCaller: countBy(scenes.filter(s => s.Caller || s.SVS), s => [s.Caller, s.SVS].filter(Boolean).join(' · ')),
      byCase: countBy(scenes, s => s.CaseStatus), byReport: countBy(scenes, s => s.ReportStatus),
      open, turnaround: summary(turn), trend
    };
  }

  /* ---------------- rendering helpers ---------------- */
  const STALE_DAYS = Number(CFG.OPEN_REPORT_FLAG_DAYS || 14);
  const BANDS = [['Under 15 min', 0, 15], ['15–30 min', 15, 30], ['30–60 min', 30, 60], ['1–2 h', 60, 120], ['Over 2 h', 120, Infinity]];
  const TIME_BANDS = [['00–06', 0, 6], ['06–12', 6, 12], ['12–18', 12, 18], ['18–24', 18, 24]];
  const REPORT_ORDER = [['Not requested', 'var(--muted)'], ['Requested', 'var(--warn)'], ['Finished', 'var(--accent)'], ['Issued', 'var(--good)'], ['Not set', 'var(--line)']];
  const CASE_ORDER = [['Registered', 'var(--good)'], ['Unregistered', 'var(--warn)'], ['Not set', 'var(--line)']];

  function dur(m) {
    if (m == null) return '—';
    m = Math.round(m);
    if (m < 60) return m + ' min';
    const h = Math.floor(m / 60), r = m % 60;
    return h + ' h' + (r ? ' ' + pad(r) + ' min' : '');
  }
  function durShort(m) {
    if (m == null) return '—';
    m = Math.round(m);
    return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + pad(m % 60) + 'm' : '');
  }
  const pct = (n, t) => t ? Math.round(n / t * 100) : 0;
  function kpi(value, lab, note, cls) {
    const k = el('div', 'kpi');
    k.appendChild(el('div', 'l', lab)); k.appendChild(el('div', 'v', value));
    if (note) k.appendChild(el('div', 'd ' + (cls || 'same'), note));
    return k;
  }
  function delta(now, before, word, unit, lowerIsBetter) {
    if (before == null) return ['', 'same'];
    const d = Math.round(now - before);
    if (!d) return ['same as ' + word, 'same'];
    const good = lowerIsBetter ? d < 0 : d > 0;
    return [(d > 0 ? '▲ ' : '▼ ') + Math.abs(d) + (unit || '') + ' vs ' + word, lowerIsBetter ? (good ? 'up' : 'down') : 'neutral'];
  }
  // A chart card: the title states the finding, the subtitle says what is plotted
  function card(title, sub) {
    const c = el('section', 'card');
    c.appendChild(el('h3', null, title));
    if (sub) c.appendChild(el('p', 'card-sub', sub));
    return c;
  }
  function empty(c, text) { c.appendChild(el('div', 'empty-note', text || 'No data in this period.')); return c; }

  /** Horizontal bars sorted by size. hi = index to highlight (rest grey), or colorFn for fixed colours. */
  function hbars(c, rows, total, opts) {
    opts = opts || {};
    const max = opts.max || 8;
    let list = rows.slice();
    if (list.length > max) {
      const rest = list.slice(max - 1).reduce((a, r) => a + r[1], 0);
      list = list.slice(0, max - 1).concat([['Other (' + (rows.length - max + 1) + ')', rest]]);
    }
    const top = Math.max(1, Math.max.apply(null, list.map(r => r[1])));
    list.forEach(([name, n], i) => {
      const row = el('div', 'hbar');
      const nm = el('div', 'name', name); nm.title = name; row.appendChild(nm);
      const tr = el('div', 'track'), f = el('div', 'fill');
      f.style.width = (n / top * 100) + '%';
      f.style.background = opts.colorFn ? opts.colorFn(name) : (opts.hi === i ? 'var(--accent)' : 'var(--bar-muted)');
      tr.appendChild(f); row.appendChild(tr);
      row.appendChild(el('div', 'num', n + (total ? ' · ' + pct(n, total) + '%' : '')));
      c.appendChild(row);
    });
    return c;
  }

  /** One stacked bar for part-to-whole, with a legend that carries the numbers. */
  function stack(c, parts, total) {
    const bar = el('div', 'stack'); bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', parts.filter(p => p[1]).map(p => p[0] + ' ' + p[1]).join(', '));
    parts.forEach(([name, n, color]) => {
      if (!n) return;
      const seg = el('div', 'seg'); seg.style.flex = String(n); seg.style.background = color; seg.title = name + ': ' + n;
      bar.appendChild(seg);
    });
    c.appendChild(bar);
    const lg = el('div', 'legend');
    parts.forEach(([name, n, color]) => {
      if (!n) return;
      const it = el('span', 'lg-item'); const sw = el('span', 'sw'); sw.style.background = color;
      it.appendChild(sw); it.appendChild(document.createTextNode(name + ' ' + n + ' (' + pct(n, total) + '%)'));
      lg.appendChild(it);
    });
    c.appendChild(lg);
    return c;
  }

  function trendCard(st, prevTotal) {
    const t = st.trend, perMonth = t.length && t[0].key.length === 7;
    const unit = perMonth ? 'month' : 'day';
    const peak = t.reduce((a, b) => (b.n > a.n ? b : a), t[0] || { n: 0 });
    const avgPrev = t.length ? prevTotal / t.length : 0;
    const name = peak && peak.n ? (perMonth ? MONTH[+peak.key.slice(5, 7) - 1] : peak.key.slice(8, 10).replace(/^0/, '') + ' ' + MON[+peak.key.slice(5, 7) - 1]) : '';
    const c = card(peak && peak.n > 1 ? 'Busiest ' + unit + ': ' + name + ' (' + peak.n + ' scenes)' : 'Scenes per ' + unit,
      'Scenes per ' + unit + (avgPrev ? ' · dashed line = previous period average (' + (avgPrev < 0.1 ? 'under 0.1' : Math.round(avgPrev * 10) / 10) + ' a ' + unit + ')' : ''));
    const top = Math.max(1, peak ? peak.n : 0, Math.ceil(avgPrev));
    const box = el('div', 'trend'); box.setAttribute('role', 'img');
    box.setAttribute('aria-label', 'Scenes per ' + unit + ': ' + t.filter(x => x.n).map(x => x.key + ' ' + x.n).join(', '));
    t.forEach(x => {
      const col = el('div', 'col'); col.title = x.key + ': ' + x.n;
      const b = el('div', 'colbar'); b.style.height = (x.n / top * 100) + '%';
      if (peak && x === peak && x.n) b.classList.add('peak');
      col.appendChild(b); box.appendChild(col);
    });
    if (avgPrev) { const ln = el('div', 'refline'); ln.style.bottom = (avgPrev / top * 100) + '%'; box.appendChild(ln); }
    c.appendChild(box);
    const ax = el('div', 'trend-axis');
    ax.appendChild(el('span', null, t.length ? (perMonth ? MON[+t[0].key.slice(5, 7) - 1] : t[0].label) : ''));
    ax.appendChild(el('span', null, 'max ' + top));
    ax.appendChild(el('span', null, t.length ? (perMonth ? MON[+t[t.length - 1].key.slice(5, 7) - 1] : t[t.length - 1].label) : ''));
    c.appendChild(ax);
    return c;
  }

  function topTitle(rows, total, noun, fallback) {
    if (!rows.length || rows[0][0] === 'Not set') return fallback;
    if (rows.length === 1) return 'All ' + total + ' scenes: ' + rows[0][0];
    if (rows[1] && rows[1][1] === rows[0][1]) return rows[0][0] + ' and ' + rows[1][0] + ' are level (' + rows[0][1] + ' each)';
    return rows[0][0] + ' is ' + pct(rows[0][1], total) + '% of ' + noun;
  }

  function responseCard(st) {
    const list = st.responseList;
    if (!list.length) return empty(card('Response time', 'Called → attended'), 'Add called and attended times to see response times.');
    const within = list.filter(m => m <= 30).length;
    const c = card(pct(within, list.length) + '% of scenes reached within 30 min',
      'Called → attended · median ' + dur(st.response.med) + ' · ' + list.length + ' scenes with both times');
    const counts = BANDS.map(([, a, b]) => list.filter(m => m >= a && m < b).length);
    const hi = counts.indexOf(Math.max.apply(null, counts));
    return hbars(c, BANDS.map((b, i) => [b[0], counts[i]]), list.length, { hi, max: 9 });
  }

  function heatCard(scenes) {
    const order = DAY.map((_, i) => (i + WEEK_START) % 7);
    const grid = TIME_BANDS.map(() => order.map(() => 0));
    let n = 0;
    scenes.forEach(s => {
      const m = String(s.Date).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2})/);
      if (!m) return;
      const wd = new Date(+m[1], +m[2] - 1, +m[3]).getDay(), h = +m[4];
      const row = TIME_BANDS.findIndex(([, a, b]) => h >= a && h < b);
      grid[row][order.indexOf(wd)]++; n++;
    });
    if (!n) return empty(card('When calls come in', 'Weekday × time of day'));
    let best = [0, 0, -1];
    grid.forEach((r, i) => r.forEach((v, j) => { if (v > best[2]) best = [i, j, v]; }));
    const c = card('Most calls: ' + DAY[order[best[1]]] + ' ' + TIME_BANDS[best[0]][0] + ' (' + best[2] + ')',
      'Scenes by weekday and call time · darker = more · number in each square');
    const max = Math.max(1, best[2]);
    const g = el('div', 'heat'); g.setAttribute('role', 'table'); g.setAttribute('aria-label', 'Scenes by weekday and time of day');
    g.appendChild(el('span'));
    order.forEach(d => g.appendChild(el('span', 'hd', DAY[d].slice(0, 2))));
    grid.forEach((r, i) => {
      g.appendChild(el('span', 'hl', TIME_BANDS[i][0]));
      r.forEach((v, j) => {
        const cell = el('span', 'hc' + (v / max > 0.55 ? ' dark' : ''), v ? String(v) : '');
        cell.style.setProperty('--a', v ? (0.18 + 0.82 * v / max).toFixed(2) : '0');
        cell.title = DAY[order[j]] + ' ' + TIME_BANDS[i][0] + ': ' + v;
        g.appendChild(cell);
      });
    });
    c.appendChild(g);
    return c;
  }

  function reportCard(st, clickable) {
    const counts = {}; st.byReport.forEach(([k, v]) => { counts[k] = v; });
    const open = st.open.length, stale = st.open.filter(o => o.age > STALE_DAYS).length;
    const title = open ? open + (open === 1 ? ' report still open' : ' reports still open') + (stale ? ' · ' + stale + ' over ' + STALE_DAYS + ' days' : '')
      : (counts.Issued ? 'All requested reports are issued' : 'Report status');
    const c = card(title, 'Report status of scenes in this period' + (st.turnaround ? ' · scene → issued: median ' + (Math.round(st.turnaround.med * 10) / 10) + ' days' : ''));
    stack(c, REPORT_ORDER.map(([k, col]) => [k, counts[k] || 0, col]), st.total);
    if (open) {
      const t = el('table', 'tbl open-tbl');
      st.open.slice(0, 50).forEach(({ s, age }) => {
        const tr = el('tr');
        tr.appendChild(el('td', null, S.helpers.fmtDT(s.Date).replace(/ \d\d:\d\d$/, '')));
        tr.appendChild(el('td', null, (s.Offence || '') + ' · ' + (s.Island || '')));
        tr.appendChild(el('td', null, s.ReportStatus));
        const a = el('td', 'n' + (age > STALE_DAYS ? ' stale' : ''), (age > STALE_DAYS ? '⚠ ' : '') + age + ' d');
        tr.appendChild(a);
        if (clickable) { tr.style.cursor = 'pointer'; tr.addEventListener('click', () => S.openScene(s.ID)); }
        t.appendChild(tr);
      });
      c.appendChild(t);
    }
    return c;
  }

  function timesCard(st) {
    const c = card('Time details', 'Average, median and range · m = minutes, h = hours, d = days');
    const t = el('table', 'tbl');
    const head = el('tr'); ['', 'Avg', 'Median', 'Min', 'Max', 'n'].forEach(h => head.appendChild(el('th', null, h)));
    t.appendChild(head);
    [['Response', st.response], ['At scene', st.onScene], ['Report (days)', st.turnaround, true]].forEach(([name, s, isDays]) => {
      const tr = el('tr'); tr.appendChild(el('td', null, name));
      const f = (v) => v == null ? '—' : isDays ? (Math.round(v * 10) / 10) + 'd' : durShort(v);
      [s && s.avg, s && s.med, s && s.min, s && s.max].forEach(v => tr.appendChild(el('td', 'n', f(v))));
      tr.appendChild(el('td', 'n', s ? String(s.n) : '0'));
      t.appendChild(tr);
    });
    c.appendChild(t);
    return c;
  }

  function callersCard(st) {
    const rows = st.byCaller.slice(0, 8);
    const c = card(rows.length ? 'Top caller: ' + rows[0][0] + ' (' + rows[0][1] + ')' : 'Callers', 'Scenes by caller (name · SVS)');
    if (!rows.length) return empty(c, 'No caller details in this period.');
    const t = el('table', 'tbl');
    rows.forEach(([k, v]) => { const tr = el('tr'); tr.appendChild(el('td', null, k)); tr.appendChild(el('td', 'n', String(v))); t.appendChild(tr); });
    c.appendChild(t);
    return c;
  }

  const evColor = (name) => 'var(--ev-' + name + ')';

  function buildStats(container, forReport) {
    const cur = current();
    const scenes = inRange(cur.r);
    const st = compute(scenes, cur.r);
    const prevScenes = inRange(cur.prev);
    const pst = compute(prevScenes, cur.prev);
    container.textContent = '';
    const word = { day: 'yesterday', week: 'last week', month: 'last month', year: 'last year', custom: 'previous period' }[P.p];

    const k = el('div', 'kpis');
    let d = delta(st.total, pst.total, word);
    k.appendChild(kpi(String(st.total), 'Scenes', d[0], d[1]));
    d = delta(st.evTotal, pst.evTotal, word);
    k.appendChild(kpi(String(st.evTotal), 'Evidence items', d[0], d[1]));
    d = st.response && pst.response ? delta(st.response.med, pst.response.med, word, ' min', true) : ['', 'same'];
    k.appendChild(kpi(st.response ? dur(st.response.med) : '—', 'Median response', st.response ? d[0] : 'no times yet', d[1]));
    const stale = st.open.filter(o => o.age > STALE_DAYS).length;
    k.appendChild(kpi(String(st.open.length), 'Open reports', stale ? stale + ' over ' + STALE_DAYS + ' days' : (st.open.length ? 'none overdue' : ''), stale ? 'down' : 'same'));
    container.appendChild(k);

    if (!st.total) {
      container.appendChild(empty(card('No scenes in this period'), 'Pick another period, or tap ＋ New to log a scene.'));
      return { cur, scenes, st };
    }
    container.appendChild(trendCard(st, pst.total));
    container.appendChild(hbars(card(topTitle(st.byOffence, st.total, 'scenes', 'Offence types'), 'By offence type'), st.byOffence, st.total, { hi: 0 }));
    container.appendChild(hbars(card(topTitle(st.byRequest, st.total, 'requests', 'Requests'), 'By request'), st.byRequest, st.total, { hi: 0 }));
    container.appendChild(hbars(card(topTitle(st.byIsland, st.total, 'scenes', 'Islands'), 'By island'), st.byIsland, st.total, { hi: 0 }));
    if (st.byAtoll.length > 1) container.appendChild(hbars(card(topTitle(st.byAtoll, st.total, 'scenes', 'Atolls'), 'By atoll'), st.byAtoll, st.total, { hi: 0 }));

    const evRows = EV.map(t => [t, st.evByType[t]]).sort((a, b) => b[1] - a[1]);
    const ec = card(st.evTotal ? evRows[0][0] + ' is the most collected evidence (' + evRows[0][1] + ' of ' + st.evTotal + ')' : 'Evidence', 'Items by type');
    if (st.evTotal) {
      hbars(ec, evRows, st.evTotal, { colorFn: evColor, max: 9 });
      ec.appendChild(el('p', 'card-sub', 'Scenes with: ' + EV.map(t => t + ' ' + st.scenesWith[t].size).join(' · ')));
    } else empty(ec, 'No evidence logged in this period.');
    container.appendChild(ec);

    container.appendChild(reportCard(st, !forReport));
    container.appendChild(responseCard(st));
    container.appendChild(heatCard(scenes));

    const caseCounts = {}; st.byCase.forEach(([k2, v]) => { caseCounts[k2] = v; });
    const cc = card(pct(caseCounts.Registered || 0, st.total) + '% of scenes registered', 'Case status');
    container.appendChild(stack(cc, CASE_ORDER.map(([k2, col]) => [k2, caseCounts[k2] || 0, col]), st.total));

    container.appendChild(timesCard(st));
    container.appendChild(callersCard(st));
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
