const els = {
  main: document.getElementById('main'),
  mainInner: document.getElementById('main-inner'),
  appBar: document.getElementById('app-bar'),
  appBarView: document.getElementById('app-bar-view'),
  winMinimize: document.getElementById('win-minimize'),
  winMaximize: document.getElementById('win-maximize'),
  winClose: document.getElementById('win-close'),
  nav: document.getElementById('nav'),
  collectionsNav: document.getElementById('collections'),
  addCollectionBtn: document.getElementById('add-collection'),
  collectionsCount: document.getElementById('collections-count'),
  tiles: document.getElementById('tiles'),
  recent: document.getElementById('recent'),
  homeBody: document.getElementById('home-body'),
  homeBlank: document.getElementById('home-blank'),
  greeting: document.getElementById('greeting'),
  gridAll: document.getElementById('grid-all'),
  allSub: document.getElementById('all-sub'),
  allBlank: document.getElementById('all-blank'),
  sideSearch: document.getElementById('side-search'),
  sideLabel: document.getElementById('side-label'),
  filterChips: document.getElementById('filter-chips'),
  platformSelect: document.getElementById('platform-select'),
  sortSelect: document.getElementById('sort-select'),
  settingsBtn: document.getElementById('open-settings'),
  viewWelcome: document.getElementById('view-welcome'),
  welcomePreview: document.getElementById('welcome-preview'),
  welcomeRecentList: document.getElementById('welcome-recent-list'),
  welcomeWindowCount: document.getElementById('welcome-window-count'),
  welcomeLibraryCount: document.getElementById('welcome-library-count'),
  viewHome: document.getElementById('view-home'),
  viewAll: document.getElementById('view-all'),
  viewCollection: document.getElementById('view-collection'),
  collectionTitle: document.getElementById('collection-title'),
  collectionSub: document.getElementById('collection-sub'),
  gridCollection: document.getElementById('grid-collection'),
  collectionBlank: document.getElementById('collection-blank'),
  collectionSort: document.getElementById('collection-sort'),
  emptyTrashAll: document.getElementById('empty-trash-all'),
  backHome: document.getElementById('back-home'),
  composer: document.getElementById('composer'),
  composerDock: document.getElementById('composer-dock'),
  composerCount: document.getElementById('composer-count'),
  input: document.getElementById('input'),
  submit: document.getElementById('submit'),
  cookies: document.getElementById('settings-cookies'),
  warn: document.getElementById('warn'),
  toasts: document.getElementById('toasts'),
  playerModal: document.getElementById('player-modal'),
  playerFrame: document.querySelector('.player-frame'),
  playerBackdrop: document.getElementById('player-backdrop'),
  playerBody: document.getElementById('player-body'),
  playerCloseBtn: document.getElementById('player-close-btn'),
  playerControls: document.getElementById('player-controls'),
  playerPlay: document.getElementById('player-play'),
  playerReplay: document.getElementById('player-replay'),
  playerSwitching: document.getElementById('player-switching'),
  playerSeek: document.getElementById('player-seek'),
  playerMute: document.getElementById('player-mute'),
  playerVolume: document.getElementById('player-volume'),
  playerTime: document.getElementById('player-time'),
  playerFullscreen: document.getElementById('player-fullscreen'),
  playerQualityBtn: document.getElementById('player-quality-btn'),
  playerQualityMenu: document.getElementById('player-quality-menu'),
  playerRateBtn: document.getElementById('player-rate-btn'),
  playerRateMenu: document.getElementById('player-rate-menu'),
}

const state = {
  items: [],
  trash: [],
  settings: {},
  categories: [],
  view: { name: 'welcome' },
  query: '',
  renamingId: null,
  editingTitleId: null,
  pending: new Map(),
  busy: false,
  sort: 'newest',
  filter: 'all',
  platform: 'all',
  collectionSort: 'newest',
  history: [{ name: 'welcome' }],
  historyIndex: 0,
  navigating: false,
}

/* ---------------------------------------------------------------- loader */

const appLoader = document.getElementById('app-loader')
let loaderGone = false

// Hand the painted loader over to the app. A hard timer covers the case where
// booting throws, so the overlay can never be left sitting over the window.
function hideLoader() {
  if (loaderGone) return
  loaderGone = true
  document.body.classList.add('is-ready')
  setTimeout(() => {
    if (appLoader) appLoader.hidden = true
  }, 340)
}

setTimeout(hideLoader, 5000)

// Favorites is a collection that lives beside the auto-sorted ones: an item
// keeps its own category and can be starred at the same time.
const FAVORITES = { id: 'favorites', label: 'Favorites', hue: 45, color: '#fde74c' }
// Trash is where a cleared collection goes, so nothing disappears by accident.
const TRASH = { id: 'trash', label: 'Trash', hue: 0 }

function isFavorites(id) {
  return id === FAVORITES.id
}

function isTrash(id) {
  return id === TRASH.id
}

function favoriteItems() {
  return state.items
    .filter((item) => item.favorite)
    .sort((a, b) => (b.favoritedAt || 0) - (a.favoritedAt || 0))
}

function collectionOrder(id) {
  const order = state.settings && state.settings.collections && state.settings.collections.order
  return order && Array.isArray(order[id]) ? order[id] : []
}

function collectionItems(id) {
  if (isTrash(id)) return state.trash
  if (isFavorites(id)) return favoriteItems()

  const list = state.items.filter((item) => item.category === id)
  const mode = state.collectionSort === 'oldest' ? 'oldest' : 'newest'
  // A position chosen by hand wins over the date, so a dragged card stays where
  // it was put while the select keeps reading Newest or Oldest.
  const order = collectionOrder(id)
  if (order.length) {
    const rank = new Map(order.map((itemId, index) => [itemId, index]))
    // A video saved after the arrangement was made has no position in it. It is
    // new, so Newest first has to put it in front of the arranged cards; the
    // old fallback ranked it last, which is why a fresh paste never showed up
    // at the top of a collection that had ever been dragged into an order.
    const unplaced = mode === 'oldest' ? Number.MAX_SAFE_INTEGER : -1
    const rankOf = (item) => (rank.has(item.id) ? rank.get(item.id) : unplaced)
    return [...list].sort((a, b) => {
      const left = rankOf(a)
      const right = rankOf(b)
      if (left !== right) return left - right
      // The arranged cards keep their places; only the unplaced ones need a
      // date between themselves.
      return SORTERS[mode](a, b)
    })
  }
  return [...list].sort(SORTERS[mode])
}

document.addEventListener(
  'wheel',
  (event) => {
    if (state.view.name === 'welcome') event.preventDefault()
  },
  { passive: false },
)

/* ---------------------------------------------------------------- boot */

async function boot() {
  const snapshot = await window.later.list()
  applySnapshot(snapshot)
  els.cookies.checked = state.settings.useChromeCookies !== false

  const brand = document.getElementById('brand')
  const openWelcome = () => {
    if (state.view.name !== 'welcome') go({ name: 'welcome' })
  }
  brand.addEventListener('click', openWelcome)
  brand.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    openWelcome()
  })

  // Custom window buttons. Kept behind presence checks so harness pages that
  // load the renderer with a smaller preload still boot cleanly.
  const {
    minimizeWindow,
    toggleMaximizeWindow,
    closeWindow,
    onMaximized,
    isMaximized,
  } = window.later
  if (els.winMinimize && minimizeWindow) {
    els.winMinimize.addEventListener('click', () => minimizeWindow())
    els.winMaximize.addEventListener('click', () => toggleMaximizeWindow())
    els.winClose.addEventListener('click', () => closeWindow())

    const applyMaximized = (value) => {
      const maximized = Boolean(value)
      document.body.classList.toggle('is-window-maximized', maximized)
      els.winMaximize.setAttribute('aria-label', maximized ? 'Restore' : 'Maximize')
      els.winMaximize.title = maximized ? 'Restore' : 'Maximize'
    }
    if (onMaximized) onMaximized(applyMaximized)
    if (isMaximized) isMaximized().then(applyMaximized).catch(() => {})
  }

  document.getElementById('welcome-paste').addEventListener('click', () => els.input.focus())
  const onboardingPaste = document.getElementById('onboarding-paste')
  if (onboardingPaste) onboardingPaste.addEventListener('click', () => els.input.focus())
  els.welcomePreview.addEventListener('click', (event) => {
    const button = event.target.closest('[data-welcome-action]')
    if (!button) {
      const row = event.target.closest('.welcome-mini-item[data-item-id]')
      const rowItem = row && state.items.find((entry) => entry.id === row.dataset.itemId)
      if (rowItem) openPlayer(rowItem)
      return
    }

    const action = button.dataset.welcomeAction
    if (action === 'library') {
      go({ name: 'home' })
      return
    }

    if (action === 'paste') {
      els.input.focus()
      return
    }

    const item = state.items.find((entry) => entry.id === button.dataset.id)
    if (!item) return

    if (action === 'play') openPlayer(item)
    else if (action === 'open') window.later.open(item.id)
    else if (action === 'collection') {
      go({ name: 'collection', category: item.category || 'other' })
      requestAnimationFrame(() => {
        const card = [...document.querySelectorAll('.card[data-id]')].find((entry) => entry.dataset.id === item.id)
        if (!card) return
        if (lenis) lenis.scrollTo(card, { offset: -72, duration: 0.65 })
        else card.scrollIntoView({ behavior: 'smooth', block: 'center' })
        card.classList.add('is-welcome-target')
        setTimeout(() => card.classList.remove('is-welcome-target'), 1800)
      })
    }
  })
  // Settings can make the library the first screen; the welcome hero stays the
  // default for a brand-new install.
  const start = state.settings.startView
  if (start === 'home' || start === 'all') {
    state.view = { name: start }
    state.history = [state.view]
    state.historyIndex = 0
  }

  render()
  initMotion()
  animateView()
  hideLoader()

  // Rebuilding a missing cover costs one yt-dlp run per video. Doing that at
  // launch put extractor processes in front of the first paint and the first
  // playback, so it waits until the app has been open for a moment.
  setTimeout(repairMissingThumbs, 9000)

  const handleMouseButton = (event) => {
    if (event.button === 3) {
      event.preventDefault()
      goBack()
    } else if (event.button === 4) {
      event.preventDefault()
      goForward()
    }
  }
  document.addEventListener('mousedown', handleMouseButton)

  document.addEventListener('keydown', (event) => {
    if (event.altKey && event.key === 'ArrowLeft') {
      event.preventDefault()
      goBack()
    } else if (event.altKey && event.key === 'ArrowRight') {
      event.preventDefault()
      goForward()
    }
  })

  if (window.later.onNavBack) window.later.onNavBack(() => goBack())
  if (window.later.onNavForward) window.later.onNavForward(() => goForward())

  // A link copied in any other app can be saved with one click. It is only a
  // suggestion: nothing enters the library until the toast is accepted.
  if (window.later.onClipboardLink) {
    window.later.onClipboardLink(({ url, host, platform }) => {
      if (!url || state.busy) return
      const source = platform && platform !== host ? `this ${platform} video` : 'this link'
      toast(`Link copied — save ${source}?`, false, {
        label: 'Save',
        run: async () => {
          await addLinks([url])
        },
      })
    })
  }

  if (window.later.onTrayPaste) {
    window.later.onTrayPaste(() => {
      els.input.focus()
      els.input.select()
    })
  }

  if (window.later.onTrayLibrary) {
    window.later.onTrayLibrary(() => {
      if (state.view.name !== 'home') go({ name: 'home' })
      els.input.focus()
    })
  }


  // Ask after the first frames: a probe on launch competes with the window opening.
  const checkYtdlp = () =>
    window.later.info().then((info) => {
      if (info.ytdlp.ok) return
      els.warn.hidden = false
      els.warn.textContent =
        'The video reader that ships with Later is missing. Re-download the app, or install yt-dlp and put it on your PATH, then reopen Later.'
    })
  if (typeof requestIdleCallback === 'function') requestIdleCallback(checkYtdlp, { timeout: 2500 })
  else setTimeout(checkYtdlp, 1200)
}

// The speeds the player offers. The choice is stored on the video itself, so
// changing one video's speed leaves every other video alone.
const PLAYER_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2]
let playerRate = 1

function normalizeRate(value) {
  const rate = Number(value)
  return PLAYER_RATES.includes(rate) ? rate : 1
}

function applySnapshot(snapshot) {
  state.items = snapshot.items || []
  state.trash = snapshot.trash || []
  state.settings = snapshot.settings || {}
  state.categories = snapshot.categories || state.categories
}

/* ---------------------------------------------------------------- add */

const LINK_PATTERN = /https?:\/\/[^\s<>"']+/gi

function extractLinks(text) {
  // A pasted list separates its links with commas or semicolons as often as with
  // a new line. Neither mark belongs to an address, so they split one before
  // the links are read.
  const clean = String(text)
    .replace(/[,;|]+(?=\s*https?:\/\/)/gi, ' ')
    .replace(/[,;|]+(?=\s*[a-z0-9-]+\.[a-z0-9-]+\/)/gi, ' ')
  const withScheme = clean.match(LINK_PATTERN) || []
  const rest = clean.replace(LINK_PATTERN, ' ')
  const bare = rest
    .split(/\s+/)
    .filter((token) => /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(token))

  return [...withScheme, ...bare].map((link) => link.replace(/[),.;]+$/, '')).filter(Boolean)
}

// The big video sites carry the post in the address, so a channel, a profile or
// a search page is a page about many videos and holds nothing to save. Those are
// refused here, before any reading starts, rather than spinning for ever. A site
// this app does not recognise is still handed to the reader.
function videoLinkProblem(input) {
  let url
  try {
    const raw = String(input || '').trim()
    url = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw.replace(/^\/+/, ''))
  } catch {
    return 'That is not a link.'
  }
  if (!/^https?:$/.test(url.protocol)) return 'That is not a link.'

  const host = url.hostname.replace(/^www\./i, '').toLowerCase()
  const path = url.pathname.replace(/\/+$/, '') || '/'
  const site = (name) => host === name || host.endsWith('.' + name)
  const notVideo = (label) => `That ${label} link is not a single video. Open the video and paste its own address.`

  // Share links are what a phone's Share button hands you: Facebook's
  // /share/r/…, Instagram's /share/reel/… and TikTok's /share/video/… hide a
  // real video behind a short code, so they go to the reader rather than the
  // stricter per-site checks below, which only know the long addresses.
  if (/^\/share\//.test(path)) return ''

  if (site('youtube.com') || site('youtube-nocookie.com')) {
    if (path === '/watch' && url.searchParams.get('v')) return ''
    if (/^\/(shorts|embed|live)\/[^/]+/.test(path)) return ''
    return notVideo('YouTube')
  }
  if (host === 'youtu.be') return path === '/' ? notVideo('YouTube') : ''

  if (site('tiktok.com')) {
    if (/^\/@[^/]+\/video\/\d+/.test(path) || /^\/(t|v)\/[^/]+/.test(path)) return ''
    if (/^(vm|vt)\./.test(host)) return ''
    return notVideo('TikTok')
  }

  if (site('instagram.com')) {
    if (/^\/(reel|reels|p|tv)\/[^/]+/.test(path)) return ''
    return notVideo('Instagram')
  }

  if (site('facebook.com') || site('fb.com') || host === 'fb.watch') {
    if (host === 'fb.watch' || /^\/watch/.test(path)) return ''
    if (/^\/(reel|reels|video|v)\b/.test(path)) return ''
    if (/^\/[^/]+\/videos\//.test(path)) return ''
    return notVideo('Facebook')
  }

  if (site('x.com') || site('twitter.com')) {
    if (/\/status(es)?\/\d+/.test(path)) return ''
    return notVideo('X')
  }

  if (site('vimeo.com')) {
    if (/^\/(video\/)?\d+/.test(path) || /^\/channels\/[^/]+\/\d+/.test(path)) return ''
    return notVideo('Vimeo')
  }

  if (site('twitch.tv')) {
    if (/^\/videos\/\d+/.test(path) || /\/[^/]+\/clip\//.test(path) || /^\/clip\//.test(path)) return ''
    return notVideo('Twitch')
  }

  if (site('reddit.com')) return /\/comments\/[^/]+/.test(path) ? '' : notVideo('Reddit')

  if (site('dailymotion.com') || host === 'dai.ly') {
    if (host === 'dai.ly' || /^\/(video|embed\/video)\/[^/]+/.test(path)) return ''
    return notVideo('Dailymotion')
  }

  return ''
}

// Every save has to end with an answer: the paste bar is shared by all links, so
// one save that never returns used to leave every later paste looking dead.
const SAVE_DEADLINE = 100_000

function withDeadline(promise, ms) {
  let timer = 0
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('deadline')), ms)
  })
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer))
}

els.composer.addEventListener('submit', async (event) => {
  event.preventDefault()

  const links = extractLinks(els.input.value)
  if (!links.length) {
    toast('Paste a link first.')
    return
  }

  els.input.value = ''
  resize()
  await addLinks(links)
})

// The one path every save goes through: the paste bar, a clipboard suggestion
// and an imported list all land here.
async function addLinks(links, { quiet = false } = {}) {
  if (!Array.isArray(links) || !links.length) return { added: 0, duplicates: 0, failed: 0, total: 0 }
  if (state.busy) {
    if (!quiet) toast('Still saving the last link — try again in a moment.')
    return { added: 0, duplicates: 0, failed: 0, total: links.length }
  }

  // A profile, a channel or a search page is skipped with a sentence instead of
  // a card that loads for ever; the links that are videos carry on together.
  const usable = []
  const skipped = []
  for (const link of links) {
    const problem = videoLinkProblem(link)
    if (problem) skipped.push(problem)
    else usable.push(link)
  }
  if (!usable.length) {
    toast(skipped.length > 1 ? `${skipped.length} links were skipped — they are not videos.` : skipped[0], true)
    return { added: 0, duplicates: 0, failed: skipped.length, total: links.length }
  }
  if (skipped.length) {
    toast(skipped.length > 1 ? `${skipped.length} links were skipped — they are not videos.` : skipped[0], true)
  }
  links = usable

  state.busy = true
  els.submit.disabled = true
  state.pending.clear()
  links.forEach((url, index) => state.pending.set(index, { url, stage: 'fetching' }))

  // The welcome and collection screens have no grid where a pending card can
  // appear, so move to the library and show the save working.
  if (state.view.name === 'welcome' || state.view.name === 'collection') go({ name: 'home' })
  else render()

  let added = 0
  let duplicates = 0
  let failed = 0

  // Links are saved side by side instead of one behind the other: pasting five
  // of them used to mean waiting for four saves that had not started yet.
  const CONCURRENT_SAVES = 3
  let cursor = 0
  let lastRender = 0
  const renderSoon = (force = false) => {
    const now = Date.now()
    if (!force && now - lastRender < 220) return
    lastRender = now
    render()
  }

  const saveOne = async () => {
    while (cursor < links.length) {
      const index = cursor++
      let result
      try {
        result = await withDeadline(window.later.add(links[index], index, links.length), SAVE_DEADLINE)
      } catch (error) {
        result = {
          ok: false,
          error:
            String((error && error.message) || '') === 'deadline'
              ? 'That link took too long to read. Make sure it is a single video link.'
              : 'Could not save that link.',
        }
      }
      state.pending.delete(index)

      if (result.ok && !result.duplicate) {
        state.items.unshift(result.item)
        added++
        animateNewCard(result.item.id)
      } else if (result.ok && result.duplicate) {
        duplicates++
        if (!quiet) {
          toast('Already in your library — opening it.')
          revealItem(result.item)
        }
      } else {
        failed++
        if (!quiet) toast(result.error || 'Could not save that link.', true)
      }

      // Importing a few hundred links should not rebuild the grid hundreds of
      // times; the progress cards still update through the pending queue.
      renderSoon(quiet ? index % 3 === 0 || index === links.length - 1 : false)
    }
  }

  try {
    const workers = Array.from({ length: Math.min(CONCURRENT_SAVES, links.length) }, saveOne)
    await Promise.all(workers)
  } finally {
    state.busy = false
    els.submit.disabled = false
    render()
    pumpWarmQueue()
  }

  return { added, duplicates, failed, total: links.length }
}

window.later.onProgress((message) => {
  const entry = state.pending.get(message.index)
  if (!entry) return
  entry.stage = message.stage
  const label = document.querySelector(`[data-pending="${message.index}"] .pending-label-text`)
  if (label) label.textContent = stageLabel(message.stage)
})

/* ---------------------------------------------------------------- routing */

function applyView(view) {
  state.view = view
  state.query = ''
  state.collectionSort = 'newest'
  selection.active = false
  selection.ids.clear()
  if (els.sideSearch) els.sideSearch.value = ''
  render()
  scrollMainToTop()
  animateView()
}

function go(view) {
  if (state.navigating) return
  state.history = state.history.slice(0, state.historyIndex + 1)
  state.history.push(view)
  state.historyIndex = state.history.length - 1
  applyView(view)
}

let lastNavAt = 0

function goBack() {
  const now = Date.now()
  if (now - lastNavAt < 80) return
  if (state.historyIndex <= 0) return
  lastNavAt = now
  state.navigating = true
  state.historyIndex -= 1
  applyView(state.history[state.historyIndex])
  state.navigating = false
}

function goForward() {
  const now = Date.now()
  if (now - lastNavAt < 80) return
  if (state.historyIndex >= state.history.length - 1) return
  lastNavAt = now
  state.navigating = true
  state.historyIndex += 1
  applyView(state.history[state.historyIndex])
  state.navigating = false
}

function goHome() {
  go({ name: 'home' })
}

els.nav.addEventListener('click', (event) => {
  const button = event.target.closest('[data-view]')
  if (button) go({ name: button.dataset.view })
})

