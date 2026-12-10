"""Squash, crop and save the raw renders as webp; write anchors.json.

python3 finish.py SPRITE_DIR OUT_DIR
Walk/stand frames of one direction share one crop box so their anchors line up.
"""
import json, os, sys
from PIL import Image

SRC, DST = sys.argv[1], sys.argv[2]
os.makedirs(DST, exist_ok=True)
meta = json.load(open(os.path.join(SRC, 'anchors.raw.json')))
SQ = meta['squash']
PAD = 4

def load(name):
    im = Image.open(os.path.join(SRC, f'{name}.raw.png')).convert('RGBA')
    if meta['anchors'][name]['kind'] == 'icon':
        return im, 1.0
    h = round(im.height * SQ)
    return im.resize((im.width, h), Image.LANCZOS), h / im.height

groups = {}
for name in meta['anchors']:
    key = name.split('_')[1][0] if name.startswith(('walk_', 'stand_')) else name  # 'f' / 'b' groups (walk + stand)
    groups.setdefault(key, []).append(name)

out = {}
for key, names in groups.items():
    ims = {n: load(n) for n in names}
    boxes = [im.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox() for im, _ in ims.values()]
    x0 = max(0, min(b[0] for b in boxes) - PAD)
    y0 = max(0, min(b[1] for b in boxes) - PAD)
    x1 = max(b[2] for b in boxes) + PAD
    y1 = max(b[3] for b in boxes) + PAD
    for n, (im, sy) in ims.items():
        a = meta['anchors'][n]
        crop = im.crop((x0, y0, x1, y1))
        if a['kind'] == 'icon':
            crop = crop.resize((160, round(160 * crop.height / crop.width)), Image.LANCZOS)
        crop.save(os.path.join(DST, f'{n}.webp'), 'WEBP', quality=90, method=6)
        if 'ax' in a:
            out[n] = dict(ax=round(a['ax'] - x0, 1), ay=round(a['ay'] * sy - y0, 1), w=crop.width, h=crop.height)
json.dump(dict(u=round(meta['u'], 5), sprites=out), open(os.path.join(DST, 'anchors.json'), 'w'), indent=1)
print(json.dumps(out))
