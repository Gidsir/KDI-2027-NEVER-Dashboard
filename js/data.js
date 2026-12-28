// data.js - Aggregation over slicers + chart picks, and the violence-sheet loader.
// Split out of dashboard.html; classic scripts share one global scope,
// so load order in dashboard.html matters.

// ============================================================
// 6. Aggregation — slicers AND chart selections
// ============================================================
// All three slicers combine with AND, matching how Power BI
// slicers interact on the same table.
function matchesFilters(r) {
  if (filters.category !== 'all' && r._category !== filters.category) return false;
  if (filters.cycle !== 'all' && r._cycle !== filters.cycle) return false;
  if (!periodSelected(r._period)) return false;
  // A year pick only matches rows that carry a date in that year; undated
  // rows drop out rather than being guessed into one.
  if (filters.year !== 'all') {
    if (!r._date || String(r._date.getFullYear()) !== filters.year) return false;
  }
  // A date range keeps its endpoints: dateTo runs to the end of its day,
  // so picking the same day twice still returns that day's incidents.
  if (filters.dateFrom || filters.dateTo) {
    if (!r._date) return false;
    const t = r._date.getTime();
    if (filters.dateFrom && t < filters.dateFrom.getTime()) return false;
    if (filters.dateTo && t > filters.dateTo.getTime() + 86399999) return false;
  }
  if (filters.states && filters.states.indexOf(r._state) < 0) return false;
  return true;
}

function monthKeyOf(date) {
  if (!date) return null;
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
}

// Chart selections combine with the slicers the same way. `exclude`
// lists the selection keys a visual must NOT apply to its own data —
// that is what lets the owning chart keep the full set, highlighted,
// while everything else shows the filtered set.
function matchesSel(r, exclude) {
  const skip = k => !!exclude && exclude.indexOf(k) >= 0;
  if (!skip('state') && sel.state && r._state !== sel.state) return false;
  if (!skip('zone') && sel.zone && zoneOfState(r._state) !== sel.zone) return false;
  if (!skip('district') && sel.district && r._sd !== sel.district) return false;
  if (!skip('form') && sel.form && r._forms.indexOf(sel.form) < 0) return false;
  if (!skip('perp') && sel.perp && r._perps.indexOf(sel.perp) < 0) return false;
  if (!skip('victim') && sel.victim && r._victims.indexOf(sel.victim) < 0) return false;
  if (!skip('month') && sel.month && monthKeyOf(r._date) !== sel.month) return false;
  return true;
}

// Reset `target` and fill every aggregate the cards, charts and matrix read.
function fillAgg(target, rows) {
  target.stateIncidents = {};
  target.stateFatalities = {};
  target.lgaIncidents = {};
  target.lgaFatalities = {};
  target.lgaDisplay = {};
  target.districtIncidents = {};
  target.districtFatalities = {};
  target.formCounts = {};
  target.perpCounts = {};
  target.victimCounts = {};
  // Per state as well as overall, so the map's hover card can name the
  // dominant form, actor and target without rescanning the rows.
  target.stateForms = {};
  target.statePerps = {};
  target.stateVictims = {};
  target.totalIncidents = 0;
  target.totalFatalities = 0;
  target.epicenter = null;

  rows.forEach(r => {
    target.totalIncidents++;
    countInto(target.stateIncidents, r._state);
    countInto(target.lgaIncidents, r._lgaKey);
    if (r._lgaKey) {
      target.lgaFatalities[r._lgaKey] = (target.lgaFatalities[r._lgaKey] || 0) + r._fatalities;
    }
    // Keep the sheet's spelling for the LGA so the epicenter card can
    // show "Dala", not the normalised key "KANO|DALA".
    if (r._lgaKey && r._lgaName && !target.lgaDisplay[r._lgaKey]) {
      target.lgaDisplay[r._lgaKey] = r._lgaName;
    }

    target.stateFatalities[r._state] = (target.stateFatalities[r._state] || 0) + r._fatalities;
    target.totalFatalities += r._fatalities;

    r._forms.forEach(f => countInto(target.formCounts, f));
    r._perps.forEach(p => countInto(target.perpCounts, p));
    r._victims.forEach(v => countInto(target.victimCounts, v));

    const perState = (box, key) => {
      if (!box[key]) box[key] = {};
      return box[key];
    };
    r._forms.forEach(f => countInto(perState(target.stateForms, r._state), f));
    r._perps.forEach(p => countInto(perState(target.statePerps, r._state), p));
    r._victims.forEach(v => countInto(perState(target.stateVictims, r._state), v));

    if (r._sd) {
      countInto(target.districtIncidents, r._sd);
      target.districtFatalities[r._sd] =
        (target.districtFatalities[r._sd] || 0) + r._fatalities;
    }
  });

  // Store the state name itself, not the [label, value] pair.
  target.epicenter = (topEntries(target.stateIncidents, 1)[0] || [])[0] || null;
}

