"""ボクセルのキャラ（セーターの子・森の精霊 …）に共通の部品：シーン、箱の組み立て、関節、姿勢、描画。

キャラごとのスクリプト（sweater.py, spirit.py …）は、これを import して
  1. COL（色）を足す
  2. joint() と Vox で体を組み、J に関節を入れる（下の「J に入れる関節」）
  3. run(OUT_DIR, names) を呼ぶ
OUT_DIR/<name>.raw.png と OUT_DIR/anchors.raw.json ができる（そのあと finish.py）。

座標は three.js の向き（Y が上、キャラは +Z を向く）で書く。Blender では (x, y, z) -> (x, -z, y)。
J に入れる関節：char（全体）, torso, head, shR, elR, shL, elL（肩・肘）, hipR, kneeR, hipL, kneeL, eyes_open, eyes_closed。
寝るときに外すもの（帽子など）のメッシュは J['off_in_bed'] に入れる。
寝る姿の頭の位置には 'headbox_' で始まるメッシュ、座面には 'hips_' と 'thigh' で始まるメッシュを使う。
"""
import bpy, bmesh, math, os, json, random
from mathutils import Vector, Euler, Matrix
from bpy_extras.object_utils import world_to_camera_view

random.seed(3)
PXU = 12                   # sprite pixels per house unit
AVATAR_SCALE = 0.62
ELEV = 15
r = math.radians

def hexc(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c) + (1,)

# props use these; a character can override them
COL = dict(paper=0xfbfaf4, laptop=0xc8ccd6, screen=0x2f3548, cup=0xf2c9d8, tea=0xb0764a, pad=0x55526a, padbtn=0xe8a0b4,
           white=0xffffff)
ROUGH = dict(skin=.65, white=.5, eyeD=.6, irisL=.6)
J = {}

# ---------------------------------------------------------------- scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 48
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Base Contrast'
world = bpy.data.worlds.new('W'); world.use_nodes = True
bg = world.node_tree.nodes['Background']
bg.inputs['Color'].default_value = (0.85, 0.86, 0.9, 1)
bg.inputs['Strength'].default_value = 0.9
scene.world = world

MATS = {}
def mat(key):
    if key not in MATS:
        m = bpy.data.materials.new(key)
        m.use_nodes = True
        p = m.node_tree.nodes['Principled BSDF']
        p.inputs['Base Color'].default_value = hexc(COL[key])
        p.inputs['Roughness'].default_value = ROUGH.get(key, 0.85)
        MATS[key] = m
    return MATS[key]

def B(v):
    """three.js vector -> Blender vector."""
    return Vector((v[0], -v[2], v[1]))

C = Matrix.Rotation(r(90), 4, 'X')  # three -> Blender basis change
def three_rot(rx=0.0, ry=0.0, rz=0.0):
    """three.js Euler (order XYZ: R = Rx Ry Rz) as a Blender quaternion."""
    m = Euler((rx, ry, rz), 'ZYX').to_matrix().to_4x4()
    return (C @ m @ C.inverted()).to_quaternion()

