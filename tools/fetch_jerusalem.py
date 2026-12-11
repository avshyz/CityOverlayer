"""Jerusalem's neighbourhoods (the Jerusalem Transportation Master Plan Team's layer on ArcGIS Online), fitted to
the municipal boundary from OpenStreetMap. Needs shapely (pip install shapely) and RAW_DIR/jerusalem.json
(python3 fetch_boundary.py RAW_DIR jerusalem=1381350).
Usage: python3 fetch_jerusalem.py RAW_DIR
Writes RAW_DIR/jer_neighbourhoods.json (the layer as downloaded), RAW_DIR/jer_all.json (props: id, name, he, tier)
and RAW_DIR/jer_west.json: West Jerusalem, the part of today's city on the Israeli side of the 1949 armistice line
(the Green Line as OCHA and Bimkom drew it). No-man's land and the Mount Scopus enclave are not in it.

The two sources do not quite agree: parts of a few neighbourhoods lie outside the municipality (Kibbutz Ramat
Rachel, the edge of Beit Hanina) and are dropped; land in no neighbourhood goes to the neighbourhood it shares
the longest border with when it is a sliver, and otherwise into one "Open land" unit, mostly the western
hills and forests. The layer's "A-Ram" goes to its neighbour the same way: the town of A-Ram is outside the city,
and what the layer has of it is a thin strip of the municipality along its edge. Every boundary is noded together first, so neighbours share their edges exactly."""
import json, math, sys, urllib.request
from shapely.geometry import shape, mapping, box, Point
from shapely.ops import unary_union, polygonize, linemerge

RAW = sys.argv[1]
UA = "city-overlay-builder/0.1"
LAYER = "https://services.arcgis.com/IYUfZFmrlf94i3k0/arcgis/rest/services/Neighborhoods/FeatureServer/0"
GREEN_LINE = "https://services5.arcgis.com/jT9QGg5EVnLcQqRI/arcgis/rest/services/GreenLine/FeatureServer/0"
KM2 = 111.32 * math.cos(math.radians(31.78)) * 110.57   # km2 per square degree at Jerusalem's latitude
OPEN_MIN_KM2 = 0.5                                       # smaller pieces of no neighbourhood are slivers
MERGE = {"א-רם"}                                         # strips the layer names after a place outside the city

