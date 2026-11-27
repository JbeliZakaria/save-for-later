const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawn } = require('node:child_process')
const { isNewerVersion } = require('./updater')

// A video link only works while yt-dlp keeps up with the sites, and those change
// every few weeks. The copy that ships with the app can never be newer than the
// day it was built, so the app quietly fetches the current release and uses that
// instead. Nothing is asked of the viewer: the download happens in the
// background and the next save simply uses the newer reader.
//
// The new file goes in `data/bin`, never back into the installed program files,
// so an app sitting in a read-only folder still updates.

const RELEASE_API = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest'
const RELEASE_BASE = 'https://github.com/yt-dlp/yt-dlp/releases/download'
const CHECK_EVERY = 24 * 60 * 60 * 1000
const RETRY_AFTER = 6 * 60 * 60 * 1000
const SMALL_TIMEOUT = 20_000
const BIG_TIMEOUT = 5 * 60 * 1000
const USER_AGENT = 'Save-for-Later/1.0 (Windows) auto-update'

function paths(dataDir) {
  const dir = path.join(dataDir, 'bin')
  return {
    dir,
    exe: path.join(dir, 'yt-dlp.exe'),
    pending: path.join(dir, 'yt-dlp.new.exe'),
    state: path.join(dataDir, 'ytdlp-update.json'),
  }
}

function readState(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'))
    return value && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}

function writeState(file, value) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(value, null, 2))
  } catch {
    /* the check simply runs again next time */
  }
}

async function fetchBuffer(url, { timeout = SMALL_TIMEOUT } = {}) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeout),
  })
  if (!res.ok) throw new Error(`${url} answered ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

// "--version" of a yt-dlp build is the release date, e.g. 2026.11.01.
function binaryVersion(exe) {
  return new Promise((resolve) => {
    let done = false
    const finish = (value) => {
      if (done) return
      done = true
      resolve(value)
    }
    if (!exe || !fs.existsSync(exe)) return finish('')
    let out = ''
    let child
    try {
      child = spawn(exe, ['--version'], { windowsHide: true })
    } catch {
      return finish('')
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL')
      } catch {
        /* already gone */
      }
      finish('')
    }, 20_000)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (d) => (out += d))
    child.on('error', () => {
      clearTimeout(timer)
      finish('')
    })
    child.on('close', () => {
      clearTimeout(timer)
      finish(out.trim().split(/\s+/)[0] || '')
    })
  })
}

async function latestRelease() {
  const json = JSON.parse((await fetchBuffer(RELEASE_API)).toString('utf8'))
  const tag = String(json.tag_name || '').trim()
  const version = tag.replace(/^v/i, '')
  const asset = (json.assets || []).find((a) => a && a.name === 'yt-dlp.exe')
  if (!version || !asset || !asset.browser_download_url) {
    throw new Error('no yt-dlp.exe in the latest release')
  }
  return { version, tag, url: asset.browser_download_url }
}

// The release publishes SHA2-256SUMS beside the binary; a checksum that does not
// match means the download was cut short or altered, so it is thrown away.
async function expectedChecksum(tag) {
  const text = (await fetchBuffer(`${RELEASE_BASE}/${tag}/SHA2-256SUMS`)).toString('utf8')
  for (const line of text.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/)
    if (parts.length < 2) continue
    const name = parts[parts.length - 1].replace(/^\*/, '')
    if (name === 'yt-dlp.exe' && /^[0-9a-f]{64}$/i.test(parts[0])) return parts[0].toLowerCase()
  }
  return ''
}

// A download can finish while the app is still using the old file, in which case
// Windows refuses to replace it. The new copy waits as `yt-dlp.new.exe` and this
// is tried again at the next start, before anything runs.
async function promotePending(p, log) {
  if (!fs.existsSync(p.pending)) return false
  try {
    fs.rmSync(p.exe, { force: true })
  } catch {
    log('yt-dlp update: the file is in use, trying again next start')
    return false
  }
  try {
    await fsp.rename(p.pending, p.exe)
  } catch (error) {
    log('yt-dlp update: could not move the new file into place - ' + String(error.message || error))
    return false
  }
  try {
    require('./ytdlp').refreshBin()
  } catch {
    /* the lookup falls back to the shipped copy */
  }
  return true
}

let running = null

/**
 * Keeps the downloader current without any user action.
 * Returns a small report so a harness (and the log) can see what happened.
 */
function ensureFresh({ dataDir, log = () => {}, force = false, now = Date.now(), currentExe } = {}) {
  if (!dataDir) return Promise.resolve({ error: 'no data folder' })
  // Two runs at once would download the same release twice.
  if (running) return running

  const p = paths(dataDir)
  const state = readState(p.state)

  running = (async () => {
    const promoted = await promotePending(p, log)

    if (!force && Number(state.checkedAt || 0) && now - Number(state.checkedAt) < CHECK_EVERY) {
      return { skipped: 'checked recently', version: state.version || '', promoted }
    }

    let current = ''
    try {
      current = await binaryVersion(currentExe || require('./ytdlp').findBin())
    } catch {
      /* an unreadable version only means we treat the release as newer */
    }

    try {
      const release = await latestRelease()
      if (!release.version) throw new Error('the release has no version')

      if (!isNewerVersion(release.version, current)) {
        writeState(p.state, { checkedAt: now, version: current || release.version, error: '' })
        log(`yt-dlp ${current || release.version} is current`)
        return { upToDate: true, version: current || release.version, promoted }
      }

      const sums = await expectedChecksum(release.tag).catch(() => '')
      const buffer = await fetchBuffer(release.url, { timeout: BIG_TIMEOUT })
      const actual = sha256(buffer)
      if (sums && sums !== actual) {
        throw new Error('the downloaded file did not match the release checksum')
      }

      fs.mkdirSync(p.dir, { recursive: true })
      await fsp.writeFile(p.pending, buffer)

      // A file that cannot report its own version is not usable, so it never
      // gets to replace a working copy.
      const got = await binaryVersion(p.pending)
      if (got !== release.version) {
        fs.rmSync(p.pending, { force: true })
        throw new Error(`the downloaded file reports "${got || 'nothing'}"`)
      }

      const replaced = await promotePending(p, log)
      writeState(p.state, {
        checkedAt: now,
        version: replaced ? release.version : current || release.version,
        pendingVersion: replaced ? '' : release.version,
        error: '',
      })
      log(replaced ? `yt-dlp updated to ${release.version}` : `yt-dlp ${release.version} is waiting for the next start`)
      return { updated: replaced, version: replaced ? release.version : current, pending: !replaced, promoted }
    } catch (error) {
      const message = String((error && error.message) || error)
      // A failed check is not retried on every start: that would hammer GitHub
      // while a PC is offline.
      writeState(p.state, {
        checkedAt: now - CHECK_EVERY + RETRY_AFTER,
        version: state.version || current || '',
        error: message,
      })
      log('yt-dlp update skipped: ' + message)
      return { error: message, promoted }
    } finally {
      running = null
    }
  })()

  return running
}

module.exports = { ensureFresh, binaryVersion, paths }
