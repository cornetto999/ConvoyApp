"""Build the public, non-demographic GeoMapperPH layers from the Gitagum GeoPackages.

Run with Python 3.10+, GDAL, Shapely 2 and pyproj. Inputs are read-only.
"""
import argparse
from collections import Counter, defaultdict
from pathlib import Path
import json
import math
from statistics import median

from osgeo import ogr
from pyproj import Transformer
from shapely import force_2d, from_wkb, get_parts, to_geojson, transform

ogr.UseExceptions()
to_wgs = Transformer.from_crs(32651, 4326, always_xy=True)
to_utm = Transformer.from_crs(4326, 32651, always_xy=True)


def project(geometry, transformer):
    return transform(geometry, transformer.transform, interleaved=False)


def read(path, table, epsg):
    db = ogr.Open(str(path), 0)
    layer = db.GetLayerByName(table)
    if layer.GetSpatialRef().GetAuthorityCode(None) != str(epsg):
        raise ValueError(f"Unexpected source CRS for {table}")
    for item in layer:
        if not item.geometry():
            continue
        geometry = force_2d(from_wkb(bytes(item.geometry().ExportToWkb())))
        if geometry.is_valid and not geometry.is_empty:
            yield item.GetFID(), dict(item.items()), geometry


def lng_lat(point):
    return [round(point.x, 8), round(point.y, 8)]


def feature(fid, geom, **properties):
    return dict(type="Feature", id=fid, geometry=json.loads(to_geojson(geom)), properties=properties)


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(',', ':')) + '\n')


def collection(path, features):
    write(path, dict(type="FeatureCollection", features=features))


def first(record, *keys):
    return next((record[k] for k in keys if record.get(k) is not None and str(record[k]).strip()), None)


def export(args):
    out = args.output
    out.mkdir(parents=True, exist_ok=True)
    boundaries, areas = {}, []
    for fid, p, shape in read(args.boundaries, 'brgy_boundaries', 32651):
        name = p['BrgyName'].strip().title()
        boundaries[name] = shape
        geom = project(shape, to_wgs)
        areas.append(feature(fid, geom, name=name, km2=round(shape.area / 1e6, 4),
                             bounds=geom.bounds, center=lng_lat(geom.representative_point())))
    if 'Poblacion' not in boundaries:
        raise ValueError('Missing Poblacion boundary')
    collection(out / 'barangays.geojson', areas)

    buildings, chunks, seen, ids = [], defaultdict(list), set(), set()
    for fid, p, shape in read(args.buildings, 'Gitagum_Poblacion_Building_Footprints', 32651):
        if shape.area <= 0 or shape.normalize().wkb in seen:
            continue
        seen.add(shape.normalize().wkb)
        key = p['Building_ID']
        if not key or key in ids:
            raise ValueError(f'Missing or repeated Building_ID at {fid}')
        ids.add(key)
        point = shape.representative_point()
        area = next((name for name, polygon in boundaries.items() if polygon.covers(point)), None)
        if not area:
            raise ValueError(f'No barangay for {key}')
        chunk = f'{int(point.x // 500)}-{int(point.y // 500)}'
        geom = project(shape, to_wgs)
        chunks[chunk].append(feature(fid, geom))
        buildings.append(dict(fid=fid, id=key, label=p.get('label_id') or key,
                              name=p.get('Building_Name'), use=first(p, 'Building_Use', 'categogy'),
                              subtype=first(p, 'Sub_Type', 'sub catego', 'Building_Type'),
                              floors=first(p, 'No_of_Floors', 'Floors', 'building:levels'),
                              height=first(p, 'Height_m', 'Building_Height', 'height', 'Height'),
                              sqm=round(shape.area, 2), barangay=area,
                              center=lng_lat(project(point, to_wgs)), source=p.get('Footprint_Source'),
                              status=p.get('Verification_Status')))
    manifest = []
    for key, features in sorted(chunks.items()):
        path = f'footprints-{key}.geojson'
        collection(out / path, features)
        # Use full polygon extents so off-centre and multipart buildings load in time.
        boxes = [ogr.CreateGeometryFromJson(json.dumps(f['geometry'])).GetEnvelope() for f in features]
        bounds = [min(b[0] for b in boxes), min(b[2] for b in boxes),
                  max(b[1] for b in boxes), max(b[3] for b in boxes)]
        manifest.append(dict(path=path, bounds=bounds))
    focus = [b['center'] for b in buildings if b['barangay'] == 'Poblacion']
    center = [median(axis) for axis in zip(*focus)]
    write(out / 'inventory.json', dict(center=center, buildings=buildings, chunks=manifest))

    roads, links, decks = [], defaultdict(set), []
    for fid, p, geom in read(args.roads, 'gitagum_road', 32651):
        # This particular export declares UTM but stores WGS84 degree ordinates.
        # A corrected UTM export is also accepted. Reject unrelated extents.
        if geom.bounds[0] > 180:
            geom = project(geom, to_wgs)
        west, south, east, north = geom.bounds
        if not (124 < west <= east < 125 and 8 < south <= north < 9):
            raise ValueError(f'Check Gitagum road CRS at {fid}')
        width = first(p, 'width_m', 'Width', 'width')
        height = first(p, 'deck_height_m', 'bridge_height_m')
        width = float(width) if width and 0 < float(width) <= 100 else None
        height = float(height) if height and 0 < float(height) < 500 else None
        level = first(p, 'layer', 'level') or 0
        roads.append(feature(fid, geom, name=p.get('Name'), kind=p.get('Type'), width=width,
                             center=lng_lat(geom.interpolate(.5, normalized=True)), elevation=height))
        if height and width:
            deck = project(geom, to_utm).buffer(width / 2, cap_style='flat')
            decks.append(feature(fid, project(deck, to_wgs), top=height))
        # Count distinct connected arms at shared vertices, never a screen-space crossing.
        for part in get_parts(geom):
            for a, b in zip(part.coords, list(part.coords)[1:]):
                if a != b:
                    links[(a, level, height)].add(b)
                    links[(b, level, height)].add(a)
    junctions = [dict(type='Feature', geometry=dict(type='Point', coordinates=point),
                      properties=dict(arms=len(arms))) for (point, _, _), arms in links.items() if len(arms) >= 3]
    collection(out / 'roads.geojson', roads)
    collection(out / 'junctions.geojson', junctions)
    collection(out / 'decks.geojson', decks)
    print(len(buildings), 'unique footprints,', len(chunks), 'chunks,', len(areas), 'barangays,',
          len(roads), 'roads,', len(junctions), 'junctions,', len(decks), 'measured bridge decks')
    print(Counter(b['barangay'] for b in buildings), center)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('buildings', type=Path)
    parser.add_argument('boundaries', type=Path)
    parser.add_argument('roads', type=Path)
    parser.add_argument('--output', type=Path, default=Path('public/geomapperph'))
    export(parser.parse_args())
