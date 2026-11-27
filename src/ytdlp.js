const { spawn } = require('node:child_process')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const PLATFORMS = [
  [/(^|\.)tiktok\.com$/, 'TikTok'],
  [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)facebook\.com$|(^|\.)fb\.watch$/, 'Facebook'],
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, 'YouTube'],
  [/(^|\.)x\.com$|(^|\.)twitter\.com$/, 'X'],
  [/(^|\.)vimeo\.com$/, 'Vimeo'],
  [/(^|\.)reddit\.com$/, 'Reddit'],
  [/(^|\.)twitch\.tv$/, 'Twitch'],
  [/(^|\.)dailymotion\.com$/, 'Dailymotion'],
]

let cachedBin = null
// A folder the app may write to, holding a yt-dlp it downloaded itself. It is
// preferred over the copy that shipped inside the app install.
let preferredBinDir = ''
// A Netscape cookies.txt exported by the user. When set it is passed to every
// yt-dlp call, which fixes Instagram/Facebook links on PCs where the browser's
// cookie database cannot be decrypted.
let cookiesFile = ''
// yt-dlp's own cookie jar. TikTok (and a few other sites) hand out media URLs
// that only answer the cookies from the extraction that produced them, and
// Chromium cannot send those on its own, so the jar is kept beside the library
// and read back for the player.
let cookieJar = ''

function setCookiesFile(file) {
  cookiesFile = file && fs.existsSync(file) ? file : ''
  return cookiesFile
}

function setCookieJar(file) {
  cookieJar = file || ''
  if (!cookieJar) return ''
  try {
    fs.mkdirSync(path.dirname(cookieJar), { recursive: true })
  } catch {
    /* a jar that cannot be written just means no saved cookies */
  }
  return cookieJar
}

// A cookies.txt the user exported is copied into the jar, so one file holds
// both their session and whatever yt-dlp solves for a challenge.
function seedCookieJar(source, { force = false } = {}) {
  if (!cookieJar || !source || !fs.existsSync(source)) return false
  try {
    if (!force && fs.existsSync(cookieJar)) {
      if (fs.statSync(source).mtimeMs <= fs.statSync(cookieJar).mtimeMs) return false
    }
    fs.mkdirSync(path.dirname(cookieJar), { recursive: true })
    fs.copyFileSync(source, cookieJar)
    return true
  } catch {
    return false
  }
}

function addCookieArgs(args) {
  if (cookieJar) args.push('--cookies', cookieJar)
  else if (cookiesFile && fs.existsSync(cookiesFile)) args.push('--cookies', cookiesFile)
  return args
}

// The cookie header for a media host, taken from the jar.
function readCookiesFor(host) {
  if (!cookieJar || !host) return ''
  let text = ''
  try {
    text = fs.readFileSync(cookieJar, 'utf8')
  } catch {
    return ''
  }

  const target = String(host).toLowerCase()
  const now = Math.floor(Date.now() / 1000)
  const pairs = []

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\r$/, '')
    if (!line || (line.startsWith('#') && !line.startsWith('#HttpOnly_'))) continue
    const parts = line.replace(/^#HttpOnly_/, '').split('\t')
    if (parts.length < 7) continue
    const domain = parts[0].replace(/^\./, '').toLowerCase()
    if (!domain) continue
    if (target !== domain && !target.endsWith('.' + domain)) continue
    const expires = Number(parts[4]) || 0
    if (expires && expires < now) continue
    if (parts[5]) pairs.push(parts[5] + '=' + parts[6])
  }

  return pairs.join('; ')
}

function findBin() {
  if (cachedBin) return cachedBin

  const names = process.platform === 'win32' ? ['yt-dlp.exe', 'yt-dlp.cmd', 'yt-dlp.bat'] : ['yt-dlp']
  const candidates = []

  // An explicit override still wins, for testing a newer build.
  const override = process.env.LATER_YTDLP
  if (override) candidates.push(override)

  // An up-to-date copy the app downloaded for itself wins over the one that
  // shipped with the install, which can only ever be as new as its build.
  if (preferredBinDir) for (const name of names) candidates.push(path.join(preferredBinDir, name))

  // The copy that ships with the app: resources/bin once packaged, ./bin when
  // running from source. This is what lets a fresh download work with no
  // system-wide yt-dlp installed.
  const bundledDirs = []
  if (process.resourcesPath) bundledDirs.push(path.join(process.resourcesPath, 'bin'))
  bundledDirs.push(path.join(__dirname, '..', 'bin'))
  for (const dir of bundledDirs) {
    for (const name of names) candidates.push(path.join(dir, name))
  }

  // Only then fall back to whatever is on the PATH.
  for (const dir of String(process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    for (const name of names) candidates.push(path.join(dir, name))
  }

  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) return (cachedBin = candidate)
    } catch {
      /* keep looking */
    }
  }

  return (cachedBin = process.platform === 'win32' ? 'yt-dlp' : 'yt-dlp')
}

