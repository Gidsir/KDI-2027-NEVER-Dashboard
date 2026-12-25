// finance.js - Party finance page.
// Split out of dashboard.html; classic scripts share one global scope,
// so load order in dashboard.html matters.

// ============================================================
// 8b. PARTY FINANCE — campaign spend against party-level trouble
// ============================================================
// The PFM workbook gives one row per 2027 presidential candidate, with the
// party in brackets. Spend is its total declared campaign expenditure
// (the sheet's Total Expenditure column, all spend lines summed). Trouble is
// the PESEA monitor's answer naming parties
// accused of hiring or mobilising thugs or militia — the violence sheet
// itself records "Party Members" but never names a party.
const FINANCE_SHEET_CSV = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTnI2R2y_0L42uHytBcnqtN1z0caqCDzwg8Ah35UeMpOrUqQcKM85HQbLqqIaLUCEg0ofW1DjLiXxHz/pub?gid=1420788236&single=true&output=csv";

let financeRows = [];        // { party, candidate, vis }
let lastFinanceText = null;  // unchanged bytes: skip the rebuild
let financeReadAt = 0;       // time of the last successful read, for the stamp

// The chapter's figures are only as fresh as this stamp says.
function financeStamp(when, stale) {
  const el = document.getElementById('fin-stamp');
  if (!el) return;
  if (!when) {
    el.textContent = '⚠ party-finance sheet unavailable';
    el.title = 'The published party-finance sheet could not be read, so spend figures are missing.';
    return;
  }
  const stamp = new Date(when).toLocaleString('en-GB', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
  });
  el.textContent = (stale ? '⚠ last read · ' : '● live · ') + stamp;
  el.title = stale
    ? 'The party-finance sheet could not be refreshed; these figures are from this time.'
    : 'Time of the last successful read of the party-finance sheet.';
}
let financeLoaded = false;
let financeFailed = false;   // fetch or parse failed; say so instead of "loading"
let financeView = 'trouble'; // 'trouble' | 'visibility'
let finLabelPlugin = false;

const naira = v => {
  const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.]/g, ''));
  return isNaN(n) ? 0 : n;
};
function nairaShort(n) {
  if (!n) return '\u20a60';
  if (n >= 1e9) return '\u20a6' + (n / 1e9).toFixed(1) + 'bn';
  if (n >= 1e6) return '\u20a6' + (n / 1e6).toFixed(1) + 'm';
  if (n >= 1e3) return '\u20a6' + Math.round(n / 1e3) + 'k';
  return '\u20a6' + Math.round(n);
}
const sharePct = (part, whole) => whole ? (part / whole * 100).toFixed(1) : '0.0';

function ingestFinance(rows) {
  const start = rows.findIndex(r => r && String(r[0] || '').trim().toLowerCase() === 'candidate');
  if (start < 0) {
    financeFailed = true;
    renderFinance();
    return;
  }
  const out = [];
  rows.slice(start + 1).forEach(r => {
    const name = String((r && r[0]) || '').trim();
    if (!name || /^total$/i.test(name)) return;
    const m = /\(([^)]+)\)\s*$/.exec(name);
    if (!m) return;
    out.push({
      candidate: name.replace(/\s*\([^)]*\)\s*$/, '').trim(),
      party: m[1].trim().toUpperCase(),
      vis: naira(r[9])
    });
  });
  financeRows = out;
  financeLoaded = true;
  financeFailed = false;
  renderFinance();
}

function loadFinance(done) {
  fetchText(FINANCE_SHEET_CSV, true)
    .then(text => {
      // The two-minute refresh usually returns the same bytes; rebuilding
      // would reset the ranking's scroll position for no new numbers.
      if (text === lastFinanceText && financeRows.length) {
        financeReadAt = Date.now();
        setBannerNote('finance', '');
        financeStamp(financeReadAt, false);
        return;
      }
      ingestFinance(Papa.parse(text, { skipEmptyLines: true }).data);
      if (financeFailed) {
        setBannerNote('finance', '⚠ Party finance sheet unreadable — spend figures cannot be shown',
          'The published party-finance sheet answered, but its rows could not be read.');
        financeStamp(financeReadAt, !!financeReadAt);
        return;
      }
      lastFinanceText = text;
      financeReadAt = Date.now();
      setBannerNote('finance', '');
      financeStamp(financeReadAt, false);
    })
    .catch(err => {
      financeFailed = true;
      console.warn('Party finance sheet unavailable:', err);
      if (financeReadAt) {
        setBannerNote('finance', '⚠ Could not refresh party finance — showing the last read',
          'The published party-finance sheet did not answer in time.');
        financeStamp(financeReadAt, true);
      } else {
        setBannerNote('finance', '⚠ Party finance unavailable — spend figures cannot be shown',
          'The published party-finance sheet could not be read.');
        financeStamp(0, true);
      }
      renderFinance();
    })
    .finally(() => { if (done) done(); });
}

