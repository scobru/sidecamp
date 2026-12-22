import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('electronAPI', {
  // Config
  configGet: () => ipcRenderer.invoke('config:get'),
  configSet: (key: string, value: any) => ipcRenderer.invoke('config:set', key, value),

  // Soulseek
  slskConnect: (user: string, pass: string) => ipcRenderer.invoke('slsk:connect', user, pass),
  slskSearch: (query: string) => ipcRenderer.invoke('slsk:search', query),
  searchWeb: (query: string, source: string) => ipcRenderer.invoke('search:web', query, source),
  slskDownload: (result: any) => ipcRenderer.invoke('slsk:download', result),
  slskStatus: () => ipcRenderer.invoke('slsk:status'),
  
  // Torrent
  torrentDownload: (magnetUri: string, downloadId?: string) => ipcRenderer.invoke('torrent:download', magnetUri, downloadId),
  
  // Ytdlp
  ytdlpDownload: (url: string, downloadId?: string) => ipcRenderer.invoke('ytdlp:download', url, downloadId),
  
  // Shared-folder file browser
  listSharedDir: (root: string, subpath: string) => ipcRenderer.invoke('fs:list', root, subpath),
  mkdirShared: (root: string, subpath: string, name: string) => ipcRenderer.invoke('fs:mkdir', root, subpath, name),
  deleteShared: (root: string, subpath: string, name: string, isDir: boolean) => ipcRenderer.invoke('fs:delete', root, subpath, name, isDir),
  moveShared: (srcRoot: string, srcSub: string, name: string, destRoot: string, destSub: string) => ipcRenderer.invoke('fs:move', srcRoot, srcSub, name, destRoot, destSub),
  getDownloadsDir: () => ipcRenderer.invoke('app:downloads-dir'),
  refocus: () => ipcRenderer.send('app:refocus'),
  setBackgroundThrottling: (throttle: boolean) => ipcRenderer.invoke('app:set-background-throttling', throttle),

  // Update check
  checkForUpdate: () => ipcRenderer.invoke('app:update-check'),
  openReleasesPage: () => ipcRenderer.invoke('app:open-releases'),

  // Events listener (log, progress, status). Each is a single logical
  // subscription — clear any previous listener first so a re-subscribe (React
  // StrictMode double-mount / remount) replaces it instead of stacking, which
  // would duplicate every log line.
  onNavGoto: (callback: (tab: string) => void) => { ipcRenderer.removeAllListeners('nav:goto'); ipcRenderer.on('nav:goto', (_, tab) => callback(tab)); },

  onDownloadLog: (callback: (msg: string) => void) => { ipcRenderer.removeAllListeners('download:log'); ipcRenderer.on('download:log', (_, msg) => callback(msg)); },
  onDownloadProgress: (callback: (data: any) => void) => { ipcRenderer.removeAllListeners('download:progress'); ipcRenderer.on('download:progress', (_, data) => callback(data)); },
  
  removeTorrent: (infoHash: string, deleteFiles?: boolean) => ipcRenderer.invoke('torrent:remove', infoHash, deleteFiles),
  saveRecording: (filename: string, data: Uint8Array) => ipcRenderer.invoke('recordings:save', filename, data),
  pickFolder: () => ipcRenderer.invoke('dialog:pick-folder'),

  // Native Audio Recorder
  recorderDefaultDir: () => ipcRenderer.invoke('recorder:default-dir'),
  recorderPlatform: () => ipcRenderer.invoke('recorder:platform'),
  recorderStartSession: (opts: any) => ipcRenderer.invoke('recorder:start-session', opts),
  recorderBeginTrack: (sessionId: string, trackNumber: number) => ipcRenderer.invoke('recorder:begin-track', sessionId, trackNumber),
  recorderSendChunk: (trackToken: string, chunk: Uint8Array) => ipcRenderer.send('recorder:chunk', trackToken, chunk),
  recorderFinishTrack: (sessionId: string, trackToken: string, opts: any) => ipcRenderer.invoke('recorder:finish-track', sessionId, trackToken, opts),
  recorderDiscardTrack: (trackToken: string) => ipcRenderer.invoke('recorder:discard-track', trackToken),
  recorderStopSession: (sessionId: string) => ipcRenderer.invoke('recorder:stop-session', sessionId),
  recorderRenameTrack: (filePath: string, newTitle: string, trackNumber: number, artist?: string, album?: string) => ipcRenderer.invoke('recorder:rename-track', filePath, newTitle, trackNumber, artist, album),
  recorderDeleteTrack: (filePath: string) => ipcRenderer.invoke('recorder:delete-track', filePath),
  recorderOpenFolder: (dirPath: string) => ipcRenderer.invoke('recorder:open-folder', dirPath),


  encryptString: (plain: string) => ipcRenderer.invoke('secure:encrypt', plain),
  decryptString: (stored: string) => ipcRenderer.invoke('secure:decrypt', stored),
})
// End of file
