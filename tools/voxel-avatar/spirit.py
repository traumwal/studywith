"""森の精霊：もとの絵（葉っぱの帽子・若草色のふわふわの髪・どんぐりの留め具の茶色いケープ・生成りのワンピース・はだし）を
セーターの子と同じ骨組みのボクセルで作り直す。

Run:  python spirit.py OUT_DIR [name ...]
Writes OUT_DIR/<name>.raw.png and OUT_DIR/anchors.raw.json (then run finish.py). Poses are in voxrig.py.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from voxrig import COL, J, Vox, face_grid, joint, run

COL.update(skin=0xffe2d0, toe=0xf2c2b0, blush=0xf6b7ae, mouth=0xd98a7e,
           hairL=0xd3e0ae, hair=0xb2c68c, hairD=0x8fa76c,
           leafL=0x9cc47a, leaf=0x74a152, leafD=0x587f3f, vein=0xc2dca0, stem=0x6b8a3e,
           cape=0x8c5d3c, capeD=0x6f472c, stitch=0xead8b4, acorn=0xb98049, acornCap=0x6b4426,
           dress=0xeee3c6, dressD=0xd6c8a4, eyeD=0x2b2420, white=0xffffff,
           cup=0xf3ead9, tea=0x9a6438, pad=0x4d4f57, padbtn=0x9cc47a)

HIP_Y = 0.94
charG = joint('char')
hipsG = joint('hips', charG, (0, HIP_Y, 0))
torsoG = joint('torso', hipsG)
Vox().add('dress', 0, -0.05, 0, 0.90, 0.26, 0.60).build(hipsG, 'hips')
# skirt hem below the hips (not in 'hips_' so it doesn't count as the seat)
Vox().add('dress', 0, -0.17, 0, 0.98, 0.10, 0.68).add('dressD', 0, -0.22, 0, 1.00, 0.04, 0.70).build(hipsG, 'skirt')

tv = Vox()
tv.add('dress', 0, 0.06, 0, 0.92, 0.16, 0.60)
tv.add('dress', 0, 0.20, 0, 0.86, 0.14, 0.56)
# cape over the shoulders, open at the front, longer at the back
tv.add('cape', 0, 0.50, 0, 0.96, 0.22, 0.64)
tv.add('cape', 0, 0.60, 0, 0.84, 0.08, 0.56)
tv.add('cape', 0, 0.30, 0, 1.04, 0.20, 0.70)
tv.add('cape', 0, 0.12, 0, 1.10, 0.18, 0.74)
tv.add('capeD', 0, 0.015, 0, 1.12, 0.05, 0.76)
for x in (-0.46, -0.30, 0.30, 0.46):
    tv.add('stitch', x, 0.06, 0.376, 0.07, 0.022, 0.01)
for z in (-0.22, 0.0, 0.22):
    for s in (-1, 1):
        tv.add('stitch', s * 0.556, 0.06, z, 0.01, 0.022, 0.07)
tv.add('leaf', -0.34, 0.20, 0.376, 0.12, 0.07, 0.01)
tv.add('leafD', -0.30, 0.18, 0.377, 0.04, 0.02, 0.01)
tv.add('leaf', 0.38, 0.30, 0.356, 0.10, 0.06, 0.01)
# hood folded behind the neck
tv.add('cape', 0, 0.68, -0.25, 0.70, 0.20, 0.22)
tv.add('capeD', 0, 0.62, -0.35, 0.54, 0.14, 0.08)
# acorn clasp and a little leaf
tv.add('acornCap', 0.11, 0.61, 0.35, 0.13, 0.06, 0.09)
tv.add('acorn', 0.11, 0.545, 0.35, 0.10, 0.08, 0.08)
tv.add('leaf', 0.22, 0.55, 0.345, 0.11, 0.08, 0.02)
tv.add('skin', 0, 0.66, 0, 0.113, 0.16, 0.113)
tv.build(torsoG, 'torso')

def make_arm(side):
    sh = joint(f'sh{side}', torsoG, (0.42 * side, 0.52, 0))
    Vox().add('cape', 0, -0.04, 0, 0.30, 0.30, 0.34).add('dress', 0, -0.23, 0, 0.24, 0.20, 0.26).build(sh, f'upper{side}')
    el = joint(f'el{side}', sh, (0, -0.36, 0))
    Vox().add('skin', 0, -0.14, 0, 0.20, 0.30, 0.22).add('skin', 0, -0.32, 0.01, 0.22, 0.12, 0.24).build(el, f'lower{side}')
    return sh, el

def make_leg(side):
    hip = joint(f'hip{side}', hipsG, (0.19 * side, -0.03, 0))
    Vox().add('dress', 0, -0.10, 0, 0.36, 0.22, 0.38).add('skin', 0, -0.31, 0, 0.24, 0.22, 0.26).build(hip, f'thigh{side}')
    knee = joint(f'knee{side}', hip, (0, -0.42, 0))
    Vox().add('skin', 0, -0.20, 0, 0.24, 0.40, 0.26).build(knee, f'shin{side}')
    foot = joint(f'foot{side}', knee, (0, -0.415, 0))
    (Vox().add('skin', 0, -0.01, 0.06, 0.26, 0.12, 0.40)
          .add('toe', 0, -0.035, 0.262, 0.24, 0.05, 0.02)).build(foot, f'foot{side}')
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
cheeks.add('mouth', colX(0.5), rowY(0.7), FZ, 0.05, 0.03, 0.03)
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

# fluffy hair, mostly under the hat
hv = Vox()
hv.add('hair', 0, 0.66, -0.04, 1.08, 0.12, 1.00)
bangX = [-0.48, -0.32, -0.16, 0, 0.16, 0.32, 0.48]
bangBot = [0.50, 0.58, 0.50, 0.62, 0.53, 0.59, 0.47]
for i, (bx, bot) in enumerate(zip(bangX, bangBot)):
    hv.add('hair', bx, (0.70 + bot) / 2, 0.44, 0.165, 0.70 - bot, 0.16)
    hv.add('hairL' if i % 2 else 'hair', bx, bot + 0.04, 0.50, 0.12, 0.08, 0.10)
for s in (-1, 1):
    x = s * 0.50
    hv.add('hair', x, 0.38, 0.33, 0.16, 0.60, 0.20)
    hv.add('hairD', x, 0.05, 0.36, 0.14, 0.08, 0.16)
    hv.add('hair', x, 0.40, 0.06, 0.16, 0.56, 0.36)
    hv.add('hair', x, 0.42, -0.25, 0.16, 0.52, 0.30)
    hv.add('hairD', x, 0.12, -0.25, 0.16, 0.08, 0.30)
    # tufts poking out
    hv.add('hairL', s * 0.59, 0.12, 0.30, 0.08, 0.10, 0.12)
    hv.add('hair', s * 0.59, 0.30, -0.18, 0.08, 0.12, 0.16)
hemY = [0.02, 0.10, -0.02, 0.08, 0.00, 0.12, 0.04]
for bx, hem in zip(bangX, hemY):
    hv.add('hair', bx, (0.66 + hem + 0.12) / 2, -0.47, 0.165, 0.66 - hem - 0.12, 0.18)
    hv.add('hairD', bx, hem + 0.06, -0.47, 0.165, 0.12, 0.18)
hv.add('hairL', 0.22, 0.02, -0.55, 0.10, 0.10, 0.10)
hv.build(headG, 'hair')

# the big leaf hat: a wide brim that droops at the edges, a stepped dome, veins, a pointed tip and a curly stem
lv = Vox()
lv.add('leaf', 0, 0.75, 0, 1.56, 0.06, 1.46)
lv.add('leafD', 0, 0.70, 0.70, 1.40, 0.06, 0.10)
lv.add('leafD', 0, 0.66, -0.74, 0.70, 0.06, 0.08)
lv.add('leafD', 0, 0.70, -0.70, 1.40, 0.06, 0.10)
for s in (-1, 1):
    lv.add('leafD', s * 0.76, 0.70, 0, 0.10, 0.06, 1.30)
    lv.add('leafD', s * 0.70, 0.66, 0.62, 0.12, 0.06, 0.14)
    lv.add('leafD', s * 0.80, 0.64, 0.10, 0.08, 0.08, 0.70)
    lv.add('leafD', s * 0.70, 0.64, -0.66, 0.30, 0.08, 0.10)
lv.add('leaf', 0, 0.81, -0.02, 1.30, 0.08, 1.22)
lv.add('leaf', 0, 0.89, -0.04, 1.04, 0.08, 0.98)
lv.add('leafL', 0, 0.96, -0.06, 0.74, 0.07, 0.70)
lv.add('leafL', 0, 1.02, -0.08, 0.42, 0.06, 0.40)
# veins: the midrib down the front, and side veins on each step
lv.add('vein', 0, 0.785, 0.67, 0.045, 0.012, 0.12)
lv.add('vein', 0, 0.855, 0.555, 0.045, 0.012, 0.10)
lv.add('vein', 0, 0.935, 0.43, 0.045, 0.012, 0.10)
lv.add('vein', 0, 1.0, 0.29, 0.045, 0.012, 0.08)
for s in (-1, 1):
    lv.add('vein', s * 0.71, 0.785, 0.20, 0.10, 0.012, 0.04)
    lv.add('vein', s * 0.71, 0.785, -0.25, 0.10, 0.012, 0.04)
    lv.add('vein', s * 0.585, 0.855, 0.0, 0.08, 0.012, 0.04)
    lv.add('vein', s * 0.45, 0.935, -0.10, 0.07, 0.012, 0.04)
    lv.add('vein', s * 0.42, 0.785, 0.67, 0.04, 0.012, 0.10)
lv.add('leaf', -0.08, 0.73, 0.80, 0.26, 0.05, 0.16)
lv.add('leafD', -0.10, 0.71, 0.92, 0.12, 0.05, 0.08)
lv.add('stem', 0.06, 1.10, -0.10, 0.07, 0.10, 0.07)
lv.add('stem', 0.12, 1.17, -0.08, 0.07, 0.07, 0.07)
lv.add('stem', 0.20, 1.20, -0.04, 0.08, 0.05, 0.06)
lv.build(headG, 'hat')
hat = [o for o in headG.children if o.name.startswith('hat_')]

J.update(char=charG, torso=torsoG, head=headG, shR=shR, elR=elR, shL=shL, elL=elL,
         hipR=hipR, kneeR=kneeR, hipL=hipL, kneeL=kneeL, eyes_open=eyes_open, eyes_closed=eyes_closed, off_in_bed=hat)
run(sys.argv[1], sys.argv[2:], house_per_unit=9.0, icon_lift=0.55, icon_scale=2.1)
