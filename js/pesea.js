// pesea.js - PESEA peace-committee early-warning monitor.
// Split out of dashboard.html; classic scripts share one global scope,
// so load order in dashboard.html matters.

// ============================================================
// PEACE COMMITTEE MONITOR - early warning
// ============================================================
// The monitor sheet asks a long yes/no checklist of peace committee
// monitors every week, LGA by LGA. Those questions are mapped onto the
// nine ESRA dimensions, and every question that reports a sign or cause of
// violence is scored, not only the ones about security. Each carries the answer that raises a flag, because half the
// checklist is written the reassuring way round ("campaigns have been
// peaceful"): a Yes there is a quiet reading, not a warning.
const pcSheetCSV = "https://docs.google.com/spreadsheets/d/e/2PACX-1vRw6u-k-P0Jn0Km5YsUjT3MBmJbutoVWTtItfPUbu84VgXTBR14E2yrDFMRYFiNYGEBGWSGUB3Y0mGW/pub?gid=1693451471&single=true&output=csv";
const PC_CACHE = 'never-pc-cache-v1';
let lastPcText = null;
const PC_STATE_ALIASES = { 'Nassarawa': 'Nasarawa' };
const PC_WATCH_MIN = 3;      // states below this many reports are not ranked

// The nine ESRA dimensions from the NEVER project's Election Security Risk
// Assessment, numbered as the published reports number them. Gender-based
// electoral risk is carried as a tenth, cross-cutting lens rather than one
// of the nine, so it never competes for a place in the ranking.
const PC_DIMENSIONS = [
  { key: 'political', name: '1. Political dynamics and contestation', short: 'Political' },
  { key: 'security', name: '2. Security environment and state response', short: 'Security' },
  { key: 'community', name: '3. Community-level conflict and tensions', short: 'Community' },
  { key: 'identity', name: '4. Ethno-religious and identity-based tensions', short: 'Identity' },
  { key: 'elections', name: '5. Electoral management and preparedness', short: 'Elections' },
  { key: 'legal', name: '6. Legal and judicial triggers', short: 'Legal' },
  { key: 'socio', name: '7. Socio-economic and demographic stressors', short: 'Socio-econ' },
  { key: 'peace', name: '8. Peace infrastructure and early response', short: 'Peace infra' },
  { key: 'media', name: '9. Media and information ecosystem', short: 'Media' },
  { key: 'gender', name: 'Gender-based electoral risks (cross-cutting)', short: 'Gender' }
];

