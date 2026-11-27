const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  nativeTheme,
  dialog,
  clipboard,
  Tray,
  Menu,
  nativeImage,
  globalShortcut,
  session,
} = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')

const store = require('./src/store')
const updater = require('./src/updater')
// The build's own copy of package.json, read for the update address below.
const appInfo = require('./package.json')
const { categorize } = require('./src/categories')
const { measure: measureLine } = require('./src/speed')
const {
  fetchInfo,
  downloadThumb,
  downloadMedia,
  downloadAudio,
  safeFileName,
  needsCookies,
  parseLink,
  probeYtdlp,
  getStreamUrl,
  listQualities,
  qualitiesFromInfo,
  pickStreamFromInfo,
  thumbIsAnimated,
  setCookiesFile,
  setCookieJar,
  seedCookieJar,
  readCookiesFor,
  setBinDir,
} = require('./src/ytdlp')
// Keeps the downloader itself current; the viewer is never asked to do it.
const { ensureFresh: ensureYtdlpFresh } = require('./src/ytdlpupdate')

const SMOKE = process.env.LATER_SMOKE === '1'
if (SMOKE) app.setPath('userData', path.join(os.tmpdir(), 'later-smoke-profile'))

// Opening the app twice should focus the window that is already running rather
// than start a second copy on the same library file.
const hasLock = SMOKE || app.requestSingleInstanceLock()
if (!hasLock) app.quit()

function openExternalUrl(value) {
  try {
    const url = new URL(String(value))
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return
    shell.openExternal(url.toString()).catch(() => {})
  } catch {
    /* not a link we can open */
  }
}

function dataDir() {
  if (SMOKE) return path.join(os.tmpdir(), 'later-smoke')
  const portable = app.isPackaged
    ? path.join(path.dirname(process.execPath), 'data')
    : path.join(__dirname, 'data')

  // The library normally lives next to the exe so the folder stays portable.
  // A copy dropped somewhere write-protected (Program Files, a read-only USB)
  // should still run, so fall back to this user's app data folder.
  try {
    fs.mkdirSync(path.join(portable, 'thumbs'), { recursive: true })
    return portable
  } catch {
    return path.join(app.getPath('userData'), 'data')
  }
}

// Every unexpected failure is appended here so a user can hand over something
// better than "it broke".
function logFile() {
  return path.join(dataDir(), 'app.log')
}

function logLine(message) {
  try {
    fs.appendFileSync(logFile(), `[${new Date().toISOString()}] ${message}\n`)
  } catch {
    /* logging must never break the app */
  }
}

process.on('uncaughtExceptionMonitor', (error) => {
  logLine('crash: ' + (error && error.stack ? error.stack : String(error)))
})
process.on('unhandledRejection', (reason) => {
  logLine('unhandled rejection: ' + (reason && reason.stack ? reason.stack : String(reason)))
})

let win = null
let tray = null
let isQuitting = false
let clipboardTimer = null
let clipboardBusy = false
let lastClipboardText = null
let lastPromptedLink = ''

// Electron's clipboard methods are synchronous on most platforms, but newer
// builds expose them as promises. Handling both keeps the watcher working on
// either API.
async function readClipboardText() {
  try {
    const value = clipboard.readText()
    const resolved = value && typeof value.then === 'function' ? await value : value
    return typeof resolved === 'string' ? resolved : String(resolved == null ? '' : resolved)
  } catch {
    return ''
  }
}

// Sites the clipboard watcher is allowed to offer. Anything else stays quiet.
const CLIPBOARD_HOSTS =
  /(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|fb\.watch|x\.com|twitter\.com|vimeo\.com|reddit\.com|twitch\.tv|dailymotion\.com|pinterest\.com|linkedin\.com|threads\.net|snapchat\.com)$/i

function showWindow() {
  if (!win || win.isDestroyed()) {
    createWindow()
    return
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createWindow() {
  win = new BrowserWindow({
    width: 1920,
    height: 1080,
    minWidth: 1280,
    minHeight: 720,
    show: false,
    title: 'Save for Later',
    backgroundColor: '#09090b',
    autoHideMenuBar: true,
    // No native title bar: the app draws its own bar with the brand, the
    // current view and matching minimise / restore / close buttons.
    titleBarStyle: 'hidden',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  })

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'))
  // The chosen readability scale is part of the window, not of a page, so it is
  // restored here instead of waiting for Settings to be opened.
  try {
    win.webContents.setZoomFactor(clampScale(store.state().settings.uiScale))
  } catch {
    /* a fresh webContents applies the default instead */
  }
  // Put the window on screen now rather than waiting for the first paint: the
  // frame is already the app's own background, so it opens as a dark shell and
  // fills in a moment later instead of seeming to take a second to start.
  win.maximize()
  win.show()

  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalUrl(url)
    return { action: 'deny' }
  })

  // The preload bridge must never be handed to a page reached by dropping a link
  // or file onto the window. Send http(s) links to the real browser instead.
  win.webContents.on('will-navigate', (event, url) => {
    const current = win.webContents.getURL()
    if (url.split('#')[0] === current.split('#')[0]) return
    event.preventDefault()
    openExternalUrl(url)
  })

  win.on('app-command', (_event, command) => {
    if (command === 'browser-backward') win.webContents.send('nav:back')
    if (command === 'browser-forward') win.webContents.send('nav:forward')
  })

  // The custom controls need to know which glyph to show: a single square while
  // the window is normal, overlapping squares once it is maximised.
  const sendMaximized = () => {
    if (!win || win.isDestroyed()) return
    win.webContents.send('window:maximized', win.isMaximized())
  }
  win.on('maximize', sendMaximized)
  win.on('unmaximize', sendMaximized)
  win.on('restore', sendMaximized)

  // The custom close/minimise buttons obey the tray preferences. Closing to the
  // tray keeps the clipboard watcher and the quick-add hotkey alive.
  win.on('close', (event) => {
    if (isQuitting) return
    if (!store.state().settings.closeToTray) return
    event.preventDefault()
    win.hide()
  })

  win.on('minimize', (event) => {
    if (!store.state().settings.minimizeToTray) return
    event.preventDefault()
    win.hide()
  })
}

/* ------------------------------------------------------- tray & startup */

// Anything outside this range makes the layout unusable, so a stray value in
// the library file can never leave the window unreadable.
function clampScale(value) {
  const scale = Number(value)
  if (!Number.isFinite(scale) || scale <= 0) return 1
  return Math.min(1.3, Math.max(0.8, scale))
}

