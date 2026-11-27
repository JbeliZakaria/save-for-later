const fs = require('fs')
const path = require('node:path')
const { CATEGORIES, categorize } = require('./categories')

let baseDir = ''
let file = ''
let progressTimer = null

// Shape and cover lookups run for every render and every state() call, so they
// are remembered: an item is replaced with a new object whenever it changes,
// which invalidates its entry for free.
const shapeCache = new WeakMap()
const categoryCache = new WeakMap()
const thumbCache = new Map()

let data = {
  items: [],
  settings: {
    useChromeCookies: true,
    startView: 'welcome',
    clipboardWatch: true,
    startOnLogin: false,
    minimizeToTray: false,
    closeToTray: false,
    updateFeedUrl: '',
    cookiesFile: '',
    // Where the save dialog opened last time; only a starting point for the
    // next download, never a fixed destination. Empty means Downloads.
    downloadFolder: '',
    uiScale: 1,
    collections: { pinned: [], renamed: {}, custom: [], order: {}, style: {} },
  },
}

// A new collection starts on the same slate the built-in ones use; the colour
// picker in the edit dialog is where a collection gets its own colour.
const CUSTOM_COLORS = ['#5b7c99']
const HEX_COLOR = /^#[0-9a-f]{6}$/i
const ICON_NAME = /^[a-z]{1,16}$/

// Older libraries stored a bare hue number; turn that into the matching #rrggbb
// so every collection carries a real colour the picker can show.
function hslToHex(h, s, l) {
  const hue = ((Number(h) || 0) % 360 + 360) % 360
  const sat = s / 100
  const light = l / 100
  const k = (n) => (n + hue / 30) % 12
  const a = sat * Math.min(light, 1 - light)
  const f = (n) => light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  const to = (n) =>
    Math.round(255 * f(n))
      .toString(16)
      .padStart(2, '0')
  return `#${to(0)}${to(8)}${to(4)}`
}

