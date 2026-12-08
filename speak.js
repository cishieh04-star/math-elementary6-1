/* =====================================================================
   speak.js － 共用朗讀程式（所有遊戲與刊物共用）
   版本：1.6（2026-12-08）

   在網頁 <head> 裡加一行即可使用：
     <script src="../js/speak.js"></script>
   （路徑依網頁所在的資料夾調整）

   1.2 起：舊遊戲「只要加這一行」就會自動接手原本的朗讀（不用改遊戲程式）。
   英文等非中文的朗讀會照原樣交給手機，不受影響。

   可選設定（放在上面那一行「之前」）：
     <script>window.SPEAK_CONFIG = { helpButton: false };</script>
       helpButton : 「🔇 沒聲音？」浮動按鈕。預設：還沒成功唸出聲音前顯示，唸成功就自動藏起來；
                    true＝一直顯示，false＝不顯示
       redirect   : 是否自動轉到 Chrome／Safari（預設 true）
       bridge     : 是否自動接手遊戲原本的朗讀（預設 true）
       english    : 文中的英文改用英文聲音唸（預設 false；1.4 起）
       voice      : 'google' ＝ 優先使用 Google 的聲音（有的話）；沒有或唸不出來時，自動換別的聲音（1.5 起）
       audio      : 事先錄好的聲音檔資料夾，例如 'audio/thermos-clean/'（1.6 起）
                    裡面要有 list.json；每一段 .rd 文字對應一個 mp3。文字改過的段落，或聲音檔播不出來時，自動改用手機朗讀
                    也可以在單一項目加 en:true，例如 Speak.play([{text, en:true}])

   遊戲常用：
     Speak.say('文字')                  唸一段話（會先停掉前一段），回傳 Promise
     Speak.say('文字').then(() => …)    唸完後再做事
     Speak.stop()                       停止
     Speak.setFixes([['量長度','涼長度']]) 破音字修正（唸之前把左邊換成右邊）
   刊物常用：
     Speak.play([{text, el}, …], 起始位置, {onItem, onDone})
     Speak.pause() / Speak.resume() / Speak.isPlaying() / Speak.isPaused()
     Speak.setRate(0.9) / Speak.setVolume(0.9)
     Speak.onVoices(fn) / Speak.setVoice(index)
     Speak.onStatus(fn) / Speak.onChange(fn) / Speak.showHelp()
   ===================================================================== */
