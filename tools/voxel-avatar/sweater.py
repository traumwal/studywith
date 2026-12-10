"""セーターの子：アップロードされた 3D アバター（three.js のボクセルモデル）を Blender に移して、アプリ用の絵を描く。

Run:  python sweater.py OUT_DIR [name ...]
Writes OUT_DIR/<name>.raw.png and OUT_DIR/anchors.raw.json (then run finish.py like the other character).

The model data (boxes per joint, colours, pose angles) is copied from the original viewer's code.
three.js is Y-up with the character facing +Z; Blender is Z-up facing -Y: (x, y, z)_three -> (x, -z, y).
"""
import bpy, bmesh, math, os, sys, json, random
from mathutils import Vector, Euler, Matrix
from bpy_extras.object_utils import world_to_camera_view

OUT = sys.argv[1]
NAMES = sys.argv[2:]
os.makedirs(OUT, exist_ok=True)
random.seed(3)

HOUSE_PER_UNIT = 9.0       # one three.js unit = this many house units (standing height ~22)
PXU = 12                   # sprite pixels per house unit
AVATAR_SCALE = 0.62
ELEV = 15
r = math.radians

def hexc(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c) + (1,)

COL = dict(skin=0xffe9dc, skinD=0xeaa68d, hairL=0xbcaed6, hair=0x9a8bb5, hairD=0x7d6aa3, sweater=0xb9bcc4, rib=0x9fa2ab,
           pants=0x4a4a5a, slipper=0xf3ead9, sole=0xdfd2b8, eyeD=0x2a2138, irisL=0x7a6a7d, white=0xffffff,
           paper=0xfbfaf4, laptop=0xc8ccd6, screen=0x2f3548, cup=0xf2c9d8, tea=0xb0764a, pad=0x55526a, padbtn=0xe8a0b4)
ROUGH = dict(skin=.65, white=.5, eyeD=.6, irisL=.6)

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
    """Boxes per colour, in the joint's local three.js coordinates (centre x,y,z and size w,h,d)."""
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

# ---------------------------------------------------------------- character (copied from the viewer)
HIP_Y = 0.94
charG = joint('char')
hipsG = joint('hips', charG, (0, HIP_Y, 0))
torsoG = joint('torso', hipsG)
Vox().add('pants', 0, -0.05, 0, 0.88, 0.26, 0.58).build(hipsG, 'hips')
(Vox().add('rib', 0, -0.07, 0, 1.04, 0.10, 0.68)
      .add('sweater', 0, 0.06, 0, 1.00, 0.16, 0.64)
      .add('sweater', 0, 0.22, 0, 0.96, 0.16, 0.62)
      .add('sweater', 0, 0.38, 0, 0.88, 0.16, 0.56)
      .add('sweater', 0, 0.53, 0, 0.78, 0.14, 0.50)
      .add('rib', 0, 0.635, 0, 0.42, 0.09, 0.40)
      .add('skin', 0, 0.66, 0, 0.113, 0.16, 0.113)).build(torsoG, 'torso')

def make_arm(side):
    sh = joint(f'sh{side}', torsoG, (0.42 * side, 0.52, 0))
    Vox().add('sweater', 0, -0.03, 0, 0.28, 0.26, 0.30).add('sweater', 0, -0.20, 0, 0.26, 0.30, 0.28).build(sh, f'upper{side}')
    el = joint(f'el{side}', sh, (0, -0.36, 0))
    Vox().add('sweater', 0, -0.14, 0, 0.31, 0.30, 0.33).add('rib', 0, -0.32, 0, 0.34, 0.10, 0.36).build(el, f'lower{side}')
    return sh, el

def make_leg(side):
    hip = joint(f'hip{side}', hipsG, (0.19 * side, -0.03, 0))
    Vox().add('pants', 0, -0.21, 0, 0.32, 0.42, 0.34).build(hip, f'thigh{side}')
    knee = joint(f'knee{side}', hip, (0, -0.42, 0))
    Vox().add('pants', 0, -0.20, 0, 0.28, 0.40, 0.30).build(knee, f'shin{side}')
    foot = joint(f'foot{side}', knee, (0, -0.415, 0))
    (Vox().add('slipper', 0, -0.005, 0.07, 0.30, 0.14, 0.46).add('slipper', 0, 0.01, 0.24, 0.30, 0.17, 0.24)
          .add('sole', 0, -0.052, 0.08, 0.32, 0.045, 0.48)).build(foot, f'foot{side}')
    return hip, knee