// Aggregates for one visual: slicers + every selection except `exclude`.
function aggOf(exclude) {
  const rows = rawRows.filter(r => matchesFilters(r) && matchesSel(r, exclude));
  const agg = {};
  fillAgg(agg, rows);
  return agg;
}

// Slicer change or fresh sheet data: rebuild the map's data (behaviour
// unchanged — it only ever sees slicer filters) and the view together.
function aggregate() {
  fillAgg(live, rawRows.filter(matchesFilters));
  buildYearOptions();
  updateView();
}

// Selection change from any chart, card or matrix: rebuild the view and
// repaint the map from it, so every visual stays in step.
function updateView() {
  if (sel.district && !sel.state) sel.district = null;
  if (sel.zone && sel.state) sel.zone = null;

  // Removing the state chip, pressing Clear all, or excluding the drilled
  // state in the slicer clears sel.state. Leave the LGA view with it,
  // otherwise the map keeps showing a state the rest of the page dropped.
  if (drilledState && sel.state !== drilledState) restoreNationalMap();

  threatScaleCache = null;
  view = aggOf(null);
  updateKpis();
  updateCharts();
  refreshMap();
}

// Generic slicer handler: record the choice, sync the control's active
// state, then re-aggregate. `key` is one of filters' own keys.
function setFilter(key, value) {
  if (!(key in filters)) return;
  filters[key] = value;

  // Every slicer is a <select>, so the control just mirrors the value.
  const ctl = document.getElementById('slicer-' + key);
  if (ctl && ctl.value !== value) ctl.value = value;

  // The period list is drawn from the chosen cycle, so it is rebuilt
  // whenever the cycle changes (and may drop a period that no longer
  // exists under the new cycle).
  if (key === 'cycle') { renderPeriodOptions(); syncPeriodSlicer(); }

  if (rawRows.length) aggregate();

  // The option counts follow the other slicers, so refresh any open panel.
  const panel = document.getElementById('state-panel');
  if (panel && !panel.classList.contains('hidden')) {
    const search = document.getElementById('state-search');
    renderStateOptions(search ? search.value : '');
  }
  const periodPanel = document.getElementById('period-panel');
  if (periodPanel && !periodPanel.classList.contains('hidden')) {
    renderPeriodOptions();
    syncPeriodSlicer();
  }
}

// ------------------------------------------------------------------
// State slicer — checkboxes, multi-select
// ------------------------------------------------------------------
// Separate from `sel.state` (the map's single-state drill filter): this
// one narrows the dataset itself, so the KPI strip, every chart, the map
// and the matrix all follow it at once.
let ALL_STATES = [];

function stateSlicerLabel() {
  const picked = filters.states;
  if (!picked) return 'All states';
  if (!picked.length) return 'No states';
  if (picked.length === 1) return displayState(picked[0]);
  return picked.length + ' states selected';
}

function syncStateSlicer() {
  const label = document.getElementById('state-slicer-label');
  if (label) label.textContent = stateSlicerLabel();

  const btn = document.getElementById('state-slicer-btn');
  if (btn) {
    btn.classList.toggle('is-active', !!filters.states);
    btn.title = filters.states && filters.states.length > 2
      ? filters.states.map(displayState).join(', ')
      : '';
  }

  const count = document.getElementById('state-sel-count');
  if (count) {
    count.textContent = !filters.states
      ? 'All ' + ALL_STATES.length + ' selected'
      : filters.states.length + ' of ' + ALL_STATES.length + ' selected';
  }
}

