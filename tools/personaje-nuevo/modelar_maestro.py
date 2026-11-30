"""Modela el personaje cartoon de Rotta sobre la maqueta (docs/personaje-glb.md).

Estilo de dibujo deportivo sencillo (género arcade de voleibol, diseño propio): cabeza enorme y redonda con
mofletes y barbilla suaves, tronco en forma de judía con hombros redondos, piernas cortas sin músculo marcado,
zapatillas gordotas con punta, talón y suela, manos redondas con un pulgar pequeño y pelo a mechones grandes.

Abre `maestro.glb` (la maqueta con los nombres buenos), sustituye la geometría de cada pieza y vuelve a exportar.
Conserva nombres de objetos, materiales y huesos, la T-pose y la escala.

Uso (desde la raíz del repo):
  blender -b --factory-startup --python tools/personaje-nuevo/modelar_maestro.py -- \
      tools/personaje-nuevo/modelos/maestro.glb tools/personaje-nuevo/modelos/maestro.glb [carpeta_de_renders]

Coordenadas de Blender: z arriba, delante = -y, izquierda del personaje = +x (al exportar, +Y arriba y mirando a +Z).
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

ARGS = [a for a in (sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []) if not a.startswith("--")]
SRC = ARGS[0]
OUT = ARGS[1] if len(ARGS) > 1 else SRC
RENDERS = ARGS[2] if len(ARGS) > 2 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
ARM = next(o for o in bpy.data.objects if o.type == "ARMATURE")
for o in list(bpy.data.objects):
    if o.name.startswith("Icosphere"):
        bpy.data.objects.remove(o)
MAT = {m.name: m for m in bpy.data.materials}


def material(name, like, color, metal=None, rough=None):
    if name in MAT:
        return MAT[name]
    m = MAT[like].copy()
    m.name = name
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    if metal is not None:
        bsdf.inputs["Metallic"].default_value = metal
    if rough is not None:
        bsdf.inputs["Roughness"].default_value = rough
    MAT[name] = m
    return m


# La cara y los dorsales son canvas con transparencia: tienen que exportarse como BLEND (si salen OPACOS, lo
# transparente del dibujo se ve negro). El exportador solo pone BLEND si el alfa es menor que 1.
for name in ("M_Face", "M_NumberBack", "M_NumberFront"):
    MAT[name].node_tree.nodes.get("Principled BSDF").inputs["Alpha"].default_value = 0.999
    MAT[name].surface_render_method = "BLENDED"

material("M_Hair2", "M_Hair", (0.05, 0.025, 0.015))
material("M_Wristband", "M_KneePad", (1.0, 1.0, 1.0))
material("M_GlassesFrame", "M_GlassesLens", (0.03, 0.03, 0.035), metal=0.6, rough=0.3)


# ---------------------------------------------------------------- utilidades
def clamp(v, a=0.0, b=1.0):
    return max(a, min(b, v))


def smooth(e0, e1, x):
    t = clamp((x - e0) / (e1 - e0))
    return t * t * (3 - 2 * t)


def mesh_mod(me, mods):
    """Aplica modificadores a una malla y devuelve la malla resultante."""
    o = bpy.data.objects.new("tmp_mod", me)
    bpy.context.scene.collection.objects.link(o)
    for kind, props in mods:
        m = o.modifiers.new(kind, kind)
        for k, v in props.items():
            setattr(m, k, v)
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    out = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    bpy.data.objects.remove(o)
    bpy.data.meshes.remove(me)
    return out


def tris(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)


def decimate(me, target):
    n = tris(me)
    if n > target:
        me = mesh_mod(me, [("DECIMATE", {"ratio": target / n, "use_collapse_triangulate": True})])
    return me


# Formas blandas (metaballs) que se funden. Un elemento aislado de radio R sale de radio 0,575·R.
_MB = [0]


def E(co, abc, rot=(0, 0, 0), neg=False, stiff=2.0):
    return (Vector(co), tuple(abc), rot, neg, stiff)


def B(co, r, neg=False, stiff=2.0):
    return E(co, (r, r, r), neg=neg, stiff=stiff)


def blob(elements, res=0.006, target=None, smooth_iter=2):
    _MB[0] += 1
    name = f"MBz{_MB[0]}q"
    mb = bpy.data.metaballs.new(name)
    mb.resolution = res
    mb.render_resolution = res
    mb.threshold = 0.6
    for co, abc, rot, neg, stiff in elements:
        e = mb.elements.new()
        e.type = "ELLIPSOID"
        m = max(abc)
        e.co = co
        e.radius = m / 0.575
        e.size_x, e.size_y, e.size_z = abc[0] / m, abc[1] / m, abc[2] / m
        e.rotation = rot.to_quaternion() if isinstance(rot, (Matrix, Euler)) else Euler(rot).to_quaternion()
        e.use_negative = neg
        e.stiffness = stiff
    o = bpy.data.objects.new(name, mb)
    bpy.context.scene.collection.objects.link(o)
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    bpy.data.objects.remove(o)
    bpy.data.metaballs.remove(mb)
    if smooth_iter:
        me = mesh_mod(me, [("SMOOTH", {"factor": 0.5, "iterations": smooth_iter})])
    if target:
        me = decimate(me, target)
    me.validate()
    return me


def loft(rings, cap0=True, cap1=True, subsurf=0):
    """Malla a partir de anillos cerrados (misma cantidad de puntos). UV: u alrededor, v a lo largo."""
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    R, N = len(rings), len(rings[0])
    vs = [[bm.verts.new(p) for p in r] for r in rings]
    for i in range(R - 1):
        for j in range(N):
            j2 = (j + 1) % N
            f = bm.faces.new((vs[i][j], vs[i][j2], vs[i + 1][j2], vs[i + 1][j]))
            for loop, (u, v) in zip(f.loops, ((j, i), (j + 1, i), (j + 1, i + 1), (j, i + 1))):
                loop[uvl].uv = (u / N, v / (R - 1))
    for idx, on in ((0, cap0), (R - 1, cap1)):
        if on:
            centre = sum((v.co for v in vs[idx]), Vector()) / N
            c = bm.verts.new(centre)
            for j in range(N):
                a, b = vs[idx][j], vs[idx][(j + 1) % N]
                f = bm.faces.new((b, a, c) if idx == 0 else (a, b, c))
                for loop in f.loops:
                    loop[uvl].uv = (0.5, 0.0 if idx == 0 else 1.0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("loft")
    bm.to_mesh(me)
    bm.free()
    if subsurf:
        me = mesh_mod(me, [("SUBSURF", {"levels": subsurf, "render_levels": subsurf})])
    return me


def ring(center, rx, ry_front, ry_back, n=24, start=math.pi / 2, power=2.0):
    """Anillo horizontal. Empieza detrás (+y) para que la costura de la UV quede en la espalda."""
    pts = []
    e = 2.0 / power
    for k in range(n):
        t = start + 2 * math.pi * k / n
        c, s = math.cos(t), math.sin(t)
        ry = ry_back if s > 0 else ry_front
        pts.append(center + Vector((rx * math.copysign(abs(c) ** e, c), ry * math.copysign(abs(s) ** e, s), 0)))
    return pts


def resample(profile, steps):
    """Curva suave (Catmull-Rom) por las filas de una tabla de perfil."""
    out = []
    P = profile
    for i in range(len(P) - 1):
        p0, p1, p2, p3 = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
        for s in range(steps):
            t = s / steps
            out.append(tuple(0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t ** 3) for a, b, c, d in zip(p0, p1, p2, p3)))
    out.append(P[-1])
    return out


def uv_spherical(me, center):
    if "UVMap" not in me.uv_layers:
        me.uv_layers.new(name="UVMap")
    uv = me.uv_layers["UVMap"].data
    for p in me.polygons:
        for li in p.loop_indices:
            d = me.vertices[me.loops[li].vertex_index].co - center
            uv[li].uv = (0.5 + math.atan2(d.x, -d.y) / (2 * math.pi), 0.5 + math.atan2(d.z, math.hypot(d.x, d.y)) / math.pi)


def set_material(me, index_fn):
    for p in me.polygons:
        p.material_index = index_fn(p.center, p.normal)


def shade_smooth(me):
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))


def with_slots(me, count):
    """Huecos de material provisionales (sin ellos Blender pone todos los índices a 0)."""
    me.materials.clear()
    for _ in range(count):
        me.materials.append(MAT["M_Skin"])


def combine(parts, slots):
    """Une mallas en una (conserva el orden de vértices). parts: (malla, índice de material o función)."""
    bm = bmesh.new()
    spans = []
    for me, mat in parts:
        with_slots(me, slots)
        if isinstance(mat, int):
            for p in me.polygons:
                p.material_index = mat
        else:
            set_material(me, mat)
        if "UVMap" not in me.uv_layers:
            uv_spherical(me, sum((v.co for v in me.vertices), Vector()) / len(me.vertices))
        start = len(bm.verts)
        bm.from_mesh(me)
        spans.append((start, len(bm.verts)))
        bpy.data.meshes.remove(me)
    out = bpy.data.meshes.new("combined")
    bm.to_mesh(out)
    bm.free()
    return out, spans


# ---------------------------------------------------------------- objetos
def new_skinned(name):
    if name in bpy.data.objects:
        return bpy.data.objects[name]
    o = bpy.data.objects.new(name, bpy.data.meshes.new(name))
    bpy.context.scene.collection.objects.link(o)
    o.parent = ARM
    m = o.modifiers.new("Armature", "ARMATURE")
    m.object = ARM
    return o


def apply_skinned(name, me, materials, weight_fn, keys=None):
    """Malla con piel. weight_fn(co, i) -> {hueso: peso}; keys: {shape key: fn(co, i) -> desplazamiento}."""
    o = new_skinned(name)
    old = o.data
    if old.shape_keys:
        o.shape_key_clear()
    idx = [p.material_index for p in me.polygons]
    me.materials.clear()
    for m in materials:
        me.materials.append(MAT[m])
    me.polygons.foreach_set("material_index", idx)
    shade_smooth(me)
    o.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    me.name = name
    o.vertex_groups.clear()
    groups = {}
    for v in me.vertices:
        w = {k: x for k, x in weight_fn(v.co, v.index).items() if x > 0.001}
        best = sorted(w.items(), key=lambda kv: -kv[1])[:4]
        total = sum(x for _, x in best) or 1.0
        for bone, x in best:
            if bone not in groups:
                groups[bone] = o.vertex_groups.new(name=bone)
            groups[bone].add([v.index], x / total, "REPLACE")
    if keys:
        o.shape_key_add(name="Basis", from_mix=False)
        for kname, fn in keys.items():
            kb = o.shape_key_add(name=kname, from_mix=False)
            for v in me.vertices:
                kb.data[v.index].co = v.co + fn(v.co, v.index)
    return o


def rigid_on_head(holder_name, meshes):
    """Piezas rígidas (pelo, gafas, cinta, corona): mallas hijas del vacío que cuelga del hueso Head."""
    holder = bpy.data.objects[holder_name]
    for child in list(holder.children):
        data = child.data
        bpy.data.objects.remove(child)
        if data and data.users == 0:
            bpy.data.meshes.remove(data)
    for k, (me, mats) in enumerate(meshes):
        idx = [p.material_index for p in me.polygons]
        me.materials.clear()
        for m in mats:
            me.materials.append(MAT[m])
        me.polygons.foreach_set("material_index", idx)
        shade_smooth(me)
        # El nombre no puede empezar por Hair_, Glasses_, Crown_… (la app enciende/apaga por ese prefijo).
        o = bpy.data.objects.new(f"Malla{'ABCDEFGH'[k]}_{holder_name}", me)
        me.name = o.name
        bpy.context.scene.collection.objects.link(o)
        o.parent = holder
        o.matrix_parent_inverse = holder.matrix_world.inverted()
        o.matrix_world = Matrix.Identity(4)
    return holder


def tent(z, stops):
    """Pesos repartidos entre huesos colocados a distintas alturas."""
    if z <= stops[0][1]:
        return {stops[0][0]: 1.0}
    for (a, za), (b, zb) in zip(stops, stops[1:]):
        if z <= zb:
            t = smooth(za, zb, z)
            out = {a: 1 - t}
            out[b] = out.get(b, 0) + t
            return out
    return {stops[-1][0]: 1.0}


# ---------------------------------------------------------------- cabeza
HEAD_C = Vector((0, 0, 1.30))
HEAD_BVH = None


def build_head():
    global HEAD_BVH
    # Bola grande, un poco más ancha abajo (mofletes) y con la barbilla apenas marcada.
    els = [
        E((0, 0.01, 1.325), (0.232, 0.222, 0.222)),  # cráneo
        E((0, -0.02, 1.215), (0.175, 0.155, 0.11)),  # mitad baja de la cara
        E((0.11, -0.095, 1.215), (0.075, 0.062, 0.062)),  # moflete izquierdo
        E((-0.11, -0.095, 1.215), (0.075, 0.062, 0.062)),  # moflete derecho
        E((0, -0.13, 1.135), (0.05, 0.042, 0.032)),  # barbilla
    ]
    me = blob(els, res=0.008, target=2200, smooth_iter=3)
    uv_spherical(me, HEAD_C)
    HEAD_BVH = BVHTree.FromPolygons([v.co.copy() for v in me.vertices], [tuple(p.vertices) for p in me.polygons])
    # Cara: copia de la parte delantera, 1,5 mm por fuera, con su UV 0–1 (ojos en el centro).
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.normal_update()
    drop = []
    for f in bm.faces:
        d = f.calc_center_median() - HEAD_C
        az = math.atan2(d.x, -d.y)
        el = math.atan2(d.z, math.hypot(d.x, d.y))
        # Hasta la barbilla y los mofletes (si no, la sombra de la piel bajo la cara parece barba).
        if not (abs(az) < 1.25 and -1.3 < el < 0.92 and f.normal.dot(d.normalized()) > 0.05):
            drop.append(f)
    bmesh.ops.delete(bm, geom=drop, context="FACES")
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * 0.0015
    uvl = bm.loops.layers.uv.active
    for f in bm.faces:
        for loop in f.loops:
            d = loop.vert.co - HEAD_C
            loop[uvl].uv = (0.5 + math.atan2(d.x, -d.y) / 1.9, 0.5 - math.atan2(d.z, math.hypot(d.x, d.y)) / 1.7)
    face_me = bpy.data.meshes.new("face")
    bm.to_mesh(face_me)
    bm.free()
    out, _ = combine([(me, 0), (face_me, 1)], 2)
    apply_skinned("HeadMesh", out, ["M_Skin", "M_Face"], lambda co, i: {"Head": 1.0})

    # Orejas: medias lunas sencillas con un hueco.
    els = []
    for sx in (1, -1):
        els += [
            E((sx * 0.236, 0.015, 1.27), (0.03, 0.048, 0.058), rot=(0, sx * 0.3, 0)),
            E((sx * 0.258, 0.008, 1.272), (0.012, 0.026, 0.034), neg=True, stiff=4),
        ]
    ears = blob(els, res=0.005, target=360, smooth_iter=1)
    uv_spherical(ears, HEAD_C)
    apply_skinned("Ears", ears, ["M_Skin"], lambda co, i: {"Head": 1.0})


def surf(az, el, out=0.0):
    """Punto de la cabeza (az: 0 delante, + hacia la izquierda del personaje; el: hacia arriba)."""
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    c = Vector((0, 0.01, 1.32))
    hit, normal, _, _ = HEAD_BVH.ray_cast(c + d * 1.0, -d)
    if hit is None:
        hit, normal = c + d * 0.23, d
    return hit + normal * out, normal


# ---------------------------------------------------------------- tronco (camiseta, dorsales)
# (z, medio ancho, fondo delante, fondo detrás, forma). Judía: barriga suave, hombros redondos.
SHIRT_PROFILE = [
    (0.632, 0.142, 0.112, 0.112, 2.2),
    (0.648, 0.162, 0.126, 0.124, 2.2),
    (0.74, 0.164, 0.13, 0.122, 2.3),
    (0.85, 0.17, 0.128, 0.12, 2.5),
    (0.94, 0.178, 0.118, 0.112, 2.7),
    (0.995, 0.17, 0.1, 0.1, 2.5),
    (1.03, 0.13, 0.08, 0.082, 2.2),
    (1.05, 0.075, 0.06, 0.062, 2.0),
    (1.058, 0.058, 0.05, 0.052, 2.0),
]


def build_shirt():
    prof = resample(SHIRT_PROFILE, 2)
    rings = [ring(Vector((0, 0, z)), w, df, db, n=32, power=pw) for z, w, df, db, pw in prof]
    shirt = loft(rings)
    z0, z1 = prof[0][0], prof[-1][0]
    uv = shirt.uv_layers["UVMap"].data
    for p in shirt.polygons:  # UV cilíndrica sin solapes (costura en la espalda)
        us = []
        for li in p.loop_indices:
            co = shirt.vertices[shirt.loops[li].vertex_index].co
            us.append((math.atan2(-co.x, co.y) / (2 * math.pi)) % 1.0 if (co.x or co.y) else 0.5)
        wrap = max(us) - min(us) > 0.5
        for li, u in zip(p.loop_indices, us):
            co = shirt.vertices[shirt.loops[li].vertex_index].co
            uv[li].uv = (u + 1.0 if wrap and u < 0.5 else u, (co.z - z0) / (z1 - z0))
    # Cuello redondo (ribete).
    collar_rings = []
    for dz, grow in ((-0.012, 0.98), (-0.002, 1.16), (0.01, 1.14), (0.014, 0.97)):
        collar_rings.append([Vector((p.x, p.y - 0.004, 1.048 + dz)) for p in ring(Vector(), 0.062 * grow, 0.056 * grow, 0.054 * grow, n=24)])
    collar = loft(collar_rings, cap0=False, cap1=False)
    me, _ = combine([(shirt, 1), (collar, 0)], 2)
    stops = [("pelvis", 0.68), ("spine_01", 0.76), ("spine_02", 0.86), ("spine_03", 0.97)]

    def radial(co):
        d = Vector((co.x, co.y * 1.1, 0))
        return d.normalized() if d.length > 1e-6 else Vector()

    keys = {
        "Weight": lambda co, i: radial(co) * (0.045 * math.exp(-((co.z - 0.79) / 0.09) ** 2) + 0.015 * math.exp(-((co.z - 0.93) / 0.06) ** 2))
        + Vector((0, -0.02 * math.exp(-((co.z - 0.78) / 0.07) ** 2), 0)),
        "Muscle": lambda co, i: radial(co) * 0.018 * math.exp(-((co.z - 0.95) / 0.06) ** 2)
        + Vector((math.copysign(0.025, co.x) * math.exp(-((co.z - 0.99) / 0.035) ** 2) * smooth(0.05, 0.14, abs(co.x)), 0, 0)),
    }
    apply_skinned("Shirt", me, ["M_Trim", "M_Shirt"], lambda co, i: tent(co.z, stops), keys)


def build_numbers():
    shirt_me = bpy.data.objects["Shirt"].data
    bvh = BVHTree.FromPolygons([v.co.copy() for v in shirt_me.vertices], [tuple(p.vertices) for p in shirt_me.polygons])

    def plane(name, mat, x0, x1, z0, z1, back):
        n = 6
        bm = bmesh.new()
        uvl = bm.loops.layers.uv.new("UVMap")
        grid = []
        for i in range(n + 1):
            row = []
            for j in range(n + 1):
                x = x0 + (x1 - x0) * j / n
                z = z1 - (z1 - z0) * i / n
                hit, normal, _, _ = bvh.ray_cast(Vector((x, 1.0 if back else -1.0, z)), Vector((0, -1 if back else 1, 0)))
                p = hit + normal * 0.003 if hit else Vector((x, 0.13 if back else -0.13, z))
                row.append((bm.verts.new(p), (1 - j / n if back else j / n, i / n)))
            grid.append(row)
        for i in range(n):
            for j in range(n):
                quad = [grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]]
                if not back:
                    quad.reverse()
                f = bm.faces.new([q[0] for q in quad])
                for loop, q in zip(f.loops, quad):
                    loop[uvl].uv = q[1]
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        apply_skinned(name, me, [mat], lambda co, i: {"spine_03": 1.0})

    plane("Number_Back", "M_NumberBack", -0.09, 0.09, 0.78, 0.96, True)
    plane("Number_Front", "M_NumberFront", 0.01, 0.09, 0.88, 0.96, False)


# ---------------------------------------------------------------- pantalón
def build_shorts():
    els = [
        E((0, 0.0, 0.73), (0.17, 0.13, 0.075)),
        E((0, 0.01, 0.665), (0.172, 0.132, 0.07)),
    ]
    for sx in (1, -1):
        els += [
            E((sx * 0.092, -0.003, 0.6), (0.086, 0.085, 0.06)),
            E((sx * 0.096, -0.003, 0.55), (0.084, 0.083, 0.04)),
        ]
    me = blob(els, res=0.006, smooth_iter=2)
    # Bajos abiertos y metidos hacia dentro hasta la pierna, para que no se vea hueco.
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < 0.54], context="VERTS")
    edges = [e for e in bm.edges if e.is_boundary]
    ext = bmesh.ops.extrude_edge_only(bm, edges=edges)
    for v in [g for g in ext["geom"] if isinstance(g, bmesh.types.BMVert)]:
        cx = math.copysign(0.092, v.co.x)
        d = Vector((v.co.x - cx, v.co.y + 0.003, 0))
        v.co = Vector((cx, -0.003, v.co.z + 0.03)) + d * 0.66
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    me = decimate(me, 900)
    uv_spherical(me, Vector((0, 0, 0.65)))

    def weights(co, i):
        t = smooth(0.66, 0.59, co.z) * smooth(0.02, 0.06, abs(co.x))
        return {"pelvis": 1 - t, ("thigh_l" if co.x > 0 else "thigh_r"): t}

    def leg_out(co, amount):
        d = Vector((co.x - math.copysign(0.092, co.x), co.y, 0))
        return d.normalized() * amount if d.length > 1e-6 else Vector()

    def hips(co):
        d = Vector((co.x, co.y, 0))
        return d.normalized() if d.length > 1e-6 else Vector()

    keys = {
        "Weight": lambda co, i: hips(co) * 0.03 * smooth(0.55, 0.68, co.z) + leg_out(co, 0.018) * smooth(0.7, 0.6, co.z),
        "Muscle": lambda co, i: leg_out(co, 0.012) * smooth(0.68, 0.58, co.z),
    }
    apply_skinned("Shorts", me, ["M_Shorts"], weights, keys)


# ---------------------------------------------------------------- piernas, cuello y zapatillas (Body)
# (z, ancho, delante, detrás): piernas sencillas que se estrechan un poco hacia el tobillo.
LEG_PROFILE = [
    (0.63, 0.062, 0.06, 0.062),
    (0.5, 0.056, 0.055, 0.057),
    (0.37, 0.048, 0.049, 0.049),
    (0.26, 0.046, 0.045, 0.05),
    (0.19, 0.042, 0.041, 0.044),
    (0.185, 0.047, 0.046, 0.049),  # remate de la media
    (0.17, 0.046, 0.045, 0.048),
    (0.12, 0.042, 0.042, 0.043),
    (0.07, 0.044, 0.046, 0.044),
]
SOCK_TOP = 0.188
LEG_X = 0.088
SHOE_X = 0.092


def leg_mesh(sx):
    c = Vector((sx * LEG_X, 0, 0))
    prof = LEG_PROFILE[:4] + LEG_PROFILE[4:]
    smooth_part = resample(prof[:5], 2)[:-1]
    rings = [ring(c + Vector((0, 0, z)), w, f, b, n=16) for z, w, f, b in smooth_part + prof[4:]]
    return loft(rings)


def shoe_upper(sx):
    x = sx * SHOE_X
    els = [
        E((x, -0.125, 0.06), (0.062, 0.078, 0.042)),  # punta redonda y alta
        E((x, -0.055, 0.075), (0.066, 0.08, 0.052)),  # empeine
        E((x, 0.035, 0.08), (0.06, 0.062, 0.062)),  # talón
        E((x, 0.025, 0.128), (0.054, 0.056, 0.044)),  # tobillera acolchada
        E((x, -0.04, 0.115), (0.04, 0.045, 0.042), rot=(0.5, 0, 0)),  # lengüeta
        E((x, 0.018, 0.17), (0.036, 0.04, 0.03), neg=True, stiff=5),  # boca del tobillo
    ]
    return blob(els, res=0.006, target=650, smooth_iter=2)


def shoe_sole(sx):
    """Suela gorda que asoma por todo el borde, con la punta un poco levantada."""
    cy = -0.055
    n = 28
    base = []
    for k in range(n):
        t = math.pi / 2 + 2 * math.pi * k / n
        y = cy + 0.152 * math.sin(t)
        fw = 0.07 if y < -0.06 else 0.058 + 0.012 * smooth(0.06, -0.06, y)
        base.append(Vector((fw * math.cos(t), y, 0)))

    def lifted(p, z, grow):
        q = Vector((sx * SHOE_X + p.x * grow, cy + (p.y - cy) * grow, z))
        toe = smooth(-0.14, -0.21, p.y)
        q.z += 0.026 * toe * toe + 0.006 * smooth(0.05, 0.1, p.y)
        return q

    rings = [[lifted(p, z, g) for p in base] for z, g in ((0.0, 0.93), (0.008, 1.0), (0.032, 1.02), (0.044, 0.99), (0.05, 0.9))]
    return loft(rings)


def laces(sx):
    els = [E((sx * SHOE_X, -0.09 + k * 0.03, 0.116 + k * 0.011), (0.034, 0.011, 0.01), rot=(0.45, 0, 0)) for k in range(3)]
    els.append(E((sx * SHOE_X, 0.098, 0.1), (0.022, 0.014, 0.04)))  # tirador del talón
    return blob(els, res=0.004, target=260, smooth_iter=1)


def build_body():
    parts, kinds = [], []
    neck = loft([ring(Vector((0, -0.005, z)), r, r, r * 1.05, n=12) for z, r in ((0.99, 0.058), (1.06, 0.052), (1.13, 0.048), (1.17, 0.04))])
    parts.append((neck, 0))
    kinds.append("neck")
    for sx in (1, -1):
        parts.append((leg_mesh(sx), lambda c, n: 1 if c.z < SOCK_TOP - 0.004 else 0))
        kinds.append(("leg", sx))
        for piece, m in ((shoe_upper(sx), 2), (shoe_sole(sx), 3), (laces(sx), 3)):
            parts.append((piece, m))
            kinds.append(("shoe", sx))
    me, spans = combine(parts, 4)
    kind_of = []
    for kind, (a, b) in zip(kinds, spans):
        kind_of += [kind] * (b - a)

    def weights(co, i):
        kind = kind_of[i]
        if kind == "neck":
            return tent(co.z, [("spine_03", 1.0), ("neck_01", 1.06), ("Head", 1.12)])
        s = "l" if co.x > 0 else "r"
        if kind[0] == "shoe":
            t = smooth(-0.075, -0.125, co.y)
            return {f"foot_{s}": 1 - t, f"ball_{s}": t}
        return tent(co.z, [(f"foot_{s}", 0.09), (f"calf_{s}", 0.14), (f"calf_{s}", 0.33), (f"thigh_{s}", 0.40), (f"thigh_{s}", 0.6), ("pelvis", 0.67)])

    def leg_dir(co, i):
        kind = kind_of[i]
        if kind == "neck" or kind[0] == "shoe":
            return None
        d = Vector((co.x - kind[1] * LEG_X, co.y, 0))
        return d.normalized() if d.length > 1e-6 else None

    def weight_key(co, i):
        d = leg_dir(co, i)
        if d is None:
            n = Vector((co.x, co.y, 0))
            return n.normalized() * 0.008 if kind_of[i] == "neck" and n.length > 1e-6 else Vector()
        return d * (0.016 * smooth(0.36, 0.55, co.z) + 0.007 * smooth(0.12, 0.3, co.z))

    def muscle_key(co, i):
        d = leg_dir(co, i)
        if d is None:
            return Vector()
        calf = 0.012 * math.exp(-((co.z - 0.27) / 0.05) ** 2) * max(0.0, d.y)
        thigh = 0.01 * math.exp(-((co.z - 0.5) / 0.08) ** 2)
        return d * (calf + thigh)

    apply_skinned("Body", me, ["M_Skin", "M_Socks", "M_Shoes", "M_Sole"], weights, {"Weight": weight_key, "Muscle": muscle_key})


# ---------------------------------------------------------------- rodilleras
def build_kneepads():
    for sx, s in ((1, "l"), (-1, "r")):
        c = Vector((sx * LEG_X, 0, 0))
        rings = [ring(c + Vector((0, 0, z)), 0.048 * g, 0.049 * g + f, 0.049 * g, n=16) for z, g, f in ((0.31, 1.0, 0.0), (0.316, 1.18, 0.012), (0.335, 1.24, 0.024), (0.365, 1.26, 0.03), (0.395, 1.24, 0.024), (0.414, 1.18, 0.012), (0.42, 1.0, 0.0))]
        me = loft(rings, cap0=False, cap1=False)
        apply_skinned(f"KneePad_{s.upper()}", me, ["M_KneePad"], lambda co, i, s=s: tent(co.z, [(f"calf_{s}", 0.33), (f"thigh_{s}", 0.39)]))


# ---------------------------------------------------------------- manos y muñequeras
ARM_Z = 0.98


def build_hands():
    for sx, s in ((1, "l"), (-1, "r")):
        # Mano redonda (manopla gordita) con un pulgar pequeño hacia delante.
        els = [
            E((sx * 0.552, 0.0, ARM_Z), (0.082, 0.074, 0.06)),
            E((sx * 0.6, 0.0, ARM_Z - 0.006), (0.05, 0.066, 0.05)),
            E((sx * 0.53, -0.072, ARM_Z - 0.008), (0.028, 0.03, 0.026), rot=(0, 0, sx * 0.6)),  # pulgar
        ]
        me = blob(els, res=0.005, target=520, smooth_iter=2)
        uv_spherical(me, Vector((sx * 0.55, 0, ARM_Z)))
        apply_skinned(f"Hand_{s.upper()}", me, ["M_Skin"], lambda co, i, s=s: {f"hand_{s}": 1.0})
        rings = []
        for x, g in ((0.462, 0.95), (0.466, 1.12), (0.49, 1.14), (0.494, 0.97)):
            rings.append([Vector((sx * x, 0.05 * g * math.cos(2 * math.pi * k / 16), ARM_Z + 0.042 * g * math.sin(2 * math.pi * k / 16))) for k in range(16)])
        wb = loft(rings, cap0=False, cap1=False)
        apply_skinned(f"Wristband_{s.upper()}", wb, ["M_Wristband"], lambda co, i, s=s: {f"hand_{s}": 1.0})


# ---------------------------------------------------------------- pelo
def frame_at(p, normal, tangent):
    t = (tangent - normal * tangent.dot(normal)).normalized()
    b = normal.cross(t).normalized()
    return Matrix((t, b, normal)).transposed()


def clump(a0, a1, width, thick=0.03, out0=0.012, lift=0.03, n=5, taper=0.85, path=None):
    """Mechón grande pegado a la cabeza, de (az, el) a (az, el), que se afila y se levanta un poco en la punta."""
    pts = []
    for k in range(n):
        t = k / (n - 1)
        az = a0[0] + (a1[0] - a0[0]) * t
        el = a0[1] + (a1[1] - a0[1]) * t
        p, nrm = surf(az, el, out0 + lift * t * t)
        pts.append((p, nrm, t))
    els = []
    for k, (p, nrm, t) in enumerate(pts):
        nxt = pts[min(k + 1, n - 1)][0] - pts[max(k - 1, 0)][0]
        seg = (pts[-1][0] - pts[0][0]).length / (n - 1)
        rot = frame_at(p, nrm, nxt)
        w = width * (1 - taper * t)
        els.append(E(p, (seg * 0.85 + 0.01, max(w, 0.008), max(thick * (1 - 0.6 * t), 0.007)), rot=rot))
    return els


def chain(points, widths, thick=None):
    """Mechón suelto (coletas, trenzas, melenas) por una lista de puntos."""
    els = []
    for k, (p, w) in enumerate(zip(points, widths)):
        p = Vector(p)
        nxt = Vector(points[min(k + 1, len(points) - 1)]) - Vector(points[max(k - 1, 0)])
        seg = nxt.length / 2 if k not in (0, len(points) - 1) else nxt.length
        rot = frame_at(p, Vector((0, 1, 0)) if abs(nxt.normalized().y) < 0.9 else Vector((1, 0, 0)), nxt)
        els.append(E(p, (seg * 0.8 + 0.01, w, thick[k] if thick else w), rot=rot))
    return els


def cap(t, low=1.16):
    """Casco de pelo: copia de la cabeza algo más grande, con la cara y la nuca talladas."""
    return [
        E((0, 0.015, 1.33), (0.238 + t, 0.232 + t, 0.228 + t)),
        E((0, -0.275, 1.2), (0.28, 0.2, 0.235), neg=True, stiff=7),
        E((0, 0.03, low - 0.14), (0.38, 0.38, 0.17), neg=True, stiff=7),
    ]


def hair_styles():
    S = {}
    # Corto: mechones de la coronilla hacia la frente, laterales y nuca con las puntas sueltas.
    front = [e for az in (-0.55, -0.18, 0.18, 0.55) for e in clump((az * 0.4, 1.3), (az + 0.1, 0.66), 0.1, thick=0.04, lift=0.0, taper=0.55)]
    sides = [e for sx in (1, -1) for e in clump((sx * 1.0, 1.15), (sx * 1.4, 0.5), 0.07, lift=0.035)]
    nape = [e for az in (2.4, 2.85, 3.43, 3.88) for e in clump((az, 1.1), (az, 0.32), 0.075, lift=0.04)]
    crown = clump((0.0, 1.35), (math.pi, 1.0), 0.06, lift=0.06, taper=0.7)
    S["corto"] = cap(0.012) + front + sides + nape + crown
    S["rapado"] = cap(0.005)
    # Tupé: mechones de la frente hacia arriba y atrás, muy levantados.
    quiff = [e for az in (-0.4, 0.0, 0.4) for e in clump((az, 0.62), (az * 0.6, 1.42), 0.085, thick=0.05, lift=0.07, taper=0.6)]
    S["tupe"] = cap(0.01) + quiff + sides + nape
    # Rizos: bolas sobre toda la cabeza.
    curls = []
    for el, n in ((0.25, 8), (0.62, 10), (0.98, 8), (1.3, 4)):
        for k in range(n):
            az = -math.pi + 2 * math.pi * (k + 0.5 * (n % 2)) / n
            if abs(az) < 1.0 and el < 0.55:
                continue
            p, nrm = surf(az, el, 0.022)
            curls.append(B(p, 0.048))
    S["rizos"] = cap(0.024) + curls
    # Raya al lado: mechones que salen de la raya hacia cada lado.
    part = 0.35
    S["raya"] = cap(0.012) + [e for k in range(4) for e in clump((part, 1.25 - 0.12 * k), (-0.55 + 0.1 * k, 0.66 - 0.04 * k), 0.08, lift=0.02)] + [e for k in range(3) for e in clump((part, 1.25 - 0.12 * k), (1.25, 0.6), 0.07, lift=0.03)] + nape
    # Peinados recogidos: todo hacia atrás.
    swept = [e for az in (-0.6, -0.2, 0.2, 0.6) for e in clump((az, 0.62), (az * 0.3, 1.38), 0.08, lift=0.01, taper=0.3)] + [e for sx in (1, -1) for e in clump((sx * 1.2, 0.6), (sx * 2.2, 1.0), 0.08, lift=0.01, taper=0.3)]
    back_p, _ = surf(math.pi, 0.75, 0.03)
    tail = chain([back_p, back_p + Vector((0, 0.06, -0.05)), back_p + Vector((0, 0.1, -0.15)), back_p + Vector((0, 0.1, -0.26)), back_p + Vector((0, 0.07, -0.34))], [0.05, 0.06, 0.055, 0.04, 0.015])
    S["coleta"] = cap(0.012) + swept + [B(back_p, 0.042)] + tail
    top_p, _ = surf(math.pi, 1.15, 0.06)
    S["moño"] = cap(0.012) + swept + [B(top_p, 0.08), E(top_p + Vector((0, -0.02, -0.03)), (0.1, 0.06, 0.035))]
    bp, _ = surf(math.pi, 0.4, 0.02)
    braid = []
    for k in range(7):
        p = bp + Vector((0.012 * (1 if k % 2 else -1), 0.02 + 0.008 * k, -0.07 * k))
        braid.append(E(p, (0.04 - 0.002 * k, 0.034, 0.04), rot=(0, 0.4 * (1 if k % 2 else -1), 0)))
    S["trenza"] = cap(0.012) + swept + braid + [B(bp + Vector((0, 0.08, -0.52)), 0.022)]
    # Melena: flequillo de lado, cortinas a los lados y la espalda hasta los hombros.
    bangs = [e for az in (-0.6, -0.25, 0.1, 0.45) for e in clump((az + 0.5, 1.3), (az - 0.15, 0.64), 0.1, thick=0.04, lift=0.0, taper=0.55)]
    curtains = []
    for sx in (1, -1):
        p0, _ = surf(sx * 1.2, 0.55, 0.02)
        curtains += chain([p0, p0 + Vector((sx * 0.03, 0.0, -0.12)), p0 + Vector((sx * 0.04, 0.02, -0.25)), p0 + Vector((sx * 0.03, 0.03, -0.35))], [0.06, 0.065, 0.06, 0.03], [0.035, 0.035, 0.03, 0.015])
        p1, _ = surf(sx * 2.0, 0.6, 0.02)
        curtains += chain([p1, p1 + Vector((sx * 0.03, 0.03, -0.15)), p1 + Vector((sx * 0.02, 0.04, -0.3)), p1 + Vector((0, 0.03, -0.38))], [0.08, 0.085, 0.07, 0.03], [0.05, 0.05, 0.04, 0.02])
    back_mass = [E((0, 0.17, 1.2), (0.17, 0.08, 0.16)), E((0, 0.16, 1.06), (0.14, 0.06, 0.06))]
    S["melena"] = cap(0.016, low=1.0) + bangs + curtains + back_mass
    # Media melena: hasta la barbilla con las puntas hacia dentro.
    bob = []
    for sx in (1, -1):
        for az in (1.3, 1.9, 2.5):
            p0, _ = surf(sx * az, 0.6, 0.02)
            bob += chain([p0, p0 + Vector((sx * 0.03, 0.01, -0.12)), p0 + Vector((sx * 0.015, 0.0, -0.2)), p0 + Vector((-sx * 0.01, -0.0, -0.24))], [0.075, 0.08, 0.06, 0.03], [0.045, 0.045, 0.035, 0.015])
    S["media"] = cap(0.016, low=1.06) + front[:-5] + [e for e in clump((-0.3, 1.3), (0.55, 0.66), 0.1, thick=0.04, lift=0.0, taper=0.55)] + bob + [E((0, 0.17, 1.2), (0.17, 0.08, 0.11))]
    return S


def build_hair():
    long_styles = {"melena", "media"}
    tied = {"coleta", "moño", "trenza"}
    for style, els in hair_styles().items():
        me = blob(els, res=0.006, target=1500, smooth_iter=2)
        uv_spherical(me, HEAD_C)
        # M_Hair2: la parte que cambia de color (puntas en las melenas, recogido en las coletas, arriba en el resto).
        with_slots(me, 2)
        if style in long_styles:
            set_material(me, lambda c, n: 1 if c.z < 1.16 else 0)
        elif style in tied:
            set_material(me, lambda c, n: 1 if c.y > 0.26 or c.z > 1.6 else 0)
        else:
            set_material(me, lambda c, n: 1 if c.z > 1.52 else 0)
        rigid_on_head(f"Hair_{style}", [(me, ["M_Hair", "M_Hair2"])])


# ---------------------------------------------------------------- accesorios
def surface_ring(center, tilt, out, n=36):
    pts = []
    for k in range(n):
        t = 2 * math.pi * k / n
        d = Matrix.Rotation(tilt, 3, "X") @ Vector((math.sin(t), -math.cos(t), 0))
        hit = HEAD_BVH.ray_cast(center + d * 0.6, -d)[0]
        pts.append(hit + d * out if hit else center + d * 0.26)
    return pts


def build_headband():
    center = Vector((0, 0.0, 1.44))
    rings = [surface_ring(center + Vector((0, 0, dz)), -0.2, out) for dz, out in ((-0.026, 0.008), (-0.021, 0.03), (0.021, 0.03), (0.026, 0.008))]
    me = loft(rings, cap0=False, cap1=False)
    with_slots(me, 1)
    rigid_on_head("Headband", [(me, ["M_Headband"])])


def build_glasses():
    # Pantalla envolvente de deporte con montura arriba y patillas hasta las orejas.
    z = 1.305
    cols = 22
    rows = []
    for h, out in ((0.05, 0.028), (0.05, 0.034), (-0.042, 0.034), (-0.042, 0.028)):
        pts = []
        for k in range(cols):
            az = -1.05 + 2.1 * k / (cols - 1)
            d = Vector((math.sin(az), -math.cos(az), 0))
            hit = HEAD_BVH.ray_cast(Vector((0, 0, z)) + d * 0.6, -d)[0]
            base = hit if hit else Vector((0, 0, z)) + d * 0.25
            hh = h * (1 - 0.55 * math.exp(-(az / 0.13) ** 2)) * (1 - 0.35 * abs(az)) if h < 0 else h * (1 - 0.3 * abs(az))
            pts.append(base + d * out + Vector((0, 0, hh)))
        rows.append(pts)
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    order = [rows[1], rows[2], rows[3], rows[0]]
    vs = [[bm.verts.new(p) for p in r] for r in order]
    for i in range(4):
        a, b = vs[i], vs[(i + 1) % 4]
        for k in range(cols - 1):
            f = bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
            for loop in f.loops:
                loop[uvl].uv = (k / cols, i / 4)
    for k in (0, cols - 1):
        bm.faces.new([vs[i][k] for i in range(4)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    lens = bpy.data.meshes.new("lens")
    bm.to_mesh(lens)
    bm.free()
    frame_els = [B((rows[0][k] + rows[1][k]) / 2 + Vector((0, 0, 0.004)), 0.019) for k in range(cols)]
    for sx in (1, -1):
        end = rows[1][-1 if sx > 0 else 0]
        frame_els += [B(end.lerp(Vector((sx * 0.25, 0.08, 1.32)), k / 14), 0.013) for k in range(15)]
    frame = blob(frame_els, res=0.004, target=700, smooth_iter=1)
    uv_spherical(frame, HEAD_C)
    with_slots(lens, 1)
    with_slots(frame, 1)
    rigid_on_head("Glasses_deporte", [(lens, ["M_GlassesLens"]), (frame, ["M_GlassesFrame"])])


def build_crown():
    n = 5
    rings = []
    for z, r, spikes in ((1.535, 0.118, 0), (1.55, 0.124, 0), (1.585, 0.128, 0), (1.615, 0.134, 1)):
        pts = []
        for k in range(n * 4):
            t = 2 * math.pi * k / (n * 4)
            spike = 0.06 * max(0.0, math.cos(t * n)) ** 3 if spikes else 0
            pts.append(Vector((r * math.sin(t), 0.012 - r * math.cos(t), z + spike)))
        rings.append(pts)
    inner = [[Vector((p.x * 0.9, 0.012 + (p.y - 0.012) * 0.9, p.z)) for p in rr] for rr in reversed(rings)]
    me = loft(rings + inner, cap0=False, cap1=False)
    gems = [B((0.134 * math.sin(t), 0.012 - 0.134 * math.cos(t), 1.682), 0.015) for t in (2 * math.pi * k / n for k in range(n))]
    gm = blob(gems, res=0.004, target=500, smooth_iter=1)
    uv_spherical(gm, HEAD_C)
    with_slots(me, 1)
    with_slots(gm, 1)
    rigid_on_head("Crown_gold", [(me, ["M_Crown"]), (gm, ["M_Crown"])])


# ---------------------------------------------------------------- render de comprobación
def render(folder):
    os.makedirs(folder, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "MATERIAL"
    sc.display.shading.show_object_outline = True
    for m in bpy.data.materials:
        bsdf = m.node_tree.nodes.get("Principled BSDF") if m.node_tree else None
        if bsdf:
            m.diffuse_color = list(bsdf.inputs["Base Color"].default_value)
    MAT["M_Face"].diffuse_color = (0.86, 0.56, 0.38, 1)
    MAT["M_Hair2"].diffuse_color = (0.55, 0.12, 0.03, 1)
    cam_data = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cam_data)
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam_data.type = "ORTHO"

    def shot(name, loc, target, scale, w=700, h=700):
        sc.render.resolution_x, sc.render.resolution_y = w, h
        cam.location = Vector(loc)
        cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        cam_data.ortho_scale = scale
        sc.render.filepath = os.path.join(folder, name + ".png")
        bpy.ops.render.render(write_still=True)

    def show(hair=None, extras=()):
        for o in bpy.data.objects:
            for prefix in ("Hair_", "Headband", "Glasses_", "Crown_"):
                if o.name.startswith(prefix) and o.type == "EMPTY":
                    on = o.name == f"Hair_{hair}" if prefix == "Hair_" else prefix in extras
                    for c in [o] + list(o.children):
                        c.hide_render = not on

    show("corto")
    shot("frente", (0, -5, 0.85), (0, 0, 0.85), 1.9)
    shot("tres_cuartos", (3.2, -3.8, 1.6), (0, 0, 0.85), 1.9)
    shot("lado", (5, 0, 0.85), (0, 0, 0.85), 1.9)
    shot("espalda", (-1.5, 5, 1.0), (0, 0, 0.85), 1.9)
    shot("zapatilla", (2.5, -2.2, 0.6), (0.09, -0.05, 0.08), 0.45, 500, 500)
    shot("mano", (0.9, -2.0, 1.9), (0.55, 0, 0.98), 0.32, 400, 400)
    for style in ("corto", "rapado", "tupe", "rizos", "raya", "coleta", "moño", "melena", "trenza", "media"):
        show(style)
        shot(f"pelo_{style}", (2.0, -2.6, 1.5), (0, 0, 1.3), 0.85, 400, 400)
        shot(f"pelo_{style}_b", (-2.4, 2.4, 1.5), (0, 0, 1.25), 0.85, 400, 400)
    show("corto", ("Headband", "Glasses_", "Crown_"))
    shot("accesorios", (1.6, -3, 1.5), (0, 0, 1.38), 0.85, 500, 500)


# Tamaño de la cabeza (y de todo lo que lleva encima). 1 = la de la maqueta (~0,47 m); Marcos la pidió algo
# más pequeña (30-11-2026). Se encoge hacia la base de la cabeza, así la barbilla sigue pegada al cuello.
HEAD_SCALE = 0.87
HEAD_PIVOT = Vector((0, 0, 1.085))
HEAD_PIECES = ("HeadMesh", "Ears", "Hair_", "Headband", "Glasses_", "Crown_")


def shrink_head():
    for o in bpy.data.objects:
        if o.type != "MESH":
            continue
        holder = o.parent.name if o.parent and o.parent.type == "EMPTY" else o.name
        if not holder.startswith(HEAD_PIECES):
            continue
        for v in o.data.vertices:
            v.co = HEAD_PIVOT + (v.co - HEAD_PIVOT) * HEAD_SCALE


# ---------------------------------------------------------------- todo
build_head()
build_shirt()
build_numbers()
build_shorts()
build_body()
build_kneepads()
build_hands()
build_hair()
build_headband()
build_glasses()
build_crown()
shrink_head()

bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    export_yup=True,
    export_apply=False,
    export_animations=False,
    export_skins=True,
    export_morph=True,
    export_morph_normal=False,
    export_def_bones=False,
    export_rest_position_armature=True,
    export_texcoords=True,
    export_normals=True,
)
per_player = sum(tris(o.data) for o in bpy.data.objects if o.type == "MESH" and not o.name.startswith("Malla"))
per_player += tris(bpy.data.objects["MallaA_Hair_corto"].data)
total = sum(tris(o.data) for o in bpy.data.objects if o.type == "MESH")
print(f"EXPORTADO {OUT} · {per_player} triángulos por jugador (con pelo corto) · {total} en el archivo · {os.path.getsize(OUT) / 1e6:.2f} MB")

if RENDERS:
    render(RENDERS)
