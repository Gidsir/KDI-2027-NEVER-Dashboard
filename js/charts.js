// charts.js - Ranked bar lists, state league, trend chart, selection state and KPIs.
// Split out of dashboard.html; classic scripts share one global scope,
// so load order in dashboard.html matters.

// ============================================================
// 4. Ranked lists + the trend chart
// ============================================================
// Everything except the trend is an HTML bar list: crisper than a canvas
// at this size, keyboard-focusable, and it re-colours with the theme for
// free because it is styled from the same tokens.
let trendMonthKeys = [];
let trendMonthTitles = [];   // full "Jan 2026" text for the tooltip
let actorTab = 'trend';

// Full year: the axis, the tooltip title and the peak hint all read
// "Jan 2026", not "Jan 26".
// en-US keeps every month to three letters ("Sep 2026", not "Sept 2026"),
// so the axis ticks line up at one width across the year.
const MONTH_FMT = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' });

// Hover affordance shared by every clickable visual.
function chartCursor(evt, els) {
  const t = evt && evt.native && evt.native.target;
  if (t) t.style.cursor = els && els.length ? 'pointer' : 'default';
}

// Size the label column to the longest label in the list, so the bars sit
// right beside the text instead of a fixed half-width away.
function fitBarLabels(el) {
  const first = el.querySelector('.bar-label');
  if (!first) return;
  const cs = getComputedStyle(first);
  const ctx = fitBarLabels._ctx ||
    (fitBarLabels._ctx = document.createElement('canvas').getContext('2d'));
  ctx.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
  let max = 0;
  el.querySelectorAll('.bar-label').forEach(n => {
    max = Math.max(max, ctx.measureText(n.textContent).width);
  });
  el.style.setProperty('--bar-label-w', Math.ceil(max) + 'px');
}

// One renderer for every ranked list. `pick` receives the row key; "Other"
// is a fold of the tail rather than a value, so it is inert.
function barRows(el, items, pick) {
  if (!el) return;

  if (!items.length) {
    el.innerHTML = '<p class="rows-empty">No records for this selection</p>';
    el.onclick = null;
    return;
  }

  const max = items.reduce((m, it) => Math.max(m, it.value), 0) || 1;

  // A list may carry a `share` (percent of its own total). Then the bar and
  // the figure both read as a share, and the raw count moves to the tooltip.
  const byShare = items.some(it => typeof it.share === 'number');
  const pct = v => v.toFixed(1) + '%';

  el.innerHTML = items.map(it => {
    const w = byShare
      ? (it.share > 0 ? Math.max(1.5, it.share) : 0)
      : (it.value > 0 ? Math.max(2, (it.value / max) * 100) : 0);
    const shown = byShare ? pct(it.share || 0) : it.value.toLocaleString();
    const title = byShare
      ? it.label + ' — ' + shown + ' (' + it.value.toLocaleString() + ' cases)'
      : it.label + ' — ' + it.value.toLocaleString();
    const cls = 'bar-row' + (it.selected ? ' is-selected' : '') +
                (pick.hasSelection && !it.selected ? ' is-dim' : '');
    return '<button type="button" class="' + cls + '" data-key="' + escAttr(it.key) + '"' +
      ' title="' + escAttr(title) + '">' +
      '<span class="bar-label">' + escHtml(it.label) + '</span>' +
      '<span class="bar-track"><span class="bar-fill" style="width:' + w.toFixed(1) + '%"></span></span>' +
      '<span class="bar-value">' + shown + '</span>' +
      '</button>';
  }).join('');
  fitBarLabels(el);

  el.onclick = e => {
    const row = e.target.closest('.bar-row');
    if (!row) return;
    const key = row.dataset.key;
    if (key && key !== 'Other') pick.onPick(key);
  };
}

