"""Fetch ocean polygons around the coastal cities from OpenFreeMap vector tiles (OpenMapTiles schema, OSM data).
Usage: python3 fetch_sea.py RAW_DIR TILE_URL_TEMPLATE [city,city]
Writes RAW_DIR/sea_<city>.json: {"polys": [[ring, ...], ...]} in lon/lat, one entry per tile polygon."""
import gzip, json, math, sys, time, urllib.request

RAW, TEMPLATE = sys.argv[1], sys.argv[2]
Z = 13
UA = "city-overlay-builder/0.1"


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
        if wt == 0:
            v, i = varint(buf, i)
        elif wt == 2:
            l, i = varint(buf, i); v = buf[i:i + l]; i += l
        elif wt == 5:
            v = buf[i:i + 4]; i += 4
        elif wt == 1:
            v = buf[i:i + 8]; i += 8
        else:
            raise ValueError("wire type %d" % wt)
        yield fn, wt, v


def packed(buf):
    i, out = 0, []
    while i < len(buf):
        v, i = varint(buf, i); out.append(v)
    return out


zz = lambda n: (n >> 1) ^ -(n & 1)


def ocean_polys(tile):
    """Yield polygons (list of rings in tile units) plus the layer extent, for water features with class=ocean."""
    for fn, _, layer in fields(tile):
        if fn != 3:
            continue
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
        if name != "water":
            continue
        for feat in feats:
            tags, gtype, geom = [], 0, []
            for f, wt, v in fields(feat):
                if f == 2: tags = packed(v)
                elif f == 3: gtype = v
                elif f == 4: geom = packed(v)
            props = {keys[tags[i]]: values[tags[i + 1]] for i in range(0, len(tags), 2)}
            if gtype != 3 or props.get("class") != "ocean":
                continue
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
            polys = []
            for r in rings:
                a = sum(r[k - 1][0] * r[k][1] - r[k][0] * r[k - 1][1] for k in range(len(r)))
                if a > 0 or not polys:
                    polys.append([r])
                else:
                    polys[-1].append(r)
            for p in polys:
                yield p, extent


def tile_xy(lon, lat):
    n = 2 ** Z
    return int((lon + 180) / 360 * n), int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)


def to_lonlat(tx, ty, px, py, extent):
    n = 2 ** Z
    lon = (tx + px / extent) / n * 360 - 180
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (ty + py / extent) / n))))
    return [round(lon, 6), round(lat, 6)]


def bbox(geom):
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    xs = [p[0] for poly in polys for p in poly[0]]; ys = [p[1] for poly in polys for p in poly[0]]
    return min(xs), min(ys), max(xs), max(ys)


def fetch(tx, ty):
    url = TEMPLATE.replace("{z}", str(Z)).replace("{x}", str(tx)).replace("{y}", str(ty))
    for attempt in range(3):
        try:
            data = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=60).read()
            return gzip.decompress(data) if data[:2] == b"\x1f\x8b" else data
        except Exception as e:
            err = e; time.sleep(2)
    raise err


SOURCES = {"telaviv": ("il_munis.json", 34.84), "ashdod": ("ashdod_clean.json", 99), "haifa": ("haifa_munis.json", 99),
           "greifswald": ("greifswald.json", 99), "vancouver": ("van_all.json", 999)}
ONLY = sys.argv[3].split(",") if len(sys.argv) > 3 else list(SOURCES)  # optional: just these cities
for city, (fname, west_of) in SOURCES.items():
    if city not in ONLY:
        continue
    tiles = set()
    for f in json.load(open(RAW + "/" + fname))["features"]:
        x0, y0, x1, y1 = bbox(f["geometry"])
        if x0 > west_of:  # clearly inland
            continue
        (ax, ay), (bx, by) = tile_xy(x0, y1), tile_xy(x1, y0)
        tiles.update((x, y) for x in range(ax, bx + 1) for y in range(ay, by + 1))
    polys = []
    for tx, ty in sorted(tiles):
        for poly, extent in ocean_polys(fetch(tx, ty)):
            polys.append([[to_lonlat(tx, ty, px, py, extent) for px, py in ring] for ring in poly])
        time.sleep(0.05)
    json.dump({"polys": polys}, open("%s/sea_%s.json" % (RAW, city), "w"))
    print(city, "tiles", len(tiles), "ocean polygons", len(polys), "points", sum(len(r) for p in polys for r in p))