// `q` is matched against the sheet's question text, not its position: the
// column order can move, and some headers carry a broken apostrophe.
// `risk` is the answer that raises the signal, so the questions written the
// reassuring way round ("campaigns have been peaceful") are scored on a No.
const PC_INDICATORS = [
  // 1. Political dynamics and contestation
  { key: 'iparty', dim: 'political', label: 'Party disputes', full: 'Reported inter-party or intra-party conflicts', q: 'inter-party or intra-party conflicts', risk: 'Yes' },
  { key: 'incite', dim: 'political', label: 'Inciting speech', full: 'Political actors using words that could incite violence or tension', q: 'words that could incite', risk: 'Yes' },
  { key: 'unpeace', dim: 'political', label: 'Campaign unrest', full: 'Campaigns in the area have not been peaceful', q: 'Have political campaigns been peaceful', risk: 'No' },
  { key: 'zoning', dim: 'political', label: 'Zoning grievance', full: 'Zoning, rotation or nomination disputes causing grievance', q: 'political zoning, rotation', risk: 'Yes' },
  { key: 'thugs', dim: 'political', label: 'Thugs hired', full: 'Parties accused of hiring or mobilising thugs or militia', q: 'mobilising thugs or militia', risk: 'Yes' },

  // 2. Security environment and state response
  { key: 'presence', dim: 'security', label: 'No security', full: 'No security agencies present in the area', q: 'Are security agencies present in the area?', risk: 'No' },
  { key: 'partisan', dim: 'security', label: 'Partisan police', full: 'Security forces not seen as neutral and professional', q: 'perceived as neutral and professional', risk: 'No' },
  { key: 'force', dim: 'security', label: 'Excessive force', full: 'Excessive force, citizen harassment or suppression by security agents', q: 'excessive use of force', risk: 'Yes' },
  { key: 'armed', dim: 'security', label: 'Armed enforcers', full: 'Armed groups operating as security enforcers at political gatherings', q: 'operating as security enforcers', risk: 'Yes' },
  { key: 'seccoord', dim: 'security', label: 'Poor coordination', full: 'Security agencies not working well together to keep the peace', q: 'worked well together', risk: 'No' },

  // 3. Community-level conflict and tensions
  { key: 'communal', dim: 'community', label: 'Communal clash', full: 'Communal or inter-group conflicts currently ongoing', q: 'communal or inter-group conflicts', risk: 'Yes' },
  { key: 'revive', dim: 'community', label: 'Old disputes', full: 'Community fears elections could reignite old boundary or chieftaincy disputes', q: 'reignite old disputes', risk: 'Yes' },
  { key: 'exploit', dim: 'community', label: 'Tensions exploited', full: 'Political actors exploiting local tensions to mobilise support', q: 'exploited these local tensions', risk: 'Yes' },
  { key: 'militia', dim: 'community', label: 'Militias active', full: 'Vigilantes or community militias involved in local conflicts', q: 'vigilantes or community militias', risk: 'Yes' },

  // 4. Ethno-religious and identity-based tensions
  { key: 'identity', dim: 'identity', label: 'Identity politics', full: 'Candidates or parties campaigning on ethnic, religious or regional identity', q: 'regional identity to campaign', risk: 'Yes' },
  { key: 'resent', dim: 'identity', label: 'Identity resentment', full: 'Identity-based mobilisation has triggered resentment or inter-group tension', q: 'triggered resentment or inter-group tension', risk: 'Yes' },
  { key: 'minority', dim: 'identity', label: 'Minorities targeted', full: 'Minority ethnic or religious groups feel excluded or targeted', q: 'feeling excluded or targeted', risk: 'Yes' },
  { key: 'exclude', dim: 'identity', label: 'Opposition shut out', full: 'Community agreements threatening or disparaging opposition supporters', q: 'specific community agreements threatening', risk: 'Yes' },
  { key: 'clergy', dim: 'identity', label: 'Inflammatory sermons', full: 'Religious leaders or institutions spreading messages that raise tension', q: 'religious leaders or institutions', risk: 'Yes' },

  // 5. Electoral management and institutional preparedness
  { key: 'pvc', dim: 'elections', label: 'PVC doubts', full: 'Voter registration or PVC distribution not seen as transparent and fair', q: 'voter registration and PVC distribution', risk: 'No' },
  { key: 'staff', dim: 'elections', label: 'INEC partisanship', full: 'Allegations of INEC staff partisanship, favouritism or misconduct', q: 'allegations of INEC staff partisanship', risk: 'Yes' },
  { key: 'offices', dim: 'elections', label: 'INEC threatened', full: 'INEC offices or officials operating under threat or intimidation', q: 'operating without threat or intimidation', risk: 'No' },
  { key: 'trust', dim: 'elections', label: 'Low INEC trust', full: 'No community confidence in INEC\'s ability to conduct credible elections', q: 'community confidence in INEC', risk: 'No' },
  { key: 'civic', dim: 'elections', label: 'No civic outreach', full: 'No voter education or outreach by INEC, NGOs or NOA', q: 'engaged in voter education or outreach', risk: 'No' },

  // 6. Legal and judicial triggers
  { key: 'courtprotest', dim: 'legal', label: 'Court protests', full: 'A court ruling on the coming election sparked protests or discontent', q: 'court ruling related to the coming election', risk: 'Yes' },
  { key: 'courtbias', dim: 'legal', label: 'Courts seen biased', full: 'Court judgments perceived to favour specific political interests', q: 'court judgments perceived to favor', risk: 'Yes' },

  // 7. Socio-economic and demographic stressors
  { key: 'youth', dim: 'socio', label: 'Paid youth', full: 'Youth or unemployed people mobilised for campaigns in exchange for money', q: 'youth groups or unemployed individuals', risk: 'Yes' },
  { key: 'votebuy', dim: 'socio', label: 'Vote buying', full: 'Vote buying, material inducements or food distribution linked to campaigns', q: 'vote buying, material inducements', risk: 'Yes' },

  // 8. Peace infrastructure and early response
  { key: 'pcstruct', dim: 'peace', label: 'No peace committee', full: 'No active peacebuilding structures such as peace committees', q: 'active peacebuilding structures', risk: 'No' },
  { key: 'pceffort', dim: 'peace', label: 'No peace efforts', full: 'No active local peace efforts such as radio programmes or inter-party talks', q: 'active peace efforts in your community', risk: 'No' },
  { key: 'crisis', dim: 'peace', label: 'No crisis plan', full: 'No inter-agency coordination for electoral crisis response', q: 'inter-agency coordination', risk: 'No' },

  // 9. Media and information ecosystem
  { key: 'disinfo', dim: 'media', label: 'Disinformation', full: 'False claims, conspiracy theories or disinformation campaigns circulating', q: 'conspiracy theories, or disinformation', risk: 'Yes' },
  { key: 'fakenews', dim: 'media', label: 'Fake news actors', full: 'Political actors spreading fake news online or offline', q: 'spreading fake news online or offline', risk: 'Yes' },
  { key: 'mediapart', dim: 'media', label: 'Partisan media', full: 'Media outlets or pages accused of partisanship or inciting tension', q: 'accused of partisanship or inciting', risk: 'Yes' },
  { key: 'journo', dim: 'media', label: 'Journalists threatened', full: 'Journalists threatened or attacked while covering political events', q: 'journalists faced threats or violence', risk: 'Yes' },

  // Gender-based electoral risk, kept as its own lens
  { key: 'women', dim: 'gender', label: 'Threats to women', full: 'Reported threats, harassment or intimidation of women during campaigns', q: 'intimidation to any woman', risk: 'Yes' },
  { key: 'womrules', dim: 'gender', label: 'Restrictions', full: 'Cultural or religious restrictions limiting women\'s electoral participation', q: 'cultural or religious restrictions that limit', risk: 'Yes' },
  { key: 'womfree', dim: 'gender', label: 'Women not free', full: 'Women not free to move and vote without intimidation', q: 'able to move freely and vote without intimidation', risk: 'No' }
];

const PC_IND_BY_KEY = {};
PC_INDICATORS.forEach(ind => { PC_IND_BY_KEY[ind.key] = ind; });

let pcRows = [];
// Dimensions whose signals are open in the week-by-week chart.
let ewOpen = new Set();
let heatDim = 'all';   // 'all' compares dimensions, a key opens one
// Zones start open; a folded one keeps its row so the grid still reads
// as the six zones even with only the national picture wanted.
const heatOpen = new Set();   // zones stay folded until the reader opens one

const PC_WEEK_FMT = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short' });
const pctOf = (flag, n) => (n ? Math.round((flag / n) * 100) : null);

