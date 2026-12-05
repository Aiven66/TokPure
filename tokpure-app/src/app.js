/* ============================================================
   TokPure — renderer logic
   ============================================================ */
'use strict';

const api = window.tokpure;
const ic = (name, size) => window.TPI(name, size);

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const state = {
  settings: null,
  session: null,
  current: null,
  parsed: null,
  batchMode: false,
  clipSniff: true,
  lastClipUrl: '',
  currentView: 'download',
  libraryFilter: 'all',
  labFile: null,
  labOutput: null,
  labMode: 'auto2',
  labQuality: 'standard',
  labDetected: null,
  labRegions: [],
  audioFile: null,
  audioOutput: null,
  hub: null,
  aiTask: null,
  subFile: null,
  subSegments: [],
  subOutput: null,
  enhFile: null,
  enhEngine: 'realsr',
  enhOutput: null,
  stkFile: null,
  stkResults: [],
  stkTemplates: null,
  stkPicked: null,
  stkInited: false,
  stkBusy: false,
  stkProgress: null,
  stkTick: null,
  tasks: [],
  paused: false,
  platform: '',
  revealLabel: '在访达中显示',
  trashLabel: '已移到废纸篓',
  license: { paid: false, plan: 'free', status: 'none' },
  pendingView: null
};

/* ---------------- helpers ---------------- */
function fmtBytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i += 1; }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${u[i]}`;
}
function fmtDur(sec) {
  if (!sec) return '00:00';
  const s = Math.round(sec);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
function fmtSpeed(bps) {
  if (!bps) return '0 MB/s';
  return `${(bps / 1024 / 1024).toFixed(1)} MB/s`;
}
function fmtNum(n) {
  if (!n) return '0';
  if (n >= 1e8) return (n / 1e8).toFixed(1) + '亿';
  if (n >= 1e4) return (n / 1e4).toFixed(1) + '万';
  return String(n);
}
function fmtDate(ms) {
  const d = new Date(ms);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function toast(msg, kind = 'ok') {
  const wrap = $('#toast-wrap');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  const iconName = kind === 'err' ? 'alert' : kind === 'info' ? 'info' : 'checkCircle';
  el.innerHTML = `${ic(iconName, 17)}<span>${esc(msg)}</span>`;
  wrap.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .3s, transform .3s';
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(() => el.remove(), 320);
  }, kind === 'err' ? 5200 : 3200);
}

/* ---------------- icon hydration ---------------- */
function hydrateIcons(root = document) {
  $$('[data-ic]', root).forEach((el) => {
    const size = Number(el.getAttribute('data-size')) || 18;
    el.innerHTML = ic(el.getAttribute('data-ic'), size);
  });
}

/* ---------------- Pro 门禁 ----------------
   付费专属：视频翻译 / 多语切片 / 多语口播 / 批量切片 / 画质增强。
   免费：下载、去水印、AI 字幕、梗图贴纸、队列、媒体库。
   判定来自主进程 license（服务端 /api/entitlement），渲染层不自行判断账号字段。 */
const PRO_VIEWS = ['translate', 'localize', 'oralcast', 'clips', 'enhance'];
// 必须与侧边栏 nav 文案逐字一致，T() 才能命中词表
const PRO_LABEL = {
  translate: 'AI 视频翻译',
  localize: 'AI多语切片',
  oralcast: 'AI多语口播',
  clips: 'AI 批量切片',
  enhance: '画质增强'
};
const isPro = () => Boolean(state.license && state.license.paid);

function applyLicense(lic) {
  if (!lic) return;
  const wasPaid = isPro();
  state.license = lic;
  const paid = isPro();
  const chip = $('#plan-chip');
  if (chip) {
    chip.hidden = !paid;
    chip.textContent = lic.plan === 'studio' ? 'STUDIO' : 'PRO';
  }
  const up = $('#account-menu-upgrade');
  if (up) up.hidden = paid;
  const planText = $('#account-menu-plan');
  if (planText) {
    planText.textContent = paid
      ? T('已解锁 {0} · 全部 AI 功能', lic.plan === 'studio' ? 'Studio' : 'Pro')
      : '免费版 · 未解锁 Pro 功能';
  }
  $$('#nav .nav-item').forEach((el) => {
    const gated = PRO_VIEWS.includes(el.dataset.view);
    el.classList.toggle('is-pro', gated && !paid);
    // 免费用户点 Pro 功能前就能看到「PRO」，避免点进去才发现要付费
    el.setAttribute('title', gated && !paid
      ? (typeof window.T === 'function' ? window.T('{0}（Pro 专属）', window.T(PRO_LABEL[el.dataset.view] || '')) : `${PRO_LABEL[el.dataset.view] || ''}（Pro 专属）`)
      : '');
  });
  if (paid && wasPaid !== paid) hidePaywall();
}

function showPaywall(view) {
  const box = $('#paywall');
  if (!box) return;
  state.pendingView = view || null;
  const name = PRO_LABEL[view];
  const title = $('#paywall-title');
  if (title) title.textContent = T('「{0}」是 Pro 专属功能', T(name || '该功能'));
  box.hidden = false;
  // 让键盘用户与读屏都能立刻定位到升级按钮
  setTimeout(() => {
    const btn = $('#paywall-upgrade');
    if (btn) btn.focus();
  }, 30);
}

function hidePaywall() {
  const box = $('#paywall');
  if (box) box.hidden = true;
}

function initLicense() {
  const refresh = async (silent) => {
    try {
      const lic = await api.license.refresh();
      applyLicense(lic);
      if (!silent) {
        if (isPro()) toast('授权已更新，Pro 功能已解锁');
        else toast('尚未检测到有效订阅，请完成支付后再刷新', 'info');
      }
      if (isPro() && state.pendingView) {
        const v = state.pendingView;
        state.pendingView = null;
        hidePaywall();
        switchView(v);
      }
    } catch (e) {
      if (!silent) toast(cleanIpcError(e), 'err');
    }
  };
  api.license.get().then(applyLicense).catch(() => {});
  api.license.onChanged(applyLicense);
  $('#paywall-close').onclick = hidePaywall;
  $('#paywall-later').onclick = hidePaywall;
  $('#paywall').onclick = (e) => { if (e.target === $('#paywall')) hidePaywall(); };
  $('#paywall-upgrade').onclick = () => api.license.openUpgrade('pro');
  $('#paywall-refresh').onclick = () => refresh(false);
  $('#account-menu-upgrade').onclick = () => api.license.openUpgrade('pro');
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#paywall').hidden) hidePaywall();
  });
}

/* ---------------- view switching ---------------- */
function switchView(name) {
  if (PRO_VIEWS.includes(name) && !isPro()) {
    showPaywall(name);
    return;
  }
  state.currentView = name;
  $$('#nav .nav-item').forEach((el) => el.classList.toggle('active', el.dataset.view === name));
  $$('.view').forEach((el) => el.classList.toggle('active', el.id === `view-${name}`));
  if (name === 'library') loadLibrary();
  if (name === 'queue') refreshQueueUI();
  if (name === 'engine' || name === 'subtitle' || name === 'enhance') {
    if (!state.hub) loadHub();
    else { renderHub(); updateSubModelSelect(); updateEnhNote(); }
  }
  if (name === 'clips') {
    initClips();
    if (!state.hub) loadHub().then(updateClipModelSelect);
    else updateClipModelSelect();
  }
  if (name === 'stickers') initStickers();
  if (name === 'localize' && window.LingoCast) window.LingoCast.init();
  if (name === 'oralcast' && window.OralCast) window.OralCast.init();
  if (name === 'translate' && window.VideoTranslate) window.VideoTranslate.init();
}

/* ---------------- sidebar collapse / expand ----------------
   纯渲染器偏好：localStorage 持久化，不经过主进程设置。 */
const SIDEBAR_KEY = 'tokpure.sidebar';
function setSidebarCollapsed(collapsed) {
  const sb = $('#sidebar');
  const btn = $('#sidebar-toggle');
  if (!sb || !btn) return;
  sb.classList.toggle('collapsed', collapsed);
  btn.innerHTML = ic(collapsed ? 'chevronsRight' : 'chevronsLeft', 15);
  // 用 setAttribute 而非 .title：i18n 运行时监听 title/aria-label 属性变更并自动翻译
  const tip = collapsed ? '展开侧边栏' : '收起侧边栏';
  btn.setAttribute('aria-label', tip);
  btn.setAttribute('title', tip);
  try { localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0'); } catch (_) { /* ignore */ }
}
function initSidebar() {
  $('#sidebar-toggle').addEventListener('click', () => {
    setSidebarCollapsed(!$('#sidebar').classList.contains('collapsed'));
  });
  let saved = '0';
  try { saved = localStorage.getItem(SIDEBAR_KEY) || '0'; } catch (_) { /* ignore */ }
  setSidebarCollapsed(saved === '1');
}

/* ---------------- settings ---------------- */
async function loadSettings() {
  state.settings = await api.settings.get();
  const s = state.settings;
  state.clipSniff = !!s.clipboardSniff;
  $('#clip-sniff-toggle').classList.toggle('on', state.clipSniff);
  $('#dl-dir-label').textContent = s.downloadDir;
  $('#net-dir').textContent = s.downloadDir;

  // network view
  const mode = s.proxy.mode || (s.proxy.enabled ? 'custom' : 'direct');
  state.proxyMode = mode;
  $$('#net-mode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  $('#net-enabled').classList.toggle('on', mode !== 'direct');
  $('#net-protocol').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.proto === s.proxy.protocol));
  $('#net-host').value = s.proxy.host;
  $('#net-port').value = s.proxy.port;
  $('#net-auth').classList.toggle('on', !!s.proxy.authEnabled);
  $('#net-auth-fields').classList.toggle('hidden', !s.proxy.authEnabled);
  $('#net-user').value = s.proxy.username || '';
  $('#net-pass').value = s.proxy.password || '';
  $('#net-ua-custom').value = s.customUA || '';
  $('#net-parse-api').value = s.parseApi || '';
  $$('#net-ua-list .ua-option').forEach((el) => el.classList.toggle('on', el.dataset.ua === s.uaPreset));
  syncManualCardLock();
  updateProxySummary();

  $('#q-concurrency').value = String(s.concurrency || 3);
  $('#opt-poster').checked = !!s.savePoster;
  $('#opt-mp3').checked = !!s.extractMp3;
}

function syncManualCardLock() {
  const manual = (state.proxyMode || 'system') === 'custom';
  const card = $('#net-manual-card');
  if (!card) return;
  card.style.opacity = manual ? '1' : '.45';
  card.style.pointerEvents = manual ? '' : 'none';
  const note = $('#net-mode-note');
  if (note) {
    note.classList.toggle('hidden', manual || state.proxyMode === 'direct');
  }
}

function updateProxySummary() {
  const s = state.settings || { proxy: {} };
  const mode = state.proxyMode || s.proxy.mode || 'system';
  const det = state.detectedProxy;
  let on = false;
  let endpoint = '直接连接 · 无代理';
  if (mode === 'custom') {
    on = true;
    endpoint = `${(s.proxy.protocol || 'http').toUpperCase()} · ${s.proxy.host}:${s.proxy.port}`;
  } else if (mode === 'system') {
    if (det) {
      on = true;
      endpoint = T('系统代理联动 · {0} {1}:{2}', det.protocol.toUpperCase(), det.host, det.port);
    } else {
      on = false;
      endpoint = '系统代理联动 · 未检测到系统代理';
    }
  }
  $('#net-led').style.opacity = on ? '1' : '.35';
  $('#net-status-title').textContent =
    mode === 'system'
      ? on
        ? '系统代理联动已生效'
        : '系统代理联动 · 未检测到'
      : on
      ? '本地代理引擎已启用'
      : '本地代理引擎未启用';
  $('#net-endpoint').textContent = endpoint;
  $('#lan-text').textContent = on
    ? `Proxy Mode — ${endpoint.split('· ').pop()}`
    : 'Local LAN Mode — 127.0.0.1';
}

async function refreshProxyInfo() {
  try {
    const r = await api.system.netDetect();
    state.detectedProxy = r.detected ? { protocol: r.detected.protocol, host: r.detected.host, port: r.detected.port } : null;
    state.effectiveProxy = r.effective;
    updateProxySummary();
    const kv = $('#net-proxy-kv');
    if (kv) {
      const label = r.detected
        ? `${r.detected.protocol.toUpperCase()} ${r.detected.host}:${r.detected.port}`
        : '未检测到';
      kv.textContent = r.mode === 'custom' ? '手动配置' : r.mode === 'direct' ? '已关闭（直连）' : label;
      kv.style.color = r.enabled ? 'var(--secondary)' : 'var(--text-muted)';
    }
  } catch (_) {
    /* ignore */
  }
}

/* ---------------- clipboard sniff ---------------- */
async function pollClipboard() {
  if (!state.clipSniff) return;
  try {
    const text = await api.clipboard.read();
    if (!text) return;
    const m = String(text).match(/https?:\/\/(?:www\.|m\.|vm\.|vt\.)?tiktok\.com\/[^\s"'<>]+/i);
    if (m && m[0] !== state.lastClipUrl) {
      state.lastClipUrl = m[0];
      $('#clip-url').textContent = m[0];
      $('#clip-banner').classList.remove('hidden');
    }
  } catch (_) { /* ignore */ }
}

/* ---------------- download view ---------------- */
function setParseStatus(msg, kind) {
  const box = $('#parse-status');
  if (!msg) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  $('#parse-status-text').textContent = msg;
  box.style.color = kind === 'err' ? 'var(--error)' : 'var(--text-muted)';
}

async function doParse(url) {
  const raw = (url || $('#url-input').value || '').trim();
  if (!raw) { toast('请先粘贴 TikTok 链接', 'err'); return; }
  if (state.batchMode) {
    await api.downloads.add(raw, {});
    switchView('queue');
    toast('已加入批量队列', 'ok');
    return;
  }
  $('#btn-parse').disabled = true;
  $('#btn-parse').innerHTML = `<span class="spin">${ic('refresh', 16)}</span><span>解析中…</span>`;
  setParseStatus('正在解析 TikTok 元数据…', 'info');
  try {
    const meta = await api.tiktok.parse(raw);
    state.parsed = meta;
    renderResult(meta);
    setParseStatus(
      T(
        '解析成功 · 来源 {0} · {1}',
        meta.source,
        meta.video.noWatermark.length ? T('已命中无水印源') : T('未命中无水印源（将使用兜底）')
      ),
      'info'
    );
  } catch (e) {
    setParseStatus(e.message || String(e), 'err');
    toast('解析失败，请检查链接或代理设置', 'err');
  } finally {
    $('#btn-parse').disabled = false;
    $('#btn-parse').innerHTML = `${ic('bolt', 16)}<span>立即解析 (Extract Now)</span>`;
  }
}

function renderResult(meta) {
  const card = $('#result-card');
  card.classList.remove('hidden');
  const v = meta.video || {};
  const hasNW = v.noWatermark && v.noWatermark.length;
  $('#result-cover').src = v.cover || '';
  $('#result-cover').style.display = v.cover ? 'block' : 'none';
  $('#result-res').textContent = v.width && v.height ? `${v.width} × ${v.height}` : (v.gear || '—');
  $('#result-dur').textContent = fmtDur(v.duration);
  $('#result-nw-badge').textContent = hasNW ? '原生无水印已命中' : '未命中无水印源（兜底清理）';
  $('#result-watermark-note').textContent = hasNW
    ? 'TikTok 直链抽取纯净母带，无瀑布二次压缩，本地保存。'
    : '当前仅获取到带水印源，已自动启用 FFmpeg 本地裁剪兜底。';
  $('#result-author').textContent = (meta.author.nickname || meta.author.uniqueId || '—') + (meta.author.uniqueId ? ` (@${meta.author.uniqueId})` : '');
  $('#result-desc').textContent = meta.desc || '（无描述）';
  $('#result-bitrate').textContent = v.bitrate ? `${(v.bitrate / 1000).toFixed(0)} kbps` : '—';
  $('#result-res2').textContent = v.width && v.height ? `${v.width}×${v.height}${v.ratio ? ` · ${v.ratio}` : ''}` : '—';
  $('#result-dur2').textContent = fmtDur(v.duration);
  $('#result-music').textContent = meta.music && meta.music.title ? `${meta.music.title}` : '—';
  $('#result-stats').textContent = `${fmtNum(meta.stats.play)} / ${fmtNum(meta.stats.digg)}`;
  $('#result-source').textContent = meta.source || '—';
  $('#result-hash').textContent = `HASH: ${(meta.id || 'na').slice(0, 10)}`;
  $('#result-card').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function startDownload() {
  if (!state.parsed) { toast('请先解析链接', 'err'); return; }
  const opts = {
    poster: $('#opt-poster').checked,
    extraction: $('#opt-mp3').checked
  };
  await api.settings.save({ savePoster: opts.poster, extractMp3: opts.extraction, removeLogo: $('#opt-clean') && $('#opt-clean').checked });
  await api.downloads.add($('#url-input').value || state.parsed.canonicalUrl, opts);
  switchView('queue');
  toast('下载任务已启动', 'ok');
}

/* ---------------- queue ---------------- */
const STATUS_MAP = {
  queued: { label: '排队中', pill: 'square' },
  parsing: { label: '解析中', pill: 'cyan' },
  downloading: { label: '下载中', pill: 'cyan' },
  extracting: { label: '提取音频', pill: 'cyan' },
  cleaning: { label: '本地去水印', pill: 'coral' },
  done: { label: '已完成 · 无水印', pill: 'emerald' },
  error: { label: '失败', pill: 'coral' },
  canceled: { label: '已取消', pill: 'square' }
};

function taskRow(t) {
  const st = STATUS_MAP[t.status] || STATUS_MAP.queued;
  const isActive = ['parsing', 'downloading', 'extracting', 'cleaning'].includes(t.status);
  const thumb = t.cover
    ? `<img class="thumb" src="${esc(t.cover)}" />`
    : `<div class="thumb ph">${ic('film', 20)}</div>`;
  const trackCls = t.status === 'done' ? 'done' : t.status === 'error' ? 'err' : '';
  const pct = t.status === 'done' ? 100 : t.progress || 0;
  const actions = [];
  if (isActive) actions.push(`<button class="icon-btn" data-act="cancel" data-id="${t.id}" title="取消">${ic('x', 16)}</button>`);
  if (t.status === 'error' || t.status === 'canceled') actions.push(`<button class="icon-btn" data-act="retry" data-id="${t.id}" title="重试">${ic('refresh', 16)}</button>`);
  if (t.status === 'done') actions.push(`<button class="icon-btn" data-act="reveal" data-id="${t.id}" title="${state.revealLabel}">${ic('folderOpen', 16)}</button>`);
  if (['done', 'error', 'canceled'].includes(t.status)) actions.push(`<button class="icon-btn" data-act="remove" data-id="${t.id}" title="移除">${ic('trash', 16)}</button>`);
  if (t.status === 'queued') actions.push(`<button class="icon-btn" data-act="remove" data-id="${t.id}" title="移除">${ic('x', 16)}</button>`);

  const metaBits = [];
  if (t.resolution) metaBits.push(`<span>${esc(t.resolution)}</span>`);
  if (t.duration) metaBits.push(`<span>${fmtDur(t.duration)}</span>`);
  if (t.total) metaBits.push(`<span>${fmtBytes(t.total)}</span>`);
  if (t.speed) metaBits.push(`<span style="color:var(--secondary)">${fmtSpeed(t.speed)}</span>`);
  if (t.eta) metaBits.push(`<span>${esc(T('剩余 {0}s', t.eta))}</span>`);
  if (t.note) metaBits.push(`<span style="color:var(--tertiary-bright)">${esc(t.note)}</span>`);
  if (t.status === 'error') metaBits.push(`<span style="color:var(--error)">${esc(t.error || '')}</span>`);

  return `<div class="row-item" data-task="${t.id}">
    ${thumb}
    <div class="row-body">
      <div class="gap-row" style="justify-content:space-between">
        <span class="row-title">${esc(t.title || t.url || '未命名任务')}</span>
        <span class="pill ${st.pill}">${esc(t.stage || st.label)}</span>
      </div>
      <div class="row-meta">${metaBits.join('')}</div>
      <div class="track thin ${trackCls}" style="margin-top:8px"><i style="width:${pct}%"></i></div>
    </div>
    <div class="row-actions">${actions.join('')}</div>
  </div>`;
}

function renderQueue() {
  const list = $('#queue-list');
  if (!state.tasks.length) {
    list.innerHTML = `<div class="empty">${ic('queue', 30)}<p>队列为空，粘贴 TikTok 链接开始批量下载</p></div>`;
  } else {
    list.innerHTML = state.tasks.map(taskRow).join('');
  }
  const active = state.tasks.filter((t) => ['parsing', 'downloading', 'extracting', 'cleaning'].includes(t.status));
  const queued = state.tasks.filter((t) => t.status === 'queued').length;
  const done = state.tasks.filter((t) => t.status === 'done').length;
  const err = state.tasks.filter((t) => t.status === 'error').length;
  $('#tele-active').innerHTML = `${active.length}<small>个</small>`;
  const totalSpeed = active.reduce((a, t) => a + (t.speed || 0), 0);
  $('#tele-speed').innerHTML = `${(totalSpeed / 1024 / 1024).toFixed(1)}<small>MB/s</small>`;
  $('#sb-speed').textContent = fmtSpeed(totalSpeed);
  const qParts = [T('当前队列共 {0} 项', state.tasks.length)];
  if (queued) qParts.push(T('排队 {0}', queued));
  if (err) qParts.push(T('失败 {0}', err));
  $('#q-count').textContent = qParts.join(' · ');
  const navCount = active.length + queued;
  const navCountEl = $('#nav-queue-count');
  navCountEl.textContent = String(navCount);
  // 收起态下 0 不显示红色角标，避免噪音
  navCountEl.classList.toggle('is-zero', navCount === 0);
  pushWave(totalSpeed);

  const recent = state.tasks.filter((t) => t.status === 'done').slice(-3).reverse();
  const rl = $('#recent-list');
  if (!recent.length) {
    rl.innerHTML = `<div class="empty">${ic('checkCircle', 30)}<p>暂无已完成的下载任务</p></div>`;
  } else {
    rl.innerHTML = recent.map((t) => `<div class="row-item">
      ${t.cover ? `<img class="thumb" src="${esc(t.cover)}" />` : `<div class="thumb ph">${ic('film', 20)}</div>`}
      <div class="row-body"><div class="row-title">${esc(t.title || t.url)}</div>
      <div class="row-meta"><span>${fmtDur(t.duration)}</span><span>${fmtBytes(t.total)}</span><span class="pill emerald square">已去水印</span></div></div>
      <div class="row-actions"><button class="icon-btn" data-act="reveal" data-id="${t.id}">${ic('folderOpen', 16)}</button></div>
    </div>`).join('');
  }
}

const waveSamples = [];
function pushWave(speed) {
  waveSamples.push(speed / 1024 / 1024);
  if (waveSamples.length > 60) waveSamples.shift();
  const max = Math.max(1, ...waveSamples);
  const n = waveSamples.length;
  if (n < 2) return;
  let d = '';
  waveSamples.forEach((v, i) => {
    const x = (i / (n - 1)) * 240;
    const y = 60 - (v / max) * 52;
    d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)} `;
  });
  $('#tele-wave-path').setAttribute('d', d);
}

