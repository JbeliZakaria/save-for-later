// The website version of Save for Later.
//
// The browser cannot run yt-dlp, so this small Node server does the reading and
// the downloading, and `renderer/` - the exact same screen the desktop app uses -
// is served to the visitor. A visitor's library stays in their own browser; the
// server only fetches pages, covers, playable links and finished files, so two
// people using the site never see each other's videos.
//
//   node web/server.js            (http://127.0.0.1:8787)
//   PORT=8080 HOST=0.0.0.0 node web/server.js
//
// It needs no npm packages: yt-dlp and ffmpeg are found the same way the app
// finds them (resources/bin, ./bin, or PATH).

const http = require('node:http')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')

const ytdlp = require('../src/ytdlp')
const { categorize } = require('../src/categories')
const { cleanTitle } = require('../src/store')

const ROOT = path.join(__dirname, '..')
const RENDERER = path.join(ROOT, 'renderer')
const ASSETS = path.join(ROOT, 'assets')
const CACHE = path.join(__dirname, '.cache')
const THUMBS = path.join(CACHE, 'thumbs')
const FILES = path.join(CACHE, 'files')

const PORT = Number(process.env.PORT) || 8787
// Loopback by default so a local run cannot be reached from the network; a
// hosted copy sets HOST=0.0.0.0.
const HOST = process.env.HOST || '127.0.0.1'

// An optional Netscape cookies.txt on the server, for the sites that answer a
// bare request with 403. Never sent to the browser.
if (process.env.LATER_COOKIES && fs.existsSync(process.env.LATER_COOKIES)) {
  ytdlp.setCookiesFile(process.env.LATER_COOKIES)
}
const useCookies = () => Boolean(process.env.LATER_COOKIES)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
}

function log(...args) {
  console.log(new Date().toISOString(), ...args)
}

function json(res, value, status = 200) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

function fail(res, error, status = 400) {
  json(res, { ok: false, error: String(error || 'Something went wrong.') }, status)
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('That request was too large.'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {})
      } catch {
        reject(new Error('That request was not valid JSON.'))
      }
    })
    req.on('error', reject)
  })
}

function hash(value) {
  return crypto.createHash('sha1').update(String(value)).digest('hex')
}

// A cheap guard on the addresses this server will fetch on a visitor's behalf,
// so it is not a way to reach a machine on the host's private network.
function publicLink(input) {
  const link = ytdlp.parseLink(input)
  if (!link) return null
  let host = ''
  try {
    host = new URL(link.url).hostname.toLowerCase()
  } catch {
    return null
  }
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^0\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === '[::1]' ||
    host === '::1'
  ) {
    return null
  }
  return link
}

/* ------------------------------------------------------------ static files */

async function sendFile(res, file, { download = '' } = {}) {
  let stat
  try {
    stat = await fsp.stat(file)
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('Not found')
    return
  }
  if (!stat.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('Not found')
    return
  }
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'
  const headers = {
    'Content-Type': type,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
  }
  if (download) {
    headers['Content-Disposition'] =
      "attachment; filename*=UTF-8''" + encodeURIComponent(download)
  } else {
    // The shell is replaced on every release; the cover cache never changes.
    headers['Cache-Control'] = /\.(woff2|ico|png|jpe?g|webp)$/i.test(file)
      ? 'public, max-age=604800'
      : 'no-cache'
  }
  res.writeHead(200, headers)
  fs.createReadStream(file).pipe(res)
}

