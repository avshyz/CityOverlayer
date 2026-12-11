"""Built-up area per district from OSM land use (OpenFreeMap vector tiles, OpenMapTiles schema).
Usage: python3 fetch_built.py RAW_DIR TILE_URL_TEMPLATE [city,city]  (with cities, others are kept from built.json)
Rasterises built land use and each district onto one grid (about 25 m cells), closes the gaps that
streets leave between blocks, and counts the overlap.
Writes RAW_DIR/built.json: {city: {unit_id: {"b": built km2, "bi": built km2 inside Berlin's ring}}}
and RAW_DIR/built_shapes.json: {city: multipolygon}, the built-up land as coarse shapes. They reach a
little past the city's edge; the page cuts them to whatever part of the city is selected."""
import gzip, json, math, os, sys, time, urllib.request

RAW, TEMPLATE = sys.argv[1], sys.argv[2]
Z, CELLS = 12, 256            # grid cells per tile side
N = (2 ** Z) * CELLS
UA = "city-overlay-builder/0.1"
BUILT = {"residential", "commercial", "industrial", "retail", "garages", "school", "university", "college",
         "kindergarten", "library", "hospital", "railway", "bus_station"}
# Mapped open space is taken back out, because in some cities one residential polygon blankets everything.
OPEN_LANDUSE = {"cemetery", "pitch", "playground", "track", "zoo", "quarry"}
OPEN_LAYERS = {"landcover", "park", "water"}
# The park layer holds protected areas, and some protect what is built, not open land: a heritage site can be a
# whole old town (Jerusalem's Old City). The land in them that really is open is mapped as land cover anyway.
HERITAGE = {"World Heritage Convention", "historic", "National Monument", "cultural_assets", "Bodendenkmal", "Gesamtanlage"}
# and per city, more protected areas that take in built land: Jerusalem's national park around the Old City walls
# holds Yemin Moshe, Mount Zion and the houses of the City of David (its other national parks are open land
# mapped as land cover)
NOT_OPEN = {"jerusalem": {"national_park"}}


def varint(buf, i):
    shift = result = 0
    while True:
        b = buf[i]; i += 1
        result |= (b & 0x7F) << shift
        if not b & 0x80:
            return result, i
        shift += 7


def fields(buf):
    i, n = 0, len(buf)
    while i < n:
        key, i = varint(buf, i)
        fn, wt = key >> 3, key & 7
        if wt == 0: v, i = varint(buf, i)
        elif wt == 2:
            l, i = varint(buf, i); v = buf[i:i + l]; i += l
        elif wt == 5: v = buf[i:i + 4]; i += 4
        elif wt == 1: v = buf[i:i + 8]; i += 8
        else: raise ValueError(wt)
        yield fn, wt, v


def packed(buf):
    i, out = 0, []
    while i < len(buf):
        v, i = varint(buf, i); out.append(v)
    return out


zz = lambda n: (n >> 1) ^ -(n & 1)


def landuse_rings(tile, not_open=frozenset()):
    """Yield (kind, rings, extent) per polygon feature, kind 'built' or 'open'; rings in tile units, filled even-odd.
    Park-layer areas whose class is in not_open are left out."""
    for fn, _, layer in fields(tile):
        if fn != 3: continue
        name, keys, values, feats, extent = None, [], [], [], 4096
        for f, wt, v in fields(layer):
            if f == 1: name = v.decode()
            elif f == 2: feats.append(v)
            elif f == 3: keys.append(v.decode())
            elif f == 4:
                val = None
                for vf, vwt, vv in fields(v):
                    val = vv.decode() if vf == 1 else vv
                values.append(val)
            elif f == 5: extent = v
        if name != "landuse" and name not in OPEN_LAYERS: continue
        for feat in feats:
            tags, gtype, geom = [], 0, []
            for f, wt, v in fields(feat):
                if f == 2: tags = packed(v)
                elif f == 3: gtype = v
                elif f == 4: geom = packed(v)
            props = {keys[tags[i]]: values[tags[i + 1]] for i in range(0, len(tags), 2)}
            if gtype != 3: continue
            if name == "park" and props.get("class") in not_open: continue
            if name in OPEN_LAYERS or props.get("class") in OPEN_LANDUSE: kind = "open"
            elif props.get("class") in BUILT: kind = "built"
            else: continue
            rings, ring, x, y, i = [], [], 0, 0, 0
            while i < len(geom):
                cmd, count = geom[i] & 7, geom[i] >> 3; i += 1
                if cmd == 7:
                    if ring: rings.append(ring)
                    ring = []
                    continue
                for _ in range(count):
                    x += zz(geom[i]); y += zz(geom[i + 1]); i += 2
                    if cmd == 1: ring = []
                    ring.append((x, y))
            yield kind, rings, extent