function applySettingsEffects() {
  const settings = store.state().settings

  // One jar beside the library holds the user's own cookies.txt (if they picked
  // one) plus the cookies yt-dlp solves for a site's challenge - TikTok only
  // answers its media URLs to the session that extracted them.
  setCookieJar(path.join(dataDir(), 'cookies.txt'))
  // A newer yt-dlp the app downloaded for itself lives here.
  setBinDir(path.join(dataDir(), 'bin'))
  setCookiesFile(settings.cookiesFile || '')
  if (settings.cookiesFile) seedCookieJar(settings.cookiesFile)

  try {
    if (app.isPackaged) {
      app.setLoginItemSettings({
        openAtLogin: Boolean(settings.startOnLogin),
        path: process.execPath,
        args: [],
      })
    }
  } catch {
    /* a locked-down Windows profile may refuse this */
  }

  if (win && !win.isDestroyed()) {
    try {
      win.webContents.setZoomFactor(clampScale(settings.uiScale))
    } catch {
      /* window is closing */
    }
  }
}

function createTray() {
  if (tray) return
  try {
    const image = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'))
    tray = new Tray(image.resize({ width: 16, height: 16 }))
    tray.setToolTip('Save for Later')
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: 'Open library',
          click: () => {
            showWindow()
            if (win && !win.isDestroyed()) win.webContents.send('tray:library')
          },
        },
        {
          label: 'Paste a link',
          click: () => {
            showWindow()
            if (win && !win.isDestroyed()) win.webContents.send('tray:paste')
          },
        },
        { type: 'separator' },
        {
          label: 'Quit Save for Later',
          click: () => {
            isQuitting = true
            app.quit()
          },
        },
      ]),
    )
    tray.on('click', showWindow)
    tray.on('double-click', showWindow)
  } catch {
    tray = null
  }
}

// Polling the OS clipboard is the only reliable cross-app way to notice a link
// copied in a browser. A hit is only ever offered, never saved silently.
async function startClipboardWatch() {
  if (clipboardTimer) return
  try {
    lastClipboardText = await readClipboardText()
  } catch {
    lastClipboardText = null
  }

  clipboardTimer = setInterval(async () => {
    if (clipboardBusy) return
    clipboardBusy = true
    try {
      const settings = store.state().settings
      if (!settings.clipboardWatch) return
      if (!win || win.isDestroyed() || !win.webContents || win.webContents.isLoading()) return

      const text = (await readClipboardText()).trim()
      if (!text || text === lastClipboardText) return
      lastClipboardText = text
      if (text.length > 2048 || /\s{2,}/.test(text)) return

      const link = parseLink(text)
      if (!link) return
      // Only video sites are worth interrupting for; a copied news article or
      // documentation page should stay a normal copy.
      if (!CLIPBOARD_HOSTS.test(link.host)) return
      const canonical = canonicalUrl(link.url)
      if (!canonical || canonical === lastPromptedLink) return

      const all = store.state()
      const known = [...all.items, ...all.trash].some(
        (item) => item.url && canonicalUrl(item.url) === canonical,
      )
      if (known) return

      lastPromptedLink = canonical
      win.webContents.send('clipboard:link', { url: link.url, host: link.host, platform: link.platform })
    } catch {
      /* clipboard access is best-effort */
    } finally {
      clipboardBusy = false
    }
  }, 1200)
}

function registerShortcuts() {
  try {
    // Works from any app: brings Later forward with the cursor in the paste bar.
    globalShortcut.register('CommandOrControl+Shift+L', () => {
      showWindow()
      if (win && !win.isDestroyed()) win.webContents.send('tray:paste')
    })
  } catch {
    /* another app may already own the combination */
  }
}

app.setAppUserModelId('com.saveforlater.desktop')
nativeTheme.themeSource = 'dark'

app.on('second-instance', () => {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
})

// Keywords grow over time (and now cover more languages), so a video that was
// saved before its words existed should not stay stuck in Unsorted. Only items
// nobody has placed are touched; anything already in a collection keeps it.
function resortUnsorted() {
  const moves = new Map()
  for (const item of store.state().items) {
    const current = item.category || 'other'
    if (item.trashedAt || current !== 'other') continue
    const category = categorize(item.title, item.author, '')
    if (category === current) continue
    if (!moves.has(category)) moves.set(category, [])
    moves.get(category).push(item.id)
  }
  // Grouped so a big library is written once per collection at launch instead
  // of once per video.
  for (const [category, ids] of moves) store.setCategoryMany(ids, category)
}

