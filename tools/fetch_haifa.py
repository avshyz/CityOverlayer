import json, sys, time, urllib.request, urllib.parse
UA = "city-overlay-builder/0.1"
names = [("Haifa", "haifa"), ("Kiryat Ata", "krayot"), ("Kiryat Bialik", "krayot"), ("Kiryat Motzkin", "krayot"),
         ("Kiryat Yam", "krayot"), ("Nesher", "krayot"), ("Tirat Carmel", "krayot")]
feats = []
for name, tier in names:
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode({
        "q": name + ", Israel", "countrycodes": "il", "format": "geojson", "limit": 5,
        "polygon_geojson": 1, "namedetails": 1, "accept-language": "en"})
    pick = None
    for attempt in range(3):
        try:
            d = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=90))
            break
        except Exception as e:
            print("retry", name, e); time.sleep(3); d = {"features": []}
    for f in d["features"]:
        p = f["properties"]
        if p.get("osm_type") == "relation" and p.get("category") == "boundary" and f["geometry"]["type"] in ("Polygon", "MultiPolygon"):
            pick = f; break
    if not pick:
        print("NO BOUNDARY", name, [(f["properties"].get("osm_type"), f["properties"].get("category")) for f in d["features"]])
    else:
        p = pick["properties"]
        feats.append({"type": "Feature", "geometry": pick["geometry"], "properties": {"name": name, "osm_id": p["osm_id"], "ring": tier}})
        print("ok", name, p["osm_id"], pick["geometry"]["type"])
    time.sleep(1.2)
json.dump({"type": "FeatureCollection", "features": feats}, open(sys.argv[1] + "/haifa_munis.json", "w"), ensure_ascii=False)
