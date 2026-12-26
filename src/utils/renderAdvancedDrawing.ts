import type { ChartDrawing, ChartDrawingPoint } from '../types/chartTools.ts';
import type { ChartPoint } from '../types/market.ts';
import {
  computeAnchoredVwap,
  computeRegressionChannel,
  computeTrendAngleDeg,
  FIB_CHANNEL_LEVELS,
  FIB_TIME_ZONES,
  GANN_RATIOS,
  getDrawingLineDash,
} from './advancedDrawings.ts';
import { hexToRgba } from './chartGeometry.ts';

export interface AdvancedDrawingRenderCtx {
  ctx: CanvasRenderingContext2D;
  dr: ChartDrawing;
  isSelected: boolean;
  isPreview: boolean;
  baseStroke: number;
  rawPts: ChartPoint[];
  padLeft: number;
  plotRight: number;
  mainTop: number;
  mainBottom: number;
  darkTerminal: boolean;
  getBarX: (barIdx: number) => number;
  getPriceY: (price: number) => number;
  rBarDraw: (pt: ChartDrawingPoint) => number;
  formatAxisPrice: (price: number) => string;
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  bg: string,
  fg = '#FFFFFF',
  padLeft = 0,
  plotRight = 10000
) {
  ctx.save();
  ctx.font = '700 9.5px "JetBrains Mono", ui-monospace, monospace';
  const w = ctx.measureText(text).width + 10;
  const h = 16;
  const bx = Math.max(padLeft + 2, Math.min(plotRight - w - 2, cx - w / 2));
  const by = cy - h / 2;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(bx, by, w, h, 4);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + w / 2, by + h / 2 + 0.5);
  ctx.restore();
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  size = 9
) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - size * Math.cos(angle - Math.PI / 6), y2 - size * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x2 - size * Math.cos(angle + Math.PI / 6), y2 - size * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Renders any of the 17 new TradingView-grade trendline, channel, Fib, Gann,
 * Anchored VWAP, and pattern drawing tools. Returns true if handled.
 */
