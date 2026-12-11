import json, sys, time, urllib.request, urllib.parse
UA = "city-overlay-builder/0.1"
out_dir = sys.argv[1]
# Gush Dan: the Tel Aviv District ("tlv", "district") and the cities beyond it that are one built-up
# area with it ("greater"). The Sharon (Ra'anana, Kfar Saba, Hod HaSharon), the Shfela (Rehovot,
# Ness Ziona, Lod, Ramla) and Rosh HaAyin and Elad in the east are left out: they are in the
# statistics bureau's Tel Aviv metropolitan area, which reaches well past Gush Dan.
GUSH_DAN = {"tlv", "district", "greater"}
names = [
 ("Tel Aviv-Yafo","tlv"),("Ramat Gan","district"),("Givatayim","district"),("Bnei Brak","district"),
 ("Holon","district"),("Bat Yam","district"),("Herzliya","district"),("Ramat HaSharon","district"),
 ("Kiryat Ono","district"),("Or Yehuda","district"),("Azor","district"),("Kfar Shmaryahu","district"),
 ("Petah Tikva","greater"),("Giv'at Shmuel","greater"),("Rishon LeZion","greater"),
 ("Yehud-Monosson","greater"),("Ganei Tikva","greater"),("Savyon","greater"),("Beit Dagan","greater"),
 # cities of their own, each written to <ring>.json
 ("Ashdod","ashdod"),("Rehovot","rehovot"),
]
feats = []
for name, ring in names:
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode({
        "q": name + ", Israel", "countrycodes": "il", "format": "geojson", "limit": 5,
        "polygon_geojson": 1, "namedetails": 1, "accept-language": "en"})
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        d = json.load(urllib.request.urlopen(req, timeout=60))
    except Exception as e:
        print("FAIL", name, e); time.sleep(1.5); continue
    pick = None
    for f in d["features"]:
        p = f["properties"]
        if p.get("osm_type") == "relation" and p.get("category") == "boundary" and f["geometry"]["type"] in ("Polygon", "MultiPolygon"):
            pick = f; break
    if not pick:
        print("NO BOUNDARY", name, [(f["properties"].get("osm_type"), f["properties"].get("category"), f["properties"].get("type")) for f in d["features"]])
    else:
        p = pick["properties"]
        nd = p.get("namedetails") or {}
        feats.append({"type": "Feature", "geometry": pick["geometry"], "properties": {
            "name": name, "name_he": nd.get("name:he") or nd.get("name"), "osm_id": p["osm_id"], "ring": ring}})
        print("ok", name, p["osm_id"], p.get("type"), nd.get("name"), pick["geometry"]["type"])
    time.sleep(1.2)
def dump(fs, name):
    json.dump({"type": "FeatureCollection", "features": fs}, open(out_dir + "/" + name, "w"), ensure_ascii=False)
dump([f for f in feats if f["properties"]["ring"] in GUSH_DAN], "il_munis.json")
for ring in {f["properties"]["ring"] for f in feats} - GUSH_DAN:
    dump([f for f in feats if f["properties"]["ring"] == ring], ring + ".json")