// Reporting windows arrive as "2026-10-19 to 2026-10-25", and a few as a
// single day. The end date is what puts a report in a week.
function pcRangeEnd(text) {
  const last = String(text || '').split(/\s+to\s+/).pop().trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(last);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d.getTime()) ? null : d;
}

// Monday of the ISO week: two monitors naming the same week differently
// still land on one column.
function pcWeekStart(d) {
  const c = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  c.setDate(c.getDate() - ((c.getDay() + 6) % 7));
  return c;
}

function pcWeekKey(d) {
  const w = pcWeekStart(d);
  return w.getFullYear() + '-' +
    String(w.getMonth() + 1).padStart(2, '0') + '-' +
    String(w.getDate()).padStart(2, '0');
}

function ingestPc(rows) {
  const header = Object.keys(rows[0] || {});
  const norm = t => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();

  PC_INDICATORS.forEach(ind => {
    ind.col = header.find(h => norm(h).indexOf(norm(ind.q)) >= 0) || null;
    if (!ind.col) console.warn('PESEA monitor: no column for "' + ind.label + '"');
  });

  // Party names arrive as pipe lists ("|APC|PDP"). Matched by question
  // text, not by position: the sheet has moved columns before, and the
  // first "parties they are affiliated to" is the incitement one.
  const colOf = frag => header.find(h => norm(h).indexOf(frag) >= 0) || null;
  const accusedCol = colOf('accused political parties');
  const inciteCol = colOf('parties they are affiliated to');
  const voteCol = colOf('which party or parties were doing this');
  const partyList = v => String(v || '').split('|')
    .map(x => x.trim().toUpperCase())
    .filter(x => /^[A-Z]{1,6}$/.test(x));

  pcRows = byReportId(rows).map(r => {
    const rawState = String(r.State || '').trim();
    const state = canonicalState(PC_STATE_ALIASES[rawState] || rawState);
    const date = pcRangeEnd(r['Reporting Date Range']);
    const answers = {};

    PC_INDICATORS.forEach(ind => {
      if (!ind.col) return;
      const v = String(r[ind.col] || '').trim();
      if (!v) return;
      answers[ind.key] = v.toLowerCase() === ind.risk.toLowerCase() ? 1 : 0;
    });

    return {
      _state: state,
      _lga: String(r.LGA || '').trim(),
      _date: date,
      _week: date ? pcWeekKey(date) : null,
      _answers: answers,
      _accused: partyList(accusedCol ? r[accusedCol] : ''),
      _incite: partyList(inciteCol ? r[inciteCol] : ''),
      _votebuy: partyList(voteCol ? r[voteCol] : '')
    };
  }).filter(r => r._state);

  renderPc();
  renderFinance();
}

// The monitor has no election-cycle field, so it follows the same date
// range and state slicers as everything else and takes the rest as given.
function pcMatchesFilters(r) {
  if (filters.year !== 'all' && (!r._date || String(r._date.getFullYear()) !== filters.year)) return false;
  if (filters.dateFrom || filters.dateTo) {
    if (!r._date) return false;
    const t = r._date.getTime();
    if (filters.dateFrom && t < filters.dateFrom.getTime()) return false;
    if (filters.dateTo && t > filters.dateTo.getTime() + 86399999) return false;
  }
  if (filters.states && filters.states.indexOf(r._state) < 0) return false;
  return true;
}

// One pass, two shapes: per state for the grid and the watch strip, per
// week for the trend. Every indicator keeps its own denominator, because a
// monitor can leave a question blank and that is not a No.
function pcModel(ignoreState) {
  const rows = pcRows.filter(r => pcMatchesFilters(r) &&
    (ignoreState || !sel.state || r._state === sel.state));
  const states = {};
  const weeks = {};

  const bump = (bucket, key, value) => {
    const cell = bucket[key] || (bucket[key] = { flag: 0, n: 0 });
    cell.flag += value;
    cell.n += 1;
  };

  rows.forEach(r => {
    let b = states[r._state];
    if (!b) b = states[r._state] = { state: r._state, reports: 0, flag: 0, answered: 0, lgas: {}, byInd: {}, byDim: {} };
    b.reports++;
    b.lgas[r._lga || '—'] = 1;

    Object.keys(r._answers).forEach(k => {
      const v = r._answers[k];
      b.flag += v;
      b.answered += 1;
      bump(b.byInd, k, v);
      const dim = PC_IND_BY_KEY[k].dim;
      const d = b.byDim[dim] || (b.byDim[dim] = { flag: 0, n: 0 });
      d.flag += v;
      d.n += 1;
    });

    if (!r._week) return;
    let w = weeks[r._week];
    if (!w) w = weeks[r._week] = { key: r._week, start: pcWeekStart(r._date), reports: 0, byInd: {}, byDim: {} };
    w.reports++;
    Object.keys(r._answers).forEach(k => {
      const v = r._answers[k];
      bump(w.byInd, k, v);
      const dim = PC_IND_BY_KEY[k].dim;
      const d = w.byDim[dim] || (w.byDim[dim] = { flag: 0, n: 0 });
      d.flag += v;
      d.n += 1;
    });
  });

  return { rows: rows, states: states, weeks: weeks };
}

function pcStateScore(b) {
  return b.answered ? b.flag / b.answered : 0;
}

function pcWeeks(model) {
  return Object.keys(model.weeks).map(k => model.weeks[k])
    .sort((a, b) => (a.key < b.key ? -1 : 1));
}