def gx(lon): return (lon + 180) / 360 * N
def gy(lat): return (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * N
def lat_of(y): return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / N))))


def spans(rings, y0, h):
    """Even-odd scanline fill of rings (grid coords). Yields (row, x_start, x_end) for cell centres inside."""
    edges = []
    for r in rings:
        for k in range(len(r)):
            (x1, y1), (x2, y2) = r[k - 1], r[k]
            if y1 != y2:
                edges.append((x1, y1, x2, y2) if y1 < y2 else (x2, y2, x1, y1))
    if not edges: return
    lo = max(0, int(math.floor(min(e[1] for e in edges) - y0)))
    hi = min(h - 1, int(math.ceil(max(e[3] for e in edges) - y0)))
    for row in range(lo, hi + 1):
        yc = row + y0 + 0.5
        xs = sorted(x1 + (yc - y1) * (x2 - x1) / (y2 - y1) for x1, y1, x2, y2 in edges if y1 <= yc < y2)
        for a, b in zip(xs[::2], xs[1::2]):
            yield row, int(math.ceil(a - 0.5)), int(math.floor(b - 0.5))  # cells whose centre lies in [a, b]


def fetch(tx, ty):
    cache = os.path.join(RAW, "tiles", "%d_%d_%d.pbf" % (Z, tx, ty))
    if os.path.exists(cache):
        return open(cache, "rb").read()
    data = download(tx, ty)
    os.makedirs(os.path.dirname(cache), exist_ok=True)
    open(cache, "wb").write(data)
    time.sleep(0.05)
    return data


def download(tx, ty):
    url = TEMPLATE.replace("{z}", str(Z)).replace("{x}", str(tx)).replace("{y}", str(ty))
    for attempt in range(3):
        try:
            data = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=60).read()
            return gzip.decompress(data) if data[:2] == b"\x1f\x8b" else data
        except Exception as e:
            err = e; time.sleep(2)
    raise err


# ---------- built-up land as shapes ----------
CLOSE, OPEN = 2, 1                      # in cells: gaps up to ~4 cells are bridged, strips under ~3 cells go
MIN_PATCH_KM2, MIN_HOLE_KM2 = 0.03, 0.05
TOL = 1.2                               # outline simplification, in cells
BITS = bytes([48, 49]) + bytes(254)
UNBITS = bytes.maketrans(b"01", b"\x00\x01")


def to_bits(rows):
    """Each row of 0/1 cells as one integer, bit c = column c, so whole rows combine in one operation."""
    return [int(bytes(r)[::-1].translate(BITS), 2) for r in rows]


def from_bits(rows, w): return [bytearray(bin(r)[2:].zfill(w)[::-1].encode().translate(UNBITS)) for r in rows]


def dilate(rows, m, square):
    h = [(r | (r << 1) | (r >> 1)) & m for r in rows]
    src, n = (h if square else rows), len(rows)
    return [h[i] | (src[i - 1] if i else 0) | (src[i + 1] if i + 1 < n else 0) for i in range(n)]


def erode(rows, m, square):
    h = [r & (r << 1) & (r >> 1) for r in rows]
    src, n = (h if square else rows), len(rows)
    return [h[i] & (src[i - 1] if i else 0) & (src[i + 1] if i + 1 < n else 0) for i in range(n)]


def morph(rows, m, steps):
    """steps: +n dilates n times, -n erodes n times; square and cross alternate, which rounds the corners."""
    for n in steps:
        for k in range(abs(n)):
            rows = (dilate if n > 0 else erode)(rows, m, k % 2 == 0)
    return rows


