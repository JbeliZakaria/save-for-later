// Small corrections for running the app's screen in a browser.
//
// This loads after the app's own script, so it can adjust the few things that
// only make sense inside the installed app: covers and posters are server
// addresses here instead of files on a disk, the window buttons do nothing, and
// the settings that need Windows (start with Windows, tray, update feed, app
// folder) are not shown because a website has no such thing.

;(function () {
  // The app turns every cover path into a file:// address. On the website the
  // cover is already a URL, so it is passed through untouched.
  if (typeof window.fileUrl === 'function') {
    window.fileUrl = function (value) {
      const text = String(value == null ? '' : value)
      if (/^(https?:|data:|blob:)/i.test(text)) return text
      if (text.startsWith('/')) return text
      return window.__originalFileUrl ? window.__originalFileUrl(text) : text
    }
  }

  const DESKTOP_ONLY = ['Startup', 'Tray & window', 'Browser & cookies', 'Updates']

  function tidy() {
    // No window chrome to minimise or close.
    for (const id of ['win-minimize', 'win-maximize', 'win-close']) {
      const button = document.getElementById(id)
      if (button) button.hidden = true
    }

    for (const title of document.querySelectorAll('.settings-group-title')) {
      const name = title.textContent.trim()
      if (DESKTOP_ONLY.includes(name)) {
        const group = title.closest('.settings-group')
        if (group) group.hidden = true
      }
    }

    // "Open folder" points at a library folder that lives in this browser.
    const folderRow = document.getElementById('settings-folder')
    const row = folderRow && folderRow.closest('.settings-row')
    if (row) row.hidden = true

    const note = document.getElementById('settings-update-note')
    if (note) note.textContent = 'This is the web version; it is always current.'
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', tidy)
  } else {
    tidy()
  }
})()