// Counts beside each checkbox come from the other slicers only, so a
// state's figure does not read zero just because a different state is
// picked.
function stateOptionCounts() {
  const counts = {};
  rawRows.forEach(r => {
    if (filters.category !== 'all' && r._category !== filters.category) return;
    if (filters.cycle !== 'all' && r._cycle !== filters.cycle) return;
    if (!periodSelected(r._period)) return;
    if (filters.year !== 'all' &&
        (!r._date || String(r._date.getFullYear()) !== filters.year)) return;
    if (filters.dateFrom || filters.dateTo) {
      if (!r._date) return;
      const t = r._date.getTime();
      if (filters.dateFrom && t < filters.dateFrom.getTime()) return;
      if (filters.dateTo && t > filters.dateTo.getTime() + 86399999) return;
    }
    counts[r._state] = (counts[r._state] || 0) + 1;
  });
  return counts;
}

function renderStateOptions(query) {
  const host = document.getElementById('state-list');
  if (!host) return;

  const q = String(query || '').trim().toLowerCase();
  const counts = stateOptionCounts();
  const list = ALL_STATES.filter(s => !q || displayState(s).toLowerCase().indexOf(q) >= 0);

  if (!list.length) {
    host.innerHTML = '<p class="state-empty">No state matches that search.</p>';
    return;
  }

  host.innerHTML = list.map(s => {
    const on = !filters.states || filters.states.indexOf(s) >= 0;
    return '<label class="state-opt">' +
      '<input type="checkbox" value="' + escAttr(s) + '"' + (on ? ' checked' : '') + '>' +
      '<span>' + escHtml(displayState(s)) + '</span>' +
      '<span class="n">' + (counts[s] || 0).toLocaleString() + '</span>' +
    '</label>';
  }).join('');

  // Delegated so the whole list can be rebuilt without rebinding rows.
  host.onchange = e => {
    const box = e.target.closest('input[type="checkbox"]');
    if (box) setStateChecked(box.value, box.checked);
  };
}

function setStateChecked(state, on) {
  // Unticking from "all states" materialises the full list first, so the
  // states left over stay ticked instead of the pick collapsing to one.
  if (!filters.states) {
    if (on) return;
    filters.states = ALL_STATES.slice();
  }

  const i = filters.states.indexOf(state);
  if (on && i < 0) filters.states.push(state);
  else if (!on && i >= 0) filters.states.splice(i, 1);

  // Every state ticked again is just "all", so drop the list.
  if (filters.states.length === ALL_STATES.length) filters.states = null;

  // A drilldown selection the slicer has just excluded would blank every
  // card, so let it go.
  if (sel.state && filters.states && filters.states.indexOf(sel.state) < 0) {
    sel.state = null;
  }

  syncStateSlicer();
  if (rawRows.length) aggregate();
}

function toggleStateSlicer() {
  const panel = document.getElementById('state-panel');
  const btn = document.getElementById('state-slicer-btn');
  if (!panel || !btn) return;

  const open = panel.classList.contains('hidden');
  closePeriodSlicer();
  closeDateSlicer();
  panel.classList.toggle('hidden', !open);
  btn.setAttribute('aria-expanded', String(open));

  if (open) {
    const search = document.getElementById('state-search');
    if (search) search.value = '';
    renderStateOptions('');
    syncStateSlicer();
    if (search) search.focus();
  }
}

