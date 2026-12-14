# City Overlay

Lay one city over another at true scale and compare them: outlines, districts, a street map
underneath, built-up area, population, and commutes or pinned places in each city.

Cities: Berlin, Vienna, Tel Aviv (Gush Dan), Haifa, Ashdod, Weimar, Greifswald, Rehovot, Eshhar,
Vancouver, Whistler, Jerusalem, Tehran, Leipzig.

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
commercial use of the site needs a Silk commercial license. Figures that change (a city's size, the ratio)
roll to their new values with [NumberFlow](https://number-flow.barvian.me) (MIT), also from esm.sh; without
it they change in place.

## Deploy

Every push to `main` deploys the site through `.github/workflows/pages.yml`. On the way it adds
`?v=<file hash>` to each local `.js` and `.css` that `index.html` loads, so a browser that still
holds the old files never pairs a new page with an old script.

## Data

- Boundaries: Geoportal Berlin (ALKIS Ortsteile, Umweltzone), Stadt Wien (data.wien.gv.at),
  Stadt Leipzig (Ortsteile, geodienste.leipzig.de),
  City of Vancouver open data (local areas), the Jerusalem Transportation Master Plan Team
  (Jerusalem's neighbourhoods, ArcGIS Online), OCHA and Bimkom (the 1949 armistice line, for West
  Jerusalem), OpenStreetMap contributors (Israeli
  municipalities, Weimar, Greifswald, Whistler, Vancouver's neighbours, Tehran's 22 districts, and the village of
  Eshhar, which has no municipal boundary of its own) via Nominatim.
- Old towns: Leipzig's Altstadt is its Ortsteil Zentrum. Greifswald's is the Stadtteil Innenstadt as mapped
  in OpenStreetMap: the old town inside the ramparts, with the zoo and the station west of it. Weimar's old
  town is not mapped as an area, so its outline is walked along the streets on the line of the medieval town
  wall (Graben, Burgplatz, Puschkinstraße, Schillerstraße, Wielandstraße, Goetheplatz), by OSRM on
  OpenStreetMap's streets. That is the core only: the city's own statistical district Altstadt is larger and
  also takes in the Schloss, the theatre and Goethe's house (`tools/fetch_altstadt.py`).
- Coastline and built-up land: OpenStreetMap data from OpenFreeMap vector tiles.
- Built-up area is an estimate: land mapped as residential, commercial, industrial, retail,
  institutional or railway, minus mapped parks, woods and water. Eshhar has no such land use mapped, so
  there the village area itself is counted, minus the same open land. Heritage sites are not taken as
  open land, nor are Jerusalem's national parks: around its Old City they take in whole neighbourhoods.
  Tehran is counted like Eshhar, as its housing is mapped as neighbourhoods rather than as residential
  land use; there this overstates the built-up area (about 90% of the city), since open land that is not
  mapped, such as the slopes of the Alborz in the north, is counted as built.
- Population: residents per district, from each city's statistics office or census, so the years differ:
  Berlin's residents' register for 31 Dec 2025 (Amt für Statistik Berlin-Brandenburg, per Ortsteil); Leipzig's
  residents' register for 31 Dec 2025 (Amt für Statistik und Wahlen, per Ortsteil); Statistik
  Austria for 1 Jan 2026 (Vienna's districts); Destatis for 31 Dec 2025 (Weimar, Greifswald); Israel's 2022
  census (Central Bureau of Statistics, via data.gov.il) for the Israeli cities and Jerusalem's statistical areas;
  Canada's 2021 census (Statistics Canada) for Vancouver, its neighbours and Whistler; Iran's 2016 census for
  Tehran's districts (as listed by citypopulation.de). Where the source's areas are not the districts, they are
  shared out: Vancouver's local areas sum the census's dissemination areas (shapes from the BC government's open
  maps); Jerusalem's statistical areas are split between neighbourhoods by where people live in the Jerusalem
  Transportation Master Plan Team's traffic zones; the people inside Berlin's S-Bahn ring are counted from
  the Umweltatlas population map, block by block (Einwohnerdichte 2024); and the people in Weimar's and
  Greifswald's old towns are the town's residents times the old town's share of them in the 2022 census's
  100 m grid (Statistische Ämter des Bundes und der Länder, Zensus 2022).
- Live services used by the page: OpenStreetMap and Esri map tiles, Photon and Nominatim for
  place search, routing.openstreetmap.de (OSRM) for routes.

`tools/` holds the scripts that fetch the raw data and build `data/*.js`
(`python3 tools/build_data.py RAW_DIR [city,city]`). Population is added afterwards by
`python3 tools/fetch_population.py RAW_DIR [city,city]`, which writes it into `data/*.js` and keeps it in
`RAW_DIR/population.json` for later builds.
