/*
 * Glide Data Grid + 自绘 sparkline 的对照 demo。
 *
 * 打包进 docs/watchlist/demos/glide/glide-demo.js，运行时零网络依赖。
 * 数据来自同目录上一级的 mock-data.js（WL_MOCK），与 AG Grid / Grid Lite
 * 两个 demo 共用同一份 1000 行数据、同一色板、同一更新节奏。
 *
 * 这一版在上一轮（F01/F02/F03/F08/F09/F11）之上补了：
 * 搜索过滤、分组栏与组级均值、添加/移除、列显隐、选中行详情、跟随系统主题。
 *
 * 性能约束（别破坏）：
 * - 过滤/排序只在用户动作时重建 view 数组；行情 tick 只改行对象本身 + version 计数。
 * - 增删改后 view 里放的是行对象引用，getCellContent 读到的永远是最新报价。
 * - 1000 行数据不进 React state，只有 5 个分组均值每 tick 重算。
 */
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import {
  CompactSelection,
  DataEditor,
  GridCellKind,
  getDefaultTheme,
} from "@glideapps/glide-data-grid";
import "@glideapps/glide-data-grid/dist/index.css";

const M = window.WL_MOCK;
const FMT = M.fmt;

const FONT_SANS = '-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
const FONT_MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

const ROW_H = 34;
const HEADER_H = 30;
const DETAIL_W = 240; /* 详情里的 sparkline 画布：240×64 */
const FLASH_MS = 600;
const HIDDEN_COLS_KEY = "glide-demo:hidden-columns:v1";

const GROUPS = ["核心自选", "科技", "新能源", "医药", "金融"];

const DARK = {
  mode: "dark",
  bg: "#080b11",
  panel: "#0c1119",
  panel2: "#101724",
  line: "#1b2432",
  text: "#e8eef7",
  text2: "#93a2b7",
  text3: "#5f6d80",
  up: "#f6465d",
  down: "#0ecb81",
  flat: "#94a3b8",
  accent: "#f5b301",
  blue: "#4c8dff",
  hover: "#0e1520",
};

const LIGHT = {
  mode: "light",
  bg: "#f3f6fb",
  panel: "#ffffff",
  panel2: "#f6f9fd",
  line: "#e2e8f2",
  text: "#0f1a2b",
  text2: "#526078",
  text3: "#8492a6",
  up: "#f6465d",
  down: "#0ecb81",
  flat: "#64748b",
  accent: "#c98a00",
  blue: "#2f6fe4",
  hover: "#eef4fc",
};

const COLS = [
  { id: "name", title: "名称/代码", width: 176, align: "left", sortable: true },
  { id: "price", title: "最新价", width: 94, align: "right", sortable: true },
  { id: "pct", title: "涨跌幅", width: 88, align: "right", sortable: true },
  { id: "chg", title: "涨跌额", width: 82, align: "right", sortable: true },
  { id: "amount", title: "成交额", width: 104, align: "right", sortable: true },
  { id: "turnover", title: "换手", width: 74, align: "right", sortable: true },
  { id: "vr", title: "量比", width: 66, align: "right", sortable: true },
  { id: "spark", title: "分时", width: 140, align: "center", sortable: false },
  { id: "status", title: "状态", width: 64, align: "center", sortable: false },
];

/* 可选“未在自选中”的标的：给「添加」一个能校验出错误的对象池。
 * 代码刻意避开 mock 生成的 600000-600999 / 000000-000999 / 300000-300999。 */
const CANDIDATES = [
  { code: "601318", name: "中国平安", group: "金融", sector: "保险", market: "SH", prevClose: 48.62, price: 49.35, amount: 3.16e9, turnover: 0.84, vr: 1.12 },
  { code: "601899", name: "紫金矿业", group: "核心自选", sector: "有色", market: "SH", prevClose: 17.28, price: 17.91, amount: 2.74e9, turnover: 1.31, vr: 1.46 },
  { code: "601012", name: "隆基绿能", group: "新能源", sector: "光伏", market: "SH", prevClose: 21.05, price: 20.42, amount: 1.98e9, turnover: 2.02, vr: 0.88 },
  { code: "603259", name: "药明康德", group: "医药", sector: "CXO", market: "SH", prevClose: 72.4, price: 74.16, amount: 2.36e9, turnover: 1.14, vr: 1.23 },
  { code: "688981", name: "中芯国际", group: "科技", sector: "半导体", market: "SH", prevClose: 88.3, price: 90.72, amount: 4.42e9, turnover: 1.86, vr: 1.71 },
  { code: "002594", name: "比亚迪", group: "新能源", sector: "汽车", market: "SZ", prevClose: 268.5, price: 271.8, amount: 5.12e9, turnover: 1.02, vr: 0.96 },
  { code: "002475", name: "立讯精密", group: "科技", sector: "消费电子", market: "SZ", prevClose: 39.16, price: 38.74, amount: 2.08e9, turnover: 1.22, vr: 0.79 },
  { code: "601888", name: "中国中免", group: "核心自选", sector: "免税", market: "SH", prevClose: 71.9, price: 70.62, amount: 1.64e9, turnover: 1.44, vr: 1.05 },
  { code: "688111", name: "金山办公", group: "科技", sector: "软件", market: "SH", prevClose: 286.4, price: 291.2, amount: 1.28e9, turnover: 0.72, vr: 1.18 },
  { code: "002415", name: "海康威视", group: "科技", sector: "安防", market: "SZ", prevClose: 33.52, price: 33.08, amount: 1.71e9, turnover: 0.68, vr: 0.92 },
];

/* ---------------- 小工具 ---------------- */

function pad2(n) {
  return n < 10 ? "0" + n : String(n);
}

function clock(ms) {
  if (!ms) return "—";
  const d = new Date(ms);
  return pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
}

function r2(v) {
  return Math.round(v * 100) / 100;
}

function withAlpha(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return (
    "rgba(" +
    ((n >> 16) & 255) +
    "," +
    ((n >> 8) & 255) +
    "," +
    (n & 255) +
    "," +
    alpha +
    ")"
  );
}

function tint(v) {
  return v > 0 ? "up" : v < 0 ? "down" : "flat";
}

function signColor(v, stale, p) {
  if (stale) return p.text3;
  return v > 0 ? p.up : v < 0 ? p.down : p.flat;
}

function computeGroups(rows) {
  const acc = new Map();
  GROUPS.forEach(g => acc.set(g, { name: g, count: 0, sum: 0 }));
  let totalCount = 0;
  let totalSum = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    totalCount++;
    totalSum += isFinite(r.pct) ? r.pct : 0;
    const a = acc.get(r.group);
    if (a != null) {
      a.count++;
      a.sum += isFinite(r.pct) ? r.pct : 0;
    }
  }
  const out = [
    { name: "全部", count: totalCount, avg: totalCount ? totalSum / totalCount : 0 },
  ];
  GROUPS.forEach(g => {
    const a = acc.get(g);
    out.push({ name: g, count: a.count, avg: a.count ? a.sum / a.count : 0 });
  });
  return out;
}

/* 稳定排序：等值时用 code 兜底，避免行在 tick 之间乱跳。 */
function sortRows(rows, key, dir) {
  const sign = dir === "asc" ? 1 : -1;
  return rows.slice().sort((a, b) => {
    const va = a[key];
    const vb = b[key];
    if (key === "code" || key === "name") {
      return (
        String(va).localeCompare(String(vb), "zh-CN") * sign ||
        String(a.code).localeCompare(String(b.code))
      );
    }
    if (!isFinite(va)) return 1;
    if (!isFinite(vb)) return -1;
    return (va - vb) * sign || String(a.code).localeCompare(String(b.code));
  });
}

