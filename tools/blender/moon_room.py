"""
月の部屋（src/room/moon3d.ts）の形を Blender で組む。

  pip install bpy            # Blender を Python から動かす版（Python 3.13 / bpy 5.3 で確認）
  python tools/blender/moon_room.py -- 800 32 render render2 export

引数：絵の幅・サンプル数のあとに、するものを並べる
  render   全体の絵        → tools/blender/out/moon_room_<幅>.png
  render2  部屋に寄った絵  → tools/blender/out/moon_room_close_<幅>.png
  export   .blend と、アプリ用の .glb（星と明かりを抜いたもの）→ public/rooms/moon_room.glb、
           座る場所 → tools/blender/out/moon_anchors.json（形を変えたら src/room/moon3d.ts の ANCHORS と
           src/room/wander.ts の月の部屋の通り道を合わせて直す）

座標は Blender（z が上）。アプリでは three.js（y が上）にして 1.7 倍する（moon3d.ts の MOON_SCALE）。
"""
import bpy, bmesh, math, os, random, sys
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out') + os.sep
APP_GLB = os.path.join(HERE, '..', '..', 'public', 'rooms', 'moon_room.glb')
os.makedirs(OUT, exist_ok=True)
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
RES = int(args[0]) if args else 800
SAMPLES = int(args[1]) if len(args) > 1 else 32
random.seed(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = scene.collection
I = Matrix.Identity(4)
F = 0.15  # 床の上の高さ
S3 = 1.7  # アプリ（three.js）では 1.7 倍にして置く（3D の家と同じ大きさのキャラが座れるように）
ANCH = {}


def to3(p):
    """Blender（z が上）→ three.js（y が上）、アプリの倍率で"""
    return [round(S3 * p[0], 3), round(S3 * p[2], 3), round(-S3 * p[1], 3)]


def hexc(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return (*[(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c], 1)


MATS = {}


def mat(h, rough=0.75, emit=0.0, metal=0.0, trans=0.0):
    key = (h, rough, emit, metal, trans)
    if key in MATS:
        return MATS[key]
    m = bpy.data.materials.new(f'{h}_{len(MATS)}')
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = hexc(h)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = hexc(h)
        b.inputs['Emission Strength'].default_value = emit
    if trans:
        b.inputs['Transmission Weight'].default_value = trans
        b.inputs['IOR'].default_value = 1.1
    MATS[key] = m
    return m


def finish(name, bm, m, smooth=False):
    if smooth:
        for f in bm.faces:
            f.smooth = True
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(m)
    o = bpy.data.objects.new(name, me)
    col.objects.link(o)
    return o


def T(x, y, z):
    return Matrix.Translation((x, y, z))


def Rz(deg):
    return Matrix.Rotation(math.radians(deg), 4, 'Z')


def Rx(deg):
    return Matrix.Rotation(math.radians(deg), 4, 'X')


def box(name, loc, size, m, M=I, bevel=0.0, rot=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect='EDGES', profile=0.5)
    bmesh.ops.transform(bm, matrix=M @ T(*loc) @ Rz(rot), verts=bm.verts)
    return finish(name, bm, m)


def cyl(name, loc, r, d, m, M=I, seg=24, r2=None, smooth=False, axis=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=d)
    A = axis if axis is not None else I
    bmesh.ops.transform(bm, matrix=M @ T(*loc) @ A, verts=bm.verts)
    return finish(name, bm, m, smooth)


def sph(name, loc, r, m, M=I, scale=(1, 1, 1), smooth=True, seg=16, rot=I):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(6, seg // 2), radius=r)
    bmesh.ops.scale(bm, vec=scale, verts=bm.verts)
    bmesh.ops.transform(bm, matrix=M @ T(*loc) @ rot, verts=bm.verts)
    return finish(name, bm, m, smooth)


def tube(name, a, b, r, m, M=I, seg=8):
    a = M @ Vector(a)
    b = M @ Vector(b)
    d = b - a
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=d.length)
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    bmesh.ops.transform(bm, matrix=Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4(), verts=bm.verts)
    return finish(name, bm, m, True)


def torus(name, loc, R, r, m, M=I, rot=I, seg=24, mseg=8, zscale=1.0):
    bm = bmesh.new()
    verts = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        ring = []
        for j in range(mseg):
            b = 2 * math.pi * j / mseg
            p = Vector(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b) * zscale))
            ring.append(bm.verts.new(p))
        verts.append(ring)
    for i in range(seg):
        for j in range(mseg):
            bm.faces.new((verts[i][j], verts[(i + 1) % seg][j], verts[(i + 1) % seg][(j + 1) % mseg], verts[i][(j + 1) % mseg]))
    bmesh.ops.transform(bm, matrix=M @ T(*loc) @ rot, verts=bm.verts)
    return finish(name, bm, m, True)


def at(angle, r):
    """壁ぞいの家具の置き場所。ローカルの +y が壁（外）を向く"""
    a = math.radians(angle)
    return T(r * math.cos(a), r * math.sin(a), 0) @ Rz(angle - 90)


def point_light(name, loc, watt, h, radius=0.1):
    L = bpy.data.lights.new(name, 'POINT')
    L.energy = watt
    L.color = hexc(h)[:3]
    L.shadow_soft_size = radius
    o = bpy.data.objects.new(name, L)
    o.location = loc
    col.objects.link(o)
    return o


# ───── 色 ─────
MOON = mat('#d3cfc2', 0.95)
MOON_D = mat('#aaa597', 0.95)
ROCK = mat('#9c988c', 0.95)
FLOOR = mat('#2a2f5c', 0.8)
RUG = mat('#3c4a94', 0.95)
GOLD = mat('#e6c36c', 0.35, metal=0.6)
WALL = mat('#4b5195', 0.85)
WALL_D = mat('#353a74', 0.85)
GLASS = mat('#a9ccff', 0.05, trans=0.92)
WOOD = mat('#c99a6b', 0.6)
WOOD_D = mat('#8a6748', 0.7)
WHITE = mat('#f3efe6', 0.6)
LAMP = mat('#ffe9b0', 0.4, emit=2.2)
CRESCENT = mat('#ffd768', 0.4, emit=2.4)
SCREEN = mat('#9fd0ff', 0.3, emit=2.0)
STAR = mat('#fff6d8', 0.4, emit=10.0)
SOFA = mat('#f2d27a', 0.9)
SOFA_B = mat('#e2b955', 0.9)

# ───── 月のかけら（家の土台）─────
bm = bmesh.new()
bmesh.ops.create_icosphere(bm, subdivisions=3, radius=6.3)
for v in bm.verts:
    if v.co.z > 0:
        v.co.z = 0
        if abs(v.co.length - 6.3) < 0.01:
            pass
    else:
        k = random.uniform(0.9, 1.08)
        v.co.x *= k
        v.co.y *= k
        v.co.z = v.co.z * 0.62 + random.uniform(-0.18, 0.18)
finish('moon_rock', bm, MOON)
# 縁のでこぼこ（縁に沿って岩をならべる）
for i in range(34):
    if random.random() < 0.15:
        continue
    a = 2 * math.pi * i / 34 + random.uniform(-0.06, 0.06)
    r = random.uniform(5.8, 6.25)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=random.uniform(0.25, 0.45))
    bmesh.ops.scale(bm, vec=(1, 1, 0.55), verts=bm.verts)
    bmesh.ops.transform(bm, matrix=T(r * math.cos(a), r * math.sin(a), 0.02), verts=bm.verts)
    finish(f'rim_{i}', bm, MOON if i % 3 else MOON_D)
