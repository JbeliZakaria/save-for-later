// The browser side of Save for Later.
//
// The app's screen asks `window.later` for everything it shows: the library, the
// collections, the player, the download. Inside Electron that object is built
// from the preload script. On the website this script builds the same object out
// of HTTP calls, and keeps the visitor's own library in their browser, so the
// site needs no accounts and two visitors never share a shelf.
//
// The server only does the parts a browser cannot: reading a page with yt-dlp,
// relaying a playable link, and building a file to download.

;(function () {
  const STORE = 'save-for-later.library.v1'

  const DEFAULT_SETTINGS = {
    // Nothing is read from the visitor's browser; the server has its own cookies
    // file when a site needs a session.
    useChromeCookies: false,
    startView: 'welcome',
    clipboardWatch: false,
    startOnLogin: false,
    minimizeToTray: false,
    closeToTray: false,
    updateFeedUrl: '',
    cookiesFile: '',
    downloadFolder: '',
    uiScale: 1,
    collections: { pinned: [], renamed: {}, custom: [], order: {}, style: {} },
  }

  let data = load()
  let builtins = Array.isArray(window.__laterCategories) ? window.__laterCategories : []

  function load() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORE) || '{}')
      const items = Array.isArray(parsed.items) ? parsed.items.filter((item) => item && item.id) : []
      const settings = { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) }
      const collections = settings.collections && typeof settings.collections === 'object' ? settings.collections : {}
      settings.collections = {
        pinned: Array.isArray(collections.pinned) ? collections.pinned : [],
        renamed: collections.renamed && typeof collections.renamed === 'object' ? collections.renamed : {},
        custom: Array.isArray(collections.custom) ? collections.custom : [],
        order: collections.order && typeof collections.order === 'object' ? collections.order : {},
        style: collections.style && typeof collections.style === 'object' ? collections.style : {},
      }
      for (const item of items) {
        if (typeof item.favorite !== 'boolean') item.favorite = false
        if (typeof item.watched !== 'boolean') item.watched = false
        if (!Number.isFinite(Number(item.position))) item.position = 0
        if (!Number.isFinite(Number(item.duration))) item.duration = 0
      }
      return { items, settings }
    } catch {
      return { items: [], settings: { ...DEFAULT_SETTINGS, collections: { ...DEFAULT_SETTINGS.collections } } }
    }
  }

  function save() {
    try {
      localStorage.setItem(STORE, JSON.stringify(data))
    } catch {
      // A full browser store must not break the screen; the change lives in
      // memory until the tab closes.
    }
  }

  function shaped(item) {
    const copy = { ...item }
    // The cover is a server address, kept as-is so it survives a reload.
    if (copy.thumb && !/^(https?:|\/)/.test(copy.thumb)) copy.thumb = ''
    return copy
  }

  function state() {
    const items = []
    const trash = []
    for (const item of data.items) {
      if (item.trashedAt) trash.push(shaped(item))
      else items.push(shaped(item))
    }
    return {
      items,
      trash,
      settings: data.settings,
      categories: [...builtins.map((entry) => ({ ...entry })), ...data.settings.collections.custom],
    }
  }

  function patch(id, fn) {
    const index = data.items.findIndex((entry) => entry.id === id)
    if (index === -1) return
    data.items[index] = fn(data.items[index])
  }

  async function call(url, options) {
    const res = await fetch(url, options)
    const type = res.headers.get('content-type') || ''
    if (!type.includes('application/json')) {
      if (!res.ok) throw new Error('The server could not finish that request.')
      return null
    }
    return res.json()
  }

  function post(url, body) {
    return call(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    })
  }

  /* ------------------------------------------------------------- downloads */

  // One long-lived stream carries the progress of every download, the way the
  // app's own event did, so the card can show a percentage while it builds.
  const downloadListeners = new Set()
  const downloads = new Map()
  let progressSource = null

  function ensureProgress() {
    if (progressSource || typeof EventSource === 'undefined') return
    progressSource = new EventSource('/api/events')
    progressSource.onmessage = (event) => {
      let message
      try {
        message = JSON.parse(event.data)
      } catch {
        return
      }
      for (const listener of downloadListeners) listener(message)
    }
    progressSource.onerror = () => {
      // The browser reconnects on its own; a dead stream is retried fresh.
      try {
        progressSource.close()
      } catch {
        /* already closed */
      }
      progressSource = null
      setTimeout(ensureProgress, 4000)
    }
  }

  // A finished file is handed to the browser's own save dialog, which is the web
  // version of the app's Save-As box: the visitor picks the folder and the name.
  function handOver(job, name) {
    const link = document.createElement('a')
    link.href = '/api/file?job=' + encodeURIComponent(job) + '&name=' + encodeURIComponent(name || '')
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    link.remove()
  }

  async function download(id, kind) {
    const item = data.items.find((entry) => entry.id === id)
    if (!item) return { ok: false, error: 'That video is no longer in your library.' }
    const audio = kind === 'audio'
    const name = (item.title || 'video').replace(/[\\/:*?"<>|]/g, '').trim() || 'video'
    ensureProgress()

    try {
      const answer = await post('/api/download', { url: item.url, title: item.title, kind: audio ? 'audio' : 'video' })
      if (!answer || !answer.ok) return { ok: false, error: (answer && answer.error) || 'Could not start the download.' }
      const job = answer.job
      downloads.set(id, { job, kind: audio ? 'audio' : 'video' })

      // The file arrives once it is built, so the card keeps its percentage and
      // then the browser opens its save box.
      const watch = (message) => {
        if (!message || message.id !== job) return
        downloadListeners.delete(watch)
        downloadListeners.add(watch)
        if (message.phase === 'done') {
          downloadListeners.delete(watch)
          handOver(job, name + (audio ? '.mp3' : '.mp4'))
        }
      }
      downloadListeners.add(watch)
      return { ok: true, queued: true }
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) }
    }
  }

  /* ------------------------------------------------------------- collections */

  function collection(id) {
    const collections = data.settings.collections
    const entry = collections.custom.find((candidate) => candidate.id === id)
    if (entry) return entry
    return builtins.find((candidate) => candidate.id === id) || null
  }

  function newCollectionId() {
    return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  }

  const api = {
    // The screen asks whether its reader works before anything else, so the
    // answer has to come from the server that owns yt-dlp.
    info: async () => {
      try {
        const answer = await call('/api/info')
        if (answer && answer.ytdlp) return answer
      } catch {
        /* reported below */
      }
      return { ytdlp: { ok: false, error: 'The server is not answering.' }, version: '1.0.0 (web)' }
    },

    list: async () => state(),

    add: async (url, index, total, id) => {
      const answer = await post('/api/add', { url, id })
      if (!answer || !answer.ok) return { ok: false, url, error: (answer && answer.error) || 'Could not read that link.' }
      const item = answer.item
      // Saving the same link twice is almost always a slip.
      const existing = data.items.find(
        (entry) => String(entry.url).replace(/[?#].*$/, '') === String(item.url).replace(/[?#].*$/, '')
      )
      if (existing) return { ok: true, duplicate: true, item: shaped(existing), url }
      data.items.unshift(item)
      save()
      return { ok: true, item: shaped(item), url, index, total }
    },

    remove: async (id) => {
      data.items = data.items.filter((entry) => entry.id !== id)
      save()
      return state()
    },

    repairThumbs: async () => {
      for (const item of data.items) {
        if (!item.thumb) item.thumb = '/api/thumb?u=' + encodeURIComponent(item.url)
      }
      save()
      return state()
    },

    open: async (id) => {
      const item = data.items.find((entry) => entry.id === id)
      if (item) window.open(item.url, '_blank', 'noopener')
      return { ok: true }
    },

    download,
    showSaved: async (id) => {
      const entry = downloads.get(id)
      if (!entry) return { ok: false, error: 'No file has been saved for this video yet.' }
      return { ok: true, path: '/api/file?job=' + encodeURIComponent(entry.job) }
    },

    toggleWatched: async (id) => {
      const item = data.items.find((entry) => entry.id === id)
      if (item) {
        item.watched = !item.watched
        if (item.watched) item.position = 0
        save()
      }
      return state()
    },

    setWatched: async (id, watched) => {
      patch(id, (item) => ({ ...item, watched: Boolean(watched), position: watched ? 0 : Number(item.position) || 0 }))
      save()
      return state()
    },

    setProgress: async (id, position, duration) => {
      patch(id, (item) => {
        const pos = Math.max(0, Number(position) || 0)
        const dur = Math.max(0, Number(duration) || 0)
        const resumable = dur > 0 && pos > 2 && pos < dur - 8
        return {
          ...item,
          position: Math.round(pos * 10) / 10,
          duration: dur || Number(item.duration) || 0,
          lastPlayed: Date.now(),
          watched: resumable ? false : item.watched,
        }
      })
      save()
      return { ok: true }
    },

    setPlaybackRate: async (id, rate) => {
      const value = Number(rate)
      if (Number.isFinite(value) && value > 0) {
        patch(id, (item) => ({ ...item, playbackRate: value }))
        save()
      }
      return { ok: true }
    },

    reorder: async (id, ids) => {
      const collections = data.settings.collections
      const allowed = new Set(
        data.items.filter((item) => item.category === id && !item.trashedAt).map((item) => item.id)
      )
      const clean = (Array.isArray(ids) ? ids : []).filter((entry) => allowed.has(entry))
      if (clean.length) collections.order[id] = clean
      else delete collections.order[id]
      save()
      return state()
    },

    setCategory: async (id, category) => {
      patch(id, (item) => ({ ...item, category }))
      save()
      return state()
    },

    setCategoryMany: async (ids, category) => {
      const targets = new Set(ids || [])
      if (category) {
        data.items = data.items.map((item) => (targets.has(item.id) ? { ...item, category } : item))
        save()
      }
      return state()
    },

    setFavorite: async (id, favorite) => {
      patch(id, (item) => ({ ...item, favorite: Boolean(favorite), favoritedAt: favorite ? Date.now() : null }))
      save()
      return state()
    },

    setTitle: async (id, title) => {
      patch(id, (item) => ({ ...item, title: String(title || '').trim() || item.title, titleEdited: true }))
      save()
      return state()
    },

    pinCollection: async (id, pinned) => {
      const collections = data.settings.collections
      if (pinned) {
        if (!collections.pinned.includes(id)) collections.pinned.unshift(id)
      } else {
        collections.pinned = collections.pinned.filter((entry) => entry !== id)
      }
      save()
      return state()
    },

    renameCollection: async (id, name) => {
      const collections = data.settings.collections
      const trimmed = String(name || '').trim()
      if (trimmed) collections.renamed[id] = trimmed
      else delete collections.renamed[id]
      save()
      return state()
    },

    // Clearing a collection is recoverable: the videos move to Trash with their
    // collection remembered, exactly as they do in the app.
    clearCollection: async (id) => {
      const now = Date.now()
      data.items = data.items.map((item) =>
        item.category === id && !item.trashedAt
          ? { ...item, trashedAt: now, trashedFrom: item.category }
          : item
      )
      save()
      return state()
    },

    addCollection: async (name, color, icon) => {
      const label = String(name || '').trim().slice(0, 60)
      if (!label) return state()
      data.settings.collections.custom.push({
        id: newCollectionId(),
        label,
        color: /^#[0-9a-f]{6}$/i.test(color || '') ? String(color).toLowerCase() : '#5b7c99',
        icon: icon || 'folder',
      })
      save()
      return state()
    },

    updateCollection: async (id, patchObj = {}) => {
      const collections = data.settings.collections
      const entry = collections.custom.find((candidate) => candidate.id === id)
      if (entry) {
        if (typeof patchObj.label === 'string' && patchObj.label.trim()) entry.label = patchObj.label.trim().slice(0, 60)
        if (/^#[0-9a-f]{6}$/i.test(patchObj.color || '')) entry.color = String(patchObj.color).toLowerCase()
        if (patchObj.icon) entry.icon = patchObj.icon
        save()
        return state()
      }
      if (!builtins.some((candidate) => candidate.id === id)) return state()
      if (!collections.style[id] || typeof collections.style[id] !== 'object') collections.style[id] = {}
      if (typeof patchObj.label === 'string' && patchObj.label.trim()) {
        collections.renamed[id] = patchObj.label.trim().slice(0, 60)
      }
      if (/^#[0-9a-f]{6}$/i.test(patchObj.color || '')) collections.style[id].color = String(patchObj.color).toLowerCase()
      if (patchObj.icon) collections.style[id].icon = patchObj.icon
      save()
      return state()
    },

    deleteCollection: async (id) => {
      const collections = data.settings.collections
      const index = collections.custom.findIndex((entry) => entry.id === id)
      if (index === -1) return { snapshot: state(), undo: null }
      const entry = { ...collections.custom[index] }
      const itemIds = data.items.filter((item) => item.category === id && !item.trashedAt).map((item) => item.id)
      collections.custom = collections.custom.filter((candidate) => candidate.id !== id)
      collections.pinned = collections.pinned.filter((candidate) => candidate !== id)
      delete collections.renamed[id]
      data.items = data.items.map((item) => (item.category === id ? { ...item, category: 'other' } : item))
      save()
      return { snapshot: state(), undo: { entry, itemIds, index } }
    },

    restoreCollection: async (undo) => {
      if (!undo || !undo.entry || !undo.entry.id) return state()
      const collections = data.settings.collections
      if (!collections.custom.some((entry) => entry.id === undo.entry.id)) {
        const at = Math.min(Math.max(Number(undo.index) || 0, 0), collections.custom.length)
        collections.custom.splice(at, 0, { ...undo.entry })
      }
      const ids = new Set(undo.itemIds || [])
      data.items = data.items.map((item) => (ids.has(item.id) ? { ...item, category: undo.entry.id } : item))
      save()
      return state()
    },

    trashItem: async (id) => {
      patch(id, (item) =>
        item.trashedAt ? item : { ...item, trashedAt: Date.now(), trashedFrom: item.category || 'other' }
      )
      save()
      return state()
    },

    trashMany: async (ids) => {
      const targets = new Set(ids || [])
      const now = Date.now()
      data.items = data.items.map((item) =>
        targets.has(item.id) && !item.trashedAt
          ? { ...item, trashedAt: now, trashedFrom: item.category || 'other' }
          : item
      )
      save()
      return state()
    },

    restoreItem: async (id) => {
      patch(id, (item) => {
        const next = { ...item }
        delete next.trashedAt
        if (next.trashedFrom) {
          next.category = next.trashedFrom
          delete next.trashedFrom
        }
        return next
      })
      save()
      return state()
    },

    restoreMany: async (ids) => {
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
      save()
      return state()
    },

    emptyTrash: async () => {
      data.items = data.items.filter((item) => !item.trashedAt)
      save()
      return state()
    },

    setSettings: async (patchObj) => {
      data.settings = { ...data.settings, ...patchObj }
      save()
      return state()
    },

    /* --------------------------------------------------- the desktop shell */

    // Window controls, tray, clipboard watching and in-app updates belong to the
    // installed app. They return nothing here so the screen can ignore them.
    minimizeWindow: () => {},
    toggleMaximizeWindow: () => {},
    closeWindow: () => {},
    isMaximized: async () => false,
    onMaximized: () => () => {},
    onNavBack: () => () => {},
    onNavForward: () => () => {},
    onClipboardLink: () => () => {},
    onTrayPaste: () => () => {},
    onTrayLibrary: () => () => {},
    onUpdateProgress: () => () => {},
    onAutoQuality: () => () => {},
    onDownloadProgress: (cb) => {
      ensureProgress()
      downloadListeners.add(cb)
      return () => downloadListeners.delete(cb)
    },
    onProgress: (cb) => {
      // Saving one link reports the same stages the app prints on the card.
      const listener = (message) => cb(message)
      addListeners.add(listener)
      return () => addListeners.delete(listener)
    },

    openExternal: async (url) => {
      if (/^https?:/i.test(String(url))) window.open(url, '_blank', 'noopener')
      return { ok: true }
    },

    openDataFolder: async () => ({ ok: false, error: 'The library is stored in this browser.' }),
    pickCookiesFile: async () => ({
      ok: false,
      error: 'Cookies are set on the server, not chosen here.',
    }),
    clearCookiesFile: async () => ({ ok: true, state: state() }),

    updateInfo: async () => ({ ok: true, version: '1.0.0 (web)', ready: false, canUpdate: false }),
    checkUpdates: async () => ({ ok: true, upToDate: true }),
    downloadUpdate: async () => ({ ok: false, error: 'Nothing to download here.' }),
    installUpdate: async () => ({ ok: false, error: 'Nothing to install here.' }),

    /* --------------------------------------------------------------- player */

    streamUrl: async (url, refresh, options) => {
      const params = new URLSearchParams({ u: url })
      const height = Number(options && options.maxHeight) || 0
      if (height > 1) params.set('h', String(Math.round(height)))
      if (refresh) params.set('r', '1')
      try {
        return await call('/api/stream?' + params.toString())
      } catch {
        return null
      }
    },

    qualities: async (url) => {
      try {
        return (await call('/api/qualities?u=' + encodeURIComponent(url))) || []
      } catch {
        return []
      }
    },

    prewarmQualities: async (url) => {
      try {
        await call('/api/qualities?u=' + encodeURIComponent(url))
        return true
      } catch {
        return false
      }
    },

    autoQuality: async () => ({ label: 'Auto' }),
  }

  const addListeners = new Set()

  window.later = api

  // A page served without the list still works: it is fetched once afterwards.
  if (!builtins.length) {
    fetch('/api/categories')
      .then((res) => (res.ok ? res.json() : []))
      .then((list) => {
        builtins = Array.isArray(list) ? list : []
      })
      .catch(() => {})
  }

  // Saving reports "Fetching cover…" and the like through an event in the app.
  // The HTTP request is one call here, so the stages are announced around it.
  const originalAdd = api.add
  api.add = async (url, index, total, id) => {
    for (const listener of addListeners) listener({ id: '', index, total, stage: 'fetching' })
    const answer = await originalAdd(url, index, total, id)
    for (const listener of addListeners) {
      listener({
        id: (answer && answer.item && answer.item.id) || '',
        index,
        total,
        stage: answer && answer.ok ? 'done' : 'error',
        error: answer && answer.error,
      })
    }
    return answer
  }

  ensureProgress()
})()