// The methodology modal quotes the live sheet size. Hard-coded figures go
// stale as soon as another monitor files a report, so derive them instead.
function updateMethodCounts() {
  const count = document.getElementById('method-pesea-count');
  if (count) {
    const states = {};
    pcRows.forEach(r => { if (r._state) states[r._state] = 1; });
    const n = Object.keys(states).length;
    count.textContent = pcRows.length
      ? pcRows.length.toLocaleString() + ' reports from ' + n.toLocaleString() +
        (n === 1 ? ' state' : ' states')
      : 'no monitor reports yet';
  }

  const gap = document.getElementById('method-pesea-gap');
  if (gap) {
    const covered = {};
    pcRows.forEach(r => { if (r._state) covered[r._state] = 1; });
    const missing = {};
    rawRows.forEach(r => {
      if (r._state && !covered[r._state]) missing[r._state] = 1;
    });
    const n = Object.keys(missing).length;
    gap.textContent = n
      ? n + (n === 1 ? ' state' : ' states') +
        ' with recorded incidents have no PESEA report'
      : 'Every state with recorded incidents has a PESEA report';
  }
}

function renderPc(vRows) {
  updateMethodCounts();
  if (!document.getElementById('tension-view-ew')) return;
  // The figures and the chart follow a picked state; the grid keeps every
  // row so the pick can be compared and changed without losing context.
  const model = pcModel(false);
  renderPcKpis(model);
  renderWatchStrip(model);
  renderEwTrend(model);
  renderHeat(pcModel(true), vRows || rawRows.filter(matchesFilters));
}

function renderPcKpis(model) {
  const put = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  const stateKeys = Object.keys(model.states);
  const reports = model.rows.length;

  const lgas = {};
  stateKeys.forEach(k => {
    const b = model.states[k];
    Object.keys(b.lgas).forEach(l => { lgas[k + '|' + l] = 1; });
  });

  put('ew-reports', reports ? reports.toLocaleString() : '—');
  put('ew-reports-sub', reports
    ? stateKeys.length + ' states · ' + Object.keys(lgas).length + ' LGAs'
    : 'No PESEA reports for this selection');

  const weeks = pcWeeks(model);
  const last = weeks[weeks.length - 1];
  put('ew-week', last ? PC_WEEK_FMT.format(last.start) : '—');
  put('ew-week-sub', last
    ? last.reports + (last.reports === 1 ? ' report that week' : ' reports that week')
    : 'Reports received');

  const dims = {};
  stateKeys.forEach(k => {
    const b = model.states[k];
    Object.keys(b.byDim).forEach(d => {
      const t = dims[d] || (dims[d] = { flag: 0, n: 0 });
      t.flag += b.byDim[d].flag;
      t.n += b.byDim[d].n;
    });
  });
  let topDim = null, topShare = -1;
  Object.keys(dims).forEach(d => {
    const p = dims[d].n ? dims[d].flag / dims[d].n : 0;
    if (p > topShare) { topShare = p; topDim = d; }
  });
  const dimDef = PC_DIMENSIONS.filter(d => d.key === topDim)[0];
  put('ew-dim-top', dimDef ? dimDef.short : '—');
  put('ew-dim-top-sub', dimDef ? Math.round(topShare * 100) + '% of its answers' : 'Dimension');
}

// The one indicator that fires most often in a state, said plainly.
function pcTopSignal(b) {
  let best = null, bestShare = -1;
  PC_INDICATORS.forEach(ind => {
    const t = b.byInd[ind.key];
    // A monitor can leave a question blank, so each indicator carries its
    // own answered count. Dividing by the state's report count would
    // understate a signal whenever other questions went unanswered.
    if (!t || !t.n) return;
    const s = t.flag / t.n;
    if (s > bestShare) { bestShare = s; best = { ind: ind, n: t.flag, answered: t.n }; }
  });
  if (!best || !best.n) return 'No signal raised yet';
  return best.ind.label + ' · ' + best.n + ' of ' + best.answered +
    (best.answered === 1 ? ' answer' : ' answers');
}

function renderWatchStrip(model) {
  const host = document.getElementById('ewStrip');
  if (!host) return;

  const all = Object.keys(model.states).map(k => model.states[k]);
  const ranked = all.filter(b => b.reports >= PC_WATCH_MIN)
    .sort((a, b) => pcStateScore(b) - pcStateScore(a) || b.reports - a.reports)
    .slice(0, 5);

  const thin = all.filter(b => b.reports < PC_WATCH_MIN).length;
  const hint = document.getElementById('ew-watch-hint');
  if (hint) {
    hint.textContent = 'Share of risk signals raised · ' + PC_WATCH_MIN + '+ reports' +
      (thin ? ' · ' + thin + ' state' + (thin === 1 ? '' : 's') + ' below that' : '');
  }

  if (!ranked.length) {
    host.innerHTML = '<p class="rows-empty">No state has ' + PC_WATCH_MIN + ' PESEA reports in this selection</p>';
    host.onclick = null;
    return;
  }

  host.innerHTML = ranked.map((b, i) => {
    const score = Math.round(pcStateScore(b) * 100);
    return '<button type="button" class="ew-tile' + (sel.state === b.state ? ' is-on' : '') + '"' +
        ' data-state="' + escAttr(b.state) + '"' +
        ' title="' + escAttr(displayState(b.state) + ' — ' + b.reports + ' PESEA reports, ' +
          score + '% of its answers raise a risk signal') + '">' +
        '<span class="ew-rank">' + String(i + 1).padStart(2, '0') + '</span>' +
        '<span class="ew-state">' + escHtml(displayState(b.state)) + '</span>' +
        '<span class="ew-line">' +
          '<span class="ew-score">' + score + '<small>%</small></span>' +
          '<span class="ew-why">' + escHtml(pcTopSignal(b)) + '</span>' +
        '</span>' +
      '</button>';
  }).join('');

  host.onclick = e => {
    const tile = e.target.closest('.ew-tile');
    if (!tile) return;
    sel.state = sel.state === tile.dataset.state ? null : tile.dataset.state;
    updateView();
  };
}