function closeStateSlicer() {
  const panel = document.getElementById('state-panel');
  const btn = document.getElementById('state-slicer-btn');
  if (panel && !panel.classList.contains('hidden')) {
    panel.classList.add('hidden');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
}

// "Clear" unticks every state; the panel's "All" puts the full set back.
function clearStateSlicer() {
  if (filters.states && !filters.states.length) return;
  filters.states = [];
  if (sel.state) { sel.state = null; sel.district = null; }
  syncStateSlicer();
  if (rawRows.length) aggregate();

  const search = document.getElementById('state-search');
  renderStateOptions(search ? search.value : '');
}

function selectAllStates() {
  filters.states = null;
  syncStateSlicer();
  if (rawRows.length) aggregate();

  const search = document.getElementById('state-search');
  renderStateOptions(search ? search.value : '');
}

document.addEventListener('click', e => {
  const field = document.querySelector('.field-states');
  if (field && !field.contains(e.target)) closeStateSlicer();
  const periodField = document.querySelector('.field-periods');
  if (periodField && !periodField.contains(e.target)) closePeriodSlicer();
  const dateField = document.querySelector('.field-dates');
  if (dateField && !dateField.contains(e.target)) closeDateSlicer();
});

// Counts for the year dropdown under all OTHER active slicers, so the
// figures beside each year match what picking that year actually yields.
function yearOptionCounts() {
  const counts = {};
  rawRows.forEach(r => {
    if (!r._date) return;
    if (filters.category !== 'all' && r._category !== filters.category) return;
    if (filters.cycle !== 'all' && r._cycle !== filters.cycle) return;
    if (!periodSelected(r._period)) return;
    if (filters.dateFrom || filters.dateTo) {
      const t = r._date.getTime();
      if (filters.dateFrom && t < filters.dateFrom.getTime()) return;
      if (filters.dateTo && t > filters.dateTo.getTime() + 86399999) return;
    }
    if (filters.states && filters.states.indexOf(r._state) < 0) return;
    const yr = String(r._date.getFullYear());
    counts[yr] = (counts[yr] || 0) + 1;
  });
  return counts;
}

// Year dropdown, newest first, from the years the sheet actually has. A
// year that disappears from the data clears the pick instead of leaving
// the dashboard filtered to nothing.
function buildYearOptions() {
  const selEl = document.getElementById('slicer-year');
  if (!selEl) return;

  if (filters.year !== 'all' && !yearCounts[filters.year]) filters.year = 'all';

  const activeCounts = yearOptionCounts();
  const years = Object.keys(yearCounts).sort((a, b) => b - a);
  selEl.innerHTML = '';

  const all = document.createElement('option');
  all.value = 'all';
  all.textContent = 'All years';
  selEl.appendChild(all);

  years.forEach(y => {
    const opt = document.createElement('option');
    opt.value = y;
    opt.textContent = y + ' (' + (activeCounts[y] || 0).toLocaleString() + ')';
    selEl.appendChild(opt);
  });

  selEl.value = filters.year;
}

// ------------------------------------------------------------------
// Date range - from / to, inclusive, on the incident date
// ------------------------------------------------------------------
// filters.dateFrom / filters.dateTo hold Date objects at local midnight.
// Both are optional, so an open-ended range ("From 4 Mar") works. Undated
// rows drop out of a range, exactly as they drop out of a year pick,
// rather than being guessed into one.
const DAY_FMT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const MONTHDAY_FMT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
let DATE_MIN = null, DATE_MAX = null;   // extent of the loaded data

function isoDay(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
    '-' + String(d.getDate()).padStart(2, '0');
}

function parseIsoDay(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d.getTime()) ? null : d;
}

// "12 Mar - 4 May 2027" when both ends share a year, both years spelled out
// when they do not, so the button label stays short either way.
function dateSlicerLabel() {
  const a = filters.dateFrom, b = filters.dateTo;
  if (a && b) {
    return a.getFullYear() === b.getFullYear()
      ? MONTHDAY_FMT.format(a) + ' \u2013 ' + DAY_FMT.format(b)
      : DAY_FMT.format(a) + ' \u2013 ' + DAY_FMT.format(b);
  }
  if (a) return 'From ' + DAY_FMT.format(a);
  if (b) return 'Until ' + DAY_FMT.format(b);
  return 'All dates';
}

function syncDateSlicer() {
  const label = document.getElementById('date-slicer-label');
  const btn = document.getElementById('date-slicer-btn');
  const text = dateSlicerLabel();
  if (label) label.textContent = text;
  if (btn) {
    btn.classList.toggle('is-active', !!(filters.dateFrom || filters.dateTo));
    btn.title = text;
  }
  const count = document.getElementById('date-sel-count');
  if (count) {
    count.textContent = (filters.dateFrom || filters.dateTo)
      ? live.totalIncidents.toLocaleString() + ' records'
      : '';
  }
}

// Keep the pickers inside the data's own extent, so a date the sheet does
// not cover cannot be chosen and the calendar opens on a useful month.
function buildDateBounds() {
  let lo = null, hi = null;
  rawRows.forEach(r => {
    if (!r._date) return;
    const t = r._date.getTime();
    if (lo === null || t < lo) lo = t;
    if (hi === null || t > hi) hi = t;
  });
  DATE_MIN = lo === null ? null : new Date(lo);
  DATE_MAX = hi === null ? null : new Date(hi);

  ['date-from', 'date-to'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.min = DATE_MIN ? isoDay(DATE_MIN) : '';
    el.max = DATE_MAX ? isoDay(DATE_MAX) : '';
  });
}

