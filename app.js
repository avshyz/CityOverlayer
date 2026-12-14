(() => {
'use strict';

// Three stacked Leaflet maps share one viewport:
//   mapA  base city tiles + fill; the only one that receives input
//   mapB  overlay city (tiles, shapes, labels, commutes) in its own coordinates
//   mapT  base city lines, labels and commutes, so they stay above the overlay's tiles
// mapB is kept at the same ground resolution as mapA, which is what makes the overlay true to scale.

const pc = window.polygonClipping;
const CRS = L.CRS.EPSG3857;
const EARTH = 40075016.686;
const COLORS = { base: '#2563eb', over: '#ea580c' };
const ROUTE = { base: '#1e3a8a', over: '#9a3412' };
const ROLE_NAME = { base: 'Base', over: 'Overlay' };
const ROLE_TIP = { base: 'Base: the city underneath', over: 'Overlay: drag it on the map' };
// How far out an extent reaches: a core dot with the rings it takes in drawn solid, the rest faint.
function extentIcon(level, count) {
  const radii = Array.from({ length: count - 1 }, (_, i) => 4 + (i + 1) * 6.5 / (count - 1));
  return `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none"/>${radii.map((r, i) => `<circle cx="12" cy="12" r="${r.toFixed(2)}"${i < level ? '' : ' opacity=".28"'}/>`).join('')}</svg>`;
}
const STORE = 'city-overlay.v1';
const TILES = {
  osm: { label: 'OpenStreetMap', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19, credit: '© OpenStreetMap contributors' },
  street: { label: 'Esri Street', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', max: 19, credit: 'Tiles © Esri' },
  gray: { label: 'Light grey', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', max: 16, credit: 'Tiles © Esri' },
};
const MODE_LABEL = { car: 'Car', bike: 'Bike', foot: 'Walk', line: 'Line' };
// The commute's travel modes, as icons in the dialog's title row; the label is the tooltip.
const MODE_ICON = {
  car: '<svg viewBox="0 0 24 24"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>',
  bike: '<svg viewBox="0 0 24 24"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>',
  foot: '<svg viewBox="0 0 24 24"><path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z"/><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z"/><path d="M16 17h4M4 13h4"/></svg>',
  // two ends joined by a dotted straight line, as the map draws it
  line: '<svg viewBox="0 0 24 24"><circle cx="5" cy="19" r="2"/><circle cx="19" cy="5" r="2"/><path d="M8.5 15.5h.01M12 12h.01M15.5 8.5h.01"/></svg>',
};
const MODE_BY = { car: 'by car, no traffic', bike: 'by bike', foot: 'on foot', line: '' };
const OSRM = { car: 'routed-car', bike: 'routed-bike', foot: 'routed-foot' };
const TLV_INNER = new Set(['Ramat Gan', 'Givatayim', 'Bnei Brak', 'Holon', 'Bat Yam']);
const TLV_TIER = { tlv: 'Tel Aviv', district: 'Tel Aviv District', greater: 'Outer Gush Dan' };
const HAIFA_TIER = { haifa: 'Haifa', krayot: 'The Krayot', ring: 'Nesher and Tirat Carmel' };
const ICON = {
  swap: '<svg viewBox="0 0 24 24"><path d="m21 16-4 4-4-4M17 20V4M3 8l4-4 4 4M7 4v16"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="m12 19-7-7 7-7M19 12H5"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  unlock: '<svg viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>',
  // two stacked sheets: the filled one is the role
  base: '<svg viewBox="0 0 24 24"><path d="M12 2.5 21 7l-9 4.5L3 7z" opacity=".45"/><path d="M12 12.5 21 17l-9 4.5L3 17z" fill="currentColor"/></svg>',
  over: '<svg viewBox="0 0 24 24"><path d="M12 12.5 21 17l-9 4.5L3 17z" opacity=".45"/><path d="M12 2.5 21 7l-9 4.5L3 7z" fill="currentColor"/></svg>',
  area: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2.5" stroke-dasharray="4.2 3.4"/></svg>',
  built: '<svg viewBox="0 0 24 24"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4M10 10h4M10 14h4M10 18h4"/></svg>',
  // a compass needle; the north half is filled
  north: '<svg viewBox="0 0 24 24"><path d="M12 2.5 16 12H8z" fill="currentColor"/><path d="M12 21.5 8 12h8z"/></svg>',
  route: '<svg viewBox="0 0 24 24"><circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/></svg>',
  // a circle with its radius drawn out from the middle: distance rings around a pin
  rings: '<svg viewBox="0 0 24 24"><path d="M20.34 17.52a10 10 0 1 0-2.82 2.82"/><circle cx="19" cy="19" r="2"/><path d="m13.41 13.41 4.18 4.18"/><circle cx="12" cy="12" r="2"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>',
};
const PIN_ICONS = {
  pin: ICON.pin,
  home: '<svg viewBox="0 0 24 24"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  work: '<svg viewBox="0 0 24 24"><path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>',
  star: '<svg viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  coffee: '<svg viewBox="0 0 24 24"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><path d="M6 1v3M10 1v3M14 1v3"/></svg>',
  shop: '<svg viewBox="0 0 24 24"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>',
  friends: '<svg viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  book: '<svg viewBox="0 0 24 24"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
  flag: '<svg viewBox="0 0 24 24"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/></svg>',
};

const CITIES = {
  berlin: {
    name: 'Berlin', code: 'BER', country: 'Germany', center: [52.5219, 13.4132],
    popNote: 'Residents on 31 Dec 2025 (Berlin-Brandenburg statistics office)',
    presets: [
      { id: 'all', label: 'All of Berlin', test: () => true },
      { id: 'ring', label: 'Inside the S-Bahn ring', test: u => u.inRing },
      { id: 'mitte', label: 'Mitte district only', test: u => u.group === 'Mitte' },
    ],
    listGroup: u => u.group,
  },
  vienna: {
    name: 'Vienna', code: 'VIE', country: 'Austria', center: [48.2085, 16.3731],
    popNote: 'Residents on 1 Jan 2026 (Statistik Austria)',
    presets: [
      { id: 'all', label: 'All of Vienna', test: () => true },
      { id: 'inner', label: 'Inner districts (1–9)', test: u => u.num <= 9 },
      { id: 'first', label: 'Innere Stadt (1st) only', test: u => u.num === 1 },
    ],
    unitText: u => `${u.num}. ${u.name}`,
  },
  telaviv: {
    name: 'Tel Aviv', code: 'TLV', country: 'Israel', center: [32.0779, 34.7741],
    popNote: 'Residents in the 2022 census (Israel CBS)',
    presets: [
      { id: 'proper', label: 'Tel Aviv–Yafo proper', test: u => u.tier === 'tlv' },
      { id: 'inner', label: 'Tel Aviv + inner ring', test: u => u.tier === 'tlv' || TLV_INNER.has(u.name) },
      { id: 'district', label: 'Tel Aviv District', test: u => u.tier !== 'greater' },
      { id: 'gushdan', label: 'All of Gush Dan', test: () => true },
    ],
    listGroup: u => TLV_TIER[u.tier],
  },
  haifa: {
    name: 'Haifa', code: 'HFA', country: 'Israel', center: [32.8184, 34.9988],
    popNote: 'Residents in the 2022 census (Israel CBS)',
    presets: [
      { id: 'proper', label: 'Haifa proper', test: u => u.tier === 'haifa' },
      { id: 'krayot', label: 'Haifa + the Krayot', test: u => u.tier !== 'ring' },
      { id: 'metro', label: 'Haifa, Krayot, Nesher, Tirat Carmel', test: () => true },
    ],
    listGroup: u => HAIFA_TIER[u.tier],
  },
  ashdod: {
    name: 'Ashdod', code: 'ASH', country: 'Israel', center: [31.7925, 34.6455],
    popNote: 'Residents in the 2022 census (Israel CBS)',
    presets: [{ id: 'all', label: 'All of Ashdod', test: () => true }],
  },
  weimar: {
    name: 'Weimar', code: 'WEI', country: 'Germany', center: [50.9795, 11.3297],
    popNote: 'Residents on 31 Dec 2025 (Destatis); the old town\'s share of them from the 2022 census',
    presets: [
      { id: 'all', label: 'All of Weimar', test: () => true },
      // the ring is the old town inside the line of the medieval town wall (tools/fetch_altstadt.py)
      { id: 'altstadt', label: 'Altstadt only', test: u => u.inRing },
    ],
  },
  greifswald: {
    name: 'Greifswald', code: 'HGW', country: 'Germany', center: [54.0960, 13.3780],
    popNote: 'Residents on 31 Dec 2025 (Destatis); the old town\'s share of them from the 2022 census',
    presets: [
      { id: 'all', label: 'All of Greifswald', test: () => true },
      // the ring is the Stadtteil Innenstadt: the old town inside the ramparts, with the zoo and the station west of it
      { id: 'altstadt', label: 'Altstadt only', test: u => u.inRing },
    ],
  },
  rehovot: {
    name: 'Rehovot', code: 'REH', country: 'Israel', center: [31.8946, 34.8093],
    popNote: 'Residents in the 2022 census (Israel CBS)',
    presets: [{ id: 'all', label: 'All of Rehovot', test: () => true }],
  },
  eshhar: {
    name: 'Eshhar', code: 'ESR', country: 'Israel', center: [32.8851, 35.3002],
    popNote: 'Residents in the 2022 census (Israel CBS)',
    presets: [{ id: 'all', label: 'All of Eshhar', test: () => true }],
  },
  vancouver: {
    name: 'Vancouver', code: 'YVR', country: 'Canada', center: [49.2827, -123.1207],
    popNote: 'Residents in the 2021 census (Statistics Canada)',
    presets: [
      { id: 'proper', label: 'City of Vancouver', test: u => u.tier === 'city' },
      { id: 'downtown', label: 'Downtown & West End', test: u => u.name === 'Downtown' || u.name === 'West End' },
      { id: 'metro', label: 'Vancouver + neighbouring cities', test: () => true },
    ],
    listGroup: u => (u.tier === 'city' ? 'City of Vancouver' : 'Neighbouring cities'),
  },
  whistler: {
    name: 'Whistler', code: 'YWS', country: 'Canada', center: [50.1163, -122.9574],
    popNote: 'Residents in the 2021 census (Statistics Canada)',
    presets: [{ id: 'all', label: 'All of Whistler', test: () => true }],
  },
  jerusalem: {
    name: 'Jerusalem', code: 'JLM', country: 'Israel', center: [31.7820, 35.2196],
    popNote: 'Residents in the 2022 census (Israel CBS)',
    presets: [
      { id: 'all', label: 'All of Jerusalem', test: () => true },
      // the ring is the western city: the Israeli side of the 1949 armistice line (no-man's land and Mount Scopus not in it)
      { id: 'west', label: 'Western City', test: u => u.inRing },
      { id: 'oldcity', label: 'The Old City', test: u => u.tier === 'old' },
    ],
  },
  tehran: {
    // centred on Imam Khomeini (Toopkhaneh) Square, by the bazaar in the old city
    name: 'Tehran', code: 'THR', country: 'Iran', center: [35.6857, 51.4216],
    popNote: 'Residents in the 2016 census (Statistical Centre of Iran)',
    presets: [
      { id: 'all', label: 'All of Tehran', test: () => true },
      // markaz-e shahr: the bazaar and old city up to Enghelab Street, which is these districts' northern edge
      { id: 'core', label: 'Central Tehran (Districts 11, 12)', test: u => u.num === 11 || u.num === 12 },
      { id: 'd12', label: 'District 12 only (old city, bazaar)', test: u => u.num === 12 },
    ],
  },
  leipzig: {
    // centred on the Markt, the square in front of the Old Town Hall
    name: 'Leipzig', code: 'LEJ', country: 'Germany', center: [51.3406, 12.3747],
    popNote: 'Residents on 31 Dec 2025 (Leipzig statistics office)',
    presets: [
      { id: 'all', label: 'All of Leipzig', test: () => true },
      { id: 'mitte', label: 'Mitte district only', test: u => u.group === 'Mitte' },
      // the old town is the Ortsteil Zentrum: what lies inside the Promenadenring, the ring road where the town walls stood
      { id: 'altstadt', label: 'Altstadt only', test: u => u.name === 'Zentrum' },
    ],
    listGroup: u => u.group,
  },
};

// ---------- geometry (coordinates are [lng, lat]; a geom is a MultiPolygon array) ----------
const rad = d => d * Math.PI / 180;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// Kilometres per degree of longitude / latitude on the WGS84 ellipsoid at a given latitude.
function kmPerDeg(lat) {
  const f = rad(lat);
  return [111.41513 * Math.cos(f) - 0.09455 * Math.cos(3 * f), 111.13209 - 0.56605 * Math.cos(2 * f) + 0.0012 * Math.cos(4 * f)];
}
function ringArea(ring) { // km²
  let lat0 = 0;
  for (const p of ring) lat0 += p[1];
  const [kx, ky] = kmPerDeg(lat0 / ring.length);
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += ring[j][0] * kx * ring[i][1] * ky - ring[i][0] * kx * ring[j][1] * ky;
  }
  return Math.abs(a) / 2;
}
function ringPerimeter(ring) { // km
  let d = 0;
  for (let i = 1; i < ring.length; i++) d += distKm(ring[i - 1], ring[i]);
  return d;
}
function distKm(a, b) {
  const [kx, ky] = kmPerDeg((a[1] + b[1]) / 2);
  return Math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * ky);
}
const polyArea = poly => poly.reduce((s, r, i) => s + (i ? -1 : 1) * ringArea(r), 0);
const geomArea = g => g.reduce((s, p) => s + polyArea(p), 0);

function inRing(pt, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
function inPoly(pt, poly) {
  if (!inRing(pt, poly[0])) return false;
  for (let i = 1; i < poly.length; i++) if (inRing(pt, poly[i])) return false;
  return true;
}
const inGeom = (pt, g) => g.some(p => inPoly(pt, p));
const inBox = (pt, b) => pt[0] >= b[0] && pt[0] <= b[2] && pt[1] >= b[1] && pt[1] <= b[3];

function bboxOf(g) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const poly of g) for (const p of poly[0]) {
    if (p[0] < b[0]) b[0] = p[0];
    if (p[1] < b[1]) b[1] = p[1];
    if (p[0] > b[2]) b[2] = p[0];
    if (p[1] > b[3]) b[3] = p[1];
  }
  return b;
}

// Most interior point of the largest polygon: a label there sits inside odd shapes too.
function visualCenter(g) {
  let poly = g[0], best = -1;
  for (const p of g) { const a = polyArea(p); if (a > best) { best = a; poly = p; } }
  const [x0, y0, x1, y1] = bboxOf([poly]);
  const kx = Math.cos(rad((y0 + y1) / 2));
  const edgeDist = (x, y) => {
    let m = Infinity;
    for (const r of poly) for (let i = 1; i < r.length; i++) {
      const ax = (r[i - 1][0] - x) * kx, ay = r[i - 1][1] - y, bx = (r[i][0] - x) * kx, by = r[i][1] - y;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      const d = (ax + t * dx) ** 2 + (ay + t * dy) ** 2;
      if (d < m) m = d;
    }
    return m;
  };
  let pt = null, far = -1;
  const scan = (ax, ay, bx, by, n) => {
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = ax + (bx - ax) * (i + 0.5) / n, y = ay + (by - ay) * (j + 0.5) / n;
      if (!inPoly([x, y], poly)) continue;
      const d = edgeDist(x, y);
      if (d > far) { far = d; pt = [x, y]; }
    }
  };
  scan(x0, y0, x1, y1, 14);
  if (pt) { const sx = (x1 - x0) / 14, sy = (y1 - y0) / 14, [cx, cy] = pt; scan(cx - sx, cy - sy, cx + sx, cy + sy, 6); }
  return pt || [(x0 + x1) / 2, (y0 + y1) / 2];
}

const round6 = g => g.map(poly => poly.map(r => r.map(p => [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6])));

const dissolveCache = new Map();
function dissolve(key, geoms) {
  if (dissolveCache.has(key)) return dissolveCache.get(key);
  let out;
  if (!geoms.length) out = [];
  else if (geoms.length === 1) out = geoms[0];
  else {
    try {
      out = pc.union(geoms[0], ...geoms.slice(1))
        .map(poly => poly.filter((r, i) => i === 0 || ringArea(r) > 0.02)) // drop sliver holes
        .filter(poly => ringArea(poly[0]) > 0.005);
    } catch (e) {
      console.warn('union failed', e);
      out = geoms.flat();
    }
  }
  dissolveCache.set(key, out);
  return out;
}

// Cut each unit along the city's ring so "inside the ring" is exact: Berlin's Ortsteile along the S-Bahn ring,
// Jerusalem's neighbourhoods along the 1949 line, and Weimar and Greifswald, each one unit, around their old town.
function splitByRing(units, ring, parents) {
  const inside = geomArea(ring); // km² the ring encloses
  const tidy = g => round6(g.filter(p => {
    const a = ringArea(p[0]);
    if (a < 0.03) return false;
    const per = ringPerimeter(p[0]);
    return !(a < 0.3 && a / (per * per) < 0.004); // thin slivers where the ring hugs a border
  }));
  const out = [];
  for (const u of units) {
    let inn = [], outer = [];
    try {
      inn = tidy(pc.intersection(u.geom, ring));
      outer = tidy(pc.difference(u.geom, ring));
    } catch (e) { console.warn('ring split failed for', u.name, e); }
    // a part too small to count is a sliver where the ring grazes the unit; an old town is small beside its town, but all of it
    const ai = geomArea(inn), ao = geomArea(outer), min = Math.max(0.03, 0.015 * Math.min(geomArea(u.geom), inside));
    if (ai < min) { out.push({ ...u, inRing: false }); continue; }
    if (ao < min) { out.push({ ...u, inRing: true }); continue; }
    const builtIn = Math.min(u.built, u.builtIn || 0);
    // residents inside the ring come with the data; without them, they are taken to live where the built land is
    const popIn = u.popIn != null ? Math.min(u.pop, u.popIn) : u.pop * (u.built ? builtIn / u.built : ai / (ai + ao));
    parents[u.id] = { geom: u.geom, kids: [u.id + 'i', u.id + 'o'], built: u.built, pop: u.pop };
    out.push({ ...u, id: u.id + 'i', parent: u.id, part: 'in', inRing: true, geom: inn, built: builtIn, pop: popIn });
    out.push({ ...u, id: u.id + 'o', parent: u.id, part: 'out', inRing: false, geom: outer, built: u.built - builtIn, pop: u.pop - popIn });
  }
  return out;
}

// What the area picker offers: a unit cut by the ring is still one place, whose halves are picked together.
function picksOf(units, parents) {
  const out = [], seen = new Set();
  for (const u of units) {
    const p = u.parent && parents[u.parent];
    if (!p) { out.push({ ...u, ids: [u.id] }); continue; }
    if (seen.has(u.parent)) continue;
    seen.add(u.parent);
    out.push({ id: u.parent, name: u.name, group: u.group, num: u.num, tier: u.tier, geom: p.geom, bbox: bboxOf(p.geom), area: geomArea(p.geom), pop: p.pop, ids: p.kids });
  }
  return out;
}

// Coastal cities: municipal boundaries run out to sea, so cut the water off.
function clipSea(units, sea) {
  const boxes = sea.map(p => bboxOf([p]));
  for (const u of units) {
    const b = bboxOf(u.geom);
    const near = sea.filter((p, i) => b[0] < boxes[i][2] && b[2] > boxes[i][0] && b[1] < boxes[i][3] && b[3] > boxes[i][1]);
    if (!near.length) continue;
    try {
      const land = round6(pc.difference(u.geom, ...near.map(p => [p]))).filter(p => ringArea(p[0]) > 0.005);
      if (land.length) u.geom = land;
    } catch (e) { console.warn('sea clip failed for', u.name, e); }
  }
}

// ---------- city data ----------
const city = {};
for (const [id, meta] of Object.entries(CITIES)) {
  const raw = window.CITY_DATA[id];
  // built: km² of built-up land (OSM land use minus mapped open space), from tools/fetch_built.py
  // pop: residents, from the city's statistics office or census (tools/fetch_population.py)
  let units = raw.units.map(u => ({ id: u.id, name: u.name, group: u.group, num: u.num, tier: u.tier, geom: u.g, built: u.b || 0, builtIn: u.bi, pop: u.p || 0, popIn: u.pi }));
  const parents = {};
  if (raw.ring) units = splitByRing(units, raw.ring, parents);
  if (raw.sea) clipSea(units, raw.sea);
  for (const u of units) { u.area = geomArea(u.geom); u.bbox = bboxOf(u.geom); }
  const bbox = units.reduce((b, u) => [Math.min(b[0], u.bbox[0]), Math.min(b[1], u.bbox[1]), Math.max(b[2], u.bbox[2]), Math.max(b[3], u.bbox[3])],
    [Infinity, Infinity, -Infinity, -Infinity]);
  // presets ordered from the tightest definition of the city to the widest
  const sized = meta.presets.map(p => ({ ...p, area: units.filter(p.test).reduce((sum, u) => sum + u.area, 0) })).sort((a, b) => a.area - b.area);
  const picks = picksOf(units, parents);
  city[id] = {
    id, unitText: u => u.name, ...meta, presets: sized,
    units, parents, bbox, byId: new Map(units.map(u => [u.id, u])),
    picks, pickById: new Map(picks.map(p => [p.id, p])),
    // built-up land as coarse shapes (tools/fetch_built.py); they reach a little past the city's edge
    builtGeom: (raw.built || []).map(poly => ({ poly, bbox: bboxOf([poly]) })),
  };
}

// ---------- state ----------
const saved = loadState();
const state = Object.assign({
  base: 'berlin', over: 'telaviv', detail: 'outline', street: true, pois: true,
  sel: {}, fill: 0.3, style: 'osm', ringPin: null, lock: false,
  anchor: null, rot: 0, commutes: [], pins: [], hinted: false, snap: true, noSnap: [], stat: 'area', cam: null,
}, saved);
if (!Number.isFinite(state.rot)) state.rot = 0;
if (saved.view) { // settings saved by the first version of this page
  state.detail = saved.view === 'districts' || (saved.view === 'map' && saved.mapDistricts) ? 'districts' : 'outline';
  state.street = saved.view === 'map';
}
for (const k of ['view', 'level', 'opacity', 'clip', 'mapDistricts', 'rings', 'snapSound']) delete state[k]; // options that are gone
if (!city[state.base]) state.base = 'berlin';
if (!city[state.over] || state.over === state.base) state.over = state.base === 'telaviv' ? 'berlin' : 'telaviv';
if (!TILES[state.style]) state.style = 'osm';
state.commutes = (state.commutes || []).filter(c => city[c.city]);
state.pins = (state.pins || []).filter(p => city[p.city]);
if (!Array.isArray(state.noSnap)) state.noSnap = [];
const STATS = ['area', 'built', 'pop'];
if (!STATS.includes(state.stat)) state.stat = 'area';

