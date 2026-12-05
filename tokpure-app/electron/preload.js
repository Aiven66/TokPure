'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('tokpure', {
  auth: {
    getSession: () => invoke('auth:getSession'),
    // 打开系统浏览器完成登录；用户在网页登录成功后 Promise 才 resolve
    login: () => invoke('auth:login'),
    logout: () => invoke('auth:logout'),
    openWeb: (target) => invoke('auth:openWeb', target),
    onChanged: (cb) => ipcRenderer.on('auth:changed', (_e, s) => cb(s))
  },
  license: {
    get: () => invoke('license:get'),
    refresh: () => invoke('license:refresh'),
    openUpgrade: (plan) => invoke('license:openUpgrade', plan),
    onChanged: (cb) => ipcRenderer.on('license:changed', (_e, s) => cb(s))
  },
  settings: {
    get: () => invoke('settings:get'),
    save: (patch) => invoke('settings:save', patch),
    reset: () => invoke('settings:reset'),
    chooseDir: () => invoke('settings:chooseDir')
  },
  tiktok: {
    parse: (url) => invoke('tik:parse', url)
  },
  downloads: {
    add: (url, opts) => invoke('dl:add', url, opts),
    list: () => invoke('dl:list'),
    stats: () => invoke('dl:stats'),
    pause: () => invoke('dl:pause'),
    resume: () => invoke('dl:resume'),
    cancel: (id) => invoke('dl:cancel', id),
    retry: (id) => invoke('dl:retry', id),
    remove: (id) => invoke('dl:remove', id),
    clearCompleted: () => invoke('dl:clearCompleted'),
    setConcurrency: (n) => invoke('dl:setConcurrency', n),
    onUpdate: (cb) => ipcRenderer.on('dl:update', (_e, t) => cb(t)),
    onAdd: (cb) => ipcRenderer.on('dl:add', (_e, t) => cb(t)),
    onRemove: (cb) => ipcRenderer.on('dl:remove', (_e, id) => cb(id)),
    onPaused: (cb) => ipcRenderer.on('dl:paused', (_e, p) => cb(p))
  },
  fs: {
    reveal: (p) => invoke('fs:reveal', p),
    openPath: (p) => invoke('fs:openPath', p),
    openFolder: () => invoke('fs:openFolder'),
    library: () => invoke('fs:library'),
    delete: (p) => invoke('fs:delete', p),
    // Electron >=32 移除了 File.path，拖拽文件需经 webUtils 还原绝对路径
    pathForFile: (file) => {
      try { return webUtils.getPathForFile(file); } catch (_) { return ''; }
    }
  },
  clipboard: {
    read: () => invoke('clip:read')
  },
  win: {
    minimize: () => invoke('win:minimize'),
    maximize: () => invoke('win:maximize'),
    close: () => invoke('win:close')
  },
  system: {
    ffmpeg: () => invoke('ffmpeg:status'),
    appInfo: () => invoke('app:info'),
    setLang: (code) => invoke('app:setLang', code),
    netTest: () => invoke('net:test'),
    netDetect: () => invoke('net:detect')
  },
  lab: {
    pickFile: () => invoke('lab:pickFile'),
    pickFiles: () => invoke('lab:pickFiles'),
    openPath: (p) => invoke('lab:openPath', p),
    process: (payload) => invoke('lab:process', payload)
  },
  wm: {
    detect: (payload) => invoke('wm:detect', payload),
    preview: (payload) => invoke('wm:preview', payload),
    process: (payload) => invoke('wm:process', payload),
    processBatch: (payload) => invoke('wm:processBatch', payload),
    onProgress: (cb) => ipcRenderer.on('wm:progress', (_e, p) => cb(p))
  },
  audio: {
    pickFile: () => invoke('audio:pickFile'),
    probe: (p) => invoke('audio:probe', p),
    convert: (payload) => invoke('audio:convert', payload),
    saveAs: (payload) => invoke('audio:saveAs', payload),
    reveal: (p) => invoke('audio:reveal', p),
    onProgress: (cb) => ipcRenderer.on('audio:progress', (_e, p) => cb(p))
  },
  hub: {
    status: () => invoke('hub:status'),
    install: (kind, id) => invoke('hub:install', kind, id),
    uninstall: (kind, id) => invoke('hub:uninstall', kind, id),
    cancel: (id) => invoke('hub:cancel', id),
    openDir: () => invoke('hub:openDir'),
    onProgress: (cb) => ipcRenderer.on('hub:progress', (_e, p) => cb(p))
  },
  ai: {
    pickFile: () => invoke('ai:pickFile'),
    saveSrt: (input, srt) => invoke('ai:saveSrt', { input, srt }),
    transcribe: (payload) => invoke('ai:transcribe', payload),
    burn: (payload) => invoke('ai:burn', payload),
    clean2: (payload) => invoke('ai:clean2', payload),
    enhance: (payload) => invoke('ai:enhance', payload),
    cancel: () => invoke('ai:cancel'),
    onProgress: (cb) => ipcRenderer.on('ai:progress', (_e, p) => cb(p))
  },
  clips: {
    pickFiles: () => invoke('clip:pickFiles'),
    scanDir: () => invoke('clip:scanDir'),
    pickStructureFolder: (role) => invoke('clip:pickStructureFolder', role),
    setSourceRole: (id, role) => invoke('clip:setSourceRole', id, role),
    pickShotsDir: () => invoke('clip:pickShotsDir'),
    getStyleTemplates: () => invoke('clip:getStyleTemplates'),
    getConfig: () => invoke('clip:getConfig'),
    saveConfig: (patch) => invoke('clip:saveConfig', patch),
    getSkus: () => invoke('clip:getSkus'),
    saveSkus: (list) => invoke('clip:saveSkus', list),
    importCsv: () => invoke('clip:importCsv'),
    exportCsv: () => invoke('clip:exportCsv'),
    analyze: (files, opts) => invoke('clip:analyze', { files, opts }),
    list: () => invoke('clip:list'),
    get: (id) => invoke('clip:get', id),
    candidate: (id, cid, patch) => invoke('clip:candidate', id, cid, patch),
    remove: (id) => invoke('clip:remove', id),
    render: (opts) => invoke('clip:render', opts),
    cancel: () => invoke('clip:cancel'),
    onProgress: (cb) => ipcRenderer.on('clip:progress', (_e, p) => cb(p))
  },
  stickers: {
    templates: () => invoke('stk:templates'),
    pick: () => invoke('stk:pick'),
    openPath: (p) => invoke('stk:openPath', p),
    generate: (payload) => invoke('stk:generate', payload),
    save: (payload) => invoke('stk:save', payload),
    share: (payload) => invoke('stk:share', payload),
    cancel: () => invoke('stk:cancel'),
    onProgress: (cb) => ipcRenderer.on('stk:progress', (_e, p) => cb(p))
  },
  loc: {
    status: () => invoke('loc:status'),
    voices: () => invoke('loc:voices'),
    cloneTest: (payload) => invoke('loc:cloneTest', payload),
    preview: (payload) => invoke('loc:preview', payload),
    pickFile: () => invoke('loc:pickFile'),
    openPath: (p) => invoke('loc:openPath', p),
    reveal: (p) => invoke('loc:reveal', p),
    open: (p) => invoke('loc:open', p),
    start: (payload) => invoke('loc:start', payload),
    cancel: () => invoke('loc:cancel'),
    onProgress: (cb) => ipcRenderer.on('loc:progress', (_e, p) => cb(p))
  },
  oral: {
    status: () => invoke('oral:status'),
    statusDeep: () => invoke('oral:statusDeep'),
    install: () => invoke('oral:install'),
    pickFile: () => invoke('oral:pickFile'),
    openPath: (p) => invoke('oral:openPath', p),
    reveal: (p) => invoke('oral:reveal', p),
    open: (p) => invoke('oral:open', p),
    start: (payload) => invoke('oral:start', payload),
    cancel: () => invoke('oral:cancel'),
    onProgress: (cb) => ipcRenderer.on('oral:progress', (_e, p) => cb(p))
  },
  vt: {
    status: () => invoke('vt:status'),
    library: () => invoke('vt:library'),
    pickVideo: () => invoke('vt:pickVideo'),
    openPath: (p) => invoke('vt:openPath', p),
    pickSample: () => invoke('vt:pickSample'),
    importVoice: (payload) => invoke('vt:importVoice', payload),
    renameVoice: (id, name) => invoke('vt:renameVoice', id, name),
    removeVoice: (id) => invoke('vt:removeVoice', id),
    previewVoice: (payload) => invoke('vt:previewVoice', payload),
    open: (p) => invoke('vt:open', p),
    reveal: (p) => invoke('vt:reveal', p),
    start: (payload) => invoke('vt:start', payload),
    cancel: () => invoke('vt:cancel'),
    onProgress: (cb) => ipcRenderer.on('vt:progress', (_e, p) => cb(p))
  }
});