// Everything the page needs in one pass: finance rows left-joined to the
// parties the PESEA reports name, so a party with no filing still appears.
function partyModel() {
  const reports = pcRows.filter(pcMatchesFilters);
  const accused = {}, incite = {}, vote = {};
  const bump = (bucket, list) => (list || []).forEach(p => { bucket[p] = (bucket[p] || 0) + 1; });
  reports.forEach(r => {
    bump(accused, r._accused);
    bump(incite, r._incite);
    bump(vote, r._votebuy);
  });

  const byParty = {};
  financeRows.forEach(f => {
    byParty[f.party] = {
      party: f.party, candidate: f.candidate, vis: f.vis,
      accused: accused[f.party] || 0, incite: incite[f.party] || 0,
      vote: vote[f.party] || 0, onSheet: true
    };
  });
  Object.keys(accused).concat(Object.keys(incite)).forEach(p => {
    if (byParty[p]) return;
    byParty[p] = {
      party: p, candidate: null, vis: 0,
      accused: accused[p] || 0, incite: incite[p] || 0,
      vote: vote[p] || 0, onSheet: false
    };
  });

  const list = Object.keys(byParty).map(k => byParty[k]);
  return {
    list,
    reports,
    totVis: list.reduce((a, p) => a + p.vis, 0),
    totAccused: list.reduce((a, p) => a + p.accused, 0)
  };
}

function pearson(xs, ys) {
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx, dy = ys[i] - my;
    num += dx * dy; dx2 += dx * dx; dy2 += dy * dy;
  }
  return dx2 && dy2 ? num / Math.sqrt(dx2 * dy2) : null;
}

// Tied values share their average rank, so many parties with one mention
// do not get an arbitrary order that a rank correlation would then read.
function midranks(vals) {
  const idx = vals.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const out = new Array(vals.length);
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const rank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) out[idx[k][1]] = rank;
    i = j + 1;
  }
  return out;
}

