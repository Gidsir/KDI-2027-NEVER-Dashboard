// core.js - Theme, live-data endpoints, LGA/district identity, derived columns,
// cross-filter plumbing and tab switching.
// Split out of dashboard.html; classic scripts share one global scope,
// so load order in dashboard.html matters.


// Register the data-labels plugin once so every chart gets value labels.
if (window.ChartDataLabels) Chart.register(window.ChartDataLabels);

// ============================================================
// Theme - one token set in <style>, two skins
// ============================================================
// Boots before anything paints: the saved choice, else the OS setting.
(function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem('never-theme'); } catch (e) {}
  const mode = saved || (window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  document.documentElement.setAttribute('data-theme', mode);
  const label = document.getElementById('theme-label');
  if (label) label.textContent = mode === 'dark' ? 'Light' : 'Dark';
})();

// Canvas cannot resolve CSS variables, so resolve the tokens once here and
// again on every switch. THEME is the single source the charts read from.
function themeVars() {
  const s = getComputedStyle(document.documentElement);
  const v = n => s.getPropertyValue(n).trim();
  return {
    text: v('--text'), text2: v('--text-2'), text3: v('--text-3'),
    grid: v('--grid'), accent: v('--accent'), danger: v('--danger'), ok: v('--ok'),
    tooltipBg: v('--surface-2'),
    series: [v('--s1'), v('--s2'), v('--s3'), v('--s4'), v('--s5'), v('--s6'), v('--s7')]
  };
}
let THEME = themeVars();
// ============================================================
// 0. LIVE DATA SOURCE — published Google Sheet (CSV)
// ============================================================
const googleSheetCSV = "https://docs.google.com/spreadsheets/d/e/2PACX-1vT9AxJkHuAxQAYGwcBBD_wF3j9f_0pdYvMl8iu92RHH-N-TETfACz5PEudewRP0lsk6DAbfrO1awKaF/pub?gid=977315537&single=true&output=csv";

// The sheet writes "Federal Capital Territory"; the GeoJSON calls it
// "Abuja Federal Capital Territory". Normalise so the join succeeds.
const STATE_ALIASES = {
  "Federal Capital Territory": "Abuja Federal Capital Territory",
  "FCT": "Abuja Federal Capital Territory"
};

function canonicalState(name) {
  const n = String(name || '').trim();
  return STATE_ALIASES[n] || n;
}

function displayState(name) {
  return name === 'Abuja Federal Capital Territory' ? 'FCT' : name;
}

