"""Vancouver: the city's 22 local areas (City of Vancouver open data) and the neighbouring
municipalities (OpenStreetMap admin boundaries via Nominatim, one request per second).
Usage: python3 fetch_vancouver.py RAW_DIR
Writes RAW_DIR/van_local_areas.json and RAW_DIR/van_munis.json (props: name, osm_id)."""
import json, sys, time, urllib.parse, urllib.request

RAW = sys.argv[1]
UA = "city-overlay-builder/0.1"
get = lambda url: json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=90))

areas = get("https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/local-area-boundary/exports/geojson")
json.dump(areas, open(RAW + "/van_local_areas.json", "w"))
print("local areas", len(areas["features"]))

# (shown name, search text, the name OSM gives the boundary)
NEIGHBOURS = [
    ("Burnaby", "Burnaby, British Columbia", "Burnaby"),
    ("New Westminster", "New Westminster, British Columbia", "New Westminster"),
    ("North Vancouver (city)", "City of North Vancouver, British Columbia", "North Vancouver"),
    ("North Vancouver (district)", "District of North Vancouver, British Columbia", "North Vancouver"),
    ("West Vancouver", "West Vancouver, British Columbia", "West Vancouver"),
    ("Richmond", "Richmond, British Columbia", "Richmond"),
]
feats, seen = [], set()
for shown, q, _ in NEIGHBOURS:
    res = get("https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode({
        "q": q, "countrycodes": "ca", "format": "geojson", "limit": 8, "polygon_geojson": 1, "namedetails": 1}))
    pick = None
    for f in res["features"]:
        p = f["properties"]
        if p.get("osm_type") == "relation" and p.get("category") == "boundary" and p.get("type") == "administrative" \
                and f["geometry"]["type"] in ("Polygon", "MultiPolygon") and p["osm_id"] not in seen:
            pick = f
            break
    if not pick:
        print("NO BOUNDARY", shown, [(f["properties"].get("osm_type"), f["properties"].get("type"), f["properties"].get("display_name", "")[:60]) for f in res["features"]])
    else:
        seen.add(pick["properties"]["osm_id"])
        feats.append({"type": "Feature", "geometry": pick["geometry"], "properties": {"name": shown, "osm_id": pick["properties"]["osm_id"]}})
        print("ok", shown, pick["properties"]["osm_id"], pick["properties"].get("display_name", "")[:70])
    time.sleep(1.2)
json.dump({"type": "FeatureCollection", "features": feats}, open(RAW + "/van_munis.json", "w"))

# One file for the rest of the pipeline: local areas n01..n22 (alphabetical), municipalities m<osm id>.
areas = sorted(json.load(open(RAW + "/van_local_areas.json"))["features"], key=lambda f: f["properties"]["name"])
munis = json.load(open(RAW + "/van_munis.json"))["features"]
out = [{"type": "Feature", "geometry": f["geometry"], "properties": {"id": "n%02d" % (i + 1), "name": f["properties"]["name"], "tier": "city"}} for i, f in enumerate(areas)]
out += [{"type": "Feature", "geometry": f["geometry"], "properties": {"id": "m%d" % f["properties"]["osm_id"], "name": f["properties"]["name"], "tier": "metro"}} for f in munis]
json.dump({"type": "FeatureCollection", "features": out}, open(RAW + "/van_all.json", "w"))
print("van_all.json", len(out), "areas")
