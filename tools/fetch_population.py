"""Residents per district, from each city's statistics office or census.
Usage: python3 tools/fetch_population.py RAW_DIR [city,city]  (with cities, others are kept from population.json)
Needs shapely and openpyxl (pip install shapely openpyxl). District shapes come from data/*.js, so run
build_data.py first; then this script writes the figures into data/*.js itself, and into
RAW_DIR/population.json for the next build_data.py run: {city: {unit_id: {"p": residents, "pi": inside the ring}}}.
pi is for the districts that Berlin's S-Bahn ring or Jerusalem's 1949 line cuts in two, and for the towns that
their old town's outline cuts in two, as bi is for built land.

Sources, and how a district's figure is made when the source's areas are not the districts:
  berlin      Amt für Statistik Berlin-Brandenburg, residents' register, 31 Dec 2025, per Ortsteil. The part
              inside the ring is the share of the Ortsteil's residents living there in the Umweltatlas
              population map (Einwohnerdichte 2024, per block; gdi.berlin.de).
  vienna      Statistik Austria, population on 1 Jan 2026 per Gemeindebezirk (data.statistik.gv.at).
  weimar, greifswald  Destatis Gemeindeverzeichnis, 31 Dec 2025. No figure is published for the old towns as
              outlined here (tools/fetch_altstadt.py), so the part inside one is its share of the town's residents
              in the 2022 census's 100 m grid (destatis.de), with a cell's residents spread evenly over the cell.
  telaviv, haifa, ashdod, rehovot, eshhar  Israel's Central Bureau of Statistics, 2022 census, per locality
              (data.gov.il).
  jerusalem   2022 census per statistical area (data.gov.il), with the areas' shapes from the Jerusalem
              Transportation Master Plan Team. An area that spans several neighbourhoods is shared out by where
              people live in the Team's traffic zones (its 2020 demographic layer), not by land area.
  vancouver, whistler  Statistics Canada, 2021 census. Vancouver's 22 local areas sum the census's
              dissemination areas (shapes from the BC government's open maps), each shared out by area
              overlap; the neighbouring municipalities and Whistler are census subdivisions.
  tehran      Statistical Centre of Iran, 2016 census, per municipal district, as citypopulation.de lists it.
  leipzig     Stadt Leipzig, Amt für Statistik und Wahlen: residents' register, 31 Dec 2025, per Ortsteil
              (statistik.leipzig.de). A dozen residents are in no Ortsteil, so the sum is that much short of
              the city's figure."""
import csv, io, json, math, os, re, sys, html, urllib.parse, urllib.request, zipfile
from collections import defaultdict
from shapely.geometry import shape, box, Point, MultiPolygon, Polygon
from shapely.strtree import STRtree
from shapely.ops import unary_union

RAW = sys.argv[1]
ONLY = sys.argv[2].split(",") if len(sys.argv) > 2 else None
want = lambda city: ONLY is None or city in ONLY
DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
UA = "city-overlay-builder/0.1"
OUT_PATH = os.path.join(RAW, "population.json")
OUT = json.load(open(OUT_PATH)) if os.path.exists(OUT_PATH) else {}


def fetch(url, binary=False, ua=UA):
    data = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": ua}), timeout=300).read()
    return data if binary else data.decode("utf-8-sig")


def get_json(url, **kw):
    return json.loads(fetch(url, **kw))


def read_city(city):
    text = open(os.path.join(DATA, city + ".js"), encoding="utf-8").read()
    head = "window.CITY_DATA=window.CITY_DATA||{};window.CITY_DATA[%s]=" % json.dumps(city)
    assert text.startswith(head) and text.endswith(";\n")
    return head, json.loads(text[len(head):-2])


def geom(g):
    return MultiPolygon([Polygon(p[0], p[1:]) for p in g]).buffer(0)


def units_of(city):
    return {u["id"]: geom(u["g"]) for u in read_city(city)[1]["units"]}


def ring_of(city):
    return geom(read_city(city)[1]["ring"])


def datastore(resource):
    out = []
    while True:
        r = get_json("https://data.gov.il/api/3/action/datastore_search?resource_id=%s&limit=1000&offset=%d" % (resource, len(out)))["result"]
        out += r["records"]
        if not r["records"] or len(out) >= r["total"]:
            return out


