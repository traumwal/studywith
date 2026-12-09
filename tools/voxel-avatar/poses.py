"""Render the voxel avatar's sprites for the shared-house app.

Run:  python poses.py OUT_DIR [name ...]
Writes OUT_DIR/<name>.png (cropped, transparent) and OUT_DIR/anchors.json.

The camera matches the app's projection P(x, y, z) = [x - y, (x + y) / 2 - z]:
orthographic, 30 deg elevation, 45 deg yaw; the image is then squashed vertically by
cos30 / cos45 (= 0.8165) because the app draws z one unit tall, not 1.22.
"""
import os, sys, math, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ['VOXEL_LIBRARY'] = '1'
import voxel as V
import bpy
from mathutils import Vector, Euler
from bpy_extras.object_utils import world_to_camera_view

OUT = sys.argv[1]
NAMES = sys.argv[2:]
os.makedirs(OUT, exist_ok=True)

HOUSE_PER_BLOCK = 1.0      # one voxel block = this many house units
PXU = 12                   # sprite pixels per house unit (horizontal)
AVATAR_SCALE = 0.62        # RoomCanvas draws avatars at this scale
# Sprites are drawn from a lower camera than the house (like the existing hand-drawn characters),
# so the big block head doesn't hide the face and body. No vertical squash at this angle.
ELEV = 15
SQUASH = 1.0

scene = V.scene
cam, co = V.cam, V.co
sun = V.so
U = V.U
house_m = U / HOUSE_PER_BLOCK                  # metres per house unit
px_per_m = PXU / (house_m * math.cos(math.radians(45)))
RES = 640
cam.type = 'ORTHO'
cam.ortho_scale = RES / px_per_m
scene.render.resolution_x = scene.render.resolution_y = RES
scene.cycles.samples = 48
r = math.radians

J = dict(root=V.root, hips=V.hips, neck=V.neck, shL=V.sh_L, shR=V.sh_R, legL=V.leg_L, legR=V.leg_R)
REST = {k: (o.location.copy(), o.rotation_euler.copy()) for k, o in J.items()}

# ---------------------------------------------------------------- props
def prop(name, items, material, parent, bevel=0.06):
    o = V.boxes(name, items, material, bevel=bevel, jitter=False)
    V.set_parent(o, parent)
    o.hide_render = True
    return o

V.PAL.update(paper='#fbfaf4', pen='#4a6fb0', laptop='#c8ccd6', screen='#2f3548', cup='#f6f1e8', tea='#b0764a',
             pad='#55526a', pad_btn='#e8a0b4')
# hands are at x = +-4 (shoulder at 3.5), bottom z = 4.2 in rest pose (block units, model space)
pen = prop('pen', [((-4.75, -0.25, 3.1), (-4.25, 0.25, 5.1))], 'pen', V.sh_R, bevel=0.1)
notebook = prop('notebook', [((-3.0, -8.0, 5.4), (3.0, -4.4, 5.8))], 'paper', V.root, bevel=0.05)
laptop = prop('laptop', [((-3.0, -7.6, 5.4), (3.0, -4.6, 5.8)), ((-3.0, -7.8, 5.6), (3.0, -7.4, 9.4))], 'laptop', V.root)
cup = prop('cup', [((2.6, -5.4, 7.2), (4.4, -3.6, 9.2)), ((4.4, -4.8, 7.8), (4.9, -4.2, 8.6))], 'cup', V.hips, bevel=0.12)
cup_tea = prop('cup_tea', [((2.75, -5.25, 9.18), (4.25, -3.75, 9.25))], 'tea', V.hips, bevel=0)
pad = prop('pad', [((-2.2, -5.0, 7.4), (2.2, -3.4, 8.2)), ((-2.6, -4.8, 7.2), (-1.4, -3.6, 8.0)), ((1.4, -4.8, 7.2), (2.6, -3.6, 8.0))],
           'pad', V.hips)
pad_btn = prop('pad_btn', [((0.7, -4.6, 8.2), (1.3, -4.0, 8.4)), ((-1.3, -4.6, 8.2), (-0.7, -4.0, 8.4))], 'pad_btn', V.hips, bevel=0)

# closed eyes for sleeping: a single lash line, a pixel lower than the open eye's
closed = V.boxes('face_closed', [((V.hx0 + 1, V.hy0 - 0.03, V.hz1 - 7), (V.hx0 + 4, V.hy0 + 0.1, V.hz1 - 6)),
                                 ((V.hx0 + 6, V.hy0 - 0.03, V.hz1 - 7), (V.hx0 + 9, V.hy0 + 0.1, V.hz1 - 6))],
                 'lash', bevel=0, jitter=False)
V.set_parent(closed, V.neck)
OPEN_EYES = [o for o in bpy.data.objects if o.name in ('face_lash', 'face_iris', 'face_white', 'face_iris_low')]

PROPS = [pen, notebook, laptop, cup, cup_tea, pad, pad_btn]

# ---------------------------------------------------------------- posing helpers
def reset():
    for k, o in J.items():
        o.location, o.rotation_euler = REST[k][0].copy(), REST[k][1].copy()
    for p in PROPS:
        p.hide_render = True
    closed.hide_render = True
    for o in OPEN_EYES:
        o.hide_render = False

def rot(j, x=0, y=0, z=0):
    J[j].rotation_euler = Euler((r(x), r(y), r(z)))

