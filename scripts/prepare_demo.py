"""Rebuild Ridgecut's three bundled examples from Mapzen Terrain Tiles.

python -m pip install numpy scipy Pillow requests
python scripts/prepare_demo.py
python scripts/prepare_demo.py --offline     # пересчитать только линии по готовым .bin
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from io import BytesIO
import json
import math
from pathlib import Path
import time

import numpy as np
from PIL import Image
import requests
from scipy.interpolate import CubicSpline
from scipy.ndimage import map_coordinates


OUT = Path(__file__).resolve().parents[1] / "public" / "demos"
TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"
WORLD = 2 * math.pi * 6378137
ZOOM = 13
PIXELS = 256 * (1 << ZOOM)


@dataclass(frozen=True)
class Scene:
    latitude: float
    longitude: float
    meters: int
    size: int

    def bounds(self):
        # Углы описывают узлы сетки. Расстояние на земле отмеряем в широте центра.
        center = math.radians(self.latitude)
        half = self.meters / (2 * WORLD * math.cos(center))
        x = self.longitude / 360 + 0.5
        y = 0.5 - math.asinh(math.tan(center)) / (2 * math.pi)
        return x - half, y - half, x + half, y + half


SCENES = {
    "alps": Scene(45.9622, 7.6639, 16100, 1024),
    "fuji": Scene(35.3508, 138.7350, 16800, 512),
    "canyon": Scene(36.0944, -112.1060, 19300, 512),
}

# Опорные точки рисунка заданы в процентах ширины от западного и северного краёв.
# Это вымышленные линии для демонстрации рельефа. На маршрутах их не проверяли.
SKETCHES = {
    # Выход из южной долины, длинный траверс по склону и поворот к вершине.
    "alps": [
        (24.6, 88.4), (25.1, 86.9), (24.8, 85.6), (26.4, 83.3),
        (26.2, 81.7), (28.1, 79.6), (28.7, 77.3), (30.4, 75.6),
        (31.7, 73.1), (32.6, 72.9), (33.4, 74.4), (34.6, 74.1),
        (35.2, 71.4), (36.8, 69.2), (36.4, 67.7), (37.6, 67.4),
        (39.5, 68.6), (40.6, 70.7), (42.9, 71.6), (44.2, 73.8),
        (46.6, 74.5), (48.5, 73.4), (50.9, 73.6), (52.2, 72.6),
        (51.4, 71.5), (49.3, 70.8), (49.7, 69.8), (53.4, 69.7),
        (54.6, 68.8), (53.4, 67.3), (53.9, 66.3), (57.6, 65.7),
        (59.5, 63.6), (61.2, 63.0), (61.4, 61.7), (59.1, 60.8),
        (56.2, 60.7), (55.0, 59.4), (57.8, 58.2), (57.6, 57.4),
        (55.5, 56.9), (54.0, 55.1), (54.4, 53.0), (55.4, 51.4),
        (54.9, 49.3), (55.2, 47.8), (54.0, 46.5), (53.4, 44.8),
        (51.5, 43.8), (50.7, 42.6), (49.0, 41.7), (48.4, 40.3),
        (46.75, 39.98),
    ],
    # Изгиб вдоль юго-восточного склона Фудзи и короткие серпантины у кромки кратера.
    "fuji": [
        (83.5, 77.0), (81.0, 77.9), (79.8, 77.2), (76.5, 76.9),
        (74.1, 74.8), (70.7, 74.4), (68.5, 72.6), (65.4, 71.8),
        (63.8, 70.3), (60.7, 71.1), (58.5, 70.6), (58.4, 68.8),
        (60.8, 67.5), (62.5, 64.9), (64.1, 64.4), (65.0, 62.7),
        (64.4, 60.7), (65.4, 59.2), (64.7, 58.1), (62.0, 59.5),
        (60.5, 58.7), (61.5, 56.8), (63.3, 55.3), (63.3, 54.0),
        (61.6, 54.3), (59.4, 55.8), (58.7, 55.1), (60.5, 52.3),
        (60.2, 51.5), (58.0, 52.6), (57.2, 52.0), (58.1, 49.7),
        (57.5, 48.5), (55.6, 49.1), (54.6, 50.8), (53.6, 50.0),
        (54.1, 48.0), (53.3, 47.2), (51.4, 48.1), (50.6, 47.7),
        (51.0, 45.7), (50.3, 44.0), (50.6, 42.8), (49.1, 41.4),
        (47.5, 40.0), (45.8, 40.4), (45.0, 41.7), (45.9, 43.5),
    ],
    # Излучина Колорадо между уступами. Подъём вдоль бокового ущелья на северо-востоке.
    "canyon": [
        (26.2, 75.9), (28.3, 75.4), (30.6, 73.5), (31.9, 73.9),
        (34.0, 72.6), (36.9, 72.4), (37.9, 71.5), (36.4, 70.7),
        (35.7, 69.8), (37.3, 68.9), (36.8, 68.0), (35.1, 67.2),
        (35.8, 66.0), (37.0, 65.1), (36.6, 64.0), (38.7, 62.2),
        (39.3, 60.0), (37.8, 58.7), (38.7, 57.7), (40.7, 56.8),
        (41.7, 54.8), (44.1, 53.4), (46.9, 53.3), (47.5, 52.5),
        (46.7, 51.3), (47.3, 49.7), (48.9, 48.1), (51.0, 47.6),
        (53.5, 47.9), (55.4, 46.4), (54.9, 44.5), (56.7, 43.4),
        (57.2, 41.0), (58.9, 40.6), (59.5, 38.8), (60.7, 37.5),
        (60.4, 35.2), (62.1, 34.2), (62.4, 32.7), (65.0, 31.7),
        (65.3, 30.4), (67.7, 29.7), (68.2, 28.1), (70.0, 26.0),
        (69.4, 24.7), (71.0, 23.8), (72.8, 24.8), (74.6, 24.5),
        (75.2, 22.7), (76.2, 21.3), (75.7, 19.9), (77.4, 18.3),
    ],
}


def tile(index):
    x, y = index
    url = f"{TILES}/{ZOOM}/{x}/{y}.png"
    for attempt in range(4):
        try:
            response = requests.get(url, timeout=(9, 30))
            response.raise_for_status()
            with Image.open(BytesIO(response.content)) as png:
                if png.size != (256, 256) or png.format != "PNG":
                    raise ValueError(f"Unexpected Terrarium tile at {url}")
                r, g, b = np.asarray(png.convert("RGB"), dtype=np.float32).transpose(2, 0, 1)
            source = response.headers.get("x-amz-meta-x-imagery-sources",
                                          response.headers.get("X-Imagery-Sources", ""))
            return x, y, r * 256 + g + b / 256 - 32768, source
        except (requests.RequestException, OSError):
            if attempt == 3:
                raise
            time.sleep(2**attempt)


def build_grid(scene):
    west, north, east, south = scene.bounds()
    # Terrarium хранит значение в центре пикселя, а граница тайла идёт между пикселями.
    xs = np.linspace(west, east, scene.size) * PIXELS - 0.5
    ys = np.linspace(north, south, scene.size) * PIXELS - 0.5
    x0, x1 = math.floor(xs[0]) // 256, math.ceil(xs[-1]) // 256
    y0, y1 = math.floor(ys[0]) // 256, math.ceil(ys[-1]) // 256
    mosaic = np.empty(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), dtype=np.float32)
    indices = [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]
    print(f"z{ZOOM} x {x0}–{x1}, y {y0}–{y1}, {len(indices)} tiles", flush=True)
    sources = set()
    with ThreadPoolExecutor(max_workers=6) as pool:
        for x, y, heights, source in pool.map(tile, indices):
            i, j = (y - y0) * 256, (x - x0) * 256
            mosaic[i:i+256, j:j+256] = heights
            if source:
                sources.add(source)
    if sources:
        print("Source metadata:", sorted(sources))
    coordinates = np.meshgrid(ys - 256 * y0, xs - 256 * x0, indexing="ij")
    grid = map_coordinates(mosaic, coordinates, order=1, mode="nearest")
    if not (0 < grid.min() < grid.max() < 5000):
        raise ValueError("Missing or invalid height in this land-only scene")
    return np.rint(grid).astype("<i2")


def longitude(x):
    return round((x - 0.5) * 360, 9)


def latitude(y):
    return round(math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y)))), 9)


def trace(scene, grid, controls):
    # Расстояние между опорными точками задаёт параметр кривой.
    # Повторный проход с равным шагом сохраняет детали на узких поворотах.
    knots = np.asarray(controls) / 100
    along = np.r_[0, np.cumsum(np.linalg.norm(np.diff(knots, axis=0), axis=1))]
    curve = CubicSpline(along, knots, bc_type="natural")
    dense = curve(np.linspace(0, along[-1], 12000))
    distance = np.r_[0, np.cumsum(np.linalg.norm(np.diff(dense, axis=0), axis=1))] * scene.meters
    samples = np.linspace(0, distance[-1], math.ceil(distance[-1] / 48) + 1)
    u, v = [np.interp(samples, distance, axis) for axis in dense.T]
    if min(u.min(), v.min()) < 0 or max(u.max(), v.max()) > 1:
        raise ValueError("The line leaves the terrain")
    h = map_coordinates(grid, np.array([v, u]) * (scene.size - 1), order=1, output=float)
    west, north, east, south = scene.bounds()
    return {
        "west": longitude(west), "south": latitude(south),
        "east": longitude(east), "north": latitude(north), "size": scene.size,
        "points": [
            {"lat": latitude(north + y * (south - north)),
             "lon": longitude(west + x * (east - west)),
             "ele": round(float(z), 1)}
            for x, y, z in zip(u, v, h)
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="reuse the checked-in height grids")
    parser.add_argument("--scene", choices=SCENES, help="rebuild one scene only")
    options = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    for name, scene in SCENES.items():
        if options.scene and options.scene != name:
            continue
        raster = OUT / f"{name}.bin"
        if options.offline:
            grid = np.fromfile(raster, dtype="<i2").reshape(scene.size, scene.size)
        else:
            grid = build_grid(scene)
        document = trace(scene, grid, SKETCHES[name])
        if not options.offline:
            grid.tofile(raster)
        text = json.dumps(document, separators=(",", ":"), allow_nan=False)
        (OUT / f"{name}.json").write_bytes((text + "\n").encode())
        print(f"{name}: {scene.size}², {grid.min()}–{grid.max()} m, {len(document['points'])} points")


if __name__ == "__main__":
    main()