def arcgis(layer, where):
    q = urllib.parse.urlencode({"where": where, "outFields": "*", "outSR": 4326, "f": "geojson"})
    return get_json(layer + "/query?" + q)["features"]


def share_out(zones, units, ring=None, weights=None):
    """zones: [(shape, residents)]. Each zone's residents go to the units it overlaps, in proportion to
    weights(piece) (default: its area); returns {unit_id: [residents, inside the ring]}."""
    ids = list(units)
    tree = STRtree([units[i] for i in ids])
    out = {i: [0.0, 0.0] for i in ids}
    weigh = weights or (lambda g: g.area)
    for z, people in zones:
        if not people:
            continue
        pieces = []
        for k in tree.query(z):
            piece = z.intersection(units[ids[k]])
            if piece.is_empty:
                continue
            w = weigh(piece)
            inner = weigh(piece.intersection(ring)) if ring is not None else 0.0
            pieces.append((ids[k], w, inner, piece.area))
        total = sum(w for _, w, _, _ in pieces)
        if total <= 0:  # no weight anywhere in the zone: by area after all
            pieces = [(i, a, a * (inner / w if w else 0), a) for i, w, inner, a in pieces]
            total = sum(w for _, w, _, _ in pieces)
        if total <= 0:
            print("   zone with %d residents overlaps no district" % people)
            continue
        for i, w, inner, _ in pieces:
            out[i][0] += people * w / total
            out[i][1] += people * inner / total
    return out


def put(city, figures):
    """figures: {unit_id: residents} or {unit_id: (residents, inside the ring)}"""
    res = {}
    for uid, f in figures.items():
        p, pi = (f, None) if isinstance(f, (int, float)) else f
        res[uid] = {"p": int(round(p))}
        if pi is not None:
            res[uid]["pi"] = int(round(min(p, pi)))
    OUT[city] = res
    head, payload = read_city(city)
    missing = [u["id"] for u in payload["units"] if u["id"] not in res]
    if missing:
        sys.exit("%s: no residents for %s" % (city, ", ".join(missing)))
    for u in payload["units"]:
        u.pop("p", None)
        u.pop("pi", None)
        u.update(res[u["id"]])
    with open(os.path.join(DATA, city + ".js"), "w", encoding="utf-8") as f:
        f.write(head)
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    print("%-10s %9d residents in %d districts" % (city, sum(r["p"] for r in res.values()), len(res)))


# ---------- Berlin ----------
BERLIN_REPORT = "https://download.statistik-berlin-brandenburg.de/77af5b36036a22b7/8eb01f34d064/SB_A01-05-00_2025h02_BE.xlsx"
BERLIN_BLOCKS = ("https://gdi.berlin.de/services/wfs/ua_einwohnerdichte_2024?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature"
                 "&TYPENAMES=ua_einwohnerdichte_2024:ua_einwohnerdichte_2024&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326")
if want("berlin"):
    import openpyxl
    names = {u["name"]: u["id"] for u in read_city("berlin")[1]["units"]}
    wb = openpyxl.load_workbook(io.BytesIO(fetch(BERLIN_REPORT, binary=True)), read_only=True, data_only=True)
    reg = {}
    for row in wb["T11"].iter_rows(values_only=True):  # Ortsteile: a number in the first column
        name = re.sub(r"\d+$", "", str(row[1])).strip()  # without a footnote's number
        if isinstance(row[0], int) and name in names and isinstance(row[2], int):
            reg[names[name]] = row[2]
    units, ring = units_of("berlin"), ring_of("berlin")
    # residents per block, as points, to find the share of each Ortsteil inside the ring
    blocks = [(shape(f["geometry"]).representative_point(), f["properties"]["ew2024"] or 0)
              for f in get_json(BERLIN_BLOCKS)["features"] if f["geometry"]]
    ids = list(units)
    tree = STRtree([units[i] for i in ids])
    tot, inner = defaultdict(float), defaultdict(float)
    for pt, ew in blocks:
        for k in tree.query(pt, predicate="within"):
            tot[ids[k]] += ew
            if ring.contains(pt):
                inner[ids[k]] += ew
            break
    put("berlin", {i: (reg[i], reg[i] * inner[i] / tot[i] if tot[i] else 0) for i in reg})

