const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawn } = require('node:child_process')

// Updates are read from a small JSON file (latest.json) that spells out the
// version, the installer file and its checksum. It can be served from any web
// address or simply sit in an "updates" folder next to the app, so a portable
// copy can update itself from a USB stick as well.
const TIMEOUT = 20_000
const LOCAL_FOLDER = 'updates'
const LOCAL_FILE = 'latest.json'

function versionParts(value) {
  return String(value || '')
    .replace(/^v/i, '')
    .split(/[^0-9]+/)
    .filter(Boolean)
    .slice(0, 4)
    .map((part) => Number(part) || 0)
}

function isNewerVersion(latest, current) {
  const a = versionParts(latest)
  const b = versionParts(current)
  const length = Math.max(a.length, b.length)
  for (let index = 0; index < length; index++) {
    const left = a[index] || 0
    const right = b[index] || 0
    if (left !== right) return left > right
  }
  return false
}

function cleanFeed(value) {
  return String(value == null ? '' : value).trim()
}

// The installer folder is the natural home for a local feed; the project folder
// is used while running from source.
function defaultFeedPath(baseDir) {
  return path.join(baseDir, LOCAL_FOLDER, LOCAL_FILE)
}

function hasLocalFeed(baseDir) {
  try {
    return fs.existsSync(defaultFeedPath(baseDir))
  } catch {
    return false
  }
}

// Returns how to read the feed: over the network, or from a file on this PC.
function resolveFeed(feed, baseDir) {
  const value = cleanFeed(feed)
  if (!value) {
    const local = defaultFeedPath(baseDir)
    return fs.existsSync(local) ? { kind: 'file', target: local } : null
  }
  if (/^https?:\/\//i.test(value)) return { kind: 'url', target: value }

  let local = value
  if (/^file:\/\//i.test(local)) {
    try {
      local = decodeURIComponent(new URL(local).pathname).replace(/^\/([a-z]:)/i, '$1')
    } catch {
      return null
    }
  }
  local = path.resolve(baseDir, local)
  try {
    if (fs.existsSync(local) && fs.statSync(local).isDirectory()) local = path.join(local, LOCAL_FILE)
  } catch {
    /* fall through to the file read, which reports the real error */
  }
  return { kind: 'file', target: local }
}

function describeReadError(error) {
  const message = String((error && error.message) || error)
  if (/ENOENT/i.test(message)) return "Couldn't find the update file. Check the update address in Settings."
  if (/EACCES|EPERM/i.test(message)) return "Couldn't read the update file. Check the folder permissions."
  if (/abort/i.test(message)) return 'The update check timed out.'
  if (/answered (\d{3})/i.test(message)) {
    return `The update address answered ${message.match(/answered (\d{3})/i)[1]}. Check the address in Settings.`
  }
  if (/getaddrinfo|ENOTFOUND|EAI_AGAIN|network|connection|fetch failed|ECONNREFUSED/i.test(message)) {
    return "Couldn't reach the update address. Check your connection and the address."
  }
  if (/JSON|Unexpected token|Unexpected end/i.test(message)) {
    return 'That address did not return valid version JSON.'
  }
  return 'Could not check for updates.'
}

function resolveDownloadUrl(raw, feed) {
  const value = String(raw == null ? '' : raw).trim()
  if (!value) return ''
  if (/^https?:\/\//i.test(value) || /^file:\/\//i.test(value)) return value
  if (/^[a-z]:[\\/]/i.test(value) || value.startsWith('\\\\')) return value
  if (feed.kind === 'url') {
    try {
      return new URL(value, feed.target).toString()
    } catch {
      return value
    }
  }
  return path.resolve(path.dirname(feed.target), value)
}

async function readFeed(feed) {
  if (feed.kind === 'file') {
    const raw = await fs.promises.readFile(feed.target, 'utf8')
    return JSON.parse(raw.replace(/^\uFEFF/, ''))
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT)
  try {
    const response = await fetch(feed.target, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'SaveForLater', Accept: 'application/json' },
    })
    if (!response.ok) throw new Error(`The update server answered ${response.status}.`)
    return await response.json()
  } finally {
    clearTimeout(timer)
  }
}

async function checkForUpdate({ currentVersion, feed, baseDir }) {
  const resolved = resolveFeed(feed, baseDir)
  if (!resolved) {
    return {
      ok: false,
      needsFeed: true,
      error: 'No update address is set for this build.',
    }
  }

  let data
  try {
    data = await readFeed(resolved)
  } catch (error) {
    return { ok: false, error: describeReadError(error) }
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'That address did not return version JSON.' }
  }

  const latest = String(data.version || data.latest || data.tag_name || '')
    .replace(/^v/i, '')
    .trim()
  if (!latest) return { ok: false, error: 'The version JSON has no “version” field.' }

  const url = resolveDownloadUrl(
    data.url || data.download || data.downloadUrl || data.path || '',
    resolved,
  )
  const notes = Array.isArray(data.notes)
    ? data.notes.join('\n')
    : String(data.notes || data.body || '').trim()

  return {
    ok: true,
    current: currentVersion,
    latest,
    upToDate: !isNewerVersion(latest, currentVersion),
    url,
    notes,
    sha512: String(data.sha512 || '').trim(),
    sha256: String(data.sha256 || '').trim(),
    size: Number(data.size) || 0,
    feed: resolved.target,
  }
}

