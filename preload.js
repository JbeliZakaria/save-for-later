const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('later', {
  info: () => ipcRenderer.invoke('app:info'),
  list: () => ipcRenderer.invoke('library:list'),
  repairThumbs: () => ipcRenderer.invoke('library:repairThumbs'),
  add: (url, index, total) => ipcRenderer.invoke('library:add', { url, index, total }),
  remove: (id) => ipcRenderer.invoke('library:remove', id),
  open: (id) => ipcRenderer.invoke('library:open', id),
  download: (id, kind) => ipcRenderer.invoke('library:download', id, kind),
  showSaved: (id) => ipcRenderer.invoke('library:showSaved', id),
  onDownloadProgress: (cb) => {
    const handler = (_event, message) => cb(message)
    ipcRenderer.on('library:downloadProgress', handler)
    return () => ipcRenderer.removeListener('library:downloadProgress', handler)
  },
  toggleWatched: (id) => ipcRenderer.invoke('library:toggleWatched', id),
  setWatched: (id, watched) => ipcRenderer.invoke('library:setWatched', id, watched),
  setProgress: (id, position, duration) => ipcRenderer.invoke('library:setProgress', id, position, duration),
  setPlaybackRate: (id, rate) => ipcRenderer.invoke('library:setPlaybackRate', id, rate),
  reorder: (id, ids) => ipcRenderer.invoke('library:reorder', id, ids),
  setCategory: (id, category) => ipcRenderer.invoke('library:setCategory', id, category),
  setFavorite: (id, favorite) => ipcRenderer.invoke('library:setFavorite', id, favorite),
  setTitle: (id, title) => ipcRenderer.invoke('library:setTitle', id, title),
  onNavBack: (cb) => {
    const handler = () => cb()
    ipcRenderer.on('nav:back', handler)
    return () => ipcRenderer.removeListener('nav:back', handler)
  },
  onNavForward: (cb) => {
    const handler = () => cb()
    ipcRenderer.on('nav:forward', handler)
    return () => ipcRenderer.removeListener('nav:forward', handler)
  },
  pinCollection: (id, pinned) => ipcRenderer.invoke('collection:pin', id, pinned),
  renameCollection: (id, name) => ipcRenderer.invoke('collection:rename', id, name),
  clearCollection: (id) => ipcRenderer.invoke('collection:clear', id),
  addCollection: (name, color, icon) => ipcRenderer.invoke('collection:add', name, color, icon),
  updateCollection: (id, patch) => ipcRenderer.invoke('collection:update', id, patch),
  deleteCollection: (id) => ipcRenderer.invoke('collection:delete', id),
  restoreCollection: (undo) => ipcRenderer.invoke('collection:restore', undo),
  trashItem: (id) => ipcRenderer.invoke('trash:item', id),
  trashMany: (ids) => ipcRenderer.invoke('trash:many', ids),
  restoreItem: (id) => ipcRenderer.invoke('trash:restore', id),
  restoreMany: (ids) => ipcRenderer.invoke('trash:restoreMany', ids),
  emptyTrash: () => ipcRenderer.invoke('trash:empty'),
  setCategoryMany: (ids, category) => ipcRenderer.invoke('library:setCategoryMany', ids, category),
  updateInfo: () => ipcRenderer.invoke('app:updateInfo'),
  checkUpdates: () => ipcRenderer.invoke('app:checkUpdates'),
  downloadUpdate: () => ipcRenderer.invoke('app:downloadUpdate'),
  installUpdate: () => ipcRenderer.invoke('app:installUpdate'),
  onUpdateProgress: (cb) => {
    const handler = (_event, message) => cb(message)
    ipcRenderer.on('update:progress', handler)
    return () => ipcRenderer.removeListener('update:progress', handler)
  },
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  openDataFolder: () => ipcRenderer.invoke('app:openDataFolder'),
  pickCookiesFile: () => ipcRenderer.invoke('settings:pickCookiesFile'),
  clearCookiesFile: () => ipcRenderer.invoke('settings:clearCookiesFile'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  minimizeWindow: () => ipcRenderer.send('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.send('window:toggleMaximize'),
  closeWindow: () => ipcRenderer.send('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  onMaximized: (cb) => {
    const handler = (_event, value) => cb(Boolean(value))
    ipcRenderer.on('window:maximized', handler)
    return () => ipcRenderer.removeListener('window:maximized', handler)
  },
  streamUrl: (url, refresh, options) => ipcRenderer.invoke('video:streamUrl', url, { ...options, refresh }),
  qualities: (url) => ipcRenderer.invoke('video:qualities', url),
  prewarmQualities: (url) => ipcRenderer.invoke('video:prewarm', url),
  autoQuality: () => ipcRenderer.invoke('video:autoQuality'),
  onAutoQuality: (cb) => {
    const handler = (_event, info) => cb(info)
    ipcRenderer.on('stream:autoquality', handler)
    return () => ipcRenderer.removeListener('stream:autoquality', handler)
  },
  onProgress: (cb) => {
    const handler = (_event, message) => cb(message)
    ipcRenderer.on('library:progress', handler)
    return () => ipcRenderer.removeListener('library:progress', handler)
  },
  onClipboardLink: (cb) => {
    const handler = (_event, message) => cb(message)
    ipcRenderer.on('clipboard:link', handler)
    return () => ipcRenderer.removeListener('clipboard:link', handler)
  },
  onTrayPaste: (cb) => {
    const handler = () => cb()
    ipcRenderer.on('tray:paste', handler)
    return () => ipcRenderer.removeListener('tray:paste', handler)
  },
  onTrayLibrary: (cb) => {
    const handler = () => cb()
    ipcRenderer.on('tray:library', handler)
    return () => ipcRenderer.removeListener('tray:library', handler)
  },
})
