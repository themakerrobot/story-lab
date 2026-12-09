/* 그림책 공방 — 효과음 · 배경음 · 진동
   소리 파일 없이 브라우저(Web Audio)가 그 자리에서 만든다 → 저작권·용량 부담이 없고 오프라인에서도 난다.
   - 흉내 내는 말(쿵쿵, 첨벙 …)을 읽는 순간 짧은 효과음
   - 장소마다 아주 작은 배경음(파도, 귀뚜라미, 새, 바람 …)
   - "쿵" 같은 말에서 살짝 진동 (안드로이드만. 아이폰 사파리는 진동을 지원하지 않는다)
   설정에서 끌 수 있다(SL.sfx.setOn). 테스트는 'sl-sfx' 이벤트로 무엇이 났는지 본다 */
(function (SL) {
  'use strict';
  var on = true;
  var master = null, amb = null;
  /* 효과음 크기(배경음과 목소리는 그대로): 0.5 → 0.3 (약 -4.4dB) */
  var FX_VOL = 0.6;
  /* 배경음 크기 배수 */
  var AMB_VOL = 0.7;
  /* 효과음만 지나가는 소리 크기 마디 (소리 판마다 하나) */
  function fxBus(a, dest) {
    if (!a._slFx || a._slFxTo !== dest) { a._slFx = a.createGain(); a._slFx.gain.value = FX_VOL; a._slFx.connect(dest); a._slFxTo = dest; }
    return a._slFx;
  }

  /* 흉내 내는 말 → 소리 종류 */
  var KIND = {};
  function put(kind, words) { words.split(' ').forEach(function (w) { KIND[w] = kind; }); }
  put('thud', '쿵쿵 쿵 쾅 꽈당 철퍼덕 와르르 덜컥 훌러덩');
  put('boom', '펑 쿠르릉 부르릉');
  put('knock', '딱딱 탁 뚝 뚝딱뚝딱 똑똑 딸깍 찰칵');
  put('splash', '풍덩 첨벙첨벙 철썩철썩');
  put('drip', '주룩주룩 졸졸 쪼르르 꿀꺽');
  put('bubble', '보글보글 부글부글 뽀글뽀글 꼬르륵꼬르륵');
  put('sparkle', '반짝반짝 반짝 뾰로롱 띠링띠링 번쩍 사르르');
  put('whoosh', '휘이잉 휘잉 쌩쌩 쌩 휙휙 휙 휘익 슝 훨훨 펄럭펄럭 우수수');
  put('breeze', '살랑살랑 솔솔 팔랑팔랑 하늘하늘');
  put('hop', '깡충깡충 폴짝폴짝 동동 둥실둥실 둥실 둥둥');
  put('roll', '데굴데굴 빙글빙글');
  put('step', '살금살금 성큼성큼 엉금엉금 슬금슬금 다다다 허둥지둥 뒤적뒤적 바스락바스락 사각사각 뽀드득');
  put('heart', '콩닥콩닥');
  put('beep', '삐빅삐빅 삐삐삐 삐리삐리 삐익');
  put('buzz', '붕붕');
  put('chirp', '짹짹 삐약삐약');
  put('growl', '어흥 크앙');
  put('heave', '영차 영차영차');
  put('flail', '버둥버둥');
  put('pant', '헉헉');
  put('laugh', '까르르 깔깔 하하 호호 키득키득');
  put('sob', '엉엉');
  put('snore', '쿨쿨');
  put('sniff', '킁킁');
  put('munch', '냠냠');
  put('freeze', '꽁꽁');
  put('steam', '모락모락');
  put('tune', '랄랄라');
  put('pop', '쏙');
  put('step', '꾸물꾸물');
  put('bark', '멍멍');
  put('meow', '야옹');
  put('quack', '꽥꽥');
  put('horn', '뿌우');
  put('hoot', '부엉부엉');
  put('croak', '개굴개굴');
  put('monkey', '끼끼');
  /* 모양·마음을 흉내 내는 말(알록달록, 옹기종기, 방긋, 글썽글썽, 미끌미끌 …)은 소리를 내지 않는다 */
  put('shiver', '덜덜 후들후들');
  var SHAKE = { thud: [40], boom: [30, 30, 50], splash: [25], heart: [20, 80, 20], heave: [30, 250, 30], flail: [15, 40, 15, 40, 15] };

  function ctx() { return SL.audio ? SL.audio() : null; }
  function out() {
    var a = ctx(); if (!a) return null;
    if (!master) { master = a.createGain(); master.gain.value = 0.5; master.connect(a.destination); }
    return master;
  }
  /* 잡음 버퍼: 소리 판(AudioContext)마다 하나 (영상용 OfflineAudioContext 에서도 쓴다) */
  function noise(a) {
    if (a._slNoise) return a._slNoise;
    var b = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
    var d = b.getChannelData(0), r = SL.rng(7);
    for (var i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    a._slNoise = b;
    return b;
  }
  /* 소리 한 토막: 발진기 */
  function tone(a, dest, t, type, f0, f1, dur, vol) {
    var o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.02);
  }
  /* 소리 한 토막: 걸러 낸 잡음 */
  function hiss(a, dest, t, ftype, f0, f1, q, dur, vol) {
    var s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = noise(a); f.type = ftype; f.Q.value = q || 1;
    f.frequency.setValueAtTime(f0, t); if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.03, dur / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.02);
  }
  var MAKE = {
    thud: function (a, d, t) { tone(a, d, t, 'sine', 150, 45, 0.35, 0.9); hiss(a, d, t, 'lowpass', 500, 120, 1, 0.18, 0.4); },
    boom: function (a, d, t) { tone(a, d, t, 'sine', 90, 35, 0.7, 0.8); hiss(a, d, t, 'lowpass', 900, 100, 0.7, 0.6, 0.5); },
    knock: function (a, d, t) { tone(a, d, t, 'triangle', 900, 500, 0.06, 0.5); tone(a, d, t + 0.14, 'triangle', 850, 480, 0.06, 0.45); },
    splash: function (a, d, t) { hiss(a, d, t, 'bandpass', 1800, 500, 0.8, 0.45, 0.7); tone(a, d, t, 'sine', 300, 120, 0.15, 0.3); },
    drip: function (a, d, t) { for (var i = 0; i < 3; i++) tone(a, d, t + i * 0.13, 'sine', 900 + i * 120, 1600, 0.08, 0.35); },
    bubble: function (a, d, t) { for (var i = 0; i < 5; i++) tone(a, d, t + i * 0.07, 'sine', 300 + i * 60, 700 + i * 90, 0.06, 0.3); },
    sparkle: function (a, d, t) { [1568, 2093, 2637, 3136].forEach(function (f, i) { tone(a, d, t + i * 0.07, 'sine', f, f, 0.35, 0.18); }); },
    whoosh: function (a, d, t) { hiss(a, d, t, 'bandpass', 400, 2500, 1.2, 0.5, 0.55); },
    breeze: function (a, d, t) { hiss(a, d, t, 'bandpass', 700, 1200, 0.6, 0.8, 0.25); },
    hop: function (a, d, t) { tone(a, d, t, 'sine', 300, 900, 0.14, 0.45); tone(a, d, t + 0.18, 'sine', 320, 950, 0.14, 0.4); },
    roll: function (a, d, t) { for (var i = 0; i < 6; i++) tone(a, d, t + i * 0.06, 'triangle', 260 - i * 15, 200, 0.05, 0.3); },
    step: function (a, d, t) { for (var i = 0; i < 3; i++) hiss(a, d, t + i * 0.16, 'lowpass', 700, 300, 1, 0.07, 0.4); },
    heart: function (a, d, t) { tone(a, d, t, 'sine', 70, 50, 0.12, 0.9); tone(a, d, t + 0.18, 'sine', 70, 50, 0.12, 0.7); },
    beep: function (a, d, t) { tone(a, d, t, 'square', 1200, 1200, 0.07, 0.12); tone(a, d, t + 0.12, 'square', 1500, 1500, 0.07, 0.12); },
    buzz: function (a, d, t) { tone(a, d, t, 'sawtooth', 180, 200, 0.4, 0.1); },
    chirp: function (a, d, t) { tone(a, d, t, 'sine', 2500, 4000, 0.07, 0.2); tone(a, d, t + 0.12, 'sine', 2600, 4200, 0.07, 0.18); },
    growl: function (a, d, t) { tone(a, d, t, 'sawtooth', 90, 70, 0.5, 0.2); hiss(a, d, t, 'lowpass', 300, 200, 2, 0.5, 0.3); },
    shiver: function (a, d, t) { for (var i = 0; i < 6; i++) tone(a, d, t + i * 0.05, 'triangle', 500, 520, 0.04, 0.15); },
    pop: function (a, d, t) { tone(a, d, t, 'sine', 600, 1200, 0.09, 0.35); },
    heave: function (a, d, t) { for (var i = 0; i < 2; i++) { tone(a, d, t + i * 0.32, 'triangle', 200, 140, 0.16, 0.55); hiss(a, d, t + i * 0.32, 'lowpass', 400, 150, 1, 0.12, 0.3); } },
    flail: function (a, d, t) { for (var i = 0; i < 5; i++) hiss(a, d, t + i * 0.08, 'bandpass', 1300 + (i % 2) * 500, 700, 1, 0.07, 0.4); },
    pant: function (a, d, t) { for (var i = 0; i < 2; i++) hiss(a, d, t + i * 0.25, 'highpass', 1500, 1000, 0.7, 0.16, 0.3); },
    laugh: function (a, d, t) { for (var i = 0; i < 4; i++) tone(a, d, t + i * 0.09, 'sine', 700 + (i % 2) * 150, 950 + (i % 2) * 150, 0.07, 0.22); },
    sob: function (a, d, t) { tone(a, d, t, 'triangle', 520, 380, 0.35, 0.22); tone(a, d, t + 0.42, 'triangle', 500, 360, 0.4, 0.2); },
    snore: function (a, d, t) { hiss(a, d, t, 'lowpass', 300, 180, 3, 0.6, 0.35); tone(a, d, t, 'sawtooth', 70, 60, 0.6, 0.06); },
    sniff: function (a, d, t) { for (var i = 0; i < 2; i++) hiss(a, d, t + i * 0.15, 'highpass', 2500, 2000, 0.8, 0.08, 0.3); },
    munch: function (a, d, t) { for (var i = 0; i < 2; i++) { tone(a, d, t + i * 0.2, 'triangle', 260, 200, 0.06, 0.35); hiss(a, d, t + i * 0.2, 'bandpass', 2000, 1500, 1, 0.05, 0.2); } },
    freeze: function (a, d, t) { [2637, 3136, 3951].forEach(function (f, i) { tone(a, d, t + i * 0.05, 'triangle', f, f * 0.98, 0.25, 0.1); }); hiss(a, d, t, 'highpass', 5000, 6000, 0.7, 0.3, 0.12); },
    steam: function (a, d, t) { hiss(a, d, t, 'bandpass', 1500, 2500, 0.8, 0.9, 0.15); },
    tune: function (a, d, t) { [523, 659, 784].forEach(function (f, i) { tone(a, d, t + i * 0.16, 'sine', f, f, 0.15, 0.25); }); },
    bark: function (a, d, t) { for (var i = 0; i < 2; i++) { tone(a, d, t + i * 0.22, 'square', 520, 300, 0.09, 0.12); hiss(a, d, t + i * 0.22, 'bandpass', 900, 600, 2, 0.08, 0.25); } },
    meow: function (a, d, t) { tone(a, d, t, 'sine', 520, 820, 0.18, 0.25); tone(a, d, t + 0.18, 'sine', 820, 480, 0.25, 0.22); },
    quack: function (a, d, t) { for (var i = 0; i < 2; i++) tone(a, d, t + i * 0.2, 'sawtooth', 640, 520, 0.11, 0.12); },
    horn: function (a, d, t) { tone(a, d, t, 'sawtooth', 220, 225, 0.55, 0.12); tone(a, d, t, 'sine', 110, 112, 0.55, 0.2); },
    hoot: function (a, d, t) { tone(a, d, t, 'sine', 420, 360, 0.25, 0.3); tone(a, d, t + 0.35, 'sine', 400, 340, 0.3, 0.28); },
    croak: function (a, d, t) { for (var i = 0; i < 2; i++) for (var j = 0; j < 4; j++) tone(a, d, t + i * 0.3 + j * 0.03, 'square', 140, 120, 0.025, 0.12); },
    monkey: function (a, d, t) { for (var i = 0; i < 2; i++) tone(a, d, t + i * 0.12, 'sine', 1500, 2300, 0.08, 0.22); }
  };

  function emit(kind, word) { try { window.dispatchEvent(new CustomEvent('sl-sfx', { detail: { kind: kind, word: word || '' } })); } catch (e) { } }
  function vibrate(kind) { var p = SHAKE[kind]; if (p && navigator.vibrate) { try { navigator.vibrate(p); } catch (e) { } } }

  /* 효과음 한 번 (kind 또는 흉내 내는 말) */
  function play(kindOrWord) {
    var kind = MAKE[kindOrWord] ? kindOrWord : KIND[kindOrWord];
    if (!on || !kind) return null;
    emit(kind, MAKE[kindOrWord] ? '' : kindOrWord);
    vibrate(kind);
    var a = ctx(), d = out();
    if (!a || !d) return kind;
    if (a.state === 'suspended') { try { a.resume(); } catch (e) { } }
    try { MAKE[kind](a, fxBus(a, d), a.currentTime + 0.01); } catch (e) { }
    return kind;
  }

  /* ---------- 배경음: 장소·시간마다 아주 작게, 읽어 주는 동안만 ---------- */
  function ambientOf(bg, tm) {
    if (/^(space|moon|mars|starland)$/.test(bg)) return 'space';
    if (/^(sea|beach|island)$/.test(bg)) return 'waves';
    if (tm === 'night' || bg === 'night') return 'crickets';
    if (/^(ice|mountain)$/.test(bg)) return 'wind';
    if (bg === 'volcano') return 'rumble';
    if (/^(forest|jungle|meadow|field|rainbow)$/.test(bg)) return 'birds';
    return null;
  }
  function stopAmbient() {
    if (!amb) return;
    var a = ctx(), x = amb; amb = null;
    try { x.g.gain.setTargetAtTime(0.0001, a.currentTime, 0.4); } catch (e) { }
    setTimeout(function () { x.stop(); }, 1500);
  }
  /* 배경음 소리 그래프. t1 이 있으면(영상) t0~t1 사이에만 미리 짜 두고, 없으면(읽기 화면) 타이머로 이어 간다 */
  function ambientGraph(a, d, name, t0, t1) {
    var g = a.createGain(); g.gain.setValueAtTime(0.0001, t0); g.connect(d);
    var nodes = [], timers = [], r = SL.rng(name.length * 31 + Math.round(t0 * 10));
    function begin(n) { n.start(t0); if (t1) n.stop(t1 + 2); nodes.push(n); }
    function src(ftype, f, q, vol, lfo) {
      var s = a.createBufferSource(), fl = a.createBiquadFilter(), sg = a.createGain();
      s.buffer = noise(a); s.loop = true; fl.type = ftype; fl.frequency.value = f; fl.Q.value = q; sg.gain.value = vol;
      s.connect(fl); fl.connect(sg); sg.connect(g); begin(s);
      if (lfo) { var o = a.createOscillator(), og = a.createGain(); o.frequency.value = lfo[0]; og.gain.value = lfo[1]; o.connect(og); og.connect(sg.gain); begin(o); }
    }
    function every(ms, fn) {
      if (t1) { for (var t = t0 + ms / 1000 * r(); t < t1; t += ms / 1000 * (0.6 + r() * 0.8)) fn(t); return; }
      (function loop() { timers.push(setTimeout(function () { try { fn(a.currentTime); } catch (e) { } loop(); }, ms * (0.6 + Math.random() * 0.8))); })();
    }
    if (name === 'waves') src('lowpass', 600, 0.7, 0.5, [0.12, 0.45]);
    else if (name === 'wind') src('bandpass', 500, 0.8, 0.4, [0.2, 0.3]);
    else if (name === 'rumble') src('lowpass', 120, 1, 0.8, [0.3, 0.4]);
    else if (name === 'space') {
      [110, 164.8, 220].forEach(function (f) { var o = a.createOscillator(), og = a.createGain(); o.type = 'sine'; o.frequency.value = f; og.gain.value = 0.08; o.connect(og); og.connect(g); begin(o); });
    } else if (name === 'crickets') every(900, function (t) { for (var i = 0; i < 4; i++) tone(a, g, t + i * 0.045, 'sine', 4200, 4200, 0.03, 0.25); });
    else if (name === 'birds') every(2600, function (t) { var f = 2200 + (t1 ? r() : Math.random()) * 1500; tone(a, g, t, 'sine', f, f * 1.4, 0.09, 0.3); tone(a, g, t + 0.14, 'sine', f * 1.1, f * 1.5, 0.08, 0.25); });
    /* 배경음 크기: 전보다 약 30% 작게 (약 -3dB) */
    var vol = (name === 'space' ? 0.25 : 0.12) * AMB_VOL;
    g.gain.setTargetAtTime(vol, t0, 0.8);
    if (t1) g.gain.setTargetAtTime(0.0001, t1, 0.4);
    return { name: name, g: g, stop: function () { timers.forEach(clearTimeout); nodes.forEach(function (n) { try { n.stop(); } catch (e) { } }); try { g.disconnect(); } catch (e) { } } };
  }
  function startAmbient(name) {
    var a = ctx(), d = out();
    if (!a || !d) return;
    amb = ambientGraph(a, d, name, a.currentTime, null);
  }
  function ambient(bg, tm) {
    var name = on ? ambientOf(bg, tm) : null;
    if (amb && amb.name === name) return name;
    stopAmbient();
    if (name) { startAmbient(name); emit('amb:' + name, ''); }
    return name;
  }

  /* 영상(MP4)용: 미리 정한 시각에 효과음·배경음을 OfflineAudioContext 에 짜 넣는다 (설정을 따르는 것은 부르는 쪽) */
  function renderAt(a, dest, kindOrWord, t) {
    var kind = MAKE[kindOrWord] ? kindOrWord : KIND[kindOrWord];
    if (!kind) return null;
    try { MAKE[kind](a, fxBus(a, dest), t); } catch (e) { }
    return kind;
  }
  function renderAmbient(a, dest, name, t0, t1) { if (name && t1 > t0) ambientGraph(a, dest, name, t0, t1); }

  SL.sfx = {
    renderAt: renderAt,
    renderAmbient: renderAmbient,
    kindOf: function (word) { return KIND[word] || null; },
    play: play,
    ambient: ambient,
    stopAmbient: stopAmbient,
    ambientOf: ambientOf,
    isOn: function () { return on; },
    setOn: function (v) { on = !!v; if (!on) stopAmbient(); }
  };
})(window.SL);