async function refreshQueueUI() {
  state.tasks = await api.downloads.list();
  renderQueue();
  await updateQueueStatusbar();
}

/* FFmpeg 状态文案由 T() 产出，切换语言时需要重绘 */
function renderFfmpegLabels() {
  if (state.ffVersion === undefined) return;
  const ok = !!state.ffmpegOk;
  const ver = 'v' + (String(state.ffVersion).replace('ffmpeg version ', '').split(' ')[0] || '—');
  $('#tele-ff').textContent = ok ? T('{0} · 已就绪', ver) : T('未检测到 FFmpeg');
  $('#tele-ff-bar').style.width = ok ? '100%' : '0%';
  $('#nav-ffmpeg-badge').textContent = ok ? 'FFmpeg' : T('未就绪');
  $('#lab-sub').textContent = ok
    ? T('100% 离线 · 本地运算 · {0}', String(state.ffVersion).split(' ').slice(0, 3).join(' '))
    : T('100% 离线 · 未检测到 FFmpeg（MP3/去水印功能不可用）');
}

async function updateQueueStatusbar() {
  const info = await api.system.appInfo();
  const archLabel = info.platform === 'darwin' ? 'Apple Silicon' : info.platform === 'win32' ? 'Windows x64' : info.platform;
  $('#sb-arch').textContent = `${archLabel} · Electron ${info.electron}`;
  $('#sb-dir').textContent = state.settings ? state.settings.downloadDir : '';
  const ff = await api.system.ffmpeg();
  state.ffmpegOk = ff.ok;
  state.ffVersion = ff.version;
  renderFfmpegLabels();
}

/* ---------------- library ---------------- */
async function loadLibrary() {
  const res = await api.fs.library();
  state.libraryFiles = res.files || [];
  $('#lib-dir').textContent = res.dir;
  const total = state.libraryFiles.reduce((a, f) => a + f.size, 0);
  $('#nav-lib-size').textContent = fmtBytes(total);
  renderLibrary();
}

function renderLibrary() {
  const files = (state.libraryFiles || []).filter((f) => state.libraryFilter === 'all' || f.kind === state.libraryFilter);
  $('#lib-count').textContent = T('{0} 个文件', files.length);
  const list = $('#library-list');
  if (!files.length) {
    list.innerHTML = `<div class="empty">${ic('library', 30)}<p>媒体库为空，下载完成的文件会出现在这里</p></div>`;
    return;
  }
  list.innerHTML = files.map((f) => {
    const kindIc = f.kind === 'video' ? 'film' : f.kind === 'audio' ? 'music' : f.kind === 'image' ? 'image' : 'fileDownload';
    return `<div class="row-item">
      <div class="thumb ph">${ic(kindIc, 20)}</div>
      <div class="row-body"><div class="row-title">${esc(f.name)}</div>
      <div class="row-meta"><span>${fmtBytes(f.size)}</span><span>${fmtDate(f.mtime)}</span><span>${f.kind}</span></div></div>
      <div class="row-actions">
        <button class="icon-btn" data-lib="open" data-path="${esc(f.path)}" title="打开">${ic(f.kind === 'video' || f.kind === 'audio' ? 'playFill' : 'eye', 16)}</button>
        <button class="icon-btn" data-lib="reveal" data-path="${esc(f.path)}" title="${state.revealLabel}">${ic('folderOpen', 16)}</button>
        <button class="icon-btn" data-lib="delete" data-path="${esc(f.path)}" title="${esc(T('移到{0}', state.platform === 'win32' ? T('回收站') : T('废纸篓')))}">${ic('trash', 16)}</button>
      </div>
    </div>`;
  }).join('');
}

/* ---------------- network / settings save ---------------- */
function collectNetworkSettings() {
  return {
    proxy: {
      mode: state.proxyMode || 'system',
      enabled: (state.proxyMode || 'system') !== 'direct',
      protocol: $$('#net-protocol button').find((b) => b.classList.contains('on'))?.dataset.proto || 'socks5',
      host: $('#net-host').value.trim() || '127.0.0.1',
      port: Number($('#net-port').value) || 7890,
      authEnabled: $('#net-auth').classList.contains('on'),
      username: $('#net-user').value.trim(),
      password: $('#net-pass').value
    },
    uaPreset: $$('#net-ua-list .ua-option').find((el) => el.classList.contains('on'))?.dataset.ua || 'macos_safari',
    customUA: $('#net-ua-custom').value.trim(),
    parseApi: $('#net-parse-api').value.trim()
  };
}

async function applyNetworkSettings() {
  const patch = collectNetworkSettings();
  state.settings = await api.settings.save(patch);
  state.proxyMode = patch.proxy.mode;
  syncManualCardLock();
  await refreshProxyInfo();
  const saved = $('#net-saved');
  saved.classList.remove('hidden');
  setTimeout(() => saved.classList.add('hidden'), 2600);
  toast('配置已保存并生效', 'ok');
}

async function runNetTest() {
  const btn = $('#net-test');
  btn.disabled = true;
  btn.innerHTML = `<span class="spin">${ic('refresh', 15)}</span>测试中…`;
  try {
    const r = await api.system.netTest();
    const lat = r.tiktok && r.tiktok.ms;
    $('#net-latency').innerHTML = r.tiktok && r.tiktok.ok ? `${lat}<small>ms</small>` : `失败<small></small>`;
    $('#net-latency-bar').style.width = r.tiktok && r.tiktok.ok ? `${Math.min(100, Math.max(8, 100 - lat / 8))}%` : '0%';
    $('#net-latency-bar').style.background = 'linear-gradient(90deg,var(--tertiary),var(--tertiary-bright))';
    $('#net-cdn').innerHTML = r.cdn && r.cdn.ok ? `${r.cdn.ms}<small>ms</small>` : `失败`;
    $('#net-cdn-bar').style.width = r.cdn && r.cdn.ok ? '84%' : '0%';
    $('#net-cdn-bar').style.background = 'linear-gradient(90deg,var(--secondary-dim),var(--secondary))';
    $('#net-http').innerHTML = r.tiktok && r.tiktok.status ? `${r.tiktok.status}` : `--`;
    $('#net-http-bar').style.width = r.tiktok && r.tiktok.ok ? '100%' : '0%';
    $('#net-http-bar').style.background = r.tiktok && r.tiktok.ok ? 'linear-gradient(90deg,var(--tertiary),var(--tertiary-bright))' : 'linear-gradient(90deg,#f87171,var(--error))';
    if (r.tiktok && r.tiktok.ok) toast(T('网络连通正常 · {0}ms', lat) + (r.effective ? ' · ' + r.effective : ''), 'ok');
    else {
      const why = (r.tiktok && (r.tiktok.error || r.tiktok.status)) || T('未知错误');
      const tip = r.mode === 'direct'
        ? T('（当前为「本地直连」模式，如网络受限请在网络设置中改用「系统代理联动」）')
        : r.mode === 'system' && !r.detected
        ? T('（未检测到系统代理，请在系统中开启代理，或改用「内置代理」手动填写）')
        : '';
      toast(T('TikTok 连接失败：{0}{1}', why, tip), 'err');
    }
  } catch (e) {
    toast(T('测试失败：{0}', e.message || e), 'err');
  } finally {
    btn.disabled = false;
    btn.innerHTML = `${ic('activity', 15)}立即测试网络连通性`;
  }
}

