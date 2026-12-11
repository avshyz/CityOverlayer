"""One OpenStreetMap admin boundary per city, looked up by relation id (Nominatim, one request per second).
Usage: python3 fetch_boundary.py RAW_DIR city=relation_id [city=relation_id ...]
  e.g. python3 fetch_boundary.py RAW jerusalem=1381350 rehovot=1246791 greifswald=62363 whistler=7858397 eshhar=21222239
Writes RAW_DIR/<city>.json, a FeatureCollection with the one boundary (props: name, name_he, osm_id)."""
import json, sys, time, urllib.parse, urllib.request

RAW = sys.argv[1]
UA = "city-overlay-builder/0.1"

for k, arg in enumerate(sys.argv[2:]):
    city, rel = arg.split("=")
    if k:
        time.sleep(1.2)
    url = "https://nominatim.openstreetmap.org/lookup?" + urllib.parse.urlencode({
        "osm_ids": "R" + rel, "format": "geojson", "polygon_geojson": 1, "namedetails": 1, "accept-language": "en"})
    res = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=90))
    f = next((f for f in res["features"] if f["geometry"]["type"] in ("Polygon", "MultiPolygon")), None)
    if not f:
        sys.exit("NO BOUNDARY %s (relation %s)" % (city, rel))
    p, nd = f["properties"], f["properties"].get("namedetails") or {}
    props = {"name": nd.get("name:en") or p.get("name"), "name_he": nd.get("name:he"), "osm_id": p["osm_id"]}
    json.dump({"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": f["geometry"], "properties": props}]},
              open("%s/%s.json" % (RAW, city), "w"), ensure_ascii=False)
    print("ok", city, rel, props["name"], f["geometry"]["type"])