// The page is the app's own, with two scripts added: the bridge that answers
// window.later over HTTP, and a small patch for the parts of the desktop shell
// that have no meaning in a browser.
async function sendShell(res) {
  let html = await fsp.readFile(path.join(RENDERER, 'index.html'), 'utf8')
  // The sidebar needs its collections on the very first paint, so they arrive as
  // a script beside the page (the page's own policy allows no inline script).
  html = html.replace(
    '<script src="app.js"></script>',
    '<script src="/web/categories.js"></script>\n    <script src="/web/bridge.js"></script>\n    <script src="app.js"></script>\n    <script src="/web/after.js"></script>'
  )
  // Icons are loaded from ../assets beside the page in the app; on the web they
  // are served from /assets.
  html = html.replace(/\.\.\/assets\//g, '/assets/')
  res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' })
  res.end(html)
}

/* ------------------------------------------------------------------ covers */

async function cover(req, res) {
  const url = new URL(req.url, 'http://localhost').searchParams.get('u') || ''
  const link = publicLink(url)
  if (!link) {
    res.writeHead(404)
    res.end()
    return
  }
  const id = hash(link.url)
  let name = ''
  try {
    name = (await fsp.readdir(THUMBS)).find((entry) => entry.startsWith(id + '.')) || ''
  } catch {
    /* nothing cached yet */
  }
  if (!name) {
    try {
      const info = await ytdlp.fetchInfo(link.url, { cookies: useCookies() })
      const file = await ytdlp.downloadThumb(info, {
        dir: THUMBS,
        id,
        url: link.url,
        cookies: useCookies(),
      })
      name = path.basename(file || '')
    } catch {
      name = ''
    }
  }
  if (!name) {
    res.writeHead(404)
    res.end()
    return
  }
  await sendFile(res, path.join(THUMBS, name))
}

/* ------------------------------------------------------------------ saving */

// Same shape as the desktop item, so the library screen needs no changes.
async function add(req, res) {
  const body = await readBody(req)
  const link = publicLink(body.url)
  if (!link) return fail(res, 'Not a link.')

  try {
    const info = await ytdlp.fetchInfo(link.url, { cookies: useCookies() })

    // A channel, a profile or a search page loads fine but has nothing to play.
    const isPlaylist = info && (info._type === 'playlist' || Array.isArray(info.entries))
    const hasMedia = info && (Array.isArray(info.formats) ? info.formats.length > 0 : Boolean(info.ext))
    if (!info || isPlaylist || !hasMedia) {
      return fail(res, 'That link is a page, not a single video. Open the video itself and copy its link.')
    }

    const rawTitle = info.fulltitle || info.title || info.original_title || info.alt_title || info.track || ''
    const item = {
      id: (body.id || '') || crypto.randomUUID(),
      url: info.webpage_url || link.url,
      platform: link.platform,
      host: link.host,
      title: cleanTitle(rawTitle, info) || 'Untitled',
      author: (info.uploader || info.channel || info.creator || '').trim(),
      duration: Number(info.duration) || 0,
      addedAt: Date.now(),
      thumb: '',
      watched: false,
      favorite: false,
    }
    item.category = categorize(item.title, item.author, info.description)

    const qualities = ytdlp.qualitiesFromInfo(info)
    if (qualities.length) item.qualities = qualities

    // The cover is fetched once and kept by the server, so it comes back after a
    // reload without reading the page again.
    const id = hash(item.url)
    item.thumb = '/api/thumb?u=' + encodeURIComponent(item.url)
    try {
      await ytdlp.downloadThumb(info, { dir: THUMBS, id, url: item.url, cookies: useCookies() })
    } catch {
      // A missing cover is not fatal; the card falls back to its placeholder.
      item.thumb = ''
    }

    json(res, { ok: true, item })
  } catch (error) {
    fail(res, error && error.message ? error.message : error)
  }
}

async function qualities(req, res) {
  const url = new URL(req.url, 'http://localhost').searchParams.get('u') || ''
  const link = publicLink(url)
  if (!link) return fail(res, 'Not a link.')
  try {
    const info = await ytdlp.fetchInfo(link.url, { cookies: useCookies() })
    json(res, ytdlp.qualitiesFromInfo(info))
  } catch {
    json(res, [])
  }
}

/* ------------------------------------------------------- playing, not saving */

// The page is played from a link the server resolves, and the bytes are relayed
// for it: TikTok and Instagram only answer with the session headers yt-dlp was
// handed, and a <video> element cannot set those itself.
const mediaTokens = new Map()

function rememberMedia(url, referer) {
  const token = crypto.randomBytes(9).toString('base64url')
  let host = ''
  try {
    host = new URL(url).hostname
  } catch {
    host = ''
  }
  mediaTokens.set(token, {
    url,
    referer: referer || '',
    cookie: host ? ytdlp.readCookiesFor(host) : '',
    at: Date.now(),
  })
  // Tokens are short-lived: they belong to one playback, not to a library.
  if (mediaTokens.size > 400) {
    const cutoff = Date.now() - 3 * 60 * 60 * 1000
    for (const [key, value] of mediaTokens) if (value.at < cutoff) mediaTokens.delete(key)
  }
  return '/api/media?t=' + token
}

async function stream(req, res) {
  const params = new URL(req.url, 'http://localhost').searchParams
  const link = publicLink(params.get('u') || '')
  if (!link) return fail(res, 'Not a link.')
  const height = Number(params.get('h')) || 0
  const chosen = height > 1

  try {
    const streamUrls = await ytdlp.getStreamUrl(link.url, {
      cookies: useCookies(),
      combined: false,
      maxHeight: chosen ? Math.round(height) : 0,
      auto: !chosen,
    })
    if (!streamUrls || !streamUrls.video) return json(res, null)
    json(res, {
      video: rememberMedia(streamUrls.video, link.url),
      audio: streamUrls.audio ? rememberMedia(streamUrls.audio, link.url) : '',
    })
  } catch {
    json(res, null)
  }
}

async function media(req, res) {
  const token = new URL(req.url, 'http://localhost').searchParams.get('t') || ''
  const entry = mediaTokens.get(token)
  if (!entry) {
    res.writeHead(404)
    res.end()
    return
  }
  const headers = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
  if (entry.referer) headers.Referer = entry.referer
  if (entry.cookie) headers.Cookie = entry.cookie
  if (req.headers.range) headers.Range = req.headers.range

  let upstream
  try {
    upstream = await fetch(entry.url, { headers, redirect: 'follow' })
  } catch {
    res.writeHead(502)
    res.end()
    return
  }
  if (!upstream.ok || !upstream.body) {
    res.writeHead(upstream.status === 416 ? 416 : 502)
    res.end()
    return
  }
  const pass = {
    'Content-Type': upstream.headers.get('content-type') || 'video/mp4',
    'Accept-Ranges': upstream.headers.get('accept-ranges') || 'bytes',
  }
  for (const name of ['content-length', 'content-range']) {
    const value = upstream.headers.get(name)
    if (value) pass[name.replace(/(^|-)([a-z])/g, (_m, dash, letter) => dash + letter.toUpperCase())] = value
  }
  res.writeHead(upstream.status, pass)
  for await (const chunk of upstream.body) res.write(chunk)
  res.end()
}

/* ---------------------------------------------------------------- downloads */

// A visitor clicking Download gets the browser's own save dialog, which is the
// web's version of the app's Save-As box. The file is built here first so it can
// be named and converted (an MP3 needs ffmpeg), then handed over in one piece.
const jobs = new Map()
const listeners = new Set()

function broadcast(message) {
  const line = 'data: ' + JSON.stringify(message) + '\n\n'
  for (const res of listeners) {
    try {
      res.write(line)
    } catch {
      listeners.delete(res)
    }
  }
}

async function download(req, res) {
  const body = await readBody(req)
  const link = publicLink(body.url)
  if (!link) return fail(res, 'Not a link.')
  const kind = body.kind === 'audio' ? 'audio' : 'video'
  const name = ytdlp.safeFileName(body.title || 'video') || 'video'
  const id = hash(link.url + '|' + kind)

  const existing = jobs.get(id)
  // Clicking twice while a file is being built joins the same job.
  if (existing && existing.phase !== 'error' && existing.phase !== 'done') {
    return json(res, { ok: true, job: id, phase: existing.phase })
  }

  const dir = path.join(FILES, id)
  await fsp.mkdir(dir, { recursive: true })
  await fsp.rm(path.join(dir, kind === 'audio' ? name + '.mp3' : name + '.mp4'), { force: true }).catch(() => {})

  const job = { id, kind, phase: 'starting', percent: 0, file: '', error: '' }
  jobs.set(id, job)
  json(res, { ok: true, job: id, phase: job.phase })

  const options = {
    dir,
    name,
    cookies: useCookies(),
    onProgress: (progress) => {
      job.phase = 'downloading'
      job.percent = Number(progress && progress.percent) || 0
      broadcast({ id, phase: job.phase, percent: job.percent })
    },
  }

  try {
    const file =
      job.kind === 'audio'
        ? await ytdlp.downloadAudio(link.url, options)
        : await ytdlp.downloadMedia(link.url, options)
    if (!file) throw new Error('The file was not written.')
    job.file = file
    job.phase = 'done'
    job.percent = 100
    broadcast({ id, phase: 'done', percent: 100 })
    log('built', job.kind, 'for', link.url)
  } catch (error) {
    job.phase = 'error'
    job.percent = 0
    job.error = String((error && error.message) || error)
    broadcast({ id, phase: 'error', percent: 0, error: job.error })
    log('download failed:', job.error)
  }
}

async function sendDownload(req, res) {
  const id = new URL(req.url, 'http://localhost').searchParams.get('job') || ''
  const job = jobs.get(id)
  if (!job || job.phase !== 'done' || !job.file) {
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('That file is not ready.')
    return
  }
  const want = ytdlp.safeFileName(new URL(req.url, 'http://localhost').searchParams.get('name') || '') || ''
  const name = (want || path.basename(job.file)).replace(/[\\/:*?"<>|]/g, '')
  await sendFile(res, job.file, { download: name })
}

function events(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })
  res.write(': ready\n\n')
  listeners.add(res)
  const beat = setInterval(() => {
    try {
      res.write(': keep-alive\n\n')
    } catch {
      /* the tab went away */
    }
  }, 25_000)
  req.on('close', () => {
    clearInterval(beat)
    listeners.delete(res)
  })
}

/* -------------------------------------------------------------- collections */

// The built-in collections come from the app's classifier, so a new save is put
// in the same group the desktop app would have chosen.
function categoryList() {
  const { CATEGORIES } = require('../src/categories')
  return CATEGORIES.map(({ id, label, color, icon, hue }) => ({ id, label, color, icon, hue }))
}

async function categories(_req, res) {
  json(res, categoryList())
}

// Served as a script so the sidebar has its collections before the first paint.
function categoriesScript(_req, res) {
  const body = 'window.__laterCategories = ' + JSON.stringify(categoryList())
  res.writeHead(200, {
    'Content-Type': 'text/javascript; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

// The app checks this to know whether its reader is usable, so the answer comes
// from the server that actually holds yt-dlp.
async function info(_req, res) {
  json(res, {
    ytdlp: await ytdlp.probeYtdlp(),
    version: '1.0.0 (web)',
    dataDir: '',
    logFile: '',
    downloadFolder: '',
  })
}

/* ------------------------------------------------------------------- server */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const route = url.pathname

  try {
    if (route === '/' || route === '/index.html') return await sendShell(res)
    if (route === '/web/bridge.js') return await sendFile(res, path.join(__dirname, 'bridge.js'))
    if (route === '/web/after.js') return await sendFile(res, path.join(__dirname, 'after.js'))
    if (route === '/web/categories.js') return categoriesScript(req, res)
    if (route.startsWith('/web/')) return await sendFile(res, path.join(__dirname, route.slice(5)))
    if (route.startsWith('/assets/')) {
      return await sendFile(res, path.join(ASSETS, route.slice(8)))
    }
    if (route === '/favicon.ico') return await sendFile(res, path.join(ASSETS, 'favicon.ico'))

    if (route === '/api/add' && req.method === 'POST') return await add(req, res)
    if (route === '/api/thumb') return await cover(req, res)
    if (route === '/api/qualities') return await qualities(req, res)
    if (route === '/api/stream') return await stream(req, res)
    if (route === '/api/media') return await media(req, res)
    if (route === '/api/download' && req.method === 'POST') return await download(req, res)
    if (route === '/api/file') return await sendDownload(req, res)
    if (route === '/api/events') return events(req, res)
    if (route === '/api/categories') return await categories(req, res)
    if (route === '/api/info') return await info(req, res)
    if (route === '/api/health') return json(res, { ok: true })

    // Everything else is the app's own folder.
    const file = path.join(RENDERER, route.slice(1))
    if (file.startsWith(RENDERER)) return await sendFile(res, file)

    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('Not found')
  } catch (error) {
    log('request failed:', route, String((error && error.message) || error))
    if (!res.headersSent) fail(res, 'The server could not finish that request.', 500)
    else res.end()
  }
})

async function start() {
  for (const dir of [CACHE, THUMBS, FILES]) await fsp.mkdir(dir, { recursive: true })
  // Files belong to the visitor who asked for them, not to the server's disk.
  await fsp.rm(FILES, { recursive: true, force: true }).catch(() => {})
  await fsp.mkdir(FILES, { recursive: true })

  server.listen(PORT, HOST, () => {
    log(`Save for Later web app on http://${HOST}:${PORT}`)
    log('yt-dlp:', ytdlp.findBin() || 'not found')
  })
}

start()