// ---------- shareable links ----------
// The address carries what makes a comparison: both cities, how much of each counts, and the
// statistic compared. Opening such a link shows that comparison; everything else (commutes, pins,
// view options) stays with each browser. For example:
//   ?base=berlin&base_extent=ring&overlay=telaviv&overlay_extent=inner&stat=built   (or stat=pop)
// A custom pick lists its areas: base_extent=custom&base_areas=b0101.b0102i
const LINK_ROLES = [['base', 'base'], ['over', 'overlay']];
{
  const link = new URLSearchParams(location.search), b = link.get('base'), o = link.get('overlay');
  if (city[b] || city[o]) {
    const nb = city[b] ? b : state.base;
    let no = city[o] && o !== nb ? o : nb === state.over ? state.base : state.over;
    if (no === nb) no = nb === 'telaviv' ? 'berlin' : 'telaviv';
    if (nb !== state.base || no !== state.over) state.anchor = null; // the saved overlay position belongs to the saved pair
    state.base = nb;
    state.over = no;
    state.sel = { ...state.sel };
    for (const [role, key] of LINK_ROLES) {
      const cid = state[role], ext = link.get(key + '_extent');
      if (ext === 'custom') state.sel[cid] = { preset: 'custom', ids: (link.get(key + '_areas') || '').split(/[.,]/).filter(id => city[cid].byId.has(id)) };
      else if (ext && city[cid].presets.some(x => x.id === ext)) state.sel[cid] = { preset: ext };
    }
    state.stat = STATS.includes(link.get('stat')) ? link.get('stat') : 'area'; // a link without stat compares area
  }
}
function writeLink(s) {
  const p = new URLSearchParams();
  for (const [role, key] of LINK_ROLES) {
    const cid = s[role], sel = s.sel[cid];
    const ext = sel && (sel.preset === 'custom' || city[cid].presets.some(x => x.id === sel.preset)) ? sel.preset : CITIES[cid].presets[0].id;
    p.set(key, cid);
    p.set(key + '_extent', ext);
    if (ext === 'custom') p.set(key + '_areas', (sel.ids || []).join('.'));
  }
  if (s.stat !== 'area') p.set('stat', s.stat);
  const q = '?' + p.toString();
  if (location.search !== q) try { history.replaceState(history.state, '', location.pathname + q + location.hash); } catch (e) { /* sandboxed frame */ }
}
if (!state.anchor) resetAnchor();

delete state.edit; // older versions stored the open picker; it now always starts closed
let edit = null;      // role whose areas are being picked
let pickerWas = null; // what the picker started from: { cid, sel, cam }
let pick = null;   // { id, place } commute end or pin being placed on the map
let ready = false;
const V = {};      // per role: { c, sel, eff, merged, area, built, pop, bbox }
const labelItems = { base: [], over: [] };
let chipItems = [];
const hover = { role: null, id: null, layer: null };
const stage = $('#stage');

function loadState() {
  try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; }
}
// While areas are being picked, what is stored is the selection (and view) from before the picker
// opened: only Done keeps the new one, so a refresh in the middle goes back to it.
function save() {
  const out = { ...state };
  if (edit && pickerWas) {
    out.sel = { ...state.sel };
    if (pickerWas.sel) out.sel[pickerWas.cid] = pickerWas.sel; else delete out.sel[pickerWas.cid];
    out.cam = pickerWas.cam;
  }
  try { localStorage.setItem(STORE, JSON.stringify(out)); } catch (e) { /* storage unavailable */ }
  writeLink(out); // the address follows what is kept, so a picker left open is not shared either
}
function resetAnchor() {
  const a = city[state.base].center, b = city[state.over].center;
  state.anchor = { a: { lat: a[0], lng: a[1] }, b: { lat: b[0], lng: b[1] } };
  state.rot = 0;
}

const defaultPreset = cid => CITIES[cid].presets[0].id;
// A town that is one area has nothing to pick from or widen to: it gets no extent slider.
const pickable = cid => city[cid].units.length > 1;
// A town that is one area with its old town cut out of it has the slider, but still no areas to pick from.
const hasAreas = cid => city[cid].picks.length > 1;
function selState(cid) {
  const s = state.sel[cid];
  return s && ((s.preset === 'custom' && hasAreas(cid)) || city[cid].presets.some(p => p.id === s.preset)) ? s : { preset: defaultPreset(cid) };
}
function selectionOf(cid) {
  const c = city[cid], s = selState(cid);
  if (s.preset === 'custom') return new Set((s.ids || []).filter(i => c.byId.has(i)));
  const p = c.presets.find(x => x.id === s.preset) || c.presets.find(x => x.id === defaultPreset(cid));
  return new Set(c.units.filter(p.test).map(u => u.id));
}

// Selected units, with both halves of a ring-split Ortsteil folded back into the whole.
function effective(c, sel) {
  const out = [], done = new Set();
  for (const u of c.units) {
    if (!sel.has(u.id)) continue;
    const p = u.parent && c.parents[u.parent];
    if (p && p.kids.every(k => sel.has(k))) {
      if (!done.has(u.parent)) { done.add(u.parent); out.push({ key: u.parent, group: u.group, geom: p.geom, built: p.built, pop: p.pop }); }
      continue;
    }
    out.push({ key: u.id, group: u.group, geom: u.geom, built: u.built, pop: u.pop });
  }
  return out;
}
// All of a city as one shape. It is kept under the same key as a selection of every area, so it is merged once.
function wholeOf(c) {
  const eff = effective(c, new Set(c.units.map(u => u.id)));
  return dissolve(c.id + '|' + eff.map(e => e.key).join(','), eff.map(e => e.geom));
}
function compute(role) {
  const c = city[state[role]], sel = selectionOf(c.id), eff = effective(c, sel);
  const merged = dissolve(c.id + '|' + eff.map(e => e.key).join(','), eff.map(e => e.geom));
  const area = geomArea(merged), built = Math.min(area, eff.reduce((s, e) => s + e.built, 0)), pop = eff.reduce((s, e) => s + e.pop, 0);
  V[role] = { c, sel, eff, merged, area, built, pop, bbox: merged.length ? bboxOf(merged) : c.bbox };
}
// Districts as drawn and named: Bezirke for Berlin, Stadtbezirke for Leipzig, the units themselves elsewhere.
function groupsOf(v) {
  const m = new Map();
  for (const e of v.eff) { if (!m.has(e.group)) m.set(e.group, []); m.get(e.group).push(e); }
  return [...m].map(([name, es]) => {
    const key = v.c.id + '|g|' + es.map(e => e.key).join(',');
    const geom = dissolve(key, es.map(e => e.geom));
    return { key, name, geom, area: geomArea(geom) };
  });
}
const roleOf = cid => (cid === state.base ? 'base' : cid === state.over ? 'over' : null);

// ---------- maps ----------
const common = { zoomControl: false, attributionControl: false, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false, boxZoom: false, keyboard: false };
const slave = { ...common, zoomSnap: 0, minZoom: 0, maxZoom: 24, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false };
const mapA = L.map('mapA', { ...common, zoomSnap: 0.25, zoomDelta: 0.5, minZoom: 7, maxZoom: 18, doubleClickZoom: false, scrollWheelZoom: false });
const mapB = L.map('mapB', slave);
const mapT = L.map('mapT', slave);
L.control.scale({ imperial: false, maxWidth: 120 }).addTo(mapT);

function mkLayers(map, names) {
  const o = {};
  names.forEach((n, i) => {
    map.createPane(n).style.zIndex = 410 + i * 10;
    o[n] = { r: L.svg({ pane: n, padding: 0.6 }), g: L.layerGroup().addTo(map) };
  });
  return o;
}
const LA = mkLayers(mapA, ['fill', 'pick']);
const LB = mkLayers(mapB, ['fill', 'pick', 'lines', 'commute']);
const LT = mkLayers(mapT, ['lines', 'commute']);
const LAY = {
  base: { fill: LA.fill, pick: LA.pick, lines: LT.lines, commute: LT.commute, labels: L.layerGroup().addTo(mapT), map: mapT },
  over: { fill: LB.fill, pick: LB.pick, lines: LB.lines, commute: LB.commute, labels: L.layerGroup().addTo(mapB), map: mapB },
};
// Route chips and A/B pins of both cities live on the top map so nothing covers them;
// the overlay's are converted into base coordinates and follow it when it is dragged.
const chipsG = L.layerGroup().addTo(mapT);
const ringsG = L.layerGroup().addTo(mapT);
// The camera moves by setView without animation, every frame of a glide or a wheel zoom, and Leaflet
// answers each one with a view reset, on which a tile layer throws all its tiles away. Each new zoom
// level then left the street map blank until its tiles came in. Without that, the old level stays up,
// scaled, until the new one has loaded, as on a map that animates its zoom.
const KeepTiles = L.TileLayer.extend({
  getEvents() {
    const events = L.TileLayer.prototype.getEvents.call(this);
    delete events.viewprereset;
    return events;
  },
});
const tiles = new KeepTiles('', { maxZoom: 24 });

// Mercator stretches by 1/cos(lat), so the overlay map runs at a fractional zoom offset
// that cancels the difference between the two cities' latitudes.
// The overlay can also be turned: state.rot degrees clockwise on screen, about the anchor.
const stretch = cid => 1 / Math.cos(rad(city[cid].center[0]));
function xf() {
  const kA = stretch(state.base), kB = stretch(state.over), r = rad(state.rot || 0);
  return { s: kB / kA, dz: Math.log2(kA / kB), cos: Math.cos(r), sin: Math.sin(r), pa: CRS.project(L.latLng(state.anchor.a)), pb: CRS.project(L.latLng(state.anchor.b)) };
}
function aToB(ll) {
  const t = xf(), p = CRS.project(L.latLng(ll)), x = (p.x - t.pa.x) * t.s, y = (p.y - t.pa.y) * t.s;
  return CRS.unproject(L.point(t.pb.x + x * t.cos - y * t.sin, t.pb.y + x * t.sin + y * t.cos));
}
function bToA(ll) {
  const t = xf(), p = CRS.project(L.latLng(ll)), x = (p.x - t.pb.x) / t.s, y = (p.y - t.pb.y) / t.s;
  return CRS.unproject(L.point(t.pa.x + x * t.cos + y * t.sin, t.pa.y - x * t.sin + y * t.cos));
}
function syncSlaves() {
  if (!ready) return;
  const c = mapA.getCenter(), z = mapA.getZoom();
  mapT.setView(c, z, { animate: false });
  mapB.setView(aToB(c), z + xf().dz, { animate: false });
}
mapA.on('move zoom', syncSlaves);
mapA.on('zoomend', () => { drawRings(); relabel(); });
// The overlay map turns as a whole about the middle of the screen, which is also its own middle.
// While turned it grows into a square as wide as the screen's diagonal, so no corner is left bare.
// Its labels turn back the other way (--unturn), so they stay upright.
let mapBBox = '';
function turnMapB() {
  const el = mapB.getContainer(), deg = state.rot || 0, s = stage.getBoundingClientRect();
  const d = Math.ceil(Math.hypot(s.width, s.height)) + 2;
  const box = deg ? `${(s.width - d) / 2}|${(s.height - d) / 2}|${d}` : '';
  if (box !== mapBBox) {
    mapBBox = box;
    const [x, y] = box.split('|');
    Object.assign(el.style, deg ? { inset: 'auto', left: x + 'px', top: y + 'px', width: d + 'px', height: d + 'px' } : { inset: '', left: '', top: '', width: '', height: '' });
    mapB.invalidateSize({ animate: false, pan: false });
    syncSlaves();
  }
  el.style.transform = deg ? `rotate(${deg}deg)` : '';
  el.style.setProperty('--unturn', -deg + 'deg');
}
window.addEventListener('resize', () => {
  turnMapB();
  for (const m of [mapA, mapB, mapT]) m.invalidateSize({ animate: false });
  syncSlaves();
  relabel();
});

// Keep both cities clear of the left column: beside it on wide screens, above it on small ones.
function viewPadding() {
  const s = stage.getBoundingClientRect(), p = $('#left').getBoundingClientRect();
  return p.width < s.width * 0.6
    ? { paddingTopLeft: [p.right - s.left + 36, 72], paddingBottomRight: [64, 52] }
    : { paddingTopLeft: [28, 64], paddingBottomRight: [28, s.bottom - p.top + 76] }; // room for the toggles above the sheet
}

// ---------- motion ----------
// Framer Motion needs React, so these are the same ideas by hand: one spring easing shared by CSS
// and script, FLIP layout animations for re-rendered lists, and eased camera and overlay moves.
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SPRING_MS = 560;
const SPRING = (() => { // a damped spring sampled into a CSS linear() easing; about 4% overshoot
  const w0 = Math.sqrt(250), z = 23 / (2 * w0), wd = w0 * Math.sqrt(1 - z * z);
  const at = t => 1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + (z * w0 / wd) * Math.sin(wd * t));
  const pts = Array.from({ length: 41 }, (_, i) => +at(i / 40 * SPRING_MS / 1000).toFixed(4));
  pts[40] = 1;
  const css = `linear(${pts.join(', ')})`;
  return window.CSS && CSS.supports('transition-timing-function', css) ? css : 'cubic-bezier(0.34, 1.3, 0.64, 1)';
})();
document.documentElement.style.setProperty('--spring', SPRING);
// Panel feedback (squares, numbers, labels) is clicked often, so it stays under 300ms on a strong
// ease-out: fast to respond, gentle to land.
const SNAP = 'cubic-bezier(0.23, 1, 0.32, 1)';
function play(el, frames, ms = SPRING_MS, easing = SPRING) {
  return REDUCED || !el.animate ? null : el.animate(frames, { duration: ms, easing });
}
// FLIP: note where keyed children are, re-render, then spring each from its old spot. New ones pop in.
function flip(box, render) {
  const before = new Map();
  box.querySelectorAll('[data-flip]').forEach(el => before.set(el.dataset.flip, el.getBoundingClientRect()));
  render();
  box.querySelectorAll('[data-flip]').forEach(el => {
    const was = before.get(el.dataset.flip), now = el.getBoundingClientRect();
    if (!was) {
      if (box.dataset.seen) play(el, [{ opacity: 0, transform: 'translateY(10px) scale(0.92)' }, { opacity: 1, transform: 'none' }]);
      return;
    }
    const dx = was.left - now.left, dy = was.top - now.top;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) play(el, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }]);
  });
  box.dataset.seen = '1';
}
function grow(el, h0) { // spring a container from its old height to its new one
  const h1 = el.offsetHeight;
  if (h0 && h1 && Math.abs(h1 - h0) > 1) play(el, [{ height: h0 + 'px' }, { height: h1 + 'px' }]);
}

// Figures (a city's size, the ratio) change the way NumberFlow (number-flow.barvian.me) and SwiftUI's
// numericText transition change them: each digit that changes rolls to its new value, up when the figure
// grows and down when it shrinks; digits and symbols that come or go (a K or an M, a decimal point, the
// unit) fade; and the figure's width eases. NumberFlow can animate only a change it has seen, in an
// element that showed the old value, so each figure keeps one element for good, and every re-render of
// the panel or a map label moves it into the new markup. Until NumberFlow arrives from the CDN, or if it
// never does, figures are plain text.
const FIG_FMT = {
  area: v => (v < 10 ? { minimumFractionDigits: 1, maximumFractionDigits: 1 } : { maximumFractionDigits: 0 }), // 1.4, 52, 891
  pop: v => (v >= 1e4 ? { notation: 'compact', maximumSignificantDigits: 3 } : { maximumFractionDigits: 0 }), // 932, 65.6K, 228K, 3.91M
};
FIG_FMT.ratio = FIG_FMT.area;
const intl = new Map();
function fmtFig(kind, v) {
  const o = FIG_FMT[kind](v), k = kind + JSON.stringify(o);
  if (!intl.has(k)) intl.set(k, new Intl.NumberFormat('en', o));
  return intl.get(k).format(v);
}
// A figure's markup, plain text until mountFigures brings it to life. key names it across re-renders;
// unit follows the number (unitHtml is how the plain text shows it).
const figure = (key, kind, v, unit = '', unitHtml = esc(unit)) =>
  `<number-flow data-fig="${key}" data-kind="${kind}" data-v="${v}" data-unit="${esc(unit)}">${fmtFig(kind, v)}${unitHtml}</number-flow>`;
const figs = new Map(); // key: the figure's element
let flowReady = false;
function mountFigures(root) {
  if (!flowReady) return;
  root.querySelectorAll('number-flow[data-fig]').forEach(ph => {
    const { fig: key, kind, unit } = ph.dataset, v = +ph.dataset.v;
    let el = figs.get(key);
    if (el !== ph) {
      if (el) { el.className = ph.className; Object.assign(el.dataset, ph.dataset); ph.replaceWith(el); } // it rolls on from what it shows
      else { figs.set(key, el = ph); el.textContent = ''; el.locales = 'en'; } // its first value shows as is
    }
    const sig = `${kind}|${v}|${unit}`;
    if (el.sig === sig) return;
    el.sig = sig;
    el.format = FIG_FMT[kind](v);
    el.numberSuffix = unit;
    el.update(v);
  });
}
import('https://esm.sh/number-flow@0.6.2').then(() => { flowReady = true; mountFigures(document); },
  err => console.warn('NumberFlow did not load: figures change without rolling.', err));
// Text that changed: the old text fades out where it stood, then the new text fades in.
const lastText = new Map();
function swapText(el, key, text = el.textContent) {
  const was = lastText.get(key);
  lastText.set(key, text);
  if (was == null || was === text || REDUCED || !el.offsetParent) return;
  const r = el.getBoundingClientRect(), pr = el.offsetParent.getBoundingClientRect();
  let ghost;
  if (el.tagName === 'SELECT') { // a select cannot be cloned showing other text, so imitate its type
    const cs = getComputedStyle(el);
    ghost = document.createElement('span');
    Object.assign(ghost.style, { font: cs.font, letterSpacing: cs.letterSpacing, color: cs.color, paddingLeft: cs.paddingLeft, lineHeight: r.height + 'px', whiteSpace: 'nowrap' });
  } else {
    ghost = el.cloneNode(false);
    ghost.removeAttribute('data-tip');
    ghost.style.width = r.width + 'px';
  }
  ghost.textContent = was;
  Object.assign(ghost.style, { position: 'absolute', left: r.left - pr.left + 'px', top: r.top - pr.top + 'px', margin: 0, pointerEvents: 'none' });
  el.offsetParent.appendChild(ghost);
  play(ghost, [{ opacity: 1 }, { opacity: 0 }], 100, 'ease-out');
  setTimeout(() => ghost.remove(), 110);
  play(el, [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], 220, SNAP);
}
// Extent slider: items the new city adds grow in, items it drops shrink away.
const lastCount = new Map();
function segItems(seg, key) {
  const btns = [...seg.querySelectorAll('button[data-preset]')], n = btns.length, was = lastCount.get(key), bw = (seg.querySelector('button') || {}).offsetWidth || 32;
  lastCount.set(key, n);
  if (was == null || was === n || REDUCED) return;
  for (let i = was; i < n; i++) play(btns[i], [{ width: '0px', opacity: 0, transform: 'scale(0.4)' }, { width: bw + 'px', opacity: 1, transform: 'none' }], 460);
  for (let i = n; i < was; i++) {
    const ghost = document.createElement('button');
    ghost.className = 'leaving';
    ghost.tabIndex = -1;
    ghost.setAttribute('aria-hidden', 'true');
    ghost.innerHTML = extentIcon(i, was);
    seg.appendChild(ghost);
    play(ghost, [{ width: bw + 'px', marginLeft: '0px', opacity: 1, transform: 'none' }, { width: '0px', marginLeft: '-2px', opacity: 0, transform: 'scale(0.4)' }], 300, 'ease-in');
    setTimeout(() => ghost.remove(), 280);
  }
}

// Camera: ease the base map to a new view instead of jumping. The other two maps follow each frame.
let flight = 0, gliding = false, wheel = null;
function stopGlide() {
  if (!gliding) return;
  cancelAnimationFrame(flight);
  gliding = false;
  wheel = null;
  mapA.options.zoomSnap = state.street ? 1 : 0.25;
  checkCovered();
}
function glideTo(center, zoom, ms = 650) {
  stopGlide();
  const z0 = mapA.getZoom(), b = CRS.project(L.latLng(center)), size = mapA.getSize();
  // Another city is too far to pan to across the map: jump there and ease only the zoom level.
  const far = mapA.project(mapA.getCenter(), z0).distanceTo(mapA.project(L.latLng(center), z0)) > 2.5 * Math.max(size.x, size.y);
  const a = far ? b : CRS.project(mapA.getCenter());
  if (REDUCED || document.hidden || (Math.abs(zoom - z0) < 0.01 && a.distanceTo(b) < 1)) { mapA.setView(center, zoom, { animate: false }); return; }
  gliding = true;
  mapA.options.zoomSnap = 0;
  const t0 = performance.now();
  const step = now => {
    const t = Math.min(1, (now - t0) / ms), k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    mapA.setView(CRS.unproject(L.point(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k)), z0 + (zoom - z0) * k, { animate: false });
    if (t < 1) flight = requestAnimationFrame(step); else stopGlide();
  };
  flight = requestAnimationFrame(step);
}
stage.addEventListener('pointerdown', stopGlide, true);

// Wheel and touchpad zoom. Leaflet's own gathers wheel events for 40 ms and then jumps a whole snap step
// at once (a full level on the street map), so a touchpad's stream of small scrolls became a staircase
// of jumps. Here each scroll moves a target zoom and the map eases towards it every frame, about the
// pointer. Once scrolling (and the touchpad's momentum) stops, it settles on a whole level on the street
// map, where tiles are crisp, or a quarter level on the plain one, going on to the next level once a
// gesture has covered a third of the way. A mouse notch is one level; a pinch (ctrl + wheel) follows the fingers.
const WHEEL_IDLE = 160; // ms without a wheel event that end a gesture
const settleZoom = (z, dir) => {
  const step = state.street ? 1 : 0.25, f = z / step, n = dir > 0 ? Math.floor(f + 0.65) : dir < 0 ? Math.ceil(f - 0.65) : Math.round(f);
  return Math.min(mapA.getMaxZoom(), Math.max(mapA.getMinZoom(), n * step));
};
stage.addEventListener('wheel', e => {
  if (e.target.closest('.hud')) return; // the panels scroll as usual
  e.preventDefault(); // no page zoom, and no swiping back through history
  const px = e.deltaY * (e.deltaMode === 1 ? 33.3 : e.deltaMode === 2 ? 100 : 1);
  if (!px) return;
  const dz = Math.max(-1.5, Math.min(1.5, -px / (e.ctrlKey ? 70 : 100))), now = performance.now(), pt = ptOf(e);
  if (!wheel) {
    stopGlide();
    gliding = true;
    mapA.options.zoomSnap = 0;
    const z = mapA.getZoom();
    wheel = { z, from: z, target: z, t: now };
    flight = requestAnimationFrame(wheelFrame);
  }
  wheel.target = Math.min(mapA.getMaxZoom(), Math.max(mapA.getMinZoom(), wheel.target + dz));
  wheel.ll = mapA.containerPointToLatLng(pt); // the point under the pointer stays there
  wheel.off = pt.subtract(mapA.getSize().divideBy(2));
  wheel.last = now;
  wheel.settling = false;
}, { passive: false });
function wheelFrame(now) {
  const w = wheel;
  if (!w) return;
  const dt = Math.min(50, now - w.t);
  w.t = now;
  if (!w.settling && now - w.last > WHEEL_IDLE) {
    w.settling = true;
    w.target = settleZoom(w.target, Math.sign(w.target - w.from));
  }
  if (w.z !== w.target) {
    w.z += (w.target - w.z) * (1 - Math.exp(-dt / (w.settling ? 70 : 45)));
    if (REDUCED || Math.abs(w.target - w.z) < 0.002) w.z = w.target;
    mapA.setView(mapA.unproject(mapA.project(w.ll, w.z).subtract(w.off), w.z), w.z, { animate: false });
  }
  if (w.settling && w.z === w.target) {
    stopGlide();
    mapA.fire('moveend'); // the frames' own moveends came mid-glide; this one lets the view ease back to the cities if needed
    return;
  }
  flight = requestAnimationFrame(wheelFrame);
}
// Zoom by dz levels about a point on screen, which stays put all the way.
function zoomAround(pt, dz) {
  stopGlide();
  const z0 = mapA.getZoom(), z = Math.min(mapA.getMaxZoom(), Math.max(mapA.getMinZoom(), z0 + dz));
  const z1 = state.street ? Math.round(z) : Math.round(z * 4) / 4;
  if (Math.abs(z1 - z0) < 0.01) return;
  const ll = mapA.containerPointToLatLng(pt), off = pt.subtract(mapA.getSize().divideBy(2));
  const view = z => mapA.setView(mapA.unproject(mapA.project(ll, z).subtract(off), z), z, { animate: false });
  if (REDUCED || document.hidden) { view(z1); return; }
  gliding = true;
  mapA.options.zoomSnap = 0;
  const t0 = performance.now();
  const step = now => {
    const t = Math.min(1, (now - t0) / 280), k = 1 - Math.pow(1 - t, 3);
    view(z0 + (z1 - z0) * k);
    if (t < 1) flight = requestAnimationFrame(step); else stopGlide();
  };
  flight = requestAnimationFrame(step);
}

