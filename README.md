# Bangun Runtuh — Physics Sandbox Game

[![make.fun](https://make.fun/badge/best-physics-sandbox-game-20261129-0300.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300)
[![rank](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/danzzkeceh4-bit/makefun-best-physics-sandbox-game-20261129-0300/rank.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300)
[![reward](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/danzzkeceh4-bit/makefun-best-physics-sandbox-game-20261129-0300/reward.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300)

Entry untuk kompetisi make.fun **best-physics-sandbox-game-20261129-0300**
("Make the best physics sandbox game", pool $100).

## Cara main

Bangun struktur dari balok, bola, roda, tali, dan pegas — lalu tekan
**Jalan** dan lihat apakah strukturmu bertahan, runtuh, atau meluncur.

- **Toolbar kiri**: pilih tool (Balok, Bola, Roda, Tali, Pegas, Pin, Bom,
  Hapus, Geser), lalu klik-drag di arena untuk menaruh bagian.
- **Spasi**: Play / Jeda. **R**: Reset scene. **G**: balik gravitasi.
- **Slider gravitasi**: 0–2×. **Scene contoh**: Menara, Jembatan + Mobil,
  Domino, Ketapel.
- **Panel hasil** (kanan atas): jumlah bagian, skor stabilitas menara
  ("runtuh dalam X detik"), jarak tempuh mobil, dan jumlah domino jatuh.

## Engine

Engine fisika **verlet integration tulis-sendiri** (`game/physics.js`):
points + constraints (stick / rope / spring), collision circle-circle,
circle-segment, ground + dinding arena, roda bermotor, bom dengan impuls
radial. Tanpa library fisika eksternal, tanpa request network — semua
jalan dari file statis di desktop browser. Scene demo deterministik
(seed tetap).

## Struktur repo

- `game/index.html`, `game/style.css` — halaman + layout
- `game/main.js` — rendering canvas, toolbar, tools, scoring
- `game/physics.js` — engine verlet
- `game/scenes.js` — scene demo: Menara, Jembatan + Mobil, Domino, Ketapel
- `main.ts` — entrypoint Node 22: copy `game/` + `screenshots/` ke
  `/output`, tulis `/output/dossier.json`
- `serve.ts` — server statis lokal untuk pengujian (`node serve.ts`)
- `screenshots/` — 4 render asli dari kode game sendiri
- `shots.json` — daftar screenshot + query `?shot=…` pembuatnya
- `vendor/makefun-game.ts` — library make.fun (salinan kit, tidak diubah)

## Uji lokal

```bash
node serve.ts          # buka http://localhost:8080
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Screenshot

Empat render asli dari kode game sendiri (di `screenshots/`, dibuat lewat
`?shot=…` di `shots.json`):

1. `1-collapse.jpg` — menara runtuh dihantam bola baja
2. `2-vehicle.jpg` — mobil melintas di jembatan tali
3. `3-toolbar.jpg` — toolbar + menara yang sedang dibangun
4. `4-result.jpg` — domino berantai + panel skor

## Lisensi

MIT — lihat `LICENSE`.