shR, elR = make_arm(-1)
shL, elL = make_arm(1)
hipR, kneeR = make_leg(-1)
hipL, kneeL = make_leg(1)

headG = joint('head', torsoG, (0, 0.70, 0))
Vox().add('skin', 0, 0.36, 0, 0.96, 0.80, 0.88).add('skin', 0, -0.08, 0.01, 0.86, 0.12, 0.78).build(headG, 'headbox')

FZ = 0.426 + 0.004  # a hair further out than the original, so the slightly grown head box can't cover the eyes
VW, VH = 0.96 / 11, 0.80 / 9
colX = lambda c: c * VW
rowY = lambda rr: -0.04 + (rr + 0.5) * VH
eyes_open = joint('eyes_open', headG)
ev = Vox(jitter=False)
for s in (-1, 1):
    for c in (2, 3, 4):
        ev.add('eyeD', colX(s * c), rowY(4), FZ, VW, VH, 0.03)
    ev.add('white', colX(s * 2), rowY(3), FZ, VW, VH, 0.03)
    ev.add('eyeD', colX(s * 3), rowY(3), FZ, VW, VH, 0.03)
    ev.add('eyeD', colX(s * 2), rowY(2), FZ, VW, VH, 0.03)
    ev.add('irisL', colX(s * 3), rowY(2), FZ, VW, VH, 0.03)
ev.build(eyes_open, 'eyesopen')
eyes_closed = joint('eyes_closed', headG)
ec = Vox(jitter=False)
for s in (-1, 1):
    for c in (2, 3):
        ec.add('eyeD', colX(s * c), rowY(3), FZ, VW, 0.045, 0.03)
ec.build(eyes_closed, 'eyesclosed')

hv = Vox()
hv.add('hairD', 0, 0.62, -0.06, 1.04, 0.34, 0.92)
hv.add('hair', 0, 0.67, -0.04, 1.12, 0.10, 1.04)
hv.add('hair', 0, 0.765, -0.04, 1.04, 0.09, 0.96)
hv.add('hair', 0, 0.85, -0.04, 0.88, 0.08, 0.84)
hv.add('hairL', 0, 0.935, -0.06, 0.64, 0.09, 0.60)
hv.add('hairL', -0.02, 0.912, 0.30, 0.80, 0.045, 0.14)
hv.add('hairL', -0.37, 0.912, -0.05, 0.14, 0.045, 0.66)
hv.add('hair', 0.08, 1.025, -0.08, 0.10, 0.10, 0.10)
hv.add('hair', 0.155, 1.09, -0.05, 0.09, 0.07, 0.09)
bangX = [-0.48, -0.32, -0.16, 0, 0.16, 0.32, 0.48]
bangBot = [0.52, 0.60, 0.605, 0.48, 0.61, 0.60, 0.47]
for bx, bot in zip(bangX, bangBot):
    hv.add('hair', bx, (0.68 + bot) / 2, 0.44, 0.165, 0.68 - bot, 0.16)
    hv.add('hair', bx, bot + 0.045, 0.50, 0.13, 0.09, 0.12)
for s in (-1, 1):
    x = s * 0.50
    hv.add('hair', x, 0.31, 0.35, 0.16, 0.66, 0.18)
    hv.add('hairD', x, -0.06, 0.35, 0.16, 0.08, 0.18)
    hv.add('hair', x, -0.13, 0.40, 0.12, 0.08, 0.14)
    hv.add('hair', x, 0.36, 0.08, 0.16, 0.60, 0.36)
    hv.add('hairD', x, 0.02, 0.08, 0.16, 0.08, 0.36)
    hv.add('hair', x, 0.33, -0.25, 0.16, 0.62, 0.30)
    hv.add('hairD', x, -0.02, -0.25, 0.16, 0.08, 0.30)