// ============================================================
// LGA identity — sheet cell -> boundary polygon key
// ============================================================
// Boundary files are split per state and keyed by NORMALISED_STATE|LGA.
// Uppercase-and-strip is the whole normalisation: every punctuation/
// case difference between the sheet and geoBoundaries collapses away,
// leaving only the handful of real spelling variants in LGA_ALIASES.
function normKey(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// Returns null when the cell holds nothing usable (blank or "N/A"), so
// those rows simply fall out of the LGA view rather than inventing one.
function lgaKeyFor(state, lgaCell) {
  const lk = normKey(lgaCell);
  if (!lk || lk === 'NA' || lk === 'NONE' || lk === 'NULL') return null;
  const sk = normKey(state);
  const boundary = (window.LGA_ALIASES || {})[sk + '|' + lk] || lk;
  return sk + '|' + boundary;
}

// ============================================================
// Senatorial district identity — sheet State+LGA -> district
// ============================================================
// senatorial_districts.js carries the INEC schedule keyed the same way.
// It is only used for the "districts of the selected state" breakdown;
// the map never reads it.
const DISTRICTS = window.SENATORIAL_DISTRICTS || {};
const DISTRICTS_BY_STATE = window.SENATORIAL_DISTRICTS_BY_STATE || {};

function districtFor(state, lgaCell) {
  const lk = normKey(lgaCell);
  if (!lk || lk === 'NA' || lk === 'NONE' || lk === 'NULL') return null;
  return DISTRICTS[normKey(state) + '|' + lk] || null;
}

function districtsOf(state) {
  return (DISTRICTS_BY_STATE[state] || []).slice();
}

// The state's full district set (three, or one for the FCT) plus anything
// present in the data, so a district with no records still counts.
function districtRows() {
  const rows = districtsOf(sel.state);
  const present = Object.keys((view && view.districtIncidents) || {});
  present.forEach(d => { if (rows.indexOf(d) < 0) rows.push(d); });
  return rows.length ? rows : ['Unassigned'];
}

// ============================================================
// Derived columns — direct ports of the Power BI DAX measures
// ============================================================
// DAX uses UPPER(TRIM('df'[State])) matched against these aliases.
const FCT_ALIASES = new Set(['FEDERAL CAPITAL TERRITORY', 'FCT', 'ABUJA']);

// Build a local-midnight timestamp for a D, M, Y triple so day-level
// comparisons (>=, =, <=) behave exactly like DAX's DATE() + INT().
function ts(y, m, d) {
  return new Date(y, m - 1, d).getTime();
}

const T = {
  JAN1:   ts(2026, 1, 1),
  FCT_DAY:   ts(2026, 2, 21),
  FCT_END:   ts(2026, 3, 7),
  EKITI_DAY: ts(2026, 6, 20),
  EKITI_END: ts(2026, 7, 20),
  OSUN_DAY:  ts(2026, 8, 15),
  OSUN_END:  ts(2026, 8, 31)
};

// [Measure] Election Cycle
function electionCycle(stateUpper, date) {
  if (date == null) return 'General Election';
  const inFct = FCT_ALIASES.has(stateUpper);
  if (inFct    && date >= T.JAN1 && date <= T.FCT_END)   return 'Off-cycle Election';
  if (stateUpper === 'EKITI' && date >= T.JAN1 && date <= T.EKITI_END) return 'Off-cycle Election';
  if (stateUpper === 'OSUN'  && date >= T.JAN1 && date <= T.OSUN_END)  return 'Off-cycle Election';
  return 'General Election';
}

// [Measure] Election Period — branches evaluated in DAX order.
function electionPeriod(stateUpper, date) {
  if (date == null) return 'General Election';

  if (FCT_ALIASES.has(stateUpper)) {
    if (date >= T.JAN1 && date <  T.FCT_DAY) return 'FCT Pre-Election';
    if (date === T.FCT_DAY)                   return 'FCT Election Day';
    if (date >  T.FCT_DAY && date <= T.FCT_END) return 'FCT Post-Election';
    return 'General Election';
  }

  if (stateUpper === 'EKITI') {
    if (date >= T.JAN1 && date <  T.EKITI_DAY) return 'Ekiti Pre-Election';
    if (date === T.EKITI_DAY)                    return 'Ekiti Election Day';
    if (date >  T.EKITI_DAY && date <= T.EKITI_END) return 'Ekiti Post-Election';
    return 'General Election';
  }

  if (stateUpper === 'OSUN') {
    if (date >= T.JAN1 && date <  T.OSUN_DAY) return 'Osun Pre-Election';
    if (date === T.OSUN_DAY)                    return 'Osun Election Day';
    // DAX guards this branch with >= DATE(2026,8,16), i.e. day-after.
    if (date >  T.OSUN_DAY && date <= T.OSUN_END) return 'Osun Post-Election';
    return 'General Election';
  }

  return 'General Election';
}

// Fixed display order for the Election Period dropdown. Values absent
// from the loaded data are hidden rather than shown as empty options.
const PERIOD_ORDER = [
  'FCT Pre-Election', 'FCT Election Day', 'FCT Post-Election',
  'Ekiti Pre-Election', 'Ekiti Election Day', 'Ekiti Post-Election',
  'Osun Pre-Election', 'Osun Election Day', 'Osun Post-Election',
  'General Election'
];

// Aggregated view — every KPI, chart and the map read from here.
// Rebuilt from `rawRows` whenever any slicer changes.
const live = {
  stateIncidents: {},
  stateFatalities: {},
  lgaIncidents: {},
  lgaFatalities: {},
  districtIncidents: {},
  formCounts: {},
  perpCounts: {},
  victimCounts: {},
  totalIncidents: 0,
  totalFatalities: 0,
  epicenter: null,
  dateRange: '',
  loaded: false
};

let rawRows = [];            // normalised rows kept for re-aggregation
const filters = {            // slicer selections, combined with AND
  category: 'Electoral Violence',   // default view: electoral violence only
  cycle: 'General Election',        // default view: general election only
  periods: null,             // multi-select periods; null = every period
  year: 'all',               // calendar year of the incident date
  dateFrom: null,            // Date or null - lower bound, inclusive
  dateTo: null,              // Date or null - upper bound, whole day
  states: null               // multi-select state slicer; null = every state
};
const yearCounts = {};       // year -> row count, for the year dropdown
const periodCounts = {};       // distinct period -> row count, for the dropdown
const periodCountsByCycle = {}; // cycle -> { period -> count }, so the period
                                // list can follow the chosen cycle

// ============================================================
// Cross-filtering — Power BI style visual selections
// ============================================================
// A click on any chart records a selection here; every card and chart
// then re-reads its data through matchesSel(). The MAP deliberately
// never reads this state, so chart clicks cannot change the map.
const sel = {
  state: null,   // canonical state name   (map, zone panel)
  zone: null,    // geopolitical zone      (zone panel, national view)
  district: null,// senatorial district    (zone panel, state selected)
  form: null,    // form of violence       (matrix row / forms chart)
  perp: null,    // perpetrator category   (perpetrator charts)
  victim: null,  // victim category        (victims chart)
  month: null    // 'YYYY-MM'              (trend chart point)
};

// Cross-filtered aggregates: cards and charts read from here.
// `live` stays slicer-only, so the map is unchanged.
let view = null;

// The six geopolitical zones, keyed by the canonical state names the sheet
// and the boundary files agree on (canonicalState() output).
const ZONE_ORDER = ['North Central', 'North East', 'North West',
                    'South East', 'South South', 'South West'];
const ZONE_OF = {
  'Benue': 'North Central', 'Kogi': 'North Central', 'Kwara': 'North Central',
  'Nasarawa': 'North Central', 'Niger': 'North Central', 'Plateau': 'North Central',
  'Abuja Federal Capital Territory': 'North Central',
  'Adamawa': 'North East', 'Bauchi': 'North East', 'Borno': 'North East',
  'Gombe': 'North East', 'Taraba': 'North East', 'Yobe': 'North East',
  'Jigawa': 'North West', 'Kaduna': 'North West', 'Kano': 'North West',
  'Katsina': 'North West', 'Kebbi': 'North West', 'Sokoto': 'North West',
  'Zamfara': 'North West',
  'Abia': 'South East', 'Anambra': 'South East', 'Ebonyi': 'South East',
  'Enugu': 'South East', 'Imo': 'South East',
  'Akwa Ibom': 'South South', 'Bayelsa': 'South South', 'Cross River': 'South South',
  'Delta': 'South South', 'Edo': 'South South', 'Rivers': 'South South',
  'Ekiti': 'South West', 'Lagos': 'South West', 'Ogun': 'South West',
  'Ondo': 'South West', 'Osun': 'South West', 'Oyo': 'South West'
};
function zoneOfState(state) { return ZONE_OF[state] || null; }

const charts = {};   // chart instances, created once and updated in place
let geoLayer = null; // Leaflet GeoJSON layer, restyled when data lands

// LGA drilldown — map view only; KPIs and charts stay national.
let drilledState = null;  // canonical state name, null = national view
let lgaLayer = null;      // LGA polygons for the drilled-in state
let lgaOutline = null;    // state border drawn over the LGA fills
const lgaCache = {};      // canonical state -> its FeatureCollection

// ============================================================
// 1. Tab Switching
// ============================================================
// Analysis steps: one chapter is shown at a time. A chart built while
// its chapter was hidden measures 0x0, so every switch resizes the
// charts and rebuilds any that stayed stuck at zero width.
const ANALYSIS_STEPS = ['chapter-tension', 'chapter-actors',
  'chapter-compare', 'chapter-money'];

// resizeCharts() already exists further down for viewport changes.
function rebuildStuckCharts() {
  Object.entries(charts).forEach(([key, ch]) => {
    if (!ch || !ch.canvas || ch.width > 0) return;
    const cfg = { type: ch.config.type, data: ch.config.data, options: ch.config.options };
    const canvas = ch.canvas;
    ch.destroy();
    charts[key] = new Chart(canvas, cfg);
  });
}

function setChapter(id) {
  if (ANALYSIS_STEPS.indexOf(id) < 0) id = ANALYSIS_STEPS[0];
  ANALYSIS_STEPS.forEach(key => {
    const el = document.getElementById(key);
    if (el) el.classList.toggle('is-active', key === id);
  });
  document.querySelectorAll('.tab-menu-item').forEach(el => {
    const on = el.dataset.chapter === id;
    el.classList.toggle('is-current', on);
    el.setAttribute('aria-current', on ? 'page' : 'false');
  });
  const page = document.getElementById('page-analysis');
  if (page) page.scrollTop = 0;
  resizeCharts();
  requestAnimationFrame(resizeCharts);
  setTimeout(() => { resizeCharts(); rebuildStuckCharts(); }, 120);
}

// The Analysis tab lists its pages: pick one and that chapter opens.
function setAnalysisMenu(open) {
  const menu = document.getElementById('analysis-menu');
  const btn = document.getElementById('tab-analysis');
  if (!menu || !btn) return;
  menu.classList.toggle('is-open', open);
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function closeAnalysisMenu() { setAnalysisMenu(false); }

function toggleAnalysisMenu(event) {
  if (event) event.stopPropagation();
  const menu = document.getElementById('analysis-menu');
  const open = !!menu && !menu.classList.contains('is-open');
  if (open && document.getElementById('page-analysis').classList.contains('hidden')) {
    switchTab('analysis');
  }
  setAnalysisMenu(open);
}

function openChapter(id) {
  closeAnalysisMenu();
  switchTab('analysis');
  setChapter(id);
}

document.addEventListener('click', event => {
  if (!event.target.closest || !event.target.closest('#analysis-menu')) closeAnalysisMenu();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeAnalysisMenu();
});

function switchTab(tabId) {
  document.querySelectorAll('main').forEach(el => el.classList.add('hidden'));
  document.querySelectorAll('.tabs .tab').forEach(el => el.classList.remove('is-active'));

  document.getElementById('page-' + tabId).classList.remove('hidden');
  if (tabId !== 'analysis') closeAnalysisMenu();
  document.getElementById('tab-' + tabId).classList.add('is-active');

  // The Report Summary block is shared: it lives in the overview's left
  // rail and is re-parented into the Analysis page when that tab opens.
  const strip = document.getElementById('kpi-strip');
  const slot = document.getElementById('kpi-slot-' + tabId);
  if (strip && slot && strip.parentElement !== slot) slot.appendChild(strip);

  // Charts on a hidden page measure as 0x0, so force a resize once shown:
  // the immediate pass catches the common case, then the frame and timer
  // passes cover the run where layout has not happened yet.
  resizeCharts();
  rebuildStuckCharts();
  requestAnimationFrame(resizeCharts);
  setTimeout(rebuildStuckCharts, 60);
  if (tabId === 'overview' && map) {
    // The map's box was 0x0 while the tab was hidden, so re-fit it for the
    // box it has now instead of only telling Leaflet to re-measure.
    setTimeout(handleMapResize, 200);
  }
  setTimeout(resizeCharts, 200);
}