// Joining the best picture and the best sound into one file needs ffmpeg, and so
// does writing an MP3. A copy ships in bin/ next to yt-dlp, so this works on a
// PC with nothing installed; LATER_FFMPEG and the PATH are only fallbacks for
// testing a different build.
let cachedFfmpeg = null
function findFfmpeg() {
  if (cachedFfmpeg !== null) return cachedFfmpeg

  const names = process.platform === 'win32' ? ['ffmpeg.exe'] : ['ffmpeg']
  const candidates = []

  if (process.env.LATER_FFMPEG) candidates.push(process.env.LATER_FFMPEG)

  const dirs = []
  if (process.resourcesPath) dirs.push(path.join(process.resourcesPath, 'bin'))
  dirs.push(path.join(__dirname, '..', 'bin'))
  for (const dir of dirs) for (const name of names) candidates.push(path.join(dir, name))

  for (const dir of String(process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    for (const name of names) candidates.push(path.join(dir, name))
  }

  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) return (cachedFfmpeg = candidate)
    } catch {
      /* keep looking */
    }
  }

  return (cachedFfmpeg = '')
}

function run(args, { timeout = 90_000 } = {}) {
  const bin = findBin()
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true, timeout })
    let out = ''
    let err = ''
    let settled = false
    let deadline = null

    const finish = (error, value) => {
      if (settled) return
      settled = true
      clearTimeout(deadline)
      if (error) reject(error)
      else resolve(value)
    }

    // A reader killed on Windows can leave its close event never firing, and a
    // save waiting on it would spin for ever. This deadline is what guarantees
    // the app always gets an answer, so no card is left loading.
    deadline = setTimeout(() => {
      try {
        child.kill('SIGKILL')
      } catch {
        /* already gone */
      }
      finish(new Error('TIMED_OUT'))
    }, timeout + 4000)

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    child.on('error', (e) => finish(e))
    child.on('close', (code) => {
      if (code === 0) finish(null, out)
      else finish(new Error(err.trim() || `yt-dlp exited with code ${code}`))
    })
  })
}

async function probeYtdlp() {
  const bin = findBin()

  // Starting yt-dlp costs about a second, so a binary we can already see on
  // disk is proof enough. Only a bare fallback name needs a real invocation.
  if (path.isAbsolute(bin) && fs.existsSync(bin)) {
    return { ok: true, path: bin, version: '' }
  }

  try {
    const version = (await run(['--version'], { timeout: 12_000 })).trim()
    return { ok: true, path: bin, version }
  } catch (err) {
    return { ok: false, path: bin, error: String(err.message || err) }
  }
}

function parseLink(input) {
  try {
    let raw = String(input || '').trim()
    if (!raw) return null
    if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw.replace(/^\/+/, '')
    const url = new URL(raw)
    if (!/^https?:$/.test(url.protocol)) return null
    const host = url.hostname.replace(/^www\./i, '').toLowerCase()
    const match = PLATFORMS.find(([re]) => re.test(host))
    return {
      url: url.toString(),
      host,
      platform: match ? match[1] : host,
    }
  } catch {
    return null
  }
}

function needsCookies(host) {
  return /(^|\.)(instagram|facebook)\.com$|(^|\.)fb\.watch$/.test(String(host || ''))
}

// Cookie extraction is the slow part of a save: each browser costs a second or
// two, and recent Chrome and Edge builds encrypt their cookie store in a way
// yt-dlp cannot read. A browser that fails for that reason is skipped for the
// rest of the session, and the browser that worked last is tried first.
const COOKIE_BROWSERS = ['chrome', 'edge', 'firefox']
const unusableCookieBrowsers = new Set()
let preferredCookieBrowser = null

function cookieBrowserOrder() {
  const order = []
  if (preferredCookieBrowser) order.push(preferredCookieBrowser)
  for (const browser of COOKIE_BROWSERS) {
    if (browser !== preferredCookieBrowser && !unusableCookieBrowsers.has(browser)) order.push(browser)
  }
  return order
}

const COOKIE_STORE_PROBLEM =
  /Failed to decrypt|DPAPI|encrypted|could not (?:copy|open|find|read) .*cookies? database|unable to (?:read|extract|decrypt|copy).*cookies?|permission denied/i

