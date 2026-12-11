# City Overlay

Lay one city over another at true scale and compare them: outlines, districts, a street map
underneath, built-up area, and commutes or pinned places in each city.

Cities: Berlin, Vienna, Tel Aviv (Gush Dan), Haifa, Ashdod, Weimar, Greifswald, Rehovot, Eshhar,
Vancouver, Whistler, Jerusalem, Tehran.

**Live:** https://avshyz.github.io/CityOverlayer/

## Run locally

It is a static site with no build step:

```bash
python3 -m http.server 8765
```

then open http://localhost:8765.

## Libraries

Leaflet and polygon-clipping load from unpkg. On phones the panel is a swipeable sheet made with
[Silk](https://silkhq.com), a React library: phones alone load React and Silk, from esm.sh, and
without them the panel is a plain sheet. Silk is used under its free non-commercial license
(https://silkhq.com/terms), which also rules out keeping a copy of it in this repository; any
commercial use of the site needs a Silk commercial license.

## Deploy

Every push to `main` deploys the site through `.github/workflows/pages.yml`. On the way it adds
`?v=<file hash>` to each local `.js` and `.css` that `index.html` loads, so a browser that still
holds the old files never pairs a new page with an old script.

## Data

- Boundaries: Geoportal Berlin (ALKIS Ortsteile, Umweltzone), Stadt Wien (data.wien.gv.at),
  City of Vancouver open data (local areas), the Jerusalem Transportation Master Plan Team
  (Jerusalem's neighbourhoods, ArcGIS Online), OCHA and Bimkom (the 1949 armistice line, for West
  Jerusalem), OpenStreetMap contributors (Israeli
  municipalities, Weimar, Greifswald, Whistler, Vancouver's neighbours, Tehran's 22 districts, and the village of
  Eshhar, which has no municipal boundary of its own) via Nominatim.
- Coastline and built-up land: OpenStreetMap data from OpenFreeMap vector tiles.
- Built-up area is an estimate: land mapped as residential, commercial, industrial, retail,
  institutional or railway, minus mapped parks, woods and water. Eshhar has no such land use mapped, so
  there the village area itself is counted, minus the same open land. Heritage sites are not taken as
  open land, nor are Jerusalem's national parks: around its Old City they take in whole neighbourhoods.
  Tehran is counted like Eshhar, as its housing is mapped as neighbourhoods rather than as residential
  land use; there this overstates the built-up area (about 90% of the city), since open land that is not
  mapped, such as the slopes of the Alborz in the north, is counted as built.
- Live services used by the page: OpenStreetMap and Esri map tiles, Photon and Nominatim for
  place search, routing.openstreetmap.de (OSRM) for routes.

`tools/` holds the scripts that fetch the raw data and build `data/*.js`
(`python3 tools/build_data.py RAW_DIR [city,city]`).