els.collectionsNav.addEventListener('click', (event) => {
  if (event.target.closest('.more') || event.target.closest('.rename-input')) return
  const button = event.target.closest('[data-collection]')
  if (button && !button.classList.contains('is-editing')) go({ name: 'collection', category: button.dataset.collection })
})

document.querySelectorAll('[data-view]').forEach((button) => {
  if (button.closest('#nav') || button.closest('#collections')) return
  button.addEventListener('click', () => go({ name: button.dataset.view }))
})

els.backHome.addEventListener('click', () => go({ name: 'home' }))

if (els.addCollectionBtn) {
  els.addCollectionBtn.addEventListener('click', async () => {
    const draft = await openCollectionDialog()
    if (!draft) return
    applySnapshot(await window.later.addCollection(draft.name, draft.color, draft.icon))
    render()
    toast(`Collection “${draft.name}” created.`)
  })
}

/* ---------------------------------------------------------------- motion */

const reduceMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
const gsap = reduceMotion ? null : window.gsap || null
let lenis = null
let resizeFrame = 0

function initMotion() {
  if (window.Lenis && !reduceMotion) {
    lenis = new window.Lenis({
      wrapper: els.main,
      content: els.mainInner,
      smoothWheel: true,
      duration: 0.9,
      wheelMultiplier: 1,
    })

    if (state.view.name === 'welcome') lenis.stop()

    if (gsap) {
      gsap.ticker.add((time) => lenis.raf(time * 1000))
      gsap.ticker.lagSmoothing(0)
    } else {
      const loop = (time) => {
        lenis.raf(time)
        requestAnimationFrame(loop)
      }
      requestAnimationFrame(loop)
    }
  }

  // The shell entrance is a CSS animation, never a GSAP tween: a tween that
  // never gets a frame (hidden window, throttled renderer) would leave these
  // nodes at its start values for the whole session. The animation starts
  // from partial opacity so even a stalled one stays legible, and the header
  // and brand are not animated at all.
  const sidebar = document.querySelector('.sidebar')
  if (sidebar && !reduceMotion) {
    sidebar.classList.remove('is-entering')
    void sidebar.offsetWidth
    sidebar.classList.add('is-entering')
  }
  scheduleVisibilityRelease()
}

/* Belt and braces: whatever an entrance animation does, drop its class and any
   inline hiding it wrote, so the sidebar and the header can never be left
   invisible. Runs on the first frames and once more after the animation. */
function scheduleVisibilityRelease() {
  const release = () => {
    document.querySelectorAll('.sidebar.is-entering, .app-bar.is-entering').forEach((node) =>
      node.classList.remove('is-entering'),
    )

    document.querySelectorAll('.sidebar, .app-bar, .sidebar *, .app-bar *').forEach((node) => {
      const inline = node.style
      if (inline.opacity === '0') inline.removeProperty('opacity')
      if (inline.visibility === 'hidden') inline.removeProperty('visibility')
    })
  }

  requestAnimationFrame(release)
  setTimeout(release, 1200)
  window.addEventListener('focus', release, { once: true })
}

function scrollMainToTop() {
  if (lenis && state.view.name !== 'welcome') lenis.scrollTo(0, { immediate: true })
  else els.main.scrollTop = 0
}

function scheduleLenisResize() {
  if (!lenis || resizeFrame) return
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = 0
    lenis.resize()
  })
}

function animateView() {
  if (!gsap) return

  const view = document.querySelector('.view:not([hidden])')
  if (!view) return

  // The bar belongs to the shell now, so it gets one entrance on every page
  // and never changes position between them. A CSS animation finishes even
  // when the window is in the background, unlike a paused GSAP tween.
  const shell = document.getElementById('composer-shell')
  if (shell) {
    shell.classList.remove('is-entering')
    void shell.offsetWidth
    shell.classList.add('is-entering')
  }

  if (view === els.viewWelcome) {
    const intro = gsap.timeline({ defaults: { ease: 'power2.out', overwrite: true } })
    intro
      .fromTo('.welcome-kicker', { autoAlpha: 0, y: 7 }, { autoAlpha: 1, y: 0, duration: 0.32 }, '-=0.2')
      .fromTo('#welcome-title', { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: 0.42 }, '-=0.16')
      .fromTo(
        '.welcome-description, .welcome-actions, .welcome-library-note',
        { autoAlpha: 0, y: 8 },
        { autoAlpha: 1, y: 0, duration: 0.32, stagger: 0.045 },
        '-=0.14',
      )
      .fromTo('.welcome-preview', { autoAlpha: 0, y: 14, scale: 0.99 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.5 }, '-=0.4')
    return
  }

  const head = view.querySelectorAll('.page-head > *')
  const sections = view.querySelectorAll('.section-head')
  const tiles = view.querySelectorAll('.tile')
  const cards = [...view.querySelectorAll('.card')].slice(0, 18)
  const blank = view.querySelectorAll('.blank:not([hidden]) > *')
  const cardStagger = cards.length > 12 ? 0.02 : 0.035

  if (head.length) {
    gsap.fromTo(
      head,
      { opacity: 0, y: 14 },
      { opacity: 1, y: 0, duration: 0.55, stagger: 0.06, ease: 'power3.out', overwrite: true },
    )
  }

  if (sections.length) {
    gsap.fromTo(
      sections,
      { opacity: 0, y: 10 },
      { opacity: 1, y: 0, duration: 0.45, stagger: 0.04, delay: 0.05, ease: 'power3.out', overwrite: true },
    )
  }

  if (tiles.length) {
    gsap.fromTo(
      tiles,
      { opacity: 0, y: 16 },
      { opacity: 1, y: 0, duration: 0.5, stagger: 0.045, delay: 0.06, ease: 'power3.out', overwrite: true },
    )
  }

  if (cards.length) {
    gsap.fromTo(
      cards,
      { opacity: 0, y: 18 },
      { opacity: 1, y: 0, duration: 0.5, stagger: cardStagger, delay: 0.08, ease: 'power3.out', overwrite: true },
    )
  }

  if (blank.length) {
    gsap.fromTo(
      blank,
      { opacity: 0, y: 12 },
      { opacity: 1, y: 0, duration: 0.5, stagger: 0.05, ease: 'power3.out', overwrite: true },
    )
  }
}

function animateNewCard(id) {
  if (!gsap) return
  const node = document.querySelector(`.card[data-id="${id}"]`)
  if (!node) return
  gsap.fromTo(node, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power3.out' })
}

/* Soft light that follows the pointer across a cover. Pointer events can fire
   far more often than the screen refreshes, and each write invalidates style
   and paint, so collapse them into one update per frame. */
let spotTarget = null
let spotX = 0
let spotY = 0
let spotFrame = 0

document.addEventListener(
  'pointermove',
  (event) => {
    const media = event.target instanceof Element ? event.target.closest('.card-media, .tile') : null
    if (!media) return
    spotTarget = media
    spotX = event.clientX
    spotY = event.clientY
    if (spotFrame) return
    spotFrame = requestAnimationFrame(() => {
      spotFrame = 0
      const node = spotTarget
      if (!node || !node.isConnected) return
      const rect = node.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      node.style.setProperty('--mx', `${(((spotX - rect.left) / rect.width) * 100).toFixed(1)}%`)
      node.style.setProperty('--my', `${(((spotY - rect.top) / rect.height) * 100).toFixed(1)}%`)
    })
  },
  { passive: true },
)

/* ---------------------------------------------------------------- render */

function render({ sidebar = true } = {}) {
  if (sidebar) renderSidebar()

  // Build the visible view only; the rest are rebuilt when they are opened.
  const name = state.view.name
  if (name === 'welcome') renderWelcome()
  else if (name === 'home') renderHome()
  else if (name === 'all') renderAll()
  else if (name === 'collection') renderCollection()

  updateAppBar()
  const view = state.view
  document.body.classList.toggle('welcome-mode', view.name === 'welcome')
  if (lenis) {
    if (view.name === 'welcome') lenis.stop()
    else lenis.start()
  }
  els.viewWelcome.hidden = view.name !== 'welcome'
  els.viewHome.hidden = view.name !== 'home'
  els.viewAll.hidden = view.name !== 'all'
  els.viewCollection.hidden = view.name !== 'collection'

  placeComposer()
  // Views that were rendered while selecting keep their ticks otherwise.
  if (!selection.active) {
    document.querySelectorAll('.card.is-selected').forEach((node) => node.classList.remove('is-selected'))
  }
  updateBulkBar()

  observePlayableCards()
  scheduleIdleWarm()
  scheduleLenisResize()
}

// One paste bar for the whole app: it lives in a single sticky shell at the top
// of the content area, so it never shifts when the page changes.
function placeComposer() {
  if (!els.composerDock) return
  const shell = document.getElementById('composer-shell')
  if (!shell) return
  if (els.composerDock.parentElement !== shell) shell.appendChild(els.composerDock)
}

// The app bar names the section you are in, so the top strip carries real
// information instead of being an empty title strip.
function updateAppBar() {
  const view = state.view
  if (els.appBar) els.appBar.classList.toggle('is-welcome', view.name === 'welcome')
  if (!els.appBarView) return
  let label = 'Welcome'
  if (view.name === 'home') label = 'Library'
  else if (view.name === 'all') label = state.query ? 'Search' : 'All videos'
  else if (view.name === 'collection') label = collectionLabel(view.category)
  els.appBarView.textContent = label
}

function renderWelcome() {
  const items = state.items.slice(0, 3)
  const stats = libraryStats()

  els.welcomeLibraryCount.textContent = stats.videos
    ? `${stats.videos} video${stats.videos === 1 ? '' : 's'} saved | ${stats.collections} collection${stats.collections === 1 ? '' : 's'}`
    : 'Your first save is only a link away'

  const recent = items.map((item) => `
    <div class="welcome-mini-item" data-item-id="${escapeHtml(item.id)}">
      <button class="welcome-mini-open" type="button" data-welcome-action="play" data-id="${escapeHtml(item.id)}" aria-label="Play ${escapeHtml(item.title || 'saved video')}">
      <span class="welcome-mini-thumb">
        ${item.thumb ? `<img src="${escapeHtml(fileUrl(item.thumb))}" alt="" draggable="false" />` : '<span class="welcome-mini-placeholder"></span>'}
        <span class="welcome-mini-action-icon" aria-hidden="true">▶</span>
      </span>
      <span class="welcome-mini-copy">
        <span class="welcome-mini-title">${escapeHtml(item.title || 'Untitled video')}</span>
        <span class="welcome-mini-meta">${escapeHtml(item.platform || 'Video')} · ${escapeHtml(item.author || 'Saved to your library')}</span>
      </span>
      </button>
      <button class="welcome-mini-more" type="button" data-welcome-action="collection" data-id="${escapeHtml(item.id)}" aria-label="Find ${escapeHtml(item.title || 'saved video')} in its collection" title="Open in collection">→</button>
    </div>`).join('')

  els.welcomeWindowCount.textContent = String(items.length).padStart(2, '0')
  els.welcomeRecentList.innerHTML = recent || '<p class="welcome-empty-recent">Your saved videos will appear here.</p>'

  els.welcomeRecentList.querySelectorAll('.welcome-mini-item[data-item-id]').forEach((row) => {
    const showHover = () => row.classList.add('is-pointer-over')
    const hideHover = () => row.classList.remove('is-pointer-over')
    row.addEventListener('pointerenter', showHover)
    row.addEventListener('pointerleave', hideHover)
    row.addEventListener('mouseenter', showHover)
    row.addEventListener('mouseleave', hideHover)
    row.addEventListener('focusin', showHover)
    row.addEventListener('focusout', (event) => {
      const nextTarget = event.relatedTarget
      if (!(nextTarget instanceof Node && row.contains(nextTarget))) hideHover()
    })
  })
}

/* Warm a link as soon as the pointer (or the keyboard) reaches its cover, so
   pressing play finds the stream already resolved. */

const warmedUrls = new Set()
const warmQueue = []
// Starting yt-dlp costs about a second of CPU before it does any work, so warm
// one link at a time, with a short gap so runs never stack up.
const WARM_CONCURRENCY = 1
const WARM_GAP = 700
let warmActive = 0
let warmTimer = 0
// When the last background pass finished. A pass over the whole library is the
// difference between clicking a cover and waiting 3-6 s for an extraction, and
// opening it at once, so it is repeated once the links are likely to have
// expired (a signed stream URL lives for hours, not forever).
let warmPassDone = 0

function enqueueWarm(url) {
  if (!url || warmedUrls.has(url)) return
  warmedUrls.add(url)
  warmQueue.push(url)
  pumpWarmQueue()
}

function warmUrl(url) {
  // Hovering the covers must not compete with a save or a video already playing.
  if (state.busy || playerItem) return
  enqueueWarm(url)
}

function pumpWarmQueue() {
  clearTimeout(warmTimer)
  // A save, or the player the viewer just opened, gets the machine to itself.
  if (state.busy || playerItem) return
  if (warmActive >= WARM_CONCURRENCY || !warmQueue.length) {
    if (!warmActive && !warmQueue.length) warmPassDone = Date.now()
    return
  }
  while (warmActive < WARM_CONCURRENCY && warmQueue.length) {
    const url = warmQueue.shift()
    warmActive++
    window.later
      .streamUrl(url)
      .catch(() => null)
      .then((stream) => {
        // A link that could not be resolved is retried when it is clicked.
        if (!stream) warmedUrls.delete(url)
      })
      .finally(() => {
        warmActive--
        clearTimeout(warmTimer)
        warmTimer = setTimeout(pumpWarmQueue, WARM_GAP)
      })
  }
}

// Warming used to start for every cover that scrolled into view, so opening the
// library fired several extractor runs while the window was still drawing.
// One delegated listener now warms only the cover the pointer or focus is on.
let warmBound = false

// Resolve the whole library in the background, starting once the screen has
// settled and continuing one link at a time. The queue pauses itself whenever a
// save or the player is running, so this only ever uses idle time.
let idleWarmTimer = 0

function queueWarmPass() {
  if (!state.items.length) return
  for (const item of state.items) enqueueWarm(item.url)
}

function scheduleIdleWarm() {
  clearTimeout(idleWarmTimer)
  idleWarmTimer = setTimeout(() => {
    if (state.busy || playerItem) return
    queueWarmPass()
  }, 4000)
}

// Coming back to the app after a while: the cached links may have expired, so
// one more pass keeps the next click instant.
window.addEventListener('focus', () => {
  if (Date.now() - warmPassDone > 30 * 60 * 1000) scheduleIdleWarm()
})

// A new line-speed answer changes the size Auto asks for, so every link cached
// at the old one is stale: clear the pass and warm the library at the new size.
window.later.onAutoQuality?.((info) => {
  if (info && info.label) autoQualityLabel = 'Auto (' + info.label + ')'
  warmedUrls.clear()
  scheduleIdleWarm()
})

function observePlayableCards() {
  if (warmBound) return
  warmBound = true

  const warmFrom = (event) => {
    const node = event.target instanceof Element ? event.target.closest('.card-media[data-play]') : null
    if (!node) return
    const item = state.items.find((entry) => entry.id === node.dataset.play)
    if (item) warmUrl(item.url)
  }

  els.main.addEventListener('pointerover', warmFrom, { passive: true })
  els.main.addEventListener('focusin', warmFrom)
}

function renderSidebar() {
  const counts = countByCategory()
  const activeCollection = state.view.name === 'collection' ? state.view.category : null

  els.nav.querySelectorAll('[data-view]').forEach((button) => {
    const isActive =
      (button.dataset.view === 'home' && state.view.name === 'home') ||
      (button.dataset.view === 'all' && state.view.name === 'all')
    button.classList.toggle('is-active', isActive)
  })

  const customIds = ((state.settings.collections && state.settings.collections.custom) || []).map(
    (entry) => entry.id,
  )
  const sorted = [...state.categories]
    .filter((category) => (counts.get(category.id) || 0) > 0 || customIds.includes(category.id))
    .sort((a, b) => {
      const pa = isPinnedCategory(a.id)
      const pb = isPinnedCategory(b.id)
      if (pa !== pb) return pa ? -1 : 1
      return 0
    })

  const favoritesActive = state.view.name === 'collection' && isFavorites(state.view.category)
  const favoritesRow = `
    <div class="nav-row nav-favorites ${favoritesActive ? 'is-active' : ''}" data-collection="${FAVORITES.id}" title="Your starred videos">
      <button class="nav-item" type="button">
        ${starIcon()}
        <span class="nav-label">${FAVORITES.label}</span>
        <span class="nav-gap" aria-hidden="true"></span>
      </button>
    </div>`

  const trashCount = state.trash.length
  const trashActive = state.view.name === 'collection' && isTrash(state.view.category)
  const trashRow = `
    <div class="nav-row nav-trash ${trashActive ? 'is-active' : ''}" data-collection="${TRASH.id}" title="Cleared collections land here">
      <button class="nav-item" type="button">
        ${trashIcon()}
        <span class="nav-label">${TRASH.label}</span>
        <span class="nav-gap" aria-hidden="true"></span>
      </button>
      ${trashCount ? `<button class="more" data-more="${TRASH.id}" type="button" aria-label="Trash options">${icon('dots', 15, 'more-icon')}</button>` : ''}
    </div>`

  els.collectionsNav.innerHTML = favoritesRow + sorted
    .map((category) => {
      const label = collectionLabel(category.id)
      const pinned = isPinnedCategory(category.id)

      return `
      <div class="nav-row ${activeCollection === category.id ? 'is-active' : ''}" data-collection="${category.id}" ${pinned ? 'title="Pinned collection"' : ''}>
        <button class="nav-item" type="button">
          ${collectionIcon(category.icon, categoryColor(category), pinned)}
          <span class="nav-label">${escapeHtml(label)}</span>
          <span class="nav-gap" aria-hidden="true"></span>
        </button>
        <button class="more" data-more="${category.id}" type="button" aria-label="Collection options">${icon('dots', 15, 'more-icon')}</button>
      </div>`
    })
    .join('') + trashRow

  els.collectionsNav.querySelectorAll('.more').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation()
      const moreId = button.dataset.more
      if (isTrash(moreId)) {
        openCollectionMenu(button, TRASH)
        return
      }
      const category = state.categories.find((entry) => entry.id === moreId)
      if (category) openCollectionMenu(button, category)
    })
  })
}

function renderHome() {
  const stats = libraryStats()
  const total = stats.videos

  els.greeting.textContent = total
    ? `${total} video${total === 1 ? '' : 's'} saved | ${stats.collections} collection${stats.collections === 1 ? '' : 's'}`
    : 'No videos saved yet'

  const hasContent = total > 0 || state.pending.size > 0
  els.homeBody.hidden = !hasContent
  els.homeBlank.hidden = hasContent

  if (!hasContent) {
    els.tiles.innerHTML = ''
    els.recent.innerHTML = ''
    els.collectionsCount.textContent = ''
    return
  }

  const tiles = stats.categories.map((category) =>
    tile(category, state.items.filter((item) => item.category === category.id).length),
  )
  if (stats.favorites) tiles.unshift(tile(FAVORITES, stats.favorites))

  els.collectionsCount.textContent = `${stats.collections}`
  els.tiles.innerHTML = tiles.join('')

  const cards = state.items.slice(0, 8).map(card).join('')
  els.recent.innerHTML = pendingCards() + cards || '<p class="sub">Nothing here yet.</p>'
}

function renderAll() {
  if (state.view.name !== 'all') return

  const filtered = visibleItems()
  const parts = []
  if (state.query) parts.push(`“${state.query}”`)
  if (state.filter !== 'all') parts.push(state.filter)
  if (state.platform !== 'all') parts.push(state.platform)
  els.allSub.textContent = `${filtered.length} video${filtered.length === 1 ? '' : 's'}${
    parts.length ? ' · ' + parts.join(' · ') : ''
  }`

  syncListControls()
  els.gridAll.innerHTML = pendingCards() + filtered.map(card).join('')
  els.allBlank.hidden = filtered.length > 0 || state.pending.size > 0
  els.gridAll.hidden = filtered.length === 0 && state.pending.size === 0
}

function renderCollection() {
  if (state.view.name !== 'collection') return

  const id = state.view.category
  const items = collectionItems(id)

  if (els.collectionSort) {
    els.collectionSort.hidden = isTrash(id) || isFavorites(id)
    els.collectionSort.value = state.collectionSort
  }
  // Emptying the Trash lives in its header, so it is visible without hunting
  // through menus, and disappears with the last trashed video.
  if (els.emptyTrashAll) els.emptyTrashAll.hidden = !isTrash(id) || items.length === 0

  els.collectionTitle.textContent = collectionLabel(id)
  els.collectionSub.textContent = isFavorites(id)
    ? `${items.length} favorite${items.length === 1 ? '' : 's'}`
    : `${items.length} video${items.length === 1 ? '' : 's'}`

  const heading = els.collectionBlank.querySelector('h2')
  const copy = els.collectionBlank.querySelector('p')

  if (isTrash(id)) {
    els.collectionSub.textContent =
      items.length === 0
        ? ''
        : `${items.length} video${items.length === 1 ? '' : 's'} · restore them, or delete for good`
    if (heading && copy) {
      heading.textContent = 'Trash is empty'
      copy.textContent = 'Clearing a collection moves its videos here, so nothing is lost by accident.'
    }
    els.gridCollection.innerHTML = items.map(trashCard).join('')
    els.collectionBlank.hidden = items.length > 0
    els.gridCollection.hidden = items.length === 0
    return
  }

  if (heading && copy) {
    if (isFavorites(id)) {
      heading.textContent = 'No favorites yet'
      copy.textContent = 'Star a video and it lands here, newest first.'
    } else {
      heading.textContent = 'Empty collection'
      copy.textContent = 'Save something that fits, or move a video here from All videos.'
    }
  }

  els.gridCollection.innerHTML = items.map(card).join('')
  els.collectionBlank.hidden = items.length > 0
  els.gridCollection.hidden = items.length === 0
}