function rememberCookieBrowser(browser, ok, message) {
  if (!browser) return
  if (ok) {
    preferredCookieBrowser = browser
    unusableCookieBrowsers.delete(browser)
    return
  }
  if (!COOKIE_STORE_PROBLEM.test(String(message || ''))) return
  unusableCookieBrowsers.add(browser)
  if (preferredCookieBrowser === browser) preferredCookieBrowser = null
}

function stripAnsi(s) {
  return String(s).replace(/\u001b\[[0-9;]*m/g, '')
}

async function fetchInfo(url, { cookies = false } = {}) {
  const base = [
    '--dump-single-json',
    '--no-playlist',
    '--no-warnings',
    '--no-progress',
    '--skip-download',
    '--socket-timeout',
    '20',
    '--retries',
    '2',
  ]

  // Public links resolve fine without cookies, and not touching a browser store
  // saves several seconds. Only a failed public attempt falls back to a session.
  const attempts = cookies ? [null, ...cookieBrowserOrder()] : [null]
  const errors = []

  for (const browser of attempts) {
    const args = [...base]
    addCookieArgs(args)
    if (browser) args.push('--cookies-from-browser', browser)
    args.push('--', url)
    try {
      // A page should never take longer than a minute to read, even slowly.
      const info = JSON.parse(await run(args, { timeout: 40_000 }))
      rememberCookieBrowser(browser, true)
      // Used so the thumbnail fallback can reuse the browser that just worked.
      Object.defineProperty(info, '__cookieBrowser', { value: browser, enumerable: false })
      return info
    } catch (err) {
      const message = stripAnsi((err && err.message) || err)
      rememberCookieBrowser(browser, false, message)
      errors.push({ message, browser })
    }
  }

  // A browser-store problem explains why the fallback failed, not why the link
  // did. Keep the first error that is about the link itself.
  const meaningful = errors.find((e) => !COOKIE_STORE_PROBLEM.test(e.message)) || errors[0]
  const message = meaningful
    ? meaningful.message
    : 'Could not read that link.'
  throw new Error(message)
}

// Every cover the page offers, best first. A still frame wins over an animated
// one: TikTok advertises a "dynamic cover", and one quietly moving card in a
// library of stills reads as a bug.
function pickThumbnailCandidates(info) {
  const seen = new Set()
  const list = []
  const push = (url, width, height, id) => {
    if (!url || seen.has(url)) return
    seen.add(url)
    list.push({
      url,
      width: Number(width) || 0,
      height: Number(height) || 0,
      animated: /dynamic|anim/i.test(String(id || '')),
    })
  }

  if (Array.isArray(info.thumbnails)) {
    for (const t of info.thumbnails) if (t && t.url) push(t.url, t.width, t.height, t.id)
  }
  if (info.thumbnail) push(info.thumbnail, 0, 0, 'thumbnail')

  const still = list.filter((entry) => !entry.animated)
  const pool = still.length ? still : list
  const sized = pool.filter((t) => t.width && t.height)
  if (!sized.length) return pool.map((t) => t.url)

  // Prefer a genuinely vertical (9:16-ish) cover, then the biggest pixels.
  const vertical = sized.filter((t) => Math.abs(t.width / t.height - 9 / 16) < 0.06)
  return (vertical.length ? vertical : sized)
    .sort((a, b) => b.width * b.height - a.width * a.height)
    .map((t) => t.url)
}

function pickThumbnail(info) {
  const candidates = pickThumbnailCandidates(info)
  return candidates.length ? candidates[0] : null
}

// TikTok (and a few others) offer an animated WebP as a cover.
function isAnimatedWebp(buf) {
  if (!buf || buf.length < 21) return false
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') return false
  return buf.includes('ANIM')
}

function thumbIsAnimated(file) {
  try {
    return isAnimatedWebp(fs.readFileSync(file))
  } catch {
    return false
  }
}

const EXT_BY_TYPE = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
}

async function download(url, fileBase) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'image/avif,image/webp,image/*,*/*;q=0.8' },
    redirect: 'follow',
  })
  if (!res.ok) throw new Error(`thumbnail request failed: ${res.status}`)
  const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  const ext = EXT_BY_TYPE[type] || '.jpg'
  const file = fileBase + ext
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length < 512) throw new Error('thumbnail was empty')
  if (isAnimatedWebp(buf)) throw new Error('thumbnail is animated')
  await fsp.writeFile(file, buf)
  return file
}

