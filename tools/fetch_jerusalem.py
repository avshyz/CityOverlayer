"""Jerusalem's neighbourhoods (the Jerusalem Transportation Master Plan Team's layer on ArcGIS Online), fitted to
the municipal boundary from OpenStreetMap. Needs shapely (pip install shapely) and RAW_DIR/jerusalem.json
(python3 fetch_boundary.py RAW_DIR jerusalem=1381350).
Usage: python3 fetch_jerusalem.py RAW_DIR
Writes RAW_DIR/jer_neighbourhoods.json (the layer as downloaded) and RAW_DIR/jer_all.json (props: id, name, he, tier).

The two sources do not quite agree: parts of a few neighbourhoods lie outside the municipality (Kibbutz Ramat
Rachel, the edge of Beit Hanina) and are dropped; land in no neighbourhood goes to the neighbourhood it shares
the longest border with when it is a sliver, and otherwise into one "Open land" unit, mostly the western
hills and forests. Every boundary is noded together first, so neighbours share their edges exactly."""
import json, math, sys, urllib.request
from shapely.geometry import shape, mapping
from shapely.ops import unary_union, polygonize

RAW = sys.argv[1]
UA = "city-overlay-builder/0.1"
LAYER = "https://services.arcgis.com/IYUfZFmrlf94i3k0/arcgis/rest/services/Neighborhoods/FeatureServer/0"
KM2 = 111.32 * math.cos(math.radians(31.78)) * 110.57   # km2 per square degree at Jerusalem's latitude
OPEN_MIN_KM2 = 0.5                                       # smaller pieces of no neighbourhood are slivers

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

url = LAYER + "/query?where=1%3D1&outFields=CODE,SCHN_NAME&outSR=4326&f=geojson"
layer = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=120))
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

open_land = []
gaps = unary_union(loose)
for part in getattr(gaps, "geoms", [gaps]):
    if part.area * KM2 >= OPEN_MIN_KM2:
        open_land.append(part)
        continue
    edge = part.boundary
    shared = {uid: edge.intersection(unary_union(fs).buffer(1e-7)).length for uid, fs in faces.items() if fs}
    best = max(shared, key=shared.get)
    (faces[best] if shared[best] > 0 else open_land).append(part)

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