function starIcon() {
  return icon('star')
}

function trashIcon() {
  return icon('trash')
}

// Always #rrggbb: the colour picker can only show a hex colour, so a built-in
// collection's hue is converted once here instead of leaking hsl() strings.
function hslToHex(hue, sat = 40, light = 62) {
  const h = ((Number(hue) || 0) % 360 + 360) % 360
  const s = sat / 100
  const l = light / 100
  const k = (n) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  const to = (n) => Math.round(255 * f(n)).toString(16).padStart(2, '0')
  return `#${to(0)}${to(8)}${to(4)}`
}

function categoryColor(category) {
  if (!category) return '#8a8a94'
  if (typeof category.color === 'string' && category.color) return category.color
  if (Number.isFinite(category.hue)) return hslToHex(category.hue)
  return '#8a8a94'
}

// Geometry lives in icons.js (Lucide, ISC): one 24px outline set drawn with a
// single stroke, cap and join, so no icon looks hand-made next to another.
const ICON_PATHS = window.APP_ICON_PATHS || {}

function icon(name, size = 18, className = 'nav-icon') {
  const body = ICON_PATHS[name] || ICON_PATHS.folder || ''
  return `<svg class="${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
}

// Each collection keeps its own colour, so the sidebar reads at a glance; the
// history records also reuse this with a literal colour.
function collectionIcon(name, color = null) {
  const svg = icon(name, 18, 'nav-icon')
  if (!color) return svg
  return svg.replace('class="nav-icon"', `class="nav-icon" style="color: ${color}"`)
}

function tile(category, count) {
  const inCollection = (item) =>
    isFavorites(category.id) ? Boolean(item.favorite) : item.category === category.id

  const covers = state.items
    .filter((item) => inCollection(item) && item.thumb)
    .slice(0, 3)

  const mosaic =
    covers.length > 0
      ? covers.map((item) => `<img src="${fileUrl(item.thumb)}" alt="" draggable="false" loading="lazy" decoding="async" />`).join('')
      : ''

  const fills = Array.from({ length: Math.max(0, 3 - covers.length) })
    .map(() => '<span class="fill"></span>')
    .join('')

  return `
    <button class="tile" data-collection="${category.id}" style="--tint: ${categoryColor(category)}">
      <span class="tile-mosaic">${mosaic}${fills}</span>
      <span class="tile-body">
        <span class="tile-name">${escapeHtml(collectionLabel(category.id))}</span>
        <span class="tile-count"><span class="dot" style="background: ${categoryColor(category)}"></span>${count} video${count === 1 ? '' : 's'}</span>
      </span>
    </button>`
}

/* ---------------------------------------------------------------- cards */

// Covers name their source with the platform's own mark instead of the word:
// four letters of "instagram" said nothing a viewer did not already know.
const PLATFORM_LOGOS = {
  youtube: {
    name: 'YouTube',
    svg: '<svg class="platform-logo" viewBox="0 0 24 24" aria-hidden="true"><rect x="1.4" y="4.6" width="21.2" height="14.8" rx="4.6" fill="#FF0033" /><path d="M9.9 8.4l5.9 3.6-5.9 3.6z" fill="#fff" /></svg>',
  },
  tiktok: {
    name: 'TikTok',
    svg: '<svg class="platform-logo" viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M15.1 3h-2.5v11.5a2.35 2.35 0 1 1-1.85-2.29V9.7a5.1 5.1 0 1 0 4.45 5.05V8.9a5.9 5.9 0 0 0 3.4 1.08V7.4a3.5 3.5 0 0 1-3.5-3.5z" /></svg>',
  },
  instagram: {
    name: 'Instagram',
    svg: '<svg class="platform-logo" viewBox="0 0 24 24" fill="none" stroke="#E1306C" stroke-width="2" aria-hidden="true"><rect x="3.3" y="3.3" width="17.4" height="17.4" rx="5" /><circle cx="12" cy="12" r="4.1" /><circle cx="17.2" cy="6.8" r="1.2" fill="#E1306C" stroke="none" /></svg>',
  },
  facebook: {
    name: 'Facebook',
    svg: '<svg class="platform-logo" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#1877F2" /><path fill="#fff" d="M13.7 20.5v-7h2.3l.35-2.7h-2.65V9.1c0-.78.22-1.31 1.34-1.31h1.42V5.4c-.25-.03-1.1-.1-2.08-.1-2.06 0-3.47 1.25-3.47 3.56v1.94H8.2v2.7h2.66v7z" /></svg>',
  },
  x: {
    name: 'X',
    svg: '<svg class="platform-logo" viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M17.6 3h3l-6.6 7.5L21.8 21h-5.9l-4.6-6-5.3 6H3l7-8L2.6 3h6l4.2 5.5zm-1 16.2h1.6L7.5 4.7H5.8z" /></svg>',
  },
  vimeo: {
    name: 'Vimeo',
    svg: '<svg class="platform-logo" viewBox="0 0 24 24" aria-hidden="true"><path fill="#1AB7EA" d="M21.9 7.6c-.1 1.9-1.4 4.5-3.9 7.7-2.6 3.4-4.8 5.1-6.6 5.1-1.1 0-2.1-1-2.9-3.1l-1.6-5.7c-.6-2.1-1.2-3.1-1.9-3.1-.1 0-.7.3-1.6 1L2.4 8c1-.9 2-1.8 2.9-2.7 1.3-1.2 2.3-1.8 3-1.9 1.6-.1 2.5.9 2.9 3.2.4 2.4.7 3.9.8 4.5.4 2 .9 3 1.4 3 .4 0 1-.6 1.7-1.9.8-1.3 1.2-2.3 1.3-3 .1-1.1-.3-1.7-1.3-1.7-.5 0-1 .1-1.4.3.9-3.2 2.8-4.7 5.5-4.6 2 .1 2.9 1.5 2.7 4.4z" /></svg>',
  },
  twitch: {
    name: 'Twitch',
    svg: '<svg class="platform-logo" viewBox="0 0 24 24" aria-hidden="true"><path fill="#9146FF" d="M4.3 3h15.4v10.6l-4.3 4.3h-3.2l-2.7 2.7H7.7v-2.7H4.3zm13.8 1.8H6.1v10.1h3.4v2.6l2.6-2.6h3.5l2.5-2.5zM12.6 6.6h1.7v4.6h-1.7zM17 6.6h1.7v4.6H17z" /></svg>',
  },
  reddit: {
    name: 'Reddit',
    svg: '<svg class="platform-logo" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.6" fill="#FF4500" /><circle cx="9" cy="12" r="1.45" fill="#fff" /><circle cx="15" cy="12" r="1.45" fill="#fff" /><path d="M8.4 15.1c1 .9 2.2 1.3 3.6 1.3s2.6-.4 3.6-1.3" fill="none" stroke="#fff" stroke-width="1.3" stroke-linecap="round" /></svg>',
  },
  dailymotion: {
    name: 'Dailymotion',
    svg: '<svg class="platform-logo" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#0066FF" /><path fill="#fff" d="M13.2 6.4h2.5V17h-2.5v-.95c-.7.7-1.5 1.05-2.5 1.05a4.3 4.3 0 0 1 0-8.6c1 0 1.8.35 2.5 1.05zm-1.9 8a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6z" /></svg>',
  },
}

// The platform mark belongs to the caption, not the picture: the cover stays
// clear and the logo reads as part of the title line.
function platformMark(platform) {
  const value = String(platform || '').trim()
  if (!value) return ''
  const logo = PLATFORM_LOGOS[value.toLowerCase()]
  if (!logo) return `<span class="platform-mark is-text" title="${escapeHtml(value)}">${escapeHtml(value)}</span>`
  return `<span class="platform-mark" role="img" title="${escapeHtml(logo.name)}" aria-label="${escapeHtml(logo.name)}">${logo.svg}</span>`
}

function card(item) {
  const cover = item.thumb
    ? `<img class="backdrop" src="${fileUrl(item.thumb)}" alt="" aria-hidden="true" draggable="false" loading="lazy" decoding="async" />
       <img class="cover" src="${fileUrl(item.thumb)}" alt="" loading="lazy" decoding="async" draggable="false" />`
    : `<div class="fallback">${escapeHtml(initials(item.platform))}</div>`

  const category = state.categories.find((entry) => entry.id === item.category)
  const chipColor = categoryColor(category)
  const label = collectionLabel(item.category)
  const duration = item.duration ? `<span class="duration">${formatDuration(item.duration)}</span>` : ''
  const durationSeconds = Number(item.duration) || 0
  const position = Number(item.position) || 0
  const progressPercent =
    durationSeconds > 0 && position > 1 && position < durationSeconds - 1
      ? Math.min(99, Math.max(1, (position / durationSeconds) * 100))
      : 0
  const progress = progressPercent
    ? `<span class="card-progress" title="Resume at ${formatDuration(position)}"><span style="width: ${progressPercent.toFixed(1)}%"></span></span>`
    : ''
  const resumeNote = progressPercent
    ? `<span class="resume-note">${formatDuration(position)} / ${formatDuration(durationSeconds)}</span>`
    : ''
  const checked = isSelected(item.id)
  // A saved copy is a fact about this PC, so the card carries it: the button
  // keeps the same download glyph at all times, and fills up while it downloads.
  const saving = downloads.get(item.id)
  const savingBusy = Boolean(saving)
  const savingPercent = saving ? saving.percent : 0
  const savedFile = Boolean(item.savedFile)
  const downloadLabel = savingBusy
    ? `Downloading ${savingPercent}%`
    : savedFile
      ? 'Already downloaded — save another copy'
      : 'Download video or audio to this PC'
  const downloadButton = `<button class="dl-btn ${savingBusy ? 'is-busy' : ''}" data-download="${item.id}" type="button" style="--p: ${savingPercent}%" title="${downloadLabel}" aria-label="${downloadLabel}">
          ${icon('download', 13, 'dl-glyph')}
          <span class="dl-fill"><span></span></span>
        </button>`
  // A collection can be put in a hand-picked order. Instead of dragging a card
  // over its neighbours, each cover carries a pair of arrows that shifts the
  // video exactly one place.
  const reorderable =
    state.view.name === 'collection' &&
    !isTrash(state.view.category) &&
    !isFavorites(state.view.category) &&
    !selection.active
  // In a collection the cover itself is the drag handle, so the browser's own
  // drag stays out of the way; everywhere else it is how a video is dropped
  // into a collection from the sidebar.
  const coverDrag = reorderable ? '' : ` data-drag="${item.id}" draggable="true"`
  // The tick box is the one selection control on a card, so tapping a cover
  // still means play instead of quietly ticking it.
  const check = `<button class="card-check ${checked ? 'is-checked' : ''}" type="button" data-check="${item.id}" role="checkbox" aria-checked="${checked ? 'true' : 'false'}" aria-label="${checked ? 'Deselect video' : 'Select video'}">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.6l4.4 4.4L19 7.4" /></svg>
      </button>`

  const titleHtml = state.editingTitleId === item.id
    ? `<input class="title-input" data-title-input="${item.id}" value="${escapeHtml(item.title)}" />`
    : `<h3 class="card-title" data-open-link="${item.id}" title="Open link">${escapeHtml(item.title)}</h3>`

  return `
    <article class="card ${item.watched ? 'is-watched' : ''} ${progressPercent ? 'is-in-progress' : ''} ${isSelected(item.id) ? 'is-selected' : ''}" data-id="${item.id}" aria-selected="${isSelected(item.id) ? 'true' : 'false'}">
      <div class="card-media has-check ${reorderable ? 'is-sortable' : ''}" data-play="${item.id}"${coverDrag} role="button" tabindex="0" aria-label="Play video">
        ${cover}
        ${check}
        ${duration}
        ${progress}
        <button class="cat-chip" data-cat="${item.id}" style="--cat-color: ${chipColor}" title="Move to another collection">
          <span class="cat-dot"></span>${escapeHtml(label)}
        </button>
        <span class="play"><span>▶</span></span>
        <button class="star ${item.favorite ? 'is-on' : ''}" data-favorite="${item.id}" type="button" aria-pressed="${item.favorite ? 'true' : 'false'}" title="${item.favorite ? 'Remove from favorites' : 'Add to favorites'}" aria-label="${item.favorite ? 'Remove from favorites' : 'Add to favorites'}">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3.7l2.55 5.17 5.7.83-4.13 4.03.98 5.68L12 16.73l-5.1 2.68.98-5.68L3.75 9.7l5.7-.83z" />
          </svg>
        </button>
        ${downloadButton}
        <button class="kill" data-kill="${item.id}" title="Remove" aria-label="Remove">
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M2.6 2.6l6.8 6.8M9.4 2.6L2.6 9.4" /></svg>
        </button>
      </div>
      <div class="card-body">
        <div class="title-row">
          ${titleHtml}
          <button class="title-more" data-title-more="${item.id}" type="button" aria-label="Title options">${icon('dots', 15, 'more-icon')}</button>
        </div>
        <div class="card-meta">
          ${platformMark(item.platform)}
          <span class="who">${escapeHtml(item.author || item.platform)}</span>
          ${resumeNote}
          <button class="watched-btn" data-watched="${item.id}">${item.watched ? 'watched' : 'mark watched'}</button>
        </div>
      </div>
    </article>`
}

function trashCard(item) {
  const cover = item.thumb
    ? `<img class="cover" src="${fileUrl(item.thumb)}" alt="" loading="lazy" decoding="async" draggable="false" />`
    : `<div class="fallback">${escapeHtml(initials(item.platform))}</div>`

  return `
    <article class="card is-trash" data-id="${item.id}">
      <div class="card-media is-static">
        ${cover}
      </div>
      <div class="card-body">
        <div class="title-row">
          <h3 class="card-title">${escapeHtml(item.title)}</h3>
        </div>
        <div class="card-meta">
          ${platformMark(item.platform)}
          <span class="who">was in ${escapeHtml(collectionLabel(item.category))}</span>
        </div>
        <div class="trash-actions">
          <button class="ghost-btn" data-restore="${item.id}" type="button">Restore</button>
          <button class="ghost-btn is-danger" data-delete-forever="${item.id}" type="button">Delete forever</button>
        </div>
      </div>
    </article>`
}

function pendingCards() {
  return [...state.pending.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(
      ([index, entry]) => `
      <article class="card is-pending" data-pending="${index}">
        <div class="card-media">
          <div class="skeleton"></div>
          <div class="pending-label">
            <span class="spinner"></span>
            <span class="pending-label-text">${stageLabel(entry.stage)}</span>
          </div>
        </div>
        <div class="card-body">
          <h3 class="card-title">${escapeHtml(shortUrl(entry.url))}</h3>
        </div>
      </article>`,
    )
    .join('')
}

function stageLabel(stage) {
  if (stage === 'thumbnail') return 'Fetching cover…'
  if (stage === 'done') return 'Done'
  return 'Reading link…'
}

// Emptying the Trash is the one action that cannot be undone, so it always asks
// first and says exactly how many videos and covers are about to go.
async function emptyAllTrash() {
  const count = state.trash.length
  if (!count) return
  const goAhead = await askConfirm({
    title: 'Delete everything forever?',
    message: `${count} video${count === 1 ? '' : 's'} and ${count === 1 ? 'its cover' : 'their covers'} will be deleted for good. This cannot be undone.`,
    confirmText: 'Delete forever all',
    danger: true,
  })
  if (!goAhead) return
  applySnapshot(await window.later.emptyTrash())
  render()
  toast(`Trash emptied · ${count} deleted.`)
}

/* ---------------------------------------------------------------- interactions */

els.main.addEventListener('click', async (event) => {
  // A finished pointer drag must not also open the video it was released on.
  if (justDragged) {
    justDragged = false
    return
  }

  // The tick box is a control of its own; it may not fall through to playback.
  const check = event.target.closest('[data-check]')
  if (check) {
    toggleSelected(check.dataset.check)
    return
  }

  if (event.target.closest('[data-select-all]')) {
    selectAll()
    return
  }

  if (event.target.closest('[data-empty-trash-all]')) {
    await emptyAllTrash()
    return
  }

  const tileEl = event.target.closest('.tile[data-collection]')
  if (tileEl) {
    go({ name: 'collection', category: tileEl.dataset.collection })
    return
  }

  const kill = event.target.closest('[data-kill]')
  if (kill) {
    // The × is recoverable now: the video goes to Trash, not into the void.
    const id = kill.dataset.kill
    applySnapshot(await window.later.trashItem(id))
    render()
    toast('Moved to Trash.', false, {
      label: 'Undo',
      run: async () => {
        applySnapshot(await window.later.restoreItem(id))
        render()
        toast('Restored.')
      },
    })
    return
  }

  const restore = event.target.closest('[data-restore]')
  if (restore) {
    applySnapshot(await window.later.restoreItem(restore.dataset.restore))
    render()
    toast('Restored.')
    return
  }

  const forever = event.target.closest('[data-delete-forever]')
  if (forever) {
    const goAhead = await askConfirm({
      title: 'Delete for good?',
      message: 'This video and its cover will be removed permanently. This cannot be undone.',
      confirmText: 'Delete forever',
      danger: true,
    })
    if (!goAhead) return
    applySnapshot(await window.later.remove(forever.dataset.deleteForever))
    render()
    toast('Deleted for good.')
    return
  }

  const favorite = event.target.closest('[data-favorite]')
  if (favorite) {
    await toggleFavorite(favorite.dataset.favorite)
    return
  }

  const watched = event.target.closest('[data-watched]')
  if (watched) {
    applySnapshot(await window.later.toggleWatched(watched.dataset.watched))
    render()
    return
  }

  const cat = event.target.closest('[data-cat]')
  if (cat) {
    const item = state.items.find((entry) => entry.id === cat.dataset.cat)
    if (item) openCategoryMenu(cat, item)
    return
  }

  const openLink = event.target.closest('[data-open-link]')
  if (openLink) {
    const item = state.items.find((entry) => entry.id === openLink.dataset.openLink)
    if (item) window.later.open(item.id)
    return
  }

  const downloadBtn = event.target.closest('[data-download]')
  if (downloadBtn) {
    // Covers are play buttons; a click on the download button must not open the
    // player underneath it.
    event.preventDefault()
    const item = state.items.find((entry) => entry.id === downloadBtn.dataset.download)
    if (item) openDownloadMenu(downloadBtn, item)
    return
  }

  const play = event.target.closest('[data-play]')
  if (play) {
    const item = state.items.find((entry) => entry.id === play.dataset.play)
    if (item) openPlayer(item)
    return
  }

  const titleMore = event.target.closest('[data-title-more]')
  if (titleMore) {
    const item = state.items.find((entry) => entry.id === titleMore.dataset.titleMore)
    if (item) openTitleMenu(titleMore, item)
    return
  }
})

els.main.addEventListener('keydown', (event) => {
  // The cover is a focusable play button; Enter and Space should do what a
  // click does.
  const playable = event.target instanceof Element ? event.target.closest('.card-media[data-play]') : null
  if (playable && event.target === playable && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault()
    const item = state.items.find((entry) => entry.id === playable.dataset.play)
    if (item) openPlayer(item)
    return
  }

  const input = event.target.closest('[data-title-input]')
  if (input && event.key === 'Enter') {
    event.preventDefault()
    commitTitle(input.dataset.titleInput, input.value)
  }
  if (input && event.key === 'Escape') {
    state.editingTitleId = null
    render()
  }
})

els.main.addEventListener('focusout', (event) => {
  const input = event.target.closest('[data-title-input]')
  if (input) commitTitle(input.dataset.titleInput, input.value)
})

els.sideSearch.addEventListener('input', () => {
  const query = els.sideSearch.value.trim()
  const switching = state.view.name !== 'all'

  if (switching) {
    state.view = { name: 'all' }
    state.history = state.history.slice(0, state.historyIndex + 1)
    state.history.push(state.view)
    state.historyIndex = state.history.length - 1
  }

  state.query = query
  // The query only changes the grid, so the sidebar only needs a pass when the
  // search moved us into All videos.
  render({ sidebar: switching })

  if (switching) {
    scrollMainToTop()
    animateView()
  }
})

if (els.filterChips) {
  els.filterChips.addEventListener('click', (event) => {
    const button = event.target.closest('[data-filter]')
    if (!button) return
    state.filter = button.dataset.filter
    render()
  })
}

if (els.sortSelect) {
  els.sortSelect.addEventListener('change', () => {
    state.sort = els.sortSelect.value
    render()
  })
}

if (els.collectionSort) {
  els.collectionSort.addEventListener('change', async () => {
    state.collectionSort = els.collectionSort.value === 'oldest' ? 'oldest' : 'newest'
    // Picking a date is also how a hand-picked arrangement is let go again.
    const collection = state.view.name === 'collection' ? state.view.category : null
    if (collection && !isFavorites(collection) && !isTrash(collection)) {
      applySnapshot(await window.later.reorder(collection, []))
    }
    render()
  })
}

if (els.platformSelect) {
  els.platformSelect.addEventListener('change', () => {
    state.platform = els.platformSelect.value
    render()
  })
}

els.sideSearch.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    els.sideSearch.value = ''
    state.query = ''
    render()
  }
})

document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return
  event.preventDefault()
  els.sideSearch.focus()
  els.sideSearch.select()
})

async function toggleFavorite(id) {
  const item = state.items.find((entry) => entry.id === id)
  if (!item) return
  const next = !item.favorite
  applySnapshot(await window.later.setFavorite(id, next))
  render()
  toast(next ? 'Added to favorites.' : 'Removed from favorites.')
}

function matchesQuery(item) {
  if (!state.query) return true
  const haystack = [item.title, item.author, item.platform, item.host].join(' ').toLowerCase()
  return haystack.includes(state.query.toLowerCase())
}

/* ---------------------------------------------------------------- sort, filter, selection */

const SORTERS = {
  newest: (a, b) => (b.addedAt || 0) - (a.addedAt || 0),
  oldest: (a, b) => (a.addedAt || 0) - (b.addedAt || 0),
  title: (a, b) => String(a.title || '').localeCompare(String(b.title || '')),
  duration: (a, b) => (Number(b.duration) || 0) - (Number(a.duration) || 0),
}

function visibleItems() {
  let list = state.items.filter(matchesQuery)
  if (state.filter === 'unwatched') list = list.filter((item) => !item.watched)
  else if (state.filter === 'watched') list = list.filter((item) => item.watched)
  else if (state.filter === 'favorites') list = list.filter((item) => item.favorite)
  if (state.platform !== 'all') list = list.filter((item) => item.platform === state.platform)
  return [...list].sort(SORTERS[state.sort] || SORTERS.newest)
}

function syncListControls() {
  if (els.filterChips) {
    els.filterChips.querySelectorAll('[data-filter]').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.filter === state.filter)
    })
  }
  if (els.sortSelect) els.sortSelect.value = state.sort
  if (els.platformSelect) {
    const platforms = [...new Set(state.items.map((item) => item.platform).filter(Boolean))].sort()
    const signature = platforms.join('|')
    if (els.platformSelect.dataset.signature !== signature) {
      els.platformSelect.dataset.signature = signature
      els.platformSelect.innerHTML =
        '<option value="all">All platforms</option>' +
        platforms.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('')
    }
    els.platformSelect.value = platforms.includes(state.platform) ? state.platform : 'all'
  }
}

// Selection mode turns the whole card into a checkbox; the floating bar then
// acts on everything that is ticked.
const selection = { active: false, ids: new Set() }

function isSelected(id) {
  return selection.active && selection.ids.has(id)
}

function toggleSelectionMode(force) {
  selection.active = typeof force === 'boolean' ? force : !selection.active
  selection.ids.clear()
  render()
  updateBulkBar()
}

// The header button works both ways: it fills the view, then clears it. Its
// label flips so the second click never has to be guessed.
function selectAllIds() {
  return state.view.name === 'collection' ? collectionItems(state.view.category) : visibleItems()
}

function everythingSelected() {
  const ids = selectAllIds()
  return ids.length > 0 && selection.active && ids.every((item) => selection.ids.has(item.id))
}

function updateSelectAllButtons() {
  const all = everythingSelected()
  for (const button of document.querySelectorAll('[data-select-all]')) {
    button.textContent = all ? 'Unselect all' : 'Select all'
  }
  return all
}

function selectAll() {
  if (everythingSelected()) {
    toggleSelectionMode(false)
    return
  }
  const ids = selectAllIds()
  if (!ids.length) return
  selection.active = true
  selection.ids = new Set(ids.map((item) => item.id))
  render()
  updateBulkBar()
}

function toggleSelected(id) {
  // Ticking one box is also how selection starts, so no separate mode switch
  // is needed before picking a few videos.
  if (!selection.active) {
    selection.active = true
    selection.ids.clear()
  }
  if (selection.ids.has(id)) selection.ids.delete(id)
  else selection.ids.add(id)
  // Unticking the last box ends selection on its own, so the arrows and the
  // play covers come back without hunting for Done.
  if (!selection.ids.size) {
    selection.active = false
    render()
    return
  }
  const node = document.querySelector(`.card[data-id="${id}"]`)
  const on = selection.ids.has(id)
  if (node) {
    node.classList.toggle('is-selected', on)
    node.setAttribute('aria-selected', on ? 'true' : 'false')
    const box = node.querySelector('[data-check]')
    if (box) {
      box.classList.toggle('is-checked', on)
      box.setAttribute('aria-checked', on ? 'true' : 'false')
      box.setAttribute('aria-label', on ? 'Deselect video' : 'Select video')
    }
  }
  updateBulkBar()
}

let bulkBar = null

function ensureBulkBar() {
  if (bulkBar) return bulkBar
  bulkBar = document.createElement('div')
  bulkBar.className = 'bulk-bar'
  bulkBar.innerHTML = `
    <span class="bulk-count"></span>
    <button class="ghost-btn" type="button" data-bulk="move">Move to…</button>
    <button class="ghost-btn" type="button" data-bulk="repair">Repair covers</button>
    <button class="ghost-btn is-danger" type="button" data-bulk="trash">Trash</button>
    <button class="confirm-btn is-cancel" type="button" data-bulk="cancel">Done</button>`
  document.body.append(bulkBar)

  bulkBar.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-bulk]')
    if (!button) return
    const action = button.dataset.bulk
    if (action === 'cancel') {
      toggleSelectionMode(false)
      return
    }
    if (action === 'trash') await bulkTrash()
    if (action === 'move') openBulkCategoryMenu(button)
    if (action === 'repair') {
      toast('Rebuilding missing covers…')
      const snapshot = await window.later.repairThumbs()
      if (snapshot) applySnapshot(snapshot)
      render()
      toast('Covers repaired.')
    }
  })

  return bulkBar
}

function updateBulkBar() {
  const bar = ensureBulkBar()
  bar.classList.toggle('is-open', selection.active)
  document.body.classList.toggle('is-selecting', selection.active)
  bar.querySelector('.bulk-count').textContent =
    selection.ids.size === 0 ? 'Select videos' : `${selection.ids.size} selected`
  updateSelectAllButtons()
}

async function bulkTrash() {
  const ids = [...selection.ids]
  if (!ids.length) return
  applySnapshot(await window.later.trashMany(ids))
  selection.ids.clear()
  render()
  updateBulkBar()
  toast(`Moved ${ids.length} video${ids.length === 1 ? '' : 's'} to Trash.`, false, {
    label: 'Undo',
    run: async () => {
      applySnapshot(await window.later.restoreMany(ids))
      render()
      toast('Restored.')
    },
  })
}

function openBulkCategoryMenu(anchor) {
  closeMenu()
  menu = document.createElement('div')
  menu.className = 'menu'
  menu.innerHTML = state.categories
    .map(
      (category) => `
      <button data-bulk-pick="${category.id}">
        <span class="dot" style="background: ${categoryColor(category)}"></span>
        <span>${escapeHtml(category.label)}</span>
      </button>`,
    )
    .join('')
  document.body.append(menu)

  const rect = anchor.getBoundingClientRect()
  const width = menu.offsetWidth
  const height = menu.offsetHeight
  let left = Math.max(10, Math.min(rect.left, window.innerWidth - width - 12))
  let top = rect.top - height - 8
  if (top < 12) top = rect.bottom + 8
  menu.style.left = left + 'px'
  menu.style.top = Math.max(12, Math.min(top, window.innerHeight - height - 12)) + 'px'

  menu.addEventListener('click', async (event) => {
    const pick = event.target.closest('[data-bulk-pick]')
    if (!pick) return
    const ids = [...selection.ids]
    const previous = new Map(state.items.filter((item) => ids.includes(item.id)).map((item) => [item.id, item.category]))
    closeMenu()
    applySnapshot(await window.later.setCategoryMany(ids, pick.dataset.bulkPick))
    selection.ids.clear()
    render()
    updateBulkBar()
    const category = state.categories.find((entry) => entry.id === pick.dataset.bulkPick)
    toast(`Moved ${ids.length} video${ids.length === 1 ? '' : 's'} to ${category ? category.label : 'Unsorted'}.`, false, {
      label: 'Undo',
      run: async () => {
        for (const [itemId, category] of previous) await window.later.setCategory(itemId, category)
        applySnapshot(await window.later.list())
        render()
        toast('Moved back.')
      },
    })
  })
}

/* ---------------------------------------------------------------- category menu */

let menu = null

function openCategoryMenu(anchor, item) {
  closeMenu()

  menu = document.createElement('div')
  menu.className = 'menu'
  menu.innerHTML = state.categories
    .map(
      (category) => `
      <button data-pick="${category.id}" class="${category.id === item.category ? 'is-current' : ''}">
        <span class="dot" style="background: ${categoryColor(category)}"></span>
        <span>${escapeHtml(category.label)}</span>
      </button>`,
    )
    .join('')

  document.body.append(menu)

  const rect = anchor.getBoundingClientRect()
  const width = menu.offsetWidth
  const height = menu.offsetHeight
  const left = Math.max(10, Math.min(rect.left, window.innerWidth - width - 12))
  let top = rect.bottom + 6
  if (top + height > window.innerHeight - 12) top = rect.top - height - 6
  top = Math.max(12, Math.min(top, window.innerHeight - height - 12))
  menu.style.left = `${left}px`
  menu.style.top = `${top}px`

  menu.addEventListener('click', async (event) => {
    const pick = event.target.closest('[data-pick]')
    if (!pick) return
    const snapshot = await window.later.setCategory(item.id, pick.dataset.pick)
    applySnapshot(snapshot)
    closeMenu()
    render()
    const category = state.categories.find((entry) => entry.id === pick.dataset.pick)
    toast(`Moved to ${category ? category.label : 'Unsorted'}.`)
  })
}

function closeMenu() {
  if (menu) {
    menu.remove()
    menu = null
  }
}

document.addEventListener('mousedown', (event) => {
  if (menu && !event.target.closest('.menu') && !event.target.closest('[data-cat]')) closeMenu()
})

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeMenu()
})

els.main.addEventListener('scroll', closeMenu)

/* ---------------------------------------------------------------- misc */

els.input.addEventListener('input', resize)
els.input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    els.composer.requestSubmit()
  }
})

function resize() {
  // The paste bar sits in the app header as one line; any extra lines scroll
  // inside it, and the badge reports how many links are queued.
  els.input.style.height = ''
  updateComposerCount()
}

function updateComposerCount() {
  if (!els.composerCount) return
  const count = extractLinks(els.input.value).length
  els.composerCount.hidden = count < 2
  els.composerCount.textContent = count > 1 ? `${count} links` : ''
}

function countByCategory() {
  const counts = new Map()
  for (const item of state.items) counts.set(item.category, (counts.get(item.category) || 0) + 1)
  return counts
}

// One source of truth for "how many videos / collections do I have". A
// collection counts when it actually holds a video; Favorites counts as one
// when something is starred; Trash never counts.
function libraryStats() {
  const counts = countByCategory()
  const categories = state.categories
    .filter((category) => (counts.get(category.id) || 0) > 0)
    .sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0))
  const favorites = favoriteItems().length
  return {
    videos: state.items.length,
    categories,
    favorites,
    collections: categories.length + (favorites ? 1 : 0),
  }
}

// Jump to an existing video and flash it, so "already saved" takes you there
// instead of just telling you about it.
function revealItem(item) {
  if (!item) return
  const target = item.category || 'other'
  if (state.view.name === 'collection' && state.view.category === target) render()
  else go({ name: 'collection', category: target })

  requestAnimationFrame(() => {
    const node = [...document.querySelectorAll('.card[data-id]')].find((entry) => entry.dataset.id === item.id)
    if (!node) return
    if (lenis) lenis.scrollTo(node, { offset: -90, duration: 0.6 })
    else node.scrollIntoView({ behavior: 'smooth', block: 'center' })
    node.classList.add('is-welcome-target')
    setTimeout(() => node.classList.remove('is-welcome-target'), 1800)
  })
}

function collectionLabel(id) {
  if (isFavorites(id)) return FAVORITES.label
  if (isTrash(id)) return TRASH.label
  const renamed = state.settings && state.settings.collections && state.settings.collections.renamed
    ? state.settings.collections.renamed[id]
    : null
  const category = state.categories.find((entry) => entry.id === id)
  return renamed || (category ? category.label : 'Unsorted')
}

function isPinnedCategory(id) {
  return ((state.settings && state.settings.collections && state.settings.collections.pinned) || []).includes(id)
}

function openCollectionMenu(anchorEl, category) {
  closeMenu()

  const pinned = isPinnedCategory(category.id)
  const customIds = (state.settings.collections && state.settings.collections.custom) || []
  const isCustom = customIds.some((entry) => entry.id === category.id)
  const items = isTrash(category.id)
    ? [{ label: 'Empty trash', action: 'empty-trash', icon: 'trash' }]
    : [
        { label: pinned ? 'Unpin' : 'Pin collection', action: 'pin', icon: 'pin' },
        { label: 'Edit', action: 'edit-collection', icon: 'pencil' },
        { label: 'Move all items to trash', action: 'clear', icon: 'trash' },
        ...(isCustom
          ? [{ label: 'Delete collection', action: 'delete-collection', icon: 'x-circle' }]
          : []),
      ]

  menu = document.createElement('div')
  menu.className = 'menu'
  menu.innerHTML = items
    .map(
      (entry) =>
        '<button data-action="' + entry.action + '" data-id="' + category.id + '">' +
        icon(entry.icon, 16, 'menu-icon') +
        '<span>' + escapeHtml(entry.label) + '</span>' +
        '</button>',
    )
    .join('')

  document.body.append(menu)

  const rect = anchorEl.getBoundingClientRect()
  const width = menu.offsetWidth
  const height = menu.offsetHeight
  const left = Math.max(10, Math.min(rect.left, window.innerWidth - width - 12))
  let top = rect.bottom + 6
  if (top + height > window.innerHeight - 12) top = rect.top - height - 6
  top = Math.max(12, Math.min(top, window.innerHeight - height - 12))
  menu.style.left = left + 'px'
  menu.style.top = top + 'px'

  menu.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]')
    if (!button) return
    const id = button.dataset.id
    const action = button.dataset.action

    if (action === 'pin') {
      applySnapshot(await window.later.pinCollection(id, !isPinnedCategory(id)))
      closeMenu()
      render()
    } else if (action === 'edit-collection') {
      closeMenu()
      const category = state.categories.find((candidate) => candidate.id === id)
      if (!category) return
      const draft = await openCollectionDialog({
        id,
        name: collectionLabel(id),
        color: categoryColor(category),
        icon: category.icon || 'folder',
      })
      if (!draft) return
      applySnapshot(
        await window.later.updateCollection(id, { label: draft.name, color: draft.color, icon: draft.icon }),
      )
      render()
      toast('Collection updated.')
    } else if (action === 'clear') {
      closeMenu()
      const count = state.items.filter((item) => item.category === id).length
      const goAhead = await askConfirm({
        title: `Move ${count} video${count === 1 ? '' : 's'} to Trash?`,
        message: `“${collectionLabel(id)}” will be empty, but nothing is lost — you can restore them from Trash.`,
        confirmText: 'Move to Trash',
      })
      if (!goAhead) return
      const movedIds = state.items.filter((item) => item.category === id).map((item) => item.id)
      applySnapshot(await window.later.clearCollection(id))
      render()
      toast(`Moved ${count} video${count === 1 ? '' : 's'} to Trash.`, false, {
        label: 'Undo',
        run: async () => {
          applySnapshot(await window.later.restoreMany(movedIds))
          render()
          toast('Restored to the collection.')
        },
      })
    } else if (action === 'empty-trash') {
      closeMenu()
      await emptyAllTrash()
    } else if (action === 'delete-collection') {
      closeMenu()
      const name = collectionLabel(id)
      const goAhead = await askConfirm({
        title: `Delete “${name}”?`,
        message: 'The collection goes away and its videos move to Unsorted. No videos are deleted.',
        confirmText: 'Delete collection',
      })
      if (!goAhead) return
      const result = await window.later.deleteCollection(id)
      applySnapshot(result.snapshot || result)
      if (state.view.name === 'collection' && state.view.category === id) {
        go({ name: 'all' })
      } else {
        render()
      }
      toast('Collection deleted.', false,
        result.undo
          ? {
              label: 'Undo',
              run: async () => {
                applySnapshot(await window.later.restoreCollection(result.undo))
                render()
                toast('Collection restored.')
              },
            }
          : null,
      )
    }
  })
}


async function commitTitle(id, value) {
  if (state.editingTitleId !== id) return
  state.editingTitleId = null
  const trimmed = (value || '').trim()
  if (trimmed) {
    applySnapshot(await window.later.setTitle(id, trimmed))
  }
  render()
}

let playToken = 0
let closeTimer = 0
let playerReturnFocus = null

// Quality state for the open player. `playerQuality` is the rendition the
// viewer picked (null means automatic, i.e. the best one); `playerQualities`
// is the list for this video, fetched the first time the menu is opened;
// `playerDelivered` is the size the site actually handed over.
let playerItem = null
let playerQuality = null
// A saved copy needs no network, and picking a size would only swap it for a
// stream the app has to fetch again.
let playerLocal = false
let playerQualities = null
let playerDelivered = ''
// Set once the open player has decided where playback starts; progress is not
// written before that, or the fresh element's zero would erase the resume point.
let playerSyncReady = false
// "Auto" is not one size any more: the main process picks it from the measured
// line speed, and this is the name that promises.
let autoQualityLabel = 'Auto'
let qualityLoading = false
let lastProgressAt = 0
let playerCompleted = false
// The position a resume is trying to reach, while the player has not got there
// yet. Saves are held back until then, because a fresh element reports time 0
// before its first seek lands and that zero would erase the resume point.
let playerResumePending = 0
// A pause the viewer asked for. A quality switch keeps asking the new rendition
// to start, and that must never undo a deliberate pause.
let playerPausedByViewer = false

// Saved every five seconds while a video plays, and immediately on pause,
// seek and close. A crash costs at most a few seconds of position.
function saveProgress(force = false) {
  if (!playerItem || !playerVideo || playerCompleted || playerVideo.ended) return
  if (!playerSyncReady) return
  const duration = Number(playerVideo.duration)
  const position = Number(playerVideo.currentTime)
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(position)) return
  if (playerResumePending && position < playerResumePending - 3) return

  const now = Date.now()
  if (!force && now - lastProgressAt < 5000) return
  lastProgressAt = now

  const resumable = position > 2 && position < duration - 8
  playerItem.position = position
  playerItem.duration = duration
  playerItem.lastPlayed = now
  // Going back into a finished video makes it in-progress again; otherwise the
  // card stays dimmed and the next open would start from the beginning.
  if (resumable) playerItem.watched = false
  const stored = state.items.find((entry) => entry.id === playerItem.id)
  if (stored && stored !== playerItem) {
    stored.position = position
    stored.duration = duration
    stored.lastPlayed = now
    if (resumable) stored.watched = false
  }
  // The grid is not rebuilt while a video plays, so the card is patched in
  // place and its bar moves along with the film.
  paintProgress(playerItem)
  window.later.setProgress(playerItem.id, position, duration).catch(() => {})
}

// Keeps the card behind the player honest: same bar, same note and same
// watched state a full render would draw, without rebuilding the page every
// five seconds.
function paintProgress(item) {
  const duration = Number(item.duration) || 0
  const position = Number(item.position) || 0
  const percent =
    duration > 0 && position > 1 && position < duration - 1
      ? Math.min(99, Math.max(1, (position / duration) * 100))
      : 0

  for (const cardEl of document.querySelectorAll('.card[data-id="' + item.id + '"]')) {
    const media = cardEl.querySelector('.card-media')
    let bar = cardEl.querySelector('.card-progress')
    let note = cardEl.querySelector('.resume-note')

    if (percent && media) {
      if (!bar) {
        bar = document.createElement('span')
        bar.className = 'card-progress'
        bar.innerHTML = '<span></span>'
        media.append(bar)
      }
      const fill = bar.firstElementChild
      if (fill) fill.style.width = percent.toFixed(1) + '%'
      bar.title = 'Resume at ' + formatDuration(position)
      cardEl.classList.add('is-in-progress')
      if (!note) {
        const meta = cardEl.querySelector('.card-meta')
        if (meta) {
          note = document.createElement('span')
          note.className = 'resume-note'
          meta.insertBefore(note, meta.querySelector('.watched-btn'))
        }
      }
      if (note) note.textContent = formatDuration(position) + ' / ' + formatDuration(duration)
    } else {
      if (bar) bar.remove()
      if (note) note.remove()
      cardEl.classList.remove('is-in-progress')
    }

    cardEl.classList.toggle('is-watched', Boolean(item.watched))
  }
}

// A window that is closed mid-film still keeps the last five seconds' worth.
window.addEventListener('pagehide', () => saveProgress(true))
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveProgress(true)
})

// Reaching the end no longer marks a video watched: that is the viewer's call,
// made with the card's own button. Only the finished resume point is dropped so
// the card starts clean next time.
async function markPlayerFinished() {
  if (!playerItem || playerCompleted) return
  playerCompleted = true
  const id = playerItem.id
  playerItem.position = 0
  const stored = state.items.find((entry) => entry.id === id)
  if (stored) {
    stored.position = 0
    stored.lastPlayed = Date.now()
  }
  paintProgress(stored || playerItem)
  window.later.setProgress(id, 0, playerItem.duration || 0).catch(() => {})
}

function qualityName(width, height) {
  const p = Math.min(Number(width) || 0, Number(height) || 0)
  if (!p) return ''
  if (p >= 4320) return '8K'
  if (p >= 2100) return '4K'
  return p + 'p'
}

function updateQualityButton() {
  if (!els.playerQualityBtn) return
  const chosen = playerQuality ? playerQuality.label : ''
  els.playerQualityBtn.textContent = chosen || (playerDelivered ? 'Auto · ' + playerDelivered : 'Auto')
}

/* ---------------------------------------------------------- playback speed */

function rateLabel(rate) {
  return String(rate).replace(/\.0$/, '') + '×'
}

function updateRateButton() {
  if (els.playerRateBtn) els.playerRateBtn.textContent = rateLabel(playerRate)
}

function closeRateMenu() {
  if (!els.playerRateMenu || els.playerRateMenu.hidden) return
  els.playerRateMenu.hidden = true
  els.playerRateBtn.setAttribute('aria-expanded', 'false')
}

function renderRateMenu() {
  els.playerRateMenu.innerHTML = PLAYER_RATES.map(
    (rate) =>
      '<button class="player-quality-option' +
      (rate === playerRate ? ' is-active' : '') +
      '" type="button" role="menuitemradio" aria-checked="' +
      (rate === playerRate ? 'true' : 'false') +
      '" data-rate="' +
      rate +
      '"><span>' +
      rateLabel(rate) +
      '</span><span class="player-quality-tick" aria-hidden="true">✓</span></button>',
  ).join('')
}

function toggleRateMenu() {
  if (!playerItem) return
  if (!els.playerRateMenu.hidden) {
    closeRateMenu()
    return
  }
  closeQualityMenu()
  renderRateMenu()
  els.playerRateMenu.hidden = false
  els.playerRateBtn.setAttribute('aria-expanded', 'true')
}

// One speed drives the picture and the separate audio track; the player mirrors
// rate changes onto the sound, so setting the video element is enough.
function setPlayerRate(rate) {
  const next = normalizeRate(rate)
  playerRate = next
  if (playerVideo) playerVideo.playbackRate = next
  if (playerAudio) playerAudio.playbackRate = next
  updateRateButton()
  closeRateMenu()
  // Speed is remembered for this video only, never for the library.
  if (playerItem) {
    playerItem.playbackRate = next
    const stored = state.items.find((entry) => entry.id === playerItem.id)
    if (stored) stored.playbackRate = next
    window.later.setPlaybackRate(playerItem.id, next).catch(() => {})
  }
}

// A quality switch has to feel like a click, not like a wait. The links of every
// rendition are resolved in the background from the page the app already reads,
// so choosing a size only pays for buffering.
let prewarmTimer = 0
function scheduleQualityPrewarm(url) {
  clearTimeout(prewarmTimer)
  if (!url || !window.later.prewarmQualities) return
  prewarmTimer = setTimeout(() => {
    if (!playerItem || playerItem.url !== url) return
    try {
      window.later.prewarmQualities(url).catch(() => {})
    } catch {
      /* the links are resolved on demand instead */
    }
  }, 6000)
}

function refreshAutoQualityLabel() {
  window.later
    .autoQuality()
    .then((info) => {
      if (!info || !info.label) return
      autoQualityLabel = 'Auto (' + info.label + ')'
      if (els.playerQualityMenu && !els.playerQualityMenu.hidden) renderQualityMenu()
    })
    .catch(() => {})
}

function closeQualityMenu() {
  if (!els.playerQualityMenu || els.playerQualityMenu.hidden) return
  els.playerQualityMenu.hidden = true
  els.playerQualityBtn.setAttribute('aria-expanded', 'false')
}

function renderQualityMenu() {
  const options = playerQualities || []
  const row = (label, value, active) =>
    '<button class="player-quality-option' +
    (active ? ' is-active' : '') +
    '" type="button" role="menuitemradio" aria-checked="' +
    (active ? 'true' : 'false') +
    '" data-quality="' +
    escapeHtml(value) +
    '"><span>' +
    escapeHtml(label) +
    '</span><span class="player-quality-tick" aria-hidden="true">✓</span></button>'

  const rows = [row(autoQualityLabel, '', !playerQuality)]
  for (const option of options) {
    rows.push(row(option.label, String(option.p), Boolean(playerQuality && playerQuality.p === option.p)))
  }
  if (qualityLoading && !playerQualities) {
    rows.push('<p class="player-quality-empty">Loading qualities…</p>')
  } else if (!options.length) {
    rows.push('<p class="player-quality-empty">Only one quality is available.</p>')
  }

  els.playerQualityMenu.innerHTML = rows.join('')
}

async function toggleQualityMenu() {
  if (!playerItem) return
  if (!els.playerQualityMenu.hidden) {
    closeQualityMenu()
    return
  }

  // Open straight away with a loading row: listing qualities costs a yt-dlp run,
  // and a button that seems to ignore the click reads as broken.
  els.playerQualityMenu.hidden = false
  els.playerQualityBtn.setAttribute('aria-expanded', 'true')

  // Warm the renditions while the menu is being read, whichever path supplied
  // the names.
  try {
    window.later.prewarmQualities(playerItem.url).catch(() => {})
  } catch {
    /* the links are resolved on demand instead */
  }

  if (!playerQualities) {
    if (!qualityLoading) {
      const item = playerItem
      qualityLoading = true
      els.playerQualityBtn.classList.add('is-loading')
      renderQualityMenu()
      try {
        playerQualities = (await window.later.qualities(item.url)) || []
      } catch {
        playerQualities = []
      }
      qualityLoading = false
      els.playerQualityBtn.classList.remove('is-loading')
      if (!playerItem || playerItem.url !== item.url) return
      if (els.playerQualityMenu.hidden) return
    } else {
      renderQualityMenu()
      return
    }
  }

  renderQualityMenu()
  const active = els.playerQualityMenu.querySelector('.player-quality-option.is-active')
  if (active) active.focus({ preventScroll: true })
}

// A quality switch declares itself: the frozen frame blurs behind a centred
// label, then both clear the moment the new rendition is at the same second.
// A warm link can answer in under a tenth of a second, so the state is held for
// a moment; otherwise it would flash by before it could be read.
const SWITCHING_MIN_MS = 500
let switchingShownAt = 0
let switchingTimer = 0

function showSwitching(label) {
  if (!els.playerSwitching) return
  clearTimeout(switchingTimer)
  const text = els.playerSwitching.querySelector('p')
  if (text) text.textContent = label
  switchingShownAt = Date.now()
  els.playerSwitching.hidden = false
  if (els.playerBody) els.playerBody.classList.add('is-switching')
}

function hideSwitching(immediate = false) {
  if (!els.playerSwitching) return
  clearTimeout(switchingTimer)
  const clear = () => {
    els.playerSwitching.hidden = true
    if (els.playerBody) els.playerBody.classList.remove('is-switching')
  }
  const left = immediate ? 0 : SWITCHING_MIN_MS - (Date.now() - switchingShownAt)
  if (left > 0) switchingTimer = setTimeout(clear, left)
  else clear()
}

function resumePlayback(video, playing) {
  if (!playing || !video) return
  const started = video.play()
  if (started && typeof started.catch === 'function') started.catch(() => {})
}

// More than one rendition can be alive in the player while a switch is in
// flight (a held frame, a stale element from a retry, a split audio track).
// Anything left running shows through the hold as a video that keeps playing
// behind the "Switching…" pill, so the whole body is stopped, not just the
// element the globals happen to point at.
function pausePlayerMedia() {
  if (!els.playerBody) return
  els.playerBody.querySelectorAll('video, audio').forEach((node) => {
    try {
      node.pause()
    } catch {
      /* element was already torn down */
    }
  })
}

// Starting playback is an intent: a fresh element can refuse play() while it is
// still opening its stream, and that refusal must never park the film.
function ensurePlayback(video, attempts = 12) {
  if (!video || playerPausedByViewer) return
  if (!video.paused && !video.ended) return
  const started = video.play()
  if (!started || typeof started.then !== 'function') return
  started.catch(() => {
    if (attempts <= 0 || !video.isConnected || playerPausedByViewer) return
    setTimeout(() => {
      if (!video.paused || !video.isConnected) return
      ensurePlayback(video, attempts - 1)
    }, 500)
  })
}

// A player that parked itself must never wait for a second click. If the active
// element goes paused without the viewer asking for it, playback is taken up
// again; buffering leaves it unpaused, so this only catches real stalls.
setInterval(() => {
  if (!playerVideo || playerPausedByViewer || !playerSyncReady || document.hidden) return
  if (!playerVideo.isConnected || playerVideo.ended || !playerVideo.paused) return
  ensurePlayback(playerVideo, 2)
}, 1200)

// A quality change must never stop the film. The replacement is built and
// buffered off screen, chasing the second the viewer is on, and only takes over
// once it can paint that same second. Until then the running rendition keeps
// playing at full sharpness: no cover, no frozen frame, nothing that can stall
// behind a "switching" state that never clears.
let qualitySwitchId = 0

async function switchQuality(option) {
  if (!playerItem) return
  if (playerLocal) {
    toast('This one is playing from your saved copy.')
    return
  }
  const next = option || null
  if ((next && playerQuality && next.p === playerQuality.p) || (!next && !playerQuality)) return

  const item = playerItem
  // The newest pick owns the player, whatever order the links resolve in; a
  // slower earlier choice must never land after a later one.
  const run = ++qualitySwitchId
  closeQualityMenu()

  // The button names what is being fetched so the pick never looks ignored,
  // and the running picture stays untouched while it loads.
  els.playerQualityBtn.classList.add('is-loading')
  els.playerQualityBtn.textContent = (next ? next.label : 'Auto') + '…'
  const stream = await window.later
    .streamUrl(item.url, false, next ? { maxHeight: next.height } : undefined)
    .catch(() => null)

  if (run !== qualitySwitchId) return
  // The player may have been closed, or another video opened, while the stream
  // was resolving; do not touch the player in that case.
  if (!playerItem || playerItem.url !== item.url || !els.playerModal.classList.contains('is-open')) {
    els.playerQualityBtn.classList.remove('is-loading')
    updateQualityButton()
    return
  }
  if (!stream || !stream.video) {
    els.playerQualityBtn.classList.remove('is-loading')
    updateQualityButton()
    toast("Couldn't switch to that quality.", true)
    return
  }

  const oldVideo = playerVideo
  if (!oldVideo) {
    els.playerQualityBtn.classList.remove('is-loading')
    updateQualityButton()
    openPlayer(item, { quality: next, presetStream: stream })
    return
  }

  const oldAudio = playerAudio
  const volume = oldAudio ? oldAudio.volume : oldVideo.volume
  const muted = oldAudio ? oldAudio.muted : oldVideo.muted
  const rate = oldVideo.playbackRate || playerRate

  // A leftover from an earlier attempt has no claim on the player.
  els.playerBody.querySelectorAll('.is-incoming').forEach((node) => node.remove())

  const video = document.createElement('video')
  video.className = 'player-video is-incoming'
  video.src = stream.video
  video.preload = 'auto'
  video.autoplay = false
  video.playsInline = true
  video.volume = volume
  // A split rendition keeps its sound on the separate track only.
  video.muted = muted || Boolean(stream.audio)
  video.playbackRate = rate
  els.playerBody.append(video)

  let pendingAudio = null
  if (stream.audio) {
    pendingAudio = document.createElement('audio')
    pendingAudio.className = 'player-audio'
    pendingAudio.hidden = true
    pendingAudio.preload = 'auto'
    pendingAudio.src = stream.audio
    pendingAudio.volume = volume
    pendingAudio.muted = muted
    pendingAudio.playbackRate = rate
    els.playerBody.append(pendingAudio)
  }

  let settled = false
  let lastSeek = 0
  const deadline = Date.now() + 25000
  const tick = setInterval(check, 300)

  const dispose = () => {
    settled = true
    clearInterval(tick)
    video.remove()
    if (pendingAudio) pendingAudio.remove()
    // A newer switch owns the button state once this one is superseded.
    if (run === qualitySwitchId) {
      els.playerQualityBtn.classList.remove('is-loading')
      updateQualityButton()
    }
  }

  const replaceAt = (node, time) => {
    if (!node) return
    try {
      node.currentTime = time
    } catch {
      /* not seekable yet; the poll asks again */
    }
  }

  // The link of a rendition can expire like any other; the normal reopen path
  // takes over from the current second if that happens after the swap.
  const reopen = () => {
    if (!playerItem || playerVideo !== video) return
    openPlayer(playerItem, {
      refresh: true,
      quality: playerQuality,
      resume: { time: Number(video.currentTime) || 0, playing: !video.paused, volume },
    })
  }

  const abandon = () => {
    if (settled) return
    dispose()
    toast("Couldn't switch to that quality.", true)
    updateQualityButton()
  }

  function swap() {
    if (settled || run !== qualitySwitchId) {
      dispose()
      return
    }
    settled = true
    clearInterval(tick)
    els.playerQualityBtn.classList.remove('is-loading')
    const at = Number(oldVideo.currentTime) || 0
    const playing = !oldVideo.paused && !oldVideo.ended
    // Sound settings may have changed while the new size loaded.
    const volumeNow = oldAudio ? oldAudio.volume : oldVideo.volume
    const mutedNow = oldAudio ? oldAudio.muted : oldVideo.muted

    // One step: the old picture pauses and the replacement, already sitting at
    // the same second, is painted in its place.
    oldVideo.pause()
    if (oldAudio) oldAudio.pause()
    playerAudio = null
    replaceAt(video, at)
    video.classList.remove('is-incoming')
    attachPlayerControls(video, volumeNow)
    if (stream.audio && pendingAudio) {
      attachSplitAudio(video, stream.audio, reopen, pendingAudio)
      // The sound track has to start where the picture is, not at 0:00.
      replaceAt(playerAudio, at)
      if (playerAudio) {
        const audio = playerAudio
        audio.addEventListener(
          'loadedmetadata',
          () => {
            if (playerVideo === video) replaceAt(audio, video.currentTime)
          },
          { once: true },
        )
      }
    }
    if (oldAudio && oldAudio !== playerAudio) oldAudio.remove()
    oldVideo.remove()
    playerQuality = next
    playerDelivered = qualityName(video.videoWidth, video.videoHeight)
    sizePlayerFrame(video.videoWidth, video.videoHeight)
    updateQualityButton()
    syncPlayerUi()
    video.addEventListener('error', reopen)
    for (const name of ['canplay', 'seeked']) {
      video.addEventListener(name, () => ensurePlayback(video))
    }
    // The sound track follows the viewer's setting; attachSplitAudio keeps it
    // nudged onto the picture's second from here on.
    if (playerAudio) playerAudio.muted = mutedNow
    else video.muted = mutedNow
    if (playing) ensurePlayback(video)
    toast(next ? 'Playing at ' + next.label + '.' : 'Playing at the best quality available.')
  }

  function check() {
    if (settled) return
    if (run !== qualitySwitchId || !video.isConnected) {
      // The player was closed, or another film opened, while this loaded.
      dispose()
      return
    }
    if (video.error) {
      abandon()
      return
    }

    const at = Number(oldVideo.currentTime) || 0
    const gap = Math.abs(Number(video.currentTime) - at)
    const audioReady = !pendingAudio || pendingAudio.readyState >= 1
    if (video.readyState >= 2 && !video.seeking && gap <= 2.5 && audioReady) {
      swap()
      return
    }
    if (Date.now() > deadline) {
      // Too slow to seek, but a rendition with a picture is still better than
      // leaving the viewer on the old size forever.
      if (video.readyState >= 2) swap()
      else abandon()
      return
    }
    // The target second keeps moving, so the seek chases the live position
    // instead of the one from when the size was picked.
    if (video.readyState >= 1 && !video.seeking && gap > 2.5 && Date.now() - lastSeek > 1200) {
      lastSeek = Date.now()
      replaceAt(video, at)
    }
  }
}

function openPlayer(
  item,
  {
    refresh = false,
    fallbackExternal = false,
    externalState = { opened: false },
    attempts = 0,
    combined = false,
    quality = undefined,
    resume = null,
    presetStream = null,
  } = {},
) {
  const token = ++playToken
  const openExternalFallback = () => {
    if (!fallbackExternal) return false
    if (externalState.opened) return true
    externalState.opened = true
    closePlayer()
    window.later.open(item.id)
    return true
  }
  clearTimeout(closeTimer)
  stopPlayerMedia()
  // A fresh element reports its duration before it reports metadata, and that
  // early report must not write "0" over the position this video is about to
  // resume from. Saving starts once the player has chosen its start point.
  playerSyncReady = false
  playerResumePending = 0

  if (attempts === 0) {
    playerItem = item
    // A fresh open follows the viewer's own intent, not the last film's.
    if (!resume) playerPausedByViewer = false
    // Each video opens at the speed it was left at, or normal speed.
    playerRate = normalizeRate(item.playbackRate)
    updateRateButton()
    closeRateMenu()
    playerQuality = quality || null
    // A retry passes the current choice along; only a fresh open clears the list.
    if (quality === undefined) playerQualities = null
    // The previous video's size must not show on this one's button.
    playerDelivered = ''
    playerLocal = false
    playerCompleted = false
    lastProgressAt = 0
    closeQualityMenu()
    updateQualityButton()
    refreshAutoQualityLabel()
  }

  if (!els.playerModal.contains(document.activeElement)) {
    playerReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  }
  els.playerModal.hidden = false
  document.body.style.overflow = 'hidden'
  if (!resume) {
    els.playerControls.hidden = true
    els.playerBody.innerHTML = playerLoadingMarkup(item)
  }
  if (els.playerFrame) {
    if (attempts === 0 && !resume) {
      els.playerFrame.style.width = ''
      els.playerFrame.style.height = ''
    }
    els.playerFrame.focus({ preventScroll: true })
  }

  // Flush the hidden state first, otherwise the browser skips the entry transition.
  void els.playerModal.offsetWidth
  els.playerModal.classList.add('is-open')

  const streamRequest = {}
  if (combined) streamRequest.combined = true
  if (playerQuality && playerQuality.height) streamRequest.maxHeight = playerQuality.height

  // A switch already resolved its link, so the size is not asked for twice.
  const streamSource = presetStream
    ? Promise.resolve(presetStream)
    : window.later.streamUrl(item.url, refresh, Object.keys(streamRequest).length ? streamRequest : undefined)

  streamSource
    .then((stream) => {
      if (token !== playToken) return
      if (!stream || !stream.video) {
        if (!openExternalFallback()) showPlayerFallback(item, "Couldn't load this video here.")
        return
      }
      playerLocal = Boolean(stream.local)
      // The film is playing; the other renditions can be resolved meanwhile so
      // that picking one later is immediate.
      if (!playerLocal) scheduleQualityPrewarm(item.url)
      // A quality switch keeps the old frame on screen under the new element and
      // fades over once the new picture is decoded, so the saved cover never
      // flashes in between.
      // An element that has already failed cannot hold a frame, so it is not
      // worth keeping on screen: the saved cover sits under the spinner instead.
      const heldVideo = resume
        ? els.playerBody.querySelector('video.player-video.is-held') ||
          [...els.playerBody.querySelectorAll('video.player-video')]
            .filter((node) => !node.error)
            .pop() ||
          null
        : null
      if (heldVideo) {
        // The held frame is a still, never a second player: anything left
        // running under the switch pill reads as a bug to the viewer.
        pausePlayerMedia()
        heldVideo.classList.add('is-held')
        // A retried switch leaves dead renditions behind; keep only the frozen
        // frame that is on screen.
        els.playerBody.querySelectorAll('video.player-video').forEach((node) => {
          if (node !== heldVideo) node.remove()
        })
        els.playerBody.querySelectorAll('audio.player-audio').forEach((node) => node.remove())
        playerAudio = null
      } else {
        els.playerBody.innerHTML = ''
      }

      const video = document.createElement('video')
      video.className = 'player-video' + (heldVideo ? ' is-incoming' : '')
      video.src = stream.video
      // The poster belongs to a cold open only: on a switch the frozen frame
      // underneath bridges the gap better than the thumbnail.
      if (item.thumb && !heldVideo) video.poster = fileUrl(item.thumb)
      video.preload = 'auto'
      // Playback is started by hand once the element sits at the right second;
      // autoplay would run from zero for the moment before the seek lands.
      video.autoplay = false
      video.playsInline = true
      els.playerBody.append(video)
      attachPlayerControls(video, resume ? resume.volume : 0.5)

      // The new rendition only takes over once it has a frame at the resume
      // point; until then the old picture stays put behind a small pill.
      let revealed = false
      const reveal = () => {
        if (revealed || token !== playToken) return
        revealed = true
        hideSwitching(true)
        // Nothing left over from the old rendition may keep running behind the
        // picture that just took over.
        els.playerBody.querySelectorAll('video, audio').forEach((node) => {
          if (node === video) return
          try {
            node.pause()
          } catch {
            /* element was already torn down */
          }
        })
        // Swapping the class is instant on purpose: a fade would have to run
        // through a hidden window's frozen transitions, which is how a black
        // frame sneaks in between the two renditions.
        video.classList.remove('is-incoming')
        if (heldVideo) setTimeout(() => heldVideo.remove(), 260)
        // The point of a switch is that the film keeps running.
        startPlayback()
      }
      // Only a rendition that can paint may replace the frozen frame: a slow one
      // keeps the old picture up rather than leaving an empty box on screen.
      // If the new stream never reports a frame, the wait still ends with the
      // resume deadline below rather than leaving the old picture up forever.
      setTimeout(() => {
        if (video.readyState >= 2 && (!resumeTarget || resumeLanded)) reveal()
      }, 9000)

      // The switch state must always end. A rendition that never reports a
      // usable frame would otherwise leave the pill and the blurred hold on
      // screen forever, which is exactly how a switch looks broken.
      setTimeout(() => {
        if (revealed || token !== playToken) return
        reveal()
      }, 15000)

      // Nothing is heard or shown from the new rendition until it is really at
      // the resume point; playing first is what read as a jump back to 0:00.
      const wantPlaying = !resume || resume.playing
      // Starting playback is an intent, not one call. A switch swaps the element
      // while the old one is still being torn down, so play() can be refused
      // ("interrupted by a call to pause()") or the new rendition can only
      // become playable seconds later. Dropping that left the picture parked on
      // one frame, and the film moved only once the play button was pressed.
      let playPending = false
      let playAttempts = 0
      let playTimer = 0
      const startPlayback = () => {
        if (!wantPlaying || token !== playToken || playerPausedByViewer) return
        if (!video.paused && !video.ended) return
        // While a held frame covers the player the new rendition is invisible:
        // playing it there would put sound and motion behind the switch pill.
        // `reveal` starts it the moment the picture takes over.
        if (heldVideo && !revealed) return
        clearTimeout(playTimer)
        // One call may still be waiting on data; asking again would only queue
        // another promise for the same element.
        if (playPending) return
        const started = video.play()
        if (!started || typeof started.then !== 'function') return
        playPending = true
        started.then(
          () => {
            playPending = false
          },
          () => {
            playPending = false
            if (token !== playToken || playerPausedByViewer) return
            if (!video.paused || video.ended) return
            if (playAttempts++ >= 10) {
              openExternalFallback()
              return
            }
            playTimer = setTimeout(startPlayback, 400)
          },
        )
      }
      if (wantPlaying) {
        // However late the new rendition turns out to be usable, it starts on
        // its own instead of waiting for a click.
        for (const name of ['loadeddata', 'canplay', 'seeked']) {
          video.addEventListener(name, () => {
            if (video.paused && !video.ended) startPlayback()
          })
        }
      }

      // A retry during a switch carries the position and the wish to keep
      // playing along. Dropping them turned a failed rendition into a cold open
      // on the saved cover, which then sat there until the play button was
      // pressed.
      const heldResume = () => {
        if (!resume) return null
        const live = Number.isFinite(video.currentTime) ? video.currentTime : 0
        return {
          time: Math.max(Number(resume.time) || 0, live),
          playing: wantPlaying,
          volume: Number(video.volume) || 0.5,
        }
      }

      // A cached stream sometimes reports its metadata before its ranges can be
      // seeked, and that first seek is dropped without any error; the element
      // then plays from zero. Remember the target and keep asking until the
      // position actually sticks, or give up after a few seconds.
      let resumeTarget = 0
      let resumeLanded = true
      let resumeDeadline = 0
      let resumePoll = 0

      const applyResume = () => {
        if (token !== playToken || !resumeTarget || resumeLanded) return
        if (Math.abs(video.currentTime - resumeTarget) < 2) {
          resumeLanded = true
          playerResumePending = 0
          reveal()
          startPlayback()
          return
        }
        try {
          video.currentTime = resumeTarget
        } catch {
          /* not seekable yet; the next tick tries again */
        }
      }

      const armResume = (target) => {
        const value = Number(target) || 0
        if (!value) return
        resumeTarget = value
        resumeLanded = false
        resumeDeadline = Date.now() + 15000
        playerResumePending = value
        clearInterval(resumePoll)
        resumePoll = setInterval(() => {
          if (token !== playToken) {
            clearInterval(resumePoll)
            resumePoll = 0
            return
          }
          if (resumeLanded || Date.now() > resumeDeadline) {
            const landed = resumeLanded
            clearInterval(resumePoll)
            resumePoll = 0
            resumeTarget = 0
            playerResumePending = 0
            // A seek that never sticks must not leave the film stuck on hold.
            if (!landed) {
              reveal()
              startPlayback()
            }
            return
          }
          applyResume()
        }, 700)
      }

      video.addEventListener('canplay', applyResume)
      video.addEventListener('seeked', applyResume)

      // A paused switch has no `playing` event to wait for, and a resume point
      // under half a second leaves nothing to seek to, so the reveal also
      // watches both events directly.
      const revealWhenReady = () => {
        if (token !== playToken || !resume) return
        if (!resumeTarget || resumeLanded) reveal()
      }
      video.addEventListener('seeked', revealWhenReady)
      video.addEventListener('playing', revealWhenReady)
      // A switch back to 0:00 has no seek to wait for, but its hidden element
      // still has to take over as soon as it can paint.
      video.addEventListener('loadeddata', revealWhenReady)

      // A switch has a short memory: for the first seconds nothing may report
      // that the element went from paused to playable, so the intent is checked
      // directly instead of trusting a single event.
      if (resume && wantPlaying && !playerPausedByViewer) {
        const watchFrom = Date.now()
        const watch = setInterval(() => {
          if (token !== playToken || Date.now() - watchFrom > 12000) {
            clearInterval(watch)
            return
          }
          if (playerPausedByViewer || video.ended) return
          if (video.paused) startPlayback()
        }, 700)
      }

      // The quality list needs its own yt-dlp run, so it is fetched only once
      // the picture is actually playing: asking for it earlier made the two
      // extractions compete for the same CPU and network. Opening the menu for
      // an unwatched video still fetches it immediately. The listener goes on
      // the new element, never on playerVideo, which does not exist yet here.
      if (!playerQualities) {
        video.addEventListener(
          'playing',
          () => {
            if (token !== playToken || !playerItem || playerItem.id !== item.id || playerQualities) return
            window.later
              .qualities(item.url)
              .then((list) => {
                if (playerItem && playerItem.id === item.id && !playerQualities) playerQualities = list || []
              })
              .catch(() => {})
          },
          { once: true },
        )
      }

      if (stream.audio) {
        attachSplitAudio(video, stream.audio, () => {
          if (token !== playToken) return
          // A fresh pair of links usually fixes an expired audio URL. If it
          // still will not load, prefer a single file with sound over a
          // silent high-quality picture.
          if (!combined && attempts < 2) {
            openPlayer(item, {
              refresh: true,
              fallbackExternal,
              externalState,
              attempts: attempts + 1,
              quality: playerQuality,
              resume: heldResume(),
            })
            return
          }
          if (!combined && !externalState.combinedTried) {
            externalState.combinedTried = true
            openPlayer(item, {
              refresh: true,
              fallbackExternal,
              externalState,
              attempts: 0,
              combined: true,
              quality: playerQuality,
              resume: heldResume(),
            })
            return
          }
          if (!openExternalFallback()) showPlayerFallback(item, "Couldn't load this video here.")
        })
      }
      video.addEventListener('loadedmetadata', () => {
        if (token !== playToken) return
        sizePlayerFrame(video.videoWidth, video.videoHeight)
        if (resume) {
          // Keep the viewer's place across a quality switch.
          if (resume.time > 0.3) {
            video.currentTime = resume.time
            armResume(resume.time)
          }
          if (!resume.playing) {
            video.pause()
            // A resumed rendition the viewer had paused stays paused; only an
            // unexpected pause is ever taken up again.
            playerPausedByViewer = true
          }
        } else {
          // Pick up where this video was left, unless it is effectively over.
          // Replaying a finished video records a fresh resume point, so the
          // `watched` flag must not block it any more.
          const saved = Number(item.position) || 0
          const total = Number(video.duration) || Number(item.duration) || 0
          if (saved > 1 && (!total || saved < total - 8)) {
            video.currentTime = saved
            armResume(saved)
            // A cached stream that refuses the seek must not freeze the picture.
            setTimeout(() => {
              if (token === playToken) startPlayback()
            }, 1500)
            toast(`Resuming at ${formatDuration(saved)}.`)
          } else {
            // A saved point in the last few seconds is not worth resuming, but
            // the video still has to start instead of sitting paused on its
            // first frame.
            startPlayback()
          }
        }
        playerSyncReady = true
        playerDelivered = qualityName(video.videoWidth, video.videoHeight)
        updateQualityButton()
        syncPlayerUi()
      })
      video.addEventListener('error', () => {
        if (token !== playToken) return
        // A cached link may have expired, or the resolved one can be rejected
        // on the first request; ask for a fresh link a couple of times before
        // giving up.
        if (attempts < 2) {
          openPlayer(item, {
            refresh: true,
            fallbackExternal,
            externalState,
            attempts: attempts + 1,
            combined,
            quality: playerQuality,
            resume: heldResume(),
          })
          return
        }
        if (!combined && !externalState.combinedTried) {
          externalState.combinedTried = true
          openPlayer(item, {
            refresh: true,
            fallbackExternal,
            externalState,
            attempts: 0,
            combined: true,
            quality: playerQuality,
            resume: heldResume(),
          })
          return
        }
        if (!openExternalFallback()) showPlayerFallback(item, "Couldn't load this video here.")
      })
      video.addEventListener('ended', () => {
        if (token !== playToken) return
        markPlayerFinished()
      })
      // A switch is always seeked in `loadedmetadata`, so playback waits for
      // that; a fresh open without a saved position can start right away.
      if (resume) {
        if (resume.time <= 0.3) startPlayback()
      } else if (!Number(item.position) || Number(item.position) <= 1) {
        startPlayback()
      }
    })
    .catch(() => {
      if (token !== playToken) return
      if (!openExternalFallback()) showPlayerFallback(item, "Couldn't load this video here.")
    })
}

/* ---------------------------------------------------------------- player controls */

let playerVideo = null
let playerAudio = null
let seeking = false

function stopPlayerMedia() {
  if (playerAudio) {
    playerAudio.pause()
    playerAudio.removeAttribute('src')
    playerAudio.load()
    playerAudio = null
  }
  if (playerVideo) {
    playerVideo.pause()
    playerVideo = null
  }
}

function replayVideo() {
  if (!playerVideo) return
  playerCompleted = false
  playerPausedByViewer = false
  playerVideo.currentTime = 0
  const started = playerVideo.play()
  if (started && typeof started.catch === 'function') started.catch(() => {})
}

function attachPlayerControls(video, volume = 0.5) {
  playerVideo = video
  seeking = false
  const level = Math.max(0, Math.min(1, Number(volume) || 0))
  video.volume = level
  video.muted = level === 0
  video.playbackRate = playerRate
  updateRateButton()
  els.playerSeek.value = '0'
  els.playerVolume.value = String(level)
  setBarFill(els.playerSeek, 0)
  setBarFill(els.playerVolume, level * 100)
  els.playerControls.hidden = false

  for (const name of [
    'loadedmetadata',
    'durationchange',
    'timeupdate',
    'play',
    'pause',
    'volumechange',
    'ended',
    // Downloads more of the chosen quality: move the loaded marker.
    'progress',
    'canplay',
    'waiting',
  ]) {
    video.addEventListener(name, syncPlayerUi)
  }

  video.addEventListener('click', togglePlayback)
  video.addEventListener('pause', () => saveProgress(true))
  video.addEventListener('seeked', () => saveProgress(true))
  syncPlayerUi()
}

// High-quality formats arrive as two URLs: a video-only track and a separate
// audio track. The <audio> element stays hidden; the video element keeps
// driving playback and this mirrors transport changes onto the sound.
function attachSplitAudio(video, audioUrl, onFailure, existingAudio = null) {
  // A switch buffers its sound track ahead of the swap, so that element is
  // reused instead of starting a second download at 0:00.
  const audio = existingAudio || document.createElement('audio')
  if (!existingAudio) {
    audio.className = 'player-audio'
    audio.hidden = true
    audio.preload = 'auto'
    audio.src = audioUrl
    els.playerBody.append(audio)
  }
  audio.volume = video.volume
  audio.playbackRate = video.playbackRate
  playerAudio = audio
  // The split video track carries no sound of its own.
  video.muted = true

  let failures = 0
  const playAudio = () => {
    if (video.paused || video.ended) return
    const started = audio.play()
    if (started && typeof started.catch === 'function') started.catch(() => {})
  }

  audio.addEventListener('error', () => {
    failures++
    if (failures > 1) {
      onFailure()
      return
    }
    // A dropped connection is worth one retry with the same link.
    audio.load()
    playAudio()
  })
  audio.addEventListener('volumechange', syncPlayerUi)

  video.addEventListener('play', playAudio)
  video.addEventListener('playing', playAudio)
  video.addEventListener('pause', () => audio.pause())
  video.addEventListener('waiting', () => audio.pause())
  video.addEventListener('ended', () => audio.pause())
  video.addEventListener('ratechange', () => {
    audio.playbackRate = video.playbackRate
  })
  video.addEventListener('seeking', () => {
    if (!Number.isFinite(video.currentTime)) return
    audio.currentTime = video.currentTime
  })
  video.addEventListener('timeupdate', () => {
    // The two tracks drift slightly apart over a long video; nudging the
    // sound back every few seconds stays inaudible and keeps lip-sync tight.
    if (video.seeking || audio.seeking) return
    if (Math.abs(audio.currentTime - video.currentTime) > 0.4) {
      audio.currentTime = video.currentTime
    }
  })
}

function setBarFill(input, percent) {
  input.style.setProperty('--fill', Math.max(0, Math.min(100, percent)) + '%')
}

// How much of the chosen quality is downloaded ahead of the playhead. Browser
// ranges are not always contiguous, so take the buffered range around the
// current time, or the furthest one when the playhead sits in a gap.
function bufferedPercent(video) {
  const duration = Number(video && video.duration)
  if (!Number.isFinite(duration) || duration <= 0) return 0

  const ranges = video.buffered
  const current = Number.isFinite(video.currentTime) ? video.currentTime : 0
  let end = 0
  for (let i = 0; i < ranges.length; i++) {
    const start = ranges.start(i)
    const stop = ranges.end(i)
    if (start <= current + 0.5 && stop > end) end = stop
  }
  if (!end) {
    for (let i = 0; i < ranges.length; i++) end = Math.max(end, ranges.end(i))
  }

  return Math.max(0, Math.min(100, (end / duration) * 100))
}

function syncPlayerUi() {
  if (!playerVideo) return

  const duration = Number.isFinite(playerVideo.duration) ? playerVideo.duration : 0
  const current = Number.isFinite(playerVideo.currentTime) ? playerVideo.currentTime : 0
  const percent = duration ? (current / duration) * 100 : 0

  els.playerTime.textContent = formatDuration(current) + ' / ' + formatDuration(duration)
  setBarFill(els.playerSeek, percent)
  // With split playback a stall can come from either track, so the marker shows
  // the smaller of the two buffers.
  let loaded = bufferedPercent(playerVideo)
  if (playerAudio && Number.isFinite(Number(playerAudio.duration))) {
    loaded = Math.min(loaded, bufferedPercent(playerAudio))
  }
  loaded = Math.max(percent, loaded)
  els.playerSeek.style.setProperty('--loaded', loaded + '%')
  if (!seeking) els.playerSeek.value = String(Math.round(percent * 10))

  const playing = !playerVideo.paused && !playerVideo.ended
  const ended = playerVideo.ended
  els.playerPlay.classList.toggle('is-playing', playing)
  els.playerPlay.classList.toggle('is-ended', ended)
  els.playerPlay.setAttribute('aria-label', ended ? 'Watch again' : playing ? 'Pause' : 'Play')
  // A finished video offers the big rewind button in the middle as well, so
  // watching it again is one obvious click instead of a hunt for the controls.
  if (els.playerReplay) els.playerReplay.hidden = !ended

  // With split playback the sound lives on the hidden audio element, so the
  // volume controls follow it rather than the always-muted video element.
  const source = playerAudio || playerVideo
  const muted = source.muted || source.volume === 0
  els.playerMute.classList.toggle('is-muted', muted)
  els.playerMute.setAttribute('aria-label', muted ? 'Unmute' : 'Mute')
  const level = muted ? 0 : source.volume
  if (document.activeElement !== els.playerVolume) els.playerVolume.value = String(level)
  setBarFill(els.playerVolume, level * 100)

  saveProgress()
}

function togglePlayback() {
  if (!playerVideo) return
  if (playerVideo.ended) {
    replayVideo()
    return
  }
  if (playerVideo.paused) {
    playerPausedByViewer = false
    const started = playerVideo.play()
    if (started && typeof started.catch === 'function') started.catch(() => {})
  } else {
    playerPausedByViewer = true
    playerVideo.pause()
  }
}

function toggleMute() {
  const source = playerAudio || playerVideo
  if (!source) return
  source.muted = !source.muted
  if (!source.muted && source.volume === 0) source.volume = 1
  syncPlayerUi()
}

function toggleFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen()
    return
  }
  const started = els.playerFrame.requestFullscreen()
  if (started && typeof started.catch === 'function') started.catch(() => {})
}

function seekFromBar() {
  if (!playerVideo || !Number.isFinite(playerVideo.duration)) return
  const percent = Number(els.playerSeek.value) / 10
  playerVideo.currentTime = (percent / 100) * playerVideo.duration
  setBarFill(els.playerSeek, percent)
  els.playerTime.textContent =
    formatDuration(playerVideo.currentTime) + ' / ' + formatDuration(playerVideo.duration)
}

function sizePlayerFrame(width, height) {
  if (!width || !height || !els.playerFrame) return
  const maxWidth = Math.min(1100, window.innerWidth * 0.92)
  const maxHeight = window.innerHeight * 0.86
  let frameWidth = maxWidth
  let frameHeight = frameWidth * (height / width)
  if (frameHeight > maxHeight) {
    frameHeight = maxHeight
    frameWidth = frameHeight * (width / height)
  }
  els.playerFrame.style.width = Math.round(frameWidth) + 'px'
  els.playerFrame.style.height = Math.round(frameHeight) + 'px'
}

// While the stream is resolved the player shows the saved cover behind a
// spinner, so opening a video reads as loading rather than as a blank wait.
function playerLoadingMarkup(item) {
  const poster =
    item && item.thumb
      ? '<img class="player-poster" src="' + escapeHtml(fileUrl(item.thumb)) + '" alt="" draggable="false" />'
      : ''
  return (
    '<div class="player-loading">' +
    poster +
    '<div class="player-loading-inner"><span class="player-spinner" aria-hidden="true"></span><p>Loading video…</p></div>' +
    '</div>'
  )
}

function showPlayerFallback(item, message) {
  hideSwitching()
  stopPlayerMedia()
  seeking = false
  els.playerControls.hidden = true
  els.playerBody.innerHTML =
    '<div class="player-fallback">' +
    '<p>' +
    escapeHtml(message) +
    '</p>' +
    '<div class="player-fallback-actions">' +
    '<button class="submit" data-retry="' +
    escapeHtml(item.id) +
    '">Try again</button>' +
    '<button class="player-fallback-link" data-open-external="' +
    escapeHtml(item.id) +
    '">Open in browser</button>' +
    '</div>' +
    '</div>'
}

function closePlayer() {
  if (els.playerModal.hidden) return
  saveProgress(true)
  playToken++
  playerResumePending = 0
  closeQualityMenu()
  closeRateMenu()
  els.playerModal.classList.remove('is-open')
  document.body.style.overflow = ''
  if (document.fullscreenElement) document.exitFullscreen()

  const returnFocus = playerReturnFocus
  playerReturnFocus = null
  if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true })

  // Keep the modal mounted for the fade-out, then tear it down.
  clearTimeout(closeTimer)
  closeTimer = setTimeout(() => {
    els.playerModal.hidden = true
    stopPlayerMedia()
    els.playerBody.innerHTML = ''
    els.playerControls.hidden = true
    hideSwitching(true)
    if (els.playerReplay) els.playerReplay.hidden = true
    seeking = false
    playerItem = null
    playerQuality = null
    playerQualities = null
    playerDelivered = ''
    qualityLoading = false
    closeQualityMenu()
    updateQualityButton()
    // Put the new resume point on the card and in Continue watching.
    render()
    // Warming paused while the player was open; pick it back up.
    clearTimeout(warmTimer)
    warmTimer = setTimeout(pumpWarmQueue, 400)
    if (els.playerFrame) {
      els.playerFrame.style.width = ''
      els.playerFrame.style.height = ''
    }
  }, 220)
}

// A download can be the film or just its sound, so the button asks first: a
// small menu in the shape of the title menu, saying what each choice saves.
function openDownloadMenu(anchorEl, item) {
  closeMenu()

  menu = document.createElement('div')
  menu.className = 'menu'
  menu.innerHTML =
    '<button data-kind="video" data-id="' +
    item.id +
    '" type="button">' +
    icon('film', 16, 'menu-icon') +
    '<span class="menu-text"><span>Video</span><span class="menu-note">MP4 \u00b7 best quality</span></span>' +
    '</button>' +
    '<button data-kind="audio" data-id="' +
    item.id +
    '" type="button">' +
    icon('music', 16, 'menu-icon') +
    '<span class="menu-text"><span>Audio only</span><span class="menu-note">MP3 \u00b7 best quality</span></span>' +
    '</button>'

  document.body.append(menu)

  const rect = anchorEl.getBoundingClientRect()
  const width = menu.offsetWidth
  const height = menu.offsetHeight
  const left = Math.max(10, Math.min(rect.left, window.innerWidth - width - 12))
  // The button sits at the bottom of a cover, so the menu opens upwards when
  // there is no room underneath it.
  let top = rect.bottom + 6
  if (top + height > window.innerHeight - 12) top = rect.top - height - 6
  top = Math.max(12, Math.min(top, window.innerHeight - height - 12))
  menu.style.left = left + 'px'
  menu.style.top = top + 'px'

  menu.addEventListener('click', (event) => {
    const button = event.target.closest('[data-kind]')
    if (!button) return
    closeMenu()
    startDownload(button.dataset.id, button.dataset.kind)
  })
}

function openTitleMenu(anchorEl, item) {
  closeMenu()

  menu = document.createElement('div')
  menu.className = 'menu'
  menu.innerHTML =
    '<button data-action="rename-title" data-id="' + item.id + '">' + icon('pencil', 16, 'menu-icon') + '<span>Rename title</span></button>' +
    '<button data-action="move" data-id="' + item.id + '">' + icon('folder-plus', 16, 'menu-icon') + '<span>Move to collection</span></button>' +
    (item.savedFile
      ? '<button data-action="show-saved" data-id="' + item.id + '">' + icon('folder', 16, 'menu-icon') + '<span>Show saved file</span></button>'
      : '') +
    '<button data-action="download" data-id="' + item.id + '">' + icon('download', 16, 'menu-icon') + '<span>' + (item.savedFile ? 'Download again' : 'Download to PC') + '</span></button>' +
    '<button data-action="remove-title-menu" data-id="' + item.id + '">' + icon('trash', 16, 'menu-icon') + '<span>Move to Trash</span></button>'

  document.body.append(menu)

  const rect = anchorEl.getBoundingClientRect()
  const width = menu.offsetWidth
  const height = menu.offsetHeight
  const left = Math.max(10, Math.min(rect.left, window.innerWidth - width - 12))
  let top = rect.bottom + 6
  if (top + height > window.innerHeight - 12) top = rect.top - height - 6
  top = Math.max(12, Math.min(top, window.innerHeight - height - 12))
  menu.style.left = left + 'px'
  menu.style.top = top + 'px'

  menu.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]')
    if (!button) return
    const id = button.dataset.id
    const action = button.dataset.action
    if (action === 'rename-title') {
      closeMenu()
      state.editingTitleId = id
      render()
      setTimeout(() => {
        const input = document.querySelector('[data-title-input="' + id + '"]')
        if (input) {
          input.focus()
          input.select()
        }
      }, 0)
    } else if (action === 'move') {
      closeMenu()
      openCategoryMenu(anchorEl, item)
    } else if (action === 'show-saved') {
      closeMenu()
      const result = await window.later.showSaved(id)
      if (result && result.ok) return
      // The file was moved or deleted: drop the tick rather than leave a card
      // claiming a copy that is no longer there.
      applySnapshot(await window.later.list())
      render()
      toast((result && result.error) || 'That file is no longer on this PC.', true)
    } else if (action === 'download') {
      openDownloadMenu(anchorEl, item)
    } else if (action === 'remove-title-menu') {
      closeMenu()
      applySnapshot(await window.later.trashItem(id))
      render()
      toast('Moved to Trash.')
    }
  })
}

/* ---------------------------------------------------------------- drag & drop */

let draggingId = null

/* ------------------------------------------------------------ reorder by hand */

// A collection can keep a hand-picked order. A cover is dragged straight out of
// the grid, the dashed hole it leaves behind is the place it will land, and the
// covers around the hole slide over to make room. A press that never travels is
// still a play click.
let cardDrag = null
let justDragged = false

function dragShift(grid, hole, before) {
  for (const node of grid.children) {
    if (node === hole) continue
    const from = before.get(node)
    if (!from) continue
    const to = node.getBoundingClientRect()
    const dx = from.left - to.left
    const dy = from.top - to.top
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue
    node.animate(
      [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
      { duration: 170, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' },
    )
  }
}

function startCardDrag(event) {
  const drag = cardDrag
  const grid = drag.grid
  // The grid can be rebuilt between the press and the first move (a background
  // refresh, a progress save), so the card is looked up fresh by its id.
  const cardEl = [...grid.children].find((node) => node.dataset.id === drag.id)
  if (!cardEl) return
  drag.cardEl = cardEl
  const rect = cardEl.getBoundingClientRect()

  const hole = document.createElement('div')
  hole.className = 'card-hole'
  hole.style.width = rect.width + 'px'
  hole.style.height = rect.height + 'px'
  grid.insertBefore(hole, cardEl)

  document.body.append(cardEl)
  cardEl.classList.add('is-reorder-drag')
  cardEl.style.width = rect.width + 'px'
  cardEl.style.height = rect.height + 'px'
  cardEl.style.left = rect.left + 'px'
  cardEl.style.top = rect.top + 'px'

  drag.hole = hole
  drag.offsetX = event.clientX - rect.left
  drag.offsetY = event.clientY - rect.top
  drag.started = true
  justDragged = true
  document.body.classList.add('is-reordering')
}

function moveHole(x, y) {
  const { grid, hole } = cardDrag
  if (!hole || hole.parentElement !== grid) return
  const others = [...grid.children].filter((node) => node !== hole)
  if (!others.length) return

  let target = others.find((node) => {
    const rect = node.getBoundingClientRect()
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
  })

  if (!target) {
    let best = Infinity
    for (const node of others) {
      const rect = node.getBoundingClientRect()
      const dx = Math.max(rect.left - x, 0, x - rect.right)
      const dy = Math.max(rect.top - y, 0, y - rect.bottom)
      const distance = dx * dx + dy * dy
      if (distance < best) {
        best = distance
        target = node
      }
    }
  }
  if (!target) return

  const rect = target.getBoundingClientRect()
  const after = x > rect.left + rect.width / 2
  if (after ? hole.previousElementSibling === target : hole.nextElementSibling === target) return

  // Remember where every cover is now so the ones that shuffle can slide from
  // there instead of jumping.
  const before = new Map()
  for (const node of grid.children) {
    if (node !== hole) before.set(node, node.getBoundingClientRect())
  }

  grid.insertBefore(hole, after ? target.nextElementSibling : target)
  dragShift(grid, hole, before)
}

function dragMove(event) {
  const drag = cardDrag
  if (!drag) return
  if (!drag.started) {
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return
    startCardDrag(event)
    return
  }
  if (!drag.hole || drag.hole.parentElement !== drag.grid) {
    dragCancel()
    return
  }
  event.preventDefault()
  drag.cardEl.style.left = event.clientX - drag.offsetX + 'px'
  drag.cardEl.style.top = event.clientY - drag.offsetY + 'px'
  moveHole(event.clientX, event.clientY)
}

async function dragEnd() {
  const drag = cardDrag
  if (!drag) return
  const { started, grid, order } = drag
  const collection = state.view.name === 'collection' ? state.view.category : null
  finishCardDrag()
  // The click that follows pointerup belongs to the drop, not to playback.
  setTimeout(() => {
    justDragged = false
  }, 250)
  if (!started || !grid || !collection) return

  const ids = [...grid.children].map((node) => node.dataset.id).filter(Boolean)
  if (ids.join('|') === order.join('|')) return

  applySnapshot(await window.later.reorder(collection, ids))
  render()
  toast('Order saved.')
}

function dragCancel() {
  if (!cardDrag) return
  const started = cardDrag.started
  finishCardDrag()
  justDragged = false
  if (started) render()
}

function dragKey(event) {
  if (event.key === 'Escape') dragCancel()
}

function finishCardDrag() {
  const drag = cardDrag
  if (!drag) return
  cardDrag = null
  document.removeEventListener('pointermove', dragMove)
  document.removeEventListener('pointerup', dragEnd)
  document.removeEventListener('pointercancel', dragCancel)
  document.removeEventListener('keydown', dragKey)
  window.removeEventListener('blur', dragCancel)
  document.body.classList.remove('is-reordering')
  if (!drag.started) return

  const { cardEl, hole } = drag
  cardEl.classList.remove('is-reorder-drag')
  cardEl.style.width = ''
  cardEl.style.height = ''
  cardEl.style.left = ''
  cardEl.style.top = ''
  if (hole && hole.parentElement) {
    hole.parentElement.insertBefore(cardEl, hole)
    hole.remove()
  } else if (cardEl.parentElement === document.body) {
    // The grid was rebuilt mid-drag; it already holds a fresh card for this
    // video, so the floating copy can go.
    cardEl.remove()
  }
}

document.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || cardDrag || selection.active) return
  if (state.view.name !== 'collection') return
  const media = event.target instanceof Element ? event.target.closest('.card-media.is-sortable') : null
  if (!media || event.target.closest('button')) return
  const cardEl = media.closest('.card[data-id]')
  if (!cardEl || !els.gridCollection || cardEl.parentElement !== els.gridCollection) return

  cardDrag = {
    cardEl,
    id: cardEl.dataset.id,
    grid: els.gridCollection,
    startX: event.clientX,
    startY: event.clientY,
    started: false,
    hole: null,
    order: [...els.gridCollection.children].map((node) => node.dataset.id).filter(Boolean),
  }

  document.addEventListener('pointermove', dragMove)
  document.addEventListener('pointerup', dragEnd)
  document.addEventListener('pointercancel', dragCancel)
  document.addEventListener('keydown', dragKey)
  window.addEventListener('blur', dragCancel)
})

document.addEventListener('dragstart', (event) => {
  const media = event.target instanceof Element ? event.target.closest('.card-media[data-drag]') : null
  if (!media) return
  draggingId = media.dataset.drag
  const cardNode = media.closest('.card')
  if (cardNode) cardNode.classList.add('is-dragging')
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', draggingId)
})

document.addEventListener('dragend', clearDragState)

document.addEventListener('dragover', (event) => {
  if (!draggingId) return
  const target = event.target instanceof Element ? event.target.closest('[data-collection]') : null
  if (!target) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  if (!target.classList.contains('is-drop-target')) {
    document.querySelectorAll('.is-drop-target').forEach((node) => node.classList.remove('is-drop-target'))
    target.classList.add('is-drop-target')
  }
})

document.addEventListener('dragleave', (event) => {
  const target = event.target instanceof Element ? event.target.closest('[data-collection]') : null
  if (!target) return
  if (event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) return
  target.classList.remove('is-drop-target')
})

document.addEventListener('drop', async (event) => {
  const target = event.target instanceof Element ? event.target.closest('[data-collection]') : null
  if (!target || !draggingId) return
  event.preventDefault()

  const id = draggingId
  const collection = target.dataset.collection
  clearDragState()

  const item = state.items.find((entry) => entry.id === id)
  if (!item) return

  // Trash is not a collection a video can be moved into by hand.
  if (isTrash(collection)) {
    toast('Use “Move all items to trash” in a collection’s menu.', true)
    return
  }

  // Dropping on Favorites stars the video instead of moving it out of its own
  // collection; a video can be in both.
  if (isFavorites(collection)) {
    if (item.favorite) return
    applySnapshot(await window.later.setFavorite(id, true))
    render()
    toast('Added to Favorites.')
    return
  }

  if (item.category === collection) return
  applySnapshot(await window.later.setCategory(id, collection))
  render()
  toast(`Moved to ${collectionLabel(collection)}.`)
})

function clearDragState() {
  draggingId = null
  document.querySelectorAll('.is-dragging').forEach((node) => node.classList.remove('is-dragging'))
  document.querySelectorAll('.is-drop-target').forEach((node) => node.classList.remove('is-drop-target'))
}

function greet() {
  const hour = new Date().getHours()
  if (hour < 5) return 'Still up'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

function fileUrl(filePath) {
  const normalized = String(filePath).replace(/\\/g, '/')
  const unc = normalized.startsWith('//')
  const parts = normalized.replace(/^\/+/, '').split('/')
  const encoded = parts
    .map((part, index) =>
      // Keep the drive-letter colon readable; everything else is escaped, so
      // folders containing #, ? or % still produce a valid file URL.
      !unc && index === 0 && /^[a-z]:$/i.test(part) ? part : encodeURIComponent(part),
    )
    .join('/')
  return unc ? 'file://' + encoded : 'file:///' + encoded
}

function shortUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url.slice(0, 34)
  }
}

function formatDuration(total) {
  const seconds = Math.max(0, Math.round(Number(total) || 0))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  if (hours) return `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
  return `${minutes}:${String(rest).padStart(2, '0')}`
}

