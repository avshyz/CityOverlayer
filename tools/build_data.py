"""Build data/*.js from raw boundary downloads (stdlib only).

Usage: python3 tools/build_data.py RAW_DIR [city,city]  (with cities, only those data/*.js are rebuilt)

RAW_DIR must hold:
  berlin_ortsteile.json  gdi.berlin.de WFS alkis_ortsteile:ortsteile (EPSG:4326, GeoJSON)
  berlin_uz.json         gdi.berlin.de WFS umweltzone:umweltzone (the S-Bahn ring zone)
  vienna_bezirke.json    data.wien.gv.at WFS ogdwien:BEZIRKSGRENZEOGD
  il_munis.json          Gush Dan's municipalities, OSM admin boundaries via Nominatim (tools/fetch_il.py;
                         props: name, name_he, osm_id, ring)
  ashdod_clean.json      OSM admin boundary of Ashdod
  haifa_munis.json       OSM admin boundaries of Haifa, the Krayot, Nesher and Tirat Carmel
  weimar.json            OSM admin boundary of Weimar
  greifswald.json        OSM admin boundary of Greifswald
  rehovot.json           OSM admin boundary of Rehovot (tools/fetch_il.py)
  eshhar.json            OSM place area of Eshhar, a village in Misgav with no boundary of its own (tools/fetch_boundary.py)
  whistler.json          OSM admin boundary of the Resort Municipality of Whistler (tools/fetch_boundary.py)
  van_all.json           Vancouver's 22 local areas and its neighbouring municipalities (tools/fetch_vancouver.py)
  jer_all.json           Jerusalem's neighbourhoods fitted to its municipal boundary (tools/fetch_jerusalem.py)
  jer_west.json          West Jerusalem, west of the 1949 armistice line (tools/fetch_jerusalem.py)
  tehran_districts.json  Tehran's 22 municipal districts, OSM admin boundaries (tools/fetch_tehran.py)
  leipzig_ortsteile.json geodienste.leipzig.de WFS OpenData:ortsteil (EPSG:4326, GeoJSON)
  weimar_altstadt.json, greifswald_altstadt.json  the two old towns as outlines (tools/fetch_altstadt.py)
  built.json             built-up km2 per district from OSM land use (tools/fetch_built.py), optional
  population.json        residents per district (tools/fetch_population.py), optional
  sea_<city>.json        ocean polygons from OpenFreeMap vector tiles (OSM data), for the coastal cities

Simplification is topology-aware: borders shared by two districts are cut into
arcs at junctions and each arc is simplified once, so neighbours stay gap-free.
"""
import json, math, os, sys

RAW = sys.argv[1]
ONLY = sys.argv[2].split(",") if len(sys.argv) > 2 else None  # optional: just these cities
want = lambda city: ONLY is None or city in ONLY
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
TOL_M = 12.0

BEZIRKE = {"01": "Mitte", "02": "Friedrichshain-Kreuzberg", "03": "Pankow", "04": "Charlottenburg-Wilmersdorf",
           "05": "Spandau", "06": "Steglitz-Zehlendorf", "07": "Tempelhof-Schöneberg", "08": "Neukölln",
           "09": "Treptow-Köpenick", "10": "Marzahn-Hellersdorf", "11": "Lichtenberg", "12": "Reinickendorf"}


def polys_of(geom):
    return [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]


def clean_ring(ring, nd=6):
    out = []
    for p in ring:
        q = (round(p[0], nd), round(p[1], nd))
        if not out or out[-1] != q:
            out.append(q)
    if len(out) > 1 and out[0] == out[-1]:
        out.pop()
    return out


def dp(points, tol, lat0):
    """Douglas-Peucker on an open polyline; keeps both ends."""
    if len(points) < 3:
        return list(points)
    kx = math.cos(math.radians(lat0)) * 111320.0
    ky = 110540.0
    xy = [(p[0] * kx, p[1] * ky) for p in points]
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = xy[a]
        bx, by = xy[b]
        dx, dy = bx - ax, by - ay
        l2 = dx * dx + dy * dy
        best, bi = -1.0, -1
        for i in range(a + 1, b):
            px, py = xy[i]
            if l2 == 0:
                d = math.hypot(px - ax, py - ay)
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2))
                d = math.hypot(px - (ax + t * dx), py - (ay + t * dy))
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True
            stack.append((a, bi))
            stack.append((bi, b))
    return [p for p, k in zip(points, keep) if k]