if (hasLock) app.whenReady().then(() => {
  store.init(dataDir())
  resortUnsorted()
  applySettingsEffects()
  loadStreamCache()
  setupMediaRequests()
  createWindow()
  // The tray and the clipboard watcher are for using the app, not for opening
  // it: building them in front of the window was time the viewer could see.
  setTimeout(createTray, 1000)
  setTimeout(() => void startClipboardWatch(), 1600)
  // Auto's starting size comes from the measured line speed, so the probe runs
  // after the window is up instead of in front of it.
  setTimeout(() => void refreshAutoQuality(), 5000)
  setInterval(() => void refreshAutoQuality(), AUTO_SAMPLE_TTL).unref?.()
  // Sites change under an old downloader, so it is refreshed in the background:
  // once shortly after the window opens, then every few hours for a PC that is
  // left running. The module itself only contacts GitHub once a day.
  if (!SMOKE || process.env.LATER_SMOKE_UPDATE === '1') {
    const updateDownloader = () => void ensureYtdlpFresh({ dataDir: dataDir(), log: logLine })
    setTimeout(updateDownloader, 6000)
    setInterval(updateDownloader, 6 * 60 * 60 * 1000).unref?.()
  }
  registerShortcuts()

  if (SMOKE) {
    win.webContents.on('console-message', (...args) => {
      console.log('[renderer]', JSON.stringify(args.slice(1)))
    })
    win.webContents.on('preload-error', (_event, file, error) => {
      console.log('[preload]', file, String(error))
    })
    // LATER_SMOKE_KEEP=1 leaves the smoke window open for an external driver
    // instead of taking one screenshot and quitting.
    if (process.env.LATER_SMOKE_KEEP !== '1') win.webContents.once('did-finish-load', async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
      await sleep(1200)

      const testUrl = process.env.LATER_SMOKE_ADD
      if (testUrl) {
        await win.webContents.executeJavaScript(`(() => {
          const input = document.getElementById('input')
          input.value = ${JSON.stringify(testUrl)}
          input.dispatchEvent(new Event('input', { bubbles: true }))
          document.getElementById('submit').click()
          return true
        })()`)
        await sleep(500)
        for (let attempt = 0; attempt < 120; attempt++) {
          const pc = await win.webContents.executeJavaScript(`document.querySelectorAll('[data-pending]').length`)
          if (pc === 0) break
          await sleep(500)
        }
        await sleep(1000)
      }

      const diag = await win.webContents.executeJavaScript(`(() => {
        return {
          sidebar: !!document.querySelector('.sidebar'),
          main: !!document.getElementById('main'),
          playerModal: !!document.getElementById('player-modal'),
          composerDock: !!document.querySelector('.composer-dock'),
          views: ['view-home','view-all','view-collection'].map(id => ({ id, exists: !!document.getElementById(id), hidden: document.getElementById(id) && document.getElementById(id).hidden })),
          cardCount: document.querySelectorAll('.card').length,
          tileCount: document.querySelectorAll('.tile').length,
        }
      })()`)
      console.log('[diag]', JSON.stringify(diag))

      const clicks = process.env.LATER_SMOKE_CLICKS
        ? process.env.LATER_SMOKE_CLICKS.split(';').map((s) => s.trim()).filter(Boolean)
        : process.env.LATER_SMOKE_CLICK
        ? [process.env.LATER_SMOKE_CLICK]
        : []

      for (const selector of clicks) {
        for (let attempt = 0; attempt < 40; attempt++) {
          const ready = await win.webContents.executeJavaScript(
            `Boolean(document.querySelector(${JSON.stringify(selector)}))`,
          )
          if (ready) break
          await sleep(250)
        }
        await win.webContents.executeJavaScript(`(() => {
          const node = document.querySelector(${JSON.stringify(selector)})
          if (node) node.scrollIntoView({ block: 'center', inline: 'nearest' })
          return Boolean(node)
        })()`)
        await sleep(350)
        await win.webContents.executeJavaScript(`(() => {
          const node = document.querySelector(${JSON.stringify(selector)})
          if (node) node.click()
          return Boolean(node)
        })()`)
        await sleep(700)
      }

      if (process.env.LATER_SMOKE_TYPE) {
        await win.webContents.executeJavaScript(`(() => {
          const input = document.querySelector('[data-rename]')
          if (!input) return false
          input.value = ${JSON.stringify(process.env.LATER_SMOKE_TYPE)}
          input.dispatchEvent(new Event('input', { bubbles: true }))
          input.blur()
          return true
        })()`)
        await sleep(700)
      }

      await sleep(600)
      const image = await win.webContents.capturePage()
      fs.writeFileSync(path.join(__dirname, 'smoke.png'), image.toPNG())
      app.quit()
    })
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  isQuitting = true
  // Watch positions are collected while a video plays; make sure the last ones
  // reach the disk before the process goes away.
  store.flush()
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  if (clipboardTimer) {
    clearInterval(clipboardTimer)
    clipboardTimer = null
  }
  if (tray) {
    tray.destroy()
    tray = null
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

/* ---------------------------------------------------------------- ipc */

/* -------------------------------------------------- window controls */

ipcMain.on('window:minimize', () => {
  if (win && !win.isDestroyed()) win.minimize()
})

ipcMain.on('window:toggleMaximize', () => {
  if (!win || win.isDestroyed()) return
  if (win.isMaximized()) win.unmaximize()
  else win.maximize()
})

ipcMain.on('window:close', () => {
  if (win && !win.isDestroyed()) win.close()
})

ipcMain.handle('window:isMaximized', () => Boolean(win && !win.isDestroyed() && win.isMaximized()))

ipcMain.handle('app:info', async () => ({
  ytdlp: await probeYtdlp(),
  version: app.getVersion(),
  dataDir: dataDir(),
  logFile: logFile(),
  downloadFolder: downloadFolder(),
}))

ipcMain.handle('library:list', () => store.state())

ipcMain.handle('library:add', async (event, payload) => {
  const { url, index, total } = payload
  const settings = store.state().settings
  const link = parseLink(url)
  if (!link) return { ok: false, url, error: 'Not a link.' }

  // Saving the same link twice is almost always a slip. Compare links without
  // their tracking parameters so a copied share link still counts as the same.
  const existing = store.state().items.find((item) => canonicalUrl(item.url) === canonicalUrl(link.url))
  if (existing) return { ok: true, duplicate: true, item: existing, url }

  const id = crypto.randomUUID()
  const send = (stage, extra = {}) =>
    event.sender.send('library:progress', { id, index, total, stage, ...extra })

  try {
    send('fetching')

    const withCookies = settings.useChromeCookies && needsCookies(link.host)
    // fetchInfo tries the public route first and handles the browser fallback.
    const info = await fetchInfo(link.url, { cookies: withCookies })

    // A page can load without being a video: a channel, a profile, a search.
    // Saving one used to leave a card that had nothing to play.
    if (!looksLikeVideoInfo(info)) {
      send('error', { error: NOT_A_VIDEO })
      return { ok: false, url, error: NOT_A_VIDEO }
    }

    const rawTitle =
      info.fulltitle ||
      info.title ||
      info.original_title ||
      info.alt_title ||
      info.track ||
      ''
    const item = {
      id,
      url: info.webpage_url || link.url,
      platform: link.platform,
      host: link.host,
      title: cleanTitle(rawTitle, info) || 'Untitled',
      author: (info.uploader || info.channel || info.creator || '').trim(),
      duration: Number(info.duration) || 0,
      addedAt: Date.now(),
      thumb: null,
      watched: false,
      favorite: false,
    }
    item.category = categorize(item.title, item.author, info.description)
    // The page was just read for its title, so its renditions come for free:
    // the quality menu can then open instantly for this video.
    const renditions = qualitiesFromInfo(info)
    if (renditions.length) item.qualities = renditions
    // The page was read anyway, so its stream URLs come for free. Caching them
    // here is what makes the first play of a freshly saved video instant.
    const autoCap = autoMaxHeight()
    const infoStream = pickStreamFromInfo(info, { maxHeight: autoCap, auto: true })
    if (infoStream) {
      // Same key the player asks with, so the lookup is a hit rather than a
      // near miss on a differently normalised URL.
      const itemLink = parseLink(item.url)
      streamCache.set(streamKey(itemLink ? itemLink.url : item.url, { maxHeight: autoCap, auto: true }), {
        stream: infoStream,
        at: Date.now(),
      })
      rememberMediaAuth(infoStream, item.url)
      saveStreamCache()
    }

    send('thumbnail')
    try {
      const file = await downloadThumb(info, {
        dir: store.thumbsDir(),
        id,
        url: item.url,
        // Reuse the browser that actually supplied the metadata, if any.
        cookies: info.__cookieBrowser || false,
      })
      item.thumb = file
    } catch {
      /* a missing cover is not fatal */
    }

    const absoluteThumb = item.thumb
    store.add(item)
    const returnedItem = { ...item, thumb: absoluteThumb }
    send('done', { item: returnedItem })
    return { ok: true, item: returnedItem }
  } catch (err) {
    const error = cleanError(err)
    send('error', { error })
    return { ok: false, url, error }
  }
})

ipcMain.handle('library:remove', (_event, id) => {
  store.remove(id)
  return store.state()
})

// A cover can go missing (removed file, failed download). Rebuild it from the
// source page rather than leaving the card on its initials for ever.
let repairingThumbs = false
ipcMain.handle('library:repairThumbs', async () => {
  if (repairingThumbs) return store.state()
  // A few at a time: every missing cover costs a full yt-dlp run, and a library
  // with many of them used to keep the reader busy for minutes. A cover that is
  // really an animated WebP counts as missing, so it is replaced by a still.
  const needsCover = (item) => {
    if (!item.thumb) return true
    // Only WebP can be an animated cover, so other files are never read.
    if (!/\.webp$/i.test(item.thumb)) return false
    return thumbIsAnimated(path.join(store.thumbsDir(), path.basename(item.thumb)))
  }
  const missing = store.state().items.filter(needsCover).slice(0, 4)
  if (!missing.length) return store.state()

  repairingThumbs = true
  try {
    const settings = store.state().settings
    for (const item of missing) {
      // An animated cover is deleted first so the fresh one replaces it and the
      // card stops moving.
      if (item.thumb) {
        try {
          fs.unlinkSync(path.join(store.thumbsDir(), path.basename(item.thumb)))
        } catch {
          /* already gone */
        }
        store.patch(item.id, (current) => ({ ...current, thumb: null }))
      }
      try {
        const withCookies = settings.useChromeCookies && needsCookies(item.host || '')
        const info = await fetchInfo(item.url, { cookies: withCookies })
        const file = await downloadThumb(info, {
          dir: store.thumbsDir(),
          id: item.id,
          url: item.url,
          cookies: info.__cookieBrowser || false,
        })
        if (file) store.patch(item.id, (current) => ({ ...current, thumb: file }))
      } catch {
        /* leave it for the next launch */
      }
    }
  } finally {
    repairingThumbs = false
  }
  return store.state()
})

/* ------------------------------------------------------- download to PC */

// Saving a copy for the PC is an action of its own: the library still streams
// from the source, and this writes one playable file wherever the viewer points
// the Windows dialog. Transfers run one at a time so two big videos never fight
// over the same connection.
//
// The remembered folder is only the starting point of that dialog, not a
// setting: every download asks again, so a video can go anywhere on the disk.
function downloadFolder() {
  const remembered = String((store.state().settings || {}).downloadFolder || '').trim()
  return remembered || path.join(app.getPath('downloads'))
}
const pendingDownloads = new Set()
let downloadQueue = Promise.resolve()

function sendDownloadProgress(event, payload) {
  if (!event.sender.isDestroyed()) event.sender.send('library:downloadProgress', payload)
}

// The Save-As dialog is where the destination is decided. It opens before
// anything is queued, so cancelling costs nothing and the chosen name is kept
// exactly as typed.
async function chooseDownloadTarget(item, audio = false) {
  const folder = downloadFolder()
  const fallbackName = safeFileName(item.title || 'video')
  try {
    fs.mkdirSync(folder, { recursive: true })
  } catch {
    /* the dialog can still point somewhere else */
  }

  let picked
  try {
    picked = await dialog.showSaveDialog(win, {
      title: audio ? 'Save the audio to your PC' : 'Save the video to your PC',
      buttonLabel: 'Download here',
      defaultPath: path.join(folder, fallbackName + (audio ? '.mp3' : '.mp4')),
      filters: audio ? [{ name: 'Audio', extensions: ['mp3'] }] : [{ name: 'Video', extensions: ['mp4'] }],
      properties: ['showOverwriteConfirmation', 'createDirectory'],
    })
  } catch {
    return null
  }
  if (picked.canceled || !picked.filePath) return null

  const dir = path.dirname(picked.filePath)
  const stem = path.basename(picked.filePath).replace(/\.[^.]+$/, '') || fallbackName
  return { dir, stem }
}

ipcMain.handle('library:download', async (event, id, kind = 'video') => {
  const item = store.state().items.find((entry) => entry.id === id)
  if (!item) return { ok: false, error: 'That video is no longer in your library.' }
  if (pendingDownloads.has(id)) return { ok: true, queued: true }
  // Two files can come out of one link: the film, or just its sound.
  const audio = kind === 'audio'

  const target = await chooseDownloadTarget(item, audio)
  if (!target) return { ok: false, canceled: true }

  const settings = store.state().settings
  const withCookies = settings.useChromeCookies && needsCookies(item.host || '')
  // Next time the dialog opens where this file went.
  store.setSettings({ downloadFolder: target.dir })
  pendingDownloads.add(id)
  sendDownloadProgress(event, { id, percent: 0, phase: 'starting' })

  downloadQueue = downloadQueue.then(async () => {
    try {
      const onProgress = (progress) =>
        sendDownloadProgress(event, { id, phase: 'downloading', ...progress })
      const options = { dir: target.dir, name: target.stem, exact: true, cookies: withCookies, onProgress }
      const file = audio ? await downloadAudio(item.url, options) : await downloadMedia(item.url, options)
      if (!file) throw new Error('The file was not written to disk.')
      store.patch(id, (entry) => ({
        ...entry,
        savedFile: file,
        savedKind: audio ? 'audio' : 'video',
        savedAt: Date.now(),
      }))
      sendDownloadProgress(event, { id, percent: 100, phase: 'done', file })
      logLine(`saved ${audio ? 'audio' : 'video'} ${id} to ${file}`)
    } catch (error) {
      const message = String((error && error.message) || error)
      // A folder on a disconnected drive or one this account cannot write to is
      // the one failure a plain error text does not explain.
      const reason = /ENOENT|EACCES|EPERM|ENOSPC|no such file|permission denied|not available/i.test(message)
        ? 'That folder is not available. Choose another one.'
        : cleanError(error, audio ? 'Could not download that audio.' : 'Could not download that video.')
      sendDownloadProgress(event, { id, percent: 0, phase: 'error', error: reason })
    } finally {
      pendingDownloads.delete(id)
    }
  })

  return { ok: true, queued: true }
})

// The card's saved state is only worth showing while the file is really there.
ipcMain.handle('library:showSaved', (_event, id) => {
  const item = store.state().items.find((entry) => entry.id === id)
  if (!item || !item.savedFile) return { ok: false, error: 'No file has been saved for this video yet.' }
  if (!fs.existsSync(item.savedFile)) {
    store.patch(id, (entry) => ({ ...entry, savedFile: '', savedAt: 0 }))
    return { ok: false, error: 'That file is no longer where it was saved.' }
  }
  shell.showItemInFolder(item.savedFile)
  return { ok: true, path: item.savedFile }
})

ipcMain.handle('library:open', (_event, id) => {
  const item = store.state().items.find((i) => i.id === id)
  if (item) openExternalUrl(item.url)
})

ipcMain.handle('library:toggleWatched', (_event, id) => {
  const item = store.state().items.find((entry) => entry.id === id)
  if (!item) return store.state()
  return store.setWatched(id, !item.watched)
})

ipcMain.handle('library:setCategory', (_event, id, category) => {
  store.setCategory(id, category)
  return store.state()
})

ipcMain.handle('library:setFavorite', (_event, id, favorite) => {
  store.setFavorite(id, favorite)
  return store.state()
})

ipcMain.handle('library:setTitle', (_event, id, title) => {
  store.setTitle(id, title)
  return store.state()
})

ipcMain.handle('library:setProgress', (_event, id, position, duration) => {
  store.setProgress(id, position, duration)
  return { ok: true }
})

ipcMain.handle('library:setPlaybackRate', (_event, id, rate) => {
  store.setPlaybackRate(id, rate)
  return { ok: true }
})

ipcMain.handle('library:setWatched', (_event, id, watched) => store.setWatched(id, watched))

ipcMain.handle('library:reorder', (_event, id, ids) => store.reorderCollection(id, ids))

ipcMain.handle('collection:pin', (_event, id, pinned) => {
  if (pinned) store.pinCollection(id)
  else store.unpinCollection(id)
  return store.state()
})

ipcMain.handle('collection:rename', (_event, id, name) => {
  store.renameCollection(id, name)
  return store.state()
})

ipcMain.handle('collection:clear', (_event, id) => {
  store.clearCollection(id)
  return store.state()
})

ipcMain.handle('collection:add', (_event, name, color, icon) => store.addCollection(name, color, icon))

ipcMain.handle('collection:update', (_event, id, patch) => store.updateCollection(id, patch))

ipcMain.handle('collection:delete', (_event, id) => store.deleteCollection(id))

ipcMain.handle('collection:restore', (_event, undo) => store.restoreCollection(undo))

ipcMain.handle('trash:item', (_event, id) => store.trashItem(id))

ipcMain.handle('trash:many', (_event, ids) => store.trashItems(ids))

ipcMain.handle('trash:restore', (_event, id) => store.restoreItem(id))

ipcMain.handle('trash:restoreMany', (_event, ids) => store.restoreItems(ids))

ipcMain.handle('trash:empty', () => store.emptyTrash())

ipcMain.handle('library:setCategoryMany', (_event, ids, category) => store.setCategoryMany(ids, category))

/* ------------------------------------------------------- cookies, updates */

ipcMain.handle('settings:pickCookiesFile', async () => {
  let picked
  try {
    picked = await dialog.showOpenDialog(win, {
      title: 'Choose a cookies.txt file',
      buttonLabel: 'Use this file',
      properties: ['openFile'],
      filters: [
        { name: 'Netscape cookies file', extensions: ['txt'] },
        { name: 'All files', extensions: ['*'] },
      ],
    })
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
  if (picked.canceled || !picked.filePaths[0]) return { ok: false, canceled: true }

  const file = picked.filePaths[0]
  store.setSettings({ cookiesFile: file })
  setCookiesFile(file)
  // The picked file becomes the jar's starting point, so one jar carries both
  // the user's session and the cookies solved for a challenge.
  seedCookieJar(file, { force: true })
  logLine(`cookies file set to ${file}`)
  return { ok: true, path: file, name: path.basename(file), state: store.state() }
})

ipcMain.handle('settings:clearCookiesFile', () => {
  store.setSettings({ cookiesFile: '' })
  setCookiesFile('')
  return { ok: true, state: store.state() }
})

ipcMain.handle('app:openExternal', (_event, url) => {
  openExternalUrl(url)
  return { ok: true }
})

// Updates live beside the exe in an installed copy, and beside the project
// while running from source, so a local "updates" folder works in both.
function updateBaseDir() {
  return app.isPackaged ? path.dirname(process.execPath) : __dirname
}

// The address a release is built with. Baking it in is what lets a copy that
// someone else installed find updates without anything typed into Settings.
function builtInFeed() {
  return String(appInfo.updateFeed || '').trim()
}

function typedFeed() {
  return String(store.state().settings.updateFeedUrl || '').trim()
}

// An address typed in Settings wins, then the one this build shipped with. With
// neither, the updater falls back to an "updates" folder beside the app.
function activeUpdateFeed() {
  return typedFeed() || builtInFeed()
}

let availableUpdate = null
let downloadedUpdate = null

ipcMain.handle('app:updateInfo', () => ({
  version: app.getVersion(),
  feed: activeUpdateFeed(),
  builtIn: builtInFeed(),
  typed: typedFeed(),
  localFeed: updater.hasLocalFeed(updateBaseDir()),
}))

ipcMain.handle('app:checkUpdates', async () => {
  const feed = activeUpdateFeed()
  const result = await updater.checkForUpdate({
    currentVersion: app.getVersion(),
    feed,
    baseDir: updateBaseDir(),
  })

  availableUpdate = result.ok && !result.upToDate ? result : null
  downloadedUpdate = null
  logLine(result.ok ? `update check: current ${result.current}, latest ${result.latest}` : `update check failed: ${result.error}`)
  return result
})

ipcMain.handle('app:downloadUpdate', async (event) => {
  if (!availableUpdate) {
    const refreshed = await updater.checkForUpdate({
      currentVersion: app.getVersion(),
      feed: activeUpdateFeed(),
      baseDir: updateBaseDir(),
    })
    if (!refreshed.ok) return refreshed
    availableUpdate = refreshed.upToDate ? null : refreshed
  }
  if (!availableUpdate) return { ok: false, error: 'You are already on the latest version.' }

  const send = (progress) => {
    if (!event.sender.isDestroyed()) {
      event.sender.send('update:progress', {
        ...progress,
        percent: progress.total ? Math.min(100, Math.round((progress.received / progress.total) * 100)) : 0,
      })
    }
  }

  const result = await updater.downloadUpdate(availableUpdate, send)
  if (result.ok) {
    downloadedUpdate = result.file
    logLine(`update downloaded: ${result.file}`)
  } else {
    logLine(`update download failed: ${result.error}`)
  }
  return result
})

ipcMain.handle('app:installUpdate', () => {
  if (!downloadedUpdate) return { ok: false, error: 'Download the update again first.' }
  const result = updater.installUpdate(downloadedUpdate, process.execPath)
  if (!result.ok) {
    logLine(`update install failed: ${result.error}`)
    return result
  }
  logLine('update installer started')
  // The installer replaces the running exe, so this copy has to step aside.
  isQuitting = true
  setTimeout(() => app.quit(), 500)
  return { ok: true }
})

ipcMain.handle('settings:set', (_event, patch) => {
  store.setSettings(patch)
  applySettingsEffects()
  return store.state()
})

// Signed stream URLs stay valid for hours. A longer life means the background
// warm-up does not have to redo the expensive extraction every 90 minutes; a URL
// that really has gone stale already falls back to a refresh when it fails.
const STREAM_TTL = 3 * 60 * 60 * 1000
const streamCache = new Map()
const streamPending = new Map()

// A resolved link is worth remembering between launches: extraction is the slow
// part of opening a video, and a signed URL stays valid for hours. The cache is
// written beside the library and thrown away the moment anything refreshes it.
let streamFile = ''
let streamSaveTimer = null

function loadStreamCache() {
  streamFile = path.join(dataDir(), 'streams.json')
  try {
    const raw = JSON.parse(fs.readFileSync(streamFile, 'utf8'))
    const now = Date.now()
    for (const [key, entry] of Object.entries(raw || {})) {
      if (!entry || !entry.stream || !entry.stream.video) continue
      if (!entry.at || now - entry.at > STREAM_TTL) continue
      streamCache.set(key, entry)
    }
  } catch {
    /* no cache yet */
  }
}

function saveStreamCache() {
  if (!streamFile) return
  clearTimeout(streamSaveTimer)
  streamSaveTimer = setTimeout(() => {
    try {
      const recent = [...streamCache.entries()].sort((a, b) => b[1].at - a[1].at).slice(0, 200)
      fs.writeFileSync(streamFile, JSON.stringify(Object.fromEntries(recent)), 'utf8')
    } catch {
      /* a cache that cannot be written only costs a fresh lookup */
    }
  }, 1500)
}

// Bumped when the auto rendition changes: entries written under an older key
// would otherwise keep serving the previous size until they expire. The chosen
// cap is part of every auto key, so a new line-speed answer gets its own entry.
const STREAM_KEY_VERSION = 'auto720'

/* ------------------------------------------- auto quality: follows the line */

// Auto used to aim at one fixed size, which is wrong in both directions: 1080p
// stalls on a slow line, and a slow-looking default wastes a fast one. The
// starting rendition now follows the measured download speed, with each step
// asking for roughly double the bitrate it needs so the buffer stays ahead.
const AUTO_LADDER = [
  { mbps: 12, cap: 1920, label: '1080p' },
  { mbps: 5, cap: 1280, label: '720p' },
  { mbps: 2, cap: 854, label: '480p' },
  { mbps: 0, cap: 640, label: '360p' },
]
// Until the line has been measured (or when the probe fails) Auto stays at the
// size that plays everywhere without stalling.
const AUTO_FALLBACK = 1280
const AUTO_SAMPLE_TTL = 20 * 60 * 1000
// A failed probe is not retried on the next request; the CDN may simply have
// refused that one URL.
const AUTO_PROBE_GAP = 30 * 1000

let autoSample = { mbps: 0, cap: AUTO_FALLBACK, at: 0, checkedAt: 0 }
let autoProbe = null

function capForSpeed(mbps) {
  const step = AUTO_LADDER.find((entry) => mbps >= entry.mbps)
  return step ? step.cap : AUTO_FALLBACK
}

function autoMaxHeight() {
  return autoSample.cap || AUTO_FALLBACK
}

function autoQualityInfo() {
  const cap = autoMaxHeight()
  const step = AUTO_LADDER.find((entry) => entry.cap === cap)
  return {
    cap,
    label: step ? step.label : '720p',
    mbps: autoSample.mbps,
    measured: autoSample.at > 0,
  }
}

// The freshest cached stream is the cheapest thing to probe: it needs no
// extraction, and it comes from the same CDN that will serve the video.
function refreshAutoQuality(force = false) {
  if (autoProbe) return autoProbe
  const now = Date.now()
  if (!force && autoSample.at && now - autoSample.at < AUTO_SAMPLE_TTL) {
    return Promise.resolve(autoQualityInfo())
  }
  if (now - autoSample.checkedAt < AUTO_PROBE_GAP) return Promise.resolve(autoQualityInfo())

  const candidates = [...streamCache.values()]
    .sort((a, b) => b.at - a.at)
    .map((entry) => entry.stream && entry.stream.video)
    .filter(Boolean)
    .slice(0, 3)
  autoSample = { ...autoSample, checkedAt: now }
  if (!candidates.length) return Promise.resolve(autoQualityInfo())

  autoProbe = (async () => {
    for (const url of candidates) {
      // The first read of a fresh connection pays for DNS, TCP and TLS plus a
      // slow start, which on a fast line reads like a slow one. A second read
      // over the warmed path is what playback will actually get, so the faster
      // of the two decides.
      const first = await measureLine(url)
      const second = first ? await measureLine(url) : 0
      const mbps = Math.max(first, second)
      if (!mbps) continue
      const cap = capForSpeed(mbps)
      const changed = cap !== autoSample.cap
      autoSample = { mbps, cap, at: Date.now(), checkedAt: Date.now() }
      const info = autoQualityInfo()
      logLine(`speed: ${mbps} Mbps -> auto ${info.label}`)
      // The renderer re-warms the library so the next click still opens at once,
      // now at the new size.
      if (changed && win && !win.isDestroyed()) win.webContents.send('stream:autoquality', info)
      return info
    }
    return autoQualityInfo()
  })().finally(() => {
    autoProbe = null
  })

  return autoProbe
}

function streamKey(url, { combined = false, maxHeight = 0, auto = false } = {}) {
  const cap = Number(maxHeight) > 1 ? Math.round(Number(maxHeight)) : 0
  // Auto's class cap and a chosen height are different filters, so they are
  // different entries even when the number is the same.
  return STREAM_KEY_VERSION + '\n' + url + (combined ? '\ncombined' : '') + (cap ? '\n' + cap : '') + (auto ? '\nauto' : '')
}

// Every rendition of one video comes out of the same page read, so all of their
// links are cached at once. Without this a quality switch needed its own yt-dlp
// run first, which on a slow line is ten to twenty seconds in which the player
// looks like it ignored the click.
const PREWARM_TTL = 10 * 60 * 1000
const prewarmPending = new Map()
const prewarmedAt = new Map()

function prewarmStreamsFor(url) {
  const link = parseLink(url)
  if (!link) return Promise.resolve(false)
  if (Date.now() - (prewarmedAt.get(link.url) || 0) < PREWARM_TTL) return Promise.resolve(true)
  const running = prewarmPending.get(link.url)
  if (running) return running

  const task = (async () => {
    const settings = store.state().settings
    const withCookies = settings.useChromeCookies && needsCookies(link.host)
    const info = await fetchInfo(link.url, { cookies: withCookies })
    const list = qualitiesFromInfo(info)
    const target = canonicalUrl(link.url)
    const item = store.state().items.find((entry) => canonicalUrl(entry.url) === target)
    if (item && list.length) {
      // The menu and the links are learned together, so neither is asked for
      // again on the next open.
      store.patch(item.id, (entry) => ({ ...entry, qualities: list }))
      qualityCache.set(link.url, { list, at: Date.now() })
    }

    const caps = [{ cap: autoMaxHeight(), auto: true }]
    for (const entry of list) {
      const height = Number(entry.height) || Number(entry.p) || 0
      if (height > 1) caps.push({ cap: Math.round(height), auto: false })
    }
    for (const { cap, auto } of caps) {
      const key = streamKey(link.url, { maxHeight: cap, auto })
      if (streamCache.get(key)) continue
      const stream = pickStreamFromInfo(info, { maxHeight: cap, auto })
      if (!stream) continue
      streamCache.set(key, { stream, at: Date.now() })
      rememberMediaAuth(stream, link.url)
    }
    saveStreamCache()
    prewarmedAt.set(link.url, Date.now())
    return true
  })()
    .catch(() => false)
    .finally(() => prewarmPending.delete(link.url))

  prewarmPending.set(link.url, task)
  return task
}

function resolveStream(link, { refresh = false, combined = false, maxHeight = 0 } = {}) {
  // Each rendition size is cached on its own, so the progressive fallback and a
  // deliberately lower quality never overwrite the best split pair.
  // A chosen size wins; otherwise Auto asks for what the line can carry. Auto's
  // number is a class (bounding both sides), a chosen one is a real height.
  const chosen = Number(maxHeight) > 1
  const cap = chosen ? Math.round(Number(maxHeight)) : autoMaxHeight()
  const auto = !chosen
  const key = streamKey(link.url, { combined, maxHeight: cap, auto })
  const cached = streamCache.get(key)
  if (!refresh && cached && Date.now() - cached.at < STREAM_TTL) {
    rememberMediaAuth(cached.stream, link.url)
    return Promise.resolve(cached.stream)
  }

  // A warm-up already running for this link is the same work: share it.
  const running = streamPending.get(key)
  if (running) return running

  const settings = store.state().settings
  const withCookies = settings.useChromeCookies && needsCookies(link.host)

  const pending = getStreamUrl(link.url, { cookies: withCookies, combined, maxHeight: cap, auto })
    .then((stream) => {
      if (stream) {
        streamCache.set(key, { stream, at: Date.now() })
        rememberMediaAuth(stream, link.url)
        saveStreamCache()
        // Nothing cached meant nothing to probe, so measure this link once
        // playback has had the connection to itself.
        if (!autoSample.at) setTimeout(() => void refreshAutoQuality(true), 12_000)
      } else {
        streamCache.delete(key)
      }
      return stream
    })
    .catch(() => {
      streamCache.delete(key)
      return null
    })
    .finally(() => streamPending.delete(key))

  streamPending.set(key, pending)
  return pending
}

/* ----------------------------------------------------- media requests */

// A resolved stream URL can only be fetched with the cookies the extraction was
// handed; TikTok answers a bare request with 403. A <video> element cannot set
// headers, and it is not sent through the page, so the session adds them for the
// exact URLs the player is about to open.
const mediaHeaders = new Map()

function mediaKey(url) {
  try {
    const parsed = new URL(String(url))
    return parsed.origin + parsed.pathname
  } catch {
    return String(url || '')
  }
}

function rememberMediaAuth(stream, referer) {
  if (!stream || !stream.video) return
  if (mediaHeaders.size > 60) mediaHeaders.clear()
  for (const url of [stream.video, stream.audio]) {
    if (!url) continue
    let host = ''
    try {
      host = new URL(url).hostname
    } catch {
      continue
    }
    const cookie = readCookiesFor(host)
    if (!cookie && !referer) continue
    mediaHeaders.set(mediaKey(url), { cookie, referer: referer || '' })
  }
}

function setupMediaRequests() {
  try {
    session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
      const auth = mediaHeaders.get(mediaKey(details.url))
      if (!auth) {
        callback({ requestHeaders: details.requestHeaders })
        return
      }
      if (auth.cookie) details.requestHeaders.Cookie = auth.cookie
      if (auth.referer) details.requestHeaders.Referer = auth.referer
      callback({ requestHeaders: details.requestHeaders })
    })
  } catch {
    /* media that needs extra headers will simply use the retry path */
  }
}

ipcMain.handle('video:prewarm', (_event, url) => prewarmStreamsFor(url))

ipcMain.handle('app:openDataFolder', async () => {
  const folder = dataDir()
  try {
    fs.mkdirSync(folder, { recursive: true })
    await shell.openPath(folder)
    return { ok: true, path: folder }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
})

ipcMain.handle('video:streamUrl', async (_event, url, options = {}) => {
  const link = parseLink(url)
  if (!link) return null
  return resolveStream(link, {
    refresh: Boolean(options.refresh),
    combined: Boolean(options.combined),
    maxHeight: Number(options.maxHeight) || 0,
  })
})

// Listing qualities normally means re-reading the page, so the answer is kept
// in memory, stored on the library item, and shared between simultaneous asks.
const qualityCache = new Map()
const qualityPending = new Map()
const QUALITY_TTL = 10 * 60 * 1000

// What Auto will ask for right now, so the quality menu can name the size.
ipcMain.handle('video:autoQuality', () => autoQualityInfo())

ipcMain.handle('video:qualities', async (_event, url) => {
  const link = parseLink(url)
  if (!link) return []

  const cached = qualityCache.get(link.url)
  if (cached && Date.now() - cached.at < QUALITY_TTL) {
    void prewarmStreamsFor(link.url)
    return cached.list
  }

  const running = qualityPending.get(link.url)
  if (running) return running

  const task = (async () => {
    const target = canonicalUrl(link.url)
    const item = store.state().items.find((entry) => canonicalUrl(entry.url) === target)
    if (item && Array.isArray(item.qualities) && item.qualities.length) {
      qualityCache.set(link.url, { list: item.qualities, at: Date.now() })
      // The names are known but the links are not: warm them while the viewer
      // reads the menu.
      void prewarmStreamsFor(link.url)
      return item.qualities
    }

    const settings = store.state().settings
    const withCookies = settings.useChromeCookies && needsCookies(link.host)

    try {
      const list = await listQualities(link.url, { cookies: withCookies })
      qualityCache.set(link.url, { list, at: Date.now() })
      // Remember what the menu learned so the next open is instant.
      if (item && list.length) store.patch(item.id, (entry) => ({ ...entry, qualities: list }))
      return list
    } catch {
      return []
    }
  })().finally(() => qualityPending.delete(link.url))

  qualityPending.set(link.url, task)
  return task
})

// Social posts come back titled with the post's own counters — "127 shares · 8
// comments | …" — which is not the video's name. The counters, a handle glued
// to the end (the card already shows the author), and a closing run of hashtags
// are removed, and a caption long enough to be a paragraph is cut at its first
// sentence so the card reads as a title rather than a wall of text.
const TITLE_COUNTER =
  /^\s*[\d.,]+\s*[KMB]?\s*(?:shares?|comments?|views?|plays?|likes?|reactions?|followers?)\s*(?:[·•|]\s*)?/i
const TITLE_SPECIAL = /[.*+?^${}()|[\]\\]/g

function tidyTitle(raw, author) {
  let title = String(raw || '').trim()
  if (!title) return ''

  // One caption can be preceded by several counters.
  for (let round = 0; round < 4; round++) {
    const next = title.replace(TITLE_COUNTER, '')
    if (next === title) break
    title = next
  }

  const handle = String(author || '').trim()
  if (handle.length > 1) {
    const escaped = handle.replace(TITLE_SPECIAL, '\\$&')
    title = title.replace(new RegExp('\\s*[|·•]\\s*' + escaped + '\\s*$', 'i'), '')
  }

  title = title.replace(/\s*[|·•]\s*(YouTube|TikTok|Facebook|Instagram|X|Twitter|Vimeo)\s*$/i, '')
  title = title.replace(/(?:\s*#[\p{L}\p{N}_]+)+\s*$/u, '')
  title = title
    .replace(/^[\s|·•]+/, '')
    .replace(/[\s|·•]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  if (!title) return ''

  if (title.length > 110) {
    const stop = title.slice(0, 150).search(/[.!?](?=\s|$)/)
    title = stop >= 25 ? title.slice(0, stop + 1) : title.slice(0, 110).replace(/\s+\S*$/, '') + '…'
  }
  // Captions often leave a space in front of their full stop.
  return title.replace(/\s+([.!?])/g, '$1').trim()
}

function cleanTitle(raw, info) {
  const author = String((info && (info.uploader || info.channel || info.creator)) || '').trim()
  let title = String(raw || '').trim()
  if (/^Video by /i.test(title) && info && info.description) {
    const firstLine = String(info.description).trim().split(/\n/)[0].trim()
    if (firstLine && firstLine.length > title.length) title = firstLine
  }
  if (!title) {
    const desc = String(info && info.description ? info.description : '').trim()
    if (desc) title = desc.split(/\n/)[0].trim()
  }
  return tidyTitle(title, author) || String(raw || '').trim()
}

const TRACKING_PARAM =
  /^(utm_\w+|fbclid|gclid|dclid|msclkid|igsh|igshid|mibextid|si|t|feature|ref|refsrc|share_url|_rdr)$/i

function canonicalUrl(value) {
  const link = parseLink(value)
  if (!link) return ''
  try {
    const url = new URL(link.url)
    url.hash = ''
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAM.test(key)) url.searchParams.delete(key)
    }
    return url.toString().replace(/\/$/, '')
  } catch {
    return link.url
  }
}

// A link that reads fine but carries no video is the one failure that can be
// named exactly, so it gets its own sentence instead of a generic one.
const NOT_A_VIDEO = 'That link is not a video. Paste the address of a single video.'

function looksLikeVideoInfo(info) {
  if (!info || typeof info !== 'object') return false
  if (info._type === 'playlist' || info._type === 'multi_video') return false
  if (Array.isArray(info.formats) && info.formats.length) return true
  if (info.url || info.ext) return true
  return Boolean(info.title) && Number(info.duration) > 0
}

function cleanError(err, fallback = 'Something went wrong.') {
  const raw = String((err && err.message) || err || 'Something went wrong.')
  if (/FFMPEG_MISSING/i.test(raw)) {
    return 'Saving an MP3 needs ffmpeg on this PC. Install ffmpeg and reopen Later, or download the video instead.'
  }
  if (/ENOENT|not found on this PC/i.test(raw)) return 'yt-dlp was not found on this PC.'
  if (/TIMED_OUT|took too long/i.test(raw)) {
    return 'That link took too long to read. Check it is a single video link and try again.'
  }
  if (/Failed to decrypt|DPAPI|encrypted.*cookies?|could not (?:copy|open|find|read) .*cookies? database/i.test(raw)) {
    return "Couldn't read your browser's cookies. Try a different browser profile, or leave Browser cookies off."
  }
  if (/Sign in to confirm|not a bot|bot check/i.test(raw)) {
    return 'This site wants a sign-in check. Turn on "Browser cookies" in the bottom left and try again.'
  }
  if (/age.?restrict|confirm your age|inappropriate for some users/i.test(raw)) {
    return 'This video is age-restricted. Turn on "Browser cookies" in the bottom left and try again.'
  }
  if (/login required|log in|logged.in|authentication|cookies/i.test(raw)) {
    return 'This site needs a logged-in session. Turn on "Browser cookies" in the bottom left and try again.'
  }
  if (/rate-limit|too many requests|\b429\b/i.test(raw)) {
    return 'The site is rate-limiting requests. Wait a minute and try again.'
  }
  // A page that exists without a video on it is what most wrong pastes turn out
  // to be, so it gets the sentence the viewer can act on.
  if (/Unsupported URL|no video|not a video|no formats? found/i.test(raw)) return NOT_A_VIDEO
  if (/Cannot parse data|could not (?:find|extract)|Unable to extract/i.test(raw)) {
    return "This link couldn't be read. The post may be private, or the site changed."
  }
  if (/Private|unavailable|removed|deleted|\b404\b|not available/i.test(raw)) {
    return 'This video is private or unavailable.'
  }
  if (/getaddrinfo|ENOTFOUND|EAI_AGAIN|network|connection|timed? ?out|timeout/i.test(raw)) {
    return "Couldn't reach that site. Check your connection and try again."
  }
  const last = raw.split('\n').filter(Boolean).slice(-1)[0].replace(/^ERROR:\s*/i, '').slice(0, 240)
  return last || fallback
}