# English names (the layer has Hebrew ones only); the Old City's four quarters are marked for its preset
EN = {
    "א-טור": "A-Tur", "אום טובא": "Umm Tuba", "עיסאוויה": "Issawiya", "ארזי הבירה": "Arzei HaBira", "ארנונה": "Arnona",
    "באב א זהרה": "Bab a-Zahra", "הבוכרים": "Bukharan Quarter", "בית הכרם": "Beit HaKerem", "בית וגן": "Bayit VeGan",
    "בית חנינא": "Beit Hanina", "בית ישראל": "Beit Yisrael", "בית צפפא,שרפת": "Beit Safafa, Sharafat", "גאולה": "Geula",
    "בקעה": "Baka", "ג'בל מוקאבר": "Jabel Mukaber", "גבעת אליהו - מר אליאס": "Givat Eliyahu – Mar Elias",
    "גבעת הורדים - רסקו": "Givat HaVradim – Rassco", "גבעת המבתר": "Givat HaMivtar", "גבעת המטוס": "Givat HaMatos",
    "גבעת חנניה - אבו תור": "Givat Hananya – Abu Tor", "גבעת מרדכי": "Givat Mordechai", "גבעת משואה": "Givat Massuah",
    "גבעת רם": "Givat Ram", "גבעת שאול": "Givat Shaul", "אזור תעשיה גבעת שאול": "Givat Shaul Industrial Zone",
    "קטמון הישנה": "Old Katamon", "קטמונים": "Katamonim", "גילה": "Gilo", "הכפר השבדי": "Swedish Village",
    "קוממיות – טלביה": "Komemiyut – Talbiya", "הר הזיתים": "Mount of Olives", "יד ושם - הר הזכרון": "Yad Vashem – Mount of Remembrance",
    "הר המנוחות": "Har HaMenuchot", "הר הצופים": "Mount Scopus", "הר הרצל": "Mount Herzl", "חומת שמואל - הר חומה": "Homat Shmuel – Har Homa",
    "הר החוצבים": "Har Hotzvim", "הר נוף": "Har Nof", "הר ציון": "Mount Zion", "הרובע הארמני": "Armenian Quarter",
    "הרובע היהודי": "Jewish Quarter", "הרובע המוסלמי": "Muslim Quarter", "הרובע הנוצרי": "Christian Quarter",
    "ואדי ג'וז": "Wadi al-Joz", "זכרון משה": "Zikhron Moshe", "ימין משה": "Yemin Moshe", "סילואן": "Silwan", "כפר עקב": "Kafr Aqab",
    "כרם אברהם": "Kerem Avraham", "מאה שערים": "Mea Shearim", "מורשה": "Morasha (Musrara)", "המושבה היוונית": "Greek Colony",
    "תלפיות מזרח": "East Talpiot", "מחנה יהודה - לב העיר": "Mahane Yehuda – Lev HaIr", "מי נפתוח – ליפתא": "Mei Neftoah – Lifta",
    "ממילא": "Mamilla", "מנחת - מלחה": "Manahat – Malha", "מרכז העיר": "City Centre", "מרכז העיר מזרח": "East City Centre",
    "מעלות דפנה": "Ma'alot Dafna", "מקור ברוך": "Mekor Baruch", "מקור חיים": "Mekor Haim", "נוה יעקב": "Neve Yaakov", "ניות": "Nayot",
    "נחלאות, שערי חסד": "Nachlaot, Sha'arei Hesed", "סנהדריה": "Sanhedria", "עין כרם": "Ein Kerem", "עיר גנים": "Ir Ganim",
    "עיר דוד": "City of David", "עמק רפאים-המושבה הגרמנית": "Emek Refaim – German Colony", "ענתות - ענאתא": "Anatot – Anata",
    "ערב א-סוואחרה": "Arab al-Sawahra", "פסגת זאב": "Pisgat Ze'ev", "פת": "Pat", "צור באהר": "Sur Baher",
    "הגבעה הצרפתית–גבעת שפירא": "French Hill – Givat Shapira", "צפון תלפיות": "North Talpiot", "קריית הלאום": "Kiryat HaLeom",
    "קריית היובל": "Kiryat HaYovel", "קריית מנחם": "Kiryat Menachem", "קריית משה": "Kiryat Moshe", "קריית שמואל": "Kiryat Shmuel",
    "ראס אל עמוד": "Ras al-Amud", "רוממה": "Romema", "רוממה אזור תעשיה": "Romema Industrial Zone", "רחביה": "Rehavia",
    "רמת שלמה": "Ramat Shlomo", "רמות": "Ramot", "רמת אשכול": "Ramat Eshkol", "רמת דניה": "Ramat Denya", "רמת מוצא": "Ramat Motza",
    "רמת רחל": "Ramat Rachel", "רמת שרת": "Ramat Sharett", "מחנה שועפט": "Shuafat Refugee Camp", "שועפאט": "Shuafat",
    "שייח ג'ראח": "Sheikh Jarrah", "שמואל הנביא": "Nabi Samwil", "תלפיות": "Talpiot", "תלפיות - תעשיה ומסחר": "Talpiot Industrial Zone",
    "אזור תעשיה עטרות": "Atarot Industrial Zone", "שומרי החומות": "Shomrei HaHomot", "תל ארזה, עזרת תורה": "Tel Arza, Ezrat Torah",
    "אום ליסון": "Umm Lisun", "רמות רחל - ארנונה החדשה": "Ramot Rachel – New Arnona", "שדה התעופה עטרות": "Atarot Airport",
    "קריית הממשלה-קריית בגין": "Government Quarter – Kiryat Begin", "הקריות החסידיות": "Hasidic Kiryot", "שמעון הצדיק": "Shimon HaTzadik",
    "שכונת החבשים": "HaHabashim", "אמריקן קולוני": "American Colony", "א-שייאח": "A-Shayyah", "א-סוואנה": "A-Sawana",
    "הולילנד": "Holyland", "מרכז רפואי הדסה עין כרם": "Hadassah Ein Kerem", "א-רם": "A-Ram",
}
OLD_CITY = {"הרובע הארמני", "הרובע היהודי", "הרובע המוסלמי", "הרובע הנוצרי"}

get = lambda url: json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=120))
layer = get(LAYER + "/query?where=1%3D1&outFields=CODE,SCHN_NAME&outSR=4326&f=geojson")
json.dump(layer, open(RAW + "/jer_neighbourhoods.json", "w"), ensure_ascii=False)
muni = shape(json.load(open(RAW + "/jerusalem.json"))["features"][0]["geometry"])

