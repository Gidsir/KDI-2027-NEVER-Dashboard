# KDI-2027-NEVER-Dashboard

A single-page dashboard for Nigeria's 2027 election cycle. The current release
shows the Overview violence tracker (choropleth map, LGA drill-down, KPI
summary, trend/actor breakdown, geopolitical-zone cards, and top-10 state
leagues). The PESEA early-warning, signals, and party-finance Analysis modules
remain in the repository for future releases and are unloaded while the
Analysis tab is hidden.

## What is in the repository

| File | Purpose |
| --- | --- |
| `dashboard.html` | Dashboard markup. Loads `styles.css` and the active `js/` modules. |
| `styles.css` | All dashboard styles (theme tokens, layout, map, pages). |
| `js/core.js` | Theme, violence sheet endpoint, LGA/district identity, derived columns, cross-filter state, tab switching. |
| `js/map.js` | Leaflet national map, state label placement, hover cards, LGA drill-down. |
| `js/charts.js` | Ranked bar lists, geopolitical-zone cards, state leagues, trend chart, selection state, KPI strip. |
| `js/data.js` | Aggregation over slicers and chart picks, slicer controls, network helpers, and violence-sheet loader. |
| `js/main.js` | Auto refresh and page boot. |
| `js/signals.js`, `js/finance.js`, `js/pesea.js` | Analysis-tab modules (signals/dynamics, party finance, PESEA monitor); kept dormant while the Analysis tab is hidden. |
| `index.html` | Redirects the bare GitHub Pages URL to `dashboard.html`. |
| `nga_states.geojson` | State boundaries for the national map. |
| `lgas/*.geojson` | LGA boundaries, one file per state, used by the state drill-down. |
| `senatorial_districts.js` | LGA-to-senatorial-district lookup covering all 774 LGAs. |
| `lga_aliases.js` | Sheet-to-boundary LGA spelling map. The header comment records how each pair was matched. |
| `favicon.svg`, `kimpact-logo.jpg` | Branding assets. |

The `js/` files are classic scripts that share one global scope, so the
`<script>` order at the bottom of `dashboard.html` matters: `core.js` first,
`main.js` last.

There is no build step. Open the page from a local web server so the browser can
`fetch` the GeoJSON files (opening `dashboard.html` directly from disk will leave
the map empty).

## Run locally

```sh
# from this directory, any static server works
python -m http.server 8777
# then open http://127.0.0.1:8777/dashboard.html
```

## Data

The page loads its live data at runtime from published Google Sheets CSV
endpoints (`googleSheetCSV` in `js/core.js`; and for the dormant Analysis
chapters, `pcSheetCSV` in `js/pesea.js` and `FINANCE_SHEET_CSV` in
`js/finance.js`). Nothing is baked into the repository, so a change to a
published sheet appears on the next page load or two-minute refresh.

- **Violence records** — incident-level rows with date, state, LGA, category,
  fatalities, perpetrators, victims, and forms of violence.
- **PESEA monitor** — weekly peace-committee checklist answers mapped onto the
  nine ESRA dimensions plus a cross-cutting gender lens (Analysis module).
- **Party finance** — 2027 presidential campaign expenditure by party (Analysis
  module).

All figures are descriptive. Party allegations come from monitor reports and are
not findings; recorded zero counts do not establish an absence of violence.

## Notes

- The dashboard follows a light/dark theme from the user's system preference
  (with a manual toggle persisted in `localStorage`).
- Filters, chart picks, and the state drill-down share one cross-filter state;
  removing a chip or pressing **Clear all** resets the view.
- The map fills states by a 0–100 severity score (half incidents, half deaths,
  scaled to the current comparison) while printing incident counts on each
  state. Below the map, four cards show incidents by zone, fatalities by zone,
  top 10 states by incidents, and top 10 states by fatalities.