def trace(rows, w):
    """Outlines of the set cells as rings of grid corners: outer rings run clockwise on screen, holes the other way."""
    W, nxt, n = w + 1, {}, len(rows)
    for r, row in enumerate(rows):
        if not row: continue
        up, dn = (rows[r - 1] if r else 0), (rows[r + 1] if r + 1 < n else 0)
        for kind, mask in enumerate((row & ~up, row & ~dn, row & ~(row << 1), row & ~(row >> 1))):
            while mask:
                low = mask & -mask; c = low.bit_length() - 1; mask ^= low
                x1, y1, x2, y2 = ((c, r, c + 1, r), (c + 1, r + 1, c, r + 1), (c, r + 1, c, r), (c + 1, r, c + 1, r + 1))[kind]
                nxt.setdefault(y1 * W + x1, []).append(y2 * W + x2)
    dirof = lambda a, b: {1: 0, W: 1, -1: 2, -W: 3}[b - a]      # right, down, left, up
    def choose(a, b, cand):  # where two cells touch at a corner, turn right: each keeps its own outline
        if len(cand) == 1: return cand[0]
        want = (dirof(a, b) + 1) % 4
        return next((c for c in cand if dirof(b, c) == want), cand[0])
    rings = []
    while nxt:
        start = next(iter(nxt))
        b0 = nxt[start][0]
        a, b, pts = start, b0, []
        while True:
            lst = nxt[a]; lst.remove(b)
            if not lst: del nxt[a]
            c = choose(a, b, nxt.get(b, []) + ([b0] if b == start else []))
            if dirof(b, c) != dirof(a, b): pts.append((b % W, b // W))   # corners only
            if b == start and c == b0: break
            a, b = b, c
        rings.append(pts)
    return rings


def ring_area(r): return sum(r[i - 1][0] * r[i][1] - r[i][0] * r[i - 1][1] for i in range(len(r))) / 2


def dp(pts, tol):
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    stack, t2 = [(0, len(pts) - 1)], tol * tol
    while stack:
        i, j = stack.pop()
        if j - i < 2: continue
        (x1, y1), (x2, y2) = pts[i], pts[j]
        dx, dy = x2 - x1, y2 - y1; l2 = dx * dx + dy * dy
        best, bi = -1.0, -1
        for k in range(i + 1, j):
            px, py = pts[k]
            t = 0 if not l2 else max(0, min(1, ((px - x1) * dx + (py - y1) * dy) / l2))
            d2 = (px - x1 - t * dx) ** 2 + (py - y1 - t * dy) ** 2
            if d2 > best: best, bi = d2, k
        if best > t2:
            keep[bi] = True; stack.append((i, bi)); stack.append((bi, j))
    return [p for p, k in zip(pts, keep) if k]


def simplify(ring, tol):
    if len(ring) < 5: return ring
    x0, y0 = ring[0]
    k = max(range(len(ring)), key=lambda i: (ring[i][0] - x0) ** 2 + (ring[i][1] - y0) ** 2)
    return dp(ring[:k + 1], tol)[:-1] + dp(ring[k:] + [ring[0]], tol)[:-1]


def in_ring(pt, r):
    x, y = pt; inside = False
    for i in range(len(r)):
        (x1, y1), (x2, y2) = r[i - 1], r[i]
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1): inside = not inside
    return inside


def tidy(built, w):
    """Close the gaps streets and narrow rivers leave between blocks, then drop thin strips such as railway lines."""
    return morph(to_bits(built), (1 << w) - 1, [CLOSE, -CLOSE, -OPEN, OPEN])


def shapes(rows, inside, w, x0, y0, cell_km2):
    """Tidied built-up cells (bit rows) as outlines: [[outer, hole, ...], ...] in lon/lat."""
    near = morph(to_bits(inside), (1 << w) - 1, [3])
    rows = [a & b for a, b in zip(rows, near)]
    outers, holes = [], []
    for r in trace(rows, w):
        a = ring_area(r)
        if a > 0 and a * cell_km2 >= MIN_PATCH_KM2: outers.append((a, r))
        elif a < 0 and -a * cell_km2 >= MIN_HOLE_KM2: holes.append(r)
    outers.sort(key=lambda o: o[0])                       # smallest first: a hole belongs to the tightest patch around it
    boxes = [(min(p[0] for p in r), min(p[1] for p in r), max(p[0] for p in r), max(p[1] for p in r)) for _, r in outers]
    polys = [[r] for _, r in outers]
    for hr in holes:
        pt = (hr[0][0] + (hr[1][0] - hr[0][0]) * 0.5, hr[0][1] + (hr[1][1] - hr[0][1]) * 0.5)  # midpoint of its first edge
        for i, (_, r) in enumerate(outers):
            bx = boxes[i]
            if bx[0] <= pt[0] <= bx[2] and bx[1] <= pt[1] <= bx[3] and in_ring(pt, r):
                polys[i].append(hr); break
    ll = lambda p: [round((x0 + p[0]) / N * 360 - 180, 5), round(lat_of(y0 + p[1]), 5)]
    out = []
    for poly in polys:
        rings = []
        for k, r in enumerate(poly):
            s = [ll(p) for p in simplify(r, TOL)]
            if len(s) >= 3: rings.append(s + [s[0]])
            elif k == 0: break
        if rings: out.append(rings)
    return out


def polys_of(g): return [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]


def load(name): return json.load(open(os.path.join(RAW, name)))["features"]


CITIES = {  # each loads only when its city is fetched, so RAW_DIR needs just the files of the cities asked for
    "berlin": lambda: [("b" + f["properties"]["sch"][6:], f["geometry"]) for f in load("berlin_ortsteile.json")],
    "vienna": lambda: [("v%02d" % f["properties"]["BEZNR"], f["geometry"]) for f in load("vienna_bezirke.json")],
    "telaviv": lambda: [("t%d" % f["properties"]["osm_id"], f["geometry"]) for f in load("il_munis.json")],
    "haifa": lambda: [("h%d" % f["properties"]["osm_id"], f["geometry"]) for f in load("haifa_munis.json")],
    "ashdod": lambda: [("a1", f["geometry"]) for f in load("ashdod_clean.json")],
    "weimar": lambda: [("w1", f["geometry"]) for f in load("weimar.json")],
    "greifswald": lambda: [("g1", f["geometry"]) for f in load("greifswald.json")],
    "rehovot": lambda: [("r1", f["geometry"]) for f in load("rehovot.json")],
    "eshhar": lambda: [("e1", f["geometry"]) for f in load("eshhar.json")],
    "whistler": lambda: [("wh1", f["geometry"]) for f in load("whistler.json")],
    "vancouver": lambda: [(f["properties"]["id"], f["geometry"]) for f in load("van_all.json")],
    "jerusalem": lambda: [(f["properties"]["id"], f["geometry"]) for f in load("jer_all.json")],
    "tehran": lambda: [(f["properties"]["id"], f["geometry"]) for f in load("tehran_districts.json")],
    "leipzig": lambda: [("l" + f["properties"]["ot_nr"], f["geometry"]) for f in load("leipzig_ortsteile.json")],
}
ONLY = sys.argv[3].split(",") if len(sys.argv) > 3 else list(CITIES)  # optional: just these cities
# a city with a ring also gets "bi", its built-up land inside the ring: Berlin's S-Bahn ring, West Jerusalem,
# the old towns of Weimar and Greifswald
RINGS = {"berlin": "berlin_uz.json", "jerusalem": "jer_west.json", "weimar": "weimar_altstadt.json", "greifswald": "greifswald_altstadt.json"}
# places whose built land use is mostly not mapped: the whole area is taken as built (minus the open land mapped
# inside it, as everywhere else). Eshhar is a village mapped only as an area; Tehran's housing is mapped as
# neighbourhoods, not as residential land use, and there this overstates it, as its unmapped open land is counted.
OUTLINE_BUILT = {"eshhar", "tehran"}

BUILT_FILE, SHAPES_FILE = os.path.join(RAW, "built.json"), os.path.join(RAW, "built_shapes.json")
out = json.load(open(BUILT_FILE)) if os.path.exists(BUILT_FILE) and len(ONLY) < len(CITIES) else {}
out_shapes = json.load(open(SHAPES_FILE)) if os.path.exists(SHAPES_FILE) and len(ONLY) < len(CITIES) else {}
for city, units in CITIES.items():
    if city not in ONLY:
        continue
    units = units()
    pts = [p for _, g in units for poly in polys_of(g) for p in poly[0]]
    x0, x1 = int(gx(min(p[0] for p in pts))) - 1, int(gx(max(p[0] for p in pts))) + 2
    y0, y1 = int(gy(max(p[1] for p in pts))) - 1, int(gy(min(p[1] for p in pts))) + 2
    w, h = x1 - x0, y1 - y0
    built = [bytearray(w) for _ in range(h)]
    openg = [bytearray(w) for _ in range(h)]
    ntiles = 0
    for tx in range(x0 // CELLS, x1 // CELLS + 1):
        for ty in range(y0 // CELLS, y1 // CELLS + 1):
            ntiles += 1
            for kind, rings, extent in landuse_rings(fetch(tx, ty), HERITAGE | NOT_OPEN.get(city, set())):
                k = CELLS / extent
                grid = [[(tx * CELLS + px * k - x0, ty * CELLS + py * k) for px, py in r] for r in rings]
                target = built if kind == "built" else openg
                for row, a, b in spans(grid, y0, h):
                    a, b = max(a, 0), min(b, w - 1)
                    if b >= a: target[row][a:b + 1] = b"\x01" * (b - a + 1)
    if city in OUTLINE_BUILT:
        for _, geom in units:
            for poly in polys_of(geom):
                for row, a, b in spans([[(gx(p[0]) - x0, gy(p[1])) for p in r] for r in poly], y0, h):
                    a, b = max(a, 0), min(b, w - 1)
                    if b >= a: built[row][a:b + 1] = b"\x01" * (b - a + 1)
    built = [bytearray(1 if s and not o else 0 for s, o in zip(br, orow)) for br, orow in zip(built, openg)]
    rows = tidy(built, w)
    built = from_bits(rows, w)   # the figures count the same tidied cells the shapes are drawn from
    ring = [bytearray(w) for _ in range(h)]
    if city in RINGS:
        for poly in [poly for f in load(RINGS[city]) for poly in polys_of(f["geometry"])]:
            for row, a, b in spans([[(gx(p[0]) - x0, gy(p[1])) for p in r] for r in poly], y0, h):
                a, b = max(a, 0), min(b, w - 1)
                if b >= a: ring[row][a:b + 1] = b"\x01" * (b - a + 1)
    res = {}
    inside = [bytearray(w) for _ in range(h)]
    for uid, geom in units:
        tot = bu = bi = 0.0
        for poly in polys_of(geom):
            for row, a, b in spans([[(gx(p[0]) - x0, gy(p[1])) for p in r] for r in poly], y0, h):
                a, b = max(a, 0), min(b, w - 1)
                if b < a: continue
                cell = (40075.016686 / N * math.cos(math.radians(lat_of(row + y0 + 0.5)))) ** 2  # km2 per cell
                seg = built[row][a:b + 1]
                inside[row][a:b + 1] = b"\x01" * (b - a + 1)
                tot += (b - a + 1) * cell
                bu += seg.count(1) * cell
                if city in RINGS:
                    rs = ring[row][a:b + 1]
                    bi += sum(1 for s, r in zip(seg, rs) if s and r) * cell
        e = res.setdefault(uid, {"b": 0.0, "bi": 0.0, "t": 0.0})
        e["b"] += bu; e["bi"] += bi; e["t"] += tot
    out[city] = {k: {"b": round(v["b"], 3), **({"bi": round(v["bi"], 3)} if city in RINGS else {})} for k, v in res.items()}
    T = sum(v["t"] for v in res.values()); B = sum(v["b"] for v in res.values())
    print("%-8s tiles %3d  area %7.1f km2  built-up %6.1f km2 (%.0f%%)" % (city, ntiles, T, B, 100 * B / T), flush=True)
    cell_km2 = (40075.016686 / N * math.cos(math.radians(lat_of(y0 + h / 2)))) ** 2
    out_shapes[city] = sh = shapes(rows, inside, w, x0, y0, cell_km2)
    print("         shapes %4d  rings %4d  points %6d  %4d KB" % (len(sh), sum(len(p) for p in sh), sum(len(r) for p in sh for r in p),
                                                                 len(json.dumps(sh, separators=(",", ":"))) // 1024), flush=True)
json.dump(out, open(BUILT_FILE, "w"))
json.dump(out_shapes, open(SHAPES_FILE, "w"), separators=(",", ":"))