function setFinanceView(view) {
  financeView = view === 'visibility' ? 'visibility' : 'trouble';
  document.querySelectorAll('#chapter-money [data-finview]').forEach(b => {
    const on = b.dataset.finview === financeView;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  renderFinance();
}

function financeChart() {
  if (charts.finance) return charts.finance;
  const canvas = document.getElementById('finScatter');
  if (!canvas || !window.Chart) return null;

  if (!finLabelPlugin) {
    finLabelPlugin = true;
    // Six codes only, placed beside their points: labelling fourteen
    // points crowded the small spenders into one unreadable knot.
    Chart.register({
      id: 'finLabels',
      afterDatasetsDraw(chart) {
        if (chart.canvas.id !== 'finScatter') return;
        const meta = chart.getDatasetMeta(0);
        if (!meta || !meta.data) return;
        const ctx = chart.ctx;
        ctx.save();
        ctx.font = '700 10px system-ui, -apple-system, sans-serif';
        ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--text-2').trim();
        const placed = [];
        meta.data.forEach((pt, i) => {
          const raw = chart.data.datasets[0].data[i];
          if (!raw || !raw.label) return;
          // The top spender sits against the right edge, so its code is
          // placed on the inner side rather than clipped by the canvas.
          const w = ctx.measureText(raw.label).width;
          const x = pt.x + 6 + w > chart.chartArea.right ? pt.x - 6 - w : pt.x + 6;
          let y = pt.y - 5;
          // Parties on the same number of mentions run along one row; a
          // code that would sit on top of the previous one drops a line.
          if (placed.some(d => Math.abs(d.y - y) < 10 && x < d.right + 4 && x + w > d.left - 4)) y += 12;
          ctx.fillText(raw.label, x, y);
          placed.push({ y: y, left: x, right: x + w });
        });
        ctx.restore();
      }
    });
  }

  charts.finance = new Chart(canvas, {
    type: 'scatter',
    data: { datasets: [] },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      // The page is built while hidden, so an animated first draw can be
      // left at the canvas origin; place the points synchronously.
      animation: false,
      interaction: { mode: 'nearest', intersect: true },
      // The plot is given the whole canvas: with the axis title below the
      // ticks it stopped well short of the bottom edge.
      layout: { padding: { top: 6, right: 10, bottom: 0, left: 0 } },
      // The global data-labels plugin prints the raw {x, y} point over the
      // party codes on a scatter; this chart labels its own points.
      plugins: { legend: { display: false }, datalabels: { display: false } },
      scales: {
        x: {
          type: 'logarithmic',
          ticks: { color: THEME.text2, padding: 2 },
          grid: { color: THEME.grid }
        },
        y: { beginAtZero: true, ticks: { color: THEME.text2, padding: 2 } }
      }
    }
  });
  return charts.finance;
}

function renderFinance() {
  const model = partyModel();
  const set = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };

  const namedReports = model.reports.filter(r => (r._accused || []).length).length;
  const topTrouble = model.list.slice().sort((a, b) => b.accused - a.accused || b.vis - a.vis)[0];
  const financeSub = financeFailed ? 'Finance sheet unavailable'
    : financeLoaded ? '' : 'Loading the PFM sheet\u2026';

  set('finKpiSpend', financeLoaded ? nairaShort(model.totVis) : '\u2014');
  set('finKpiSpendSub', financeLoaded
    ? model.list.filter(p => p.vis > 0).length + ' parties filing expenditure'
    : financeSub);
  set('finKpiParties', financeLoaded ? String(model.list.filter(p => p.onSheet).length) : '\u2014');
  set('finKpiPartiesSub', financeLoaded ? '2027 presidential filing' : financeSub);
  set('finKpiReports', String(model.reports.length));
  set('finKpiReportsSub', namedReports + ' naming a party as accused');
  set('finKpiTop', topTrouble && topTrouble.accused ? topTrouble.party : '\u2014');
  set('finKpiTopSub', topTrouble && topTrouble.accused
    ? topTrouble.accused + ' mentions \u00b7 ' + sharePct(topTrouble.accused, model.totAccused) + '% of all'
    : 'no party named yet');

  // Correlation runs over the finance sheet's own parties only: a party
  // with no filing has no spend to correlate.
  const sheet = model.list.filter(p => p.onSheet);
  const r = pearson(sheet.map(p => p.vis), sheet.map(p => p.accused));
  const rho = pearson(midranks(sheet.map(p => p.vis)), midranks(sheet.map(p => p.accused)));
  const rEl = document.getElementById('fin-r');
  if (rEl) {
    rEl.textContent = financeFailed
      ? 'Finance sheet unavailable'
      : !financeLoaded
        ? 'Loading the PFM sheet\u2026'
        : r === null
          ? (model.totAccused ? 'r = \u2014' : 'No party named in this selection')
          : 'Pearson r = ' + r.toFixed(2) + ' \u00b7 \u03c1 = ' +
            (rho === null ? '\u2014' : rho.toFixed(2)) + ' \u00b7 n = ' + sheet.length;
    rEl.title = 'Correlation across the ' + sheet.length + ' parties on the finance sheet. ' +
      'It is descriptive only: a small, spend-skewed sample with no confidence interval, ' +
      'and it does not show that spending causes allegations.';
  }

  // Ranking list
  const host = document.getElementById('finRank');
  const isVis = financeView === 'visibility';
  const title = document.getElementById('fin-rank-title');
  if (title) title.textContent = isVis ? 'Largest spenders' : 'Most-named parties';
  if (host) {
    const sorted = model.list.slice().sort((a, b) => isVis
      ? (b.vis - a.vis || b.accused - a.accused)
      : (b.accused - a.accused || b.vis - a.vis));
    const pool = sorted.filter(p => (isVis ? p.vis > 0 : p.accused > 0)).slice(0, 5);
    const max = pool.length ? (isVis ? pool[0].vis : pool[0].accused) : 1;
    host.innerHTML = pool.length ? pool.map((p, i) => {
      const value = isVis ? p.vis : p.accused;
      const width = Math.max(2, value / max * 100);
      const title = p.party + (p.candidate ? ' \u2014 ' + p.candidate : '') +
        ': named in ' + p.accused + ' of ' + model.totAccused + ' allegations (' +
        sharePct(p.accused, model.totAccused) + '%), ' + nairaShort(p.vis) +
        ' spend of ' + nairaShort(model.totVis) + ' (' +
        sharePct(p.vis, model.totVis) + '%)';
      return '<div class="fin-row' + (isVis ? ' is-vis' : '') + '" title="' + escAttr(title) + '">' +
        '<span class="fin-pos">' + (i + 1) + '</span>' +
        '<span class="fin-name">' + escHtml(p.party) + '</span>' +
        '<span class="fin-bar"><i style="width:' + width.toFixed(1) + '%"></i></span>' +
        '<span class="fin-val">' + p.accused + '</span>' +
        '<span class="fin-side">' + nairaShort(p.vis) + '</span>' +
      '</div>';
    }).join('') : '<p class="rows-empty">' +
      (financeFailed ? 'Finance sheet unavailable'
        : financeLoaded ? 'No party finance records yet' : 'Loading the PFM sheet\u2026') +
      '</p>';
  }

  // Scatter
  const chart = financeChart();
  if (chart) {
    const points = model.list
      .filter(p => p.onSheet && p.vis > 0)
      .map(p => ({
        x: Math.max(p.vis / 1e6, 1),
        y: p.accused,
        party: p.party,
        naira: p.vis,
        label: ''
      }));

    // Two parties can land on the same pixel (NDC and ADP share three
    // mentions and almost the same spend). Label only points that stand
    // apart, so no code is printed over another.
    points.forEach(p => {
      if (p.y < 3 && p.naira < 6e9) return;
      const clash = points.some(q => q !== p && Math.abs(q.y - p.y) <= 1 &&
        Math.abs(Math.log10(q.x) - Math.log10(p.x)) < 0.06);
      if (!clash) p.label = p.party;
    });

    let line = [];
    if (points.length >= 2) {
      const lx = points.map(p => Math.log10(p.x));
      const ys = points.map(p => p.y);
      const n = lx.length;
      const mx = lx.reduce((a, b) => a + b, 0) / n;
      const my = ys.reduce((a, b) => a + b, 0) / n;
      let num = 0, den = 0;
      for (let i = 0; i < n; i++) { const dx = lx[i] - mx; num += dx * (ys[i] - my); den += dx * dx; }
      const slope = den ? num / den : 0;
      const icept = my - slope * mx;
      const x1 = Math.min.apply(null, lx), x2 = Math.max.apply(null, lx);
      line = [
        { x: Math.pow(10, x1), y: Math.max(0, icept + slope * x1) },
        { x: Math.pow(10, x2), y: Math.max(0, icept + slope * x2) }
      ];
    }

    chart.data.datasets = [
      {
        type: 'scatter', label: 'Parties', data: points,
        backgroundColor: THEME.danger, borderWidth: 0,
        pointRadius: 5, pointHoverRadius: 7
      },
      {
        type: 'line', label: 'Fitted trend', data: line,
        borderColor: THEME.text3, borderDash: [5, 4], borderWidth: 1.5,
        pointRadius: 0, fill: false
      }
    ];
    chart.options.scales.x = {
      type: 'logarithmic', min: 1,
      grid: { color: THEME.grid },
      ticks: {
        color: THEME.text2, maxRotation: 0, autoSkip: true, autoSkipPadding: 24, padding: 2,
        callback: v => {
          const n = Number(v);
          if (!isFinite(n) || n <= 0) return '';
          return n >= 1000 ? '\u20a6' + (n / 1000) + 'bn' : '\u20a6' + n + 'm';
        }
      }
    };
    chart.options.scales.y = {
      beginAtZero: true,
      suggestedMax: Math.max(5, Math.max.apply(null, points.map(p => p.y))) + 1,
      grid: { color: THEME.grid },
      ticks: { color: THEME.text2, precision: 0, padding: 2 },
      title: { display: true, text: 'PESEA reports naming the party', color: THEME.text3, font: { size: 10 } }
    };
    chart.options.plugins.tooltip = {
      backgroundColor: THEME.tooltipBg, titleColor: THEME.text,
      bodyColor: THEME.text, borderColor: THEME.grid, borderWidth: 1,
      callbacks: {
        title: items => (items.length && items[0].raw && items[0].raw.party) || '',
        label: c => {
          const d = c.raw;
          if (!d || !d.party) return '';
          return [d.party + ': ' + d.y + ' report' + (d.y === 1 ? '' : 's') +
                    ' naming the party as accused',
                  nairaShort(d.naira) + ' total spend'];
        }
      }
    };
    chart.update('none');
  }

}