// Every dimension at once: flags over answers across all of them, so the
// single line is the share of all answers that raise any warning.
function ewWeekTotal(w) {
  const out = { flag: 0, n: 0 };
  Object.keys(w.byDim).forEach(k => { out.flag += w.byDim[k].flag; out.n += w.byDim[k].n; });
  return out;
}

// One compact graph per dimension, stacked vertically with the weeks across
// the bottom. A dimension opens to show one graph per signal inside it.
// Each week-to-week segment carries its own colour — a fall is green, a rise
// is red — and the lines are dashed, so the direction of travel reads plainly.
function ewValue(t) {
  return t && t.n ? Math.round((t.flag / t.n) * 100) : null;
}

function ewChartRows(model, weeks) {
  const rows = [{
    kind: 'all', key: 'all', name: 'All dimensions',
    values: weeks.map(w => ewValue(ewWeekTotal(w)))
  }];
  PC_DIMENSIONS.forEach(d => {
    if (!PC_INDICATORS.some(i => i.dim === d.key && i.col)) return;
    rows.push({
      kind: 'dim', key: d.key, name: d.name,
      values: weeks.map(w => ewValue(w.byDim[d.key]))
    });
    if (!ewOpen.has(d.key)) return;
    PC_INDICATORS.filter(i => i.dim === d.key && i.col).forEach(ind => {
      rows.push({
        kind: 'ind', key: ind.key, name: ind.label, title: ind.full || ind.label,
        values: weeks.map(w => ewValue(w.byInd[ind.key]))
      });
    });
  });
  return rows;
}

// A heat row is a dimension (or one of its signals) with a cell per week:
// the cell's colour and number are the share of that week's answers that
// raise the signal.
// The wash is the state x risk grid's own stepped danger tint (15/30/46/62%
// of --danger), so a shade means the same thing in both grids.
function ewHeatFill(v) {
  const p = Math.round(v);
  const step = p >= 76 ? 62 : p >= 51 ? 46 : p >= 26 ? 30 : p > 0 ? 15 : 0;
  if (!step) return 'background:var(--surface-2)';
  return 'background:color-mix(in srgb, var(--danger) ' + step + '%, transparent)';
}

// The latest week against the week before it: a move of three points or
// more names a direction, anything smaller reads as steady.
function ewTrajectory(values) {
  const seen = [];
  for (let i = values.length - 1; i >= 0 && seen.length < 2; i--) {
    if (values[i] !== null) seen.push(values[i]);
  }
  if (seen.length < 2) {
    return { cls: 'is-flat', text: '\u2014', title: 'Not enough weeks to compare' };
  }
  const d = seen[0] - seen[1];
  const pts = Math.abs(d) + ' pts';
  if (Math.abs(d) < 3) {
    return { cls: 'is-flat', text: 'Steady', title: 'Within 3 points of the week before' };
  }
  if (d > 0) {
    return { cls: 'is-up', text: 'Rising +' + Math.abs(d), title: 'Risk up ' + pts + ' on the week before' };
  }
  return { cls: 'is-down', text: 'Easing \u2212' + Math.abs(d), title: 'Risk down ' + pts + ' on the week before' };
}