def simplify_closed(arc, tol, lat0):
    """arc[0] == arc[-1]; split at the vertex farthest from the start so DP has two anchors."""
    if len(arc) < 5:
        return arc
    s = arc[0]
    far = max(range(1, len(arc) - 1), key=lambda i: (arc[i][0] - s[0]) ** 2 + (arc[i][1] - s[1]) ** 2)
    return dp(arc[:far + 1], tol, lat0)[:-1] + dp(arc[far:], tol, lat0)


def simplify_topology(units, tol):
    """units: list of dicts with 'polys' = [[ring, ...], ...] of cleaned rings (no closing point)."""
    nbrs = {}
    lat0 = None
    for u in units:
        for poly in u["polys"]:
            for ring in poly:
                n = len(ring)
                for i, v in enumerate(ring):
                    if lat0 is None:
                        lat0 = v[1]
                    s = nbrs.setdefault(v, set())
                    s.add(ring[i - 1])
                    s.add(ring[(i + 1) % n])
    cache = {}

    def simp(arc):
        closed = arc[0] == arc[-1]
        rev = (arc[1] > arc[-2]) if closed else (arc[0] > arc[-1])
        if rev:
            arc = arc[::-1]
        key = tuple(arc)
        if key not in cache:
            cache[key] = simplify_closed(arc, tol, lat0) if closed else dp(arc, tol, lat0)
        res = cache[key]
        return res[::-1] if rev else res

    shared = total = 0
    for u in units:
        new_polys = []
        for poly in u["polys"]:
            new_poly = []
            for ri, ring in enumerate(poly):
                n = len(ring)
                if n < 3:
                    continue
                total += n
                shared += sum(1 for v in ring if len(nbrs[v]) > 2)
                junc = [i for i, v in enumerate(ring) if len(nbrs[v]) != 2]
                if not junc:
                    k = min(range(n), key=lambda i: ring[i])
                    rot = ring[k:] + ring[:k]
                    out = simp(rot + [rot[0]])[:-1]
                else:
                    out = []
                    for a, b in zip(junc, junc[1:] + [junc[0] + n]):
                        arc = [ring[i % n] for i in range(a, b + 1)]
                        out.extend(simp(arc)[:-1])
                if len(out) >= 3:
                    new_poly.append(out)
                elif ri == 0:
                    break
            if new_poly:
                new_polys.append(new_poly)
        u["polys"] = new_polys
    return shared, total


def ring_area_m2(ring):
    lat0 = sum(p[1] for p in ring) / len(ring)
    kx = math.cos(math.radians(lat0)) * 111320.0
    ky = 110540.0
    a = 0.0
    for i in range(len(ring)):
        x1, y1 = ring[i - 1]
        x2, y2 = ring[i]
        a += (x1 * kx) * (y2 * ky) - (x2 * kx) * (y1 * ky)
    return abs(a) / 2


def finish(units, nd=5):
    for u in units:
        polys = []
        for poly in u.pop("polys"):
            rings = []
            for ring in poly:
                r = clean_ring(ring, nd)
                if len(r) >= 3:
                    rings.append([[x, y] for x, y in r] + [[r[0][0], r[0][1]]])
                elif not rings:
                    break
            if rings and ring_area_m2(rings[0]) > 500:
                polys.append(rings)
        u["g"] = polys
    return units


BUILT_PATH = os.path.join(RAW, "built.json")
BUILT = json.load(open(BUILT_PATH)) if os.path.exists(BUILT_PATH) else {}


SHAPES_PATH = os.path.join(RAW, "built_shapes.json")
SHAPES = json.load(open(SHAPES_PATH)) if os.path.exists(SHAPES_PATH) else {}

POP_PATH = os.path.join(RAW, "population.json")
POP = json.load(open(POP_PATH)) if os.path.exists(POP_PATH) else {}