# ---------- Vienna ----------
if want("vienna"):
    people = defaultdict(int)
    for r in csv.DictReader(io.StringIO(fetch("https://data.statistik.gv.at/data/OGD_bevstandjbab2002_BevStand_2026.csv")), delimiter=";"):
        code = r["C-GRGEMAKT-0"].split("-")[1]
        if code.startswith("9") and code.endswith("01"):  # Wien, one Gemeindebezirk each: 90101 ... 92301
            people["v" + code[1:3]] += int(r["F-ISIS-1"])
    put("vienna", people)

# ---------- Weimar, Greifswald ----------
GV = "https://www.destatis.de/DE/Themen/Laender-Regionen/Regionales/Gemeindeverzeichnis/Administrativ/Archiv/GVAuszugJ/31122025_Auszug_GV.xlsx?__blob=publicationFile"
DE_TOWNS = {"weimar": ("16", "0", "55", "0000", "000", "w1"), "greifswald": ("13", "0", "75", "0039", "039", "g1")}
ZENSUS = "https://www.destatis.de/static/DE/zensus/gitterdaten/Zensus2022_Bevoelkerungszahl.zip"


def laea(lon, lat):
    """ETRS89-LAEA Europe (EPSG:3035), the projection of the census grid: metres east and north."""
    a, f = 6378137.0, 1 / 298.257222101  # GRS80
    e2 = f * (2 - f)
    e = math.sqrt(e2)

    def q(phi):
        sin = math.sin(phi)
        return (1 - e2) * (sin / (1 - e2 * sin * sin) - math.log((1 - e * sin) / (1 + e * sin)) / (2 * e))
    phi0, dlam, qp = math.radians(52), math.radians(lon - 10), q(math.pi / 2)
    b0, b, rq = math.asin(q(phi0) / qp), math.asin(q(math.radians(lat)) / qp), a * math.sqrt(qp / 2)
    d = a * math.cos(phi0) / math.sqrt(1 - e2 * math.sin(phi0) ** 2) / (rq * math.cos(b0))
    k = rq * math.sqrt(2 / (1 + math.sin(b0) * math.sin(b) + math.cos(b0) * math.cos(b) * math.cos(dlam)))
    return (4321000 + k * d * math.cos(b) * math.sin(dlam),
            3210000 + k / d * (math.cos(b0) * math.sin(b) - math.sin(b0) * math.cos(b) * math.cos(dlam)))


def old_town_shares(cities):
    """{city: the share of its residents who live inside its ring}, from the 2022 census's 100 m grid."""
    path = os.path.join(RAW, "zensus2022_bevoelkerungszahl.zip")  # 18 MB: kept for the next run
    if not os.path.exists(path):
        open(path, "wb").write(fetch(ZENSUS, binary=True, ua="Mozilla/5.0"))
    metres = lambda g: geom([[[laea(*p) for p in r] for r in poly] for poly in g])
    shapes = {}
    for city in cities:
        payload = read_city(city)[1]
        town = unary_union([metres(u["g"]) for u in payload["units"]])
        shapes[city] = (town, metres(payload["ring"]).intersection(town), town.bounds)
    tot, inner = defaultdict(float), defaultdict(float)
    with zipfile.ZipFile(path) as z, z.open(next(n for n in z.namelist() if "100m" in n and n.endswith(".csv"))) as f:
        next(f)  # GITTER_ID_100m;x_mp_100m;y_mp_100m;Einwohner: a cell's midpoint and its residents
        for line in f:
            _, x, y, people = line.split(b";")
            x, y = int(x), int(y)
            for city, (town, ring, (x0, y0, x1, y1)) in shapes.items():
                if x0 - 50 < x < x1 + 50 and y0 - 50 < y < y1 + 50:
                    cell = box(x - 50, y - 50, x + 50, y + 50)
                    tot[city] += int(people) * cell.intersection(town).area / 1e4
                    inner[city] += int(people) * cell.intersection(ring).area / 1e4
    for city in cities:
        print("   census grid: %d residents in %s, %d of them in the old town (%.1f%%)" % (tot[city], city, inner[city], 100 * inner[city] / tot[city]))
    return {city: inner[city] / tot[city] for city in cities}


