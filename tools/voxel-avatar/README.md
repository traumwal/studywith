# ボクセルのアバターの絵を作る

`public/avatars/lavender/`（ブロックの子）・`public/avatars/sweater/`（セーターの子）・`public/avatars/spirit/`（森の精霊）・`public/avatars/beret/`（ベレー帽の子）の絵は、このフォルダの Blender スクリプトで作っています。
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

## セーターの子・森の精霊・ベレー帽の子（共通の骨組み `voxrig.py`）

```bash
python sweater.py out/          # セーターの子。出力は poses.py と同じ形
python spirit.py out/           # 森の精霊
python beret.py out/            # ベレー帽の子
python3 finish.py out/ final/
```

- `sweater.py`：もらった 3D ビューアー（three.js）の箱の並び・色・顔・関節・姿勢の角度を、そのまま Blender に写したもの（three の (x, y, z) → Blender の (x, −z, y)）
- `spirit.py`：森の精霊。もとの絵（葉っぱの帽子・ケープ・はだし）を同じ骨組みで作り直したもの。寝るときは帽子を外す（`J['off_in_bed']`）
- `beret.py`：ベレー帽の子。ベレー帽は傾けてかぶる（`beretJ`）。エプロンのすそは太ももに付けて、座るとひざに乗る。寝るときはベレー帽を外す
- `voxrig.py`：シーン・箱の組み立て・関節・姿勢・カメラと描画。キャラのスクリプトは色と形だけを書いて `run()` を呼ぶ
- 絵の名前と `back.webp` / `front.webp` への置き換えはブロックの子と同じ。`SPRITES` / `WALKS` の `sweater`・`spirit`・`beret` は少し大きく描く（`SWEATER`）。寝る姿は手で合わせてある
