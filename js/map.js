// map.js - Leaflet national map, state labels, hover cards and the LGA drill-down.
// Split out of dashboard.html; classic scripts share one global scope,
// so load order in dashboard.html matters.

// ============================================================
// 2. Leaflet Map Initialization
// ============================================================
// Continuous zoom (zoomSnap 0): fitBounds is only as tight as the snap it
// rounds down to, so any snapping left the national frame floating with a
// margin instead of filling the canvas. It also keeps a zone's ~6.7 fit
// from rounding back to the national zoom.
const map = L.map('map', {
  zoomControl: true, zoomSnap: 0, zoomDelta: 0.5,
  attributionControl: false   // no tile provider to credit
}).setView([9.0820, 8.6753], 6);

// fitBounds() animates, and an animated transition that never completes
// leaves the view stuck at the old zoom. That is not hypothetical here:
// in a window where Leaflet's animations are suppressed, the initial
// Nigeria fit silently no-ops. So issue the animated fit for the normal
// case, then verify the view actually reached the zoom the bounds imply
// and snap it non-animated if it fell short. The token stops a stale
// timer from yanking the map after a newer fit has already run.
let fitToken = 0;
// The bounds the current view was fitted to, plus the centre and zoom that
// fit produced. A container resize reuses them, and comparing the live view
// against them says whether the user has panned or zoomed since.
let mapFitBounds = null;
let mapFitOpts = null;
// A fit is our framing, not the user's, so a pan or zoom they start is
// recorded and a later resize holds their view instead of snapping back.
// The record comes from the pointer/wheel itself, not from Leaflet's
// dragstart/zoomstart: our own fit animations fire those after moveMap()
// has unwound, which made every programmatic frame look like a user move.
let mapUserMoved = false;
map.getContainer().addEventListener('pointerdown', () => { mapUserMoved = true; }, { passive: true });
map.getContainer().addEventListener('wheel', () => { mapUserMoved = true; }, { passive: true });

function fitBoundsRobust(bounds, opts) {
  if (!bounds || (typeof bounds.isValid === 'function' && !bounds.isValid())) return;
  opts = opts || {};
  const token = ++fitToken;
  mapFitBounds = bounds;
  mapFitOpts = { maxZoom: opts.maxZoom };
  mapUserMoved = false;
  map.fitBounds(bounds, opts);

  // Mirror fitBounds' own target: the zoom these bounds imply, capped
  // by maxZoom, and the bounds centre it pans to.
  const target = Math.min(
    map.getBoundsZoom(bounds),
    opts.maxZoom != null ? opts.maxZoom : Infinity
  );
  const targetCenter = bounds.getCenter();

  setTimeout(() => {
    if (token !== fitToken) return; // a newer fit superseded this one

    // Compare in pixels, not degrees: a sub-pixel offset is rounding,
    // a real miss is the view still sitting at the previous framing.
    const size = map.getSize();
    const px = map.latLngToContainerPoint(targetCenter);
    const offCentre = Math.hypot(px.x - size.x / 2, px.y - size.y / 2);
    if (Math.abs(map.getZoom() - target) > 0.01 || offCentre > 2) {
      map.setView(targetCenter, target, { animate: false });
    }
    // The fit is now at its final frame; place labels again once the DOM
    // has caught up with it.
    scheduleMapLayout(200);
  }, 350);
}

// Label placement reads pixel geometry, which is briefly wrong while a
// map fit or zoom is still in flight: the view reports its final zoom and
// centre at once, but the drawn SVG and labels only catch up a moment
// later. A layout that runs in that window sees labels outside the box and
// drops them, and no later pass puts them back. Every layout trigger
// therefore also queues one settled pass.
let mapLayoutTimer = null;
function scheduleMapLayout(delay) {
  clearTimeout(mapLayoutTimer);
  mapLayoutTimer = setTimeout(() => {
    mapLayoutTimer = null;
    if (!map) return;
    if (drilledState) layoutLgaLabels(); else layoutStateLabels();
  }, delay == null ? 200 : delay);
}

// A box change keeps Leaflet's old zoom, so the country either floats in a
// wide empty frame or overflows a short one. Re-fit the bounds the view
// came from; if the user has moved since, hold their centre and zoom.
// Leaflet's own window-resize handler invalidates and re-centres before
// this runs, so live geometry cannot tell whether the view is still ours:
// only a real pointer/wheel gesture on the map does.
function frameMapIfNeeded() {
  if (!map) return;
  const center = map.getCenter();
  const zoom = map.getZoom();
  map.invalidateSize();
  if (!mapUserMoved && mapFitBounds) {
    fitBoundsRobust(mapFitBounds, mapFitOpts || {});
  } else {
    map.setView(center, zoom, { animate: false });
  }
  if (drilledState) layoutLgaLabels(); else layoutStateLabels();
  scheduleMapLayout(200);
}

let mapSettleTimer = null;
function handleMapResize() {
  frameMapIfNeeded();
  // A big viewport jump crosses a media query, so the box the observer
  // first reports is not always the settled one. Frame again on the final
  // size; a no-op when nothing moved.
  clearTimeout(mapSettleTimer);
  mapSettleTimer = setTimeout(frameMapIfNeeded, 260);
}

// The map deliberately carries no tile basemap: the gradient on #map is the
// backdrop, so there is nothing to fetch and nothing to fail offline.

// Continuous ramp. A polygon's colour is its own count measured against
// the largest count currently on the map — not a band it happens to fall
// into — so 96 and 104 come out a shade apart instead of identical.
const RAMP = [
  [0.00, [13, 148, 136]],  // teal
  [0.38, [217, 119, 6]],   // amber
  [0.70, [234, 88, 12]],   // orange
  [1.00, [225, 29, 72]]    // crimson
];
let lgaValueMax = 0;     // largest LGA count, while drilled

const stateLabelLayer = L.layerGroup().addTo(map);

// One reusable hover card for the states; its content is rebuilt on each
// mouseover so it always reflects the current filters.
const stateTip = L.tooltip({
  className: 'state-tip', direction: 'top', offset: [0, -10],
  opacity: 1, interactive: false
});