def joint(name, parent=None, pos=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(e)
    e.rotation_mode = 'QUATERNION'
    if parent:
        e.parent = parent
    e.location = B(pos)
    e.empty_display_size = 0.05
    return e

class Vox:
    """Boxes per colour, in the joint's local three.js coordinates (centre x,y,z and size w,h,d).
    Each box grows by a tiny random amount so overlapping faces never sit exactly on top of each other."""
    def __init__(self, jitter=True):
        self.map = {}
        self.jitter = jitter
    def add(self, color, x, y, z, w, h, d):
        self.map.setdefault(color, []).append((x, y, z, w, h, d))
        return self
    def build(self, parent, tag):
        for color, items in self.map.items():
            me = bpy.data.meshes.new(f'{tag}_{color}')
            bm = bmesh.new()
            for (x, y, z, w, h, d) in items:
                e = random.uniform(0.0005, 0.003) if self.jitter else 0.0
                c, s = B((x, y, z)), Vector((w + e, d + e, h + e))
                one = bmesh.new()
                bmesh.ops.create_cube(one, size=1.0)
                for v in one.verts:
                    v.co = c + Vector((v.co.x * s.x, v.co.y * s.y, v.co.z * s.z))
                if self.jitter:
                    bmesh.ops.bevel(one, geom=list(one.edges), offset=min(0.006, min(w, h, d) * 0.2), segments=1, affect='EDGES')
                vm = {v: bm.verts.new(v.co) for v in one.verts}
                for f in one.faces:
                    bm.faces.new([vm[v] for v in f.verts])
                one.free()
            bm.to_mesh(me); bm.free()
            o = bpy.data.objects.new(f'{tag}_{color}', me)
            bpy.context.collection.objects.link(o)
            o.data.materials.append(mat(color))
            o.parent = parent
        return self

def face_grid(w=0.96, h=0.80, cols=11, rows=9, y0=-0.04):
    """Pixel cells on the face plate: returns (x of column c from the centre, y of row r from the bottom, cell w, cell h)."""
    vw, vh = w / cols, h / rows
    return (lambda c: c * vw), (lambda rr: y0 + (rr + 0.5) * vh), vw, vh

# ---------------------------------------------------------------- props (world-space, placed per pose at the hands)
def prop(name, items):
    p = joint(name)
    v = Vox()
    for it in items:
        v.add(*it)
    v.build(p, name)
    return p

PROPS = {}
def build_props():
    PROPS['notebook'] = prop('notebook', [('paper', 0, 0, 0, 0.62, 0.04, 0.44)])
    PROPS['laptop'] = prop('laptop', [('laptop', 0, 0, 0, 0.62, 0.04, 0.42), ('laptop', 0, 0.2, -0.21, 0.62, 0.4, 0.04),
                                      ('screen', 0, 0.2, -0.19, 0.56, 0.34, 0.01)])
    PROPS['cup'] = prop('cup', [('cup', 0, 0, 0, 0.17, 0.2, 0.17), ('tea', 0, 0.1, 0, 0.14, 0.01, 0.14)])
    PROPS['pad'] = prop('pad', [('pad', 0, 0, 0, 0.4, 0.07, 0.17), ('pad', -0.17, -0.03, -0.04, 0.12, 0.08, 0.14),
                                ('pad', 0.17, -0.03, -0.04, 0.12, 0.08, 0.14),
                                ('padbtn', 0.09, 0.04, 0, 0.05, 0.02, 0.05), ('padbtn', -0.09, 0.04, 0, 0.05, 0.02, 0.05)])

# ---------------------------------------------------------------- poses (angles from the original viewer, radians, three.js space)
def base_pose():
    return dict(shRx=0.06, shRz=-0.10, elRx=-0.12, elRz=0, shLx=0.06, shLz=0.10, elLx=-0.12, elLz=0,
                hipRxR=0, kneeRxR=0, hipRxL=0, kneeRxL=0, hipRzR=-0.02, hipRzL=0.02,
                headRx=0.02, headRy=0, headRz=0, torsoRx=0, torsoRz=0, rootY=0, eyeClose=0)

def sit_pose(**kw):
    p = base_pose()
    p.update(hipRxR=-1.48, hipRxL=-1.48, kneeRxR=1.50, kneeRxL=1.50, rootY=-0.42, torsoRx=0.04, headRx=0.05,
             shRx=0.15, shRz=-0.06, elRx=-0.45, shLx=0.15, shLz=0.06, elLx=-0.45)
    p.update(kw)
    return p

def walk_pose(ph):
    p = base_pose()
    p.update(hipRxR=math.sin(ph) * 0.58, hipRxL=math.sin(ph + math.pi) * 0.58,
             kneeRxR=max(0, -math.cos(ph)) * 0.80, kneeRxL=max(0, -math.cos(ph + math.pi)) * 0.80,
             shRx=math.sin(ph + math.pi) * 0.42, shRz=-0.06, elRx=-0.35 - max(0, math.sin(ph + math.pi)) * 0.18,
             shLx=math.sin(ph) * 0.42, shLz=0.06, elLx=-0.35 - max(0, math.sin(ph)) * 0.18,
             torsoRx=0.07, headRx=0.03, rootY=-0.015 - abs(math.sin(ph)) * 0.032)
    return p

# standing still: one hand held up to the mouth
IDLE = dict(base_pose(), shRx=-0.55, shRz=0.38, elRx=-2.15, elRz=0.30, shLx=0.10, shLz=0.14, elLx=-0.25,
            headRx=0.10, headRz=0.055, torsoRx=0.02)

def apply(p):
    J['shR'].rotation_quaternion = three_rot(p['shRx'], 0, p['shRz'])
    J['elR'].rotation_quaternion = three_rot(p['elRx'], 0, p['elRz'])
    J['shL'].rotation_quaternion = three_rot(p['shLx'], 0, p['shLz'])
    J['elL'].rotation_quaternion = three_rot(p['elLx'], 0, p['elLz'])
    J['hipR'].rotation_quaternion = three_rot(p['hipRxR'], 0, p['hipRzR'])
    J['kneeR'].rotation_quaternion = three_rot(p['kneeRxR'])
    J['hipL'].rotation_quaternion = three_rot(p['hipRxL'], 0, p['hipRzL'])
    J['kneeL'].rotation_quaternion = three_rot(p['kneeRxL'])
    J['head'].rotation_quaternion = three_rot(p['headRx'], p['headRy'], p['headRz'])
    J['torso'].rotation_quaternion = three_rot(p['torsoRx'], 0, p['torsoRz'])
    J['char'].location = B((0, p['rootY'], 0))
    closed = p['eyeClose'] > 0.5
    for o in J['eyes_open'].children:
        o.hide_render = closed
    for o in J['eyes_closed'].children:
        o.hide_render = not closed
    bpy.context.view_layer.update()

def reset():
    J['char'].rotation_quaternion = (1, 0, 0, 0)
    for o in J.get('off_in_bed', []):
        o.hide_render = False
    for p in PROPS.values():
        for o in p.children:
            o.hide_render = True

def show(name, at, yaw=0.0):
    p = PROPS[name]
    p.location = at
    p.rotation_mode = 'XYZ'
    p.rotation_euler = (0, 0, yaw)
    for o in p.children:
        o.hide_render = False

CUFF = 0.37  # distance from the elbow to the hand
def cuff(el):
    """World position of a hand."""
    return el.matrix_world @ B((0, -CUFF, 0))

def hands():
    return (cuff(J['elR']) + cuff(J['elL'])) / 2

def meshes(prefixes):
    return [o for o in bpy.data.objects if o.type == 'MESH' and any(o.name.startswith(x) for x in prefixes)]

def lowest(prefixes):
    bpy.context.view_layer.update()
    return min((o.matrix_world @ Vector(c)).z for o in meshes(prefixes) for c in o.bound_box)

def seat_anchor():
    return Vector((0, 0, lowest(['hips_', 'thigh'])))

POSES = {}
def pose(fn):
    POSES[fn.__name__] = fn
    return fn

# yaw 45: facing screen left-down (sofa, dining) / 135: back view facing right-up (desk) / -45: facing right-down
@pose
def study():
    apply(sit_pose(torsoRx=0.17, headRx=0.22, shRx=-0.82, shRz=0.10, elRx=-0.30, shLx=-0.82, shLz=-0.10, elLx=-0.30))
    m = hands()
    show('notebook', Vector((m.x, m.y - 0.12, m.z - 0.04)))
    return 135, seat_anchor(), 'seat'

@pose
def work():
    apply(sit_pose(torsoRx=0.12, headRx=0.12, shRx=-0.9, shRz=0.12, elRx=-0.35, shLx=-0.9, shLz=-0.12, elLx=-0.35))
    m = hands()
    show('laptop', Vector((m.x, m.y - 0.14, m.z - 0.05)))
    return 135, seat_anchor(), 'seat'

@pose
def tea():
    apply(sit_pose(headRx=0.12, shRx=-0.45, shRz=0.32, elRx=-1.55, elRz=0.25, shLx=-0.45, shLz=-0.32, elLx=-1.55, elLz=-0.25))
    m = hands()
    show('cup', Vector((m.x, m.y - 0.06, m.z + 0.06)))
    return 45, seat_anchor(), 'seat'

@pose
def lounge():
    apply(sit_pose(torsoRx=-0.05, headRz=0.08, headRx=0.0, shRx=0.30, elRx=-0.60, shLx=0.30, elLx=-0.60, hipRzR=-0.10, hipRzL=0.10))
    return 45, seat_anchor(), 'seat'

@pose
def game():
    apply(sit_pose(torsoRx=0.08, headRx=0.15, shRx=-0.55, shRz=0.22, elRx=-0.95, elRz=0.2, shLx=-0.55, shLz=-0.22, elLx=-0.95, elLz=-0.2))
    m = hands()
    show('pad', Vector((m.x, m.y - 0.06, m.z + 0.02)))
    return 45, seat_anchor(), 'seat'

@pose
def sleep():
    apply(dict(base_pose(), eyeClose=1, shRz=-0.05, shLz=0.05, headRx=0.05))
    for o in J.get('off_in_bed', []):  # e.g. a hat taken off for bed
        o.hide_render = True
    J['char'].rotation_quaternion = Euler((r(-90), 0, 0)).to_quaternion()  # on the back, head toward +Y (screen up-right)
    bpy.context.view_layer.update()
    hb = [o for o in bpy.data.objects if o.name.startswith('headbox_')][0]
    c = sum((hb.matrix_world @ Vector(b) for b in hb.bound_box), Vector()) / 8
    return 45, c, 'head'

for d, yaw in (('f', -45), ('b', 135)):
    for i in range(4):
        def f(i=i, yaw=yaw):
            apply(walk_pose(i * math.pi / 2))
            return yaw, Vector((0, 0, 0)), 'foot'
        f.__name__ = f'walk_{d}{i}'
        POSES[f.__name__] = f
    def s(yaw=yaw):
        apply(IDLE)
        return yaw, Vector((0, 0, 0)), 'foot'
    s.__name__ = f'stand_{d}'
    POSES[s.__name__] = s

@pose
def icon():
    apply(base_pose())
    return 25, None, 'icon'

# ---------------------------------------------------------------- light, camera, render
def run(out, names, house_per_unit=9.0, icon_lift=0.42, icon_scale=1.45, target_z=1.15):
    """Render the named poses (all of them if names is empty). house_per_unit: house units per three.js unit;
    icon_lift / icon_scale: icon camera aim above the neck joint and its framing."""
    os.makedirs(out, exist_ok=True)
    build_props()
    sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.0; sun.angle = r(12)
    so = bpy.data.objects.new('sun', sun); bpy.context.collection.objects.link(so)
    cam = bpy.data.cameras.new('cam'); cam.type = 'ORTHO'
    co = bpy.data.objects.new('cam', cam); bpy.context.collection.objects.link(co)
    scene.camera = co

    house_m = 1 / house_per_unit
    px_per_m = PXU / (house_m * math.cos(r(45)))
    res = 640

    def place_camera(yaw, target, elev):
        yw, pt = r(yaw), r(elev)
        d = Vector((math.sin(yw) * math.cos(pt), -math.cos(yw) * math.cos(pt), math.sin(pt)))
        co.location = Vector(target) + d * 20
        co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        so.rotation_euler = Euler((r(42), 0, r(yaw - 80)))

    anchors = {}
    for name in names or list(POSES):
        reset()
        yaw, anchor, kind = POSES[name]()
        bpy.context.view_layer.update()
        if kind == 'icon':
            scene.render.resolution_x = scene.render.resolution_y = 320
            cam.ortho_scale = icon_scale
            place_camera(yaw, J['head'].matrix_world.translation + B((0, icon_lift, 0)), 12)
        else:
            scene.render.resolution_x = scene.render.resolution_y = res
            cam.ortho_scale = res / px_per_m
            place_camera(yaw, anchor if kind == 'head' else Vector((0, 0, target_z)), 40 if kind == 'head' else ELEV)
        scene.render.filepath = os.path.join(out, f'{name}.raw.png')
        bpy.ops.render.render(write_still=True)
        if anchor is not None:
            p = world_to_camera_view(scene, co, anchor)
            anchors[name] = dict(kind=kind, ax=p.x * scene.render.resolution_x, ay=(1 - p.y) * scene.render.resolution_y)
        else:
            anchors[name] = dict(kind=kind)

    json.dump(dict(anchors=anchors, squash=1.0, pxu=PXU, u=1 / (PXU * AVATAR_SCALE)), open(os.path.join(out, 'anchors.raw.json'), 'w'), indent=1)
    print('DONE')