/* ---------------- lab ---------------- */
// 路径可能含空格 / 中文 / # 等字符，直接拼 file:// 会让 <video> 静默加载失败
function toFileUrl(p) {
  return 'file://' + String(p).split('/').map(encodeURIComponent).join('/');
}

function applyLabFile(f) {
  if (!f || !f.path) return;
  state.labFile = f;
  state.labOutput = null;
  state.labDetected = null;
  $('#lab-name').textContent = f.name;
  $('#lab-size').textContent = fmtBytes(f.size);
  const v = $('#lab-video');
  v.src = toFileUrl(f.path);
  v.load();
  $('#lab-reveal').disabled = true;
  $('#lab-hint').textContent = '导入完成，正在自动识别水印…';
  const drop = $('#lab-drop');
  if (drop) drop.classList.add('hidden');
  $('#lab-compare').classList.add('hidden');
  renderSmartRegions();
  if (state.labMode === 'auto2') setTimeout(() => labDetect(true), 120);
}

async function labPick() {
  try {
    const f = await api.lab.pickFile();
    if (!f) return;
    applyLabFile(f);
    toast(T('已导入 {0}', f.name), 'ok');
  } catch (e) {
    toast(T('导入失败：{0}', (e && e.message) || e), 'err');
  }
}

// 拖拽进入的文件由 preload 通过 webUtils 还原为本地绝对路径
async function labOpenPath(p) {
  try {
    const f = await api.lab.openPath(p);
    if (f) {
      applyLabFile(f);
      toast(T('已导入 {0}', f.name), 'ok');
    }
  } catch (e) {
    toast(T('导入失败：{0}', (e && e.message) || e), 'err');
  }
}

function wireLabDnd() {
  const preview = $('#lab-preview');
  const drop = $('#lab-drop');
  if (!preview) return;
  ['dragenter', 'dragover'].forEach((ev) =>
    preview.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (drop) drop.classList.add('over');
    })
  );
  preview.addEventListener('dragleave', (e) => {
    e.preventDefault();
    if (drop) drop.classList.remove('over');
  });
  preview.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (drop) drop.classList.remove('over');
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!file) return;
    let p = '';
    try { p = api.fs.pathForFile(file) || ''; } catch (_) { p = ''; }
    if (!p) p = file.path || '';
    if (!p) { toast('无法读取文件路径，请改用「上传视频」按钮选择', 'err'); return; }
    await labOpenPath(p);
  });
  // 阻止窗口其余区域拖入文件时被 Electron 默认「打开文件」行为接管
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());
}

/* ---------------- 智能去水印 ---------------- */
function labQualityValue() {
  const el = $('#lab-quality');
  return (el && el.value) || 'standard';
}

function detectedRegions() {
  const d = state.labDetected;
  if (!d || !Array.isArray(d.regions)) return [];
  return d.regions.filter((r) => r.enabled !== false);
}

function videoContentRect() {
  const v = $('#lab-video');
  const box = $('#lab-preview');
  if (!v || !box || !v.videoWidth || !v.videoHeight) return null;
  const cw = box.clientWidth;
  const ch = box.clientHeight;
  const scale = Math.min(cw / v.videoWidth, ch / v.videoHeight);
  const width = v.videoWidth * scale;
  const height = v.videoHeight * scale;
  return { left: (cw - width) / 2, top: (ch - height) / 2, width, height };
}

function renderSmartOverlay() {
  if (state.labMode !== 'auto2') return;
  const layer = $('#lab-region-layer');
  if (!layer) return;
  const rect = videoContentRect();
  layer.innerHTML = detectedRegions().map((r, i) => {
    const style = rect
      ? `left:${rect.left + (r.x / 100) * rect.width}px;top:${rect.top + (r.y / 100) * rect.height}px;width:${(r.w / 100) * rect.width}px;height:${(r.h / 100) * rect.height}px`
      : `left:${r.x}%;top:${r.y}%;width:${r.w}%;height:${r.h}%`;
    return `<div class="region-box" style="${style}"><span>${i + 1} ${esc(r.label || '')}</span></div>`;
  }).join('');
}

function renderSmartRegions() {
  const list = $('#lab-smart-list');
  const badge = $('#lab-smart-badge');
  const sub = $('#lab-smart-sub');
  if (!list || !badge || !sub) return;
  const d = state.labDetected;
  if (!d) {
    list.innerHTML = '';
    badge.textContent = T('待识别');
    sub.textContent = '导入视频后会自动定位左上 / 右下的 TikTok Logo 与用户名。';
    if (state.labMode === 'auto2') $('#lab-region-layer').innerHTML = '';
    return;
  }
  if (!d.found) {
    list.innerHTML = '';
    badge.textContent = T('未识别到');
    sub.textContent = '没有找到稳定的水印区域。可改用「手动框选」，或确认这条视频本身是否带水印。';
    if (state.labMode === 'auto2') $('#lab-region-layer').innerHTML = '';
    return;
  }
  badge.textContent = T('已识别 {0} 处', d.regions.length);
  sub.textContent = T('采样 {0} 帧完成定位；勾选框可关闭误判区域。', d.sample.frames);
  list.innerHTML = d.regions.map((r, i) => `
    <div class="smart-region ${r.enabled === false ? 'sr-off' : ''}" data-ri="${i}">
      <span class="sr-dot"></span>
      <span class="sr-name">${esc(T(r.label || '区域'))} · ${esc(T('Logo/用户名'))}</span>
      <span class="sr-meta">${r.x.toFixed(1)}%, ${r.y.toFixed(1)}% · ${r.w.toFixed(1)}×${r.h.toFixed(1)}%</span>
      <input type="checkbox" data-toggle="${i}" ${r.enabled === false ? '' : 'checked'} style="accent-color:var(--secondary)" />
    </div>`).join('');
  renderSmartOverlay();
}