function init(dir) {
  baseDir = dir
  file = path.join(dir, 'library.json')
  fs.mkdirSync(thumbsDir(), { recursive: true })

  let libraryLoaded = false

  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
      data.items = Array.isArray(parsed.items)
        ? parsed.items.filter((item) => item && typeof item === 'object' && !Array.isArray(item))
        : []
      const settings =
        parsed.settings && typeof parsed.settings === 'object' && !Array.isArray(parsed.settings)
          ? parsed.settings
          : {}
      data.settings = { ...data.settings, ...settings }
      if (!data.settings.collections) data.settings.collections = { pinned: [], renamed: {}, custom: [] }
      if (!Array.isArray(data.settings.collections.pinned)) data.settings.collections.pinned = []
      if (!Array.isArray(data.settings.collections.custom)) data.settings.collections.custom = []
      if (
        !data.settings.collections.style ||
        typeof data.settings.collections.style !== 'object' ||
        Array.isArray(data.settings.collections.style)
      ) {
        data.settings.collections.style = {}
      }
      if (
        !data.settings.collections.order ||
        typeof data.settings.collections.order !== 'object' ||
        Array.isArray(data.settings.collections.order)
      ) {
        data.settings.collections.order = {}
      }
      if (typeof data.settings.clipboardWatch !== 'boolean') data.settings.clipboardWatch = true
      if (typeof data.settings.startOnLogin !== 'boolean') data.settings.startOnLogin = false
      if (typeof data.settings.minimizeToTray !== 'boolean') data.settings.minimizeToTray = false
      if (typeof data.settings.closeToTray !== 'boolean') data.settings.closeToTray = false
      if (typeof data.settings.updateFeedUrl !== 'string') data.settings.updateFeedUrl = ''
      if (typeof data.settings.cookiesFile !== 'string') data.settings.cookiesFile = ''
      // The readability scale stays inside the range the layout was checked at.
      const scale = Number(data.settings.uiScale)
      data.settings.uiScale = Number.isFinite(scale) ? Math.min(1.3, Math.max(0.8, scale)) : 1
      data.settings.collections.custom = data.settings.collections.custom
        .filter((entry) => entry && typeof entry.id === 'string' && entry.id)
        .map((entry, index) => ({
          id: entry.id,
          label: String(entry.label || 'Collection').slice(0, 60),
          color: HEX_COLOR.test(entry.color || '')
            ? entry.color.toLowerCase()
            : Number.isFinite(Number(entry.hue))
              ? hslToHex(Number(entry.hue), 40, 62)
              : CUSTOM_COLORS[index % CUSTOM_COLORS.length],
          icon: ICON_NAME.test(entry.icon || '') ? entry.icon : 'folder',
        }))
      if (
        !data.settings.collections.renamed ||
        typeof data.settings.collections.renamed !== 'object' ||
        Array.isArray(data.settings.collections.renamed)
      ) {
        data.settings.collections.renamed = {}
      }

      // Normalize legacy absolute thumb paths to portable basenames.
      for (const item of data.items) {
        if (typeof item.thumb === 'string' && item.thumb) {
          item.thumb = path.basename(item.thumb)
        }
        if (typeof item.favorite !== 'boolean') item.favorite = false
        if (typeof item.watched !== 'boolean') item.watched = false
        // Offline copies were removed from the app; their old bookkeeping must
        // not stay behind in the library file.
        if (item.download) delete item.download
        // Notes, tags and link checks were dropped before release; their old
        // keys must not stay behind in the library file either.
        if ('notes' in item) delete item.notes
        if ('tags' in item) delete item.tags
        if ('linkStatus' in item) delete item.linkStatus
        if (!Number.isFinite(Number(item.position)) || Number(item.position) < 0) item.position = 0
        if (!Number.isFinite(Number(item.duration)) || Number(item.duration) < 0) item.duration = 0
        if (!Number.isFinite(Number(item.lastPlayed)) || Number(item.lastPlayed) < 0) item.lastPlayed = 0
        if (!item.titleEdited) {
          item.title = cleanTitle(item.title, item.author)
        }
      }
      libraryLoaded = true
    } catch {
      // Keep the damaged file for recovery instead of silently writing over it.
      // The next persist call creates a fresh library beside the backup.
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const backup = path.join(baseDir, `library.corrupt-${stamp}.json`)
      try {
        fs.renameSync(file, backup)
      } catch {
        try {
          fs.copyFileSync(file, backup)
        } catch {
          /* start clean even if the backup cannot be written */
        }
      }
    }
  }

  // A clean read is already exactly what is on disk, so rewriting the whole
  // file at launch only delayed the window. It is written on the first change.
  if (!libraryLoaded || !fs.existsSync(file)) persist()

  // Backups and orphaned-cover cleanup are housekeeping, not startup work: a
  // library with hundreds of covers used to copy and stat everything before the
  // window even appeared.
  setImmediate(() => {
    autoBackup()
    if (!libraryLoaded) return
    try {
      prune()
    } catch {
      /* a cover left behind is harmless */
    }
  })
}

// One copy a day of the previous library, written before anything new is
// saved: a bad edit or a crash never costs more than a day of bookmarks.
function autoBackup() {
  try {
    if (!fs.existsSync(file)) return
    const backup = path.join(baseDir, 'library.backup.json')
    if (fs.existsSync(backup) && Date.now() - fs.statSync(backup).mtimeMs < 24 * 60 * 60 * 1000) return
    fs.copyFileSync(file, backup)
  } catch {
    /* a missing backup is not fatal */
  }
}

function persist() {
  const tmp = file + '.tmp'
  // Compact JSON: pretty-printing doubled the file and every action rewrote all
  // of it.
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf8')
  fs.renameSync(tmp, file)
}

// Watch progress moves every few seconds while a video plays. Writing the whole
// library each time hammered the disk for no visible benefit, so progress is
// flushed on a short timer and immediately when the app quits.
function schedulePersist(delay = 2000) {
  if (progressTimer) return
  progressTimer = setTimeout(() => {
    progressTimer = null
    persist()
  }, delay)
}

function flush() {
  if (!progressTimer) return
  clearTimeout(progressTimer)
  progressTimer = null
  persist()
}

function thumbsDir() {
  return path.join(baseDir || process.cwd(), 'thumbs')
}

function resolveThumb(name) {
  if (!name) return null
  if (thumbCache.has(name)) return thumbCache.get(name)
  const full = path.join(thumbsDir(), name)
  let found = null
  try {
    if (fs.existsSync(full)) found = full
  } catch {
    /* a cover that cannot be read is simply not shown */
  }
  thumbCache.set(name, found)
  return found
}