hemY = [-0.22, -0.30, -0.18, -0.32, -0.20, -0.28, -0.22]
for bx, hem in zip(bangX, hemY):
    hv.add('hair', bx, (0.64 + hem + 0.16) / 2, -0.47, 0.165, 0.64 - hem - 0.16, 0.18)
    hv.add('hairD', bx, hem + 0.08, -0.47, 0.165, 0.16, 0.18)
hv.build(headG, 'hair')

# props (world-space, placed per pose at the sleeve ends)
def prop(name, items):
    p = joint(name)
    v = Vox()
    for it in items:
        v.add(*it)
    v.build(p, name)
    return p
notebook = prop('notebook', [('paper', 0, 0, 0, 0.62, 0.04, 0.44)])
laptop = prop('laptop', [('laptop', 0, 0, 0, 0.62, 0.04, 0.42), ('laptop', 0, 0.2, -0.21, 0.62, 0.4, 0.04), ('screen', 0, 0.2, -0.19, 0.56, 0.34, 0.01)])
cup = prop('cup', [('cup', 0, 0, 0, 0.17, 0.2, 0.17), ('tea', 0, 0.1, 0, 0.14, 0.01, 0.14)])
pad = prop('pad', [('pad', 0, 0, 0, 0.4, 0.07, 0.17), ('pad', -0.17, -0.03, -0.04, 0.12, 0.08, 0.14), ('pad', 0.17, -0.03, -0.04, 0.12, 0.08, 0.14),
                   ('padbtn', 0.09, 0.04, 0, 0.05, 0.02, 0.05), ('padbtn', -0.09, 0.04, 0, 0.05, 0.02, 0.05)])
PROPS = [notebook, laptop, cup, pad]

# ---------------------------------------------------------------- poses (angles from the viewer, radians, three.js space)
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

IDLE = dict(base_pose(), shRx=-0.55, shRz=0.38, elRx=-2.15, elRz=0.30, shLx=0.10, shLz=0.14, elLx=-0.25,
            headRx=0.10, headRz=0.055, torsoRx=0.02)

def apply(p):
    shR.rotation_quaternion = three_rot(p['shRx'], 0, p['shRz'])
    elR.rotation_quaternion = three_rot(p['elRx'], 0, p['elRz'])
    shL.rotation_quaternion = three_rot(p['shLx'], 0, p['shLz'])
    elL.rotation_quaternion = three_rot(p['elLx'], 0, p['elLz'])
    hipR.rotation_quaternion = three_rot(p['hipRxR'], 0, p['hipRzR'])
    kneeR.rotation_quaternion = three_rot(p['kneeRxR'])
    hipL.rotation_quaternion = three_rot(p['hipRxL'], 0, p['hipRzL'])
    kneeL.rotation_quaternion = three_rot(p['kneeRxL'])
    headG.rotation_quaternion = three_rot(p['headRx'], p['headRy'], p['headRz'])
    torsoG.rotation_quaternion = three_rot(p['torsoRx'], 0, p['torsoRz'])
    charG.location = B((0, p['rootY'], 0))
    closed = p['eyeClose'] > 0.5
    for o in eyes_open.children:
        o.hide_render = closed
    for o in eyes_closed.children:
        o.hide_render = not closed
    bpy.context.view_layer.update()

def reset():
    charG.rotation_quaternion = (1, 0, 0, 0)
    for p in PROPS:
        for o in p.children:
            o.hide_render = True

def show(p, at, yaw=0.0):
    p.location = at
    p.rotation_mode = 'XYZ'
    p.rotation_euler = (0, 0, yaw)
    for o in p.children:
        o.hide_render = False

def cuff(el):
    """World position of a sleeve end."""
    return el.matrix_world @ B((0, -0.37, 0))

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
    m = (cuff(elR) + cuff(elL)) / 2
    show(notebook, Vector((m.x, m.y - 0.12, m.z - 0.04)))
    return 135, seat_anchor(), 'seat'

@pose
def work():
    apply(sit_pose(torsoRx=0.12, headRx=0.12, shRx=-0.9, shRz=0.12, elRx=-0.35, shLx=-0.9, shLz=-0.12, elLx=-0.35))
    m = (cuff(elR) + cuff(elL)) / 2
    show(laptop, Vector((m.x, m.y - 0.14, m.z - 0.05)))
    return 135, seat_anchor(), 'seat'