function initials(text) {
  const clean = String(text || '?').replace(/[^a-z0-9]/gi, '')
  return (clean.slice(0, 2) || '?').toUpperCase()
}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]
  })
}

// A cover that vanished from disk is rebuilt from the source page in the
// background; nothing on screen waits for it.
async function repairMissingThumbs() {
  if (!window.later.repairThumbs) return
  // No early escape here: main also replaces a cover that is really an animated
  // WebP, which looks fine to this side but moves on screen.
  try {
    const snapshot = await window.later.repairThumbs()
    if (snapshot && Array.isArray(snapshot.items)) {
      applySnapshot(snapshot)
      render()
    }
  } catch {
    /* the next launch tries again */
  }
}

/* ---------------------------------------------------------------- dialogs */

/* ---------------------------------------------------- new collection ---- */

const collectionUi = {
  backdrop: document.getElementById('collection-backdrop'),
  title: document.getElementById('collection-title'),
  sub: document.querySelector('#collection-backdrop .confirm-sub'),
  preview: document.getElementById('collection-preview'),
  name: document.getElementById('collection-name'),
  hex: document.getElementById('colour-hex-input'),
  chip: document.getElementById('colour-chip'),
  area: document.getElementById('colour-area'),
  handle: document.getElementById('colour-handle'),
  hue: document.getElementById('colour-hue'),
  hueThumb: document.getElementById('colour-hue-thumb'),
  error: document.getElementById('collection-error'),
  icons: document.getElementById('collection-icons'),
  cancel: document.getElementById('collection-cancel'),
  create: document.getElementById('collection-create'),
}