function targetView(bounds) {
  const pad = viewPadding(), tl = L.point(pad.paddingTopLeft), br = L.point(pad.paddingBottomRight);
  const snap = mapA.options.zoomSnap;
  mapA.options.zoomSnap = 0;
  const exact = Math.min(mapA.getMaxZoom(), Math.max(mapA.getMinZoom(), mapA.getBoundsZoom(bounds, false, tl.add(br))));
  mapA.options.zoomSnap = snap;
  // Street tiles only stay crisp and seamless at whole zoom levels, so take the nearer one
  // unless that would push the cities well past the edges.
  const zoom = state.street ? (exact - Math.floor(exact) > 0.6 ? Math.ceil(exact) : Math.floor(exact)) : Math.floor(exact * 4) / 4;
  const mid = mapA.project(bounds.getSouthWest(), zoom).add(mapA.project(bounds.getNorthEast(), zoom)).divideBy(2);
  return [mapA.unproject(mid.add(br.subtract(tl).divideBy(2)), zoom), zoom];
}
function fitTo(bounds, animate) {
  const [center, zoom] = targetView(bounds);
  if (animate) glideTo(center, zoom); else { stopGlide(); mapA.setView(center, zoom, { animate: false }); }
}
// The overlay's box in base coordinates: all four corners, since a turned box is no longer upright.
const overBounds = b => L.latLngBounds([[b[1], b[0]], [b[1], b[2]], [b[3], b[2]], [b[3], b[0]]].map(p => bToA(p)));
function bothBounds() {
  const a = V.base.bbox;
  return L.latLngBounds([[a[1], a[0]], [a[3], a[2]]]).extend(overBounds(V.over.bbox));
}
function fitAll(animate = true) { fitTo(bothBounds(), animate); }

// Panning stops before the selected areas (both cities, or the whole city being picked from) leave the
// screen: some part of them must stay KEEP px inside the visible area, clear of the panel. A zoom
// aimed away from them, or a flick, eases back just far enough.
const KEEP = 80;
function keepShapes() {
  const out = [];
  for (const role of ['base', 'over']) {
    const v = V[role];
    if (!v) continue;
    for (const g of edit === role ? v.c.units.map(u => u.geom) : [v.merged]) if (g.length) out.push({ g, over: role === 'over' });
  }
  return out;
}
// Freezes the current view and returns a test: with the content moved by o px, is any shape in view?
function viewFrame() {
  const z = mapA.getZoom(), origin = mapA.containerPointToLayerPoint([0, 0]).add(mapA.getPixelOrigin());
  const size = mapA.getSize(), pad = viewPadding(), shapes = keepShapes();
  const l = pad.paddingTopLeft[0] + KEEP, t = pad.paddingTopLeft[1] + KEEP, r = size.x - pad.paddingBottomRight[0] - KEEP, b = size.y - pad.paddingBottomRight[1] - KEEP;
  const at = (x, y, o) => mapA.unproject(origin.add(L.point(x - o.x, y - o.y)), z);
  return o => {
    if (r <= l || b <= t || !shapes.length) return true; // window too small to judge
    const pts = [at(l, t, o), at(r, t, o), at(r, b, o), at(l, b, o), at((l + r) / 2, (t + b) / 2, o)];
    return shapes.some(({ g, over }) => {
      const q = over ? pts.map(p => aToB(p)) : pts, xs = q.map(p => p.lng), ys = q.map(p => p.lat);
      const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      if (q.some(p => inGeom([p.lng, p.lat], g))) return true;
      for (const poly of g) for (const ring of poly) for (const p of ring) if (inBox(p, box)) return true;
      return false;
    });
  };
}
let dragOk = null, lastOk = null;
mapA.on('dragstart', () => {
  const ok = viewFrame();
  dragOk = ok(L.point(0, 0)) ? ok : null; // already out of view: let the drag bring it back
  lastOk = L.point(0, 0);
});
mapA.on('dragend', () => { dragOk = null; });
mapA.dragging._draggable.on('predrag', function () {
  if (!dragOk) return;
  const o = this._newPos.subtract(this._startPos);
  let best;
  if (dragOk(o)) best = o;
  else if (dragOk(L.point(o.x, lastOk.y))) best = L.point(o.x, lastOk.y); // slide along the edge
  else if (dragOk(L.point(lastOk.x, o.y))) best = L.point(lastOk.x, o.y);
  else {
    let lo = 0, hi = 1;
    for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (dragOk(lastOk.add(o.subtract(lastOk).multiplyBy(m)))) lo = m; else hi = m; }
    best = lastOk.add(o.subtract(lastOk).multiplyBy(lo)).round();
  }
  lastOk = best;
  this._newPos = this._startPos.add(best);
});
mapA.on('moveend', () => {
  if (gliding || dragOk || !ready || !V.base || grab) return;
  const ok = viewFrame();
  if (ok(L.point(0, 0))) return;
  // ease back towards the base city's centre, only as far as needed
  const v = V.base, c = v.merged.length ? labelPt(v.c.id + '|keep|' + v.eff.map(e => e.key).join(','), v.merged) : [(v.bbox[0] + v.bbox[2]) / 2, (v.bbox[1] + v.bbox[3]) / 2];
  const pad = viewPadding(), size = mapA.getSize();
  const mid = L.point((pad.paddingTopLeft[0] + size.x - pad.paddingBottomRight[0]) / 2, (pad.paddingTopLeft[1] + size.y - pad.paddingBottomRight[1]) / 2);
  const full = mid.subtract(mapA.latLngToContainerPoint([c[1], c[0]]));
  let lo = 0, hi = 1;
  for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (ok(full.multiplyBy(m))) hi = m; else lo = m; }
  const need = full.multiplyBy(Math.min(1, hi + 0.02));
  glideTo(mapA.containerPointToLatLng(mapA.getSize().divideBy(2).subtract(need)), mapA.getZoom(), 380);
});

// ---------- drawing ----------
const toLL = g => g.map(poly => poly.map(r => r.map(p => [p[1], p[0]])));
const fmtNum = v => fmtFig('area', v);
const fmtKm2 = a => fmtNum(a) + ' km²';
// Residents, short enough for a label: 932, 65.6K, 228K, 3.91M
const fmtPop = n => fmtFig('pop', n);
// A city's size in the statistic being compared, as a figure (built-up land is shown against its total area elsewhere).
const sizeFig = (key, v, unitHtml) => (state.stat === 'pop' ? figure(key, 'pop', v.pop, ' people', unitHtml && unitHtml(' people'))
  : figure(key, 'area', v[state.stat], state.stat === 'built' ? ' km² built' : ' km²', unitHtml && unitHtml(state.stat === 'built' ? ' km² built' : ' km²')));
const labelPts = new Map();
function labelPt(key, geom) {
  if (!labelPts.has(key)) labelPts.set(key, visualCenter(geom));
  return labelPts.get(key);
}
// A city's name goes at its visual centre, with fallbacks for when the other city's name is there.
function cityLabelPts(v) {
  const c = labelPt(v.c.id + '|city|' + v.eff.map(e => e.key).join(','), v.merged);
  const [x0, y0, x1, y1] = v.bbox, w = x1 - x0, h = y1 - y0;
  const alts = [[c[0], y0 + h * 0.76], [c[0], y0 + h * 0.24], [x0 + w * 0.26, c[1]], [x0 + w * 0.74, c[1]]];
  return [c, ...alts.filter(p => inGeom(p, v.merged))];
}
function addLabel(role, group, html, cls, pts, opts, store) {
  const m = L.marker([pts[0][1], pts[0][0]], {
    interactive: false, keyboard: false,
    icon: L.divIcon({ className: `lbl ${role} ${cls}`, html: `<span>${html}</span>`, iconSize: [0, 0] }),
  }).addTo(group);
  if (m.getElement()) mountFigures(m.getElement());
  store.push({ m, alts: pts.map(p => L.latLng(p[1], p[0])), map: LAY[role].map, pri: 0, rank: 0, ...opts });
}

const tint = (hex, k) => '#' + [1, 3, 5].map(i => Math.round(255 + (parseInt(hex.slice(i, i + 2), 16) - 255) * k).toString(16).padStart(2, '0')).join('');
const hyph = name => (name.length > 15 ? esc(name).replace(/-(?=\S)/, '-<br>') : esc(name));
// When a city's selection changes, the map shows it as a fade: ground that joins fades in, ground
// that leaves fades out, the part common to both stays put, and the outlines cross-fade.
const shapeWas = { base: null, over: null }, settle = { base: 0, over: 0 };
const diffCache = new Map();
function shapeDiff(key, a, b) {
  if (!diffCache.has(key)) {
    const tidy = g => g.filter(p => ringArea(p[0]) > 0.01);
    let parts;
    try { parts = { same: tidy(pc.intersection(a, b)), gained: tidy(pc.difference(b, a)), lost: tidy(pc.difference(a, b)) }; }
    catch (e) { parts = { same: b, gained: [], lost: [] }; }
    diffCache.set(key, parts);
  }
  return diffCache.get(key);
}
// Built-up land inside the selected part of a city. The data's shapes are cut to the selection here,
// so they end exactly on its boundary whichever districts are chosen.
const builtCache = new Map(), openCache = new Map();
const selKeyOf = v => v.c.id + '|' + v.eff.map(e => e.key).join(',');
function builtShape(v) {
  if (!v.c.builtGeom.length || !v.merged.length) return null;
  const key = selKeyOf(v);
  if (!builtCache.has(key)) {
    const [x0, y0, x1, y1] = v.bbox;
    const near = v.c.builtGeom.filter(b => b.bbox[0] < x1 && b.bbox[2] > x0 && b.bbox[1] < y1 && b.bbox[3] > y0).map(b => b.poly);
    let out = null;
    try { out = near.length ? pc.intersection(near, v.merged).filter(p => ringArea(p[0]) > 0.005) : []; }
    catch (e) { console.warn('built-up clip failed', e); }
    builtCache.set(key, out && out.length ? out : null);
  }
  return builtCache.get(key);
}
// Switching between the whole area and built-up land: the built part stays put and the open land fades.
function builtParts(v, toBuilt) {
  const key = selKeyOf(v), built = builtShape(v) || [];
  if (!openCache.has(key)) {
    let open = [];
    try { open = pc.difference(v.merged, built).filter(p => ringArea(p[0]) > 0.005); } catch (e) { console.warn('open land failed', e); }
    openCache.set(key, open);
  }
  const open = openCache.get(key);
  return { same: built, gained: toBuilt ? [] : open, lost: toBuilt ? open : [] };
}
function fade(layer, from, to) {
  const el = layer.getElement && layer.getElement();
  if (el && el.animate) el.animate([{ opacity: from }, { opacity: to }], { duration: 560, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'both' });
  return layer;
}
// On a swap each city keeps its shape but takes the other role's colours; they ease across.
function hue(layer, from, to) {
  const el = layer.getElement && layer.getElement();
  if (el && el.animate && !REDUCED) el.animate([from, to], { duration: 260, easing: 'ease-out' });
}
// Over the street map the overlay's fill must be see-through. On the plain canvas a flat tint of the
// same strength keeps it one colour whether or not the base city is underneath. The base city is
// white land on the grey canvas; on the street map it has no fill, and the map outside it is faded.
const OUTSIDE = { stroke: false, fillColor: '#eef1f4', fillOpacity: 0.55 }; // the street map's veil
function fillOf(role, dim) {
  if (role === 'over') return state.street ? { fillColor: COLORS.over, fillOpacity: state.fill * 0.6 * (dim ? 0.35 : 1) } : { fillColor: tint(COLORS.over, state.fill), fillOpacity: dim ? 0.35 : 1 };
  return state.street ? null : { fillColor: '#fff', fillOpacity: dim ? 0.5 : 0.94 };
}
function drawRole(role, recolor) {
  const v = V[role], c = v.c, lay = LAY[role], col = COLORS[role], other = role === 'base' ? 'over' : 'base';
  lay.fill.g.clearLayers();
  lay.lines.g.clearLayers();
  lay.labels.clearLayers();
  labelItems[role] = [];
  // While one city's areas are being picked, the other steps back.
  const editing = edit === role, dim = !!edit && !editing, districts = state.detail === 'districts';
  const lines = []; // everything stroked in this role's colour
  const P = (geom, opts, layer) => {
    const l = L.polygon(toLL(geom), { interactive: false, ...opts, renderer: layer.r }).addTo(layer.g);
    if (opts.color === col) lines.push(l);
    return l;
  };

  // same city, different selection: animate from the shape that was on screen
  // In built mode a city is filled only where it is built up, and its boundary steps back to a dashed line.
  const selKey = v.eff.map(e => e.key).join(','), builtGeom = state.stat === 'built' && !edit ? builtShape(v) : null;
  const shape = builtGeom || v.merged, key = selKey + (builtGeom ? '|built' : ''), was = shapeWas[role];
  const morph = was && was.city === c.id && was.key !== key && was.shape.length && shape.length && !edit && !REDUCED && !document.hidden ? was : null;
  const reshaped = !!morph && morph.selKey !== selKey; // the boundary changed, not just what is filled inside it
  shapeWas[role] = { city: c.id, key, selKey, merged: v.merged, shape };
  clearTimeout(settle[role]);

  const fill = fillOf(role, dim);
  if (v.merged.length || (editing && !fill)) {
    const parts = !morph ? null : reshaped ? shapeDiff(`${c.id}|${morph.key}>${key}`, morph.shape, shape) : builtParts(v, !!builtGeom);
    const filling = parts && !reshaped; // the boundary stays and only the open land comes or goes
    if (!fill) {
      // street map under the base city: everything outside the shape is veiled. While its areas are
      // being picked that is everything outside the city: the places left out have veils of their own.
      const [x0, y0, x1, y1] = v.bbox;
      const world = [[y0 - 6, x0 - 9], [y0 - 6, x1 + 9], [y1 + 6, x1 + 9], [y1 + 6, x0 - 9]];
      const holes = builtGeom && !filling ? builtGeom.flat() : (editing ? wholeOf(c) : v.merged).map(poly => poly[0]); // even-odd: parks inside built land are veiled again
      L.polygon([world, ...holes.map(r => r.map(p => [p[1], p[0]]))], { interactive: false, renderer: lay.fill.r, ...OUTSIDE }).addTo(lay.fill.g);
      if (builtGeom) { // a light wash marks the built-up land that is being counted
        const wash = P(builtGeom, { stroke: false, fillColor: col, fillOpacity: dim ? 0.04 : 0.1 }, lay.fill);
        if (morph) fade(wash, 0, 1);
      }
      if (filling && parts.lost.length) fade(P(parts.lost, OUTSIDE, lay.fill), 0, 1);
      if (filling && parts.gained.length) fade(P(parts.gained, OUTSIDE, lay.fill), 1, 0);
    } else {
      // on the plain canvas the whole extent stays faintly visible under the built-up shapes
      if ((builtGeom || filling) && !state.street) P(v.merged, { stroke: false, ...(role === 'over' ? { fillColor: COLORS.over, fillOpacity: state.fill * 0.22 } : { fillColor: '#fff', fillOpacity: 0.42 }) }, lay.fill);
      if (parts) {
        if (parts.same.length) P(parts.same, { stroke: false, ...fill }, lay.fill);
        if (parts.gained.length) fade(P(parts.gained, { stroke: false, ...fill }, lay.fill), 0, 1);
        if (parts.lost.length) fade(P(parts.lost, { stroke: false, ...fill }, lay.fill), 1, 0);
      } else {
        const filled = P(shape, { stroke: false, ...fill }, lay.fill), was = recolor && fillOf(other, false);
        if (recolor) hue(filled, { fill: was ? was.fillColor : fill.fillColor, fillOpacity: was ? was.fillOpacity : 0 }, { fill: fill.fillColor, fillOpacity: fill.fillOpacity });
      }
    }
  }
  if (editing) {
    for (const e of v.eff) P(e.geom, { color: col, weight: 1, opacity: 0.7, fill: false }, lay.lines);
  } else if (districts && !dim) {
    for (const g of groupsOf(v)) P(g.geom, { color: col, weight: 1, opacity: role === 'over' ? 0.6 : 0.32, fill: false }, lay.lines);
  }
  if (!v.merged.length) return;
  if (reshaped) { // the old outline leaves as the new one arrives
    if (state.street) fade(P(morph.merged, { color: '#fff', weight: 6, opacity: 0.9, fill: false }, lay.lines), 1, 0);
    fade(P(morph.merged, { color: col, weight: 2.2, fill: false }, lay.lines), 1, 0);
  }
  if (morph) settle[role] = setTimeout(() => { if (shapeWas[role] && shapeWas[role].key === key && !edit) { drawRole(role); relabel(); } }, 620); // then one clean redraw
  const soft = !!builtGeom;
  const casing = state.street ? P(v.merged, { color: '#fff', weight: soft ? 4 : 6, opacity: dim ? 0.4 : soft ? 0.75 : 0.9, fill: false }, lay.lines) : null;
  const outline = P(v.merged, { color: col, weight: soft ? 1.4 : 2.2, opacity: dim ? 0.4 : soft ? 0.8 : 1, dashArray: soft ? '5 5' : null, fill: false }, lay.lines);
  if (reshaped) { fade(outline, 0, 1); if (casing) fade(casing, 0, 1); }
  if (builtGeom) {
    const edge = P(builtGeom, { color: col, weight: 1.1, opacity: role === 'over' ? 0.85 : 0.55, fill: false }, lay.lines);
    if (morph) fade(edge, 0, 1);
  }
  if (recolor) for (const l of lines) hue(l, { stroke: COLORS[other] }, { stroke: col });
  if (dim) return;

  if (districts) {
    for (const g of groupsOf(v)) {
      addLabel(role, lay.labels, hyph(g.name), '', [labelPt(g.key, g.geom)], { pri: g.area * (role === 'over' ? 2 : 1), rank: 1, km: Math.sqrt(g.area), fade: role === 'base' }, labelItems[role]);
    }
  } else if (role === 'over' || !state.street) { // the street map already names the base city
    addLabel(role, lay.labels, `${esc(c.name)}<small>${sizeFig('label-' + c.id, v)}</small>`, 'city', cityLabelPts(v), { rank: role === 'over' ? 4 : 3, avoidOver: role === 'base' }, labelItems[role]);
  }
}

// Place labels without collisions. Both cities share one screen space, so everything is ranked
// together: route pins and chips, then city names, then districts by area (the overlay's count double).
// A district too small for its name at this zoom goes unlabelled until you zoom in.
function relabel() {
  const placed = [];
  const pxPerKm = 1000 * 256 * Math.pow(2, mapA.getZoom()) / (EARTH * Math.cos(rad(mapA.getCenter().lat)));
  const under = ll => { const p = aToB(ll); return inGeom([p.lng, p.lat], V.over.merged) ? 1 : 0; };
  const items = [...chipItems, ...labelItems.over, ...labelItems.base].sort((a, b) => b.rank - a.rank || b.pri - a.pri);
  for (const it of items) {
    const el = it.m.getElement();
    if (!el) continue;
    const span = el.firstChild;
    if (!it.w) { it.w = span.offsetWidth; it.h = span.offsetHeight; }
    const hw = it.w / 2 + 4, hh = it.h / 2 + 2;
    // offsets in pixels; 'r', 'l', 'u' and 'd' mean beside, above or below the point, clear of the label's own size
    const offs = (it.offs || [[0, 0]]).map(o => [o[0] === 'r' ? hw + 12 : o[0] === 'l' ? -hw - 12 : o[0], o[1] === 'u' ? -hh - 12 : o[1] === 'd' ? hh + 12 : o[1]]);
    const shown = ll => (it.conv ? bToA(ll) : ll);
    // on screen; the overlay map may be turned, so its own labels are found through the top map
    const scr = ll => (it.map === mapB ? mapT.latLngToContainerPoint(bToA(ll)) : it.map.latLngToContainerPoint(shown(ll)));
    const boxAt = (ll, o) => { const p = scr(ll); return [p.x + o[0] - hw, p.y + o[1] - hh, p.x + o[0] + hw, p.y + o[1] + hh]; };
    // The base city's name prefers ground the overlay leaves free, across the label's whole width.
    const clash = ll => { const p = it.map.latLngToContainerPoint(ll); return [-hw, 0, hw].some(dx => under(it.map.containerPointToLatLng([p.x + dx, p.y]))) ? 1 : 0; };
    const alts = it.avoidOver ? [...it.alts].sort((p, q) => clash(p) - clash(q)) : it.alts;
    let ok = null;
    if (!(it.km && it.w > 1.9 * it.km * pxPerKm)) {
      search: for (const ll of alts) for (const o of offs) {
        const box = boxAt(ll, o);
        if (it.fixed || !placed.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) { ok = { ll, o, box }; break search; }
      }
    }
    if (!ok && it.must) ok = { ll: alts[0], o: offs[0], box: boxAt(alts[0], offs[0]) }; // too important to drop
    span.style.visibility = ok ? '' : 'hidden';
    if (ok) {
      placed.push(ok.box);
      if (it.fade) span.classList.toggle('covered', !!under(ok.ll));
      span.style.transform = ok.o[0] || ok.o[1] ? `translate(calc(-50% + ${ok.o[0]}px), calc(-50% + ${ok.o[1]}px))` : '';
      it.at = ok.ll;
      if (!it.m.getLatLng().equals(shown(ok.ll))) it.m.setLatLng(shown(ok.ll));
    }
  }
}

function updateTiles() {
  const t = TILES[state.style];
  if (!gliding) mapA.options.zoomSnap = state.street ? 1 : 0.25;
  mapA.options.zoomDelta = state.street ? 1 : 0.5;
  if (state.street && !gliding && mapA.getZoom() % 1) mapA.setZoom(Math.round(mapA.getZoom()), { animate: false });
  if (tiles._url !== t.url) { tiles.options.maxNativeZoom = t.max; tiles.setUrl(t.url); }
  if (state.street) tiles.addTo(mapA); else tiles.remove();
  $('#credit').textContent = state.street ? t.credit : 'Boundaries © OpenStreetMap contributors, Geoportal Berlin, Stadt Wien';
}

// Rings around the one pin picked in the list: those that fit the current zoom, labelled straight up
// from the centre so the labels never pile up.
const ringPin = () => {
  const p = state.pois && state.ringPin && pinById(state.ringPin);
  return p && p.lat != null && roleOf(p.city) ? p : null;
};
function drawRings() {
  ringsG.clearLayers();
  const p = ready && ringPin();
  if (!p) return;
  if (roleOf(p.city) === 'base') ringsAround(p, 1, { color: ROUTE.base, opacity: 0.6 }, 'ring base');
  else {
    // The overlay is drawn true to scale, so its kilometre is drawn here at the length it has on screen
    // there: the base map's metres at this latitude differ from the overlay's at the pin's.
    const c = bToA(p), k = Math.cos(rad(c.lat)) / Math.cos(rad(p.lat)) * stretch(state.base) / stretch(state.over);
    ringsAround(c, k, { color: ROUTE.over, opacity: 0.6 }, 'ring over');
  }
}
function ringLabel(ll, cls, s) {
  L.marker(ll, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'lbl ' + cls, html: `<span>${s}</span>`, iconSize: [0, 0] }) }).addTo(ringsG);
}
// c: the centre on the base map; k: base-map metres per true metre there (1 in the base city itself)
function ringsAround(c, k, style, cls) {
  const ky = kmPerDeg(c.lat)[1];
  const pxPerKm = k * 1000 * 256 * Math.pow(2, mapA.getZoom()) / (EARTH * Math.cos(rad(c.lat)));
  const size = mapA.getSize(), max = Math.max(size.x, size.y) * 0.42;
  for (const km of [1, 2, 5, 10, 20, 30, 50]) {
    if (km * pxPerKm < 56 || km * pxPerKm > max) continue;
    L.circle([c.lat, c.lng], { radius: km * k * 1000, renderer: LT.lines.r, weight: 1, dashArray: '3 5', fill: false, interactive: false, ...style }).addTo(ringsG);
    ringLabel([c.lat + km * k / ky, c.lng], cls, km + ' km');
  }
}