if any(want(c) for c in DE_TOWNS):
    import openpyxl
    wb = openpyxl.load_workbook(io.BytesIO(fetch(GV, binary=True, ua="Mozilla/5.0")), read_only=True, data_only=True)
    rows = [r for r in wb.worksheets[1].iter_rows(values_only=True) if r[0] == "60"]  # municipalities
    old_town = old_town_shares([c for c in DE_TOWNS if want(c)])
    for city, (land, rb, kreis, vb, gem, uid) in DE_TOWNS.items():
        if want(city):
            row = next(r for r in rows if r[2:7] == (land, rb, kreis, vb, gem))
            put(city, {uid: (row[9], row[9] * old_town[city])})

# ---------- Israel: the 2022 census per locality ----------
CENSUS_LOCALITIES = "38207cf8-afe2-48ed-a3b0-c8f70c796015"
CENSUS_STAT_AREAS = "9a9e085f-3bc8-41df-b15f-be0daaf99e30"
IL = {  # the census's locality codes
    "telaviv": {"Tel Aviv-Yafo": 5000, "Ramat Gan": 8600, "Givatayim": 6300, "Bnei Brak": 6100, "Holon": 6600, "Bat Yam": 6200,
                "Herzliya": 6400, "Ramat HaSharon": 2650, "Kiryat Ono": 2620, "Or Yehuda": 2400, "Azor": 565,
                "Kfar Shmaryahu": 267, "Petah Tikva": 7900, "Giv'at Shmuel": 681, "Rishon LeZion": 8300,
                "Yehud-Monosson": 9400, "Ganei Tikva": 229, "Savyon": 587, "Beit Dagan": 466},
    "haifa": {"Haifa": 4000, "Kiryat Ata": 6800, "Kiryat Bialik": 9500, "Kiryat Motzkin": 8200, "Kiryat Yam": 9600,
              "Nesher": 2500, "Tirat Carmel": 2100},
    "ashdod": {"Ashdod": 70}, "rehovot": {"Rehovot": 8400}, "eshhar": {"Eshhar": 1188},
}
if any(want(c) for c in IL):
    census = {int(r["LocalityCode"]): int(r["Total_Population"].replace(",", "")) for r in datastore(CENSUS_LOCALITIES)
              if r["LocalityCode"] and (r["Total_Population"] or "").replace(",", "").isdigit()}
    for city, codes in IL.items():
        if want(city):
            put(city, {u["id"]: census[codes[u["name"]]] for u in read_city(city)[1]["units"]})

# ---------- Jerusalem: census statistical areas, shared out by the traffic zones' residents ----------
JTMT = "https://services.arcgis.com/IYUfZFmrlf94i3k0/arcgis/rest/services/"
STAT_AREAS = JTMT + "%D7%90%D7%96%D7%95%D7%A8%D7%99%D7%9D_%D7%A1%D7%98%D7%98%D7%99%D7%A1%D7%98%D7%99%D7%99%D7%9D_2022/FeatureServer/0"
TAZ = JTMT + "%D7%AA%D7%97%D7%96%D7%99%D7%95%D7%AA_%D7%93%D7%9E%D7%95%D7%92%D7%A8%D7%A4%D7%99%D7%95%D7%AA_%D7%92%D7%A8%D7%A1%D7%90_4/FeatureServer/0"
if want("jerusalem"):
    units, ring = units_of("jerusalem"), ring_of("jerusalem")
    sa_shape = defaultdict(list)
    for f in arcgis(STAT_AREAS, "SEMEL_YISHUV=3000"):
        sa_shape[str(f["properties"]["STAT_2022"])].append(shape(f["geometry"]))
    groups = {}  # areas the census reports together (to keep small counts private) are one zone
    for r in datastore(CENSUS_STAT_AREAS):
        if r["LocalityCode"] == "3000" and r["StatArea"]:
            groups[r["StatAreaCmb"]] = r["pop_approx"] or 0
    zones = []
    for key, people in groups.items():
        parts = [g for a in set(key.split("+")) for g in sa_shape.get(a, [])]
        if not parts:
            sys.exit("jerusalem: no shape for statistical area %s" % key)
        zones.append((unary_union(parts).buffer(0), people))
    taz = [(shape(f["geometry"]).buffer(0), f["properties"]["pop_without_dorms_2020"] or 0) for f in arcgis(TAZ, "in_jeru=1")]
    taz = [(g, p) for g, p in taz if p > 0]
    taz_tree = STRtree([g for g, _ in taz])

    def lived_in(piece):  # residents of the traffic zones in this piece, each zone's spread over its land
        return sum(taz[k][1] * taz[k][0].intersection(piece).area / taz[k][0].area for k in taz_tree.query(piece))
    print("   census: %d residents in %d zones" % (sum(p for _, p in zones), len(zones)))
    put("jerusalem", {i: tuple(v) for i, v in share_out(zones, units, ring, lived_in).items()})