# クレーター
for (ang, r, s) in [(-95, 5.25, 0.6), (8, 5.3, 0.42), (205, 5.2, 0.62), (-140, 5.1, 0.35), (300, 5.4, 0.3)]:
    a = math.radians(ang)
    x, y = r * math.cos(a), r * math.sin(a)
    cyl(f'crater_{ang}', (x, y, 0.012), s, 0.03, MOON_D, seg=20)
    torus(f'crater_rim_{ang}', (x, y, 0.02), s, s * 0.22, MOON, seg=18, mseg=6, zscale=0.5)
# 小石
for i in range(26):
    a = random.uniform(0, 2 * math.pi)
    r = random.uniform(4.6, 5.8)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=random.uniform(0.06, 0.16))
    bmesh.ops.transform(bm, matrix=T(r * math.cos(a), r * math.sin(a), 0.03), verts=bm.verts)
    finish(f'pebble_{i}', bm, ROCK)

# ───── 床 ─────
cyl('floor', (0, 0, F / 2), 4.35, F, FLOOR, seg=48)
cyl('rug_edge', (0.3, -0.2, F + 0.006), 2.25, 0.012, GOLD, seg=40)
cyl('rug', (0.3, -0.2, F + 0.012), 2.15, 0.014, RUG, seg=40)
# 床の縁の金の帯
torus('floor_trim', (0, 0, F), 4.35, 0.05, GOLD, seg=48, mseg=6)

# ───── 壁（奥の半分の弧。手前は開けて中を見せる）─────
A0, A1, N = 25, 235, 24
H = 3.0
step = (A1 - A0) / N
WINDOWS = {5, 6, 11, 12}  # 窓の区画（2 つの窓）
chord = 2 * 4.35 * math.sin(math.radians(step / 2)) + 0.03
for i in range(N):
    ang = A0 + step * (i + 0.5)
    M = at(ang, 4.2)
    if i in WINDOWS:
        box(f'wall_lo_{i}', (0, 0, F + 0.55), (chord, 0.3, 1.1), WALL, M)
        box(f'wall_hi_{i}', (0, 0, F + 2.7), (chord, 0.3, 0.6), WALL, M)
        box(f'glass_{i}', (0, 0, F + 1.75), (chord, 0.04, 1.3), GLASS, M)
        box(f'sill_{i}', (0, -0.1, F + 1.12), (chord, 0.4, 0.06), GOLD, M)
        box(f'lintel_{i}', (0, -0.02, F + 2.38), (chord, 0.34, 0.05), GOLD, M)
    else:
        box(f'wall_{i}', (0, 0, F + H / 2), (chord, 0.3, H), WALL, M)
    box(f'wall_base_{i}', (0, -0.17, F + 0.08), (chord, 0.05, 0.16), WALL_D, M)
    box(f'wall_top_{i}', (0, 0, F + H + 0.04), (chord, 0.38, 0.08), GOLD, M)