function midpoint(coords) { // [lat, lng] pairs; the point halfway along the line
  const seg = [];
  let total = 0, acc = 0;
  for (let i = 1; i < coords.length; i++) {
    const d = distKm([coords[i - 1][1], coords[i - 1][0]], [coords[i][1], coords[i][0]]);
    seg.push(d);
    total += d;
  }
  for (let i = 0; i < seg.length; i++) {
    if (acc + seg[i] >= total / 2) {
      const t = seg[i] ? (total / 2 - acc) / seg[i] : 0;
      return [coords[i][0] + (coords[i + 1][0] - coords[i][0]) * t, coords[i][1] + (coords[i + 1][1] - coords[i][1]) * t];
    }
    acc += seg[i];
  }
  return coords[0];
}
function followOverlay() { // while the overlay is dragged
  for (const it of chipItems) if (it.conv) it.m.setLatLng(bToA(it.at || it.alts[0]));
}

// Joining places: pins and commute ends are the spots a person knows in each city. Dragging the
// overlay so one of its spots comes near one of the base city's snaps the two together, and the
// overlay is then anchored at that pair.
const JOIN_PX = { fine: 16, coarse: 26 }; // reach on screen, per kind of pointer
const JOIN_HOLD = 1.6; // a joined pair lets go only this many times further out, so it does not flicker
const FREE_KEY = /Mac|iP(hone|ad|od)/.test(navigator.platform) ? 'Option' : 'Alt';
function spotsOf(role) {
  const cid = state[role], out = [];
  if (!state.pois) return out; // hidden with the card's eye: nothing to snap to or to grab
  for (const p of state.pins) if (p.city === cid && p.lat != null) out.push(p);
  for (const c of state.commutes) if (c.city === cid) for (const end of ['from', 'to']) if (c[end]) out.push(c[end]);
  return out;
}
const sameSpot = (p, q) => !!p && !!q && p.lat === q.lat && p.lng === q.lng;
const joinKey = (a, b) => `${a.lat},${a.lng}|${b.lat},${b.lng}`;
// Snapping can be turned off in the map options, and a pair that was clicked apart never snaps again
// (until the options allow it).
const keptApart = key => state.noSnap.includes(key);
function joined() { // the anchor, when both of its ends are spots that may be joined
  const { a, b } = state.anchor;
  if (!state.snap || keptApart(joinKey(a, b))) return null;
  return spotsOf('base').some(p => sameSpot(p, a)) && spotsOf('over').some(q => sameSpot(q, b)) ? state.anchor : null;
}
// With the overlay where it is now, the closest pair of spots within reach, or null.
function nearestPair(reach, held) {
  if (!state.snap) return null;
  const A = spotsOf('base').map(p => ({ p, at: mapA.latLngToContainerPoint([p.lat, p.lng]) }));
  let best = null;
  if (!A.length) return null;
  for (const q of spotsOf('over')) {
    const at = mapA.latLngToContainerPoint(bToA([q.lat, q.lng]));
    for (const a of A) {
      const key = joinKey(a.p, q), d = a.at.distanceTo(at);
      if (keptApart(key)) continue;
      if (d <= (key === held ? reach * JOIN_HOLD : reach) && (!best || d < best.d)) best = { d, a: a.p, b: q, key };
    }
  }
  return best;
}
// The icon a spot shows: its pin's, or the letter of the commute end.
function spotIcon(role, s) {
  const cid = state[role], p = state.pins.find(x => x.city === cid && sameSpot(x, s));
  if (p) return PIN_ICONS[p.icon] || PIN_ICONS.pin;
  const c = state.commutes.find(x => x.city === cid && (sameSpot(x.from, s) || sameSpot(x.to, s)));
  return c ? `<b>${sameSpot(c.from, s) ? 'A' : 'B'}</b>` : PIN_ICONS.pin;
}
// A joined pair shows as one rounded tile carrying both icons, the base city's on the left, in place
// of the two markers. Two spots with the same icon are the same kind of place in both cities, so that
// icon shows once, on a square tile; two pins with the same title add their cities' codes to it
// (Home BER, Home TLV), so the names say which is which.
// morph: it has just snapped, so the two circles visibly merge into the tile (or, when the pair lets
// go, the tile shrinks away).
const joinG = L.layerGroup().addTo(mapT);
let joinTile = null; // { key, m }
function markJoined(morph) {
  const j = joined(), key = j && joinKey(j.a, j.b);
  const pa = j && state.pins.find(p => p.city === state.base && sameSpot(p, j.a));
  const pb = j && state.pins.find(p => p.city === state.over && sameSpot(p, j.b));
  const twins = !!pa && !!pb && pinTitle(pa).trim().toLowerCase() === pinTitle(pb).trim().toLowerCase();
  for (const it of chipItems) {
    const el = it.m.getElement();
    if (!el) continue;
    if (it.spot) el.classList.toggle('joined', !!j && sameSpot(it.spot, it.conv ? j.b : j.a));
    if (it.namePin && el.classList.toggle('twin', twins && (it.namePin === pa || it.namePin === pb)) !== !!it.twin) {
      it.twin = !it.twin;
      it.w = 0; // its width changed: measure it again when it is next placed
    }
  }
  if (joinTile && (joinTile.key !== key || !morph)) {
    const old = joinTile.m, el = morph && !key && !REDUCED && old.getElement();
    joinTile = null;
    if (morph && !key) pop(false);
    if (el) { el.classList.add('leaving'); setTimeout(() => old.remove(), 160); } else old.remove();
  }
  if (j && !joinTile) {
    const ia = spotIcon('base', j.a), ib = spotIcon('over', j.b), same = ia === ib;
    const html = same ? `<span><i>${ia}</i></span>` : `<span><i>${ia}</i><i>${ib}</i></span>`;
    const icon = L.divIcon({ className: 'lbl jointile' + (same ? ' same' : '') + (morph ? ' morph' : ''), html, iconSize: [0, 0] });
    joinTile = { key, m: L.marker([j.a.lat, j.a.lng], { interactive: false, keyboard: false, icon }).addTo(joinG) };
    if (morph) { burst([j.a.lat, j.a.lng], same); pop(true, same); }
  }
}
// Clicking the tile unsnaps the pair for good: the overlay slides its spot a little to the right, so
// the two show apart, and the pair goes on the list of those kept apart.
function tileHit(e) {
  const el = joinTile && joinTile.m.getElement(), r = el && el.firstChild.getBoundingClientRect();
  return !!r && e.clientX >= r.left - 3 && e.clientX <= r.right + 3 && e.clientY >= r.top - 3 && e.clientY <= r.bottom + 3;
}
const spotName = (role, s) => {
  const p = state.pins.find(x => x.city === state[role] && sameSpot(x, s));
  return p ? pinTitle(p) : first((s.label || '').trim() || 'that spot');
};
let drift = 0; // the slide's animation frame
function keepApart() {
  const j = joined();
  if (!j) return;
  const names = [spotName('base', j.a), spotName('over', j.b)], from = mapA.latLngToContainerPoint([j.a.lat, j.a.lng]);
  state.noSnap = [...state.noSnap, joinKey(j.a, j.b)];
  markJoined(true); // the tile shrinks away and the two markers come back
  const p0 = CRS.project(L.latLng(j.a)), p1 = CRS.project(mapA.containerPointToLatLng(from.add(L.point(36, 0)))), b = j.b;
  const place = k => {
    const ll = CRS.unproject(L.point(p0.x + (p1.x - p0.x) * k, p0.y + (p1.y - p0.y) * k));
    state.anchor = { a: { lat: ll.lat, lng: ll.lng }, b };
    syncSlaves();
    followOverlay();
    drawRings();
  };
  const finish = () => { place(1); relabel(); renderPlaces(); renderOptions(); save(); };
  cancelAnimationFrame(drift);
  if (REDUCED) finish();
  else {
    const t0 = performance.now();
    const step = t => { const u = Math.min(1, (t - t0) / 320); if (u < 1) { place(1 - Math.pow(1 - u, 3)); drift = requestAnimationFrame(step); } else finish(); };
    drift = requestAnimationFrame(step);
  }
  toast(names[0].toLowerCase() === names[1].toLowerCase() ? `The two ${names[0]} pins won't snap again. Map options can undo this.` : `${names[0]} and ${names[1]} won't snap again. Map options can undo this.`, 4200);
}
// The moment two spots snap: an outline of the tile spreads out from it and sparks in the two
// cities' colours fly off, each from its own city's side.
const fxG = L.layerGroup().addTo(mapT);
function burst(ll, same) {
  if (REDUCED) return;
  const [rx, ry] = same ? [18, 18] : [29, 17];
  let sparks = '';
  for (let i = 0; i < 12; i++) {
    const t = (i / 12) * 2 * Math.PI + (Math.random() - 0.5) * 0.4, x = Math.cos(t), y = Math.sin(t);
    const k = 1.55 + Math.random() * 0.6, size = (3.5 + Math.random() * 3).toFixed(1), side = (same ? x + y : x) < 0 ? 'a' : 'b';
    sparks += `<i class="${side}" style="--x0:${(x * rx).toFixed(1)}px;--y0:${(y * ry).toFixed(1)}px;--x1:${(x * rx * k).toFixed(1)}px;--y1:${(y * ry * k).toFixed(1)}px;--s:${size}px"></i>`;
  }
  const icon = L.divIcon({ className: 'lbl burst' + (same ? ' same' : ''), html: `<span></span>${sparks}`, iconSize: [0, 0] });
  const m = L.marker(ll, { interactive: false, keyboard: false, zIndexOffset: -1000, icon }).addTo(fxG);
  setTimeout(() => m.remove(), 900);
}
// And a pop to go with it, made on the spot with Web Audio: a quick rising tone over a short click
// (a little higher for two of the same icon). Letting go makes a softer, falling one. Browsers let a
// page make sound only once it has been pressed or typed in, which a drag is.
let audio = null;
function wakeAudio() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
  } catch (e) { audio = null; }
  return audio;
}
function pop(join, same) {
  const ac = wakeAudio();
  if (!ac || ac.state !== 'running') return;
  const t = ac.currentTime + 0.004, f = (join && same ? 1.25 : 1) * (0.95 + Math.random() * 0.1);
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime((join ? 300 : 720) * f, t);
  o.frequency.exponentialRampToValueAtTime((join ? 980 : 260) * f, t + (join ? 0.05 : 0.08));
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(join ? 0.32 : 0.12, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + (join ? 0.14 : 0.11));
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + 0.16);
  if (!join) return;
  const len = Math.ceil(ac.sampleRate * 0.018), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
  const n = ac.createBufferSource(), bp = ac.createBiquadFilter(), ng = ac.createGain();
  n.buffer = buf;
  bp.type = 'bandpass';
  bp.frequency.value = 2600;
  bp.Q.value = 1.1;
  ng.gain.value = 0.18;
  n.connect(bp).connect(ng).connect(ac.destination);
  n.start(t);
}
const CHIP_OFFS = [[0, 'u'], [0, 'd'], ['r', 0], ['l', 0], ['r', 'u'], ['l', 'u'], ['r', 'd'], ['l', 'd']];
function drawPlaces() {
  chipItems = [];
  chipsG.clearLayers();
  for (const role of ['base', 'over']) LAY[role].commute.g.clearLayers();
  const top = (role, html, cls, pt, opts) => addLabel(role, chipsG, html, cls, [pt], { map: mapT, conv: role === 'over', ...opts }, chipItems);
  // the card's eye hides them all on the map; the card still lists them
  const commutes = state.pois ? state.commutes : [], pins = state.pois ? state.pins : [];
  for (const c of commutes) {
    const role = roleOf(c.city);
    if (!role) continue;
    const lay = LAY[role], o = { renderer: lay.commute.r, interactive: false };
    if (c.route) {
      // The overlay's trip is dashed: it runs along its own city's streets, not the ones drawn underneath.
      const dash = c.route.straight ? '1 9' : role === 'over' ? '10 7' : null;
      L.polyline(c.route.coords, { ...o, color: '#fff', weight: 9.5, opacity: 0.96 }).addTo(lay.commute.g);
      L.polyline(c.route.coords, { ...o, color: ROUTE[role], weight: 4.5, dashArray: dash, lineCap: dash && !c.route.straight ? 'butt' : 'round' }).addTo(lay.commute.g);
    }
    for (const [end, letter] of [['from', 'A'], ['to', 'B']]) {
      if (c[end]) top(role, letter, 'end', [c[end].lng, c[end].lat], { rank: 10, fixed: true, spot: c[end] });
    }
    if (c.route) {
      const m = midpoint(c.route.coords);
      top(role, `<b>${esc(commuteTitle(c))}</b><br>${esc(routeText(c))}`, 'chip', [m[1], m[0]], { rank: 9, must: true, offs: CHIP_OFFS });
    }
  }
  for (const p of pins) {
    const role = roleOf(p.city);
    if (!role || p.lat == null) continue;
    top(role, PIN_ICONS[p.icon] || PIN_ICONS.pin, 'pinm', [p.lng, p.lat], { rank: 10, fixed: true, spot: p });
    if (pinTitle(p) !== 'New pin') top(role, `${esc(pinTitle(p))}<small>${city[p.city].code}</small>`, 'pinname', [p.lng, p.lat], { rank: 8, must: true, offs: [[0, 27], [0, -27], ['r', 0], ['l', 0]], namePin: p });
  }
  markJoined(); // first, so the names are measured with their city codes shown or hidden
  relabel();
}

// ---------- picking areas on the map ----------
// While a city's areas are being picked, each chosen place carries a wash of the city's colour and each
// other one a white veil, with no ring line across it. They lie in a pane of their own, over the fills
// and under the lines, and the redraws leave them alone. So a place cross-fades as it is picked or
// dropped, and all of them fade in as the picker opens and out as it closes, by Done or by Back.
const PICKING = { wash: 0.16, in: 200, out: 280 };
const VEIL = { color: '#b9bfc8', weight: 1, opacity: 1, fillColor: '#fff', fillOpacity: 0.85 };
// key → { layer, role, cid, part, at: the opacity it is going to, until: when it gets there, anim,
//         leaving: the timer that removes it once it has faded out }
const fading = new Map();
let fadingFor = null; // the role they were last laid out for
function addFading(key, role, geom, style, opacity) {
  dropFading(key);
  const lay = LAY[role].pick, layer = L.polygon(toLL(geom), { interactive: false, renderer: lay.r, ...style }).addTo(lay.g);
  layer.getElement().style.opacity = opacity;
  fading.set(key, { layer, role, cid: state[role], part: null, at: opacity, until: 0, anim: null, leaving: null });
  return fading.get(key);
}
// A whole city's places can change at once, so the style on screen is only read for one caught mid-fade.
function fadeTo(f, to, ms) {
  const el = f.layer.getElement(), now = performance.now();
  const from = now < f.until ? +getComputedStyle(el).opacity : f.at;
  if (f.anim) f.anim.cancel();
  el.style.opacity = f.at = to;
  f.until = now + ms;
  f.anim = REDUCED || !el.animate ? null : el.animate([{ opacity: from }, { opacity: to }], { duration: ms, easing: 'ease-out' });
}
function dropFading(key) {
  const f = fading.get(key);
  if (!f) return;
  clearTimeout(f.leaving);
  f.layer.remove();
  fading.delete(key);
}
function fadeAway(key) {
  const f = fading.get(key);
  if (f.leaving) return;
  if (REDUCED) { dropFading(key); return; }
  fadeTo(f, 0, PICKING.out);
  f.leaving = setTimeout(() => dropFading(key), PICKING.out);
}
// What a redraw swaps at once is kept for a moment as a copy that fades out, under the wash or veil coming in.
function fadeCopy(key, role, geom, style) {
  addFading(key, role, geom, style, 1).layer.bringToBack();
  fadeAway(key);
}
function syncPicking() {
  const opening = !!edit && fadingFor !== edit, want = new Map(), fill = edit ? fillOf(edit, false) : null;
  fadingFor = edit;
  if (edit) {
    const v = V[edit], c = v.c;
    for (const p of c.picks) {
      // a place cut by the ring is one shape while both of its halves are picked, or neither is
      const n = pickedOf(v, p), halves = n % p.ids.length > 0;
      const parts = halves ? p.ids.map(id => ({ id, ids: [id], geom: c.byId.get(id).geom, on: v.sel.has(id) })) : [{ id: p.id, ids: p.ids, geom: p.geom, on: n > 0 }];
      for (const part of parts) want.set(`${edit}|${c.id}|${part.on ? 'wash' : 'veil'}|${part.id}`, part);
    }
  }
  for (const [key, f] of [...fading]) {
    if (state[f.role] !== f.cid) { dropFading(key); continue; } // its city is no longer there
    if (want.has(key) || f.leaving) continue;
    // a place dropped while picking loses its fill in the redraw (closing the picker, the shape morphs by itself)
    if (fill && f.role === edit && f.part.on && !f.part.ids.some(id => V[edit].sel.has(id))) fadeCopy(key + '|was', edit, f.part.geom, { stroke: false, ...fill });
    fadeAway(key);
  }
  for (const [key, part] of want) {
    let f = fading.get(key);
    if (f && !f.leaving) continue;
    if (f) { clearTimeout(f.leaving); f.leaving = null; } // wanted again while fading out: back from where it is
    else {
      f = addFading(key, edit, part.geom, part.on ? { stroke: false, fillColor: COLORS[edit], fillOpacity: PICKING.wash } : VEIL, 0);
      f.part = part;
      // on the street map, a place left out was under the veil around the base city until the picker opened
      if (opening && !part.on && !fill) fadeCopy(key + '|was', edit, part.geom, OUTSIDE);
    }
    if (part.on) dropFading(key + '|was'); // its fill is back
    fadeTo(f, 1, PICKING.in);
  }
}

const drawnAs = { base: null, over: null }; // which city was last drawn in each role
function draw() {
  stage.className = (state.street ? 'street' : 'plain') + (edit ? ' editing' : '') + (pick ? ' picking' : '');
  hover.id = hover.layer = null;
  const swappedNow = !!drawnAs.base && state.base !== state.over && drawnAs.base === state.over && drawnAs.over === state.base;
  drawRole('base', swappedNow);
  drawRole('over', swappedNow);
  syncPicking();
  Object.assign(drawnAs, { base: state.base, over: state.over });
  updateTiles();
  drawRings();
  drawPlaces();
}

// ---------- panel: cities ----------
// Re-render a container while letting each segmented control's thumb slide from where it was
// (a control keeps its identity across renders through data-key).
function swapHtml(box, html) {
  const old = new Map();
  box.querySelectorAll('.seg[data-key]').forEach(seg => {
    const t = seg.querySelector('.thumb');
    if (t && t.style.opacity !== '0') old.set(seg.dataset.key, [t.style.width, t.style.transform, onIndex(seg)]);
  });
  box.innerHTML = html;
  box.querySelectorAll('.seg').forEach(seg => {
    placeThumb(seg, false); // measured with the words already where they end up
    const t = seg.querySelector('.thumb'), was = old.get(seg.dataset.key), now = [t.style.width, t.style.transform];
    if (!was || t.style.opacity === '0' || (was[0] === now[0] && was[1] === now[1])) return;
    t.style.transition = 'none';
    [t.style.width, t.style.transform] = was;
    t.getBoundingClientRect();
    t.style.transition = '';
    [t.style.width, t.style.transform] = now;
    foldLabels(seg, was[2]);
  });
}