function loadHiddenCols() {
  try {
    const raw = localStorage.getItem(HIDDEN_COLS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(
      id => id !== "name" && COLS.some(c => c.id === id && c.id !== "name")
    );
  } catch (e) {
    return [];
  }
}

function makeCandidateRow(cand, id) {
  const prevClose = cand.prevClose;
  const price = cand.price;
  const open = r2(prevClose * 1.002);
  const high = r2(Math.max(open, price) * 1.006);
  const low = r2(Math.min(open, price) * 0.994);
  const chg = r2(price - prevClose);
  const pct = r2((chg / prevClose) * 100);
  const spark = [];
  for (let k = 0; k < 48; k++) {
    const t = k / 47;
    const wave = Math.sin((k + id) * 0.83) * prevClose * 0.0016;
    spark.push(r2(open + (price - open) * t + wave));
  }
  spark[47] = price;
  return {
    id,
    code: cand.code,
    name: cand.name,
    price,
    prevClose,
    open,
    high,
    low,
    pct,
    chg,
    amount: cand.amount,
    turnover: cand.turnover,
    vr: cand.vr,
    spark,
    sparkStr: spark.join(","),
    group: cand.group,
    sector: cand.sector,
    market: cand.market,
    fivePct: r2(pct * 1.4),
    twentyPct: r2(pct * 2.2),
    speed: r2(pct / 3),
    stale: false,
  };
}

function makeGlideTheme(p) {
  return {
    ...getDefaultTheme(),
    accentColor: p.blue,
    accentFg: "#ffffff",
    accentLight: withAlpha(p.blue, 0.12),
    textDark: p.text,
    textMedium: p.text2,
    textLight: p.text3,
    textBubble: p.text,
    bgIconHeader: p.text2,
    fgIconHeader: p.text,
    textHeader: p.text3,
    textGroupHeader: p.text3,
    textHeaderSelected: p.text,
    bgCell: p.bg,
    bgCellMedium: p.panel2,
    bgHeader: p.panel,
    bgHeaderHasFocus: p.panel2,
    bgHeaderHovered: p.panel2,
    bgBubble: p.panel2,
    bgBubbleSelected: p.panel2,
    bgSearchResult: p.panel2,
    borderColor: p.line,
    drilldownBorder: "transparent",
    linkColor: p.blue,
    cellHorizontalPadding: 10,
    cellVerticalPadding: 3,
    headerFontStyle: "500 11px",
    headerIconSize: 16,
    baseFontStyle: "12.5px",
    markerFontStyle: "10px",
    fontFamily: FONT_SANS,
    editorFontSize: "12.5px",
    lineHeight: 1.4,
    resizeIndicatorColor: p.blue,
    horizontalBorderColor: p.line,
    headerBottomBorderColor: p.line,
    roundingRadius: 0,
  };
}

/* ---------------- 自绘 cell ---------------- */

const nameRenderer = {
  kind: "wl-name",
  isMatch: c =>
    c.kind === GridCellKind.Custom && c.data != null && c.data.type === "name",
  draw: (a, cell) => {
    const { ctx, rect, theme } = a;
    const d = cell.data;
    let x = rect.x + 12;
    if (d.selected) {
      ctx.fillStyle = theme.accentColor;
      ctx.fillRect(rect.x, rect.y, 2, rect.height);
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
    /* 置顶：名称前的小图钉。画在左侧而非再叠一条竖线，
     * 因为 2px 竖线已经用来表示选中行，两者叠在一起读不出区别。 */
    if (d.pinned) {
      const px = rect.x + 9;
      ctx.fillStyle = d.pinColor || theme.accentColor;
      ctx.beginPath();
      ctx.arc(px, rect.y + 11.5, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(px - 2.4, rect.y + 12.7);
      ctx.lineTo(px + 2.4, rect.y + 12.7);
      ctx.lineTo(px, rect.y + 17.3);
      ctx.closePath();
      ctx.fill();
      x = rect.x + 20;
    }
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = '500 12.5px ' + FONT_SANS;
    ctx.fillStyle = d.stale ? theme.textMedium : theme.textDark;
    ctx.fillText(d.name, x, rect.y + 11.5);
    ctx.font = "10px " + FONT_MONO;
    ctx.fillStyle = theme.textLight;
    ctx.fillText(d.code, x, rect.y + 24.5);
    ctx.restore();
  },
};

const priceRenderer = {
  kind: "wl-price",
  isMatch: c =>
    c.kind === GridCellKind.Custom && c.data != null && c.data.type === "price",
  draw: (a, cell) => {
    const { ctx, rect } = a;
    const d = cell.data;
    const x = rect.x + rect.width - 12;
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
    /* 只闪价格格：背景 600ms 淡出，涨红跌绿 */
    if (d.flash != null) {
      const age = performance.now() - d.flash.t;
      if (age < FLASH_MS) {
        const alpha = 0.28 * (1 - age / FLASH_MS);
        ctx.fillStyle =
          d.flash.dir > 0
            ? "rgba(246, 70, 93, " + alpha.toFixed(3) + ")"
            : "rgba(14, 203, 129, " + alpha.toFixed(3) + ")";
        ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
      }
    }
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    ctx.font = "12.5px " + FONT_MONO;
    ctx.fillStyle = d.color;
    ctx.fillText(d.text, x, rect.y + rect.height / 2 + 0.5);
    ctx.restore();
  },
};

const sparkRenderer = {
  kind: "wl-spark",
  isMatch: c =>
    c.kind === GridCellKind.Custom && c.data != null && c.data.type === "spark",
  draw: (a, cell) => {
    const { ctx, rect } = a;
    const d = cell.data;
    const vals = d.values;
    if (vals == null || vals.length < 2) return;
    const w = 120;
    const h = 26;
    const left = rect.x + 10;
    const top = rect.y + (rect.height - h) / 2;

    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < vals.length; i++) {
      if (vals[i] < min) min = vals[i];
      if (vals[i] > max) max = vals[i];
    }
    const span = max - min || 1;
    const n = vals.length;
    const plotH = h - 4;
    const plotY = top + 2;

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
    ctx.strokeStyle = d.color;
    ctx.lineWidth = 1.4;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = left + (i / (n - 1)) * w;
      const y = plotY + plotH - ((vals[i] - min) / span) * plotH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  },
};

const RENDERERS = [nameRenderer, priceRenderer, sparkRenderer];

function textCell(text, color, align) {
  return {
    kind: GridCellKind.Text,
    data: text,
    displayData: text,
    allowOverlay: false,
    readonly: true,
    contentAlign: align,
    themeOverride: {
      fontFamily: FONT_MONO,
      baseFontStyle: "12.5px",
      textDark: color,
    },
  };
}

/* ---------------- 主题跟随系统 ---------------- */

function useSystemPalette() {
  const mq = useMemo(
    () =>
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null,
    []
  );
  const [dark, setDark] = useState(() => (mq ? mq.matches : true));

  useEffect(() => {
    if (mq == null) return undefined;
    const sync = () => setDark(mq.matches);
    sync();
    if (mq.addEventListener) mq.addEventListener("change", sync);
    else if (mq.addListener) mq.addListener(sync);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener("change", sync);
      else if (mq.removeListener) mq.removeListener(sync);
    };
  }, [mq]);

  useEffect(() => {
    const root = document.documentElement;
    if (root != null) {
      root.setAttribute("data-theme", dark ? "dark" : "light");
      root.style.colorScheme = dark ? "dark" : "light";
    }
  }, [dark]);

  return useMemo(() => ({ dark, p: dark ? DARK : LIGHT }), [dark]);
}

/* ---------------- 详情里的 240×64 分时 ---------------- */

function DetailSpark({ row, palette, version }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    if (canvas == null || row == null) return;
    const W = DETAIL_W;
    const H = 64;
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext("2d");
    if (ctx == null) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const vals = row.spark || [];
    if (vals.length < 2) return;
    const base = row.prevClose;
    let min = base;
    let max = base;
    for (let i = 0; i < vals.length; i++) {
      if (vals[i] < min) min = vals[i];
      if (vals[i] > max) max = vals[i];
    }
    const span = max - min || 1;
    const plotTop = 5;
    const plotH = H - 12;
    const color = row.stale
      ? palette.text3
      : row.pct > 0
      ? palette.up
      : row.pct < 0
      ? palette.down
      : palette.flat;
    const yOf = v => plotTop + plotH - ((v - min) / span) * plotH;

    /* 昨收基准线 */
    if (base >= min && base <= max) {
      const y = yOf(base);
      ctx.save();
      ctx.strokeStyle = withAlpha(palette.text3, 0.55);
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
      ctx.restore();
    }

    const xOf = i => (i / (vals.length - 1)) * W;
    const grad = ctx.createLinearGradient(0, plotTop, 0, plotTop + plotH);
    grad.addColorStop(0, withAlpha(color, 0.18));
    grad.addColorStop(1, withAlpha(color, 0));

    ctx.beginPath();
    for (let i = 0; i < vals.length; i++) {
      const x = xOf(i);
      const y = yOf(vals[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineTo(W, plotTop + plotH);
    ctx.lineTo(0, plotTop + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < vals.length; i++) {
      const x = xOf(i);
      const y = yOf(vals[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();

    const lx = xOf(vals.length - 1);
    const ly = yOf(vals[vals.length - 1]);
    ctx.beginPath();
    ctx.arc(lx - 1.5, ly, 2, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }, [row, palette, version]);

  return (
    <canvas
      id="detail-spark"
      ref={ref}
      className="detail-spark"
      width={DETAIL_W}
      height={64}
      role="img"
      aria-label="48 点分时走势"
    />
  );
}

/* ---------------- 伪五档盘口 ---------------- */

function orderBook(row) {
  const tick = row.price >= 200 ? 0.2 : row.price >= 20 ? 0.05 : 0.01;
  const base = Math.round(row.price / tick) * tick;
  const vol = i => (((row.id * 97 + i * 761) % 8800) + 120) * 100;
  const out = [];
  for (let i = 5; i >= 1; i--) {
    out.push({
      key: "s" + i,
      label: "卖" + i,
      side: "sell",
      price: base + tick * i,
      vol: vol(i),
    });
  }
  for (let i = 1; i <= 5; i++) {
    out.push({
      key: "b" + i,
      label: "买" + i,
      side: "buy",
      price: Math.max(tick, base - tick * i),
      vol: vol(i + 5),
    });
  }
  return out;
}

function Details({ row, palette, version, detailRef, onRemove }) {
  if (row == null) {
    return (
      <aside
        id="detail"
        ref={detailRef}
        tabIndex={-1}
        className="details"
        aria-label="选中行详情"
      >
        <div className="detail-empty">
          <b>选中一行查看详情</b>
          <span>↑ ↓ 切换 · Enter 聚焦 · Esc 清除</span>
        </div>
      </aside>
    );
  }
  const book = orderBook(row);
  return (
    <aside
      id="detail"
      ref={detailRef}
      tabIndex={-1}
      className="details"
      aria-label="选中行详情"
      data-code={row.code}
    >
      <div className="detail-head">
        <div className="detail-title">
          <span className="detail-name">{row.name}</span>
          <span className="detail-code">{row.code}</span>
        </div>
        <span className="detail-market" title={row.market}>
          {row.market}
        </span>
      </div>
      <div className="detail-tags">
        <span>{row.group}</span>
        <span>{row.sector}</span>
        {row.stale ? <span className="tag-stale">停牌</span> : null}
      </div>

      <div className="detail-quote">
        <span className={"detail-price " + (row.stale ? "flat" : tint(row.pct))}>
          {FMT.price(row.price)}
        </span>
        <span className={"detail-delta " + tint(row.pct)}>
          {FMT.chg(row.chg)} <em>{FMT.pct(row.pct)}</em>
        </span>
      </div>

      <div className="detail-grid">
        <div>
          <span>成交额</span>
          <b>{FMT.amount(row.amount)}</b>
        </div>
        <div>
          <span>换手</span>
          <b>{isFinite(row.turnover) ? row.turnover.toFixed(2) + "%" : "—"}</b>
        </div>
        <div>
          <span>量比</span>
          <b>{isFinite(row.vr) ? row.vr.toFixed(2) : "—"}</b>
        </div>
        <div>
          <span>今开</span>
          <b>{FMT.price(row.open)}</b>
        </div>
        <div>
          <span>最高</span>
          <b>{FMT.price(row.high)}</b>
        </div>
        <div>
          <span>最低</span>
          <b>{FMT.price(row.low)}</b>
        </div>
      </div>

      <div className="detail-section">
        <div className="detail-section-head">
          <span>分时</span>
          <small>48 点</small>
        </div>
        <div className="spark-box">
          <DetailSpark row={row} palette={palette} version={version} />
        </div>
      </div>

      <div className="detail-section">
        <div className="detail-section-head">
          <span>五档盘口</span>
          <small>伪数据</small>
        </div>
        <div className="orderbook" aria-label="五档盘口">
          {book.map(item => (
            <div
              key={item.key}
              className={"ob-row ob-" + item.side}
              aria-label={item.label + " " + FMT.price(item.price) + " " + item.vol}
            >
              <span className="ob-label">{item.label}</span>
              <span className="ob-price">{FMT.price(item.price)}</span>
              <span className="ob-vol">{item.vol.toLocaleString("en-US")}</span>
            </div>
          ))}
        </div>
      </div>

      <button
        id="remove-btn"
        type="button"
        className="remove-btn"
        onClick={() => onRemove(row)}
      >
        从自选中移除
      </button>
    </aside>
  );
}

/* ---------------- 右键菜单 ---------------- */

/* navigator.clipboard 在 file:// / 无权限时会 reject 或不存在；
 * 这时退回 execCommand，仍失败就把代码放进 toast，让用户至少能看见。 */
function fallbackCopy(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-1000px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok === true;
  } catch (e) {
    return false;
  }
}

const MENU_ITEM_H = 28;
const MENU_W = 184;
const SUB_W = 168;

function ContextMenu({
  menu,
  pinned,
  groups,
  onCopy,
  onTogglePin,
  onMove,
  onRemove,
  onClose,
}) {
  const [sub, setSub] = useState(false);
  const mainRef = useRef(null);
  const subRef = useRef(null);
  const moveBtnRef = useRef(null);

  /* 只把可聚焦项算进漫游焦点：当前分组是 disabled，跳过它。 */
  const items = () => {
    const el = sub ? subRef.current : mainRef.current;
    if (el == null) return [];
    return Array.from(
      el.querySelectorAll("button[role='menuitem']:not([disabled])")
    );
  };

  const focusAt = index => {
    const list = items();
    if (list.length === 0) return;
    const n = list.length;
    list[((index % n) + n) % n].focus();
  };

  useEffect(() => {
    focusAt(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (sub) focusAt(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub]);

  const onKeyDown = e => {
    if (e.key === "Escape") {
      /* 全局捕获阶段的 Esc 会先关菜单；这里兜住焦点在菜单内的情况。 */
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowRight") {
      if (!sub) {
        e.preventDefault();
        setSub(true);
      }
      return;
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (sub) {
        setSub(false);
        requestAnimationFrame(() => {
          if (moveBtnRef.current != null) moveBtnRef.current.focus();
        });
      } else {
        onClose();
      }
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const list = items();
      const i = list.indexOf(document.activeElement);
      focusAt(e.shiftKey ? i - 1 : i + 1);
      return;
    }
    if (
      e.key === "ArrowDown" ||
      e.key === "ArrowUp" ||
      e.key === "Home" ||
      e.key === "End"
    ) {
      e.preventDefault();
      const list = items();
      if (list.length === 0) return;
      if (e.key === "Home") return focusAt(0);
      if (e.key === "End") return focusAt(list.length - 1);
      const i = list.indexOf(document.activeElement);
      focusAt(e.key === "ArrowDown" ? i + 1 : i - 1);
    }
  };

  /* 子菜单优先向右展开；右侧放不下就翻到左边并夹在视口内。 */
  const subH = MENU_ITEM_H * (groups.length + 1) + 8;
  const right = menu.x + MENU_W + SUB_W + 8 <= window.innerWidth;
  const subLeft = right
    ? menu.x + MENU_W
    : Math.max(8, menu.x - SUB_W - 4);
  const subTop = Math.max(
    8,
    Math.min(menu.y + MENU_ITEM_H + 2, window.innerHeight - subH - 8)
  );

  return (
    <div
      id="ctx-menu"
      className="context-menu"
      role="menu"
      aria-label={"行操作：" + menu.row.name}
      style={{ left: menu.x, top: menu.y, width: MENU_W }}
      onKeyDown={onKeyDown}
      onContextMenu={e => e.preventDefault()}
    >
      <div className="ctx-label" role="presentation">
        {menu.row.code} · {menu.row.name}
      </div>
      <div ref={mainRef} role="none">
        <button type="button" role="menuitem" onClick={() => onCopy(menu.row)}>
          复制代码
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => onTogglePin(menu.row)}
        >
          {pinned ? "取消置顶" : "置顶"}
        </button>
        <button
          ref={moveBtnRef}
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={sub ? "true" : "false"}
          onClick={() => setSub(true)}
        >
          移到分组…
        </button>
        <button
          type="button"
          role="menuitem"
          className="ctx-danger"
          onClick={() => onRemove(menu.row)}
        >
          从自选移除
        </button>
      </div>
      {sub ? (
        <div
          ref={subRef}
          className="context-sub"
          role="menu"
          aria-label="移到分组"
          style={{ left: subLeft, top: subTop, width: SUB_W }}
        >
          <div className="ctx-label" role="presentation">
            移到分组
          </div>
          {groups.map(name => {
            const current = name === menu.row.group;
            return (
              <button
                key={name}
                type="button"
                role="menuitem"
                disabled={current}
                onClick={() => onMove(menu.row, name)}
              >
                {name}
                {current ? "（当前）" : ""}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/* ---------------- 主应用 ---------------- */

function App() {
  const { dark, p } = useSystemPalette();
  const theme = useMemo(() => makeGlideTheme(p), [p]);

  const baseRowsRef = useRef(null);
  if (baseRowsRef.current == null) baseRowsRef.current = M.rows.slice();

  const initial = useMemo(() => {
    const t0 = performance.now();
    const rows = sortRows(baseRowsRef.current, "pct", "desc");
    return { rows, ms: performance.now() - t0 };
  }, []);

  const viewRef = useRef(initial.rows);
  const visibleColsRef = useRef([]);
  const selectedRef = useRef(-1);
  /* 置顶 id 放 ref 里，tick 与排序都不必为它重建 React state。 */
  const pinnedRef = useRef(new Set());
  const groupRef = useRef("全部");
  const searchRef = useRef("");
  const sortRef = useRef({ key: "pct", dir: "desc" });
  const hiddenRef = useRef(loadHiddenCols());
  const visibleRangeRef = useRef({ y: 0, height: 0 });
  const visibleRef = useRef(0);
  const fpsRef = useRef(0);
  const hzRef = useRef(1);
  const pausedRef = useRef(false);
  const sortMsRef = useRef(initial.ms);
  const updateMsRef = useRef(0);
  const updatedRef = useRef(0);
  const flashRef = useRef(new Map());
  const prevPriceRef = useRef(new Map());
  const flashRafRef = useRef(0);
  const pendingRafRef = useRef(0);
  const nextIdRef = useRef(M.N);
  const toastTimerRef = useRef(0);
  const reducedRef = useRef(
    typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  const [version, setVersion] = useState(0);
  const [sort, setSort] = useState({ key: "pct", dir: "desc" });
  const [sortMs, setSortMs] = useState(initial.ms);
  const [updateMs, setUpdateMs] = useState(0);
  const [group, setGroup] = useState("全部");
  const [search, setSearch] = useState("");
  const [groups, setGroups] = useState(() => computeGroups(baseRowsRef.current));
  const [viewLen, setViewLen] = useState(initial.rows.length);
  const [selected, setSelected] = useState(-1);
  const [hoverRow, setHoverRow] = useState(-1);
  const [visible, setVisible] = useState(0);
  const [hz, setHz] = useState(1);
  const [paused, setPaused] = useState(false);
  const [fps, setFps] = useState(0);
  const [lastUpdated, setLastUpdated] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tx, setTx] = useState(0);
  const [hidden, setHidden] = useState(hiddenRef.current);
  const [colsOpen, setColsOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addValue, setAddValue] = useState("");
  const [addError, setAddError] = useState("");
  const [ctxMenu, setCtxMenu] = useState(null);
  const [pinnedIds, setPinnedIds] = useState([]);
  const [toast, setToast] = useState("");

  const wrapRef = useRef(null);
  const gridRef = useRef(null);
  const detailRef = useRef(null);
  const searchInputRef = useRef(null);
  const addInputRef = useRef(null);

  if (prevPriceRef.current.size === 0) {
    baseRowsRef.current.forEach(r => prevPriceRef.current.set(r.id, r.price));
  }

  selectedRef.current = selected;
  groupRef.current = group;
  searchRef.current = search;
  sortRef.current = sort;
  hiddenRef.current = hidden;

  const visibleCols = useMemo(
    () => COLS.filter(c => !hidden.includes(c.id)),
    [hidden]
  );
  visibleColsRef.current = visibleCols;

  const totalW = useMemo(
    () => visibleCols.reduce((sum, c) => sum + c.width, 0),
    [visibleCols]
  );
  const columns = useMemo(
    () => visibleCols.map(col => ({ id: col.id, title: col.title, width: col.width })),
    [visibleCols]
  );

  const selectedRow =
    selected >= 0 && selected < viewRef.current.length
      ? viewRef.current[selected]
      : null;

  const total = baseRowsRef.current.length;
  const currentGroup = groups.find(g => g.name === group) || groups[0];

  /* ---------------- 过滤 / 排序：只在用户动作时重建 view ---------------- */

  const rebuildView = useCallback(keepRowId => {
    const t0 = performance.now();
    let rows = baseRowsRef.current;
    const g = groupRef.current;
    if (g !== "全部") rows = rows.filter(r => r.group === g);
    const q = searchRef.current.trim().toLowerCase();
    if (q !== "") {
      rows = rows.filter(
        r =>
          r.code.toLowerCase().indexOf(q) >= 0 ||
          r.name.toLowerCase().indexOf(q) >= 0
      );
    }
    const s = sortRef.current;
    rows = s == null ? rows.slice() : sortRows(rows, s.key, s.dir);

    /* 置顶行永远排在最前：先按当前排序分好，再把置顶的那批提到前面。
     * 置顶行之间仍跟随当前排序，所以切换排序不会让它们内部乱序。 */
    const pins = pinnedRef.current;
    if (pins.size > 0) {
      const head = [];
      const tail = [];
      for (let i = 0; i < rows.length; i++) {
        if (pins.has(rows[i].id)) head.push(rows[i]);
        else tail.push(rows[i]);
      }
      rows = head.concat(tail);
    }

    const ms = performance.now() - t0;

    viewRef.current = rows;
    sortMsRef.current = ms;
    setSortMs(ms);
    setViewLen(rows.length);
    if (rows.length === 0) {
      visibleRef.current = 0;
      setVisible(0);
    }
    if (keepRowId != null) {
      let idx = -1;
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].id === keepRowId) {
          idx = i;
          break;
        }
      }
      selectedRef.current = idx;
      setSelected(idx);
      if (idx >= 0) {
        requestAnimationFrame(() => {
          if (gridRef.current != null) {
            gridRef.current.scrollTo(0, idx, "vertical", 0, 0, {
              vAlign: "middle",
            });
          }
        });
      }
    } else {
      selectedRef.current = -1;
      setSelected(-1);
    }
    setGroups(computeGroups(baseRowsRef.current));
    setVersion(v => v + 1);
  }, []);

  const scrollTop = useCallback(() => {
    requestAnimationFrame(() => {
      if (gridRef.current != null) gridRef.current.scrollTo(0, 0, "vertical");
    });
  }, []);

  const changeSearch = useCallback(
    value => {
      searchRef.current = value;
      setSearch(value);
      rebuildView();
      scrollTop();
    },
    [rebuildView, scrollTop]
  );

  const changeGroup = useCallback(
    name => {
      groupRef.current = name;
      setGroup(name);
      rebuildView();
      scrollTop();
    },
    [rebuildView, scrollTop]
  );

  const applySort = useCallback(
    key => {
      const col = COLS.find(c => c.id === key);
      if (col == null || !col.sortable) return;
      const cur = sortRef.current;
      let next;
      if (cur == null || cur.key !== key) next = { key, dir: "desc" };
      else if (cur.dir === "desc") next = { key, dir: "asc" };
      else next = null;
      sortRef.current = next;
      setSort(next);
      rebuildView();
      scrollTop();
    },
    [rebuildView, scrollTop]
  );

  const showToast = useCallback(text => {
    setToast(text);
    if (toastTimerRef.current !== 0) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = 0;
      setToast("");
    }, 2600);
  }, []);

  /* ---------------- 添加 / 移除 ---------------- */

  const openAdd = useCallback(() => {
    setAddValue("");
    setAddError("");
    setAddOpen(true);
    setColsOpen(false);
  }, []);

  const closeAdd = useCallback(() => {
    setAddOpen(false);
    setAddValue("");
    setAddError("");
  }, []);

  const submitAdd = useCallback(() => {
    const q = addValue.trim();
    if (q === "") {
      setAddError("请输入股票代码或名称");
      return;
    }
    const exists = baseRowsRef.current.some(
      r => r.code === q || r.name === q
    );
    if (exists) {
      setAddError("「" + q + "」已在自选中");
      return;
    }
    const cand =
      CANDIDATES.find(c => c.code === q) ||
      CANDIDATES.find(c => c.name === q) ||
      CANDIDATES.find(c => c.name.indexOf(q) >= 0);
    if (cand == null) {
      setAddError("未找到「" + q + "」，试试 601318 / 中国平安");
      return;
    }
    const row = makeCandidateRow(cand, ++nextIdRef.current);
    baseRowsRef.current = baseRowsRef.current.concat(row);
    prevPriceRef.current.set(row.id, row.price);
    groupRef.current = "全部";
    setGroup("全部");
    searchRef.current = row.code;
    setSearch(row.code);
    rebuildView();
    setSelected(0);
    setGroups(computeGroups(baseRowsRef.current));
    setAddOpen(false);
    setAddValue("");
    setAddError("");
    scrollTop();
    showToast("已添加 " + row.code + " " + row.name);
  }, [addValue, rebuildView, scrollTop, showToast]);

  const removeRow = useCallback(
    row => {
      if (row == null) return;
      const rows = baseRowsRef.current.filter(r => r.id !== row.id);
      if (rows.length === baseRowsRef.current.length) return;
      baseRowsRef.current = rows;
      flashRef.current.delete(row.id);
      prevPriceRef.current.delete(row.id);
      if (pinnedRef.current.has(row.id)) {
        const pins = new Set(pinnedRef.current);
        pins.delete(row.id);
        pinnedRef.current = pins;
        setPinnedIds(Array.from(pins));
      }
      if (searchRef.current.trim() !== "") {
        searchRef.current = "";
        setSearch("");
      }
      rebuildView();
      setCtxMenu(null);
      showToast("已移除 " + row.code + " " + row.name);
    },
    [rebuildView, showToast]
  );

  /* ---------------- 右键菜单动作 ---------------- */

  const dismissMenu = useCallback(returnFocus => {
    setCtxMenu(null);
    if (returnFocus && wrapRef.current != null) {
      try {
        wrapRef.current.focus({ preventScroll: true });
      } catch (e) {
        /* 老浏览器不支持 focus 选项 */
      }
    }
  }, []);

  const openMenuAt = useCallback((rowIndex, x, y) => {
    const row = viewRef.current[rowIndex];
    if (row == null) return;
    selectedRef.current = rowIndex;
    setSelected(rowIndex);
    const maxX = Math.max(8, window.innerWidth - MENU_W - 10);
    const maxY = Math.max(8, window.innerHeight - MENU_ITEM_H * 5 - 20);
    setCtxMenu({
      x: Math.max(8, Math.min(x, maxX)),
      y: Math.max(8, Math.min(y, maxY)),
      rowIndex,
      row,
    });
  }, []);

  const copyRowCode = useCallback(
    row => {
      if (row == null) return;
      setCtxMenu(null);
      const text = row.code;
      const done = ok => {
        showToast(
          ok
            ? "已复制代码 " + text
            : "复制失败：浏览器未授权剪贴板（代码 " + text + "）"
        );
      };
      if (
        navigator.clipboard != null &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        navigator.clipboard
          .writeText(text)
          .then(() => done(true))
          .catch(() => done(fallbackCopy(text)));
      } else {
        done(fallbackCopy(text));
      }
    },
    [showToast]
  );

  const togglePin = useCallback(
    row => {
      if (row == null) return;
      const pins = new Set(pinnedRef.current);
      const wasPinned = pins.has(row.id);
      if (wasPinned) pins.delete(row.id);
      else pins.add(row.id);
      pinnedRef.current = pins;
      setPinnedIds(Array.from(pins));
      rebuildView(row.id);
      setCtxMenu(null);
      showToast(
        (wasPinned ? "已取消置顶 " : "已置顶 ") + row.code + " " + row.name
      );
    },
    [rebuildView, showToast]
  );

  const moveRowToGroup = useCallback(
    (row, name) => {
      if (row == null) return;
      setCtxMenu(null);
      if (row.group === name) return;
      row.group = name;
      rebuildView(row.id);
      showToast("已移到「" + name + "」：" + row.code + " " + row.name);
    },
    [rebuildView, showToast]
  );

  /* ---------------- 尺寸 ---------------- */

  useEffect(() => {
    const el = wrapRef.current;
    if (el == null) return undefined;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const w = Math.max(0, Math.floor(r.width));
      const h = Math.max(0, Math.floor(r.height));
      setSize(prev => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* ---------------- canvas 的可读标签 ---------------- */

  useEffect(() => {
    const cv =
      wrapRef.current == null ? null : wrapRef.current.querySelector("canvas");
    if (cv == null) return;
    cv.setAttribute("role", "img");
    cv.setAttribute(
      "aria-label",
      "股票行情画布：" +
        total.toLocaleString("en-US") +
        " 行。上下方向键移动选中行，斜杠聚焦搜索，Esc 清除。"
    );
  }, [size.w, total]);

  /* ---------------- flash 动画：只重绘可见价格格 ---------------- */

  const runFlashFrame = useCallback(() => {
    flashRafRef.current = 0;
    const grid = gridRef.current;
    if (grid == null) return;
    const now = performance.now();
    const range = visibleRangeRef.current;
    const view = viewRef.current;
    const flashes = flashRef.current;
    const priceCol = visibleColsRef.current.findIndex(c => c.id === "price");
    if (priceCol < 0) return;
    const items = [];
    let anyActive = false;
    for (let r = range.y; r < range.y + range.height; r++) {
      const row = view[r];
      if (row == null) continue;
      const f = flashes.get(row.id);
      if (f == null) continue;
      items.push({ cell: [priceCol, r] });
      if (now - f.t < FLASH_MS) anyActive = true;
    }
    if (items.length > 0) grid.updateCells(items);
    if (anyActive) flashRafRef.current = requestAnimationFrame(runFlashFrame);
  }, []);

  const ensureFlashLoop = useCallback(() => {
    if (reducedRef.current) return;
    if (flashRafRef.current === 0) {
      flashRafRef.current = requestAnimationFrame(runFlashFrame);
    }
  }, [runFlashFrame]);

  /* ---------------- 行情订阅：只做 version tick ---------------- */

  useEffect(() => {
    const unsubscribe = M.onUpdate((changed, at) => {
      const t0 = performance.now();
      const now = t0;
      const flashes = flashRef.current;
      const prev = prevPriceRef.current;
      for (let i = 0; i < changed.length; i++) {
        const row = changed[i];
        const last = prev.get(row.id);
        prev.set(row.id, row.price);
        if (last !== undefined && last !== row.price) {
          flashes.set(row.id, { t: now, dir: row.price > last ? 1 : -1 });
        }
      }
      flashes.forEach((f, id) => {
        if (now - f.t > FLASH_MS + 120) flashes.delete(id);
      });
      if (flashes.size > 0) ensureFlashLoop();

      /* 组均值必须与这一批 quotes 同一批更新 */
      setGroups(computeGroups(baseRowsRef.current));

      const ms = performance.now() - t0;
      updateMsRef.current = ms;
      setUpdateMs(ms);
      updatedRef.current = at;
      setLastUpdated(at);

      if (pendingRafRef.current === 0) {
        pendingRafRef.current = requestAnimationFrame(() => {
          pendingRafRef.current = 0;
          setVersion(v => v + 1);
        });
      }
    });
    M.start({ hz: hzRef.current });
    return () => {
      unsubscribe();
      M.stop();
      if (pendingRafRef.current !== 0) {
        cancelAnimationFrame(pendingRafRef.current);
        pendingRafRef.current = 0;
      }
      if (flashRafRef.current !== 0) {
        cancelAnimationFrame(flashRafRef.current);
        flashRafRef.current = 0;
      }
      if (toastTimerRef.current !== 0) clearTimeout(toastTimerRef.current);
    };
  }, [ensureFlashLoop]);

  /* ---------------- FPS ---------------- */

  useEffect(() => {
    let frames = 0;
    let mark = performance.now();
    let raf = 0;
    const loop = now => {
      frames++;
      if (now - mark >= 1000) {
        const value = Math.round((frames * 1000) / (now - mark));
        fpsRef.current = value;
        setFps(value);
        frames = 0;
        mark = now;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  /* ---------------- 主题切换后重绘 canvas ---------------- */

  useEffect(() => {
    const grid = gridRef.current;
    const range = visibleRangeRef.current;
    if (grid != null && range.height > 0) {
      const items = [];
      for (let r = range.y; r < range.y + range.height; r++) {
        visibleColsRef.current.forEach((_, c) => items.push({ cell: [c, r] }));
      }
      grid.updateCells(items);
    }
    setVersion(v => v + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dark]);

  /* ---------------- 选中行重绘 / 滚动 ---------------- */

  const prevSelRef = useRef(-1);
  useEffect(() => {
    const grid = gridRef.current;
    if (grid != null) {
      const rows = [prevSelRef.current, selected].filter(r => r >= 0);
      if (rows.length > 0) {
        const items = [];
        rows.forEach(r => {
          visibleColsRef.current.forEach((_, c) => items.push({ cell: [c, r] }));
        });
        grid.updateCells(items);
      }
    }
    prevSelRef.current = selected;
    if (selected >= 0 && grid != null) {
      const range = visibleRangeRef.current;
      if (selected < range.y || selected >= range.y + range.height) {
        grid.scrollTo(0, selected, "vertical", 0, 0, {
          vAlign: selected < range.y ? "start" : "end",
        });
      }
    }
  }, [selected]);

  const prevHoverRef = useRef(-1);
  useEffect(() => {
    const grid = gridRef.current;
    if (grid != null) {
      const rows = [prevHoverRef.current, hoverRow].filter(r => r >= 0);
      if (rows.length > 0) {
        const items = [];
        rows.forEach(r => {
          visibleColsRef.current.forEach((_, c) => items.push({ cell: [c, r] }));
        });
        grid.updateCells(items);
      }
    }
    prevHoverRef.current = hoverRow;
  }, [hoverRow]);

  /* ---------------- 键盘 ---------------- */

  useEffect(() => {
    const onKey = e => {
      const t = e.target;
      const typing =
        t != null &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.isContentEditable === true);

      if (e.key === "Escape") {
        if (addOpen) {
          e.preventDefault();
          closeAdd();
          return;
        }
        if (colsOpen) {
          e.preventDefault();
          setColsOpen(false);
          return;
        }
        if (ctxMenu != null) {
          e.preventDefault();
          dismissMenu(true);
          return;
        }
        if (typing && searchInputRef.current === t) {
          e.preventDefault();
          changeSearch("");
          if (t.blur) t.blur();
          setSelected(-1);
          return;
        }
        if (!typing) {
          e.preventDefault();
          changeSearch("");
          setSelected(-1);
        }
        return;
      }

      if (addOpen || colsOpen || ctxMenu != null) return;
      if (typing) return;

      /* 键盘打开行菜单：ContextMenu 键或 Shift+F10。
       * 位置取选中行在当前可见区里的槽位，菜单才会贴着行出现。 */
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
        e.preventDefault();
        if (viewRef.current.length === 0) return;
        const idx = selectedRef.current >= 0 ? selectedRef.current : 0;
        const canvas =
          wrapRef.current == null
            ? null
            : wrapRef.current.querySelector("canvas");
        let x = 48;
        let y = 120;
        if (canvas != null) {
          const r = canvas.getBoundingClientRect();
          const range = visibleRangeRef.current;
          const rel = Math.max(
            0,
            Math.min(Math.max(0, range.height - 1), idx - range.y)
          );
          x = r.left + 60;
          y = r.top + HEADER_H + rel * ROW_H + ROW_H + 2;
        }
        openMenuAt(idx, x, y);
        return;
      }

      if (e.key === "/") {
        e.preventDefault();
        if (searchInputRef.current != null) {
          searchInputRef.current.focus();
          searchInputRef.current.select();
        }
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const max = viewRef.current.length - 1;
        if (max < 0) return;
        e.preventDefault();
        e.stopPropagation();
        const cur = selectedRef.current;
        const delta = e.key === "ArrowDown" ? 1 : -1;
        const next =
          cur < 0
            ? delta > 0
              ? 0
              : max
            : Math.max(0, Math.min(max, cur + delta));
        setSelected(next);
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        if (viewRef.current.length > 0 && selectedRef.current < 0) {
          setSelected(0);
        }
        if (detailRef.current != null) detailRef.current.focus();
        return;
      }
      if (e.key === "Delete") {
        const row = viewRef.current[selectedRef.current];
        if (row != null) {
          e.preventDefault();
          removeRow(row);
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [
    addOpen,
    colsOpen,
    ctxMenu,
    closeAdd,
    changeSearch,
    removeRow,
    dismissMenu,
    openMenuAt,
  ]);

  /* ---------------- 弹层：点外部关闭 / 聚焦 ---------------- */

  useEffect(() => {
    if (!colsOpen) return undefined;
    const onDown = e => {
      if (e.target.closest != null && e.target.closest(".menu-anchor")) return;
      setColsOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [colsOpen]);

  useEffect(() => {
    if (ctxMenu == null) return undefined;
    const onDown = e => {
      if (e.target.closest != null && e.target.closest("#ctx-menu")) return;
      setCtxMenu(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [ctxMenu]);

  useEffect(() => {
    if (addOpen && addInputRef.current != null) {
      addInputRef.current.focus();
      addInputRef.current.select();
    }
  }, [addOpen]);

  /* ---------------- 列显隐持久化 ---------------- */

  const toggleColumn = useCallback(id => {
    if (id === "name") return;
    const cur = hiddenRef.current;
    const next = cur.includes(id)
      ? cur.filter(x => x !== id)
      : cur.concat(id);
    hiddenRef.current = next;
    setHidden(next);
    try {
      localStorage.setItem(HIDDEN_COLS_KEY, JSON.stringify(next));
    } catch (e) {
      /* file:// 下个别浏览器禁用 storage，设置退化为本次会话 */
    }
    setVersion(v => v + 1);
  }, []);

  /* ---------------- 频率 ---------------- */

  const changeHz = useCallback(value => {
    if (value === 0) {
      pausedRef.current = true;
      setPaused(true);
      M.stop();
      flashRef.current.clear();
      if (flashRafRef.current !== 0) {
        cancelAnimationFrame(flashRafRef.current);
        flashRafRef.current = 0;
      }
      setVersion(v => v + 1);
    } else {
      pausedRef.current = false;
      setPaused(false);
      hzRef.current = value;
      setHz(value);
      M.setHz(value);
    }
  }, []);

  /* ---------------- getCellContent ---------------- */

  const getCellContent = useCallback(
    cell => {
      const rowIndex = cell[1];
      const col = visibleCols[cell[0]];
      const r = viewRef.current[rowIndex];
      if (r == null || col == null) {
        return {
          kind: GridCellKind.Loading,
          allowOverlay: false,
          skeletonWidth: 40,
        };
      }
      const stale = r.stale === true;
      switch (col.id) {
        case "name":
          return {
            kind: GridCellKind.Custom,
            allowOverlay: false,
            readonly: true,
            copyData: r.name + " " + r.code,
            data: {
              type: "name",
              name: r.name,
              code: r.code,
              selected: rowIndex === selectedRef.current,
              pinned: pinnedRef.current.has(r.id),
              pinColor: p.accent,
              stale,
            },
          };
        case "price":
          return {
            kind: GridCellKind.Custom,
            allowOverlay: false,
            readonly: true,
            copyData: FMT.price(r.price),
            data: {
              type: "price",
              text: FMT.price(r.price),
              color: signColor(r.pct, stale, p),
              flash: stale ? null : flashRef.current.get(r.id) || null,
              stale,
            },
          };
        case "spark":
          return {
            kind: GridCellKind.Custom,
            allowOverlay: false,
            readonly: true,
            copyData: r.sparkStr,
            data: {
              type: "spark",
              values: r.spark,
              color: signColor(r.pct, stale, p),
              stale,
            },
          };
        case "pct":
          return textCell(FMT.pct(r.pct), signColor(r.pct, stale, p), "right");
        case "chg":
          return textCell(FMT.chg(r.chg), signColor(r.chg, stale, p), "right");
        case "amount":
          return textCell(FMT.amount(r.amount), p.text2, "right");
        case "turnover":
          return textCell(
            isFinite(r.turnover) ? r.turnover.toFixed(2) + "%" : "—",
            p.text2,
            "right"
          );
        case "vr":
          return textCell(
            isFinite(r.vr) ? r.vr.toFixed(2) : "—",
            p.text2,
            "right"
          );
        case "status":
          return textCell(stale ? "停牌" : "正常", stale ? p.text3 : p.text2, "center");
        default:
          return textCell("—", p.text3, "right");
      }
    },
    // version 只用来把 tick 变成一次重绘；闭包里的 ref 才是数据源。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version, visibleCols, p]
  );

  /* ---------------- 表头自绘（含排序箭头） ---------------- */

  const drawHeader = useCallback(
    (args, drawContent) => {
      const col = visibleCols[args.columnIndex];
      if (col == null) {
        drawContent();
        return;
      }
      const cur = sortRef.current;
      const active = cur != null && cur.key === col.id;
      const arrow = active ? (cur.dir === "desc" ? "↓" : "↑") : "";
      const { ctx, rect, theme: t } = args;
      const cy = rect.y + rect.height / 2 + 0.5;

      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.x, rect.y, rect.width, rect.height);
      ctx.clip();
      ctx.font = "500 11px " + FONT_SANS;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      const titleW = ctx.measureText(col.title).width;
      const arrowW = arrow === "" ? 0 : 5 + ctx.measureText(arrow).width;
      const width = titleW + arrowW;
      let x;
      if (col.align === "right") x = rect.x + rect.width - 10 - width;
      else if (col.align === "center") x = rect.x + (rect.width - width) / 2;
      else x = rect.x + 12;

      ctx.fillStyle = active ? t.textMedium : t.textLight;
      ctx.fillText(col.title, x, cy);
      if (arrow !== "") {
        ctx.fillStyle = t.accentColor;
        ctx.fillText(arrow, x + titleW + 5, cy);
      }
      ctx.restore();
    },
    [visibleCols]
  );

  /* ---------------- 交互 ---------------- */

  const getRowThemeOverride = useCallback(
    row => (row === hoverRow ? { bgCell: p.hover } : undefined),
    [hoverRow, p]
  );

  const onVisibleRegionChanged = useCallback((range, translateX) => {
    visibleRangeRef.current = { y: range.y, height: range.height };
    visibleRef.current = range.height;
    setVisible(prev => (prev === range.height ? prev : range.height));
    setTx(prev => (prev === translateX ? prev : translateX));
  }, []);

  const onItemHovered = useCallback(ev => {
    const row = ev != null && ev.kind === "cell" ? ev.location[1] : -1;
    setHoverRow(prev => (prev === row ? prev : row));
  }, []);

  const onCellClicked = useCallback(cell => {
    setSelected(cell[1]);
    setCtxMenu(null);
  }, []);

  const onGridSelectionChange = useCallback(sel => {
    if (sel.current != null) setSelected(sel.current.cell[1]);
    else if (sel.rows.length > 0) {
      const first = sel.rows.first();
      if (first !== undefined) setSelected(first);
    }
  }, []);

  const onCellContextMenu = useCallback(
    (cell, event) => {
      if (event != null && event.preventDefault) event.preventDefault();
      openMenuAt(
        cell[1],
        event == null ? 48 : event.clientX,
        event == null ? 120 : event.clientY
      );
    },
    [openMenuAt]
  );

  const gridSelection = useMemo(
    () => ({
      columns: CompactSelection.empty(),
      rows:
        selected >= 0
          ? CompactSelection.fromSingleSelection(selected)
          : CompactSelection.empty(),
    }),
    [selected]
  );

  /* ---------------- 自测钩子 ---------------- */

  useEffect(() => {
    window.__demoStats = () => ({
      total: baseRowsRef.current.length,
      visible: visibleRef.current,
      domRows: 0, /* 行全部画在 canvas 上，没有逐行 DOM */
      hz: pausedRef.current ? 0 : hzRef.current,
      fps: fpsRef.current,
      sortMs: Math.round(sortMsRef.current * 10) / 10,
      updateMs: Math.round(updateMsRef.current * 10) / 10,
      updated: updatedRef.current,
      ticks: updatedRef.current,
      theme: document.documentElement.getAttribute("data-theme"),
      group: groupRef.current,
      search: searchRef.current,
      rows: viewRef.current.length,
      selected: selectedRef.current,
      selectedCode:
        viewRef.current[selectedRef.current] == null
          ? null
          : viewRef.current[selectedRef.current].code,
      selectedGroup:
        viewRef.current[selectedRef.current] == null
          ? null
          : viewRef.current[selectedRef.current].group,
      firstCode: viewRef.current[0] == null ? null : viewRef.current[0].code,
      pinned: pinnedRef.current.size,
      pinnedCodes: baseRowsRef.current
        .filter(r => pinnedRef.current.has(r.id))
        .map(r => r.code),
      menuOpen: document.getElementById("ctx-menu") != null,
    });
    window.__demoDebug = () => ({
      firstCode: viewRef.current[0] == null ? null : viewRef.current[0].code,
      group: groupRef.current,
      search: searchRef.current,
      rows: viewRef.current.length,
      selected: selectedRef.current,
      visible: visibleRef.current,
      tx: visibleRangeRef.current,
      hidden: hiddenRef.current,
      flashCount: flashRef.current.size,
      pinned: Array.from(pinnedRef.current),
      renderVersion: version,
    });
  }, [version]);

  /* ---------------- 渲染 ---------------- */

  const hzText = paused ? "已暂停" : hz + " Hz";
  const statusText =
    total.toLocaleString("en-US") +
    " 只 · 置顶 " +
    pinnedIds.length +
    " · 可见 " +
    visible +
    " 行 · 分组 " +
    currentGroup.count.toLocaleString("en-US") +
    " 只 · " +
    hzText +
    " · " +
    fps +
    " FPS · 排序 " +
    (sortMs > 0 ? sortMs.toFixed(1) : "—") +
    " ms · 更新 " +
    (updateMs > 0 ? updateMs.toFixed(1) : "—") +
    " ms · 最近更新 " +
    clock(lastUpdated);

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-left">
          <span className="badge" aria-hidden="true">
            GD
          </span>
          <div className="titles">
            <h1>Glide + 自绘</h1>
            <p>{total.toLocaleString("en-US")} 只 · 假数据</p>
          </div>
        </div>

        <div className="topbar-right">
          <div className="freq" role="group" aria-label="更新频率">
            {[1, 4, 10].map(v => (
              <button
                key={v}
                type="button"
                aria-pressed={!paused && hz === v ? "true" : "false"}
                onClick={() => changeHz(v)}
              >
                {v} Hz
              </button>
            ))}
            <button
              type="button"
              aria-pressed={paused ? "true" : "false"}
              onClick={() => changeHz(paused ? hz : 0)}
            >
              暂停
            </button>
          </div>

          <label className="search" htmlFor="search">
            <span className="search-icon" aria-hidden="true">
              ⌕
            </span>
            <input
              id="search"
              ref={searchInputRef}
              type="search"
              value={search}
              placeholder="搜索代码 / 名称"
              aria-label="搜索代码或名称"
              autoComplete="off"
              spellCheck={false}
              onChange={e => changeSearch(e.target.value)}
            />
            {search !== "" ? (
              <button
                type="button"
                className="search-clear"
                aria-label="清除搜索"
                onClick={() => {
                  changeSearch("");
                  if (searchInputRef.current != null) searchInputRef.current.focus();
                }}
              >
                ×
              </button>
            ) : null}
          </label>

          <button id="add-btn" type="button" className="tool-btn" onClick={openAdd}>
            ＋ 添加
          </button>

          <div className="menu-anchor">
            <button
              id="cols-btn"
              type="button"
              className="tool-btn"
              aria-haspopup="dialog"
              aria-expanded={colsOpen ? "true" : "false"}
              onClick={() => setColsOpen(v => !v)}
            >
              列
            </button>
            {colsOpen ? (
              <div
                id="cols-popover"
                className="popover cols-popover"
                role="dialog"
                aria-label="列显示设置"
              >
                <div className="popover-head">显示列</div>
                {COLS.map(col => {
                  const isName = col.id === "name";
                  const checked = !hidden.includes(col.id);
                  return (
                    <label className="col-row" key={col.id}>
                      <input
                        id={"col-" + col.id}
                        type="checkbox"
                        checked={checked}
                        disabled={isName}
                        onChange={() => toggleColumn(col.id)}
                      />
                      <span>{col.title}</span>
                      {isName ? <small>固定</small> : null}
                    </label>
                  );
                })}
                <div className="popover-foot">设置已保存到 localStorage</div>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <div className="body">
        <aside className="groups" aria-label="分组">
          <div className="groups-head">分组</div>
          {groups.map(g => (
            <button
              key={g.name}
              type="button"
              className={"group-item" + (g.name === group ? " active" : "")}
              data-group={g.name}
              aria-pressed={g.name === group ? "true" : "false"}
              onClick={() => changeGroup(g.name)}
            >
              <span className="g-name">{g.name}</span>
              <span className="g-count">{g.count.toLocaleString("en-US")}</span>
              <span className={"g-avg " + tint(g.avg)}>{FMT.pct(g.avg)}</span>
            </button>
          ))}
          <div className="groups-note">组均值与行情同批更新</div>
        </aside>

        <main className="grid-main">
          <div
            className="grid-wrap"
            ref={wrapRef}
            role="region"
            aria-label="股票行情表格"
            tabIndex={-1}
          >
            <div className="grid-canvas">
              {size.w > 0 && size.h > 0 ? (
                <DataEditor
                  ref={gridRef}
                  width={size.w}
                  height={size.h}
                  rows={viewLen}
                  columns={columns}
                  getCellContent={getCellContent}
                  customRenderers={RENDERERS}
                  rowHeight={ROW_H}
                  headerHeight={HEADER_H}
                  rowMarkers="none"
                  theme={theme}
                  gridSelection={gridSelection}
                  onGridSelectionChange={onGridSelectionChange}
                  onCellClicked={onCellClicked}
                  onCellContextMenu={onCellContextMenu}
                  onVisibleRegionChanged={onVisibleRegionChanged}
                  onItemHovered={onItemHovered}
                  onHeaderClicked={colIndex => {
                    const col = visibleCols[colIndex];
                    if (col != null) applySort(col.id);
                  }}
                  getRowThemeOverride={getRowThemeOverride}
                  drawHeader={drawHeader}
                  drawFocusRing={false}
                  smoothScrollX={false}
                  smoothScrollY={false}
                  overscrollX={0}
                  overscrollY={0}
                  freezeColumns={0}
                  rangeSelect="none"
                  columnSelect="none"
                  rowSelect="none"
                  preventDiagonalScrolling
                />
              ) : null}
            </div>

            {/*
              透明表头覆盖层：Glide 的表头画在 canvas 上，读屏和自动化都点不到。
              这里用与列宽严格对齐的 DOM 列头承载 aria-sort / 键盘排序，
              视觉仍由 canvas 的 drawHeader 提供（覆盖层本身透明）。
            */}
            <div
              className="header-overlay"
              role="rowgroup"
              aria-label="表头"
              style={{
                width: totalW,
                height: HEADER_H,
                transform: "translateX(" + -tx + "px)",
              }}
            >
              <div className="header-row" role="row">
                {visibleCols.map(col => {
                  const active = sort != null && sort.key === col.id;
                  const ariaSort = active
                    ? sort.dir === "desc"
                      ? "descending"
                      : "ascending"
                    : "none";
                  const label = active
                    ? col.title +
                      "，当前" +
                      (sort.dir === "desc" ? "降序" : "升序") +
                      "，点击切换为" +
                      (sort.dir === "desc" ? "升序" : "取消排序")
                    : col.title + (col.sortable ? "，点击按降序排序" : "，不可排序");
                  return (
                    <div
                      key={col.id}
                      className="hcell"
                      role="columnheader"
                      aria-sort={col.sortable ? ariaSort : undefined}
                      style={{ width: col.width }}
                    >
                      <button
                        type="button"
                        className="hbtn"
                        aria-label={label}
                        tabIndex={col.sortable ? 0 : -1}
                        onClick={() => applySort(col.id)}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {viewLen === 0 ? (
              <div className="empty-state" id="empty-state">
                <b>没有匹配的标的</b>
                <span>试试其它代码/名称，或切换分组</span>
              </div>
            ) : null}
          </div>
        </main>

        <Details
          row={selectedRow}
          palette={p}
          version={version}
          detailRef={detailRef}
          onRemove={removeRow}
        />
      </div>

      <footer className="statusbar" aria-live="polite">
        <span id="status">{statusText}</span>
      </footer>

      {addOpen ? (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.target === e.currentTarget) closeAdd();
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-title"
          >
            <div className="modal-head" id="add-title">
              添加自选
            </div>
            <p className="modal-hint">
              输入代码或名称，例如 601318、中国平安。演示只改内存，不写后端。
            </p>
            <input
              id="add-input"
              ref={addInputRef}
              className="add-input"
              type="text"
              value={addValue}
              placeholder="代码或名称"
              aria-label="要添加的股票代码或名称"
              autoComplete="off"
              spellCheck={false}
              onChange={e => {
                setAddValue(e.target.value);
                setAddError("");
              }}
              onKeyDown={e => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submitAdd();
                }
              }}
            />
            <div className="form-error" id="add-error" role="alert">
              {addError}
            </div>
            <div className="modal-actions">
              <button type="button" className="tool-btn" onClick={closeAdd}>
                取消
              </button>
              <button
                type="button"
                className="tool-btn primary"
                id="add-submit"
                onClick={submitAdd}
              >
                添加
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {ctxMenu != null ? (
        <ContextMenu
          menu={ctxMenu}
          pinned={pinnedIds.indexOf(ctxMenu.row.id) >= 0}
          groups={GROUPS}
          onCopy={copyRowCode}
          onTogglePin={togglePin}
          onMove={moveRowToGroup}
          onRemove={removeRow}
          onClose={() => dismissMenu(true)}
        />
      ) : null}

      {toast !== "" ? (
        <div className="toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}

createRoot(document.getElementById("app")).render(<App />);
