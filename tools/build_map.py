#!/usr/bin/env python3
"""Turn OpenStreetMap extracts of The Hill (St. Louis) into js/mapdata.js.

Usage: build_map.py <dir with tile_*.osm> <out js file>
Map data (c) OpenStreetMap contributors, ODbL. Real streets, parks, landmarks and named buildings come from OSM;
ordinary houses (which OSM mostly lacks here) are generated along the real streets.
"""
import sys, glob, json, math, random, collections
import xml.etree.ElementTree as ET

SRC, OUT = sys.argv[1], sys.argv[2]
LAT0, LON0 = 38.6170, -90.2745
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 110574
BLAT0, BLAT1, BLON0, BLON1 = 38.60253, 38.62966, -90.29520, -90.25610  # about 3.4 x 3.0 km around The Hill
xz = lambda lat, lon: ((lon - LON0) * KX, -(lat - LAT0) * KZ)
X0, Z1 = xz(BLAT0, BLON0); X1, Z0 = xz(BLAT1, BLON1)
inside = lambda p: X0 <= p[0] <= X1 and Z0 <= p[1] <= Z1
random.seed(1904)

# ---------- load ----------
nodes, ways, rels = {}, {}, {}
for f in sorted(glob.glob(SRC + '/tile_*.osm')):
    for ev, el in ET.iterparse(f):
        if el.tag == 'node':
            nodes[el.get('id')] = (xz(float(el.get('lat')), float(el.get('lon'))), {t.get('k'): t.get('v') for t in el.findall('tag')})
            el.clear()
        elif el.tag == 'way':
            ways[el.get('id')] = ([n.get('ref') for n in el.findall('nd')], {t.get('k'): t.get('v') for t in el.findall('tag')})
            el.clear()
        elif el.tag == 'relation':
            rels[el.get('id')] = ([(m.get('type'), m.get('ref'), m.get('role')) for m in el.findall('member')], {t.get('k'): t.get('v') for t in el.findall('tag')})
            el.clear()
P = lambda nid: nodes[nid][0]

# ---------- roads ----------
CLASSES = ['motorway', 'motorway_link', 'primary', 'secondary', 'tertiary', 'residential', 'alley']
def road_class(t):
    h = t.get('highway')
    if h in ('motorway', 'trunk'): return 0
    if h in ('motorway_link', 'trunk_link'): return 1
    if h in ('primary', 'primary_link'): return 2
    if h in ('secondary', 'secondary_link'): return 3
    if h in ('tertiary', 'tertiary_link'): return 4
    if h in ('residential', 'unclassified'): return 5
    if h == 'service' and t.get('service') == 'alley': return 6
    return None
def road_width(c, oneway):
    return [12, 7, 10 if oneway else 15, 9 if oneway else 13, 11, 9, 4.5][c]

roadways = []  # each: dict(name, cls, oneway, refs[])
for wid, (refs, t) in ways.items():
    c = road_class(t)
    if c is None or t.get('access') in ('private', 'no') or t.get('area') == 'yes': continue
    ow = t.get('oneway')
    oneway = ow in ('yes', '1', 'true') or (c <= 1 and ow != 'no') or t.get('junction') == 'roundabout'
    if ow == '-1': refs = refs[::-1]; oneway = True
    name = t.get('name') or (t.get('ref') and 'I-' + t['ref'].split(' ')[-1]) or ''
    if c == 0: name = {'I 44': 'Interstate 44', 'I 64': 'Interstate 64'}.get(t.get('ref', '').split(';')[0], name or 'Interstate')
    if c == 1 and not name: name = 'Ramp'
    if c == 6 and not name: name = 'Alley'
    # split into runs of in-bounds nodes
    run = []
    for r in refs + [None]:
        if r is not None and r in nodes and inside(P(r)): run.append(r)
        else:
            if len(run) >= 2: roadways.append(dict(name=name, cls=c, oneway=oneway, refs=run))
            run = []