// The statistic being compared: total area, built-up land, or residents.
const statOf = v => v[state.stat];
// ---------- the size glyph ----------
// The picture beside the equation, to true scale, always in the same 42px square so nothing beside it
// moves. Area and built-up land are two squares, the smaller city's solid in the corner of the larger's
// faint one; population is two people side by side, base on the left as in the cards, as large as fits.
// There is one figure per role, so its colour never changes: when the larger city changes (a swap
// included) the two cross, one growing and fading while the other shrinks and fills in.
// The glyph element outlives the panel's re-renders, so each change eases on from what is on screen.
const GLYPH_RGB = { base: '37, 99, 235', over: '234, 88, 12' };
const G = { size: 42, min: 4 / 42, gap: 4, personW: 32, personX: 5, personH: 41, even: 1.3 };
// A head waits until the shoulders have formed (headDelay) or stood up (headEnter), then pops on with a quick overshoot.
const GDUR = { move: 520, paint: 320, morph: 380, head: 360, headDelay: 260, headOut: 180, enter: 560, enterLag: 90, headEnter: 180, exit: 200 };
const POP = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
const corners = (top, bottom) => ({ borderTopLeftRadius: top, borderTopRightRadius: top, borderBottomRightRadius: bottom, borderBottomLeftRadius: bottom });
const SHAPE = { // each inside its figure's 42px box; a person is a head over rounded shoulders
  square: { body: { left: '0px', top: '0px', width: '42px', height: '42px', ...corners('8px 8px', '8px 8px') }, head: { scale: '0' },
            enter: 'translate(21px, 0px) scale(0.4) translate(-21px, 0px)', exit: 'translate(21px, 0px) scale(0.6) translate(-21px, 0px)' },
  person: { body: { left: '5px', top: '20px', width: '32px', height: '22px', ...corners('16px 15px', '7px 7px') }, head: { scale: '1' },
            enter: 'scale(1, 0)', exit: 'scale(1, 0.01)' }, // people stand up from the ground and sink back into it
};
const NO_HEAD = SHAPE.square.head; // heads grow and shrink with `scale`, a number: a transform to scale(0) would jump, not grow
const px = n => +n.toFixed(2) + 'px';
function glyphLayout(stat, bigRole, r) {
  const s = Math.max(G.min, Math.sqrt(1 / r)), smallRole = bigRole === 'base' ? 'over' : 'base', figs = {};
  if (stat !== 'pop') {
    if (r < G.even) { // about the same size: the squares meet, and stripes in both colours cover them
      figs[bigRole] = { t: 'translate(0px, 0px) scale(1)', solid: false, z: 1 };
      figs[smallRole] = { t: 'translate(0px, 0px) scale(1)', solid: true, z: 2 };
      return { shape: 'square', bigRole, figs, even: true };
    }
    const inset = Math.min(5, 21 * (1 - s));
    figs[bigRole] = { t: 'translate(0px, 0px) scale(1)', solid: false, z: 1 };
    figs[smallRole] = { t: `translate(${px(inset)}, ${px(-inset)}) scale(${+s.toFixed(4)})`, solid: true, z: 2 };
    return { shape: 'square', bigRole, figs };
  }
  // the larger person as big as fits beside the smaller one; the pair centred in the square
  const big = Math.min(1, (G.size - G.gap) / (G.personW * (1 + s))), k = { [bigRole]: big, [smallRole]: big * s };
  const lift = (G.size - G.personH * big) / 2;
  let x = (G.size - G.personW * (k.base + k.over) - G.gap) / 2;
  for (const role of ['base', 'over']) {
    figs[role] = { t: `translate(${px(x - G.personX * k[role])}, ${px(-lift)}) scale(${+k[role].toFixed(4)})`, solid: true, z: 1 };
    x += G.personW * k[role] + G.gap;
  }
  return { shape: 'person', bigRole, figs };
}
// Ease an element's style to `to` from wherever it is on screen now, mid-animation too.
function tween(el, to, ms, easing = SNAP, delay = 0) {
  const cs = getComputedStyle(el), from = {};
  for (const k in to) from[k] = cs[k];
  if (el.getAnimations) el.getAnimations().forEach(a => a.cancel());
  Object.assign(el.style, to);
  if (ms && !REDUCED && el.animate) el.animate([from, to], { duration: ms, easing, delay, fill: 'backwards' });
}
let glyphEl = null, glyphWas = null; // the glyph, and the layout it last moved to (null while hidden)
function glyphNode() {
  if (!glyphEl) {
    glyphEl = document.createElement('span');
    glyphEl.className = 'glyph';
    glyphEl.innerHTML = ['base', 'over'].map(role => `<span class="fig ${role}"><i class="bd"></i><i class="hd"></i></span>`).join('') + '<i class="even"></i>';
  }
  return glyphEl;
}
// lay: glyphLayout(), or null for nothing to compare; tip: what it shows, in words.
function drawGlyph(lay, tip, animate) {
  const box = glyphNode(), was = glyphWas, d = animate ? GDUR : {};
  glyphWas = lay;
  if (lay) { box.setAttribute('role', 'img'); box.setAttribute('aria-label', tip); box.dataset.tip = tip; box.removeAttribute('aria-hidden'); }
  else { box.removeAttribute('role'); box.removeAttribute('aria-label'); delete box.dataset.tip; box.setAttribute('aria-hidden', 'true'); }
  if (JSON.stringify(lay) === JSON.stringify(was)) return; // nothing moved: leave any change in flight alone
  for (const role of ['base', 'over']) {
    const f = box.querySelector('.fig.' + role), bd = f.firstChild, hd = f.lastChild;
    if (!lay) { // both shrink away together, a person's head just ahead of the shoulders
      const person = was.shape === 'person';
      if (person) tween(hd, NO_HEAD, d.headOut, 'ease-in');
      tween(f, { transform: `${was.figs[role].t} ${SHAPE[was.shape].exit}`, opacity: '0' }, d.exit, 'ease-in', person && d.headOut ? d.headOut * 0.4 : 0);
      continue;
    }
    const t = lay.figs[role], line = `rgb(${GLYPH_RGB[role]})`, shape = SHAPE[lay.shape];
    const paint = { backgroundColor: t.solid ? line : `rgba(${GLYPH_RGB[role]}, 0.14)`, borderColor: line };
    f.style.zIndex = t.z;
    if (!was) { // the larger city's figure arrives first, the smaller one just after
      const lag = role === lay.bigRole ? 0 : d.enterLag || 0;
      tween(bd, { ...shape.body, ...paint }, 0);
      tween(hd, { ...NO_HEAD, ...paint }, 0);
      tween(hd, shape.head, d.head, POP, lag + d.headEnter); // a person's head pops on once the shoulders are up
      if (f.getAnimations) f.getAnimations().forEach(a => a.cancel());
      Object.assign(f.style, { transform: t.t, opacity: '1' });
      if (d.enter && !REDUCED && f.animate) f.animate([{ transform: `${t.t} ${shape.enter}`, opacity: 0 }, { transform: t.t, opacity: 1 }], { duration: d.enter, easing: SPRING, delay: lag, fill: 'backwards' });
      continue;
    }
    if (was.shape === lay.shape) {
      tween(bd, { ...shape.body, ...paint }, d.paint, 'ease');
      tween(hd, { ...shape.head, ...paint }, d.paint, 'ease');
    } else if (lay.shape === 'person') { // the sides draw in to shoulders; a beat later the head pops on
      tween(bd, { ...shape.body, ...paint }, d.morph, SNAP);
      tween(hd, { ...shape.head, ...paint }, d.head, POP, d.headDelay);
    } else { // the head sinks first, then the shoulders square off
      tween(hd, { ...shape.head, ...paint }, d.headOut, 'ease-in');
      tween(bd, { ...shape.body, ...paint }, d.morph, SNAP, d.headOut && d.headOut * 0.4);
    }
    tween(f, { transform: t.t, opacity: '1' }, d.move, SPRING);
  }
  // The striped square of two nearly equal cities lies over both figures. It fades in once the squares
  // have met (from people, once they have squared off) and fades out before they part or fold into people.
  const ev = box.querySelector('.even'), on = !!(lay && lay.even), wasOn = !!(was && was.even);
  if (!lay) { if (wasOn) tween(ev, { transform: SHAPE.square.exit, opacity: '0' }, d.exit, 'ease-in'); }
  else if (!was) {
    if (ev.getAnimations) ev.getAnimations().forEach(a => a.cancel());
    Object.assign(ev.style, { transform: 'none', opacity: on ? '1' : '0' });
    if (on && d.enter && !REDUCED && ev.animate) ev.animate([{ transform: SHAPE.square.enter, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: d.enter, easing: SPRING, delay: d.enterLag, fill: 'backwards' });
  } else if (on !== wasOn) {
    if (on) tween(ev, { transform: 'none', opacity: '1' }, d.paint, 'ease-out', was.shape === 'person' ? d.headOut + d.morph * 0.5 : d.move * 0.25);
    else tween(ev, { transform: 'none', opacity: '0' }, d.headOut, 'ease-in');
  }
}
// The city list is grouped by country, countries and their cities each in alphabetical order.
const BY_COUNTRY = (() => {
  const m = new Map();
  for (const c of Object.values(city).sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name))) {
    if (!m.has(c.country)) m.set(c.country, []);
    m.get(c.country).push(c);
  }
  return [...m];
})();
const cityOptions = sel => BY_COUNTRY.map(([country, cs]) => `<optgroup label="${country}">${cs.map(o => `<option value="${o.id}" ${o.id === sel ? 'selected' : ''}>${o.name}</option>`).join('')}</optgroup>`).join('');
let shown = null;
function renderCities() {
  const a = V.base, b = V.over;
  // On a swap the two cards trade places and carry their numbers and labels with them; on any other
  // change each card stays where it is and only what is written in it transitions.
  const swapped = !!shown && shown.base === state.over && shown.over === state.base;
  const keyOf = role => (swapped ? (role === 'base' ? 'over' : 'base') : role);
  if (swapped) {
    for (const m of [figs, lastText, lastCount]) for (const k of ['km', 'current', 'name', 'preset']) {
      const x = m.get(k + '-base'), y = m.get(k + '-over');
      m.set(k + '-base', y);
      m.set(k + '-over', x);
    }
  }
  shown = { base: state.base, over: state.over };
  const card = role => {
    const v = V[role], c = v.c, s = selState(c.id), custom = s.preset === 'custom';
    const current = custom ? `Custom, ${v.eff.length} ${v.eff.length === 1 ? 'area' : 'areas'}` : c.presets.find(p => p.id === s.preset).label;
    const pop = state.stat === 'pop';
    return `<div class="city ${role}" data-role="${role}" data-flip="card-${keyOf(role)}">
      <div class="city-top"><span class="role-ic" role="img" aria-label="${ROLE_NAME[role]}" data-tip="${ROLE_TIP[role]}">${ICON[role]}</span>
        <select class="sel name" data-act="city" aria-label="${ROLE_NAME[role]} city">${cityOptions(c.id)}</select>
        ${pickable(c.id) ? `<div class="seg icons" data-key="preset-${keyOf(role)}" role="group" aria-label="What counts as ${c.name}">
          ${hasAreas(c.id) ? `<button data-act="edit" class="${custom ? 'on' : ''}" data-tip="Pick areas yourself" aria-label="Pick areas yourself">${ICON.edit}</button>` : ''}
          ${c.presets.map((p, i) => `<button data-act="preset" data-preset="${p.id}" class="${s.preset === p.id ? 'on' : ''}" data-tip="${esc(p.label)}" aria-label="${esc(p.label)}">${extentIcon(i, c.presets.length)}</button>`).join('')}</div>` : ''}</div>
      <div class="city-sub">
        <span class="current" data-tip="${esc(current)}">${esc(current)}</span>
        <span class="km"${pop ? ` data-tip="${esc(c.popNote)}"` : ''}>${sizeFig('km-' + role, v, u => `<small>${esc(u)}</small>`)}</span></div>
    </div>`;
  };
  let eq = '<span class="note">Nothing to compare yet.</span>', lay = null, tip = '', r = 0;
  if (statOf(a) > 0 && statOf(b) > 0) {
    const [big, small] = statOf(a) >= statOf(b) ? [a, b] : [b, a], smallRole = big === a ? 'over' : 'base', bigRole = big === a ? 'base' : 'over';
    r = statOf(big) / statOf(small);
    lay = glyphLayout(state.stat, bigRole, r);
    tip = state.stat === 'pop' ? `${small.c.name}'s population beside ${big.c.name}'s, to scale`
      : lay.even ? `${big.c.name} and ${small.c.name}, nearly the same size` : `${small.c.name} inside ${big.c.name}, drawn to scale`;
    eq = `<b class="${bigRole}" data-flip="eq-${bigRole}">${big.c.name}</b> ${r < 1.05 ? '≈' : `= <strong>${figure('ratio', 'ratio', r, '×')}</strong>`} <b class="${smallRole}" data-flip="eq-${smallRole}">${small.c.name}</b>`;
  }
  setSeg($('#stat-seg'), btn => btn.dataset.stat === state.stat);
  const panel = $('#panel'), seen = !!$('#cities').dataset.seen, h0 = seen ? panel.offsetHeight : 0; // no growing-in on first load
  // A card whose new city has no slider lets the old one fade out where it stood (a swap carries it along instead).
  const oldSeg = {};
  if (!swapped) for (const role of ['base', 'over']) {
    const seg = $(`#cities .city.${role} .seg`);
    if (seg) oldSeg[role] = { seg, top: seg.offsetTop };
  }
  // the two names are keyed by role, so when the larger city changes they trade places
  flip($('#cities'), () => {
    swapHtml($('#cities'), `<div class="hero"><span class="glyph-slot"></span><div class="eq">${eq}</div></div>
    <div class="pair">${card('base')}<div class="divider"><button class="swap" data-act="swap" aria-label="Swap base and overlay" data-tip="Swap base and overlay">${ICON.swap}</button></div>${card('over')}</div>`);
    $('#cities .glyph-slot').replaceWith(glyphNode()); // the same glyph as before, still where it was
    mountFigures($('#cities')); // the figures roll from what they showed
  });
  drawGlyph(lay, tip, seen);
  grow(panel, h0);

  // texts cross-fade, slider items come and go (the figures roll in mountFigures)
  for (const role of ['base', 'over']) {
    const el = $(`#cities .city.${role}`), seg = el.querySelector('.seg'), was = oldSeg[role];
    el.dataset.flip = 'card-' + role; // back to plain keys after a swap
    if (seg) seg.dataset.key = 'preset-' + role;
    if (!REDUCED && !swapped && seen && !seg !== !was) {
      if (seg) play(seg, [{ opacity: 0, transform: 'scale(0.85)' }, { opacity: 1, transform: 'none' }], 300);
      else {
        const ghost = was.seg;
        ghost.inert = true;
        ghost.classList.add('leaving');
        ghost.style.top = was.top + 'px';
        el.querySelector('.city-top').appendChild(ghost);
        play(ghost, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.85)' }], 200, 'ease-in');
        setTimeout(() => ghost.remove(), 190);
      }
    }
    swapText(el.querySelector('.sel.name'), 'name-' + role, V[role].c.name);
    swapText(el.querySelector('.current'), 'current-' + role);
    if (seg) segItems(seg, 'preset-' + role); else lastCount.delete('preset-' + role);
  }
}
$('#stat-seg').addEventListener('click', e => {
  const b = e.target.closest('button[data-stat]');
  if (b) { state.stat = b.dataset.stat; update(); }
});

function setCustom(cid, ids) { state.sel[cid] = { preset: 'custom', ids: [...ids] }; }
// How much of a pickable place is chosen: none, some (one half of a split one, as a preset leaves it) or all.
const pickedOf = (v, p) => p.ids.filter(id => v.sel.has(id)).length;
const pickedAll = (v, p) => pickedOf(v, p) === p.ids.length;
// A place is added or removed whole: both halves of one cut by the ring go together.
function togglePick(role, p, on) {
  const v = V[role], ids = new Set(v.sel);
  if (on === undefined) on = !pickedAll(v, p);
  for (const id of p.ids) if (on) ids.add(id); else ids.delete(id);
  setCustom(v.c.id, ids);
  update();
}

$('#cities').addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.act !== 'city') return;
  const role = t.closest('.city').dataset.role, other = role === 'base' ? 'over' : 'base';
  if (t.value === state[other]) state[other] = state[role];
  state[role] = t.value;
  resetAnchor();
  update();
  fitAll();
});
$('#cities').addEventListener('click', e => {
  const t = e.target.closest('button[data-act]');
  if (!t) return;
  const act = t.dataset.act;
  if (act === 'swap') {
    [state.base, state.over] = [state.over, state.base];
    resetAnchor();
    update();
    fitAll();
  } else if (act === 'preset') {
    state.sel[state[t.closest('.city').dataset.role]] = { preset: t.dataset.preset };
    update();
    fitAll();
  } else if (act === 'edit') {
    const role = t.closest('.city').dataset.role, cid = state[role];
    pickerWas = { cid, sel: state.sel[cid] ? JSON.parse(JSON.stringify(state.sel[cid])) : null, cam: state.cam };
    edit = role;
    setPick(null);
    fitCity(edit);
  }
});

// ---------- panel: area picker ----------
let pickerKey = null;
function renderPicker() {
  const v = V[edit], c = v.c, key = edit + ':' + c.id + ':' + (state.stat === 'pop'), pop = state.stat === 'pop';
  if (pickerKey !== key) {
    pickerKey = key;
    const groups = new Map();
    for (const p of c.picks) {
      const g = c.listGroup ? c.listGroup(p) : '';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(p);
    }
    const row = p => `<label class="unit" data-name="${esc(c.unitText(p).toLowerCase())}"><input type="checkbox" data-act="unit" data-id="${p.id}"><span>${esc(c.unitText(p))}</span><small>${pop ? fmtPop(p.pop) : fmtKm2(p.area)}</small></label>`;
    let list = '';
    for (const [g, us] of groups) {
      const full = us.filter(p => pickedAll(v, p)).length, some = us.some(p => pickedOf(v, p) > 0); // partly chosen groups start open
      list += g
        ? `<details class="grp" ${some && full < us.length ? 'open' : ''}><summary><input type="checkbox" data-act="grp" aria-label="All of ${esc(g)}"><span>${esc(g)}</span><i></i></summary>${us.map(row).join('')}</details>`
        : us.map(row).join('');
    }
    $('#picker').className = 'drawer open ' + edit;
    $('#picker').innerHTML = `
      <div class="picker-head">
        <button class="icon-btn" data-act="cancel" aria-label="Back without keeping changes" data-tip="Back without keeping changes">${ICON.back}</button>
        <div><h2><span class="role-ic" role="img" aria-label="${ROLE_NAME[edit]}" data-tip="${ROLE_TIP[edit]}">${ICON[edit]}</span>What counts as ${c.name}</h2><p>Tick areas here or click them on the map.</p></div>
      </div>
      <div class="picker-tools">
        <input type="search" id="unit-filter" class="field" placeholder="Filter areas" aria-label="Filter areas">
        <button class="btn sm" data-act="all">All</button><button class="btn sm" data-act="none">None</button>
      </div>
      <div class="units">${list}</div>
      <div class="picker-foot"><span></span><button class="btn primary" data-act="done">Done</button></div>`;
  }
  const box = $('#picker');
  box.querySelectorAll('input[data-act="unit"]').forEach(i => {
    const p = c.pickById.get(i.dataset.id), n = pickedOf(v, p);
    i.checked = n === p.ids.length;
    i.indeterminate = n > 0 && !i.checked;
  });
  box.querySelectorAll('details.grp').forEach(d => {
    const boxes = [...d.querySelectorAll('input[data-act="unit"]')], n = boxes.filter(i => i.checked).length, g = d.querySelector('input[data-act="grp"]');
    g.checked = n === boxes.length;
    g.indeterminate = !g.checked && boxes.some(i => i.checked || i.indeterminate);
    d.querySelector('summary i').textContent = `${n}/${boxes.length}`;
  });
  box.querySelector('.picker-foot span').innerHTML = `<b>${v.eff.length} ${v.eff.length === 1 ? 'area' : 'areas'}</b> · ${pop ? fmtPop(v.pop) + ' people' : fmtKm2(v.area)}`;
}
// Show the whole city being picked from, not just its current selection.
function fitCity(role, animate = true) {
  const b = V[role].c.bbox;
  fitTo(role === 'over' ? overBounds(b) : L.latLngBounds([[b[1], b[0]], [b[3], b[2]]]), animate);
}
// Done keeps the picked areas; Back and Esc put back the selection the picker started from.
function closePicker(keep) {
  if (!keep && pickerWas) {
    if (pickerWas.sel) state.sel[pickerWas.cid] = pickerWas.sel; else delete state.sel[pickerWas.cid];
  }
  pickerWas = null;
  edit = null;
  pickerKey = null;
  update();
  fitAll();
}
$('#picker').addEventListener('change', e => {
  const t = e.target;
  const c = V[edit].c;
  if (t.dataset.act === 'unit') togglePick(edit, c.pickById.get(t.dataset.id), t.checked);
  if (t.dataset.act === 'grp') {
    const ids = new Set(V[edit].sel);
    t.closest('details').querySelectorAll('input[data-act="unit"]').forEach(i => {
      for (const id of c.pickById.get(i.dataset.id).ids) if (t.checked) ids.add(id); else ids.delete(id);
    });
    setCustom(V[edit].c.id, ids);
    update();
  }
});
$('#picker').addEventListener('click', e => {
  const t = e.target.closest('button[data-act]');
  if (!t) return;
  if (t.dataset.act === 'done' || t.dataset.act === 'cancel') { closePicker(t.dataset.act === 'done'); return; }
  setCustom(V[edit].c.id, t.dataset.act === 'all' ? V[edit].c.units.map(u => u.id) : []);
  update();
});
$('#picker').addEventListener('input', e => {
  if (e.target.id !== 'unit-filter') return;
  const q = e.target.value.trim().toLowerCase();
  $$('#picker .unit').forEach(l => { l.hidden = !!q && !l.dataset.name.includes(q); });
  $$('#picker details.grp').forEach(d => {
    d.hidden = !d.querySelector('.unit:not([hidden])');
    if (q) d.open = true;
  });
});

// ---------- toolbar and options ----------
// Shared-layout pill, as Framer Motion's layoutId gives you in React: each segmented control has
// one thumb that springs from the old option to the new one instead of the highlight jumping.
function placeThumb(seg, animate) {
  let thumb = seg.querySelector('.thumb');
  if (!thumb) { thumb = document.createElement('span'); thumb.className = 'thumb'; seg.prepend(thumb); animate = false; }
  const on = seg.querySelector('button.on');
  thumb.style.opacity = on ? 1 : 0;
  if (!on || !on.offsetWidth) return;
  if (!animate) thumb.style.transition = 'none';
  thumb.style.width = on.offsetWidth + 'px';
  thumb.style.transform = `translateX(${on.offsetLeft}px)`;
  if (!animate) { thumb.getBoundingClientRect(); thumb.style.transition = ''; }
}
function setSeg(seg, match, animate = true) {
  const was = onIndex(seg);
  seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', match(b)));
  placeThumb(seg, animate);
  if (animate) foldLabels(seg, was);
}
const onIndex = seg => [...seg.querySelectorAll('button')].findIndex(b => b.classList.contains('on'));
// A labeled control (.seg.labeled) shows the words of the chosen option only. When the choice moves,
// the new option's words open out and the old one's fold away, on the thumb's own timing, so the
// buttons and everything after them in the row move with the thumb instead of jumping.
function foldLabels(seg, was) {
  seg.querySelectorAll('button').forEach((b, i) => {
    const l = b.querySelector('.seg-txt'), on = b.classList.contains('on');
    if (!l || on === (i === was)) return;
    const open = { width: l.scrollWidth + 'px', marginLeft: '6px', opacity: 1 }, shut = { width: '0px', marginLeft: '0px', opacity: 0 };
    play(l, on ? [shut, open] : [open, shut], 280, 'cubic-bezier(0.34, 1.3, 0.64, 1)'); // as .seg .thumb in style.css
  });
}
window.addEventListener('resize', () => $$('.seg').forEach(seg => placeThumb(seg, false)));

function renderToolbar() {
  renderCompass();
  const lock = $('#zlock');
  lock.classList.toggle('on', !!state.lock);
  lock.setAttribute('aria-pressed', !!state.lock);
  lock.dataset.tip = state.lock ? 'Overlay locked: dragging moves the map. Click to unlock.' : 'Lock the overlay, so dragging moves the map';
  lock.innerHTML = state.lock ? ICON.lock : ICON.unlock;
  setSeg($('#detail-seg'), b => b.dataset.detail === state.detail);
  setSeg($('#street-seg'), b => (b.dataset.street === '1') === state.street);
}
$('#detail-seg').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) { state.detail = b.dataset.detail; update(); }
});
$('#street-seg').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) { state.street = b.dataset.street === '1'; update(); }
});

function renderOptions() {
  const sw = (k, text) => `<label class="opt"><span>${text}</span><input type="checkbox" class="sw" data-opt="${k}" ${state[k] ? 'checked' : ''}></label>`;
  $('#opts').innerHTML =
    `<label class="opt"><span>Overlay fill</span><input type="range" min="0" max="70" value="${Math.round(state.fill * 100)}" data-opt="fill"></label>`
    + (state.street ? `<label class="opt"><span>Street map style</span><select class="sel" data-opt="style">${Object.entries(TILES).map(([k, t]) => `<option value="${k}" ${state.style === k ? 'selected' : ''}>${t.label}</option>`).join('')}</select></label>` : '')
    + sw('snap', 'Snap pins together when dragging')
    + (state.snap && state.noSnap.length ? `<div class="opt"><span>${state.noSnap.length === 1 ? 'One pair' : state.noSnap.length + ' pairs'} kept apart</span><button class="btn sm" data-act="resnap">Allow again</button></div>` : '');
}
$('#opts').addEventListener('input', e => {
  const t = e.target, k = t.dataset.opt;
  if (!k) return;
  if (k === 'fill') { state.fill = t.value / 100; drawRole('over'); relabel(); save(); return; }
  state[k] = t.type === 'checkbox' ? t.checked : t.value;
  update();
});
$('#opts').addEventListener('click', e => {
  if (e.target.closest('button[data-act="resnap"]')) { state.noSnap = []; renderOptions(); save(); }
});
// Where the data comes from: folded away behind the i in the popover's corner, which opens it under
// the options. Made here rather than in the page, so a cached copy of the page gets it too.
$('#opts-pop h2').insertAdjacentHTML('afterend', `<button id="opts-info" class="icon-btn" aria-label="Data sources" data-tip="Data sources" aria-expanded="false" aria-controls="opts-note">${ICON.info}</button>`);
$('#opts-pop').insertAdjacentHTML('beforeend', '<div id="opts-note"><div><p class="note">Routes come from OSRM (car, bike, walking; no public transport). Address search uses Photon and OpenStreetMap Nominatim. Boundaries: Geoportal Berlin, Stadt Wien (data.wien.gv.at), City of Vancouver, Jerusalem Transportation Master Plan Team (neighbourhoods), OCHA and Bimkom (the 1949 Green Line), OpenStreetMap contributors.</p></div></div>');
function toggleSources(show = !$('#opts-note').classList.contains('open')) {
  const btn = $('#opts-info'), note = $('#opts-note'), pop = $('#opts-pop');
  note.classList.toggle('open', show);
  btn.classList.toggle('on', show);
  btn.setAttribute('aria-expanded', show);
  if (!show) return;
  lowerSheet(); // it is down already unless it came back up under the open popover
  // on a short screen the popover scrolls: once the note has opened, bring it into view
  const reveal = () => { if (note.classList.contains('open')) pop.scrollTo({ top: pop.scrollHeight, behavior: REDUCED ? 'auto' : 'smooth' }); };
  if (REDUCED) reveal(); else note.addEventListener('transitionend', reveal, { once: true });
}
$('#opts-info').addEventListener('click', () => toggleSources());

