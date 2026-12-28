// signals.js - State signals table and actor-action dynamics.
// Split out of dashboard.html; classic scripts share one global scope,
// so load order in dashboard.html matters.

// ============================================================
// 8. STATE SIGNALS — electoral and non-electoral side by side
// ============================================================
// One row per state: nobody has to hold two tables in their head. The
// "distinctive" column is a lift against the national rate, so it reports
// what is odd about a state rather than what is merely big about it.
const signalOpen = new Set();
let signalZones = [];
const signalSort = { key: 'e.inc', dir: -1 };

function isElectoral(cat) {
  const c = String(cat || '').toLowerCase();
  return c.indexOf('electoral') >= 0 && c.indexOf('non-electoral') < 0;
}

function newBucket() { return { inc: 0, fat: 0, forms: {} }; }

function bumpBucket(bucket, r) {
  bucket.inc += 1;
  bucket.fat += r._fatalities || 0;
  r._forms.forEach(f => { bucket.forms[f] = (bucket.forms[f] || 0) + 1; });
}

function mergeBucket(list) {
  const b = newBucket();
  list.forEach(x => {
    b.inc += x.inc;
    b.fat += x.fat;
    Object.keys(x.forms).forEach(f => { b.forms[f] = (b.forms[f] || 0) + x.forms[f]; });
  });
  return b;
}

function dominantOf(bucket) {
  const t = topEntries(bucket.forms, 1)[0];
  return t ? t[0] : null;
}

// Share of this place's incidents carried by a form, over the same share
// nationally. Needs at least two cases, or one stray report reads as a signal.
function distinctiveOf(bucket, national) {
  const MIN_LIFT = 1.05;   // ~10% above the national rate is enough to name a form
  let best = null, bestLift = 0;
  Object.keys(bucket.forms).forEach(f => {
    const n = bucket.forms[f];
    if (n < 2) return;
    const share = n / (bucket.inc || 1);
    const nat = (national.forms[f] || 0) / (national.inc || 1);
    if (!nat) return;
    const lift = share / nat;
    if (lift > bestLift) { bestLift = lift; best = f; }
  });
  return bestLift >= MIN_LIFT ? best : null;
}

function signalAggregates(rows) {
  const out = {};
  const natE = newBucket(), natN = newBucket();

  rows.forEach(r => {
    const s = r._state;
    if (!out[s]) out[s] = { state: s, zone: zoneOfState(s), e: newBucket(), n: newBucket() };
    const electoral = isElectoral(r._category);
    bumpBucket(electoral ? out[s].e : out[s].n, r);
    bumpBucket(electoral ? natE : natN, r);
  });

  Object.keys(out).forEach(s => {
    const row = out[s];
    row.e.dom = dominantOf(row.e); row.e.sig = distinctiveOf(row.e, natE);
    row.n.dom = dominantOf(row.n); row.n.sig = distinctiveOf(row.n, natN);
  });

  return { rows: out, natE: natE, natN: natN };
}

// Zones are built by merging their states' form tallies, then recomputing
// dominant/distinctive from that merged profile — not by copying a state.
function signalModel() {
  const aggs = signalAggregates(rawRows.filter(matchesFilters));
  const zones = {};

  Object.keys(aggs.rows).forEach(s => {
    const row = aggs.rows[s];
    const z = row.zone || 'Unassigned';
    if (!zones[z]) zones[z] = { zone: z, name: z, states: [] };
    zones[z].states.push(row);
  });

  Object.keys(zones).forEach(z => {
    const g = zones[z];
    g.e = mergeBucket(g.states.map(s => s.e));
    g.n = mergeBucket(g.states.map(s => s.n));
    g.e.dom = dominantOf(g.e); g.e.sig = distinctiveOf(g.e, aggs.natE);
    g.n.dom = dominantOf(g.n); g.n.sig = distinctiveOf(g.n, aggs.natN);
    g.stateCount = g.states.length;
  });

  return { zones: zones, natE: aggs.natE, natN: aggs.natN };
}