# ---------- Vancouver, Whistler: 2021 census ----------
SDMX = "https://api.statcan.gc.ca/census-recensement/profile/sdmx/rest/data/STC_CP,%s/A5.%s.1.1.1?format=csv"
BC_WFS = ("https://openmaps.gov.bc.ca/geo/pub/wfs?service=WFS&version=2.0.0&request=GetFeature&outputFormat=application/json"
          "&srsName=EPSG:4326&typeNames=pub:WHSE_HUMAN_CULTURAL_ECONOMIC.CEN_CENSUS_DISSEM_AREAS_SVW&CQL_FILTER=")
CSD = {"Burnaby": "5915025", "New Westminster": "5915029", "North Vancouver (city)": "5915051",
       "North Vancouver (district)": "5915046", "West Vancouver": "5915055", "Richmond": "5915015", "Whistler": "5931020"}


def census_ca(flow, area):  # population, 2021: characteristic 1
    rows = csv.DictReader(io.StringIO(fetch(SDMX % (flow, area), ua="Mozilla/5.0")))
    return {r["REF_AREA"]: int(r["OBS_VALUE"]) for r in rows if r["OBS_VALUE"]}  # blank: too few people to publish


if want("vancouver") or want("whistler"):
    csd = census_ca("DF_CSD", "+".join("2021A0005" + c for c in CSD.values()))
    for city in ("vancouver", "whistler"):
        if not want(city):
            continue
        payload = read_city(city)[1]
        res = {u["id"]: csd["2021A0005" + CSD[u["name"]]] for u in payload["units"] if u["name"] in CSD}
        if city == "vancouver":  # the city's local areas, from its dissemination areas
            das = get_json(BC_WFS + urllib.parse.quote("CENSUS_SUBDIVISION_ID='5915022'"))["features"]
            da_pop = census_ca("DF_DA", "")  # every dissemination area in Canada: one request instead of a thousand
            zones = [(shape(f["geometry"]).buffer(0), da_pop.get("2021S0512" + f["properties"]["DISSEMINATION_AREA_ID"], 0)) for f in das]
            local = {u["id"]: geom(u["g"]) for u in payload["units"] if u["tier"] == "city"}
            print("   census: %d residents in %d dissemination areas" % (sum(p for _, p in zones), len(zones)))
            res.update({i: v[0] for i, v in share_out(zones, local).items()})
        put(city, res)

# ---------- Tehran: 2016 census ----------
if want("tehran"):
    page = fetch("https://www.citypopulation.de/en/iran/tehrancity/", ua="Mozilla/5.0")
    res = {}
    for row in re.findall(r"<tr[^>]*>(.*?)</tr>", page, re.S):
        cells = [html.unescape(re.sub("<[^>]+>", "", c)).strip() for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", row, re.S)]
        if len(cells) >= 6 and cells[1] == "Municipal District":
            res["th%02d" % int(cells[0])] = int(cells[5].replace(",", ""))  # columns: 1996, 2006, 2011, 2016
    put("tehran", res)

# ---------- Leipzig ----------
LEIPZIG = "https://statistik.leipzig.de/opendata/api/kdvalues?kategorie_nr=2&rubrik_nr=1&periode=y&format=csv"
LEIPZIG_YEAR = "2025"  # a column per year, each as of 31 Dec
if want("leipzig"):
    names = {u["name"]: u["id"] for u in read_city("leipzig")[1]["units"]}
    # a row per Ortsteil, Stadtbezirk and the city, for all residents and for men, women, Germans and foreigners
    put("leipzig", {names[r["Gebiet"]]: int(r[LEIPZIG_YEAR]) for r in csv.DictReader(io.StringIO(fetch(LEIPZIG)))
                    if r["Sachmerkmal"] == "Einwohner insgesamt" and r["Gebiet"] in names})

json.dump(OUT, open(OUT_PATH, "w"), ensure_ascii=False, indent=1, sort_keys=True)