const ICON_CHOICES = ['folder', 'play', 'film', 'camera', 'palette', 'code', 'music', 'book', 'star', 'heart', 'bolt', 'globe']
const ICON_LABELS = {
  folder: 'Folder',
  play: 'Play',
  film: 'Film',
  camera: 'Camera',
  palette: 'Palette',
  code: 'Code',
  music: 'Music',
  book: 'Book',
  star: 'Star',
  heart: 'Heart',
  bolt: 'Lightning',
  globe: 'Globe',
}
let selectedIcon = 'folder'

function buildIconChoices() {
  if (!collectionUi.icons) return
  collectionUi.icons.innerHTML = ICON_CHOICES.map(
    (name) =>
      `<button class="icon-choice" type="button" role="radio" aria-checked="false" data-icon="${name}" aria-label="${ICON_LABELS[name]}" title="${ICON_LABELS[name]}">${collectionIcon(name, 'currentColor')}</button>`,
  ).join('')
}

buildIconChoices()

let collectionSettle = null

// Saturation / brightness / hue, the way a normal colour picker behaves.
// A fresh collection starts on the same muted blue the rest of the palette uses,
// rather than a neon yellow that looks pasted on.
let lastColour = '#5b7c99'
let picker = rgbToHsv(hexToRgb(lastColour))