function renderEwTrend(model) {
  const host = document.getElementById('ewRows');
  if (!host) return;
  // The chapter's views are built on the way in; a hidden host measures 0.
  const view = document.getElementById('tension-view-ew');
  if (view && view.classList.contains('hidden')) return;

  const weeks = pcWeeks(model);
  const hint = document.getElementById('ew-hint');
  const note = document.getElementById('ew-note');

  if (hint) hint.textContent = 'Share of each week\'s answers that raise a warning';

  if (!weeks.length) {
    host.innerHTML = '<p class="rows-empty">No PESEA reports fall inside this selection yet.</p>';
    if (note) note.textContent = '';
    return;
  }

  if (note) {
    note.textContent = 'One cell per week: the share of that week\'s answers that raise the signal, so a ' +
      'week does not darken with the number of monitors who reported. Pale is calm, deep red is a week ' +
      'that raises a lot of warnings. Trajectory sets the latest week against the week before it: ' +
      'Rising is risk up, Easing risk down, Steady within three points. Open a dimension for the ' +
      'signals inside it. Weeks are placed by ' +
      'the reporting window\'s end date. The monitor checklist follows the year, date-range and state ' +
      'slicers only; category, cycle and period filters do not apply to it.';
  }

  const rows = ewChartRows(model, weeks);
  const labels = weeks.map(w => PC_WEEK_FMT.format(w.start));
  const cols = 'minmax(150px, var(--ew-name)) repeat(' + labels.length +
    ', minmax(0, 1fr)) 40px 86px';
  const keep = host.scrollTop;

  const cellsOf = r => r.values.map((v, i) => {
    if (v === null) {
      return '<span class="ew-heat-cell is-empty" title="' + escAttr(labels[i]) +
        ' &middot; no reports">&ndash;</span>';
    }
    return '<span class="ew-heat-cell" style="' + ewHeatFill(v) + '" title="' + escAttr(labels[i]) +
      ' &middot; ' + v + '% of answers raise a warning">' + v + '%</span>';
  }).join('');

  const openRow = (kind, attr) => '<div class="ew-heat-row' + (kind === 'ind' ? ' is-ind' : '') +
    '"' + (attr || '') + ' style="grid-template-columns:' + cols + '">';

  const html = ['<div class="ew-heat-head" style="grid-template-columns:' + cols + '">' +
    '<span class="ew-heat-name"></span>' +
    labels.map(l => '<span>' + escHtml(l) + '</span>').join('') +
    '<span class="ew-heat-last">Latest</span>' +
    '<span class="ew-traj-head">Trajectory</span>' +
    '</div>'];

  rows.forEach(r => {
    const last = r.values[r.values.length - 1];
    const traj = ewTrajectory(r.values);
    const tail = '<span class="ew-heat-last">' + (last === null ? '&ndash;' : last + '%') + '</span>' +
      '<span class="ew-traj ' + traj.cls + '" title="' + escAttr(traj.title) + '">' +
        traj.text + '</span>';
    if (r.kind === 'dim') {
      const open = ewOpen.has(r.key);
      html.push(openRow('dim') +
        '<button type="button" class="ew-heat-name-cell" data-dim="' + escAttr(r.key) +
          '" aria-expanded="' + (open ? 'true' : 'false') + '" title="' + escAttr(r.name) + '">' +
          '<span class="ew-chev">' + (open ? '&#9662;' : '&#9654;') + '</span>' +
          '<span class="ew-heat-name">' + escHtml(r.name) + '</span>' +
        '</button>' + cellsOf(r) + tail + '</div>');
      return;
    }
    html.push(openRow('ind') +
      '<div class="ew-heat-name-cell" title="' + escAttr(r.title || r.name) + '">' +
        '<span class="ew-chev"></span>' +
        '<span class="ew-heat-name">' + escHtml(r.name) + '</span>' +
      '</div>' + cellsOf(r) + tail + '</div>');
  });

  host.innerHTML = html.join('');

  host.querySelectorAll('.ew-heat-name-cell[data-dim]').forEach(btn => {
    btn.onclick = () => {
      const key = btn.dataset.dim;
      if (ewOpen.has(key)) ewOpen.delete(key);
      else ewOpen.add(key);
      renderEwTrend(model);
    };
  });

  host.scrollTop = keep;
}

