import json, sys, time, urllib.request, urllib.parse
UA = "city-overlay-builder/0.1"
out_dir = sys.argv[1]
names = [
 ("Tel Aviv-Yafo","tlv"),("Ramat Gan","district"),("Givatayim","district"),("Bnei Brak","district"),
 ("Holon","district"),("Bat Yam","district"),("Herzliya","district"),("Ramat HaSharon","district"),
 ("Kiryat Ono","district"),("Or Yehuda","district"),("Giv'at Shmuel","district"),("Azor","district"),
 ("Kfar Shmaryahu","district"),
 ("Petah Tikva","greater"),("Rishon LeZion","greater"),("Ra'anana","greater"),("Kfar Saba","greater"),
 ("Hod HaSharon","greater"),("Yehud-Monosson","greater"),("Ganei Tikva","greater"),("Savyon","greater"),
 ("Ness Ziona","greater"),("Rehovot","greater"),("Lod","greater"),("Ramla","greater"),("Rosh HaAyin","greater"),
 ("Beit Dagan","greater"),("Elad","greater"),
 ("Ashdod","ashdod"),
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
json.dump({"type": "FeatureCollection", "features": feats}, open(out_dir + "/il_munis.json", "w"), ensure_ascii=False)