const SIGNAL_SORT = {
  state: r => r.name,
  zone: r => r.zone || '',
  'e.inc': r => r.e.inc, 'e.fat': r => r.e.fat,
  'e.dom': r => r.e.dom || '', 'e.sig': r => r.e.sig || '',
  'n.inc': r => r.n.inc, 'n.fat': r => r.n.fat,
  'n.dom': r => r.n.dom || '', 'n.sig': r => r.n.sig || ''
};

function sortSignalRows(list) {
  const get = SIGNAL_SORT[signalSort.key] || SIGNAL_SORT.state;
  const dir = signalSort.dir;
  return list.slice().sort((a, b) => {
    const va = get(a), vb = get(b);
    if (typeof va === 'number' || typeof vb === 'number') {
      return ((va || 0) - (vb || 0)) * dir;
    }
    if (!va && vb) return 1;   // blanks last, whichever way we sort
    if (va && !vb) return -1;
    return String(va).localeCompare(String(vb)) * dir;
  });
}

function signalCells(x) {
  const num = v => '<td class="num' + (v ? '' : ' zero') + '">' + (v ? v.toLocaleString() : '0') + '</td>';
  const name = v => v
    ? '<td class="sig-name">' + escHtml(v) + '</td>'
    : '<td class="sig-name"><span class="none">—</span></td>';
  return num(x.e.inc) + num(x.e.fat) + name(x.e.dom) + name(x.e.sig) +
         num(x.n.inc) + num(x.n.fat) + name(x.n.dom) + name(x.n.sig);
}

function renderSignalsTable() {
  const host = document.getElementById('signalRows');
  if (!host) return;

  const model = signalModel();
  const zones = Object.keys(model.zones).map(k => model.zones[k]);
  zones.forEach(g => {
    g.states = sortSignalRows(g.states.map(s => ({
      name: displayState(s.state), zone: s.zone || '—', state: s.state, e: s.e, n: s.n
    })));
  });

  const ordered = sortSignalRows(zones);
  signalZones = ordered.map(g => g.zone);

  if (!ordered.length) {
    host.innerHTML = '<tr><td colspan="10" class="rows-empty">No records for this selection</td></tr>';
    host.onclick = null;
    updateSignalExpandLabel();
    return;
  }

  host.innerHTML = ordered.map(g => {
    const open = signalOpen.has(g.zone);
    const zoneRow =
      '<tr class="sig-group" data-zone="' + escAttr(g.zone) + '" tabindex="0">' +
        '<td class="sig-state">' +
          '<button type="button" class="zone-toggle" aria-expanded="' + open + '" ' +
            'aria-label="' + (open ? 'Collapse ' : 'Expand ') + escAttr(g.zone) + '">' +
            (open ? '▾' : '▸') + '</button>' +
          escHtml(g.zone) + '<span class="zone-count">' + g.stateCount + '</span>' +
        '</td>' +
        '<td class="sig-zone"><button type="button" class="zone-filter" data-zone="' + escAttr(g.zone) + '">Filter zone</button></td>' +
        signalCells(g) +
      '</tr>';

    if (!open) return zoneRow;

    return zoneRow + g.states.map(s =>
      '<tr class="sig-state-row' + (sel.state === s.state ? ' is-selected' : '') + '" data-state="' + escAttr(s.state) + '">' +
        '<td class="sig-state">' + escHtml(s.name) + '</td>' +
        '<td class="sig-zone">' + escHtml(s.zone) + '</td>' +
        signalCells(s) +
      '</tr>').join('');
  }).join('');

  host.onclick = e => {
    const filterBtn = e.target.closest('.zone-filter');
    if (filterBtn) {
      e.stopPropagation();
      filterToZone(filterBtn.dataset.zone);
      return;
    }

    const zoneTr = e.target.closest('tr.sig-group');
    if (zoneTr) {
      const z = zoneTr.dataset.zone;
      if (signalOpen.has(z)) signalOpen.delete(z);
      else signalOpen.add(z);
      renderSignalsTable();
      return;
    }

    const tr = e.target.closest('tr[data-state]');
    if (!tr) return;
    setSel('state', tr.dataset.state);
  };

  host.onkeydown = e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const tr = e.target.closest('tr.sig-group, tr[data-state]');
    if (!tr) return;
    e.preventDefault();
    tr.click();
  };

  updateSignalExpandLabel();
}