# 窓の真ん中の桟
for ang in (A0 + step * 6, A0 + step * 12):
    M = at(ang, 4.2)
    box(f'mullion_{ang:.0f}', (0, -0.03, F + 1.75), (0.05, 0.08, 1.3), GOLD, M)
# 壁の端の柱
for ang in (A0, A1):
    M = at(ang, 4.2)
    box(f'pillar_{ang}', (0, 0, F + H / 2 + 0.05), (0.38, 0.42, H + 0.1), WALL_D, M, bevel=0.03)

# ───── アーチと、つるした三日月の明かり ─────
pa = Vector((4.2 * math.cos(math.radians(A0)), 4.2 * math.sin(math.radians(A0)), F + H))
pb = Vector((4.2 * math.cos(math.radians(A1)), 4.2 * math.sin(math.radians(A1)), F + H))
pts = []
for i in range(25):
    t = i / 24
    p = pa.lerp(pb, t)
    p.z += 1.7 * math.sin(math.pi * t)
    pts.append(p)
for i in range(24):
    tube(f'arch_{i}', pts[i], pts[i + 1], 0.07, GOLD)
apex = pts[12]
hang_z = F + 3.35
tube('cord', apex, (apex.x, apex.y, hang_z + 0.55), 0.012, GOLD)
# 三日月：太さの変わる球を弧にならべる
cx, cy, cz = apex.x, apex.y, hang_z
dirv = (pb - pa).normalized()
for i in range(19):
    t = i / 18
    a = math.radians(115 + 230 * t)
    rr = 0.035 + 0.2 * math.sin(math.pi * t)
    p = Vector((cx, cy, cz)) + dirv * (0.5 * math.cos(a)) + Vector((0, 0, 0.5 * math.sin(a)))
    sph(f'crescent_{i}', tuple(p), rr, CRESCENT, seg=12)
point_light('crescent_light', (cx, cy, cz - 0.2), 160, '#ffe2a0', 0.4)
ANCH['crescent'] = to3((cx, cy, cz - 0.2))