function hsvToRgb(h, s, v) {
  const sat = s / 100
  const val = v / 100
  const c = val * sat
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = val - c
  let rgb
  if (h < 60) rgb = [c, x, 0]
  else if (h < 120) rgb = [x, c, 0]
  else if (h < 180) rgb = [0, c, x]
  else if (h < 240) rgb = [0, x, c]
  else if (h < 300) rgb = [x, 0, c]
  else rgb = [c, 0, x]
  return rgb.map((n) => Math.round((n + m) * 255))
}

function rgbToHex(rgb) {
  return `#${rgb.map((n) => n.toString(16).padStart(2, '0')).join('')}`
}

function hexToRgb(hex) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim())
  if (!match) return null
  const n = parseInt(match[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function rgbToHsv(rgb) {
  const [r, g, b] = rgb.map((n) => n / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return { h, s: max ? (d / max) * 100 : 0, v: max * 100 }
}

function pickerColor() {
  return rgbToHex(hsvToRgb(picker.h, picker.s, picker.v))
}

function paintColourUi() {
  const color = pickerColor()
  if (collectionUi.area) collectionUi.area.style.setProperty('--hue-color', `hsl(${picker.h} 100% 50%)`)
  if (collectionUi.handle) {
    collectionUi.handle.style.left = `${picker.s}%`
    collectionUi.handle.style.top = `${100 - picker.v}%`
    collectionUi.handle.style.background = color
  }
  if (collectionUi.hueThumb) {
    collectionUi.hueThumb.style.left = `${(picker.h / 360) * 100}%`
    collectionUi.hueThumb.style.background = `hsl(${picker.h} 90% 58%)`
  }
  if (collectionUi.chip) collectionUi.chip.style.background = color
  if (collectionUi.hex && document.activeElement !== collectionUi.hex) {
    collectionUi.hex.value = color.toUpperCase()
  }
  if (collectionUi.preview) collectionUi.preview.innerHTML = collectionIcon(selectedIcon, color)
  if (collectionUi.icons) {
    collectionUi.icons.querySelectorAll('[data-icon]').forEach((button) => {
      const picked = button.dataset.icon === selectedIcon
      button.classList.toggle('is-selected', picked)
      button.setAttribute('aria-checked', picked ? 'true' : 'false')
      button.style.setProperty('--tint', color)
    })
  }
}

function pickOnArea(event) {
  const rect = collectionUi.area.getBoundingClientRect()
  picker.s = Math.min(100, Math.max(0, ((event.clientX - rect.left) / rect.width) * 100))
  picker.v = Math.min(100, Math.max(0, (1 - (event.clientY - rect.top) / rect.height) * 100))
  paintColourUi()
}

function pickOnHue(event) {
  const rect = collectionUi.hue.getBoundingClientRect()
  picker.h = Math.min(360, Math.max(0, ((event.clientX - rect.left) / rect.width) * 360))
  paintColourUi()
}

function bindDrag(target, handler) {
  if (!target) return
  target.addEventListener('pointerdown', (event) => {
    event.preventDefault()
    target.setPointerCapture(event.pointerId)
    handler(event)
    const move = (moveEvent) => handler(moveEvent)
    const stop = () => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', stop)
      target.removeEventListener('pointercancel', stop)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', stop)
    target.addEventListener('pointercancel', stop)
  })
}

bindDrag(collectionUi.area, pickOnArea)
bindDrag(collectionUi.hue, pickOnHue)

if (collectionUi.hex) {
  collectionUi.hex.addEventListener('input', () => {
    const rgb = hexToRgb(collectionUi.hex.value)
    if (!rgb) return
    picker = rgbToHsv(rgb)
    paintColourUi()
  })
  collectionUi.hex.addEventListener('blur', paintColourUi)
}

function closeCollectionDialog(result) {
  if (!collectionSettle) return
  const settle = collectionSettle
  collectionSettle = null
  collectionUi.backdrop.classList.remove('is-open')
  const backdrop = collectionUi.backdrop
  setTimeout(() => {
    if (!collectionSettle) backdrop.hidden = true
  }, 200)
  settle(result)
}

function submitCollection() {
  const name = collectionUi.name.value.trim()
  if (!name) {
    collectionUi.error.hidden = false
    collectionUi.name.focus()
    return
  }
  lastColour = pickerColor()
  closeCollectionDialog({ name, color: lastColour, icon: selectedIcon, id: collectionEditId })
}

let collectionEditId = null

function openCollectionDialog(edit = null) {
  collectionEditId = edit && edit.id ? edit.id : null
  collectionUi.name.value = collectionEditId ? edit.name || '' : ''
  collectionUi.error.hidden = true
  selectedIcon = collectionEditId ? edit.icon || 'folder' : 'folder'
  const remembered = hexToRgb(collectionEditId ? edit.color : lastColour)
  if (remembered) picker = rgbToHsv(remembered)
  if (collectionUi.title) collectionUi.title.textContent = collectionEditId ? 'Edit collection' : 'New collection'
  if (collectionUi.sub) {
    collectionUi.sub.textContent = collectionEditId
      ? 'Change its name, icon or colour.'
      : 'Give it a name, an icon and a colour.'
  }
  if (collectionUi.create) collectionUi.create.textContent = collectionEditId ? 'Save' : 'Create'
  paintColourUi()
  collectionUi.backdrop.hidden = false
  // Force a style flush so the transition always starts, even when the window
  // is in the background and rAF is throttled.
  void collectionUi.backdrop.offsetWidth
  collectionUi.backdrop.classList.add('is-open')
  setTimeout(() => collectionUi.name.focus(), 40)
  return new Promise((resolve) => {
    collectionSettle = resolve
  })
}

collectionUi.name.addEventListener('input', () => {
  if (collectionUi.name.value.trim()) collectionUi.error.hidden = true
})
collectionUi.icons.addEventListener('click', (event) => {
  const choice = event.target.closest('[data-icon]')
  if (!choice) return
  selectedIcon = choice.dataset.icon
  paintColourUi()
})

collectionUi.cancel.addEventListener('click', () => closeCollectionDialog(null))
collectionUi.create.addEventListener('click', submitCollection)
collectionUi.backdrop.addEventListener('click', (event) => {
  if (event.target === collectionUi.backdrop) closeCollectionDialog(null)
})
document.addEventListener('keydown', (event) => {
  if (!collectionSettle) return
  if (event.key === 'Escape') {
    event.preventDefault()
    closeCollectionDialog(null)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    submitCollection()
  }
})

// One in-app dialog for every confirmation, so nothing falls back to the grey
// system box. The card animates in with the same easing as the rest of the app.
const confirmUi = {
  backdrop: document.getElementById('confirm-backdrop'),
  icon: document.getElementById('confirm-icon'),
  title: document.getElementById('confirm-title'),
  message: document.getElementById('confirm-message'),
  cancel: document.getElementById('confirm-cancel'),
  accept: document.getElementById('confirm-accept'),
}

let confirmSettle = null

function alertIcon() {
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 4.6 3.2 19.4h17.6z" />
    <path d="M12 10v4.2" />
    <circle cx="12" cy="17.1" r="0.9" fill="currentColor" stroke="none" />
  </svg>`
}

function closeConfirm(value) {
  if (!confirmSettle) return
  const settle = confirmSettle
  confirmSettle = null
  confirmUi.backdrop.classList.remove('is-open')
  const backdrop = confirmUi.backdrop
  setTimeout(() => {
    if (!confirmSettle) backdrop.hidden = true
  }, 200)
  settle(value)
}

function askConfirm({ title, message, confirmText = 'Confirm', danger = false }) {
  confirmUi.title.textContent = title
  confirmUi.message.textContent = message
  confirmUi.accept.textContent = confirmText
  confirmUi.accept.classList.toggle('is-danger', danger)
  confirmUi.icon.classList.toggle('is-danger', danger)
  confirmUi.icon.innerHTML = danger ? alertIcon() : trashIcon()
  confirmUi.backdrop.hidden = false
  void confirmUi.backdrop.offsetWidth
  confirmUi.backdrop.classList.add('is-open')
  setTimeout(() => confirmUi.cancel.focus(), 30)
  return new Promise((resolve) => {
    confirmSettle = resolve
  })
}

confirmUi.cancel.addEventListener('click', () => closeConfirm(false))
confirmUi.accept.addEventListener('click', () => closeConfirm(true))
confirmUi.backdrop.addEventListener('click', (event) => {
  if (event.target === confirmUi.backdrop) closeConfirm(false)
})
document.addEventListener('keydown', (event) => {
  if (!confirmSettle) return
  if (event.key === 'Escape') {
    event.preventDefault()
    closeConfirm(false)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    closeConfirm(true)
  }
})

/* ---------------------------------------------------- settings ---- */

const settingsUi = {
  backdrop: document.getElementById('settings-backdrop'),
  start: document.getElementById('settings-start'),
  scale: document.getElementById('settings-scale'),
  folder: document.getElementById('settings-folder'),
  close: document.getElementById('settings-close'),
  save: document.getElementById('settings-save'),
  cookies: document.getElementById('settings-cookies'),
  startup: document.getElementById('settings-startup'),
  minimizeTray: document.getElementById('settings-minimize-tray'),
  closeTray: document.getElementById('settings-close-tray'),
  clipboard: document.getElementById('settings-clipboard'),
  version: document.getElementById('settings-version'),
  updateNote: document.getElementById('settings-update-note'),
  checkUpdates: document.getElementById('settings-check-updates'),
  updateUrl: document.getElementById('settings-update-url'),
  updateHint: document.getElementById('settings-update-hint'),
}

function openSettings() {
  settingsUi.start.value = state.settings.startView || 'welcome'
  settingsUi.cookies.checked = state.settings.useChromeCookies !== false
  settingsUi.startup.checked = Boolean(state.settings.startOnLogin)
  settingsUi.minimizeTray.checked = Boolean(state.settings.minimizeToTray)
  settingsUi.closeTray.checked = Boolean(state.settings.closeToTray)
  settingsUi.clipboard.checked = state.settings.clipboardWatch !== false
  if (settingsUi.scale) settingsUi.scale.value = String(state.settings.uiScale || 1)
  if (settingsUi.updateUrl) {
    const builtIn = updateInfo.builtIn || ''
    settingsUi.updateUrl.value = state.settings.updateFeedUrl || ''
    settingsUi.updateUrl.placeholder = builtIn || 'https://example.com/latest.json'
    if (settingsUi.updateHint) {
      settingsUi.updateHint.textContent = builtIn
        ? 'Leave it blank to use the address this copy shipped with.'
        : 'A web address for latest.json, or a folder on this PC. Blank looks in an “updates” folder beside the app.'
    }
  }

  settingsUi.backdrop.hidden = false
  void settingsUi.backdrop.offsetWidth
  settingsUi.backdrop.classList.add('is-open')
}

function closeSettings() {
  settingsUi.backdrop.classList.remove('is-open')
  const backdrop = settingsUi.backdrop
  setTimeout(() => {
    backdrop.hidden = true
  }, 200)
}

settingsUi.close.addEventListener('click', closeSettings)
settingsUi.backdrop.addEventListener('click', (event) => {
  if (event.target === settingsUi.backdrop) closeSettings()
})

settingsUi.save.addEventListener('click', async () => {
  const feedBefore = state.settings.updateFeedUrl || ''
  const feedAfter = settingsUi.updateUrl
    ? settingsUi.updateUrl.value.trim()
    : feedBefore
  applySnapshot(
    await window.later.setSettings({
      startView: settingsUi.start.value,
      useChromeCookies: settingsUi.cookies.checked,
      startOnLogin: settingsUi.startup.checked,
      minimizeToTray: settingsUi.minimizeTray.checked,
      closeToTray: settingsUi.closeTray.checked,
      clipboardWatch: settingsUi.clipboard.checked,
      uiScale: Number(settingsUi.scale ? settingsUi.scale.value : 1) || 1,
      updateFeedUrl: feedAfter,
    }),
  )
  closeSettings()
  toast('Settings saved.')
  // A new address is only worth saving if it is tried straight away.
  if (feedAfter !== feedBefore) {
    updateInfo = { ...updateInfo, feed: feedAfter || updateInfo.builtIn || '' }
    checkForUpdates({ quiet: true })
  }
})

if (settingsUi.folder) {
  settingsUi.folder.addEventListener('click', async () => {
    const result = await window.later.openDataFolder()
    if (!result || !result.ok) toast('Could not open the app folder.', true)
  })
}


/* ------------------------------------------------------ updates ---- */

// Checking is silent; an available update shows as a small pill in the app bar
// until the user is ready, and the same flow is reachable from Settings.
const updateUi = {
  pill: document.getElementById('update-pill'),
  pillText: document.getElementById('update-pill-text'),
}

let updateInfo = { version: '', feed: '', localFeed: false }
let availableUpdate = null
let updating = false

function showUpdatePill(label) {
  if (!updateUi.pill) return
  if (!label) {
    updateUi.pill.classList.remove('is-on')
    updateUi.pill.hidden = true
    return
  }
  updateUi.pillText.textContent = label
  updateUi.pill.hidden = false
  updateUi.pill.classList.add('is-on')
}

function updateNote(text) {
  if (settingsUi.updateNote) settingsUi.updateNote.textContent = text
}

async function checkForUpdates({ quiet = false } = {}) {
  if (updating) return null
  updateNote('Checking…')
  let result
  try {
    result = await window.later.checkUpdates()
  } catch {
    result = { ok: false, error: 'Could not check for updates.' }
  }

  if (!result.ok) {
    availableUpdate = null
    showUpdatePill('')
    updateNote(result.error || 'Could not check for updates.')
    if (!quiet) toast(result.error || 'Could not check for updates.', true)
    return result
  }

  if (result.upToDate) {
    availableUpdate = null
    showUpdatePill('')
    updateNote(`You’re on the latest version (${result.current}).`)
    if (!quiet) toast('You are on the latest version.')
    return result
  }

  availableUpdate = result
  showUpdatePill(`Update ${result.latest}`)
  updateNote(`Version ${result.latest} is ready to install.`)
  if (!quiet) {
    toast(`Version ${result.latest} is available.`, false, { label: 'Get it', run: () => startUpdate() })
  }
  return result
}

async function startUpdate() {
  if (updating) return
  let result = availableUpdate
  if (!result) result = await checkForUpdates({ quiet: true })
  if (!result || !result.ok || result.upToDate) return

  const notes = String(result.notes || '').trim()
  const agreed = await askConfirm({
    title: `Update to ${result.latest}`,
    message: notes
      ? notes.slice(0, 600)
      : 'Later will download the new version, close, and reopen by itself.',
    confirmText: 'Download & install',
  })
  if (!agreed) return

  updating = true
  showUpdatePill('Downloading…')
  updateNote('Downloading the update…')
  const stopProgress = window.later.onUpdateProgress(({ percent }) => {
    const label = percent ? `Downloading ${percent}%` : 'Downloading…'
    showUpdatePill(label)
    updateNote(label)
  })

  let downloaded
  try {
    downloaded = await window.later.downloadUpdate()
  } catch {
    downloaded = { ok: false, error: 'Could not download the update.' }
  } finally {
    stopProgress()
  }

  if (!downloaded || !downloaded.ok) {
    updating = false
    showUpdatePill(`Update ${result.latest}`)
    const message = (downloaded && downloaded.error) || 'Could not download the update.'
    updateNote(message)
    toast(message, true)
    return
  }

  showUpdatePill('Installing…')
  updateNote('Installing. Later will reopen in a moment.')
  let installed
  try {
    installed = await window.later.installUpdate()
  } catch {
    installed = { ok: false, error: 'Could not start the installer.' }
  }

  if (!installed || !installed.ok) {
    updating = false
    showUpdatePill(`Update ${result.latest}`)
    const message = (installed && installed.error) || 'Could not start the installer.'
    updateNote(message)
    toast(message, true)
  }
}

if (updateUi.pill) updateUi.pill.addEventListener('click', () => startUpdate())
if (settingsUi.checkUpdates) {
  settingsUi.checkUpdates.addEventListener('click', () => checkForUpdates())
}

async function initUpdates() {
  try {
    updateInfo = await window.later.updateInfo()
  } catch {
    return
  }
  if (settingsUi.version) {
    settingsUi.version.textContent = `Save for Later ${updateInfo.version}`
  }
  if (updateInfo.feed || updateInfo.localFeed) {
    checkForUpdates({ quiet: true })
  } else {
    updateNote('No update address is set. Add one below and press Save.')
  }
}

if (els.settingsBtn) els.settingsBtn.addEventListener('click', openSettings)

// The bar, a new collection and the search box are one keystroke away.
document.addEventListener('keydown', (event) => {
  const mod = event.ctrlKey || event.metaKey
  if (!mod) return
  const key = event.key.toLowerCase()
  if (key === 'l') {
    event.preventDefault()
    els.input.focus()
    els.input.select()
  } else if (key === 'n') {
    event.preventDefault()
    if (els.addCollectionBtn) els.addCollectionBtn.click()
  } else if (key === 'a' && selection.active) {
    event.preventDefault()
    const ids = state.view.name === 'collection' ? collectionItems(state.view.category) : visibleItems()
    selection.ids = new Set(ids.map((item) => item.id))
    render()
    updateBulkBar()
  }
})

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && selection.active && !confirmSettle && !collectionSettle) {
    toggleSelectionMode(false)
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && selection.active && selection.ids.size) {
    if (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return
    event.preventDefault()
    bulkTrash()
  }
})

/* ------------------------------------------------------------ download to PC */

// A download is an extra copy for the PC; the card still streams as before. The
// card's own button fills up and a small panel under the grid reports the
// transfer, so a save is never a silent wait.
const downloads = new Map()
const downloadPanels = new Map()

function downloadPanel(item) {
  const existing = downloadPanels.get(item.id)
  if (existing) return existing

  const node = document.createElement('div')
  node.className = 'dl-panel'
  node.innerHTML =
    '<span class="dl-panel-icon">' +
    icon('download', 15, 'dl-panel-glyph') +
    '</span>' +
    '<div class="dl-panel-body">' +
    '<div class="dl-panel-head"><span class="dl-panel-title"></span><span class="dl-panel-value">0%</span></div>' +
    '<span class="dl-panel-bar"><span></span></span>' +
    '<span class="dl-panel-meta">Starting…</span>' +
    '</div>'
  node.querySelector('.dl-panel-title').textContent = item.title
  // Once the file is on disk the panel is the shortcut to it.
  node.addEventListener('click', () => {
    if (node.classList.contains('is-done')) window.later.showSaved(item.id)
  })
  els.toasts.append(node)

  const entry = {
    node,
    bar: node.querySelector('.dl-panel-bar span'),
    value: node.querySelector('.dl-panel-value'),
    meta: node.querySelector('.dl-panel-meta'),
    title: node.querySelector('.dl-panel-title'),
  }
  downloadPanels.set(item.id, entry)
  return entry
}

// "1.4 GB", "320 MB" — never a long row of digits.
function formatBytes(bytes) {
  const value = Number(bytes) || 0
  if (value <= 0) return ''
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let size = value
  let index = 0
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index += 1
  }
  return `${index === 0 || size >= 100 ? Math.round(size) : size.toFixed(1)} ${units[index]}`
}

// "12s left", "3m 05s left", "1h 20m left".
function formatTimeLeft(seconds) {
  const total = Math.round(Number(seconds) || 0)
  if (total <= 0) return ''
  if (total < 60) return `${total}s left`
  const minutes = Math.floor(total / 60)
  if (minutes < 60) return `${minutes}m ${String(total % 60).padStart(2, '0')}s left`
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m left`
}

// The line under the bar: how much has arrived, how fast it is going, and how
// long the rest will take.
function downloadMeta(payload) {
  const { percent = 0, downloaded = 0, total = 0, speed = 0, eta = 0 } = payload
  const parts = []
  const have = formatBytes(downloaded)
  const size = formatBytes(total)
  if (have && size) parts.push(`${have} of ${size}`)
  else if (have) parts.push(have)
  else if (percent > 0) parts.push(`${percent}%`)
  if (speed > 0) parts.push(`${formatBytes(speed)}/s`)
  const left = formatTimeLeft(eta)
  if (left) parts.push(left)
  return parts.join(' · ') || 'Connecting…'
}

// A finished save is worth hearing when the window is behind another one. The
// tone is synthesised, so no audio file has to ship with the app.
let chimeAudio = null
function playSavedChime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return
    if (!chimeAudio) chimeAudio = new Ctx()
    if (chimeAudio.state === 'suspended') chimeAudio.resume()
    const start = chimeAudio.currentTime + 0.02
    ;[880, 1174.7].forEach((frequency, index) => {
      const at = start + index * 0.13
      const osc = chimeAudio.createOscillator()
      const gain = chimeAudio.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(frequency, at)
      gain.gain.setValueAtTime(0.0001, at)
      gain.gain.exponentialRampToValueAtTime(0.18, at + 0.025)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.5)
      osc.connect(gain)
      gain.connect(chimeAudio.destination)
      osc.start(at)
      osc.stop(at + 0.55)
    })
  } catch {
    /* a PC with no sound output simply stays quiet */
  }
}

