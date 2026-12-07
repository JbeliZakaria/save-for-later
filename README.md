# Save for Later

A small desktop app for the video links you save and forget.

Paste a TikTok, Instagram, Facebook or YouTube link. It grabs the cover and title, and shows it as a 9:16 card you can recognise at a glance. Click a card to play the video in the app, or use the title to open the original page.

## Folders

The app lives in `app/`; the website, docs, logo kit and dev helpers live in `extras/`. Only `README.md`, `LICENSE` and `CHANGELOG.md` sit at the root.

| Folder | What is in it |
| --- | --- |
| `app/main.js`, `app/preload.js`, `app/src/`, `app/renderer/`, `app/assets/` | The app's source |
| `app/scripts/`, `app/build/` | Build scripts and electron-builder resources |
| `app/release/working now/` | The unpacked app produced by `npm run pack` |
| `app/release/app to public/` | The installer, the portable zip and `latest.json` |
| `extras/website/site/` | The landing page plus local copies of the binaries |
| `extras/website/cloudflare-upload/` | The exact folder you drag into Cloudflare |
| `extras/tools/` | Local site server and one-off check scripts |
| `extras/docs/screenshots/` | Design and smoke-test screenshots |
| `extras/Save-for-Later-Logo-Kit/` | Logos: svg, png, favicons and the presentation |

## Use it

Double-click **Save for Later** on your Desktop, paste a link, press Enter.

Paste several at once — one per line.

Video quality follows your connection: the app measures your download speed in the background and Auto starts at 1080p, 720p, 480p or 360p to match, dropping lower on a slow line so playback never stalls. Portrait clips are measured on their short side, so a 720x1280 reel counts as 720p. The quality button in the player lists every size the video actually offers — up to 4K/8K — and switches to it without losing your place.

## Where things live

| What | Where |
| --- | --- |
| Links and settings | `app\release\working now\Save for Later-win32-x64\data\library.json` |
| Cover images | `app\release\working now\Save for Later-win32-x64\data\thumbs\` |
| The app itself | `app\release\working now\Save for Later-win32-x64\Save for Later.exe` |
| Bundled yt-dlp | `app\release\working now\Save for Later-win32-x64\resources\bin\yt-dlp.exe` |
| Bundled ffmpeg | `app\release\working now\Save for Later-win32-x64\resources\bin\ffmpeg.exe` |

## Ship it

The app lives in `app\release\working now\Save for Later-win32-x64`; nothing outside it is needed, because yt-dlp is inside it. The ready-to-upload files are `app\release\app to public\Save for Later 1.0.0 win-x64.zip` (portable) and `app\release\app to public\Save for Later Setup 1.0.0.exe` (installer). The zip deliberately leaves out `data\`, so your links and covers stay private.

To rebuild the portable zip after `npm run pack`:

```powershell
cd "app/release/working now"
& "C:\Program Files\7-Zip\7z.exe" a -tzip -mx=5 `
  "..\..\release\app to public\Save for Later 1.0.0 win-x64.zip" `
  "Save for Later-win32-x64" -xr!data
```

(`tar -a` writes the zip uncompressed, which more than doubles the download — 410 MB instead of 185 MB.)

The other person unpacks it anywhere and double-clicks **Save for Later.exe**.

## Landing page

`extras\website\site\index.html` is the public page: screenshots, download buttons, privacy note and FAQ. Everything it needs is inside `extras\website\site\`, so uploading that folder is the whole job.

1. Upload `extras\website\cloudflare-upload\` to any static host (Cloudflare Pages, GitHub Pages, Netlify — no build step).
2. Put the host address in `package.json` (`"updateFeed": "https://…/downloads/latest.json"`) and run `node app/scripts/feed.js --base https://…/downloads/`, so the app's updates come from the same place as the download button.
3. Re-copy `app\release\app to public\*` into `extras\website\site\downloads\` whenever you cut a new version (that folder is git-ignored; the page is source).

Screenshots are `extras\website\site\img\app-home.jpg` and `app-library.jpg`, taken at 1920×1040 and scaled to 1600px wide. Replace them with fresh ones after a visual change.

## Updates

Both files in `app\release\app to public` are all an update feed needs: `latest.json` sits beside the installer and points at it. Upload the folder somewhere public and put that address in `app/package.json` (`"updateFeed": "https://…/latest.json"`) before building, so every copy checks the same feed with nothing typed; a single copy can also be pointed at it under **Settings → Updates**. `node app/scripts/feed.js --base https://…/` writes the full download address into the feed for you.

Windows may show a SmartScreen warning ("unrecognized app") because the exe is not code-signed: **More info → Run anyway**. Code signing removes that prompt. If the folder is somewhere read-only such as `Program Files`, the library is kept in the user's Windows app data folder instead of next to the exe.

## Develop

Run these from inside `app/`:

```sh
cd app
npm start          # run from source
npm run pack       # rebuild release\working now\Save for Later-win32-x64\Save for Later.exe
npm run installer  # rebuild release\app to public\Save for Later Setup 1.0.0.exe
npm run site       # serve extras\website\site on http://127.0.0.1:4371
node scripts/test-fetch.js <url>   # check a link without opening the app
```

## Instagram and Facebook

Turn on **Browser cookies** in the bottom-left corner and Later will read your logged-in browser session (it tries Chrome, then Edge, then Firefox).

Caveat: recent Chrome and Edge versions encrypt cookies in a way yt-dlp cannot read, so this may fail there. Firefox still works. If a browser's cookie store cannot be read, Later skips it and tries the next one; if a link fails, it will tell you it needs a session.

## Privacy

Nothing leaves your PC. Your links, covers, settings and downloads never leave your computer and are not sent to any server. Liking a video means the app asks YouTube, TikTok, Instagram and the like for that page's details, exactly as your browser would. Browser cookies are read locally and only to make a private or age-restricted link work; they are never uploaded, stored by Later or shared.

## License

MIT — see `LICENSE`. Changes are listed in `CHANGELOG.md`.

## Notes

- Everything is portable: your links and covers live in `data\` right next to `Save for Later.exe`. Move the folder and it all comes with you.
- **Settings → Backup → Export…** writes the whole library and every cover into one `.json` file; **Restore…** adds those videos back on this PC or another one. Restoring only adds: a link that is already saved is skipped, so an old backup can never overwrite a newer library. The app also keeps one automatic copy, `data\library.backup.json`, refreshed once a day. Since the library only exists on this PC, the welcome screen links to the backup and a one-time reminder appears after the tenth video.
- `npm run pack` stashes `data\` before rebuilding and puts it back, so rebuilding never wipes your library.
- `yt-dlp` ships in `resources\bin\`, so there is nothing to install. Sites change constantly, so Later also keeps it current by itself: once a day it asks GitHub for the newest release, checks the published SHA2-256 checksum, and writes the file to `data\bin\yt-dlp.exe`, which it prefers over the shipped copy. Nothing is asked of the viewer. `bin\NOTICE.txt` records the version that was shipped.
- `ffmpeg` ships in `resources\bin\` too, so **Save audio (.mp3)** works on a PC with nothing installed, and the best picture can be merged with the best sound. Nothing outside the app folder is needed.
- TikTok, YouTube, X, Vimeo and Reddit work without logging in.
- Covers are shown whole inside the 9:16 frame, with a blurred copy filling the background, so landscape videos are not cropped.