# ───── 星のガーランド（壁ぞい）─────
def star_mesh(name, loc, r, m, M=I, rot=I):
    bm = bmesh.new()
    top, bot = [], []
    for k in range(10):
        a = math.pi / 2 + k * math.pi / 5
        rr = r if k % 2 == 0 else r * 0.45
        top.append(bm.verts.new((rr * math.cos(a), 0.03, rr * math.sin(a))))
        bot.append(bm.verts.new((rr * math.cos(a), -0.03, rr * math.sin(a))))
    bm.faces.new(top)
    bm.faces.new(list(reversed(bot)))
    for k in range(10):
        bm.faces.new((top[k], top[(k + 1) % 10], bot[(k + 1) % 10], bot[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.transform(bm, matrix=M @ T(*loc) @ rot, verts=bm.verts)
    return finish(name, bm, m)


g_pts = []
for i in range(41):
    t = i / 40
    ang = A0 + 8 + (A1 - A0 - 16) * t
    seg_t = (t * 7) % 1
    z = F + 2.55 - 0.28 * math.sin(math.pi * seg_t)
    a = math.radians(ang)
    g_pts.append(Vector((3.95 * math.cos(a), 3.95 * math.sin(a), z)))
for i in range(40):
    tube(f'garland_{i}', g_pts[i], g_pts[i + 1], 0.01, WOOD_D, seg=5)
for i in range(2, 40, 3):
    p = g_pts[i]
    ang = math.degrees(math.atan2(p.y, p.x))
    star_mesh(f'gstar_{i}', (0, 0, -0.1), 0.09, STAR, T(*p) @ Rz(ang - 90))

# ───── 机（2 つ。勉強の部屋なので）─────
def desk(tag, ang, chair_h):
    M = at(ang, 3.55)
    box(f'{tag}_top', (0, 0, F + 0.78), (1.7, 0.8, 0.07), WOOD, M, bevel=0.02)
    for sx in (-0.78, 0.78):
        for sy in (-0.33, 0.33):
            box(f'{tag}_leg', (sx, sy, F + 0.37), (0.07, 0.07, 0.74), WOOD_D, M)
    box(f'{tag}_drawer', (0.55, 0.0, F + 0.62), (0.5, 0.7, 0.22), WOOD_D, M, bevel=0.015)
    # ノートパソコン
    box(f'{tag}_pc', (0.1, -0.05, F + 0.83), (0.52, 0.36, 0.03), mat('#c9ccd8', 0.4, metal=0.4), M)
    box(f'{tag}_pc_lid', (0.1, 0.13, F + 1.0), (0.52, 0.03, 0.34), mat('#c9ccd8', 0.4, metal=0.4), M)
    box(f'{tag}_pc_scr', (0.1, 0.112, F + 1.0), (0.46, 0.006, 0.28), SCREEN, M)
    # 月のランプ
    cyl(f'{tag}_lamp_base', (-0.6, 0.15, F + 0.83), 0.09, 0.03, GOLD, M)
    tube(f'{tag}_lamp_pole', (-0.6, 0.15, F + 0.83), (-0.6, 0.15, F + 1.05), 0.012, GOLD, M)
    sph(f'{tag}_lamp', (-0.6, 0.15, F + 1.2), 0.16, LAMP, M, seg=20)
    point_light(f'{tag}_lamp_light', tuple(M @ Vector((-0.6, -0.1, F + 1.25))), 30, '#ffd9a0', 0.15)
    # 本とマグ
    for k, (h, c) in enumerate([(0.05, '#e07a7a'), (0.04, '#7aa7e0'), (0.06, '#f0d58a')]):
        box(f'{tag}_book{k}', (-0.25, 0.15, F + 0.84 + 0.055 * k), (0.3, 0.22, h), mat(c, 0.8), M, rot=8 * k)
    cyl(f'{tag}_mug', (0.6, -0.2, F + 0.87), 0.05, 0.1, WHITE, M, seg=12)
    # 椅子
    cyl(f'{tag}_chair_post', (0.1, -0.78, F + 0.24), 0.04, 0.42, GOLD, M, seg=10)
    cyl(f'{tag}_chair_foot', (0.1, -0.78, F + 0.03), 0.25, 0.05, WALL_D, M, seg=16)
    box(f'{tag}_chair_seat', (0.1, -0.78, F + 0.5), (0.52, 0.5, 0.08), chair_h, M, bevel=0.03)
    box(f'{tag}_chair_back', (0.1, -1.02, F + 0.85), (0.52, 0.07, 0.55), chair_h, M, bevel=0.03)
    ANCH.setdefault('desks', []).append(to3(M @ Vector((0.1, -0.78, F + 0.54))))
    ANCH.setdefault('lamps', []).append(to3(M @ Vector((-0.6, -0.1, F + 1.25))))


desk('deskA', 95, mat('#7fa3e8', 0.9))
desk('deskB', 160, mat('#e8a07f', 0.9))

# ───── 望遠鏡（窓のそば）─────
M = at(A0 + step * 12, 3.0)
top = Vector((0, 0, F + 1.1))
for k in range(3):
    a = math.radians(90 + 120 * k)
    tube(f'tri_{k}', top, (0.45 * math.cos(a), 0.45 * math.sin(a), F), 0.025, WOOD_D, M)
d = Vector((0, math.cos(math.radians(32)), math.sin(math.radians(32))))
p0 = top + Vector((0, -0.55, 0.12)) - d * 0.0
tube('scope', p0, p0 + d * 1.25, 0.11, mat('#e9e6f2', 0.4), M, seg=16)
tube('scope_ring', p0 + d * 1.05, p0 + d * 1.2, 0.125, GOLD, M, seg=16)
tube('scope_eye', p0 - d * 0.18, p0, 0.04, WALL_D, M)

# ───── 本棚 ─────
M = at(198, 3.75)
box('shelf_l', (-0.62, 0, F + 1.0), (0.06, 0.4, 2.0), WOOD_D, M)
box('shelf_r', (0.62, 0, F + 1.0), (0.06, 0.4, 2.0), WOOD_D, M)
box('shelf_back', (0, 0.18, F + 1.0), (1.3, 0.04, 2.0), WOOD_D, M)
for k, z in enumerate([0.03, 0.68, 1.33, 1.97]):
    box(f'shelf_{k}', (0, 0, F + z), (1.3, 0.4, 0.05), WOOD, M)
BOOK = ['#e07a7a', '#7aa7e0', '#f0d58a', '#9be0b0', '#c4a0e8', '#f2f0e8', '#e8a07f']
for k, z in enumerate([0.06, 0.71, 1.36]):
    x = -0.56
    while x < 0.5:
        w = random.uniform(0.06, 0.12)
        h = random.uniform(0.38, 0.55)
        if random.random() < 0.12:
            x += 0.12
            continue
        box(f'book_{k}_{x:.2f}', (x + w / 2, 0.02, F + z + h / 2), (w - 0.008, 0.3, h), mat(random.choice(BOOK), 0.8), M)
        x += w
sph('shelf_globe', (0.3, 0.0, F + 2.15), 0.13, mat('#d8d4c6', 0.9), M, seg=16)

# ───── まるい扉（エアロック）─────
M = at(226, 4.02)
ax = Rx(90)
cyl('door', (0, 0, F + 1.05), 0.78, 0.08, mat('#c9cde2', 0.35, metal=0.5), M, seg=32, axis=ax)
torus('door_frame', (0, 0.0, F + 1.05), 0.8, 0.06, GOLD, M, rot=ax, seg=32, mseg=8)
cyl('door_port', (0, -0.05, F + 1.32), 0.2, 0.03, GLASS, M, seg=20, axis=ax)
torus('door_port_ring', (0, -0.05, F + 1.32), 0.21, 0.03, GOLD, M, rot=ax, seg=20, mseg=6)
torus('door_wheel', (0, -0.08, F + 0.85), 0.16, 0.022, WALL_D, M, rot=ax, seg=16, mseg=6)
ANCH['bath_door'] = to3(M @ Vector((0, -0.12, F + 1.05)))
ANCH['bath_normal'] = [round(v, 4) for v in to3(M.to_3x3() @ Vector((0, -1, 0)))]

# ───── 宇宙服のヘルメット（台の上）─────
M = at(50, 3.6)
cyl('helmet_stand', (0, 0, F + 0.35), 0.28, 0.7, WALL_D, M, seg=20)
cyl('helmet_top', (0, 0, F + 0.72), 0.32, 0.05, GOLD, M, seg=20)
sph('helmet', (0, 0, F + 1.05), 0.28, WHITE, M, seg=24)
sph('visor', (0, -0.08, F + 1.06), 0.22, mat('#e8b84a', 0.15, metal=0.9), M, seg=24, scale=(1, 1, 0.85))

# ───── 鉢植え ─────
M = at(238, 3.75)
cyl('pot', (0, 0, F + 0.22), 0.2, 0.44, mat('#e7e1d2', 0.8), M, seg=16, r2=0.24)
for k in range(7):
    a = k * 2 * math.pi / 7
    sph(f'leaf_{k}', (0.16 * math.cos(a), 0.16 * math.sin(a), F + 0.65 + 0.12 * (k % 3)), 0.16, mat('#6fae7f', 0.8), M, scale=(1, 1, 0.7), seg=10, smooth=False)

# ───── まんなか：三日月のソファとちゃぶ台・お月見 ─────
C = Vector((0.35, -0.25, 0))
def crescent_band(name, m, n, prof, a0=35, a1=225):
    """弧（a0〜a1 度）にそって断面（内側の半径・外側の半径・下・上）を変えながらつないだ帯"""
    bm = bmesh.new()
    rings = []
    for i in range(n + 1):
        t = i / n
        ang = math.radians(a0 + (a1 - a0) * t)
        ri, ro, z0, z1 = prof(t)
        c, sn = math.cos(ang), math.sin(ang)
        rings.append([bm.verts.new((C.x + r * c, C.y + r * sn, z)) for (r, z) in ((ri, z0), (ro, z0), (ro, z1), (ri, z1))])
    for i in range(n):
        for j in range(4):
            bm.faces.new((rings[i][j], rings[i][(j + 1) % 4], rings[i + 1][(j + 1) % 4], rings[i + 1][j]))
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish(name, bm, m, smooth=True)


def seat(t):
    w = 0.12 + 0.72 * math.sin(math.pi * t)
    return (1.75 - w / 2, 1.75 + w / 2, F, F + 0.44)


def back(t):
    w = 0.12 + 0.72 * math.sin(math.pi * t)
    hb = 0.04 + 0.5 * math.sin(math.pi * t)
    # 外側の面と両はしの切り口が座面と同じ所に重なるとチカチカするので、少し外へ出して弧も少し長くする
    ro = 1.75 + w / 2 + 0.02
    return (ro - 0.12 - 0.1 * math.sin(math.pi * t), ro, F + 0.34, F + 0.44 + hb)


crescent_band('sofa_seat', SOFA, 48, seat)
crescent_band('sofa_back', SOFA_B, 48, back, 34, 226)
for (ang, c) in [(95, '#9fb6f0'), (130, '#f2a7b8'), (165, '#a9e0c4')]:
    Ms = T(C.x, C.y, 0) @ at(ang, 1.95)
    sph(f'pillow_{ang}', (0, 0, F + 0.72), 0.22, mat(c, 0.95), Ms, scale=(1, 0.5, 0.85), seg=14)
# ちゃぶ台
cyl('table_top', (C.x, C.y, F + 0.4), 0.6, 0.06, mat('#b07a4f', 0.6), seg=28)
cyl('table_leg', (C.x, C.y, F + 0.19), 0.12, 0.38, WOOD_D, seg=12)
# 三方と月見団子
box('sanbo_base', (C.x - 0.1, C.y + 0.05, F + 0.49), (0.24, 0.24, 0.12), mat('#d9b27c', 0.6))
box('sanbo_tray', (C.x - 0.1, C.y + 0.05, F + 0.565), (0.38, 0.38, 0.03), mat('#d9b27c', 0.6), bevel=0.01)
DANGO = mat('#fbf8ee', 0.7)
r = 0.052
base_z = F + 0.58 + r
for layer, n in enumerate([3, 2, 1]):
    for ix in range(n):
        for iy in range(n):
            x = C.x - 0.1 + (ix - (n - 1) / 2) * 2 * r
            y = C.y + 0.05 + (iy - (n - 1) / 2) * 2 * r
            sph(f'dango_{layer}_{ix}{iy}', (x, y, base_z + layer * r * 1.45), r, DANGO, seg=12)
# すすき
cyl('vase', (C.x + 0.3, C.y + 0.22, F + 0.56), 0.065, 0.26, mat('#5a60a8', 0.4), seg=14)
for k in range(5):
    a = math.radians(-60 + 30 * k)
    base = Vector((C.x + 0.3, C.y + 0.22, F + 0.68))
    tip = base + Vector((0.22 * math.sin(a) * 0.8, 0.12 * math.cos(a), 0.55 + 0.08 * (k % 2)))
    tube(f'susuki_stem_{k}', base, tip, 0.008, mat('#9a9a5a', 0.8), seg=4)
    sph(f'susuki_ear_{k}', tuple(tip + Vector((0, 0, 0.06))), 0.035, mat('#efe0b0', 0.95), scale=(1, 1, 3.2), seg=8)
# 湯のみ
for k, (dx, dy) in enumerate([(0.22, -0.3), (-0.35, -0.2)]):
    cyl(f'cup_{k}', (C.x + dx, C.y + dy, F + 0.48), 0.05, 0.09, mat('#7f8fd0', 0.5), seg=12, r2=0.06)

def cpos(ang, r, z):
    a = math.radians(ang)
    return Vector((C.x + r * math.cos(a), C.y + r * math.sin(a), z))


ANCH['sofa1'] = [to3(cpos(130, 1.75, F + 0.44))]
ANCH['sofa2'] = [to3(cpos(112, 1.75, F + 0.44)), to3(cpos(150, 1.75, F + 0.44))]
# ちゃぶ台の左右の丸いスツール（月の石）
STOOL = mat('#e6e0cf', 0.9)
for k, ang in enumerate((200, 60)):
    p = cpos(ang, 0.95, 0)
    cyl(f'stool_{k}', (p.x, p.y, F + 0.19), 0.24, 0.38, STOOL, seg=14, r2=0.21)
    cyl(f'stool_top_{k}', (p.x, p.y, F + 0.39), 0.2, 0.03, mat('#f2a7b8' if k else '#9fb6f0', 0.95), seg=14)
    for j in range(3):
        a = random.uniform(0, 2 * math.pi)
        cyl(f'stool_crater_{k}{j}', (p.x + 0.22 * math.cos(a), p.y + 0.22 * math.sin(a), F + 0.2 + random.uniform(-0.08, 0.08)), 0.05, 0.02, MOON_D, seg=8,
            axis=Vector((0, 0, 1)).rotation_difference(Vector((math.cos(a), math.sin(a), 0))).to_matrix().to_4x4())
ANCH['dining1'] = [to3(cpos(200, 0.95, F + 0.41))]
ANCH['dining2'] = [to3(cpos(200, 0.95, F + 0.41)), to3(cpos(60, 0.95, F + 0.41))]
ANCH['table'] = to3(C + Vector((0, 0, F + 0.43)))

# ───── 三日月のゆりかご（ベッド。2 人なら頭を両はしにして寝る）─────
BED_C = Vector((2.55, -1.05, 0))
tdir = Vector((math.cos(math.radians(40)), math.sin(math.radians(40)), 0))
R_BED = 1.5
cz = F + 0.02 + 0.36 + R_BED


def bed_pt(th, rad):
    return BED_C + tdir * (rad * math.cos(th)) + Vector((0, 0, cz + rad * math.sin(th)))


for i in range(25):
    t = i / 24
    th = math.radians(205 + 130 * t)
    rr = 0.06 + 0.3 * math.sin(math.pi * t)
    sph(f'bed_crescent_{i}', tuple(bed_pt(th, R_BED)), rr, mat('#f6dd8a', 0.6, emit=0.35), seg=14)
BLANKET = [mat('#f3efe6', 0.95), mat('#bcd0f7', 0.95)]
PILLOW = mat('#ffffff', 0.95)
pillows = []
for k, (tp, tb) in enumerate(((0.25, (0.31, 0.48)), (0.75, (0.69, 0.52)))):
    th = math.radians(205 + 130 * tp)
    rr = 0.06 + 0.3 * math.sin(math.pi * tp)
    pp = bed_pt(th, R_BED - rr - 0.06)
    sph(f'pillow_bed_{k}', tuple(pp), 0.16, PILLOW, scale=(1.3, 1.0, 0.55), seg=14)
    pillows.append(to3(pp + Vector((0, 0, 0.02))))
    # 掛け布団：寝ている人がいるときだけアプリで見せる（blanket_k の名前で探す）
    for j in range(6):
        tt = tb[0] + (tb[1] - tb[0]) * j / 5
        th2 = math.radians(205 + 130 * tt)
        r2 = 0.06 + 0.3 * math.sin(math.pi * tt)
        o = sph(f'blanket_{k}_{j}', tuple(bed_pt(th2, R_BED - r2 - 0.1)), 0.2, BLANKET[k], scale=(1.1, 1.25, 0.6), seg=12)
ANCH['pillows'] = pillows
ANCH['bed_center'] = to3(BED_C + Vector((0, 0, F)))

# ───── 外：もちつきのうさぎ ─────
OUTM = at(-28, 5.15) @ Rz(180)  # ローカル +y が部屋の外側から内側を向く
cyl('usu', (0, -0.2, 0.22), 0.3, 0.44, mat('#8b5a3c', 0.7), OUTM, seg=18, r2=0.34)
sph('mochi', (0, -0.2, 0.46), 0.24, mat('#fffdf6', 0.6), OUTM, scale=(1, 1, 0.4), seg=16)
RAB = mat('#fbfaf6', 0.85)
PINK = mat('#f4b6c2', 0.85)
EYE = mat('#c0394b', 0.3)


def rabbit(tag, M, hop=0.0):
    sph(f'{tag}_body', (0, 0, 0.32 + hop), 0.3, RAB, M, scale=(1, 0.9, 1.1), seg=18)
    sph(f'{tag}_head', (0, 0.05, 0.78 + hop), 0.22, RAB, M, seg=18)
    for s in (-1, 1):
        rot = Matrix.Rotation(math.radians(-12 * s), 4, 'Y')
        sph(f'{tag}_ear{s}', (0.09 * s, 0.02, 1.1 + hop), 0.07, RAB, M, scale=(0.8, 0.55, 3.6), seg=10, rot=rot)
        sph(f'{tag}_ear_in{s}', (0.09 * s, 0.05, 1.1 + hop), 0.045, PINK, M, scale=(0.7, 0.4, 3.4), seg=10, rot=rot)
        sph(f'{tag}_eye{s}', (0.08 * s, 0.24, 0.82 + hop), 0.03, EYE, M, seg=8)
        sph(f'{tag}_cheek{s}', (0.12 * s, 0.2, 0.74 + hop), 0.035, PINK, M, scale=(1, 0.5, 0.7), seg=8)
        sph(f'{tag}_foot{s}', (0.14 * s, 0.1, 0.05), 0.09, RAB, M, scale=(0.8, 1.6, 0.6), seg=10)
    sph(f'{tag}_tail', (0, -0.28, 0.25 + hop), 0.09, RAB, M, seg=10)


rabbit('rabbitA', OUTM @ T(-0.55, 0.35, 0) @ Rz(-135))
# きね（ふりあげている）
km = OUTM @ T(-0.55, 0.35, 0) @ Rz(-135)
hand = Vector((0.0, 0.22, 0.6))
kt = Vector((0.05, 0.55, 1.35))
tube('kine_handle', hand, kt, 0.03, mat('#b58a5c', 0.7), km)
cyl('kine_head', tuple(kt), 0.11, 0.42, mat('#8b5a3c', 0.7), km, seg=14, axis=Matrix.Rotation(math.radians(90), 4, 'Y'))
sph('rabbitA_arm', tuple(hand), 0.07, RAB, km, seg=10)
# もう 1 匹は、もちを返す役（前に出した手）
rb = OUTM @ T(0.6, 0.4, 0) @ Rz(135)
rabbit('rabbitB', rb)
for s in (-1, 1):
    sph(f'rabbitB_arm{s}', (0.12 * s, 0.27, 0.46), 0.065, RAB, rb, scale=(0.9, 1.3, 0.8), seg=10)


def dir3(v):
    """向き（倍率なし）を three.js の座標に"""
    return [round(v[0], 4), round(v[2], 4), round(-v[1], 4)]


# アプリでもちつきを動かすための軸：きね（と腕）は肩のまわりに、うさぎは足もとのまわりに前へ倒す
ANCH['mochi'] = {
    'kine_pivot': to3(km @ Vector((0, -0.05, 0.65))),
    'rabbitA_base': to3(km @ Vector((0, 0, 0))),
    'rabbitA_axis': dir3(km.to_3x3() @ Vector((1, 0, 0))),
    'rabbitB_base': to3(rb @ Vector((0, 0, 0))),
    'rabbitB_axis': dir3(rb.to_3x3() @ Vector((1, 0, 0))),
    'mochi_base': to3(OUTM @ Vector((0, -0.2, 0.44))),
}

# ───── 空：地球と星 ─────
cam_az, cam_el, cam_d = -50, 31, 42
target = Vector((0.2, 0.4, 1.0))
fwd = -Vector((math.cos(math.radians(cam_el)) * math.cos(math.radians(cam_az)), math.cos(math.radians(cam_el)) * math.sin(math.radians(cam_az)), math.sin(math.radians(cam_el))))
right = fwd.cross(Vector((0, 0, 1))).normalized()
up = right.cross(fwd).normalized()
earth_c = target + fwd * 30 - right * 9.5 + up * 6.5
sph('earth', tuple(earth_c), 2.6, mat('#3f7fe0', 0.5, emit=0.6), seg=32)
for k in range(9):
    d = Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1))).normalized()
    p = earth_c + d * 2.45
    rot = Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4()
    sph(f'land_{k}', tuple(p), random.uniform(0.6, 1.0), mat('#6dbf73', 0.6, emit=0.5), scale=(1, 1, 0.25), seg=14, rot=rot)
