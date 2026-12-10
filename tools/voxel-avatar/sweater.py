"""セーターの子：アップロードされた 3D アバター（three.js のボクセルモデル）を Blender に移して、アプリ用の絵を描く。

Run:  python sweater.py OUT_DIR [name ...]
Writes OUT_DIR/<name>.raw.png and OUT_DIR/anchors.raw.json (then run finish.py like the other character).

The model data (boxes per joint, colours) is copied from the original viewer's code; the poses are in voxrig.py.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from voxrig import COL, J, Vox, joint, run

COL.update(skin=0xffe9dc, skinD=0xeaa68d, hairL=0xbcaed6, hair=0x9a8bb5, hairD=0x7d6aa3, sweater=0xb9bcc4, rib=0x9fa2ab,
           pants=0x4a4a5a, slipper=0xf3ead9, sole=0xdfd2b8, eyeD=0x2a2138, irisL=0x7a6a7d, white=0xffffff,
           paper=0xfbfaf4, laptop=0xc8ccd6, screen=0x2f3548, cup=0xf2c9d8, tea=0xb0764a, pad=0x55526a, padbtn=0xe8a0b4)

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


J.update(char=charG, torso=torsoG, head=headG, shR=shR, elR=elR, shL=shL, elL=elL,
         hipR=hipR, kneeR=kneeR, hipL=hipL, kneeL=kneeL, eyes_open=eyes_open, eyes_closed=eyes_closed)
run(sys.argv[1], sys.argv[2:], house_per_unit=9.0)
