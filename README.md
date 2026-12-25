# KDI-2027-NEVER-Dashboard

A single-page dashboard for Nigeria's 2027 election cycle. It brings together
recorded violence incidents, the PESEA peace-committee monitor, and published
party-finance filings, and reads them through one set of cross-filters.

## What is in the repository

| File | Purpose |
| --- | --- |
| `dashboard.html` | The dashboard markup. Loads `styles.css` and the `js/` files. |
| `styles.css` | All dashboard styles (theme tokens, layout, map, pages). |
| `js/core.js` | Theme, sheet endpoints, LGA/district identity, derived columns, cross-filter plumbing, tab switching. |
| `js/map.js` | Leaflet national map, state label placement, hover cards, LGA drill-down. |
| `js/charts.js` | Ranked bar lists, state league, trend chart, selection state, KPI strip. |
| `js/data.js` | Aggregation over slicers and chart picks; violence-sheet loader. |
| `js/signals.js` | State signals table and actor–action dynamics. |
| `js/finance.js` | Party finance page. |
| `js/pesea.js` | PESEA peace-committee early-warning monitor. |
| `js/main.js` | Auto refresh and page boot. |
| `index.html` | Redirects the bare GitHub Pages URL to `dashboard.html`. |
| `nga_states.geojson` | State boundaries for the national map. |
| `lgas/*.geojson` | LGA boundaries, one file per state, used by the state drill-down. |
| `senatorial_districts.js` | LGA-to-senatorial-district lookup. |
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
endpoints. The endpoint URLs are constants near the top of their sections in
`dashboard.html` (`googleSheetCSV` for the violence records, `pcSheetCSV` for the
peace-committee monitor, and `FINANCE_SHEET_CSV` for party finance). Nothing is
baked into the repository, so a change to a published sheet appears on the next
page load.

- **Violence records** — incident-level rows with date, state, LGA, category,
  fatalities, perpetrators and forms of violence.
- **PESEA monitor** — weekly peace-committee checklist answers, mapped onto the
  nine ESRA dimensions plus a cross-cutting gender lens.
- **Party finance** — 2027 presidential campaign expenditure by party.

All figures are descriptive. Party allegations come from monitor reports and are
not findings; recorded zero counts do not establish an absence of violence.

## Campaign print-advert monitoring

- `campaign-print-adverts.csv` holds the monitor records of campaign print adverts.
- `scrape_newstand.py` collects the public edition data from newstand.tech for
  Daily Trust, ThisDay and Vanguard from August 2026 to today, and writes
  `newstand-review-queue.csv` with the date, cover image link and front-page
  headlines of each edition. Run `python scrape_newstand.py --until 2027-01-31`
  to continue to January 2027. Already-seen editions are cached in
  `newstand-cache.json`.
- Full inside pages on newstand.tech are paid and the reader is disallowed in
  `robots.txt`, so the script does not open them. A monitor must open the cover
  image and record each advert in the CSV. Punch, Saturday Punch, Weekend Trust
  and The Guardian have no public publication page on newstand.tech.

## Campaign print-adverts: e-paper scraper

- `scrape_epapers.py` downloads public e-paper PDFs for ThisDay and The Guardian
  from 2026-08-01 onward, extracts page text, OCRs image-only pages with the
  Windows OCR engine, and flags pages that look like party campaign adverts.
  Detected pages are appended to `campaign-print-adverts.csv` (marked
  `AUTO-DETECTED`, with cost, LGA and state left for a monitor to verify) and to
  `epaper-advert-candidates.csv` with the full page text for review. Pages that
  name a party or candidate but lack clear campaign wording are written only to
  the candidates file and marked `REVIEW (possible advert)`.
- The detector only accepts full-page image pages (empty text layer) shorter
  than 3,500 characters with campaign wording (vote, re-elect, support group,
  mega rally and similar), a party or candidate, little news wording and no
  award/tribute/birthday subject. News and opinion pages are skipped.
- Run `python scrape_epapers.py --from 2026-12-17 --until 2027-01-15` to continue
  to 15 January 2027. Already-processed issues are cached in `epaper-cache.json`.
- If `campaign-print-adverts.csv` is open in Excel, the append fails; close it
  and run `python scrape_epapers.py --from-cache` to add the cached rows.
- Requires `pypdf`, `pymupdf`, `numpy` and the `winrt-Windows-*` packages.
- Punch and Daily Trust use PressReader and Vanguard's digital paper is a paid
  download, so those three cannot be read without a subscription. ThisDay and
  Guardian PDF links are public.

## Notes

- The dashboard follows a light/dark theme from the user's system preference.
- Filters, chart picks and the state drill-down share one cross-filter state;
  removing a chip or pressing **Clear all** resets the view.
- The map tooltip prints a threat score: half incidents, half deaths, scaled
  to the current comparison. States are coloured on that same score (red is
  high, green is low), and the most-severe ten states and the geopolitical
  zone card are ranked on it.
