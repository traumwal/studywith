"""Blocky (voxel-style) chibi avatar with a pixel-art face, built with bpy.

Run:  python voxel.py [out_dir] [view ...]
Views: front three_quarter back face
"""
import bpy, bmesh, math, sys, os, random
from mathutils import Vector, Euler

LIBRARY = bool(os.environ.get('VOXEL_LIBRARY'))  # imported by poses.py: build only
OUT = sys.argv[1] if len(sys.argv) > 1 and not LIBRARY else os.path.dirname(os.path.abspath(__file__))
VIEWS = [] if LIBRARY else (sys.argv[2:] or ["front"])
U = 0.05  # one block / one face pixel, in metres
random.seed(7)

def hexc(h):
    h = h.lstrip('#')
    c = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c) + (1,)

PAL = dict(
    skin='#efdcd0',
    brow='#e2c6b8',
    hair='#b7aedb',      # lavender
    hair_dark='#8f86c4',
    lash='#3b3840',
    iris='#4a4652',
    iris_low='#8e8496',
    white='#f4f3f6',
    shirt='#eeeef0',
    shirt_dark='#d6d6dc',
    pants='#c9c9d2',
    shoe='#6f6a80',
    leaf='#8cc47a',
)

# ---------------------------------------------------------------- scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 64
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.resolution_x = 600
scene.render.resolution_y = 900
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Base Contrast'

world = bpy.data.worlds.new('W')
world.use_nodes = True
bg = world.node_tree.nodes['Background']
bg.inputs['Color'].default_value = (0.85, 0.86, 0.9, 1)
bg.inputs['Strength'].default_value = 0.9
scene.world = world

MATS = {}
def mat(name, var=0.0):
    """Matte material; `var` adds a little per-block brightness jitter (needs the 'var' attribute)."""
    key = (name, var)
    if key in MATS:
        return MATS[key]
    m = bpy.data.materials.new(f'{name}')
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes['Principled BSDF']
    p.inputs['Roughness'].default_value = 0.85
    if var:
        at = nt.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'var'
        mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
        mix.inputs['A'].default_value = hexc(PAL[name])
        lighter = [min(1, c * 1.0 + var) for c in hexc(PAL[name])[:3]] + [1]
        mix.inputs['B'].default_value = lighter
        nt.links.new(at.outputs['Fac'], mix.inputs['Factor'])
        nt.links.new(mix.outputs['Result'], p.inputs['Base Color'])
    else:
        p.inputs['Base Color'].default_value = hexc(PAL[name])
    MATS[key] = m
    return m