// The category is guessed from the title with a stack of regular expressions.
// Doing that for every card on every render was a visible cost on a big
// library, so the answer is kept per item until its text changes.
function computedCategory(item) {
  if (item.category) return item.category
  const title = item.titleEdited ? item.title : cleanTitle(item.title, item.author)
  const cached = categoryCache.get(item)
  if (cached && cached.title === title && cached.author === item.author) return cached.value
  const value = categorize(item.title, item.author)
  categoryCache.set(item, { title, author: item.author, value })
  return value
}

function shape(item) {
  const cached = shapeCache.get(item)
  if (cached) return cached
  const shaped = {
    ...item,
    category: computedCategory(item),
    title: item.titleEdited ? item.title : cleanTitle(item.title, item.author),
    thumb: resolveThumb(item.thumb),
  }
  shapeCache.set(item, shaped)
  return shaped
}

function customCategories() {
  return (data.settings.collections.custom || []).map((entry) => ({
    id: entry.id,
    label: entry.label,
    color: entry.color,
    icon: ICON_NAME.test(entry.icon || '') ? entry.icon : 'folder',
  }))
}

// Built-in collections take their colour from the classifier's hue until the
// viewer edits one; the edit itself lives in settings.collections.style so it
// survives restarts exactly like a custom collection's colour and icon.
function builtinCategories() {
  const styles = data.settings.collections.style || {}
  return CATEGORIES.map((category) => {
    const style = styles[category.id] && typeof styles[category.id] === 'object' ? styles[category.id] : {}
    const shaped = {
      ...category,
      icon: ICON_NAME.test(style.icon || '') ? style.icon : category.icon || 'folder',
    }
    if (HEX_COLOR.test(style.color || '')) shaped.color = style.color.toLowerCase()
    return shaped
  })
}

function state() {
  // Trashed videos stay out of every list except the Trash view, so the rest of
  // the app keeps seeing only what the viewer still has.
  const items = []
  const trash = []
  for (const item of data.items) {
    if (item.trashedAt) trash.push(shape(item))
    else items.push(shape(item))
  }
  return {
    items,
    trash,
    settings: data.settings,
    categories: [...builtinCategories(), ...customCategories()],
  }
}

function add(item) {
  if (item && typeof item.thumb === 'string' && item.thumb) {
    item.thumb = path.basename(item.thumb)
  }
  data.items.unshift(item)
  persist()
  return item
}

function remove(id) {
  const item = data.items.find((i) => i.id === id)
  data.items = data.items.filter((i) => i.id !== id)
  persist()
  if (item && item.thumb) {
    thumbCache.delete(item.thumb)
    try {
      fs.unlinkSync(path.join(thumbsDir(), item.thumb))
    } catch {
      /* already gone */
    }
  }
}

function patch(id, fn) {
  const index = data.items.findIndex((i) => i.id === id)
  if (index === -1) return
  data.items[index] = fn(data.items[index])
  if (data.items[index] && typeof data.items[index].thumb === 'string' && data.items[index].thumb) {
    data.items[index].thumb = path.basename(data.items[index].thumb)
  }
  persist()
}

function setCategory(id, category) {
  patch(id, (item) => ({ ...item, category }))
}

function setFavorite(id, favorite) {
  patch(id, (item) => ({
    ...item,
    favorite: Boolean(favorite),
    favoritedAt: favorite ? Date.now() : null,
  }))
}

function setTitle(id, title) {
  patch(id, (item) => ({ ...item, title: String(title || '').trim() || item.title, titleEdited: true }))
}

// Watch position is written every few seconds while a video plays. It is kept
// separately from `watched` so a half-seen video shows up in Continue watching
// without pretending it has been finished.
function setProgress(id, position, duration) {
  const index = data.items.findIndex((i) => i.id === id)
  if (index === -1) return
  const item = data.items[index]
  const pos = Math.max(0, Number(position) || 0)
  const dur = Math.max(0, Number(duration) || 0)
  // Watching part of a finished video puts it back in progress; otherwise it
  // would stay dimmed and lose the resume point on the next open.
  const resumable = dur > 0 && pos > 2 && pos < dur - 8
  data.items[index] = {
    ...item,
    position: Math.round(pos * 10) / 10,
    duration: dur || Number(item.duration) || 0,
    lastPlayed: Date.now(),
    watched: resumable ? false : item.watched,
  }
  schedulePersist()
}