async function downloadThumb(info, { dir, id, cookies = false, url }) {
  await fsp.mkdir(dir, { recursive: true })
  const fileBase = path.join(dir, id)

  for (const candidate of pickThumbnailCandidates(info).slice(0, 4)) {
    try {
      return await download(candidate, fileBase)
    } catch {
      /* try the next cover */
    }
  }

  const target = url || info.webpage_url || info.original_url
  if (!target) throw new Error('no thumbnail found')

  const args = [
    '--skip-download',
    '--write-thumbnail',
    '--no-warnings',
    '--no-progress',
    '-o',
    path.join(dir, `${id}.%(ext)s`),
  ]
  const browser =
    typeof cookies === 'string' ? cookies : cookies ? preferredCookieBrowser || cookieBrowserOrder()[0] : null
  addCookieArgs(args)
  if (browser) args.push('--cookies-from-browser', browser)
  args.push('--', target)

  await run(args, { timeout: 120_000 })

  const found = (await fsp.readdir(dir)).find((name) => name.startsWith(id + '.'))
  if (!found) throw new Error('no thumbnail found')
  return path.join(dir, found)
}

// Extraction failures that a second try usually fixes: YouTube occasionally
// answers the first request from a cold process with a 403, a rate-limit or a
// dropped socket, and the same request works moments later.
const TRANSIENT_STREAM_ERROR =
  /timed? ?out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|socket|network|temporarily|try again|unable to download|HTTP Error (?:4\d\d|5\d\d)|\b429\b|not a bot|Sign in to confirm/i

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Sites serve their best picture as a video-only DASH stream, which a plain
// <video> element cannot play on its own. Ask for that video plus the best
// separate audio track; the renderer plays the two in step. Progressive files
// (one file with both tracks) stay as the fallback for links that have no
// split pair. 3840 keeps 4K sources in the running in either orientation
// (a portrait 4K clip is 2160x3840, so a 1920 cap silently dropped it).
const HTTP_STREAM = '[protocol^=http][protocol!*=dash][protocol!*=m3u8]'
// Chromium bundles decoders for H.264, VP9 and AV1, but H.265/HEVC only plays
// when the PC has a hardware decoder. A stream that cannot decode looks like a
// failed link, so HEVC renditions are left out even when they are the biggest.
const DECODABLE = '[vcodec!*=h265][vcodec!*=hevc][vcodec!*=hev1]'
const MAX_SIDE = 3840
// "Auto" aims at 720p, measured on the short side so a 720x1280 reel and a
// 1280x720 video both count as 720p. The biggest rendition the site has is
// still one click away in the quality menu.
const AUTO_MAX_SIDE = 1280

// The format expression for a stream request. `maxHeight` caps the picture when
// the viewer picked a specific quality; without it Auto caps the short side at
// 720p instead of taking whatever the site considers best (often 4K, which
// stutters on ordinary hardware).
//
// A chosen size is a real height — picking 1440p means 2560x1440 — so it bounds
// height alone. Auto's number is a class instead: its 1920 means 1920x1080 or
// 1080x1920, so both sides are bounded. Without that, `[height<=1920]` also let
// a 2560x1440 stream through and the player showed 1440p under a menu that had
// just promised 1080p.
function streamFormats({ combined = false, maxHeight = 0, auto = false } = {}) {
  const cap = Number(maxHeight) > 1 ? Math.min(Math.round(Number(maxHeight)), MAX_SIDE) : 0
  const bound = cap
    ? auto
      ? `[width<=${cap}][height<=${cap}]`
      : `[height<=${cap}]`
    : `[width<=${AUTO_MAX_SIDE}][height<=${AUTO_MAX_SIDE}]`

  // One file with both tracks. Used when the separate audio track cannot play;
  // it gives up some picture quality but keeps the sound.
  if (combined) {
    return `b[acodec!=none][vcodec!=none]${DECODABLE}${bound}${HTTP_STREAM}/b`
  }

  return (
    `bv[acodec=none][width<=${MAX_SIDE}]${bound}${DECODABLE}${HTTP_STREAM}+ba${HTTP_STREAM}/` +
    `b[acodec!=none][vcodec!=none]${DECODABLE}${bound}${HTTP_STREAM}/b`
  )
}

