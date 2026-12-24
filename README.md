# Formica Web Playable

Play Formica in the browser: [https://kevinpintar.github.io/formica-web/](https://kevinpintar.github.io/formica-web/)

Formica turns a photo into a square pixel-art picture. Colored ant stacks wait in four channels. Tap the front stack of a channel to send it into an open staging slot. Ants nibble matching **exposed** pixels from the outside in: a pixel is reachable only when it touches exterior air connected to the edge of the picture. They carry gathered pixels into the lair hole centered below the picture frame. The wood border is decorative and is never eaten. Clear the whole picture without filling every staging slot with blocked stacks.

This web playable mirrors the mechanics of the native iOS/iPadOS game [`kevinpintar/formica`](https://github.com/kevinpintar/formica). When rules, quantization, stack sizing, boosters, scoring, or the `.formica` share format change in either repo, keep the two implementations in sync.

## Play

- Four sample pictures are ready immediately: **Citrus Market**, **Sunflower Sky**, **Mountain Lake**, and **Night Emblem**.
- **Upload Photo** opens the device photo library (`image/*`), including iPhone Photos.
- Crop with square pan-and-zoom, then tune grid size, hue count, and look presets in the Palette Tuner. Night Emblem shows solid-background detection and palette-derived background patterns.
- Progress, ratings, settings, and saved pictures stay in `localStorage`. There is no backend and no API keys.

## Develop

```bash
npm install
npm run dev
npm run test
npm run build
```

Local dev and GitHub Pages both use `base: '/formica-web/'`, so open the app at `http://localhost:5173/formica-web/`.

## Deploy

Pushes to `main` (and manual `workflow_dispatch` runs) build the static site and publish it with GitHub Pages.
