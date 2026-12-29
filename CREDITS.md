# Ridgecut terrain credits

The three example landscapes use [Mapzen Terrain Tiles on the AWS Registry of Open Data](https://registry.opendata.aws/terrain-tiles/), accessed on 29 December 2026 UTC. The tracks are original illustrations drawn over the grids. They can cross cliffs, glaciers and rivers. **Do not use the examples for navigation.**

## Elevation sources

The table lists the source datasets identified in the metadata of the 102 [Terrarium tiles](https://github.com/tilezen/joerd/blob/master/docs/formats.md#terrarium) used for this release. The X and Y ranges are inclusive at zoom 13.

| Scene | Ground width at center | Output | Tile X | Tile Y | Source |
| --- | ---: | ---: | --- | --- | --- |
| [Matterhorn](public/demos/alps.json) | 16.1 km | 1024 × 1024 | 4268–4272 | 2913–2918 | EU-DEM |
| [Mount Fuji](public/demos/fuji.json) | 16.8 km | 512 × 512 | 7250–7255 | 3232–3237 | SRTM and GMTED2010 |
| [Grand Canyon](public/demos/canyon.json) | 19.3 km | 512 × 512 | 1542–1547 | 3211–3216 | USGS NED, 1/3 arc-second |

**Matterhorn.** Produced using Copernicus data and information funded by the European Union - EU-DEM layers. Ridgecut cropped, resampled and rounded the elevation values from the [European Digital Elevation Model](https://www.eea.europa.eu/en/datahub/datahubitem-view/d08852bc-7b5f-4835-a776-08362e2fbf4b). This is an independent adaptation. The European Union does not endorse Ridgecut. The [Copernicus access conditions](https://sdi.eea.europa.eu/catalogue/datahub/api/records/19cff95e-61ac-45ed-8ee3-c43220d709cf/formatters/xsl-view?approved=true&language=eng&output=pdf#page=5) require source credit and disclosure of modifications.

**Mount Fuji.** [Shuttle Radar Topography Mission (SRTM)](https://www.usgs.gov/centers/eros/science/usgs-eros-archive-digital-elevation-shuttle-radar-topography-mission-srtm-1) and [GMTED2010](https://www.usgs.gov/centers/eros/science/usgs-eros-archive-digital-elevation-global-multi-resolution-terrain-elevation) terrain data courtesy of the U.S. Geological Survey. SRTM was a joint mission involving NASA and NGA.

**Grand Canyon.** National Elevation Dataset (NED), now part of [3DEP](https://www.usgs.gov/3d-elevation-program). Data available from U.S. Geological Survey, National Geospatial Program. The [National Map terms](https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map) describe public-domain reuse and requested credits.

When requesting terrain for another location, the contributing datasets can change with location and zoom. See the [Mapzen source catalogue](https://github.com/tilezen/joerd/blob/master/docs/data-sources.md) and [provider credits and terms](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Keep the relevant attribution with redistributed terrain and derivative images.

## How to reproduce the demos

[The preparation script](scripts/prepare_demo.py) joins the tiles, samples a square in Web Mercator (EPSG:3857) and rounds heights to whole metres. Each `.bin` is a headerless array of signed 16-bit little-endian integers. Rows run from north to south and columns from west to east. The JSON bounds refer to the first and last samples. The grid spacing describes the output sampling and can be finer than the underlying measurements.

Each track follows a cubic spline through hand-placed control points. The script samples it roughly every 48 metres and estimates the elevation at each point from the four surrounding grid samples. Decimal places in the JSON record the interpolation result. Peaks and steep faces can differ substantially from surveyed heights.

With Python 3.10 or later, run the following commands at the repository root.

```sh
python -m pip install numpy scipy Pillow requests
python scripts/prepare_demo.py
```

Use `--offline` to recreate the tracks from the bundled grids without downloading tiles. Use `--scene alps`, `--scene fuji` or `--scene canyon` to rebuild a single example.