function rampColor(t) {
  t = Math.max(0, Math.min(1, t));
  for (let i = 1; i < RAMP.length; i++) {
    const a = RAMP[i - 1], b = RAMP[i];
    if (t <= b[0]) {
      const k = (t - a[0]) / (b[0] - a[0]);
      return '#' + a[1].map((v, j) => {
        const c = Math.round(v + (b[1][j] - v) * k);
        return c.toString(16).padStart(2, '0');
      }).join('');
    }
  }
  return '#E11D48';
}

function maxOf(obj) {
  let m = 0;
  Object.keys(obj || {}).forEach(k => { if (obj[k] > m) m = obj[k]; });
  return m;
}

function setLegendMax(v) {
  const el = document.getElementById('legend-max');
  if (el) el.textContent = (v || 0).toLocaleString();
}
function setLegendTitle(t) {
  const el = document.getElementById('legend-title');
  if (el) el.textContent = t;
}

// The state fill shows severity, not the raw count: the same 0–100 score
// the hover card prints (half incidents, half deaths, each against the
// busiest state in the current selection). A state with no records keeps
// the "No data" grey.
function stateScore(name) {
  const d = mapData();
  const inc = d.stateIncidents[name] || 0;
  const fat = d.stateFatalities[name] || 0;
  if (!inc && !fat) return 0;
  const scale = threatScale();
  return threatScore(inc, fat, scale.inc, scale.fat);
}
function getColor(score) {
  if (!score) return '#1E293B';
  return rampColor(score / 100);
}