// Incidents and fatalities by geopolitical zone — or by the selected
// state's senatorial districts. Both measures share the row, each bar
// scaled to the busiest row of its own series.
function renderZoneRows() {
  const incHost = document.getElementById('zoneIncRows');
  const fatHost = document.getElementById('zoneFatRows');
  if (!incHost || !fatHost) return;

  const byDistrict = !!sel.state && districtsOf(sel.state).length > 0;
  const agg = aggOf(byDistrict ? ['district'] : ['zone']);

  const rows = byDistrict
    ? districtRows().map(d => ({
        key: d, label: d,
        incidents: agg.districtIncidents[d] || 0,
        fatalities: agg.districtFatalities[d] || 0
      }))
    : ZONE_ORDER.map(z => ({
        key: z, label: z,
        incidents: zoneSum(agg.stateIncidents, z),
        fatalities: zoneSum(agg.stateFatalities, z)
      }));

  const name = byDistrict ? displayState(sel.state) : '';
  const incTitle = document.getElementById('zoneIncTitle');
  const fatTitle = document.getElementById('zoneFatTitle');
  if (incTitle && fatTitle) {
    incTitle.textContent = byDistrict
      ? 'Incidents by ' + name + ' senatorial district'
      : 'Incidents by geopolitical zone';
    fatTitle.textContent = byDistrict
      ? 'Fatalities by ' + name + ' senatorial district'
      : 'Fatalities by geopolitical zone';
  }

  const anyData = rows.some(r => r.incidents > 0 || r.fatalities > 0);
  if (!anyData) {
    [incHost, fatHost].forEach(h => {
      h.innerHTML = '<p class="rows-empty">No records for this selection</p>';
      h.onclick = null;
    });
    return;
  }

  const width = (v, max) => (v > 0 ? Math.max(3, (v / max) * 100).toFixed(1) : 0) + '%';

  const zoneRow = (r, value, max, unit) => {
    const on = (byDistrict ? sel.district : sel.zone) === r.key;
    const fatal = unit === 'fatalities';
    return '<button type="button" class="zone-row is-league is-zone' + (on ? ' is-selected' : '') + '"' +
      ' data-key="' + escAttr(r.key) + '"' +
      ' title="' + escAttr(r.label + ' · ' + value.toLocaleString() + ' ' + unit) + '">' +
      '<span class="zone-name">' + escHtml(r.label) + '</span>' +
      '<span class="zone-bars">' +
        '<span class="zone-bar' + (fatal ? ' is-fatal' : '') + '"><i style="width:' +
          width(value, max) + '"></i></span>' +
      '</span>' +
      '<span class="zone-nums"><b>' + value.toLocaleString() + '</b></span>' +
    '</button>';
  };

  // Each chart ranks by the measure it draws, highest first.
  const byInc = rows.slice().sort((a, b) =>
    b.incidents - a.incidents || b.fatalities - a.fatalities ||
    a.label.localeCompare(b.label));
  const byFat = rows.slice().sort((a, b) =>
    b.fatalities - a.fatalities || b.incidents - a.incidents ||
    a.label.localeCompare(b.label));
  const maxInc = Math.max(1, ...rows.map(r => r.incidents));
  const maxFat = Math.max(1, ...rows.map(r => r.fatalities));

  incHost.innerHTML = byInc.map(r => zoneRow(r, r.incidents, maxInc, 'incidents')).join('');
  fatHost.innerHTML = byFat.map(r => zoneRow(r, r.fatalities, maxFat, 'fatalities')).join('');
  fitZoneNames(incHost);
  fitZoneNames(fatHost);

  const click = e => {
    const el = e.target.closest('.zone-row');
    if (!el) return;

    const key = el.dataset.key;
    const wasSelected = (byDistrict ? sel.district : sel.zone) === key;
    setSel(byDistrict ? 'district' : 'zone', key);

    // Selecting frames the area on the map; clearing returns to the
    // enclosing frame (drilled state for a district, Nigeria for a zone).
    if (wasSelected) {
      if (byDistrict) refitDrilledState();
      else if (geoLayer) fitBoundsRobust(nationalBounds());
      return;
    }
    if (byDistrict) fitToDistrict(sel.state, key);
    else fitToZone(key);
  };
  incHost.onclick = click;
  fatHost.onclick = click;
}

// Size the zone-name column to the longest name in the list, so the bars
// sit right beside the text.
function fitZoneNames(el) {
  const first = el.querySelector('.zone-name');
  if (!first) return;
  const cs = getComputedStyle(first);
  const ctx = fitZoneNames._ctx ||
    (fitZoneNames._ctx = document.createElement('canvas').getContext('2d'));
  ctx.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
  let max = 0;
  el.querySelectorAll('.zone-name').forEach(n => {
    max = Math.max(max, ctx.measureText(n.textContent).width);
  });
  el.style.setProperty('--zone-name-w', Math.ceil(max) + 'px');
}