function fileFor(url) {
  const name = (() => {
    if (/^https?:/i.test(url)) {
      try {
        return path.basename(new URL(url).pathname)
      } catch {
        return ''
      }
    }
    return path.basename(url.replace(/^file:\/\//i, ''))
  })()
  const safe = name.replace(/[^\w.\- ()]/g, '_').slice(0, 120)
  return safe || 'Save for Later update.exe'
}

function hashMatches(expected, digests) {
  const want = String(expected || '')
    .trim()
    .toLowerCase()
    .replace(/=+$/, '')
  if (!want) return true
  return [digests.base64, digests.hex].some(
    (value) => value.toLowerCase().replace(/=+$/, '') === want,
  )
}

async function downloadHttp(url, target, onProgress) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10 * 60 * 1000)
  const hash = crypto.createHash('sha512')
  let out = null

  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'SaveForLater', Accept: 'application/octet-stream' },
    })
    if (!response.ok) throw new Error(`The update server answered ${response.status}.`)
    if (!response.body) throw new Error('The update server sent no file.')

    const total = Number(response.headers.get('content-length')) || 0
    out = fs.createWriteStream(target)
    const reader = response.body.getReader()
    let received = 0

    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = Buffer.from(value)
      received += chunk.length
      hash.update(chunk)
      if (!out.write(chunk)) {
        await new Promise((resolve) => out.once('drain', resolve))
      }
      onProgress({ received, total })
    }

    await new Promise((resolve, reject) => {
      out.end((error) => (error ? reject(error) : resolve()))
    })
    return { received, digest: hash.digest() }
  } finally {
    clearTimeout(timer)
    if (out && !out.closed) out.destroy()
  }
}

async function downloadFile(source, target, onProgress) {
  const hash = crypto.createHash('sha512')
  const total = fs.statSync(source).size
  let received = 0
  await new Promise((resolve, reject) => {
    const input = fs.createReadStream(source)
    const out = fs.createWriteStream(target)
    input.on('error', reject)
    out.on('error', reject)
    out.on('close', resolve)
    input.on('data', (chunk) => {
      received += chunk.length
      hash.update(chunk)
      onProgress({ received, total })
    })
    input.pipe(out)
  })
  return { received, digest: hash.digest() }
}

async function downloadUpdate(update, onProgress = () => {}) {
  const url = String((update && update.url) || '').trim()
  if (!url) return { ok: false, error: 'The version JSON has no download address.' }

  const isRemote = /^https?:\/\//i.test(url)
  const source = isRemote ? url : url.replace(/^file:\/\//i, '')
  if (!isRemote && !fs.existsSync(source)) {
    return { ok: false, error: "Couldn't find the installer file next to the update file." }
  }

  const folder = path.join(os.tmpdir(), 'save-for-later-update')
  try {
    fs.rmSync(folder, { recursive: true, force: true })
    fs.mkdirSync(folder, { recursive: true })
  } catch {
    /* a locked temp folder still gets a fresh file name below */
  }

  let target = path.join(folder, fileFor(url))
  try {
    const result = isRemote
      ? await downloadHttp(url, target, onProgress)
      : await downloadFile(source, target, onProgress)

    const digests = {
      base64: result.digest.toString('base64'),
      hex: result.digest.toString('hex'),
    }
    if (!hashMatches(update.sha512, digests)) {
      fs.rmSync(target, { force: true })
      return { ok: false, error: 'The downloaded update did not match its checksum. Try again.' }
    }
    if (update.size && Number(update.size) !== result.received) {
      fs.rmSync(target, { force: true })
      return { ok: false, error: 'The downloaded update was incomplete. Try again.' }
    }

    return { ok: true, file: target, size: result.received }
  } catch (error) {
    try {
      fs.rmSync(target, { force: true })
    } catch {
      /* nothing to clean up */
    }
    const message = String((error && error.message) || error)
    if (/abort/i.test(message)) return { ok: false, error: 'The download timed out. Try again.' }
    if (/answered (\d{3})/i.test(message)) {
      return { ok: false, error: `The update server answered ${message.match(/answered (\d{3})/i)[1]}.` }
    }
    if (/ENOSPC/i.test(message)) return { ok: false, error: 'There is not enough free disk space for the update.' }
    return { ok: false, error: "Couldn't download the update. Check your connection and try again." }
  }
}

function powerShellPath(value) {
  return String(value).replace(/'/g, "''")
}

// The app has to exit before its files can be replaced, so a small detached
// PowerShell script waits for the installer to finish and then reopens the new
// version. Nothing of ours is running by the time the copy starts.
function installUpdate(file, exePath) {
  if (process.platform !== 'win32') {
    return { ok: false, error: 'Installing updates only works on Windows.' }
  }
  if (!file || !fs.existsSync(file)) return { ok: false, error: 'Download the update again first.' }

  const script = [
    'Start-Sleep -Milliseconds 900',
    `$installer = Start-Process -FilePath '${powerShellPath(file)}' -ArgumentList '/S' -PassThru`,
    '$installer.WaitForExit()',
    'Start-Sleep -Milliseconds 700',
    `if (Test-Path -LiteralPath '${powerShellPath(exePath)}') { Start-Process -FilePath '${powerShellPath(exePath)}' }`,
  ].join('; ')

  try {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script],
      { detached: true, stdio: 'ignore', windowsHide: true },
    )
    child.unref()
    return { ok: true }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
}

module.exports = {
  checkForUpdate,
  downloadUpdate,
  installUpdate,
  hasLocalFeed,
  defaultFeedPath,
  isNewerVersion,
}