@pose
def tea():
    apply(sit_pose(headRx=0.12, shRx=-0.45, shRz=0.32, elRx=-1.55, elRz=0.25, shLx=-0.45, shLz=-0.32, elLx=-1.55, elLz=-0.25))
    m = (cuff(elR) + cuff(elL)) / 2
    show(cup, Vector((m.x, m.y - 0.06, m.z + 0.06)))
    return 45, seat_anchor(), 'seat'

@pose
def lounge():
    apply(sit_pose(torsoRx=-0.05, headRz=0.08, headRx=0.0, shRx=0.30, elRx=-0.60, shLx=0.30, elLx=-0.60, hipRzR=-0.10, hipRzL=0.10))
    return 45, seat_anchor(), 'seat'

@pose
def game():
    apply(sit_pose(torsoRx=0.08, headRx=0.15, shRx=-0.55, shRz=0.22, elRx=-0.95, elRz=0.2, shLx=-0.55, shLz=-0.22, elLx=-0.95, elLz=-0.2))
    m = (cuff(elR) + cuff(elL)) / 2
    show(pad, Vector((m.x, m.y - 0.06, m.z + 0.02)))
    return 45, seat_anchor(), 'seat'

@pose
def sleep():
    apply(dict(base_pose(), eyeClose=1, shRz=-0.05, shLz=0.05, headRx=0.05))
    charG.rotation_quaternion = Euler((r(-90), 0, 0)).to_quaternion()  # on the back, head toward +Y (screen up-right)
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
        apply(IDLE)  # standing still: sleeve held up to the mouth, like the original's idle
        return yaw, Vector((0, 0, 0)), 'foot'
    s.__name__ = f'stand_{d}'
    POSES[s.__name__] = s

@pose
def icon():
    apply(base_pose())
    return 25, None, 'icon'

# ---------------------------------------------------------------- light, camera, render
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.0; sun.angle = r(12)
so = bpy.data.objects.new('sun', sun); bpy.context.collection.objects.link(so)
cam = bpy.data.cameras.new('cam'); cam.type = 'ORTHO'
co = bpy.data.objects.new('cam', cam); bpy.context.collection.objects.link(co)
scene.camera = co

house_m = 1 / HOUSE_PER_UNIT
px_per_m = PXU / (house_m * math.cos(r(45)))
RES = 640

def place_camera(yaw, target, elev):
    yw, pt = r(yaw), r(elev)
    d = Vector((math.sin(yw) * math.cos(pt), -math.cos(yw) * math.cos(pt), math.sin(pt)))
    co.location = Vector(target) + d * 20
    co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    so.rotation_euler = Euler((r(42), 0, r(yaw - 80)))

anchors = {}
for name in NAMES or list(POSES):
    reset()
    yaw, anchor, kind = POSES[name]()
    bpy.context.view_layer.update()
    if kind == 'icon':
        scene.render.resolution_x = scene.render.resolution_y = 320
        cam.ortho_scale = 1.45
        place_camera(yaw, B((0, HIP_Y + 0.70 + 0.42, 0)), 12)
    else:
        scene.render.resolution_x = scene.render.resolution_y = RES
        cam.ortho_scale = RES / px_per_m
        place_camera(yaw, anchor if kind == 'head' else Vector((0, 0, 1.15)), 40 if kind == 'head' else ELEV)
    scene.render.filepath = os.path.join(OUT, f'{name}.raw.png')
    bpy.ops.render.render(write_still=True)
    if anchor is not None:
        p = world_to_camera_view(scene, co, anchor)
        anchors[name] = dict(kind=kind, ax=p.x * scene.render.resolution_x, ay=(1 - p.y) * scene.render.resolution_y)
    else:
        anchors[name] = dict(kind=kind)

json.dump(dict(anchors=anchors, squash=1.0, pxu=PXU, u=1 / (PXU * AVATAR_SCALE)), open(os.path.join(OUT, 'anchors.raw.json'), 'w'), indent=1)
print('DONE')