// ---------- commutes and pins: listed in a card that grows out of the plus, added and edited in a dialog ----------
const commuteById = id => state.commutes.find(c => c.id === id);
const pinById = id => state.pins.find(p => p.id === id);
const itemById = id => commuteById(id) || pinById(id);
const done = c => c.from && c.to;
const fmtMin = m => (m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.round(m)} min`);
const crowKm = c => distKm([c.from.lng, c.from.lat], [c.to.lng, c.to.lat]);
const routeText = c => (c.route.straight ? `${crowKm(c).toFixed(1)} km` : `${c.route.km.toFixed(1)} km · ${fmtMin(c.route.min)}`);
const first = label => label.split(',')[0];
const commuteTitle = c => c.name || (done(c) ? `${first(c.from.label)} to ${first(c.to.label)}` : 'New commute');
const pinTitle = p => p.name || (p.label ? first(p.label) : 'New pin');
const titleOf = x => (x.icon ? pinTitle(x) : commuteTitle(x));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
// { isNew, data, keep }: the commute or pin open in the dialog. Nothing is stored until Done, not even a
// pin turned into a commute. keep holds what the other kind had (a pin's icon; a commute's mode and
// destination), so turning it back brings that back.
let draft = null;
const cur = () => draft && draft.data;

function summary(c) {
  if (!done(c)) return '';
  if (!c.route) return '<span>Finding a route…</span>';
  if (c.route.straight) return `<b>${crowKm(c).toFixed(1)} km</b><span>in a straight line${c.route.failed ? ', routing unavailable' : ''}</span>`;
  return `<b>${c.route.km.toFixed(1)} km</b><span>${fmtMin(c.route.min)} ${MODE_BY[c.mode]}</span><span class="sub">${crowKm(c).toFixed(1)} km straight</span>`;
}

// The list holds what belongs to the two cities on screen. Items saved for other cities stay
// stored and come back when that city is shown again.
// A pin's row has a button on its right, shown on hover, for distance rings around it. One pin at a
// time has them.
function rowHtml(x) {
  const pin = !!x.icon;
  return `<div class="item-row ${roleOf(x.city)}" data-flip="${x.id}">
      <button class="item-open" data-id="${x.id}"><span class="badge">${pin ? PIN_ICONS[x.icon] || PIN_ICONS.pin : ICON.route}</span>
      <span class="item-main"><b>${esc(titleOf(x))}</b><small>${city[x.city].name}${pin ? (x.name && x.label ? ', ' + esc(first(x.label)) : '') : x.route ? ' · ' + esc(routeText(x)) : ''}</small></span></button>
      ${pin ? `<button class="ring-btn" data-ring="${x.id}" aria-label="Distance rings around ${esc(pinTitle(x))}">${ICON.rings}</button>` : ''}</div>`;
}
function syncRingButtons() {
  for (const b of document.querySelectorAll('#items button.ring-btn')) {
    const on = state.pois && b.dataset.ring === state.ringPin; // hidden with the pins: the button then brings both back
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
    b.dataset.tip = on ? 'Hide distance rings' : 'Show distance rings';
  }
}
function toggleRings(id) {
  state.ringPin = state.pois && state.ringPin === id ? null : id; // picking one pin drops the rings of any other
  if (!state.pois) { state.pois = true; drawPlaces(); } // rings go around a pin that shows
  syncPois();
  drawRings();
  save();
}
// The eye in the card's header takes the pins and commutes off the map and puts them back; the card
// keeps listing them, a little fainter. While they are hidden the overlay does not snap to them, and
// saving one, or asking for a pin's rings, brings them all back.
function syncPois() {
  const b = $('#poi-btn'), on = !!state.pois;
  if (b.dataset.on !== String(on)) b.innerHTML = on ? ICON.eye : ICON.eyeOff;
  b.dataset.on = on;
  b.setAttribute('aria-pressed', on);
  b.dataset.tip = on ? 'Hide them on the map' : 'Show them on the map';
  $('#places').classList.toggle('poi-off', !on);
  syncRingButtons();
}
$('#poi-btn').addEventListener('click', e => {
  const b = e.currentTarget;
  state.pois = !state.pois;
  syncPois();
  play(b.firstChild, [{ transform: 'scale(0.5)', opacity: 0 }, { transform: 'none', opacity: 1 }], 260);
  if (b.matches(':hover, :focus-visible')) showTip(b); // the tip now says what a second click does
  drawRings();
  drawPlaces();
  save();
});
// The card is one surface that changes shape, the way Framer Motion's layout animations work: the
// plus stays put in its corner and the card grows out of it. Its width and corners spring from the
// old shape to the new one. A part that arrives (the list) opens to its height and fades in; a part that leaves fades out and closes, and stays laid out until it is gone, so nothing under it
// jumps. The header's title, count and chevron fade in and out the same way. A change that comes in
// the middle of a morph carries on from wherever the card is.
let morphAnims = [], morphRun = 0;
function morph(box, change) {
  const shown = el => el.getClientRects().length > 0;
  const opacity = el => +getComputedStyle(el).opacity;
  const parts = [...box.querySelectorAll('[data-part]')], fades = [...box.querySelectorAll('[data-fade]')];
  const w0 = box.getBoundingClientRect().width, r0 = getComputedStyle(box).borderTopLeftRadius;
  const h0 = parts.map(p => (shown(p) ? p.getBoundingClientRect().height : 0));
  const in0 = parts.map(p => (shown(p) && p.firstElementChild ? opacity(p.firstElementChild) : 0));
  const f0 = fades.map(f => (shown(f) ? opacity(f) : 0));
  for (const a of morphAnims) a.cancel();
  morphAnims = [];
  box.querySelectorAll('.stay').forEach(el => el.classList.remove('stay'));
  box.classList.remove('morphing');
  change();
  if (!box.dataset.seen) { box.dataset.seen = '1'; return; } // nothing animates on first load
  if (REDUCED || !box.animate || document.hidden) return;
  // fill both: a delayed part waits in its first frame, and a finished one holds its last until cleanup
  const run = (el, frames, opts) => morphAnims.push(el.animate(frames, { duration: SPRING_MS, easing: SPRING, fill: 'both', ...opts }));
  const w1 = box.getBoundingClientRect().width, r1 = getComputedStyle(box).borderTopLeftRadius;
  if (Math.abs(w1 - w0) > 0.5 || r0 !== r1) run(box, { width: [w0 + 'px', w1 + 'px'], borderRadius: [r0, r1] });
  parts.forEach((p, i) => {
    const on = shown(p), inner = p.firstElementChild, h1 = on ? p.getBoundingClientRect().height : 0;
    if (!on && h0[i]) p.classList.add('stay');
    if (Math.abs(h1 - h0[i]) > 0.5) run(p, { height: [h0[i] + 'px', h1 + 'px'] });
    if (!inner || in0[i] === +on) return;
    if (!on) run(inner, { opacity: [in0[i], 0] }, { duration: 150, easing: 'ease-in' }); // exits are quicker than entrances
    else if (!h0[i]) run(inner, { opacity: [0, 1], transform: ['translateY(-6px)', 'none'] }, { duration: 320, delay: 70, easing: SNAP });
    else run(inner, { opacity: [in0[i], 1] }, { duration: 200, easing: SNAP });
  });
  fades.forEach((f, i) => {
    const on = shown(f);
    if (f0[i] === +on) return;
    if (!on) { f.classList.add('stay'); run(f, { opacity: [f0[i], 0] }, { duration: 140, easing: 'ease-in' }); }
    else run(f, { opacity: [f0[i], 1] }, { duration: 260, delay: f0[i] ? 0 : 90, easing: 'ease-out' });
  });
  if (!morphAnims.length) return;
  const id = ++morphRun;
  box.classList.add('morphing'); // the list does not show a scroll bar while its height springs
  Promise.all(morphAnims.map(a => a.finished)).then(() => {
    if (id !== morphRun) return;
    box.querySelectorAll('.stay').forEach(el => el.classList.remove('stay'));
    box.classList.remove('morphing');
    for (const a of morphAnims) a.cancel();
    morphAnims = [];
  }, () => {}); // cancelled: a newer morph has taken over
}

// With nothing listed for the two cities, the card is a pill: the list's icon and the plus. The plus
// opens the dialog on a new pin (which it can turn into a commute); the first one saved opens the
// card into the list.
let placesSig = '';
function renderPlaces() {
  const order = x => (roleOf(x.city) === 'base' ? 0 : 1); // same order as the city cards
  const rows = [...state.commutes, ...state.pins].filter(x => roleOf(x.city)).sort((x, y) => order(x) - order(y)); // others stay stored
  const empty = !rows.length, unfolded = placesOpen(), items = rows.map(rowHtml).join('');
  const sig = [empty, unfolded, items].join('\n');
  syncPois();
  if (sig === placesSig) return; // called after every change and drag; most leave the card as it is
  const box = $('#places'), body = $('#places-body'), head = $('#places-head'), listWas = body.getClientRects().length > 0;
  morph(box, () => {
    box.classList.toggle('empty', empty);
    box.classList.toggle('collapsed', !unfolded);
    body.hidden = empty || !unfolded;
    // with nothing to fold, the header is a second way to add one
    if (empty) { head.removeAttribute('aria-expanded'); head.setAttribute('aria-haspopup', 'dialog'); head.setAttribute('aria-label', 'Points of interest: add a pin or a commute'); }
    else { head.setAttribute('aria-expanded', unfolded); head.removeAttribute('aria-haspopup'); head.removeAttribute('aria-label'); }
    if (empty) head.dataset.tip = 'Points of interest: the pins and commutes you add'; else delete head.dataset.tip;
    const render = () => { $('#items').innerHTML = items; syncRingButtons(); };
    if (listWas && !body.hidden) flip($('#items'), render); // rows already in view move to their new places
    else { render(); $('#items').dataset.seen = '1'; } // the list fades in as a whole
  });
  placesSig = sig;
}

// The list can be folded to its header; on small screens it starts folded so the map stays clear.
const placesOpen = () => (state.placesOpen == null ? !matchMedia('(max-width: 760px)').matches : state.placesOpen);
$('#places-head').addEventListener('click', e => {
  if ($('#places').classList.contains('empty')) { addItem(e.currentTarget); return; }
  state.placesOpen = !placesOpen();
  renderPlaces();
  save();
});

// Browsers offer their own saved-address and name suggestions on fields that look like a form's.
// These attributes, and wording that avoids "address" and "name", keep that out of the way.
const NOFILL = 'autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" data-bwignore="true"';
const citySeg = x => `<div class="seg" data-key="city" data-k="city" role="group" aria-label="City">${['base', 'over'].map(r => `<button data-act="city" data-city="${state[r]}" class="${x.city === state[r] ? 'on' : ''}"><span class="dot ${r}"></span>${city[state[r]].name}</button>`).join('')}</div>`;
// key and drop are for the dialog's reshaping: key names the slot the field holds (data-k), and
// drop adds the button that removes a commute's destination.
function placeField(x, kind, value, hint, mark, key, drop) {
  return `<div class="end${drop ? ' drop' : ''}" data-k="${key}" data-xf>${mark}
      <input type="search" class="field ${mark ? '' : 'bare'}" data-place="${kind}" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="suggest" placeholder="${hint}" aria-label="${hint}" value="${esc(value)}" title="${esc(value)}" ${NOFILL}>
      ${drop ? `<button class="icon-btn drop-x" data-act="to-pin" aria-label="Remove the destination" data-tip="Remove the destination: back to a pin">${ICON.x}</button>` : ''}
      <button class="icon-btn" data-act="pick" data-place="${kind}" aria-label="Pick on the map" data-tip="Pick on the map">${ICON.pin}</button></div>`;
}
// Done needs a place: the pin's spot, or both ends of a commute. Words typed but never picked don't count.
const placed = x => (x.icon ? x.lat != null : !!done(x));
function syncDone(x) {
  const b = $('#modal [data-act="save"]');
  if (b) b.disabled = !placed(x);
}
function renderModal() {
  const x = cur();
  if (!x) return;
  const pin = !!x.icon, role = roleOf(x.city);
  // The badge, in the city's colour, sits beside the title it stands for.
  // A commute's row ends with its mode: icon, title, then how you travel.
  const nameRow = (hint, label, icon, end = '') => `<div class="name-row"><span class="badge">${icon}</span>
       <input type="search" class="field" data-field="name" placeholder="${hint}" aria-label="${label}" value="${esc(x.name || '')}" ${NOFILL}>${end}</div>`;
  // What the dialog holds, as a slider: a commute, or a pin. Choosing the other reshapes it (turnInto).
  const kindSeg = `<div class="seg labeled" data-key="kind" data-k="kind" role="group" aria-label="Commute or pin">${[['commute', 'Commute', ICON.route], ['pin', 'Pin', ICON.pin]].map(([k, l, svg]) => {
    const on = (k === 'pin') === pin;
    return `<button data-act="kind" data-kind="${k}" class="${on ? 'on' : ''}" aria-label="${l}"${on ? '' : ` data-tip="${l}"`}>${svg}<span class="seg-txt">${l}</span></button>`;
  }).join('')}</div>`;
  const modeSeg = `<div class="seg icons" data-key="mode" data-k="mode" data-fold=".name-row" role="group" aria-label="How you travel">${Object.entries(MODE_LABEL).map(([k, l]) => `<button data-act="mode" data-mode="${k}" class="${k === x.mode ? 'on' : ''}" aria-label="${l}" data-tip="${l}">${MODE_ICON[k]}</button>`).join('')}</div>`;
  // The pin's icons carry no tooltip: what each one stands for is the user's to decide.
  // A pin and a commute share a layout, row for row, so the dialog keeps its height between them: the
  // commute's mode joins the title row, its start takes the pin's place, and its destination takes the
  // slot of the pin's icons, which are the field's size (reshape morphs one into the other).
  const body = pin
    ? `${nameRow('What to call it, e.g. Home', 'Pin title', PIN_ICONS[x.icon] || PIN_ICONS.pin)}
       ${placeField(x, 'at', x.label || '', 'Where: search for a place', '', 'first')}
       <div class="icon-grid" data-k="second" data-xf role="group" aria-label="Icon">${Object.entries(PIN_ICONS).map(([k, svg]) => `<button data-act="icon" data-icon="${k}" class="${k === (x.icon || 'pin') ? 'on' : ''}" aria-label="${k}">${svg}</button>`).join('')}</div>`
    : `${nameRow('e.g. Home to work', 'Commute title', ICON.route, modeSeg)}
       ${placeField(x, 'from', x.from ? x.from.label : '', 'From: search for a place', '<span class="mark from"></span>', 'first')}
       ${placeField(x, 'to', x.to ? x.to.label : '', 'To: search for a place', '<span class="mark to"></span>', 'second', true)}
       <div class="summary" data-k="summary">${summary(x)}</div>`;
  const modal = $('#modal'), old = modal.querySelector('.badge'), from = old && getComputedStyle(old).backgroundColor;
  modal.className = role;
  swapHtml(modal, `<div class="modal-head">${kindSeg}${citySeg(x)}
      <button class="icon-btn" data-act="cancel" aria-label="Cancel" data-tip="Cancel">${ICON.x}</button></div>
    <div class="editor">${body}
      <div class="ed-foot" data-k="foot">${draft.isNew ? '' : '<button class="btn sm quiet" data-act="del">Remove</button>'}
        <span class="grow"></span><button class="btn sm" data-act="cancel">Cancel</button><button class="btn sm primary" data-act="save">Done</button></div></div>`);
  // Switching city re-renders the dialog; the new badge fades over from the old city's colour.
  const badge = modal.querySelector('.badge'), to = getComputedStyle(badge).backgroundColor;
  if (from && from !== to) play(badge, [{ backgroundColor: from }, { backgroundColor: to }], 280, SNAP);
  syncDone(x);
}
// The dialog steps aside while a point is being picked on the map or areas are being chosen.
function syncModal() {
  const layer = $('#modal-layer'), modal = $('#modal'), scrim = $('#scrim'), show = !!draft && !pick && !edit;
  if (show === !layer.hidden) return;
  if (show) {
    layer.hidden = false;
    modal.style.transformOrigin = ''; // openEditor moves it to the row or choice the dialog came from
    play(scrim, [{ opacity: 0 }, { opacity: 1 }], 220, 'ease-out');
    play(modal, [{ opacity: 0, transform: 'scale(0.92)' }, { opacity: 1, transform: 'none' }]);
  } else {
    const hide = () => { layer.hidden = !(!!draft && !pick && !edit); };
    const out = play(modal, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(10px) scale(0.96)' }], 160, 'ease-in');
    play(scrim, [{ opacity: 1 }, { opacity: 0 }], 160, 'ease-in');
    if (out && !document.hidden) { layer.classList.add('leaving'); setTimeout(() => { layer.classList.remove('leaving'); hide(); }, 150); } else hide();
  }
}
// Edits happen on a copy. The list and the map only change when Done is pressed;
// Cancel, the close button, Esc and a click outside all throw the copy away.
// The dialog grows out of what opened it (a row of the list, or a choice in the add tray) and
// shrinks back toward it when it closes.
function openEditor(x, isNew, from) {
  const src = from && from.getBoundingClientRect();
  draft = { isNew, data: isNew ? x : JSON.parse(JSON.stringify(x)), keep: {} };
  syncModal(); // show first, so the segmented controls can measure themselves
  renderModal();
  const modal = $('#modal'), r = modal.getBoundingClientRect();
  if (src && !$('#modal-layer').hidden) modal.style.transformOrigin = `${src.left + src.width / 2 - r.left}px ${src.top + src.height / 2 - r.top}px`;
}
// The dialog changes shape in place when a pin becomes a commute or back: the same idea as the card's
// morph, for a dialog that re-renders. Parts keyed with data-k slide from where they were to where
// they are now; a part whose content changes (data-xf) cross-fades as it goes, its old self fading out
// where it stood; parts that go fade out, new ones fade in, and the dialog's height springs along.
// Positions are taken from the dialog's top, which moves as it grows (it is centred).
function reshape(box, change) {
  const keyed = () => [...box.querySelectorAll('[data-k]')];
  const rel = (el, b) => { const r = el.getBoundingClientRect(); return [r.left - b.left, r.top - b.top, r.width]; };
  const b0 = box.getBoundingClientRect();
  const before = new Map(keyed().map(el => [el.dataset.k, { el, at: rel(el, b0), html: el.outerHTML }]));
  change();
  if (REDUCED || !box.animate || document.hidden) return;
  const b1 = box.getBoundingClientRect(), seen = new Set();
  const disarm = el => { // an old part kept on screen while it goes: it can't be used or found
    el.inert = true;
    el.style.pointerEvents = 'none';
    for (const n of [el, ...el.querySelectorAll('[data-k], [data-act], [data-place], [data-field]')]) for (const a of ['data-k', 'data-act', 'data-place', 'data-field']) n.removeAttribute(a);
  };
  const ghost = ({ el, at }, delay = 0) => { // the old part, back where it stood, fading out
    disarm(el);
    Object.assign(el.style, { position: 'absolute', left: at[0] + 'px', top: at[1] + 'px', width: at[2] + 'px', margin: 0 });
    box.append(el);
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, delay, easing: 'ease-in', fill: 'forwards' }).onfinish = () => el.remove();
  };
  if (Math.abs(b1.height - b0.height) > 1) {
    box.style.overflow = 'hidden'; // no scroll bar while it springs
    const a = play(box, [{ height: b0.height + 'px' }, { height: b1.height + 'px' }]);
    if (a) a.onfinish = a.oncancel = () => { box.style.overflow = ''; };
  }
  for (const el of keyed()) {
    const k = el.dataset.k, was = before.get(k), [x, y] = rel(el, b1);
    seen.add(k);
    if (!was && 'fold' in el.dataset) { fold(el, true); continue; }
    if (!was) { el.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: 90, easing: SNAP, fill: 'backwards' }); continue; }
    const dx = was.at[0] - x, dy = was.at[1] - y, swap = 'xf' in el.dataset && was.html !== el.outerHTML;
    // a pin's icons and a commute's To field: the tiles close up into the field, or it parts into them
    if (swap && was.el.matches('.icon-grid')) {
      tileBar(was.el, true, { duration: 240, easing: SNAP, fill: 'forwards' });
      ghost(was, 200);
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 160, easing: 'ease-out', fill: 'backwards' });
      continue;
    }
    if (swap && el.matches('.icon-grid')) {
      ghost(was);
      tileBar(el, false, { duration: SPRING_MS, delay: 90, easing: SPRING, fill: 'backwards' });
      continue;
    }
    const frames = [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }];
    if (swap) { ghost(was); frames[0].opacity = 0; frames[1].opacity = 1; }
    if (swap || Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) play(el, frames);
  }
  for (const [k, was] of before) {
    if (seen.has(k)) continue;
    const row = 'fold' in was.el.dataset && box.querySelector(was.el.dataset.fold);
    if (!row) { ghost(was); continue; }
    disarm(was.el);
    row.append(was.el); // back at the end of its row, which it leaves by closing up
    const a = fold(was.el, false);
    if (a) a.onfinish = a.oncancel = () => was.el.remove(); else was.el.remove();
  }
}
// A part marked data-fold (a commute's mode, at the end of the title row; the attribute names the row)
// opens out from nothing within its row, or closes up to nothing in it. What shares the row, the
// title field, gives way to it or takes back the room as it goes, instead of jumping to its new width.
function fold(el, open) {
  const cs = getComputedStyle(el), gap = parseFloat(getComputedStyle(el.parentElement).columnGap) || 0;
  const full = { width: el.offsetWidth + 'px', paddingLeft: cs.paddingLeft, paddingRight: cs.paddingRight, marginLeft: '0px', opacity: 1 };
  const none = { width: '0px', paddingLeft: '0px', paddingRight: '0px', marginLeft: -gap + 'px', opacity: 0 };
  el.style.overflow = 'hidden';
  if (!open) return el.animate([full, none], { duration: 280, easing: SNAP, fill: 'forwards' }); // held shut until it is removed
  const a = play(el, [none, full]);
  if (a) a.onfinish = a.oncancel = () => { el.style.overflow = ''; };
  return a;
}
// A row of tiles (the pin's icons) to or from one bar the colour of a field, in the same box: the gaps
// shut, the tiles square off and take the field's colour, and the icons fade. The row's own rounded
// corners round the bar's ends.
function tileBar(row, toBar, timing) {
  const field = getComputedStyle(document.documentElement).getPropertyValue('--soft').trim();
  const ends = (a, b) => (toBar ? [a, b] : [b, a]);
  row.style.overflow = 'hidden';
  const a = row.animate(ends({ gap: getComputedStyle(row).columnGap }, { gap: '0px' }), timing);
  for (const b of row.querySelectorAll('button')) {
    const cs = getComputedStyle(b);
    b.animate(ends({ borderRadius: cs.borderRadius, backgroundColor: cs.backgroundColor }, { borderRadius: '0px', backgroundColor: field }), timing);
    if (b.firstElementChild) b.firstElementChild.animate(ends({ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.5)' }), timing);
  }
  a.onfinish = a.oncancel = () => { row.style.overflow = ''; }; // a hovered tile grows past it
}
// Choosing Commute turns the pin in the dialog into a commute that starts where the pin was;
// choosing Pin, or removing the destination, turns it back. Only the copy in the dialog changes: Done keeps it, and
// Cancel, Esc or a click outside leave the stored pin or commute as it was.
function turnInto(kind, viaSlider) {
  const x = cur(), keep = draft.keep;
  if (!x || (kind === 'commute') === !x.icon) return;
  // words typed in a place field but never picked carry over to the field that takes its place
  const typed = (k, picked) => { const v = $(`#modal input[data-place="${k}"]`).value; return v.trim() && v !== picked ? v : ''; };
  let carry;
  clearTimeout(suggest.timer);
  if (suggest.ctl) suggest.ctl.abort();
  closeSug();
  reshape($('#modal'), () => {
    if (kind === 'commute') {
      carry = typed('at', x.lat != null ? x.label : '');
      const at = x.lat != null ? { lat: x.lat, lng: x.lng, label: x.label } : null;
      keep.icon = x.icon;
      for (const k of ['icon', 'lat', 'lng', 'label']) delete x[k];
      const to = keep.to && keep.to.city === x.city ? keep.to.at : null;
      Object.assign(x, { mode: keep.mode || 'car', from: at, to, route: null });
    } else {
      carry = typed('from', x.from ? x.from.label : '');
      Object.assign(keep, { mode: x.mode, to: x.to && { at: x.to, city: x.city } });
      const f = x.from;
      for (const k of ['mode', 'from', 'to', 'route', 'token']) delete x[k]; // a route on its way is dropped
      Object.assign(x, { icon: keep.icon || 'pin', lat: f ? f.lat : null, lng: f ? f.lng : null, label: f ? f.label : '' });
    }
    renderModal();
  });
  const first = $(`#modal input[data-place="${kind === 'commute' ? 'from' : 'at'}"]`);
  if (carry) Object.assign(first, { value: carry, title: carry });
  const svg = $('#modal .badge svg'); // the badge's icon pops from one kind to the other
  if (svg) play(svg, [{ transform: 'scale(0.3) rotate(-40deg)', opacity: 0 }, { transform: 'none', opacity: 1 }]);
  if (kind === 'commute') {
    if (done(x)) routeCommute(x);
    // on to the first place still missing, the suggestions following the field while it slides into place
    const next = ['from', 'to'].find(k => !x[k]);
    if (next) $(`#modal input[data-place="${next}"]`).focus({ preventScroll: true });
    const t0 = performance.now(), follow = () => { placeSug(); if (performance.now() - t0 < SPRING_MS) requestAnimationFrame(follow); };
    requestAnimationFrame(follow);
  } else $(viaSlider ? '#modal [data-act="kind"].on' : '#modal .icon-grid .on').focus({ preventScroll: true }); // the icons stand where the X was
}
function cancelEditor() {
  closeSug();
  draft = null;
  if (pick) { pick = null; toast(null); }
  update();
}
function saveEditor() {
  const x = draft.data, list = x.icon ? 'pins' : 'commutes';
  if (!placed(x)) { // Enter in the title field: go on to the place still missing
    const kind = x.icon ? 'at' : ['from', 'to'].find(k => !x[k]), input = $(`#modal input[data-place="${kind}"]`);
    if (input) input.focus();
    return;
  }
  closeSug();
  if (draft.isNew) state[list].push(x);
  else if (state[list].some(o => o.id === x.id)) state[list] = state[list].map(o => (o.id === x.id ? x : o));
  else { // a pin turned into a commute, or back: it moves lists
    state.pins = state.pins.filter(o => o.id !== x.id);
    state.commutes = state.commutes.filter(o => o.id !== x.id);
    state[list].push(x);
    if (state.ringPin === x.id) state.ringPin = null;
  }
  draft = null;
  state.pois = true; // what was just added or changed shows, even if the rest was hidden
  update();
  if (!x.icon && done(x) && !x.route && !x.token) routeCommute(x);
}
// After a route or a place name arrives: patch the open dialog in place, so typing is not interrupted.
function refreshItem(x) {
  renderPlaces();
  if (cur() !== x || x.icon) return;
  const sum = $('#modal .summary');
  if (sum) setSummary(sum, x);
}
// Changing the mode keeps the last route's figures, dimmed, until the new route arrives. Then the
// old figures fade out and the new ones fade in (Emil Kowalski's rules: ease-out, under 300ms, the
// exit quicker than the entrance, a small blur to hide the swap).
const SUM_EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';
function setSummary(sum, x) {
  const html = summary(x), had = !!sum.querySelector('b');
  if (!x.route && done(x) && had) { sum.classList.add('pending'); return; }
  sum.dataset.next = html;
  if (sum.innerHTML === html) { sum.classList.remove('pending'); return; }
  if (!had || REDUCED || !sum.animate) { sum.innerHTML = html; sum.classList.remove('pending'); return; }
  if (sum.dataset.fading) return; // the fade already running puts in whatever came last
  sum.dataset.fading = '1';
  const out = sum.animate([{ opacity: getComputedStyle(sum).opacity, filter: 'blur(0px)' }, { opacity: 0, filter: 'blur(2px)' }], { duration: 120, easing: 'ease-in', fill: 'forwards' });
  out.onfinish = () => {
    sum.innerHTML = sum.dataset.next;
    sum.classList.remove('pending');
    delete sum.dataset.fading;
    out.cancel();
    sum.animate([{ opacity: 0, filter: 'blur(2px)', transform: 'translateY(3px)' }, { opacity: 1, filter: 'blur(0px)', transform: 'none' }], { duration: 200, easing: SUM_EASE });
  };
}

