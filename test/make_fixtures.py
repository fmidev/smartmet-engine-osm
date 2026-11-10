#!/usr/bin/env python3
"""
Generate the PMTiles fixtures of the engine tests into test/data.

The tiles are not real vector tiles, each tile contains the text
"<file> <z>/<x>/<y>" so that the tests can tell which file and tile
answered a request.

    data/osm/basemap/world.pmtiles   zoom 0-2, whole world, leaf directories
    data/osm/basemap/region.pmtiles  zoom 0-5, lon 20...30, lat 60...65
    data/osm/single.pmtiles          zoom 0-1, whole world

The rendering tests use real vector tiles (zoom 0-3, whole world) in a
directory of their own:

    data/render/base/base.pmtiles            layers places and roads
    data/render/nls/nls-20260101.pmtiles     layer nimisto, older version
    data/render/nls/nls-20260102b.pmtiles    layer nimisto, newer version

Every feature has the property z, the zoom level of its tile, so that the
tests can tell which tiles were used.
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mvt_writer  # noqa: E402
import pmtiles_writer  # noqa: E402


def lon2x(lon, z):
    return int((lon + 180.0) / 360.0 * (1 << z))


def lat2y(lat, z):
    r = math.radians(lat)
    return int((1.0 - math.asinh(math.tan(r)) / math.pi) / 2.0 * (1 << z))


def make(path, name, maxzoom, bounds, leaf_size=4096):
    w, s, e, n = bounds
    tiles = {}
    for z in range(maxzoom + 1):
        top = (1 << z) - 1
        for x in range(lon2x(w, z), min(lon2x(e, z), top) + 1):
            for y in range(lat2y(n, z), min(lat2y(s, z), top) + 1):
                tiles[(z, x, y)] = f"{name} {z}/{x}/{y}".encode()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    pmtiles_writer.write(path, tiles, {"name": name}, bounds, leaf_size=leaf_size)


EXTENT = 4096

# Places of the base dataset: name, lon, lat, population
BASE_PLACES = [
    ("Helsinki", 24.94, 60.17, 680000),
    ("Svetogorsk", 28.89, 61.11, 16000),
    ("Stockholm", 18.07, 59.33, 980000),
]

# A road from Helsinki to Turku
BASE_ROAD = [(24.94, 60.17), (22.27, 60.45)]


def tile_point(lon, lat, z, x, y):
    """Tile coordinates of a point, None if outside the tile"""
    n = 1 << z
    fx = (lon + 180.0) / 360.0 * n - x
    r = math.radians(lat)
    fy = (1.0 - math.asinh(math.tan(r)) / math.pi) / 2.0 * n - y
    if 0 <= fx < 1 and 0 <= fy < 1:
        return (int(fx * EXTENT), int(fy * EXTENT))
    return None


def vector_tiles(make_layers, maxzoom):
    tiles = {}
    for z in range(maxzoom + 1):
        for x in range(1 << z):
            for y in range(1 << z):
                layers = make_layers(z, x, y)
                if any(layers.values()):
                    tiles[(z, x, y)] = mvt_writer.encode(layers)
    return tiles


def base_layers(z, x, y):
    places = []
    for name, lon, lat, population in BASE_PLACES:
        p = tile_point(lon, lat, z, x, y)
        if p:
            places.append((1, [p], {"name": name, "population": population, "kind": "locality",
                                    "z": z}))
    roads = []
    pts = [tile_point(lon, lat, z, x, y) for lon, lat in BASE_ROAD]
    if all(pts):
        roads.append((2, pts, {"kind": "highway", "z": z}))
    return {"places": places, "roads": roads}


def nls_layers(version):
    def make(z, x, y):
        names = []
        p = tile_point(28.78, 61.17, z, x, y)
        if p:
            names.append((1, [p], {"spelling_fin": f"Imatra {version}", "spelling_swe": "Imatra sv",
                                   "language": "swe", "z": z}))
        return {"nimisto": names}
    return make


def make_render_fixtures(root):
    world = (-180.0, -85.0511, 180.0, 85.0511)
    for path, tiles in [
        (os.path.join(root, "base", "base.pmtiles"), vector_tiles(base_layers, 3)),
        (os.path.join(root, "nls", "nls-20260101.pmtiles"), vector_tiles(nls_layers("old"), 3)),
        (os.path.join(root, "nls", "nls-20260102b.pmtiles"), vector_tiles(nls_layers("new"), 3)),
    ]:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        pmtiles_writer.write(path, tiles, {"name": os.path.basename(path)}, world)


def main():
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "osm")
    world = (-180.0, -85.0511, 180.0, 85.0511)
    make(os.path.join(root, "basemap", "world.pmtiles"), "world", 2, world, leaf_size=8)
    make(os.path.join(root, "basemap", "region.pmtiles"), "region", 5, (20.0, 60.0, 30.0, 65.0))
    make(os.path.join(root, "single.pmtiles"), "single", 1, world)
    make_render_fixtures(os.path.join(os.path.dirname(root), "render"))


if __name__ == "__main__":
    main()
