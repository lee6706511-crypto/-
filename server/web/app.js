/*
  오늘도 안녕 (Today Hi) v1.1.1 — 아이폰 PWA(웹) 화면 로직
  · 이 파일은 server/web 전용 웹 버전입니다. (안드로이드 원본은 android/.../www/app.js)
  · 기본 서버 주소 = window.location.origin (이 페이지를 서빙하는 서버에 바로 연결)
  · TodayHiNative 브리지가 없으면 localStorage 저장 · 클립보드/공유/tel/진동은 웹 API 로 대체
  · 브라우저가 alert/confirm/prompt 를 쓰지 않고, 화면 글자는 textContent 로만 넣는다.
*/
(function () {
  'use strict';

  /* ============ 상수 ============ */
  var PALETTE = [
    { name: '초록 숲',    hex: '#2F9E66', dark: '#1F6B46', desc: '오늘도 건강하고 평안해요' },
    { name: '따뜻한 호박', hex: '#D98A16', dark: '#94590A', desc: '식사 든든히 챙겼어요' },
    { name: '맑은 하늘',  hex: '#2B82C9', dark: '#1B5E96', desc: '기분 좋게 잘 지내요' },
    { name: '살구빛 노을', hex: '#DC634D', dark: '#AD3E2E', desc: '보고 싶고 생각나요' },
    { name: '포근한 보라', hex: '#7D5EC9', dark: '#5A40A0', desc: '집에서 편히 쉬고 있어요' },
    { name: '시원한 청록', hex: '#1A9691', dark: '#0F6C68', desc: '외출 잘 다녀왔어요' },
    { name: '장미빛 사랑', hex: '#D15080', dark: '#A2375C', desc: '늘 고맙고 사랑해요' }
  ];

  var QUICK_NOTES = ['잘 잤어요', '식사 챙겼어요', '집에 잘 있어요', '사랑해요', '조금 쉬고 있어요', '통화 가능해요'];

  var DOW = ['일', '월', '화', '수', '목', '금', '토'];

  var HERO_ART = {
    wait: '/assets/hero-wait.webp',
    warn: '/assets/hero-warn.webp',
    done: '/assets/hero-done.webp',
    ring: '/assets/hero-ring.webp'
  };

  var N = window.TodayHiNative || null;
  var IS_NATIVE = !!N;
  var HAS_HTTP = !!(window.location && /^https?:$/.test(window.location.protocol));
  var DEFAULT_SERVER = HAS_HTTP ? window.location.origin : '';
  if (document.documentElement) {
    document.documentElement.classList.toggle('is-web', !IS_NATIVE);
    document.documentElement.classList.toggle('is-native', IS_NATIVE);
  }

  var S = null;              // 현재 스냅샷 상태
  var activeWho = 'me';
  var settingsOpen = false;
  var pendingTheme = 'auto';
  // pendingColor: 내가 방금 고른(또는 돌린) 오늘 색. 서버 값을 받아 덮어쓰기 전에 먼저 서버로 보낸다.
  var sync = { status: 'local', busy: false, pending: false, pendingColor: null, lastSync: 0, peerJoined: false };
  var syncTimer = null;
  var createBusy = false, joinBusy = false;
  var notifGranted = true;
  var lastIconMeta = '';   // 네이티브에 마지막으로 알린 마감 시각·7색 모드

  /* ============ 로컬 UI 설정 (사진·7색 모드·마감 시각·시연 미리보기) ============ */
  var LP_KEYS = {
    photo: 'todayhi_photo_v1',
    mode7: 'todayhi_mode7_v1',
    deadline: 'todayhi_deadline_v1',
    demo: 'todayhi_demo_v1'
  };
  var LP = { photo: '', mode7: false, deadline: '24:00', demo: '' };

  function lpGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lpSet(k, v) {
    try {
      if (v === '' || v == null) localStorage.removeItem(k);
      else localStorage.setItem(k, String(v));
      return true;
    } catch (e) { return false; }
  }
  function loadLP() {
    LP.photo = lpGet(LP_KEYS.photo) || '';
    LP.mode7 = lpGet(LP_KEYS.mode7) === '1';
    LP.deadline = lpGet(LP_KEYS.deadline) || '24:00';
    var dm = lpGet(LP_KEYS.demo) || '';
    LP.demo = (dm === 'wait' || dm === 'warn' || dm === 'done') ? dm : '';
  }
  function saveLP() {
    var ok = true;
    ok = lpSet(LP_KEYS.photo, LP.photo) && ok;
    ok = lpSet(LP_KEYS.mode7, LP.mode7 ? '1' : '') && ok;
    ok = lpSet(LP_KEYS.deadline, LP.deadline === '24:00' ? '' : LP.deadline) && ok;
    ok = lpSet(LP_KEYS.demo, LP.demo) && ok;
    return ok;
  }
  function applyQueryDemo() {
    try {
      var q = new URLSearchParams(window.location.search).get('demo');
      if (q === 'wait' || q === 'warn' || q === 'done') LP.demo = q;
      else if (q === 'off') LP.demo = '';
      else return;
      saveLP();
    } catch (e) {}
  }

  /* ============ 작은 유틸 ============ */
  function $(id) { return document.getElementById(id); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayKey() { return dateKey(new Date()); }
  function nowHM() { var d = new Date(); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function dayOfYear(d) { var start = new Date(d.getFullYear(), 0, 0); return Math.floor((d - start) / 86400000); }
  function hidden(el, h) { if (el) el.hidden = !!h; }
  function hexToRgba(hex, a) {
    var h = hex.replace('#', '');
    var r = parseInt(h.substring(0, 2), 16), g = parseInt(h.substring(2, 4), 16), b = parseInt(h.substring(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }
  function hexHue(hex) {
    var h = hex.replace('#', '');
    var r = parseInt(h.substring(0, 2), 16) / 255, g = parseInt(h.substring(2, 4), 16) / 255, b = parseInt(h.substring(4, 6), 16) / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (d === 0) return 0;
    var hh;
    if (max === r) hh = ((g - b) / d) % 6;
    else if (max === g) hh = (b - r) / d + 2;
    else hh = (r - g) / d + 4;
    hh *= 60;
    if (hh < 0) hh += 360;
    return hh;
  }
  function formatAgo(ts) {
    if (!ts) return '';
    var diffMin = Math.floor((Date.now() - ts) / 60000);
    if (diffMin < 1) return '방금 전';
    if (diffMin < 60) return diffMin + '분 전';
    var h = Math.floor(diffMin / 60);
    if (h < 24) return h + '시간 전';
    return Math.floor(h / 24) + '일 전';
  }
  function formatSpan(mins) {
    mins = Math.max(0, Math.round(mins));
    var h = Math.floor(mins / 60), m = mins % 60;
    if (h > 0 && m > 0) return h + '시간 ' + m + '분';
    if (h > 0) return h + '시간';
    return m + '분';
  }
  function vibrate(ms) {
    try {
      if (IS_NATIVE && N.vibrate) { N.vibrate(ms); return; }
      if (navigator.vibrate) navigator.vibrate(ms);
    } catch (e) {}
  }

  function isStandalone() {
    try {
      if (window.navigator.standalone === true) return true;
      if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
    } catch (e) {}
    return false;
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2400);
  }

  /* ============ v1.1.1 네이티브 런처 아이콘 메타 동기화 ============ */
  // 안드로이드 앱은 이 마감 시각·7색 모드 설정으로 신호등 상태(흰색 대기 / 적색 경고 / 초록 완료)를
  // 계산해 onStop() 때 activity-alias 아이콘을 바꾼다. (브라우저 웹버전은 아무 일도 하지 않음)
  function syncNativeIconMeta() {
    if (!IS_NATIVE || !N.setIconMeta) return;
    var key = (LP.deadline || '24:00') + '|' + (LP.mode7 ? '1' : '0');
    if (key === lastIconMeta) return;
    lastIconMeta = key;
    try { N.setIconMeta(LP.deadline || '24:00', !!LP.mode7); } catch (e) {}
  }

  /* ============ 마감 시각 · 신호등 상태 ============ */
  function deadlineInfo() {
    var now = new Date();
    if (LP.deadline === '24h') {
      var ts = (S && S.lastTs && S.lastTs.me) || 0;
      if (ts > 0) {
        return { left: Math.floor((ts + 86400000 - now.getTime()) / 60000), kind: '24h' };
      }
    }
    var hm = (LP.deadline || '24:00').split(':');
    var h = parseInt(hm[0], 10), m = parseInt(hm[1], 10);
    if (isNaN(h)) h = 24;
    if (isNaN(m)) m = 0;
    var nowMin = now.getHours() * 60 + now.getMinutes();
    return { left: (h * 60 + m) - nowMin, kind: 'daily' };
  }

  function realMyState(dl) {
    if ((S.history.me || {})[S.date]) return 'done';
    return (dl.left <= 180) ? 'warn' : 'wait';
  }

  function currentMyState() {
    if (LP.demo === 'wait' || LP.demo === 'warn' || LP.demo === 'done') return LP.demo;
    return realMyState(deadlineInfo());
  }

  function currentPartnerState(dl) {
    if ((S.history.other || {})[S.date]) return 'done';
    return (dl.left <= 180) ? 'warn' : 'wait';
  }

  /* ============ 브라우저 미리보기용 저장소 (localStorage) ============ */
  var WEB_KEY = 'todayhi_web_v1';
  var D = null;

  function webLoad() {
    var raw = null;
    try { raw = localStorage.getItem(WEB_KEY); } catch (e) {}
    var d = null;
    if (raw) { try { d = JSON.parse(raw); } catch (e) { d = null; } }
    if (!d) d = {};
    d.nameMe = d.nameMe || '동현';
    d.nameOther = d.nameOther || '어머니';
    d.phoneOther = d.phoneOther || '';
    d.colorDate = d.colorDate || '';
    d.colorIdx = typeof d.colorIdx === 'number' ? d.colorIdx : -1;
    d.history = d.history || {};
    d.history.me = d.history.me || {};
    d.history.other = d.history.other || {};
    d.lastTs = d.lastTs || { me: 0, other: 0 };
    d.notes = d.notes || { me: null, other: null };
    d.serverUrl = d.serverUrl || DEFAULT_SERVER;
    d.pairCode = d.pairCode || '';
    d.pairSide = d.pairSide || '';
    d.dynamicIcon = !!d.dynamicIcon;
    d.reminder = d.reminder !== false;
    d.theme = d.theme || 'auto';
    return d;
  }
  function webSave() { try { localStorage.setItem(WEB_KEY, JSON.stringify(D)); } catch (e) {} }
  function webTodayColor() {
    var t = todayKey();
    if (D.colorDate === t && D.colorIdx >= 0 && D.colorIdx < PALETTE.length) return D.colorIdx;
    return dayOfYear(new Date()) % PALETTE.length;
  }
  function webSnapshot() {
    var today = todayKey();
    var history = { me: {}, other: {} };
    for (var i = 0; i < 14; i++) {
      var dt = new Date(); dt.setDate(dt.getDate() - i);
      var dk = dateKey(dt);
      ['me', 'other'].forEach(function (w) {
        var r = D.history[w][dk];
        if (r) history[w][dk] = { c: r.c, hm: r.hm };
      });
    }
    var notes = {};
    ['me', 'other'].forEach(function (w) {
      var n = D.notes[w];
      if (n && n.date === today && n.text) notes[w] = { date: today, text: n.text };
    });
    var streak = 0;
    for (var s = 0; s < 366; s++) {
      var ds = new Date(); ds.setDate(ds.getDate() - s);
      var ks = dateKey(ds);
      var has = D.history.me[ks] || D.history.other[ks];
      if (has) streak++;
      else if (s === 0) continue;
      else break;
    }
    return {
      date: today, hm: nowHM(),
      nameMe: D.nameMe, nameOther: D.nameOther, phoneOther: D.phoneOther,
      todayColorIdx: webTodayColor(),
      serverUrl: D.serverUrl, pairCode: D.pairCode, pairSide: D.pairSide,
      dynamicIcon: D.dynamicIcon, reminder: D.reminder, theme: D.theme,
      history: history, lastTs: { me: D.lastTs.me || 0, other: D.lastTs.other || 0 },
      notes: notes, streak: streak
    };
  }

  var WebBackend = {
    load: function () { D = webLoad(); return webSnapshot(); },
    checkIn: function (who) {
      if (who !== 'me' && who !== 'other') who = 'me';
      var today = todayKey();
      var cIdx = webTodayColor();
      if (D.history[who][today]) cIdx = (cIdx + 1) % PALETTE.length;
      D.colorDate = today; D.colorIdx = cIdx;
      D.history[who][today] = { c: cIdx, hm: nowHM() };
      D.lastTs[who] = Date.now();
      var other = who === 'me' ? 'other' : 'me';
      if (D.history[other][today]) D.history[other][today] = { c: cIdx, hm: D.history[other][today].hm };
      webSave();
      return webSnapshot();
    },
    setColor: function (idx) {
      if (idx < 0 || idx >= PALETTE.length) return webSnapshot();
      var today = todayKey();
      D.colorDate = today; D.colorIdx = idx;
      ['me', 'other'].forEach(function (w) {
        if (D.history[w][today]) D.history[w][today] = { c: idx, hm: D.history[w][today].hm };
      });
      webSave();
      return webSnapshot();
    },
    setNote: function (who, text) {
      if (who !== 'me' && who !== 'other') who = 'me';
      D.notes[who] = { date: todayKey(), text: text || '' };
      webSave();
      return webSnapshot();
    },
    saveSettings: function (o) {
      D.nameMe = (o.nameMe || '').trim() || '동현';
      D.nameOther = (o.nameOther || '').trim() || '어머니';
      D.phoneOther = (o.phoneOther || '').trim();
      D.serverUrl = (o.serverUrl || '').trim() || DEFAULT_SERVER;
      D.theme = o.theme || 'auto';
      D.dynamicIcon = !!o.dynamicIcon;
      D.reminder = !!o.reminder;
      webSave();
      return webSnapshot();
    },
    setPair: function (code, side) {
      D.pairCode = code || ''; D.pairSide = side || '';
      webSave();
      return webSnapshot();
    },
    clearPair: function () {
      D.pairCode = ''; D.pairSide = '';
      webSave();
      return webSnapshot();
    },
    mergeRemote: function (p) {
      var today = todayKey();
      if (p.nameOther) D.nameOther = p.nameOther;

      for (var i = 0; i < 7; i++) {
        var dt = new Date(); dt.setDate(dt.getDate() - i);
        var dk = dateKey(dt);
        var e = p.otherWeek && p.otherWeek[dk];
        if (e) D.history.other[dk] = { c: e.c, hm: e.hm };
        else delete D.history.other[dk];
      }
      if (p.otherLastTs && p.otherLastTs > (D.lastTs.other || 0)) D.lastTs.other = p.otherLastTs;

      if (p.otherNote && p.otherNote.date === today && p.otherNote.text) {
        D.notes.other = { date: today, text: p.otherNote.text };
      } else if (!p.otherNote) {
        D.notes.other = null;
      }

      if (p.colorDate === today && typeof p.colorIdx === 'number' && p.colorIdx >= 0 && p.colorIdx < PALETTE.length) {
        D.colorDate = today; D.colorIdx = p.colorIdx;
        ['me', 'other'].forEach(function (w) {
          if (D.history[w][today]) D.history[w][today] = { c: p.colorIdx, hm: D.history[w][today].hm };
        });
      }
      if (p.myWeek) {
        Object.keys(p.myWeek).forEach(function (k) {
          if (!D.history.me[k] && p.myWeek[k]) D.history.me[k] = p.myWeek[k];
        });
      }
      webSave();
      return webSnapshot();
    }
  };

  /* ============ 안드로이드 네이티브 저장소 ============ */
  var NativeBackend = {
    load: function () { return JSON.parse(N.getSnapshot()); },
    checkIn: function (who) { return JSON.parse(N.checkIn(who)); },
    setColor: function (idx) { return JSON.parse(N.setColor(idx)); },
    setNote: function (who, text) { return JSON.parse(N.setNote(who, text)); },
    saveSettings: function (o) {
      return JSON.parse(N.saveSettings(o.nameMe, o.nameOther, o.phoneOther, o.serverUrl, o.theme, !!o.dynamicIcon, !!o.reminder));
    },
    setPair: function (code, side) { return JSON.parse(N.setPair(code, side)); },
    clearPair: function () { return JSON.parse(N.clearPair()); },
    mergeRemote: function (p) { return JSON.parse(N.mergeRemote(JSON.stringify(p))); }
  };

  var Backend = IS_NATIVE ? NativeBackend : WebBackend;

  /* ============ 테마 ============ */
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

  function resolveTheme(mode) {
    if (mode === 'cream') return 'cream';
    if (mode === 'dark') return 'dark';
    return (mq && mq.matches) ? 'cream' : 'dark';
  }

  function applyChrome(resolved) {
    var st = document.documentElement.getAttribute('data-state') || 'wait';
    var map = resolved === 'cream'
      ? { wait: '#F7F4EF', warn: '#FBEDEC', done: '#EAF7F0' }
      : { wait: '#0F1626', warn: '#24141A', done: '#0E2119' };
    var bg = map[st] || map.wait;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', bg);
    if (IS_NATIVE && N.setChrome) N.setChrome(bg, resolved === 'cream');
  }

  function applyTheme(mode) {
    var resolved = resolveTheme(mode || (S && S.theme) || 'auto');
    document.documentElement.setAttribute('data-theme', resolved);
    applyChrome(resolved);
  }

  if (mq) {
    var mqHandler = function () { if (S && (S.theme === 'auto') && !settingsOpen) applyTheme('auto'); };
    if (mq.addEventListener) mq.addEventListener('change', mqHandler);
    else if (mq.addListener) mq.addListener(mqHandler);
  }

  /* ============ 서버 동기화 ============ */
  function normUrl(u) { return (u || '').trim().replace(/\/+$/, ''); }
  function isPaired() { return !!(S && normUrl(S.serverUrl) && S.pairCode && S.pairSide); }

  function api(method, path, body) {
    var url = normUrl(S.serverUrl) + path;
    var opts = { method: method, headers: { 'Accept': 'application/json' }, cache: 'no-store' };
    if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    var req = fetch(url, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) {
          var e = new Error((j && j.error) || ('HTTP ' + r.status));
          e.status = r.status;
          throw e;
        }
        return j;
      });
    });
    var timeout = new Promise(function (_, reject) {
      setTimeout(function () { reject(new Error('timeout')); }, 12000);
    });
    return Promise.race([req, timeout]);
  }

  function mergeFromServer(pair) {
    var me = S.pairSide, other = me === 'a' ? 'b' : 'a';
    var otherWeek = {}, myWeek = {};
    var wk = pair.week || {};
    Object.keys(wk).forEach(function (d) {
      var eo = wk[d] && wk[d][other];
      if (eo) otherWeek[d] = { c: eo.c, hm: eo.hm };
      var em = wk[d] && wk[d][me];
      if (em) myWeek[d] = { c: em.c, hm: em.hm };
    });
    sync.peerJoined = !!(pair[other] && pair[other].joined);
    var payload = {
      colorIdx: pair.colorIdx,
      colorDate: pair.colorDate || pair.date,
      nameOther: (pair[other] && pair[other].name) || '',
      otherWeek: otherWeek,
      otherNote: (pair[other] && pair[other].note) || null,
      otherLastTs: (pair[other] && pair[other].lastTs) || 0,
      myWeek: myWeek
    };
    S = Backend.mergeRemote(payload);
  }

  function pushDiff(pair) {
    var me = S.pairSide, today = S.date;
    // 이 폰의 내 기록은 항상 history.me / notes.me 에 있다. (서버에서는 내 side(a/b) 자리)
    var mine = (S.history.me || {})[today];
    var myNote = (S.notes || {}).me;
    var chain = Promise.resolve();
    var code = S.pairCode;

    // 1) 오늘의 함께 색
    if (pair.colorDate !== today || pair.colorIdx !== S.todayColorIdx) {
      chain = chain.then(function () {
        return api('POST', '/api/color', { code: code, side: me, colorIdx: S.todayColorIdx, date: today });
      });
    }
    // 2) 내 오늘 안부
    if (mine) {
      var srvMine = pair.week && pair.week[today] && pair.week[today][me];
      if (!srvMine || srvMine.hm !== mine.hm || srvMine.c !== mine.c) {
        chain = chain.then(function () {
          return api('POST', '/api/checkin', { code: code, side: me, colorIdx: mine.c, hm: mine.hm, date: today });
        });
      }
    }
    // 3) 내 오늘 한마디
    if (myNote && myNote.text && myNote.date === today) {
      var srvNote = pair[me] && pair[me].note;
      if (!srvNote || srvNote.text !== myNote.text || srvNote.date !== today) {
        chain = chain.then(function () {
          return api('POST', '/api/note', { code: code, side: me, text: myNote.text, date: today });
        });
      }
    }
    return chain;
  }

  function syncNow() {
    if (!isPaired()) return Promise.resolve();
    if (sync.busy) { sync.pending = true; return Promise.resolve(); }
    sync.busy = true; sync.pending = false;
    if (sync.status !== 'synced') { sync.status = 'syncing'; renderPair(); }

    var code = S.pairCode;
    return api('GET', '/api/pair/' + encodeURIComponent(code))
      .then(function (pair) {
        if (sync.pendingColor != null) {
          // 내가 고른 오늘 색을 서버에 먼저 반영해야, 서버의 예전 색으로 덮어쓰이지 않는다
          var ci = sync.pendingColor;
          return api('POST', '/api/color', { code: code, side: S.pairSide, colorIdx: ci, date: S.date })
            .then(function () {
              if (sync.pendingColor === ci) sync.pendingColor = null;
              return api('GET', '/api/pair/' + encodeURIComponent(code));
            })
            .then(function (p) {
              mergeFromServer(p);
              return pushDiff(p);
            });
        }
        mergeFromServer(pair);
        return pushDiff(pair);
      })
      .then(function () {
        return api('GET', '/api/pair/' + encodeURIComponent(code));
      })
      .then(function (pair2) {
        mergeFromServer(pair2);
        sync.status = 'synced';
        sync.lastSync = Date.now();
      })
      .catch(function (err) {
        if (err && err.status === 404) {
          toast('초대 코드를 찾을 수 없어요. 연결 상태를 확인해 주세요.');
        }
        sync.status = 'offline';
      })
      .then(function () {
        sync.busy = false;
        render();
        if (sync.pending) { sync.pending = false; requestSync(60); }
      });
  }

  function requestSync(delay) {
    if (!isPaired()) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { syncNow(); }, delay == null ? 150 : delay);
  }

  function createPair() {
    if (createBusy) return;
    if (!normUrl(S.serverUrl)) {
      openSettings();
      toast('색·사진 시트에서 서버 주소를 먼저 넣어 주세요');
      return;
    }
    createBusy = true;
    setBtnBusy($('createCodeBtn'), true, '만드는 중…');
    api('POST', '/api/pair/create', { name: S.nameMe })
      .then(function (res) {
        S = Backend.setPair(res.code, res.side || 'a');
        sync.status = 'syncing';
        toast('초대 코드 ' + res.code + ' 가 만들어졌어요');
        render();
        return syncNow();
      })
      .catch(function () {
        toast('코드를 만들지 못했어요. 서버 주소를 확인해 주세요');
        render();
      })
      .then(function () {
        createBusy = false;
        setBtnBusy($('createCodeBtn'), false, '내가 초대 코드 만들기');
      });
  }

  function joinPair() {
    if (joinBusy) return;
    var input = $('joinCodeInput');
    var code = (input.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    input.value = code;
    if (code.length !== 6) {
      toast('초대 코드 6자리를 넣어 주세요');
      return;
    }
    if (!normUrl(S.serverUrl)) {
      openSettings();
      toast('색·사진 시트에서 서버 주소를 먼저 넣어 주세요');
      return;
    }
    joinBusy = true;
    setBtnBusy($('joinCodeBtn'), true, '연결 중…');
    api('POST', '/api/pair/join', { code: code, name: S.nameMe })
      .then(function (res) {
        S = Backend.setPair(res.code, res.side || 'b');
        sync.status = 'syncing';
        input.value = '';
        toast('연결됐어요! 이제 두 사람 화면이 함께 움직여요');
        render();
        return syncNow();
      })
      .catch(function (err) {
        if (err && err.status === 404) toast('코드를 찾을 수 없어요. 6자리를 다시 확인해 주세요');
        else toast('연결하지 못했어요. 서버 주소와 인터넷을 확인해 주세요');
      })
      .then(function () {
        joinBusy = false;
        setBtnBusy($('joinCodeBtn'), false, '연결하기');
      });
  }

  function leavePair() {
    S = Backend.clearPair();
    sync.status = 'local';
    sync.peerJoined = false;
    sync.pendingColor = null;
    sync.lastSync = 0;
    render();
    toast('연결을 해제했어요. 이 폰은 혼자 체험 모드로 동작해요');
  }

  function setBtnBusy(btn, busy, label) {
    if (!btn) return;
    btn.disabled = !!busy;
    btn.textContent = label;
  }

  /* ============ 렌더링 ============ */
  function getNoteToday(who) {
    var n = S.notes && S.notes[who];
    if (n && n.date === S.date && n.text) return n.text;
    return '';
  }

  function renderHero() {
    var st = currentMyState();
    var dl = deadlineInfo();
    var hasPhoto = !!LP.photo;
    var resolved = resolveTheme(S.theme);
    var isDark = resolved !== 'cream';
    var p = PALETTE[S.todayColorIdx] || PALETTE[0];
    var mode7Done = LP.mode7 && st === 'done';

    document.documentElement.setAttribute('data-state', st);
    syncNativeIconMeta();

    var hero = $('hero');
    var inlineVars = ['--state-ring', '--state-glow', '--state-chip-bg', '--state-chip-text', '--state-cta', '--state-cta-ink'];
    inlineVars.forEach(function (v) { hero.style.removeProperty(v); });
    if (mode7Done) {
      hero.style.setProperty('--state-ring', p.hex);
      hero.style.setProperty('--state-glow', hexToRgba(p.hex, 0.5));
      hero.style.setProperty('--state-chip-bg', hexToRgba(p.hex, 0.18));
      hero.style.setProperty('--state-chip-text', isDark ? p.hex : p.dark);
      hero.style.setProperty('--state-cta', p.hex);
      hero.style.setProperty('--state-cta-ink', '#FFFFFF');
    }

    $('heroName').textContent = S.nameMe;

    var chipText, ctaText, footText;
    if (st === 'done') {
      chipText = hasPhoto ? '내 사진 + 초록 링 완료' : '오늘 안부 확인 완료';
      if (LP.mode7) chipText = (hasPhoto ? '내 사진 + ' : '') + '오늘 안부 확인 완료 · ' + p.name;
      ctaText = '오늘 안녕! 전송됨';
      var otherDone = !!(S.history.other || {})[S.date] || !!LP.demo;
      if (LP.mode7) footText = otherDone ? '두 사람 모두 오늘 안부 확인' : S.nameOther + ' 님은 아직 대기 중';
      else if (otherDone) footText = '두 사람 모두 초록으로 켜짐';
      else if (hasPhoto) footText = '대기 흰링 · 3시간 전 적색링';
      else footText = S.nameOther + ' 님은 아직 대기 중';
    } else if (st === 'warn') {
      var leftMin = dl.left;
      if (LP.demo === 'warn' && (leftMin > 180 || leftMin <= 0)) leftMin = 165;
      chipText = leftMin <= 0 ? '마감 시간이 지났어요!' : '마감 ' + formatSpan(leftMin) + ' 전!';
      ctaText = '지금 안부 보내기';
      footText = '누르면 즉시 초록색 전환';
    } else {
      chipText = LP.mode7 ? ('오늘 아직 안 눌렀어요 · 오늘 색 ' + p.name) : '오늘 아직 안 눌렀어요';
      ctaText = '하트 눌러 안부 켜기';
      var beforeWarn = dl.left - 180;
      footText = beforeWarn > 0 ? ('적색 알림까지 ' + formatSpan(beforeWarn)) : '곧 적색 알림이 켜져요';
    }
    $('heroChip').textContent = chipText;
    $('ctaText').textContent = ctaText;
    $('heroFoot').textContent = footText;
    $('demoFlag').hidden = !LP.demo;

    var note = getNoteToday('me');
    var noteEl = $('heroNote');
    if (note) { noteEl.hidden = false; noteEl.textContent = '“' + note + '”'; }
    else { noteEl.hidden = true; noteEl.textContent = ''; }

    var art = $('heroArt'), ph = $('heroPhoto'), ring = $('heroRing'), badge = $('heroBadge');
    art.src = HERO_ART[st];
    art.style.filter = mode7Done ? ('hue-rotate(' + Math.round(hexHue(p.hex) - 145) + 'deg) saturate(1.15)') : '';
    art.hidden = hasPhoto;
    ph.hidden = !hasPhoto;
    ring.hidden = !hasPhoto;
    if (hasPhoto) { if (ph.getAttribute('src') !== LP.photo) ph.src = LP.photo; }
    else ph.removeAttribute('src');
    badge.hidden = !(hasPhoto && st === 'done');
    $('heroBtn').className = 'hero-btn state-' + st + (hasPhoto ? ' has-photo' : '');
    $('heroBtn').setAttribute('aria-label', '내 오늘 안부 누르기 · ' + chipText);

    $('photoBtnLabel').textContent = hasPhoto ? '사진 변경 / 해제' : '사진 적용';
    $('photoBtn').className = 'photo-pill' + (hasPhoto ? ' has-photo' : '');

    // 시트 안 사진 영역
    var applyBtn = $('sheetPhotoApplyBtn');
    if (applyBtn) applyBtn.textContent = hasPhoto ? '사진 바꾸기' : '사진 적용';
    var prevRow = $('photoPreviewRow'), prevImg = $('photoPreviewImg');
    if (prevRow) {
      prevRow.hidden = !hasPhoto;
      if (hasPhoto && prevImg) prevImg.src = LP.photo;
    }
  }

  function renderPartner() {
    var dl = deadlineInfo();
    var rec = (S.history.other || {})[S.date];
    var st = LP.demo ? 'done' : currentPartnerState(dl);
    var card = $('partnerCard');
    $('partnerName').textContent = S.nameOther;
    var status;
    if (rec || LP.demo) status = getNoteToday('other') ? '초록 · 안부 OK' : '초록 · 확인 완료';
    else if (st === 'warn') status = '적색 · 마감 임박';
    else status = '흰색 · 대기 중';
    $('partnerStatus').textContent = status;
    $('partnerThumbImg').src = HERO_ART[st];
    card.className = 'partner-card p-' + st;
  }

  function renderAlert() {
    var banner = $('alertBanner'), text = $('alertText'), callBtn = $('alertCallBtn');
    var otherRec = (S.history.other || {})[S.date];
    var otherLast = (S.lastTs && S.lastTs.other) || 0;
    var over24 = !otherRec && otherLast > 0 && (Date.now() - otherLast >= 86400000);
    if (over24) {
      banner.classList.add('show');
      if (S.phoneOther) {
        text.textContent = S.nameOther + ' 확인이 ' + formatAgo(otherLast) + '이에요. 가볍게 안부 전화 한번 드려 볼까요?';
        callBtn.hidden = false;
      } else {
        text.textContent = S.nameOther + ' 확인이 ' + formatAgo(otherLast) + '이에요. 색·사진 시트에서 전화번호를 넣으면 여기서 바로 전화를 걸 수 있어요.';
        callBtn.hidden = true;
      }
    } else {
      banner.classList.remove('show');
    }
  }

  function renderQuick() {
    var tabMe = $('tabMe'), tabOther = $('tabOther');
    tabMe.textContent = S.nameMe;
    tabOther.textContent = S.nameOther;
    tabMe.classList.toggle('active', activeWho === 'me');
    tabOther.classList.toggle('active', activeWho === 'other');
    tabMe.setAttribute('aria-selected', activeWho === 'me' ? 'true' : 'false');
    tabOther.setAttribute('aria-selected', activeWho === 'other' ? 'true' : 'false');

    var current = getNoteToday(activeWho);
    var row = $('quickRow');
    row.innerHTML = '';
    QUICK_NOTES.forEach(function (txt) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'quick-btn' + (current === txt ? ' active' : '');
      b.textContent = txt;
      b.setAttribute('aria-pressed', current === txt ? 'true' : 'false');
      b.addEventListener('click', function () { setQuickNote(txt); });
      row.appendChild(b);
    });
  }

  function renderPalette() {
    var row = $('paletteRow');
    row.innerHTML = '';
    PALETTE.forEach(function (item, idx) {
      var sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'swatch' + (idx === S.todayColorIdx ? ' selected' : '');
      sw.style.background = 'linear-gradient(135deg, ' + item.hex + ' 0%, ' + item.dark + ' 100%)';
      sw.textContent = item.name;
      sw.setAttribute('aria-pressed', idx === S.todayColorIdx ? 'true' : 'false');
      sw.addEventListener('click', function () { setSharedColor(idx); });
      row.appendChild(sw);
    });
    var p = PALETTE[S.todayColorIdx] || PALETTE[0];
    $('paletteDesc').textContent = p.name + ' · ' + p.desc;
  }

  function renderHistory() {
    var grid = $('weekGrid');
    grid.innerHTML = '';
    var now = new Date();
    for (var i = 6; i >= 0; i--) {
      var d = new Date(now); d.setDate(now.getDate() - i);
      var k = dateKey(d);
      var rMe = (S.history.me || {})[k];
      var rOt = (S.history.other || {})[k];

      var col = document.createElement('div');
      col.className = 'day-col' + (i === 0 ? ' is-today' : '');
      col.title = (d.getMonth() + 1) + '월 ' + d.getDate() + '일';

      var dowEl = document.createElement('div');
      dowEl.className = 'day-dow';
      dowEl.textContent = i === 0 ? '오늘' : DOW[d.getDay()];
      var numEl = document.createElement('div');
      numEl.className = 'day-num';
      numEl.textContent = d.getDate();

      var dots = document.createElement('div');
      dots.className = 'day-dots';
      var dMe = document.createElement('div');
      dMe.className = 'h-dot';
      if (rMe) dMe.style.background = PALETTE[rMe.c].hex;
      dMe.setAttribute('aria-label', (S.nameMe) + ' ' + (rMe ? '확인' : '미확인'));
      var dOt = document.createElement('div');
      dOt.className = 'h-dot';
      if (rOt) dOt.style.background = PALETTE[rOt.c].hex;
      dOt.setAttribute('aria-label', (S.nameOther) + ' ' + (rOt ? '확인' : '미확인'));

      dots.appendChild(dMe); dots.appendChild(dOt);
      col.appendChild(dowEl); col.appendChild(numEl); col.appendChild(dots);
      grid.appendChild(col);
    }
    $('streakLabel').textContent = '연속 ' + (S.streak || 0) + '일';
    var p = PALETTE[S.todayColorIdx] || PALETTE[0];
    $('lgMe').style.background = p.hex;
    $('lgOther').style.background = p.hex;
    $('lgMeName').textContent = S.nameMe;
    $('lgOtherName').textContent = S.nameOther;
  }

  function renderPair() {
    var paired = isPaired();
    var pill = $('pairState');
    pill.classList.remove('ok', 'warn');

    if (paired) {
      if (sync.status === 'synced') { pill.textContent = '연결됨 · 실시간'; pill.classList.add('ok'); }
      else if (sync.status === 'offline') { pill.textContent = '연결됨 · 오프라인'; pill.classList.add('warn'); }
      else if (sync.status === 'syncing') { pill.textContent = '맞추는 중…'; }
      else { pill.textContent = '연결됨'; pill.classList.add('ok'); }
    } else {
      pill.textContent = '로컬 체험 모드';
    }

    hidden($('pairUnpaired'), paired);
    hidden($('pairPaired'), !paired);
    hidden($('joinRow'), paired);
    hidden($('createRow'), paired);
    hidden($('leaveRow'), !paired);

    if (paired) {
      $('pairCodeValue').textContent = S.pairCode;
    }

    var line = $('pairSyncLine');
    if (paired) {
      var parts = [];
      if (!sync.peerJoined) parts.push('아직 상대방이 코드를 넣지 않았어요. 위 코드를 보내 주세요.');
      else parts.push(S.nameOther + ' 님과 연결되어 있어요.');
      if (sync.status === 'synced' && sync.lastSync) {
        parts.push('마지막 확인 ' + Math.max(0, Math.floor((Date.now() - sync.lastSync) / 1000)) + '초 전');
      } else if (sync.status === 'offline') {
        parts.push('지금은 서버에 닿지 않아요. 인터넷이 돌아오면 자동으로 맞춰져요.');
      }
      line.textContent = parts.join(' ');
    } else if (normUrl(S.serverUrl)) {
      line.textContent = '서버가 준비되어 있어요. 초대 코드를 만들거나, 받은 코드를 넣어 보세요.';
    } else {
      line.textContent = '서버 주소 없이도 이 폰에서 두 사람의 안부를 바로 체험할 수 있어요.';
    }
  }

  function render() {
    if (!S) return;
    var now = new Date();
    $('todayLine').textContent = now.getFullYear() + '년 ' + (now.getMonth() + 1) + '월 ' + now.getDate() + '일 (' + DOW[now.getDay()] + ')';

    renderHero();
    renderPartner();
    renderAlert();
    renderQuick();
    renderPalette();
    renderHistory();
    renderPair();
    applyTheme(S.theme);
  }

  /* ============ 동작 ============ */
  function playHeroWave() {
    var btn = $('heroBtn');
    btn.classList.remove('pulse');
    void btn.offsetWidth;
    btn.classList.add('pulse');
    setTimeout(function () { btn.classList.remove('pulse'); }, 760);
  }

  function checkIn() {
    if (LP.demo) { LP.demo = ''; saveLP(); }
    var rec = (S.history && S.history.me && S.history.me[S.date]) || null;
    if (rec && !LP.mode7) {
      toast('오늘 안부는 이미 보냈어요 (' + rec.hm + ' 확인)');
      playHeroWave();
      render();
      return;
    }
    var alreadyToday = !!rec;
    S = Backend.checkIn('me');
    // 짝과 연결된 상태에서 같은 날 다시 누르면(색 돌리기) 그 색을 서버로 먼저 보낸다
    if (isPaired() && alreadyToday) sync.pendingColor = S.todayColorIdx;
    vibrate(14);
    render();
    playHeroWave();
    var p = PALETTE[S.todayColorIdx];
    if (alreadyToday) toast(S.nameMe + ' · ' + p.name + ' 색으로 오늘 안부 색을 바꿨어요!');
    else if (LP.mode7) toast(S.nameMe + ' · ' + p.name + ' 색으로 안부가 켜졌어요!');
    else toast('오늘 안부를 보냈어요! 초록색으로 켜졌어요');
    requestSync(200);
  }

  function setSharedColor(idx) {
    if (idx < 0 || idx >= PALETTE.length) return;
    S = Backend.setColor(idx);
    // 짝과 연결된 상태에서는 고른 색이 다음 동기화에 서버 예전 색으로 덮이지 않게 먼저 올린다
    if (isPaired()) sync.pendingColor = idx;
    vibrate(10);
    render();
    toast('오늘 함께 바뀔 색을 ‘' + PALETTE[idx].name + '’로 골랐어요');
    requestSync(200);
  }

  function setQuickNote(text) {
    S = Backend.setNote(activeWho, text);
    render();
    var who = activeWho === 'me' ? S.nameMe : S.nameOther;
    toast(who + ' 한마디를 남겼어요: “' + text + '”');
    requestSync(200);
  }

  function dialOther() {
    var phone = (S.phoneOther || '').trim();
    if (!phone) {
      openSettings();
      toast('색·사진 시트에서 상대방 전화번호를 넣어 주세요');
      setTimeout(function () {
        var el = $('inputPhoneOther');
        if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'center' }); } catch (e) {} }
      }, 80);
      return;
    }
    if (IS_NATIVE && N.dial) {
      N.dial(phone);
    } else {
      window.location.href = 'tel:' + phone.replace(/[^0-9+*#]/g, '');
    }
  }

  function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast('초대 코드를 복사했어요'); }, function () { fallbackCopy(text); });
        return;
      }
    } catch (e) {}
    fallbackCopy(text);
  }
  function fallbackCopy(text) {
    // 아이폰 사파리(특히 구버전·홈 화면 앱)에서도 동작하는 textarea 복사
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    try {
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
    } catch (e) {}
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    toast(ok ? '초대 코드를 복사했어요' : '복사하지 못했어요. 코드를 길게 눌러 복사해 주세요');
  }

  function shareCode() {
    var text = '오늘도 안녕 — 우리 둘의 초대 코드: ' + S.pairCode + '\n앱에서 이 코드를 넣으면 오늘의 안부가 함께 이어져요.';
    if (IS_NATIVE && N.shareText) { N.shareText(text); return; }
    if (navigator.share) {
      try {
        navigator.share({ title: '오늘도 안녕 · 초대 코드', text: text }).catch(function () {});
        return;
      } catch (e) {}
    }
    copyText(S.pairCode);
  }

  /* ============ 사진 적용 ============ */
  function openPhotoPicker() {
    var m = $('photoMenu');
    if (m) m.hidden = true;
    var inp = $('photoInput');
    if (!inp) return;
    inp.value = '';
    inp.click();
  }

  function handlePhotoFile(file) {
    if (!file) return;
    if (file.type && !/^image\//.test(file.type)) {
      toast('사진 파일을 골라 주세요');
      return;
    }
    toast('사진을 넣는 중이에요…');
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          var side = Math.min(w, h);
          var out = Math.min(512, Math.max(64, side));
          var cv = document.createElement('canvas');
          cv.width = out; cv.height = out;
          var ctx = cv.getContext('2d');
          ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, out, out);
          var data = cv.toDataURL('image/jpeg', 0.8);
          if (!lpSet(LP_KEYS.photo, data)) {
            toast('사진을 저장하지 못했어요. 다른 사진을 골라 주세요');
            return;
          }
          LP.photo = data;
          render();
          toast('사진을 하트 버튼에 넣었어요');
        } catch (e) {
          toast('사진을 넣지 못했어요');
        }
      };
      img.onerror = function () { toast('사진을 읽지 못했어요'); };
      img.src = reader.result;
    };
    reader.onerror = function () { toast('사진을 읽지 못했어요'); };
    reader.readAsDataURL(file);
  }

  function clearPhoto() {
    LP.photo = '';
    lpSet(LP_KEYS.photo, '');
    var m = $('photoMenu');
    if (m) m.hidden = true;
    render();
    toast('사진을 뺐어요');
  }

  /* ============ 색·사진 시트 ============ */
  function openSettings() {
    settingsOpen = true;
    pendingTheme = S.theme || 'auto';
    $('inputNameMe').value = S.nameMe;
    $('inputNameOther').value = S.nameOther;
    $('inputPhoneOther').value = S.phoneOther || '';
    $('inputServerUrl').value = S.serverUrl || '';
    $('toggleDynamicIcon').checked = !!S.dynamicIcon;
    $('toggleReminder').checked = !!S.reminder;
    $('toggleMode7').checked = !!LP.mode7;
    $('inputDeadline').value = LP.deadline;
    syncThemeButtons();
    syncMode7UI();
    syncDemoButtons();
    refreshNotifPerm();
    refreshGuide();
    var sc = document.querySelector('#settingsSheet .sheet-scroll');
    if (sc) sc.scrollTop = 0;
    $('settingsBackdrop').classList.add('open');
  }

  function syncMode7UI() {
    var on = !!$('toggleMode7').checked;
    hidden($('paletteSection'), !on);
  }

  function syncDemoButtons() {
    var opts = document.querySelectorAll('[data-demo-opt]');
    for (var i = 0; i < opts.length; i++) {
      var v = opts[i].getAttribute('data-demo-opt');
      var on = (LP.demo || '') === v;
      opts[i].classList.toggle('active', on);
      opts[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function refreshNotifPerm() {
    var showBtn = false;
    if (IS_NATIVE && N.getAppInfo) {
      try { notifGranted = !!JSON.parse(N.getAppInfo()).notificationsGranted; } catch (e) {}
      showBtn = !notifGranted;
    }
    hidden($('notifPermField'), !showBtn);
  }

  function syncThemeButtons() {
    var opts = document.querySelectorAll('[data-theme-opt]');
    for (var i = 0; i < opts.length; i++) {
      var on = opts[i].getAttribute('data-theme-opt') === pendingTheme;
      opts[i].classList.toggle('active', on);
      opts[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function closeSettings(revertTheme) {
    settingsOpen = false;
    $('settingsBackdrop').classList.remove('open');
    var m = $('photoMenu');
    if (m) m.hidden = true;
    if (revertTheme) applyTheme(S.theme);
  }

  function saveSettings() {
    LP.mode7 = !!$('toggleMode7').checked;
    LP.deadline = $('inputDeadline').value || '24:00';
    saveLP();
    var o = {
      nameMe: $('inputNameMe').value.trim() || '동현',
      nameOther: $('inputNameOther').value.trim() || '어머니',
      phoneOther: $('inputPhoneOther').value.trim(),
      serverUrl: $('inputServerUrl').value.trim(),
      theme: pendingTheme,
      dynamicIcon: $('toggleDynamicIcon').checked,
      reminder: $('toggleReminder').checked
    };
    S = Backend.saveSettings(o);
    closeSettings(false);
    render();
    toast('설정을 저장했어요');
    requestSync(100);
  }

  /* ============ 아이폰 홈 화면 추가 안내 ============ */
  function refreshGuide() {
    var guide = $('iosGuide');
    if (!guide) return;
    var stand = isStandalone();
    guide.classList.toggle('is-standalone', stand);
    var done = $('iosGuideDone');
    if (done) done.hidden = !stand;
    var steps = $('iosSteps');
    if (steps) steps.hidden = stand;
    var help = $('iosGuideHelp');
    if (help) help.hidden = stand;
    var state = $('iosGuideState');
    if (state) state.textContent = stand ? '홈 화면에서 실행 중' : '사파리 공유 ↑ → 홈 화면에 추가';
    var hint = $('webServerHint');
    if (hint && normUrl(S && S.serverUrl)) {
      hint.textContent = '이 페이지는 ' + normUrl(S.serverUrl) + ' 서버에 자동으로 연결돼요.';
    }
  }

  /* ============ 이벤트 연결 ============ */
  function bindEvents() {
    $('heroBtn').addEventListener('click', checkIn);
    $('ctaBtn').addEventListener('click', checkIn);
    $('callOtherBtn').addEventListener('click', dialOther);
    $('alertCallBtn').addEventListener('click', dialOther);

    $('photoBtn').addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (!LP.photo) { openPhotoPicker(); return; }
      var m = $('photoMenu');
      m.hidden = !m.hidden;
    });
    $('photoMenu').addEventListener('click', function (ev) { ev.stopPropagation(); });
    document.addEventListener('click', function () {
      var m = $('photoMenu');
      if (m && !m.hidden) m.hidden = true;
    });
    $('photoChangeBtn').addEventListener('click', openPhotoPicker);
    $('photoClearBtn').addEventListener('click', clearPhoto);
    $('sheetPhotoApplyBtn').addEventListener('click', openPhotoPicker);
    $('sheetPhotoClearBtn').addEventListener('click', clearPhoto);
    $('photoInput').addEventListener('change', function () {
      handlePhotoFile(this.files && this.files[0]);
      this.value = '';
    });

    $('demoFlag').addEventListener('click', function () {
      LP.demo = '';
      saveLP();
      render();
      toast('실제 기록 화면으로 돌아왔어요');
    });

    $('tabMe').addEventListener('click', function () { activeWho = 'me'; renderQuick(); });
    $('tabOther').addEventListener('click', function () { activeWho = 'other'; renderQuick(); });

    $('openSettingsBtn').addEventListener('click', openSettings);
    $('cancelSettingsBtn').addEventListener('click', function () { closeSettings(true); });
    $('saveSettingsBtn').addEventListener('click', saveSettings);
    $('settingsBackdrop').addEventListener('click', function (ev) {
      if (ev.target === $('settingsBackdrop')) closeSettings(true);
    });

    $('toggleMode7').addEventListener('change', syncMode7UI);

    var demoOpts = document.querySelectorAll('[data-demo-opt]');
    for (var d = 0; d < demoOpts.length; d++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var v = btn.getAttribute('data-demo-opt') || '';
          LP.demo = (v === 'wait' || v === 'warn' || v === 'done') ? v : '';
          saveLP();
          closeSettings(true);
          render();
          if (!LP.demo) toast('실제 화면으로 돌아왔어요');
          else toast(({ wait: '흰색 대기', warn: '3시간 전 적색 경고', done: '초록 완료' }[LP.demo]) + ' 미리보기');
        });
      })(demoOpts[d]);
    }

    var themeOpts = document.querySelectorAll('[data-theme-opt]');
    for (var i = 0; i < themeOpts.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          pendingTheme = btn.getAttribute('data-theme-opt');
          syncThemeButtons();
          applyTheme(pendingTheme);
        });
      })(themeOpts[i]);
    }

    $('notifPermBtn').addEventListener('click', function () {
      if (IS_NATIVE && N.requestNotifications) N.requestNotifications();
      toast('알림 권한을 허용해 주세요');
      setTimeout(refreshNotifPerm, 600);
    });

    $('createCodeBtn').addEventListener('click', createPair);
    $('joinCodeBtn').addEventListener('click', joinPair);
    $('leavePairBtn').addEventListener('click', leavePair);
    $('copyCodeBtn').addEventListener('click', function () { copyText(S.pairCode); });
    $('shareCodeBtn').addEventListener('click', shareCode);

    $('joinCodeInput').addEventListener('input', function () {
      var el = $('joinCodeInput');
      var v = (el.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      if (el.value !== v) el.value = v;
    });

    $('toggleDynamicIcon').addEventListener('change', function () {
      if (this.checked) toast('저장하고 앱을 닫으면 안부 상태 아이콘(흰색·적색·초록)으로 바뀌어요');
    });
  }

  /* ============ 네이티브에서 부르는 훅 ============ */
  window.__setInsets = function (top, bottom) {
    document.documentElement.style.setProperty('--safe-t', (top || 0) + 'px');
    document.documentElement.style.setProperty('--safe-b', (bottom || 0) + 'px');
  };

  window.__handleBack = function () {
    if (settingsOpen) { closeSettings(true); return true; }
    var m = $('photoMenu');
    if (m && !m.hidden) { m.hidden = true; return true; }
    return false;
  };

  window.__reloadFromNative = function () {
    if (LP.demo) { LP.demo = ''; saveLP(); }
    S = Backend.load();
    render();
    requestSync(80);
    toast('오늘 안부가 켜졌어요!');
  };

  window.__onResumeFromNative = function () {
    if (!S) return;
    S = Backend.load();
    render();
    requestSync(80);
  };

  /* ============ 시작 ============ */
  function init() {
    loadLP();
    applyQueryDemo();
    S = Backend.load();
    bindEvents();
    render();
    refreshGuide();
    if (window.matchMedia) {
      try {
        var dmq = window.matchMedia('(display-mode: standalone)');
        if (dmq && dmq.addEventListener) dmq.addEventListener('change', refreshGuide);
      } catch (e) {}
    }
    if (isPaired()) syncNow();
    setInterval(function () {
      if (document.hidden) return;
      if (isPaired() && !sync.busy) syncNow();
      if (S && todayKey() !== S.date) S = Backend.load();
      if (!settingsOpen) render();
    }, 15000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        S = Backend.load();
        render();
        requestSync(50);
      }
    });
  }

  init();
})();
