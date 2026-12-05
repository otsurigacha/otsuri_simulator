(function (global) {
  'use strict';
  var ns = global.OtsuriGacha || {};
  var STORAGE_KEY = ns.STORAGE_KEY;
  var RARITY_RANK = ns.RARITY_RANK;
  var DENOMS = ns.DENOMS;
  var ERA_ROWS = ns.ERA_ROWS;
  var ITEMS = ns.ITEMS;
  var createCoinSVG = ns.createCoinSVG;
  var coinIconHTML = ns.coinIconHTML;

  var memOwned = [];
  function loadOwned() {
    try {
      if (window.localStorage) {
        var raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            memOwned = parsed.slice();
            return new Set(parsed);
          }
        }
      }
    } catch (e) {}
    return new Set(memOwned);
  }

  function saveOwned(set) {
    var arr = Array.from(set);
    memOwned = arr.slice();
    try {
      if (window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(arr));
      }
    } catch (e) {}
  }

  var coins = [];
  var coinMap = {};
  var ownedSet = new Set();
  var activeEra = "showa";
  var lastMode = "1000";
  var lastCustom = { price: 380, pay: 1000 };
  var lastDrawn = [];
  var unseenNew = 0;
  var animBusy = false;
  var animTimers = [];
  var onAnimComplete = null;
  var soundOn = true;
  var audioCtx = null;

  var rotX = 14;
  var rotY = -18;
  var dragging3d = false;
  var startX = 0;
  var startY = 0;

  function initCoins() {
    var rawList = [];
    var totals = {};

    ERA_ROWS.forEach(function (row) {
      DENOMS.forEach(function (denom) {
        var man = row.m[denom] || 0;
        if (man <= 0) return;
        var exactMintage = Math.round(man * 10000);
        var id = denom + "-" + row.era + "-" + row.year;
        rawList.push({
          id: id,
          era: row.era,
          year: row.year,
          ad: row.ad,
          denom: denom,
          label: row.jp,
          mintage: exactMintage
        });
        totals[denom] = (totals[denom] || 0) + exactMintage;
      });
    });

    // 額面ごとに発行枚数が少ない順に並べ、累積出現率でレア度を判定
    var rarityById = {};
    DENOMS.forEach(function (denom) {
      var group = rawList
        .filter(function (c) { return c.denom === denom; })
        .sort(function (a, b) { return a.mintage - b.mintage; });
      var total = totals[denom] || 1;
      var cumProb = 0;

      group.forEach(function (c) {
        cumProb += c.mintage / total;
        if (cumProb <= 0.001) rarityById[c.id] = "SSR";
        else if (cumProb <= 0.01) rarityById[c.id] = "SR";
        else if (cumProb <= 0.10) rarityById[c.id] = "R";
        else rarityById[c.id] = "N";
      });
    });

    coins = rawList.map(function (c) {
      var prob = c.mintage / totals[c.denom];
      var item = {
        id: c.id,
        era: c.era,
        year: c.year,
        ad: c.ad,
        denom: c.denom,
        label: c.label,
        mintage: c.mintage,
        prob: prob,
        rarity: rarityById[c.id] || "N"
      };
      coinMap[item.id] = item;
      return item;
    });
  }

  function changeToDenoms(changeYen) {
    var list = [];
    var rem = Math.max(0, Math.floor(changeYen));
    DENOMS.slice().reverse().forEach(function (d) {
      var count = Math.floor(rem / d);
      for (var i = 0; i < count; i++) list.push(d);
      rem %= d;
    });
    return list;
  }

  function drawCoin(denom) {
    var pool = coins.filter(function (c) { return c.denom === denom; });
    var total = pool.reduce(function (s, c) { return s + c.mintage; }, 0);
    var r = Math.random() * total;
    for (var i = 0; i < pool.length; i++) {
      r -= pool[i].mintage;
      if (r <= 0) return pool[i];
    }
    return pool[pool.length - 1];
  }

  function getAudioCtx() {
    if (!soundOn) return null;
    try {
      if (!audioCtx) {
        var Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) audioCtx = new Ctx();
      }
      if (!audioCtx) return null;
      if (audioCtx.state === "suspended") audioCtx.resume().catch(function () {});
      return audioCtx;
    } catch (e) {
      return null;
    }
  }

  function playBeep(freq, dur, vol) {
    var ctx = getAudioCtx();
    if (!ctx) return;
    try {
      var now = ctx.currentTime;
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.exponentialRampToValueAtTime(vol || 0.05, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    } catch (e) {}
  }

  function sfxScan() {
    var ctx = getAudioCtx();
    if (!ctx) return;
    try {
      var now = ctx.currentTime;
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(2050, now);
      osc.frequency.setValueAtTime(2480, now + 0.045);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.045, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    } catch (e) {}
  }

  function sfxCoinClink(offsetSec, pitchScale) {
    var ctx = getAudioCtx();
    if (!ctx) return;
    try {
      var t = ctx.currentTime + (offsetSec || 0);
      var scale = pitchScale || 1;
      var freqs = [2850 * scale, 4320 * scale, 6150 * scale];
      freqs.forEach(function (f, idx) {
        var osc = ctx.createOscillator();
        var g = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(f, t);
        var peak = idx === 0 ? 0.045 : idx === 1 ? 0.032 : 0.018;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14 + idx * 0.03);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.22);
      });
    } catch (e) {}
  }

  function sfxCoinShower(count) {
    var n = Math.min(Math.max(count, 2), 14);
    for (var i = 0; i < n; i++) {
      var delay = i * 0.036 + Math.random() * 0.018;
      var pitch = 0.88 + Math.random() * 0.34;
      sfxCoinClink(delay, pitch);
    }
  }

  function sfxPuchun() {
    var ctx = getAudioCtx();
    if (!ctx) return;
    try {
      var now = ctx.currentTime;
      // Sub-bass impact drop
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.32);
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.38);

      // Sharp CRT shutoff click
      var osc2 = ctx.createOscillator();
      var g2 = ctx.createGain();
      osc2.type = "sawtooth";
      osc2.frequency.setValueAtTime(1400, now);
      osc2.frequency.exponentialRampToValueAtTime(180, now + 0.08);
      g2.gain.setValueAtTime(0.07, now);
      g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
      osc2.connect(g2);
      g2.connect(ctx.destination);
      osc2.start(now);
      osc2.stop(now + 0.1);
    } catch (e) {}
  }

  function sfxKyuin() {
    var ctx = getAudioCtx();
    if (!ctx) return;
    try {
      var now = ctx.currentTime;
      [0, 0.17].forEach(function (offset) {
        var t = now + offset;
        var osc = ctx.createOscillator();
        var g = ctx.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(620, t);
        osc.frequency.exponentialRampToValueAtTime(2480, t + 0.13);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.075, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.17);
      });
    } catch (e) {}
  }

  function sfxFanfare(rarity) {
    var ctx = getAudioCtx();
    if (!ctx) return;
    try {
      var now = ctx.currentTime;
      var notes;
      if (rarity === "SSR") {
        notes = [
          { f: 523.25, t: 0.00, d: 0.14, v: 0.07 },
          { f: 659.25, t: 0.09, d: 0.14, v: 0.07 },
          { f: 783.99, t: 0.18, d: 0.14, v: 0.075 },
          { f: 1046.5, t: 0.28, d: 0.52, v: 0.09 },
          { f: 1318.5, t: 0.28, d: 0.52, v: 0.065 },
          { f: 1567.98, t: 0.34, d: 0.52, v: 0.065 }
        ];
      } else if (rarity === "SR") {
        notes = [
          { f: 587.33, t: 0.00, d: 0.12, v: 0.065 },
          { f: 739.99, t: 0.09, d: 0.12, v: 0.065 },
          { f: 880.00, t: 0.18, d: 0.12, v: 0.07 },
          { f: 1174.66, t: 0.27, d: 0.38, v: 0.08 }
        ];
      } else if (rarity === "R") {
        notes = [
          { f: 659.25, t: 0.00, d: 0.12, v: 0.05 },
          { f: 880.00, t: 0.09, d: 0.22, v: 0.055 }
        ];
      } else {
        notes = [{ f: 784, t: 0.00, d: 0.18, v: 0.045 }];
      }

      notes.forEach(function (n) {
        var osc = ctx.createOscillator();
        var g = ctx.createGain();
        osc.type = rarity === "SSR" ? "triangle" : "sine";
        osc.frequency.setValueAtTime(n.f, now + n.t);
        g.gain.setValueAtTime(0.001, now + n.t);
        g.gain.linearRampToValueAtTime(n.v, now + n.t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now + n.t);
        osc.stop(now + n.t + n.d + 0.03);
      });
    } catch (e) {}
  }

  function triggerFlash(cls) {
    var el = document.getElementById("fxFlash");
    if (!el) return;
    el.className = "fx-flash";
    void el.offsetWidth;
    el.className = "fx-flash " + cls;
  }

  function triggerShake(cls) {
    var ov = document.getElementById("checkoutOverlay");
    if (!ov) return;
    ov.classList.remove("shake-soft", "shake-hard");
    void ov.offsetWidth;
    ov.classList.add(cls);
  }

  function triggerCutin(rarity) {
    var cutin = document.getElementById("fxCutin");
    var sub = document.getElementById("fxCutinSub");
    var main = document.getElementById("fxCutinMain");
    if (!cutin || !sub || !main) return;
    cutin.className = "fx-cutin";
    void cutin.offsetWidth;
    if (rarity === "SSR") {
      sub.textContent = "✨ MIRACLE RARE CHANGE ✨";
      main.textContent = "SSR 確定!!";
      cutin.className = "fx-cutin show-SSR";
    } else if (rarity === "SR") {
      sub.textContent = "🌟 GOLDEN CHANCE 🌟";
      main.textContent = "SR 確定!";
      cutin.className = "fx-cutin show-SR";
    }
  }

  function spawnConfetti(rarity) {
    var box = document.getElementById("fxConfetti");
    if (!box) return;
    box.innerHTML = "";
    var count = rarity === "SSR" ? 48 : rarity === "SR" ? 26 : 12;
    var colors =
      rarity === "SSR"
        ? ["#f43f5e", "#facc15", "#34d399", "#38bdf8", "#a855f7", "#ffffff"]
        : rarity === "SR"
        ? ["#fde047", "#f59e0b", "#fef9c3", "#fb923c", "#ffffff"]
        : ["#93c5fd", "#60a5fa", "#dbeafe", "#ffffff"];

    var html = "";
    for (var i = 0; i < count; i++) {
      var angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      var dist = 90 + Math.random() * 210;
      var tx = Math.cos(angle) * dist;
      var ty = Math.sin(angle) * dist - 30;
      var rot = Math.round((Math.random() > 0.5 ? 1 : -1) * (240 + Math.random() * 480));
      var w = 6 + Math.floor(Math.random() * 7);
      var h = 10 + Math.floor(Math.random() * 10);
      var dur = (0.85 + Math.random() * 0.65).toFixed(2) + "s";
      var delay = (Math.random() * 0.14).toFixed(2) + "s";
      var color = colors[i % colors.length];
      html +=
        '<span class="confetti-piece" style="width:' + w + 'px;height:' + h + 'px;background:' + color + ';' +
        '--tx:' + tx.toFixed(0) + 'px;--ty:' + ty.toFixed(0) + 'px;--rot:' + rot + 'deg;--dur:' + dur + ';--delay:' + delay + ';"></span>';
    }
    box.innerHTML = html;
  }

  function resetCheckoutFx() {
    var ov = document.getElementById("checkoutOverlay");
    if (ov) ov.classList.remove("fx-bg-R", "fx-bg-SR", "fx-bg-SSR", "shake-soft", "shake-hard");
    var flash = document.getElementById("fxFlash");
    if (flash) flash.className = "fx-flash";
    var bo = document.getElementById("fxBlackout");
    if (bo) bo.classList.remove("active");
    var cutin = document.getElementById("fxCutin");
    if (cutin) cutin.className = "fx-cutin";
    var conf = document.getElementById("fxConfetti");
    if (conf) conf.innerHTML = "";
    var rcp = document.querySelector(".receipt-paper");
    if (rcp) rcp.classList.remove("glow-SR", "glow-SSR");
  }

  function switchTab(tab) {
    var isGacha = tab === "gacha";
    document.getElementById("viewGacha").classList.toggle("hidden", !isGacha);
    document.getElementById("viewAlbum").classList.toggle("hidden", isGacha);
    document.getElementById("navGacha").classList.toggle("active", isGacha);
    document.getElementById("navAlbum").classList.toggle("active", !isGacha);
    if (!isGacha) {
      unseenNew = 0;
      document.getElementById("navNewDot").classList.add("hidden");
      renderTejiAlbum();
    }
  }

  function clearAnimTimers() {
    while (animTimers.length) clearTimeout(animTimers.pop());
  }

  function endCheckoutAnim() {
    clearAnimTimers();
    resetCheckoutFx();
    document.getElementById("checkoutOverlay").classList.add("hidden");
    animBusy = false;
    if (typeof onAnimComplete === "function") {
      var fn = onAnimComplete;
      onAnimComplete = null;
      fn();
    }
  }

  function startCheckoutAnim(price, pay, change, drawn, bestRarity, callback) {
    animBusy = true;
    onAnimComplete = callback;
    resetCheckoutFx();

    var overlay = document.getElementById("checkoutOverlay");
    var trayBox = document.getElementById("trayBox");
    var trayWait = document.getElementById("trayWait");
    var trayDropZone = document.getElementById("trayDropZone");
    var receiptEl = document.querySelector(".receipt-paper");

    var lines = [];
    if (price === 1) {
      lines.push({ name: "1円チョコ", price: 1 });
    } else {
      var rem = price;
      for (var i = 0; i < ITEMS.length; i++) {
        if (rem - ITEMS[i].price >= 10 && lines.length < 2) {
          lines.push(ITEMS[i]);
          rem -= ITEMS[i].price;
        }
      }
      if (rem > 0) lines.push({ name: "お買い物商品", price: rem });
    }

    document.getElementById("receiptLines").innerHTML = lines.map(function (it) {
      return '<div style="display:flex;justify-content:space-between;margin-bottom:2px;">' +
        '<span>' + it.name + '</span><span>¥' + it.price.toLocaleString() + '</span></div>';
    }).join("");
    document.getElementById("rcpTotal").textContent = "¥" + price.toLocaleString();
    document.getElementById("rcpPay").textContent = "¥" + pay.toLocaleString();
    document.getElementById("rcpChange").textContent = "¥" + change.toLocaleString();

    trayBox.className = "coin-tray";
    trayWait.classList.remove("hidden");
    trayDropZone.innerHTML = "";
    document.getElementById("posStatusText").textContent = "● お会計中";
    document.getElementById("posLcdTitle").textContent = "お会計金額";
    document.getElementById("posLcdPay").textContent = "お預かり ¥" + pay.toLocaleString();
    document.getElementById("posLcdNum").textContent = "¥" + price.toLocaleString();
    document.getElementById("animCaption").textContent = "ピッ！お会計 ¥" + price.toLocaleString();
    document.getElementById("animSub").textContent = "レシート印字＆釣銭を計算中…";

    overlay.classList.remove("hidden");
    sfxScan();

    function dropCoinsToTray() {
      document.getElementById("posStatusText").textContent = "● 釣銭排出";
      trayWait.classList.add("hidden");
      trayDropZone.innerHTML = drawn.map(function (c, idx) {
        var auraCls = c.rarity !== "N" ? " coin-aura-" + c.rarity : "";
        return '<div class="drop-coin' + auraCls + '" style="animation-delay:' + Math.min(idx * 42, 380) + 'ms;">' +
          coinIconHTML(c.denom, c.label, 46, "front") +
        '</div>';
      }).join("");
      sfxCoinShower(drawn.length);
    }

    animTimers.push(setTimeout(function () {
      document.getElementById("posLcdTitle").textContent = "お釣り金額";
      document.getElementById("posLcdNum").textContent = "¥" + change.toLocaleString();
      document.getElementById("animCaption").textContent = "お釣り ¥" + change.toLocaleString() + " 排出！";
      document.getElementById("animSub").textContent = "釣銭口から硬貨が転がり落ちる…";
    }, 260));

    if (bestRarity === "SSR") {
      // 溜め：プチュン暗転！
      animTimers.push(setTimeout(function () {
        var bo = document.getElementById("fxBlackout");
        if (bo) bo.classList.add("active");
        sfxPuchun();
      }, 520));

      // 爆発：レインボーフラッシュ + キュイン + カットイン + 画面シェイク + 紙吹雪 + 硬貨排出
      animTimers.push(setTimeout(function () {
        var bo = document.getElementById("fxBlackout");
        if (bo) bo.classList.remove("active");
        overlay.classList.add("fx-bg-SSR");
        if (receiptEl) receiptEl.classList.add("glow-SSR");
        trayBox.className = "coin-tray ssr";
        triggerFlash("flash-rainbow");
        triggerShake("shake-hard");
        triggerCutin("SSR");
        spawnConfetti("SSR");
        sfxKyuin();
        dropCoinsToTray();
        document.getElementById("animCaption").textContent = "🌈 神引き！SSR硬貨排出！！";
        document.getElementById("animSub").textContent = "超激レア年号がお釣りに紛れ込んだ！！";
      }, 980));

      animTimers.push(setTimeout(function () {
        sfxFanfare("SSR");
      }, 1360));

      animTimers.push(setTimeout(endCheckoutAnim, 2550));
    } else if (bestRarity === "SR") {
      animTimers.push(setTimeout(function () {
        overlay.classList.add("fx-bg-SR");
        if (receiptEl) receiptEl.classList.add("glow-SR");
        trayBox.className = "coin-tray sr";
        triggerFlash("flash-gold");
        triggerShake("shake-soft");
        triggerCutin("SR");
        spawnConfetti("SR");
        dropCoinsToTray();
        sfxFanfare("SR");
        document.getElementById("animCaption").textContent = "✨ 大当たり！SR硬貨排出！";
        document.getElementById("animSub").textContent = "キラリと光るレア硬貨を発見！";
      }, 540));

      animTimers.push(setTimeout(endCheckoutAnim, 1950));
    } else if (bestRarity === "R") {
      animTimers.push(setTimeout(function () {
        overlay.classList.add("fx-bg-R");
        trayBox.className = "coin-tray r-glow";
        triggerFlash("flash-white");
        spawnConfetti("R");
        dropCoinsToTray();
        sfxFanfare("R");
        document.getElementById("animCaption").textContent = "💎 レア硬貨（R）排出！";
        document.getElementById("animSub").textContent = "ちょっと珍しい年号が出た！";
      }, 540));

      animTimers.push(setTimeout(endCheckoutAnim, 1550));
    } else {
      animTimers.push(setTimeout(function () {
        dropCoinsToTray();
      }, 540));

      animTimers.push(setTimeout(endCheckoutAnim, 1360));
    }
  }

  function runGacha(price, pay) {
    if (animBusy) return;
    var errBox = document.getElementById("customErr");
    var change = pay - price;
    if (!Number.isFinite(price) || price < 1 || change <= 0) {
      errBox.textContent = "会計金額は1円以上、支払額より小さくしてください。";
      errBox.classList.remove("hidden");
      return;
    }
    errBox.classList.add("hidden");
    closeResultModal();

    var denoms = changeToDenoms(change);
    var drawn = denoms.map(function (d) {
      var base = drawCoin(d);
      var isNew = !ownedSet.has(base.id);
      if (isNew) {
        ownedSet.add(base.id);
        unseenNew += 1;
      }
      return {
        id: base.id,
        era: base.era,
        denom: base.denom,
        label: base.label,
        mintage: base.mintage,
        prob: base.prob,
        rarity: base.rarity,
        isNew: isNew
      };
    });

    saveOwned(ownedSet);
    updateProgress();
    if (unseenNew > 0) document.getElementById("navNewDot").classList.remove("hidden");
    lastDrawn = drawn;

    var sorted = drawn.slice().sort(function (a, b) {
      var diff = RARITY_RANK[a.rarity] - RARITY_RANK[b.rarity];
      return diff !== 0 ? diff : b.denom - a.denom;
    });
    var best = sorted[0];
    activeEra = best.era;

    startCheckoutAnim(price, pay, change, drawn, best.rarity, function () {
      renderResultModal(price, pay, change, sorted, best);
      document.getElementById("resultModal").classList.remove("hidden");
      if (best.rarity === "N") playBeep(784, 0.16, 0.045); else sfxCoinClink(0, 1.15);
    });
  }

  function renderResultModal(price, pay, change, sorted, best) {
    var head = document.getElementById("resBanner");
    head.className = "modal-head " + best.rarity;
    document.getElementById("resSubTag").textContent = best.rarity + " RANK PULL";
    document.getElementById("resTitle").textContent =
      best.rarity === "SSR" ? "神引き！SSR硬貨排出！！" :
      best.rarity === "SR" ? "大当たり！SR硬貨排出！" : "お釣りガチャ結果！";

    document.getElementById("resSummary").textContent =
      "会計 ¥" + price + " → お釣り ¥" + change + "（" + sorted.length + "枚）";

    var newCnt = sorted.filter(function (c) { return c.isNew; }).length;
    document.getElementById("resNewPill").textContent = "NEW: " + newCnt + "枚";

    var grid = document.getElementById("resGrid");
    grid.innerHTML = sorted.map(function (c, idx) {
      return '<button type="button" class="result-card rarity-' + c.rarity + '" data-res-idx="' + idx + '">' +
        (c.isNew ? '<span class="new-chip">NEW!</span>' : '') +
        '<span class="r-tag tag-' + c.rarity + '" style="margin-bottom:6px;">' + c.rarity + '</span>' +
        coinIconHTML(c.denom, c.label, 58, "front") +
        '<div style="font-size:12px;font-weight:900;color:#0f172a;margin-top:6px;">' + c.denom + '円玉</div>' +
        '<div style="font-size:11px;font-weight:800;color:#334155;">' + c.label + '</div>' +
        '<div style="font-size:10px;color:#64748b;">確率 ' + (c.prob * 100).toFixed(2) + '%</div>' +
      '</button>';
    }).join("");

    grid.onclick = function (e) {
      var card = e.target.closest("[data-res-idx]");
      if (!card) return;
      var idx = Number(card.getAttribute("data-res-idx"));
      if (sorted[idx]) open3dInspector(sorted[idx]);
    };

    document.getElementById("shareToast").classList.add("hidden");
  }

  function closeResultModal() {
    document.getElementById("resultModal").classList.add("hidden");
  }

  /* ==================== RARITY 3D STAGE & INSPECTOR ==================== */
  function applyRarityStage(rarity) {
    var modal = document.getElementById("inspectorModal");
    var particles = document.getElementById("stageParticles");
    var caption = document.getElementById("inspStageCaption");

    modal.className = "inspector-overlay stage-" + rarity;
    particles.innerHTML = "";

    if (rarity === "N") {
      caption.textContent = "STANDARD STUDIO ／ ドラッグで3D回転";
      return;
    }

    var count = rarity === "SSR" ? 22 : rarity === "SR" ? 14 : 8;
    caption.textContent =
      rarity === "SSR" ? "✨ SSR PRISM AURA ／ ドラッグで3D回転" :
      rarity === "SR" ? "🌟 SR GOLDEN SUNBEAM ／ ドラッグで3D回転" :
      "💎 R ROYAL SPOTLIGHT ／ ドラッグで3D回転";

    var palette =
      rarity === "SSR" ? ["#fef08a", "#f472b6", "#38bdf8", "#a78bfa", "#34d399"] :
      rarity === "SR" ? ["#fde047", "#fbbf24", "#fef9c3", "#fb923c"] :
      ["#93c5fd", "#60a5fa", "#dbeafe"];

    var html = "";
    for (var i = 0; i < count; i++) {
      var leftPct = ((i * 37 + 13) % 92) + 4;
      var topPct = ((i * 53 + 19) % 80) + 10;
      var sizePx = rarity === "SSR" ? (4 + (i % 5)) : (3 + (i % 3));
      var dur = (2.1 + (i % 5) * 0.45).toFixed(2) + "s";
      var delay = ((i % 7) * 0.25).toFixed(2) + "s";
      var color = palette[i % palette.length];
      html +=
        '<span class="spark-dot" style="left:' + leftPct + '%;top:' + topPct + '%;width:' + sizePx + 'px;height:' + sizePx + 'px;' +
        'background:' + color + ';box-shadow:0 0 ' + (sizePx * 2.4) + 'px ' + color + ';--dur:' + dur + ';--delay:' + delay + ';"></span>';
    }
    particles.innerHTML = html;
  }

  function apply3dTransform() {
    var body = document.getElementById("coin3dBody");
    var glare = document.getElementById("coinGlare");
    var faceLabel = document.getElementById("inspFaceLabel");
    if (!body || !glare || !faceLabel) return;

    body.style.transform = "rotateX(" + rotX.toFixed(1) + "deg) rotateY(" + rotY.toFixed(1) + "deg)";

    var gx = 50 - Math.max(-45, Math.min(45, rotY)) * 0.95;
    var gy = 50 + Math.max(-45, Math.min(45, rotX)) * 0.95;
    glare.style.background =
      "radial-gradient(circle at " + gx.toFixed(1) + "% " + gy.toFixed(1) + "%, rgba(255,255,255,0.65) 0%, rgba(255,255,255,0.14) 36%, transparent 68%)";

    var normY = ((rotY % 360) + 360) % 360;
    var showingBack = normY > 90 && normY < 270;
    faceLabel.textContent = showingBack ? "裏面（額面・伝統文様）" : "表面（年号・発行年）";
  }

  function buildCoin3dEdge(coin, frontFace, backFace) {
    var edgeEl = document.getElementById("coinEdge");
    var glareEl = document.getElementById("coinGlare");
    if (!edgeEl) return;

    var denom = coin.denom;
    var isGiza10 = (denom === 10 && coin.era === "showa" && coin.year >= 26 && coin.year <= 33);
    var hasReeding = (denom === 50 || denom === 100 || denom === 500 || isGiza10);
    var isCupro500 = (denom === 500 && (coin.era === "showa" || (coin.era === "heisei" && coin.year <= 11)));

    // 3Dで見栄えする厚み（px）
    var thickness =
      denom === 500 ? 20 :
      denom === 50 || denom === 100 ? 17 :
      denom === 5 || denom === 10 ? 15 : 14;
    var halfT = thickness / 2;

    frontFace.style.transform = "translateZ(" + halfT + "px)";
    backFace.style.transform = "rotateY(180deg) translateZ(" + halfT + "px)";
    frontFace.style.boxShadow = "none";
    backFace.style.boxShadow = "none";
    if (glareEl) {
      glareEl.style.transform = "translateZ(" + (halfT + 0.5) + "px)";
    }

    // 側面の色設定（HSLで角度ごとの陰影を直接計算し、filterを使わない）
    var hue, sat, lBase;
    if (denom === 5 || (denom === 500 && !isCupro500)) {
      hue = 45; sat = 78; lBase = 54; // 黄銅・ニッケル黄銅
    } else if (denom === 10) {
      hue = 24; sat = 60; lBase = 42; // 青銅
    } else {
      hue = 215; sat = 18; lBase = 68; // アルミ・白銅
    }

    var segCount = 48;
    var radius = 95.2;
    var segHeight = (2 * radius * Math.tan(Math.PI / segCount)) + 1.0;
    var html = "";

    for (var i = 0; i < segCount; i++) {
      var deg = (360 / segCount) * i;
      var rad = (deg * Math.PI) / 180;
      var delta = Math.round(16 * Math.cos(rad - Math.PI / 4));
      var lHi = Math.min(92, Math.max(20, lBase + 16 + delta));
      var lMid = Math.min(82, Math.max(15, lBase + delta));
      var lLo = Math.min(65, Math.max(8, lBase - 22 + delta));

      var cHi = "hsl(" + hue + "," + sat + "%," + lHi + "%)";
      var cMid = "hsl(" + hue + "," + sat + "%," + lMid + "%)";
      var cLo = "hsl(" + hue + "," + sat + "%," + lLo + "%)";

      var bg = hasReeding
        ? "repeating-linear-gradient(0deg, " + cHi + " 0px 1.6px, " + cMid + " 1.6px 2.3px, " + cLo + " 2.3px 3.6px)"
        : "linear-gradient(90deg, " + cLo + " 0%, " + cHi + " 35%, " + cMid + " 70%, " + cLo + " 100%)";

      html +=
        '<div class="coin-edge-seg" style="' +
          'width:' + thickness + 'px;' +
          'height:' + segHeight.toFixed(2) + 'px;' +
          'margin-left:' + (-thickness / 2).toFixed(2) + 'px;' +
          'margin-top:' + (-segHeight / 2).toFixed(2) + 'px;' +
          'background:' + bg + ';' +
          'transform:rotateZ(' + deg.toFixed(2) + 'deg) translateX(' + radius + 'px) rotateY(90deg);' +
        '"></div>';
    }
    edgeEl.innerHTML = html;
  }

  function open3dInspector(coin) {
    var modal = document.getElementById("inspectorModal");
    var rarity = coin.rarity || "N";
    var badge = document.getElementById("inspRarityBadge");
    badge.className = "r-tag tag-" + rarity;
    badge.textContent = rarity + " RANK";

    applyRarityStage(rarity);

    document.getElementById("inspTitle").textContent = coin.denom + "円玉（" + coin.label + "）";
    document.getElementById("inspMeta").textContent =
      "出現率 " + (coin.prob * 100).toFixed(2) + "% ／ 発行 " + coin.mintage.toLocaleString() + "枚";

    var frontFace = document.getElementById("coinFaceFront");
    var backFace = document.getElementById("coinFaceBack");
    buildCoin3dEdge(coin, frontFace, backFace);
    frontFace.innerHTML = createCoinSVG(coin.denom, coin.label, 200, "front");
    backFace.innerHTML = createCoinSVG(coin.denom, coin.label, 200, "back");

    rotX = 14;
    rotY = -18;
    apply3dTransform();
    modal.style.display = "flex";
  }

  function close3dInspector() {
    var modal = document.getElementById("inspectorModal");
    modal.style.display = "none";
    document.getElementById("stageParticles").innerHTML = "";
  }

  function setup3dDrag() {
    var stage = document.getElementById("inspectorStage");

    function onStart(x, y) {
      dragging3d = true;
      startX = x;
      startY = y;
    }

    function onMove(x, y) {
      if (!dragging3d) return;
      var dx = x - startX;
      var dy = y - startY;
      startX = x;
      startY = y;
      rotY += dx * 0.75;
      rotX = Math.max(-75, Math.min(75, rotX - dy * 0.75));
      apply3dTransform();
    }

    function onEnd() {
      dragging3d = false;
    }

    stage.addEventListener("mousedown", function (e) {
      onStart(e.clientX, e.clientY);
    });
    window.addEventListener("mousemove", function (e) {
      onMove(e.clientX, e.clientY);
    });
    window.addEventListener("mouseup", onEnd);

    stage.addEventListener("touchstart", function (e) {
      if (e.touches && e.touches[0]) {
        onStart(e.touches[0].clientX, e.touches[0].clientY);
      }
    }, { passive: true });
    stage.addEventListener("touchmove", function (e) {
      if (e.touches && e.touches[0]) {
        e.preventDefault();
        onMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    }, { passive: false });
    stage.addEventListener("touchend", onEnd);

    document.getElementById("btnFlip3d").addEventListener("click", function () {
      var normY = ((rotY % 360) + 360) % 360;
      var showingBack = normY > 90 && normY < 270;
      rotY = showingBack ? 0 : 180;
      rotX = 10;
      apply3dTransform();
      playBeep(1400, 0.08, 0.03);
    });
  }

  /* ==================== TEJI-STYLE COIN ALBUM ==================== */
  function getEraStats(era) {
    var eraCoins = coins.filter(function (c) { return c.era === era; });
    var owned = eraCoins.filter(function (c) { return ownedSet.has(c.id); }).length;
    return { owned: owned, total: eraCoins.length };
  }

  function updateProgress() {
    var total = coins.length;
    var ownedCount = coins.filter(function (c) { return ownedSet.has(c.id); }).length;
    var pct = total ? ((ownedCount / total) * 100).toFixed(1) : "0.0";
    var label = ownedCount + " / " + total + " 種 (" + pct + "%)";
    document.getElementById("progressText").textContent = label;
    document.getElementById("progressFill").style.width = pct + "%";
    document.getElementById("resRateText").textContent = "図鑑: " + label;

    var sStat = getEraStats("showa");
    var hStat = getEraStats("heisei");
    var rStat = getEraStats("reiwa");
    document.getElementById("tabStatShowa").textContent = sStat.owned + " / " + sStat.total + " 種";
    document.getElementById("tabStatHeisei").textContent = hStat.owned + " / " + hStat.total + " 種";
    document.getElementById("tabStatReiwa").textContent = rStat.owned + " / " + rStat.total + " 種";
  }

  function renderTejiAlbum() {
    updateProgress();

    var tabs = document.querySelectorAll(".era-book-tab");
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle("active", tabs[i].getAttribute("data-era") === activeEra);
    }

    var binder = document.getElementById("tejiBinder");
    binder.className = "teji-binder " + activeEra;

    var titles = {
      showa: "昭和普通貨幣アルバム",
      heisei: "平成普通貨幣アルバム",
      reiwa: "令和普通貨幣アルバム"
    };
    document.getElementById("tejiBookHeading").textContent = titles[activeEra];

    var stat = getEraStats(activeEra);
    var eraPct = stat.total ? ((stat.owned / stat.total) * 100).toFixed(1) : "0.0";
    document.getElementById("tejiEraProgress").textContent =
      "収録 " + stat.owned + " / " + stat.total + " 種 (" + eraPct + "%)";

    var filterMode = document.getElementById("albumFilterMode").value;
    var rows = ERA_ROWS.filter(function (r) {
      if (r.era !== activeEra) return false;
      if (filterMode === "OWNED_ROW") {
        return DENOMS.some(function (d) {
          return ownedSet.has(d + "-" + r.era + "-" + r.year);
        });
      }
      if (filterMode === "RARE_ROW") {
        return DENOMS.some(function (d) {
          var c = coinMap[d + "-" + r.era + "-" + r.year];
          return c && (c.rarity === "SSR" || c.rarity === "SR");
        });
      }
      return true;
    });

    var container = document.getElementById("tejiRowsContainer");
    if (!rows.length) {
      container.innerHTML =
        '<div style="text-align:center;padding:24px 8px;color:#94a3b8;font-size:12px;font-weight:700;">' +
          '該当する年号ページがありません' +
        '</div>';
      return;
    }

    container.innerHTML = rows.map(function (row) {
      var pocketsHTML = DENOMS.map(function (denom) {
        var id = denom + "-" + row.era + "-" + row.year;
        var coin = coinMap[id];

        if (!coin) {
          return '<div class="teji-pocket unissued" title="未発行">—</div>';
        }

        var isOwned = ownedSet.has(id);
        if (isOwned) {
          return '<button type="button" class="teji-pocket owned" data-pocket-id="' + id + '">' +
            coinIconHTML(denom, coin.label, 38, "front") +
            '<span class="pocket-rarity-dot tag-' + coin.rarity + '">' + coin.rarity + '</span>' +
          '</button>';
        }

        return '<div class="teji-pocket" title="未入手: ' + coin.label + ' ' + denom + '円玉">' +
          '<div class="pocket-empty-circle">' + denom + '円</div>' +
          '<div class="pocket-foil-print">' + coin.label + '</div>' +
        '</div>';
      }).join("");

      return '<div class="teji-year-row">' +
        '<div class="teji-year-label">' +
          '<span class="teji-year-jp">' + row.jp + '</span>' +
          '<span class="teji-year-ad">' + row.ad + '</span>' +
        '</div>' +
        pocketsHTML +
      '</div>';
    }).join("");
  }

  function renderShowcase() {
    var grid = document.getElementById("showcaseGrid");
    var samples = [
      coinMap["1-reiwa-3"] || coins[0],
      coinMap["5-heisei-22"] || coins[1],
      coinMap["10-showa-64"] || coins[2],
      coinMap["50-showa-62"] || coins[3],
      coinMap["100-heisei-13"] || coins[4],
      coinMap["500-showa-62"] || coins[5]
    ];
    grid.innerHTML = samples.map(function (c) {
      return '<button type="button" class="showcase-item" data-show-id="' + c.id + '">' +
        coinIconHTML(c.denom, c.label, 46, "front") +
        '<span style="font-size:11px;font-weight:800;color:#334155;">' + c.denom + '円</span>' +
        '<span class="showcase-year">' + c.label + '</span>' +
      '</button>';
    }).join("");
  }

  function shareX() {
    if (!lastDrawn.length) return;
    var best = lastDrawn.slice().sort(function (a, b) {
      return RARITY_RANK[a.rarity] - RARITY_RANK[b.rarity];
    })[0];
    var ownedCount = coins.filter(function (c) { return ownedSet.has(c.id); }).length;
    var shareUrl = window.location.origin + window.location.pathname;
    var text =
      "お釣りガチャで【" + best.rarity + " " + best.denom + "円玉（" + best.label + "）】をGET！\n" +
      "今回の排出：" + lastDrawn.length + "枚 ／ 図鑑収録：" + ownedCount + "/" + coins.length + "種\n" +
      "#お釣りガチャ";

    var url =
      "https://twitter.com/intent/tweet?text=" + encodeURIComponent(text) +
      "&url=" + encodeURIComponent(shareUrl);
    var win = null;
    try {
      win = window.open(url, "_blank", "noopener,noreferrer");
    } catch (e) {}

    if (!win) {
      var copyText = text + "\n" + shareUrl;
      try {
        var ta = document.createElement("textarea");
        ta.value = copyText;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      } catch (e) {}
      var toast = document.getElementById("shareToast");
      toast.textContent = "📋 ポスト用テキストをコピーしました！\n" + copyText;
      toast.classList.remove("hidden");
    }
  }

  function bindEvents() {
    document.getElementById("btnPull1000").addEventListener("click", function () {
      lastMode = "1000";
      runGacha(Math.floor(Math.random() * 989) + 1, 1000);
    });
    document.getElementById("btnPull15").addEventListener("click", function () {
      lastMode = "15";
      runGacha(1, 1000);
    });
    document.getElementById("btnPullCustom").addEventListener("click", function () {
      lastMode = "custom";
      var p = Number(document.getElementById("inputPrice").value);
      var pay = Number(document.getElementById("selectPay").value);
      lastCustom = { price: p, pay: pay };
      runGacha(p, pay);
    });
    document.getElementById("btnResAgain").addEventListener("click", function () {
      if (lastMode === "15") runGacha(1, 1000);
      else if (lastMode === "custom") runGacha(lastCustom.price, lastCustom.pay);
      else runGacha(Math.floor(Math.random() * 989) + 1, 1000);
    });

    document.getElementById("navGacha").addEventListener("click", function () { switchTab("gacha"); });
    document.getElementById("navAlbum").addEventListener("click", function () { switchTab("album"); });

    document.getElementById("btnSkipAnim").addEventListener("click", endCheckoutAnim);
    document.getElementById("btnResCloseX").addEventListener("click", closeResultModal);
    document.getElementById("btnResCloseBottom").addEventListener("click", closeResultModal);
    document.getElementById("resultModal").addEventListener("click", function (e) {
      if (e.target && e.target.id === "resultModal") closeResultModal();
    });

    document.getElementById("btnInspCloseX").addEventListener("click", close3dInspector);
    document.getElementById("btnInspCloseBottom").addEventListener("click", close3dInspector);

    document.getElementById("btnShareX").addEventListener("click", shareX);

    document.getElementById("btnSound").addEventListener("click", function () {
      soundOn = !soundOn;
      this.textContent = soundOn ? "🔊 ON" : "🔇 OFF";
    });

    document.getElementById("showcaseGrid").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-show-id]");
      if (!btn) return;
      var id = btn.getAttribute("data-show-id");
      if (coinMap[id]) open3dInspector(coinMap[id]);
    });

    var eraTabs = document.querySelectorAll(".era-book-tab");
    for (var i = 0; i < eraTabs.length; i++) {
      eraTabs[i].addEventListener("click", function () {
        activeEra = this.getAttribute("data-era") || "showa";
        renderTejiAlbum();
      });
    }

    document.getElementById("albumFilterMode").addEventListener("change", renderTejiAlbum);

    document.getElementById("tejiRowsContainer").addEventListener("click", function (e) {
      var pocket = e.target.closest("[data-pocket-id]");
      if (!pocket) return;
      var id = pocket.getAttribute("data-pocket-id");
      if (coinMap[id] && ownedSet.has(id)) {
        open3dInspector(coinMap[id]);
      }
    });

    document.getElementById("btnResetAsk").addEventListener("click", function () {
      document.getElementById("resetConfirm").classList.remove("hidden");
    });
    document.getElementById("btnResetNo").addEventListener("click", function () {
      document.getElementById("resetConfirm").classList.add("hidden");
    });
    document.getElementById("btnResetYes").addEventListener("click", function () {
      ownedSet.clear();
      memOwned = [];
      unseenNew = 0;
      document.getElementById("navNewDot").classList.add("hidden");
      try { if (window.localStorage) window.localStorage.removeItem(STORAGE_KEY); } catch (e) {}
      document.getElementById("resetConfirm").classList.add("hidden");
      renderTejiAlbum();
    });

    window.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        if (document.getElementById("inspectorModal").style.display !== "none") {
          close3dInspector();
        } else if (!document.getElementById("resultModal").classList.contains("hidden")) {
          closeResultModal();
        }
      }
    });
  }

  function safeInit() {
    try {
      ownedSet = loadOwned();
      initCoins();
      renderShowcase();
      updateProgress();
      setup3dDrag();
      bindEvents();
    } catch (err) {
      try {
        if (!coins.length) initCoins();
        renderShowcase();
        updateProgress();
      } catch (_) {}
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", safeInit);
  } else {
    safeInit();
  }
})(window);