// Filtering a zone means selecting its states in the state slicer, so the
// KPIs, the map and every other visual narrow to it together.
function filterToZone(zone) {
  const model = signalModel();
  const group = model.zones[zone];
  const states = group ? group.states.map(s => s.state) : [];

  if (!states.length) return;
  signalOpen.add(zone);
  filters.states = states;
  if (sel.state && states.indexOf(sel.state) < 0) {
    sel.state = null;
    sel.district = null;
  }
  syncStateSlicer();
  renderStateOptions('');
  aggregate();
}

function updateSignalExpandLabel() {
  const btn = document.getElementById('signal-expand');
  if (!btn) return;
  btn.style.display = signalZones.length ? '' : 'none';
  const allOpen = signalZones.length > 0 && signalZones.every(z => signalOpen.has(z));
  btn.textContent = allOpen ? 'Collapse all' : 'Expand all';
}

function toggleAllSignalZones() {
  const allOpen = signalZones.length > 0 && signalZones.every(z => signalOpen.has(z));
  signalZones.forEach(z => {
    if (allOpen) signalOpen.delete(z);
    else signalOpen.add(z);
  });
  renderSignalsTable();
}

// ============================================================
// Actor–action dynamics: prior window against recent window
// ============================================================
// Two equal-length windows: the month holding the latest recorded date, up
// to that day, and the same days of the month before. Comparing a partial
// month with a whole one would make every state look as if it had fallen.
// Each state and category is read in both windows, so the table shows the
// leading pair last month, the leading pair this month, and whether it
// held. Leading means the value recorded most, ties resolved
// alphabetically. Both windows are anchored on the filtered rows, so the
// slicers and the date filter decide what "latest" means.

const DYNAMICS_CATS = ['Electoral Violence', 'Non-electoral Violence'];

function monthStart(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function daysInMonth(year, month) {
  return new Date(year, month + 1, 0).getDate();
}

// Midnight after the given day, so a window test can use `t < end`.
function endOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
}

function dynamicsWindows(rows) {
  let anchor = null;
  (rows || []).forEach(r => { if (r._date && (!anchor || r._date > anchor)) anchor = r._date; });
  if (!anchor) return null;

  const recentStart = monthStart(anchor);
  const recentEnd = endOfDay(anchor);
  const recentLast = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());

  const priorStart = new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1);
  const priorLastDay = daysInMonth(priorStart.getFullYear(), priorStart.getMonth());
  const priorDay = Math.min(anchor.getDate(), priorLastDay);
  const priorLast = new Date(priorStart.getFullYear(), priorStart.getMonth(), priorDay);
  const priorEnd = new Date(priorStart.getFullYear(), priorStart.getMonth(), priorDay + 1);
  return { priorStart, priorEnd, priorLast, recentStart, recentEnd, recentLast };
}