// Sums one state-keyed bucket over the states that belong to a zone.
function zoneSum(bucket, zone) {
  let total = 0;
  Object.keys(bucket).forEach(s => {
    if (zoneOfState(s) === zone) total += bucket[s] || 0;
  });
  return total;
}

// ============================================================
// 4c. State league — busiest ten, quietest ten, and the threat score
// ============================================================
// Two ranked bar lists and the score the map tooltip prints. All three
// read the same cross-filtered aggregate: the slicers and every chart
// selection apply except a picked state, so opening a state does not
// shrink the list it was picked from. A zone or district pick narrows the
// roster to that part of the map; other chart picks drop states with no
// records so the quiet list ranks real lows, not absence.

function renderLeague() {
  const mostHost = document.getElementById('leagueMost');
  const fewHost = document.getElementById('leagueFewest');
  if (!mostHost || !fewHost) return;

  const agg = aggOf(['state']);
  // `filters.states` is the slicer's list; an empty array means "No
  // states", not "all states". A null value still means the full roster.
  const base = Array.isArray(filters.states) ? filters.states : Object.keys(ZONE_OF);
  let scope = base;
  if (sel.zone) scope = scope.filter(s => zoneOfState(s) === sel.zone);
  if (sel.district && sel.state) scope = scope.filter(s => s === sel.state);

  // A narrowing chart pick should not pad the cards with states that have
  // nothing in the slice. A picked state stays in its own list even if the
  // other filters leave it empty, so the selected row is not hidden.
  const narrowing = !!(sel.zone || sel.district || sel.form || sel.perp ||
    sel.victim || sel.month);
  if (narrowing) {
    scope = scope.filter(s => s === sel.state ||
      (agg.stateIncidents[s] || 0) > 0 || (agg.stateFatalities[s] || 0) > 0);
  }

  const rows = scope.map(s => ({
    state: s,
    label: displayState(s),
    inc: agg.stateIncidents[s] || 0,
    fat: agg.stateFatalities[s] || 0
  }));

  // The two card titles name the scope the rows come from, so a picked
  // zone or state does not leave a national heading over a short list.
  const mostTitle = document.getElementById('leagueMostTitle');
  const fewTitle = document.getElementById('leagueFewestTitle');
  if (mostTitle && fewTitle) {
    if (sel.district && sel.state) {
      const name = displayState(sel.state);
      mostTitle.textContent = 'Highest incidents in ' + name;
      fewTitle.textContent = 'Highest fatalities in ' + name;
    } else if (sel.zone) {
      mostTitle.textContent = 'Highest incidents in ' + sel.zone;
      fewTitle.textContent = 'Highest fatalities in ' + sel.zone;
    } else {
      mostTitle.textContent = 'Top 10 states with highest number of incidents';
      fewTitle.textContent = 'Top 10 states with highest fatalities';
    }
  }

  if (!rows.length) {
    [mostHost, fewHost].forEach(h => {
      h.innerHTML = '<p class="rows-empty">No records for this selection</p>';
    });
    mostHost.onclick = null;
    fewHost.onclick = null;
    return;
  }

  // Each card draws one measure: incidents in the busiest card, fatalities
  // in the second. Each card scales its bar to the largest value it shows.
  const maxInc = Math.max(1, ...rows.map(r => r.inc));
  const maxFat = Math.max(1, ...rows.map(r => r.fat));
  const width = (v, max) => (v > 0 ? Math.max(3, (v / max) * 100).toFixed(1) : 0) + '%';

  const leagueRow = (r, value, max, unit) => {
    const on = sel.state === r.state;
    const fatal = unit === 'fatalities';
    return '<button type="button" class="zone-row is-league' + (on ? ' is-selected' : '') + '"' +
      ' data-key="' + escAttr(r.state) + '"' +
      ' title="' + escAttr(r.label + ' · ' + value + ' ' + unit) + '">' +
      '<span class="zone-name">' + escHtml(r.label) + '</span>' +
      '<span class="zone-bars">' +
        '<span class="zone-bar' + (fatal ? ' is-fatal' : '') + '"><i style="width:' +
          width(value, max) + '"></i></span>' +
      '</span>' +
      '<span class="zone-nums"><b>' + value.toLocaleString() + '</b></span>' +
    '</button>';
  };

  // The first list ranks by incidents, the second by fatalities — the
  // number each card's bars and labels show. The other measure then name
  // break a tie, so the order is stable.
  const busy = rows.slice()
    .sort((a, b) => b.inc - a.inc || b.fat - a.fat ||
      a.label.localeCompare(b.label))
    .slice(0, 10);
  const deadly = rows.slice()
    .sort((a, b) => b.fat - a.fat || b.inc - a.inc ||
      a.label.localeCompare(b.label))
    .slice(0, 10);

  // The printed number carries the precise size. A state with nothing
  // recorded keeps its row, an empty track and a zero.
  mostHost.innerHTML = busy.map(r =>
    leagueRow(r, r.inc, maxInc, 'incidents')).join('');
  fewHost.innerHTML = deadly.map(r =>
    leagueRow(r, r.fat, maxFat, 'fatalities')).join('');

  const pick = e => {
    const el = e.target.closest('[data-key]');
    if (el && el.dataset.key) setSel('state', el.dataset.key);
  };
  mostHost.onclick = pick;
  fewHost.onclick = pick;
}