def sit(lean=0):
    """Legs straight forward (no knees on a voxel doll), torso leaning back by `lean` degrees."""
    rot('hips', lean)
    rot('legL', -90 - lean, 0, 4)
    rot('legR', -90 - lean, 0, -4)

def mesh_objs():
    return [o for o in bpy.data.objects if o.type == 'MESH' and not o.hide_render]

def lowest_z(names):
    bpy.context.view_layer.update()
    zs = []
    for o in mesh_objs():
        if any(o.name.startswith(n) for n in names):
            zs += [(o.matrix_world @ Vector(c)).z for c in o.bound_box]
    return min(zs)

POSES = {}
def pose(fn):
    POSES[fn.__name__] = fn
    return fn

# Each pose returns (camera yaw in degrees, anchor point in world metres, kind).
# yaw 45: facing screen left-down (+y in the app: sofa, dining)
# yaw 135: back view facing screen right-up (-y in the app: the study desks)
# yaw -45: facing screen right-down (+x in the app)

def seat_anchor():
    return Vector((0, 0, lowest_z(['torso', 'hem', 'leg_'])))

@pose
def study():
    sit()
    rot('shR', -62, 0, -12)
    rot('shL', -55, 0, 14)
    rot('neck', 14)
    pen.hide_render = False
    notebook.hide_render = False
    return 135, seat_anchor(), 'seat'

@pose
def work():
    sit()
    rot('shR', -58, 0, -10)
    rot('shL', -58, 0, 10)
    rot('neck', 6)
    laptop.hide_render = False
    return 135, seat_anchor(), 'seat'

@pose
def tea():
    sit()
    rot('shL', -62, 0, 4)      # cup held at the chest, on the side facing the viewer
    rot('shR', -58, 0, -38)    # other hand reaching over to steady it
    rot('neck', 4, 0, 6)
    cup.hide_render = cup_tea.hide_render = False
    return 45, seat_anchor(), 'seat'

@pose
def lounge():
    sit(lean=12)
    rot('shL', -12, 0, 0)
    rot('shR', -12, 0, 0)
    J['shL'].rotation_euler.y = r(-25)
    J['shR'].rotation_euler.y = r(25)
    rot('neck', -6, 8, 6)
    return 45, seat_anchor(), 'seat'

@pose
def game():
    sit(lean=4)
    rot('shL', -62, 0, 24)
    rot('shR', -62, 0, -24)
    rot('neck', 4)
    pad.hide_render = pad_btn.hide_render = False
    return 45, seat_anchor(), 'seat'

@pose
def sleep():
    # lying on the back, head toward screen up-right (app -y), body toward the viewer
    J['root'].rotation_euler = Euler((r(-90), 0, 0))
    J['root'].location = Vector((0, 0, 0))
    rot('shL', 0, 10, 0)
    rot('shR', 0, -10, 0)
    closed.hide_render = False
    for o in OPEN_EYES:
        o.hide_render = True
    bpy.context.view_layer.update()
    head = bpy.data.objects['head']
    c = sum((head.matrix_world @ Vector(b) for b in head.bound_box), Vector()) / 8
    return 45, c, 'head'

WALK_SWING = [24, 0, -24, 0]
def walk_frame(i):
    a = WALK_SWING[i]
    rot('legL', a)
    rot('legR', -a)
    rot('shL', -a * 0.8)
    rot('shR', a * 0.8)
    J['root'].location.z = (0.25 if i % 2 else 0.0) * U
    return Vector((0, 0, 0))

for d, yaw in (('f', -45), ('b', 135)):
    for i in range(4):
        def f(i=i, yaw=yaw):
            return yaw, walk_frame(i), 'foot'
        f.__name__ = f'walk_{d}{i}'
        POSES[f.__name__] = f
    def s(yaw=yaw):
        return yaw, Vector((0, 0, 0)), 'foot'
    s.__name__ = f'stand_{d}'
    POSES[s.__name__] = s

@pose
def icon():
    return 25, None, 'icon'

# ---------------------------------------------------------------- render
def place_camera(yaw, target, elev=30):
    V.aim(target, 5, yaw, elev)
    # keep the light fixed relative to the screen (upper left), whatever the camera yaw
    sun.rotation_euler = Euler((r(42), 0, r(yaw - 80)))

anchors = {}
names = NAMES or list(POSES)
for name in names:
    reset()
    yaw, anchor, kind = POSES[name]()
    bpy.context.view_layer.update()
    if kind == 'icon':
        cam.type = 'ORTHO'
        scene.render.resolution_x = scene.render.resolution_y = 320
        cam.ortho_scale = 0.62
        place_camera(yaw, Vector((0, 0, (V.HZ + V.HH / 2) * U)), elev=12)
    else:
        scene.render.resolution_x = scene.render.resolution_y = RES
        cam.ortho_scale = RES / px_per_m
        place_camera(yaw, Vector((0, 0, 0.5)) if kind != 'head' else anchor, elev=40 if kind == 'head' else ELEV)
    path = os.path.join(OUT, f'{name}.raw.png')
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    if anchor is not None:
        p = world_to_camera_view(scene, co, anchor)
        anchors[name] = dict(kind=kind, ax=p.x * scene.render.resolution_x,
                             ay=(1 - p.y) * scene.render.resolution_y)
    else:
        anchors[name] = dict(kind=kind)

with open(os.path.join(OUT, 'anchors.raw.json'), 'w') as fh:
    json.dump(dict(anchors=anchors, squash=SQUASH, pxu=PXU, u=1 / (PXU * AVATAR_SCALE)), fh, indent=1)
print('DONE')