// Something new starts as a pin, in the city that has nothing yet; the dialog's Commute | Pin slider
// turns it into a commute.
function addItem(from) {
  const used = new Set([...state.pins, ...state.commutes].map(x => x.city));
  const c = [state.base, state.over].find(x => !used.has(x)) || state.base;
  openEditor({ id: newId(), city: c, name: '', icon: 'pin', lat: null, lng: null, label: '' }, true, from);
  const name = $('#modal [data-field="name"]');
  if (name) name.focus();
}

async function routeCommute(c) {
  if (!done(c)) { c.route = null; return; }
  const token = c.token = Math.random();
  const straight = failed => ({ coords: [[c.from.lat, c.from.lng], [c.to.lat, c.to.lng]], straight: true, failed });
  let route;
  if (c.mode === 'line') route = straight(false);
  else {
    try {
      const url = `https://routing.openstreetmap.de/${OSRM[c.mode]}/route/v1/driving/${c.from.lng},${c.from.lat};${c.to.lng},${c.to.lat}?overview=full&geometries=geojson`;
      const j = await (await fetch(url)).json();
      if (j.code !== 'Ok') throw new Error(j.code);
      const r = j.routes[0];
      route = { coords: r.geometry.coordinates.map(p => [p[1], p[0]]), km: r.distance / 1000, min: r.duration / 60 };
    } catch (e) {
      console.warn('routing failed', e);
      route = straight(true);
    }
  }
  if (c.token !== token) return; // a newer request replaced this one
  delete c.token;
  c.route = route;
  refreshItem(c);
  drawPlaces();
  save();
}

// kind is 'from' or 'to' on a commute, 'at' on a pin
function setPlace(x, kind, pt) {
  if (kind === 'at') Object.assign(x, { lat: pt.lat, lng: pt.lng, label: pt.label });
  else { x[kind] = pt; x.route = null; }
  closeSug();
  if (cur() === x) {
    const input = $(`#modal input[data-place="${kind}"]`);
    if (input) { input.value = pt.label; input.title = pt.label; }
    syncDone(x);
  }
  refreshItem(x);
  if (kind !== 'at') routeCommute(x);
}

const shortName = s => s.split(', ').slice(0, 3).join(', ');
// Suggestions drop down under the field they belong to, floating over the dialog instead of
// stretching it. One list is shared by all fields.
const sug = { box: $('#suggest'), input: null, pick: null };
function placeSug() {
  if (sug.box.hidden || !sug.input) return;
  const r = sug.input.getBoundingClientRect(), h = sug.box.offsetHeight, below = r.bottom + 4 + h <= innerHeight - 8;
  Object.assign(sug.box.style, { left: r.left + 'px', width: r.width + 'px', top: (below ? r.bottom + 4 : r.top - h - 4) + 'px' });
}
function openSug(input, html, pick) {
  const fresh = sug.box.hidden || sug.input !== input;
  Object.assign(sug, { input, pick });
  sug.box.innerHTML = html;
  sug.box.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  placeSug();
  if (fresh) play(sug.box, [{ opacity: 0, transform: 'translateY(-6px) scale(0.98)' }, { opacity: 1, transform: 'none' }], 320);
}
function closeSug() {
  if (sug.input) sug.input.setAttribute('aria-expanded', 'false');
  sug.box.hidden = true;
  sug.box.innerHTML = '';
  sug.input = sug.pick = null;
}
const sugNote = (input, text) => openSug(input, `<p class="msg">${text}</p>`, null);
// A commute's ends can be any of the saved pins in its city: they come first in the list, matched
// on their name or address, and show up as soon as the field is focused. The pin the other end
// already stands on is left out: a commute doesn't go from a place to itself.
function pinHits(x, kind, q) {
  if (kind === 'at') return [];
  q = q.toLowerCase();
  const other = x[kind === 'from' ? 'to' : 'from'];
  return state.pins
    .filter(p => p.city === x.city && p.lat != null && !sameSpot(p, other) && (!q || (p.name || '').toLowerCase().includes(q) || (p.label || '').toLowerCase().includes(q)))
    .map(p => ({ lat: p.lat, lng: p.lng, label: p.name || p.label, pin: p }));
}
function showResults(x, kind, input, res) {
  const all = [...pinHits(x, kind, input.value.trim()), ...res];
  if (!all.length) { closeSug(); return; }
  openSug(input, all.map((r, i) => {
    const cls = [i ? '' : 'hot', r.pin ? 'pin' : ''].join(' ').trim();
    const body = r.pin
      ? `<span class="pin-ic">${PIN_ICONS[r.pin.icon] || ''}</span><span><b>${esc(r.label)}</b>${r.pin.name && r.pin.label ? `<small>${esc(r.pin.label)}</small>` : ''}</span>`
      : esc(r.label);
    return `<button data-i="${i}" class="${cls}" role="option">${body}</button>`;
  }).join(''), i => setPlace(x, kind, { lat: all[i].lat, lng: all[i].lng, label: all[i].label }));
}
sug.box.addEventListener('pointerdown', e => e.preventDefault()); // keep the field focused
sug.box.addEventListener('click', e => {
  const b = e.target.closest('button[data-i]');
  if (b && sug.pick) sug.pick(+b.dataset.i);
});
window.addEventListener('resize', closeSug);
const searchBox = cid => city[cid].bbox;
// Search only finds places inside the city at its widest (every area it has, whichever extent is
// chosen), so a street name that also exists in a neighbouring town is not offered.
const inCity = (cid, r) => city[cid].units.some(u => inBox([r.lng, r.lat], u.bbox) && inGeom([r.lng, r.lat], u.geom));

// Suggestions while typing come from Photon, which is built for that. Nominatim's usage policy
// rules out as-you-type queries, so it only runs on Enter when Photon has nothing.
const suggest = { timer: 0, ctl: null };
function photonLabel(p) {
  const street = [p.street, p.housenumber].filter(Boolean).join(' ');
  const parts = [p.name, street, p.district || p.locality, p.city || p.town || p.village];
  return [...new Set(parts.filter(Boolean))].slice(0, 3).join(', ');
}
async function suggestPlaces(x, kind, q, input) {
  if (suggest.ctl) suggest.ctl.abort();
  suggest.ctl = new AbortController();
  try {
    const url = `https://photon.komoot.io/api/?limit=20&lang=en&bbox=${searchBox(x.city).join(',')}&q=${encodeURIComponent(q)}`;
    const j = await (await fetch(url, { signal: suggest.ctl.signal })).json();
    const seen = new Set(), res = [];
    for (const f of j.features || []) {
      const label = photonLabel(f.properties);
      if (!label || seen.has(label)) continue;
      seen.add(label);
      const r = { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], label };
      if (inCity(x.city, r)) res.push(r);
      if (res.length === 6) break;
    }
    if (document.activeElement !== input) return; // the field was left while the answer was on its way
    if (res.length || pinHits(x, kind, q).length) showResults(x, kind, input, res);
    else sugNote(input, 'No suggestions yet. Press Enter for a full search.');
  } catch (e) {
    if (e.name !== 'AbortError') sugNote(input, 'Press Enter to search');
  }
}
async function searchPlace(x, kind, q, input) {
  sugNote(input, 'Searching…');
  try {
    const b = searchBox(x.city);
    const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=15&accept-language=en&bounded=1'
      + `&viewbox=${b[0]},${b[3]},${b[2]},${b[1]}&q=${encodeURIComponent(q)}`;
    const res = (await (await fetch(url)).json()).map(r => ({ lat: +r.lat, lng: +r.lon, label: shortName(r.display_name) })).filter(r => inCity(x.city, r)).slice(0, 6);
    if (!res.length) { sugNote(input, `Nothing found in ${city[x.city].name}.`); return; }
    showResults(x, kind, input, res);
  } catch (e) {
    sugNote(input, 'Search failed. Pick the point on the map instead.');
  }
}
async function nameOf(pt) {
  try {
    const j = await (await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&accept-language=en&lat=${pt.lat}&lon=${pt.lng}`)).json();
    return j.display_name ? shortName(j.display_name) : null;
  } catch (e) { return null; }
}

let toastTimer = 0;
function toast(text, ms) {
  const t = $('#toast');
  clearTimeout(toastTimer);
  t.hidden = !text;
  if (!text) return;
  t.textContent = text;
  if (ms) toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
function setPick(p) { // p: { place } for the item in the dialog, or null
  pick = p;
  closeSug();
  const x = p && cur();
  const what = p && { from: 'set the start', to: 'set the end', at: 'place the pin' }[p.place];
  toast(p ? `Click the map to ${what} in ${city[x.city].name}. Esc cancels.` : null);
  update();
}

// Map options: a popover growing from its button, up over the panel (on phones down over the card).
// On a phone the sheet steps down out of the popover's way while it is open, then back up.
function lowerSheet() {
  if (sheet.root && sheet.detent === 2) { sheet.lowered = true; stepSheet(1); }
}
function toggleOpts(show = $('#opts-pop').hidden) {
  const pop = $('#opts-pop'), btn = $('#opts-btn');
  pop.hidden = !show;
  btn.setAttribute('aria-expanded', show);
  if (show) lowerSheet();
  if (!show && sheet.lowered) { sheet.lowered = false; if (sheet.detent === 1) stepSheet(2); }
  if (!show) { toggleSources(false); return; } // it opens next time with the sources folded away
  const p = pop.getBoundingClientRect(), b = btn.getBoundingClientRect();
  pop.style.transformOrigin = `${b.left + b.width / 2 - p.left}px ${b.top + b.height / 2 - p.top}px`;
}
$('#opts-btn').addEventListener('click', () => toggleOpts());
// Capture phase: a press anywhere else closes the popover, even when the map swallows the event.
// A press on the sheet itself leaves the sheet where the person is about to put it.
document.addEventListener('pointerdown', e => {
  if (e.target.closest('#opts-pop, #opts-btn')) return;
  if (e.target.closest('#sheet-layer')) sheet.lowered = false;
  toggleOpts(false);
}, true);

// Tooltips for anything carrying data-tip, placed clear of the viewport edges.
const tooltip = $('#tooltip');
function showTip(el) {
  tooltip.textContent = el.dataset.tip;
  tooltip.hidden = false;
  const r = el.getBoundingClientRect(), w = tooltip.offsetWidth, h = tooltip.offsetHeight;
  tooltip.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
  tooltip.style.top = (r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8) + 'px';
}
document.addEventListener('pointerover', e => {
  const el = e.target.closest && e.target.closest('[data-tip]');
  if (el) showTip(el); else tooltip.hidden = true;
});
document.addEventListener('focusin', e => { if (e.target.dataset && e.target.dataset.tip && e.target.matches(':focus-visible')) showTip(e.target); });
document.addEventListener('focusout', () => { tooltip.hidden = true; });
document.addEventListener('pointerdown', () => { tooltip.hidden = true; }, true);

$('#places').addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.id === 'add-btn') { addItem(t); return; }
  if (t.dataset.ring) {
    toggleRings(t.dataset.ring);
    if (t.matches(':hover, :focus-visible')) showTip(t); // the tip now says what a second click does
    return;
  }
  if (t.dataset.id) openEditor(itemById(t.dataset.id), false, t.closest('.item-row'));
});
$('#scrim').addEventListener('click', cancelEditor);
// Phones: with the keyboard up the screen shows only part of the page, and a swipe would slide the page
// under it, dialog and all. So the dialog's layer follows the part that shows, and while the dialog is
// open a swipe only scrolls what can scroll inside it (the dialog itself, or the suggestions).
const vv = window.visualViewport;
function fitModal() {
  const st = $('#modal-layer').style, on = vv && Math.abs(vv.scale - 1) < 0.01; // a pinched page is left alone
  st.setProperty('--vv-top', on ? `${vv.offsetTop}px` : '0px');
  st.setProperty('--vv-h', on ? `${vv.height}px` : '100%');
}
if (vv) { vv.addEventListener('resize', fitModal); vv.addEventListener('scroll', fitModal); fitModal(); }
let swipeScrolls = true; // whether the touch began on something with room to scroll
document.addEventListener('touchstart', e => {
  swipeScrolls = false;
  for (let el = e.target; el && el.nodeType === 1 && el !== document.documentElement; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) { swipeScrolls = true; break; }
  }
}, { capture: true, passive: true });
document.addEventListener('touchmove', e => {
  if ($('#modal-layer').hidden || swipeScrolls || e.touches.length > 1) return;
  if (e.cancelable) e.preventDefault();
}, { passive: false });
$('#modal').addEventListener('click', e => {
  const t = e.target.closest('button'), x = cur(), act = t && t.dataset.act;
  if (!x || !act) return;
  if (act === 'cancel') cancelEditor();
  else if (act === 'save') saveEditor();
  else if (act === 'del') {
    state.pins = state.pins.filter(p => p.id !== x.id);
    state.commutes = state.commutes.filter(c => c.id !== x.id);
    if (state.ringPin === x.id) state.ringPin = null;
    cancelEditor();
  } else if (act === 'city') {
    if (x.city === t.dataset.city) return;
    // A picked place belongs to the old city, so it goes. Words typed but never picked stay, and
    // are searched for again in the new city: you may have started typing in the wrong one.
    const kinds = x.icon ? ['at'] : ['from', 'to'], typed = {};
    for (const k of kinds) {
      const v = $(`#modal input[data-place="${k}"]`).value, picked = x.icon ? (x.lat != null ? x.label : '') : (x[k] ? x[k].label : '');
      if (v.trim() && v !== picked) typed[k] = v;
    }
    x.city = t.dataset.city;
    draft.keep.to = null;
    if (x.icon) Object.assign(x, { lat: null, lng: null, label: '' }); else x.from = x.to = x.route = null;
    clearTimeout(suggest.timer);
    closeSug();
    renderModal();
    for (const [k, v] of Object.entries(typed)) Object.assign($(`#modal input[data-place="${k}"]`), { value: v, title: v });
    const k = kinds.find(k => typed[k]);
    if (k) {
      const input = $(`#modal input[data-place="${k}"]`), q = input.value.trim();
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      if (q.length >= 3) suggestPlaces(x, k, q, input);
    }
  } else if (act === 'mode') {
    x.mode = t.dataset.mode;
    x.route = null;
    setSeg(t.closest('.seg'), b => b === t); // in place, so the pill can slide
    refreshItem(x);
    routeCommute(x);
  } else if (act === 'icon') {
    x.icon = t.dataset.icon;
    t.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === t));
    $('#modal .badge').innerHTML = PIN_ICONS[x.icon];
  } else if (act === 'pick') {
    setPick({ place: t.dataset.place });
  } else if (act === 'kind') turnInto(t.dataset.kind, true);
  else if (act === 'to-pin') turnInto('pin');
});
$('#modal').addEventListener('input', e => {
  const t = e.target, x = cur();
  if (!x) return;
  if (t.dataset.field === 'name') x.name = t.value.trim();
  else if (t.dataset.place) {
    const q = t.value.trim();
    clearTimeout(suggest.timer);
    if (q.length < 3) { if (suggest.ctl) suggest.ctl.abort(); showResults(x, t.dataset.place, t, []); return; }
    suggest.timer = setTimeout(() => suggestPlaces(x, t.dataset.place, q, t), 220);
  }
});
$('#modal').addEventListener('focusout', e => { if (e.target === sug.input) closeSug(); });
$('#modal').addEventListener('focusin', e => {
  const t = e.target, x = cur();
  if (x && t.dataset.place && t.value.trim().length < 3) showResults(x, t.dataset.place, t, []);
});
$('#modal').addEventListener('scroll', placeSug, true);
$('#modal').addEventListener('keydown', e => {
  const t = e.target;
  if (t.dataset.field === 'name' && e.key === 'Enter') { saveEditor(); return; }
  if (!t.dataset.place) return;
  const mine = sug.input === t && !sug.box.hidden, opts = mine ? [...sug.box.querySelectorAll('button')] : [], hot = opts.find(b => b.classList.contains('hot'));
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!opts.length) return;
    e.preventDefault();
    const i = (opts.indexOf(hot) + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
    opts.forEach((b, k) => b.classList.toggle('hot', k === i));
    opts[i].scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') {
    clearTimeout(suggest.timer);
    if (hot) hot.click();
    else if (t.value.trim()) searchPlace(cur(), t.dataset.place, t.value.trim(), t);
  } else if (e.key === 'Escape' && mine) {
    closeSug();
    e.stopPropagation();
  }
});

// ---------- map interaction ----------
const ptOf = e => { const r = stage.getBoundingClientRect(); return L.point(e.clientX - r.left, e.clientY - r.top); };
const lngLat = (role, pt) => { const a = mapA.containerPointToLatLng(pt), ll = role === 'base' ? a : aToB(a); return [ll.lng, ll.lat]; };
function overHit(pt) {
  const p = lngLat('over', pt);
  if (inBox(p, V.over.bbox) && inGeom(p, V.over.merged)) return true;
  // the overlay's pins and commute ends pick it up too, even where they lie outside its areas
  return spotsOf('over').some(q => mapA.latLngToContainerPoint(bToA([q.lat, q.lng])).distanceTo(pt) <= 15);
}
function pickAt(role, pt) {
  const p = lngLat(role, pt);
  return V[role].c.picks.find(u => inBox(p, u.bbox) && inGeom(p, u.geom));
}
function setHover(role, u) {
  const id = u ? u.id : null;
  if (hover.id === id && hover.role === role) return;
  if (hover.layer) hover.layer.remove();
  Object.assign(hover, { role, id, layer: null });
  if (u) hover.layer = L.polygon(toLL(u.geom), { interactive: false, renderer: LAY[role].lines.r, color: COLORS[role], weight: 2, fillColor: COLORS[role], fillOpacity: 0.2 }).addTo(LAY[role].lines.g);
}

function mapClick(pt) {
  if (pick) {
    const x = cur(), role = roleOf(x.city), kind = pick.place;
    if (!role) return;
    const p = lngLat(role, pt), point = { lat: p[1], lng: p[0], label: `${p[1].toFixed(4)}, ${p[0].toFixed(4)}` };
    setPick(null);
    setPlace(x, kind, point);
    nameOf(point).then(name => {
      if (!name) return;
      // the point may have moved from the pin's spot to a commute's start (or back) meanwhile
      const where = ['at', 'from', 'to'].find(k => sameSpot(k === 'at' ? x : x[k], point));
      if (!where) return;
      if (where === 'at') x.label = name; else x[where].label = name;
      const input = cur() === x && $(`#modal input[data-place="${where}"]`);
      if (input && document.activeElement !== input) input.value = name;
      refreshItem(x);
      save();
    });
  } else if (edit) {
    const u = pickAt(edit, pt);
    if (u) togglePick(edit, u);
  }
}
mapA.on('click', e => mapClick(e.containerPoint));

// Desktop: holding Space lets a drag pan the map even where the overlay is under the cursor, as in
// design tools. It only applies while the pointer is over the map, so Space still presses buttons
// for anyone using the keyboard elsewhere.
let spaceDown = false;
const typing = el => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
const endSpace = () => { spaceDown = false; stage.classList.remove('space-pan'); };
document.addEventListener('keydown', e => {
  if (e.code !== 'Space' || typing(e.target)) return;
  if (spaceDown) { e.preventDefault(); return; }
  if (!stage.matches(':hover') || document.querySelector('#stage .hud:hover') || draft || edit) return;
  e.preventDefault();
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  spaceDown = true;
  stage.classList.add('space-pan');
  stage.classList.remove('can-grab');
});
document.addEventListener('keyup', e => { if (e.code === 'Space') endSpace(); });
window.addEventListener('blur', endSpace);

// When the overlay fills the whole view there is no map left to grab, so say how to move it.
let covered = false;
function checkCovered() {
  if (gliding || !V.over) return;
  const s = mapA.getSize(), pts = [[2, 2], [s.x - 2, 2], [2, s.y - 2], [s.x - 2, s.y - 2], [s.x / 2, s.y / 2]];
  const now = V.over.merged.length > 0 && pts.every(p => inGeom(lngLat('over', L.point(p)), V.over.merged));
  if (now && !covered && !state.lock && !pick && !edit && !draft) {
    toast(matchMedia('(pointer: coarse)').matches
      ? 'Two fingers move the map. The lock button holds the overlay still.'
      : 'Hold Space and drag to move the map, or lock the overlay.', 6000);
  }
  covered = now;
}
mapA.on('moveend', checkCovered);

