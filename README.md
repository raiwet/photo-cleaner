# Photo Cleaner

Shrinks photos, turns HEIC into JPG, and takes out hidden details (location, camera, dates and more) before you share them.

Live at **[raiwet.ca/photo-cleaner](https://raiwet.ca/photo-cleaner/)**, served by GitHub Pages from `docs/`.

## Before relying on it

- **It can't hide what's in the picture itself:** a street sign, a face, a plate or a badge.
- **A file's name can give away its date.** Tick **Rename them** to fix that.
- **It looks for the kinds of hidden detail it knows about,** and checks each photo again after cleaning. A new or unusual kind could be missed. For something where a mistake could hurt someone, check the result with another tool too.
- **Cleaning a copy doesn't change the original,** or any copy that's already been shared or backed up.
- **An iPhone may leave out the location by itself** when you pick a photo, so it can look clean here when the original isn't.

## Files

| File | What it is |
| --- | --- |
| `docs/index.html` | The page |
| `docs/assets/css/style.css` | This tool's own styles |
| `docs/assets/js/details.js` | Finds the hidden details in a photo, and takes them out of a JPG |
| `docs/assets/js/pictures.js` | Opens photos and draws them at another size |
| `docs/assets/js/heic-worker.js` | Opens HEIC photos in browsers that can't |
| `docs/assets/lib/libheif/` | libheif, the HEIC reader (see below) |
| `docs/assets/js/app.js` | The page itself |
| `docs/assets/svg/icon.svg`, `docs/assets/png/icon.png` | Its icon (the PNG is for home screens) |

## Tests

The tests check that it opens without errors, can be installed, works offline, opens its Guide, and does its job. They run on GitHub after every push.

To run them on your own computer (needs Node):

```
cd tests
git clone https://github.com/raiwet/raiwet.github.io .site
npm ci
npx playwright install chromium
npx playwright test
```

## Shared files

It also loads files shared by all the tools from the main site (raiwet.github.io), by
dated release. This one uses **2026-12-23**:

- `/projects/assets/css/2026-12-23/`: `tool.css` (the base look), `popup.css` (the Guide pop-up) and `scroll.css` (scroll bars)
- `/projects/assets/js/2026-12-23/`: `look.js`, `remember.js`, `guide.js`, `popup.js`, `install.js`, `store.js` and `files.js` (choosing, dropping and saving files)

To move it to a newer release, change `2026-12-23` in `docs/index.html` and `docs/sw.js`, and check
the tool still looks and works right. Details are in the main site's `docs/projects/assets/README.md`.

Nothing is saved.

## Library

[libheif](https://github.com/strukturag/libheif), the browser build from
[libheif-js](https://github.com/catdad-experiments/libheif-js) 1.23.7, unchanged. It's licensed under the
LGPL-3.0 (`docs/assets/lib/libheif/LICENSE.txt`). About 1.5 MB, and loaded only when a browser needs it.

To update it, copy `libheif.js`, `libheif.wasm` and `LICENSE` (as `LICENSE.txt`) from the newer package's `libheif-wasm` folder,
change the version here, and run the tests.