nbhds = []
for f in sorted(layer["features"], key=lambda f: (f["properties"]["CODE"], f["properties"]["SCHN_NAME"])):
    he = f["properties"]["SCHN_NAME"]
    if he not in EN:
        sys.exit("no English name for %s" % he)
    uid = "j%d" % f["properties"]["CODE"] + ("c" if he == "מחנה שועפט" else "")   # the camp shares Shuafat's code
    nbhds.append({"id": uid, "name": EN[he], "he": he, "tier": "old" if he in OLD_CITY else "nbhd", "geom": shape(f["geometry"])})
assert len({n["id"] for n in nbhds}) == len(nbhds)

# Node every boundary together and cut the plane into faces; each face inside the municipality belongs to the
# neighbourhood it lies in, or to no neighbourhood.
lines = unary_union([muni.boundary] + [n["geom"].boundary for n in nbhds])
faces = {n["id"]: [] for n in nbhds}
loose = []
for face in polygonize(lines):
    pt = face.representative_point()
    if not muni.contains(pt):
        continue
    owner = next((n["id"] for n in nbhds if n["geom"].contains(pt)), None)
    (faces[owner] if owner else loose).append(face)



def neighbour(part):
    """The neighbourhood that shares the longest border with part, or None if it touches none."""
    edge = part.boundary
    shared = {uid: edge.intersection(unary_union(fs).buffer(1e-7)).length for uid, fs in faces.items() if fs}
    best = max(shared, key=shared.get)
    return best if shared[best] > 0 else None


for n in [n for n in nbhds if n["he"] in MERGE]:
    part = unary_union(faces.pop(n["id"]))
    nbhds.remove(n)
    best = neighbour(part)
    assert best, "%s touches no neighbourhood" % n["name"]
    faces[best].append(part)
    print("%s (%.3f km2) goes to %s" % (n["name"], part.area * KM2, next(m["name"] for m in nbhds if m["id"] == best)))

open_land = []
gaps = unary_union(loose)
for part in getattr(gaps, "geoms", [gaps]):
    if part.area * KM2 >= OPEN_MIN_KM2:
        open_land.append(part)
        continue
    best = neighbour(part)
    (faces[best] if best else open_land).append(part)

feats = []
for n in sorted(nbhds, key=lambda n: n["name"]):
    g = unary_union(faces[n["id"]])
    if not g.is_empty:
        feats.append({"type": "Feature", "geometry": mapping(g), "properties": {k: n[k] for k in ("id", "name", "he", "tier")}})
    print("%-36s %6.2f km2" % (n["name"], g.area * KM2))
og = unary_union(open_land)
feats.append({"type": "Feature", "geometry": mapping(og), "properties": {"id": "j0", "name": "Open land", "he": None, "tier": "open"}})
print("%-36s %6.2f km2 in %d pieces" % ("Open land", og.area * KM2, len(open_land)))
total = sum(shape(f["geometry"]).area for f in feats) * KM2
print("units %d, total %.2f km2, municipality %.2f km2" % (len(feats), total, muni.area * KM2))
json.dump({"type": "FeatureCollection", "features": feats}, open(RAW + "/jer_all.json", "w"), ensure_ascii=False)

# West Jerusalem: the Israeli line runs from the south ("West Bank", 6) along the western edge of the no-man's
# land through the city (2) and on north ("West Bank", 9); the side of it that holds Rehavia is the Israeli one.
green = get(GREEN_LINE + "/query?where=1%3D1&outFields=OBJECTID,Name2&outSR=4326&f=geojson")
json.dump(green, open(RAW + "/green_line.json", "w"))
line = linemerge([shape(f["geometry"]) for f in green["features"] if f["properties"]["OBJECTID"] in (6, 2, 9)])
assert line.geom_type == "LineString", "the Israeli line no longer joins up"
line = line.simplify(0.00004)   # about 4 m; the 1949 maps drew the line with a pen tens of metres wide
x0, y0, x1, y1 = muni.bounds
frame = box(x0 - 0.02, y0 - 0.02, x1 + 0.02, y1 + 0.02)
west = next(f for f in polygonize(unary_union([line, frame.exterior])) if f.contains(Point(35.2131, 31.7737)))  # Rehavia
assert not west.contains(Point(35.2345, 31.7767)), "the Old City came out west of the line"
# kept as the Israeli side of the frame around the city, not cut to the city's edge: the page only splits the
# neighbourhoods with it, and this way it is drawn by the line alone, without the boundary's thousands of points
json.dump({"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": mapping(west), "properties": {"name": "West Jerusalem"}}]},
          open(RAW + "/jer_west.json", "w"))
inside = west.intersection(muni).area
print("West Jerusalem %.2f km2, the rest of the city %.2f km2" % (inside * KM2, (muni.area - inside) * KM2))