function shortDate(date) {
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function emptyWindow() { return { inc: 0, actor: {}, action: {} }; }

function actorActionModel() {
  const rows = rawRows.filter(matchesFilters);
  const win = dynamicsWindows(rows);
  const cats = filters.category !== 'all' ? [filters.category] : DYNAMICS_CATS;
  const states = {};

  if (win) {
    rows.forEach(r => {
      if (!r._date) return;
      const t = r._date.getTime();
      let side = null;
      if (t >= win.priorStart.getTime() && t < win.priorEnd.getTime()) side = 'prior';
      else if (t >= win.recentStart.getTime() && t < win.recentEnd.getTime()) side = 'recent';
      if (!side) return;

      const cat = isElectoral(r._category) ? 'Electoral Violence' : 'Non-electoral Violence';
      if (cats.indexOf(cat) < 0) return;

      let st = states[r._state];
      if (!st) st = states[r._state] = { state: r._state, cats: {} };
      let b = st.cats[cat];
      if (!b) b = st.cats[cat] = { prior: emptyWindow(), recent: emptyWindow() };

      const box = b[side];
      box.inc++;
      r._perps.forEach(p => countInto(box.actor, p));
      r._forms.forEach(f => countInto(box.action, f));
    });
  }

  // A state present in one category still gets a row in the other, marked
  // as having no records, so the comparison reads as one block per state.
  Object.keys(states).forEach(k => {
    const st = states[k];
    cats.forEach(cat => {
      if (!st.cats[cat]) st.cats[cat] = { prior: emptyWindow(), recent: emptyWindow() };
    });
  });

  return { win, states, cats };
}

function topName(box) {
  const top = topEntries(box, 1)[0];
  return top ? top[0] : null;
}

function renderDynamics() {
  const host = document.getElementById('dynamicsRows');
  if (!host) return;

  const model = actorActionModel();
  const win = model.win;

  const stamp = document.getElementById('dynamics-windows');
  if (stamp) {
    stamp.innerHTML = win
      ? 'Prior ' + escHtml(shortDate(win.priorStart)) + ' &ndash; ' + escHtml(shortDate(win.priorLast)) +
        ' | Recent ' + escHtml(shortDate(win.recentStart)) + ' &ndash; ' + escHtml(shortDate(win.recentLast))
      : 'No dated records';
  }

  const list = [];
  Object.keys(model.states)
    .sort((a, b) => displayState(a).localeCompare(displayState(b)))
    .forEach(k => {
      model.cats.forEach(cat => {
        const b = model.states[k].cats[cat];
        list.push({
          state: k, cat,
          prior: b.prior, recent: b.recent,
          priorInc: b.prior.inc, recentInc: b.recent.inc
        });
      });
    });

  const put = (id, value, sub) => {
    const v = document.getElementById(id);
    const el = document.getElementById(id + '-sub');
    if (v) v.textContent = value;
    if (el) el.textContent = sub;
  };

  if (!list.length) {
    host.innerHTML = '<tr><td colspan="10" class="rows-empty">No dated records in this selection</td></tr>';
    ['dyn-recent', 'dyn-change', 'dyn-held', 'dyn-action'].forEach(id =>
      put(id, '\u2014', 'No records'));
    host.onclick = null;
    host.onkeydown = null;
    return;
  }

  // Four figures above the table. State totals merge the two categories,
  // so a state listed twice below is counted once here, and the leading
  // pair is read again from that merged window.
  const byState = {};
  list.forEach(r => {
    const st = byState[r.state] ||
      (byState[r.state] = { prior: emptyWindow(), recent: emptyWindow() });
    ['prior', 'recent'].forEach(side => {
      st[side].inc += r[side].inc;
      ['actor', 'action'].forEach(kind => {
        const from = r[side][kind], into = st[side][kind];
        Object.keys(from).forEach(k => { into[k] = (into[k] || 0) + from[k]; });
      });
    });
  });
  const stateRows = Object.keys(byState).map(k => byState[k]);
  const priorInc = stateRows.reduce((a, x) => a + x.prior.inc, 0);
  const recentInc = stateRows.reduce((a, x) => a + x.recent.inc, 0);
  const diff = recentInc - priorInc;
  const rising = stateRows.filter(x => x.recent.inc > x.prior.inc).length;
  const falling = stateRows.filter(x => x.recent.inc < x.prior.inc).length;
  const flat = stateRows.length - rising - falling;
  const bothWays = stateRows.filter(x => x.prior.inc && x.recent.inc);
  const held = bothWays.filter(x =>
    topName(x.prior.actor) === topName(x.recent.actor) &&
    topName(x.prior.action) === topName(x.recent.action)).length;

  // What was done most this month, and how many states carry that action.
  const recentActions = {};
  stateRows.forEach(x => Object.keys(x.recent.action).forEach(k => {
    recentActions[k] = (recentActions[k] || 0) + x.recent.action[k];
  }));
  const topAct = topName(recentActions);
  const actStates = topAct ? stateRows.filter(x => x.recent.action[topAct]).length : 0;

  put('dyn-recent', recentInc.toLocaleString(),
    'Prior same days ' + priorInc.toLocaleString());
  put('dyn-change',
    (diff > 0 ? '+' : diff < 0 ? '\u2212' : '') + Math.abs(diff).toLocaleString(),
    rising + ' rising \u00b7 ' + falling + ' falling' + (flat ? ' \u00b7 ' + flat + ' flat' : ''));
  put('dyn-held',
    bothWays.length ? Math.round((held / bothWays.length) * 100) + '%' : '\u2014',
    bothWays.length
      ? held + ' of ' + bothWays.length + ' states kept their pair'
      : 'No state reports both windows');
  put('dyn-action', topAct || '\u2014',
    topAct
      ? recentActions[topAct].toLocaleString() + ' incidents \u00b7 ' + actStates +
        (actStates === 1 ? ' state' : ' states')
      : 'No action recorded');

  // The pair answers who acts and what they do; its incident count rides
  // along in the tooltip so the columns stay narrow.
  const nameCell = (box, kind) => {
    const top = topEntries(box, 1)[0];
    if (!top) return '<td class="d-name"><span class="none">None recorded</span></td>';
    const n = top[1];
    return '<td class="d-name" title="' + escAttr(n.toLocaleString() + (n === 1 ? ' incident' : ' incidents') +
           ' as the leading ' + kind) + '">' + escHtml(top[0]) + '</td>';
  };

  const dynamicsText = r => {
    const pa = topName(r.prior.actor), ra = topName(r.recent.actor);
    const pact = topName(r.prior.action), ract = topName(r.recent.action);
    if (!r.priorInc && !r.recentInc) return 'No records in either window; incidents 0 to 0';
    if (!r.priorInc) return 'Recorded only in recent window; incidents 0 to ' + r.recentInc;
    if (!r.recentInc) return 'Recorded only in prior window; incidents ' + r.priorInc + ' to 0';
    if (!pa && !ra) return 'No leading pair recorded; incidents ' + r.priorInc + ' to ' + r.recentInc;
    const held = pa === ra && pact === ract;
    return 'Leading actor\u2013action ' + (held ? 'unchanged' : 'changed') +
      '; incidents ' + r.priorInc + ' to ' + r.recentInc;
  };

  host.innerHTML = list.map(r => {
    const diff = r.recentInc - r.priorInc;
    const cls = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
    return '<tr data-state="' + escAttr(r.state) + '" tabindex="0"' +
        (sel.state === r.state ? ' class="is-selected"' : '') + '>' +
      '<td class="sig-state">' + escHtml(displayState(r.state)) + '</td>' +
      '<td class="d-cat">' + escHtml(r.cat) + '</td>' +
      nameCell(r.prior.actor, 'actor') +
      nameCell(r.prior.action, 'action') +
      nameCell(r.recent.actor, 'actor') +
      nameCell(r.recent.action, 'action') +
      '<td class="d-num' + (r.priorInc ? '' : ' zero') + '">' + r.priorInc.toLocaleString() + '</td>' +
      '<td class="d-num' + (r.recentInc ? '' : ' zero') + '">' + r.recentInc.toLocaleString() + '</td>' +
      '<td class="d-change ' + cls + '">' + diff.toLocaleString() + '</td>' +
      '<td class="d-dyn">' + escHtml(dynamicsText(r)) + '</td>' +
    '</tr>';
  }).join('');

  host.onclick = e => {
    const tr = e.target.closest('tr[data-state]');
    if (!tr) return;
    setSel('state', tr.dataset.state);
  };

  host.onkeydown = e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const tr = e.target.closest('tr[data-state]');
    if (!tr) return;
    e.preventDefault();
    tr.click();
  };
}