export function renderAdvancedDrawing(p: AdvancedDrawingRenderCtx): boolean {
  const {
    ctx,
    dr,
    isSelected,
    isPreview,
    baseStroke,
    rawPts,
    padLeft,
    plotRight,
    mainTop,
    mainBottom,
    darkTerminal,
    getBarX,
    getPriceY,
    rBarDraw,
    formatAxisPrice,
  } = p;

  const dash = getDrawingLineDash(dr.lineStyle, isPreview);
  ctx.setLineDash(dash);

  // 1. Horizontal Ray (extends right from click point)
  if (dr.tool === 'hray' && dr.points[0]) {
    const x1 = getBarX(rBarDraw(dr.points[0]));
    const y1 = getPriceY(dr.points[0].price);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(plotRight, y1);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = dr.color;
    ctx.beginPath();
    ctx.arc(x1, y1, isSelected ? 4.5 : 3.2, 0, Math.PI * 2);
    ctx.fill();
    drawBadge(ctx, formatAxisPrice(dr.points[0].price), plotRight - 36, y1, dr.color, '#FFFFFF', padLeft, plotRight);
    return true;
  }

  // 2. Cross Line (pinned simultaneous horizontal + vertical line)
  if (dr.tool === 'crossline' && dr.points[0]) {
    const x1 = getBarX(rBarDraw(dr.points[0]));
    const y1 = getPriceY(dr.points[0].price);
    ctx.beginPath();
    ctx.moveTo(padLeft, y1);
    ctx.lineTo(plotRight, y1);
    ctx.moveTo(x1, mainTop);
    ctx.lineTo(x1, mainBottom);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = dr.color;
    ctx.beginPath();
    ctx.arc(x1, y1, 4, 0, Math.PI * 2);
    ctx.fill();
    drawBadge(ctx, formatAxisPrice(dr.points[0].price), plotRight - 36, y1, dr.color, '#FFFFFF', padLeft, plotRight);
    return true;
  }

  // 3. Info Line (Δprice, Δ%, bars count, angle°)
  if (dr.tool === 'infoline' && dr.points.length >= 2) {
    const b1 = rBarDraw(dr.points[0]);
    const b2 = rBarDraw(dr.points[1]);
    const x1 = getBarX(b1);
    const y1 = getPriceY(dr.points[0].price);
    const x2 = getBarX(b2);
    const y2 = getPriceY(dr.points[1].price);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (dr.arrowEnd) drawArrowHead(ctx, x1, y1, x2, y2, dr.color);
    const diff = dr.points[1].price - dr.points[0].price;
    const pct = dr.points[0].price > 0 ? (diff / dr.points[0].price) * 100 : 0;
    const bars = Math.max(1, Math.round(Math.abs(b2 - b1)));
    const deg = computeTrendAngleDeg(x1, y1, x2, y2);
    const lbl = `${diff >= 0 ? '+' : ''}${formatAxisPrice(diff)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${bars}b · ${deg.toFixed(1)}°`;
    drawBadge(ctx, lbl, (x1 + x2) / 2, Math.min(y1, y2) - 14, dr.color, '#FFFFFF', padLeft, plotRight);
    return true;
  }

  // 4. Trend Angle (slope + horizontal baseline + arc + degree label)
  if (dr.tool === 'trendangle' && dr.points.length >= 2) {
    const x1 = getBarX(rBarDraw(dr.points[0]));
    const y1 = getPriceY(dr.points[0].price);
    const x2 = getBarX(rBarDraw(dr.points[1]));
    const y2 = getPriceY(dr.points[1].price);
    const deg = computeTrendAngleDeg(x1, y1, x2, y2);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    // Horizontal reference baseline
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.globalAlpha = 0.65;
    const baseLen = Math.max(48, Math.min(120, Math.hypot(x2 - x1, y2 - y1)));
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 + baseLen, y1);
    ctx.stroke();
    // Angle arc
    ctx.setLineDash([]);
    const r = Math.min(34, Math.max(18, baseLen * 0.45));
    const endAng = Math.atan2(y2 - y1, x2 - x1);
    ctx.beginPath();
    ctx.arc(x1, y1, r, 0, endAng, y2 < y1);
    ctx.stroke();
    ctx.restore();
    ctx.setLineDash([]);
    drawBadge(ctx, `${deg >= 0 ? '+' : ''}${deg.toFixed(1)}°`, x1 + 52, y1 + (y2 < y1 ? -14 : 14), dr.color, '#FFFFFF', padLeft, plotRight);
    return true;
  }

  // 5. Regression Trend Channel (true OLS linear regression + ±1σ / ±2σ)
  if (dr.tool === 'regchannel' && dr.points.length >= 2 && rawPts.length >= 2) {
    const reg = computeRegressionChannel(rawPts, rBarDraw(dr.points[0]), rBarDraw(dr.points[1]));
    if (!reg) return true;
    const x1 = getBarX(reg.startIdx);
    const x2 = getBarX(reg.endIdx);
    const midY1 = getPriceY(reg.startPrice);
    const midY2 = getPriceY(reg.endPrice);
    const upY1 = getPriceY(reg.startPrice + reg.stdDev * 2);
    const upY2 = getPriceY(reg.endPrice + reg.stdDev * 2);
    const loY1 = getPriceY(reg.startPrice - reg.stdDev * 2);
    const loY2 = getPriceY(reg.endPrice - reg.stdDev * 2);

    ctx.fillStyle = hexToRgba(dr.color, 0.11);
    ctx.beginPath();
    ctx.moveTo(x1, upY1);
    ctx.lineTo(x2, upY2);
    ctx.lineTo(x2, loY2);
    ctx.lineTo(x1, loY1);
    ctx.closePath();
    ctx.fill();

    // ±2σ bounds
    ctx.beginPath();
    ctx.moveTo(x1, upY1);
    ctx.lineTo(x2, upY2);
    ctx.moveTo(x1, loY1);
    ctx.lineTo(x2, loY2);
    ctx.stroke();

    // Best-fit midline (dashed)
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(x1, midY1);
    ctx.lineTo(x2, midY2);
    ctx.stroke();
    ctx.setLineDash([]);
    drawBadge(ctx, `LR ±2σ`, (x1 + x2) / 2, Math.min(upY1, upY2) - 10, dr.color, '#FFFFFF', padLeft, plotRight);
    return true;
  }

  // 6. Flat Top / Bottom Channel (horizontal rail + sloped rail)
  if (dr.tool === 'flatchannel' && dr.points.length >= 2) {
    const x1 = getBarX(rBarDraw(dr.points[0]));
    const y1 = getPriceY(dr.points[0].price);
    const x2 = getBarX(rBarDraw(dr.points[1]));
    const y2 = getPriceY(dr.points[1].price);
    const flatY = dr.points[2] ? getPriceY(dr.points[2].price) : Math.min(y1, y2) - 38;
    ctx.fillStyle = hexToRgba(dr.color, 0.12);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x2, flatY);
    ctx.lineTo(x1, flatY);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.moveTo(x1, flatY);
    ctx.lineTo(x2, flatY);
    ctx.stroke();
    ctx.setLineDash([]);
    return true;
  }

  // 7. Disjoint Channel (independent top/bottom slopes)
  if (dr.tool === 'disjointchannel' && dr.points.length >= 2) {
    const x1 = getBarX(rBarDraw(dr.points[0]));
    const y1 = getPriceY(dr.points[0].price);
    const x2 = getBarX(rBarDraw(dr.points[1]));
    const y2 = getPriceY(dr.points[1].price);
    const p3 = dr.points[2];
    const y3 = p3 ? getPriceY(p3.price) : y1 - 40;
    const slope = x2 !== x1 ? (y2 - y1) / (x2 - x1) : 0;
    const y4 = p3 ? y3 - slope * (x2 - x1) * 0.35 : y2 - 40;
    ctx.fillStyle = hexToRgba(dr.color, 0.1);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x2, y4);
    ctx.lineTo(x1, y3);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.moveTo(x1, y3);
    ctx.lineTo(x2, y4);
    ctx.stroke();
    ctx.setLineDash([]);
    return true;
  }

  // 8. Andrews' Pitchfork (3-pt: A anchor, B/C swing pivots)
  if (dr.tool === 'pitchfork' && dr.points.length >= 2) {
    const xA = getBarX(rBarDraw(dr.points[0]));
    const yA = getPriceY(dr.points[0].price);
    const xB = getBarX(rBarDraw(dr.points[1]));
    const yB = getPriceY(dr.points[1].price);
    const xC = dr.points[2] ? getBarX(rBarDraw(dr.points[2])) : xB;
    const yC = dr.points[2] ? getPriceY(dr.points[2].price) : yB + 50;
    const midX = (xB + xC) / 2;
    const midY = (yB + yC) / 2;
    const dx = midX - xA;
    const dy = midY - yA;
    const scale = Math.abs(dx) > 1 ? Math.max(2, (plotRight - xA) / Math.abs(dx)) : 2;
    const dir = dx >= 0 ? 1 : -1;

    ctx.fillStyle = hexToRgba(dr.color, 0.08);
    ctx.beginPath();
    ctx.moveTo(xB, yB);
    ctx.lineTo(xB + dx * scale * dir, yB + dy * scale * dir);
    ctx.lineTo(xC + dx * scale * dir, yC + dy * scale * dir);
    ctx.lineTo(xC, yC);
    ctx.closePath();
    ctx.fill();

    // Handle + median line + upper/lower prongs
    ctx.beginPath();
    ctx.moveTo(xA, yA);
    ctx.lineTo(xA + dx * scale * dir, yA + dy * scale * dir);
    ctx.moveTo(xB, yB);
    ctx.lineTo(xB + dx * scale * dir, yB + dy * scale * dir);
    ctx.moveTo(xC, yC);
    ctx.lineTo(xC + dx * scale * dir, yC + dy * scale * dir);
    ctx.stroke();

    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(xB, yB);
    ctx.lineTo(xC, yC);
    ctx.stroke();
    ctx.setLineDash([]);
    return true;
  }

  // 9. Fib Channel (3-pt parallel channel at Fibonacci ratios)
  if (dr.tool === 'fibchannel' && dr.points.length >= 2) {
    const x1 = getBarX(rBarDraw(dr.points[0]));
    const y1 = getPriceY(dr.points[0].price);
    const x2 = getBarX(rBarDraw(dr.points[1]));
    const y2 = getPriceY(dr.points[1].price);
    const yOff = dr.points[2] ? getPriceY(dr.points[2].price) - y1 : -50;
    for (const lvl of FIB_CHANNEL_LEVELS) {
      ctx.save();
      ctx.globalAlpha = lvl === 0 || lvl === 1 ? 1 : 0.78;
      ctx.setLineDash(lvl === 0 || lvl === 1 ? dash : [4, 4]);
      ctx.beginPath();
      ctx.moveTo(x1, y1 + yOff * lvl);
      ctx.lineTo(x2, y2 + yOff * lvl);
      ctx.stroke();
      ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = dr.color;
      ctx.textAlign = 'left';
      ctx.fillText(String(lvl), x2 + 4, y2 + yOff * lvl + 3);
      ctx.restore();
    }
    ctx.setLineDash([]);
    return true;
  }

  // 10. Fib Time Zone (vertical lines at Fibonacci bar intervals)
  if (dr.tool === 'fibtimezone' && dr.points.length >= 2) {
    const b1 = rBarDraw(dr.points[0]);
    const b2 = rBarDraw(dr.points[1]);
    const unitBars = Math.max(1, Math.abs(b2 - b1));
    ctx.save();
    for (const f of FIB_TIME_ZONES) {
      const x = getBarX(b1 + unitBars * f);
      if (x < padLeft || x > plotRight) continue;
      ctx.setLineDash(f === 1 ? dash : [4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, mainTop);
      ctx.lineTo(x, mainBottom);
      ctx.stroke();
      drawBadge(ctx, String(f), x, mainTop + 10, dr.color, '#FFFFFF', padLeft, plotRight);
    }
    ctx.restore();
    ctx.setLineDash([]);
    return true;
  }

  // 11. Gann Fan (rays at classic Gann ratios)
  if (dr.tool === 'gannfan' && dr.points.length >= 2) {
    const x1 = getBarX(rBarDraw(dr.points[0]));
    const y1 = getPriceY(dr.points[0].price);
    const x2 = getBarX(rBarDraw(dr.points[1]));
    const y2 = getPriceY(dr.points[1].price);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const reach = Math.max(1, (plotRight - x1) / Math.max(10, Math.abs(dx)));
    for (const g of GANN_RATIOS) {
      const isMain = g.mult === 1;
      ctx.save();
      ctx.lineWidth = isMain ? baseStroke + 0.6 : Math.max(1, baseStroke * 0.7);
      ctx.globalAlpha = isMain ? 1 : 0.72;
      ctx.setLineDash(isMain ? dash : [3, 3]);
      const ex = x1 + dx * reach * (dx >= 0 ? 1 : -1);
      const ey = y1 + dy * g.mult * reach * (dx >= 0 ? 1 : -1);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      const lx = Math.min(plotRight - 20, x1 + dx * 1.15);
      const ly = Math.max(mainTop + 10, Math.min(mainBottom - 10, y1 + dy * g.mult * 1.15));
      ctx.font = '700 8.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = dr.color;
      ctx.fillText(g.label, lx, ly);
      ctx.restore();
    }
    ctx.setLineDash([]);
    return true;
  }

  // 12. Anchored VWAP (true cumulative VWAP from clicked bar forward)
  if (dr.tool === 'avwap' && dr.points[0] && rawPts.length >= 2) {
    const anchorBar = rBarDraw(dr.points[0]);
    const res = computeAnchoredVwap(rawPts, anchorBar);
    if (res.points.length >= 2) {
      ctx.save();
      ctx.strokeStyle = dr.color;
      ctx.lineWidth = Math.max(1.8, baseStroke);
      ctx.setLineDash(dash);
      ctx.beginPath();
      res.points.forEach((vp, i) => {
        const vx = getBarX(vp.barIdx);
        const vy = getPriceY(vp.price);
        if (i === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      });
      ctx.stroke();
      const first = res.points[0];
      const ax = getBarX(first.barIdx);
      const ay = getPriceY(first.price);
      ctx.fillStyle = dr.color;
      ctx.beginPath();
      ctx.arc(ax, ay, 4.5, 0, Math.PI * 2);
      ctx.fill();
      const last = res.points[res.points.length - 1];
      drawBadge(
        ctx,
        res.usesTypicalMean ? `AVWAP~ ${formatAxisPrice(last.price)}` : `AVWAP ${formatAxisPrice(last.price)}`,
        getBarX(last.barIdx) - 24,
        getPriceY(last.price) - 12,
        dr.color,
        '#FFFFFF',
        padLeft,
        plotRight
      );
      ctx.restore();
    }
    return true;
  }

  // 13. Harmonic XABCD (up to 5 points with translucent wings & Fib ratios)
  if (dr.tool === 'xabcd' && dr.points.length >= 2) {
    const labels = ['X', 'A', 'B', 'C', 'D'];
    const coords = dr.points.slice(0, 5).map((pt) => ({
      x: getBarX(rBarDraw(pt)),
      y: getPriceY(pt.price),
      price: pt.price,
    }));
    if (coords.length >= 3) {
      ctx.fillStyle = hexToRgba(dr.color, 0.14);
      ctx.beginPath();
      ctx.moveTo(coords[0].x, coords[0].y);
      ctx.lineTo(coords[1].x, coords[1].y);
      ctx.lineTo(coords[2].x, coords[2].y);
      ctx.closePath();
      ctx.fill();
    }
    if (coords.length >= 5) {
      ctx.fillStyle = hexToRgba(dr.color, 0.14);
      ctx.beginPath();
      ctx.moveTo(coords[2].x, coords[2].y);
      ctx.lineTo(coords[3].x, coords[3].y);
      ctx.lineTo(coords[4].x, coords[4].y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.beginPath();
    coords.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
    ctx.stroke();
    ctx.setLineDash([]);
    coords.forEach((c, i) => drawBadge(ctx, labels[i], c.x, c.y - 12, dr.color, '#FFFFFF', padLeft, plotRight));
    if (coords.length >= 3) {
      const xa = Math.abs(coords[1].price - coords[0].price);
      const ab = Math.abs(coords[2].price - coords[1].price);
      if (xa > 0) {
        drawBadge(ctx, `AB/XA ${(ab / xa).toFixed(3)}`, (coords[0].x + coords[2].x) / 2, (coords[0].y + coords[2].y) / 2, darkTerminal ? '#1E293B' : '#0F172A', '#FFFFFF', padLeft, plotRight);
      }
    }
    if (coords.length >= 5) {
      const bc = Math.abs(coords[3].price - coords[2].price);
      const cd = Math.abs(coords[4].price - coords[3].price);
      if (bc > 0) {
        drawBadge(ctx, `CD/BC ${(cd / bc).toFixed(3)}`, (coords[2].x + coords[4].x) / 2, (coords[2].y + coords[4].y) / 2, darkTerminal ? '#1E293B' : '#0F172A', '#FFFFFF', padLeft, plotRight);
      }
    }
    return true;
  }

  // 14. Head & Shoulders (5-pt: LS, N1, Head, N2, RS + extended neckline)
  if (dr.tool === 'headshoulders' && dr.points.length >= 2) {
    const labels = ['LS', 'N1', 'HEAD', 'N2', 'RS'];
    const coords = dr.points.slice(0, 5).map((pt) => ({
      x: getBarX(rBarDraw(pt)),
      y: getPriceY(pt.price),
    }));
    ctx.beginPath();
    coords.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
    ctx.stroke();
    // Neckline connecting N1 & N2
    if (coords.length >= 4) {
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      const nx1 = coords[1].x;
      const ny1 = coords[1].y;
      const nx2 = coords[3].x;
      const ny2 = coords[3].y;
      const extX = Math.min(plotRight, nx2 + 80);
      const slope = nx2 !== nx1 ? (ny2 - ny1) / (nx2 - nx1) : 0;
      ctx.moveTo(Math.max(padLeft, nx1 - 40), ny1 - slope * 40);
      ctx.lineTo(extX, ny2 + slope * (extX - nx2));
      ctx.stroke();
      ctx.restore();
    }
    ctx.setLineDash([]);
    coords.forEach((c, i) => drawBadge(ctx, labels[i], c.x, c.y + (i % 2 === 0 ? -13 : 13), dr.color, '#FFFFFF', padLeft, plotRight));
    return true;
  }

  // 15. Elliott Wave (6-pt impulse: 0 → 1 → 2 → 3 → 4 → 5)
  if (dr.tool === 'elliott' && dr.points.length >= 2) {
    const labels = ['(0)', '(1)', '(2)', '(3)', '(4)', '(5)'];
    const coords = dr.points.slice(0, 6).map((pt) => ({
      x: getBarX(rBarDraw(pt)),
      y: getPriceY(pt.price),
    }));
    ctx.beginPath();
    coords.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
    ctx.stroke();
    ctx.setLineDash([]);
    coords.forEach((c, i) => drawBadge(ctx, labels[i], c.x, c.y + (i % 2 === 1 ? -13 : 13), dr.color, '#FFFFFF', padLeft, plotRight));
    return true;
  }

  // 16. Callout Note (anchor arrow + bordered note card)
  if (dr.tool === 'callout' && dr.points.length >= 2) {
    const x1 = getBarX(rBarDraw(dr.points[0]));
    const y1 = getPriceY(dr.points[0].price);
    const x2 = getBarX(rBarDraw(dr.points[1]));
    const y2 = getPriceY(dr.points[1].price);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = dr.color;
    ctx.beginPath();
    ctx.arc(x1, y1, 3.5, 0, Math.PI * 2);
    ctx.fill();
    drawBadge(ctx, dr.text?.trim() || 'Note', x2, y2, dr.color, '#FFFFFF', padLeft, plotRight);
    return true;
  }

  // 17. Highlighter (wide translucent freehand marker)
  if (dr.tool === 'highlighter' && dr.points.length >= 2) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(10, baseStroke * 5);
    ctx.beginPath();
    dr.points.forEach((pt, idx) => {
      const bx = getBarX(rBarDraw(pt));
      const by = getPriceY(pt.price);
      if (idx === 0) ctx.moveTo(bx, by);
      else ctx.lineTo(bx, by);
    });
    ctx.stroke();
    ctx.restore();
    return true;
  }

  return false;
}
