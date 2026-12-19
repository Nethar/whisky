#!/usr/bin/env python3
"""Build a simplified SVG outline of Scotland for the distillery map.

Source: https://github.com/martinjc/UK-GeoJSON (json/administrative/sco/lad.json),
Contains OS data © Crown copyright and database right. Output: data/scotland.json
"""
import json, math, sys
from shapely.geometry import shape
from shapely.ops import unary_union

src, out = sys.argv[1], sys.argv[2]
geo = json.load(open(src))
u = unary_union([shape(f['geometry']) for f in geo['features']]).simplify(0.012)
LON0, LAT0, K = -8.0, 61.0, math.cos(math.radians(57))
W = 600  # px per... scale
def proj(lon, lat):
    return round((lon - LON0) * K * 100, 1), round((LAT0 - lat) * 100, 1)
parts = []
polys = u.geoms if hasattr(u, 'geoms') else [u]
for p in polys:
    if p.area < 0.0015:
        continue
    pts = [proj(x, y) for x, y in p.exterior.coords]
    parts.append('M' + 'L'.join(f'{x},{y}' for x, y in pts) + 'Z')
json.dump({'path': ''.join(parts), 'lon0': LON0, 'lat0': LAT0, 'k': K, 'scale': 100}, open(out, 'w'))
print(len(parts), sum(len(p) for p in parts))
