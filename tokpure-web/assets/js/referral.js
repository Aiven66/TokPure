/* 邀请增长环 · 前端
   1) 任意页面捕获 ?ref=CODE，保存 30 天
   2) 用户登录后自动归因（只归因一次），被邀请人立即获得 7 天 Pro
   3) 价格页邀请面板：拉取专属链接、邀请战绩、一键复制与分享
   依赖：i18n 的 MutationObserver 会翻译脚本插入的中文。 */
(function () {
  'use strict';

  var REF_KEY = 'tp.ref';
  var REF_AT = 'tp.ref.at';
  var REF_DONE = 'tp.ref.done';
  var TTL = 30 * 24 * 3600 * 1000;
  var CODE_RE = /^TP[A-Z0-9]{8}$/;

  function track(name, params) {
    if (typeof window.tpTrack === 'function') {
      try { window.tpTrack(name, params || {}); } catch (e) { /* 埋点失败不影响流程 */ }
    }
  }

  function store(key, value) {
    try { window.localStorage.setItem(key, value); } catch (e) { /* 隐私模式忽略 */ }
  }
  function read(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }

  /** 从 supabase 的 localStorage 里取当前 access_token */
  function accessToken() {
    try {
      for (var i = 0; i < window.localStorage.length; i++) {
        var key = window.localStorage.key(i);
        if (!key || key.indexOf('sb-') !== 0 || key.indexOf('-auth-token') === -1) continue;
        var raw = window.localStorage.getItem(key);
        if (!raw) continue;
        var parsed = JSON.parse(raw);
        var token = parsed && parsed.access_token;
        if (token) return token;
      }
    } catch (e) { /* 解析失败视为未登录 */ }
    return null;
  }

  function capture() {
    var code = '';
    try { code = (new URLSearchParams(window.location.search).get('ref') || '').trim().toUpperCase(); } catch (e) { code = ''; }
    if (!CODE_RE.test(code)) return;
    store(REF_KEY, code);
    store(REF_AT, String(Date.now()));
    track('referral_land', { code: code });
  }

  function pendingRef() {
    var code = read(REF_KEY);
    if (!code || !CODE_RE.test(code)) return '';
    var at = Number(read(REF_AT) || 0);
    if (!at || Date.now() - at > TTL) return '';
    return code;
  }

  /** 登录后归因；成功后清除本地记录，避免反复请求 */
  function attribute() {
    var code = pendingRef();
    if (!code) return Promise.resolve(null);
    if (read(REF_DONE) === code) return Promise.resolve(null);
    var token = accessToken();
    if (!token) return Promise.resolve(null);

    return fetch('/api/referral/attribute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ code: code }),
    })
      .then(function (res) { return res.json().catch(function () { return {}; }); })
      .then(function (data) {
        if (data && data.ok) {
          store(REF_DONE, code);
          track('referral_signup', { days: data.days || 0 });
        } else if (data && (data.reason === 'already_attributed' || data.reason === 'invalid_code' || data.reason === 'self_invite')) {
          store(REF_DONE, code);
        }
        return data;
      })
      .catch(function () { return null; });
  }

  /** 价格页邀请面板 */
  function panel() {
    var root = document.querySelector('[data-invite-panel]');
    if (!root) return;
    var token = accessToken();
    var guest = root.querySelector('[data-invite-guest]');
    var member = root.querySelector('[data-invite-member]');

    if (!token) {
      root.hidden = false;
      if (guest) guest.hidden = false;
      return;
    }

    fetch('/api/referral/me', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (!data || !data.url) return; /* 未迁移数据表：保持模块隐藏 */
        root.hidden = false;
        if (guest) guest.hidden = true;
        if (member) member.hidden = false;

        var input = root.querySelector('[data-ref-url]');
        if (input) input.value = data.url;

        var invited = root.querySelector('[data-ref-invited]');
        var days = root.querySelector('[data-ref-days]');
        if (invited) invited.textContent = String(data.invited || 0);
        if (days) days.textContent = String(data.daysEarned || 0);

        var share = root.querySelector('[data-ref-share]');
        if (share) {
          var text = encodeURIComponent('我用 TokPure 本地处理视频，不用上传、无水印。送你 7 天 Pro：' + data.url);
          var links = {
            x: 'https://twitter.com/intent/tweet?text=' + text,
            whatsapp: 'https://wa.me/?text=' + text,
            telegram: 'https://t.me/share/url?url=' + encodeURIComponent(data.url) + '&text=' + encodeURIComponent('TokPure · 7 天 Pro'),
            email: 'mailto:?subject=' + encodeURIComponent('送你 7 天 TokPure Pro') + '&body=' + text,
          };
          Object.keys(links).forEach(function (key) {
            var a = share.querySelector('[data-share="' + key + '"]');
            if (a) a.setAttribute('href', links[key]);
          });
        }
      })
      .catch(function () { /* 接口异常时保持隐藏，不打扰用户 */ });
  }

  function copy() {
    var root = document.querySelector('[data-invite-panel]');
    if (!root) return;
    var btn = root.querySelector('[data-ref-copy]');
    var input = root.querySelector('[data-ref-url]');
    if (!btn || !input || !input.value) return;
    var done = function () {
      btn.textContent = '已复制';
      window.setTimeout(function () { btn.textContent = '复制链接'; }, 1800);
      track('referral_copy', {});
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(input.value).then(done).catch(function () {
        input.select();
        document.execCommand('copy');
        done();
      });
    } else {
      input.select();
      document.execCommand('copy');
      done();
    }
  }

  function init() {
    capture();
    attribute();
    panel();
    var root = document.querySelector('[data-invite-panel]');
    if (root) {
      var btn = root.querySelector('[data-ref-copy]');
      if (btn) btn.addEventListener('click', copy);
    }
    /* 登录态可能在同页异步恢复，稍后再试一次 */
    window.setTimeout(attribute, 2500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