sph('earth_cloud', tuple(earth_c + up * 0.9 + right * 0.6), 0.5, mat('#ffffff', 0.6, emit=0.8), scale=(1.8, 1, 0.3), seg=12)
bm = bmesh.new()
for k in range(500):
    d = Vector((random.gauss(0, 1), random.gauss(0, 1), random.gauss(0, 1))).normalized()
    if d.z < -0.35:
        d.z = -d.z
    p = target + d * random.uniform(70, 90)
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=random.uniform(0.1, 0.32), matrix=Matrix.Translation(p))
# 絵に写る向き（カメラの奥）にも星をまく
for k in range(260):
    p = target + fwd * random.uniform(45, 70) + right * random.uniform(-15, 15) + up * random.uniform(-11, 11)
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=random.uniform(0.04, 0.13), matrix=Matrix.Translation(p))
finish('stars', bm, STAR)

# ───── 光・空気・カメラ ─────
world = bpy.data.worlds.new('night')
world.use_nodes = True
bg = world.node_tree.nodes['Background']
bg.inputs['Color'].default_value = hexc('#0b1233')
bg.inputs['Strength'].default_value = 1.0
scene.world = world

sun = bpy.data.lights.new('earthshine', 'SUN')
sun.energy = 2.2
sun.color = hexc('#dfe7ff')[:3]
sun.angle = math.radians(4)
so = bpy.data.objects.new('earthshine', sun)
so.rotation_euler = (math.radians(50), 0, math.radians(-110))
col.objects.link(so)