// States down the side, signals across: a cell is the share of that
// state's answers that raise the signal, with the violence count beside it
// so a signal can be read against what is actually happening there.
function renderHeat(model, vRows) {
  const head = document.getElementById('heatHead');
  const body = document.getElementById('heatBody');
  if (!head || !body) return;

  const inc = {};
  (vRows || []).forEach(r => { inc[r._state] = (inc[r._state] || 0) + 1; });

  // States with a usable sample first, then by share: a state with one
  // report and twelve flags would otherwise sit at 100% above Gombe.
  const list = Object.keys(model.states).map(k => model.states[k])
    .sort((a, b) => {
      const aThin = a.reports >= PC_WATCH_MIN ? 0 : 1;
      const bThin = b.reports >= PC_WATCH_MIN ? 0 : 1;
      return aThin - bThin || pcStateScore(b) - pcStateScore(a) || b.reports - a.reports ||
        displayState(a.state).localeCompare(displayState(b.state));
    });

  // Columns are the dimensions by default: nine columns stay readable where
  // thirty-nine signal columns would need a scroll for every reading. Pick
  // a dimension and its own signals open in place.
  const cols = heatDim === 'all'
    ? PC_DIMENSIONS.filter(d => PC_INDICATORS.some(i => i.dim === d.key && i.col))
        .map(d => ({ key: d.key, dim: d.key, label: d.short, full: d.name, agg: true }))
    : PC_INDICATORS.filter(i => i.dim === heatDim && i.col)
        .map(i => ({ key: i.key, dim: i.dim, label: i.label, full: i.full, agg: false }));
  const dimDefHeat = PC_DIMENSIONS.filter(d => d.key === heatDim)[0];

  if (!list.length) {
    head.innerHTML = '';
    body.innerHTML = '<tr><td class="rows-empty">No PESEA reports for this selection</td></tr>';
    const emptyNote = document.getElementById('heatNote');
    if (emptyNote) emptyNote.textContent = '';
    return;
  }

  const lead =
    '<th class="heat-state" scope="col">State / zone</th>' +
    '<th class="heat-inc" scope="col" title="PESEA monitor reports received from this state">PESEA</th>' +
    '<th class="heat-inc" scope="col" title="Recorded violence incidents in this state for the current filters">Incidents</th>';

  head.innerHTML = heatDim === 'all'
    ? '<tr>' + lead + cols.map(c =>
        '<th scope="col" title="' + escAttr(c.full) + '">' + escHtml(c.label) + '</th>').join('') + '</tr>'
    : '<tr>' +
        '<th class="heat-state" rowspan="2" scope="col">State / zone</th>' +
        '<th class="heat-inc" rowspan="2" scope="col" title="PESEA monitor reports received from this state">PESEA</th>' +
        '<th class="heat-inc" rowspan="2" scope="col" title="Recorded violence incidents in this state for the current filters">Incidents</th>' +
        '<th class="heat-dim" colspan="' + cols.length + '">' + escHtml(dimDefHeat ? dimDefHeat.short : '') + '</th>' +
      '</tr>' +
      '<tr>' + cols.map(c =>
        '<th scope="col" title="' + escAttr(c.full) + '">' + escHtml(c.label) + '</th>').join('') + '</tr>';

  // Stepped, not continuous: four bands can be read against each other,
  // where a smooth ramp collapses everything above 70.
  const cellHtml = (t, full) => {
    if (!t || !t.n) {
      return '<td class="heat-cell heat-zero" title="' +
        escAttr(full + ' — no answer recorded') + '">·</td>';
    }
    const p = Math.round((t.flag / t.n) * 100);
    const step = p >= 76 ? 62 : p >= 51 ? 46 : p >= 26 ? 30 : p > 0 ? 15 : 0;
    const style = step
      ? ' style="background:color-mix(in srgb, var(--danger) ' + step + '%, transparent)"'
      : '';
    return '<td class="heat-cell' + (p ? '' : ' heat-zero') + '"' + style +
      ' title="' + escAttr(p + '% — ' + t.flag + ' of ' + t.n + ' answers · ' + full) + '">' +
      p + '</td>';
  };

  // Folded to geopolitical zone: a zone row pools its states' answers and
  // opens to reveal them, so the grid reads as six zones — or as states
  // — without a second view.
  const groups = [];
  const groupOf = {};
  list.forEach(b => {
    const z = zoneOfState(b.state) || 'Unassigned';
    if (!groupOf[z]) {
      groupOf[z] = { zone: z, states: [], reports: 0, inc: 0, byDim: {}, byInd: {} };
      groups.push(groupOf[z]);
    }
    const g = groupOf[z];
    g.states.push(b);
    g.reports += b.reports;
    g.inc += inc[b.state] || 0;
  });
  groups.forEach(g => cols.forEach(col => {
    const bag = col.agg ? g.byDim : g.byInd;
    bag[col.key] = { flag: 0, n: 0 };
    g.states.forEach(b => {
      const t = col.agg ? b.byDim[col.key] : b.byInd[col.key];
      if (t && t.n) { bag[col.key].flag += t.flag; bag[col.key].n += t.n; }
    });
  }));
  const zoneRank = z => {
    const i = ZONE_ORDER.indexOf(z);
    return i < 0 ? ZONE_ORDER.length : i;
  };
  groups.sort((a, b) => zoneRank(a.zone) - zoneRank(b.zone) ||
    pcStateScore(b.states[0]) - pcStateScore(a.states[0]));

  body.innerHTML = groups.map(g => {
    const open = heatOpen.has(g.zone);
    const holdsSel = sel.state && g.states.some(b => b.state === sel.state);
    const zoneRow =
      '<tr class="heat-zone' + (holdsSel ? ' is-selected' : '') + '"' +
        ' data-zone="' + escAttr(g.zone) + '" tabindex="0"' +
        ' title="' + escAttr(g.zone + ' — ' + g.states.length + ' state' +
          (g.states.length === 1 ? '' : 's') + ', ' + g.reports + ' PESEA report' +
          (g.reports === 1 ? '' : 's') + '. Click to ' + (open ? 'fold' : 'open') +
          ' its states.') + '">' +
        '<th class="heat-state" scope="rowgroup">' +
          '<button type="button" class="zone-toggle" aria-expanded="' + open + '" tabindex="-1">' +
            (open ? '▾' : '▸') + '</button>' +
          escHtml(g.zone) + '<span class="zone-count">' + g.states.length + '</span>' +
        '</th>' +
        '<td class="heat-inc">' + g.reports + '</td>' +
        '<td class="heat-inc">' + g.inc.toLocaleString() + '</td>' +
        cols.map(col => cellHtml(col.agg ? g.byDim[col.key] : g.byInd[col.key], col.full)).join('') +
      '</tr>';

    if (!open) return zoneRow;

    return zoneRow + g.states.map(b => {
      const cells = cols.map(col =>
        cellHtml(col.agg ? b.byDim[col.key] : b.byInd[col.key], col.full)).join('');
      const thin = b.reports < PC_WATCH_MIN;
      return '<tr class="heat-state-row' + (sel.state === b.state ? ' is-selected' : '') + '">' +
        '<th class="heat-state" scope="row" data-state="' + escAttr(b.state) + '"' +
          ' tabindex="0" role="button" title="' + escAttr(displayState(b.state) + ' — ' + b.reports +
            ' PESEA report' + (b.reports === 1 ? '' : 's') + (thin ? ' (thin sample)' : '') +
            '. Click to filter the page to it.') + '">' +
          escHtml(displayState(b.state)) + '</th>' +
        '<td class="heat-inc">' + b.reports + '</td>' +
        '<td class="heat-inc">' + (inc[b.state] || 0).toLocaleString() + '</td>' +
        cells +
      '</tr>';
    }).join('');
  }).join('');

  const table = document.getElementById('heatTable');
  if (table) {
    const pick = state => { sel.state = sel.state === state ? null : state; updateView(); };
    const fold = zone => {
      if (heatOpen.has(zone)) heatOpen.delete(zone);
      else heatOpen.add(zone);
      renderHeat(model, vRows);
    };
    table.onclick = e => {
      const zoneRow = e.target.closest('tr.heat-zone');
      if (zoneRow) { fold(zoneRow.dataset.zone); return; }
      const th = e.target.closest('th.heat-state[data-state]');
      if (th) pick(th.dataset.state);
    };
    table.onkeydown = e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const zoneRow = e.target.closest('tr.heat-zone');
      if (zoneRow && e.target === zoneRow) {
        e.preventDefault();
        fold(zoneRow.dataset.zone);
        return;
      }
      const th = e.target.closest('th.heat-state[data-state]');
      if (!th) return;
      e.preventDefault();
      pick(th.dataset.state);
    };
  }

  const note = document.getElementById('heatNote');
  if (note) {
    const pcStates = {};
    pcRows.forEach(r => { pcStates[r._state] = 1; });
    const missing = Object.keys(rawRows.reduce((a, r) => { a[r._state] = 1; return a; }, {}))
      .filter(s => !pcStates[s]).sort();
    note.textContent = list.length + ' state' + (list.length === 1 ? '' : 's') +
      ' returned PESEA reports. ' +
      (missing.length
        ? missing.length + ' states with incidents have none — a collection gap, not zero risk.'
        : 'Every state with incidents has a PESEA report.');
    note.title = (missing.length ? 'No PESEA report yet from: ' + missing.join(', ') + '. ' : '') +
      'A cell is the share of that state\'s answers raising a signal; the PESEA column is how ' +
      'many reports it rests on, so a 100% built on one report is not read as a certainty. ' +
      'States are grouped by geopolitical zone, in zone order, and rank by share inside a zone. ' +
      'Click a zone to open its states; click a state to filter the page.';
  }
}

