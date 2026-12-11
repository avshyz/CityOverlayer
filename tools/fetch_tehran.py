"""Tehran's 22 municipal districts (manteqe), OpenStreetMap admin boundaries (admin_level 9) via Nominatim.
Usage: python3 fetch_tehran.py RAW_DIR
Writes RAW_DIR/tehran_districts.json (props: id, name, name_fa, num, osm_id), districts in number order.

Together the districts cover the city (relation 6663864, about 628 km2) without overlap, except that each
district relation also has one small inner ring, a plot of a hectare or less that no other district covers
and that the city itself does not leave out. Those holes are dropped, so the districts tile the city."""
import json, sys, urllib.parse, urllib.request

RAW = sys.argv[1]
UA = "city-overlay-builder/0.1"
DISTRICTS = {1: 6728830, 2: 6728896, 3: 6728897, 4: 6728863, 5: 6729507, 6: 6729037, 7: 6729036, 8: 6729035,
             9: 6729508, 10: 6729501, 11: 6729111, 12: 6729112, 13: 6729034, 14: 6729033, 15: 6729032,
             16: 6729110, 17: 6729502, 18: 6729503, 19: 6729109, 20: 6729031, 21: 6729505, 22: 6729506}

url = "https://nominatim.openstreetmap.org/lookup?" + urllib.parse.urlencode({   # one request: lookup takes up to 50 ids
    "osm_ids": ",".join("R%d" % r for r in DISTRICTS.values()), "format": "geojson", "polygon_geojson": 1, "namedetails": 1})
res = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=120))
by_rel = {f["properties"]["osm_id"]: f for f in res["features"] if f["geometry"]["type"] in ("Polygon", "MultiPolygon")}
feats = []
for num, rel in DISTRICTS.items():
    f = by_rel.get(rel)
    if not f:
        sys.exit("NO BOUNDARY District %d (relation %d)" % (num, rel))
    g = f["geometry"]
    polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    holes = sum(len(p) - 1 for p in polys)
    geom = {"type": "MultiPolygon", "coordinates": [[p[0]] for p in polys]}   # outer rings only
    nd = f["properties"].get("namedetails") or {}
    feats.append({"type": "Feature", "geometry": geom, "properties": {
        "id": "th%02d" % num, "name": "District %d" % num, "name_fa": nd.get("name"), "num": num, "osm_id": rel}})
    print("ok District %-2d %d  %s  holes dropped: %d" % (num, rel, nd.get("name"), holes))
json.dump({"type": "FeatureCollection", "features": feats}, open(RAW + "/tehran_districts.json", "w"), ensure_ascii=False)
print("tehran_districts.json", len(feats), "districts")
