"""ベレー帽の子：もとの絵（えんじのベレー帽・くせのある赤茶の髪・紺と白のボーダー・絵の具の飛んだエプロン・
黒いズボンとハイカットのスニーカー）を、セーターの子と同じ骨組みのボクセルで作り直す。

Run:  python beret.py OUT_DIR [name ...]
Writes OUT_DIR/<name>.raw.png and OUT_DIR/anchors.raw.json (then run finish.py). Poses are in voxrig.py.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from voxrig import COL, J, Vox, face_grid, joint, run, three_rot

COL.update(skin=0xffe4d4, blush=0xf6b7ae, mouth=0xc9776b,
           hairL=0xb5654a, hair=0x914c34, hairD=0x6f3725,
           beret=0x8c2b3b, beretD=0x6b1f2c, beretL=0xa53a4b,
           stripeW=0xf4f1ea, stripeN=0x2f3651,
           apron=0xefe4c8, apronD=0xd8c9a2, splR=0xe2574c, splG=0x6fb35a, splY=0xf0c34a, splB=0x4f86c6, splP=0x9b6bc4,
           pants=0x2b2b33, pantsL=0x3e3e49, shoe=0x2a2a30, shoeW=0xf2efe8,
           eyeD=0x2b2420, white=0xffffff,
           cup=0xf3ead9, tea=0x9a6438, pad=0x4d4f57, padbtn=0xe2574c)

def stripes(v, x, y0, y1, z, w, d, step=0.08, start=0):
    """Horizontal navy/white stripes from y0 up to y1."""
    y, i = y0, start
    while y < y1 - 1e-6:
        h = min(step, y1 - y)
        v.add('stripeN' if i % 2 else 'stripeW', x, y + h / 2, z, w, h, d)
        y += h; i += 1
    return v

HIP_Y = 0.94
charG = joint('char')
hipsG = joint('hips', charG, (0, HIP_Y, 0))
torsoG = joint('torso', hipsG)
Vox().add('pants', 0, -0.05, 0, 0.88, 0.26, 0.58).build(hipsG, 'hips')
(Vox().add('apron', 0, -0.07, 0.305, 0.66, 0.24, 0.03).add('splY', 0.18, -0.04, 0.322, 0.06, 0.06, 0.01)
      .add('splB', -0.16, -0.12, 0.322, 0.06, 0.05, 0.01)).build(hipsG, 'apronhip')

tv = Vox()
stripes(tv, 0, -0.02, 0.30, 0, 0.92, 0.60)
stripes(tv, 0, 0.30, 0.62, 0, 0.84, 0.56, start=0)
# apron: bib, waist band, straps over the shoulders and crossing at the back, bow at the back
tv.add('apron', 0, 0.27, 0.315, 0.62, 0.58, 0.04)
tv.add('apronD', 0, 0.56, 0.32, 0.62, 0.03, 0.04)
tv.add('apron', 0, 0.06, 0, 0.96, 0.06, 0.64)
for s in (-1, 1):
    tv.add('apron', s * 0.24, 0.625, 0.0, 0.09, 0.03, 0.60)
    for k in range(5):  # back strap, stepping diagonally to the opposite side
        tv.add('apron', s * (0.24 - k * 0.11), 0.56 - k * 0.11, -0.295, 0.10, 0.11, 0.03)
tv.add('apronD', 0, 0.06, -0.34, 0.14, 0.10, 0.04)
for s in (-1, 1):
    tv.add('apron', s * 0.12, 0.08, -0.345, 0.12, 0.10, 0.03)
    tv.add('apron', s * 0.07, -0.04, -0.34, 0.05, 0.14, 0.02)
for col, x, y in (('splR', -0.18, 0.40), ('splG', 0.14, 0.46), ('splY', 0.20, 0.22), ('splB', -0.08, 0.16),
                  ('splP', 0.02, 0.34), ('splR', 0.22, 0.10), ('splG', -0.22, 0.24)):
    tv.add(col, x, y, 0.338, 0.07, 0.06, 0.01)
    tv.add(col, x + 0.05, y - 0.04, 0.338, 0.03, 0.03, 0.01)
tv.add('skin', 0, 0.66, 0, 0.113, 0.16, 0.113)
tv.add('stripeW', 0, 0.635, 0, 0.30, 0.04, 0.30)
tv.build(torsoG, 'torso')

def make_arm(side):
    sh = joint(f'sh{side}', torsoG, (0.42 * side, 0.52, 0))
    stripes(Vox(), 0, -0.36, 0.11, 0, 0.26, 0.28).build(sh, f'upper{side}')
    el = joint(f'el{side}', sh, (0, -0.36, 0))
    stripes(Vox(), 0, -0.28, 0.0, 0, 0.25, 0.27, start=1).add('skin', 0, -0.33, 0.01, 0.20, 0.11, 0.22).build(el, f'lower{side}')
    return sh, el

def make_leg(side):
    hip = joint(f'hip{side}', hipsG, (0.19 * side, -0.03, 0))
    Vox().add('pants', 0, -0.21, 0, 0.32, 0.42, 0.34).build(hip, f'thigh{side}')
    # the apron's skirt hangs in front of each thigh, so it lies on the lap when sitting
    ap = Vox().add('apron', 0, -0.235, 0.185, 0.37, 0.17, 0.03).add('apronD', 0, -0.33, 0.185, 0.37, 0.03, 0.03)
    ap.add('splR' if side > 0 else 'splG', -side * 0.08, -0.25, 0.202, 0.05, 0.05, 0.01)
    ap.build(hip, f'apronskirt{side}')
    knee = joint(f'knee{side}', hip, (0, -0.42, 0))
    Vox().add('pants', 0, -0.15, 0, 0.28, 0.30, 0.30).add('pantsL', 0, -0.32, 0, 0.31, 0.08, 0.33).build(knee, f'shin{side}')
    foot = joint(f'foot{side}', knee, (0, -0.415, 0))
    (Vox().add('shoe', 0, 0.04, 0.02, 0.30, 0.18, 0.34)
          .add('shoe', 0, -0.01, 0.14, 0.30, 0.10, 0.30)
          .add('shoeW', 0, -0.025, 0.27, 0.30, 0.08, 0.06)
          .add('shoeW', 0, -0.055, 0.08, 0.32, 0.04, 0.50)
          .add('shoeW', 0, 0.045, 0.09, 0.10, 0.02, 0.05)
          .add('shoeW', 0, 0.075, 0.03, 0.10, 0.02, 0.05)).build(foot, f'foot{side}')
    return hip, knee

shR, elR = make_arm(-1)
shL, elL = make_arm(1)
hipR, kneeR = make_leg(-1)
hipL, kneeL = make_leg(1)

headG = joint('head', torsoG, (0, 0.70, 0))
Vox().add('skin', 0, 0.36, 0, 0.96, 0.80, 0.88).add('skin', 0, -0.08, 0.01, 0.86, 0.12, 0.78).build(headG, 'headbox')

FZ = 0.43
colX, rowY, VW, VH = face_grid()
cheeks = Vox(jitter=False)
for s in (-1, 1):
    cheeks.add('blush', colX(s * 3.5), rowY(1) + 0.01, FZ, VW * 1.6, VH * 0.5, 0.03)
cheeks.add('mouth', colX(0), rowY(0.55), FZ, VW, 0.025, 0.03)  # a little smile
for s in (-1, 1):
    cheeks.add('mouth', colX(s * 0.75), rowY(0.55) + 0.02, FZ, VW * 0.5, 0.025, 0.03)
cheeks.build(headG, 'cheeks')
eyes_open = joint('eyes_open', headG)
ev = Vox(jitter=False)
for s in (-1, 1):
    for c in (2, 3):
        for rr in (2, 3, 4):
            ev.add('eyeD', colX(s * c), rowY(rr), FZ, VW, VH, 0.03)
    ev.add('white', colX(s * 3) - s * VW * 0.15, rowY(4) + VH * 0.12, FZ + 0.006, VW * 0.5, VH * 0.5, 0.02)
ev.build(eyes_open, 'eyesopen')
eyes_closed = joint('eyes_closed', headG)
ec = Vox(jitter=False)
for s in (-1, 1):
    for c in (2, 3):
        ec.add('eyeD', colX(s * c), rowY(2.6), FZ, VW, 0.045, 0.03)
ec.build(eyes_closed, 'eyesclosed')

# wavy auburn hair: full on top, bangs, sides flipping outward at the ends
hv = Vox()
hv.add('hairD', 0, 0.62, -0.06, 1.04, 0.30, 0.92)
hv.add('hair', 0, 0.70, -0.04, 1.10, 0.10, 1.02)
bangX = [-0.48, -0.32, -0.16, 0, 0.16, 0.32, 0.48]
bangBot = [0.46, 0.57, 0.49, 0.60, 0.52, 0.58, 0.45]
for i, (bx, bot) in enumerate(zip(bangX, bangBot)):
    hv.add('hair', bx, (0.72 + bot) / 2, 0.44, 0.165, 0.72 - bot, 0.16)
    hv.add('hairL' if i % 2 else 'hair', bx, bot + 0.04, 0.50, 0.12, 0.08, 0.10)
for s in (-1, 1):
    x = s * 0.50
    hv.add('hair', x, 0.36, 0.33, 0.16, 0.64, 0.20)
    hv.add('hairD', x, 0.02, 0.36, 0.14, 0.08, 0.16)
    hv.add('hair', x, 0.38, 0.06, 0.16, 0.62, 0.36)
    hv.add('hair', x, 0.40, -0.25, 0.16, 0.58, 0.30)
    hv.add('hairD', x, 0.08, -0.25, 0.16, 0.08, 0.30)
    # flicks at the ends
    hv.add('hairL', s * 0.60, 0.04, 0.24, 0.10, 0.10, 0.14)
    hv.add('hair', s * 0.61, 0.10, -0.10, 0.10, 0.10, 0.16)
    hv.add('hairL', s * 0.59, 0.30, -0.30, 0.08, 0.10, 0.12)
hemY = [-0.02, 0.06, -0.06, 0.04, -0.04, 0.08, 0.00]
for bx, hem in zip(bangX, hemY):
    hv.add('hair', bx, (0.66 + hem + 0.12) / 2, -0.47, 0.165, 0.66 - hem - 0.12, 0.18)
    hv.add('hairD', bx, hem + 0.06, -0.47, 0.165, 0.12, 0.18)
for x, z in ((-0.30, -0.56), (0.24, -0.55)):
    hv.add('hairL', x, 0.02, z, 0.10, 0.10, 0.08)
# fill under the raised side of the tilted beret
hv.add('hair', -0.22, 0.79, -0.04, 0.62, 0.10, 1.00)
hv.add('hair', -0.32, 0.85, -0.04, 0.42, 0.08, 0.92)
hv.add('hair', 0.10, 0.775, -0.04, 0.40, 0.06, 0.96)
hv.build(headG, 'hair')

# the beret, worn tilted toward the right side of the face, with a little nub on top
beretG = joint('beretJ', headG, (0.04, 0.74, -0.04))
beretG.rotation_quaternion = three_rot(-0.10, 0, -0.20)
bv = Vox()
bv.add('beretD', 0, 0.0, 0.02, 1.06, 0.07, 0.98)
bv.add('beret', 0.05, 0.07, 0, 1.20, 0.08, 1.10)
bv.add('beret', 0.07, 0.13, -0.01, 1.26, 0.06, 1.16)
bv.add('beret', 0.06, 0.19, -0.02, 1.12, 0.06, 1.02)
bv.add('beretL', 0.04, 0.24, -0.03, 0.86, 0.05, 0.80)
bv.add('beretL', 0.02, 0.28, -0.04, 0.50, 0.04, 0.46)
bv.add('beret', 0.68, 0.08, 0, 0.10, 0.10, 0.90)
bv.add('beretD', 0.02, 0.32, -0.04, 0.06, 0.05, 0.06)
bv.build(beretG, 'hat')
hat = [o for o in beretG.children if o.name.startswith('hat_')]

J.update(char=charG, torso=torsoG, head=headG, shR=shR, elR=elR, shL=shL, elL=elL,
         hipR=hipR, kneeR=kneeR, hipL=hipL, kneeL=kneeL, eyes_open=eyes_open, eyes_closed=eyes_closed, off_in_bed=hat)
run(sys.argv[1], sys.argv[2:], house_per_unit=9.0, icon_lift=0.48, icon_scale=1.9)
