/*
 * 三个实现对照 demo 的共享假数据。
 *
 * 为什么共享：三条实现路线要能在同一份数据、同一更新节奏下比较，
 * 否则“谁更快”会被不同的数据分布污染。
 *
 * 用法：
 *   <script src="../mock-data.js"></script>
 *   WL_MOCK.onUpdate((changed, at) => { ... });
 *   WL_MOCK.start({ hz: 4 });
 *
 * 数据只在前端内存里，不写盘、不发请求。
 */
(function () {
  'use strict';

  var N = 1000;

  /* mulberry32：确定性伪随机，保证三个 demo 的初始数据一致 */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var rand = mulberry32(0x5EED2026);

  function r2(v) { return Math.round(v * 100) / 100; }
  function pick(list) { return list[Math.floor(rand() * list.length)]; }

  var PREFIX = ['华', '中', '国', '东', '南', '北', '金', '科', '新', '光', '恒', '长', '江', '海', '天', '龙', '云', '星', '智', '联', '德', '瑞', '泰', '安', '博', '众', '和', '盛'];
  var MID = ['鑫', '盛', '达', '创', '源', '能', '泰', '联', '芯', '微', '视', '航', '材', '药', '网', '数', '控', '机', '电', '化', '光', '宏'];
  var SUFFIX = ['科技', '电子', '医药', '能源', '材料', '智能', '通信', '环保', '重工', '传媒', '食品', '汽车', '光伏', '半导', '装备', '软件', '新材', '生物'];

  var GROUPS = ['核心自选', '科技', '新能源', '医药', '金融'];
  var SECTORS = ['半导体', '白酒', '光伏', '创新药', '券商', '军工', '消费电子', '汽车'];

  var names = new Set();
  function makeName(i) {
    var name;
    var guard = 0;
    do {
      name = pick(PREFIX) + pick(MID) + pick(SUFFIX);
      guard++;
    } while (names.has(name) && guard < 200);
    if (names.has(name)) name = name + String(i % 97);
    names.add(name);
    return name;
  }

  var SPARK_LEN = 48;
  var rows = [];

  for (var i = 0; i < N; i++) {
    var market = i % 3;
    var code = (market === 0 ? '6' : market === 1 ? '0' : '3') + String(100000 + i).slice(-5);
    var prevClose = r2(3 + rand() * 280);
    var open = r2(prevClose * (1 + (rand() - 0.5) * 0.02));
    var price = r2(prevClose * (1 + (rand() - 0.5) * 0.08));
    var high = r2(Math.max(open, price) * (1 + rand() * 0.012));
    var low = r2(Math.min(open, price) * (1 - rand() * 0.012));
    var pct = r2(((price - prevClose) / prevClose) * 100);
    var chg = r2(price - prevClose);

    var spark = [];
    var v = open;
    for (var k = 0; k < SPARK_LEN; k++) {
      var pull = (price - v) * (k / (SPARK_LEN - 1)) * 0.16;
      v = v + pull + (rand() - 0.5) * prevClose * 0.0035;
      spark.push(r2(v));
    }
    spark[SPARK_LEN - 1] = price;

    rows.push({
      id: i,
      code: code,
      name: makeName(i),
      price: price,
      prevClose: prevClose,
      open: open,
      high: high,
      low: low,
      pct: pct,
      chg: chg,
      amount: Math.round(1e7 + rand() * 4.9e9),
      turnover: r2(0.1 + rand() * 18),
      vr: r2(0.3 + rand() * 4.2),
      spark: spark,
      sparkStr: spark.join(','),
      group: GROUPS[i % GROUPS.length],
      sector: SECTORS[i % SECTORS.length],
      market: market === 0 ? 'SH' : 'SZ',
      fivePct: r2((rand() - 0.5) * 20),
      twentyPct: r2((rand() - 0.5) * 40),
      speed: r2((rand() - 0.5) * 2),
      /* 少量停牌/陈旧样本：只表现为“不动 + 灰点”，不画假平线 */
      stale: i % 41 === 0
    });
  }

  /* 导入的自选覆盖生成数据；只在用户显式导入后存在 */
  try {
    var importedRaw = localStorage.getItem('wl-imported-v1');
    if (importedRaw) {
      var importedArr = JSON.parse(importedRaw);
      if (Array.isArray(importedArr) && importedArr.length) {
        rows = importedArr.map(function (r, i) {
          var price = +r.price || 10;
          var prev = +r.prevClose || price;
          var spark = Array.isArray(r.spark) && r.spark.length >= 2 ? r.spark.map(Number) : [];
          while (spark.length < SPARK_LEN) spark.push(price);
          if (spark.length > SPARK_LEN) spark = spark.slice(spark.length - SPARK_LEN);
          var pct = isFinite(r.pct) ? +r.pct : ((price - prev) / prev) * 100;
          return {
            id: r.id != null ? r.id : i,
            code: String(r.code || (600000 + i)),
            name: String(r.name || ('导入' + i)),
            price: price, prevClose: prev,
            open: +r.open || price, high: +r.high || price, low: +r.low || price,
            pct: r2(pct), chg: r2(price - prev),
            amount: +r.amount || 0, turnover: +r.turnover || 0, vr: +r.vr || 0,
            spark: spark, sparkStr: spark.join(','),
            group: r.group || '核心自选', sector: r.sector || '导入',
            market: r.market || 'SH',
            fivePct: +r.fivePct || 0, twentyPct: +r.twentyPct || 0, speed: +r.speed || 0,
            stale: !!r.stale
          };
        });
        N = rows.length;
      }
    }
  } catch (e) {}

  /* ---------- 更新循环 ---------- */
  var state = {
    hz: 4,
    timer: 0,
    ticks: 0,
    running: false,
    subs: new Set(),
    lastAt: 0
  };

  function tick() {
    var changed = [];
    var at = Date.now();

    for (var i = 0; i < N; i++) {
      var row = rows[i];
      if (row.stale) continue;

      /* ±0.18% 的随机游走；碰到 ±10% 就反向 */
      var step = (rand() - 0.5) * row.prevClose * 0.0036;
      var next = r2(row.price + step);
      var limitUp = r2(row.prevClose * 1.1);
      var limitDown = r2(row.prevClose * 0.9);
      if (next > limitUp) next = r2(row.price - Math.abs(step) - 0.01);
      if (next < limitDown) next = r2(row.price + Math.abs(step) + 0.01);
      if (next === row.price) next = r2(row.price + (rand() > 0.5 ? 0.01 : -0.01));

      row.price = next;
      row.chg = r2(next - row.prevClose);
      row.pct = r2((row.chg / row.prevClose) * 100);
      if (next > row.high) row.high = next;
      if (next < row.low) row.low = next;
      row.amount += Math.round(rand() * 1200000);
      row.turnover = r2(Math.min(35, row.turnover + rand() * 0.015));
      row.vr = r2(Math.min(9, Math.max(0.2, row.vr + (rand() - 0.5) * 0.04)));

      row.spark.shift();
      row.spark.push(next);
      row.sparkStr = row.spark.join(',');
      changed.push(row);
    }

    state.ticks++;
    state.lastAt = at;
    state.subs.forEach(function (fn) {
      try { fn(changed, at); } catch (e) { console.error('[WL_MOCK] subscriber failed', e); }
    });
  }

  function start(opts) {
    var hz = (opts && opts.hz) || state.hz;
    state.hz = hz;
    if (state.timer) clearInterval(state.timer);
    state.timer = setInterval(tick, Math.max(50, Math.round(1000 / hz)));
    state.running = true;
  }

  function stop() {
    if (state.timer) clearInterval(state.timer);
    state.timer = 0;
    state.running = false;
  }

  function setHz(hz) {
    if (!hz) { stop(); return; }
    start({ hz: hz });
  }

  function onUpdate(fn) {
    state.subs.add(fn);
    return function () { state.subs.delete(fn); };
  }

  /* 稳定排序：等值时用 code 兜底，避免行在 tick 之间乱跳 */
  function sortRows(key, dir) {
    var sign = dir === 'asc' ? 1 : -1;
    return rows.slice().sort(function (a, b) {
      var va = a[key];
      var vb = b[key];
      if (key === 'code' || key === 'name') {
        return String(va).localeCompare(String(vb), 'zh-CN') * sign ||
          String(a.code).localeCompare(String(b.code));
      }
      if (!isFinite(va)) return 1;
      if (!isFinite(vb)) return -1;
      return ((va - vb) * sign) || String(a.code).localeCompare(String(b.code));
    });
  }

  /* 48 点 → SVG polyline 的 points；归一化到 w×(h-4) */
  function sparkPoints(values, w, h) {
    var min = Infinity, max = -Infinity;
    for (var i = 0; i < values.length; i++) {
      if (values[i] < min) min = values[i];
      if (values[i] > max) max = values[i];
    }
    var span = max - min || 1;
    var out = [];
    for (var j = 0; j < values.length; j++) {
      var x = (j / (values.length - 1)) * w;
      var y = h - 2 - ((values[j] - min) / span) * (h - 4);
      out.push(x.toFixed(2) + ',' + y.toFixed(2));
    }
    return out.join(' ');
  }

  var fmt = {
    price: function (v) { return isFinite(v) ? v.toFixed(2) : '—'; },
    pct: function (v) {
      if (!isFinite(v)) return '—';
      return (v > 0 ? '+' : '') + v.toFixed(2) + '%';
    },
    chg: function (v) {
      if (!isFinite(v)) return '—';
      return (v > 0 ? '+' : '') + v.toFixed(2);
    },
    amount: function (v) {
      if (!isFinite(v)) return '—';
      if (v >= 1e8) return (v / 1e8).toFixed(2) + '亿';
      if (v >= 1e4) return (v / 1e4).toFixed(0) + '万';
      return String(Math.round(v));
    },
    vol: function (v) {
      if (!isFinite(v)) return '—';
      if (v >= 1e4) return (v / 1e4).toFixed(2) + '万';
      return String(Math.round(v));
    },
    cls: function (v) { return v > 0 ? 'up' : v < 0 ? 'down' : 'flat'; }
  };

  window.WL_MOCK = {
    N: N,
    rows: rows,
    start: start,
    stop: stop,
    setHz: setHz,
    onUpdate: onUpdate,
    sortRows: sortRows,
    sparkPoints: sparkPoints,
    fmt: fmt,
    state: state
  };
})();