async function labDetect(auto) {
  if (!state.labFile) { if (!auto) toast('请先导入本地视频', 'err'); return; }
  const btn = $('#lab-ai-detect');
  if (btn) btn.disabled = true;
  const badge = $('#lab-smart-badge');
  if (badge) badge.textContent = T('识别中…');
  $('#lab-hint').textContent = '正在分析画面，定位水印位置…';
  try {
    const r = await api.wm.detect({ input: state.labFile.path });
    state.labDetected = r;
    renderSmartRegions();
    const n = r.found ? r.regions.length : 0;
    $('#lab-hint').textContent = r.found
      ? T('已识别 {0} 处水印，可直接导出或先预览', n)
      : '未识别到水印，可切到手动框选';
    if (!auto) toast(r.found ? T('已识别 {0} 处', n) : '未识别到水印', r.found ? 'ok' : 'err');
  } catch (e) {
    state.labDetected = null;
    renderSmartRegions();
    if (badge) badge.textContent = T('识别失败');
    $('#lab-hint').textContent = '识别失败，可改用手动框选';
    if (!auto) toast(T('识别失败：{0}', cleanIpcError(e)), 'err');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function labPreview() {
  if (!state.labFile) { toast('请先导入本地视频', 'err'); return; }
  const regions = state.labMode === 'regions2'
    ? state.labRegions.map((r) => ({ ...r }))
    : detectedRegions();
  if (!regions.length) { toast('请先识别水印或手动添加区域', 'err'); return; }
  const btn = $('#lab-ai-preview');
  if (btn) btn.disabled = true;
  try {
    const v = $('#lab-video');
    const at = v && Number.isFinite(v.currentTime) && v.currentTime > 0 ? v.currentTime : 0;
    const r = await api.wm.preview({ input: state.labFile.path, regions, at, quality: labQualityValue() });
    $('#lab-before').src = r.before;
    $('#lab-after').src = r.after;
    $('#lab-compare').classList.remove('hidden');
    toast('已生成前后对比预览', 'ok');
  } catch (e) {
    toast(T('预览失败：{0}', cleanIpcError(e)), 'err');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function labBatch() {
  let files = [];
  try { files = await api.lab.pickFiles(); } catch (_) { files = []; }
  if (!files || !files.length) return;
  const btn = $('#lab-batch');
  if (btn) btn.disabled = true;
  state.aiTask = 'lab';
  try {
    const r = await api.wm.processBatch({ inputs: files.map((f) => f.path), quality: labQualityValue() });
    const msg = T('批量完成：成功 {0}，失败 {1}', r.ok, r.failed);
    $('#lab-hint').textContent = msg;
    toast(msg, r.failed ? 'err' : 'ok');
    loadLibrary();
  } catch (e) {
    toast(T('批量处理失败：{0}', cleanIpcError(e)), 'err');
  } finally {
    state.aiTask = null;
    if (btn) btn.disabled = false;
  }
}

async function labExport() {
  if (!state.labFile) { toast('请先导入本地视频', 'err'); return; }
  const btn = $('#lab-export');
  btn.disabled = true;
  btn.innerHTML = `<span class="spin">${ic('refresh', 16)}</span>本地导出中…`;
  $('#lab-hint').textContent = '本地处理中，请稍候…';
  state.aiTask = 'lab';
  try {
    let res;
    if (state.labMode === 'auto2') {
      const known = state.labDetected && state.labDetected.found;
      if (!known) await labDetect(false);
      const regions = detectedRegions();
      if (!regions.length) {
        throw new Error(known ? '已关闭全部区域，请至少保留一个修复区域' : '未识别到水印，请改用手动框选');
      }
      res = await api.wm.process({ input: state.labFile.path, regions, quality: labQualityValue() });
    } else if (state.labMode === 'regions2') {
      if (!state.labRegions.length) { toast('请先添加至少一个修复区域', 'err'); throw new Error('empty-regions'); }
      res = await api.ai.clean2({
        input: state.labFile.path,
        mode: 'delogo2',
        regions: state.labRegions.map((r) => ({ ...r }))
      });
    } else {
      const payload = {
        input: state.labFile.path,
        mode: 'delogo',
        box: {
          x: Number($('#lab-box-x').value) || 20,
          y: Number($('#lab-box-y').value) || 20,
          w: Number($('#lab-box-w').value) || 240,
          h: Number($('#lab-box-h').value) || 120
        }
      };
      res = await api.lab.process(payload);
    }
    state.labOutput = res.output;
    $('#lab-reveal').disabled = false;
    $('#lab-hint').textContent = '导出完成';
    toast('本地导出完成', 'ok');
    loadLibrary();
  } catch (e) {
    if (e.message !== 'empty-regions') toast(T('导出失败：{0}', e.message || e), 'err');
    if (e.message !== 'empty-regions') $('#lab-hint').textContent = '导出失败';
  } finally {
    state.aiTask = null;
    btn.disabled = false;
    btn.innerHTML = `${ic('save', 16)}开始智能去水印`;
  }
}

/* ---------------- 视频转音频 ---------------- */
function fmtDur(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}:${String(r).padStart(2, '0')}` : `0:${String(r).padStart(2, '0')}`;
}

function syncAudioFormat() {
  const fmtEl = $('#aud-format');
  if (!fmtEl) return;
  const fmt = fmtEl.value;
  const lossless = fmt === 'wav' || fmt === 'flac';
  const br = $('#aud-bitrate');
  if (br) br.disabled = lossless;
  const note = $('#aud-quality-note');
  if (note) {
    note.textContent = lossless
      ? T('WAV / FLAC 为无损格式，保留完整音频数据，码率选项不生效。')
      : T('MP3 默认 320 kbps 高码率；M4A 使用 AAC；OGG 使用 Vorbis。');
  }
}

function applyAudioFile(f) {
  if (!f || !f.path) return;
  state.audioFile = f;
  state.audioOutput = null;
  $('#aud-file-name').textContent = f.name;
  $('#aud-file-meta').textContent = fmtBytes(f.size);
  $('#aud-filebar').classList.remove('hidden');
  $('#aud-drop').classList.add('hidden');
  $('#aud-result').classList.add('hidden');
  $('#aud-progress').classList.add('hidden');
  $('#aud-hint').textContent = T('正在读取音轨信息…');
  api.audio.probe(f.path).then((info) => {
    if (!state.audioFile || state.audioFile.path !== f.path) return;
    const dur = info.duration ? ` · ${fmtDur(info.duration)}` : '';
    $('#aud-file-meta').textContent = `${fmtBytes(f.size)}${dur}${info.hasAudio ? '' : ' · ' + T('无音轨')}`;
    $('#aud-hint').textContent = info.hasAudio
      ? T('点击「开始转换」提取音频。')
      : T('这个视频没有音轨，换一个文件试试。');
  }).catch(() => {
    $('#aud-hint').textContent = T('无法读取音轨信息');
  });
}

async function audioPick() {
  const f = await api.audio.pickFile();
  if (f) {
    applyAudioFile(f);
    toast(T('已导入 {0}', f.name), 'ok');
  }
}

async function audioStart() {
  if (!state.audioFile) { toast(T('请先上传视频'), 'err'); return; }
  const btn = $('#aud-start');
  if (btn) btn.disabled = true;
  $('#aud-result').classList.add('hidden');
  $('#aud-progress').classList.remove('hidden');
  $('#aud-progress-label').textContent = T('准备转换…');
  $('#aud-progress-pct').textContent = '0%';
  $('#aud-progress-bar').style.width = '0%';
  $('#aud-hint').textContent = T('本地转换中，请稍候…');
  try {
    const r = await api.audio.convert({
      input: state.audioFile.path,
      format: $('#aud-format').value,
      bitrate: Number($('#aud-bitrate').value) || 320,
      sampleRate: $('#aud-rate').value
    });
    state.audioOutput = r;
    $('#aud-result-name').textContent = r.name;
    const quality = r.bitrate ? `${r.bitrate} kbps` : T('无损');
    $('#aud-result-meta').textContent = `${r.format.toUpperCase()} · ${quality} · ${fmtBytes(r.size)}`;
    $('#aud-result').classList.remove('hidden');
    $('#aud-hint').textContent = T('转换完成，可以下载音频了。');
    toast(T('转换完成'), 'ok');
  } catch (e) {
    $('#aud-hint').textContent = T('转换失败');
    toast(T('转换失败：{0}', cleanIpcError(e)), 'err');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function audioDownload() {
  if (!state.audioOutput) return;
  try {
    const r = await api.audio.saveAs({ file: state.audioOutput.output, name: state.audioOutput.name });
    if (!r.canceled) toast(T('已保存到 {0}', r.path), 'ok');
  } catch (e) {
    toast(T('保存失败：{0}', cleanIpcError(e)), 'err');
  }
}

function audioReveal() {
  if (!state.audioOutput) return;
  api.audio.reveal(state.audioOutput.output).catch((e) => toast(cleanIpcError(e), 'err'));
}

function wireAudioDnd() {
  const drop = $('#aud-drop');
  if (!drop) return;
  ['dragenter', 'dragover'].forEach((ev) =>
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      drop.classList.add('over');
    })
  );
  drop.addEventListener('dragleave', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
  });
  drop.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    drop.classList.remove('over');
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!file) return;
    let p = '';
    try { p = api.fs.pathForFile(file) || ''; } catch (_) { p = ''; }
    if (!p) p = file.path || '';
    if (!p) { toast('无法读取文件路径，请改用「上传视频」按钮选择', 'err'); return; }
    try {
      const f = await api.lab.openPath(p);
      if (f) applyAudioFile(f);
    } catch (err) {
      toast(T('导入失败：{0}', cleanIpcError(err)), 'err');
    }
  });
}

/* ============================================================
   v2.5 本地 AI：去水印区域 / 桌面引擎 / 字幕 / 画质增强
   ============================================================ */

/* ---------------- R3：多区域时间轴 ---------------- */
const REGION_PRESETS = {
  tl: { name: '左上用户名', x: 3, y: 10, w: 36, h: 6 },
  tr: { name: '右上', x: 61, y: 10, w: 36, h: 6 },
  bl: { name: '左下', x: 3, y: 88, w: 24, h: 7 },
  br: { name: '右下 Logo', x: 79, y: 87, w: 18, h: 8 },
  cc: { name: '居中花字', x: 30, y: 42, w: 40, h: 8 }
};

function setLabMode(mode) {
  state.labMode = mode;
  $('#lab-mode-auto').classList.toggle('primary', mode === 'auto2');
  $('#lab-mode-manual').classList.toggle('primary', mode === 'delogo');
  $('#lab-mode-regions').classList.toggle('primary', mode === 'regions2');
  $('#lab-regions-card').classList.toggle('hidden', mode !== 'regions2');
  $('#lab-box-card').classList.toggle('hidden', mode !== 'delogo');
  $('#lab-smart-card').classList.toggle('hidden', mode !== 'auto2');
  $('#lab-region-layer').style.display = (mode === 'regions2' || mode === 'auto2') ? 'block' : 'none';
  $$('#lab-algos .panel-item').forEach((x, i) => x.classList.toggle('on',
    (mode === 'auto2' && i === 0) || (mode === 'delogo' && i === 1) || (mode === 'regions2' && i === 2)));
  if (mode === 'regions2') renderLabRegions();
  else if (mode === 'auto2') renderSmartRegions();
  else $('#lab-region-layer').innerHTML = '';
}

function addLabRegion(region) {
  state.labRegions.push({
    id: 'r' + Date.now() + Math.random().toString(36).slice(2, 5),
    name: region.name || T('区域 {0}', state.labRegions.length + 1),
    x: region.x, y: region.y, w: region.w, h: region.h, start: 0, end: 0
  });
  renderLabRegions();
}

function renderLabRegions() {
  const list = $('#lab-region-list');
  const layer = $('#lab-region-layer');
  if (!list) return;
  list.innerHTML = state.labRegions.map((r, i) => `
    <div class="region-item" data-rid="${r.id}">
      <div class="ri-head">
        <span class="ri-name">${esc(r.name)}</span>
        <button class="icon-btn" data-act="del" title="删除区域">${ic('trash2', 13)}</button>
      </div>
      <div class="ri-grid">
        <div><label>X%</label><input type="number" step="0.5" data-k="x" value="${r.x}"></div>
        <div><label>Y%</label><input type="number" step="0.5" data-k="y" value="${r.y}"></div>
        <div><label>W%</label><input type="number" step="0.5" data-k="w" value="${r.w}"></div>
        <div><label>H%</label><input type="number" step="0.5" data-k="h" value="${r.h}"></div>
        <div><label>起 s</label><input type="number" step="0.1" data-k="start" value="${r.start}"></div>
        <div><label>止 s</label><input type="number" step="0.1" data-k="end" value="${r.end}"></div>
      </div>
    </div>`).join('');
  if (layer) {
    layer.innerHTML = state.labRegions.map((r, i) =>
      `<div class="region-box" style="left:${r.x}%;top:${r.y}%;width:${r.w}%;height:${r.h}%"><span>${i + 1} ${esc(r.name)}</span></div>`
    ).join('');
  }
}

function bindLabRegions() {
  $$('[data-preset]').forEach((btn) => {
    btn.onclick = () => addLabRegion({ ...REGION_PRESETS[btn.dataset.preset] });
  });
  $('#lab-region-add').onclick = () => addLabRegion({ name: '自定义', x: 30, y: 30, w: 30, h: 8 });
  $('#lab-region-list').addEventListener('input', (e) => {
    const item = e.target.closest('.region-item');
    const k = e.target.dataset.k;
    if (!item || !k) return;
    const r = state.labRegions.find((x) => x.id === item.dataset.rid);
    if (!r) return;
    r[k] = Number(e.target.value) || 0;
    renderLabRegions();
    // 保持正在输入的焦点
    const next = item.querySelector(`[data-k="${k}"]`);
    if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
  });
  $('#lab-region-list').addEventListener('click', (e) => {
    if (e.target.closest('[data-act="del"]')) {
      const item = e.target.closest('.region-item');
      state.labRegions = state.labRegions.filter((x) => x.id !== item.dataset.rid);
      renderLabRegions();
    }
  });
  $('#lab-mode-regions').onclick = () => setLabMode('regions2');
  const labVideo = $('#lab-video');
  if (labVideo) labVideo.addEventListener('loadedmetadata', () => renderSmartOverlay());
  window.addEventListener('resize', () => {
    if (state.labMode === 'auto2') renderSmartOverlay();
  });
  const smartList = $('#lab-smart-list');
  if (smartList) {
    smartList.addEventListener('change', (e) => {
      const idx = e.target && e.target.dataset ? e.target.dataset.toggle : undefined;
      if (idx === undefined) return;
      const r = state.labDetected && state.labDetected.regions[Number(idx)];
      if (!r) return;
      r.enabled = !!e.target.checked;
      renderSmartRegions();
    });
  }
}

/* ---------------- R1：桌面引擎 ---------------- */
async function loadHub() {
  try {
    state.hub = await api.hub.status();
    renderHub();
    updateSubModelSelect();
    updateEnhNote();
  } catch (e) {
    toast(T('引擎状态读取失败：{0}', e.message || e), 'err');
  }
}

function hubEngine(id) {
  return state.hub && state.hub.engines.find((x) => x.id === id);
}

function renderHub() {
  if (!state.hub) return;
  const hw = state.hub.hw;
  $('#hub-tier').textContent = hw.tierLabel;
  $('#hub-cpu').textContent = (hw.appleSilicon ? 'Apple Silicon · ' : '') + hw.cpuModel.slice(0, 34);
  $('#hub-mem').textContent = T('{0} · {1} 核', fmtBytes(hw.memBytes), hw.cores);
  $('#hub-gpu').textContent = hw.gpuLabel;
  $('#hub-disk').textContent = T('{0} / 已用 {1}', fmtBytes(hw.freeDisk), fmtBytes(state.hub.totalUsed));

  const featIcon = { subtitle: 'captions', enhance: 'zap', localize: 'languages' };
  $('#hub-engines').innerHTML = state.hub.engines.map((en) => {
    const status = !en.supported
      ? `<span class="hub-pct hub-unsupported">当前平台不支持</span>`
      : en.installed
      ? `<span class="pill emerald square">已安装</span><span class="hub-pct">${fmtBytes(en.installSize)}</span>
         <span class="hub-actions"><button class="btn tiny ghost" data-act="uninstall-engine" data-id="${en.id}">删除</button></span>`
      : `<span class="hub-pct">${en.downloadSize ? fmtBytes(en.downloadSize) : '约 6MB'}</span>
         <span class="hub-actions"><button class="btn tiny primary" data-act="install-engine" data-id="${en.id}">下载</button></span>`;
    return `<div class="hub-row ${en.supported ? '' : 'hub-unsupported'}" data-id="${en.id}">
      <div class="hub-ic">${ic(featIcon[en.feature] || 'cpu', 18)}</div>
      <div class="hub-main">
        <div class="hub-t">${esc(en.name)} <span class="hub-license">${en.license}</span><span class="muted mono" style="font-size:10px;font-weight:400">v${en.version}</span></div>
        <div class="hub-d">${esc(en.summary)}</div>
        <div class="hub-progress hidden" id="hp-${en.id}"><i style="width:0%"></i></div>
      </div>${status}
    </div>`;
  }).join('');

  $('#hub-models').innerHTML = state.hub.models.map((m) => {
    const status = m.installed
      ? `<span class="pill emerald square">已下载</span><span class="hub-pct">${fmtBytes(m.installedSize)}</span>
         <span class="hub-actions"><button class="btn tiny ghost" data-act="uninstall-model" data-id="${m.id}">删除</button></span>`
      : `<span class="hub-pct">${fmtBytes(m.size)}</span>
         <span class="hub-actions"><button class="btn tiny primary" data-act="install-model" data-id="${m.id}">下载</button></span>`;
    return `<div class="hub-row" data-id="${m.id}">
      <div class="hub-ic">${ic('hardDrive', 18)}</div>
      <div class="hub-main">
        <div class="hub-t">${esc(m.name)} <span class="muted" style="font-size:10px;font-weight:400">${esc(m.lang)}</span></div>
        <div class="hub-d">${esc(m.note)}</div>
        <div class="hub-progress hidden" id="hp-${m.id}"><i style="width:0%"></i></div>
      </div>${status}
    </div>`;
  }).join('');
}

function setHubProgress(p) {
  const row = $(`.hub-row[data-id="${p.id}"]`);
  if (!row) return;
  const bar = row.querySelector('.hub-progress');
  const i = bar && bar.querySelector('i');
  const pct = row.querySelector('.hub-pct');
  if (p.phase === 'download' || p.phase === 'extract') {
    if (bar) bar.classList.remove('hidden');
    const pctVal = p.phase === 'extract' ? 99 : Math.round(p.percent || 0);
    if (i) i.style.width = pctVal + '%';
    if (pct) pct.textContent = p.phase === 'extract' ? '解压中…' : pctVal + '%';
  }
}

function bindHub() {
  $('#hub-refresh').onclick = () => loadHub();
  $('#hub-open-dir').onclick = () => api.hub.openDir();
  $('#hub-engines').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    if (b.dataset.act === 'install-engine') await hubInstall('engine', b.dataset.id, b);
    if (b.dataset.act === 'uninstall-engine') { api.hub.uninstall('engine', b.dataset.id); await loadHub(); toast('引擎已删除', 'info'); }
  });
  $('#hub-models').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    if (b.dataset.act === 'install-model') await hubInstall('model', b.dataset.id, b);
    if (b.dataset.act === 'uninstall-model') { api.hub.uninstall('model', b.dataset.id); await loadHub(); toast('模型已删除', 'info'); }
  });
}

async function hubInstall(kind, id, btn) {
  if (btn) btn.disabled = true;
  try {
    await api.hub.install(kind, id);
    toast('安装完成', 'ok');
  } catch (e) {
    toast(T('安装失败：{0}', cleanIpcError(e)), 'err');
  } finally {
    await loadHub();
  }
}

/* ---------------- R2：AI 字幕 ---------------- */
function updateSubModelSelect() {
  const sel = $('#sub-model');
  if (!sel || !state.hub) return;
  const cur = sel.value || 'whisper-base';
  sel.innerHTML = state.hub.models.filter((m) => m.engine === 'whisper').map((m) =>
    `<option value="${m.id}" ${m.id === cur ? 'selected' : ''}>${esc(T(m.name))}${m.installed ? ' · ' + T('已下载') : ' · ' + T('未下载')}</option>`
  ).join('');
  updateSubRunState();
}

function updateSubRunState() {
  const run = $('#sub-run');
  const note = $('#sub-model-note span:last-child') || $('#sub-model-note').querySelector('span:last-child');
  if (!run || !state.hub) return;
  const mid = $('#sub-model').value;
  const m = state.hub.models.find((x) => x.id === mid);
  const engine = hubEngine('whisper');
  const ready = !!state.subFile && engine && engine.installed && m && m.installed;
  run.disabled = !ready;
  const why = !state.subFile ? '请先选择视频文件'
    : !engine.installed ? '未安装 Whisper.cpp 引擎，请点「管理引擎/模型」下载（约 6MB）'
    : !(m && m.installed) ? `模型「${m ? m.name : ''}」未下载，请点「管理引擎/模型」下载`
    : '就绪：点击生成字幕';
  const noteEl = $('#sub-model-note span:last-child');
  if (noteEl) noteEl.textContent = why;
}

function srtTimestamp(sec) {
  sec = Math.max(0, sec || 0);
  const ms = Math.round(sec * 1000);
  const p = (x, l = 2) => String(x).padStart(l, '0');
  return `${p(ms / 3600000 | 0)}:${p((ms % 3600000) / 60000 | 0)}:${p((ms % 60000) / 1000 | 0)},${p(ms % 1000, 3)}`;
}
function segmentsToSrt(segs) {
  return segs.map((s, i) => `${i + 1}\n${srtTimestamp(s.start)} --> ${srtTimestamp(s.end)}\n${s.text.trim()}\n`).join('\n');
}

function renderSubSegments() {
  $('#sub-segments').innerHTML = state.subSegments.map((s, i) => `
    <div class="sub-seg">
      <div class="sub-time">${srtTimestamp(s.start)}<br>↓<br>${srtTimestamp(s.end)}</div>
      <input type="text" data-i="${i}" value="${esc(s.text)}" />
    </div>`).join('');
  $('#sub-seg-count').textContent = T('{0} 句', state.subSegments.length);
}

async function subPick() {
  const f = await api.ai.pickFile();
  if (!f) return;
  state.subFile = f;
  $('#sub-filebar').style.display = 'flex';
  $('#sub-file-name').textContent = f.name;
  $('#sub-file-meta').textContent = fmtBytes(f.size);
  updateSubRunState();
}

async function subRun() {
  const btn = $('#sub-run');
  btn.disabled = true;
  $('#sub-progress').classList.remove('hidden');
  state.aiTask = 'sub';
  try {
    const res = await api.ai.transcribe({
      input: state.subFile.path,
      modelId: $('#sub-model').value,
      language: $('#sub-lang').value
    });
    state.subSegments = res.segments;
    renderSubSegments();
    $('#sub-result-card').classList.remove('hidden');
    $('#sub-burn-card').classList.remove('hidden');
    toast('字幕识别完成', 'ok');
  } catch (e) {
    toast(T('识别失败：{0}', cleanIpcError(e)), 'err');
  } finally {
    state.aiTask = null;
    btn.disabled = false;
    updateSubRunState();
  }
}

function bindSubtitle() {
  $('#sub-pick').onclick = subPick;
  $('#sub-goto-engine').onclick = () => switchView('engine');
  $('#sub-model').onchange = updateSubRunState;
  $('#sub-run').onclick = subRun;
  $('#sub-segments').addEventListener('input', (e) => {
    const i = Number(e.target.dataset.i);
    if (state.subSegments[i]) state.subSegments[i].text = e.target.value;
  });
  $('#sub-export-srt').onclick = async () => {
    if (!state.subSegments.length) return;
    const p = await api.ai.saveSrt(state.subFile.path, segmentsToSrt(state.subSegments));
    if (p) toast('SRT 已导出', 'ok');
  };
  $('#sub-burn').onclick = async () => {
    const btn = $('#sub-burn');
    btn.disabled = true;
    $('#sub-burn-progress').classList.remove('hidden');
    state.aiTask = 'burn';
    try {
      const res = await api.ai.burn({
        input: state.subFile.path,
        srt: segmentsToSrt(state.subSegments),
        fontSize: Number($('#sub-fontsize').value) || 18,
        marginV: Number($('#sub-marginv').value) || 36
      });
      state.subOutput = res.output;
      $('#sub-reveal').disabled = false;
      toast('字幕烧录完成', 'ok');
    } catch (e) {
      toast(T('烧录失败：{0}', cleanIpcError(e)), 'err');
    } finally {
      state.aiTask = null;
      btn.disabled = false;
    }
  };
  $('#sub-reveal').onclick = () => state.subOutput && api.fs.reveal(state.subOutput);
}

/* ---------------- R4：画质增强 ---------------- */
function updateEnhNote() {
  if (!state.hub) return;
  const en = hubEngine(state.enhEngine);
  const btn = $('#enh-run');
  $('#enh-engine-note').textContent = en && en.installed
    ? '引擎已就绪，可直接开始增强。'
    : '选中的引擎尚未下载，请点「下载引擎」（50–420MB，仅一次）。';
  if (btn) btn.disabled = !(state.enhFile && en && en.installed);
}

async function enhPick() {
  const f = await api.ai.pickFile();
  if (!f) return;
  state.enhFile = f;
  $('#enh-filebar').style.display = 'flex';
  $('#enh-file-name').textContent = f.name;
  $('#enh-file-meta').textContent = fmtBytes(f.size);
  updateEnhNote();
}

function setEnhEngine(engine) {
  state.enhEngine = engine;
  $$('#enh-modes .enh-mode').forEach((el) => el.classList.toggle('on', el.dataset.engine === engine));
  updateEnhNote();
}

function bindEnhance() {
  $('#enh-pick').onclick = enhPick;
  $('#enh-goto-engine').onclick = () => switchView('engine');
  $('#enh-modes').addEventListener('click', (e) => {
    const card = e.target.closest('.enh-mode');
    if (card) setEnhEngine(card.dataset.engine);
  });
  $('#enh-run').onclick = async () => {
    const btn = $('#enh-run');
    btn.disabled = true;
    $('#enh-progress').classList.remove('hidden');
    $('#enh-done').classList.add('hidden');
    const scaleRadio = $(`input[name="${state.enhEngine}-scale"]:checked`);
    const scale = state.enhEngine === 'realsr' ? 4 : (scaleRadio ? Number(scaleRadio.value) : 2);
    state.aiTask = 'enh';
    try {
      const res = await api.ai.enhance({ input: state.enhFile.path, engine: state.enhEngine, scale });
      state.enhOutput = res.output;
      $('#enh-done').classList.remove('hidden');
      $('#enh-frames').textContent = T('产出 {0} 帧', res.frames);
      toast('画质增强完成', 'ok');
    } catch (e) {
      const msg = cleanIpcError(e);
      if (msg !== '已取消') toast(T('增强失败：{0}', msg), 'err');
      else toast('任务已取消', 'info');
    } finally {
      state.aiTask = null;
      btn.disabled = false;
      updateEnhNote();
    }
  };
  $('#enh-cancel').onclick = () => api.ai.cancel();
  $('#enh-reveal').onclick = () => state.enhOutput && api.fs.reveal(state.enhOutput);
}

/* ---------------- v2.6：AI 批量切片 ---------------- */
state.clips = {
  inited: false,
  files: [],
  cfg: null,
  skus: [],
  sources: [],
  busy: null,
  exportDir: null
};

function updateClipModelSelect() {
  const sel = $('#clip-model');
  if (!sel || !state.hub) return;
  const cur = sel.value || (state.clips.cfg && state.clips.cfg.modelId) || 'whisper-base';
  sel.innerHTML = state.hub.models.filter((m) => m.engine === 'whisper').map((m) =>
    `<option value="${m.id}" ${m.id === cur ? 'selected' : ''}>${esc(T(m.name))}${m.installed ? ' · ' + T('已下载') : ' · ' + T('未下载')}</option>`
  ).join('');
  updateClipAnalyzeState();
}

function updateClipAnalyzeState() {
  const btn = $('#clip-analyze');
  const hint = $('#clip-hint');
  if (!btn) return;
  const hasWork = state.clips.files.length || state.clips.sources.length;
  btn.disabled = !(hasWork && state.clips.busy !== 'analyze');
  if (!state.hub) return;
  const mid = $('#clip-model').value;
  const m = state.hub.models.find((x) => x.id === mid);
  const engine = state.hub.engines.find((x) => x.id === 'whisper');
  const why = !hasWork ? T('请先添加素材文件')
    : !(engine && engine.installed) ? T('未安装 Whisper.cpp 引擎')
    : !(m && m.installed) ? T('模型未下载：{0}', m ? m.name : mid)
    : state.clips.files.length ? T('{0} 个素材待分析', state.clips.files.length)
    : T('重新分析已导入素材');
  if (hint) hint.textContent = why;
}

const ROLE_BADGE = { hook: '钩子库', intro: '介绍库', price: '价格库' };
/* 素材结构分类：组片的「钩子 → 介绍 → 价格」按这里的标记取料；
   未分类素材也会按片段内容自动归类，标了分类则完全按标记取料 */
const ROLE_OPTS = [['', '未分类'], ['hook', '钩子库'], ['intro', '介绍库'], ['price', '价格库']];

function roleSelectHtml(role, attrs) {
  const cur = role || '';
  return `<select class="clip-role-sel" ${attrs}>` + ROLE_OPTS.map(([v, label]) =>
    `<option value="${v}"${cur === v ? ' selected' : ''}>${esc(T(label))}</option>`).join('') + '</select>';
}

function renderClipFiles() {
  const wrap = $('#clip-files');
  if (!state.clips.files.length && !state.clips.sources.length) {
    wrap.innerHTML = `<div class="clip-empty"><span>${ic('inbox', 20)}</span><span>${T('还没有素材：点右上角选择视频文件，或直接选择整个素材文件夹（自动递归扫描）。')}</span></div>`;
  } else {
    const staged = state.clips.files.map((f, i) => `
      <div class="clip-file-row">
        <span class="clip-file-ic">${ic('film', 15)}</span>
        <span class="clip-file-name" title="${esc(f.path)}">${esc(f.name)}</span>
        ${roleSelectHtml(f.role, `data-act="role-file" data-i="${i}" title="${T('素材分类（组片用）')}"`)}
        <span class="muted mono">${fmtBytes(f.size)}</span>
        <button class="btn tiny" data-act="remove-file" data-i="${i}">${ic('x', 13)}</button>
      </div>`).join('');
    const analyzed = state.clips.sources.map((s) => `
      <div class="clip-file-row">
        <span class="clip-file-ic">${ic('checkCircle', 15)}</span>
        <span class="clip-file-name" title="${esc(s.path)}">${esc(s.name)}</span>
        ${roleSelectHtml(s.structureRole, `data-act="role-source" data-id="${s.id}" title="${T('素材分类（组片用）')}"`)}
        <span class="muted">${T('已分析')} · ${s.total} ${T('候选')}</span>
        <button class="btn tiny" data-act="remove-source" data-id="${s.id}" title="${T('删除素材库')}">${ic('x', 13)}</button>
      </div>`).join('');
    wrap.innerHTML = staged + analyzed;
  }
  updateClipAnalyzeState();
}

function collectClipCfg() {
  const num = (id, dft) => {
    const v = Number($(id).value);
    return Number.isFinite(v) ? v : dft;
  };
  return {
    modelId: $('#clip-model').value,
    language: $('#clip-lang').value,
    minDuration: num('#clip-min', 12),
    maxDuration: num('#clip-max', 90),
    targetDuration: num('#clip-target', 35),
    maxCandidates: num('#clip-maxc', 20),
    minScore: num('#clip-minscore', 45),
    autoApprove: num('#clip-auto', 0),
    leadPad: num('#clip-lead', 0.3),
    trailPad: num('#clip-trail', 0.5),
    requireSku: $('#clip-require-sku').checked,
    positiveWords: $('#clip-words-pos').value,
    ctaWords: $('#clip-words-cta').value,
    negativeWords: $('#clip-words-neg').value,
    burnSubtitles: $('#clip-burn-out').checked,
    fontSize: num('#clip-fontsize', 18),
    marginV: num('#clip-marginv', 64),
    subtitleColor: ($('#clip-subcolor .clip-swatch.sel') || {}).dataset?.color || 'white',
    polishStyle: $('#clip-polish').checked,
    bgmVolume: Math.min(0.6, Math.max(0, num('#clip-bgmvol', 50) / 100)),
    styleTemplate: ($('#clip-style-tpl .style-chip.sel') || {}).dataset?.id || state.clips.styleTemplate || 'vital-sale',
    visualCheck: $('#clip-visualcheck').checked,
    coverArt: $('#clip-coverart').checked,
    funnyQuotes: $('#clip-quotes').value,
    subtitleFixes: $('#clip-fixes').value,
    targetShort: num('#clip-targetshort', 50),
    dedupeFx: $('#clip-dedupefx').checked,
    insertShots: $('#clip-insertshots').checked,
    shotsDir: state.clips.shotsDir || '',
    shotKeywords: $('#clip-shotwords').value
  };
}

function fillClipCfgForm(cfg) {
  const set = (id, v) => { if ($(id) && v !== undefined) $(id).value = v; };
  set('#clip-lang', cfg.language);
  set('#clip-min', cfg.minDuration);
  set('#clip-max', cfg.maxDuration);
  set('#clip-target', cfg.targetDuration);
  set('#clip-maxc', cfg.maxCandidates);
  set('#clip-minscore', cfg.minScore);
  set('#clip-auto', cfg.autoApprove);
  set('#clip-lead', cfg.leadPad);
  set('#clip-trail', cfg.trailPad);
  $('#clip-require-sku').checked = !!cfg.requireSku;
  set('#clip-words-pos', cfg.positiveWords);
  set('#clip-words-cta', cfg.ctaWords);
  set('#clip-words-neg', cfg.negativeWords);
  $('#clip-burn-out').checked = cfg.burnSubtitles !== false;
  set('#clip-fontsize', cfg.fontSize);
  set('#clip-marginv', cfg.marginV);
  const swColor = cfg.subtitleColor || 'white';
  $$('#clip-subcolor .clip-swatch').forEach((b) => b.classList.toggle('sel', b.dataset.color === swColor));
  $('#clip-polish').checked = cfg.polishStyle !== false;
  set('#clip-bgmvol', Math.round((cfg.bgmVolume != null ? cfg.bgmVolume : 0.5) * 100));
  renderStyleTemplates(state.clips.styleTemplates || [], cfg.styleTemplate || 'vital-sale');
  $('#clip-visualcheck').checked = cfg.visualCheck !== false;
  $('#clip-coverart').checked = cfg.coverArt !== false;
  set('#clip-quotes', cfg.funnyQuotes);
  set('#clip-fixes', cfg.subtitleFixes);
  set('#clip-targetshort', cfg.targetShort);
  $('#clip-dedupefx').checked = cfg.dedupeFx !== false;
  $('#clip-insertshots').checked = !!cfg.insertShots;
  state.clips.shotsDir = cfg.shotsDir || '';
  updateShotsDirLabel();
  set('#clip-shotwords', cfg.shotKeywords);
}

/* 爆款风格模版：列表渲染 + 选中应用（点模版 = 一套字幕/贴片/滤镜/BGM 风格整体生效） */
function renderStyleTemplates(list, selectedId) {
  const host = $('#clip-style-tpl');
  if (!host) return;
  state.clips.styleTemplates = list || [];
  host.innerHTML = (list || []).map((t) => (
    `<button type="button" class="style-chip${t.id === selectedId ? ' sel' : ''}" data-id="${t.id}">` +
    `<span class="style-chip-name"><i class="style-chip-dot" style="background:${t.accent || '#FFE33A'}"></i>${t.name}</span>` +
    `<span class="style-chip-desc">${t.desc || ''}</span></button>`
  )).join('');
}

function applyStyleTemplate(id) {
  const t = (state.clips.styleTemplates || []).find((x) => x.id === id);
  if (!t) return;
  state.clips.styleTemplate = id;
  $$('#clip-style-tpl .style-chip').forEach((b) => b.classList.toggle('sel', b.dataset.id === id));
  const sub = t.subtitle || {};
  if (sub.color) $$('#clip-subcolor .clip-swatch').forEach((b) => b.classList.toggle('sel', b.dataset.color === sub.color));
  const set = (sid, v) => { if ($(sid) && v !== undefined && v !== null) $(sid).value = v; };
  set('#clip-fontsize', sub.fontSize);
  set('#clip-marginv', sub.marginV);
  if (t.bgmVolume != null) set('#clip-bgmvol', Math.round(t.bgmVolume * 100));
  $('#clip-polish').checked = true;
}

function updateShotsDirLabel() {
  const el = $('#clip-shots-dir-name');
  if (el) el.textContent = state.clips.shotsDir || T('未选择');
}

async function clipAddFiles(list) {
  list.forEach((f) => {
    if (f && f.path && !state.clips.files.some((x) => x.path === f.path)) state.clips.files.push(f);
  });
  renderClipFiles();
}

/* ---------------- 商品库 ---------------- */
function renderSkus() {
  const wrap = $('#clip-sku-list');
  const rows = state.clips.skus;
  $('#clip-sku-count').textContent = T('{0} 个商品', rows.length);
  if (!rows.length) {
    wrap.innerHTML = `<div class="clip-empty" style="padding:14px"><span>${ic('tags', 18)}</span><span>${T('商品库为空：点「添加商品」或导入 CSV，识别到商品名/别名时会自动关联片段。')}</span></div>`;
    return;
  }
  wrap.innerHTML = `<div class="clip-sku-row clip-sku-head"><span>${T('商品名称')}</span><span>${T('价格')}</span><span>${T('别名（; 分隔）')}</span><span></span></div>` +
    rows.map((s, i) => `
      <div class="clip-sku-row" data-i="${i}">
        <input type="text" data-field="name" value="${esc(s.name)}" placeholder="${T('商品名称')}" />
        <input type="text" data-field="price" value="${esc(s.price)}" placeholder="29.9" />
        <input type="text" data-field="aliases" value="${esc((s.aliases || []).join(';'))}" placeholder="${T('剪刀;不锈钢剪')}" />
        <button class="btn tiny" data-act="sku-del">${ic('x', 13)}</button>
      </div>`).join('');
}

async function persistSkusFromTable() {
  const rows = $$('#clip-sku-list .clip-sku-row[data-i]').map((row) => ({
    id: (state.clips.skus[Number(row.dataset.i)] || {}).id,
    name: row.querySelector('[data-field="name"]').value.trim(),
    price: row.querySelector('[data-field="price"]').value.trim(),
    aliases: row.querySelector('[data-field="aliases"]').value
  }));
  state.clips.skus = await api.clips.saveSkus(rows);
  renderSkus();
}

/* ---------------- 素材库 ---------------- */
async function loadClipSources() {
  state.clips.sources = await api.clips.list();
  renderClipFiles();
  updateClipAnalyzeState();
}

/* ---------------- 分析 / 导出 ---------------- */
/** 批量分析。返回是否成功（取消/失败返回 false，供「一键生成」判断能否继续组片）。 */
async function clipAnalyze() {
  let files = state.clips.files.slice();
  if (!files.length && state.clips.sources.length) {
    files = state.clips.sources.map((s) => ({ path: s.path, name: s.name, size: s.size }));
  }
  if (!files.length) { toast(T('请先添加素材文件'), 'err'); return false; }
  const opts = collectClipCfg();
  state.clips.cfg = await api.clips.saveConfig(opts);
  state.clips.busy = 'analyze';
  $('#clip-analyze').disabled = true;
  $('#clip-cancel-analyze').classList.remove('hidden');
  $('#clip-progress').classList.remove('hidden');
  $('#clip-progress-bar').style.width = '0%';
  try {
    await api.clips.analyze(files, opts);
    state.clips.files = [];
    renderClipFiles();
    await loadClipSources();
    toast(T('批量分析完成'), 'ok');
    return true;
  } catch (e) {
    const msg = cleanIpcError(e);
    if (msg === '已取消') toast(T('任务已取消'), 'info');
    else toast(T('分析失败：{0}', msg), 'err');
    return false;
  } finally {
    state.clips.busy = null;
    $('#clip-cancel-analyze').classList.add('hidden');
    $('#clip-progress-label').textContent = '';
    $('#clip-progress-time').textContent = '';
    $('#clip-progress-hint').textContent = '';
    $('#clip-progress-bar').classList.remove('meter-pulse');
    updateClipAnalyzeState();
  }
}

async function clipExport(composeMode = false) {
  // 一键生成：列表里还有没分析过的素材时先自动分析，否则组片引擎拿不到片段，
  // 用户点下去只会收到「组片失败」——先分析再组片才符合「一键」预期。
  if (composeMode && state.clips.files.length) {
    if (!(await clipAnalyze())) return;
  }
  const opts = collectClipCfg();
  opts.batchName = $('#clip-batch-name').value.trim();
  if (composeMode) opts.compose = true;
  state.clips.busy = 'render';
  $('#clip-export').disabled = true;
  const composeBtn = $('#clip-compose');
  if (composeBtn) composeBtn.disabled = true;
  $('#clip-export-cancel').classList.remove('hidden');
  $('#clip-export-progress').classList.remove('hidden');
  $('#clip-export-bar').style.width = '0%';
  try {
    const res = await api.clips.render(opts);
    state.clips.exportDir = res.dir;
    $('#clip-reveal-dir').disabled = false;
    await loadClipSources();
    toast(composeMode ? T('组片完成：已拼出 {0} 条带货短视频', res.count) : T('已导出 {0} 条片段', res.count), 'ok');
    api.fs.reveal(res.dir);
  } catch (e) {
    const msg = cleanIpcError(e);
    if (msg === '已取消') toast(T('任务已取消'), 'info');
    else toast(T('导出失败：{0}', msg), 'err');
  } finally {
    state.clips.busy = null;
    $('#clip-export-cancel').classList.add('hidden');
    if (composeBtn) composeBtn.disabled = false;
    $('#clip-export').disabled = false;
  }
}

async function initClips() {
  if (state.clips.inited) return;
  state.clips.inited = true;
  const [cfg, skus, tpls] = await Promise.all([
    api.clips.getConfig(), api.clips.getSkus(), api.clips.getStyleTemplates()
  ]);
  state.clips.cfg = cfg;
  state.clips.skus = skus;
  state.clips.styleTemplates = tpls || [];
  fillClipCfgForm(cfg);
  renderSkus();
  renderClipFiles();
  await loadClipSources();
}

function bindClips() {
  api.clips.onProgress((p) => {
    const pct = Math.round(p.percent || 0) + '%';
    if (state.clips.busy === 'analyze') {
      $('#clip-progress-label').textContent = `${p.name ? p.name + ' · ' : ''}${p.stage || ''}${p.total ? `（${p.index}/${p.total}）` : ''}`;
      $('#clip-progress-pct').textContent = pct;
      const bar = $('#clip-progress-bar');
      bar.style.width = pct;
      // ASR 阶段（8%-86%）进度可能长时间不动（30s 一个识别窗口）：显示耗时/预计剩余并加脉冲动画
      const inAsr = /语音识别/.test(p.stage || '');
      bar.classList.toggle('meter-pulse', inAsr);
      const timeEl = $('#clip-progress-time');
      if (inAsr && Number.isFinite(p.asrElapsed)) {
        const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
        timeEl.textContent = p.asrEta > 0
          ? T('已用 {0} · 预计剩余 {1}', fmt(p.asrElapsed), fmt(p.asrEta))
          : T('已用 {0}', fmt(p.asrElapsed));
      } else if (!inAsr) {
        timeEl.textContent = '';
      }
      $('#clip-progress-hint').textContent = inAsr && p.hint === 'longAsr'
        ? T('长视频首次本地识别需要数分钟，请耐心等待；完成后再次分析将直接命中缓存。') : '';
    } else if (state.clips.busy === 'render') {
      $('#clip-export-label').textContent = `${p.name || ''} ${p.stage || ''}`;
      $('#clip-export-pct').textContent = pct;
      $('#clip-export-bar').style.width = pct;
    }
  });

  $('#clip-pick').onclick = async () => clipAddFiles(await api.clips.pickFiles());
  $('#clip-scan').onclick = async () => {
    const list = await api.clips.scanDir();
    await clipAddFiles(list);
    if (list.length) toast(T('已扫描到 {0} 个视频', list.length), 'ok');
  };
  // 结构化素材导入：选文件夹后按角色标记，随分析一起入库
  [['#clip-pick-hook', 'hook'], ['#clip-pick-intro', 'intro'], ['#clip-pick-price', 'price']].forEach(([selId, role]) => {
    $(selId).onclick = async () => {
      const r = await api.clips.pickStructureFolder(role);
      const list = r.files || [];
      list.forEach((f) => {
        if (f && f.path && !state.clips.files.some((x) => x.path === f.path)) state.clips.files.push(f);
      });
      renderClipFiles();
      if (list.length) toast(T('已加入 {0} 个「{1}」素材', list.length, T(ROLE_BADGE[role])), 'ok');
    };
  });
  $('#clip-goto-engine').onclick = () => switchView('engine');
  $('#clip-clear').onclick = () => { state.clips.files = []; renderClipFiles(); };
  $('#clip-model').onchange = updateClipAnalyzeState;
  $('#clip-analyze').onclick = () => clipAnalyze();
  $('#clip-cancel-analyze').onclick = () => api.clips.cancel();

  $('#clip-files').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    if (b.dataset.act === 'remove-file') {
      state.clips.files.splice(Number(b.dataset.i), 1);
      renderClipFiles();
    }
    if (b.dataset.act === 'remove-source') {
      await api.clips.remove(b.dataset.id);
      await loadClipSources();
      toast(T('素材库已删除'), 'ok');
    }
  });

  // 素材卡上的结构分类（组片取料依据）：未分析素材只记标记，已分析素材改分类会按新角色重算候选
  $('#clip-files').addEventListener('change', async (e) => {
    const sel = e.target.closest('select[data-act]');
    if (!sel) return;
    const role = sel.value || null;
    if (sel.dataset.act === 'role-file') {
      const f = state.clips.files[Number(sel.dataset.i)];
      if (f) f.role = role;
      return;
    }
    if (sel.dataset.act === 'role-source') {
      sel.disabled = true;
      try {
        await api.clips.setSourceRole(sel.dataset.id, role);
        await loadClipSources();
        toast(T('素材分类已更新，候选已按新角色重算'), 'ok');
      } catch (err) {
        toast(T('更新分类失败：{0}', cleanIpcError(err)), 'err');
        renderClipFiles();
      }
    }
  });

  $('#clip-save-rules').onclick = async () => {
    state.clips.cfg = await api.clips.saveConfig(collectClipCfg());
    toast(T('规则已保存'), 'ok');
  };

  $('#clip-sku-add').onclick = async () => {
    state.clips.skus.push({ id: '', name: '', price: '', aliases: [] });
    renderSkus();
    const rows = $$('#clip-sku-list .clip-sku-row[data-i]');
    if (rows.length) rows[rows.length - 1].querySelector('[data-field="name"]').focus();
  };
  $('#clip-sku-list').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    if (b.dataset.act === 'sku-del') {
      const row = b.closest('.clip-sku-row[data-i]');
      state.clips.skus.splice(Number(row.dataset.i), 1);
      state.clips.skus = await api.clips.saveSkus(state.clips.skus);
      renderSkus();
    }
  });
  $('#clip-sku-list').addEventListener('change', persistSkusFromTable);
  $('#clip-sku-csv').onclick = async () => {
    const r = await api.clips.importCsv();
    if (r) { state.clips.skus = await api.clips.getSkus(); renderSkus(); toast(T('已导入 {0} 个，共 {1} 个商品', r.added, r.total), 'ok'); }
  };
  $('#clip-sku-export').onclick = async () => {
    const p = await api.clips.exportCsv();
    if (p) toast(T('CSV 已导出'), 'ok');
  };

  $('#clip-subcolor').addEventListener('click', (e) => {
    const b = e.target.closest('.clip-swatch');
    if (!b) return;
    $$('#clip-subcolor .clip-swatch').forEach((x) => x.classList.toggle('sel', x === b));
  });

  $('#clip-style-tpl').addEventListener('click', (e) => {
    const b = e.target.closest('.style-chip');
    if (!b) return;
    applyStyleTemplate(b.dataset.id);
  });

  $('#clip-export').onclick = () => clipExport(false);
  $('#clip-compose').onclick = () => clipExport(true);
  $('#clip-shots-dir').onclick = async () => {
    const r = await api.clips.pickShotsDir();
    if (r) {
      state.clips.shotsDir = r;
      updateShotsDirLabel();
      $('#clip-insertshots').checked = true;
    }
  };
  $('#clip-export-cancel').onclick = () => api.clips.cancel();
  $('#clip-reveal-dir').onclick = () => state.clips.exportDir && api.fs.reveal(state.clips.exportDir);
}

/* AI 任务进度统一分发 */
function bindAiProgress() {
  api.ai.onProgress((p) => {
    const pct = Math.round(p.percent || 0) + '%';
    if (state.aiTask === 'sub') {
      $('#sub-progress-label').textContent = p.stage || '';
      $('#sub-progress-pct').textContent = pct;
      $('#sub-progress-bar').style.width = pct;
    } else if (state.aiTask === 'burn') {
      $('#sub-burn-label').textContent = p.stage || '';
      $('#sub-burn-pct').textContent = pct;
      $('#sub-burn-bar').style.width = pct;
    } else if (state.aiTask === 'enh') {
      $('#enh-progress-label').textContent = p.stage || '';
      $('#enh-progress-pct').textContent = pct;
      $('#enh-progress-bar').style.width = pct;
      if (p.totalFrames) $('#enh-frames').textContent = `${p.frames || 0} / ${p.totalFrames} 帧`;
    } else if (state.aiTask === 'lab') {
      $('#lab-hint').textContent = `${p.stage || '处理中'} ${pct}`;
    }
  });
  api.hub.onProgress((p) => setHubProgress(p));
}

/* ---------------- TikTok 梗图贴纸 ---------------- */
const STK_MAX = 4;

function stkSelectedIds() {
  return Array.from(state.stkPicked || []);
}

function stkTemplateById(id) {
  return (state.stkTemplates || []).find((t) => t.id === id);
}

async function initStickers() {
  if (state.stkInited) return;
  state.stkInited = true;
  try {
    state.stkTemplates = await api.stickers.templates();
  } catch (_) {
    state.stkTemplates = [];
  }
  // 默认勾选前 3 套（既通用又有梗的组合）
  state.stkPicked = new Set((state.stkTemplates || []).slice(0, 3).map((t) => t.id));
  renderStkTemplates();
  renderStkPresets();
  renderStkResults();
  updateStkGenerateState();
}

function renderStkTemplates() {
  const box = $('#stk-templates');
  if (!box) return;
  box.innerHTML = (state.stkTemplates || [])
    .map((t) => {
      const on = state.stkPicked.has(t.id) ? ' on' : '';
      return `<div class="panel-item${on}" data-tpl="${esc(t.id)}">
        <span class="pi-ic" data-ic="${esc(t.icon || 'sticker')}" data-size="16"></span>
        <div><div class="pi-t">${esc(T(t.name))}</div><div class="pi-d">${esc(T(t.tip))}</div></div>
      </div>`;
    })
    .join('');
  hydrateIcons(box);
}

function renderStkPresets() {
  const box = $('#stk-presets');
  if (!box) return;
  const pool = [];
  stkSelectedIds().forEach((id) => {
    const t = stkTemplateById(id);
    if (t) (t.captions || []).forEach((c) => { if (!pool.includes(c)) pool.push(c); });
  });
  if (!pool.length) {
    (state.stkTemplates || []).slice(0, 3).forEach((t) => (t.captions || []).forEach((c) => { if (!pool.includes(c)) pool.push(c); }));
  }
  box.innerHTML = pool
    .slice(0, 12)
    .map((c) => `<button class="btn tiny ghost" data-cap="${esc(T(c))}">${esc(T(c))}</button>`)
    .join('');
}

function updateStkGenerateState() {
  const has = !!state.stkFile;
  const n = stkSelectedIds().length;
  $('#stk-generate').disabled = !has || !n || state.stkBusy;
  $('#stk-share-all').disabled = state.stkBusy || !(state.stkResults || []).some((r) => r.ok);
  // 生成期间的状态交给进度区（阶段文案 + 百分比），这里不再重复「请稍候」这类无信息量文案
  if (state.stkBusy) $('#stk-hint').textContent = '';
  else if (!has) $('#stk-hint').textContent = T('请先导入图片或视频');
  else if (!n) $('#stk-hint').textContent = T('请至少选择一套梗图模板');
  else $('#stk-hint').textContent = T('已选 {0} 套模板，点击生成', n);
}

function applyStkFile(f) {
  if (!f || !f.path) return;
  state.stkFile = f;
  state.stkResults = [];
  $('#stk-name').textContent = `${f.name} · ${fmtBytes(f.size)}`;
  const img = $('#stk-image');
  const vid = $('#stk-video');
  const url = toFileUrl(f.path);
  if (f.kind === 'image') {
    img.src = url;
    img.classList.remove('hidden');
    vid.classList.add('hidden');
    vid.removeAttribute('src');
    vid.load();
  } else {
    vid.src = url;
    vid.classList.remove('hidden');
    img.classList.add('hidden');
    img.removeAttribute('src');
    vid.load();
  }
  const drop = $('#stk-drop');
  if (drop) drop.classList.add('hidden');
  $('#stk-reveal').disabled = true;
  renderStkResults();
  updateStkGenerateState();
}

async function stkPick() {
  try {
    const f = await api.stickers.pick();
    if (!f) return;
    applyStkFile(f);
    toast(T('已导入 {0}', f.name), 'ok');
  } catch (e) {
    toast(T('导入失败：{0}', cleanIpcError(e)), 'err');
  }
}

async function stkOpenPath(p) {
  try {
    const f = await api.stickers.openPath(p);
    if (f) {
      applyStkFile(f);
      toast(T('已导入 {0}', f.name), 'ok');
    }
  } catch (e) {
    toast(T('导入失败：{0}', cleanIpcError(e)), 'err');
  }
}

function renderStkResults() {
  const box = $('#stk-results');
  if (!box) return;
  const items = state.stkResults || [];
  const count = $('#stk-count');
  if (count) count.textContent = String(items.filter((x) => x.ok).length);
  if (!items.length) {
    box.innerHTML = `<div class="stk-empty muted">${esc(T('还没有生成贴纸，导入素材并选择模板后点击「一键生成梗图贴纸」'))}</div>`;
    return;
  }
  box.innerHTML = items
    .map((r, i) => {
      if (r.pending) {
        return `<div class="stk-item pending" data-stk-pend="${esc(r.id)}">
          <div class="stk-skel"></div>
          <div class="stk-tpl"><span>${esc(T(r.name))}</span><span class="pill square">GIF</span></div>
          <div class="stk-state"><span class="dot"></span><span data-stk-state>${esc(r.stateText || T('排队中…'))}</span></div>
        </div>`;
      }
      if (!r.ok) {
        return `<div class="stk-item err">
          <div class="stk-tpl"><span>${esc(T(r.name))}</span></div>
          <div class="stk-cap">${esc(r.error || T('生成失败'))}</div>
        </div>`;
      }
      return `<div class="stk-item">
        <img class="stk-thumb" src="${toFileUrl(r.file)}" alt="${esc(r.caption)}" loading="lazy" />
        <div class="stk-tpl"><span>${esc(T(r.name))}</span><span class="pill square">GIF</span></div>
        <div class="stk-cap">${esc(r.caption)}</div>
        <div class="stk-acts">
          <button class="btn tiny" data-stk-save="${i}"><span data-ic="save" data-size="13"></span>${esc(T('保存'))}</button>
          <button class="btn tiny primary" data-stk-share="${i}"><span data-ic="share" data-size="13"></span>${esc(T('分享'))}</button>
        </div>
      </div>`;
    })
    .join('');
  hydrateIcons(box);
}

/* ---------------- 生成进度 ----------------
   引擎按「归一化 15% + 每模板均分 85%」上报进度，模板内部再细分到帧。
   这里把上报值做平滑推进（显示值只会单调前进，且不越过当前阶段的终点），
   避免进度条出现「停住 → 突然跳到下一格」的观感。 */
function stkProgressStart(ids) {
  state.stkProgress = { shown: 0, target: 0, ceil: 15, done: false };
  const wrap = $('#stk-meter-wrap');
  if (wrap) wrap.classList.remove('hidden', 'idle');
  const box = $('#stk-progress');
  if (box) box.classList.remove('hidden');
  const stage = $('#stk-stage');
  if (stage) stage.textContent = T('正在准备素材…');
  stkProgressPaint();
  if (state.stkTick) clearInterval(state.stkTick);
  state.stkTick = setInterval(() => {
    const s = state.stkProgress;
    if (!s) return;
    // 未收到新上报时按缓动向当前阶段终点逼近，真值到达后再抬高上限
    const cap = s.done ? 100 : Math.max(s.target, s.ceil - 1);
    if (s.shown < cap) s.shown = Math.min(cap, s.shown + Math.max(0.4, (cap - s.shown) * 0.16));
    stkProgressPaint();
  }, 100);
}

function stkProgressPaint() {
  const s = state.stkProgress || { shown: 0 };
  const v = Math.max(0, Math.min(100, s.shown));
  const bar = $('#stk-meter');
  if (bar) bar.style.width = `${v.toFixed(1)}%`;
  const pct = $('#stk-pct');
  if (pct) pct.textContent = `${Math.round(v)}%`;
}

function stkProgressStop() {
  if (state.stkTick) clearInterval(state.stkTick);
  state.stkTick = null;
  state.stkProgress = null;
  const wrap = $('#stk-meter-wrap');
  if (wrap) wrap.classList.add('hidden');
  const box = $('#stk-progress');
  if (box) box.classList.add('hidden');
}

function stkApplyProgress(p) {
  const s = state.stkProgress;
  if (!s || !p) return;
  if (typeof p.pct === 'number') {
    s.target = Math.max(s.target, p.pct);
    s.shown = Math.max(s.shown, Math.min(p.pct, 99));
  }
  if (p.stage === 'base') s.ceil = Math.max(s.ceil, 15);
  if ((p.stage === 'start' || p.stage === 'render' || p.stage === 'item-done') && p.total) {
    s.ceil = Math.max(s.ceil, 15 + (85 / p.total) * p.index);
  }
  if (p.stage === 'done') { s.done = true; s.shown = 100; }

  const stage = $('#stk-stage');
  if (stage) {
    const tpl = p.id ? stkTemplateById(p.id) : null;
    const name = tpl ? T(tpl.name) : '';
    if (p.stage === 'base') stage.textContent = T('正在归一化素材…');
    else if (p.stage === 'start') stage.textContent = T('正在生成 {0}（{1}/{2}）', name, p.index, p.total);
    else if (p.stage === 'render') {
      stage.textContent = T('正在生成 {0}（{1}/{2}）', name, p.index, p.total);
      const cell = document.querySelector(`[data-stk-pend="${p.id}"] [data-stk-state]`);
      if (cell) cell.textContent = T('压花字并压缩中 {0}%', Math.round((p.frac || 0) * 100));
    } else if (p.stage === 'item-done') {
      const cell = document.querySelector(`[data-stk-pend="${p.id}"] [data-stk-state]`);
      if (cell) cell.textContent = T('已完成');
    } else if (p.stage === 'done') stage.textContent = T('全部完成');
  }
  stkProgressPaint();
}

async function stkGenerate() {
  if (!state.stkFile || state.stkBusy) return;
  const ids = stkSelectedIds();
  if (!ids.length) { toast(T('请至少选择一套梗图模板'), 'err'); return; }
  state.stkBusy = true;
  // 先按已选模板铺出占位卡，生成过程中逐张变成真结果，让等待有明确对象
  state.stkResults = ids.map((id) => {
    const t = stkTemplateById(id) || {};
    return { id, name: t.name || id, pending: true, stateText: T('排队中…') };
  });
  renderStkResults();
  $('#stk-cancel').classList.remove('hidden');
  stkProgressStart(ids);
  updateStkGenerateState();
  try {
    const typed = ($('#stk-caption').value || '').trim();
    // 未填写自定义文案时，各模板使用自身的默认有梗台词，并按当前界面语言本地化
    const captions = {};
    ids.forEach((id) => {
      const t = stkTemplateById(id) || {};
      captions[id] = T((t.captions || [])[0] || '');
    });
    const res = await api.stickers.generate({
      input: state.stkFile.path,
      templates: ids,
      caption: typed ? T(typed) : '',
      captions
    });
    state.stkResults = res.items || [];
    if (state.stkResults.some((r) => r.ok)) {
      toast(T('已生成 {0} 张贴纸', state.stkResults.filter((r) => r.ok).length), 'ok');
    } else {
      toast(T('生成失败，可更换素材或模板重试'), 'err');
    }
  } catch (e) {
    toast(T('生成失败：{0}', cleanIpcError(e)), 'err');
  } finally {
    state.stkBusy = false;
    $('#stk-cancel').classList.add('hidden');
    stkProgressStop();
    renderStkResults();
    updateStkGenerateState();
  }
}

async function stkSave(idx) {
  const r = (state.stkResults || [])[idx];
  if (!r || !r.ok) return;
  try {
    const name = String(r.file).split('/').pop();
    const res = await api.stickers.save({ src: r.file, name });
    if (res && res.saved) toast(T('已保存到 {0}', res.saved), 'ok');
  } catch (e) {
    toast(T('保存失败：{0}', cleanIpcError(e)), 'err');
  }
}

function stkShareToast(opened) {
  if (opened === 'app') return T('已唤起 TikTok 并复制文案，把 GIF 拖进好友聊天即可发送');
  if (opened === 'web') return T('已打开 TikTok 网页版私信并复制文案，上传 GIF 即可发送');
  return T('文案已复制，GIF 已在文件管理器中高亮，拖进 TikTok 好友聊天即可发送');
}

async function stkShare(idx) {
  const r = (state.stkResults || [])[idx];
  if (!r || !r.ok) return;
  try {
    const res = await api.stickers.share({ file: r.file, caption: r.caption });
    toast(stkShareToast(res && res.opened), 'ok');
  } catch (e) {
    toast(T('分享失败：{0}', cleanIpcError(e)), 'err');
  }
}

async function stkShareAll() {
  const ok = (state.stkResults || []).filter((r) => r.ok);
  if (!ok.length) return;
  try {
    const res = await api.stickers.share({ file: ok[0].file, caption: ok[0].caption });
    toast(`${stkShareToast(res && res.opened)} · ${T('已分享 {0} 张贴纸到 TikTok 好友，文件已保存在同一文件夹', ok.length)}`, 'ok');
  } catch (e) {
    toast(T('分享失败：{0}', cleanIpcError(e)), 'err');
  }
}

function bindStickers() {
  const pick = $('#stk-pick');
  if (!pick) return;
  pick.onclick = stkPick;
  $('#stk-pick-2').onclick = (e) => { e.stopPropagation(); stkPick(); };
  $('#stk-drop').onclick = stkPick;
  $('#stk-generate').onclick = stkGenerate;
  $('#stk-cancel').onclick = async () => { await api.stickers.cancel(); toast(T('已停止生成'), 'info'); };
  $('#stk-reveal').onclick = () => {
    const r = (state.stkResults || []).find((x) => x.ok);
    if (r) api.fs.reveal(r.file);
  };
  $('#stk-share-all').onclick = stkShareAll;

  $('#stk-templates').addEventListener('click', (e) => {
    const el = e.target.closest('[data-tpl]');
    if (!el) return;
    const id = el.dataset.tpl;
    if (state.stkPicked.has(id)) state.stkPicked.delete(id);
    else if (state.stkPicked.size >= STK_MAX) { toast(T('最多选择 {0} 套模板', STK_MAX), 'info'); return; }
    else state.stkPicked.add(id);
    renderStkTemplates();
    renderStkPresets();
    updateStkGenerateState();
  });

  $('#stk-presets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cap]');
    if (b) $('#stk-caption').value = b.dataset.cap;
  });

  $('#stk-results').addEventListener('click', (e) => {
    const s = e.target.closest('[data-stk-share]');
    if (s) { stkShare(Number(s.dataset.stkShare)); return; }
    const v = e.target.closest('[data-stk-save]');
    if (v) stkSave(Number(v.dataset.stkSave));
  });

  // 拖拽导入（与去水印实验室同一套 webUtils 路径还原逻辑）
  const preview = $('#stk-preview');
  const drop = $('#stk-drop');
  ['dragenter', 'dragover'].forEach((ev) =>
    preview.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      drop.classList.add('over');
    })
  );
  preview.addEventListener('dragleave', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
  });
  preview.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    drop.classList.remove('over');
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!file) return;
    let p = '';
    try { p = api.fs.pathForFile(file) || ''; } catch (_) { p = ''; }
    if (!p) p = file.path || '';
    if (!p) { toast(T('无法读取文件路径，请改用「导入图片 / 视频」按钮选择'), 'err'); return; }
    await stkOpenPath(p);
  });

  api.stickers.onProgress((p) => stkApplyProgress(p));
}

/* ---------------- account / auth ---------------- */
function cleanIpcError(e) {
  const msg = e && e.message ? String(e.message) : '';
  return msg.replace(/^Error invoking remote method '[^']+':\s*/, '') || '操作失败，请重试';
}

/** 依据登录态刷新标题栏账号区与登录门禁。 */
function renderAccount(session) {
  state.session = session || null;
  const loggedIn = !!state.session;
  const name = loggedIn ? state.session.name || state.session.email || '已登录' : '未登录';
  const mail = loggedIn ? state.session.email || '—' : '—';

  const gate = $('#auth-gate');
  if (gate) gate.classList.toggle('hidden', loggedIn);
  $('#account').classList.toggle('logged-in', loggedIn);
  $('#account-name').textContent = name;
  $('#account-menu-name').textContent = name;
  $('#account-menu-mail').textContent = mail;
  $('#account-menu-signin').classList.toggle('hidden', loggedIn);
  $('#account-menu-logout').classList.toggle('hidden', !loggedIn);
  $('#account').classList.remove('open');
}

async function initAuth() {
  const btn = $('#auth-gate-login');
  try {
    const session = await api.auth.getSession();
    renderAccount(session);
    $('#auth-gate-status').textContent = session ? '' : '尚未登录，请点击下方按钮完成登录或注册。';
  } catch (e) {
    $('#auth-gate-status').textContent = cleanIpcError(e);
  } finally {
    if (btn) btn.disabled = false;
  }
  api.auth.onChanged((s) => renderAccount(s));
}

/** 打开系统浏览器完成登录；网页登录成功回跳后 Promise 才 resolve。 */
async function doLogin() {
  const status = $('#auth-gate-status');
  const btn = $('#auth-gate-login');
  if (btn.disabled) return;
  btn.disabled = true;
  if (status) status.textContent = '已打开浏览器，请在网页中完成登录，完成后会自动返回本客户端…';
  try {
    const session = await api.auth.login();
    renderAccount(session);
    toast(T('已登录：{0}', session.email || session.name || ''));
  } catch (e) {
    const msg = cleanIpcError(e);
    if (status) status.textContent = msg;
    toast(msg, 'err');
  } finally {
    btn.disabled = false;
  }
}

/* ---------------- wire events ---------------- */
function wireUi() {
  // 语言切换后重绘 JS 生成的文案（T() 产出的内容无法被 DOM 词表反向翻译）
  document.addEventListener('tokpure:lang', () => {
    if (state.settings) updateProxySummary();
    renderFfmpegLabels();
    renderQueue();
    if (state.libraryFiles) renderLibrary();
    if (state.clips && state.clips.inited) {
      renderSkus();
      renderClipFiles();
      loadClipSources();
    }
    if (state.stkInited) {
      renderStkTemplates();
      renderStkPresets();
      renderStkResults();
      updateStkGenerateState();
    }
  });

  // window controls
  $('#win-close').onclick = () => api.win.close();
  $('#win-min').onclick = () => api.win.minimize();
  $('#win-max').onclick = () => api.win.maximize();

  // account
  $('#account-btn').onclick = (e) => {
    e.stopPropagation();
    $('#account').classList.toggle('open');
  };
  document.addEventListener('click', () => $('#account').classList.remove('open'));
  $('#account-menu-signin').onclick = () => doLogin();
  $('#account-menu-web').onclick = () => api.auth.openWeb();
  $('#account-menu-logout').onclick = async () => {
    await api.auth.logout();
    renderAccount(null);
    $('#auth-gate-status').textContent = '已退出登录。';
    toast('已退出登录', 'info');
  };
  $('#auth-gate-login').onclick = () => doLogin();
  $('#auth-gate-web').onclick = () => api.auth.openWeb();

  // nav
  $('#nav').addEventListener('click', (e) => {
    const item = e.target.closest('.nav-item');
    if (item) switchView(item.dataset.view);
  });
  initSidebar();
  $('#btn-goto-settings').onclick = () => switchView('network');
  $('#btn-open-folder').onclick = () => api.fs.openFolder();
  $('#btn-open-library').onclick = () => switchView('library');
  $('#btn-clear-completed').onclick = async () => { await api.downloads.clearCompleted(); };

  // clipboard toggle
  $('#clip-sniff-toggle').onclick = async () => {
    state.clipSniff = !state.clipSniff;
    $('#clip-sniff-toggle').classList.toggle('on', state.clipSniff);
    await api.settings.save({ clipboardSniff: state.clipSniff });
  };
  $('#btn-dismiss-clip').onclick = () => $('#clip-banner').classList.add('hidden');
  $('#btn-fill-clip').onclick = () => {
    $('#url-input').value = $('#clip-url').textContent;
    $('#clip-banner').classList.add('hidden');
    doParse();
  };

  // download
  $('#btn-parse').onclick = () => doParse();
  $('#url-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') doParse(); });
  $('#btn-paste').onclick = async () => {
    const t = await api.clipboard.read();
    if (t) $('#url-input').value = t.trim();
  };
  $('#toggle-batch-mode').onclick = () => {
    state.batchMode = !state.batchMode;
    $('#toggle-batch-mode').classList.toggle('on', state.batchMode);
    toast(state.batchMode ? '已开启批量抓取模式：解析后直接入队' : '已关闭批量抓取模式', 'info');
  };
  $('#btn-change-dir').onclick = async () => {
    const dir = await api.settings.chooseDir();
    if (dir) { state.settings.downloadDir = dir; $('#dl-dir-label').textContent = dir; $('#net-dir').textContent = dir; toast('下载目录已更新', 'ok'); }
  };
  $('#btn-download').onclick = startDownload;
  $('#btn-send-lab').onclick = async () => {
    const done = (state.tasks || []).filter((t) => t.status === 'done' && t.destPath);
    let task = done[0];
    const pid = state.parsed && state.parsed.id;
    if (pid) {
      const matched = done.find((t) => String(t.id || '').includes(pid) || String(t.url || '').includes(pid));
      if (matched) task = matched;
    }
    switchView('lab');
    if (!task) { toast('请先下载视频，再送入去水印实验室', 'info'); return; }
    try {
      const f = await api.lab.openPath(task.destPath);
      if (f) {
        applyLabFile(f);
        toast('已送入去水印实验室，正在识别水印', 'ok');
      }
    } catch (e) {
      toast(T('导入失败：{0}', cleanIpcError(e)), 'err');
    }
  };

  // queue
  $('#q-import').onclick = () => {
    $('#q-textarea').classList.toggle('hidden');
    $('#q-import-actions').classList.toggle('hidden');
    $('#q-textarea').focus();
  };
  $('#q-cancel-import').onclick = () => {
    $('#q-textarea').classList.add('hidden');
    $('#q-import-actions').classList.add('hidden');
  };
  $('#q-add-links').onclick = async () => {
    const lines = $('#q-textarea').value.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) { toast('请输入至少一个链接', 'err'); return; }
    const rule = $('#q-rule').value;
    const opts = { poster: rule === 'nowm_poster', extraction: rule === 'nowm_mp3' };
    for (const l of lines) await api.downloads.add(l, opts);
    $('#q-textarea').value = '';
    $('#q-cancel-import').onclick();
    toast(T('已加入 {0} 个任务', lines.length), 'ok');
  };
  $('#q-sniff').onclick = async () => {
    const t = await api.clipboard.read();
    if (!t) { toast('剪贴板为空', 'err'); return; }
    $('#q-textarea').classList.remove('hidden');
    $('#q-import-actions').classList.remove('hidden');
    $('#q-textarea').value = (($('#q-textarea').value || '') + '\n' + t).trim();
  };
  $('#q-start').onclick = async () => { await api.downloads.resume(); toast('已开始处理队列', 'ok'); };
  $('#q-pause').onclick = async () => { await api.downloads.pause(); toast('队列已暂停', 'info'); };
  $('#q-clear').onclick = async () => { await api.downloads.clearCompleted(); toast('已清除完成/失败任务', 'ok'); };
  $('#q-concurrency').onchange = async (e) => {
    const n = await api.downloads.setConcurrency(Number(e.target.value));
    toast(T('并发限制已设为 {0}', n), 'ok');
  };
  $('#queue-list').addEventListener('click', onTaskAction);
  $('#recent-list').addEventListener('click', onTaskAction);

  // library
  $('#lib-refresh').onclick = () => loadLibrary();
  $('#lib-open').onclick = () => api.fs.openFolder();
  $('#lib-filter').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    $$('#lib-filter button').forEach((x) => x.classList.toggle('on', x === b));
    state.libraryFilter = b.dataset.filter;
    renderLibrary();
  });
  $('#library-list').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-lib]');
    if (!b) return;
    const p = b.dataset.path;
    if (b.dataset.lib === 'open') await api.fs.openPath(p);
    if (b.dataset.lib === 'reveal') await api.fs.reveal(p);
    if (b.dataset.lib === 'delete') {
      const ok = await api.fs.delete(p);
      if (ok) { toast(state.trashLabel, 'ok'); loadLibrary(); }
    }
  });

  // network view
  $('#net-enabled').onclick = () => { $('#net-enabled').classList.toggle('on'); };
  $('#net-auth').onclick = () => {
    $('#net-auth').classList.toggle('on');
    $('#net-auth-fields').classList.toggle('hidden', !$('#net-auth').classList.contains('on'));
  };
  $('#net-protocol').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    $$('#net-protocol button').forEach((x) => x.classList.toggle('on', x === b));
  });
  $('#net-mode').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    $$('#net-mode button').forEach((x) => x.classList.toggle('on', x === b));
    const mode = b.dataset.mode;
    state.proxyMode = mode;
    $('#net-enabled').classList.toggle('on', mode !== 'direct');
    syncManualCardLock();
    updateProxySummary();
    // persist immediately and re-detect, so switching modes takes effect at once
    state.settings = await api.settings.save({ proxy: { mode, enabled: mode !== 'direct' } });
    await refreshProxyInfo();
    if (mode === 'system') {
      const ok = !!state.detectedProxy;
      toast(
        ok
          ? T('已切换为系统代理联动 · {0}:{1}', state.detectedProxy.host, state.detectedProxy.port)
          : '已切换为系统代理联动，但未检测到系统代理',
        ok ? 'ok' : 'err'
      );
    } else if (mode === 'direct') {
      toast('已切换为本地直连（不使用代理）', 'ok');
    } else {
      toast('已切换为内置代理，请填写地址与端口后点击「应用配置」', 'ok');
    }
  });
  $('#net-ua-list').addEventListener('click', (e) => {
    const el = e.target.closest('.ua-option');
    if (!el) return;
    $$('#net-ua-list .ua-option').forEach((x) => x.classList.toggle('on', x === el));
  });
  $('#net-test').onclick = runNetTest;
  $('#net-apply').onclick = applyNetworkSettings;
  $('#net-open-dir').onclick = () => api.fs.openFolder();
  $('#net-reset').onclick = async () => {
    state.settings = await api.settings.reset();
    await loadSettings();
    toast('已恢复默认配置', 'ok');
  };
  $('#net-export').onclick = () => {
    const data = JSON.stringify(state.settings, null, 2);
    navigator.clipboard.writeText(data).then(() => toast('配置 JSON 已复制到剪贴板', 'ok')).catch(() => toast('复制失败', 'err'));
  };

  // lab
  $('#lab-pick').onclick = labPick;
  $('#lab-pick-2').onclick = (e) => { e.stopPropagation(); labPick(); };
  $('#lab-drop').onclick = labPick;
  wireLabDnd();
  $('#lab-export').onclick = labExport;
  $('#lab-reveal').onclick = () => state.labOutput && api.fs.reveal(state.labOutput);
  // 预览解码失败时给出提示（导出走 FFmpeg，不受影响），避免用户误以为「上传失败」
  $('#lab-video').addEventListener('error', () => {
    if (state.labFile) toast('该视频无法在本机预览，但导出仍可正常进行', 'err');
  });
  $('#lab-mode-auto').onclick = () => setLabMode('auto2');
  $('#lab-mode-manual').onclick = () => setLabMode('delogo');
  $('#lab-ai-detect').onclick = () => labDetect(false);
  $('#lab-ai-preview').onclick = labPreview;
  $('#lab-batch').onclick = labBatch;
  $('#lab-algos').addEventListener('click', (e) => {
    const el = e.target.closest('.panel-item');
    if (!el) return;
    const idx = $$('#lab-algos .panel-item').indexOf(el);
    setLabMode(idx === 1 ? 'delogo' : idx === 2 ? 'regions2' : 'auto2');
  });
  $('#lab-original').onchange = (e) => { $('#lab-video').style.filter = e.target.checked ? 'none' : 'saturate(1.05)'; };

  // v2.5 本地 AI
  bindLabRegions();
  bindHub();
  bindSubtitle();
  bindEnhance();
  bindClips();
  bindStickers();
  bindAiProgress();
  api.wm.onProgress((p) => {
    if (state.aiTask !== 'lab') return;
    const prefix = p.total ? `[${p.index + 1}/${p.total}] ` : '';
    const pct = Number(p.percent) > 0 ? ' ' + Math.round(Number(p.percent)) + '%' : '';
    const hint = $('#lab-hint');
    if (hint) hint.textContent = `${prefix}${T(p.stage)}${pct}`;
  });
  api.audio.onProgress((p) => {
    const label = $('#aud-progress-label');
    const pct = $('#aud-progress-pct');
    const bar = $('#aud-progress-bar');
    if (label) label.textContent = T(p.stage);
    if (pct) pct.textContent = `${Math.round(Number(p.percent) || 0)}%`;
    if (bar) bar.style.width = `${Math.min(100, Number(p.percent) || 0)}%`;
  });

  $('#aud-pick').onclick = audioPick;
  $('#aud-pick-2').onclick = audioPick;
  $('#aud-start').onclick = audioStart;
  $('#aud-download').onclick = audioDownload;
  $('#aud-reveal').onclick = audioReveal;
  $('#aud-format').onchange = syncAudioFormat;
  syncAudioFormat();
  wireAudioDnd();
  setEnhEngine('realsr');
  setLabMode('auto2');

  // global keys
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') doParse();
    if ((e.metaKey || e.ctrlKey) && e.key === '1') { switchView('download'); e.preventDefault(); }
    if ((e.metaKey || e.ctrlKey) && e.key === '2') { switchView('lab'); e.preventDefault(); }
    if ((e.metaKey || e.ctrlKey) && e.key === '3') { switchView('queue'); e.preventDefault(); }
    if ((e.metaKey || e.ctrlKey) && e.key === '4') { switchView('library'); e.preventDefault(); }
    if ((e.metaKey || e.ctrlKey) && e.key === '5') { switchView('network'); e.preventDefault(); }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
      setSidebarCollapsed(!$('#sidebar').classList.contains('collapsed'));
      e.preventDefault();
    }
  });
}

async function onTaskAction(e) {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const id = b.dataset.id;
  const act = b.dataset.act;
  const t = state.tasks.find((x) => x.id === id);
  if (act === 'cancel') await api.downloads.cancel(id);
  if (act === 'retry') await api.downloads.retry(id);
  if (act === 'remove') await api.downloads.remove(id);
  if (act === 'reveal' && t && t.destPath) await api.fs.reveal(t.destPath);
}

/* ---------------- platform adaptation ---------------- */
function applyPlatformUi(platform) {
  state.platform = platform || '';
  const isWin = platform === 'win32';
  state.revealLabel = isWin ? '在资源管理器中显示' : '在访达中显示';
  state.trashLabel = isWin ? '已移到回收站' : '已移到废纸篓';
  document.body.classList.toggle('platform-win', isWin);
  if (isWin) {
    // Windows convention: window controls on the right, square buttons
    const traffic = document.querySelector('.traffic');
    const right = document.querySelector('.tl-right');
    if (traffic && right) right.appendChild(traffic);
  }
  const openFolder = $('#btn-open-folder');
  if (openFolder) openFolder.title = state.revealLabel;
}

/* ---------------- boot ---------------- */
async function boot() {
  $('#brand-logo').src = 'logo.png';
  hydrateIcons();
  wireUi();
  initAuth();
  initLicense();

  const info = await api.system.appInfo();
  applyPlatformUi(info.platform);
  $('#brand-version').textContent =
    info.platform === 'darwin' ? `v${info.version} Native Silicon`
    : info.platform === 'win32' ? `v${info.version} Windows x64`
    : `v${info.version}`;
  const ff = await api.system.ffmpeg();
  state.ffmpegOk = ff.ok;
  state.ffVersion = ff.version;
  renderFfmpegLabels();

  const kvRow = (k, v) => `<div class="kv-row"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`;
  $('#net-engine-kv').innerHTML = [
    kvRow('运行平台', `${info.platform} / ${info.arch}`),
    kvRow('Electron', info.electron),
    kvRow('Node.js', info.node),
    kvRow('应用版本', `v${info.version}`),
    kvRow('FFmpeg 引擎', ff.ok ? '已就绪' : '未检测到'),
    `<div class="kv-row"><span class="k">代理链路</span><span class="v" id="net-proxy-kv" style="color:var(--text-muted)">检测中…</span></div>`
  ].join('');

  await loadSettings();
  await refreshProxyInfo();
  await refreshQueueUI();
  loadLibrary();
  runNetTest();

  // queue live updates
  api.downloads.onAdd(() => refreshQueueUI());
  api.downloads.onUpdate((t) => {
    const i = state.tasks.findIndex((x) => x.id === t.id);
    if (i === -1) state.tasks.push(t);
    else state.tasks[i] = t;
    renderQueue();
  });
  api.downloads.onRemove((id) => { state.tasks = state.tasks.filter((x) => x.id !== id); renderQueue(); });
  api.downloads.onPaused((p) => { state.paused = p; $('#q-pause').innerHTML = p ? `${ic('playFill', 14)}继续全部` : `${ic('pause', 14)}暂停全部`; });

  setInterval(pollClipboard, 1600);
  pollClipboard();
  setInterval(() => {
    const total = state.tasks.reduce((a, t) => a + (t.speed || 0), 0);
    $('#sb-speed').textContent = fmtSpeed(total);
  }, 1500);
}

boot();