function dismissPanel(id) {
  const panel = downloadPanels.get(id)
  if (!panel) return
  downloadPanels.delete(id)
  setTimeout(
    () => {
      panel.node.classList.add('is-out')
      setTimeout(() => panel.node.remove(), 300)
    },
    panel.node.classList.contains('is-done') ? 6000 : 9000,
  )
}

function paintDownload(payload) {
  const { id, percent = 0, phase } = payload
  const done = phase === 'done'
  const failed = phase === 'error'
  const item = state.items.find((entry) => entry.id === id)

  if (item && done && payload.file) item.savedFile = payload.file

  const button = document.querySelector('.dl-btn[data-download="' + id + '"]')
  if (button) {
    button.classList.toggle('is-busy', !done && !failed)
    button.style.setProperty('--p', percent + '%')
    const label = done
      ? 'Already downloaded — save another copy'
      : failed
        ? 'Download failed — try again'
        : 'Downloading ' + percent + '%'
    button.title = label
    button.setAttribute('aria-label', label)
  }

  const panel = downloadPanels.get(id) || (item && !done && !failed ? downloadPanel(item) : null)
  if (panel) {
    panel.bar.style.width = (done ? 100 : percent) + '%'
    panel.value.textContent = done ? 'Saved' : failed ? 'Failed' : percent + '%'
    panel.meta.textContent = done
      ? 'Saved to your PC · click to show the file'
      : failed
        ? payload.error || 'Download failed'
        : downloadMeta(payload)
    panel.node.classList.toggle('is-done', done)
    panel.node.classList.toggle('is-error', failed)
    if (failed) panel.title.textContent = payload.error || 'Download failed'
    if (done || failed) dismissPanel(id)
  }

  if (done) playSavedChime()
  if (done || failed) downloads.delete(id)
  else downloads.set(id, { percent, phase })

  if (done) render()
}