fill = bpy.data.lights.new('fill', 'AREA')
fill.energy = 1300
fill.size = 12
fill.color = hexc('#b8c4ff')[:3]
fo = bpy.data.objects.new('fill', fill)
fo.location = target - fwd * 14 + up * 4
fo.rotation_euler = (-fwd).to_track_quat('Z', 'Y').to_euler()
col.objects.link(fo)

cam = bpy.data.cameras.new('cam')
cam.lens = 85
co = bpy.data.objects.new('cam', cam)
co.location = target - fwd * cam_d
co.rotation_euler = fwd.to_track_quat('-Z', 'Y').to_euler()
col.objects.link(co)
scene.camera = co

scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.view_settings.view_transform = 'Standard'
scene.render.resolution_x = RES
scene.render.resolution_y = int(RES * 0.75)
scene.render.filepath = OUT + f'moon_room_{RES}.png'

if 'render' in args:
    bpy.ops.render.render(write_still=True)
if 'render2' in args:
    # 部屋の中に寄った絵
    t2 = Vector((0.4, 0.9, 1.2))
    az, el = -78, 22
    f2 = -Vector((math.cos(math.radians(el)) * math.cos(math.radians(az)), math.cos(math.radians(el)) * math.sin(math.radians(az)), math.sin(math.radians(el))))
    co.location = t2 - f2 * 22
    co.rotation_euler = f2.to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = OUT + f'moon_room_close_{RES}.png'
    bpy.ops.render.render(write_still=True)
if 'export' in args:
    fo.hide_render = True
    bpy.ops.wm.save_as_mainfile(filepath=OUT + 'moon_room.blend')
    bpy.ops.export_scene.gltf(filepath=OUT + 'moon_room.glb', export_format='GLB', export_apply=True, export_lights=True, export_cameras=False)
    # アプリ用：星（アプリで点として描く）と明かり（アプリで置き直す）を抜いた .glb と、座る場所
    for o in list(bpy.data.objects):
        if o.name == 'stars' or o.type in ('LIGHT', 'CAMERA'):
            bpy.data.objects.remove(o)
    bpy.ops.export_scene.gltf(filepath=APP_GLB, export_format='GLB', export_apply=True, export_lights=False, export_cameras=False)
    import json
    json.dump(ANCH, open(OUT + 'moon_anchors.json', 'w'), indent=1)
print('objects', len(bpy.data.objects))
