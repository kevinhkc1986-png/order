(function () {
  'use strict';

  var clockSkew = 0, clockRtt = Infinity;

  var CFG = window.APP_CONFIG || {};
  var MAX_QTY = 20;
  var WARN_MIN = 15;
  var OFF_ID = 'OTHER';
  var OFF_PRICE_MAX = 500;
  var OFF_ITEM = { id: OFF_ID, name: '菜單沒有的品項', price: 0, groupIds: [], cat: '' };

  var $view = document.getElementById('view');
  var $bottom = document.getElementById('bottom');
  var $title = document.getElementById('title');
  var $back = document.getElementById('backBtn');
  var $historyBtn = document.getElementById('historyBtn');
  var $fbBtn = document.createElement('button');
  $fbBtn.className = 'link-btn fb-btn';
  $fbBtn.hidden = true;
  $fbBtn.innerHTML = '意見回饋<span class="fb-dot" hidden></span>';
  $historyBtn.parentNode.insertBefore($fbBtn, $historyBtn);
  var $sheet = document.getElementById('sheet');
  var $sheetBody = document.getElementById('sheetBody');
  var $toast = document.getElementById('toast');

  var S = {
    home: null,
    menu: null,
    cart: [],
    view: 'home',
    busy: false,
    forId: '',
    forName: ''
  };

  var $proxy = document.createElement('div');
  $proxy.className = 'proxy-banner';
  $proxy.hidden = true;
  $view.parentNode.insertBefore($proxy, $view);
  $proxy.addEventListener('click', function (e) {
    if (e.target.closest('[data-act="proxyOff"]')) setProxy('', '');
  });


  var GUIDE_KEY = 'yk_guide_v2';

  var BIG_KEY = 'yk_big_font';
  function bigOn() { try { return localStorage.getItem(BIG_KEY) === '1'; } catch (x) { return false; } }
  function applyBig(on) { document.documentElement.classList.toggle('big', !!on); }
  applyBig(bigOn());
  var GUIDE_PAGES = [
    { h: '選今天的店', p: '每天會開一家餐點、一家飲料。在首頁找到想點的店，按「開始點餐」。' },
    { h: '選品項、送出', p: '選好加進購物車，最後按綠色「送出訂單」，看到大勾勾才算點好。' },
    { h: '截止前都可以改', p: '截止前都可以回首頁「修改訂單」或「取消訂單」。餐點送到後，再付錢給行政。' }
  ];
  var $guide = document.createElement('div');
  $guide.className = 'guide-wrap';
  $guide.hidden = true;
  document.body.appendChild($guide);
  var guidePage = 0;

  function guideSeen() { try { return !!localStorage.getItem(GUIDE_KEY); } catch (x) { return true; } }
  function markGuideSeen() { try { localStorage.setItem(GUIDE_KEY, '1'); } catch (x) {} }

  function openGuide() { guidePage = 0; renderGuide(); $guide.hidden = false; syncBack(); }
  function closeGuide() { $guide.hidden = true; markGuideSeen(); syncBack(); }
  function maybeShowGuide() {
    if (S.forId || !$guide.hidden || guideSeen()) return;
    openGuide();
  }

  function renderGuide() {
    var g = GUIDE_PAGES[guidePage];
    var last = guidePage === GUIDE_PAGES.length - 1;
    $guide.innerHTML = '<div class="sheet-backdrop"></div>' +
      '<section class="guide" role="dialog" aria-modal="true" aria-labelledby="guideTitle">' +
      '<p class="small muted guide-step">使用說明 ' + (guidePage + 1) + ' / ' + GUIDE_PAGES.length + '</p>' +
      '<h2 id="guideTitle">' + esc(g.h) + '</h2>' +
      '<p>' + esc(g.p) + '</p>' +
      '<div class="guide-dots" aria-hidden="true">' + GUIDE_PAGES.map(function (x, i) {
        return '<span class="' + (i === guidePage ? 'on' : '') + '"></span>';
      }).join('') + '</div>' +
      '<div class="btn-row">' +
      (last ? '' : '<button class="btn" data-gact="skip">略過</button>') +
      (guidePage ? '<button class="btn" data-gact="prev">上一步</button>' : '') +
      '<button class="btn primary" data-gact="' + (last ? 'done' : 'next') + '">' + (last ? '開始使用' : '下一步') + '</button>' +
      '</div></section>';
  }

  $guide.addEventListener('click', function (e) {
    var b = e.target.closest('[data-gact]');
    if (!b) return;
    var a = b.getAttribute('data-gact');
    if (a === 'next') { guidePage++; return renderGuide(); }
    if (a === 'prev') { guidePage--; return renderGuide(); }
    closeGuide();
  });

  function guideLink() {
    return S.forId ? '' : '<p class="center-text guide-link"><button class="link-btn" data-act="guide">使用說明</button></p>';
  }

  var PROXY_ACTIONS = { init: true, menu: true, submit: true, cancel: true, history: true };


  var liffReadyResolve;
  var liffReady = new Promise(function (r) { liffReadyResolve = r; });

  var RETRY_ON_BUSY = { submit: true, cancel: true, apply: true };

  var liffIsReady = false;
  var earlyTok = storedIdToken();

  var SESS_KEY = 'yk_sess_v1';
  var sess = loadSess();
  function loadSess() {
    try {
      var v = JSON.parse(localStorage.getItem(SESS_KEY) || 'null');
      if (v && /^[0-9a-f]{64}$/.test(v.s) && v.exp > Date.now()) return v;
    } catch (x) {}
    dropSess();
    return null;
  }
  function saveSess(v) {
    if (!v || !v.s) return;
    sess = v;
    try { localStorage.setItem(SESS_KEY, JSON.stringify(v)); } catch (x) {}
  }
  function dropSess() {
    sess = null;
    try { localStorage.removeItem(SESS_KEY); } catch (x) {}
  }
  function sessOk() { return !!(sess && sess.exp > Date.now()); }

  function storedIdToken() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i) || '';
        if (k.indexOf('LIFF_STORE:') !== 0 || !/:IDToken$/.test(k) || (CFG.LIFF_ID && k.indexOf(CFG.LIFF_ID) < 0)) continue;
        var t = localStorage.getItem(k) || '';
        var b = (t.split('.')[1] || '').replace(/-/g, '+').replace(/_/g, '/');
        while (b.length % 4) b += '=';
        var exp = Number(JSON.parse(atob(b)).exp) || 0;
        if (exp * 1000 > Date.now() + 120000) return t;
      }
    } catch (x) {}
    return '';
  }

  var BUSY_LAST_TRY_MS = 100000;
  var BUSY_MAX_TRIES = 8;
  var BUSY_GIVE_UP_MSG = '現在點餐的人很多，已經排隊約 2 分鐘還沒輪到，請再按一次。';
  function api(action, data, onQueue) {
    if (!RETRY_ON_BUSY[action]) return apiAuth(action, data);
    var start = Date.now();
    var tries = 0;
    function attempt() {
      tries++;
      return apiAuth(action, data).catch(function (e) {
        if (!(e && e.code === 'BUSY')) throw e;
        if (Date.now() - start > BUSY_LAST_TRY_MS || tries >= BUSY_MAX_TRIES) {
          e.message = BUSY_GIVE_UP_MSG;
          throw e;
        }
        if (tries === 1 && onQueue) { try { onQueue(); } catch (x) {} }
        var wait = 1500 + Math.floor(Math.random() * 2000);
        return new Promise(function (r) { setTimeout(r, wait); }).then(attempt);
      });
    }
    return attempt();
  }

  function apiAuth(action, data) {
    var p;
    if (sessOk()) {
      p = apiOnce(action, data, liffIsReady ? '' : earlyTok, true).catch(function (e) {
        if (e && (e.code === 'SESSION' || e.code === 'TOKEN')) {
          dropSess();
          if (e.code === 'TOKEN') earlyTok = '';
          return liffReady.then(function () { return apiOnce(action, data); });
        }
        throw e;
      });
    } else if (!liffIsReady && earlyTok) {
      p = apiOnce(action, data, earlyTok).catch(function (e) {
        if (e && e.code === 'TOKEN') { earlyTok = ''; return liffReady.then(function () { return apiOnce(action, data); }); }
        throw e;
      });
    } else {
      p = liffReady.then(function () { return apiOnce(action, data); });
    }
    return p;
  }

  function withFor(action, data) {
    data = data || {};
    if (S.forId && PROXY_ACTIONS[action] && !data.forLineId) {
      var copy = {};
      Object.keys(data).forEach(function (k) { copy[k] = data[k]; });
      copy.forLineId = S.forId;
      return copy;
    }
    return data;
  }

  var NET_MSG = '網路連線不穩，請確認網路後再按一次。';

  function apiOnce(action, data, tok, useSess) {
    var idToken = tok || (liffIsReady && window.liff ? liff.getIDToken() : '');
    var body = { action: action, idToken: idToken, data: withFor(action, data) };
    if (useSess && sess) body.sess = sess.s;
    var t0 = nowMs();
    var sentAt = Date.now();
    return fetch(CFG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow'
    }).catch(function () {
      throw new Error(NET_MSG);
    }).then(function (r) {
      if (!r.ok) throw new Error('連線失敗（' + r.status + '），請稍後再試一次。');
      return r.json().catch(function () { throw new Error('伺服器回應讀取失敗，請稍後再試一次。'); });
    }).then(function (res) {
      logSpeed(action, nowMs() - t0, res.t, !!tok || !!body.sess);
      noteServerTime(res.st, sentAt, Date.now());
      if (res.sess) saveSess(res.sess);
      if (res.ok) return res.data;
      if (res.code === 'TOKEN' && !tok && !body.sess && liffIsReady && window.liff) {
        liff.logout();
        liff.login({ redirectUri: location.href });
      }
      var e = new Error(res.error || '發生錯誤');
      e.code = res.code;
      throw e;
    });
  }


  var wantHistory = (function () {
    var q = location.search;
    var m = q.match(/[?&]liff\.state=([^&]*)/);
    if (m) { try { q += '&' + decodeURIComponent(m[1]).replace(/^[^?]*\?/, ''); } catch (x) {} }
    return /(^|[?&])view=history(&|$)/.test(q);
  })();
  var wantVote = (function () {
    var q = location.search;
    var m = q.match(/[?&]liff\.state=([^&]*)/);
    if (m) { try { q += '&' + decodeURIComponent(m[1]).replace(/^[^?]*\?/, ''); } catch (x) {} }
    return /(^|[?&])view=vote(&|$)/.test(q);
  })();

  function whenLiff() {
    return new Promise(function (resolve, reject) {
      if (window.liff) return resolve();
      var el = document.getElementById('liffSdk');
      var fail = function () { reject(new Error('LINE 登入元件載入失敗，請關閉後重新開啟。')); };
      if (!el) return fail();
      el.addEventListener('load', function () { if (window.liff) resolve(); else fail(); });
      el.addEventListener('error', fail);
    });
  }

  function start() {
    if (!CFG.LIFF_ID || !CFG.API_URL) return showFatal('點餐頁還沒設定完成（config.js 的 LIFF_ID 或 API_URL 是空的），請通知行政。');
    var cached = !wantHistory && !wantVote && readHomeCache();
    if (cached) { S.home = cached; markStale(); go('home'); }
    var first = (sessOk() || earlyTok) ? loadHome(!!cached) : null;
    whenLiff().then(function () {
      return liff.init({ liffId: CFG.LIFF_ID });
    }).then(function () {
      if (!liff.isLoggedIn()) {
        liff.login({ redirectUri: location.href });
        return new Promise(function () {});
      }
      liffIsReady = true;
      var switched = false;
      try { var me = liff.getDecodedIDToken(); if (sess && me && me.sub && me.sub !== sess.id) { dropSess(); switched = true; } } catch (x) {}
      liffReadyResolve();
      if (!first || switched) return loadHome(!!cached && !switched);
    }).catch(function (e) { showFatal(e.message); });
  }

  var staleTimer = null;
  function markStale() {
    S.homeStale = true;
    S.staleShow = false;
    clearTimeout(staleTimer);
    staleTimer = setTimeout(function () {
      S.staleShow = true;
      var el = document.getElementById('staleTag');
      if (el) el.hidden = false;
    }, 2000);
  }
  function clearStale() {
    S.homeStale = false;
    S.staleShow = false;
    clearTimeout(staleTimer);
    var el = document.getElementById('staleTag');
    if (el) el.parentNode.removeChild(el);
  }

  function homeSig(d) {
    if (!d) return '';
    var c = {};
    Object.keys(d).forEach(function (k) { if (k !== 'now') c[k] = d[k]; });
    return JSON.stringify(c);
  }

  var firstHomeLogged = false;

  function loadHome(quiet) {
    if (!quiet) setLoading('載入中…');
    else if (!S.homeStale) markStale();
    S.prefetch = {};
    return api('init').then(function (d) {
      var same = quiet && S.view === 'home' && !S.forId === !d.forUser && homeSig(d) === homeSig(S.home);
      clearStale();
      if (!S.forId) saveHomeCache(d);
      if (S.forId && !d.forUser) { S.forId = ''; S.forName = ''; }
      var keepView = quiet && S.view !== 'home';
      S.home = d;
      if (!firstHomeLogged) { firstHomeLogged = true; logSpeed('打開到首頁', nowMs(), null, false); }
      if (same) { S.home = d; }
      else if (!keepView) { S.menu = null; S.cart = []; go('home'); }
      if (wantHistory && d.user.status === '核准') { wantHistory = false; openHistory(); return; }
      if (wantVote && d.user.status === '核准') { wantVote = false; if (d.vote) { openVote(); return; } }
      prefetchMenus();
    }).catch(function (e) { clearStale(); showError(e); });
  }


  var HOME_KEY = 'yk_home_v1';

  function localToday() {
    var d = new Date();
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  }

  function readHomeCache() {
    try {
      var d = JSON.parse(localStorage.getItem(HOME_KEY) || 'null');
      if (d && d.today === localToday() && d.user && d.user.status === '核准') return d;
    } catch (x) {}
    return null;
  }

  function saveHomeCache(d) {
    try {
      if (d && d.user && d.user.status === '核准') localStorage.setItem(HOME_KEY, JSON.stringify(d));
      else localStorage.removeItem(HOME_KEY);
    } catch (x) {}
  }

  function prefetchMenus() {
    var list = ((S.home && S.home.sessions) || []).filter(function (s) { return !s.canceled; });
    var token = S.prefetch;
    var forId = S.forId;
    list.reduce(function (chain, s) {
      return chain.then(function () {
        if (S.prefetch !== token || token[s.id]) return;
        var p = api('menu', { sessionId: s.id });
        token[s.id] = p;
        return p.then(function (d) { if (S.forId === forId) keepMenu(d); })
          .catch(function () { if (S.prefetch === token) delete token[s.id]; });
      });
    }, Promise.resolve()).then(function () {
      if (S.prefetch === token) prefetchVote();
    });
  }


  var MENU_KEY = 'yk_menu_v1';
  var VOTE_KEY = 'yk_vote_v1';
  var HIST_KEY = 'yk_hist_v1';
  S.menus = {};

  function readDay(key) {
    try {
      var o = JSON.parse(localStorage.getItem(key) || 'null');
      if (o && o.date === localToday()) return o;
    } catch (x) {}
    return null;
  }
  function writeDay(key, o) {
    try { o.date = localToday(); localStorage.setItem(key, JSON.stringify(o)); } catch (x) {}
  }

  function keepMenu(d) {
    if (!d || !d.session) return;
    S.menus[d.session.id] = d;
    if (S.forId) return;
    var o = readDay(MENU_KEY) || { m: {} };
    o.m = o.m || {};
    o.m[d.session.id] = d;
    writeDay(MENU_KEY, o);
  }
  function knownMenu(sessionId) {
    if (S.menus[sessionId]) return S.menus[sessionId];
    if (S.forId) return null;
    var o = readDay(MENU_KEY);
    return (o && o.m && o.m[sessionId]) || null;
  }
  function forgetMenu(sessionId) {
    delete S.menus[sessionId];
    if (S.prefetch) delete S.prefetch[sessionId];
    var o = readDay(MENU_KEY);
    if (o && o.m && o.m[sessionId]) { delete o.m[sessionId]; writeDay(MENU_KEY, o); }
  }

  function prefetchVote() {
    if (S.forId || !S.home || !S.home.vote || S.view === 'vote') return;
    api('voteInfo').then(function (d) {
      if (S.forId || voteBusy()) return;
      S.voteInfo = d;
      writeDay(VOTE_KEY, { d: d });
    }).catch(function () {});
  }
  function voteBusy() {
    return !!S.voteOk || Object.keys(voteSending).some(function (k) { return voteSending[k]; });
  }


  var SPEED_KEY = 'yk_speed_v1';
  var ACT_NAMES = { init: '首頁', menu: '菜單', submit: '送單', cancel: '取消', history: '我的訂單', apply: '申請', voteInfo: '投票頁', vote: '投票', feedbackList: '意見回饋', feedbackSend: '送出意見', feedbackAck: '確認回覆', feedbackAsk: '補充問題' };

  function nowMs() { return window.performance && performance.now ? performance.now() : Date.now(); }

  function logSpeed(action, ms, t, early) {
    try {
      var list = JSON.parse(localStorage.getItem(SPEED_KEY) || '[]');
      list.unshift({ at: clockNow(), a: action, ms: Math.round(ms), t: t || null, e: early ? 1 : 0 });
      localStorage.setItem(SPEED_KEY, JSON.stringify(list.slice(0, 30)));
    } catch (x) {}
  }

  var $speed = document.createElement('div');
  $speed.className = 'guide-wrap';
  $speed.hidden = true;
  document.body.appendChild($speed);
  var titleTaps = [];

  $title.addEventListener('click', function () {
    var t = Date.now();
    titleTaps = titleTaps.filter(function (x) { return t - x < 3000; });
    titleTaps.push(t);
    if (titleTaps.length >= 5) { titleTaps = []; openSpeed(); }
  });

  function sec(ms) { return (ms / 1000).toFixed(1) + ' 秒'; }

  function openSpeed() {
    var list = [];
    try { list = JSON.parse(localStorage.getItem(SPEED_KEY) || '[]'); } catch (x) {}
    $speed.innerHTML = '<div class="sheet-backdrop" data-spd="close"></div>' +
      '<section class="guide speed" role="dialog" aria-modal="true">' +
      '<h2>速度記錄</h2><p class="small muted">最近 30 次（新的在上面）。後端＝Apps Script 自己花的時間；其餘是網路、LINE、Google 啟動。</p>' +
      '<div class="speed-list">' + (list.length ? list.map(function (r) {
        var t = r.t;
        return '<div class="speed-row"><span>' + esc(r.at) + '　' + esc(ACT_NAMES[r.a] || r.a) + (r.e ? '（先送）' : '') + '</span><b>' + sec(r.ms) + '</b>' +
          (t ? '<div class="small muted">後端 ' + sec((t.v || 0) + (t.r || 0)) + '（驗證 ' + sec(t.v || 0) + '、讀試算表 ' + (t.n || 0) + ' 次、快取 ' + (t.h || 0) + ' 次）</div>' : '') + '</div>';
      }).join('') : '<p class="muted">還沒有記錄。</p>') + '</div>' +
      '<div class="btn-row"><button class="btn" data-spd="clear">清除記錄</button><button class="btn primary" data-spd="close">關閉</button></div></section>';
    $speed.hidden = false;
  }

  $speed.addEventListener('click', function (e) {
    var b = e.target.closest('[data-spd]');
    if (!b) return;
    if (b.getAttribute('data-spd') === 'clear') { try { localStorage.removeItem(SPEED_KEY); } catch (x) {} return openSpeed(); }
    $speed.hidden = true;
  });


  function go(view) {
    S.view = view;
    closeSheet();
    window.scrollTo(0, 0);
    render();
  }

  function render() {
    var approved = S.home && S.home.user.status === '核准';
    $historyBtn.hidden = !(approved && S.view === 'home');
    var fbOn = !!(approved && S.view === 'home' && !S.forId && S.home.fb);
    $fbBtn.hidden = !fbOn;
    $fbBtn.querySelector('.fb-dot').hidden = !(fbOn && S.home.fb.unread > 0);
    $back.hidden = S.view === 'home';
    $bottom.hidden = true;
    S.err = false;
    renderProxyBanner();
    if (S.view === 'menu' || S.view === 'cart' || S.view === 'confirm') saveCartDraft();
    if (S.view === 'confirm') S.view = 'cart';
    ({ home: renderHome, menu: renderMenu, cart: renderCart, history: renderHistory, done: renderDone, vote: renderVote, feedback: renderFeedback })[S.view]();
    refreshCountdown();
    syncBack();
  }


  var guardOn = false;
  var skipPop = 0;

  function canGoBack() {
    return !$guide.hidden || !$sheet.hidden || S.err || S.view !== 'home';
  }

  function syncBack() {
    if (!window.history || !history.pushState) return;
    var want = canGoBack();
    if (want && !guardOn) {
      try { history.pushState({ ykBack: 1 }, ''); guardOn = true; } catch (x) {}
    } else if (!want && guardOn) {
      guardOn = false; skipPop++; history.back();
    }
  }

  function goBack() {
    if (S.busy) return;
    if (!$guide.hidden) return closeGuide();
    if (!$sheet.hidden) return askCloseSheet();
    if (S.err) { S.view = 'loading'; return loadHome(); }
    if (S.view === 'cart') return go('menu');
    if (S.view === 'feedback' && S.fbFrom === 'menu' && S.menu) return go('menu');
    if (S.view === 'home') return;
    if (S.view === 'menu' && S.menu && S.menu.session.open && S.cart.length && cartChanged()) toast('購物車已暫存，截止前記得回來送出');
    go('home');
  }

  window.addEventListener('popstate', function () {
    if (skipPop) { skipPop--; return; }
    guardOn = false;
    goBack();
    syncBack();
  });

  $back.addEventListener('click', function () {
    if (S.view === 'cart') return go('menu');
    if (S.view === 'feedback' && S.fbFrom === 'menu' && S.menu) return go('menu');
    if (S.view === 'menu' && S.menu && S.menu.session.open && S.cart.length && cartChanged()) toast('購物車已暫存，截止前記得回來送出');
    go('home');
  });
  $historyBtn.addEventListener('click', openHistory);
  $fbBtn.addEventListener('click', function () { S.fbFrom = 'home'; if (S.fbForm && S.fbForm.locked) S.fbForm = { type: '意見回饋', storeId: '', text: '' }; openFeedback(); });


  var PENDING_POLL_MS = 30000;
  var pendingTimer = null;
  var pendingBusy = false;
  var pendingLast = clockNow();

  function clockNow() {
    var d = new Date();
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    return p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
  }

  function isPendingHome() {
    return S.view === 'home' && !S.forId && S.home && S.home.user && S.home.user.status === '待審核';
  }

  function stopPendingPoll() { if (pendingTimer) clearTimeout(pendingTimer); pendingTimer = null; }

  function startPendingPoll() {
    stopPendingPoll();
    pendingTimer = setTimeout(pendingTick, PENDING_POLL_MS);
  }

  function pendingTick() {
    pendingTimer = null;
    if (!isPendingHome()) return;
    if (document.hidden || pendingBusy) { startPendingPoll(); return; }
    pendingBusy = true;
    api('init').then(function (d) {
      pendingBusy = false;
      pendingLast = clockNow();
      if (!isPendingHome()) return;
      if (d.user && d.user.status !== '待審核') {
        S.home = d;
        saveHomeCache(d);
        go('home');
        prefetchMenus();
        return;
      }
      S.home = d;
      startPendingPoll();
    }).catch(function () { pendingBusy = false; startPendingPoll(); });
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && isPendingHome() && pendingTimer) { stopPendingPoll(); pendingTick(); }
  });


  function renderHome() {
    $title.textContent = 'YK中午吃什麼-點餐系統';
    var u = S.home.user;
    var hello = '<p class="muted small">' + esc(S.home.today) + '　' + esc(u.realName || u.lineName || '') +
      (S.forId ? '　<b>（正在幫 ' + esc(S.forName) + ' 點）</b>' : '') +
      (S.homeStale ? '　<span class="tag" id="staleTag"' + (S.staleShow ? '' : ' hidden') + '>更新中…</span>' : '') + '</p>';
    hello = '<div class="hello-row">' + hello + '<span class="hello-tgs">' +
      (S.home.remind && !S.forId ? remindToggleHtml() : '') + fontToggleHtml() + '</span></div>';

    if (u.status === '未申請' || u.status === '待審核') {
      var pending = u.status === '待審核';
      if (pending && !pendingTimer) pendingLast = clockNow();
      $view.innerHTML = hello +
        '<div class="card">' +
        (pending
          ? '<h2>已送出申請，等行政核准</h2>'
          : '<h2>第一次使用</h2>') +
        '<label class="field" for="realName">姓名</label>' +
        '<input id="realName" type="text" maxlength="20" autocomplete="name" value="' + esc(u.realName || '') + '" placeholder="例如：王小明">' +
        '<div class="btn-row"><button class="btn primary" data-act="apply">' + (pending ? '更新姓名' : '送出申請') + '</button></div>' +
        (pending ? '<div class="btn-row"><button class="btn" data-act="reload">重新整理</button></div>' : '') +
        '</div>';
      if (pending) startPendingPoll(); else stopPendingPoll();
      return;
    }
    stopPendingPoll();
    if (u.status !== '核准') {
      $view.innerHTML = hello + '<div class="card"><h2>帳號已停用</h2><p>如有疑問請聯絡行政。</p></div>';
      return;
    }

    var all = S.home.sessions || [];
    var list = all.filter(function (s) { return !s.canceled; });
    var voided = voidedNotices(all);
    if (!list.length) {
      $view.innerHTML = hello + proxyPicker() + walletCard() + voided + '<div class="card center"><p>' + (all.length ? '今天沒有可以點餐的店。' : '今天還沒有開團。') + '</p><button class="btn" data-act="reload">重新整理</button></div>' + voteCard() + guideLink();
      maybeShowGuide();
      return;
    }
    list = list.slice().sort(function (a, b) { return a.type === b.type ? 0 : (a.type === '餐點' ? -1 : 1); });
    var who = S.forId ? S.forName : '你';
    $view.innerHTML = hello + proxyPicker() + walletCard() + voided + '<div id="cdHome"></div>' + list.map(function (s) {
      var o = s.myOrder;
      var draftN = s.open ? draftCount(s.id) : 0;
      var btns;
      var notice = s.notice ? '<div class="notice">公告：' + esc(s.notice) + '</div>' : '';
      if (s.canceled) {
        var v = s.voidedOrder;
        return '<div class="card">' +
          '<div class="row"><span class="tag type">' + esc(s.type) + '</span><span class="tag warn">已取消</span></div>' +
          '<h2 style="margin-top:8px;text-decoration:line-through;color:#888">' + esc(s.storeName) + '</h2>' + notice +
          (v ? '<p class="small">' + esc(who) + '在這團的訂單（$' + v.total + '）已作廢。</p>'
             : '<p class="small muted">這一團已取消。</p>') +
          '</div>';
      }
      if (s.open) {
        btns = o
          ? '<button class="btn" data-act="cancel" data-id="' + esc(s.id) + '">取消訂單</button>' +
            '<button class="btn ' + (draftN ? 'primary' : 'outline') + '" data-act="menu" data-id="' + esc(s.id) + '">修改訂單</button>'
          : '<button class="btn primary" data-act="menu" data-id="' + esc(s.id) + '">' + (draftN ? '繼續點餐' : '開始點餐') + '</button>';
      } else {
        btns = '<button class="btn" data-act="menu" data-id="' + esc(s.id) + '">看菜單</button>';
      }
      return '<div class="card">' +
        '<div class="row"><span class="tag type">' + esc(s.type) + '</span>' +
        (s.late ? '<span class="tag warn">已截止・行政補單</span>'
          : s.open ? '<span class="tag cut">' + esc(s.cutoff) + ' 截止</span>' : '<span class="tag">已截止</span>') + '</div>' +
        '<h2 style="margin-top:8px">' + esc(s.storeName) + '</h2>' + progressLine(s) + notice + touchLine(s) +
        (o ? '<p class="small">已點 <b>$' + o.total + '</b>　' + payTag(o) + '</p>' : '') +
        (!o && s.spare > 0 ? '<p class="small spare-note">取消的單已付 $' + esc(s.spare) + '，' + (s.open ? '截止前重新點會自動抵用；不點了' : '') + '請找行政退錢</p>' : '') +
        (draftN ? '<div class="cart-pending">⚠ 購物車有 ' + draftN + ' 份' + (o ? '修改' : '') + '<b>還沒送出</b></div>' : '') +
        '<div class="btn-row">' + btns + '</div></div>';
    }).join('') + voteCard() + guideLink();
    maybeShowGuide();
  }

  function touchLine(s) {
    var t = s.touch;
    if (!t || !t.by) return '';
    var what = t.kind === '改' ? '改過' : t.kind === '取消' ? '取消了' : '點的';
    return '<p class="small touch-note">✏️ 行政' + esc(t.by) + (t.at ? ' ' + esc(t.at) : '') + ' ' +
      (S.forId ? '' : '幫你') + what + '</p>';
  }

  function confirmOthersOrder(mo, verb) {
    if (!S.forId || !mo || mo.by !== '') return true;
    var sum = mo.summary || (mo.lines || []).slice(0, 2).map(function (l) {
      return (l.name || '') + (l.qty > 1 ? '×' + l.qty : '');
    }).join('、') + ((mo.lines || []).length > 2 ? ' 等 ' + mo.lines.length + ' 項' : '');
    return window.confirm('⚠ 這張是 ' + S.forName + ' 自己' + (mo.at ? ' ' + mo.at + ' ' : '') + '點的（' + (sum ? sum + ' ' : '') + '$' + mo.total + '）。\n\n' +
      '確定要幫 ' + S.forName + ' ' + verb + '嗎？\n' + S.forName + ' 打開點餐頁會看到是行政' + verb + '的。');
  }

  function progressLine(s) {
    var t = s.progressTime ? '（' + esc(s.progressTime) + '）' : '';
    if (s.progress === '餐到了') {
      var place = S.home && S.home.pickupPlace;
      return '<div class="progress arrived">🍱 餐到了' + t + (place ? '，請到 ' + esc(place) + ' 拿' : '') + '</div>';
    }
    if (s.progress === '已下單') return '<div class="progress ordered">📞 行政已向店家下單' + t + '</div>';
    return '';
  }

  function walletCard() {
    var w = S.home && S.home.wallet;
    if (!w) return '';
    return '<div class="card wallet-card"><div class="row"><span>💜 ' + (S.forId ? esc(S.forName) + ' 的' : '') + '儲值餘額</span><b class="wallet-amt">$' + esc(w.balance) + '</b></div>' +
      (w.paused ? '<p class="small muted" style="margin:2px 0 0">' + WALLET_PAUSED + '</p>' : '') + '</div>';
  }
  var WALLET_PAUSED = '儲值暫停，餘額保留；要退款請找行政。';

  function payTag(o) {
    if (o.paid) return '<span class="tag open">已付款</span>' +
      (o.method === '儲值' ? ' <span class="tag wal">儲值扣</span>' : o.method === '混合' ? ' <span class="tag wal">儲值＋現金</span>' : o.method === '現金' ? ' <span class="tag">現金</span>' : '');
    var c = Number(o.credit) || 0;
    if (c > 0) {
      var diff = (Number(o.total) || 0) - c;
      if (diff > 0) return '<span class="tag due">已付 $' + c + '，差 $' + diff + '</span>';
      if (diff < 0) return '<span class="tag due">已付 $' + c + '，要退 $' + (-diff) + '</span>';
      return '<span class="tag open">已付款</span>';
    }
    return '<span class="tag due">待付款</span>';
  }

  function voidedNotices(all) {
    var who = S.forId ? S.forName + ' 的' : '你的';
    return all.filter(function (s) { return s.canceled && s.voidedOrder; }).map(function (s) {
      var v = s.voidedOrder;
      return '<div class="notice">' + esc(s.storeName) + '已取消，' + esc(who) + ' $' + esc(v.total) + ' 訂單已作廢' +
        (v.paid ? '。已付款，請找行政退款' : '') + '</div>';
    }).join('');
  }



  function voteCard() {
    var v = S.home && S.home.vote;
    if (!v || S.forId) return '';
    return '<div class="card vote-card"><h3>🍱 ' + esc(v.when) + ' 候選店</h3>' +
      v.types.map(function (t) {
        var mine = t.candidates.filter(function (c) { return c.id === t.myVote; })[0];
        return '<div class="vote-row"><span class="tag type">' + esc(t.type) + '</span>' +
          esc(t.candidates.map(function (c) { return c.name; }).join('・')) +
          (mine ? '<span class="vote-mine">✓ 你選了' + esc(mine.name) + '</span>' : '') + '</div>';
      }).join('') +
      '<p class="small muted vote-hint">想吃哪家可以選一下（' + esc(v.cutoffLabel) + ' 前）</p>' +
      '<div class="vote-more"><button class="link-btn" data-act="vote">看看大家想吃什麼 ›</button></div></div>';
  }

  function openVote() {
    var known = S.voteInfo || (readDay(VOTE_KEY) || {}).d;
    if (known && !S.forId) {
      S.voteInfo = known;
      go('vote');
      if (voteBusy()) return;
      api('voteInfo').then(function (d) {
        if (voteBusy()) return;
        var changed = JSON.stringify(d) !== JSON.stringify(S.voteInfo);
        S.voteInfo = d;
        writeDay(VOTE_KEY, { d: d });
        syncVoteCard(d);
        if (changed && S.view === 'vote') renderVote();
      }).catch(function () {});
      return;
    }
    setLoading('讀取中…');
    S.view = 'loading';
    api('voteInfo').then(function (d) {
      if (S.view !== 'loading') return;
      S.voteInfo = d;
      S.voteOk = null;
      writeDay(VOTE_KEY, { d: d });
      go('vote');
    }).catch(showError);
  }


  var FB_MAX = 300;
  S.fbForm = { type: '意見回饋', storeId: '', text: '' };
  S.fb = null;
  S.fbAsk = null;
  S.fbAll = false;
  var FB_SHOW = 3;

  function openFeedback() {
    if (S.forId) return;
    S.fbAll = false;
    if (S.fb) go('feedback'); else { setLoading('讀取中…'); S.view = 'feedback'; }
    api('feedbackList').then(function (d) {
      if (S.fbPending) return;
      S.fb = d;
      if (S.home && S.home.fb) S.home.fb.unread = 0;
      if (S.view !== 'feedback') return;
      var y = window.scrollY; render(); window.scrollTo(0, y);
    }).catch(function (e) {
      if (S.view === 'feedback') showError(e);
    });
  }

  function fbTime(t) {
    t = String(t || '');
    if (t.length < 16) return t;
    return Number(t.slice(5, 7)) + '/' + Number(t.slice(8, 10)) + ' ' + t.slice(11, 16);
  }

  function renderFeedback() {
    $title.textContent = '意見回饋';
    var d = S.fb;
    if (!d) { $view.innerHTML = '<div class="center muted">讀取中…</div>'; return; }
    FB_MAX = d.max || FB_MAX;
    var f = S.fbForm;
    if (f.type === '菜單錯誤' && !f.storeId && f.storeName) {
      var hit = d.stores.filter(function (s) { return s.name === f.storeName; })[0];
      if (hit) f.storeId = hit.id;
      else f.locked = false;
    }
    if (f.type === '菜單錯誤' && !f.storeId && d.stores.length) f.storeId = d.stores[0].id;
    var types = ['意見回饋', '菜單錯誤'].map(function (t) {
      return '<button class="chip' + (f.type === t ? ' on' : '') + '" data-act="fbType" data-type="' + t + '">' + t + '</button>';
    }).join('');
    var stores = '';
    var lockHit = f.locked && f.storeId && d.stores.filter(function (s) { return s.id === f.storeId; })[0];
    if (f.type === '菜單錯誤' && lockHit) {
      stores = '<label class="field">哪一家店</label><div class="fb-select fb-fixed">' + esc(lockHit.name) + '</div>';
    } else if (f.type === '菜單錯誤') {
      stores = '<label class="field" for="fbStore">哪一家店</label><select id="fbStore" class="fb-select">' +
        d.stores.map(function (s) {
          return '<option value="' + esc(s.id) + '"' + (s.id === f.storeId ? ' selected' : '') + '>' +
            esc(s.name) + (s.today ? '（今天）' : '') + '</option>';
        }).join('') + '</select>';
    }
    var html = '<div class="card"><h2>我要回報</h2>' +
      '<div class="fb-seg">' + types + '</div>' + stores +
      '<textarea id="fbText" aria-label="內容" rows="4" maxlength="' + FB_MAX + '" placeholder="' +
      (f.type === '菜單錯誤' ? '例：排骨飯價錢不對、少了某個選項' : '想說的話都可以寫在這裡') + '">' + esc(f.text) + '</textarea>' +
      '<div class="fb-count" id="fbCount">' + f.text.length + ' / ' + FB_MAX + '</div>' +
      '<div class="btn-row"><button class="btn primary" data-act="fbSend">送出</button></div></div>';

    html += '<div class="fb-sect">我的回報</div>';
    if (!d.items.length) html += '<p class="center muted">還沒有回報紀錄。</p>';
    var maxAsk = d.maxAsk || 2;
    var shown = S.fbAll ? d.items : d.items.slice(0, FB_SHOW);
    var hidden = d.items.slice(shown.length);
    html += shown.map(function (x) {
      var cls = x.status === '已完成' ? 'st2' : x.status === '處理中' ? 'st1' : 'st0';
      var meta = fbTime(x.time) + '・' + x.type + (x.store ? '・' + x.store : '');
      var thread = (x.thread || []).map(function (m) {
        return '<div class="fb-th"><div class="fb-who">' + (m.me ? '我' : '回覆') + '・' + esc(fbTime(m.t)) + '</div>' + esc(m.x) + '</div>';
      }).join('');
      var lastMe = x.thread && x.thread.length && x.thread[x.thread.length - 1].me;
      var reply, act = '';
      if (x.reply) {
        reply = '<div class="fb-reply"><div class="fb-who">回覆・' + esc(fbTime(x.replyTime)) +
          (x.fresh ? '<span class="fb-new">有更新</span>' : '') + '</div>' + esc(x.reply) + '</div>';
        var canAsk = (x.asks || 0) < maxAsk;
        if (S.fbAsk && S.fbAsk.id === x.id && canAsk) {
          act = '<textarea id="fbAskText" rows="3" maxlength="' + FB_MAX + '" style="margin-top:10px" placeholder="還有什麼想補充的？">' + esc(S.fbAsk.text) + '</textarea>' +
            '<div class="fb-act"><button class="btn" data-act="fbAskCancel">取消</button><button class="btn primary" data-act="fbAskSend" data-id="' + esc(x.id) + '">送出</button></div>';
        } else {
          act = x.acked ? '<div class="fb-ok">✓ 你已確認</div>'
            : '<div class="fb-act"><button class="btn" data-act="fbAck" data-id="' + esc(x.id) + '">👍 了解</button>' +
              (canAsk ? '<button class="btn" data-act="fbAskOpen" data-id="' + esc(x.id) + '">還有問題</button>' : '') + '</div>';
          if (!canAsk) act += '<p class="small muted" style="margin:8px 0 0">這筆已補充 ' + maxAsk + ' 次，還有其他問題請另送一筆意見回饋。</p>';
        }
      } else {
        reply = '<p class="small muted" style="margin:8px 0 0">' + (lastMe ? '等待回覆中' : '還沒回覆') + (x.fresh ? '<span class="fb-new">有更新</span>' : '') + '</p>';
      }
      return '<div class="card"><div class="row"><span class="small muted">' + esc(meta) + '</span>' +
        '<span class="tag ' + cls + '">' + esc(x.status) + '</span></div>' +
        '<p class="fb-text">' + esc(x.text) + '</p>' + thread + reply + act + '</div>';
    }).join('');
    if (hidden.length) {
      var hiddenNew = hidden.some(function (x) { return x.fresh; });
      html += '<button class="btn block" data-act="fbMore" style="margin-bottom:12px">看更早的回報（' + hidden.length + ' 筆）' +
        (hiddenNew ? '<span class="fb-new">有更新</span>' : '') + '</button>';
    }
    html += (S.fbFrom === 'menu' && S.menu)
      ? '<button class="btn block" data-act="back" style="margin-top:4px">回菜單</button>'
      : '<button class="btn block" data-act="home" style="margin-top:4px">回首頁</button>';
    $view.innerHTML = html;
  }

  function sendFeedback() {
    if (S.busy) return;
    var f = S.fbForm;
    var text = String(f.text || '').trim();
    if (!text) { toast('請填寫內容'); return; }
    if (text.length > FB_MAX) { toast('內容最多 ' + FB_MAX + ' 字'); return; }
    if (f.type === '菜單錯誤' && !f.storeId) { toast('請選擇哪一家店'); return; }
    S.busy = true;
    var btn = $view.querySelector('[data-act="fbSend"]');
    if (btn) { btn.disabled = true; btn.textContent = '送出中…'; }
    api('feedbackSend', { type: f.type, storeId: f.type === '菜單錯誤' ? f.storeId : '', text: text }).then(function (d) {
      S.busy = false;
      S.fb = d;
      S.fbForm = { type: f.type, storeId: f.storeId, storeName: f.storeName, text: '', locked: f.locked };
      if (S.view === 'feedback') { render(); }
      toast('已送出，謝謝你的回報');
    }).catch(function (e) {
      S.busy = false;
      if (btn) { btn.disabled = false; btn.textContent = '送出'; }
      alertMsg(e.message || '送出失敗，請再試一次');
    });
  }

  S.fbPending = 0;
  function fbNowStr() {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function fbFind(id) {
    var items = (S.fb && S.fb.items) || [];
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return i;
    return -1;
  }
  function fbRerender() {
    if (S.view === 'feedback') { var y = window.scrollY; render(); window.scrollTo(0, y); }
  }
  function fbAction(action, payload, okMsg) {
    var i = fbFind(payload.id);
    if (i < 0) return;
    var x = S.fb.items[i];
    if (x._saving) return;
    var before = JSON.parse(JSON.stringify(x));
    var after = JSON.parse(JSON.stringify(x));
    if (action === 'feedbackAck') {
      after.acked = true; after.status = '已完成'; after.fresh = false;
    } else {
      after.thread = (after.thread || []).concat([{ me: false, t: x.replyTime || '', x: x.reply }, { me: true, t: fbNowStr(), x: payload.text }]);
      after.reply = ''; after.replyTime = ''; after.status = '處理中'; after.acked = false; after.fresh = false;
      after.asks = (after.asks || 0) + 1;
    }
    after._saving = true;
    S.fb.items[i] = after;
    S.fbAsk = null;
    S.fbPending++;
    fbRerender();
    if (okMsg) toast(okMsg);
    api(action, payload).then(function (d) {
      S.fbPending--;
      if (!S.fbPending) { S.fb = d; fbRerender(); }
      else { var j = fbFind(payload.id); if (j >= 0) delete S.fb.items[j]._saving; }
    }).catch(function (e) {
      S.fbPending--;
      var j = fbFind(payload.id);
      if (j >= 0) S.fb.items[j] = before;
      if (action === 'feedbackAsk') S.fbAsk = { id: payload.id, text: payload.text };
      fbRerender();
      alertMsg('沒有存到，請再按一次。' + (e && e.message ? '（' + e.message + '）' : ''));
    });
  }
  function fbAskSend(id) {
    var text = String((S.fbAsk && S.fbAsk.text) || '').trim();
    if (!text) { toast('請填寫想補充的內容'); return; }
    if (text.length > FB_MAX) { toast('最多 ' + FB_MAX + ' 字'); return; }
    fbAction('feedbackAsk', { id: id, text: text }, '已送出補充');
  }

  function renderVote() {
    var days = (S.voteInfo && S.voteInfo.days) || [];
    $title.textContent = days.length === 1 ? days[0].label + '吃什麼' : '想吃哪家';
    if (!days.length) {
      $view.innerHTML = '<div class="card center"><p>目前沒有進行中的投票。</p><button class="btn" data-act="home">回首頁</button></div>';
      return;
    }
    $view.innerHTML = days.map(function (d) {
      return (days.length > 1 ? '<h3 class="vote-day">' + esc(d.label) + '</h3>' : '') +
        '<p class="small muted">' + esc(d.cutoffLabel) + ' 截止</p>' +
        d.types.map(function (t) {
          var voted = !!t.myVote;
          var wait = voted && t.countsPending;
          var total = voted && !wait ? t.candidates.reduce(function (n, c) { return n + (c.count || 0); }, 0) : 0;
          return '<div class="card"><div class="vote-head"><span class="tag type">' + esc(t.type) + '</span>' +
            '<span class="small muted">' + (voted ? '可改票' : '投完看票數') + '</span></div>' +
            t.candidates.map(function (c) {
              var me = c.id === t.myVote;
              var pct = voted && total ? Math.round((c.count || 0) * 100 / total) : 0;
              return '<button class="vote-opt' + (me ? ' me' : '') + '" data-act="castVote" data-date="' + esc(d.date) +
                '" data-type="' + esc(t.type) + '" data-id="' + esc(c.id) + '">' +
                (voted && !wait ? '<span class="vote-fill" style="width:' + pct + '%"></span>' : '') +
                '<span class="vote-dot"></span><span class="vote-name">' + esc(c.name) + '</span>' +
                (voted ? '<span class="vote-n">' + (wait ? '…' : (c.count || 0) + ' 票') + '</span>' : '') + '</button>';
            }).join('') + '</div>';
        }).join('');
    }).join('') + '<p class="small muted center-text">票最多的排進那天，臨時有狀況會再調整</p>' +
      '<button class="btn block vote-home" data-act="home">回首頁</button>';
  }

  var voteSending = {};
  var voteWant = {};

  function voteType(date, type) {
    var day = ((S.voteInfo && S.voteInfo.days) || []).filter(function (d) { return d.date === date; })[0];
    return day && day.types.filter(function (x) { return x.type === type; })[0];
  }

  function castVote(date, type, storeId) {
    var t = voteType(date, type);
    if (!t || t.myVote === storeId) return;
    if (!S.voteOk) S.voteOk = JSON.parse(JSON.stringify(S.voteInfo));
    var known = t.myVote && !t.countsPending;
    t.candidates.forEach(function (c) {
      if (!known) return;
      if (c.id === t.myVote) c.count = Math.max((c.count || 0) - 1, 0);
      if (c.id === storeId) c.count = (c.count || 0) + 1;
    });
    if (!known) t.countsPending = true;
    t.myVote = storeId;
    syncVoteCard(S.voteInfo);
    renderVote();
    var key = date + '|' + type;
    if (voteSending[key]) { voteWant[key] = storeId; return; }
    sendVote(date, type, storeId);
  }

  function sendVote(date, type, storeId) {
    var key = date + '|' + type;
    voteSending[key] = true;
    api('vote', { date: date, type: type, storeId: storeId }).then(function (d) {
      voteSending[key] = false;
      var next = voteWant[key];
      delete voteWant[key];
      if (next && next !== storeId) return sendVote(date, type, next);
      if (Object.keys(voteSending).some(function (k) { return voteSending[k]; })) return;
      S.voteInfo = d;
      S.voteOk = null;
      writeDay(VOTE_KEY, { d: d });
      syncVoteCard(d);
      if (S.view === 'vote') renderVote();
    }).catch(function (e) {
      voteSending[key] = false;
      delete voteWant[key];
      if (e && e.code === 'CLOSED') { S.voteOk = null; toast(e.message); return openVote(); }
      if (S.voteOk) { S.voteInfo = S.voteOk; S.voteOk = null; syncVoteCard(S.voteInfo); }
      if (S.view === 'vote') renderVote();
      toast('沒有投成功：' + ((e && e.message) || '網路不穩') + '，請再按一次');
    });
  }

  function syncVoteCard(d) {
    var v = S.home && S.home.vote;
    if (!v) return;
    var same = (d.days || []).filter(function (x) { return x.date === v.date; })[0];
    if (!same) return;
    v.types.forEach(function (t) {
      var n = same.types.filter(function (x) { return x.type === t.type; })[0];
      if (n) t.myVote = n.myVote;
    });
    if (!S.forId) saveHomeCache(S.home);
  }


  function openMenu(sessionId) {
    var pre = S.prefetch && S.prefetch[sessionId];
    if (pre) delete S.prefetch[sessionId];
    var fetchMenu = function () {
      return (pre || api('menu', { sessionId: sessionId })).catch(function (e) {
        if (pre) return api('menu', { sessionId: sessionId });
        throw e;
      });
    };
    var known = knownMenu(sessionId);
    if (known) {
      showMenu(known);
      var forId = S.forId;
      fetchMenu().then(function (d) {
        if (S.forId !== forId) return;
        keepMenu(d);
        freshMenu(d);
      }).catch(function () {});
      return;
    }
    setLoading('讀取菜單…');
    S.view = 'loading';
    fetchMenu().then(function (d) {
      keepMenu(d);
      if (S.view !== 'loading') return;
      showMenu(d);
    }).catch(showError);
  }

  function cartFromOrder(d) {
    return d.myOrder ? d.myOrder.lines.map(function (l) {
      return offCopy(l, { itemId: l.itemId, optionIds: l.optionIds.slice(), qty: l.qty, note: l.note, stale: !!l.stale, oldName: l.name });
    }) : [];
  }

  function showMenu(d) {
    S.menu = d;
    S.cart = cartFromOrder(d);
    S.cartStart = JSON.stringify(S.cart);
    S.search = '';
    S.lateFail = false;
    S.pickOpen = false;
    S.say = { text: '', rows: [] };
    restoreCartDraft();
    go('menu');
  }

  function freshMenu(d) {
    var m = S.menu;
    if (!m || m.session.id !== d.session.id || (S.view !== 'menu' && S.view !== 'cart')) return;
    if (JSON.stringify(d) === JSON.stringify(m)) return;
    var untouched = !cartChanged();
    S.menu = d;
    if (untouched) { S.cart = cartFromOrder(d); S.cartStart = JSON.stringify(S.cart); }
    var typing = document.activeElement && (document.activeElement.id === 'menuSearch' || document.activeElement.id === 'sayText');
    if (!$sheet.hidden || typing || S.busy) return;
    var y = window.scrollY;
    render();
    window.scrollTo(0, y);
  }

  function cartChanged() { return JSON.stringify(S.cart) !== S.cartStart; }

  function publicNote(note) {
    return String(note || '').split('；').filter(function (x) { return x.trim() && !/^\s*菜單版本/.test(x); }).join('；');
  }

  function menuImageLinks(list) {
    if (!list || !list.length) return '';
    var style = ' style="display:inline-block;margin:6px 12px 0 0;font-weight:600"';
    return '<p class="small" style="margin:0">' + list.map(function (url, i) {
      var label = list.length > 1 ? '📋 菜單圖 ' + (i + 1) : '📋 看菜單圖';
      return '<a href="' + esc(url) + '" target="_blank" rel="noopener"' + style + '>' + label + '</a>';
    }).join('') + '</p>';
  }

  function renderMenu() {
    var m = S.menu;
    $title.textContent = m.store.name;
    var cats = [];
    var sold = m.soldOut || [];
    m.items.concat(sold).forEach(function (i) { if (cats.indexOf(i.cat) < 0) cats.push(i.cat); });
    var counts = {};
    S.cart.forEach(function (l) { counts[l.itemId] = (counts[l.itemId] || 0) + l.qty; });

    var head = '<div class="store-info"><span class="tag type">' + esc(m.session.type) + '</span> ' +
      (m.session.late ? '<span class="tag warn">已截止・行政補單</span>'
        : m.session.open ? '<span class="tag cut">' + esc(m.session.cutoff) + ' 截止</span>' : '<span class="tag">已截止</span>') +
      (publicNote(m.store.note) ? '<p class="small muted">' + esc(publicNote(m.store.note)) + '</p>' : '') + menuImageLinks(m.store.menuImages) + '</div>';
    head += switchStoreHtml(m);
    if (m.myOrder && m.session.open) head += '<div class="notice">修改中・原訂單 $' + m.myOrder.total + '</div>';
    if (m.session.notice) head += '<div class="notice">公告：' + esc(m.session.notice) + '</div>';
    if (m.session.canceled) head += '<div class="notice">已取消，只能看菜單</div>';
    else if (!m.session.open) head += '<div class="notice">已截止，只能看菜單</div>';

    if (S.home && S.home.fb && !S.forId) head += '<p class="fb-menu-link"><button class="link-btn" data-act="fbMenu">回報這家菜單有錯</button></p>';
    if (m.session.open && sayOn()) head += sayCardHtml();
    if (m.session.open && !S.cart.length && !S.forId) head += lastOrderHtml();
    if (m.session.open && !S.cart.length) head += pickCardHtml();

    var chips = cats.length > 1 ? '<nav class="cats">' + cats.map(function (c, i) {
      return '<button class="chip' + (i === 0 ? ' on' : '') + '" data-act="cat" data-i="' + i + '">' + esc(c) + '</button>';
    }).join('') + '</nav>' : '';
    var tools = '<div class="menu-tools" id="menuTools"><div class="search">' +
      '<input id="menuSearch" type="search" placeholder="搜尋品項" autocomplete="off" value="' + esc(S.search || '') + '">' +
      '<button class="search-clear" data-act="clearSearch" aria-label="清除搜尋"' + (S.search ? '' : ' hidden') + '>×</button></div>' +
      chips + '</div>';

    var body = cats.map(function (c, ci) {
      return '<h3 class="cat-title" id="cat' + ci + '" data-ci="' + ci + '">' + esc(c) + '</h3><div class="item-list">' +
        m.items.filter(function (i) { return i.cat === c; }).map(function (i) {
          return '<button class="item' + (counts[i.id] ? ' picked' : '') + '" data-act="item" data-ci="' + ci + '" data-id="' + esc(i.id) + '" data-q="' + esc((i.name + ' ' + (i.desc || '')).toLowerCase()) + '"' + (m.session.open ? '' : ' disabled') + '>' +
            '<span><span class="name">' + esc(i.name) + '</span>' +
            (i.desc ? '<br><span class="desc">' + esc(i.desc) + '</span>' : '') + '</span>' +
            '<span class="price">' + (counts[i.id] ? '<span class="count">' + counts[i.id] + ' 份</span>' : '') + '$' + i.price + '</span></button>';
        }).join('') +
        sold.filter(function (i) { return i.cat === c; }).map(function (i) {
          return '<button class="item soldout" data-ci="' + ci + '" data-q="' + esc((i.name + ' ' + (i.desc || '')).toLowerCase()) + '" disabled>' +
            '<span><span class="name">' + esc(i.name) + '</span>' +
            (i.desc ? '<br><span class="desc">' + esc(i.desc) + '</span>' : '') + '</span>' +
            '<span class="price">今天售完</span></button>';
        }).join('') + '</div>';
    }).join('');

    var offBtn = m.session.open ? '<div class="item-list off-list"><button class="item offmenu' + (counts[OFF_ID] ? ' picked' : '') + '" data-act="item" data-id="' + OFF_ID + '">' +
      '<span><span class="name">' + esc(OFF_ITEM.name) + '</span></span>' +
      '<span class="price">' + (counts[OFF_ID] ? '<span class="count">' + counts[OFF_ID] + ' 份</span>' : '') + '＋</span></button></div>' : '';
    $view.innerHTML = head + tools + body + '<p class="center muted" id="noMatch" hidden>找不到符合的品項</p>' + offBtn;
    document.getElementById('menuSearch').addEventListener('input', function (e) { applySearch(e.target.value); });
    var sayEl = document.getElementById('sayText');
    if (sayEl) {
      sayEl.addEventListener('input', function (e) { S.say.text = e.target.value; });
      sayEl.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sayGo(); } });
    }
    if (S.search) applySearch(S.search); else spyCategory();
    if (m.session.open) showCartBar('查看購物車', function () { go('cart'); }, !S.cart.length);
  }

  function showCartBar(label, onClick, disabled, wide) {
    var n = S.cart.reduce(function (s, l) { return s + l.qty; }, 0);
    $bottom.classList.toggle('plain', !!wide);
    $bottom.innerHTML = '<div class="cd-bar" id="cdBar" hidden></div><div class="inner">' +
      (wide ? '' : '<div class="sum"><span class="small muted">共 ' + n + ' 份</span><br><b>$' + cartTotal() + '</b></div>') +
      '<button class="btn primary' + (wide ? ' send-big' : '') + '" id="bottomBtn"' + (disabled ? ' disabled' : '') + '>' + esc(label) + '</button></div>';
    $bottom.hidden = false;
    document.getElementById('bottomBtn').onclick = onClick;
  }


  function itemOf(id) { return id === OFF_ID ? OFF_ITEM : S.menu.items.filter(function (i) { return i.id === id; })[0]; }
  function isOff(l) { return !!l && l.itemId === OFF_ID; }
  function offOk(l) {
    var p = Number(l.price);
    return !!String(l.name || '').trim() && p >= 1 && p <= OFF_PRICE_MAX && Math.floor(p) === p;
  }
  function offCopy(from, to) {
    if (isOff(from)) { to.name = from.name; to.price = Number(from.price) || 0; }
    return to;
  }
  function lineName(l, item) {
    if (isOff(l)) return l.name || '';
    item = item || itemOf(l.itemId);
    return item ? item.name : (l.oldName || l.itemId);
  }
  function groupsOf(item) { return item.groupIds.map(function (g) { return S.menu.groups[g]; }); }

  function linePrice(l) {
    if (isOff(l)) return (Number(l.price) || 0) * l.qty;
    var item = itemOf(l.itemId);
    if (!item) return 0;
    var add = 0;
    groupsOf(item).forEach(function (g) {
      g.options.forEach(function (o) { if (l.optionIds.indexOf(o.id) >= 0) add += o.price; });
    });
    return (item.price + add) * l.qty;
  }
  function cartTotal() { return S.cart.reduce(function (s, l) { return s + (l.stale ? 0 : linePrice(l)); }, 0); }
  function isWhole(n) { return Math.abs(n - Math.round(n)) < 1e-6; }
  function wholeMsg() { return '合計 $' + cartTotal() + ' 不是整數，請調整數量'; }

  function optText(l) {
    var item = itemOf(l.itemId);
    if (!item) return '';
    return groupsOf(item).map(function (g) {
      var picked = g.options.filter(function (o) { return l.optionIds.indexOf(o.id) >= 0; });
      return picked.length ? g.name + '：' + picked.map(function (o) { return o.name + (o.price ? '(+' + o.price + ')' : ''); }).join('、') : '';
    }).filter(Boolean).join('；');
  }

  function ruleText(g) {
    if (g.single) return g.required ? '必選' : '';
    if (g.min === g.max) return '必選 ' + g.min;
    return g.min ? '選 ' + g.min + '～' + g.max : '最多 ' + g.max;
  }

  function groupOk(g, ids) {
    var n = g.options.filter(function (o) { return ids.indexOf(o.id) >= 0; }).length;
    return n >= g.min && n <= g.max;
  }


  var draft = null;

  function openItem(itemId, index) {
    var item = itemOf(itemId);
    if (!item) return;
    var base = index != null ? S.cart[index] : null;
    if (itemId === OFF_ID) {
      draft = { itemId: OFF_ID, optionIds: [], qty: base ? base.qty : 1, note: base ? base.note : '',
        name: base ? base.name : '', price: base ? String(base.price) : '', index: index, tried: false };
      S.sayFixing = null;
      draft.start = draftSig();
      S.sheetMode = 'item';
      renderSheet();
      $sheet.hidden = false;
      syncBack();
      return;
    }
    var ids = base && !base.stale ? base.optionIds.slice() : [];
    if (!base || base.stale) {
      groupsOf(item).forEach(function (g) {
        var defs = g.options.filter(function (o) { return o.def; }).slice(0, g.max);
        defs.forEach(function (o) { ids.push(o.id); });
      });
    }
    draft = { itemId: itemId, optionIds: ids, qty: base ? base.qty : 1, note: base ? base.note : '', index: index, tried: false };
    S.sayFixing = null;
    draft.start = draftSig();
    S.sheetMode = 'item';
    renderSheet();
    $sheet.hidden = false;
    syncBack();
  }

  function offDraftLine() {
    return { itemId: OFF_ID, qty: draft.qty, price: Number(draft.price) || 0, name: draft.name };
  }

  function renderOffSheet() {
    var bad = draft.tried;
    $sheetBody.innerHTML =
      '<div class="row"><h2>' + esc(OFF_ITEM.name) + '</h2></div>' +
      '<div class="group off-fields' + (bad && !offOk(offDraftLine()) ? ' bad' : '') + '">' +
      '<input id="offName" type="text" maxlength="20" value="' + esc(draft.name) + '" placeholder="品名，例如：白飯" aria-label="品名">' +
      '<input id="offPrice" type="number" inputmode="numeric" min="1" max="' + OFF_PRICE_MAX + '" step="1" value="' + esc(draft.price) + '" placeholder="單價" aria-label="單價">' +
      '</div>' +
      '<div class="group">' +
      '<div class="qty"><button data-sact="dec" aria-label="減少">−</button><span>' + draft.qty + '</span><button data-sact="inc" aria-label="增加">＋</button></div></div>' +
      '<input id="lineNote" type="text" maxlength="50" value="' + esc(draft.note) + '" placeholder="備註" aria-label="備註">' +
      '<div class="sheet-foot btn-row"><button class="btn" data-sact="close">取消</button>' +
      '<button class="btn primary" data-sact="save" id="offSave">' + offSaveLabel() + '</button></div>';
  }

  function offSaveLabel() {
    return (draft.index != null ? '更新' : '加入購物車') + '　$' + linePrice(offDraftLine());
  }

  function readOffFields() {
    var n = document.getElementById('offName'), p = document.getElementById('offPrice');
    if (n) draft.name = n.value;
    if (p) draft.price = p.value;
  }

  function renderSheet() {
    if (draft.itemId === OFF_ID) return renderOffSheet();
    var item = itemOf(draft.itemId);
    var groups = groupsOf(item);
    $sheetBody.innerHTML =
      '<div class="row"><h2>' + esc(item.name) + '</h2><b>$' + item.price + '</b></div>' +
      (item.desc ? '<p class="small muted" style="margin:4px 0 0">' + esc(item.desc) + '</p>' : '') +
      groups.map(function (g) {
        var bad = draft.tried && !groupOk(g, draft.optionIds);
        return '<div class="group' + (bad ? ' bad' : '') + '"><div class="group-head"><b>' + esc(g.name) + '</b>' +
          (ruleText(g) ? '<span class="tag' + (g.required ? ' warn' : '') + '">' + ruleText(g) + '</span>' : '') + '</div><div class="opts">' +
          g.options.map(function (o) {
            var on = draft.optionIds.indexOf(o.id) >= 0;
            return '<button class="opt' + (on ? ' on' : '') + '" data-sact="opt" data-g="' + esc(g.id) + '" data-o="' + esc(o.id) + '" aria-pressed="' + on + '">' +
              esc(o.name) + (o.price ? '<small>+' + o.price + '</small>' : '') + '</button>';
          }).join('') + '</div></div>';
      }).join('') +
      '<div class="group">' +
      '<div class="qty"><button data-sact="dec" aria-label="減少">−</button><span>' + draft.qty + '</span><button data-sact="inc" aria-label="增加">＋</button></div></div>' +
      '<input id="lineNote" type="text" maxlength="50" value="' + esc(draft.note) + '" placeholder="備註，例如：飯少、不要香菜" aria-label="備註">' +
      '<div class="sheet-foot btn-row"><button class="btn" data-sact="close">取消</button>' +
      '<button class="btn primary" data-sact="save">' + (draft.index != null ? '更新' : '加入購物車') + '　$' + linePrice(draft) + '</button></div>';
  }

  $sheetBody.addEventListener('click', function (e) {
    var b = e.target.closest('[data-sact]');
    if (!b) return;
    var noteEl = document.getElementById('lineNote');
    if (noteEl) draft.note = noteEl.value;
    readOffFields();
    var act = b.dataset.sact;
    if (act === 'close') return closeSheet();
    if (act === 'save' && draft.itemId === OFF_ID) {
      draft.name = String(draft.name || '').replace(/\s+/g, ' ').trim();
      var ol = offDraftLine();
      if (!offOk(ol)) {
        draft.tried = true; renderSheet();
        return toast(!draft.name ? '請填品名' : '單價請填 1～' + OFF_PRICE_MAX + ' 的整數');
      }
      var offLine = { itemId: OFF_ID, optionIds: [], qty: draft.qty, note: draft.note.trim(), stale: false, name: ol.name, price: ol.price };
      if (draft.index != null) S.cart[draft.index] = offLine; else S.cart.push(offLine);
      closeSheet();
      toast(draft.index != null ? '已更新' : '已加入購物車');
      return render();
    }
    if (act === 'inc') {
      if (draft.qty >= MAX_QTY) return toast('同一行最多 ' + MAX_QTY + ' 份');
      draft.qty += 1;
    }
    if (act === 'dec') draft.qty = Math.max(1, draft.qty - 1);
    if (act === 'opt') {
      var g = S.menu.groups[b.dataset.g];
      var id = b.dataset.o;
      var i = draft.optionIds.indexOf(id);
      if (i >= 0) {
        draft.optionIds.splice(i, 1);
      } else if (g.single) {
        g.options.forEach(function (o) { var k = draft.optionIds.indexOf(o.id); if (k >= 0) draft.optionIds.splice(k, 1); });
        draft.optionIds.push(id);
      } else {
        var n = g.options.filter(function (o) { return draft.optionIds.indexOf(o.id) >= 0; }).length;
        if (n >= g.max) return toast('「' + g.name + '」最多選 ' + g.max + ' 個');
        draft.optionIds.push(id);
      }
    }
    if (act === 'save') {
      var item = itemOf(draft.itemId);
      var badG = groupsOf(item).filter(function (g) { return !groupOk(g, draft.optionIds); })[0];
      if (badG) { draft.tried = true; renderSheet(); return toast('「' + badG.name + '」還沒選好（' + ruleText(badG) + '）'); }
      var line = { itemId: draft.itemId, optionIds: draft.optionIds.slice(), qty: draft.qty, note: draft.note.trim(), stale: false };
      if (draft.index != null) S.cart[draft.index] = line; else S.cart.push(line);
      if (S.sayFixing != null && draft.index == null && S.say && S.say.rows[S.sayFixing]) S.say.rows.splice(S.sayFixing, 1);
      S.sayFixing = null;
      closeSheet();
      toast(draft.index != null ? '已更新' : '已加入購物車');
      return render();
    }
    renderSheet();
  });
  $sheetBody.addEventListener('input', function (e) {
    if (!draft || draft.itemId !== OFF_ID || (e.target.id !== 'offPrice' && e.target.id !== 'offName')) return;
    readOffFields();
    var b = document.getElementById('offSave');
    if (b) b.textContent = offSaveLabel();
  });
  $sheet.querySelector('[data-close]').addEventListener('click', askCloseSheet);

  function closeSheet() { $sheet.hidden = true; syncBack(); }

  function draftSig() {
    var noteEl = document.getElementById('lineNote');
    var note = noteEl && !$sheet.hidden ? noteEl.value : draft.note;
    if (draft.itemId === OFF_ID && !$sheet.hidden) readOffFields();
    var off = draft.itemId === OFF_ID ? [String(draft.name || '').trim(), String(draft.price || '')] : [];
    return JSON.stringify([draft.optionIds.slice().sort(), draft.qty, String(note || '').trim()].concat(off));
  }
  function askCloseSheet() {
    if ($sheet.hidden || !draft || S.sheetMode === 'pick' || S.sheetMode === 'proxy') return closeSheet();
    if (draftSig() !== draft.start && !window.confirm('還沒加入購物車，要放棄嗎？')) return;
    closeSheet();
  }


  function lineHtml(l, i, editable) {
    var item = itemOf(l.itemId);
    var so = !item && S.menu && (S.menu.soldOut || []).filter(function (x) { return x.id === l.itemId; })[0];
    var name = isOff(l) ? l.name : item ? item.name : so ? so.name : (l.oldName || l.itemId);
    var price = l.stale ? '' : '$' + (l.sub != null ? l.sub : linePrice(l));
    return '<div class="line' + (l.stale ? ' stale' : '') + '">' +
      '<div class="row"><b>' + esc(name) + ' × ' + l.qty + '</b><b>' + price + '</b></div>' +
      (l.stale ? '<div class="note">' + (so ? '今天售完了，請刪除' : '菜單已變動，' + (item ? '請按「修改」重新選擇' : '這個品項已下架，請刪除')) + '</div>' : '') +
      (!l.stale && optText(l) ? '<div class="opts-text">' + esc(optText(l)) + '</div>' : '') +
      (l.note ? '<div class="note">備註：' + esc(l.note) + '</div>' : '') +
      (editable ? '<div class="btn-row">' +
        '<button class="btn danger" data-act="del" data-i="' + i + '">刪除</button>' +
        (item ? '<button class="btn" data-act="edit" data-i="' + i + '">修改</button>' : '') + '</div>' : '') +
      '</div>';
  }

  function sendLabel() {
    return (S.menu && S.menu.myOrder ? '送出修改' : '送出訂單') + ' $' + cartTotal();
  }

  function renderCart() {
    var m = S.menu;
    $title.textContent = '購物車';
    if (!S.cart.length && m.myOrder && m.session.open) {
      $view.innerHTML = '<div class="card center"><p><b>購物車已清空，要取消這筆訂單嗎？</b></p>' +
        '<p class="small muted">原本的 $' + m.myOrder.total + ' 訂單還在，沒有取消前仍算數。</p>' +
        '<div class="btn-row"><button class="btn danger" data-act="cancel" data-id="' + esc(m.session.id) + '">取消這筆訂單</button>' +
        '<button class="btn" data-act="back">回菜單</button></div></div>';
      return;
    }
    if (!S.cart.length) {
      $view.innerHTML = '<div class="card center"><p>購物車是空的。</p><button class="btn" data-act="back">回菜單</button></div>';
    } else {
      $view.innerHTML = (S.forId ? '<div class="notice">記在 <b>' + esc(S.forName) + '</b> 名下（行政代點）</div>' : '') +
        (S.lateFail ? lateFailHtml()
          : '<div class="notice unsent">⚠ 還沒送出</div>') +
        '<div class="card"><div class="row"><h2>' + esc(m.store.name) + '</h2><span class="tag type">' + esc(m.session.type) + '</span></div>' +
        '<p class="small muted">' + esc(m.session.cutoff) + ' 截止</p>' +
        S.cart.map(function (l, i) { return lineHtml(l, i, true); }).join('') +
        '<div class="total-row"><span>總金額</span><span>$' + cartTotal() + '</span></div></div>' +
        (isWhole(cartTotal()) ? '' : '<div class="notice">' + wholeMsg() + '才能送出。</div>') +
        '<button class="btn block" data-act="back">＋ 繼續加點</button>';
    }
    var stale = S.cart.some(function (l) { return l.stale; });
    var odd = !isWhole(cartTotal());
    if (S.lateFail) return showCartBar('已截止，請找行政補單', submitOrder, true, true);
    showCartBar(stale ? '請先處理標示的品項' : (odd ? '金額需為整數' : sendLabel()), submitOrder, !S.cart.length || stale || odd || S.busy, true);
  }

  function lateFailHtml() {
    return '<div class="notice late-fail"><b>已過截止時間，這張單送不出去。</b><br>請找行政幫你補單，可以先複製購物車內容貼給行政。' +
      '<button class="btn primary block" data-act="copyCart" style="margin-top:8px">複製購物車內容</button>' +
      '<textarea id="cartText" class="copy-box" readonly hidden></textarea></div>';
  }
  function cartText() {
    var m = S.menu;
    return [m.session.type + '・' + m.store.name + '（' + m.session.date + '）', '訂購人：' + (S.forId ? S.forName : (m.userName || ''))]
      .concat(S.cart.map(function (l) {
        var o = !l.stale && optText(l);
        return '- ' + lineName(l) + ' ×' + l.qty + (o ? '（' + o + '）' : '') +
          (l.note ? ' 備註：' + l.note : '') + (l.stale ? '' : '　$' + linePrice(l));
      }), ['合計 $' + cartTotal()]).join('\n');
  }
  function copyCart() {
    var text = cartText();
    var box = document.getElementById('cartText');
    function fallback() {
      box.value = text; box.hidden = false;
      box.style.height = (text.split('\n').length * 22 + 26) + 'px';
      box.focus(); box.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (x) {}
      if (ok) { box.hidden = true; toast('已複製，可以貼給行政'); }
      else toast('請長按下方文字框，全選後複製');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('已複製，可以貼給行政'); }, fallback);
    } else fallback();
  }

  function submitOrder() {
    if (S.busy) return;
    if (!isWhole(cartTotal())) return alertMsg(wholeMsg());
    if (S.menu.myOrder && !confirmOthersOrder(S.menu.myOrder, '改單')) return;
    var placed = placedAt(S.menu.session.id);
    if (placed && !window.confirm('這一團行政已在 ' + placed + ' 向店家下單。\n' + (S.forId ? '幫 ' + S.forName + ' ' : '') +
      (S.menu.myOrder ? '改單' : '補單') + '後，記得另外打電話告訴店家。\n\n確定要送出嗎？')) return;
    if (!placed && S.menu.session.late && !window.confirm('這一團已經截止，確定要' + (S.forId ? '幫 ' + S.forName + ' ' : '') + '補單嗎？')) return;
    S.busy = true;
    var btn = document.getElementById('bottomBtn');
    btn.disabled = true; btn.textContent = '送出中…';
    var lines = S.cart.map(function (l) { return offCopy(l, { itemId: l.itemId, optionIds: l.optionIds, qty: l.qty, note: l.note }); });
    var sent = S.cart.map(function (l) { return Object.assign({}, l); });
    var shown = cartTotal();
    api('submit', { sessionId: S.menu.session.id, lines: lines }, function () {
      btn.textContent = '排隊中，請稍候…';
      toast('現在點餐的人比較多，正在排隊，請不要關掉畫面');
    }).then(function (r) {
      S.busy = false;
      clearCartDraft(S.menu.session.id);
      forgetMenu(S.menu.session.id);
      if (!S.forId) saveLastOrder(S.menu, sent);
      var changed = Number(r.total) !== shown;
      if (changed && Array.isArray(r.subs) && r.subs.length === sent.length) sent.forEach(function (l, i) { l.sub = r.subs[i]; });
      S.done = { menu: S.menu, lines: sent, total: r.total, edited: !!S.menu.myOrder, shown: changed ? shown : null };
      go('done');
      return loadHome(true);
    }).catch(function (e) {
      S.busy = false;
      if (e.code === 'CLOSED' && /截止/.test(e.message || '')) {
        S.lateFail = true;
        render();
        loadHome(true);
        return;
      }
      btn.disabled = false; btn.textContent = sendLabel();
      if (e.code === 'MENU') forgetMenu(S.menu.session.id);
      alertMsg(e.message);
    });
  }

  function placedAt(sessionId) {
    var ses = ((S.home && S.home.sessions) || []).filter(function (x) { return x.id === sessionId; })[0];
    if (!ses || !ses.progress) return '';
    return ses.progress === '已下單' ? (ses.progressTime || '稍早') : '稍早';
  }

  function cancelOrder(sessionId) {
    var ses = ((S.home && S.home.sessions) || []).filter(function (x) { return x.id === sessionId; })[0];
    var mo = ses && ses.myOrder;
    var paidAmt = mo ? (mo.paid ? Number(mo.total) || 0 : Number(mo.credit) || 0) : 0;
    var payLine = paidAmt > 0 ? '\n\n' + (S.forId ? '這張單' : '你') + '已付款 $' + paidAmt + '：截止前重新點會自動抵用；不點了請找行政退錢。' : '';
    var placed = placedAt(sessionId);
    var placedLine = placed ? '\n\n這一團行政已在 ' + placed + ' 向店家下單，取消後記得另外打電話告訴店家。' : '';
    if (!confirmOthersOrder(mo, '取消')) return;
    if (!window.confirm((S.forId ? '確定要取消 ' + S.forName + ' 在這一團的訂單嗎？' : '確定要取消這一團的訂單嗎？\n取消後，截止前還可以重新點。') + payLine + placedLine)) return;
    setLoading('取消中…');
    api('cancel', { sessionId: sessionId }, function () { setLoading('排隊中，請稍候…'); }).then(function () {
      clearCartDraft(sessionId);
      forgetMenu(sessionId);
      toast('訂單已取消');
      return loadHome();
    }).catch(showError);
  }


  function openHistory() {
    var known = !S.forId && (readDay(HIST_KEY) || {}).d;
    if (known) {
      S.history = known;
      go('history');
      api('history').then(function (d) {
        if (d.forName) return;
        writeDay(HIST_KEY, { d: d });
        if (S.view !== 'history' || S.forId) return;
        var changed = JSON.stringify(d) !== JSON.stringify(S.history);
        S.history = d;
        if (changed) { var y = window.scrollY; render(); window.scrollTo(0, y); }
      }).catch(function () {});
      return;
    }
    setLoading('讀取訂單…');
    S.view = 'history';
    api('history').then(function (d) {
      if (!S.forId && !d.forName) writeDay(HIST_KEY, { d: d });
      if (S.view !== 'history') return; S.history = d; go('history');
    }).catch(showError);
  }

  function walletHistCard(w) {
    return '<details class="card wallet-card"><summary class="row"><span>💜 儲值餘額</span><b class="wallet-amt">$' + esc(w.balance) + '</b></summary>' +
      (w.paused ? '<p class="small muted wallet-paused">' + WALLET_PAUSED + '</p>' : '') +
      (w.rows.length ? w.rows.map(function (r) {
        return '<div class="row small wallet-row"><span>' + esc(String(r.date).slice(5).replace('-', '/')) + ' ' + esc(r.type) + '</span>' +
          '<span><b class="' + (r.amount < 0 ? 'neg' : 'pos') + '">' + (r.amount > 0 ? '+' : '−') + Math.abs(r.amount) + '</b>　餘額 $' + esc(r.balance) + '</span></div>';
      }).join('') : '<p class="small muted">還沒有儲值紀錄。</p>') + '</details>';
  }

  function renderHistory() {
    var d = S.history;
    $title.textContent = d.forName ? d.forName + ' 的訂單' : '我的訂單';
    var html = '<div class="card"><div class="row"><span>尚未付款</span><b style="font-size:calc(22px * var(--fs))">$' + d.unpaid + '</b></div></div>';
    if (d.wallet) html += walletHistCard(d.wallet);
    if (!d.orders.length) html += '<p class="center muted">還沒有訂單紀錄。</p>';
    html += d.orders.map(function (o) {
      var st = o.status === '取消' ? '<span class="tag">' + (o.cancelBy ? '行政' + esc(o.cancelBy) + '取消' : '已取消') + '</span>'
        : o.status === '團取消' ? '<span class="tag warn">開團取消</span>'
        : payTag(o);
      if (o.proxyBy) st = '<span class="tag">行政代點</span> ' + st;
      return '<div class="card"><div class="row"><span class="small muted">' + esc(o.date) + '・' + esc(o.type) + '</span><span>' + st + '</span></div>' +
        '<div class="row"><h3>' + esc(o.storeName) + '</h3><b>$' + o.total + '</b></div>' +
        o.lines.map(function (l) {
          return '<div class="line"><div class="row"><span>' + esc(l.name) + ' × ' + l.qty + '</span><span>$' + l.sub + '</span></div>' +
            (l.options ? '<div class="opts-text">' + esc(l.options) + '</div>' : '') +
            (l.note ? '<div class="note">備註：' + esc(l.note) + '</div>' : '') + '</div>';
        }).join('') + '</div>';
    }).join('');
    $view.innerHTML = html;
  }


  function renderDone() {
    var d = S.done;
    var m = d.menu;
    $title.textContent = d.edited ? '訂單已修改' : '訂單已送出';
    var next = ((S.home && S.home.sessions) || []).filter(function (s) {
      return s.open && !s.canceled && !s.myOrder && s.id !== m.session.id;
    })[0];
    $view.innerHTML = '<div class="card done">' +
      '<div class="done-mark" aria-hidden="true">✓</div>' +
      '<h2 class="center-text">' + (d.edited ? '訂單已修改' : '訂單已送出') + '</h2>' +
      '<p class="center-text small muted">' + esc(m.store.name) + '</p>' +
      d.lines.map(function (l, i) { return lineHtml(l, i, false); }).join('') +
      '<div class="total-row"><span>總金額</span><span>$' + d.total + '</span></div></div>' +
      (d.shown != null ? '<div class="notice">價格剛更新：購物車顯示 $' + d.shown + '，實際金額 $' + d.total + '（以這個為準）。</div>' : '') +
      (S.forId ? '<div class="notice">已記在 ' + esc(S.forName) + ' 名下（行政代點）</div>' : '') +
      (S.forId
        ? (next ? '<button class="btn block" data-act="menu" data-id="' + esc(next.id) + '">接著幫 ' + esc(S.forName) + ' 點' + esc(next.type) + '：' + esc(next.storeName) + '</button><div style="height:8px"></div>' : '') +
          '<div class="btn-row"><button class="btn" data-act="home">繼續幫 ' + esc(S.forName) + ' 點</button>' +
          '<button class="btn primary" data-act="proxyOff">改回自己</button></div>'
        : next ? '<div class="btn-row next-row"><button class="btn" data-act="home">回首頁</button>' +
          '<button class="btn" data-act="menu" data-id="' + esc(next.id) + '">' + typeIcon(next.type) + ' 點' + esc(next.type) + '</button></div>'
        : '<button class="btn block" data-act="home">回首頁</button>');
  }


  function typeIcon(type) { return type === '飲料' ? '🥤' : '🍱'; }

  function otherOpenSession(id) {
    return ((S.home && S.home.sessions) || []).filter(function (s) {
      return s.open && !s.late && !s.canceled && s.id !== id;
    })[0] || null;
  }

  function orderedOther(id) {
    return ((S.home && S.home.sessions) || []).some(function (s) { return s.id !== id && !s.canceled && s.myOrder; });
  }

  function switchStoreHtml(m) {
    if (!m.session.open) return '';
    var o = otherOpenSession(m.session.id);
    if (!o) return '';
    var st = o.myOrder ? '已點 $' + o.myOrder.total : (draftCount(o.id) ? '購物車還沒送出' : '');
    return '<button class="switch-store" data-act="switchStore" data-id="' + esc(o.id) + '">' +
      '<span>' + typeIcon(o.type) + ' 切換到' + esc(o.type) + '：' + esc(o.storeName) + (st ? ' <small>（' + esc(st) + '）</small>' : '') + '</span><span aria-hidden="true">›</span></button>';
  }

  function switchStore(id) {
    if (S.menu && S.menu.session.open && S.cart.length && cartChanged()) {
      saveCartDraft();
      toast('「' + S.menu.store.name + '」的購物車已暫存，記得回來送出');
    }
    openMenu(id);
  }


  function remindToggleHtml() {
    var on = !!(S.home.remind && S.home.remind.on);
    var auto = !on && !!(S.home.remind && S.home.remind.autoOff);
    return '<button class="remind-tg' + (on ? ' on' : '') + '" data-act="remindToggle" role="switch" aria-checked="' + on + '">' +
      (auto ? '😴 提醒已自動關閉' : '🔔 截止提醒') + ' <span class="tg" aria-hidden="true"></span></button>';
  }

  function remindToggle() {
    if (!S.home || !S.home.remind) return;
    var on = !S.home.remind.on;
    var wasAuto = !!S.home.remind.autoOff;
    S.home.remind.on = on;
    if (on) S.home.remind.autoOff = false;
    var y = window.scrollY; render(); window.scrollTo(0, y);
    showPop(on ? '🔔 已開啟截止提醒' : '🔕 已關閉截止提醒', on
      ? '今天還沒點餐的話，截止前約 10 分鐘「YK中午吃什麼」會用 LINE 私訊提醒你。<br><span class="small muted">1. 已點一家就不會收到<br>2. 要先加「YK中午吃什麼」好友才收得到<br>3. 連續 5 天沒點會自動關閉提醒</span>'
      : '之後不會再收到截止前的 LINE 私訊。<br><span class="small muted">想再收到，再按一次開關就好。</span>');
    api('setRemind', { on: on }).then(function (r) {
      if (S.home && S.home.remind && r && typeof r.on === 'boolean') S.home.remind.on = r.on;
    }).catch(function (e) {
      if (S.home && S.home.remind) { S.home.remind.on = !on; S.home.remind.autoOff = wasAuto; }
      if (S.view === 'home') { var y2 = window.scrollY; render(); window.scrollTo(0, y2); }
      hidePop();
      alertMsg('截止提醒沒有存成功，已改回原本的設定。\n' + ((e && e.message) || ''));
    });
  }


  function fontToggleHtml() {
    var on = bigOn();
    return '<button class="remind-tg font-tg' + (on ? ' on' : '') + '" data-act="fontToggle" role="switch" aria-checked="' + on + '">' +
      '<b>Aa</b> 大字 <span class="tg" aria-hidden="true"></span></button>';
  }

  function fontToggle() {
    var on = !bigOn();
    try { localStorage.setItem(BIG_KEY, on ? '1' : '0'); } catch (x) {}
    applyBig(on);
    var y = window.scrollY; render(); window.scrollTo(0, y);
    toast(on ? '已改成大字' : '已改回一般字');
  }

  var $pop = document.createElement('div');
  $pop.className = 'guide-wrap';
  $pop.hidden = true;
  document.body.appendChild($pop);
  function showPop(title, html) {
    $pop.innerHTML = '<div class="sheet-backdrop" data-pop="x"></div>' +
      '<section class="guide pop" role="dialog" aria-modal="true" aria-labelledby="popTitle">' +
      '<h2 id="popTitle">' + esc(title) + '</h2><p>' + html + '</p>' +
      '<div class="btn-row"><button class="btn primary" data-pop="x">知道了</button></div></section>';
    $pop.hidden = false;
  }
  function hidePop() { $pop.hidden = true; }
  $pop.addEventListener('click', function (e) { if (e.target.closest('[data-pop]')) hidePop(); });


  var DRAFT_KEY = 'yk_cart_v1';

  function readStore(key) {
    try { return JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (x) { return {}; }
  }
  function writeStore(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); } catch (x) {}
  }

  function draftKey(sessionId) { return S.forId ? S.forId + '|' + sessionId : sessionId; }

  function readDrafts() {
    var all = readStore(DRAFT_KEY);
    var today = localToday();
    Object.keys(all).forEach(function (k) { if (!all[k] || all[k].date !== today) delete all[k]; });
    return all;
  }

  function plainLines(lines) {
    return lines.map(function (l) {
      var item = itemOf(l.itemId);
      return offCopy(l, { itemId: l.itemId, optionIds: l.optionIds.slice(), qty: l.qty, note: l.note || '', name: item ? item.name : (l.oldName || l.name || '') });
    });
  }

  function saveCartDraft() {
    if (!S.menu || !S.menu.session.open) return;
    var all = readDrafts();
    var id = draftKey(S.menu.session.id);
    if (S.cart.length && cartChanged()) all[id] = { date: localToday(), cart: plainLines(S.cart) };
    else delete all[id];
    writeStore(DRAFT_KEY, all);
  }

  function clearCartDraft(sessionId) {
    var all = readDrafts();
    delete all[draftKey(sessionId)];
    writeStore(DRAFT_KEY, all);
  }

  function draftCount(sessionId) {
    var d = readDrafts()[draftKey(sessionId)];
    return d ? d.cart.reduce(function (s, l) { return s + (Number(l.qty) || 0); }, 0) : 0;
  }

  function lineValid(l) {
    if (isOff(l)) return offOk(l);
    var item = itemOf(l.itemId);
    if (!item) return false;
    var all = {};
    groupsOf(item).forEach(function (g) { g.options.forEach(function (o) { all[o.id] = true; }); });
    if (!(l.optionIds || []).every(function (id) { return all[id]; })) return false;
    return groupsOf(item).every(function (g) { return groupOk(g, l.optionIds || []); });
  }

  function restoreCartDraft() {
    var d = readDrafts()[draftKey(S.menu.session.id)];
    if (!d || !S.menu.session.open) return;
    S.cart = d.cart.map(function (l) {
      return offCopy(l, { itemId: l.itemId, optionIds: (l.optionIds || []).slice(), qty: Math.min(MAX_QTY, Math.max(1, Number(l.qty) || 1)),
        note: l.note || '', stale: !lineValid(l), oldName: l.name });
    });
    toast('已帶回上次還沒送出的購物車');
  }


  var LAST_KEY = 'yk_last_v1';

  function saveLastOrder(menu, lines) {
    var all = readStore(LAST_KEY);
    all[menu.store.name] = { date: menu.session.date || localToday(), lines: plainLines(lines.filter(function (l) { return !l.stale; })) };
    var keys = Object.keys(all).sort(function (a, b) { return all[a].date < all[b].date ? 1 : -1; });
    keys.slice(40).forEach(function (k) { delete all[k]; });
    writeStore(LAST_KEY, all);
  }

  function lastOrder() {
    var r = readStore(LAST_KEY)[S.menu.store.name];
    return r && r.lines && r.lines.length ? r : null;
  }

  function lastOrderHtml() {
    var r = lastOrder();
    if (!r) return '';
    var md = String(r.date).split('-');
    var when = md.length === 3 ? (+md[1]) + '/' + (+md[2]) : esc(r.date);
    return '<div class="card reorder"><div class="row"><b>上次在這家點的</b><span class="small muted">' + when + '</span></div>' +
      '<p class="small" style="margin:6px 0 0">' + r.lines.map(function (l) {
        var ll = { itemId: l.itemId, optionIds: l.optionIds || [] };
        var ot = lineValid(ll) ? (isDrink() ? shortOpt(ll) : optText(ll)) : '';
        var extra = [ot, l.note].filter(Boolean).join('；');
        return esc(l.name) + ' × ' + l.qty + (extra ? '（' + esc(extra) + '）' : '');
      }).join('、') + '</p>' +
      '<div class="btn-row"><button class="btn" data-act="reorder">加入購物車</button></div></div>';
  }

  function addLastOrder() {
    var r = lastOrder();
    if (!r) return;
    var ok = 0, bad = 0;
    r.lines.forEach(function (l) {
      if (!lineValid(l)) { bad++; return; }
      S.cart.push(offCopy(l, { itemId: l.itemId, optionIds: (l.optionIds || []).slice(), qty: Math.min(MAX_QTY, Math.max(1, Number(l.qty) || 1)), note: l.note || '', stale: false }));
      ok++;
    });
    if (!ok) return toast('上次點的品項都已下架或變動，請重新選');
    toast('已加入 ' + ok + ' 項' + (bad ? '，有 ' + bad + ' 項菜單已變動沒有加入' : '') + '，價格以今天菜單為準');
    render();
  }


  var PICK_KEY = 'yk_pick_v1';
  var PICK_N_KEY = 'yk_pickn_v1';
  var PICK_MAX = 4;
  var PICK_FOOD_KINDS = [
    ['飯', /飯|丼|便當|粥|燴/],
    ['麵', /麵|冬粉|米粉|粿仔|河粉|烏龍|粄條|板條|米苔目/],
    ['水餃・鍋貼', /餃|鍋貼|餛飩|抄手/],
    ['湯', /湯|羹/]
  ];
  var PICK_FOOD_OTHER = '小菜・單點';
  function foodKind(item) {
    var order = [PICK_FOOD_KINDS[1], PICK_FOOD_KINDS[2], PICK_FOOD_KINDS[0], PICK_FOOD_KINDS[3]];
    var i;
    for (i = 0; i < order.length; i++) if (order[i][1].test(item.name)) return order[i][0];
    for (i = 0; i < order.length; i++) if (order[i][1].test(item.cat || '')) return order[i][0];
    return PICK_FOOD_OTHER;
  }
  var PICK_KINDS = [
    ['咖啡', /咖啡|美式|濃縮|cafe|coffee/i],
    ['奶茶・鮮奶', /奶|拿鐵|歐蕾|乳|牛|芝士|芝芝|布蕾|可可|優格|優酪|阿華田|巧克力/],
    ['水果茶・果汁', /果|檸|橙|柳丁|葡萄|莓|芒|百香|鳳梨|旺來|蘋果|西瓜|梅|多多|養樂多|桑椹|柚|桔|橘|蔗|椰|蔓越|荔枝|奇異|蜜桃|青提|酪梨|洛神|山楂|仙楂/],
    ['純茶', /茶|青|紅|綠|烏龍|鐵觀音|普洱|四季春|萱|翡翠|觀音|碧螺|包種|東方美人|錫蘭|伯爵|玉露|梨山|阿里山|拉拉山|原葉|茉莉|紅玉|冬片/]
  ];
  var PICK_KIND_OTHER = '冬瓜・仙草・其他';
  function drinkKind(item) {
    for (var i = 0; i < PICK_KINDS.length; i++) if (PICK_KINDS[i][1].test(item.name)) return PICK_KINDS[i][0];
    return PICK_KIND_OTHER;
  }
  var PICK_SWEET = ['無糖', '一分', '三分', '五分'];
  var PICK_ICE = ['去冰', '微冰', '少冰', '正常冰', '熱飲'];
  var PICK_ENOUGH = '🙅 夠了喔！再抽也不會更好吃，就這個吧 😆';

  function isDrink() { return S.menu && S.menu.session.type === '飲料'; }

  function hotList() {
    var h = S.menu && S.menu.hot;
    return h && h.list ? h.list.filter(function (x) { return itemOf(x.itemId); }) : [];
  }
  function hotTop() { return S.menu.hot && S.menu.hot.ok ? hotList().slice(0, 3) : []; }
  function hotOf(id) { return hotList().filter(function (x) { return x.itemId === id; })[0]; }

  function defaultIds(item) {
    var ids = [];
    groupsOf(item).forEach(function (g) {
      g.options.filter(function (o) { return o.def; }).slice(0, g.max).forEach(function (o) { ids.push(o.id); });
    });
    return ids;
  }

  function quickLine(itemId) {
    var item = itemOf(itemId);
    if (!item) return null;
    var h = hotOf(itemId);
    var line = { itemId: itemId, optionIds: h && h.optionIds ? h.optionIds.slice() : [], qty: 1, note: '', stale: false };
    if (!(h && h.optionIds && lineValid(line))) line.optionIds = defaultIds(item);
    return line;
  }

  function applyDrinkPref(line) {
    if (!isDrink()) return line;
    var p = pickPrefs();
    var item = itemOf(line.itemId);
    groupsOf(item).forEach(function (g) {
      var want = /甜度/.test(g.name) ? p.sweet : (/冰|溫度/.test(g.name) ? p.ice : '');
      if (!want || !g.single) return;
      var o = g.options.filter(function (x) { return x.name === want; })[0];
      if (!o) return;
      line.optionIds = line.optionIds.filter(function (id) { return !g.options.some(function (x) { return x.id === id; }); });
      line.optionIds.push(o.id);
    });
    return line;
  }

  function addQuick(line) {
    if (!line) return toast('這個品項已下架');
    var item = itemOf(line.itemId);
    if (!lineValid(line)) { toast('請選一下「' + item.name + '」的選項'); return openItem(line.itemId, null); }
    S.cart.push(line);
    var ot = isDrink() ? shortOpt(line) : optText(line);
    toast('已加入 ' + item.name + (ot ? '（' + ot + '）' : ''));
    render();
  }

  function shortOpt(l) {
    var item = itemOf(l.itemId);
    if (!item) return '';
    var names = [];
    groupsOf(item).forEach(function (g) {
      g.options.forEach(function (o) { if (l.optionIds.indexOf(o.id) >= 0) names.push(o.name); });
    });
    return names.join('・');
  }

  function pickCardHtml() {
    var word = isDrink() ? '喝' : '吃';
    if (!S.pickOpen) {
      var first = hotTop()[0];
      var more = first ? esc(itemOf(first.itemId).name) + ' ›' : '›';
      return '<button class="card pick-fold" data-act="pickOpen"><span class="pick-q">🤔 不知道' + word + '什麼？</span><span class="pick-more">' + more + '</span></button>';
    }
    var top = hotTop();
    var rows = top.map(function (h, i) {
      var l = quickLine(h.itemId);
      var item = itemOf(h.itemId);
      var ot = isDrink() ? shortOpt(l) : optText(l);
      var sub = h.people + ' 人點過' + (ot ? '・' + ot : '');
      return '<div class="pick-row"><span class="rk">' + (i + 1) + '</span><div class="tx"><div class="nm">' + esc(item.name) + '</div>' +
        '<div class="sb">' + esc(sub) + '</div></div><b>$' + linePrice(l) + '</b>' +
        '<button class="btn" data-act="hotAdd" data-id="' + esc(h.itemId) + '">加入</button></div>';
    }).join('');
    return '<div class="card pick"><div class="row"><h3>🤔 不知道' + word + '什麼？</h3>' +
      '<button class="link-btn" data-act="pickClose">收起</button></div>' +
      (rows ? '<div class="pick-sec"><b>大家最常點</b>' + rows + '</div>' : '') +
      '<button class="btn dice" data-act="pick">🎲 幫我選</button></div>';
  }


  function pickPrefs() {
    var all = readStore(PICK_KEY);
    var p = all[isDrink() ? '飲料' : '餐點'] || {};
    return { kinds: Array.isArray(p.kinds) ? p.kinds : [],
      sweet: p.sweet || '', ice: p.ice || '' };
  }
  function savePickPrefs(p) {
    var all = readStore(PICK_KEY);
    all[isDrink() ? '飲料' : '餐點'] = p;
    writeStore(PICK_KEY, all);
  }

  function pickRec() {
    var all = readStore(PICK_N_KEY);
    var r = all[S.menu.session.id];
    return r && r.day === localToday() ? r : { day: localToday(), n: 0 };
  }
  function savePickRec(r) {
    var all = readStore(PICK_N_KEY);
    Object.keys(all).forEach(function (k) { if (!all[k] || all[k].day !== localToday()) delete all[k]; });
    all[S.menu.session.id] = r;
    writeStore(PICK_N_KEY, all);
  }

  function pickLine(itemId) { return applyDrinkPref(quickLine(itemId)); }

  function kindOf(i) { return isDrink() ? drinkKind(i) : foodKind(i); }
  function kindsHere() {
    var all = isDrink() ? PICK_KINDS.map(function (k) { return k[0]; }).concat([PICK_KIND_OTHER])
      : PICK_FOOD_KINDS.map(function (k) { return k[0]; }).concat([PICK_FOOD_OTHER]);
    var have = {};
    S.menu.items.forEach(function (i) { have[kindOf(i)] = 1; });
    return all.filter(function (k) { return have[k]; });
  }
  function kindsOn(p) {
    var here = kindsHere();
    return p.kinds.filter(function (k) { return here.indexOf(k) >= 0; });
  }

  function pickCandidates() {
    var p = pickPrefs();
    var on = kindsOn(p);
    return S.menu.items.filter(function (i) {
      return !on.length || on.indexOf(kindOf(i)) >= 0;
    });
  }

  function openPick() {
    S.sheetMode = 'pick';
    renderPick();
    $sheet.hidden = false;
    syncBack();
  }

  function renderPick() {
    var p = pickPrefs();
    var r = pickRec();
    var drink = isDrink();
    var cands = pickCandidates();
    var chip = function (attr, on, label) {
      return '<button class="opt' + (on ? ' on' : '') + '" ' + attr + ' aria-pressed="' + on + '">' + esc(label) + '</button>';
    };

    var html = '<div class="row"><h2>🎲 幫我選</h2><button class="btn pick-x" data-pact="close">關閉</button></div>';
    if (drink) {
      html += '<div class="group"><div class="group-head"><b>想喝的種類</b></div><div class="opts">' +
        kindsHere().map(function (k) {
          return chip('data-pact="kind" data-v="' + esc(k) + '"', p.kinds.indexOf(k) >= 0, k);
        }).join('') + '</div></div>';
      html += '<div class="group"><div class="group-head"><b>甜度</b></div><div class="opts">' +
        chip('data-pact="sweet" data-v=""', !p.sweet, '不指定') +
        PICK_SWEET.map(function (s) { return chip('data-pact="sweet" data-v="' + esc(s) + '"', p.sweet === s, s); }).join('') + '</div></div>' +
        '<div class="group"><div class="group-head"><b>冰量</b></div><div class="opts">' +
        chip('data-pact="ice" data-v=""', !p.ice, '不指定') +
        PICK_ICE.map(function (s) { return chip('data-pact="ice" data-v="' + esc(s) + '"', p.ice === s, s); }).join('') + '</div></div>';
    }
    if (!drink) html += '<div class="group"><div class="group-head"><b>想吃的類別</b></div><div class="opts">' +
      kindsHere().map(function (k) {
        return chip('data-pact="kind" data-v="' + esc(k) + '"', p.kinds.indexOf(k) >= 0, k);
      }).join('') + '</div></div>';

    var res = r.itemId ? itemOf(r.itemId) : null;
    if (res) {
      var line = { itemId: r.itemId, optionIds: (r.optionIds || []).slice(), qty: 1, note: '', stale: false };
      if (!lineValid(line)) line = pickLine(r.itemId);
      html += '<div class="result">' +
        '<div class="row"><span class="nm">' + esc(res.name) + '</span><b class="pr">$' + linePrice(line) + '</b></div>' +
        (optText(line) ? '<div class="small muted">' + esc(optText(line)) + '</div>' : '') + '</div>';
    }
    if (!cands.length) {
      html += '<div class="notice" style="margin:16px 0 0">沒有符合的品項，' + (drink ? '多選幾個種類試試。' : '多選幾個類別試試。') + '</div>';
    }
    if (r.enough) html += '<div class="notice pick-enough">' + esc(PICK_ENOUGH) + '</div>';

    var left = PICK_MAX - r.n;
    var drawBtn;
    if (!res) drawBtn = '<button class="btn primary" data-pact="draw"' + (cands.length ? '' : ' disabled') + '>🎲 抽一個</button>';
    else if (r.enough) drawBtn = '<button class="btn" disabled>🔄 次數用完了</button>';
    else drawBtn = '<button class="btn" data-pact="draw"' + (cands.length ? '' : ' disabled') + '>🔄 再抽' + (left > 0 ? '（剩 ' + left + ' 次）' : '一次') + '</button>';
    html += '<div class="sheet-foot btn-row pick-foot">' + drawBtn +
      (res ? '<button class="btn primary" data-pact="take">加入購物車</button>' : '') + '</div>';
    $sheetBody.innerHTML = html;
  }

  function drawPick() {
    var r = pickRec();
    if (r.n >= PICK_MAX) { r.enough = true; savePickRec(r); return renderPick(); }
    var cands = pickCandidates();
    if (!cands.length) return renderPick();
    var pool = cands.length > 1 ? cands.filter(function (i) { return i.id !== r.itemId; }) : cands;
    var weight = function (i) { var h = hotOf(i.id); return 1 + (h ? h.people : 0); };
    var sum = pool.reduce(function (s, i) { return s + weight(i); }, 0);
    var x = Math.random() * sum, got = pool[pool.length - 1];
    for (var k = 0; k < pool.length; k++) { x -= weight(pool[k]); if (x < 0) { got = pool[k]; break; } }
    var line = pickLine(got.id);
    r.n += 1; r.itemId = got.id; r.optionIds = line.optionIds;
    savePickRec(r);
    renderPick();
  }

  $sheetBody.addEventListener('click', function (e) {
    var b = e.target.closest('[data-pact]');
    if (!b || b.disabled) return;
    var a = b.dataset.pact, v = b.dataset.v;
    var p = pickPrefs();
    if (a === 'close') return closeSheet();
    if (a === 'draw') return drawPick();
    if (a === 'take') {
      var r = pickRec();
      var line = { itemId: r.itemId, optionIds: (r.optionIds || []).slice(), qty: 1, note: '', stale: false };
      if (!lineValid(line)) line = pickLine(r.itemId);
      closeSheet();
      return addQuick(line);
    }
    if (a === 'sweet') p.sweet = v;
    if (a === 'ice') p.ice = v;
    if (a === 'kind') {
      var ki = p.kinds.indexOf(v);
      if (ki >= 0) p.kinds.splice(ki, 1); else p.kinds.push(v);
    }
    savePickPrefs(p);
    renderPick();
  });


  var SAY_UNIT = '杯|份|個|碗|盒|顆|粒|瓶|罐|盤|條|片|串|包|客|隻|支|碟';
  var SAY_NUM = { '一': 1, '二': 2, '兩': 2, '倆': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
  var SAY_DIGIT = '零一二三四五六七八九';
  var SAY_OPT_ALIAS = [
    ['半糖', ['五分']], ['微糖', ['三分']], ['不要糖', ['無糖']], ['不加糖', ['無糖']], ['零分糖', ['無糖']], ['零分', ['無糖']],
    ['不要冰', ['去冰']], ['不加冰', ['去冰']], ['冰塊去掉', ['去冰']], ['冰少', ['少冰']],
    ['熱的', ['熱飲']], ['溫的', ['溫飲']], ['熱', ['熱飲']], ['溫', ['溫飲']],
    ['特大杯', ['xl']], ['大杯', ['l', 'xl']], ['中杯', ['m']], ['小杯', ['s', 'm']],
    ['飯少', ['半飯']], ['少飯', ['半飯']], ['飯半', ['半飯']], ['飯多', ['加飯']], ['多飯', ['加飯']],
    ['大碗', ['大']], ['小碗', ['小']], ['大份', ['大']], ['小份', ['小']]
  ];
  var SAY_ITEM_ALIAS = [['珍奶', '珍珠奶茶'], ['波奶', '波霸奶茶'], ['珍綠', '珍珠奶綠'], ['波綠', '波霸奶綠']];
  var SAY_SWEET_RE = /(無|零|一|二|兩|三|四|五|六|七|八|九|十|半|微|少|全|正常|多)分?糖|[一二兩三四五六七八九十]分/;
  var SAY_ICE_RE = /(完全去|去|微微|微|一點點|少|半|正常|多)冰|熱飲|溫飲|常溫|熱的|溫的|冰的/;
  var SAY_LAST_RE = /跟上次一樣|和上次一樣|同上次|上次那樣|上次點的|照上次/;
  var SAY_DEL_RE = /刪掉|刪除|拿掉|取消|不要了|不用了/;
  var SAY_MOD_RE = /改成|改為|換成|改/;
  var SAY_FILL_RE = /我想要|我要|想要|幫我|給我|麻煩|謝謝|謝啦|再加|再來|追加|加點|還要|也要|然後|另外|一下|好了|就好|改成|改為|換成|刪掉|刪除|拿掉|取消|不用了|請|再|要|來|點|改|喔|哦|啊|呀|吧|囉|啦|的|了|和|跟|與|及|也/g;

  function sayNorm(s) {
    return String(s || '').replace(/[！-～]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .toLowerCase().replace(/[\s　]+/g, '')
      .replace(/(\d)(?=分)/g, function (d) { return SAY_DIGIT.charAt(+d); });
  }
  function sayBase(name) {
    var b = sayNorm(String(name || '').replace(/[（(][^）)]*[）)]/g, ''));
    return b || sayNorm(name);
  }
  function sayChineseNum(n) {
    if (n < 10) return SAY_DIGIT.charAt(n);
    if (n < 100) return (n >= 20 ? SAY_DIGIT.charAt(Math.floor(n / 10)) : '') + '十' + (n % 10 ? SAY_DIGIT.charAt(n % 10) : '');
    return String(n);
  }
  function sayNumber(s) {
    if (/^\d+$/.test(s)) return +s;
    var m = /^([一二兩三四五六七八九])?十([一二三四五六七八九])?$/.exec(s);
    if (m) return (m[1] ? SAY_NUM[m[1]] : 1) * 10 + (m[2] ? SAY_NUM[m[2]] : 0);
    return SAY_NUM[s] || 0;
  }

  function mItem(m, id) { return m.items.filter(function (i) { return i.id === id; })[0]; }
  function mGroups(m, item) { return item.groupIds.map(function (g) { return m.groups[g]; }).filter(Boolean); }
  function mValid(m, l) {
    var item = mItem(m, l.itemId);
    if (!item) return false;
    return mGroups(m, item).every(function (g) {
      var n = g.options.filter(function (o) { return l.optionIds.indexOf(o.id) >= 0; }).length;
      return n >= g.min && n <= g.max;
    });
  }
  function mPrice(m, l) {
    var item = mItem(m, l.itemId);
    if (!item) return 0;
    var add = 0;
    mGroups(m, item).forEach(function (g) { g.options.forEach(function (o) { if (l.optionIds.indexOf(o.id) >= 0) add += o.price; }); });
    return (item.price + add) * l.qty;
  }
  function defaultIdsOf(m, item) {
    var ids = [];
    mGroups(m, item).forEach(function (g) {
      g.options.filter(function (o) { return o.def; }).slice(0, g.max).forEach(function (o) { ids.push(o.id); });
    });
    return ids;
  }
  function sayOn() { return !!(S.home && S.home.say && !S.forId); }

  function sayHere(r) { return !!(S.menu && r.m && r.m.session.id === S.menu.session.id); }

  function sayItemKeys(m) {
    if (m._sayKeys) return m._sayKeys;
    var keys = [];
    var add = function (k, item, strong, sold) { if (k && k.length >= 2) keys.push({ key: k, item: item, strong: strong, sold: !!sold }); };
    var addAll = function (item, sold) {
      var full = sayBase(item.name).replace(/[·・]/g, '');
      add(full, item, true, sold);
      if (/飯$/.test(full)) add(full.slice(0, -1) + '便當', item, true, sold);
      if (/便當$/.test(full)) add(full.slice(0, -2) + '飯', item, true, sold);
      var parts = sayBase(item.name).split(/[\/／·・]/);
      if (parts.length > 1) parts.forEach(function (p) { add(p, item, false, sold); });
    };
    m.items.forEach(function (i) { addAll(i, false); });
    (m.soldOut || []).forEach(function (i) { addAll(i, true); });
    keys.sort(function (a, b) { return b.key.length - a.key.length || (b.strong - a.strong); });
    try { Object.defineProperty(m, '_sayKeys', { value: keys, enumerable: false, configurable: true }); } catch (x) {}
    return keys;
  }

  function sayFindItems(m, text) {
    var spans = [];
    var free = function (s, e) { return spans.every(function (t) { return e <= t.start || s >= t.end; }); };
    sayItemKeys(m).forEach(function (k) {
      var from = 0, at;
      while ((at = text.indexOf(k.key, from)) >= 0) {
        var end = at + k.key.length;
        var same = spans.filter(function (sp) { return sp.start === at && sp.end === end; })[0];
        if (same) {
          if (same.strong === k.strong && same.items.indexOf(k.item) < 0) same.items.push(k.item);
        } else if (free(at, end)) {
          spans.push({ start: at, end: end, items: [k.item], strong: k.strong, sold: k.sold });
        }
        from = at + 1;
      }
    });
    return spans.sort(function (a, b) { return a.start - b.start; });
  }

  function sayOptions(m, item, text) {
    var groups = mGroups(m, item);
    var cand = [];
    groups.forEach(function (g) {
      g.options.forEach(function (o) {
        var b = sayBase(o.name);
        var ks = [b];
        if (/^[零一二兩三四五六七八九十]分$/.test(b)) ks.push(b + '糖');
        if (b === '二分' || b === '二分糖') ks.push('兩分', '兩分糖', '二分', '二分糖');
        var nk = /^(\d+)(顆|個|粒|片)$/.exec(b);
        if (nk) ks.push(sayChineseNum(+nk[1]) + nk[2]);
        ks.forEach(function (k) { if (k) cand.push({ key: k, g: g, o: o }); });
      });
    });
    SAY_OPT_ALIAS.forEach(function (a) {
      var hit = null;
      a[1].some(function (want) {
        groups.some(function (g) {
          var o = g.options.filter(function (x) { return sayBase(x.name) === want; })[0];
          if (o) hit = { key: a[0], g: g, o: o };
          return !!o;
        });
        return !!hit;
      });
      if (hit) cand.push(hit);
    });
    cand.sort(function (a, b) { return b.key.length - a.key.length; });
    var ids = defaultIdsOf(m, item), said = {}, flags = [];
    var rest = text;
    cand.forEach(function (c) {
      var at = rest.indexOf(c.key);
      if (at < 0) return;
      rest = rest.slice(0, at) + '\u0001' + rest.slice(at + c.key.length);
      var g = c.g;
      var inG = function (id) { return g.options.some(function (x) { return x.id === id; }); };
      if (!said[g.id]) ids = ids.filter(function (id) { return !inG(id); });
      var n = ids.filter(inG).length;
      if (ids.indexOf(c.o.id) >= 0) { said[g.id] = true; return; }
      if (n >= Math.max(1, g.single ? 1 : g.max)) {
        flags.push('「' + g.name + '」最多選 ' + (g.single ? 1 : g.max) + ' 個，「' + c.o.name + '」沒加上，請自己選');
      } else ids.push(c.o.id);
      said[g.id] = true;
    });
    return { ids: ids, said: said, rest: rest, flags: flags };
  }

  function sayQty(text) {
    var qty = 0, rest = text, mm;
    mm = new RegExp('(\\d+|[一二兩倆三四五六七八九十]+)(' + SAY_UNIT + ')').exec(rest);
    if (mm) { qty = sayNumber(mm[1]); rest = rest.replace(mm[0], '\u0001'); }
    if (!qty) { mm = /[x×*＊](\d+)/.exec(rest); if (mm) { qty = +mm[1]; rest = rest.replace(mm[0], '\u0001'); } }
    if (!qty) { mm = /(\d+)/.exec(rest); if (mm) { qty = +mm[1]; rest = rest.replace(mm[0], '\u0001'); } }
    return { qty: qty, rest: rest };
  }

  function sayLeft(text) {
    return String(text).replace(/不要/g, '\u0002').replace(SAY_FILL_RE, ' ').replace(/\u0002/g, '不要')
      .replace(/[^一-鿿a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  var SAY_TOPPINGS = ['珍珠', '波霸', '粉圓', '椰果', '布丁', '仙草', '粉粿', '愛玉', '芋圓', '寒天', '奶蓋', '芝芝', '雙q', '蘆薈', '茶凍', '咖啡凍', '紅豆', '燕麥', '蒟蒻', '小紫蘇', '杏仁凍', '綠茶凍', '養樂多', '多多'];
  function sayTopWord(w, here) {
    var all = SAY_TOPPINGS.concat(Object.keys(S.menu ? sayAllTops(S.menu) : {})).concat(Object.keys(here || {}));
    all.sort(function (a, b) { return b.length - a.length; });
    for (var i = 0; i < all.length; i++) if (all[i].length >= 2 && w.indexOf(all[i]) >= 0) return all[i];
    return '';
  }
  function sayAllTops(m) {
    if (m._sayTops) return m._sayTops;
    var t = {};
    Object.keys(m.groups).forEach(function (k) {
      var g = m.groups[k];
      if (/加料|配料|加口感/.test(g.name)) g.options.forEach(function (o) { t[sayBase(o.name)] = 1; });
    });
    try { Object.defineProperty(m, '_sayTops', { value: t, enumerable: false, configurable: true }); } catch (x) {}
    return t;
  }

  function saySafeNote(w) {
    if (/^加$|^[要再請幫我]+$/.test(w)) return true;
    return /^(不|免|去|少|別|無|微|小)/.test(w) || /分開|分裝|另外裝|打包|切|熱一點|燙一點|軟一點|硬一點|冷的|溫的|謝謝|麻煩/.test(w);
  }

  function sayLine(m, item, seg, extra) {
    var groups = mGroups(m, item);
    var op = sayOptions(m, item, seg);
    var q = sayQty(op.rest);
    var qty = q.qty || 1;
    var flags = op.flags.slice(), note = [];
    var topG = groups.filter(function (g) { return /加料|配料|加口感|加點|加量/.test(g.name); });
    var topNames = {};
    topG.forEach(function (g) { g.options.forEach(function (o) { topNames[sayBase(o.name)] = 1; }); });
    if (qty > MAX_QTY) { flags.push('一行最多 ' + MAX_QTY + ' 份'); qty = MAX_QTY; }
    sayLeft(q.rest).split(' ').forEach(function (w) {
      if (!w) return;
      var sw = SAY_SWEET_RE.exec(w), ic = SAY_ICE_RE.exec(w);
      var hasSweet = groups.some(function (g) { return /甜/.test(g.name); });
      var hasIce = groups.some(function (g) { return /冰|溫度/.test(g.name); });
      if (sw && hasSweet) flags.push('甜度「' + sw[0] + '」這家沒有，請自己選');
      else if (ic && hasIce) flags.push('冰量「' + ic[0] + '」這家沒有，請自己選');
      else if (sw || ic) flags.push('「' + item.name + '」不能選「' + w + '」');
      else if (sayTopWord(w, topNames)) {
        var tw = sayTopWord(w, topNames);
        flags.push(topG.length ? '加料沒有「' + tw + '」（這杯可以加：' + topG.map(function (g) { return g.options.map(function (o) { return o.name; }).join('、'); }).join('、') + '），請自己選'
          : '「' + item.name + '」不能加「' + tw + '」');
      }
      else if (w.length >= 2 && !saySafeNote(w)) {
        note.push(w);
        flags.push('「' + w + '」沒對上「' + item.name + '」的選項，可能要加錢，請按「自己選」看一下（已先寫在備註）');
      }
      else if (w.length >= 2 || /^[辣酸甜鹹]$/.test(w)) note.push(w);
    });
    var line = { itemId: item.id, optionIds: op.ids, qty: qty, note: note.join(' ').slice(0, 50), stale: false };
    if (!mValid(m, line)) {
      var miss = groups.filter(function (g) {
        var n = g.options.filter(function (o) { return line.optionIds.indexOf(o.id) >= 0; }).length;
        return n < g.min || n > g.max;
      }).map(function (g) { return '「' + g.name + '」'; });
      flags.push('還要選' + (miss.join('、') || '選項'));
    }
    var row = { m: m, seg: seg, line: line, said: op.said, flags: flags };
    Object.keys(extra || {}).forEach(function (k) { row[k] = extra[k]; });
    row.kind = flags.length ? 'need' : 'ok';
    return row;
  }

  function saySeg(m, seg) {
    var sp = sayFindItems(m, seg)[0];
    if (!sp) return null;
    if (sp.sold) return { kind: 'bad', m: m, seg: seg, msg: '「' + sp.items[0].name + '」今天售完了' };
    if (sp.items.length > 1) return { kind: 'pick', m: m, seg: seg, word: seg.slice(sp.start, sp.end), cands: sp.items.slice(0, 8), more: sp.items.length };
    return sayLine(m, sp.items[0], seg.slice(0, sp.start) + '\u0001' + seg.slice(sp.end));
  }

  function sayFuzzy(m, seg) {
    var w = sayLeft(sayQty(seg.replace(SAY_SWEET_RE, '\u0001').replace(SAY_ICE_RE, '\u0001')).rest).replace(/ /g, '');
    if (w.length < 2) return null;
    var find = function (x) { return m.items.filter(function (i) { return sayBase(i.name).indexOf(x) >= 0; }); };
    var hits = find(w);
    if (hits.length === 1) return sayLine(m, hits[0], seg.replace(w, '\u0001'), { fuzzy: w });
    var word = w;
    for (var len = w.length - 1; !hits.length && len >= 2; len--) {
      for (var k = 0; k + len <= w.length && !hits.length; k++) { word = w.substr(k, len); hits = find(word); }
    }
    if (!hits.length) return null;
    return { kind: 'pick', m: m, seg: seg, word: word, cands: hits.slice(0, 8), more: hits.length };
  }

  function sayOtherMenus() {
    var list = ((S.home && S.home.sessions) || []).filter(function (s) { return s.open && !s.canceled && s.id !== S.menu.session.id; });
    return list.map(function (s) { return knownMenu(s.id); }).filter(function (d) { return d && d.session && d.session.open; });
  }

  function sayKeepSpans(m, c, spans) {
    var out = [];
    spans.forEach(function (sp) {
      var prev = out[out.length - 1];
      if (prev && prev.items.length === 1) {
        var gap = c.slice(prev.end, sp.start);
        if (sp.items.length === 1 && sp.items[0] === prev.items[0] && !sayLeft(gap)) { prev.end = sp.end; return; }
        var inOpt = mGroups(m, prev.items[0]).some(function (g) {
          return g.options.some(function (o) {
            var b = sayBase(o.name), from = prev.end, at;
            if (b.length <= sp.end - sp.start) return false;
            while ((at = c.indexOf(b, from)) >= 0) {
              if (at <= sp.start && at + b.length >= sp.end) return true;
              from = at + 1;
            }
            return false;
          });
        });
        if (inOpt) return;
      }
      out.push(sp);
    });
    return out;
  }

  function sayParse(text) {
    var m = S.menu, rows = [];
    var src = sayNorm(text).replace(/[·・]/g, '');
    SAY_ITEM_ALIAS.forEach(function (a) { src = src.split(a[0]).join(a[1]); });
    var clauses = src.split(/[，,、。；;！!？?\n]+|然後|還有|另外/).filter(function (c) { return sayLeft(c); });
    var others = sayOtherMenus();
    clauses.forEach(function (c) {
      if (SAY_LAST_RE.test(c)) { rows = rows.concat(sayLast()); return; }
      var menuOf = m;
      var spans = sayFindItems(m, c);
      if (!spans.length) {
        others.some(function (om) { var sp = sayFindItems(om, c); if (sp.length) { spans = sp; menuOf = om; } return sp.length > 0; });
      }
      spans = sayKeepSpans(menuOf, c, spans);
      if (!spans.length) {
        var fz = sayFuzzy(m, c);
        if (!fz) others.some(function (om) { fz = sayFuzzy(om, c); return !!fz; });
        rows.push(fz || { kind: 'bad', m: m, seg: c, msg: '「' + sayLeft(c).replace(/ /g, '') + '」對不上今天的菜單' });
        return;
      }
      var prefix = sayQty(c.slice(0, spans[0].start)).qty > 0;
      spans.forEach(function (sp, i) {
        var last = i === spans.length - 1;
        var from = prefix ? (i ? spans[i - 1].end : 0) : (i ? sp.start : 0);
        var to = prefix ? (last ? c.length : sp.end) : (last ? c.length : spans[i + 1].start);
        var seg = c.slice(from, to);
        var r = saySeg(menuOf, seg);
        if (!r) return;
        if (menuOf === m && r.line) r = sayModify(r, seg);
        rows.push(r);
      });
    });
    return rows;
  }

  function sayModify(r, seg) {
    var del = SAY_DEL_RE.test(seg), mod = !del && SAY_MOD_RE.test(seg);
    if (!del && !mod) return r;
    var idx = [];
    S.cart.forEach(function (l, i) { if (l.itemId === r.line.itemId && !l.stale) idx.push(i); });
    var name = mItem(r.m, r.line.itemId).name;
    if (!idx.length) return { kind: 'bad', m: r.m, seg: seg, msg: '購物車裡沒有「' + name + '」可以' + (del ? '刪' : '改') };
    if (idx.length > 1) return { kind: 'bad', m: r.m, seg: seg, msg: '購物車有 ' + idx.length + ' 行「' + name + '」，請到購物車按' + (del ? '刪除' : '修改') };
    var old = S.cart[idx[0]];
    if (del) return { kind: 'del', m: r.m, seg: seg, idx: idx[0], line: old };
    var item = mItem(r.m, old.itemId);
    var ids = old.optionIds.slice(), changed = [];
    mGroups(r.m, item).forEach(function (g) {
      if (!r.said[g.id]) return;
      ids = ids.filter(function (id) { return !g.options.some(function (o) { return o.id === id; }); });
      g.options.forEach(function (o) { if (r.line.optionIds.indexOf(o.id) >= 0) { ids.push(o.id); changed.push(o.name); } });
    });
    if (!changed.length) return { kind: 'bad', m: r.m, seg: seg, msg: '聽不出「' + name + '」要改成什麼' };
    var line = { itemId: old.itemId, optionIds: ids, qty: old.qty, note: old.note, stale: false };
    if (!mValid(r.m, line)) return { kind: 'bad', m: r.m, seg: seg, msg: '「' + name + '」這樣改不符合選項規則' };
    return { kind: 'mod', m: r.m, seg: seg, idx: idx[0], line: line, changed: changed };
  }

  function sayLast() {
    var m = S.menu;
    if (S.forId) return [{ kind: 'bad', m: m, seg: '', msg: '幫別人點的時候沒有「上次點的」' }];
    var r = lastOrder();
    if (!r) return [{ kind: 'bad', m: m, seg: '', msg: '這支手機沒有記到上次在這家點的' }];
    return r.lines.map(function (l) {
      var item = mItem(m, l.itemId);
      if (!item) return { kind: 'bad', m: m, seg: '', msg: '上次的「' + l.name + '」今天菜單沒有' };
      var line = { itemId: l.itemId, optionIds: (l.optionIds || []).slice(), qty: Math.min(MAX_QTY, Math.max(1, Number(l.qty) || 1)), note: l.note || '', stale: false };
      if (!mValid(m, line)) {
        line.optionIds = defaultIdsOf(m, item);
        return { kind: 'need', m: m, seg: '', line: line, said: {}, flags: ['上次的選項今天菜單變了，請自己選'] };
      }
      var said = {};
      mGroups(m, item).forEach(function (g) { said[g.id] = true; });
      return { kind: 'ok', m: m, seg: '', line: line, said: said, flags: [], last: true };
    });
  }

  function sayGo() {
    var el = document.getElementById('sayText');
    var text = el ? el.value : '';
    S.say = { text: text, rows: [] };
    if (!sayLeft(sayNorm(text))) { toast('先打一句想點的，例如：珍奶半糖去冰'); return render(); }
    S.say.rows = sayParse(text);
    if (!S.say.rows.length) S.say.rows = [{ kind: 'bad', m: S.menu, seg: text, msg: '聽不出要點什麼' }];
    sayLogSend(text, S.say.rows);
    if (el) el.blur();
    render();
    var card = document.getElementById('sayCard');
    if (card) {
      var bar = document.querySelector('.topbar');
      window.scrollTo(0, Math.max(0, card.getBoundingClientRect().top + window.scrollY - (bar ? bar.offsetHeight : 0) - 8));
    }
  }

  function sayOptHtml(r) {
    var item = mItem(r.m, r.line.itemId);
    return mGroups(r.m, item).map(function (g) {
      var picked = g.options.filter(function (o) { return r.line.optionIds.indexOf(o.id) >= 0; });
      if (!picked.length) return '';
      var t = esc(picked.map(function (o) { return o.name + (o.price ? '(+' + o.price + ')' : ''); }).join('、'));
      return r.said && r.said[g.id] ? '<span class="say-opt">' + t + '</span>' : '<span class="say-opt def">' + t + '<small>預設</small></span>';
    }).join('');
  }

  function sayStoreTag(r) {
    return sayHere(r) ? '' : '<span class="tag warn">放到「' + esc(r.m.store.name) + '」</span> ';
  }

  function sayRowHtml(r, i) {
    if (r.kind === 'ok' || r.kind === 'need') {
      var item = mItem(r.m, r.line.itemId);
      return '<div class="say-row ' + r.kind + '"><div class="row"><b>' + (r.kind === 'ok' ? '✅ ' : '⚠️ ') + sayStoreTag(r) + esc(item.name) + ' × ' + r.line.qty + '</b>' +
        '<b>$' + mPrice(r.m, r.line) + '</b></div>' +
        (r.fuzzy ? '<div class="small muted">你說「' + esc(r.fuzzy) + '」，對到這個</div>' : '') +
        (r.last ? '<div class="small muted">跟上次一樣</div>' : '') +
        '<div class="say-opts">' + sayOptHtml(r) + '</div>' +
        (r.line.note ? '<div class="small">備註：' + esc(r.line.note) + ' <span class="muted">（照寫給店家）</span></div>' : '') +
        (r.flags.length ? '<div class="say-flag">' + r.flags.map(esc).join('<br>') + '</div>' : '') +
        (r.kind === 'need' ? (sayHere(r) ? '<div class="btn-row"><button class="btn" data-act="sayFix" data-i="' + i + '">自己選</button></div>'
          : '<div class="small muted">請到「' + esc(r.m.store.name) + '」用菜單點</div>') : '') + '</div>';
    }
    if (r.kind === 'mod' || r.kind === 'del') {
      var it = mItem(r.m, r.line.itemId);
      return '<div class="say-row ok"><div class="row"><b>' + (r.kind === 'mod' ? '✏️ 改 ' : '🗑️ 刪掉 ') + esc(it ? it.name : '') + ' × ' + r.line.qty + '</b>' +
        (r.kind === 'mod' ? '<b>$' + mPrice(r.m, r.line) + '</b>' : '') + '</div>' +
        (r.kind === 'mod' ? '<div class="small">改成：' + esc(r.changed.join('、')) + '</div>' : '<div class="small muted">購物車裡的這一行會拿掉</div>') + '</div>';
    }
    if (r.kind === 'pick') {
      var total = Math.max(r.more || 0, r.cands.length);
      return '<div class="say-row pick"><div>❓ 「' + esc(r.word) + '」有 ' + total + ' 個' + (total > r.cands.length ? '（先列 ' + r.cands.length + ' 個，沒有的請用搜尋）' : '') + '，點一個：</div>' +
        (sayHere(r) ? '' : '<div class="small muted">是「' + esc(r.m.store.name) + '」的品項</div>') + '<div class="opts">' +
        r.cands.map(function (c) {
          return '<button class="opt" data-act="sayPick" data-i="' + i + '" data-id="' + esc(c.id) + '">' + esc(c.name) + '<small>$' + c.price + '</small></button>';
        }).join('') + '</div></div>';
    }
    var open = ((S.home && S.home.sessions) || []).filter(function (s) { return s.open && !s.canceled; });
    return '<div class="say-row bad">✖️ ' + esc(r.msg) + '，請改用下面的菜單點選' +
      (/對不上/.test(r.msg) && open.length ? '<div class="small muted">今天開的是：' + open.map(function (s) { return esc(s.storeName) + '（' + esc(s.type) + '）'; }).join('、') + '</div>' : '') + '</div>';
  }

  function sayCardHtml() {
    var say = S.say || { text: '', rows: [] };
    var rows = say.rows || [];
    var html = '<div class="card say" id="sayCard"><div class="row"><b>💬 一句話點餐</b>' +
      '</div>' +
      '<div class="say-in"><input id="sayText" type="text" maxlength="200" enterkeyhint="go" autocomplete="off" placeholder="例如：大杯珍奶三分微冰" value="' + esc(say.text) + '">' +
      '<button class="btn primary" data-act="sayGo">幫我填</button></div>';
    if (!rows.length) return html + '</div>';
    var n = rows.filter(function (r) { return r.kind === 'ok' || r.kind === 'mod' || r.kind === 'del'; }).length;
    return html + '<div class="say-rows">' + rows.map(sayRowHtml).join('') + '</div>' +
      '<div class="btn-row"><button class="btn" data-act="sayClear">清除</button>' +
      '<button class="btn primary say-take" data-act="sayTake"' + (n ? '' : ' disabled') + '>' + (n ? '放進購物車（' + n + ' 項）' : '沒有可以放的') + '</button></div>' +
      '<p class="small muted" style="margin:6px 0 0">放進購物車還沒送出，要到購物車按「送出」才算點好。</p></div>';
  }

  function sayToOtherDraft(m, lines) {
    var all = readDrafts();
    var k = draftKey(m.session.id);
    var base = all[k] && all[k].cart ? all[k].cart : (m.myOrder ? m.myOrder.lines.map(function (l) {
      return offCopy(l, { itemId: l.itemId, optionIds: l.optionIds.slice(), qty: l.qty, note: l.note || '', name: l.name });
    }) : []);
    lines.forEach(function (l) {
      var it = mItem(m, l.itemId);
      base.push({ itemId: l.itemId, optionIds: l.optionIds.slice(), qty: l.qty, note: l.note || '', name: it ? it.name : '' });
    });
    all[k] = { date: localToday(), cart: base };
    writeStore(DRAFT_KEY, all);
  }

  function sayTake() {
    var rows = (S.say && S.say.rows) || [];
    var logId = S.say && S.say.logId;
    var here = 0, other = {}, dels = [];
    rows.forEach(function (r) {
      if (r.kind === 'ok' && sayHere(r)) { S.cart.push({ itemId: r.line.itemId, optionIds: r.line.optionIds.slice(), qty: r.line.qty, note: r.line.note, stale: false }); here++; }
      else if (r.kind === 'ok') (other[r.m.session.id] = other[r.m.session.id] || { m: r.m, lines: [] }).lines.push(r.line);
      else if ((r.kind === 'mod' || r.kind === 'del') && !(S.cart[r.idx] && S.cart[r.idx].itemId === r.line.itemId)) return;
      else if (r.kind === 'mod') { S.cart[r.idx] = r.line; here++; }
      else if (r.kind === 'del') dels.push(r.idx);
    });
    dels.sort(function (a, b) { return b - a; }).forEach(function (i) { S.cart.splice(i, 1); here++; });
    var names = Object.keys(other).map(function (id) { sayToOtherDraft(other[id].m, other[id].lines); return other[id].m.store.name; });
    var left = rows.filter(function (r) { return r.kind === 'need' || r.kind === 'pick' || r.kind === 'bad'; });
    S.say = left.length ? { text: S.say.text, rows: left, logId: logId } : { text: '', rows: [] };
    var putN = here + Object.keys(other).reduce(function (n, id) { return n + other[id].lines.length; }, 0);
    if (logId && putN) sayLogApi({ id: logId, took: putN });
    var msg = (here ? '已放進購物車' : '') + (names.length ? (here ? '；' : '') + '「' + names.join('、') + '」的放在那家購物車，回首頁按「繼續點餐」送出' : '');
    if (left.length) { toast(msg + (msg ? '，' : '') + '還有 ' + left.length + ' 項要自己處理'); return render(); }
    toast(msg);
    if (here) return go('cart');
    render();
  }

  function sayLogApi(data) {
    try { api('sayLog', data).catch(function () {}); } catch (e) {}
  }
  function sayLogSend(text, rows) {
    if (!sayOn()) return;
    var id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    S.say.logId = id;
    var res = { ok: 0, need: 0, pick: 0, bad: 0, mod: 0, del: 0 }, hit = [], miss = [];
    rows.forEach(function (r) {
      if (res[r.kind] != null) res[r.kind]++;
      var it = r.line && r.m && mItem(r.m, r.line.itemId);
      if (it && hit.indexOf(it.name) < 0) hit.push(it.name);
      var w = r.kind === 'pick' ? (r.word || '') + '？' : r.kind === 'bad' ? sayLeft(sayQty(sayNorm(r.seg || '')).rest).replace(/ /g, '') : '';
      if (w && w !== '？' && miss.indexOf(w) < 0) miss.push(w);
    });
    sayLogApi({ id: id, store: (S.menu && S.menu.store && S.menu.store.name) || '', text: String(text || '').slice(0, 100), res: res, hit: hit, miss: miss });
  }

  function sayFix(i) {
    var r = S.say && S.say.rows[i];
    if (!r || !r.line || !itemOf(r.line.itemId)) return;
    openItem(r.line.itemId, null);
    var groups = groupsOf(itemOf(r.line.itemId));
    draft.optionIds = r.line.optionIds.filter(function (id) { return groups.some(function (g) { return g.options.some(function (o) { return o.id === id; }); }); });
    draft.qty = r.line.qty; draft.note = r.line.note || '';
    draft.start = draftSig();
    S.sayFixing = i;
    renderSheet();
  }

  function sayPick(i, itemId) {
    var r = S.say && S.say.rows[i];
    if (!r) return;
    var item = mItem(r.m, itemId);
    if (!item) return;
    var seg = r.word ? r.seg.replace(r.word, '\u0001') : r.seg;
    var nr = sayLine(r.m, item, seg);
    if (sayHere(nr)) nr = sayModify(nr, r.seg);
    S.say.rows[i] = nr;
    render();
  }

  if (window.YK_TEST) window.YK_TEST.sayParse = function (t) { return sayParse(t); };


  function applySearch(q) {
    S.search = q;
    var words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    var shown = {}, any = false;
    $view.querySelectorAll('.item[data-q]').forEach(function (el) {
      var hit = words.every(function (w) { return el.dataset.q.indexOf(w) >= 0; });
      el.hidden = !hit;
      if (hit) { shown[el.dataset.ci] = true; any = true; }
    });
    $view.querySelectorAll('.cat-title').forEach(function (el) {
      el.hidden = !shown[el.dataset.ci];
      if (el.nextElementSibling) el.nextElementSibling.hidden = el.hidden;
    });
    $view.querySelectorAll('.chip').forEach(function (el) { el.hidden = !shown[el.dataset.i]; });
    var nm = document.getElementById('noMatch');
    if (nm) nm.hidden = any;
    var cb = $view.querySelector('.search-clear');
    if (cb) cb.hidden = !words.length;
    spyCategory();
  }

  function stickyBottom() {
    var el = document.getElementById('menuTools');
    return 52 + (S.forId ? 40 : 0) + (el ? el.offsetHeight : 0);
  }

  function spyCategory() {
    if (S.view !== 'menu' || Date.now() < (S.spyPause || 0)) return;
    var titles = [].filter.call($view.querySelectorAll('.cat-title'), function (t) { return !t.hidden; });
    if (!titles.length) return;
    var line = stickyBottom() + 12;
    var cur = titles[0];
    titles.forEach(function (t) { if (t.getBoundingClientRect().top <= line) cur = t; });
    var nav = $view.querySelector('.cats');
    if (!nav) return;
    var chip = nav.querySelector('.chip[data-i="' + cur.dataset.ci + '"]');
    if (!chip || chip.classList.contains('on')) return;
    nav.querySelectorAll('.chip').forEach(function (c) { c.classList.toggle('on', c === chip); });
    nav.scrollLeft = chip.offsetLeft - nav.clientWidth / 2 + chip.offsetWidth / 2;
  }

  var spyTick = false;
  window.addEventListener('scroll', function () {
    if (spyTick || S.view !== 'menu') return;
    spyTick = true;
    requestAnimationFrame(function () { spyTick = false; spyCategory(); });
  }, { passive: true });


  function minutesLeft(date, cutoff) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !/^\d{2}:\d{2}$/.test(cutoff || '')) return null;
    return (new Date(date + 'T' + cutoff + ':00+08:00').getTime() - serverNow()) / 60000;
  }

  function noteServerTime(st, sentAt, gotAt) {
    st = Number(st);
    var rtt = gotAt - sentAt;
    if (!st || !(rtt >= 0) || rtt > 15000 || rtt >= clockRtt) return;
    var skew = st - (sentAt + gotAt) / 2;
    if (Math.abs(skew) > 86400000) return;
    clockSkew = skew; clockRtt = rtt;
  }
  function serverNow() { return Date.now() + clockSkew; }

  function leftText(m) { return m < 1 ? '不到 1 分鐘' : Math.ceil(m) + ' 分鐘'; }

  var reloadedAtCutoff = {};

  function refreshCountdown() {
    var homeEl = document.getElementById('cdHome');
    if (homeEl && S.view === 'home' && S.home) {
      var rows = [];
      (S.home.sessions || []).forEach(function (s) {
        if (!s.open || s.canceled || s.late) return;
        var left = minutesLeft(S.home.today, s.cutoff);
        if (left == null) return;
        if (left <= 0) {
          if (!reloadedAtCutoff[s.id]) { reloadedAtCutoff[s.id] = true; loadHome(true); }
          return;
        }
        if (left > WARN_MIN) return;
        var drafted = draftCount(s.id);
        if (!drafted && !s.myOrder && orderedOther(s.id)) return;
        var tail = drafted ? '，購物車還沒送出' : (s.myOrder ? '' : '，你還沒點餐');
        rows.push('⏰ ' + esc(s.type) + '「' + esc(s.storeName) + '」剩 <b>' + leftText(left) + '</b> 截止' + tail);
      });
      homeEl.innerHTML = rows.length ? '<div class="cd-banner">' + rows.join('<br>') + '</div>' : '';
    }
    var barEl = document.getElementById('cdBar');
    if (barEl) {
      var msg = '';
      var ss = S.menu && S.menu.session;
      if (ss && ss.open && !ss.late && (S.view === 'menu' || S.view === 'cart')) {
        var l2 = minutesLeft(ss.date, ss.cutoff);
        if (l2 != null && l2 <= 0) msg = '⏰ 已到截止時間，可能無法送出';
        else if (l2 != null && l2 <= WARN_MIN) {
          msg = '⏰ 剩 <b>' + leftText(l2) + '</b> 截止' +
            (S.view === 'cart' && S.cart.length ? '，請盡快按「送出訂單」' : (S.cart.length && cartChanged() ? '，購物車還沒送出' : ''));
        }
      }
      barEl.innerHTML = msg;
      barEl.hidden = !msg;
    }
  }

  setInterval(refreshCountdown, 20000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refreshCountdown(); });


  $view.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    var d = b.dataset;
    switch (d.act) {
      case 'reload': return loadHome();
      case 'apply': {
        var name = document.getElementById('realName').value.trim();
        if (!name) return toast('請填寫姓名');
        setLoading('送出中…');
        return api('apply', { realName: name }, function () { setLoading('排隊中，請稍候…'); }).then(function (r) { S.home = r; go('home'); toast('已送出'); }).catch(showError);
      }
      case 'menu': return openMenu(d.id);
      case 'switchStore': return switchStore(d.id);
      case 'remindToggle': return remindToggle();
      case 'fontToggle': return fontToggle();
      case 'cancel': return cancelOrder(d.id);
      case 'item': return openItem(d.id, null);
      case 'edit': return openItem(S.cart[+d.i].itemId, +d.i);
      case 'del': {
        var dl = S.cart[+d.i];
        if (!dl) return;
        var di = itemOf(dl.itemId);
        if (!window.confirm('要刪除「' + (di ? di.name : (dl.oldName || dl.itemId)) + ' ×' + dl.qty + '」嗎？')) return;
        S.cart.splice(+d.i, 1); return render();
      }
      case 'copyCart': return copyCart();
      case 'proxyOff': return setProxy('', '');
      case 'proxyOpen': return openProxyPicker();
      case 'back': return go('menu');
      case 'home': return go('home');
      case 'reorder': return addLastOrder();
      case 'pickOpen': { S.pickOpen = true; return render(); }
      case 'pickClose': { S.pickOpen = false; return render(); }
      case 'hotAdd': return addQuick(quickLine(d.id));
      case 'pick': return openPick();
      case 'sayGo': return sayGo();
      case 'sayTake': return sayTake();
      case 'sayClear': { S.say = { text: '', rows: [] }; return render(); }
      case 'sayFix': return sayFix(+d.i);
      case 'sayPick': return sayPick(+d.i, d.id);
      case 'guide': return openGuide();
      case 'vote': return openVote();
      case 'castVote': return castVote(d.date, d.type, d.id);
      case 'fbType': { S.fbForm.type = d.type; return renderFeedback(); }
      case 'fbSend': return sendFeedback();
      case 'fbAck': return fbAction('feedbackAck', { id: d.id }, '');
      case 'fbAskOpen': { S.fbAsk = { id: d.id, text: '' }; renderFeedback(); var t = document.getElementById('fbAskText'); if (t) t.focus(); return; }
      case 'fbAskCancel': { S.fbAsk = null; return renderFeedback(); }
      case 'fbMore': { S.fbAll = true; return renderFeedback(); }
      case 'fbMenu': {
        S.fbForm = { type: '菜單錯誤', storeId: '', storeName: S.menu ? S.menu.store.name : '', text: '', locked: true };
        S.fbFrom = 'menu';
        return openFeedback();
      }
      case 'fbAskSend': return fbAskSend(d.id);
      case 'clearSearch': {
        var inp = document.getElementById('menuSearch');
        inp.value = ''; applySearch(''); return;
      }
      case 'cat': {
        document.querySelectorAll('.chip').forEach(function (c) { c.classList.toggle('on', c === b); });
        var t = document.getElementById('cat' + d.i);
        if (t) {
          S.spyPause = Date.now() + 800;
          window.scrollTo({ top: t.getBoundingClientRect().top + window.scrollY - stickyBottom() - 4, behavior: 'smooth' });
        }
        return;
      }
    }
  });


  var PROXY_RECENT_KEY = 'yk_proxy_recent';
  var PROXY_RECENT_MAX = 5;

  function proxyPicker() {
    var adm = S.home && S.home.admin;
    if (!adm) return '';
    return '<div class="card proxy-pick"><div class="field">幫誰點（行政）</div>' +
      '<button type="button" class="proxy-choose" data-act="proxyOpen" id="forWho">' +
      '<span>' + (S.forId ? esc(S.forName) : '自己') + '</span><span class="proxy-choose-go">🔍 選人</span></button></div>';
  }

  function proxyRecent() {
    try { var v = JSON.parse(localStorage.getItem(PROXY_RECENT_KEY) || '[]'); return Array.isArray(v) ? v : []; }
    catch (x) { return []; }
  }
  function rememberProxy(id) {
    if (!id) return;
    var list = proxyRecent().filter(function (x) { return x !== id; });
    list.unshift(id);
    try { localStorage.setItem(PROXY_RECENT_KEY, JSON.stringify(list.slice(0, PROXY_RECENT_MAX))); } catch (x) {}
  }

  var proxyCollator = null;
  try { proxyCollator = new Intl.Collator('zh-TW'); } catch (x) {}
  function proxySorted(list) {
    var out = list.slice();
    if (proxyCollator) out.sort(function (a, b) { return proxyCollator.compare(a.name, b.name); });
    return out;
  }

  function openProxyPicker() {
    var adm = S.home && S.home.admin;
    if (!adm) return;
    S.sheetMode = 'proxy';
    S.proxyQ = '';
    $sheetBody.innerHTML = '<div class="row"><h2>幫誰點？</h2><button class="btn pick-x" data-xact="close">關閉</button></div>' +
      '<input id="proxyQ" class="proxy-q" type="search" placeholder="搜尋姓名…" autocomplete="off" enterkeyhint="search">' +
      '<div id="proxyList" class="proxy-list"></div>';
    renderProxyList();
    $sheet.hidden = false;
    syncBack();
  }

  function proxyRow(p) {
    var n = typeof p.ordered === 'number' ? (S.home.sessions || []).length : 0;
    var st = '';
    if (n && p.ordered >= n) st = '<span class="px-ok">✓ 今天已點</span>';
    else if (n && p.ordered) st = '<span class="px-part">已點 ' + p.ordered + '/' + n + '</span>';
    else if (n) st = '<span class="px-no">還沒點</span>';
    return '<button type="button" class="px-row' + (p.lineId === S.forId ? ' on' : '') + '" data-xact="pick" data-id="' + esc(p.lineId) + '">' +
      '<span class="px-name">' + esc(p.name) + (p.temp ? '<span class="px-temp">臨時</span>' : '') + '</span>' + st + '</button>';
  }

  function renderProxyList() {
    var box = document.getElementById('proxyList');
    if (!box) return;
    var people = proxySorted(S.home.admin.people);
    var q = String(S.proxyQ || '').replace(/\s+/g, '').toLowerCase();
    var html = '';
    if (q) {
      var hit = people.filter(function (p) { return String(p.name).toLowerCase().indexOf(q) >= 0; });
      html = '<div class="px-grp">符合「' + esc(S.proxyQ.trim()) + '」的人（' + hit.length + '）</div>' +
        (hit.length ? hit.map(proxyRow).join('') : '<p class="muted center-text">找不到這個人</p>');
    } else {
      var byId = {};
      people.forEach(function (p) { byId[p.lineId] = p; });
      var recent = proxyRecent().map(function (id) { return byId[id]; }).filter(Boolean);
      if (recent.length) html += '<div class="px-grp">最近幫點過</div>' + recent.map(proxyRow).join('');
      html += '<div class="px-grp">全部（依姓氏筆畫，共 ' + people.length + ' 人）</div>' + people.map(proxyRow).join('');
    }
    if (S.forId) html += '<button type="button" class="px-self" data-xact="self">改回自己</button>';
    box.innerHTML = html;
  }

  $sheetBody.addEventListener('input', function (e) {
    if (e.target.id !== 'proxyQ') return;
    S.proxyQ = e.target.value;
    renderProxyList();
  });

  $sheetBody.addEventListener('click', function (e) {
    var b = e.target.closest('[data-xact]');
    if (!b) return;
    var a = b.dataset.xact;
    if (a === 'close') return closeSheet();
    if (a === 'self') { closeSheet(); return setProxy('', ''); }
    if (a === 'pick') {
      var p = S.home.admin.people.filter(function (x) { return x.lineId === b.dataset.id; })[0];
      closeSheet();
      if (!p || p.lineId === S.forId) return;
      setProxy(p.lineId, p.name);
    }
  });

  $view.addEventListener('input', function (e) {
    if (e.target.id === 'fbText') {
      S.fbForm.text = e.target.value;
      var c = document.getElementById('fbCount');
      if (c) c.textContent = e.target.value.length + ' / ' + FB_MAX;
    }
    if (e.target.id === 'fbAskText' && S.fbAsk) S.fbAsk.text = e.target.value;
  });

  $view.addEventListener('change', function (e) {
    if (e.target.id === 'fbStore') { S.fbForm.storeId = e.target.value; return; }
  });

  function setProxy(id, name) {
    rememberProxy(id);
    S.forId = id;
    S.forName = name;
    S.menu = null; S.cart = [];
    S.menus = {};
    S.view = 'home';
    renderProxyBanner();
    loadHome();
  }

  function renderProxyBanner() {
    $proxy.hidden = !S.forId;
    document.body.classList.toggle('proxying', !!S.forId);
    $proxy.innerHTML = S.forId ? '<span>正在幫 <b>' + esc(S.forName) + '</b> 點餐</span><button class="proxy-off" data-act="proxyOff">改回自己</button>' : '';
  }


  function setLoading(msg) {
    closeSheet();
    $bottom.hidden = true;
    $view.innerHTML = '<div class="center muted">' + esc(msg) + '</div>';
  }

  function showFatal(msg) {
    $bottom.hidden = true;
    $view.innerHTML = '<div class="card center"><p>' + esc(msg) + '</p><button class="btn" onclick="location.reload()">重新載入</button></div>';
  }

  function showError(e) {
    if (e && e.code === 'NOT_APPROVED') return loadHome();
    if (e && (e.code === 'FOR_USER' || e.code === 'FORBIDDEN') && S.forId) {
      alertMsg(e.message);
      return setProxy('', '');
    }
    $bottom.hidden = true;
    $back.hidden = true;
    $view.innerHTML = '<div class="card center"><p>' + esc(e && e.message || '發生錯誤') + '</p>' +
      '<button class="btn" data-act="reload">回首頁</button></div>';
    S.err = true; syncBack();
  }

  function alertMsg(msg) { window.alert(msg); }

  var toastTimer;
  function toast(msg) {
    $toast.textContent = msg;
    $toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { $toast.hidden = true; }, 2200);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  start();
})();