// The qualities the player offers. Only renditions Chromium can decode and play
// straight from a URL are listed, one entry per picture size, labelled by the
// short side the way people read "1080p" (a 1080x1920 reel is 1080p).
function qualitiesFromInfo(info) {
  const formats = Array.isArray(info && info.formats) ? info.formats : []
  const byLabel = new Map()

  for (const format of formats) {
    if (!format || !format.url) continue
    const protocol = String(format.protocol || '')
    // yt-dlp reports "https" for a plain file; HLS and DASH manifests cannot be
    // handed to a <video> element, so they are not offered as qualities.
    if (!/^https?$/i.test(protocol)) continue

    const vcodec = String(format.vcodec || 'none')
    if (!vcodec || vcodec === 'none') continue
    if (/hevc|h265|hvc1|hev1/i.test(vcodec)) continue

    const height = Number(format.height)
    const width = Number(format.width)
    if (!(height > 0)) continue

    const p = width > 0 && width < height ? width : height
    const label = p >= 4320 ? '8K' : p >= 2100 ? '4K' : `${p}p`
    const tbr = Number(format.tbr) || 0
    const current = byLabel.get(label)

    if (!current) {
      byLabel.set(label, { p, label, height, width: width || 0, tbr })
      continue
    }
    // Duplicates of one size: keep the richest stream and the tallest variant,
    // because that height is what the next request is capped to.
    current.height = Math.max(current.height, height)
    if (tbr > current.tbr) current.tbr = tbr
  }

  return [...byLabel.values()]
    .sort((a, b) => b.p - a.p)
    .map(({ p, label, height }) => ({ p, label, height }))
}

// The same choice yt-dlp makes for `-f`, made here on a page that was already
// read while the video was saved: the first play of a fresh save then costs no
// extraction at all.
function pickStreamFromInfo(info, { maxHeight = 0, combined = false, auto = false } = {}) {
  const formats = Array.isArray(info && info.formats) ? info.formats : []
  const cap = Number(maxHeight) > 1 ? Math.min(Math.round(Number(maxHeight)), MAX_SIDE) : 0

  const usable = formats.filter((format) => {
    if (!format || !format.url) return false
    if (!/^https?$/i.test(String(format.protocol || ''))) return false
    if (/hevc|h265|hvc1|hev1/i.test(String(format.vcodec || ''))) return false
    const height = Number(format.height)
    const width = Number(format.width)
    if (cap) {
      // A cap is about the picture, and the separate audio track has no size
      // to compare; dropping it here left no split pair to play, so every
      // capped stream fell back to a combined file or a fresh extraction.
      if (height > 0 && height > cap) return false
      // Auto's cap is a class, so a 2560x1440 file is out of a 1080p answer.
      if (auto && width > 0 && width > cap) return false
    } else if (height > 0 && width > 0) {
      if (width > AUTO_MAX_SIDE || height > AUTO_MAX_SIDE) return false
    }
    return true
  })

  const hasVideo = (format) => Boolean(format.vcodec) && format.vcodec !== 'none'
  const hasAudio = (format) => Boolean(format.acodec) && format.acodec !== 'none'
  const score = (format) => {
    const height = Number(format.height) || 0
    const width = Number(format.width) || 0
    const short = width > 0 && width < height ? width : height
    const avc = /avc1|h264/i.test(String(format.vcodec || '')) ? 1 : 0
    return short * 10 + avc
  }

  if (!combined) {
    const splitVideo = usable.filter((format) => hasVideo(format) && !hasAudio(format))
    const splitAudio = usable.filter((format) => hasAudio(format) && !hasVideo(format))
    if (splitVideo.length && splitAudio.length) {
      const video = splitVideo.sort((a, b) => score(b) - score(a))[0]
      const audio = splitAudio.sort((a, b) => (Number(b.abr) || 0) - (Number(a.abr) || 0))[0]
      return { video: video.url, audio: audio.url || null }
    }
  }

  const single = usable.filter((format) => hasVideo(format) && hasAudio(format))
  if (!single.length) return null
  const best = single.sort((a, b) => score(b) - score(a))[0]
  return { video: best.url, audio: null }
}

// Asked for when the viewer opens the quality menu, so normal playback never
// pays for the extra yt-dlp call.
async function listQualities(url, { cookies = false } = {}) {
  const info = await fetchInfo(url, { cookies })
  return qualitiesFromInfo(info)
}