def write(city, payload):
    for u in payload["units"]:  # b: built-up km2; bi: the part of it inside Berlin's S-Bahn ring
        u.update(BUILT.get(city, {}).get(u["id"], {}))
        u.update(POP.get(city, {}).get(u["id"], {}))  # p: residents; pi: those inside the ring (tools/fetch_population.py)
    if SHAPES.get(city):  # built: the built-up land as coarse shapes, from tools/fetch_built.py
        payload["built"] = SHAPES[city]
    path = os.path.join(OUT, city + ".js")
    with open(path, "w") as f:
        f.write("window.CITY_DATA=window.CITY_DATA||{};window.CITY_DATA[%s]=" % json.dumps(city))
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    npts = sum(len(r) for u in payload["units"] for p in u["g"] for r in p)
    print("%-8s units=%3d points=%6d size=%4d KB" % (city, len(payload["units"]), npts, os.path.getsize(path) // 1024))


def load(name):
    return json.load(open(os.path.join(RAW, name)))["features"]


def build(units, tol=TOL_M):
    for u in units:
        u["polys"] = [[clean_ring(r) for r in poly] for poly in u["polys"]]
    shared, total = simplify_topology(units, tol)
    print("   junction vertices %d of %d" % (shared, total))
    return finish(units)


def ring(name):
    """An outline the page cuts the units along: what is inside it is an extent of its own."""
    return finish([{"polys": [[clean_ring(r) for r in poly] for f in load(name) for poly in polys_of(f["geometry"])]}])[0]["g"]


def sea(city):
    """Ocean polygons near a coastal city; the page cuts them out of the municipal areas."""
    polys = json.load(open(os.path.join(RAW, "sea_%s.json" % city)))["polys"]
    return finish([{"polys": [[clean_ring(r) for r in poly] for poly in polys]}])[0]["g"]


# Berlin: Ortsteile grouped by Bezirk, plus the S-Bahn ring (Umweltzone) polygon
if want("berlin"):
    by_id = {}
    for f in load("berlin_ortsteile.json"):
        p = f["properties"]
        u = by_id.setdefault(p["sch"], {"id": "b" + p["sch"][6:], "name": p["nam"], "group": BEZIRKE[p["sch"][6:8]], "polys": []})
        u["polys"].extend(polys_of(f["geometry"]))
    berlin = build(sorted(by_id.values(), key=lambda u: u["id"]))
    ring = finish([{"polys": [[clean_ring(r) for r in poly] for f in load("berlin_uz.json") for poly in polys_of(f["geometry"])]}])[0]["g"]
    write("berlin", {"units": berlin, "ring": ring})

# Vienna: 23 Bezirke
if want("vienna"):
    vienna = build(sorted(({"id": "v%02d" % f["properties"]["BEZNR"], "name": f["properties"]["NAMEK"],
                            "num": f["properties"]["BEZNR"], "group": f["properties"]["NAMEK"],
                            "polys": polys_of(f["geometry"])} for f in load("vienna_bezirke.json")), key=lambda u: u["id"]))
    write("vienna", {"units": vienna})

# Tel Aviv / Gush Dan: municipalities
if want("telaviv"):
    telaviv = build([{"id": "t%d" % f["properties"]["osm_id"], "name": f["properties"]["name"],
                      "he": f["properties"].get("name_he"), "group": f["properties"]["name"],
                      "tier": f["properties"]["ring"], "polys": polys_of(f["geometry"])} for f in load("il_munis.json")])
    write("telaviv", {"units": telaviv, "sea": sea("telaviv")})

# Ashdod
if want("ashdod"):
    ashdod = build([{"id": "a1", "name": "Ashdod", "group": "Ashdod", "polys": polys_of(f["geometry"])} for f in load("ashdod_clean.json")])
    write("ashdod", {"units": ashdod, "sea": sea("ashdod")})

# Haifa with the Krayot, Nesher and Tirat Carmel
if want("haifa"):
    tier = lambda n: "haifa" if n == "Haifa" else "krayot" if n.startswith("Kiryat") else "ring"
    haifa = build([{"id": "h%d" % f["properties"]["osm_id"], "name": f["properties"]["name"], "group": f["properties"]["name"],
                    "tier": tier(f["properties"]["name"]), "polys": polys_of(f["geometry"])} for f in load("haifa_munis.json")])
    write("haifa", {"units": haifa, "sea": sea("haifa")})

# Weimar, with its Altstadt as a ring: the old town inside the line of the medieval town wall
if want("weimar"):
    weimar = build([{"id": "w1", "name": "Weimar", "group": "Weimar", "polys": polys_of(f["geometry"])} for f in load("weimar.json")])
    write("weimar", {"units": weimar, "ring": ring("weimar_altstadt.json")})

# Greifswald (on the Baltic: the bay and the Bodden are cut out), with its Altstadt as a ring: the Stadtteil Innenstadt
if want("greifswald"):
    greifswald = build([{"id": "g1", "name": "Greifswald", "group": "Greifswald", "polys": polys_of(f["geometry"])} for f in load("greifswald.json")])
    write("greifswald", {"units": greifswald, "ring": ring("greifswald_altstadt.json"), "sea": sea("greifswald")})

# Rehovot, the main city of the Shfela (not part of Gush Dan)
if want("rehovot"):
    rehovot = build([{"id": "r1", "name": "Rehovot", "group": "Rehovot", "polys": polys_of(f["geometry"])} for f in load("rehovot.json")])
    write("rehovot", {"units": rehovot})

# Eshhar, a community village in the Misgav Regional Council: OSM maps the village itself, not a municipality
if want("eshhar"):
    eshhar = build([{"id": "e1", "name": "Eshhar", "group": "Eshhar", "polys": polys_of(f["geometry"])} for f in load("eshhar.json")])
    write("eshhar", {"units": eshhar})

# Whistler, the Resort Municipality of Whistler in the Coast Mountains (inland)
if want("whistler"):
    whistler = build([{"id": "wh1", "name": "Whistler", "group": "Whistler", "polys": polys_of(f["geometry"])} for f in load("whistler.json")])
    write("whistler", {"units": whistler})

# Vancouver: the city's 22 local areas, and the neighbouring municipalities for the wider extent
if want("vancouver"):
    vancouver = build([{"id": f["properties"]["id"], "name": f["properties"]["name"], "group": f["properties"]["name"],
                        "tier": f["properties"]["tier"], "polys": polys_of(f["geometry"])} for f in load("van_all.json")])
    write("vancouver", {"units": vancouver, "sea": sea("vancouver")})

# Jerusalem: 114 neighbourhoods and the open land that is in none of them, plus West Jerusalem as a ring polygon:
# the page splits the neighbourhoods the 1949 line crosses, as it does Berlin's at the S-Bahn ring
if want("jerusalem"):
    jerusalem = build([{"id": f["properties"]["id"], "name": f["properties"]["name"], "he": f["properties"]["he"],
                        "group": f["properties"]["name"], "tier": f["properties"]["tier"], "polys": polys_of(f["geometry"])}
                       for f in load("jer_all.json")])
    west = finish([{"polys": [[clean_ring(r) for r in poly] for f in load("jer_west.json") for poly in polys_of(f["geometry"])]}])[0]["g"]
    write("jerusalem", {"units": jerusalem, "ring": west})

# Tehran: its 22 municipal districts (manteqe), numbered as the city numbers them
if want("tehran"):
    tehran = build([{"id": f["properties"]["id"], "name": f["properties"]["name"], "num": f["properties"]["num"],
                     "group": f["properties"]["name"], "polys": polys_of(f["geometry"])} for f in load("tehran_districts.json")])
    write("tehran", {"units": tehran})

# Leipzig: 63 Ortsteile grouped by Stadtbezirk; an Ortsteil's number starts with its Stadtbezirk's
if want("leipzig"):
    leipzig = build(sorted(({"id": "l" + f["properties"]["ot_nr"], "name": f["properties"]["ot_name"],
                             "group": f["properties"]["sbz_name"], "polys": polys_of(f["geometry"])}
                            for f in load("leipzig_ortsteile.json")), key=lambda u: u["id"]))
    write("leipzig", {"units": leipzig})