def boxes(name, items, material, bevel=0.06, var=0.0, jitter=True):
    """One mesh from many axis-aligned boxes. items: ((x0,y0,z0),(x1,y1,z1)) in block units.
    Each box is bevelled on its own, so overlapping boxes stay clean."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    lay = bm.loops.layers.float_color.new('var') if var else None
    for (a, b) in items:
        r = random.random()
        one = bmesh.new()
        bmesh.ops.create_cube(one, size=1.0)
        # grow each box by a different hair's breadth so overlapping boxes never share a plane
        e = random.uniform(0.004, 0.03) if jitter else 0.0
        a, b = Vector(a) - Vector((e, e, e)), Vector(b) + Vector((e, e, e))
        for v in one.verts:
            v.co = Vector(((a.x if v.co.x < 0 else b.x) * U,
                           (a.y if v.co.y < 0 else b.y) * U,
                           (a.z if v.co.z < 0 else b.z) * U))
        if bevel:
            w = min(bevel * U, min(abs(b.x - a.x), abs(b.y - a.y), abs(b.z - a.z)) * U * 0.3)
            bmesh.ops.bevel(one, geom=list(one.edges), offset=w, segments=2, affect='EDGES', profile=0.5)
        vmap = {v: bm.verts.new(v.co) for v in one.verts}
        for f in one.faces:
            nf = bm.faces.new([vmap[v] for v in f.verts])
            nf.smooth = True
            if lay:
                for l in nf.loops:
                    l[lay] = (r, r, r, 1)
        one.free()
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(mat(material, var))
    return o

def pivot(name, loc, parent=None):
    e = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(e)
    e.location = Vector(loc) * U
    if parent:
        set_parent(e, parent)
    return e

def set_parent(child, parent):
    bpy.context.view_layer.update()
    mw = child.matrix_world.copy()
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()
    child.matrix_world = mw

# ---------------------------------------------------------------- layout (block units, facing -Y)
HW, HD, HH = 10, 9, 9         # head width / depth / height
HZ = 11                        # head bottom
hx0, hx1 = -HW / 2, HW / 2
hy0, hy1 = -HD / 2, HD / 2
hz0, hz1 = HZ, HZ + HH

root = pivot('root', (0, 0, 0))
hips = pivot('hips', (0, 0, 4), root)
neck = pivot('neck', (0, 0, 10.5), hips)
sh_L = pivot('shoulder_L', (4, 0, 9.5), hips)
sh_R = pivot('shoulder_R', (-4, 0, 9.5), hips)
leg_L = pivot('leg_L', (1.5, 0, 4), hips)
leg_R = pivot('leg_R', (-1.5, 0, 4), hips)

head_objs = []
head_objs.append(boxes('head', [((hx0, hy0, hz0), (hx1, hy1, hz1))], 'skin', bevel=0.12))
head_objs.append(boxes('neck', [((-1.2, -1.2, 10), (1.2, 1.2, 11.2))], 'skin', bevel=0.05))

# pixel-art face, 10 x 9, row 0 = top. Painted as thin plates just proud of the face.
FACE = [
    "..........",
    "..........",
    ".bbb..bbb.",
    "..........",
    "..........",
    ".KKK..KKK.",
    "..kw..wk..",
    "..pk..kp..",
    "..........",
]
CODE = {'b': 'brow', 'K': 'lash', 'k': 'iris', 'w': 'white', 'p': 'iris_low'}
plates = {}
for r, row in enumerate(FACE):
    c = 0
    while c < len(row):   # merge runs of the same colour into one plate
        ch = row[c]
        n = 1
        while c + n < len(row) and row[c + n] == ch:
            n += 1
        if ch in CODE:
            x0, z1 = hx0 + c, hz1 - r
            plates.setdefault(CODE[ch], []).append(((x0, hy0 - 0.03, z1 - 1), (x0 + n, hy0 + 0.1, z1)))
        c += n
for k, items in plates.items():
    head_objs.append(boxes(f'face_{k}', items, k, bevel=0, jitter=False))

# ---------------------------------------------------------------- hair (blocks, 1 unit thick shell)
T = 1.0
hair = []
# top slab, with a stepped rim so the silhouette isn't a perfect box
hair.append(((hx0 - T, hy0 - T, hz1), (hx1 + T, hy1 + T, hz1 + T)))
for (x, y, w, d, h) in ((-4, -2, 4, 4, 0.5), (0, -4, 4, 3, 0.5), (-1, 1, 5, 3, 0.5), (-5.5, 2, 3, 3, 0.4)):
    hair.append(((x, y, hz1 + T), (x + w, y + d, hz1 + T + h)))
# back: covers the back of the head, then a stepped fringe at the nape
hair.append(((hx0 - T, hy1, hz0 + 0.5), (hx1 + T, hy1 + T, hz1)))
NAPE = [1.5, 2.5, 2, 3, 2, 1.5, 2.5, 2, 3, 2, 2.5, 1.5]
for i, x in enumerate(range(int(hx0 - T), int(hx1 + T))):
    hair.append(((x, hy1 - 0.5, hz0 + 0.5 - NAPE[i]), (x + 1, hy1 + T + (0.3 if i % 3 == 0 else 0), hz0 + 0.5)))
# sides: down past the chin, longest at the front edge, stepped going back
for side in (-1, 1):
    sx0, sx1 = (hx0 - T, hx0) if side < 0 else (hx1, hx1 + T)
    out = -0.3 if side < 0 else 0.3
    hair.append(((sx0, hy0 + 3, hz0 + 1), (sx1, hy1 + T, hz1)))
    hair.append(((sx0, hy0 + 1, hz0 - 0.5), (sx1, hy0 + 3, hz1)))
    hair.append(((min(sx0, sx0 + out), hy0 - T, hz0 - 2.5), (max(sx1, sx1 + out), hy0 + 1, hz1)))   # front side lock
# bangs in chunky 1-2 px clumps; (start col, width, length, extra thickness)
BANGS = [(0, 1, 6, 0.3), (1, 2, 3.5, 0.0), (3, 1, 2.5, 0.2), (4, 2, 3, 0.1), (6, 1, 2, 0.0), (7, 2, 3.5, 0.2), (9, 1, 6, 0.3)]
for c, w, n, extra in BANGS:
    x0 = hx0 + c
    hair.append(((x0, hy0 - T - extra, hz1 - n), (x0 + w, hy0, hz1)))
head_objs.append(boxes('hair', hair, 'hair', bevel=0.08, var=0.06))
# soft darker underside strip where bangs meet the forehead
# little leaf hair pin (forest house motif)
head_objs.append(boxes('leaf', [((3.2, hy0 - T - 0.5, hz1 - 2.2), (4.6, hy0 - T, hz1 - 1.2)),
                                 ((4.2, hy0 - T - 0.5, hz1 - 1.6), (5.4, hy0 - T, hz1 - 0.6))], 'leaf', bevel=0.1))
for o in head_objs:
    set_parent(o, neck)

# ---------------------------------------------------------------- body
body = [((-3.5, -2, 4), (3.5, 2, 10))]
torso = boxes('torso', body, 'shirt', bevel=0.1)
hood = boxes('hood', [((-3.6, 1.2, 9.2), (3.6, 2.8, 10.6))], 'shirt_dark', bevel=0.15)
collar = boxes('collar', [((-2.4, -2.3, 9.2), (-0.3, -1.9, 10.1)), ((0.3, -2.3, 9.2), (2.4, -1.9, 10.1))], 'shirt_dark', bevel=0.1)
hem = boxes('hem', [((-3.65, -2.15, 4), (3.65, 2.15, 4.8))], 'shirt_dark', bevel=0.1)
for o in (torso, hood, collar, hem):
    set_parent(o, hips)

for side, sh in ((1, sh_L), (-1, sh_R)):
    x0, x1 = (3.5, 5.5) if side > 0 else (-5.5, -3.5)
    sleeve = boxes(f'sleeve_{side}', [((x0, -1, 5.7), (x1, 1, 10))], 'shirt', bevel=0.1)
    hand = boxes(f'hand_{side}', [((x0 + 0.1, -0.9, 4.7), (x1 - 0.1, 0.9, 5.7))], 'skin', bevel=0.1)
    for o in (sleeve, hand):
        set_parent(o, sh)

for side, lg in ((1, leg_L), (-1, leg_R)):
    x0, x1 = (0.1, 2.9) if side > 0 else (-2.9, -0.1)
    leg = boxes(f'leg_{side}', [((x0, -1.4, 1), (x1, 1.4, 4))], 'pants', bevel=0.1)
    shoe = boxes(f'shoe_{side}', [((x0 - 0.1, -1.8, 0), (x1 + 0.1, 1.5, 1))], 'shoe', bevel=0.12)
    for o in (leg, shoe):
        set_parent(o, lg)

# ---------------------------------------------------------------- light & camera
sun = bpy.data.lights.new('sun', 'SUN')
sun.energy = 3.0
sun.angle = math.radians(12)
so = bpy.data.objects.new('sun', sun); bpy.context.collection.objects.link(so)
so.rotation_euler = Euler((math.radians(40), 0, math.radians(-35)))

cam = bpy.data.cameras.new('cam')
co = bpy.data.objects.new('cam', cam); bpy.context.collection.objects.link(co)
scene.camera = co

def aim(target, dist, yaw_deg, pitch_deg):
    yaw, pitch = math.radians(yaw_deg), math.radians(pitch_deg)
    d = Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)))
    co.location = Vector(target) + d * dist
    co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()

def view(name):
    scene.render.resolution_x, scene.render.resolution_y = 600, 900
    cam.type = 'ORTHO'
    cam.ortho_scale = 1.2
    tgt = (0, 0, 0.5)
    if name == 'front':
        aim(tgt, 5, 0, 6)
    elif name == 'three_quarter':
        aim(tgt, 5, 32, 14)
    elif name == 'back':
        aim(tgt, 5, 180, 8)
    elif name == 'face':
        scene.render.resolution_x = scene.render.resolution_y = 640
        cam.type = 'PERSP'
        cam.lens = 60
        aim((0, 0, (HZ + HH / 2 - 0.5) * U), 1.25, 0, 3)

for v in VIEWS:
    view(v)
    scene.render.filepath = os.path.join(OUT, f'{v}.png')
    bpy.ops.render.render(write_still=True)

if not LIBRARY:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'voxel.blend'))
    print('DONE')