async function getStreamUrl(url, { cookies = false, combined = false, maxHeight = 0, auto = false } = {}) {
  const base = [
    '--get-url',
    '--no-playlist',
    '--no-warnings',
    '--no-progress',
    '--socket-timeout',
    '20',
    '-f',
    streamFormats({ combined, maxHeight, auto }),
    // Resolution comes first so the highest playable rendition always wins:
    // sorting by codec first quietly picked a 1080p H.264 stream for a 4K
    // AV1/VP9 upload, and a 540p H.264 file for a TikTok that had 720p.
    // Codec is only the tie-break, so equal sizes still prefer H.264.
    '-S',
    'res,codec:avc1',
  ]

  let lastError = ''

  for (let attempt = 0; attempt < 3; attempt++) {
    // Public videos resolve without cookies, so try the short path first and only
    // fall back to a browser session when the link really needs one.
    for (const browser of cookies ? [null, ...cookieBrowserOrder()] : [null]) {
      const args = [...base]
      addCookieArgs(args)
      if (browser) args.push('--cookies-from-browser', browser)
      args.push('--', url)
      try {
        const out = await run(args)
        const urls = out
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => /^https?:/i.test(line))
        if (urls.length) {
          rememberCookieBrowser(browser, true)
          // The links go straight to the player. Probing them first only added
          // a round trip that could not prove anything: a CDN that needs the
          // extraction's cookies answers the probe with 403 and answers the
          // player the same way, and a <video> error already retries.
          // A split request prints the video URL first, then the audio URL.
          // A progressive file prints just one URL and carries its own sound.
          return { video: urls[0], audio: urls.length > 1 ? urls[1] : null }
        }
        lastError = 'yt-dlp returned no stream url'
      } catch (err) {
        lastError = String((err && err.message) || err)
        rememberCookieBrowser(browser, false, lastError)
      }
    }

    // Only transient failures are worth the extra seconds; a dead or private
    // link should fail straight away.
    if (attempt === 2 || !TRANSIENT_STREAM_ERROR.test(lastError)) break
    await sleep(700 * (attempt + 1))
  }

  return null
}

async function checkLink(url, { cookies = false } = {}) {
  const base = [
    '--simulate',
    '--no-playlist',
    '--no-warnings',
    '--no-progress',
    '--socket-timeout',
    '20',
    '--retries',
    '1',
  ]

  let lastError = ''
  for (const browser of cookies ? [null, ...cookieBrowserOrder()] : [null]) {
    const args = [...base]
    addCookieArgs(args)
    if (browser) args.push('--cookies-from-browser', browser)
    args.push('--', url)
    try {
      await run(args, { timeout: 45_000 })
      rememberCookieBrowser(browser, true)
      return { ok: true }
    } catch (err) {
      lastError = stripAnsi((err && err.message) || err)
      rememberCookieBrowser(browser, false, lastError)
    }
  }

  return { ok: false, message: lastError || 'Could not check that link.' }
}

/* ------------------------------------------------------- download to PC */

// The biggest picture the site has, plus its best sound track. Sites publish
// those as two separate streams, so a saved copy is as sharp as the upload gets
// instead of the 720p file that also carries sound.
const BEST_FORMAT = 'bv*+ba[ext=m4a]/bv*+ba/b'
// Without an encoder only one stream can be written, and a progressive file is
// the most a single stream can be. It is still the best combined rendition.
const COMBINED_FORMAT = 'b[ext=mp4]/b'
// Every save is handed back as an .mp4: the streams are merged, and a source
// that arrived as webm/mkv is remuxed without re-encoding, so the picture keeps
// its full quality.
const MP4_ARGS = ['--merge-output-format', 'mp4', '--remux-video', 'mp4']
const DOWNLOAD_TIMEOUT = 30 * 60_000

