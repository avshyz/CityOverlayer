"""The old towns of Greifswald and Weimar as outlines. The page cuts the town along its outline, as it cuts
Berlin along the S-Bahn ring, so each town gets an "Altstadt only" extent.
Usage: python3 fetch_altstadt.py RAW_DIR
Writes RAW_DIR/greifswald_altstadt.json and RAW_DIR/weimar_altstadt.json, each a FeatureCollection with one polygon.

Greifswald: its Stadtteil Innenstadt, an OpenStreetMap admin boundary (admin_level 10) via Nominatim. Besides the
  old town inside the ramparts it takes in the zoo and the station, which lie west of them.
Weimar: OpenStreetMap has the Altstadt only as a point, and the city's own outline (its statistical district
  Altstadt, on stadtplan.weimar.de) is published with the note that the data may not be reused. So the outline here
  is the old town inside the medieval town wall: a walk along the streets that took the wall's place, which
  de.wikipedia.org/wiki/Altstadt_(Weimar) lists, as routing.openstreetmap.de (OSRM, OpenStreetMap data) routes it
  through the points below. It is smaller than the city's district of that name: the Schloss, the theatre, the
  Frauenplan with Goethe's house and the Jakobsvorstadt all lie outside the wall."""
import json, sys, urllib.parse, urllib.request

RAW = sys.argv[1]
UA = "city-overlay-builder/0.1"
GREIFSWALD_INNENSTADT = 3686912  # OSM relation
WEIMAR_WALL = [  # lon, lat, clockwise from the Kasseturm; each point lies on the street named
    (11.32603, 50.98226),  # Graben, at Goetheplatz
    (11.32784, 50.98230),  # Graben
    (11.32971, 50.98240),  # Graben, where it becomes Untergraben
    (11.33091, 50.98263),  # Untergraben, at Marstallstraße
    (11.33132, 50.98153),  # Marstallstraße
    (11.33147, 50.98118),  # Burgplatz, at Kegelplatz
    (11.33140, 50.98038),  # Burgplatz
    (11.33137, 50.97990),  # Burgplatz, at Platz der Demokratie
    (11.33165, 50.97935),  # Platz der Demokratie, on the side of the library, whose tower was one of the wall's
    (11.33202, 50.97844),  # Platz der Demokratie
    (11.33212, 50.97810),  # Puschkinstraße, at Ackerwand
    (11.33039, 50.97827),  # Puschkinstraße
    (11.32916, 50.97846),  # Puschkinstraße, at Frauentorstraße
    (11.32755, 50.97883),  # Schillerstraße
    (11.32654, 50.97954),  # Schillerstraße, at Theaterplatz
    (11.32613, 50.97978),  # Theaterplatz, its east side
    (11.32601, 50.98015),  # Theaterplatz, at Wielandstraße
    (11.32562, 50.98035),  # Wielandstraße
    (11.32544, 50.98089),  # Wielandstraße, at Goetheplatz
    (11.32584, 50.98183),  # Goetheplatz, its east side
    (11.32591, 50.98226),  # Goetheplatz, at Graben
]


def get(url):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=90))


def tidy(ring):
    """A closed route as a simple ring: no repeated points, and none of the few metres a route walks to a point
    off its way and back again."""
    out = []
    for p in ring:
        p = tuple(p)
        if out and out[-1] == p:
            continue
        if len(out) > 1 and out[-2] == p:  # there and back
            out.pop()
            continue
        out.append(p)
    while len(out) > 2 and out[0] == out[-1]:
        out.pop()
    while len(out) > 3 and out[1] == out[-1]:  # the same across the ring's ends
        out = out[1:-1]
    return [list(p) for p in out] + [list(out[0])]


def write(city, name, ring, source):
    feature = {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]}, "properties": {"name": name, "source": source}}
    json.dump({"type": "FeatureCollection", "features": [feature]}, open("%s/%s_altstadt.json" % (RAW, city), "w"), ensure_ascii=False)
    print("ok %-10s %-10s %3d points  %s" % (city, name, len(ring), source))


res = get("https://nominatim.openstreetmap.org/lookup?" + urllib.parse.urlencode({
    "osm_ids": "R%d" % GREIFSWALD_INNENSTADT, "format": "geojson", "polygon_geojson": 1}))
f = next((f for f in res["features"] if f["geometry"]["type"] == "Polygon"), None)
if not f:
    sys.exit("NO BOUNDARY Greifswald Innenstadt (relation %d)" % GREIFSWALD_INNENSTADT)
write("greifswald", f["properties"]["name"], f["geometry"]["coordinates"][0], "OpenStreetMap relation %d" % GREIFSWALD_INNENSTADT)

stops = WEIMAR_WALL + WEIMAR_WALL[:1]
res = get("https://routing.openstreetmap.de/routed-foot/route/v1/foot/%s?overview=full&geometries=geojson&continue_straight=false"
          % ";".join("%.5f,%.5f" % p for p in stops))
if res.get("code") != "Ok":
    sys.exit("NO ROUTE around Weimar's Altstadt: %s" % res.get("code"))
off = max(w["distance"] for w in res["waypoints"])
if off > 5:  # a street has moved or gone: the walk would no longer follow the wall
    sys.exit("Weimar: a point is %.0f m off the streets" % off)
write("weimar", "Altstadt", tidy(res["routes"][0]["geometry"]["coordinates"]), "a walk of %d m along the streets on the line of the town wall (OSRM, OpenStreetMap)" % res["routes"][0]["distance"])
