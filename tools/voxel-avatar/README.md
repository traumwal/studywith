# ブロックの子（ボクセルのアバター）の絵を作る

`public/avatars/lavender/` の絵は、このフォルダの Blender スクリプトで作っています。
Blender の Python モジュール（`pip install bpy`、Blender 5.x）と Pillow を使います。

```bash
python poses.py out/            # 全部の姿を描く（out/<名前>.raw.png と anchors.raw.json）
python3 finish.py out/ final/   # 切り抜いて webp にし、足もと・座面の位置を final/anchors.json に書く
python voxel.py preview/ front three_quarter back face   # 形を確かめる（正面・斜め・後ろ・顔のアップ）
```

- `voxel.py`：キャラの形（頭・ドット絵の顔・髪・服）と関節（首・肩・脚）。色は `PAL`、顔は `FACE` の文字の並びで変える
- `poses.py`：姿ごとの関節の角度・持ち物・カメラの向き。勉強 `study`（→ `back.webp`）・作業 `work`・お茶 `tea`・ごろごろ `lounge`（→ `front.webp`）・ゲーム `game`・寝る `sleep`・歩く `walk_f0〜3` / `walk_b0〜3`・立ち止まる `stand_f` / `stand_b`・アイコン `icon`
- `finish.py`：歩く絵は向きごとに同じ大きさで切り抜くので、4 コマの足もとがそろう

できた `anchors.json` の値を `src/room/avatar.ts` の `SPRITES.lavender` と `WALKS.lavender` に写す（寝る姿だけは枕に合うよう手で合わせてある）。
