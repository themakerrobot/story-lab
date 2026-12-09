/* 그림책 공방 — 그림책을 영상(MP4)으로 만들기. 전부 이 기기 안에서 만든다 (서버로 보내지 않음)
   · 그림: 읽기 화면처럼 펼친 책(왼쪽 장면 · 오른쪽 글)을 캔버스에 그린다. 읽는 문장은 노랗게 짚는다
   · 연출: 읽기 화면과 같게 — 책 표지가 펼쳐지며 시작, 말하는 인물이 통통 뛰고 말풍선,
           해설 때 장면이 천천히 다가옴, 날씨·빛 알갱이, 흉내 내는 말이 톡 튐 + 효과음,
           장소마다 배경음, 마음에 따라 말 빠르기, 끝 쪽에 지은이 도장
   · 쪽 사이: 오른쪽 쪽이 접혔다가 다음 쪽 왼쪽으로 펴지는 "책장 넘기기"
   · 소리: AI 목소리(해설·인물마다 정한 목소리) + 효과음·배경음(js/sfx.js 를 OfflineAudioContext 로)
   · 묶기: WebCodecs(H.264 영상 + AAC, 안 되면 Opus 소리) → mp4-muxer(MIT, vendor/mp4-muxer) */
(function (SL) {
  'use strict';
  var W = 1280, H = 720, FPS = 24, RATE = 48000;
  var BOOK = { x: 40, y: 40, w: 1200, h: 640 };
  var GUT = BOOK.x + BOOK.w / 2;
  var HALF = BOOK.w / 2;
  var SCN = { x: BOOK.x + 24, w: BOOK.w / 2 - 48 };
  SCN.h = SCN.w * 3 / 4; SCN.y = BOOK.y + (BOOK.h - SCN.h) / 2;
  var TXT = { x: GUT + 40, y: BOOK.y + 70, w: BOOK.w / 2 - 80, h: BOOK.h - 130 };
  var EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  var SERIF = '"Gowun Batang","Nanum Myeongjo",serif';
  var SANS = '"Pretendard Variable",Pretendard,sans-serif';
  var C = { paper: '#FBF7EF', panel: '#FFFFFF', line: '#DCD5C6', ink: '#2A2620', ink3: '#6B6255', red: '#B4451C', blue: '#1F5F7A', hl: '#F7E6A6' };
  var OPEN = 1.4;        /* 처음: 덮인 책이 펼쳐지는 시간 */
  var TURN = 0.7;        /* 책장 넘기는 시간 */
  var ZOOM = 0.045;      /* 쪽마다 장면이 다가오는 정도 */
  var FX_N = { rain: 28, snow: 22, wind: 8, bubbles: 12, twinkle: 18, fireflies: 12, petals: 9, embers: 12 };

  SL.videoSupported = function () { return typeof window.VideoEncoder === 'function' && typeof window.AudioEncoder === 'function' && typeof window.VideoFrame === 'function'; };

  function loadMuxer() {
    if (window.Mp4Muxer) return Promise.resolve(window.Mp4Muxer);
    return new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = 'vendor/mp4-muxer/mp4-muxer.min.js';
      s.onload = function () { window.Mp4Muxer ? ok(window.Mp4Muxer) : no(new Error('MP4 묶음 도구를 불러오지 못했어요')); };
      s.onerror = function () { no(new Error('MP4 묶음 도구를 불러오지 못했어요')); };
      document.head.appendChild(s);
    });
  }
  /* 배경 SVG → 캔버스 (배경 이름마다 한 번, 다가오기만큼 조금 크게) */
  var bgCache = {};
  function bgCanvas(name) {
    if (bgCache[name]) return bgCache[name];
    bgCache[name] = new Promise(function (ok) {
      var svg = SL.bgSVG(name).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" ');
      var img = new Image();
      img.onload = function () {
        var c = document.createElement('canvas'); c.width = Math.round(SCN.w * 1.1); c.height = Math.round(SCN.h * 1.1);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        ok(c);
      };
      img.onerror = function () { ok(null); };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
    return bgCache[name];
  }
  function ease(u) { u = Math.max(0, Math.min(1, u)); return u < .5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; }
  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }

  /* 장면 속 인물·물건 자리 — js/scenes.js 의 renderScene 과 같은 자리 (크기·위치는 장면 높이에 대한 %)
     돌려주는 값: [{ e, k(c0·c1…·g·v·o0…), kind(ch·ob), cx, by(글자 밑선), px(글자 크기), al(center·right) }] (장면 안 좌표) */
  function sceneItems(sc, cover, w, hh) {
    var pos = sc.pos || {}, cast = sc.cast || [], out = [];
    function at(e, k, kind, size, cx, by, al) { out.push({ e: e, k: k, kind: kind, px: size / 100 * hh, cx: cx, by: by, al: al || 'center' }); }
    function put(k, e, kind, size, leftPct, bottomPct, al) {
      var p = pos[k], px = size / 100 * hh;
      if (Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])) { at(e, k, kind, size, Math.max(0, Math.min(100, p[0])) / 100 * w, Math.max(0, Math.min(100, p[1])) / 100 * hh + px * 0.5, 'center'); return; }
      if (al === 'right') at(e, k, kind, size, w - leftPct / 100 * w, hh - bottomPct / 100 * hh, 'right');
      else at(e, k, kind, size, leftPct / 100 * w, hh - bottomPct / 100 * hh, 'center');
    }
    if (cover) {
      at(cast[0] || '🙂', 'c0', 'ch', 60, w / 2, hh * 0.93);
      cast.slice(1, 4).forEach(function (e, i) { at(e, 'c' + (i + 1), 'ch', 20, w - (6 + i * 15) / 100 * w, hh * 0.95, 'right'); });
      return out;
    }
    var n = cast.length, size = n <= 2 ? 32 : n === 3 ? 28 : n === 4 ? 25 : 22;
    put('c0', cast[0] || '🙂', 'ch', size, 14, 4);
    cast.slice(1).forEach(function (e, i) { put('c' + (i + 1), e, 'ch', size, 86 - i * (n <= 3 ? 22 : 17), 4); });
    if (sc.guest) put('g', sc.guest, 'ch', Math.round(size * 0.8), 58, 8);
    if (sc.vil) {
      if (Array.isArray(pos.v)) put('v', sc.vil, 'ch', 30, 0, 0);
      else at(sc.vil, 'v', 'ch', 30, w * 0.95, hh * 0.06 + 0.3 * hh, 'right');
    }
    (sc.obj || []).slice(0, 2).forEach(function (e, i, arr) {
      var left = arr.length === 1 ? 50 : (i === 0 ? 40 : 60);
      if (Array.isArray(pos['o' + i])) put('o' + i, e, 'ob', 20, 0, 0);
      else at(e, 'o' + i, 'ob', 20, left / 100 * w, hh * 0.07 + 0.2 * hh);
    });
    return out;
  }
  function emoji(ctx, e, px, cx, by, al, dy, s, rot) {
    ctx.save();
    ctx.translate(cx, by + (dy || 0));
    if (rot) ctx.rotate(rot);
    if (s && s !== 1) ctx.scale(s, s);
    ctx.font = px + 'px ' + EMOJI;
    ctx.fillStyle = '#000'; /* 색 그림 글자도 fillStyle 의 투명도를 따른다 → 앞에 칠한 반투명 색이 남지 않게 */
    ctx.textAlign = al === 'right' ? 'right' : 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(e, 0, -px * 0.1);
    ctx.restore();
  }

  /* 날씨·빛 알갱이 (js/scenes.js 의 weatherOf 와 같은 종류, 같은 개수) */
  function particles(kind, seed) {
    var r = SL.rng(seed || 1), list = [];
    for (var i = 0; i < (FX_N[kind] || 0); i++) list.push({ x: r(), y: r(), ph: r(), s: 0.6 + r() * 0.8, dur: (kind === 'rain' ? 0.7 : kind === 'wind' ? 1.6 : 5) * (0.7 + r() * 0.6) });
    return list;
  }
  function drawFx(ctx, kind, list, w, hh, t) {
    ctx.save();
    list.forEach(function (q) {
      var p = (t / q.dur + q.ph) % 1, x, y;
      if (kind === 'rain') {
        x = q.x * w + p * 14; y = ((q.y + p) % 1) * hh * 1.1 - hh * 0.05;
        ctx.strokeStyle = 'rgba(190,215,255,.75)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 4, y + 20 * q.s); ctx.stroke();
      } else if (kind === 'snow' || kind === 'petals') {
        x = q.x * w + Math.sin((p * 2 + q.ph) * Math.PI * 2) * 14; y = ((q.y + p) % 1) * hh * 1.08 - hh * 0.04;
        if (kind === 'snow') { ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.beginPath(); ctx.arc(x, y, 3.5 * q.s, 0, Math.PI * 2); ctx.fill(); }
        else { ctx.fillStyle = 'rgba(255,160,190,.85)'; ctx.beginPath(); ctx.ellipse(x, y, 7 * q.s, 4 * q.s, p * Math.PI * 4, 0, Math.PI * 2); ctx.fill(); }
      } else if (kind === 'wind') {
        x = ((q.x + p) % 1) * w * 1.3 - w * 0.15; y = q.y * hh;
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.6 * Math.sin(p * Math.PI)).toFixed(3) + ')'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 35 * q.s, y - 6, x + 70 * q.s, y); ctx.stroke();
      } else if (kind === 'bubbles' || kind === 'embers') {
        x = q.x * w + Math.sin((p * 3 + q.ph) * Math.PI * 2) * 8; y = hh - ((q.y + p) % 1) * hh * 1.08 + hh * 0.04;
        if (kind === 'bubbles') { ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 6 * q.s, 0, Math.PI * 2); ctx.stroke(); }
        else { ctx.fillStyle = 'rgba(255,140,40,' + (0.9 * (1 - p)).toFixed(3) + ')'; ctx.beginPath(); ctx.arc(x, y, 3 * q.s, 0, Math.PI * 2); ctx.fill(); }
      } else if (kind === 'twinkle') {
        var a = 0.15 + 0.85 * Math.abs(Math.sin((t / q.dur + q.ph) * Math.PI));
        x = q.x * w; y = q.y * hh * 0.7; var s = 5 * q.s;
        ctx.fillStyle = 'rgba(255,250,210,' + a.toFixed(3) + ')';
        ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.3, y - s * 0.3); ctx.lineTo(x + s, y); ctx.lineTo(x + s * 0.3, y + s * 0.3); ctx.lineTo(x, y + s); ctx.lineTo(x - s * 0.3, y + s * 0.3); ctx.lineTo(x - s, y); ctx.lineTo(x - s * 0.3, y - s * 0.3); ctx.closePath(); ctx.fill();
      } else if (kind === 'fireflies') {
        var th = (t / q.dur + q.ph) * Math.PI * 2, b = 0.35 + 0.65 * Math.abs(Math.sin(th * 1.5));
        x = q.x * w + Math.sin(th) * 22; y = (0.2 + q.y * 0.7) * hh + Math.cos(th * 0.8) * 14;
        ctx.fillStyle = 'rgba(255,240,140,' + (0.25 * b).toFixed(3) + ')'; ctx.beginPath(); ctx.arc(x, y, 9 * q.s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,245,170,' + b.toFixed(3) + ')'; ctx.beginPath(); ctx.arc(x, y, 3 * q.s, 0, Math.PI * 2); ctx.fill();
      }
    });
    ctx.restore();
  }

  /* 말풍선: 말하는 인물 위 (장면 밖으로 나가지 않게) */
  function drawBubble(ctx, text, it, x, y, w, hh, age) {
    var chars = Array.from(text), t = chars.length > 34 ? chars.slice(0, 32).join('') + '…' : text;
    ctx.save();
    ctx.font = '600 21px ' + SANS;
    var lines = wrap(ctx, t, 300).slice(0, 2), lw = 0;
    lines.forEach(function (l) { lw = Math.max(lw, ctx.measureText(l).width); });
    var bw = lw + 28, bh = lines.length * 28 + 16;
    var head = y + it.by - it.px * 1.05;
    var cx = x + it.cx - (it.al === 'right' ? it.px * 0.5 : 0);
    var bx = Math.max(x + 8, Math.min(x + w - 8 - bw, cx - bw / 2));
    var by = Math.max(y + 8, head - 16 - bh);
    var tail = Math.max(bx + 16, Math.min(bx + bw - 16, cx));
    var s = Math.min(1, 0.6 + age / 0.18 * 0.4);
    ctx.globalAlpha = Math.min(1, age / 0.12);
    ctx.translate(tail, by + bh); ctx.scale(s, s); ctx.translate(-tail, -(by + bh));
    ctx.fillStyle = '#fff'; ctx.strokeStyle = C.ink3; ctx.lineWidth = 2;
    rrect(ctx, bx, by, bw, bh, 14); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(tail - 9, by + bh - 1); ctx.lineTo(tail, by + bh + 12); ctx.lineTo(tail + 9, by + bh - 1); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(tail - 9, by + bh); ctx.lineTo(tail, by + bh + 12); ctx.lineTo(tail + 9, by + bh); ctx.stroke();
    ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    lines.forEach(function (l, i) { ctx.fillText(l, bx + bw / 2, by + 8 + 21 + i * 28); });
    ctx.restore();
  }

  /* 장면 한 장. st = { t(쪽 시작부터 초), z(다가오기), talk({who, it, age, text}), fx, fxList } */
  function drawScene(ctx, page, x, y, w, hh, bg, st) {
    var sc = page.sc, cover = page.kind === 'cover';
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, hh); ctx.clip();
    ctx.save();
    var z = st.z || 1;
    ctx.translate(x + w / 2, y + hh * 0.6); ctx.scale(z, z); ctx.translate(-w / 2, -hh * 0.6);
    if (bg) ctx.drawImage(bg, 0, 0, w, hh); else { ctx.fillStyle = '#cfe9ff'; ctx.fillRect(0, 0, w, hh); }
    var noTint = /^(night|space|moon|starland|sea)$/.test(sc.bg);
    if (!noTint && sc.tm === 'eve') { ctx.fillStyle = 'rgba(255,140,70,.26)'; ctx.fillRect(0, 0, w, hh); }
    if (!noTint && sc.tm === 'night') { ctx.fillStyle = 'rgba(10,20,70,.45)'; ctx.fillRect(0, 0, w, hh); }
    if (sc.mood === 'tense') { ctx.fillStyle = 'rgba(30,10,50,.22)'; ctx.fillRect(0, 0, w, hh); }
    page.items.forEach(function (it, i) {
      var dy = 0, s = 1, rot = 0;
      if (st.talk && (st.talk.it === it || (st.talk.all && it.kind === 'ch'))) {
        var a = st.talk.age;
        dy = -Math.abs(Math.sin(a * Math.PI * 2.6)) * it.px * 0.13; s = 1.08; rot = Math.sin(a * Math.PI * 2.6) * 0.04;
      } else if (it.kind === 'ch') dy = Math.sin((st.t / 2.4 + i * 0.37) * Math.PI * 2) * it.px * 0.025;
      else dy = Math.sin((st.t / 3 + i * 0.5) * Math.PI * 2) * it.px * 0.05;
      emoji(ctx, it.e, it.px, it.cx, it.by, it.al, dy, s, rot);
    });
    if (st.fx) drawFx(ctx, st.fx, st.fxList, w, hh, st.t);
    if (sc.mood === 'happy') [[12, 18], [82, 14], [30, 8], [68, 30], [50, 4]].forEach(function (p, i) {
      var tw = 0.6 + 0.4 * Math.sin((st.t / 1.6 + i * 0.35) * Math.PI * 2);
      ctx.save(); ctx.globalAlpha = Math.max(0.2, tw);
      emoji(ctx, '✨', 9 / 100 * hh, p[0] / 100 * w, (p[1] + 9) / 100 * hh, 'center', 0, 0.85 + 0.25 * tw);
      ctx.restore();
    });
    ctx.restore();
    if (st.talk && st.talk.it && !cover) drawBubble(ctx, st.talk.text, st.talk.it, x, y, w, hh, st.talk.age);
    ctx.restore();
    ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, hh);
  }

  /* 글 줄 나누기: 띄어쓰기에서 나누고, 한 낱말이 너무 길면 글자 단위로 */
  function wrap(ctx, text, maxW) {
    var words = String(text).split(/\s+/), lines = [], line = '';
    words.forEach(function (wd) {
      var t = line ? line + ' ' + wd : wd;
      if (ctx.measureText(t).width <= maxW) { line = t; return; }
      if (line) lines.push(line);
      if (ctx.measureText(wd).width <= maxW) { line = wd; return; }
      line = '';
      Array.from(wd).forEach(function (ch) { if (ctx.measureText(line + ch).width > maxW) { lines.push(line); line = ch; } else line += ch; });
    });
    if (line) lines.push(line);
    return lines;
  }
  /* 글 쪽 배치(쪽마다 한 번): 글자 크기, 줄, 줄마다 문장 안 시작 자리 */
  function layoutText(ctx, page) {
    var size = 32, lh, blocks, n;
    function fit() {
      lh = size * 1.75; ctx.font = size + 'px ' + SERIF;
      blocks = page.sents.map(function (s) { return wrap(ctx, s, TXT.w); });
      n = blocks.reduce(function (a, b) { return a + b.length; }, 0);
    }
    fit();
    while (n * lh > TXT.h && size > 22) { size -= 2; fit(); }
    var lines = [];
    blocks.forEach(function (ls, si) {
      var s = page.sents[si], cur = 0;
      ls.forEach(function (l) { var p = s.indexOf(l, cur); if (p < 0) p = cur; lines.push({ si: si, t: l, at: p }); cur = p + l.length; });
    });
    return { size: size, lh: lh, lines: lines, y0: TXT.y + (TXT.h - n * lh) / 2 + size };
  }
  /* 흉내 내는 말 물결 밑줄 */
  function wavy(ctx, x0, x1, y) {
    ctx.save(); ctx.strokeStyle = C.red; ctx.lineWidth = 1.6; ctx.beginPath();
    for (var x = x0; x <= x1; x += 2) { var yy = y + Math.sin((x - x0) / 3) * 2; if (x === x0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy); }
    ctx.stroke(); ctx.restore();
  }
  /* 글 쪽 그리기. hl: 짚을 문장, now: 지금 시각(흉내 내는 말이 톡 튀는 때) */
  function drawText(ctx, page, hl, now) {
    var L = page.layout, size = L.size, yy = L.y0;
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = size + 'px ' + SERIF;
    L.lines.forEach(function (ln) {
      if (ln.si === hl) { ctx.fillStyle = C.hl; ctx.fillRect(TXT.x - 6, yy - size * 1.05, ctx.measureText(ln.t).width + 12, size * 1.45); }
      /* 흉내 내는 말이 걸친 자리로 줄을 나눠 그린다 */
      var cuts = [], e0 = ln.at, e1 = ln.at + ln.t.length;
      (page.mimes[ln.si] || []).forEach(function (m) { if (m.e > e0 && m.s < e1) cuts.push({ s: Math.max(m.s, e0) - e0, e: Math.min(m.e, e1) - e0, m: m }); });
      var x = TXT.x, k = 0;
      cuts.push({ s: ln.t.length, e: ln.t.length, m: null });
      cuts.forEach(function (c) {
        if (c.s > k) { var plain = ln.t.slice(k, c.s); ctx.fillStyle = C.ink; ctx.fillText(plain, x, yy); x += ctx.measureText(plain).width; }
        if (c.m) {
          var word = ln.t.slice(c.s, c.e), ww = ctx.measureText(word).width, u = c.m.pop == null ? -1 : (now - c.m.pop) / 0.7;
          if (u >= 0 && u <= 1) {
            var k3 = u < 0.3 ? u / 0.3 : 1 - (u - 0.3) / 0.7, sc = 1 + 0.35 * k3;
            ctx.save(); ctx.translate(x + ww / 2, yy - size * 0.35); ctx.rotate(-0.07 * k3); ctx.scale(sc, sc);
            ctx.fillStyle = k3 > 0.05 ? C.red : C.ink; ctx.textAlign = 'center'; ctx.fillText(word, 0, size * 0.35);
            ctx.restore(); ctx.textAlign = 'left';
          } else { ctx.fillStyle = C.ink; ctx.fillText(word, x, yy); }
          wavy(ctx, x, x + ww, yy + 7);
          x += ww;
        }
        k = c.e;
      });
      yy += L.lh;
    });
  }

  /* 바탕(책상 + 펼친 책 판)은 한 번만 그려 둔다 */
  function makeBase() {
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var ctx = c.getContext('2d');
    ctx.fillStyle = C.paper; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(31,95,122,.07)';
    for (var gx = 11; gx < W; gx += 22) for (var gy = 11; gy < H; gy += 22) ctx.fillRect(gx, gy, 2, 2);
    var desk = document.createElement('canvas'); desk.width = W; desk.height = H; desk.getContext('2d').drawImage(c, 0, 0);
    ctx.fillStyle = 'rgba(42,38,32,.10)'; ctx.fillRect(BOOK.x + 4, BOOK.y + 8, BOOK.w, BOOK.h);
    ctx.fillStyle = C.panel; ctx.fillRect(BOOK.x, BOOK.y, BOOK.w, BOOK.h);
    ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.strokeRect(BOOK.x + 0.5, BOOK.y + 0.5, BOOK.w - 1, BOOK.h - 1);
    ctx.fillStyle = C.line; ctx.fillRect(GUT - 1, BOOK.y, 2, BOOK.h);
    return { book: c, desk: desk };
  }
  /* 덮인 책 표지 (오른쪽 반) */
  function drawHardCover(ctx, desk, title, author, hero) {
    ctx.drawImage(desk, 0, 0);
    ctx.fillStyle = 'rgba(42,38,32,.16)'; ctx.fillRect(GUT + 6, BOOK.y + 10, HALF, BOOK.h);
    ctx.fillStyle = C.blue; rrect(ctx, GUT, BOOK.y, HALF, BOOK.h, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 2; rrect(ctx, GUT + 22, BOOK.y + 22, HALF - 44, BOOK.h - 44, 6); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(GUT, BOOK.y, 14, BOOK.h);
    var cx = GUT + HALF / 2;
    emoji(ctx, hero || '📖', 150, cx, BOOK.y + 330, 'center');
    ctx.fillStyle = '#fff'; ctx.font = '700 44px ' + SERIF; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    var tl = wrap(ctx, title, HALF - 110).slice(0, 3);
    tl.forEach(function (l, i) { ctx.fillText(l, cx, BOOK.y + 420 + i * 56); });
    if (author) { ctx.font = '22px ' + SANS; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillText('지은이 ' + author, cx, BOOK.y + 440 + tl.length * 56); }
  }
  /* 끝 쪽 지은이 도장: 크게 떨어져 쾅 찍힌다 */
  function drawStamp(ctx, author, t) {
    var u = (t - 0.6) / 0.35;
    if (!author || u <= 0) return;
    var k = ease(Math.min(1, u)), s = 1.3 - 0.3 * k;
    var cx = BOOK.x + BOOK.w - 130, cy = BOOK.y + BOOK.h - 130, sz = 116;
    ctx.save();
    ctx.globalAlpha = Math.min(1, u * 1.5);
    ctx.translate(cx, cy); ctx.rotate(-0.17); ctx.scale(s, s);
    ctx.fillStyle = 'rgba(180,69,28,.07)'; ctx.strokeStyle = C.red; ctx.lineWidth = 5;
    rrect(ctx, -sz / 2, -sz / 2, sz, sz, 14); ctx.fill(); ctx.stroke();
    ctx.fillStyle = C.red; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    var name = Array.from(author).slice(0, 4).join('');
    ctx.font = '700 ' + (name.length > 3 ? 25 : 32) + 'px ' + SERIF; ctx.fillText(name, 0, 6);
    ctx.font = '600 18px ' + SANS; ctx.fillText('지음', 0, 36);
    ctx.restore();
  }
  /* 쪽 하나(펼친 책)를 그린다. now: 영상 시각, tl: 그 쪽의 시간표 */
  function drawSpread(ctx, base, tl, total, title, bg, now) {
    var page = tl.p, t = now - tl.t0, hl = -1, talk = null;
    tl.segs.forEach(function (s) { if (now >= s.t0 && now < s.t1) hl = s.si; });
    tl.parts.forEach(function (q) { if (now >= q.t0 && now < q.t1) talk = q; });
    ctx.drawImage(base.book, 0, 0);
    var z = page.kind === 'end' ? 1 : 1 + ZOOM * ease(Math.min(1, t / Math.max(1, tl.t1 - tl.t0)));
    var st = { t: t, z: z, fx: page.fx, fxList: page.fxList, talk: talk && talk.it ? { it: talk.it, all: talk.who === 'all', age: now - talk.t0, text: talk.t } : null };
    drawScene(ctx, page, SCN.x, SCN.y, SCN.w, SCN.h, bg, st);
    ctx.textBaseline = 'alphabetic';
    if (page.kind === 'cover') {
      ctx.fillStyle = C.ink3; ctx.font = '600 18px ' + SANS; ctx.textAlign = 'center';
      ctx.fillText('그림책 공방', GUT + BOOK.w / 4, BOOK.y + 230);
      ctx.fillStyle = C.ink; ctx.font = '700 46px ' + SERIF;
      var tlines = wrap(ctx, title, TXT.w);
      tlines.forEach(function (l, i) {
        if (hl === 0) { var mw = ctx.measureText(l).width; ctx.fillStyle = C.hl; ctx.fillRect(GUT + BOOK.w / 4 - mw / 2 - 8, BOOK.y + 262 + i * 62, mw + 16, 58); ctx.fillStyle = C.ink; }
        ctx.fillText(l, GUT + BOOK.w / 4, BOOK.y + 305 + i * 62);
      });
      if (page.author) { ctx.font = '22px ' + SANS; ctx.fillStyle = C.ink3; ctx.fillText('지은이 ' + page.author, GUT + BOOK.w / 4, BOOK.y + 340 + tlines.length * 62); }
    } else if (page.kind === 'end') {
      ctx.fillStyle = C.ink; ctx.font = '700 96px ' + SERIF; ctx.textAlign = 'center';
      ctx.fillText('끝', GUT + BOOK.w / 4, BOOK.y + BOOK.h / 2 + 20);
      ctx.fillStyle = C.ink3; ctx.font = '20px ' + SANS;
      ctx.fillText('그림책 공방에서 만들었어요', GUT + BOOK.w / 4, BOOK.y + BOOK.h / 2 + 80);
      drawStamp(ctx, page.author, t);
    } else {
      drawText(ctx, page, hl, now);
      ctx.fillStyle = C.ink3; ctx.font = '600 18px ' + SANS; ctx.textAlign = 'center';
      ctx.fillText(tl.i + ' / ' + total, GUT + BOOK.w / 4, BOOK.y + BOOK.h - 24);
    }
  }

  /* 소리: 문장 → 해설·대사 조각 → AI 목소리 → 48kHz 로 맞춰 이어 붙인다 */
  function resample(pcm, from) {
    if (from === RATE) return pcm;
    var n = Math.round(pcm.length * RATE / from), out = new Float32Array(n), k = from / RATE;
    for (var i = 0; i < n; i++) { var p = i * k, a = Math.floor(p), f = p - a; out[i] = (pcm[a] || 0) * (1 - f) + (pcm[a + 1] || 0) * f; }
    return out;
  }
  function silence(sec) { return new Float32Array(Math.round(sec * RATE)); }
  /* 흉내 내는 말 자리: [{ s, e, w }] (문장 안 글자 자리) */
  function mimesOf(text) {
    var out = [], at = 0;
    SL.markWords(text).forEach(function (seg) { if (seg.c === 'w-mime') out.push({ s: at, e: at + seg.t.length, w: seg.t, pop: null }); at += seg.t.length; });
    return out;
  }

  /* 만들기. opts: { voiceOf(who) → {style, rate}, roles: [{key, e}], feel(text, mood) → 빠르기 배수,
     sfx(효과음·배경음 넣기, 기본 켬), onProgress(phase, done, total), isCancelled() } → Blob */
  SL.makeVideo = async function (book, opts) {
    if (!SL.videoSupported()) throw new Error('이 브라우저는 영상 만들기를 지원하지 않아요. 크롬이나 엣지에서 해 주세요.');
    if (SL.model.state !== 'ready') throw new Error('AI 목소리를 먼저 준비해 주세요.');
    var cancelled = opts.isCancelled || function () { return false; };
    var prog = opts.onProgress || function () { };
    var feel = opts.feel || function () { return 1; };
    var roles = opts.roles || [];
    var withSfx = opts.sfx !== false && !!SL.sfx && typeof window.OfflineAudioContext === 'function';
    var Mux = await loadMuxer();
    var pages = SL.buildBook(book), texts = pages.filter(function (p) { return p.kind === 'text'; }).length;
    var plan = pages.map(function (p, i) {
      var sents = p.kind === 'cover' ? (book.author ? [book.title, SL.J(book.author, '이/가') + ' 지은 이야기예요.'] : [book.title]) : p.kind === 'end' ? [] : SL.splitSentences(p.t);
      var q = { kind: p.kind, sc: p.sc, spk: p.spk || [], sents: sents, author: book.author, mimes: [] };
      q.items = sceneItems(p.sc, p.kind === 'cover', SCN.w, SCN.h);
      q.fx = p.kind === 'text' && SL.weatherOf ? SL.weatherOf(p.sc, p.t) : null;
      q.fxList = q.fx ? particles(q.fx, i + 1) : null;
      if (p.kind === 'text') q.mimes = sents.map(mimesOf);
      return q;
    });
    /* 말하는 사람 → 장면 속 인물 */
    function speakerIt(p, who) {
      if (who === 'narr') return null;
      if (who === 'hero' || who === 'all') return p.items.filter(function (it) { return it.k === 'c0'; })[0] || null;
      if (/^ev:/.test(who)) { var e = who.slice(3); return p.items.filter(function (it) { return it.e === e; })[0] || null; }
      var role = roles.filter(function (r) { return r.key === who; })[0];
      if (!role) return null;
      return p.items.filter(function (it) { return it.kind === 'ch' && it.e === role.e; })[0] || null;
    }
    /* 글꼴: 화면에 나올 글자가 든 글꼴 조각을 미리 받는다 */
    try {
      var all = book.title + plan.map(function (p) { return p.sents.join(' '); }).join(' ') + '끝그림책공방지은이음0123456789/' + (book.author || '');
      await Promise.all([document.fonts.load('32px "Gowun Batang"', all), document.fonts.load('700 46px "Gowun Batang"', all), document.fonts.load('600 18px "Pretendard Variable"', all), document.fonts.load('600 21px "Pretendard Variable"', all)]);
    } catch (e) { /* 글꼴이 없어도 대체 글꼴로 그린다 */ }

    /* 1) 목소리 (마음에 따라 빠르기를 조금 바꾼다 — 읽기 화면과 같게) */
    var jobs = 0, done = 0;
    plan.forEach(function (p) { var at = 0; p.sents.forEach(function (s) { var r = SL.speechParts(s, p.kind === 'text' ? p.spk : [], at); at = r.at; jobs += r.parts.length; }); });
    for (var pi = 0; pi < plan.length; pi++) {
      var p = plan[pi], at = 0, mood = (p.sc || {}).mood;
      p.audio = [];
      for (var si = 0; si < p.sents.length; si++) {
        var r = SL.speechParts(p.sents[si], p.kind === 'text' ? p.spk : [], at); at = r.at;
        var bits = [];
        for (var k = 0; k < r.parts.length; k++) {
          if (cancelled()) throw new DOMException('그만뒀어요', 'AbortError');
          var part = r.parts[k], v = opts.voiceOf(part.who);
          var pcm = await SL.synthPcm(part.t, { style: v.style, rate: Math.round(v.rate * feel(part.t, mood) * 100) / 100 });
          var b = resample(SL.normalizePcm(pcm), SL.model.tts.sampleRate);
          bits.push({ pcm: b, part: part });
          if (k < r.parts.length - 1) bits.push({ pcm: silence(0.15) });
          prog('voice', ++done, jobs);
        }
        bits.push({ pcm: silence(0.4) });
        p.audio.push(bits);
      }
    }
    /* 쪽마다 시간 정하기: 처음 책 펼치기, 문장 소리 길이, 쪽 끝 쉼 0.8초, 소리 없는 쪽은 2.5초
       조각(말하는 사람)마다 시각, 흉내 내는 말이 나오는 시각(글자 자리 비율)도 함께 */
    var t = OPEN, timeline = [], sfxAt = [];
    plan.forEach(function (p, i) {
      var start = t, segs = [], parts = [], st = start + 0.4;
      p.audio.forEach(function (bits, si) {
        var s0 = st, used = {};
        bits.forEach(function (bt) {
          var len = bt.pcm.length / RATE;
          if (bt.part) {
            parts.push({ who: bt.part.who, t: bt.part.t, t0: st, t1: st + len, it: p.kind === 'cover' ? null : speakerIt(p, bt.part.who) });
            var pos = 0, total = Array.from(bt.part.t).length || 1;
            SL.markWords(bt.part.t).forEach(function (seg) {
              if (seg.c === 'w-mime') {
                var when = Math.max(st, st + pos / total * len - 0.06);
                sfxAt.push({ t: when, w: seg.t });
                var ms = p.mimes[si] || [];
                for (var m = 0; m < ms.length; m++) if (ms[m].w === seg.t && !used[m]) { used[m] = 1; ms[m].pop = when; break; }
              }
              pos += Array.from(seg.t).length;
            });
          }
          st += len;
        });
        segs.push({ si: si, t0: s0, t1: st });
      });
      var end = Math.max(st + 0.8, start + 2.5);
      timeline.push({ p: p, i: i, t0: start, t1: end, segs: segs, parts: parts });
      t = end + (i < plan.length - 1 ? TURN : 0);
    });
    var totalSec = t;

    /* 2) 영상·소리 만들기 */
    var vCodec = null;
    for (var vc of [['avc1.4d0028', 'avc'], ['avc1.42001f', 'avc'], ['vp09.00.10.08', 'vp9']]) {
      try { if ((await VideoEncoder.isConfigSupported({ codec: vc[0], width: W, height: H, bitrate: 2500000, framerate: FPS })).supported) { vCodec = vc; break; } } catch (e) { }
    }
    var aCodec = null;
    for (var ac of [['mp4a.40.2', 'aac'], ['opus', 'opus']]) {
      try { if ((await AudioEncoder.isConfigSupported({ codec: ac[0], sampleRate: RATE, numberOfChannels: 1, bitrate: 96000 })).supported) { aCodec = ac; break; } } catch (e) { }
    }
    if (!vCodec || !aCodec) throw new Error('이 기기에서는 MP4 영상을 만들 수 없어요.');
    var target = new Mux.ArrayBufferTarget();
    var muxer = new Mux.Muxer({ target: target, video: { codec: vCodec[1], width: W, height: H }, audio: { codec: aCodec[1], numberOfChannels: 1, sampleRate: RATE }, fastStart: 'in-memory', firstTimestampBehavior: 'offset' });
    var encErr = null;
    var venc = new VideoEncoder({ output: function (c, m) { muxer.addVideoChunk(c, m); }, error: function (e) { encErr = e; } });
    venc.configure({ codec: vCodec[0], width: W, height: H, bitrate: 2500000, framerate: FPS, avc: vCodec[1] === 'avc' ? { format: 'avc' } : undefined });
    var aenc = new AudioEncoder({ output: function (c, m) { muxer.addAudioChunk(c, m); }, error: function (e) { encErr = e; } });
    aenc.configure({ codec: aCodec[0], sampleRate: RATE, numberOfChannels: 1, bitrate: 96000 });

    /* 소리: 목소리 한 줄 + 효과음·배경음 (읽기 화면과 같은 크기 비율) */
    var track = new Float32Array(Math.ceil(totalSec * RATE) + RATE);
    timeline.forEach(function (tl) { var off = Math.round((tl.t0 + 0.4) * RATE); tl.p.audio.forEach(function (bits) { bits.forEach(function (bt) { track.set(bt.pcm, Math.max(0, Math.min(off, track.length - bt.pcm.length))); off += bt.pcm.length; }); }); });
    var sfxCount = 0, ambNames = [];
    if (withSfx) {
      try {
        var oc = new OfflineAudioContext(1, track.length, RATE);
        var dest = oc.createGain(); dest.gain.value = 0.5; dest.connect(oc.destination);
        sfxAt.forEach(function (x) { if (SL.sfx.renderAt(oc, dest, x.w, x.t)) sfxCount++; });
        /* 배경음: 같은 소리가 이어지는 쪽은 한 줄로 */
        var run = null;
        timeline.forEach(function (tl, i) {
          var name = tl.p.kind === 'end' || !tl.p.sc ? null : SL.sfx.ambientOf(tl.p.sc.bg, tl.p.sc.tm);
          var nt = timeline[i + 1] ? timeline[i + 1].t0 : tl.t1;
          if (run && run.name === name) { run.t1 = nt; return; }
          if (run) { SL.sfx.renderAmbient(oc, dest, run.name, run.t0, run.t1); ambNames.push(run.name); }
          run = name ? { name: name, t0: tl.t0, t1: nt } : null;
        });
        if (run) { SL.sfx.renderAmbient(oc, dest, run.name, run.t0, Math.min(run.t1, totalSec - 0.5)); ambNames.push(run.name); }
        var mix = (await oc.startRendering()).getChannelData(0);
        for (var mi = 0; mi < track.length; mi++) track[mi] += mix[mi] || 0;
      } catch (e) { console.warn('효과음을 넣지 못했어요', e); sfxCount = 0; ambNames = []; }
    }
    /* 넘치는 소리는 부드럽게 누른다 */
    for (var ci = 0; ci < track.length; ci++) { var av = Math.abs(track[ci]); if (av > 0.9) track[ci] = Math.sign(track[ci]) * (0.9 + 0.1 * Math.tanh((av - 0.9) / 0.1)); }
    for (var a0 = 0; a0 < track.length; a0 += RATE) {
      var chunk = track.subarray(a0, Math.min(track.length, a0 + RATE));
      var ad = new AudioData({ format: 'f32', sampleRate: RATE, numberOfFrames: chunk.length, numberOfChannels: 1, timestamp: Math.round(a0 / RATE * 1e6), data: chunk });
      aenc.encode(ad); ad.close();
    }

    /* 그림: 매 장면을 그때그때 그린다 (인물·알갱이가 움직인다). 넘기는 동안은 두 장을 잘라 쓴다 */
    var base = makeBase();
    var cvs = document.createElement('canvas'); cvs.width = W; cvs.height = H;
    var ctx = cvs.getContext('2d');
    var cur = document.createElement('canvas'); cur.width = W; cur.height = H;
    var nxt = document.createElement('canvas'); nxt.width = W; nxt.height = H;
    var frames = Math.ceil(totalSec * FPS), fi = 0;
    plan.forEach(function (p) { if (p.kind === 'text') p.layout = layoutText(ctx, p); });
    async function emit(tsec, force) {
      var vf = new VideoFrame(cvs, { timestamp: Math.round(tsec * 1e6), duration: Math.round(1e6 / FPS) });
      venc.encode(vf, { keyFrame: force || fi % (FPS * 2) === 0 });
      vf.close();
      fi++;
      if (venc.encodeQueueSize > 8) await new Promise(function (ok) { setTimeout(ok, 0); });
      if (encErr) throw encErr;
    }
    /* 반쪽 접기: from 의 한쪽이 가운데로 접히고 → to 의 반대쪽이 펴진다. left: 덮개 뒤에 남는 왼쪽 그림 */
    function fold(e, from, to, left) {
      ctx.drawImage(left, 0, 0, GUT, H, 0, 0, GUT, H);
      ctx.drawImage(to, GUT, 0, W - GUT, H, GUT, 0, W - GUT, H);
      if (e < .5) {
        var w1 = HALF * (1 - 2 * e);
        ctx.drawImage(from, GUT, 0, HALF, H, GUT, 0, w1, H);
        ctx.fillStyle = 'rgba(0,0,0,' + (0.18 * 2 * e) + ')'; ctx.fillRect(GUT, BOOK.y, w1, BOOK.h);
      } else {
        var w2 = HALF * (2 * e - 1);
        ctx.drawImage(to, GUT - HALF, 0, HALF, H, GUT - w2, 0, w2, H);
        ctx.fillStyle = 'rgba(0,0,0,' + (0.18 * (2 - 2 * e)) + ')'; ctx.fillRect(GUT - w2, BOOK.y, w2, BOOK.h);
      }
      ctx.fillStyle = C.line; ctx.fillRect(GUT - 1, BOOK.y, 2, BOOK.h);
    }

    /* 처음: 덮인 책 → 표지가 넘어가며 펼쳐진다 */
    var shut = document.createElement('canvas'); shut.width = W; shut.height = H;
    var c0 = plan[0] && plan[0].sc && plan[0].sc.cast ? plan[0].sc.cast[0] : '';
    drawHardCover(shut.getContext('2d'), base.desk, book.title || '그림책', book.author, c0);
    var bg0 = await bgCanvas(timeline[0].p.sc.bg);
    drawSpread(nxt.getContext('2d'), base, timeline[0], texts, book.title, bg0, timeline[0].t0);
    var openF = Math.round(OPEN * FPS), holdF = Math.round(0.45 * FPS);
    for (var o = 0; o < openF; o++) {
      if (cancelled()) throw new DOMException('그만뒀어요', 'AbortError');
      if (o < holdF) ctx.drawImage(shut, 0, 0);
      else fold(ease((o - holdF + 1) / (openF - holdF)), shut, nxt, base.desk);
      await emit(o / FPS, o === 0);
      prog('video', o, frames);
    }

    for (var ti = 0; ti < timeline.length; ti++) {
      var tl = timeline[ti], bg = await bgCanvas(tl.p.sc.bg);
      var nextTl = timeline[ti + 1], nbg = nextTl ? await bgCanvas(nextTl.p.sc.bg) : null;
      var first = true;
      for (var f = Math.round(tl.t0 * FPS); f < Math.round(tl.t1 * FPS); f++) {
        if (cancelled()) throw new DOMException('그만뒀어요', 'AbortError');
        drawSpread(ctx, base, tl, texts, book.title, bg, f / FPS);
        await emit(f / FPS, first); first = false;
        prog('video', f, frames);
      }
      if (!nextTl) continue;
      /* 책장 넘기기: 오른쪽 쪽이 가운데로 접히고 → 다음 쪽 왼쪽이 펴진다 */
      drawSpread(cur.getContext('2d'), base, tl, texts, book.title, bg, tl.t1);
      drawSpread(nxt.getContext('2d'), base, nextTl, texts, book.title, nbg, nextTl.t0);
      var tf0 = Math.round(tl.t1 * FPS), tf1 = Math.round(nextTl.t0 * FPS);
      for (var g = tf0; g < tf1; g++) {
        fold(ease((g - tf0 + 1) / Math.max(1, tf1 - tf0)), cur, nxt, cur);
        await emit(g / FPS, false);
        prog('video', g, frames);
      }
    }
    await venc.flush(); await aenc.flush();
    venc.close(); aenc.close();
    muxer.finalize();
    prog('video', frames, frames);
    var talks = timeline.reduce(function (a, tl) { return a + tl.parts.filter(function (q) { return q.it; }).length; }, 0);
    var firstTalk = null; timeline.some(function (tl) { return tl.parts.some(function (q) { if (q.it) { firstTalk = (q.t0 + q.t1) / 2; return true; } return false; }); });
    var fxs = plan.filter(function (p) { return p.fx; }).map(function (p) { return p.fx; });
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), seconds: totalSec, video: vCodec[1], audio: aCodec[1], fx: { sfx: sfxCount, ambient: ambNames, talks: talks, talkAt: firstTalk, weather: fxs, stamp: !!book.author } };
  };
})(window.SL);
