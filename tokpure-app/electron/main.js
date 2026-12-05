'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Menu, session } = require('electron');
const path = require('path');
const fs = require('fs');
const store = require('./store');
const net = require('./net');
const tiktok = require('./tiktok');
const ffmpeg = require('./ffmpeg');
const Downloader = require('./downloader');
const auth = require('./auth');
const license = require('./license');
const enginehub = require('./enginehub');
const hardware = require('./hardware');
const aijobs = require('./aijobs');
const clipai = require('./clipai');
const stickers = require('./stickers');
const localize = require('./localize');
const watermark = require('./watermark');
const audioconv = require('./audioconv');

let mainWindow = null;
const isMac = process.platform === 'darwin';
const downloader = new Downloader(() => networkSettings());

/**
 * Resolved OS-level proxy (Electron honours the macOS/Windows system proxy settings).
 * Cached briefly so every parse/download does not re-query the network stack.
 */
let systemProxy = null;
let systemProxyCheckedAt = 0;
const SYSTEM_PROXY_TTL = 15000;

async function refreshSystemProxy(force = false) {
  if (!force && Date.now() - systemProxyCheckedAt < SYSTEM_PROXY_TTL) return systemProxy;
  systemProxyCheckedAt = Date.now();
  try {
    const spec = await session.defaultSession.resolveProxy('https://www.tiktok.com/');
    systemProxy = net.parseProxySpec(spec);
  } catch (_) {
    systemProxy = null;
  }
  return systemProxy;
}

function proxyMode(settings) {
  const p = settings && settings.proxy;
  if (!p) return 'direct';
  if (p.mode) return p.mode;
  return p.enabled ? 'custom' : 'direct';
}

/**
 * Effective network settings handed to the parser / downloader.
 * 'system' injects the auto-detected OS proxy, 'custom' uses the manual config,
 * 'direct' forces a plain connection.
 */
function networkSettings() {
  const s = store.get();
  const mode = proxyMode(s);
  let proxy;
  if (mode === 'custom') proxy = { ...s.proxy, enabled: true };
  else if (mode === 'system') proxy = systemProxy || { enabled: false };
  else proxy = { enabled: false };
  return { ...s, proxy, proxyMode: mode };
}