// ============================================================
// 3. Small helpers
// ============================================================
// Splits multi-value cells: "Physical Assault, Kidnapping" -> two counts.
function splitList(value) {
  return String(value || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

function countInto(bucket, key) {
  if (!key) return;
  bucket[key] = (bucket[key] || 0) + 1;
}

// Returns [label, value] pairs sorted by value, folding the tail into "Other".
// limit <= 1 is used for "find the top entry", where folding would be wrong.
function topEntries(bucket, limit) {
  const all = Object.entries(bucket).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (limit <= 1) return all.slice(0, limit);
  if (all.length <= limit) return all;
  const head = all.slice(0, limit - 1);
  const tail = all.slice(limit - 1).reduce((sum, [, v]) => sum + v, 0);
  return head.concat([['Other', tail]]);
}

// Sheet dates are M/D/YYYY — never pass them straight to `new Date()`
// or the browser may read them as D/M and shift the range.
function parseSheetDate(value) {
  const p = String(value || '').trim().split('/');
  if (p.length !== 3) return null;
  const m = +p[0], d = +p[1], y = +p[2];
  if (!m || !d || !y) return null;
  return new Date(y, m - 1, d);
}

// Load Nigeria States GeoJSON.
// NOTE: the geoBoundaries GitHub URL serves a 131-byte Git LFS *pointer*
// (res.json() never resolves), so we load the local copy first and only
// fall back to the remote source if that fails.
const GEOJSON_SOURCES = [
  'nga_states.geojson',
  'https://media.githubusercontent.com/media/wmgeolab/geoBoundaries/9469f09/releaseData/gbOpen/NGA/ADM1/geoBoundaries-NGA-ADM1_simplified.geojson'
];

function loadGeoJson(sources) {
  const [url, ...rest] = sources;
  if (!url) {
    document.getElementById('map-error').classList.remove('hidden');
    return Promise.reject(new Error('No GeoJSON source available'));
  }
  return fetch(url)
    .then(res => {
      if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
      return res.text();
    })
    .then(txt => {
      // Guard against Git LFS pointer files being served instead of GeoJSON
      if (txt.startsWith('version https://git-lfs')) {
        throw new Error('Git LFS pointer returned for ' + url);
      }
      const parsed = JSON.parse(txt);
      if (!parsed || !Array.isArray(parsed.features)) {
        throw new Error('Not a FeatureCollection: ' + url);
      }
      return parsed;
    })
    .catch(err => {
      console.warn('GeoJSON source failed, trying next:', url, err.message);
      return loadGeoJson(rest);
    });
}

loadGeoJson(GEOJSON_SOURCES)
  .then(data => {
    geoLayer = L.geoJson(data, {
      className: 'state-shape',
      style: f => {
        const name = canonicalState(f.properties.shapeName);
        return {
          fillColor: getColor(stateScore(name)),
          weight: 1.5,
          color: '#FFFFFF',
          fillOpacity: 0.80
        };
      },
      onEachFeature: (f, layer) => {
        // Hover detail. State labels live in `stateLabelLayer` at each
        // polygon's visual center so they stay clear of borders and never
        // fight Leaflet's tooltip binding.
        layer.on('mouseover', e => {
          stateTip.setLatLng(e.latlng).setContent(buildStateTip(f.properties.shapeName)).addTo(map);
        });
        layer.on('mousemove', e => stateTip.setLatLng(e.latlng));
        layer.on('mouseout', () => {
          if (map.hasLayer(stateTip)) map.removeLayer(stateTip);
        });
        // Click a state: select it first so every card and chart follows,
        // then drill into its LGAs.
        layer.on('click', () => {
          const name = canonicalState(f.properties.shapeName);
          if (sel.state !== name) {
            sel.state = name;
            sel.zone = null;
            sel.district = null;
            updateView();
          }
          drillInto(name);
        });
      }
    }).addTo(map);

    // Slight padding around Nigeria's extent gives coastal labels (Rivers,
    // Bayelsa, Akwa Ibom, Lagos) and Sokoto breathing room from the map
    // edge so they aren't clipped or dropped on shorter laptop screens.
    fitBoundsRobust(nationalBounds());
    refreshMap();
  })
  .catch(() => { /* loadGeoJson already surfaced the error banner */ });

function nationalBounds() {
  if (!geoLayer) return null;
  const b = geoLayer.getBounds().pad(0.04);
  // Extra southern ocean margin so coastal callout labels (Lagos, Bayelsa,
  // Rivers, Akwa Ibom) sit cleanly inside the frame without clipping.
  return L.latLngBounds(
    [b.getSouth() - 0.36, b.getWest()],
    [b.getNorth(), b.getEast()]
  );
}

// The map follows every chart and card, not just the slicers: it reads the
// cross-filtered aggregate whenever there is one.
function mapData() {
  return (view && view.stateIncidents) ? view : live;
}

// Permanent label: state name and incident count, always visible.
function buildMapLabel(rawName) {
  const name = canonicalState(rawName);
  const incidents = mapData().stateIncidents[name] || 0;
  const cls = incidents > 0 ? 'cnt' : 'cnt zero';
  return '<b>' + escHtml(displayState(name)) + '</b>' +
         '<span class="' + cls + '">' + incidents.toLocaleString() + '</span>';
}

// Precomputed visual centers (poles of inaccessibility — widest interior
// point of each state polygon in nga_states.geojson). Anchoring labels here
// instead of Leaflet's raw centroid keeps names out of narrow waists and
// borders (notably Ogun, Kebbi, Bauchi, Cross River, Kogi and Ondo).
const STATE_LABEL_ANCHORS = {
  'Abia': [5.5000, 7.4900],
  'Abuja Federal Capital Territory': [8.8600, 7.1600],
  'Adamawa': [9.3858, 12.2998],
  'Akwa Ibom': [4.8800, 7.8200],
  'Anambra': [6.1000, 6.8900],
  'Bauchi': [10.3371, 9.8193],
  'Bayelsa': [4.7600, 6.0200],
  'Benue': [7.2626, 9.2285],
  'Borno': [11.9717, 13.2779],
  'Cross River': [5.8600, 8.3800],
  'Delta': [5.4900, 6.0100],
  'Ebonyi': [6.2800, 8.0500],
  'Edo': [6.7600, 6.1800],
  'Ekiti': [7.7252, 5.2311],
  'Enugu': [6.5600, 7.5400],
  'Gombe': [10.7249, 11.1089],
  'Imo': [5.5200, 7.0400],
  'Jigawa': [12.3320, 9.6006],
  'Kaduna': [10.5597, 7.7694],
  'Kano': [11.6813, 8.6220],
  'Katsina': [12.6444, 7.5309],
  'Kebbi': [11.4724, 4.0028],
  'Kogi': [7.5263, 7.2599],
  'Kwara': [8.6149, 4.8774],
  'Lagos': [6.5350, 3.5500],
  'Nasarawa': [8.4999, 8.0438],
  'Niger': [9.7931, 5.5891],
  'Ogun': [7.0600, 3.3000],
  'Ondo': [6.9196, 4.8965],
  'Osun': [7.5410, 4.4814],
  'Oyo': [8.2070, 3.5404],
  'Plateau': [8.9437, 9.6430],
  'Rivers': [4.9400, 6.8400],
  'Sokoto': [13.2141, 5.2296],
  'Taraba': [7.9622, 10.5459],
  'Yobe': [12.5497, 11.5215],
  'Zamfara': [12.2175, 6.4031]
};

// Coastal/border states that prefer sliding into open ocean/margin space
// (with a hairline leader back to the polygon) rather than crowding inland
// neighbours like Ogun, Delta, Imo or Abia.
const COASTAL_CALLOUT_OFFSETS = {
  'Lagos': [[0, 24], [-6, 26], [8, 26], [0, 32], [-18, 24]],
  'Bayelsa': [[-10, 24], [0, 26], [-22, 20], [-26, 12], [10, 26]],
  'Rivers': [[0, 26], [-10, 28], [10, 28], [0, 36]],
  'Akwa Ibom': [[10, 24], [0, 26], [22, 20], [16, 30]],
  'Cross River': [[26, 4], [28, -4], [24, 16]]
};

const STATE_OFFSETS = [[0, 0], [0, -10], [0, 10], [-14, 0], [14, 0],
                       [-14, -10], [14, -10], [-14, 10], [14, 10],
                       [0, -20], [0, 20], [-24, 0], [24, 0]];
// Every southern state keeps its label. They are placed first so the large
// northern states, which have room to spare, give way rather than the
// crowded coast.
function isSouthernState(name) {
  const zone = zoneOfState(name);
  return zone === 'South East' || zone === 'South South' || zone === 'South West';
}

// Label boxes are measured off a hidden copy of the label itself: canvas
// text metrics ran a few pixels short of the rendered width, and measuring
// in one batch avoids 37 forced reflows per layout pass.
let stateLabelProbe = null;
function measureStateLabels(names) {
  if (!stateLabelProbe) {
    stateLabelProbe = document.createElement('div');
    stateLabelProbe.style.cssText =
      'position:absolute;left:-9999px;top:0;visibility:hidden;';
    document.body.appendChild(stateLabelProbe);
  }
  stateLabelProbe.innerHTML = names
    .map(n => '<div class="state-label-marker"><span class="state-label">' + buildMapLabel(n) + '</span></div>')
    .join('');
  const kids = stateLabelProbe.children;
  return names.map((n, i) => ({
    w: kids[i].offsetWidth + 2,
    h: kids[i].offsetHeight
  }));
}

// Shorten a leader segment so it stops cleanly 2px outside the label pill
// instead of striking behind the text.
function clipToBoxEdge(ax, ay, lx, ly, w, h) {
  const dx = lx - ax, dy = ly - ay;
  if (!dx && !dy) return [lx, ly];
  const hw = w / 2 + 2, hh = h / 2 + 2;
  const tx = dx ? hw / Math.abs(dx) : Infinity;
  const ty = dy ? hh / Math.abs(dy) : Infinity;
  const t = Math.min(tx, ty, 1);
  return [lx - dx * t, ly - dy * t];
}

// Place national labels at each state's visual center (pole of
// inaccessibility) with collision avoidance and coastal callout leaders
// whenever a small state (like Lagos) sits better over adjacent water.
function layoutStateLabels() {
  stateLabelLayer.clearLayers();
  if (!geoLayer || !map.hasLayer(geoLayer)) return;
  const box = map.getContainer().getBoundingClientRect();
  if (!box.width || !box.height) return;

  const cands = [];
  geoLayer.eachLayer(layer => {
    const name = canonicalState(layer.feature.properties.shapeName);
    const count = mapData().stateIncidents[name] || 0;
    const anchorLL = STATE_LABEL_ANCHORS[name]
      ? L.latLng(STATE_LABEL_ANCHORS[name][0], STATE_LABEL_ANCHORS[name][1])
      : (typeof layer.getCenter === 'function' ? layer.getCenter() : layer.getBounds().getCenter());
    const pt = map.latLngToContainerPoint(anchorLL);
    cands.push({ layer: layer, name: name, count: count,
                 anchorLL: anchorLL, x: pt.x, y: pt.y, w: 0, h: 0 });
  });
  const sizes = measureStateLabels(cands.map(c => c.name));
  cands.forEach((c, i) => { c.w = sizes[i].w; c.h = sizes[i].h; });

  const area = c => {
    const p = c.layer._path && c.layer._path.getBoundingClientRect();
    return p ? p.width * p.height : 0;
  };
  const south = c => isSouthernState(c.name) ? 1 : 0;
  // Southern states claim space before the north, with busier states first
  // (breaking ties by smallest outline) so tight coastal states stay legible.
  cands.sort((a, b) => {
    if (south(a) !== south(b)) return south(b) - south(a);
    if (south(a)) return b.count - a.count || area(a) - area(b) || a.name.localeCompare(b.name);
    return b.count - a.count || area(b) - area(a) || a.name.localeCompare(b.name);
  });

  const placed = [];
  const compact = box.width < 520;
  const GAP = compact ? 1.5 : 3;
  const fits = (x, y, w, h, inside) => {
    const left = x - w / 2, right = x + w / 2;
    const top = y - h / 2, bottom = y + h / 2;
    if (left < 3 || right > box.width - 3 ||
        top < 3 || bottom > box.height - 3) return false;
    if (inside && !inside(x, y, w, h)) return false;
    return !placed.some(p => left < p.right + GAP && p.left < right + GAP &&
                             top < p.bottom + GAP && p.top < bottom + GAP);
  };

  cands.forEach(c => {
    const path = c.layer._path;
    const own = path && path.getBoundingClientRect();
    const svg = path && path.ownerSVGElement;
    const ctm = path && path.getScreenCTM ? path.getScreenCTM() : null;
    const inv = ctm && ctm.inverse ? ctm.inverse() : null;

    const hit = (x, y) => {
      if (!path || !inv || !svg || typeof path.isPointInFill !== 'function') return true;
      const pt = svg.createSVGPoint();
      pt.x = box.left + x;
      pt.y = box.top + y;
      return path.isPointInFill(pt.matrixTransform(inv));
    };
    const inside = (x, y, w, h) =>
      (hit(x, y) ? 1 : 0) + (hit(x - w / 4, y) ? 1 : 0) +
      (hit(x + w / 4, y) ? 1 : 0) + (hit(x, y - h / 4) ? 1 : 0) +
      (hit(x, y + h / 4) ? 1 : 0) >= 3;

    let chosen = null;
    let nudged = false;
    const coastal = COASTAL_CALLOUT_OFFSETS[c.name];
    // Thin coastal strips (especially Lagos at national zoom) are shorter
    // than a two-line label: prefer sliding straight into the ocean margin
    // with a leader line instead of spilling across Ogun's border.
    const tooThinForInterior = !!coastal && !!own && own.height < c.h + 4;

    if (tooThinForInterior) {
      for (const off of coastal) {
        if (fits(c.x + off[0], c.y + off[1], c.w, c.h, null)) {
          chosen = off;
          nudged = true;
          break;
        }
      }
    }

    // 1. Prefer sitting cleanly inside the state's own polygon.
    if (!chosen) {
      for (const off of STATE_OFFSETS) {
        if (fits(c.x + off[0], c.y + off[1], c.w, c.h, inside)) {
          chosen = off;
          break;
        }
      }
    }

    // 2. For coastal/border states, slide into open water/margin space
    //    with a leader line instead of crowding inland neighbours.
    if (!chosen && coastal) {
      for (const off of coastal) {
        if (fits(c.x + off[0], c.y + off[1], c.w, c.h, null)) {
          chosen = off;
          nudged = true;
          break;
        }
      }
    }

    // 3. General fallback: walk outward nearest-first within a bounded
    //    margin around the state's own bounding box.
    if (!chosen && own) {
      nudged = true;
      for (let tol = 8; tol <= 38 && !chosen; tol += 6) {
        for (let r = 0; r <= 48 && !chosen; r += 2) {
          const steps = r ? 24 : 1;
          for (let a = 0; a < steps && !chosen; a++) {
            const ang = a * 2 * Math.PI / steps;
            const dx = Math.round(Math.cos(ang) * r);
            const dy = Math.round(Math.sin(ang) * r);
            if (fits(c.x + dx, c.y + dy, c.w, c.h, (x, y) =>
                  x > own.left - box.left - tol && x < own.right - box.left + tol &&
                  y > own.top - box.top - tol && y < own.bottom - box.top + tol)) {
              chosen = [dx, dy];
            }
          }
        }
      }
    }

    if (!chosen) return;

    const lx = c.x + chosen[0];
    const ly = c.y + chosen[1];
    const outsidePoly = !hit(lx, ly);
    const dist = Math.hypot(chosen[0], chosen[1]);
    const showLeader = outsidePoly && dist > 10;
    const usePlate = nudged && outsidePoly;

    if (showLeader) {
      const [ex, ey] = clipToBoxEdge(c.x, c.y, lx, ly, c.w, c.h);
      const endLL = map.containerPointToLatLng([ex, ey]);
      L.polyline([c.anchorLL, endLL], {
        color: 'rgba(248, 250, 252, 0.65)',
        weight: 1.1,
        interactive: false
      }).addTo(stateLabelLayer);
      L.circleMarker(c.anchorLL, {
        radius: 2,
        fillColor: '#F8FAFC',
        fillOpacity: 0.9,
        stroke: false,
        interactive: false
      }).addTo(stateLabelLayer);
    }

    const labelLL = map.containerPointToLatLng([lx, ly]);
    const icon = L.divIcon({
      className: 'state-label-marker',
      html: '<span class="state-label' + (usePlate ? ' is-nudged' : '') + '">' +
            buildMapLabel(c.name) + '</span>',
      iconSize: [c.w, c.h],
      iconAnchor: [c.w / 2, c.h / 2]
    });
    L.marker(labelLL, { icon: icon, interactive: false, keyboard: false })
      .addTo(stateLabelLayer);

    placed.push({
      left: lx - c.w / 2, right: lx + c.w / 2,
      top: ly - c.h / 2, bottom: ly + c.h / 2
    });
  });
}

// Hover card. Four short lines: how much happened, how severe that is on
// one 0–100 score, then the dominant form, actor and target — the same
// "dominant" answers the bar cards give, but for this state alone.
const THREAT_BANDS = [
  { upTo: 20, label: 'Low', color: '#34D399' },
  { upTo: 45, label: 'Moderate', color: '#FBBF24' },
  { upTo: 70, label: 'High', color: '#FB8C4A' },
  { upTo: 100, label: 'Severe', color: '#FB5C77' }
];

// One score and one set of bands: the map hover card and the overview
// league both call these, so the two cannot drift apart.
function threatScore(inc, fat, maxInc, maxFat) {
  return Math.round(100 * (0.5 * (inc / Math.max(1, maxInc)) + 0.5 * (fat / Math.max(1, maxFat))));
}
function threatBand(score) {
  return THREAT_BANDS.find(b => score <= b.upTo) || THREAT_BANDS[THREAT_BANDS.length - 1];
}

// Both the league and the map tooltip scale against the states in the
// current slicer/filter selection, ignoring a picked state so opening a
// state does not shrink the list it was picked from. Cached until the
// view changes; renderLeague passes its own aggregate to avoid a second
// pass over the rows.
let threatScaleCache = null;
function threatScale(agg) {
  if (!threatScaleCache) {
    const a = agg || aggOf(['state']);
    threatScaleCache = {
      inc: Math.max(1, maxOf(a.stateIncidents)),
      fat: Math.max(1, maxOf(a.stateFatalities))
    };
  }
  return threatScaleCache;
}

function topKey(box) {
  if (!box) return null;
  let best = null, bestN = -1;
  Object.keys(box).forEach(k => {
    if (box[k] > bestN) { bestN = box[k]; best = k; }
  });
  return best;
}

function buildStateTip(rawName) {
  const name = canonicalState(rawName);
  const d = mapData();
  const inc = d.stateIncidents[name] || 0;
  const fat = d.stateFatalities[name] || 0;

  if (!inc && !fat) {
    return '<div class="tip-head"><b>' + escHtml(displayState(name)) + '</b></div>' +
           '<div class="tip-stats"><span>No records in this view</span></div>';
  }

  // Half the score from incidents and half from deaths, each against the
  // busiest state for that measure in the current comparison. The league
  // uses the same scale, so the tooltip and the card always agree.
  const scale = threatScale();
  const score = threatScore(inc, fat, scale.inc, scale.fat);
  const band = threatBand(score);

  const form = topKey(d.stateForms && d.stateForms[name]);
  const actors = topKey(d.statePerps && d.statePerps[name]);
  const targets = topKey(d.stateVictims && d.stateVictims[name]);

  return '<div class="tip-head"><b>' + escHtml(displayState(name)) + '</b>' +
           '<span class="tip-band" style="color:' + band.color + '">' + band.label + '</span>' +
         '</div>' +
         '<div class="tip-stats">' +
           '<span><b>' + inc.toLocaleString() + '</b> incidents</span>' +
           '<span><b>' + fat.toLocaleString() + '</b> deaths</span>' +
           '<span>Threat <b>' + score + '</b><small>/100</small></span>' +
         '</div>' +
         '<div class="tip-meter"><i style="width:' + score + '%;background:' + band.color + '"></i></div>' +
         (form ? '<div class="tip-line"><span>Form</span><em>' + escHtml(form) + '</em></div>' : '') +
         (actors ? '<div class="tip-line"><span>Actors</span><em>' + escHtml(actors) + '</em></div>' : '') +
         (targets ? '<div class="tip-line"><span>Targets</span><em>' + escHtml(targets) + '</em></div>' : '');
}

function refreshMap() {
  if (geoLayer) {
    // The state ramp runs over the 0–100 severity score, so the key reads
    // 100 at the red end and 0 at the green end, as the hover card does.
    setLegendTitle('Severity');
    setLegendMax(100);
    geoLayer.eachLayer(layer => {
      const name = canonicalState(layer.feature.properties.shapeName);
      layer.setStyle({
        fillColor: getColor(stateScore(name)),
        weight: 1.5,
        color: '#FFFFFF',
        fillOpacity: 0.80
      });
    });
    layoutStateLabels();
  }
  refreshLgaMap();
  // A chart pick can start a map fit right after this call; the settled
  // pass redraws any label that the transition briefly hid.
  scheduleMapLayout(220);
}
// ============================================================
// 3b. LGA drilldown — click a state, zoom in, show its LGAs
// ============================================================
// Each state ships as its own GeoJSON under lgas/ (build_lga.py), so a
// drilldown fetches ~45 KB instead of the 3.7 MB national file. The
// remote national file is the fallback; it has no state field, so
// membership is recomputed here from each LGA's mean-vertex centroid.
// That agrees with shapely's representative_point for 773 of 774
// polygons — Ngaski is the one concave case whose centroid falls across
// the border into Niger, so it is pinned to Kebbi explicitly.
const LGA_REMOTE = 'https://media.githubusercontent.com/media/wmgeolab/geoBoundaries/9469f09/releaseData/gbOpen/NGA/ADM2/geoBoundaries-NGA-ADM2_simplified.geojson';
const LGA_CENTROID_FIX = { 'Ngaski': 'Kebbi' };
let lgaRemotePromise = null; // national file, fetched at most once

// LGA counts run far below state counts (max 38, median 2), so the
// drilldown scales the same ramp to the largest LGA in view rather than
// reusing the state maximum.
function getLgaColor(d) {
  if (!d) return '#1E293B';
  return rampColor(d / (lgaValueMax || 1));
}

// An LGA with no records used to be filled #1E293B, which is close to the
// map's own background: the state then read as a scatter of white hair-
// lines rather than a set of districts. It now gets a dim slate plate at
// low opacity, so the tiling is visible and the data still stands out.
function lgaStyle(count) {
  const has = count > 0;
  return {
    fillColor: has ? getLgaColor(count) : '#465A75',
    fillOpacity: has ? 0.8 : 0.5,
    weight: has ? 0.9 : 0.6,
    color: has ? 'rgba(255,255,255,.55)' : 'rgba(203,213,225,.32)'
  };
}

// Hover detail for an LGA. The state map's card is a standalone tooltip
// rather than a second binding, because a layer holds only one Leaflet
// tooltip and the permanent label already owns it.
const lgaTip = L.tooltip({
  className: 'state-tip lga-tip', direction: 'top', offset: [0, -10],
  opacity: 1, interactive: false
});

function buildLgaTip(state, shapeName) {
  const d = mapData();
  const key = normKey(state) + '|' + normKey(shapeName);
  const inc = d.lgaIncidents[key] || 0;
  const fat = (d.lgaFatalities && d.lgaFatalities[key]) || 0;
  const stateInc = d.stateIncidents[state] || 0;

  if (!inc && !fat) {
    return '<div class="tip-head"><b>' + escHtml(shapeName) + '</b>' +
             '<span class="tip-band" style="color:var(--text-3)">LGA</span>' +
           '</div>' +
           '<div class="tip-stats"><span>No records in this view</span></div>';
  }

  // How much of the state's violence this district carries, which is the
  // comparison that means something once only one state is on the map.
  const share = stateInc ? Math.round(100 * inc / stateInc) : 0;
  const plural = (n, one, many) => (n === 1 ? one : many);

  return '<div class="tip-head"><b>' + escHtml(shapeName) + '</b>' +
           '<span class="tip-band" style="color:var(--accent)">LGA</span>' +
         '</div>' +
         '<div class="tip-stats">' +
           '<span><b>' + inc.toLocaleString() + '</b> ' + plural(inc, 'incident', 'incidents') + '</span>' +
           '<span><b>' + fat.toLocaleString() + '</b> ' + plural(fat, 'death', 'deaths') + '</span>' +
           '<span><b>' + share + '</b><small>% of state</small></span>' +
         '</div>' +
         '<div class="tip-meter"><i style="width:' + share + '%;background:var(--accent)"></i></div>';
}

// Boundary LGA name -> its count under the current slicers.
function lgaCount(state, shapeName) {
  return mapData().lgaIncidents[normKey(state) + '|' + normKey(shapeName)] || 0;
}

function buildLgaLabel(state, shapeName) {
  const incidents = lgaCount(state, shapeName);
  const cls = incidents > 0 ? 'cnt' : 'cnt zero';
  return '<b>' + escHtml(shapeName) + '</b>' +
         '<span class="' + cls + '">' + incidents.toLocaleString() + '</span>';
}

function clearLgaLabel(layer) {
  const old = layer.getTooltip();
  const oldEl = old && (old.getElement ? old.getElement() : old._container);
  if (old) layer.unbindTooltip();

  // Leaflet drops the tooltip reference on unbind but leaves the node in
  // the tooltip pane, so without this every rebind leaks an element —
  // which showed up as duplicate labels and phantom overlaps.
  if (oldEl && oldEl.parentNode) oldEl.parentNode.removeChild(oldEl);
}

// Only the placed label binds: hover is served by the shared card, so a
// district that keeps a label and one that does not answer a hover alike.
function bindLgaLabel(layer, state, shapeName, offset) {
  clearLgaLabel(layer);
  layer.bindTooltip(buildLgaLabel(state, shapeName), {
    permanent: true,
    direction: 'center',
    className: 'lga-label',
    opacity: 1,
    offset: offset || [0, 0]
  });
}

// Permanent labels are placed greedily rather than unconditionally.
// Kano packs 44 LGAs into a small area: labelling every one produced
// 131 overlapping pairs, and even labelling only the 22 that report
// incidents left 23. So candidates are sorted by incident count and
// accepted only while their estimated footprint stays clear of the
// labels already placed — the busiest LGAs win the space, and anything
// that does not fit keeps an on-hover label instead. Re-run on zoom,
// because the pixel geometry that drives the decision changes.
function layoutLgaLabels() {
  if (!lgaLayer || !drilledState) return;
  const state = drilledState;
  const mapRect = map.getContainer().getBoundingClientRect();

  const cands = [];
  lgaLayer.eachLayer(layer => {
    const name = layer.feature.properties.shapeName;
    const count = lgaCount(state, name);
    if (count <= 0) { clearLgaLabel(layer); return; }
    cands.push({ layer, name, count });
  });

  cands.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  // Two passes. First every candidate gets its plain centred label —
  // that preserves the placements the simple packer already earned.
  // Only then do the leftovers try pixel offsets, so an offset can
  // never crowd out a later centre label (it did once: Garun Malam's
  // displaced box pushed Kura off its own centre spot). An offset is
  // accepted only while the label still touches its own polygon,
  // otherwise it would read as naming the neighbour it landed on.
  const OFFSETS = [[0, 30], [0, -30], [-38, 0], [38, 0],
                   [-30, 26], [30, 26], [-30, -26], [30, -26]];

  // Boxes already committed, in placement order.
  const placed = [];

  const ownRectOf = c => {
    const p = c.layer._path;
    return p ? p.getBoundingClientRect() : null;
  };

  const fits = (b, ownRect) => {
    const inside = b.left >= mapRect.left + 2 && b.right <= mapRect.right - 2 &&
                   b.top >= mapRect.top + 2 && b.bottom <= mapRect.bottom - 2;
    if (!inside) return false;
    const clash = placed.some(p => b.left < p.right && p.left < b.right &&
                                  b.top < p.bottom && p.top < b.bottom);
    if (clash) return false;
    return !ownRect ||
      (b.left < ownRect.right && ownRect.left < b.right &&
       b.top < ownRect.bottom && ownRect.top < b.bottom);
  };

  const rectOf = layer => {
    const tip = layer.getTooltip();
    const el = tip && (tip.getElement ? tip.getElement() : null);
    return el ? el.getBoundingClientRect() : null;
  };

  // Pass 1: centred labels only.
  const leftover = [];
  cands.forEach(c => {
    bindLgaLabel(c.layer, state, c.name, [0, 0]);
    const b = rectOf(c.layer);
    if (b && fits(b, ownRectOf(c))) placed.push(b);
    else leftover.push(c);
  });

  // Pass 2: offsets for whatever pass 1 could not place.
  leftover.forEach(c => {
    const ownRect = ownRectOf(c);
    let accepted = false;
    for (const off of OFFSETS) {
      bindLgaLabel(c.layer, state, c.name, off);
      const b = rectOf(c.layer);
      if (b && fits(b, ownRect)) { placed.push(b); accepted = true; break; }
    }
    if (!accepted) clearLgaLabel(c.layer);
  });
}

// Mirrors slug() in build_lga.py so the filenames line up.
function stateSlug(name) {
  return name.toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function outerRingOf(geom) {
  if (geom.type === 'Polygon') return geom.coordinates[0];
  let best = geom.coordinates[0][0];
  geom.coordinates.forEach(poly => { if (poly[0].length > best.length) best = poly[0]; });
  return best;
}

function meanVertex(ring) {
  let x = 0, y = 0;
  ring.forEach(p => { x += p[0]; y += p[1]; });
  return [x / ring.length, y / ring.length];
}

// Ray casting — verified to match shapely for all 774 LGAs here.
function pointInRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if ((yi > pt[1]) !== (yj > pt[1]) &&
        pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function stateRings(state) {
  const rings = [];
  if (!geoLayer) return rings;
  geoLayer.eachLayer(l => {
    if (!l.feature || canonicalState(l.feature.properties.shapeName) !== state) return;
    const g = l.feature.geometry;
    (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).forEach(p => rings.push(p[0]));
  });
  return rings;
}

// Frame one geopolitical zone: the union of its states' polygons.
function fitToZone(zone) {
  if (!geoLayer || !zone) return;
  const bounds = L.latLngBounds([]);
  geoLayer.eachLayer(l => {
    if (!l.feature) return;
    if (zoneOfState(canonicalState(l.feature.properties.shapeName)) === zone) {
      bounds.extend(l.getBounds());
    }
  });
  if (bounds.isValid()) fitBoundsRobust(bounds.pad(0.04));
}

// Frame one senatorial district: the union of its LGAs. The LGA layer is
// already on screen when districts are listed (a state is selected), but
// the file may still be in flight, so fall back to measuring it directly.
function fitToDistrict(state, district) {
  if (!state || !district) return;

  const boundsOf = layer => {
    const b = L.latLngBounds([]);
    layer.eachLayer(l => {
      if (!l.feature) return;
      if (districtFor(state, l.feature.properties.shapeName) === district) {
        b.extend(l.getBounds());
      }
    });
    return b;
  };
  const apply = b => {
    if (b.isValid()) fitBoundsRobust(b.pad(0.08), { maxZoom: 11 });
  };

  if (lgaLayer) { apply(boundsOf(lgaLayer)); return; }

  loadLgaGeo(state)
    .then(fc => apply(boundsOf(L.geoJson(fc))))
    .catch(() => { /* keep the current view if the file is unavailable */ });
}

// Re-frame the full drilled state (e.g. after deselecting a senatorial district).
function refitDrilledState() {
  if (lgaLayer && drilledState) {
    fitBoundsRobust(lgaLayer.getBounds().pad(0.08), { maxZoom: 11 });
  }
}

function findStateFeature(state) {
  let found = null;
  if (!geoLayer) return null;
  geoLayer.eachLayer(l => {
    if (l.feature && canonicalState(l.feature.properties.shapeName) === state) found = l.feature;
  });
  return found;
}

function loadLgaRemote() {
  if (!lgaRemotePromise) {
    lgaRemotePromise = fetch(LGA_REMOTE)
      .then(res => { if (!res.ok) throw new Error('HTTP ' + res.status); return res.text(); })
      .then(txt => {
        if (txt.startsWith('version https://git-lfs')) throw new Error('Git LFS pointer');
        const parsed = JSON.parse(txt);
        if (!parsed || !Array.isArray(parsed.features)) throw new Error('Not a FeatureCollection');
        return parsed;
      })
      .catch(err => { lgaRemotePromise = null; throw err; });
  }
  return lgaRemotePromise;
}

function loadLgaGeo(state) {
  if (lgaCache[state]) return Promise.resolve(lgaCache[state]);

  const localUrl = 'lgas/' + stateSlug(state) + '.geojson';
  return fetch(localUrl)
    .then(res => {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    })
    .then(txt => {
      if (txt.startsWith('version https://git-lfs')) throw new Error('Git LFS pointer');
      const parsed = JSON.parse(txt);
      if (!parsed || !Array.isArray(parsed.features) || !parsed.features.length) {
        throw new Error('No features');
      }
      return parsed;
    })
    .catch(err => {
      console.warn('Per-state LGA file failed, trying national source:', localUrl, err.message);
      return loadLgaRemote().then(all => {
        const rings = stateRings(state);
        return {
          type: 'FeatureCollection',
          features: all.features.filter(f => {
            const fix = LGA_CENTROID_FIX[f.properties.shapeName];
            if (fix) return fix === state;
            const pt = meanVertex(outerRingOf(f.geometry));
            return rings.some(r => pointInRing(pt, r));
          })
        };
      });
    })
    .then(fc => {
      if (!fc.features.length) throw new Error('No LGAs resolved for ' + state);
      lgaCache[state] = fc;
      return fc;
    });
}

function drillInto(state) {
  if (!state || drilledState === state) return;

  loadLgaGeo(state)
    .then(fc => {
      // The selection may have been cleared while the file was in flight;
      // in that case the national view stays as it is.
      if (sel.state !== state) return;

      // Swap the national layer out so only the LGA fills show.
      if (geoLayer && map.hasLayer(geoLayer)) map.removeLayer(geoLayer);
      stateLabelLayer.clearLayers();
      if (lgaLayer) { map.removeLayer(lgaLayer); lgaLayer = null; }
      if (lgaOutline) { map.removeLayer(lgaOutline); lgaOutline = null; }
      if (map.hasLayer(lgaTip)) map.removeLayer(lgaTip);

      drilledState = state;
      // The LGA ramp spans this state's largest district count, so it is
      // measured before the first polygon is styled.
      lgaValueMax = maxOf(mapData().lgaIncidents);

      lgaLayer = L.geoJson(fc, {
        className: 'lga-shape',
        style: f => lgaStyle(lgaCount(state, f.properties.shapeName)),
        onEachFeature: (f, layer) => {
          // Every district answers a hover, labelled or not: the card is a
          // standalone tooltip that follows the pointer, and the shape
          // outlines itself so it is obvious which one is being read.
          const name = f.properties.shapeName;
          layer.on('mouseover', e => {
            lgaTip.setLatLng(e.latlng).setContent(buildLgaTip(state, name)).addTo(map);
            layer.setStyle({ weight: 2.2, color: '#38BDF8' });
          });
          layer.on('mousemove', e => lgaTip.setLatLng(e.latlng));
          layer.on('mouseout', () => {
            if (map.hasLayer(lgaTip)) map.removeLayer(lgaTip);
            layer.setStyle(lgaStyle(lgaCount(state, name)));
          });
        }
      }).addTo(map);
      setLegendTitle('Incidents');
      setLegendMax(lgaValueMax);

      // State border on top of the fills, so the outline still reads.
      const feature = findStateFeature(state);
      if (feature) {
        lgaOutline = L.geoJson(feature, {
          interactive: false,
          style: { fill: false, weight: 2, color: '#38BDF8', opacity: 0.9 }
        }).addTo(map);
      }

      // maxZoom so small states (FCT) don't fly to an unreadable scale.
      fitBoundsRobust(lgaLayer.getBounds().pad(0.08), { maxZoom: 11 });
      layoutLgaLabels();
      // fitBounds animates, so the placement above runs at the outgoing
      // zoom. zoomend/moveend redo it, and the timers cover the case
      // where the animation is suppressed and neither event fires.
      setTimeout(layoutLgaLabels, 350);
      scheduleMapLayout(220);

      document.getElementById('map-back').classList.add('on');
      document.getElementById('map-title').textContent =
        displayState(state) + ' — LGA Breakdown';
      updateKpis(); // refresh the summary strip for the drilldown scope
    })
    .catch(err => {
      console.warn('LGA drilldown unavailable for ' + state + ':', err.message);
    });
}

// Put the national layer back after leaving a state drilldown. This is a
// pure map reset: clearing the selection is the caller's business, so the
// same code serves Escape, the back button, filter chips and Clear all.
function restoreNationalMap() {
  drilledState = null;

  if (lgaLayer) { map.removeLayer(lgaLayer); lgaLayer = null; }
  if (lgaOutline) { map.removeLayer(lgaOutline); lgaOutline = null; }
  if (map.hasLayer(lgaTip)) map.removeLayer(lgaTip);

  if (geoLayer) {
    if (!map.hasLayer(geoLayer)) geoLayer.addTo(map);
    fitBoundsRobust(nationalBounds());
  }

  document.getElementById('map-back').classList.remove('on');
  document.getElementById('map-title').textContent = 'Incidents by state';
  lgaValueMax = 0;
  setLegendTitle('Severity');
  setLegendMax(100);
}

function zoomOut() {
  // Escape can arrive while the LGA file is still loading: the state is
  // cleared then too, even though no LGA layer exists yet.
  const hadState = !!sel.state;
  if (!drilledState && !hadState) return;
  sel.zone = null;
  sel.district = null;
  restoreNationalMap();

  // Backing out of the drilldown drops the state it was drilled into: the
  // national view has no state in focus, so the cards return with it.
  sel.state = null;
  if (hadState) updateView();
  else updateKpis();
}

// Repaint the open drilldown when a slicer or the sheet changes.
function refreshLgaMap() {
  if (!lgaLayer || !drilledState) return;
  const state = drilledState;
  lgaValueMax = maxOf(mapData().lgaIncidents);
  setLegendTitle('Incidents');
  setLegendMax(lgaValueMax);
  lgaLayer.eachLayer(layer => {
    const name = layer.feature.properties.shapeName;
    layer.setStyle(lgaStyle(lgaCount(state, name)));
  });
  layoutLgaLabels();
}

// Label placement is a function of pixel geometry, so redo it whenever
// the scale changes (and after pan, so nothing sits off-screen).
map.on('zoomend moveend', () => {
  if (drilledState) layoutLgaLabels(); else layoutStateLabels();
  scheduleMapLayout(200);
});

// Esc closes an open slicer popover first; only backs out of the map
// drilldown when no popover or modal is open.
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const modal = document.getElementById('heat-method');
  if (modal && !modal.hidden) return;
  const anyPanelOpen = ['date-panel', 'state-panel', 'period-panel'].some(id => {
    const el = document.getElementById(id);
    return el && !el.classList.contains('hidden');
  });
  if (anyPanelOpen) {
    closeDateSlicer();
    closeStateSlicer();
    closePeriodSlicer();
    return;
  }
  zoomOut();
});
