// main.js - Auto refresh and page boot. Loaded last: everything above must exist.
// Split out of dashboard.html; classic scripts share one global scope,
// so load order in dashboard.html matters.

// ---- auto refresh -------------------------------------------------
// The sheets are the source of truth, so an open tab re-reads the violence
// log, the PESEA monitor and the party-finance filing every two minutes and whenever it comes back
// into view. Nothing here needs a redeploy; a background tab is left alone,
// and the guard stops a slow read from stacking another on top of it.
const REFRESH_MS = 120000;
const REFRESH_QUIET_MS = 15000;   // ignore focus/visibility churn just after a read
let refreshing = false;
let lastRefreshAt = 0;

function refreshLiveData() {
  if (refreshing || document.visibilityState === 'hidden') return;
  refreshing = true;
  lastRefreshAt = Date.now();
  const loaders = [loadViolenceData];
  if (hasAnalysisTab()) {
    if (typeof loadPcData === 'function') loaders.push(loadPcData);
    if (typeof loadFinance === 'function') loaders.push(loadFinance);
  }
  let pending = loaders.length;
  const done = () => { if (--pending <= 0) refreshing = false; };
  loaders.forEach(fn => fn(done));
}

function refreshIfStale() {
  if (Date.now() - lastRefreshAt < REFRESH_QUIET_MS) return;
  refreshLiveData();
}

// The appendix is built from PC_INDICATORS, so the method text cannot
// describe a question set the scoring no longer uses.
(function buildMethodSignals() {
  if (!hasAnalysisTab() || typeof PC_DIMENSIONS === 'undefined' || typeof PC_INDICATORS === 'undefined') return;
  const host = document.getElementById('method-signals');
  if (!host) return;
  const rows = [];
  PC_DIMENSIONS.forEach(dim => {
    const inds = PC_INDICATORS.filter(ind => ind.dim === dim.key);
    inds.forEach((ind, i) => {
      rows.push('<tr>' +
        (i === 0 ? '<td class="dim" rowspan="' + inds.length + '">' + escHtml(dim.short) + '</td>' : '') +
        '<td>' + escHtml(ind.full) + '</td>' +
        '<td>' + (ind.risk === 'Yes' ? 'Yes' : 'No') + '</td>' +
      '</tr>');
    });
  });
  host.innerHTML = rows.join('');
})();

(function bindHeatMethod() {
  if (!hasAnalysisTab()) return;
  const modal = document.getElementById('heat-method');
  const openBtn = document.getElementById('heat-method-open');
  if (!modal || !openBtn) return;
  const panel = modal.querySelector('.method-panel');
  let lastFocus = null;

  const open = () => {
    lastFocus = document.activeElement;
    modal.hidden = false;
    if (panel) panel.focus();
  };
  const close = () => {
    modal.hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  };

  openBtn.addEventListener('click', open);
  modal.addEventListener('click', e => {
    if (e.target.closest('[data-method-close]') || e.target === modal) close();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !modal.hidden) close();
  });
  // Keep tabbing inside the sheet while it is open.
  modal.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const focusable = modal.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])');
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
})();

if (hasAnalysisTab()) {
  if (typeof bindSignalSort === 'function') bindSignalSort();
  if (typeof renderSignalsTable === 'function') renderSignalsTable();
  if (typeof loadPcData === 'function') loadPcData();
  if (typeof loadFinance === 'function') loadFinance();
}
loadViolenceData(() => { lastRefreshAt = Date.now(); });
lastRefreshAt = Date.now();

window.setInterval(refreshLiveData, REFRESH_MS);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshIfStale();
});
window.addEventListener('focus', refreshIfStale);