// ---------------------------------------------------------------
// PESEA monitor load - live, with a browser-local fallback copy
// ---------------------------------------------------------------
function readPcCache() {
  try {
    const saved = JSON.parse(localStorage.getItem(PC_CACHE) || 'null');
    return saved && saved.text ? saved : null;
  } catch (e) {
    return null;
  }
}

function writePcCache(text) {
  try {
    localStorage.setItem(PC_CACHE, JSON.stringify({ ts: Date.now(), text: text }));
  } catch (e) {
    // Private mode or a full quota: caching is a bonus, not a requirement.
  }
}

// This sheet carries a stray quote that Papa rejects outright, so a small
// tolerant reader is safer than a strict parser that throws the whole week
// away over one malformed cell. The state machine keeps quoted commas and
// quoted line breaks inside the cell they belong to.
function pcParseCsv(text) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], cur = '', quoted = false;

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { cur += '"'; i++; }
        else quoted = false;
      } else {
        cur += c;               // embedded newlines survive inside the cell
      }
      continue;
    }
    if (c === '"') { quoted = true; continue; }
    if (c === ',') { row.push(cur); cur = ''; continue; }
    if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some(v => String(v).trim().length)) rows.push(row);
      row = [];
      continue;
    }
    cur += c;
  }
  row.push(cur);
  if (row.some(v => String(v).trim().length)) rows.push(row);
  if (rows.length < 2) return [];

  const header = rows[0].map(v => String(v).trim());
  return rows.slice(1).map(cells => {
    const obj = {};
    header.forEach((h, i) => {
      obj[h] = cells[i] === undefined ? '' : String(cells[i]).trim();
    });
    return obj;
  });
}

function ingestPcCsv(text) {
  const rows = pcParseCsv(text).filter(r => r.State || r['Report Id']);
  if (!rows.length) {
    console.warn('The PESEA monitor sheet returned no rows.');
    return false;
  }
  try {
    ingestPc(rows);
    return true;
  } catch (err) {
    console.error('Failed to read PESEA monitor rows:', err);
    return false;
  }
}

function loadPcData(done) {
  const when = Date.now();
  fetchText(pcSheetCSV, true)
    .then(text => {
      // Unchanged bytes: keep the existing tables and scroll position.
      if (text === lastPcText && pcRows.length) {
        chapterStamp(when, false);
        return;
      }
      if (!ingestPcCsv(text)) throw new Error('unusable response');
      lastPcText = text;
      writePcCache(text);
      chapterStamp(when, false);
    })
    .catch(err => {
      console.warn('PESEA monitor sheet unavailable:', err.message);
      const cached = readPcCache();
      if (cached && ingestPcCsv(cached.text)) {
        lastPcText = cached.text;
        chapterStamp(cached.ts, true);
      } else {
        const el = document.getElementById('chapter-stamp');
        if (el) {
          el.textContent = '⚠ PESEA data unavailable';
          el.title = 'Reload once the PESEA monitor sheet is reachable again.';
        }
      }
    })
    .finally(() => { if (done) done(); });
}

(function bindPcControls() {
  const heat = document.getElementById('heat-dim');
  if (!heat) return;
  heat.innerHTML = '<option value="all">All dimensions</option>' +
    PC_DIMENSIONS.filter(d => PC_INDICATORS.some(i => i.dim === d.key))
      .map(d => '<option value="' + d.key + '">' + escHtml(d.name) + '</option>').join('');
  heat.value = heatDim;
  heat.onchange = () => { heatDim = heat.value; renderPc(); };
})();

// ---------------------------------------------------------------
// PESEA monitor stamp — the chapter's figures come from this sheet
// ---------------------------------------------------------------
function chapterStamp(when, stale) {
  const el = document.getElementById('chapter-stamp');
  if (!el) return;
  const stamp = new Date(when).toLocaleString('en-GB', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
  });
  el.textContent = (stale ? '⚠ cached copy · ' : '● live · ') + stamp;
  el.title = stale
    ? 'The PESEA monitor sheet could not be read; these are the last numbers saved in this browser.'
    : 'Time of the last successful read of the PESEA monitor sheet.';
}

// ---- network helpers ---------------------------------------------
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

// One banner element, several sheets: notes are kept per source so the
// violence log finishing cleanly cannot wipe the finance warning.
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

// The violence sheet is the one dataset every page depends on, so it keeps
// a browser-local copy and says so when it has to fall back to it.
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