function toggleDateSlicer() {
  const panel = document.getElementById('date-panel');
  const btn = document.getElementById('date-slicer-btn');
  if (!panel) return;
  const open = panel.classList.contains('hidden');
  closeStateSlicer();
  closePeriodSlicer();
  if (!open) { closeDateSlicer(); return; }

  const from = document.getElementById('date-from');
  const to = document.getElementById('date-to');
  if (from) from.value = filters.dateFrom ? isoDay(filters.dateFrom) : '';
  if (to) to.value = filters.dateTo ? isoDay(filters.dateTo) : '';

  panel.classList.remove('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'true');
}

function closeDateSlicer() {
  const panel = document.getElementById('date-panel');
  const btn = document.getElementById('date-slicer-btn');
  if (panel) panel.classList.add('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

// Each input commits on change, so the dashboard answers the moment a date
// is picked and the other end can still be set while the panel is open.
function applyDateRange() {
  const fromEl = document.getElementById('date-from');
  const toEl = document.getElementById('date-to');
  let from = parseIsoDay(fromEl && fromEl.value);
  let to = parseIsoDay(toEl && toEl.value);
  if (from && to && from.getTime() > to.getTime()) {
    const swap = from; from = to; to = swap;   // a backwards pick is a range
    if (fromEl) fromEl.value = isoDay(from);
    if (toEl) toEl.value = isoDay(to);
  }
  filters.dateFrom = from;
  filters.dateTo = to;
  if (rawRows.length) aggregate();
  syncDateSlicer();
}

function clearDateRange() {
  filters.dateFrom = null;
  filters.dateTo = null;
  const fromEl = document.getElementById('date-from');
  const toEl = document.getElementById('date-to');
  if (fromEl) fromEl.value = '';
  if (toEl) toEl.value = '';
  if (rawRows.length) aggregate();
  syncDateSlicer();
  closeDateSlicer();
}

// ------------------------------------------------------------------
// Election period — checkboxes, multi-select
// ------------------------------------------------------------------
// `filters.periods` is the list of periods in play; null means every
// period the data has, which is how the dashboard opens. Unticking one
// from that state materialises the full list first, so the other periods
// stay selected rather than collapsing to nothing.
function periodSelected(period) {
  return !filters.periods || filters.periods.indexOf(period) >= 0;
}

// The list follows the chosen cycle, so pairings that cannot exist (a
// general election counted inside Osun's pre-election window) are never
// offered.
function cyclePeriodsMap() {
  return filters.cycle === 'all'
    ? periodCounts
    : (periodCountsByCycle[filters.cycle] || {});
}

// Counts beside each period checkbox reflect all OTHER active slicers.
function periodOptionCounts() {
  const counts = {};
  rawRows.forEach(r => {
    if (filters.category !== 'all' && r._category !== filters.category) return;
    if (filters.cycle !== 'all' && r._cycle !== filters.cycle) return;
    if (filters.year !== 'all' &&
        (!r._date || String(r._date.getFullYear()) !== filters.year)) return;
    if (filters.dateFrom || filters.dateTo) {
      if (!r._date) return;
      const t = r._date.getTime();
      if (filters.dateFrom && t < filters.dateFrom.getTime()) return;
      if (filters.dateTo && t > filters.dateTo.getTime() + 86399999) return;
    }
    if (filters.states && filters.states.indexOf(r._state) < 0) return;
    counts[r._period] = (counts[r._period] || 0) + 1;
  });
  return counts;
}

function presentPeriods() {
  const counts = cyclePeriodsMap();
  return PERIOD_ORDER.filter(p => counts[p]);
}

function syncPeriodSlicer() {
  const list = presentPeriods();
  const picked = filters.periods;

  const label = document.getElementById('period-slicer-label');
  if (label) {
    label.textContent = !picked
      ? 'All periods'
      : picked.length === 1
        ? picked[0]
        : picked.length + ' of ' + list.length + ' periods';
  }

  const btn = document.getElementById('period-slicer-btn');
  if (btn) {
    btn.classList.toggle('is-active', !!picked);
    btn.title = picked ? picked.join(', ') : '';
  }

  const count = document.getElementById('period-sel-count');
  if (count) {
    count.textContent = picked
      ? picked.length + ' of ' + list.length + ' selected'
      : '';
  }
}

function renderPeriodOptions() {
  const host = document.getElementById('period-list');
  if (!host) return;

  const counts = periodOptionCounts();
  const list = presentPeriods();

  // A picked period the current cycle does not contain is dropped. Two
  // outcomes collapse back to "all": a selection that still covers every
  // period (so one arriving later is included without being ticked by
  // hand), and a selection the cycle change emptied completely — switching
  // cycle must not blank the dashboard. An empty list the user made with
  // Clear is deliberate and left alone.
  if (filters.periods) {
    const kept = filters.periods.filter(p => list.indexOf(p) >= 0);
    if (kept.length === list.length) filters.periods = null;
    else if (!kept.length && filters.periods.length) filters.periods = null;
    else filters.periods = kept;
  }

  if (!list.length) {
    host.innerHTML = '<p class="state-empty">No periods in this cycle.</p>';
    return;
  }

  host.innerHTML = list.map(p => {
    const on = periodSelected(p);
    return '<label class="state-opt">' +
      '<input type="checkbox" value="' + escAttr(p) + '"' + (on ? ' checked' : '') + '>' +
      '<span>' + escHtml(p) + '</span>' +
      '<span class="n">' + (counts[p] || 0).toLocaleString() + '</span>' +
    '</label>';
  }).join('');

  host.onchange = e => {
    const box = e.target.closest('input[type="checkbox"]');
    if (box) setPeriodChecked(box.value, box.checked);
  };
}

function setPeriodChecked(period, on) {
  const list = presentPeriods();
  const picked = filters.periods ? filters.periods.slice() : list.slice();
  const i = picked.indexOf(period);
  if (on && i < 0) picked.push(period);
  else if (!on && i >= 0) picked.splice(i, 1);

  filters.periods = picked.length === list.length ? null : picked;

  // The figures beside each period count rows under the other slicers, so
  // they cannot move when a period is ticked. Only the ticks and the label
  // are refreshed: re-rendering the list would also reset its scroll
  // position under the pointer.
  const host = document.getElementById('period-list');
  if (host) {
    host.querySelectorAll('input[type="checkbox"]').forEach(b => {
      b.checked = periodSelected(b.value);
    });
  }
  syncPeriodSlicer();
  if (rawRows.length) aggregate();
}

function togglePeriodSlicer() {
  const panel = document.getElementById('period-panel');
  const btn = document.getElementById('period-slicer-btn');
  if (!panel || !btn) return;

  const open = panel.classList.contains('hidden');
  closeStateSlicer();
  closeDateSlicer();
  panel.classList.toggle('hidden', !open);
  btn.setAttribute('aria-expanded', String(open));
  if (open) { renderPeriodOptions(); syncPeriodSlicer(); }
}

function closePeriodSlicer() {
  const panel = document.getElementById('period-panel');
  const btn = document.getElementById('period-slicer-btn');
  if (panel && !panel.classList.contains('hidden')) {
    panel.classList.add('hidden');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
}

function selectAllPeriods() {
  filters.periods = null;
  renderPeriodOptions();
  syncPeriodSlicer();
  if (rawRows.length) aggregate();
}

// Clearing ticks nothing: every card reads zero until a period is ticked
// again, which is what "none selected" means on a checkbox slicer.
function clearPeriodSlicer() {
  filters.periods = [];
  renderPeriodOptions();
  syncPeriodSlicer();
  if (rawRows.length) aggregate();
}

// ============================================================
// 7. Load the published sheet and push it through every view
// ============================================================
// One row per report, keyed on the sheet's Report ID. Today the IDs are
// already unique, but a re-coded incident can arrive twice, and counting
// rows would then double it in every card, chart and map. A row with no ID
// is kept, since there is nothing to match it against.
function byReportId(rows) {
  const seen = new Set();
  let dropped = 0;
  const kept = rows.filter(r => {
    // The violence and PESEA sheets spell the column differently.
    const id = String(r['Report ID'] || r['Report Id'] || '').trim();
    if (!id) return true;
    if (seen.has(id)) { dropped++; return false; }
    seen.add(id);
    return true;
  });
  if (dropped) console.warn('Dropped ' + dropped + ' duplicate Report ID rows');
  return kept;
}

function parseNumber(val) {
  const m = String(val == null ? '' : val).replace(/,/g, '').match(/\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : 0;
}

function ingest(rows) {
  // Normalise once so re-aggregating on slicer change is cheap.
  // Derived measures are computed here, exactly as DAX would on refresh.
  rows = byReportId(rows);
  Object.keys(periodCounts).forEach(k => delete periodCounts[k]);
  Object.keys(periodCountsByCycle).forEach(k => delete periodCountsByCycle[k]);
  Object.keys(yearCounts).forEach(k => delete yearCounts[k]);

  rawRows = rows.map(r => {
    const rawState = String(r.State || '').trim();
    const stateUpper = rawState.toUpperCase();
    const date = parseSheetDate(r.Date);
    const dateMs = date ? date.getTime() : null;

    const period = electionPeriod(stateUpper, dateMs);
    const cycle = electionCycle(stateUpper, dateMs);
    periodCounts[period] = (periodCounts[period] || 0) + 1;
    if (!periodCountsByCycle[cycle]) periodCountsByCycle[cycle] = {};
    periodCountsByCycle[cycle][period] = (periodCountsByCycle[cycle][period] || 0) + 1;

    // Year slicer options come from the dates actually present, so the
    // list grows by itself when a new year of reports is added.
    if (date) {
      const yr = String(date.getFullYear());
      yearCounts[yr] = (yearCounts[yr] || 0) + 1;
    }

    const state = canonicalState(rawState);

    return {
      _state: state,
      // Key into live.lgaIncidents: NORMALISED_STATE|NORMALISED_BOUNDARY_LGA.
      // Resolves sheet spellings via LGA_ALIASES; null when the cell is
      // blank/absent, which keeps those rows out of the LGA view only.
      _lgaKey: lgaKeyFor(state, r.LGA),
      // The sheet's own spelling, kept for display (epicenter card).
      _lgaName: String(r.LGA || '').trim(),
      // Senatorial district, from senatorial_districts.js. Null when the
      // sheet gives no usable LGA — those rows stay out of the district
      // view only, exactly like the LGA drilldown.
      _sd: districtFor(state, r.LGA),
      _category: String(r['Category of violence'] || '').trim(),
      _cycle: cycle,
      _period: period,
      _fatalities: parseNumber(r.Fatalities),
      _forms: splitList(r['Form of violence']),
      _perps: splitList(r['Perpetrators category']),
      _victims: splitList(r['Victims category']),
      _date: date
    };
  }).filter(r => r._state);

  // The state slicer lists whatever the sheet contains, alphabetically.
  ALL_STATES = rawRows
    .map(r => r._state)
    .filter((s, i, a) => a.indexOf(s) === i)
    .sort((a, b) => displayState(a).localeCompare(displayState(b)));
  if (filters.states) {
    filters.states = filters.states.filter(s => ALL_STATES.indexOf(s) >= 0);
    if (filters.states.length === ALL_STATES.length) filters.states = null;
  }

  renderPeriodOptions();
  syncPeriodSlicer();
  buildYearOptions();
  buildDateBounds();
  syncStateSlicer();
  // Keep whatever is typed in the state search while a refresh re-renders
  // the list underneath it.
  const stateSearch = document.getElementById('state-search');
  renderStateOptions(stateSearch ? stateSearch.value : '');
  aggregate();
  syncDateSlicer();
}

// Re-resolve the tokens after a switch and push them through the trend.
// The lists are styled from CSS variables, so they re-colour themselves.
function applyChartTheme() {
  THEME = themeVars();

  const ch = charts.trend;
  if (ch) {
    const o = ch.options;
    const tt = o.plugins.tooltip || (o.plugins.tooltip = {});
    tt.backgroundColor = THEME.tooltipBg; tt.titleColor = THEME.text;
    tt.bodyColor = THEME.text; tt.borderColor = THEME.grid;
    Object.values(o.scales).forEach(sc => {
      if (sc.ticks) sc.ticks.color = THEME.text2;
      if (sc.grid && sc.grid.display !== false) sc.grid.color = THEME.grid;
    });
  }

  if (view) updateCharts();
}

function currentTheme() {
  return document.documentElement.getAttribute('data-theme') || 'dark';
}

function setTheme(mode, remember) {
  document.documentElement.setAttribute('data-theme', mode);
  const label = document.getElementById('theme-label');
  if (label) label.textContent = mode === 'dark' ? 'Light' : 'Dark';
  if (remember !== false) {
    try { localStorage.setItem('never-theme', mode); } catch (e) {}
  }
  applyChartTheme();
}

function toggleTheme() {
  setTheme(currentTheme() === 'dark' ? 'light' : 'dark');
}

// ---- network helpers & violence-sheet loader ----------------------
// Every read is bounded: a hung request used to leave `refreshing` stuck
// forever, silently freezing the two-minute refresh.
const FETCH_TIMEOUT_MS = 20000;

function fetchText(url, bustCache) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS) : null;
  const href = bustCache ? url + '&_=' + Date.now() : url;
  return fetch(href, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
    .then(res => {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    })
    .finally(() => { if (timer) clearTimeout(timer); });
}

// One banner element, several sheets: notes are kept per source so one
// sheet finishing cleanly cannot wipe another sheet's warning.
const bannerNotes = {};
function setBannerNote(source, text, title) {
  if (text) bannerNotes[source] = { text, title: title || '' };
  else delete bannerNotes[source];
  const first = Object.keys(bannerNotes)[0];
  setDataBanner(first ? bannerNotes[first].text : '',
               first ? bannerNotes[first].title : '');
}

function setDataBanner(text, title) {
  const el = document.getElementById('data-banner');
  if (!el) return;
  if (!text) {
    el.hidden = true;
    el.textContent = '';
    el.title = '';
    return;
  }
  el.textContent = text;
  el.title = title || '';
  el.hidden = false;
}

// The violence sheet is the core dataset, so it keeps a browser-local copy
// and says so when it has to fall back to it.
const VIOLENCE_CACHE = 'never-violence-cache-v1';
let lastViolenceText = null;

function readViolenceCache() {
  try {
    const saved = JSON.parse(localStorage.getItem(VIOLENCE_CACHE) || 'null');
    return saved && saved.text ? saved : null;
  } catch (e) {
    return null;
  }
}

function writeViolenceCache(text) {
  try {
    localStorage.setItem(VIOLENCE_CACHE, JSON.stringify({ ts: Date.now(), text: text }));
  } catch (e) {
    // Private mode or a full quota: caching is a bonus, not a requirement.
  }
}

function ingestViolenceCsv(text) {
  const parsed = Papa.parse(text, { header: true, skipEmptyLines: true });
  const rows = (parsed.data || []).filter(r => r && (r['Report ID'] || r.State));
  if (!rows.length) return false;
  ingest(rows);
  return true;
}

// A cache-buster per load: the published CSV can otherwise be served from
// the browser's cache, which would show a stale row count after the sheet
// is edited. The blank parameter is ignored by Google's publisher.
function loadViolenceData(done) {
  fetchText(googleSheetCSV, true)
    .then(text => {
      // The two-minute refresh usually returns the same bytes; rebuilding
      // the tables would only disturb scroll position and focus.
      // Unchanged bytes still count as a good read: clear any warning that
      // an earlier failure raised, then leave the tables alone.
      if (text === lastViolenceText && rawRows.length) {
        setBannerNote('violence', '');
        return;
      }
      if (!ingestViolenceCsv(text)) throw new Error('no usable rows');
      lastViolenceText = text;
      writeViolenceCache(text);
      setBannerNote('violence', '');
    })
    .catch(err => {
      console.error('Could not download the published sheet:', err);
      if (rawRows.length) {
        setBannerNote('violence', '⚠ Could not refresh violence data — showing the last read',
          'The published violence sheet did not answer in time.');
        return;
      }
      const cached = readViolenceCache();
      if (cached && ingestViolenceCsv(cached.text)) {
        lastViolenceText = cached.text;
        const when = new Date(cached.ts).toLocaleString('en-GB', {
          day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
        });
        setBannerNote('violence', '⚠ Violence sheet unreachable — using a cached copy from ' + when,
          'The published violence sheet could not be read; these are the last numbers saved in this browser.');
      } else {
        setBannerNote('violence', '⚠ Violence data unavailable — reload when the sheet is reachable',
          'The published violence sheet could not be read and no cached copy is available.');
      }
    })
    .finally(() => { if (done) done(); });
}