(function (global) {
  'use strict';

  var cfg = global.SPEAK_CONFIG || {};
  var ua = navigator.userAgent || '';
  var isAndroid = /Android/i.test(ua);
  var isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isLine = /\bLine\//i.test(ua);
  var isFB = /FBAN|FBAV|FB_IAB|Instagram/i.test(ua);
  var isSamsungBrowser = /SamsungBrowser/i.test(ua);
  var isSamsung = /SAMSUNG|SM-[A-Z0-9]/i.test(ua);
  var isInApp = isLine || isFB;

  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function addParam(url, kv) {
    var h = '', i = url.indexOf('#');
    if (i >= 0) { h = url.slice(i); url = url.slice(0, i); }
    return url + (url.indexOf('?') < 0 ? '?' : '&') + kv + h;
  }
  function chromeIntent() {
    var u = location.href.replace(/#.*$/, '');
    var back = encodeURIComponent(addParam(u, 'stay=1'));
    return 'intent://' + u.replace(/^https?:\/\//, '') +
      '#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=' + back + ';end';
  }

  /* ---------- 1. 自動轉到 Chrome／Safari ---------- */
  (function autoRedirect() {
    if (cfg.redirect === false || /[?&]stay=1/.test(location.search)) return;
    // LINE（iPhone 與 Android 都適用）：用 LINE 官方參數，改用手機的瀏覽器開啟
    if (isLine && !/openExternalBrowser=1/.test(location.search)) {
      location.replace(addParam(location.href, 'openExternalBrowser=1'));
      return;
    }
    // Android 的三星瀏覽器、Facebook／Instagram 內建瀏覽器：嘗試轉到 Chrome（每次開啟只試一次）
    if (isAndroid && (isSamsungBrowser || isFB) && location.protocol === 'https:' && !ss('speakRedirect')) {
      ss('speakRedirect', '1');
      location.href = chromeIntent();
    }
  })();

  var synth = ('speechSynthesis' in global) ? global.speechSynthesis : null;

  /* ---------- 2. 文字整理：去掉會唸出怪聲的符號 ---------- */
  var fixes = [];
  function clean(t) {
    t = String(t || '');
    for (var i = 0; i < fixes.length; i++) t = t.split(fixes[i][0]).join(fixes[i][1]);
    try { t = t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, ''); } catch (e) {}
    return t
      .replace(/c\.c\./gi, '西西')
      .replace(/(\d+(?:\.\d+)?)\s*%/g, '百分之$1')
      .replace(/[～~]/g, '到')
      .replace(/[「」『』《》【】"“”'‘’]/g, '')
      .replace(/[（(]/g, '，').replace(/[）)]/g, '，')
      .replace(/[＋+]/g, '加')
      .replace(/[✓✗✔✘×＊*#_=<>|\/\\^`•・]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/[，、\s]*([，。！？；：])[，、\s]*/g, '$1')
      .replace(/^[，。、；：\s]+/, '')
      .trim();
  }
  function lite(t) {
    t = String(t || '');
    try { t = t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, ''); } catch (e) {}
    return t.replace(/\s+/g, ' ').trim();
  }
  function split(t) {
    var out = [];
    t.replace(/([。！？；])/g, '$1\n').split('\n').forEach(function (s) {
      s = s.trim(); if (!s) return;
      while (s.length > 48) {                       // 太長的句子切開，避免唸到一半中斷
        var cut = s.lastIndexOf('，', 46); if (cut < 10) cut = 46;
        out.push(s.slice(0, cut + 1)); s = s.slice(cut + 1).trim();
      }
      if (s.replace(/[，。！？；：\s]/g, '').length) out.push(s);
    });
    return out;
  }

  /* ---------- 3. 挑聲音：自然好聽優先，不能用就自動換 ---------- */
  var zhVoices = [], voice = null, chosen = ls('speakVoice') || '', userChose = !!chosen;
  var cands = [], candIdx = 0, voiceListeners = [];
  var enVoice = null, enOK = true;                     // 英文聲音（1.4）
  var preferGoogle = /google/i.test(cfg.voice || '');   // 1.5：優先用 Google 的聲音
  function nl(l) { return String(l || '').replace(/_/g, '-'); }
  function score(v) {
    var l = nl(v.lang), n = v.name || '', s = 0;
    if (/TW/i.test(l)) s += 50; else if (/CN|Hans|cmn/i.test(l)) s += 20;
    if (/Natural|Neural|Online/i.test(n)) s += 45;
    if (/Google/i.test(n)) s += preferGoogle ? 300 : 30;
    if (/Mei-?Jia|美佳|Premium|Enhanced|Siri|進階|高品質/i.test(n)) s += 40;
    if (/Hanhan|Yating|Zhiwei|Desktop|eSpeak/i.test(n)) s -= 30;
    return s;
  }
  function label(v) {
    var n = (v.name || '').replace(/Microsoft\s*/i, '').replace(/\s*\(Natural\)|\s*Online/ig, '').replace(/\s*-\s*Chinese.*$/i, '').trim();
    if (!/臺灣|台灣|Taiwan|大陸|中國|China/i.test(v.name)) n += /TW/i.test(nl(v.lang)) ? '（台灣）' : /CN/i.test(nl(v.lang)) ? '（大陸）' : '';
    return n;
  }
  // 英文聲音：挑自然好聽的美式或英式女聲，避開怪聲音
  function enScore(v) {
    var l = nl(v.lang), n = v.name || '', s = 0;
    if (/US/i.test(l)) s += 30; else if (/GB|AU|CA|IE|NZ/i.test(l)) s += 20;
    if (/Natural|Neural|Online/i.test(n)) s += 45;
    if (/Google/i.test(n)) s += preferGoogle ? 300 : 30;
    if (/Samantha|Ava|Allison|Susan|Karen|Moira|Tessa|Serena|Aria|Jenny|Zira|Premium|Enhanced|Siri/i.test(n)) s += 40;
    if (/Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Junior|Ralph|Kathy|Grandma|Grandpa|Rocko|Shelley|Flo|Eddy|Reed|Sandy/i.test(n)) s -= 100;
    if (/eSpeak|Desktop/i.test(n)) s -= 30;
    return s;
  }
  function pickEn(vs) {
    var en = vs.filter(function (v) { return /^en/i.test(nl(v.lang)); }).sort(function (a, b) { return enScore(b) - enScore(a); });
    return (en[0] && enScore(en[0]) > -50) ? en[0] : null;
  }
  // 把一句話切成「中文段」與「英文段」
  function splitEn(t) {
    var out = [], re = /[A-Za-z][A-Za-z0-9'\-\. ]*[A-Za-z0-9]|[A-Za-z]/g, last = 0, m;
    function zh(x) {
      if (!x) return;
      if (!x.replace(/[，。！？；：、,.!?;:\s]/g, '').length) { if (out.length && !out[out.length - 1].en) out[out.length - 1].t += x.trim(); return; }
      out.push({ t: x.trim(), en: false });
    }
    while ((m = re.exec(t))) {
      // 只有一、兩個大寫字母（例如 A、B、AB、A B）時，英文聲音常會唸成「capital A」，所以留給中文聲音唸
      if (/^([A-Z][\s.]*){1,2}$/.test(m[0].trim())) continue;
      zh(t.slice(last, m.index)); out.push({ t: m[0].trim(), en: true }); last = m.index + m[0].length;
    }
    zh(t.slice(last));
    return out.filter(function (o) { return o.t; });
  }
  function buildCands() {
    var others = zhVoices.filter(function (v) { return v !== voice; });
    var gFirst = preferGoogle && voice && /Google/i.test(voice.name || '');
    if (isAndroid && !userChose && !gFirst) cands = [null].concat(voice ? [voice] : [], others);   // Android 先用手機預設，最穩定
    else if (isAndroid && gFirst) cands = [voice, null].concat(others);   // 有 Google 聲音就先用；唸不出來時改用手機預設
    else cands = (voice ? [voice] : []).concat(others, [null]);
    candIdx = 0;
  }
  function loadVoices() {
    if (!synth) return;
    var vs = synth.getVoices() || [];
    zhVoices = vs.filter(function (v) { var l = nl(v.lang); return /^(zh|cmn)/i.test(l) && !/HK|yue/i.test(l); })
                 .sort(function (a, b) { return score(b) - score(a); });
    enVoice = pickEn(vs);
    voice = null;
    for (var i = 0; i < zhVoices.length; i++) if (zhVoices[i].name === chosen) voice = zhVoices[i];
    if (!voice) voice = zhVoices[0] || null;
    buildCands();
    var list = zhVoices.map(function (v, i) { return { index: i, label: label(v), selected: v === voice }; });
    voiceListeners.forEach(function (fn) { try { fn(list); } catch (e) {} });
  }
  if (synth) {
    try { synth.cancel(); } catch (e) {}
    loadVoices();
    if ('onvoiceschanged' in synth) synth.onvoiceschanged = loadVoices;
  }

  /* ---------- 4. 朗讀引擎 ---------- */
  var rate = 0.9, vol = 0.9;
  var chunks = [], ci = 0, playing = false, paused = false, token = 0;
  var keep = [], errCount = 0, retry = 0, watchdog = null, opts = {}, lastItem = -1;
  var statusFns = [], changeFns = [];
  function status(t) { statusFns.forEach(function (fn) { try { fn(t); } catch (e) {} }); }
  function changed() { changeFns.forEach(function (fn) { try { fn(); } catch (e) {} }); }
  function curVoice() { return cands.length ? cands[Math.min(candIdx, cands.length - 1)] : null; }
  function nextVoice() { if (candIdx < cands.length - 1) { candIdx++; return true; } return false; }

  function speakNext() {
    if (!playing) return;
    if (ci >= chunks.length) { finish(); return; }
    var c = chunks[ci], my = ++token, t = c.t;
    if (c.item !== lastItem) { lastItem = c.item; if (opts.onItem) try { opts.onItem(c.src, c.item); } catch (e) {} }
    status('正在朗讀：' + t);
    var isEn = !!(c.en && enVoice && enOK);
    var v = isEn ? enVoice : curVoice(), u = new SpeechSynthesisUtterance(t);
    u.lang = v ? nl(v.lang) : 'zh-TW';
    if (v) u.voice = v;
    u.rate = c.src.rate || rate; u.pitch = 1; u.volume = (c.src.volume != null && c.src.volume < vol) ? c.src.volume : vol;
    keep.push(u); if (keep.length > 5) keep.shift();        // 避免 Android 把語句回收，唸一句就停
    var started = false, t0 = 0;
    function again() { if (my !== token || !playing) return; token++; try { synth.cancel(); } catch (e) {} setTimeout(speakNext, 250); }
    u.onstart = function () { started = true; errCount = 0; retry = 0; clearTimeout(watchdog); };
    u.onend = function () {
      clearTimeout(watchdog);
      if (my !== token || !playing) return;
      var dur = Date.now() - t0, n = t.replace(/[，。！？；：、\s]/g, '').length;
      if (isEn && n >= 4 && dur < Math.min(500, n * 40)) { enOK = false; again(); return; }   // 英文聲音不能用：改用中文聲音唸
      if (!isEn && n >= 4 && dur < Math.min(700, n * 60)) {          // 一瞬間就「唸完」＝其實沒聲音
        errCount++;
        if (nextVoice()) { status('正在換一個聲音試試看…'); again(); return; }
        if (errCount >= 2) { fail(); return; }
      } else { errCount = 0; working(); }
      ci++; setTimeout(speakNext, c.join ? 40 : 180);
    };
    u.onerror = function (e) {
      clearTimeout(watchdog);
      var err = e && e.error;
      if (my !== token || err === 'interrupted' || err === 'canceled') return;
      if (err === 'not-allowed') { stop(); status('請再按一次朗讀按鈕'); return; }
      if (isEn) { enOK = false; again(); return; }
      errCount++;
      if (nextVoice()) { again(); return; }
      fail();
    };
    try { if (synth.paused) synth.resume(); } catch (e) {}
    t0 = Date.now();
    synth.speak(u);
    watchdog = setTimeout(function () {                    // 5 秒都沒開始：重試 → 換聲音 → 顯示說明
      if (started || synth.speaking || my !== token || !playing) return;
      if (isEn) { enOK = false; again(); return; }
      retry++;
      if (retry === 1) again();
      else if (nextVoice()) again();
      else fail();
    }, 5000);
  }
  function finish() {
    aMode = false;
    playing = false; paused = false; token++; clearTimeout(watchdog);
    changed(); status('');
    var d = opts.onDone; opts = {}; if (d) try { d(); } catch (e) {}
  }
  function fail() {
    token++; playing = false; paused = false; clearTimeout(watchdog);
    try { synth.cancel(); } catch (e) {}
    changed(); status('沒有聲音？請按「🔇 沒聲音？」看解決方法');
    var f = opts.onFail; opts = {}; if (f) try { f(); } catch (e) {}
    autoHelp();
  }
  /* ---------- 1.6：播放事先錄好的聲音檔（例如 Google WaveNet） ---------- */
  var audioMap = null, audioBroken = false, aMode = false, aList = [], aIdx = 0, aud = null, aTok = 0;
  if (cfg.audio) {
    try {
      fetch(cfg.audio + 'list.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) { if (j && j.files) audioMap = j; }).catch(function () {});
    } catch (e) {}
  }
  function hashText(t) {
    t = String(t || '').replace(/\s+/g, '');
    var h = 5381; for (var i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }
  function audioFile(it) {
    if (!audioMap || audioBroken || !it || !it.el) return null;
    var all = document.querySelectorAll(cfg.audioSelector || '.rd');
    var k = Array.prototype.indexOf.call(all, it.el);
    if (k < 0 || !audioMap.files[k]) return null;
    if (audioMap.hash && audioMap.hash[k] && audioMap.hash[k] !== hashText(it.text)) return null;   // 文字改過了：改用手機朗讀
    return cfg.audio + audioMap.files[k];
  }
  function audNext() {
    if (!playing || !aMode) return;
    if (aIdx >= aList.length) { aMode = false; finish(); return; }
    var it = aList[aIdx], f = audioFile(it), my = ++aTok;
    if (!f) { aMode = false; playing = false; play(aList, aIdx, opts, true); return; }   // 這一段沒有聲音檔：接著用手機朗讀
    if (opts.onItem) try { opts.onItem(it, aIdx); } catch (e) {}
    status('正在朗讀：' + String(it.text || '').slice(0, 30));
    if (!aud) { aud = new Audio(); aud.preload = 'auto'; }
    aud.onended = function () { if (my !== aTok || !aMode || !playing) return; aIdx++; setTimeout(audNext, 250); };
    aud.onerror = function () { if (my !== aTok || !aMode) return; audioBroken = true; aMode = false; playing = false; play(aList, aIdx, opts, true); };
    aud.src = f; aud.playbackRate = rate / 0.9; aud.volume = vol;
    var pr = aud.play();
    if (pr && pr.catch) pr.catch(function (e) {
      if (my !== aTok || !aMode) return;
      if (e && e.name === 'NotAllowedError') { aMode = false; playing = false; paused = false; changed(); status('請再按一次朗讀按鈕'); return; }
      audioBroken = true; aMode = false; playing = false; play(aList, aIdx, opts, true);
    });
    working();
  }
  function playAudio(items, startIndex, o) {
    var prev = opts; opts = o || {};
    if (prev && prev !== opts && prev.onDone && prev._say) try { prev.onDone(); } catch (e) {}
    token++; clearTimeout(watchdog); try { if (synth) synth.cancel(); } catch (e) {}
    aList = items; aIdx = startIndex || 0; aMode = true; playing = true; paused = false; changed();
    audNext();                                            // 在按下的當下直接開始（iPhone 需要）
  }

  function play(items, startIndex, o, noAudio) {
    if (!noAudio && audioMap && !audioBroken && items && items.length && audioFile(items[startIndex || 0])) { playAudio(items, startIndex, o); return; }
    aMode = false; aTok++; if (aud) try { aud.pause(); } catch (e) {}
    if (!synth) { autoHelp(); var nf = (o || {}).onFail || (o || {}).onDone; if (nf) try { nf(); } catch (e) {} return; }
    if (!zhVoices.length) loadVoices();
    if (!cands.length) buildCands();
    var prev = opts; opts = o || {};
    if (prev && prev !== opts && prev.onDone && prev._say) try { prev.onDone(); } catch (e) {}
    chunks = []; lastItem = -1;
    (items || []).forEach(function (it, i) {
      var src = (typeof it === 'string') ? { text: it } : it;
      var txt = src.raw ? lite(src.text) : clean(src.text);
      var useEn = (cfg.english || src.en) && src.en !== false && enVoice && enOK;
      split(txt).forEach(function (t) {
        if (!useEn || !/[A-Za-z]/.test(t)) { chunks.push({ t: t, item: i, src: src }); return; }
        var seg = splitEn(t);
        seg.forEach(function (g, k) { chunks.push({ t: g.t, item: i, src: src, en: g.en, join: k < seg.length - 1 }); });
      });
    });
    ci = 0;
    for (var k = 0; k < chunks.length; k++) if (chunks[k].item >= (startIndex || 0)) { ci = k; break; }
    token++; clearTimeout(watchdog); errCount = 0; retry = 0;
    playing = true; paused = false; changed();
    try { synth.cancel(); } catch (e) {}
    speakNext();                                          // 在按下的當下直接開始（Android／iPhone 需要）
  }
  function say(text, o) {
    return new Promise(function (resolve) {
      o = o || {};
      play([text], 0, { _say: true, onItem: o.onItem, onDone: function () { resolve(); if (o.onDone) o.onDone(); }, onFail: function () { resolve(); } });
    });
  }
  function stop() {
    token++; clearTimeout(watchdog);
    aMode = false; aTok++; if (aud) try { aud.pause(); } catch (e) {}
    var wasSay = opts._say ? opts.onDone : null;
    playing = false; paused = false; opts = wasSay ? {} : opts;
    try { if (synth) synth.cancel(); } catch (e) {}
    changed(); status('');
    if (wasSay) try { wasSay(); } catch (e) {}
  }
  function pause() {
    if (!playing) return;
    if (aMode) { playing = false; paused = true; try { aud.pause(); } catch (e) {} changed(); status('已暫停，按「繼續」接著唸'); return; }
    playing = false; paused = true; token++; clearTimeout(watchdog);
    try { synth.cancel(); } catch (e) {}
    changed(); status('已暫停，按「繼續」接著唸');
  }
  function resume() {
    if (!paused) return;
    if (aMode) { playing = true; paused = false; changed(); var pr = aud.play(); if (pr && pr.catch) pr.catch(function () { audNext(); }); return; }
    token++; playing = true; paused = false; errCount = 0; retry = 0; changed();
    try { synth.cancel(); } catch (e) {}
    speakNext();                                          // 從暫停的那一句重新唸
  }

  // iPhone：第一次點畫面時「解鎖」朗讀，之後遊戲自動唸題目才會有聲音
  var unlocked = false;
  function unlock() {
    if (unlocked || !synth) return; unlocked = true;
    try { var u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); } catch (e) {}
  }
  document.addEventListener('touchend', unlock, true);
  document.addEventListener('click', unlock, true);

  // 切到別的 App 時暫停，避免背景殘留怪聲
  document.addEventListener('visibilitychange', function () { if (document.hidden && playing) { if (opts._say) stop(); else pause(); } });
  global.addEventListener('pagehide', function () { try { if (synth) synth.cancel(); } catch (e) {} });

  /* ---------- 5. 「沒聲音？」說明視窗與提示 ---------- */
  var helpBuilt = false;
  function buildHelp() {
    if (helpBuilt || !document.body) return; helpBuilt = true;
    var css = document.createElement('style');
    css.textContent =
      '#spkModal{display:none;position:fixed;inset:0;background:rgba(20,40,46,.6);z-index:2147483000;overflow-y:auto;padding:20px 12px 40px;font-size:19px;line-height:1.8;color:#22313a;font-family:"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif}' +
      '#spkModal.show{display:block}' +
      '#spkModal .box{background:#fff;border-radius:24px;max-width:640px;margin:0 auto;padding:22px 20px;box-shadow:0 20px 50px rgba(0,0,0,.3);text-align:left}' +
      '#spkModal h2{margin:0 0 8px;color:#b4432c;font-size:1.35em;line-height:1.4}' +
      '#spkModal h3{margin:18px 0 4px;font-size:1.08em;color:#1f6f78}' +
      '#spkModal ol{margin:4px 0;padding-left:1.4em}#spkModal li{margin:4px 0}' +
      '#spkModal .hl{background:#fff4dc;border-radius:14px;padding:10px 14px;margin:8px 0}' +
      '#spkModal .tag{display:inline-block;background:#e2674f;color:#fff;border-radius:8px;padding:0 8px;font-size:.75em;margin-left:6px;vertical-align:middle}' +
      '#spkModal .go{display:block;text-align:center;margin:10px 0;background:#1a73e8;color:#fff;border-radius:16px;padding:12px;font-weight:700;text-decoration:none}' +
      '#spkModal .close{display:block;width:100%;margin-top:18px;background:#1f6f78;color:#fff;border:none;border-radius:16px;padding:14px;font-size:1.05em;font-weight:700;font-family:inherit;cursor:pointer}' +
      '#spkFab{position:fixed;left:8px;bottom:8px;z-index:2147482000;background:rgba(226,103,79,.92);color:#fff;border:none;border-radius:30px;padding:7px 12px;font-size:14px;font-weight:700;box-shadow:0 4px 12px rgba(0,0,0,.25);cursor:pointer;font-family:inherit}' +
      '#spkBar{position:sticky;top:0;z-index:2147482500;background:#b4432c;color:#fff;padding:10px 14px;text-align:center;font-size:17px;line-height:1.6;font-family:inherit}' +
      '#spkBar a,#spkBar button{display:inline-block;margin:6px 4px 0;background:#fff;color:#b4432c;border:none;border-radius:30px;padding:7px 16px;font-weight:700;text-decoration:none;font-size:1em;font-family:inherit;cursor:pointer}';
    document.head.appendChild(css);

    var samsung =
      '<div id="spkSam"><h3>📱 三星手機' + (isSamsung ? '<span class="tag">您的手機</span>' : '') + '</h3>' +
      '<div>三星預設的朗讀引擎常常沒有中文語音，請換成 Google：</div><ol>' +
      '<li>打開手機「<b>設定</b>」→「<b>一般管理</b>」→「<b>文字轉語音</b>」<br><small>（有些機型在「協助工具」裡）</small></li>' +
      '<li>點「<b>偏好引擎</b>」，改選「<b>Google 語音服務</b>」</li>' +
      '<li>點旁邊的<b>齒輪</b> →「<b>安裝語音資料</b>」→ 下載「<b>中文（台灣）</b>」</li>' +
      '<li>回上一頁按「<b>播放</b>」試聽，有聲音就完成了</li>' +
      '<li>請用 <b>Chrome</b> 開啟本頁，不要用「三星網際網路」</li></ol></div>';
    var android =
      '<h3>🤖 Android 手機</h3><ol>' +
      '<li>「設定」→ 搜尋「<b>文字轉語音</b>」</li>' +
      '<li>引擎選「<b>Google 語音服務</b>」，並下載「<b>中文（台灣）</b>」語音</li>' +
      '<li>用 <b>Chrome</b> 開啟本頁</li></ol>';
    var ios =
      '<h3>🍎 iPhone／iPad</h3><ol>' +
      '<li>把側邊的<b>靜音開關</b>撥回有聲（看不到橘色）</li>' +
      '<li>用 <b>Safari</b> 開啟本頁</li>' +
      '<li>還是沒聲音：「設定」→「輔助使用」→「朗讀內容」→「聲音」→「中文（台灣）」，下載「美佳」</li></ol>';
    var line =
      '<h3>💬 從 LINE、Facebook 打開</h3><ol>' +
      '<li>App 裡面的瀏覽器常常不能朗讀</li>' +
      '<li>點右上角「<b>⋮</b>」或「<b>⋯</b>」，選「<b>用預設瀏覽器開啟</b>」或「<b>用 Safari／Chrome 開啟</b>」</li></ol>';
    var nice =
      '<h3>🗣️ 聲音不好聽、太吵</h3><ol>' +
      '<li>如果畫面上有「<b>聲音</b>」選單，可以換一個聲音</li>' +
      '<li>如果有「<b>音量</b>」滑桿，可以調小聲</li></ol>';
    var order = isIOS ? [ios, line, android, samsung] : isSamsung ? [samsung, android, line, ios] : [android, samsung, line, ios];
    var m = document.createElement('div');
    m.id = 'spkModal';
    m.innerHTML = '<div class="box"><h2>🔇 朗讀沒有聲音怎麼辦？</h2>' +
      '<div class="hl">先確認：按手機側邊的<b>音量鍵往上</b>，把「<b>媒體音量</b>」調大（不是鈴聲音量），也確認手機不是靜音。</div>' +
      ((isAndroid && (isSamsungBrowser || isInApp) && location.protocol === 'https:') ? '<a class="go" href="' + chromeIntent() + '">👉 按這裡用 Chrome 開啟</a>' : '') +
      order.join('') + nice +
      '<button class="close" type="button">我知道了，關閉</button></div>';
    m.addEventListener('click', function (e) { if (e.target === m || (e.target.className === 'close')) hideHelp(); });
    document.body.appendChild(m);

    if (cfg.helpButton !== false && !(isWorking && cfg.helpButton !== true)) {
      var b = document.createElement('button');
      b.id = 'spkFab'; b.type = 'button'; b.textContent = '🔇 沒聲音？';
      b.onclick = showHelp; document.body.appendChild(b);
    }
    // 仍然在三星瀏覽器或 App 內建瀏覽器裡（自動轉換沒成功）：頂端顯示提醒
    if (isSamsungBrowser || isInApp || !synth) {
      var bar = document.createElement('div');
      bar.id = 'spkBar';
      bar.innerHTML = (!synth ? '這個瀏覽器不能朗讀。' : isSamsungBrowser ? '您正在使用三星瀏覽器，朗讀可能沒有聲音。' : '您正在 App 內建的瀏覽器裡，朗讀可能沒有聲音。') + '<br>' +
        ((isAndroid && location.protocol === 'https:') ? '<a href="' + chromeIntent() + '">用 Chrome 開啟</a>' : '') +
        '<button type="button">沒聲音怎麼辦</button>';
      bar.querySelector('button').onclick = showHelp;
      document.body.insertBefore(bar, document.body.firstChild);
    }
  }
  var autoShown = false, isWorking = false;
  function working() { if (isWorking) return; isWorking = true; if (cfg.helpButton !== true) { var f = document.getElementById('spkFab'); if (f) f.style.display = 'none'; } }
  function autoHelp() { if (autoShown) return; autoShown = true; showHelp(); }
  function showHelp() { buildHelp(); var m = document.getElementById('spkModal'); if (m) { m.classList.add('show'); m.scrollTop = 0; } }
  function hideHelp() { var m = document.getElementById('spkModal'); if (m) m.classList.remove('show'); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildHelp); else buildHelp();

  /* ---------- 6. 對外提供的功能 ---------- */
  global.Speak = {
    version: '1.6',
    supported: !!synth,
    say: say,
    play: play,
    stop: stop,
    pause: pause,
    resume: resume,
    isPlaying: function () { return playing; },
    isPaused: function () { return paused; },
    setRate: function (r) { rate = +r || 0.9; if (aMode) { if (aud) aud.playbackRate = rate / 0.9; return; } if (playing) { token++; try { synth.cancel(); } catch (e) {} setTimeout(speakNext, 150); } },
    setVolume: function (v) { vol = Math.max(0, Math.min(1, +v)); if (aMode) { if (aud) aud.volume = vol; return; } if (playing) { token++; try { synth.cancel(); } catch (e) {} setTimeout(speakNext, 150); } },
    getRate: function () { return rate; },
    setFixes: function (arr) { fixes = (arr || []).slice().sort(function (a, b) { return b[0].length - a[0].length; }); },
    clean: clean,
    onVoices: function (fn) { voiceListeners.push(fn); if (zhVoices.length) fn(zhVoices.map(function (v, i) { return { index: i, label: label(v), selected: v === voice }; })); },
    setVoice: function (i) {
      var v = zhVoices[i]; if (!v) return;
      voice = v; chosen = v.name; userChose = true; ls('speakVoice', v.name); buildCands();
      if (playing) { token++; try { synth.cancel(); } catch (e) {} setTimeout(speakNext, 150); }
      else say('你好，這是我的聲音。');
    },
    onStatus: function (fn) { statusFns.push(fn); },
    onChange: function (fn) { changeFns.push(fn); },
    showHelp: showHelp,
    hideHelp: hideHelp,
    device: { android: isAndroid, ios: isIOS, samsung: isSamsung, samsungBrowser: isSamsungBrowser, inApp: isInApp }
  };

  /* ---------- 7. 自動接手舊遊戲的朗讀（1.2 新增） ----------
     遊戲原本呼叫 speechSynthesis.speak(...)，現在會自動交給上面的朗讀引擎：
     三星沒聲音時自動換聲音、顯示解決方法。非中文（例如英文）照原樣交給手機。 */
  if (synth && cfg.bridge !== false) (function () {
    var nat = synth, q = [], cur = null, bPaused = false, userVC = null, passing = 0;
    function isZh(u) {
      var l = nl(u.lang || (u.voice && u.voice.lang) || '');
      if (u.voice && u.voice.lang && !/^(zh|cmn)/i.test(nl(u.voice.lang))) return false;
      return !l || /^(zh|cmn)/i.test(l);
    }
    function fire(u, type, err) {
      var done = false;
      try {
        var C = (type === 'error') ? global.SpeechSynthesisErrorEvent : global.SpeechSynthesisEvent;
        if (C && u.dispatchEvent) {
          var init = { utterance: u, charIndex: 0, elapsedTime: 0, name: '' };
          if (type === 'error') init.error = err || 'interrupted';
          u.dispatchEvent(new C(type, init)); done = true;     // 會同時觸發 onend 與 addEventListener
        }
      } catch (e) {}
      if (!done) { var h = u['on' + type]; if (h) try { h.call(u, { type: type, utterance: u, error: err }); } catch (e) {} }
    }
    function startNext() {
      if (cur || bPaused) return;
      var u = q.shift(); if (!u) return;
      if (!isZh(u)) {                               // 英文等：直接交給手機
        cur = u; passing++;
        var oe = u.onend, oer = u.onerror, my = passing;
        var back = function () { if (cur === u) { cur = null; setTimeout(startNext, 0); } };
        u.addEventListener('end', back); u.addEventListener('error', back);
        try { nat.speak(u); } catch (e) { back(); }
        return;
      }
      cur = u; var started = false;
      play([{ text: u.text, rate: u.rate, volume: u.volume, raw: true }], 0, {
        onItem: function () { if (!started && cur === u) { started = true; fire(u, 'start'); } },
        onDone: function () { if (cur !== u) return; cur = null; if (!started) fire(u, 'start'); fire(u, 'end'); startNext(); },
        onFail: function () { if (cur !== u) return; cur = null; fire(u, 'error', 'synthesis-failed'); startNext(); }
      });
    }
    var fake = {
      speak: function (u) {
        if (!u) return;
        // 空白或靜音的語句（遊戲用來「解鎖」iPhone 聲音）：馬上直接交給手機，不排隊
        if (!String(u.text || '').trim() || u.volume === 0) { try { nat.speak(u); } catch (e) {} return; }
        q.push(u); startNext();
      },
      cancel: function () {
        var c = cur, pend = q; q = []; cur = null; bPaused = false;
        try { nat.cancel(); } catch (e) {}
        token++; clearTimeout(watchdog); playing = false; paused = false; opts = {}; changed();
        setTimeout(function () {                    // 和手機原本一樣：稍後才通知「被中斷」，避免遊戲程式繞圈圈
          if (c && isZh(c)) fire(c, 'error', 'interrupted');
          pend.forEach(function (p) { fire(p, 'error', 'canceled'); });
        }, 0);
      },
      pause: function () { bPaused = true; if (playing) pause(); else try { nat.pause(); } catch (e) {} },
      resume: function () { if (!bPaused) return; bPaused = false; if (paused) resume(); else { try { nat.resume(); } catch (e) {} startNext(); } },
      getVoices: function () { return nat.getVoices(); },
      addEventListener: function () { return nat.addEventListener.apply(nat, arguments); },
      removeEventListener: function () { return nat.removeEventListener.apply(nat, arguments); },
      dispatchEvent: function () { return nat.dispatchEvent.apply(nat, arguments); }
    };
    Object.defineProperty(fake, 'speaking', { get: function () { return !!cur || nat.speaking; } });
    Object.defineProperty(fake, 'pending', { get: function () { return q.length > 0; } });
    Object.defineProperty(fake, 'paused', { get: function () { return bPaused; } });
    Object.defineProperty(fake, 'onvoiceschanged', { get: function () { return userVC; }, set: function (f) { userVC = f; } });
    voiceListeners.push(function () { if (userVC) try { userVC({ type: 'voiceschanged' }); } catch (e) {} });
    try {
      Object.defineProperty(global, 'speechSynthesis', { value: fake, configurable: true, writable: true });
      global.Speak.bridged = (global.speechSynthesis === fake);
    } catch (e) { global.Speak.bridged = false; }
  })();
})(window);