// The actor card cycles Victims / Perpetrators / Forms. All three read the
// same cross-filtered aggregate and all three cross-filter on click.
function renderActorRows() {
  const key = actorTab === 'perp' ? 'perp' : actorTab === 'form' ? 'form' : 'victim';
  const agg = aggOf([key]);
  const bucket = key === 'victim' ? agg.victimCounts
               : key === 'perp'   ? agg.perpCounts
                                  : agg.formCounts;
  const top = topEntries(bucket, 8);

  // Every row reads as a percentage of that list's own total, so the eight
  // rows add to 100% and "Other" stays comparable across the three tabs.
  const total = Object.keys(bucket).reduce((sum, k) => sum + bucket[k], 0);

  barRows(document.getElementById('actorRows'),
    top.map(([k, v]) => ({
      key: k, label: k, value: v,
      share: total ? (v / total) * 100 : 0,
      selected: sel[key] === k
    })),
    { onPick: k => setSel(key, k), hasSelection: !!sel[key] });

  const label = document.getElementById('actor-label');
  if (label) {
    label.textContent = key === 'victim' ? 'Victim categories'
                      : key === 'perp'   ? 'Perpetrator categories'
                                         : 'Form of violence';
  }
}

function setActorTab(tab) {
  actorTab = tab === 'perp' ? 'perp' : tab === 'form' ? 'form' : tab === 'trend' ? 'trend' : 'victim';
  // Only the actor buttons: the Money page has its own .seg-btn group, and
  // toggling every one of them used to wipe its active highlight.
  document.querySelectorAll('[data-actors]').forEach(b => {
    const on = b.dataset.actors === actorTab;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  const card = document.querySelector('.actor-card');
  if (card) card.classList.toggle('is-trend', actorTab === 'trend');
  if (actorTab === 'trend') {
    if (charts.trend) requestAnimationFrame(() => charts.trend.resize());
    return;
  }
  renderActorRows();
}

// ============================================================
// 4b. Trend — the only canvas left
// ============================================================
charts.trend = new Chart(document.getElementById('trendChart'), {
  type: 'line',
  data: { labels: [], datasets: [] },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    // Extra top padding keeps the highest value label clear of the top
    // y-axis tick, which otherwise reads as a second number beside it.
    layout: { padding: { top: 16, right: 6, bottom: 0, left: 0 } },
    interaction: { mode: 'index', intersect: false },
    onClick: (evt, els, chart) => {
      // Ignore clicks on the legend row sitting above the plot area.
      const ca = chart.chartArea;
      if (ca && evt && typeof evt.y === 'number' && (evt.y < ca.top || evt.y > ca.bottom)) return;
      if (!els.length) return;
      const key = trendMonthKeys[els[0].index];
      if (key) setSel('month', key);   // click again to clear
    },
    onHover: chartCursor,
    plugins: {
      legend: { display: false },
      // The values are written onto the plot, so they take the line's own
      // colour and sit clear of it: the lower series labels below its line
      // and the upper one above. A zero is left blank rather than parked on
      // the axis, and clamping keeps the first and last inside the frame.
      datalabels: {
        display: true,
        color: ctx => ctx.dataset.borderColor || THEME.text,
        // A point sitting near the axis would print its value onto the
        // month ticks underneath it, so anything in the bottom tenth of
        // the plot is written above its line instead.
        align: ctx => {
          const axis = ctx.chart.scales.y;
          const v = Number(ctx.dataset.data[ctx.dataIndex]) || 0;
          if (axis && axis.max && v < axis.max * 0.12) return 'top';
          return ctx.datasetIndex === 0 ? 'bottom' : 'top';
        },
        offset: 6,
        clamp: false,
        font: { size: 10, weight: '700' },
        formatter: value => (value ? value : '')
      },
      tooltip: {
        backgroundColor: THEME.tooltipBg, titleColor: THEME.text, bodyColor: THEME.text,
        borderColor: THEME.grid, borderWidth: 1, padding: 10, cornerRadius: 8,
        displayColors: true, boxWidth: 8, boxHeight: 8, usePointStyle: true,
        // The axis ticks carry the month alone, so the tooltip restores
        // the year.
        callbacks: {
          title: items => {
            const i = items && items.length ? items[0].dataIndex : -1;
            return trendMonthTitles[i] || (items && items.length ? items[0].label : '');
          }
        }
      }
    },
    scales: {
      x: {
        // Thin vertical gridlines, one per month, and every month tick
        // shown: the labels are short month names so all of them fit.
        grid: { display: true, color: THEME.grid, lineWidth: 1, drawTicks: false },
        border: { display: false },
        ticks: { color: THEME.text2, maxRotation: 0, autoSkip: false, font: { size: 10, weight: '600' } }
      },
      y: {
        grid: { color: THEME.grid, lineWidth: 1, drawTicks: false }, border: { display: false },
        beginAtZero: true, precision: 0,
        ticks: { color: THEME.text2, maxTicksLimit: 4, font: { size: 10, weight: '600' } }
      }
    },
    elements: { line: { tension: 0.35, borderWidth: 2 }, point: { radius: 3, hoverRadius: 5 } }
  }
});

// A canvas keeps whatever pixel size it was last drawn at, so it has to be
// told about viewport changes.
let resizeTimer = null;
// The canvases are held at 100% of their box, so a taller or shorter box
// only reaches the plot through a resize. The update that follows makes
// the scales re-measure at once instead of keeping the old plot height.
const resizeCharts = () => Object.values(charts).forEach(c => {
  if (!c) return;
  c.resize();
  c.update('none');
});
// Chart.js keeps the backing store it last drew at, and c.resize() is a
// no-op when only devicePixelRatio moved (browser zoom leaves the CSS box
// the same), so every plot kept rendering at the old density and read
// soft. Re-scale explicitly, and rebuild any chart still holding the old
// pixel width.
let chartDpr = window.devicePixelRatio || 1;
function syncChartDensity(dpr) {
  Object.entries(charts).forEach(([key, ch]) => {
    if (!ch || !ch.canvas) return;
    ch.options.devicePixelRatio = dpr;
    ch.resize();
    ch.update('none');
    const cssWidth = ch.canvas.getBoundingClientRect().width;
    if (!cssWidth) return;
    if (Math.abs(ch.canvas.width - Math.round(cssWidth * dpr)) > 2) {
      const cfg = { type: ch.config.type, data: ch.config.data, options: ch.config.options };
      const canvas = ch.canvas;
      ch.destroy();
      charts[key] = new Chart(canvas, cfg);
    }
  });
}

let mapWindowTimer = null;
window.addEventListener('resize', () => {
  // Resize at once: the canvases are held at 100% of their box, so waiting
  // out the debounce stretched the old bitmap through the whole gesture.
  // The timer pass then settles the sizes after layout finishes.
  resizeCharts();
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(resizeCharts, 120);
  const dpr = window.devicePixelRatio || 1;
  if (dpr !== chartDpr) { chartDpr = dpr; syncChartDensity(dpr); }
  // Reframe the map from the window event as well: the box can settle
  // after the observer has already reported, and a hidden or throttled
  // ResizeObserver would otherwise leave the country at the old zoom.
  clearTimeout(mapWindowTimer);
  mapWindowTimer = setTimeout(handleMapResize, 160);
});

// The plot fills its card, and the grid height comes from the zone panel,
// so the box can change size without any window resize: watch it directly.
if (window.ResizeObserver) {
  const trendBox = document.querySelector('.actor-card .trend-box');
  if (trendBox) new ResizeObserver(() => resizeCharts()).observe(trendBox);

  // The map is sized by its card, not by a fixed height, so it also has to
  // be told when that box changes. Without this the panel keeps the size it
  // was first drawn at and the polygons sit off-centre in the frame.
  const mapBox = document.getElementById('map');
  if (mapBox) {
    let mapTimer = null;
    new ResizeObserver(() => {
      clearTimeout(mapTimer);
      mapTimer = setTimeout(handleMapResize, 120);
    }).observe(mapBox);
  }
}

function updateCharts() {
  renderZoneRows();
  renderLeague();
  renderActorRows();
  updateTrendChart();
  renderCrossfilterBar();
  if (isAnalysisActive()) {
    if (typeof renderSignalsTable === 'function') renderSignalsTable();
    if (typeof renderDynamics === 'function') renderDynamics();
    if (typeof renderCompare === 'function') renderCompare();
    if (typeof renderFinance === 'function') renderFinance();
    if (typeof renderPc === 'function') renderPc(rawRows.filter(matchesFilters));
  }
}

// Monthly plot. With no category picked it compares the two categories by
// incidents. With one category picked the comparison changes: that
// category's incidents and its fatalities, month by month, which is the
// question the filter is really asking. Every slicer applies — year and
// state list included — so the months add up to the KPI above them, and
// chart selections apply too, except the month selection itself.
function updateTrendChart() {
  const categories = ['Electoral Violence', 'Non-electoral Violence'];
  const colors = { 'Electoral Violence': THEME.danger, 'Non-electoral Violence': THEME.accent };
  const shortName = { 'Electoral Violence': 'Electoral', 'Non-electoral Violence': 'Non-electoral' };
  const buckets = {}; // monthKey -> { date, inc: {cat: n}, fat: {cat: n} }

  rawRows.forEach(r => {
    if (!r._date) return;
    if (!matchesFilters(r)) return;          // category, cycle, period, year, states
    if (!matchesSel(r, ['month'])) return;   // every chart pick but its own month

    const key = r._date.getFullYear() + '-' + String(r._date.getMonth() + 1).padStart(2, '0');
    if (!buckets[key]) {
      buckets[key] = { date: new Date(r._date.getFullYear(), r._date.getMonth(), 1), inc: {}, fat: {} };
    }
    const cat = r._category || 'Unspecified';
    buckets[key].inc[cat] = (buckets[key].inc[cat] || 0) + 1;
    buckets[key].fat[cat] = (buckets[key].fat[cat] || 0) + r._fatalities;
  });

  const keys = Object.keys(buckets).sort();
  trendMonthKeys = keys;
  trendMonthTitles = keys.map(k => MONTH_FMT.format(buckets[k].date));
  // Short month names keep every tick on the axis. A span across two years
  // adds a two-digit year so the months stay distinct.
  const years = new Set(keys.map(k => k.slice(0, 4)));
  const SHORT_MONTH = new Intl.DateTimeFormat('en-US', { month: 'short' });
  const labels = keys.map(k => {
    const d = buckets[k].date;
    return years.size > 1
      ? SHORT_MONTH.format(d) + ' ' + String(d.getFullYear()).slice(2)
      : SHORT_MONTH.format(d);
  });
  const series = (cat, field) => keys.map(k => (buckets[k][field][cat] || 0));
  // A dot on every month, larger on the picked month.
  const monthPoints = () => keys.map(k => (k === sel.month ? 5 : 3));

  // One category picked from the slicer: compare it against its own cost.
  const picked = categories.indexOf(filters.category) >= 0 ? filters.category : null;
  let datasets;

  if (picked) {
    datasets = [
      {
        label: 'Incidents', legend: 'Incidents', data: series(picked, 'inc'),
        borderColor: colors[picked], backgroundColor: colors[picked],
        borderWidth: 2, fill: false, pointRadius: monthPoints(), pointHoverRadius: 5
      },
      {
        // Dashed and amber, with no values written on the plot: the death
        // line runs at a different magnitude and the digits would collide
        // with the incident labels. The tooltip carries the numbers.
        label: 'Fatalities', legend: 'Fatalities', data: series(picked, 'fat'),
        borderColor: THEME.series[1], backgroundColor: THEME.series[1],
        borderWidth: 2, borderDash: [5, 4], fill: false,
        pointRadius: monthPoints(), pointHoverRadius: 5,
        datalabels: { display: false }
      }
    ];
  } else {
    // No category picked: only incidents, one line per category, and only
    // the categories the current slice actually contains.
    datasets = categories
      .filter(cat => keys.some(k => buckets[k].inc[cat]))
      .map(cat => ({
        label: shortName[cat], legend: shortName[cat], data: series(cat, 'inc'),
        borderColor: colors[cat], backgroundColor: colors[cat],
        borderWidth: 2, fill: false, pointRadius: monthPoints(), pointHoverRadius: 5
      }));
  }

  charts.trend.data.labels = labels;
  charts.trend.data.datasets = datasets;

  // The legend is hand-built, so it is rebuilt from the series just made.
  const legend = document.getElementById('trendLegend');
  if (legend) {
    legend.innerHTML = datasets.map(d =>
      '<span><i style="background:' + d.borderColor + '"></i>' + escHtml(d.legend) + '</span>').join('');
  }

  charts.trend.update();

  // The peak always describes incidents, whichever comparison is on screen.
  const peak = document.getElementById('trend-peak');
  if (peak) {
    let best = 0, bestKey = null;
    keys.forEach(k => {
      const total = picked
        ? (buckets[k].inc[picked] || 0)
        : categories.reduce((s, c) => s + (buckets[k].inc[c] || 0), 0);
      if (total > best) { best = total; bestKey = k; }
    });
    peak.textContent = bestKey
      ? 'Peak ' + MONTH_FMT.format(buckets[bestKey].date) + ' · ' + best.toLocaleString()
      : '';
  }
}

// ============================================================
function escHtml(s) {
  return String(s).replace(/[&<>\"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function escAttr(s) { return escHtml(s).replace(/'/g, '&#39;'); }

// ============================================================
// 4d. Cross-filter selection state
// ============================================================
function setSel(key, value) {
  const hadZone = !!sel.zone;
  sel[key] = sel[key] === value ? null : value;   // click the same bar twice to clear

  // A state decides which rows the zone panel uses, so zone/district picks
  // from the previous scope would point at rows that no longer exist.
  if (key === 'state') { sel.zone = null; sel.district = null; }
  updateView();

  // Picking a state from a league card clears any prior zone zoom, so
  // return the national map to Nigeria instead of leaving it stuck on the zone.
  if (key === 'state' && hadZone && !drilledState && geoLayer) {
    fitBoundsRobust(nationalBounds());
  }
}

const MONTH_LABEL = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' });
function monthLabelOf(key) {
  const p = String(key).split('-');
  return MONTH_LABEL.format(new Date(+p[0], +p[1] - 1, 1));
}

function activeSelItems() {
  const out = [];
  if (sel.state) out.push(['state', 'State · ' + displayState(sel.state)]);
  if (sel.zone) out.push(['zone', 'Zone · ' + sel.zone]);
  if (sel.district) out.push(['district', 'District · ' + sel.district]);
  if (sel.form) out.push(['form', 'Form · ' + sel.form]);
  if (sel.perp) out.push(['perp', 'Perpetrator · ' + sel.perp]);
  if (sel.victim) out.push(['victim', 'Victim · ' + sel.victim]);
  if (sel.month) out.push(['month', 'Month · ' + monthLabelOf(sel.month)]);
  return out;
}

function renderCrossfilterBar() {
  const bar = document.getElementById('crossfilter-bar');
  const box = document.getElementById('crossfilter-chips');
  if (!bar || !box) return;

  const items = activeSelItems();
  box.innerHTML = '';
  bar.classList.toggle('hidden', items.length === 0);

  items.forEach(([key, label]) => {
    const chip = document.createElement('button');
    chip.className = 'cf-chip';
    chip.title = 'Remove this chart filter';
    const text = document.createElement('span');
    text.textContent = label;
    const x = document.createElement('span');
    x.className = 'x';
    x.textContent = '\u00d7';
    chip.appendChild(text);
    chip.appendChild(x);
    chip.onclick = () => {
      const hadZone = key === 'zone';
      const hadDistrict = key === 'district';
      sel[key] = null;
      updateView();
      // Dropping the zone or district filter restores its enclosing frame.
      if (hadDistrict && drilledState) {
        refitDrilledState();
      } else if (hadZone && geoLayer && !drilledState) {
        fitBoundsRobust(nationalBounds());
      }
    };
    box.appendChild(chip);
  });

  if (items.length) {
    const clear = document.createElement('button');
    clear.className = 'cf-chip cf-clear';
    clear.textContent = 'Clear all';
    clear.onclick = () => {
      const hadZone = !!sel.zone;
      Object.keys(sel).forEach(k => { sel[k] = null; });
      updateView();
      if (hadZone && geoLayer && !drilledState) {
        fitBoundsRobust(nationalBounds());
      }
    };
    box.appendChild(clear);
  }
}

// Short scope string ("Kano · Arm robbery") for the card sub-labels.
function selScopeLabel() {
  return activeSelItems().map(([, l]) => l.split(' · ')[1]).join(' · ');
}

// ============================================================
// 5. KPI strip derived from the same aggregates
// ============================================================
function updateKpis() {
  // --- Report Summary cards: read the cross-filtered view ---
  const v = view || live;
  const scope = selScopeLabel();

  document.getElementById('kpi-incidents').textContent = v.totalIncidents.toLocaleString();
  document.getElementById('kpi-fatalities').textContent = v.totalFatalities.toLocaleString();

  // Short sub-lines: the cards share one row, and the active scope is
  // already shown in the header and the chip bar.
  const sub = (id, base) => {
    const el = document.getElementById(id);
    if (el) el.textContent = base;
  };
  sub('kpi-incidents-sub', 'Recorded incidents');
  sub('kpi-fatalities-sub', 'Deaths recorded');

  // Epicenter: busiest state normally — busiest senatorial district once a
  // state is selected, because the state itself would trivially be the
  // answer. The LGA name still comes along as the sub-line.
  const epi = document.getElementById('kpi-epicenter');
  const epiSub = document.getElementById('kpi-epicenter-sub');
  if (sel.state) {
    const topDist = (topEntries(v.districtIncidents || {}, 1)[0] || [])[0] || null;
    const topLga = (topEntries(v.lgaIncidents || {}, 1)[0] || [])[0] || null;
    const lgaName = topLga ? (v.lgaDisplay[topLga] || String(topLga).split('|').pop()) : null;
    if (epi) epi.textContent = topDist || '—';
    if (epiSub) {
      // The state is already named in the card above, so the scope line
      // would only repeat it.
      epiSub.textContent = lgaName ? 'Busiest LGA: ' + lgaName : 'No LGA records';
    }
  } else {
    if (epi) {
      epi.textContent = !v.epicenter
        ? '—'
        : v.epicenter === 'Abuja Federal Capital Territory'
          ? 'FCT'
          : displayState(v.epicenter) + ' State';
    }
    if (epiSub) epiSub.textContent = 'Highest kinetic density' + (scope ? ' · ' + scope : '');
  }

  // Areas affected: states nationally (or within the active zone/slicer),
  // senatorial districts inside a selected state.
  const areasLabel = document.getElementById('kpi-areas-label');
  const areas = document.getElementById('kpi-areas');
  const areasSub = document.getElementById('kpi-areas-sub');
  if (sel.state) {
    const all = districtRows();
    const hit = all.filter(d => (v.districtIncidents || {})[d]).length;
    if (areasLabel) areasLabel.textContent = 'Districts affected';
    if (areas) areas.textContent = hit + ' / ' + all.length;
    if (areasSub) areasSub.textContent = 'With incidents';
  } else {
    const hit = Object.keys(v.stateIncidents || {}).length;
    let totalStates = Object.keys(ZONE_OF).length;
    if (Array.isArray(filters.states)) {
      totalStates = sel.zone
        ? filters.states.filter(s => zoneOfState(s) === sel.zone).length
        : filters.states.length;
    } else if (sel.zone) {
      totalStates = Object.keys(ZONE_OF).filter(s => ZONE_OF[s] === sel.zone).length;
    }
    if (areasLabel) areasLabel.textContent = 'States affected';
    if (areas) areas.textContent = hit + ' / ' + totalStates;
    if (areasSub) areasSub.textContent = 'With incidents';
  }

  const scopeEl = document.getElementById('kpi-scope');
  if (scopeEl) scopeEl.textContent = scope ? 'Filtered to ' + scope : '';

  const count = document.getElementById('slicer-count');
  if (count) {
    // A chart pick narrows every card, so the running count follows the
    // view rather than the slicer-only total it used to repeat.
    const picked = Object.keys(sel).some(k => sel[k]);
    const shown = picked && view ? view.totalIncidents : live.totalIncidents;
    count.textContent = 'Showing ' + shown.toLocaleString() +
      ' of ' + rawRows.length.toLocaleString() + ' records';
  }
}