function createWindow() {
  // macOS: keep the window framed so the OS draws its native traffic lights on
  // top of the content — `titleBarStyle: 'hidden'` only hides the title bar.
  // These native buttons always receive mouse events. The previous `frame: false`
  // removed them completely and left only self-drawn buttons living inside the
  // window's drag region, where macOS swallows the click (hit-test counts as a
  // window drag), so minimize/maximize/close never fired.
  // Windows/Linux: frameless window with the self-drawn title-bar buttons.
  const platformWindow = isMac
    ? {
        titleBarStyle: 'hidden',
        trafficLightPosition: { x: 18, y: 20 },
        vibrancy: 'under-window',
        visualEffectState: 'active',
        roundedCorners: true
      }
    : { frame: false };

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    backgroundColor: '#111317',
    ...platformWindow,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// 原生菜单文案跟随界面语言：客户端默认英文，菜单栏不能写死中文。
// role 会自动提供标准行为与快捷键，这里只覆盖显示文本。
const MENU_TEXT = {
  en: {
    edit: 'Edit', window: 'Window', about: 'About TokPure', hide: 'Hide TokPure',
    hideOthers: 'Hide Others', unhide: 'Show All', quit: 'Quit TokPure',
    undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste', selectAll: 'Select All',
    minimize: 'Minimize', zoom: 'Zoom', togglefullscreen: 'Toggle Full Screen'
  },
  'zh-CN': {
    edit: '编辑', window: '窗口', about: '关于 TokPure', hide: '隐藏 TokPure',
    hideOthers: '隐藏其他', unhide: '全部显示', quit: '退出 TokPure',
    undo: '撤销', redo: '重做', cut: '剪切', copy: '复制', paste: '粘贴', selectAll: '全选',
    minimize: '最小化', zoom: '缩放', togglefullscreen: '切换全屏'
  },
  'zh-TW': {
    edit: '編輯', window: '視窗', about: '關於 TokPure', hide: '隱藏 TokPure',
    hideOthers: '隱藏其他', unhide: '顯示全部', quit: '結束 TokPure',
    undo: '還原', redo: '重做', cut: '剪下', copy: '拷貝', paste: '貼上', selectAll: '全選',
    minimize: '縮到最小', zoom: '縮放', togglefullscreen: '切換全螢幕'
  },
  es: {
    edit: 'Edición', window: 'Ventana', about: 'Acerca de TokPure', hide: 'Ocultar TokPure',
    hideOthers: 'Ocultar otros', unhide: 'Mostrar todo', quit: 'Salir de TokPure',
    undo: 'Deshacer', redo: 'Rehacer', cut: 'Cortar', copy: 'Copiar', paste: 'Pegar', selectAll: 'Seleccionar todo',
    minimize: 'Minimizar', zoom: 'Zoom', togglefullscreen: 'Pantalla completa'
  },
  pt: {
    edit: 'Editar', window: 'Janela', about: 'Sobre o TokPure', hide: 'Ocultar TokPure',
    hideOthers: 'Ocultar outros', unhide: 'Mostrar tudo', quit: 'Sair do TokPure',
    undo: 'Desfazer', redo: 'Refazer', cut: 'Recortar', copy: 'Copiar', paste: 'Colar', selectAll: 'Selecionar tudo',
    minimize: 'Minimizar', zoom: 'Zoom', togglefullscreen: 'Tela cheia'
  },
  fr: {
    edit: 'Édition', window: 'Fenêtre', about: 'À propos de TokPure', hide: 'Masquer TokPure',
    hideOthers: 'Masquer les autres', unhide: 'Tout afficher', quit: 'Quitter TokPure',
    undo: 'Annuler', redo: 'Rétablir', cut: 'Couper', copy: 'Copier', paste: 'Coller', selectAll: 'Tout sélectionner',
    minimize: 'Réduire', zoom: 'Zoom', togglefullscreen: 'Plein écran'
  },
  de: {
    edit: 'Bearbeiten', window: 'Fenster', about: 'Über TokPure', hide: 'TokPure ausblenden',
    hideOthers: 'Andere ausblenden', unhide: 'Alle einblenden', quit: 'TokPure beenden',
    undo: 'Widerrufen', redo: 'Wiederholen', cut: 'Ausschneiden', copy: 'Kopieren', paste: 'Einfügen', selectAll: 'Alles auswählen',
    minimize: 'Minimieren', zoom: 'Zoomen', togglefullscreen: 'Vollbild'
  },
  ja: {
    edit: '編集', window: 'ウインドウ', about: 'TokPureについて', hide: 'TokPureを隠す',
    hideOthers: 'ほかを隠す', unhide: 'すべてを表示', quit: 'TokPureを終了',
    undo: '取り消す', redo: 'やり直す', cut: 'カット', copy: 'コピー', paste: 'ペースト', selectAll: 'すべて選択',
    minimize: 'しまう', zoom: 'ズーム', togglefullscreen: 'フルスクリーン'
  }
};
let menuLang = 'en';

function buildMenu() {
  // Windows/Linux use a frameless window with no native menu bar; installing the
  // macOS-style application menu there would only add leftover mac菜单 entries.
  if (!isMac) {
    Menu.setApplicationMenu(null);
    return;
  }
  const t = MENU_TEXT[menuLang] || MENU_TEXT.en;
  const template = [
    {
      label: 'TokPure',
      submenu: [
        { role: 'about', label: t.about },
        { type: 'separator' },
        { role: 'hide', label: t.hide },
        { role: 'hideOthers', label: t.hideOthers },
        { role: 'unhide', label: t.unhide },
        { type: 'separator' },
        { role: 'quit', label: t.quit }
      ]
    },
    {
      label: t.edit,
      submenu: [
        { role: 'undo', label: t.undo },
        { role: 'redo', label: t.redo },
        { type: 'separator' },
        { role: 'cut', label: t.cut },
        { role: 'copy', label: t.copy },
        { role: 'paste', label: t.paste },
        { role: 'selectAll', label: t.selectAll }
      ]
    },
    {
      label: t.window,
      submenu: [
        { role: 'minimize', label: t.minimize },
        { role: 'zoom', label: t.zoom },
        { role: 'togglefullscreen', label: t.togglefullscreen }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function wireDownloader() {
  ['update', 'add', 'remove', 'paused'].forEach((evt) => {
    downloader.on(evt, (payload) => sendToRenderer(`dl:${evt}`, payload));
  });
}

function registerIpc() {
  // ---- account / auth ----
  ipcMain.handle('auth:getSession', () => auth.getSession());
  ipcMain.handle('auth:login', () => auth.login());
  ipcMain.handle('auth:logout', () => auth.logout());
  ipcMain.handle('auth:openWeb', (_e, target) => auth.openWeb(target));

  // ---- 商业授权（Pro 功能解锁） ----
  ipcMain.handle('license:get', () => license.get());
  ipcMain.handle('license:refresh', () => license.refresh());
  ipcMain.handle('license:openUpgrade', (_e, plan) => license.openUpgrade(plan));

  // ---- settings ----
  ipcMain.handle('settings:get', () => store.get());
  ipcMain.handle('settings:save', async (_e, patch) => {
    const saved = store.save(patch);
    if (proxyMode(saved) === 'system') await refreshSystemProxy(true);
    return saved;
  });
  ipcMain.handle('settings:reset', async () => {
    const saved = store.reset();
    await refreshSystemProxy(true);
    return saved;
  });
  ipcMain.handle('settings:chooseDir', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择下载目录',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: store.get().downloadDir
    });
    if (res.canceled || !res.filePaths.length) return null;
    return store.save({ downloadDir: res.filePaths[0] }).downloadDir;
  });

  // ---- parse ----
  ipcMain.handle('tik:parse', async (_e, url) => {
    await refreshSystemProxy(true);
    return tiktok.parse(url, networkSettings());
  });

  // ---- download queue ----
  ipcMain.handle('dl:add', (_e, url, opts) => downloader.add(url, opts || {}));
  ipcMain.handle('dl:list', () => downloader.list());
  ipcMain.handle('dl:stats', () => downloader.stats());
  ipcMain.handle('dl:pause', () => downloader.pauseAll());
  ipcMain.handle('dl:resume', () => downloader.resumeAll());
  ipcMain.handle('dl:cancel', (_e, id) => downloader.cancel(id));
  ipcMain.handle('dl:retry', (_e, id) => downloader.retry(id));
  ipcMain.handle('dl:remove', (_e, id) => downloader.remove(id));
  ipcMain.handle('dl:clearCompleted', () => downloader.clearCompleted());
  ipcMain.handle('dl:setConcurrency', (_e, n) => {
    store.save({ concurrency: n });
    downloader.setConcurrency(n);
    return downloader.maxConcurrent;
  });

  // ---- filesystem / library ----
  ipcMain.handle('fs:reveal', (_e, filePath) => {
    if (filePath && fs.existsSync(filePath)) shell.showItemInFolder(filePath);
    return true;
  });
  ipcMain.handle('fs:openPath', (_e, p) => shell.openPath(p));
  ipcMain.handle('fs:openFolder', () => {
    const dir = store.get().downloadDir;
    fs.mkdirSync(dir, { recursive: true });
    return shell.openPath(dir);
  });
  ipcMain.handle('fs:library', () => {
    const dir = store.get().downloadDir;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const files = entries
        .filter((e) => e.isFile() && !e.name.startsWith('.'))
        .map((e) => {
          const full = path.join(dir, e.name);
          const st = fs.statSync(full);
          return {
            name: e.name,
            path: full,
            size: st.size,
            mtime: st.mtimeMs,
            kind: /\.(mp4|mov|webm)$/i.test(e.name)
              ? 'video'
              : /\.(mp3|m4a|aac|wav)$/i.test(e.name)
              ? 'audio'
              : /\.(jpg|jpeg|png|webp)$/i.test(e.name)
              ? 'image'
              : 'other'
          };
        })
        .sort((a, b) => b.mtime - a.mtime);
      return { dir, files };
    } catch (e) {
      return { dir, files: [], error: e.message };
    }
  });
  ipcMain.handle('fs:delete', async (_e, filePath) => {
    try {
      await shell.trashItem(filePath);
      return true;
    } catch (e) {
      return false;
    }
  });

  // ---- clipboard ----
  ipcMain.handle('clip:read', () => clipboard.readText());

  // ---- window controls ----
  ipcMain.handle('win:minimize', () => mainWindow && mainWindow.minimize());
  ipcMain.handle('win:maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('win:close', () => mainWindow && mainWindow.close());

  // ---- ffmpeg / diagnostics ----
  ipcMain.handle('ffmpeg:status', () => ffmpeg.verifyFfmpeg());
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
    node: process.versions.node,
    proxy: store.get().proxy
  }));
  // 渲染层切换语言时同步重建原生菜单，避免界面英文、菜单栏中文
  ipcMain.handle('app:setLang', (_e, code) => {
    if (MENU_TEXT[code] && code !== menuLang) {
      menuLang = code;
      buildMenu();
    }
    return true;
  });

  ipcMain.handle('net:test', async () => {
    await refreshSystemProxy(true);
    const settings = networkSettings();
    const results = {
      tiktok: null,
      cdn: null,
      proxy: !!(settings.proxy && settings.proxy.enabled),
      mode: settings.proxyMode,
      detected: systemProxy
        ? { protocol: systemProxy.protocol, host: systemProxy.host, port: systemProxy.port }
        : null,
      effective:
        settings.proxy && settings.proxy.enabled
          ? `${settings.proxy.protocol.toUpperCase()} · ${settings.proxy.host}:${settings.proxy.port}`
          : '直接连接 · 无代理'
    };
    const targets = [
      { key: 'tiktok', url: 'https://www.tiktok.com/favicon.ico' },
      { key: 'cdn', url: 'https://www.tiktok.com/' }
    ];
    for (const t of targets) {
      // retry once: a single transient failure should not report the whole link as down
      let last = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        const start = Date.now();
        try {
          const res = await net.requestStream(t.url, {
            proxy: settings.proxy,
            headers: { 'User-Agent': net.resolveUA(settings) },
            timeout: 12000
          });
          res.stream.resume();
          last = { ok: res.statusCode > 0 && res.statusCode < 500, status: res.statusCode, ms: Date.now() - start };
          if (last.ok) break;
        } catch (e) {
          last = { ok: false, error: e.message, ms: Date.now() - start };
        }
      }
      results[t.key] = last;
    }
    return results;
  });

  ipcMain.handle('net:detect', async () => {
    await refreshSystemProxy(true);
    const settings = networkSettings();
    return {
      mode: settings.proxyMode,
      enabled: !!(settings.proxy && settings.proxy.enabled),
      detected: systemProxy
        ? { protocol: systemProxy.protocol, host: systemProxy.host, port: systemProxy.port, source: systemProxy.source }
        : null,
      effective:
        settings.proxy && settings.proxy.enabled
          ? { protocol: settings.proxy.protocol, host: settings.proxy.host, port: settings.proxy.port }
          : null
    };
  });

  // ---- local AI lab: pick a file and run cleanup ----
  ipcMain.handle('lab:pickFile', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择本地视频',
      properties: ['openFile'],
      filters: [{ name: '视频', extensions: ['mp4', 'mov', 'webm', 'mkv'] }]
    });
    if (res.canceled || !res.filePaths.length) return null;
    const p = res.filePaths[0];
    const st = fs.statSync(p);
    return { path: p, name: path.basename(p), size: st.size };
  });

  // 拖拽上传：渲染层拿到的只是 File 对象，路径由 preload 的 webUtils 还原后传入
  ipcMain.handle('lab:openPath', async (_e, input) => {
    if (!input || !fs.existsSync(input)) throw new Error('文件不存在或已被移动');
    const st = fs.statSync(input);
    if (!st.isFile()) throw new Error('不是有效的文件');
    const ext = path.extname(input).toLowerCase();
    if (!['.mp4', '.mov', '.webm', '.mkv'].includes(ext)) {
      throw new Error('仅支持 MP4 / MOV / WEBM / MKV 格式');
    }
    return { path: input, name: path.basename(input), size: st.size };
  });

  ipcMain.handle('lab:process', async (event, payload) => {
    const { input, mode, cropPercent, box } = payload || {};
    if (!input || !fs.existsSync(input)) throw new Error('文件不存在');
    if (!ffmpeg.hasFfmpeg()) throw new Error('未检测到 FFmpeg，无法进行本地处理');
    const dir = store.get().downloadDir;
    fs.mkdirSync(dir, { recursive: true });
    const base = path.basename(input).replace(/\.[^.]+$/, '');
    const out = path.join(dir, `${base} - clean.mp4`);
    await ffmpeg.cleanupWatermark(input, out, { mode: mode || 'crop', cropPercent: cropPercent || 6, box });
    return { output };
  });

  // ---- 智能去水印：自动识别 / 预览 / 修复 / 批量 ----
  ipcMain.handle('lab:pickFiles', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '批量选择本地视频',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '视频', extensions: ['mp4', 'mov', 'webm', 'mkv'] }]
    });
    if (res.canceled || !res.filePaths.length) return [];
    return res.filePaths.map((p) => {
      const st = fs.statSync(p);
      return { path: p, name: path.basename(p), size: st.size };
    });
  });

  ipcMain.handle('wm:detect', (_e, payload) => watermark.detect(payload));

  ipcMain.handle('wm:preview', (_e, payload) => watermark.preview(payload));

  ipcMain.handle('wm:process', (_e, payload) =>
    watermark.process({ ...payload, onProgress: (p) => sendToRenderer('wm:progress', p) }));

  ipcMain.handle('wm:processBatch', (_e, payload) =>
    watermark.processBatch(payload, (p) => sendToRenderer('wm:progress', p)));

  // ---- 视频转音频 ----
  ipcMain.handle('audio:pickFile', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择视频',
      properties: ['openFile'],
      filters: [{ name: '视频', extensions: audioconv.pickFilters }]
    });
    if (res.canceled || !res.filePaths.length) return null;
    const p = res.filePaths[0];
    const st = fs.statSync(p);
    return { path: p, name: path.basename(p), size: st.size };
  });

  ipcMain.handle('audio:probe', (_e, p) => audioconv.probe(p));

  ipcMain.handle('audio:convert', (_e, payload) =>
    audioconv.convert({ ...payload, onProgress: (p) => sendToRenderer('audio:progress', p) }));

  ipcMain.handle('audio:saveAs', (_e, payload) => audioconv.saveAs(payload));

  ipcMain.handle('audio:reveal', (_e, p) => audioconv.reveal(p));

  // ===================== 本地 AI：引擎底座（R1） =====================
  ipcMain.handle('hub:status', () => ({ hw: hardware.detect(), ...enginehub.status() }));
  ipcMain.handle('hub:install', (_e, kind, id) => {
    const emit = (p) => sendToRenderer('hub:progress', p);
    const proxy = networkSettings().proxy;
    if (kind === 'engine') return enginehub.installEngine(id, proxy, emit);
    return enginehub.installModel(id, proxy, emit);
  });
  ipcMain.handle('hub:uninstall', (_e, kind, id) => enginehub.uninstall(kind, id));
  ipcMain.handle('hub:cancel', (_e, id) => enginehub.cancelInstall(id));
  ipcMain.handle('hub:openDir', () => shell.openPath(enginehub.status().root));

  // AI 页面通用的文件选择（字幕/增强复用）
  ipcMain.handle('ai:pickFile', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择本地视频',
      properties: ['openFile'],
      filters: [{ name: '视频', extensions: ['mp4', 'mov', 'webm', 'mkv'] }]
    });
    if (res.canceled || !res.filePaths.length) return null;
    const p = res.filePaths[0];
    const st = fs.statSync(p);
    return { path: p, name: path.basename(p), size: st.size };
  });
  ipcMain.handle('ai:saveSrt', async (_e, payload) => {
    const { input, srt } = payload || {};
    const base = input ? path.basename(input).replace(/\.[^.]+$/, '') : 'subtitles';
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '导出 SRT 字幕',
      defaultPath: path.join(store.get().downloadDir || app.getPath('downloads'), `${base}.srt`),
      filters: [{ name: 'SRT 字幕', extensions: ['srt'] }]
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, srt, 'utf8');
    return res.filePath;
  });

  const aiEmit = (p) => sendToRenderer('ai:progress', p);
  ipcMain.handle('ai:transcribe', (_e, payload) => aijobs.transcribe(payload, aiEmit));
  ipcMain.handle('ai:burn', (_e, payload) => aijobs.burnSubtitles(payload, aiEmit));
  ipcMain.handle('ai:clean2', (_e, payload) => aijobs.cleanRegions(payload, aiEmit));
  ipcMain.handle('ai:enhance', (_e, payload) => aijobs.enhance(payload, aiEmit));
  ipcMain.handle('ai:cancel', () => aijobs.cancel());

  // ===================== AI 批量切片（v2.6） =====================
  ipcMain.handle('clip:pickFiles', () => clipai.pickFiles());
  ipcMain.handle('clip:scanDir', () => clipai.scanDir());
  ipcMain.handle('clip:pickStructureFolder', (_e, role) => clipai.pickStructureFolder(role));
  ipcMain.handle('clip:setSourceRole', (_e, id, role) => clipai.setSourceRole(id, role));
  ipcMain.handle('clip:pickShotsDir', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择「镜头」素材文件夹（商品展示镜头，随机画中画插入）',
      properties: ['openDirectory']
    });
    return res.canceled || !res.filePaths.length ? null : res.filePaths[0];
  });
  ipcMain.handle('clip:getStyleTemplates', () => clipai.getStyleTemplates());
  ipcMain.handle('clip:getConfig', () => clipai.getConfig());
  ipcMain.handle('clip:saveConfig', (_e, patch) => clipai.saveConfig(patch));
  ipcMain.handle('clip:getSkus', () => clipai.getSkus());
  ipcMain.handle('clip:saveSkus', (_e, list) => clipai.saveSkus(list));
  ipcMain.handle('clip:importCsv', () => clipai.importSkusCsv());
  ipcMain.handle('clip:exportCsv', () => clipai.exportSkusCsv());
  ipcMain.handle('clip:analyze', (_e, payload) =>
    clipai.analyze(payload.files, payload.opts || {}, (p) => sendToRenderer('clip:progress', p)));
  ipcMain.handle('clip:list', () => clipai.listSources());
  ipcMain.handle('clip:get', (_e, id) => clipai.getSource(id));
  ipcMain.handle('clip:candidate', (_e, id, cid, patch) => clipai.updateCandidate(id, cid, patch));
  ipcMain.handle('clip:remove', (_e, id) => clipai.removeSource(id));
  ipcMain.handle('clip:render', (_e, opts) => clipai.render(opts || {}, (p) => sendToRenderer('clip:progress', p)));
  ipcMain.handle('clip:cancel', () => clipai.cancel());

  // ===================== TikTok 梗图贴纸 =====================
  ipcMain.handle('stk:templates', () => stickers.listTemplates());
  ipcMain.handle('stk:pick', () => stickers.pick(mainWindow));
  ipcMain.handle('stk:openPath', (_e, p) => stickers.describe(p));
  ipcMain.handle('stk:generate', (_e, payload) =>
    stickers.generate(payload || {}, (p) => sendToRenderer('stk:progress', p)));
  ipcMain.handle('stk:save', (_e, payload) => stickers.save(mainWindow, payload || {}));
  ipcMain.handle('stk:share', (_e, payload) => stickers.share(payload || {}));
  ipcMain.handle('stk:cancel', () => stickers.cancel());

  // ===================== AI多语切片（长片多语译制） =====================
  ipcMain.handle('loc:status', () => localize.status());
  ipcMain.handle('loc:voices', () => localize.voices());
  ipcMain.handle('loc:cloneTest', (_e, payload) => localize.testClone(payload || {}, networkSettings().proxy));
  ipcMain.handle('loc:preview', (_e, payload) => localize.preview(payload || {}));
  ipcMain.handle('loc:pickFile', () => localize.pickFile(mainWindow));
  ipcMain.handle('loc:openPath', (_e, p) => localize.describe(p));
  ipcMain.handle('loc:reveal', (_e, p) => localize.reveal(p));
  ipcMain.handle('loc:open', (_e, p) => localize.openFile(p));
  ipcMain.handle('loc:cancel', () => localize.cancel());
  ipcMain.handle('loc:start', (_e, payload) => {
    const proxy = networkSettings().proxy;
    return localize.start(payload || {}, proxy, (p) => sendToRenderer('loc:progress', p));
  });

  // ===================== AI多语口播（原声克隆 + 口型同步） =====================
  ipcMain.handle('oral:status', () => localize.oralStatus());
  // 依赖探测要起 python，单独走一次「深度」查询，避免首屏等待
  ipcMain.handle('oral:statusDeep', () => localize.oralStatus({ deep: true }));
  ipcMain.handle('oral:install', async () => {
    await localize.ensureOralReady(networkSettings().proxy, (p) => sendToRenderer('oral:progress', p), 0, 100);
    return localize.oralStatus();
  });
  ipcMain.handle('oral:pickFile', () => localize.pickFile(mainWindow, { title: '选择口播短视频' }));
  ipcMain.handle('oral:openPath', (_e, p) => localize.describe(p));
  ipcMain.handle('oral:reveal', (_e, p) => localize.reveal(p));
  ipcMain.handle('oral:open', (_e, p) => localize.openFile(p));
  ipcMain.handle('oral:cancel', () => localize.cancel());
  ipcMain.handle('oral:start', (_e, payload) => {
    const proxy = networkSettings().proxy;
    return localize.startOral(payload || {}, proxy, (p) => sendToRenderer('oral:progress', p));
  });

  // ===================== AI 视频翻译（用我上传的声音换掉原片人声） =====================
  ipcMain.handle('vt:status', () => localize.translateStatus());
  ipcMain.handle('vt:library', () => localize.voiceLibrary());
  ipcMain.handle('vt:pickVideo', async () => {
    const f = await localize.pickFile(mainWindow, { title: '选择原片视频' });
    if (!f) return null;
    const info = await localize.probeVideo(f.path);
    return { ...f, ...info };
  });
  ipcMain.handle('vt:openPath', async (_e, p) => {
    const f = localize.describe(p);
    const info = await localize.probeVideo(p);
    return { ...f, ...info };
  });
  ipcMain.handle('vt:pickSample', () => localize.pickVoiceSample(mainWindow));
  ipcMain.handle('vt:importVoice', (_e, payload) => localize.importVoice(payload || {}));
  ipcMain.handle('vt:renameVoice', (_e, id, name) => localize.renameVoice(id, name));
  ipcMain.handle('vt:removeVoice', (_e, id) => localize.removeVoice(id));
  ipcMain.handle('vt:previewVoice', (_e, payload) => localize.previewProfile(payload || {}));
  ipcMain.handle('vt:open', (_e, p) => localize.openFile(p));
  ipcMain.handle('vt:reveal', (_e, p) => localize.reveal(p));
  ipcMain.handle('vt:cancel', () => localize.cancel());
  ipcMain.handle('vt:start', (_e, payload) => {
    const proxy = networkSettings().proxy;
    return localize.startTranslate(payload || {}, proxy, (p) => sendToRenderer('vt:progress', p));
  });
}