// Playback speed belongs to the video, not to the app: a lecture watched at
// 1.5× must not make every other video start fast.
function setPlaybackRate(id, rate) {
  const value = Number(rate)
  if (!Number.isFinite(value) || value <= 0) return
  patch(id, (item) => ({ ...item, playbackRate: value }))
}

function setWatched(id, watched) {
  patch(id, (item) => ({
    ...item,
    watched: Boolean(watched),
    // Finishing or marking a video watched clears the resume point; un-marking
    // leaves the position untouched.
    position: watched ? 0 : Number(item.position) || 0,
  }))
  return state()
}

function reorderCollection(id, ids) {
  const collections = data.settings.collections
  const allowed = new Set(data.items.filter((item) => item.category === id && !item.trashedAt).map((item) => item.id))
  const clean = (Array.isArray(ids) ? ids : []).filter((itemId) => allowed.has(itemId))
  if (clean.length) collections.order[id] = clean
  else delete collections.order[id]
  persist()
  return state()
}

// A plain copy of what is on disk, with portable thumb names, used by export.
function raw() {
  return JSON.parse(JSON.stringify(data))
}

function pinCollection(id) {
  const collections = data.settings.collections
  if (collections.pinned.includes(id)) return
  collections.pinned.unshift(id)
  persist()
}

function unpinCollection(id) {
  const collections = data.settings.collections
  collections.pinned = collections.pinned.filter((entry) => entry !== id)
  persist()
}

function renameCollection(id, name) {
  const collections = data.settings.collections
  const trimmed = String(name || '').trim()
  if (trimmed) collections.renamed[id] = trimmed
  else delete collections.renamed[id]
  persist()
}

// Clearing a collection is a recoverable action: the videos move to Trash with
// their collection remembered, covers and all.
function clearCollection(id) {
  const now = Date.now()
  let moved = 0
  data.items = data.items.map((item) => {
    if (item.category !== id || item.trashedAt) return item
    moved++
    return { ...item, trashedAt: now, trashedFrom: item.category }
  })
  if (moved) persist()
  return state()
}

function trashItem(id) {
  patch(id, (item) =>
    item.trashedAt ? item : { ...item, trashedAt: Date.now(), trashedFrom: item.category || 'other' },
  )
  return state()
}

function restoreItem(id) {
  patch(id, (item) => {
    const next = { ...item }
    delete next.trashedAt
    if (next.trashedFrom) {
      next.category = next.trashedFrom
      delete next.trashedFrom
    }
    return next
  })
  return state()
}

function emptyTrash() {
  const removed = data.items.filter((item) => item.trashedAt)
  if (!removed.length) return state()

  data.items = data.items.filter((item) => !item.trashedAt)
  persist()

  for (const item of removed) {
    if (!item.thumb) continue
    const name = path.basename(item.thumb)
    thumbCache.delete(name)
    try {
      fs.unlinkSync(path.join(thumbsDir(), name))
    } catch {
      /* already gone */
    }
  }
  return state()
}

function addCollection(name, color, icon) {
  const label = String(name || '').trim().slice(0, 60)
  if (!label) return state()
  const collections = data.settings.collections
  const id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  collections.custom.push({
    id,
    label,
    color: HEX_COLOR.test(color || '')
      ? color.toLowerCase()
      : CUSTOM_COLORS[collections.custom.length % CUSTOM_COLORS.length],
    icon: ICON_NAME.test(icon || '') ? icon : 'folder',
  })
  persist()
  return state()
}

// Deleting keeps everything needed to put the collection back, so the renderer
// can offer an Undo instead of a one-way confirm.
function deleteCollection(id) {
  const collections = data.settings.collections
  const index = collections.custom.findIndex((entry) => entry.id === id)
  if (index === -1) return { snapshot: state(), undo: null }

  const entry = { ...collections.custom[index] }
  const itemIds = data.items.filter((item) => item.category === id && !item.trashedAt).map((item) => item.id)

  collections.custom = collections.custom.filter((candidate) => candidate.id !== id)
  collections.pinned = collections.pinned.filter((candidate) => candidate !== id)
  delete collections.renamed[id]
  data.items = data.items.map((item) => (item.category === id ? { ...item, category: 'other' } : item))
  persist()
  return { snapshot: state(), undo: { entry, itemIds, index } }
}