// Windows refuses these characters in a file name, and a very long one lands
// on a path the filesystem rejects once the folder is added to it.
function safeFileName(name) {
  const cleaned = String(name || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .trim()
    .slice(0, 90)
    .trim()
  return cleaned || 'video'
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Two videos can share a title; the second one becomes "title (2)" instead of
// quietly overwriting the first.
function uniqueStem(dir, stem) {
  let taken = new Set()
  try {
    taken = new Set(fs.readdirSync(dir).map((entry) => entry.replace(/\.[^.]+$/, '')))
  } catch {
    /* a folder that cannot be listed is treated as empty */
  }
  if (!taken.has(stem)) return stem
  for (let n = 2; n < 500; n++) {
    const candidate = `${stem} (${n})`
    if (!taken.has(candidate)) return candidate
  }
  return `${stem} ${Date.now()}`
}

// yt-dlp writes "NA" for anything it does not know yet, so every field is read
// leniently and a missing one simply reads as zero.
function progressNumber(value) {
  const text = String(value == null ? '' : value).replace(/[^\d.]/g, '')
  const number = Number(text)
  return Number.isFinite(number) ? number : 0
}

function parseProgress(text) {
  const parts = String(text).split('|')
  const downloaded = progressNumber(parts[0])
  const total = progressNumber(parts[1])
  const speed = progressNumber(parts[2])
  const eta = progressNumber(parts[3])
  // The byte counts are the honest measure; the printed percentage is the
  // fallback for a transfer whose total size was never announced.
  const fromBytes = total > 0 ? (downloaded / total) * 100 : 0
  const percent = fromBytes || progressNumber(parts[4])
  if (!Number.isFinite(percent)) return null
  return {
    percent: Math.max(0, Math.min(100, Math.round(percent))),
    downloaded,
    total,
    speed,
    eta: Math.max(0, Math.round(eta)),
  }
}

// One run that reports how far it has come: progress arrives as lines, so a
// long download never looks frozen.
function runDownload(args, onProgress) {
  return new Promise((resolve, reject) => {
    const child = spawn(findBin(), args, { windowsHide: true })
    let pending = ''
    let err = ''
    let saved = ''
    let settled = false
    let deadline = null

    const finish = (error, value) => {
      if (settled) return
      settled = true
      clearTimeout(deadline)
      if (error) reject(error)
      else resolve(value)
    }

    // A CDN can stop answering midway; the deadline is what keeps a transfer
    // from sitting behind a full progress bar for ever.
    deadline = setTimeout(() => {
      try {
        child.kill('SIGKILL')
      } catch {
        /* already gone */
      }
      finish(new Error('TIMED_OUT'))
    }, DOWNLOAD_TIMEOUT)

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      pending += chunk
      let index
      while ((index = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, index).replace(/\r$/, '')
        pending = pending.slice(index + 1)
        if (line.startsWith('__SAVED__')) {
          saved = line.slice('__SAVED__'.length).trim()
          continue
        }
        if (line.startsWith('__PROG__')) {
          const info = parseProgress(line.slice('__PROG__'.length))
          if (info && onProgress) onProgress(info)
          continue
        }
        // The older bare percentage, kept so a run with an unexpected template
        // still reports something instead of looking frozen.
        const percent = /^\s*(?:download:\s*)?(-?[\d.]+)%\s*$/.exec(line)
        if (percent && onProgress) {
          const value = Math.round(Number(percent[1]))
          if (Number.isFinite(value)) {
            onProgress({ percent: Math.max(0, Math.min(100, value)), downloaded: 0, total: 0, speed: 0, eta: 0 })
          }
        }
      }
    })
    child.stderr.on('data', (chunk) => (err += chunk))
    child.on('error', (error) => finish(error))
    child.on('close', (code) => {
      if (code === 0) finish(null, saved)
      else finish(new Error(stripAnsi(err.trim() || `yt-dlp exited with code ${code}`)))
    })
  })
}

// The file that carries the name we asked for, for the runs that do not report
// their final path.
function findDownloaded(dir, stem) {
  try {
    const match = fs
      .readdirSync(dir)
      .find((entry) => new RegExp('^' + escapeRegExp(stem) + '\\.[^.]+$').test(entry))
    if (match) return path.join(dir, match)
  } catch {
    /* nothing to return */
  }
  return ''
}

// `exact` keeps the name the viewer typed in the save dialog instead of adding
// a counter, because they already answered the overwrite question there.
async function downloadMedia(url, { dir, name, cookies = false, onProgress, exact = false } = {}) {
  if (!dir) throw new Error('NO_DOWNLOAD_FOLDER')
  fs.mkdirSync(dir, { recursive: true })
  const stem = exact ? safeFileName(name) : uniqueStem(dir, safeFileName(name))
  const output = path.join(dir, stem + '.%(ext)s')

  const ffmpeg = findFfmpeg()
  const qualityArgs = (highest) => {
    // Without ffmpeg nothing can be merged or remuxed, so only the progressive
    // file is possible — and mp4 is asked for first.
    if (!highest) {
      const args = ['-f', COMBINED_FORMAT, '-S', 'res,codec:avc1']
      if (ffmpeg) args.push(...MP4_ARGS, '--ffmpeg-location', path.dirname(ffmpeg))
      return args
    }
    // Resolution first so the tallest rendition always wins, with H.264 only as
    // the tie-break between two streams of the same size.
    return [
      '-f',
      BEST_FORMAT,
      '-S',
      'res,fps,codec:avc1',
      ...MP4_ARGS,
      '--ffmpeg-location',
      path.dirname(ffmpeg),
    ]
  }

  // The split download is tried first and the single stream is the safety net:
  // a site that refuses to hand over its separate tracks still saves a file.
  const plans = ffmpeg ? [true, false] : [false]

  const argsFor = (browser, highest) => {
    const args = [
      '--no-playlist',
      '--no-warnings',
      '--newline',
      // --print turns quiet mode on, and quiet mode drops progress entirely.
      '--no-quiet',
      '--no-mtime',
      '--socket-timeout',
      '20',
      '--retries',
      '3',
      ...qualityArgs(highest),
      // One line carries everything the panel reports: how much has arrived,
      // how big the file is, how fast it is going and how long is left.
      '--progress-template',
      'download:__PROG__%(progress.downloaded_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(progress._percent_str)s',
      '--print',
      'after_move:__SAVED__%(filepath)s',
      '--no-simulate',
      '-o',
      output,
    ]
    addCookieArgs(args)
    if (browser) args.push('--cookies-from-browser', browser)
    args.push('--', url)
    return args
  }

  // Public links download without touching a browser store; a refusal falls
  // back to the session that can actually read the post.
  const browsers = cookies ? [null, ...cookieBrowserOrder()] : [null]
  let lastError = null

  for (const browser of browsers) {
    for (const highest of plans) {
      try {
        const file = await runDownload(argsFor(browser, highest), onProgress)
        rememberCookieBrowser(browser, true)
        return file || findDownloaded(dir, stem)
      } catch (error) {
        lastError = error
        rememberCookieBrowser(browser, false, stripAnsi(String((error && error.message) || error)))
      }
    }
  }

  throw lastError || new Error('Could not download that video.')
}

