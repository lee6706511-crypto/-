/*
  오늘도 안녕 (Today Hi) — 아이폰 PWA(웹) 화면 로직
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

  var SVG_HEART = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 20.3s-7.3-4.5-7.3-10.1A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 7.3 2.6c0 5.6-7.3 10.1-7.3 10.1z"/></svg>';
  var SVG_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.8l4.2 4.2L19 7.4"/></svg>';

  var N = window.TodayHiNative || null;
  var IS_NATIVE = !!N;
  var HAS_HTTP = !!(window.location && /^https?:$/.test(window.location.protocol));
  var DEFAULT_SERVER = HAS_HTTP ? window.location.origin : '';
  if (document.documentElement) {
    document.documentElement.classList.toggle('is-web', !IS_NATIVE);
    document.documentElement.classList.toggle('is-native', IS_NATIVE);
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

  var S = null;              // 현재 스냅샷 상태
  var activeWho = 'me';
  var settingsOpen = false;
  var pendingTheme = 'auto';
  // pendingColor: 내가 방금 고른(또는 돌린) 오늘 색. 서버 값을 받아 덮어쓰기 전에 먼저 서버로 보낸다.
  var sync = { status: 'local', busy: false, pending: false, pendingColor: null, lastSync: 0, peerJoined: false };
  var syncTimer = null;
  var createBusy = false, joinBusy = false;
  var notifGranted = true;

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
  function formatAgo(ts) {
    if (!ts) return '';
    var diffMin = Math.floor((Date.now() - ts) / 60000);
    if (diffMin < 1) return '방금 전';
    if (diffMin < 60) return diffMin + '분 전';
    var h = Math.floor(diffMin / 60);
    if (h < 24) return h + '시간 전';
    return Math.floor(h / 24) + '일 전';
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2400);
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

  function applyTheme(mode) {
    var resolved = resolveTheme(mode || (S && S.theme) || 'auto');
    document.documentElement.setAttribute('data-theme', resolved);
    var bg = resolved === 'cream' ? '#FBF4E8' : '#0F1626';
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', bg);
    if (IS_NATIVE && N.setChrome) N.setChrome(bg, resolved === 'cream');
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
      toast('설정에서 서버 주소를 먼저 넣어 주세요');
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
      toast('설정에서 서버 주소를 먼저 넣어 주세요');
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
  function lampEls(who) {
    var isMe = who === 'me';
    return {
      lamp: $(isMe ? 'lampMe' : 'lampOther'),
      orb: $(isMe ? 'orbMe' : 'orbOther'),
      name: $(isMe ? 'nameMe' : 'nameOther'),
      pill: $(isMe ? 'pillMe' : 'pillOther'),
      status: $(isMe ? 'statusMe' : 'statusOther'),
      time: $(isMe ? 'timeMe' : 'timeOther'),
      note: $(isMe ? 'noteMe' : 'noteOther'),
      hint: $(isMe ? 'hintMe' : 'hintOther'),
      icon: $(isMe ? 'iconMe' : 'iconOther')
    };
  }

  function getNoteToday(who) {
    var n = S.notes && S.notes[who];
    if (n && n.date === S.date && n.text) return n.text;
    return '';
  }

  function renderLamp(who) {
    var e = lampEls(who);
    var isMe = who === 'me';
    var rec = (S.history[who] || {})[S.date];
    var note = getNoteToday(who);
    var lastTs = (S.lastTs && S.lastTs[who]) || 0;

    e.name.textContent = isMe ? S.nameMe : S.nameOther;

    if (rec) {
      var p = PALETTE[(rec.c >= 0 && rec.c < PALETTE.length) ? rec.c : S.todayColorIdx];
      e.lamp.classList.add('is-on');
      e.lamp.style.background = 'linear-gradient(155deg, ' + p.hex + ' 0%, ' + p.dark + ' 100%)';
      e.lamp.style.boxShadow = 'inset 0 1px 0 rgba(255,255,255,0.30), 0 18px 40px ' + hexToRgba(p.dark, 0.55);
      e.pill.textContent = '오늘 확인';
      e.status.textContent = '오늘 안부 완료!';
      e.time.textContent = rec.hm + ' 확인 · ' + p.name;
      e.note.textContent = note ? '“' + note + '”' : p.desc;
      e.hint.textContent = '누르면 색 변경';
      e.icon.innerHTML = SVG_CHECK;
    } else {
      e.lamp.classList.remove('is-on');
      e.lamp.style.background = '';
      e.lamp.style.boxShadow = '';
      e.pill.textContent = '대기 중';
      e.status.textContent = '아직 안 눌렀어요';
      if (lastTs) e.time.textContent = '마지막 확인: ' + formatAgo(lastTs);
      else e.time.textContent = isMe ? '오늘 1번 톡 눌러 주세요' : '오늘 아직 확인 전이에요';
      e.note.textContent = note ? '“' + note + '”' : (isMe ? '한마디를 골라 남길 수 있어요' : '오늘 한 번 톡 눌러 주세요');
      e.hint.textContent = '안부 누르기';
      e.icon.innerHTML = SVG_HEART;
    }
    e.lamp.setAttribute('aria-pressed', rec ? 'true' : 'false');
  }

  function renderBondBar() {
    var meRec = (S.history.me || {})[S.date];
    var otherRec = (S.history.other || {})[S.date];
    var p = PALETTE[S.todayColorIdx] || PALETTE[0];

    var bar = $('bondBar'), dot = $('bondDot'), text = $('bondText'), sub = $('bondSub'), chip = $('todayColorChip');
    chip.textContent = p.name;

    bar.classList.remove('is-lit');
    if (meRec && otherRec) {
      bar.classList.add('is-lit');
      bar.style.background = 'linear-gradient(120deg, ' + p.dark + ' 0%, ' + p.hex + ' 100%)';
      bar.style.borderColor = 'rgba(255,255,255,0.34)';
      dot.style.background = '#FFFFFF';
      dot.style.boxShadow = '0 0 12px rgba(255,255,255,0.9)';
      text.textContent = '오늘 두 사람 모두 무사히 확인했어요';
      sub.textContent = S.nameMe + ' ' + meRec.hm + ' · ' + S.nameOther + ' ' + otherRec.hm;
    } else if (meRec || otherRec) {
      var whoDone = meRec ? S.nameMe : S.nameOther;
      var whoWait = meRec ? S.nameOther : S.nameMe;
      bar.classList.add('is-lit');
      bar.style.background = 'linear-gradient(120deg, ' + p.dark + ' 0%, ' + p.dark + ' 100%)';
      bar.style.borderColor = p.hex;
      dot.style.background = p.hex;
      dot.style.boxShadow = '0 0 10px ' + hexToRgba(p.hex, 0.9);
      text.textContent = whoDone + ' 님이 오늘 색을 켰어요';
      sub.textContent = whoWait + ' 님도 누르면 둘 다 ' + p.name + ' 색으로 이어져요';
    } else {
      bar.style.background = '';
      bar.style.borderColor = '';
      dot.style.background = '';
      dot.style.boxShadow = '';
      text.textContent = '오늘의 첫 안부를 눌러 주세요';
      sub.textContent = '누르면 두 사람 화면이 ‘' + p.name + '’ 색으로 함께 물들어요';
    }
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
        text.textContent = S.nameOther + ' 확인이 ' + formatAgo(otherLast) + '이에요. 설정에 전화번호를 넣으면 여기서 바로 전화를 걸 수 있어요.';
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
      line.textContent = '서버 주소 없이도 이 폰에서 두 무드등을 눌러 바로 체험할 수 있어요.';
    }
  }

  function render() {
    if (!S) return;
    var now = new Date();
    $('todayLine').textContent = now.getFullYear() + '년 ' + (now.getMonth() + 1) + '월 ' + now.getDate() + '일 (' + DOW[now.getDay()] + ')';

    renderLamp('me');
    renderLamp('other');
    renderBondBar();
    renderAlert();
    renderQuick();
    renderPalette();
    renderHistory();
    renderPair();
  }

  /* ============ 동작 ============ */
  function playWave(who) {
    var orb = $(who === 'me' ? 'orbMe' : 'orbOther');
    var lamp = $(who === 'me' ? 'lampMe' : 'lampOther');
    lamp.classList.remove('pulse');
    void lamp.offsetWidth;
    lamp.classList.add('pulse');
    setTimeout(function () { lamp.classList.remove('pulse'); }, 380);
    var w = document.createElement('span');
    w.className = 'orb-wave';
    orb.appendChild(w);
    setTimeout(function () { if (w.parentNode) w.parentNode.removeChild(w); }, 700);
  }

  function checkIn(who) {
    if (who === 'other' && isPaired()) {
      toast(S.nameOther + ' 님의 안부는 상대방 폰에서 눌러요. 이 폰은 내 안부를 눌러 주세요!');
      return;
    }
    var alreadyToday = !!(S.history && S.history.me && S.history.me[S.date]);
    S = Backend.checkIn(who);
    // 짝과 연결된 상태에서 같은 날 다시 누르면(색 돌리기) 그 색을 서버로 먼저 보낸다
    if (isPaired() && who === 'me' && alreadyToday) sync.pendingColor = S.todayColorIdx;
    playWave('me');
    playWave('other');
    vibrate(14);
    render();
    var nameWho = who === 'me' ? S.nameMe : S.nameOther;
    var p = PALETTE[S.todayColorIdx];
    toast(nameWho + ' · ' + p.name + ' 색으로 안부가 켜졌어요!');
    requestSync(200);
  }

  function setSharedColor(idx) {
    if (idx < 0 || idx >= PALETTE.length) return;
    S = Backend.setColor(idx);
    // 짝과 연결된 상태에서는 고른 색이 다음 동기화에 서버 예전 색으로 덮이지 않게 먼저 올린다
    if (isPaired()) sync.pendingColor = idx;
    playWave('me');
    playWave('other');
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
    if (!phone) { openSettings(); toast('설정에서 상대방 전화번호를 넣어 주세요'); return; }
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
    var text = '오늘도 안녕 — 우리 둘의 초대 코드: ' + S.pairCode + '\n앱에서 이 코드를 넣으면 오늘의 안부 색이 함께 이어져요.';
    if (IS_NATIVE && N.shareText) { N.shareText(text); return; }
    if (navigator.share) {
      try {
        navigator.share({ title: '오늘도 안녕 · 초대 코드', text: text }).catch(function () {});
        return;
      } catch (e) {}
    }
    copyText(S.pairCode);
  }

  /* ============ 설정 시트 ============ */
  function openSettings() {
    settingsOpen = true;
    pendingTheme = S.theme || 'auto';
    $('inputNameMe').value = S.nameMe;
    $('inputNameOther').value = S.nameOther;
    $('inputPhoneOther').value = S.phoneOther || '';
    $('inputServerUrl').value = S.serverUrl || '';
    $('toggleDynamicIcon').checked = !!S.dynamicIcon;
    $('toggleReminder').checked = !!S.reminder;
    syncThemeButtons();
    refreshNotifPerm();
    refreshGuide();
    var sc = document.querySelector('#settingsSheet .sheet-scroll');
    if (sc) sc.scrollTop = 0;
    $('settingsBackdrop').classList.add('open');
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
    if (revertTheme) applyTheme(S.theme);
  }

  function saveSettings() {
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
    applyTheme(S.theme);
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
    $('lampMe').addEventListener('click', function () { checkIn('me'); });
    $('lampOther').addEventListener('click', function () { checkIn('other'); });

    $('tabMe').addEventListener('click', function () { activeWho = 'me'; renderQuick(); });
    $('tabOther').addEventListener('click', function () { activeWho = 'other'; renderQuick(); });

    $('alertCallBtn').addEventListener('click', dialOther);

    $('openSettingsBtn').addEventListener('click', openSettings);
    $('cancelSettingsBtn').addEventListener('click', function () { closeSettings(true); });
    $('saveSettingsBtn').addEventListener('click', saveSettings);
    $('settingsBackdrop').addEventListener('click', function (ev) {
      if (ev.target === $('settingsBackdrop')) closeSettings(true);
    });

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
      if (this.checked) toast('저장하면 오늘 안부 색으로 앱 아이콘이 바뀌어요');
    });
  }

  /* ============ 네이티브에서 부르는 훅 ============ */
  window.__setInsets = function (top, bottom) {
    document.documentElement.style.setProperty('--safe-t', (top || 0) + 'px');
    document.documentElement.style.setProperty('--safe-b', (bottom || 0) + 'px');
  };

  window.__handleBack = function () {
    if (settingsOpen) { closeSettings(true); return true; }
    return false;
  };

  window.__reloadFromNative = function () {
    S = Backend.load();
    applyTheme(S.theme);
    render();
    requestSync(80);
    toast('오늘 안부가 켜졌어요!');
  };

  window.__onResumeFromNative = function () {
    if (!S) return;
    S = Backend.load();
    applyTheme(S.theme);
    render();
    requestSync(80);
  };

  /* ============ 시작 ============ */
  function init() {
    S = Backend.load();
    applyTheme(S.theme);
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
      if (!document.hidden && isPaired() && !sync.busy) syncNow();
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
