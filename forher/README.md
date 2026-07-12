# तुम मेरी दुनिया हो 💖 — a love-site for Sangeetha ji

A starry-night, Hindi love-site whose heart is **her photos**: ~100 pictures
flow in and become a **glowing heart**, then a **mosaic portrait of her**, then
a **cinematic memory reel** — all under twinkling stars with soft music.

> The "one animated image of her" is made by *composition* — her face lovingly
> rebuilt from your 100 memories (mosaic) + the breathing photo-heart + the
> memory reel. It is **not** AI face-generation (which looks uncanny). This is
> more personal anyway. 💕

---

## 🚀 3 steps

```bash
cd forher
npm install                 # one time
npm run dev                 # builds her photos + opens the site
```

1. **Add her photos** → drop ~100 images into `forher/photos/` (any names,
   `.jpg/.png/.webp` …).
2. **Add a song** → put one soft track at `forher/public/audio/music.mp3`.
3. **`npm run dev`** → it processes the photos automatically and opens the site.

No photos yet? Preview with placeholders:

```bash
npm run demo-photos         # makes pretty placeholder pictures
npm run dev
```

Delete `photos/demo-*.png` when you add her real ones.

---

## ✍️ Make it yours

Open **`src/content.ts`** — every word is there (in Hindi), plus:

- her name, the love letter, the "reasons I love you" cards, the final surprise
- `countdown.togetherSince` → set the day you two got together
- `countdown.specialDate` → optional live countdown to a special day
- `mosaic.targetIndex` → which photo (0-based) the mosaic re-creates

Save while `npm run dev` is running and it updates instantly.

---

## 📤 Share it with her

```bash
npm run build               # creates dist/
```

Then either open `dist/` locally, or deploy it free in seconds:

- **Netlify**: drag the `dist/` folder onto <https://app.netlify.com/drop>
- **Vercel**: `npx vercel deploy dist --prod`

Send her the link. 🌙

---

## 🔒 Privacy

`.gitignore` keeps her photos, the generated images, and the song **out of git** —
they never leave your machine unless you deploy.

## How it works

- `scripts/prepare-photos.mjs` — ingests `photos/` with **sharp**: makes
  optimized `public/tiles` + `public/full` images, reads each photo's average
  colour, and writes `src/photo-manifest.json`. Runs automatically before
  `dev`/`build`.
- `src/heart.ts` · `src/mosaic.ts` · `src/reel.ts` — the three centerpiece
  experiences (canvas/DOM).
- `src/starfield.ts` · `src/audio.ts` · `src/nav.ts` — night sky, auto-music,
  navigator.