# insert nodes where roads cross without sharing a node (bridges become at-grade junctions: the game world is flat)
def seg_iter():
    for wi, w in enumerate(roadways):
        for k in range(len(w['refs']) - 1): yield wi, k
CELL = 60
buckets = collections.defaultdict(list)
for wi, k in seg_iter():
    a, b = P(roadways[wi]['refs'][k]), P(roadways[wi]['refs'][k + 1])
    for cx in range(int(min(a[0], b[0]) // CELL), int(max(a[0], b[0]) // CELL) + 1):
        for cz in range(int(min(a[1], b[1]) // CELL), int(max(a[1], b[1]) // CELL) + 1):
            buckets[(cx, cz)].append((wi, k))
inserts = collections.defaultdict(list)  # (wi,k) -> [(t, newid)]
seen = set(); newid = 0
for lst in buckets.values():
    for i in range(len(lst)):
        for j in range(i + 1, len(lst)):
            (w1, k1), (w2, k2) = lst[i], lst[j]
            if w1 == w2 or (w1, k1, w2, k2) in seen: continue
            seen.add((w1, k1, w2, k2)); seen.add((w2, k2, w1, k1))
            r1, r2 = roadways[w1]['refs'], roadways[w2]['refs']
            ids = {r1[k1], r1[k1 + 1], r2[k2], r2[k2 + 1]}
            if len(ids) < 4: continue
            if roadways[w1]['cls'] == 6 or roadways[w2]['cls'] == 6: continue
            a, b, c, d = P(r1[k1]), P(r1[k1 + 1]), P(r2[k2]), P(r2[k2 + 1])
            den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0])
            if abs(den) < 1e-9: continue
            t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den
            u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den
            if not (0.02 < t < 0.98 and 0.02 < u < 0.98): continue
            newid += 1; nidn = 'x%d' % newid
            nodes[nidn] = ((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t), {})
            inserts[(w1, k1)].append((t, nidn)); inserts[(w2, k2)].append((u, nidn))
for wi, w in enumerate(roadways):
    out = []
    for k in range(len(w['refs']) - 1):
        out.append(w['refs'][k])
        for t, n in sorted(inserts.get((wi, k), [])): out.append(n)
    out.append(w['refs'][-1]); w['refs'] = out

# simplify, keeping junctions
use = collections.Counter()
for w in roadways:
    for r in set(w['refs']): use[r] += 1
    use[w['refs'][0]] += 1; use[w['refs'][-1]] += 1
def dp(pts, keep, tol):
    if len(pts) < 3: return list(range(len(pts)))
    res = [0]
    def rec(i, j):
        a, b = pts[i], pts[j]; L = math.hypot(b[0] - a[0], b[1] - a[1]) or 1e-9
        md, mi = -1, -1
        for k in range(i + 1, j):
            if keep[k]: md, mi = 1e9, k; break
            d = abs((pts[k][0] - a[0]) * (b[1] - a[1]) - (pts[k][1] - a[1]) * (b[0] - a[0])) / L
            if d > md: md, mi = d, k
        if md > tol: rec(i, mi); res.append(mi); rec(mi, j)
    rec(0, len(pts) - 1); res.append(len(pts) - 1)
    return res
gnodes, gid, edges, roads = [], {}, [], []
def node_index(r):
    if r not in gid: gid[r] = len(gnodes); gnodes.append([round(P(r)[0], 1), round(P(r)[1], 1)])
    return gid[r]
for w in roadways:
    pts = [P(r) for r in w['refs']]; keep = [use[r] > 1 for r in w['refs']]
    idx = dp(pts, keep, 1.2)
    refs = [w['refs'][i] for i in idx]
    ri = len(roads); roads.append([w['name'], w['cls'], road_width(w['cls'], w['oneway']), 1 if w['oneway'] else 0])
    for a, b in zip(refs, refs[1:]):
        ia, ib = node_index(a), node_index(b)
        if ia != ib and math.hypot(gnodes[ia][0] - gnodes[ib][0], gnodes[ia][1] - gnodes[ib][1]) > 0.5: edges.append([ia, ib, ri])

# ---------- occupancy grid (2 m cells): 0 free, 1 road, 2 building, 3 park, 4 other no-build ----------
RES = 2.0
GW, GH = int((X1 - X0) / RES) + 2, int((Z1 - Z0) / RES) + 2
grid = bytearray(GW * GH)
def gset(x, z, v, only_free=False):
    i, j = int((x - X0) / RES), int((z - Z0) / RES)
    if 0 <= i < GW and 0 <= j < GH and (not only_free or grid[j * GW + i] == 0): grid[j * GW + i] = v
def gget(x, z):
    i, j = int((x - X0) / RES), int((z - Z0) / RES)
    return grid[j * GW + i] if 0 <= i < GW and 0 <= j < GH else 4
def fill_poly(poly, v, only_free=False):
    zs = [p[1] for p in poly]
    z = math.floor(min(zs) / RES) * RES + RES / 2
    n = len(poly)
    while z < max(zs):
        xs = []
        for k in range(n):
            a, b = poly[k], poly[(k + 1) % n]
            if (a[1] <= z < b[1]) or (b[1] <= z < a[1]): xs.append(a[0] + (z - a[1]) / (b[1] - a[1]) * (b[0] - a[0]))
        xs.sort()
        for k in range(0, len(xs) - 1, 2):
            x = math.floor(xs[k] / RES) * RES + RES / 2
            while x < xs[k + 1]:
                if x >= xs[k]: gset(x, z, v, only_free)
                x += RES
        z += RES
def fill_road(a, b, half):
    L = math.hypot(b[0] - a[0], b[1] - a[1]); n = max(1, int(L / 1.0))
    m = int(half / RES) + 1
    for s in range(n + 1):
        px, pz = a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n
        for di in range(-m, m + 1):
            for dj in range(-m, m + 1):
                if (di * RES) ** 2 + (dj * RES) ** 2 <= half ** 2: gset(px + di * RES, pz + dj * RES, 1)
for a, b, ri in edges:
    w = roads[ri][2]; cls = roads[ri][1]
    fill_road(gnodes[a], gnodes[b], w / 2 + (0.6 if cls == 6 else 2.2 if cls >= 2 else 2))

def area(poly): return abs(sum(poly[k][0] * poly[(k + 1) % len(poly)][1] - poly[(k + 1) % len(poly)][0] * poly[k][1] for k in range(len(poly)))) / 2
def centroid(poly): return (sum(p[0] for p in poly) / len(poly), sum(p[1] for p in poly) / len(poly))
def ring(refs):
    pts = [P(r) for r in refs if r in nodes]
    if len(pts) > 1 and pts[0] == pts[-1]: pts = pts[:-1]
    return pts
def simp(poly, tol):
    if len(poly) < 5: return poly
    idx = dp(poly + [poly[0]], [False] * (len(poly) + 1), tol)[:-1]
    return [poly[i] for i in idx] if len(idx) >= 3 else poly
def rel_rings(members):
    segs = [list(ways[ref][0]) for typ, ref, role in members if typ == 'way' and role != 'inner' and ref in ways]
    rings = []
    while segs:
        cur = segs.pop(0)
        while cur[0] != cur[-1]:
            for k, s in enumerate(segs):
                if s[0] == cur[-1]: cur += s[1:]; segs.pop(k); break
                if s[-1] == cur[-1]: cur += s[::-1][1:]; segs.pop(k); break
            else: break
        if cur[0] == cur[-1] and len(cur) > 3: rings.append(cur)
    return rings

# ---------- areas ----------
areas = []  # [kind, name, flat poly]
def area_kind(t):
    if t.get('leisure') in ('park', 'golf_course', 'nature_reserve', 'dog_park', 'playground') or t.get('landuse') in ('recreation_ground', 'village_green'): return 'park'
    if t.get('leisure') == 'garden' and (t.get('name') or False): return 'park'
    if t.get('leisure') == 'pitch': return 'pitch'
    if t.get('landuse') == 'cemetery' or t.get('amenity') == 'grave_yard': return 'cemetery'
    if t.get('natural') == 'water' or t.get('water'): return 'water'
    if t.get('amenity') == 'parking': return 'parking'
    if t.get('landuse') == 'railway': return 'rail'
    if t.get('landuse') in ('commercial', 'retail'): return 'commercial'
    if t.get('landuse') == 'industrial': return 'industrial'
    if t.get('tourism') == 'zoo': return 'park'
    return None
zones = []  # (kind, poly) for commercial / industrial lookups
cand = [(refs, t) for refs, t in ways.values() if len(refs) > 3 and refs[0] == refs[-1]]
for mem, t in rels.values():
    if t.get('type') == 'multipolygon':
        for r in rel_rings(mem): cand.append((r, t))
for refs, t in cand:
    k = area_kind(t)
    if not k or 'building' in t: continue
    poly = ring(refs)
    if len(poly) < 3: continue
    c = centroid(poly)
    if not (X0 - 400 < c[0] < X1 + 400 and Z0 - 400 < c[1] < Z1 + 400): continue
    A = area(poly)
    if k in ('commercial', 'industrial'): zones.append((k, poly)); continue
    if A < (150 if k in ('water', 'pitch') else 500): continue
    poly = simp(poly, 1.5)
    areas.append([k, t.get('name', ''), [round(v, 1) for p in poly for v in p], A])
areas.sort(key=lambda a: -a[3])
for k, name, flat, A in areas:
    poly = list(zip(flat[0::2], flat[1::2]))
    fill_poly(poly, 3 if k == 'park' else 4, only_free=True)
for a in areas: a.pop()
zone_grid = {}
ZRES = 16
def pip(p, poly):
    c = False; n = len(poly)
    for k in range(n):
        a, b = poly[k], poly[(k + 1) % n]
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < a[0] + (p[1] - a[1]) / (b[1] - a[1]) * (b[0] - a[0]): c = not c
    return c
def zone_at(x, z):
    key = (int(x // ZRES), int(z // ZRES))
    if key not in zone_grid:
        zone_grid[key] = next((k for k, poly in zones if pip((x, z), poly)), 'res')
    return zone_grid[key]

# ---------- real buildings ----------
buildings = []  # [flat poly, height, name, kind]
pois = []
def poi_kind(t):
    for k in ('amenity', 'shop', 'tourism', 'historic', 'leisure', 'craft', 'office', 'building'):
        if k in t and t[k] != 'yes': return t[k]
    return 'place'
for refs, t in cand:
    if 'building' not in t or t['building'] in ('roof', 'no'): continue
    poly = ring(refs)
    if len(poly) < 3: continue
    c = centroid(poly)
    if not inside(c): continue
    A = area(poly)
    if A < 25: continue
    if any(gget(p[0], p[1]) == 1 for p in poly) and A < 4000 and gget(c[0], c[1]) == 1: continue  # sits on a road (bridge structures etc.)
    poly = simp(poly, 0.6)
    h = None
    try:
        if 'height' in t: h = float(t['height'].split(' ')[0])
        elif 'building:levels' in t: h = float(t['building:levels']) * 3.3 + 1
    except ValueError: pass
    if h is None:
        h = 16 if t.get('amenity') == 'place_of_worship' or t['building'] in ('church', 'cathedral') else 5.5 + random.random() * 2 if A < 160 else 7 if A < 600 else 9 if A < 3000 else 12
    h = min(h, 120)
    kind = 'church' if (t.get('amenity') == 'place_of_worship' or t['building'] in ('church', 'cathedral')) else 'house' if (t['building'] in ('house', 'residential', 'detached', 'semidetached_house', 'apartments', 'terrace') or (A < 170 and t['building'] == 'yes')) else 'industrial' if t['building'] in ('industrial', 'warehouse') else 'tower' if h > 26 else 'commercial'
    buildings.append([[round(v, 1) for p in poly for v in p], round(h, 1), t.get('name', ''), kind])
    fill_poly(poly, 2)
    for p in poly: gset(p[0], p[1], 2)
    if t.get('name'): pois.append([t['name'], poi_kind(t), round(c[0], 1), round(c[1], 1)])
for (p, t) in nodes.values():
    if t.get('name') and inside(p) and any(k in t for k in ('amenity', 'shop', 'tourism', 'historic', 'leisure', 'craft')):
        pois.append([t['name'], poi_kind(t), round(p[0], 1), round(p[1], 1)])
for k, name, flat in areas:
    if name and k in ('park', 'cemetery'):
        poly = list(zip(flat[0::2], flat[1::2])); c = centroid(poly)
        pois.append([name, k, round(c[0], 1), round(c[1], 1)])

# ---------- generated houses along the real streets ----------
houses = []  # [x, z, w(frontage), d(depth), angle, h, style, colour index]  style: 0 house, 1 shop, 2 warehouse
def rect_free(cx, cz, w, d, ang, margin=1.0):
    ca, sa = math.cos(ang), math.sin(ang)
    nx, nz = int((w + 2 * margin) / 1.6) + 1, int((d + 2 * margin) / 1.6) + 1
    for i in range(nx + 1):
        for j in range(nz + 1):
            lx, lz = -w / 2 - margin + (w + 2 * margin) * i / nx, -d / 2 - margin + (d + 2 * margin) * j / nz
            if gget(cx + lx * ca + lz * sa, cz - lx * sa + lz * ca) != 0: return False
    return True
def rect_mark(cx, cz, w, d, ang):
    ca, sa = math.cos(ang), math.sin(ang)
    nx, nz = int(w / 1.0) + 1, int(d / 1.0) + 1
    for i in range(nx + 1):
        for j in range(nz + 1):
            lx, lz = -w / 2 + w * i / nx, -d / 2 + d * j / nz
            gset(cx + lx * ca + lz * sa, cz - lx * sa + lz * ca, 2)
deg = collections.Counter()
for a, b, ri in edges: deg[a] += 1; deg[b] += 1
trees, lamps = [], []
order = sorted(range(len(edges)), key=lambda i: roads[edges[i][2]][1])  # bigger roads claim frontage first
for ei in order:
    a, b, ri = edges[ei]; name, cls, w, ow = roads[ri]
    if cls in (0, 1, 6): continue
    A, B = gnodes[a], gnodes[b]
    L = math.hypot(B[0] - A[0], B[1] - A[1])
    if L < 9: continue
    fx, fz = (B[0] - A[0]) / L, (B[1] - A[1]) / L
    ang = math.atan2(fx, fz)  # heading of the street
    for side in (1, -1):
        nxv, nzv = -fz * side, fx * side  # unit vector away from the street on this side
        s = 5 + random.random() * 2
        while s < L - 5:
            mx, mz = A[0] + fx * s, A[1] + fz * s
            zone = zone_at(mx + nxv * 22, mz + nzv * 22)
            if zone == 'res' and cls <= 3 and random.random() < 0.75: zone = 'commercial'
            if zone == 'res': fw, fd, sb, h, st, gap = 6.5 + random.random() * 1.8, 10.5 + random.random() * 5, 3.2 + random.random() * 1.5, (3.6 if random.random() < 0.4 else 6.6), 0, 2 + random.random() * 1.6
            elif zone == 'commercial': fw, fd, sb, h, st, gap = 9 + random.random() * 9, 14 + random.random() * 6, 1.0, 6.6 + random.randint(0, 2) * 3.3, 1, (0 if random.random() < 0.7 else 5)
            else: fw, fd, sb, h, st, gap = 24 + random.random() * 22, 20 + random.random() * 14, 6, 7 + random.random() * 5, 2, 8 + random.random() * 10
            if s + fw > L - 3: break
            off = w / 2 + 3.6 + sb + fd / 2
            cx, cz = mx + fx * fw / 2 + nxv * off, mz + fz * fw / 2 + nzv * off
            # local x of the test rectangle is across the street, local z runs along it
            if inside((cx, cz)) and rect_free(cx, cz, fd, fw, ang, 0.6):
                rect_mark(cx, cz, fd, fw, ang)
                # angle faces the street: front is toward -n
                face = math.atan2(-nxv, -nzv)
                houses.append([round(cx, 1), round(cz, 1), round(fw, 1), round(fd, 1), round(face, 3), round(h, 1), st, random.randint(0, 9)])
                if st == 0 and random.random() < 0.5:
                    tx, tz = cx + nxv * (fd / 2 + 4 + random.random() * 5), cz + nzv * (fd / 2 + 4 + random.random() * 5)
                    if gget(tx, tz) == 0: trees.append([round(tx, 1), round(tz, 1), round(0.8 + random.random() * 0.6, 2)])
                s += fw + gap
            else: s += 2.5
    # street lamps and street trees
    n = int(L / 34)
    for k in range(1, n + 1):
        t = (k - 0.5) / n; side = 1 if (k + ei) % 2 else -1
        lx, lz = A[0] + (B[0] - A[0]) * t - fz * side * (w / 2 + 0.9), A[1] + (B[1] - A[1]) * t + fx * side * (w / 2 + 0.9)
        lamps.append([round(lx, 1), round(lz, 1), round(math.atan2(fz * side, -fx * side), 2)])
        if cls >= 4 and random.random() < 0.6:
            t2 = (k - 0.1) / n
            tx, tz = A[0] + (B[0] - A[0]) * t2 + fz * side * (w / 2 + 1.6), A[1] + (B[1] - A[1]) * t2 - fx * side * (w / 2 + 1.6)
            trees.append([round(tx, 1), round(tz, 1), round(0.7 + random.random() * 0.4, 2)])
# park trees
for k, name, flat in areas:
    if k not in ('park', 'cemetery'): continue
    poly = list(zip(flat[0::2], flat[1::2])); A = area(poly)
    xs, zs = [p[0] for p in poly], [p[1] for p in poly]
    n = min(700, int(A / (900 if k == 'cemetery' else 380)))
    for _ in range(n * 3):
        if n <= 0: break
        x, z = random.uniform(min(xs), max(xs)), random.uniform(min(zs), max(zs))
        if inside((x, z)) and gget(x, z) in (3, 4) and pip((x, z), poly):
            trees.append([round(x, 1), round(z, 1), round(0.9 + random.random() * 0.9, 2)]); n -= 1
trees = [t for t in trees if inside(t)]
lamps = [l for l in lamps if inside(l)]

# ---------- rails ----------
rails = []
for refs, t in ways.values():
    if t.get('railway') in ('rail', 'light_rail') and t.get('tunnel') != 'yes':
        pts = [P(r) for r in refs if r in nodes and inside(P(r))]
        if len(pts) >= 2:
            idx = dp(pts, [False] * len(pts), 1.0)
            rails.append([round(v, 1) for i in idx for v in pts[i]])

data = dict(bounds=[round(X0), round(Z0), round(X1), round(Z1)], classes=CLASSES, nodes=gnodes, edges=edges, roads=roads,
            buildings=buildings, houses=houses, areas=areas, rails=rails, pois=pois, trees=trees, lamps=lamps)
with open(OUT, 'w') as f:
    f.write('// Generated by tools/build_map.py from OpenStreetMap data (c) OpenStreetMap contributors, ODbL.\nexport default ')
    json.dump(data, f, separators=(',', ':'), ensure_ascii=False)
    f.write(';\n')
print({k: len(v) for k, v in data.items()})
print('world', X0, Z0, X1, Z1)