// All-state comparison: every state with a record in the current selection,
// grouped under its geopolitical zone. A zone row folds its states away,
// shares are taken against the national totals, and the counts follow the
// same slicers as the rest of the page.
const compareOpen = new Set();   // every zone starts folded; open one to see its states

function renderCompare() {
  const host = document.getElementById('compareRows');
  const note = document.getElementById('compare-note');
  if (!host) return;

  const byState = {};
  rawRows.filter(matchesFilters).forEach(r => {
    const s = r._state;
    if (!s) return;
    const a = byState[s] || (byState[s] = { state: s, inc: 0, fat: 0, elec: 0, elecFat: 0 });
    a.inc++;
    a.fat += r._fatalities || 0;
    if (isElectoral(r._category)) { a.elec++; a.elecFat += r._fatalities || 0; }
  });

  const list = Object.keys(byState).map(k => byState[k]);
  if (!list.length) {
    host.innerHTML = '<tr><td colspan="6" class="rows-empty">No records for this selection</td></tr>';
    if (note) note.textContent = 'No recorded incidents for this selection.';
    ['compare-inc', 'compare-leth', 'compare-elec', 'compare-worst'].forEach(id => {
      const v = document.getElementById(id);
      const sub = document.getElementById(id + '-sub');
      if (v) v.textContent = '\u2014';
      if (sub) sub.textContent = 'No records';
    });
    host.onclick = null;
    host.onkeydown = null;
    return;
  }

  const tot = list.reduce((a, r) => ({
    inc: a.inc + r.inc, fat: a.fat + r.fat,
    elec: a.elec + r.elec, elecFat: a.elecFat + r.elecFat
  }), { inc: 0, fat: 0, elec: 0, elecFat: 0 });
  const pct = (part, whole) => whole ? (part / whole * 100).toFixed(1) + '%' : '0.0%';

  // The four figures above the table: the totals, the national lethality
  // rate, the electoral slice and the deadliest state — the facts the
  // footnote used to repeat under the table.
  const putKpi = (id, value, sub) => {
    const v = document.getElementById(id);
    const subEl = document.getElementById(id + '-sub');
    if (v) v.textContent = value;
    if (subEl) subEl.textContent = sub;
  };
  const worst = list.slice().sort((a, b) => b.fat - a.fat || b.inc - a.inc)[0];
  // A filter that leaves one type out simply drops that half of the split.
  const nonInc = tot.inc - tot.elec;
  const nonFat = tot.fat - tot.elecFat;
  const split = tot.elec > 0;
  putKpi('compare-inc', tot.inc.toLocaleString(),
    list.length + (list.length === 1 ? ' state' : ' states') +
    (split && nonInc ? ' \u00b7 ' + nonInc.toLocaleString() + ' non-electoral' : ''));
  putKpi('compare-leth', Math.round((tot.fat / tot.inc) * 100).toLocaleString(),
    tot.fat.toLocaleString() + ' deaths' +
    (split && nonFat ? ' \u00b7 ' + nonFat.toLocaleString() + ' non-electoral' : ''));
  putKpi('compare-elec', pct(tot.elec, tot.inc),
    tot.elec
      ? tot.elec.toLocaleString() + ' incidents \u00b7 ' +
        tot.elecFat.toLocaleString() + ' electoral deaths'
      : 'None in this selection');
  putKpi('compare-worst',
    tot.fat ? displayState(worst.state) : '\u2014',
    tot.fat
      ? worst.fat.toLocaleString() + ' deaths \u00b7 ' + pct(worst.fat, tot.fat) + ' of all deaths'
      : 'No deaths recorded');

  const cells = r =>
    '<td class="n">' + r.inc.toLocaleString() + '</td>' +
    '<td class="n">' + r.fat.toLocaleString() + '</td>' +
    '<td class="n">' + pct(r.inc, tot.inc) + '</td>' +
    '<td class="n">' + pct(r.fat, tot.fat) + '</td>' +
    '<td class="n">' + pct(r.elec, r.inc) + '</td>';

  const groups = {};
  list.forEach(r => {
    const z = zoneOfState(r.state) || 'Unassigned';
    if (!groups[z]) groups[z] = [];
    groups[z].push(r);
  });

  const order = ZONE_ORDER.filter(z => groups[z]);
  Object.keys(groups).forEach(z => { if (order.indexOf(z) < 0) order.push(z); });

  const html = [];
  order.forEach(z => {
    const states = groups[z].sort((a, b) =>
      b.inc - a.inc || b.fat - a.fat ||
      displayState(a.state).localeCompare(displayState(b.state)));
    const zt = states.reduce((a, r) => ({
      inc: a.inc + r.inc, fat: a.fat + r.fat,
      elec: a.elec + r.elec, elecFat: a.elecFat + r.elecFat
    }), { inc: 0, fat: 0, elec: 0, elecFat: 0 });
    const folded = !compareOpen.has(z);

    html.push(
      '<tr class="compare-zone" data-compare-zone="' + escAttr(z) + '"' +
          ' tabindex="0" role="button" aria-expanded="' + (folded ? 'false' : 'true') + '">' +
        '<td class="sig-state"><span class="zone-chev">' + (folded ? '\u25b8' : '\u25be') + '</span>' +
          escHtml(z) + '<span class="zone-sub">' + states.length +
          (states.length === 1 ? ' state' : ' states') + '</span></td>' +
        cells(zt) +
      '</tr>'
    );
    states.forEach(r => {
      html.push(
        '<tr class="compare-state' + (folded ? ' is-folded' : '') + '"' +
            ' data-compare-zone="' + escAttr(z) + '">' +
          '<td class="sig-state">' + escHtml(displayState(r.state)) + '</td>' +
          cells(r) +
        '</tr>'
      );
    });
  });

  html.push(
    '<tr class="compare-total"><td class="sig-state">Total</td>' +
    cells(tot) + '</tr>'
  );
  host.innerHTML = html.join('');

  const toggle = tr => {
    const z = tr.dataset.compareZone;
    if (!z) return;
    const folded = compareOpen.has(z);
    if (folded) compareOpen.delete(z); else compareOpen.add(z);
    tr.setAttribute('aria-expanded', folded ? 'false' : 'true');
    const chev = tr.querySelector('.zone-chev');
    if (chev) chev.textContent = folded ? '\u25b8' : '\u25be';
    Array.prototype.forEach.call(host.querySelectorAll('tr.compare-state'), row => {
      if (row.dataset.compareZone === z) row.classList.toggle('is-folded', folded);
    });
  };

  host.onclick = e => {
    const tr = e.target.closest('tr.compare-zone');
    if (tr) toggle(tr);
  };
  host.onkeydown = e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const tr = e.target.closest('tr.compare-zone');
    if (!tr) return;
    e.preventDefault();
    toggle(tr);
  };

  if (note) {
    note.innerHTML = 'Shares are taken against the totals for this selection.';
  }
}

function markSignalSort() {
  document.querySelectorAll('#signalTable th.sortable').forEach(th => {
    const on = th.dataset.sort === signalSort.key;
    th.classList.toggle('is-sorted', on);
    th.setAttribute('aria-sort', on ? (signalSort.dir > 0 ? 'ascending' : 'descending') : 'none');
    const arrow = th.querySelector('.sort-arrow');
    if (arrow) arrow.textContent = on ? (signalSort.dir > 0 ? '▲' : '▼') : '';
  });
}

function bindSignalSort() {
  document.querySelectorAll('#signalTable th.sortable').forEach(th => {
    const go = () => {
      const key = th.dataset.sort;
      if (signalSort.key === key) signalSort.dir *= -1;
      else {
        signalSort.key = key;
        // Numbers open highest-first; text opens A–Z.
        signalSort.dir = (key === 'state' || key === 'zone' || /\.(dom|sig)$/.test(key)) ? 1 : -1;
      }
      markSignalSort();
      renderSignalsTable();
    };
    th.addEventListener('click', go);
    th.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
    });
  });
  markSignalSort();
}