/* --------------------------------------------------------------- audio only */

// The sound of a video on its own, saved as an MP3 so it plays in a car stereo,
// on an old phone or in any editor. The best audio track the site offers is the
// source and `--audio-quality 0` is the best setting the encoder takes (VBR V0,
// roughly 245 kbps), so nothing is thrown away on the way to the file. An MP3 is
// written by ffmpeg, which the app already needs to merge a high-quality video.
async function downloadAudio(url, { dir, name, cookies = false, onProgress, exact = false } = {}) {
  if (!dir) throw new Error('NO_DOWNLOAD_FOLDER')
  const ffmpeg = findFfmpeg()
  // Without ffmpeg there is no encoder, and handing back an .m4a named .mp3 is
  // worse than saying so.
  if (!ffmpeg) throw new Error('FFMPEG_MISSING')
  fs.mkdirSync(dir, { recursive: true })
  const stem = exact ? safeFileName(name) : uniqueStem(dir, safeFileName(name))
  const output = path.join(dir, stem + '.%(ext)s')

  const argsFor = (browser) => {
    const args = [
      '--no-playlist',
      '--no-warnings',
      '--newline',
      // --print turns quiet mode on, and quiet mode drops progress entirely.
      '--no-quiet',
      '--no-mtime',
      '--socket-timeout',
      '20',
      '--retries',
      '3',
      // Best audio track, richest bitrate first; the encoder is what decides
      // the final format.
      '-f',
      'ba',
      '-S',
      'abr',
      // 0 is the highest audio quality yt-dlp will ask the encoder for.
      '-x',
      '--audio-format',
      'mp3',
      '--audio-quality',
      '0',
      '--ffmpeg-location',
      path.dirname(ffmpeg),
    ]
    args.push(
      '--progress-template',
      'download:__PROG__%(progress.downloaded_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(progress._percent_str)s',
      '--print',
      'after_move:__SAVED__%(filepath)s',
      '--no-simulate',
      '-o',
      output,
    )
    addCookieArgs(args)
    if (browser) args.push('--cookies-from-browser', browser)
    args.push('--', url)
    return args
  }

  const browsers = cookies ? [null, ...cookieBrowserOrder()] : [null]
  let lastError = null

  for (const browser of browsers) {
    try {
      const file = await runDownload(argsFor(browser), onProgress)
      rememberCookieBrowser(browser, true)
      return file || findDownloaded(dir, stem)
    } catch (error) {
      lastError = error
      rememberCookieBrowser(browser, false, stripAnsi(String((error && error.message) || error)))
    }
  }

  throw lastError || new Error('Could not download that audio.')
}

// Called when the downloaded copy lands, so the next lookup picks it up.
function refreshBin() {
  cachedBin = null
}

function setBinDir(dir) {
  const next = String(dir || '')
  if (next === preferredBinDir) return preferredBinDir
  preferredBinDir = next
  cachedBin = null
  return preferredBinDir
}

module.exports = {
  refreshBin,
  setBinDir,
  findBin,
  probeYtdlp,
  findFfmpeg,
  downloadMedia,
  downloadAudio,
  safeFileName,
  parseLink,
  needsCookies,
  fetchInfo,
  downloadThumb,
  getStreamUrl,
  listQualities,
  qualitiesFromInfo,
  pickStreamFromInfo,
  pickThumbnail,
  pickThumbnailCandidates,
  thumbIsAnimated,
  checkLink,
  setCookiesFile,
  setCookieJar,
  seedCookieJar,
  readCookiesFor,
}