function downloadLabelFor(kind) {
  return kind === 'audio' ? 'Download audio to this PC' : 'Download video to this PC'
}

async function startDownload(id, kind = 'video') {
  const item = state.items.find((entry) => entry.id === id)
  if (!item) return
  const audio = kind === 'audio'
  if (downloads.has(id)) {
    toast(audio ? 'That audio is downloading already.' : 'That video is downloading already.')
    return
  }

  // The destination is picked in a Windows dialog before anything starts, so the
  // card shows a quiet busy state and no panel until that save is agreed. A
  // card with a copy already on disk downloads again the same way.
  downloads.set(id, { percent: 0, phase: 'choosing' })
  const button = document.querySelector('.dl-btn[data-download="' + id + '"]')
  const chooseLabel = audio ? 'Choose where to save the audio…' : 'Choose where to save…'
  if (button) {
    button.classList.add('is-busy')
    button.style.setProperty('--p', '0%')
    button.title = chooseLabel
    button.setAttribute('aria-label', chooseLabel)
  }

  const result = await window.later.download(id, kind)
  if (result && result.ok) return

  downloads.delete(id)
  if (button) {
    button.classList.remove('is-busy')
    const label = item.savedFile ? 'Already downloaded — save another copy' : downloadLabelFor(kind)
    button.title = label
    button.setAttribute('aria-label', label)
  }
  // Closing the dialog is not a failure, so it says nothing.
  if (result && result.canceled) return
  toast((result && result.error) || (audio ? 'Could not download that audio.' : 'Could not download that video.'), true)
}

window.later.onDownloadProgress((payload) => {
  if (payload && payload.id) paintDownload(payload)
})

function toast(message, isError = false, action = null) {
  const node = document.createElement('div')
  node.className = 'toast' + (isError ? ' is-error' : '') + (action ? ' has-action' : '')
  node.setAttribute('role', isError ? 'alert' : 'status')
  const copy = document.createElement('span')
  copy.textContent = message
  node.append(copy)

  let closed = false
  const dismiss = () => {
    if (closed) return
    closed = true
    if (gsap) {
      gsap.to(node, { opacity: 0, y: 8, duration: 0.22, ease: 'power2.in', onComplete: () => node.remove() })
    } else {
      node.classList.add('is-out')
      setTimeout(() => node.remove(), 220)
    }
  }

  if (action) {
    const button = document.createElement('button')
    button.className = 'toast-action'
    button.type = 'button'
    button.textContent = action.label || 'Undo'
    button.addEventListener('click', async () => {
      dismiss()
      try {
        await action.run()
      } catch {
        toast('Could not undo that.', true)
      }
    })
    node.append(button)
  }

  els.toasts.append(node)

  if (gsap) {
    gsap.fromTo(
      node,
      { opacity: 0, y: 14, scale: 0.96 },
      { opacity: 1, y: 0, scale: 1, duration: 0.32, ease: 'power3.out' },
    )
  }

  setTimeout(dismiss, action ? 7000 : 3800)
}

els.playerBackdrop.addEventListener('click', closePlayer)
els.playerCloseBtn.addEventListener('click', closePlayer)
els.playerModal.addEventListener('click', (event) => {
  // Streaming links can be rejected once by the site; a retry asks for a fresh
  // one without making the viewer close and reopen the video.
  const retry = event.target.closest('[data-retry]')
  if (retry) {
    const item = state.items.find((entry) => entry.id === retry.dataset.retry)
    if (item) openPlayer(item, { refresh: true, fallbackExternal: false })
    return
  }
  const button = event.target.closest('[data-open-external]')
  if (button) {
    window.later.open(button.dataset.openExternal)
    closePlayer()
  }
})

// Keep Tab inside the dialog while it is open.
els.playerModal.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab') return
  const nodes = [
    ...els.playerModal.querySelectorAll('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'),
  ].filter((node) => node.offsetParent !== null)
  if (!nodes.length) return

  const first = nodes[0]
  const last = nodes[nodes.length - 1]
  if (event.shiftKey && (document.activeElement === first || document.activeElement === els.playerFrame)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
})

document.addEventListener('fullscreenchange', () => {
  els.playerFullscreen.setAttribute('aria-label', document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen')
})

els.playerPlay.addEventListener('click', togglePlayback)
els.playerReplay?.addEventListener('click', replayVideo)
els.playerMute.addEventListener('click', toggleMute)
els.playerFullscreen.addEventListener('click', toggleFullscreen)

els.playerRateBtn.addEventListener('click', toggleRateMenu)
els.playerRateMenu.addEventListener('click', (event) => {
  const choice = event.target.closest('[data-rate]')
  if (!choice) return
  setPlayerRate(choice.dataset.rate)
})

els.playerQualityBtn.addEventListener('click', toggleQualityMenu)
els.playerQualityMenu.addEventListener('click', (event) => {
  const choice = event.target.closest('[data-quality]')
  if (!choice) return
  const value = choice.dataset.quality
  closeQualityMenu()
  const picked = value ? (playerQualities || []).find((entry) => String(entry.p) === value) || null : null
  switchQuality(picked)
})
document.addEventListener('click', (event) => {
  if (!els.playerRateMenu.hidden && !event.target.closest('.player-rate')) closeRateMenu()
  if (els.playerQualityMenu.hidden) return
  if (event.target.closest('.player-quality')) return
  closeQualityMenu()
})

els.playerSeek.addEventListener('pointerdown', () => {
  seeking = true
})
els.playerSeek.addEventListener('pointerup', () => {
  seeking = false
})
els.playerSeek.addEventListener('pointercancel', () => {
  seeking = false
})
els.playerSeek.addEventListener('change', () => {
  seeking = false
})
els.playerSeek.addEventListener('input', seekFromBar)

els.playerVolume.addEventListener('input', () => {
  const source = playerAudio || playerVideo
  if (!source) return
  const level = Number(els.playerVolume.value)
  source.volume = level
  source.muted = level === 0
  syncPlayerUi()
})

document.addEventListener('keydown', (event) => {
  if (els.playerModal.hidden) return
  if (document.fullscreenElement && event.key === 'Escape') return

  if (event.key === 'Escape') {
    // Escape closes an open menu before it closes the player.
    if (!els.playerRateMenu.hidden) {
      closeRateMenu()
      els.playerRateBtn.focus({ preventScroll: true })
      return
    }
    if (!els.playerQualityMenu.hidden) {
      closeQualityMenu()
      els.playerQualityBtn.focus({ preventScroll: true })
      return
    }
    closePlayer()
    return
  }

  const tag = event.target && event.target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'SELECT') return
  if (!playerVideo) return

  if (event.key === ' ' || event.key === 'k') {
    event.preventDefault()
    togglePlayback()
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    playerVideo.currentTime = Math.min(playerVideo.currentTime + 5, playerVideo.duration || 0)
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault()
    playerVideo.currentTime = Math.max(playerVideo.currentTime - 5, 0)
  } else if (event.key === 'm') {
    toggleMute()
  } else if (event.key === 'f') {
    toggleFullscreen()
  }
})

boot()
  .then(() => {
    // A version check is a network round trip; it has no business competing
    // with the first paint.
    const startUpdates = () => void initUpdates()
    if (typeof requestIdleCallback === 'function') requestIdleCallback(startUpdates, { timeout: 5000 })
    else setTimeout(startUpdates, 3000)
  })
  .catch((error) => {
    console.error(error)
    hideLoader()
  })