app.whenReady().then(async () => {
  buildMenu();
  registerIpc();
  wireDownloader();
  // 3.9.26：启动时把安装包内的 FFmpeg 复制到 userData 并验证可执行。
  // 这样应用以后被新版本覆盖/移动，正在跑的任务也不会再 spawn ENOENT。
  try {
    const ff = await ffmpeg.ensure();
    if (!ff.ok) console.error('[ffmpeg] 自检失败：本地处理将不可用', ff);
  } catch (_) {}
  // 登录态变化（浏览器回跳 / 退出登录）实时推给渲染层刷新账号 UI
  auth.onSessionChange((session) => sendToRenderer('auth:changed', session));
  // 授权状态：登录后自动联网校验一次，之后每 6 小时刷新；变化实时推给渲染层
  license.onChange((state) => sendToRenderer('license:changed', state));
  license.start();
  await refreshSystemProxy(true);
  // keep the auto-detected system proxy fresh (e.g. the user toggles their VPN client)
  setInterval(() => refreshSystemProxy(true), 60000);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// 退出前把常驻的本地克隆 worker 全部回收：它们是独立的 Python 进程，
// 不主动掐掉会留在后台继续占 2GB 以上内存（重开应用后就是「内存越用越多」）。
app.on('will-quit', () => {
  try { require('./voicelocal').closeAll(); } catch (_) {}
});

module.exports = { downloader };