// Desktop: Shift and drag turns the overlay about its middle, like a dial. It works anywhere on the map,
// so a small overlay can be turned from well outside it, with fine control.
let dial = null;
const canDial = e => e.shiftKey && e.pointerType !== 'touch' && !state.lock && !spaceDown && !pick && !e.target.closest('.hud');
stage.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !e.isPrimary || !canDial(e)) return;
  e.preventDefault();   // no compat mousedown, so Leaflet never starts a pan
  e.stopImmediatePropagation();
  const q = overMiddle(), c = mapT.latLngToContainerPoint(bToA(q)), pt = ptOf(e);
  cancelAnimationFrame(turning);
  dial = { id: e.pointerId, q, c, last: Math.atan2(pt.y - c.y, pt.x - c.x) * 180 / Math.PI, moved: false };
  try { stage.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ }
  stage.classList.add('turning');
}, true);
stage.addEventListener('pointermove', e => {
  if (!dial || e.pointerId !== dial.id) {
    if (!grab && !dial) stage.classList.toggle('can-turn', canDial(e));
    return;
  }
  e.stopImmediatePropagation();
  const pt = ptOf(e), dx = pt.x - dial.c.x, dy = pt.y - dial.c.y;
  if (Math.hypot(dx, dy) < 16) return; // too near the middle for a steady angle
  const now = Math.atan2(dy, dx) * 180 / Math.PI, d = wrapDeg(now - dial.last);
  dial.last = now;
  if (!d) return;
  dial.moved = true;
  turnOverlay((state.rot || 0) + d, dial.q);
}, true);
function endDial(e) {
  if (!dial || e.pointerId !== dial.id) return;
  const d = dial;
  dial = null;
  stage.classList.remove('turning');
  swallowClick = true; // the click that ends the drag must not pick an area or place a pin
  setTimeout(() => { swallowClick = false; }, 80);
  if (!d.moved) return;
  if (state.rot && Math.abs(state.rot) < SNAP_NORTH) glideTurn(0, d.q, 200);
  else { relabel(); renderPlaces(); checkCovered(); turnHint(); save(); }
}
stage.addEventListener('pointerup', endDial, true);
stage.addEventListener('pointercancel', endDial, true);
const shiftCursor = on => stage.classList.toggle('can-turn', on && !state.lock && !pick && stage.matches(':hover') && !document.querySelector('#stage .hud:hover'));
document.addEventListener('keydown', e => { if (e.key === 'Shift' && !typing(e.target)) shiftCursor(true); });
document.addEventListener('keyup', e => { if (e.key === 'Shift') shiftCursor(false); });
window.addEventListener('blur', () => shiftCursor(false));

// Double-click, or double-tap, zooms in a level about that point; with Shift a double-click zooms out.
// It is done here rather than by Leaflet so that it works over the overlay too, whose touches never
// reach the map. Two taps count as one double-tap when they are quick, short and close together.
let tapAt = null, tapZoomed = 0;
const taps = new Map(); // touch pointers down on the map: where and when they started
stage.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'touch') return;
  if (taps.size || e.target.closest('.hud')) { taps.clear(); tapAt = null; taps.set(e.pointerId, null); return; } // a second finger: no tap
  taps.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), pick: !!pick });
}, true);
stage.addEventListener('pointerup', e => {
  if (e.pointerType !== 'touch' || !taps.has(e.pointerId)) return;
  const d = taps.get(e.pointerId), now = performance.now();
  taps.delete(e.pointerId);
  if (!d || d.pick || now - d.t > 300 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) { tapAt = null; return; }
  if (tapAt && now - tapAt.t < 320 && Math.hypot(e.clientX - tapAt.x, e.clientY - tapAt.y) < 32) {
    tapAt = null;
    tapZoomed = now;
    zoomAround(ptOf(e), 1);
  } else tapAt = { x: e.clientX, y: e.clientY, t: now };
}, true);
stage.addEventListener('pointercancel', e => { taps.delete(e.pointerId); }, true);
stage.addEventListener('dblclick', e => {
  if (e.target.closest('.hud') || performance.now() - tapZoomed < 600) return; // a double-tap was handled already
  zoomAround(ptOf(e), e.shiftKey ? -1 : 1);
});

// Grabbing inside the overlay's outline moves the overlay instead of panning the map.
let grab = null, swallowClick = false;
stage.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !e.isPrimary || state.lock || spaceDown || pick || e.target.closest('.hud')) return;
  const pt = ptOf(e), onTile = tileHit(e);
  if (!onTile && !overHit(pt)) return;
  e.preventDefault();   // no compat mousedown, so Leaflet never starts a pan
  e.stopPropagation();
  const j = joined();
  if (spotsOf('base').length && spotsOf('over').length) wakeAudio();
  grab = {
    id: e.pointerId, x: e.clientX, y: e.clientY, pa: CRS.project(L.latLng(state.anchor.a)), b: state.anchor.b, moved: false,
    reach: JOIN_PX[e.pointerType === 'touch' ? 'coarse' : 'fine'], held: j ? joinKey(j.a, j.b) : null, onTile,
  };
  try { stage.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ }
}, true);
// On touch screens Leaflet starts its own pan from touchstart, which a cancelled pointerdown does not
// stop. So the touch that grabbed the overlay is kept from the map too. A second finger means a pinch:
// the grab is dropped and the map takes over.
stage.addEventListener('touchstart', e => {
  if (!grab) return;
  if (e.touches.length > 1) { grab = null; stage.classList.remove('grabbing'); return; }
  e.stopPropagation();
  if (e.cancelable) e.preventDefault();
}, { capture: true, passive: false });
stage.addEventListener('pointermove', e => {
  if (grab && e.pointerId === grab.id) {
    const dx = e.clientX - grab.x, dy = e.clientY - grab.y;
    if (!grab.moved && Math.hypot(dx, dy) < 4) return;
    grab.moved = true;
    stage.classList.add('grabbing');
    const res = EARTH / (256 * Math.pow(2, mapA.getZoom()));
    const ll = CRS.unproject(L.point(grab.pa.x + dx * res, grab.pa.y - dy * res));
    state.anchor = { a: { lat: ll.lat, lng: ll.lng }, b: grab.b };
    // Alt (Option on a Mac) drags past the spots without snapping
    const pair = e.altKey ? null : nearestPair(grab.reach, grab.held);
    if (pair) state.anchor = { a: { lat: pair.a.lat, lng: pair.a.lng }, b: { lat: pair.b.lat, lng: pair.b.lng } };
    syncSlaves();
    followOverlay();
    drawRings();
    const key = pair ? pair.key : null;
    if (key !== grab.held) {
      grab.held = key;
      markJoined(true);
      if (pair) {
        if (e.pointerType === 'touch' && navigator.vibrate) navigator.vibrate(8);
        if (!state.joinHinted && e.pointerType === 'mouse') {
          state.joinHinted = grab.hinting = true;
          toast(`Pins snap together. Hold ${FREE_KEY} to drag past them.`, 4000);
        }
      }
    }
    return;
  }
  const tip = $('#tip');
  if (e.target.closest('.hud')) { stage.classList.remove('can-grab', 'can-part'); tip.hidden = true; return; }
  const pt = ptOf(e);
  const free = !state.lock && !spaceDown && !pick && !edit, onTile = free && tileHit(e);
  stage.classList.toggle('can-grab', free && !onTile && overHit(pt));
  stage.classList.toggle('can-part', onTile);
  const u = edit && !pick ? pickAt(edit, pt) : null;
  if (edit) setHover(edit, u);
  const text = u ? `${V[edit].c.unitText(u)}: click to ${pickedAll(V[edit], u) ? 'remove' : 'add'}` : onTile ? 'Click to unsnap; these two won\'t snap again' : '';
  tip.hidden = !text;
  if (text) {
    tip.textContent = text;
    tip.style.left = pt.x + 14 + 'px';
    tip.style.top = pt.y + 14 + 'px';
  }
});
stage.addEventListener('pointerleave', () => { $('#tip').hidden = true; if (edit) setHover(edit, null); });
function endGrab(e) {
  if (!grab || e.pointerId !== grab.id) return;
  const g = grab;
  grab = null;
  stage.classList.remove('grabbing');
  swallowClick = true;
  setTimeout(() => { swallowClick = false; }, 80);
  if (g.moved) {
    checkCovered();
    if (!state.hinted) { state.hinted = true; if (!pick && !g.hinting) toast(null); }
    relabel();
    renderPlaces();
    save();
  } else if (e.type === 'pointerup') {
    if (g.onTile && !pick && !edit) keepApart(); else mapClick(ptOf(e));
  }
}
stage.addEventListener('pointerup', endGrab);
stage.addEventListener('pointercancel', endGrab);
stage.addEventListener('click', e => { if (swallowClick) { e.stopPropagation(); swallowClick = false; } }, true);

// Turning the overlay. deg is clockwise; q is a point of the overlay city ([lat, lng]) that stays where
// it is on screen while the rest turns about it. An overlay joined at a pair of spots turns about that
// pair instead, so the two stay together: the anchor is then left exactly as it is.
const wrapDeg = d => ((d % 360) + 540) % 360 - 180;
function turnOverlay(deg, q) {
  const p = CRS.project(bToA(q)), keep = joined();
  state.rot = Math.abs(wrapDeg(deg)) < 1e-6 ? 0 : wrapDeg(deg);
  if (!keep) {
    const t = xf(), e = CRS.project(L.latLng(q)).subtract(t.pb).divideBy(t.s);
    const a = CRS.unproject(L.point(p.x - (e.x * t.cos + e.y * t.sin), p.y - (-e.x * t.sin + e.y * t.cos)));
    state.anchor.a = { lat: a.lat, lng: a.lng };
  }
  turnMapB();
  syncSlaves();
  followOverlay();
  drawRings();
  renderCompass();
}
let turning = 0;
function glideTurn(to, q, ms = 420) {
  cancelAnimationFrame(turning);
  const from = state.rot || 0, d = wrapDeg(to - from);
  const finish = () => { turnOverlay(to, q); relabel(); renderPlaces(); checkCovered(); save(); };
  if (REDUCED || document.hidden || Math.abs(d) < 0.01) { finish(); return; }
  const t0 = performance.now();
  const step = now => {
    const u = Math.min(1, (now - t0) / ms), k = 1 - Math.pow(1 - u, 3);
    if (u < 1) { turnOverlay(from + d * k, q); turning = requestAnimationFrame(step); } else finish();
  };
  turning = requestAnimationFrame(step);
}
// The middle of the overlay's selected areas, which a turn back to north keeps in place; or, when the
// overlay is joined at a pair of spots, that pair.
function overMiddle() {
  const j = joined();
  if (j) return [j.b.lat, j.b.lng];
  const v = V.over, c = v.merged.length ? cityLabelPts(v)[0] : [(v.bbox[0] + v.bbox[2]) / 2, (v.bbox[1] + v.bbox[3]) / 2];
  return [c[1], c[0]];
}

// Two fingers turn the overlay: the twist between them turns it about the point under them, while the
// pinch still zooms the map (Leaflet keeps the map point under the fingers there, so the overlay's does
// not slip either). A twist under TWIST_START degrees is ignored, so a plain pinch never turns it, and
// a release within SNAP_NORTH degrees of north settles on north.
const TWIST_START = 10, SNAP_NORTH = 7;
let twist = null;
const touchAngle = (t1, t2) => Math.atan2(t2.clientY - t1.clientY, t2.clientX - t1.clientX) * 180 / Math.PI;
stage.addEventListener('touchstart', e => {
  if (twist && e.touches.length > 2) { endTwist(); return; }
  if (e.touches.length !== 2 || state.lock || pick || [...e.touches].some(t => t.target.closest && t.target.closest('.hud'))) return;
  const [t1, t2] = e.touches, r = stage.getBoundingClientRect();
  const mid = L.point((t1.clientX + t2.clientX) / 2 - r.left, (t1.clientY + t2.clientY) / 2 - r.top);
  cancelAnimationFrame(turning);
  twist = { ids: [t1.identifier, t2.identifier], last: touchAngle(t1, t2), sum: 0, on: false, pivot: mapA.containerPointToLatLng(mid) };
}, { capture: true, passive: true });
stage.addEventListener('touchmove', e => {
  if (!twist) return;
  const [t1, t2] = twist.ids.map(id => [...e.touches].find(t => t.identifier === id));
  if (!t1 || !t2) return;
  const now = touchAngle(t1, t2);
  let d = wrapDeg(now - twist.last);
  twist.last = now;
  if (!twist.on) {
    twist.sum += d;
    if (Math.abs(twist.sum) < TWIST_START) return;
    twist.on = true;
    d = twist.sum - Math.sign(twist.sum) * TWIST_START; // carry on from here, without a jump
  }
  turnOverlay((state.rot || 0) + d, aToB(twist.pivot));
}, { capture: true, passive: true });
function endTwist() {
  const t = twist;
  twist = null;
  if (!t || !t.on) return;
  const q = aToB(t.pivot);
  if (state.rot && Math.abs(state.rot) < SNAP_NORTH) glideTurn(0, q, 200);
  else { relabel(); renderPlaces(); checkCovered(); turnHint(); save(); }
}
// The first time the overlay is left turned, say how to turn it back.
function turnHint() {
  if (state.turnHinted || !state.rot) return;
  state.turnHinted = true;
  toast(`${matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click'} the compass by the zoom buttons to turn the overlay back to north.`, 6000);
}
stage.addEventListener('touchend', e => { if (twist && e.touches.length < 2) endTwist(); }, { capture: true, passive: true });
stage.addEventListener('touchcancel', () => endTwist(), { capture: true, passive: true });

// The compass shows only while the overlay is turned. Its needle points to the overlay's north, and a
// click turns the overlay back. It opens out of the zoom buttons when the overlay turns, and folds back
// into them, fading, once it is back on north; either way it carries on from where it is if it turns around.
function renderCompass() {
  const b = $('#znorth'), deg = state.rot || 0, show = !!deg, shown = !b.hidden && !b.dataset.leaving;
  if (show !== shown) {
    const cs = getComputedStyle(b), from = b.hidden ? { height: '0px', opacity: 0 } : { height: cs.height, opacity: cs.opacity };
    b.getAnimations().forEach(a => a.cancel());
    b.hidden = false;
    if (show) {
      delete b.dataset.leaving;
      play(b, [from, { height: '34px', opacity: 1 }], 300, SNAP);
    } else {
      b.dataset.leaving = '1';
      const gone = () => { if (b.dataset.leaving) { b.hidden = true; delete b.dataset.leaving; } };
      const a = play(b, [from, { height: '0px', opacity: 0 }], 220, 'ease-in');
      if (a) a.onfinish = gone; else gone();
    }
  }
  if (!show) return;
  b.firstChild.style.transform = `rotate(${deg}deg)`;
  b.dataset.tip = `Overlay turned ${Math.round(Math.abs(deg))}° ${deg > 0 ? 'clockwise' : 'anticlockwise'}. Click to turn it back to north.`;
}

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('#opts-pop').hidden) toggleOpts(false);
  else if (pick) setPick(null);
  else if (draft) cancelEditor();
  else if (edit) closePicker(false);
});
if (!$('#zlock')) { // a cached copy of the page from before the lock button existed
  const b = document.createElement('button');
  b.id = 'zlock';
  b.setAttribute('aria-label', 'Lock the overlay');
  $('#zoomctl').prepend(b);
}
if (!$('#znorth')) { // a cached copy of the page from before the compass existed
  const b = document.createElement('button');
  b.id = 'znorth';
  b.hidden = true;
  b.setAttribute('aria-label', 'Turn the overlay back to north');
  $('#zlock').after(b);
}
$('#znorth').innerHTML = ICON.north;
$('#znorth').addEventListener('click', () => { if (state.rot) glideTurn(0, overMiddle()); });
$('#zlock').addEventListener('click', () => {
  state.lock = !state.lock;
  renderToolbar();
  stage.classList.remove('can-grab');
  toast(state.lock ? 'Overlay locked. Dragging moves the map.' : 'Overlay unlocked. Drag it to move it.', 2600);
  save();
});
$('#zin').addEventListener('click', () => mapA.zoomIn(1));
$('#zout').addEventListener('click', () => mapA.zoomOut(1));
$('#zfit').addEventListener('click', fitAll);

// ---------- go ----------
function update() {
  compute('base');
  compute('over');
  syncSlaves(); // the overlay city or its anchor may have changed without the base map moving
  if (edit) renderPicker(); else $('#picker').classList.remove('open'); // the drawer slides over the panel
  renderCities();
  renderPlaces();
  renderOptions();
  syncModal();
  renderToolbar();
  measureSheet();
  if (!edit) $('#tip').hidden = true;
  draw();
  save();
}

// Small screens: map controls sit just above the bottom sheet, so its height is published to CSS. Once the sheet
// swipes (below) that is the part of it on screen, which changes on every frame of a swipe.
const measureSheet = () => document.documentElement.style.setProperty('--sheet-h', Math.max(0, Math.round(sheet.root
  ? stage.getBoundingClientRect().bottom - $('#left').getBoundingClientRect().top : $('#left').offsetHeight)) + 'px');

// ---------- phones: the panel is a sheet that swipes ----------
// Silk (silkhq.com) gives it native swipe physics. It rests fully up, or peeking with just the title and the
// headline ratio so the map gets the screen; it steps down by itself while the map options are open. Silk is a
// React library, so phones alone load React and Silk, from a CDN (Silk is used under its free non-commercial
// license, which rules out keeping a copy of it here). Until they arrive, or if they never do, the panel is the
// plain sheet the stylesheet makes it.
const PHONE = matchMedia('(max-width: 760px)');
const SILK = 'https://esm.sh/@silk-hq/components@0.11.0';
const REACT = 'react@19.2.0', REACT_DOM = 'react-dom@19.2.0';
const sheet = {
  root: null, layer: null, home: null, loading: null,
  detent: 2,              // 1 peeking, 2 fully up (0 would be off screen, which this sheet never is)
  status: 'idleInside',   // Silk's travel status: a step cannot start while another is under way
  want: null,             // a step asked for while one was under way
  lowered: false,         // stepped down for the map options, so it goes back up when they close
  step: null,             // the component's detent setter
};
// The peek shows the panel down to the end of the ratio line, and its padding.
const peekHeight = () => {
  const hero = $('#cities .hero');
  return hero ? Math.floor(hero.getBoundingClientRect().bottom - $('#panel').getBoundingClientRect().top) : 120;
};
function stepSheet(d) {
  sheet.want = d;
  if (sheet.step && sheet.status !== 'stepping') settleSheet();
}
function settleSheet() {
  if (sheet.want != null && sheet.want !== sheet.detent) { sheet.detent = sheet.want; sheet.step(sheet.want); }
  sheet.want = null;
}
function loadSilk() {
  return sheet.loading ||= Promise.all([
    import(`https://esm.sh/${REACT}`),
    import(`https://esm.sh/${REACT_DOM}/client?deps=${REACT}`),
    import(`${SILK}?deps=${REACT},${REACT_DOM}`),
    new Promise((ok, fail) => document.head.prepend(Object.assign(document.createElement('link'), // before style.css, which overrides its defaults
      { rel: 'stylesheet', href: `${SILK}/dist/main-unlayered.css`, onload: ok, onerror: fail }))),
  ]).catch(err => { sheet.loading = null; throw err; });
}
async function mountSheet() {
  let mods;
  try { mods = await loadSilk(); } catch (err) { console.warn('Silk did not load: the panel stays a plain sheet.', err); return; }
  if (sheet.root || !PHONE.matches) return;
  const [{ createElement: h, useState, useEffect }, { createRoot }, { Sheet }] = mods;
  const left = $('#left');
  sheet.home = { parent: left.parentNode, next: left.nextSibling };
  function PanelSheet() {
    const [detent, setDetent] = useState(sheet.detent);
    const [peek, setPeek] = useState(peekHeight);
    useEffect(() => {
      sheet.step = setDetent;
      const ro = new ResizeObserver(() => setPeek(peekHeight())); // the ratio line changes with the cities, and with the width
      ro.observe($('#cities'));
      return () => { ro.disconnect(); sheet.step = null; };
    }, []);
    return h(Sheet.Root, {
      license: 'non-commercial',
      presented: true, onPresentedChange() {},
      activeDetent: detent, onActiveDetentChange: d => { sheet.detent = d; setDetent(d); },
    }, h(Sheet.View, {
      className: 'sheet-view',
      detents: `${peek}px`,
      swipeDismissal: false,  // it is the app's panel, not a dialog: swiping down stops at the peek
      inertOutside: false,    // and the map stays usable around it
      enteringAnimationSettings: { skip: true }, // it is on screen already: Silk takes it over where it stands
      onClickOutside: { dismiss: false, stopOverlayPropagation: false },
      onEscapeKeyDown: { dismiss: false, stopOverlayPropagation: false },
      onPresentAutoFocus: { focus: false },
      onTravel: measureSheet,
      onTravelEnd: measureSheet,
      onTravelStatusChange: s => { sheet.status = s; if (s === 'idleInside') settleSheet(); },
    }, h(Sheet.Content, { className: 'sheet-content' },
      h(Sheet.BleedingBackground, { className: 'sheet-bleed' }),
      h(Sheet.SpecialWrapper.Root, null, h(Sheet.SpecialWrapper.Content, null, // Safari swipes a non-modal sheet only through these
        h(Sheet.Handle, { className: 'sheet-handle', action: { type: 'step', detent: detent === 1 ? 2 : 1 } },
          detent === 1 ? 'Show the whole panel' : 'Lower the panel'),
        // the panel itself moves in here, ahead of Silk measuring it (a child's ref is set before its parents' effects run)
        h('div', { className: 'sheet-scroll', ref: el => { if (el && !el.contains(left)) el.append(left); } }))))));
  }
  sheet.layer = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'sheet-layer' }));
  document.documentElement.classList.add('silk');
  sheet.root = createRoot(sheet.layer);
  sheet.root.render(h(PanelSheet));
}
function unmountSheet() {
  if (!sheet.root) return;
  sheet.home.parent.insertBefore($('#left'), sheet.home.next);
  sheet.root.unmount();
  sheet.layer.remove();
  Object.assign(sheet, { root: null, layer: null, step: null, want: null, lowered: false, status: 'idleInside' });
  document.documentElement.classList.remove('silk');
  measureSheet();
}
PHONE.addEventListener('change', () => (PHONE.matches ? mountSheet() : unmountSheet()));
if (PHONE.matches) mountSheet();
new ResizeObserver(measureSheet).observe($('#left'));
mapA.setView(city[state.base].center, 11);
ready = true;
turnMapB();
syncSlaves();
update();
// The map comes back where it was left, as long as the base city is the same one.
const cam = state.cam;
if (cam && cam.base === state.base && isFinite(cam.lat) && isFinite(cam.lng) && isFinite(cam.zoom)) {
  mapA.setView([cam.lat, cam.lng], state.street ? Math.round(cam.zoom) : cam.zoom, { animate: false });
} else fitAll(false);
renderPlaces(); // the line-up control reads positions, which the fit just changed
// Remember the camera once it settles (not on every frame of a glide).
let camTimer = 0;
mapA.on('moveend', () => {
  clearTimeout(camTimer);
  const keep = () => {
    if (gliding) { camTimer = setTimeout(keep, 200); return; }
    const c = mapA.getCenter();
    state.cam = { base: state.base, lat: +c.lat.toFixed(5), lng: +c.lng.toFixed(5), zoom: +mapA.getZoom().toFixed(3) };
    save();
  };
  camTimer = setTimeout(keep, 300);
});
for (const c of state.commutes) if (done(c) && !c.route) routeCommute(c);
if (!state.hinted && !edit) toast(`Drag ${V.over.c.name} to move it across ${V.base.c.name}. ${matchMedia('(pointer: coarse)').matches ? 'Twist two fingers' : 'Shift-drag'} to turn it.`, 30000);
window.cityOverlay = { mapA, mapB, mapT, state, V, city, builtShape, builtParts }; // handy in the console
})();