function restoreCollection(undo) {
  if (!undo || !undo.entry || !undo.entry.id) return state()
  const collections = data.settings.collections
  if (!collections.custom.some((entry) => entry.id === undo.entry.id)) {
    const at = Math.min(Math.max(Number(undo.index) || 0, 0), collections.custom.length)
    collections.custom.splice(at, 0, { ...undo.entry })
  }
  const ids = new Set(undo.itemIds || [])
  data.items = data.items.map((item) => (ids.has(item.id) ? { ...item, category: undo.entry.id } : item))
  persist()
  return state()
}

function updateCollection(id, patch = {}) {
  const entry = data.settings.collections.custom.find((candidate) => candidate.id === id)
  if (entry) {
    if (typeof patch.label === 'string' && patch.label.trim()) entry.label = patch.label.trim().slice(0, 60)
    if (HEX_COLOR.test(patch.color || '')) entry.color = patch.color.toLowerCase()
    if (ICON_NAME.test(patch.icon || '')) entry.icon = patch.icon
    persist()
    return state()
  }

  // A built-in collection: its label is the shared rename map, its look is the
  // per-id style entry.
  if (!CATEGORIES.some((category) => category.id === id)) return state()
  const collections = data.settings.collections
  if (!collections.style[id] || typeof collections.style[id] !== 'object') collections.style[id] = {}
  const style = collections.style[id]
  if (typeof patch.label === 'string' && patch.label.trim()) {
    collections.renamed[id] = patch.label.trim().slice(0, 60)
  }
  if (HEX_COLOR.test(patch.color || '')) style.color = patch.color.toLowerCase()
  if (ICON_NAME.test(patch.icon || '')) style.icon = patch.icon
  persist()
  return state()
}

function trashItems(ids) {
  const targets = new Set(ids || [])
  const now = Date.now()
  data.items = data.items.map((item) =>
    targets.has(item.id) && !item.trashedAt
      ? { ...item, trashedAt: now, trashedFrom: item.category || 'other' }
      : item,
  )
  persist()
  return state()
}

function restoreItems(ids) {
  const targets = new Set(ids || [])
  data.items = data.items.map((item) => {
    if (!targets.has(item.id) || !item.trashedAt) return item
    const next = { ...item }
    delete next.trashedAt
    if (next.trashedFrom) {
      next.category = next.trashedFrom
      delete next.trashedFrom
    }
    return next
  })
  persist()
  return state()
}

function setCategoryMany(ids, category) {
  const targets = new Set(ids || [])
  if (!category) return state()
  data.items = data.items.map((item) => (targets.has(item.id) ? { ...item, category } : item))
  persist()
  return state()
}

function setSettings(patchObj) {
  data.settings = { ...data.settings, ...patchObj }
  persist()
}

function prune() {
  const keep = new Set(data.items.map((i) => i.thumb).filter(Boolean))
  let removed = 0
  for (const name of fs.readdirSync(thumbsDir())) {
    if (!keep.has(name)) {
      try {
        fs.unlinkSync(path.join(thumbsDir(), name))
        thumbCache.delete(name)
        removed++
      } catch {
        /* ignore */
      }
    }
  }
  return removed
}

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

function cleanTitle(raw, author) {
  const result = tidyTitle(raw, author)
  return result || String(raw || '').trim()
}

module.exports = {
  init,
  flush,
  state,
  add,
  remove,
  patch,
  cleanTitle,
  setCategory,
  setFavorite,
  setTitle,
  setProgress,
  setPlaybackRate,
  setWatched,
  reorderCollection,
  raw,
  setSettings,
  prune,
  thumbsDir,
  pinCollection,
  unpinCollection,
  renameCollection,
  clearCollection,
  trashItem,
  restoreItem,
  emptyTrash,
  addCollection,
  deleteCollection,
  restoreCollection,
  updateCollection,
  trashItems,
  restoreItems,
  setCategoryMany,
}
