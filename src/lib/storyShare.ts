import QRCode from "qrcode";

/**
 * Instagram Story (9:16) PNG generator for LeyHadhiya share cards.
 * Draws directly with Canvas 2D at 1080×1920 so the QR code is rendered
 * module-by-module as perfect squares (no html2canvas scaling/distortion).
 */

export const STORY_W = 1080;
export const STORY_H = 1920;
export const SITE_ORIGIN = "https://leyhadhiya.com";

const INK = "#140A0E";
const INK_2 = "#241016";
const CRIMSON = "#C1121F";
const CRIMSON_DEEP = "#7A0B16";
const PAPER = "#FBF8F6";
const MUTED = "#7A6E72";
const TEXT = "#1B1215";
const FONT_DISPLAY = "'Sora', 'Inter', system-ui, -apple-system, sans-serif";
const FONT_BODY = "'Inter', system-ui, -apple-system, sans-serif";

export function formatUnits(n: number | null | undefined): string {
  const count = Number(n) || 0;
  return `${count} ${count === 1 ? "unit" : "units"}`;
}

export function requestShareUrl(id: string): string {
  return `${SITE_ORIGIN}/blood-requests?highlight=${encodeURIComponent(id)}`;
}

export function donorVerifyUrl(id: string): string {
  return `${SITE_ORIGIN}/verify-donor/${encodeURIComponent(id)}`;
}

export function requestStatusLabel(status?: string | null, urgency?: string | null, neededBefore?: string | null): string {
  const s = (status || "").toLowerCase();
  if (s === "expired") return "EXPIRED";
  if (s === "fulfilled") return "FULFILLED";
  if (neededBefore && new Date(neededBefore).getTime() <= Date.now()) return "EXPIRED";
  const u = (urgency || "").toLowerCase();
  if (u === "critical" || u === "emergency") return "EMERGENCY";
  if (u === "urgent") return "URGENT";
  return "ACTIVE";
}

const FONT_THAANA = "'Mv Izyan reethi Bold', 'MV Waheed', 'Faruma', sans-serif";
const BRAND_DV = "ލެ ހަދިޔިޔާ"; // ލޭ ހަދިޔާ
const BRAND_EN = "LeyHadhiya";

async function ensureFonts() {
  try {
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (!fonts) return;
    await Promise.race([
      Promise.all([
        fonts.load("800 120px 'Sora'"),
        fonts.load("700 48px 'Sora'"),
        fonts.load("600 36px 'Inter'"),
        fonts.load("500 32px 'Inter'"),
        // Brand wordmark: must be ready before any Thaana is drawn, or the PNG falls back to a system font.
        fonts.load(`700 48px "Mv Izyan reethi Bold"`, BRAND_DV),
        fonts.load(`700 96px "Mv Izyan reethi Bold"`, BRAND_DV),
      ]),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
    await Promise.race([fonts.ready, new Promise((r) => setTimeout(r, 2000))]);
  } catch {
    /* fall back to system fonts */
  }
}

let brandIconPromise: Promise<HTMLImageElement | null> | null = null;
let brandHeartPromise: Promise<HTMLImageElement | null> | null = null;
/** Crimson rounded-square app icon (for light / paper surfaces). */
function loadBrandIcon() {
  if (!brandIconPromise) brandIconPromise = loadImage("/brand-icon.png");
  return brandIconPromise;
}
/** Transparent white/rose sculpted heart cutout (for dark / crimson surfaces). */
function loadBrandHeart() {
  if (!brandHeartPromise) brandHeartPromise = loadImage("/brand-heart-white.png");
  return brandHeartPromise;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = setTimeout(() => resolve(null), 6000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawDrop(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, color: string) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy - s);
  ctx.bezierCurveTo(cx + s * 0.78, cy - s * 0.12, cx + s * 0.8, cy + s * 0.42, cx, cy + s * 0.8);
  ctx.bezierCurveTo(cx - s * 0.8, cy + s * 0.42, cx - s * 0.78, cy - s * 0.12, cx, cy - s);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  let out = text || "";
  if (ctx.measureText(out).width <= maxW) return out;
  while (out.length > 1 && ctx.measureText(out + "…").width > maxW) out = out.slice(0, -1);
  return out.trimEnd() + "…";
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = (text || "").split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const test = cur ? cur + " " + w : w;
    if (ctx.measureText(test).width <= maxW) {
      cur = test;
    } else {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length === maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (lines.length === maxLines && words.join(" ") !== lines.join(" ")) {
    lines[maxLines - 1] = fitText(ctx, lines[maxLines - 1] + " …", maxW);
  }
  return lines;
}

/** Draws a QR code as integer-sized square modules inside a size×size square. */
export function drawSquareQr(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  dark = INK,
) {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const quiet = 3;
  const cells = n + quiet * 2;
  const cell = Math.max(1, Math.floor(size / cells));
  const drawn = cell * cells;
  const ox = Math.round(x + (size - drawn) / 2);
  const oy = Math.round(y + (size - drawn) / 2);
  ctx.save();
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(Math.round(x), Math.round(y), size, size);
  ctx.fillStyle = dark;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.modules.get(r, c)) {
        ctx.fillRect(ox + (c + quiet) * cell, oy + (r + quiet) * cell, cell, cell);
      }
    }
  }
  ctx.restore();
}

function drawBackground(ctx: CanvasRenderingContext2D, tone: "ink" | "crimson") {
  const g = ctx.createLinearGradient(0, 0, 0, STORY_H);
  if (tone === "crimson") {
    g.addColorStop(0, "#9E0F1C");
    g.addColorStop(0.45, "#6E0B15");
    g.addColorStop(1, INK);
  } else {
    g.addColorStop(0, INK_2);
    g.addColorStop(0.5, INK);
    g.addColorStop(1, "#0C0608");
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, STORY_W, STORY_H);

  // Editorial line work: thin concentric arcs, low opacity, no glow.
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = 3;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.arc(STORY_W + 40, -40, 260 + i * 90, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(255,255,255,0.045)";
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(-60, STORY_H + 60, 300 + i * 100, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Bilingual brand lockup, centred horizontally, vertically centred on `y`:
 * [white/rose sculpted heart]  ލޭ ހަދިޔާ (Mv Izyan reethi Bold)
 *                             LeyHadhiya
 * then the subtitle underneath.
 */
function drawBrand(
  ctx: CanvasRenderingContext2D,
  y: number,
  subtitle: string,
  heart: HTMLImageElement | null,
) {
  ctx.save();
  const heartH = 118;
  const heartW = heart && heart.naturalHeight ? Math.round((heart.naturalWidth / heart.naturalHeight) * heartH) : 106;
  const gap = 30;

  ctx.font = `700 84px ${FONT_THAANA}`;
  const dvW = ctx.measureText(BRAND_DV).width;
  ctx.font = `700 30px ${FONT_DISPLAY}`;
  const enW = ctx.measureText(BRAND_EN).width + 0.12 * 30 * (BRAND_EN.length - 1);
  const textW = Math.max(dvW, enW);
  const total = heartW + gap + textW;
  const startX = (STORY_W - total) / 2;

  if (heart && heart.naturalWidth > 0) {
    ctx.drawImage(heart, startX, y - heartH / 2, heartW, heartH);
  }

  const tx = startX + heartW + gap;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  // Dhivehi (RTL) — align its right edge with the right edge of the text block.
  ctx.direction = "rtl";
  ctx.font = `700 84px ${FONT_THAANA}`;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText(BRAND_DV, tx, y + 18); // textAlign left => x is the left edge even in RTL
  ctx.direction = "ltr";

  // English companion label, left-aligned under the Dhivehi block.
  ctx.font = `700 30px ${FONT_DISPLAY}`;
  ctx.fillStyle = "rgba(255,255,255,0.88)";
  try {
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = "3.6px";
  } catch {
    /* older canvas */
  }
  ctx.fillText(BRAND_EN, tx + Math.max(0, (dvW - enW) / 2), y + 66);
  try {
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = "0px";
  } catch {
    /* older canvas */
  }

  ctx.textAlign = "center";
  ctx.font = `600 26px ${FONT_BODY}`;
  ctx.fillStyle = "rgba(255,255,255,0.62)";
  ctx.fillText(subtitle.toUpperCase(), STORY_W / 2, y + 128);
  ctx.restore();
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  opts: { bg: string; fg: string; font?: string; padX?: number; h?: number; dot?: string },
) {
  ctx.save();
  const font = opts.font || `800 34px ${FONT_DISPLAY}`;
  ctx.font = font;
  const h = opts.h ?? 76;
  const padX = opts.padX ?? 44;
  const dotW = opts.dot ? 34 : 0;
  const w = ctx.measureText(text).width + padX * 2 + dotW;
  roundRect(ctx, cx - w / 2, cy - h / 2, w, h, h / 2);
  ctx.fillStyle = opts.bg;
  ctx.fill();
  ctx.fillStyle = opts.fg;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  let tx = cx - w / 2 + padX;
  if (opts.dot) {
    ctx.beginPath();
    ctx.arc(tx + 9, cy, 9, 0, Math.PI * 2);
    ctx.fillStyle = opts.dot;
    ctx.fill();
    ctx.fillStyle = opts.fg;
    tx += dotW;
  }
  ctx.fillText(text, tx, cy + 2);
  ctx.restore();
  return w;
}

function drawFooterPill(ctx: CanvasRenderingContext2D, lead: string, y: number) {
  ctx.save();
  const h = 104;
  let leadSize = 38;
  let siteSize = 40;
  const maxInner = STORY_W - 120 - 110;
  let leadW = 0;
  let siteW = 0;
  for (let i = 0; i < 8; i++) {
    ctx.font = `600 ${leadSize}px ${FONT_BODY}`;
    leadW = ctx.measureText(lead + "  ·  ").width;
    ctx.font = `800 ${siteSize}px ${FONT_DISPLAY}`;
    siteW = ctx.measureText("leyhadhiya.com").width;
    if (leadW + siteW <= maxInner) break;
    leadSize -= 2;
    siteSize -= 2;
  }
  const w = Math.min(STORY_W - 120, leadW + siteW + 110);
  const x = (STORY_W - w) / 2;
  roundRect(ctx, x, y - h / 2, w, h, h / 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const startX = x + (w - leadW - siteW) / 2;
  ctx.font = `600 ${leadSize}px ${FONT_BODY}`;
  ctx.fillStyle = "#4A3B40";
  ctx.fillText(lead + "  ·  ", startX, y + 2);
  ctx.font = `800 ${siteSize}px ${FONT_DISPLAY}`;
  ctx.fillStyle = CRIMSON;
  ctx.fillText("leyhadhiya.com", startX + leadW, y + 2);
  ctx.restore();
}

function drawCard(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 18;
  roundRect(ctx, x, y, w, h, 56);
  ctx.fillStyle = PAPER;
  ctx.fill();
  ctx.restore();
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG export failed"))), "image/png");
    } catch (e) {
      reject(e);
    }
  });
}

function newCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = STORY_W;
  canvas.height = STORY_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");
  return { canvas, ctx };
}

// ---------------------------------------------------------------- icons
type IconKind = "pin" | "heart" | "phone" | "user" | "shield" | "drop";

function drawIcon(ctx: CanvasRenderingContext2D, kind: IconKind, cx: number, cy: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (kind === "pin") {
    ctx.beginPath();
    ctx.arc(cx, cy - 6, 17, Math.PI * 0.8, Math.PI * 0.2);
    ctx.lineTo(cx, cy + 24);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy - 6, 6, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "heart") {
    ctx.beginPath();
    ctx.moveTo(cx, cy + 20);
    ctx.bezierCurveTo(cx - 30, cy - 2, cx - 18, cy - 26, cx, cy - 10);
    ctx.bezierCurveTo(cx + 18, cy - 26, cx + 30, cy - 2, cx, cy + 20);
    ctx.closePath();
    ctx.fill();
  } else if (kind === "phone") {
    ctx.beginPath();
    roundRect(ctx, cx - 14, cy - 24, 28, 48, 7);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy + 16);
    ctx.lineTo(cx + 5, cy + 16);
    ctx.stroke();
  } else if (kind === "user") {
    ctx.beginPath();
    ctx.arc(cx, cy - 9, 11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy + 26, 20, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  } else if (kind === "shield") {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 24);
    ctx.lineTo(cx + 20, cy - 15);
    ctx.lineTo(cx + 20, cy + 2);
    ctx.quadraticCurveTo(cx + 20, cy + 20, cx, cy + 26);
    ctx.quadraticCurveTo(cx - 20, cy + 20, cx - 20, cy + 2);
    ctx.lineTo(cx - 20, cy - 15);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 9, cy);
    ctx.lineTo(cx - 2, cy + 8);
    ctx.lineTo(cx + 10, cy - 7);
    ctx.stroke();
  } else if (kind === "drop") {
    drawDrop(ctx, cx, cy, 22, color);
  }
  ctx.restore();
}

function drawInfoRow(
  ctx: CanvasRenderingContext2D,
  kind: IconKind,
  label: string,
  value: string,
  x: number,
  y: number,
  maxW: number,
  valueColor = TEXT,
  sub?: string,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + 40, y, 40, 0, Math.PI * 2);
  ctx.fillStyle = "#F6E4E6";
  ctx.fill();
  drawIcon(ctx, kind, x + 40, y, CRIMSON);

  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = MUTED;
  ctx.font = `700 24px ${FONT_BODY}`;
  ctx.fillText(label.toUpperCase(), x + 108, y - 12);
  ctx.fillStyle = valueColor;
  ctx.font = `700 40px ${FONT_DISPLAY}`;
  ctx.fillText(fitText(ctx, value, maxW), x + 108, y + 34);
  if (sub) {
    ctx.fillStyle = CRIMSON;
    ctx.font = `700 32px ${FONT_BODY}`;
    ctx.fillText(fitText(ctx, sub, maxW), x + 108, y + 76);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- request
export interface RequestStoryData {
  id: string;
  patient_name: string;
  blood_group: string;
  units_needed: number;
  hospital_name: string;
  urgency: string;
  status?: string | null;
  needed_before?: string | null;
  contact_name?: string | null;
  contact_phone?: string | null;
}

export async function renderRequestStory(req: RequestStoryData): Promise<Blob> {
  await ensureFonts();
  const heart = await loadBrandHeart();
  const { canvas, ctx } = newCanvas();
  drawBackground(ctx, "ink");
  drawBrand(ctx, 190, "Maldives Blood Donor Network", heart);

  const label = requestStatusLabel(req.status, req.urgency, req.needed_before);
  const isClosed = label === "EXPIRED" || label === "FULFILLED";
  const pillText =
    label === "EMERGENCY" ? "EMERGENCY · BLOOD NEEDED" :
    label === "URGENT" ? "URGENT · BLOOD NEEDED" :
    label === "ACTIVE" ? "ACTIVE · BLOOD NEEDED" :
    label === "FULFILLED" ? "FULFILLED · THANK YOU" : "EXPIRED";
  const pillBg = label === "FULFILLED" ? "#0F7A4A" : isClosed ? "#3A3136" : label === "EMERGENCY" ? CRIMSON : "#E8641B";
  drawPill(ctx, pillText, STORY_W / 2, 372, {
    bg: pillBg === "#E8641B" ? CRIMSON : pillBg,
    fg: "#FFFFFF",
    dot: label === "EMERGENCY" || label === "URGENT" ? "#FFD2D6" : undefined,
  });
  if (label === "URGENT") {
    // keep urgent distinct with an amber dot rather than a heavy orange banner
  }

  const showContact = !isClosed && !!(req.contact_name || req.contact_phone);
  const cardX = 72;
  const cardY = 450;
  const cardW = STORY_W - cardX * 2;
  const cardH = 1230;
  drawCard(ctx, cardX, cardY, cardW, cardH);

  // Blood type hero
  ctx.save();
  ctx.textAlign = "left";
  ctx.fillStyle = MUTED;
  ctx.font = `700 28px ${FONT_BODY}`;
  ctx.fillText("BLOOD TYPE NEEDED", cardX + 72, cardY + 110);
  ctx.fillStyle = CRIMSON;
  ctx.font = `800 250px ${FONT_DISPLAY}`;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(req.blood_group || "?", cardX + 66, cardY + 350);

  // units pill on the right
  const units = formatUnits(req.units_needed);
  ctx.font = `800 44px ${FONT_DISPLAY}`;
  const uw = ctx.measureText(units).width + 72;
  const ux = cardX + cardW - 72 - uw;
  roundRect(ctx, ux, cardY + 190, uw, 92, 46);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(units, ux + uw / 2, cardY + 238);
  ctx.textAlign = "right";
  ctx.fillStyle = MUTED;
  ctx.font = `600 26px ${FONT_BODY}`;
  ctx.fillText("needed", cardX + cardW - 72, cardY + 150);
  ctx.restore();

  // divider
  ctx.strokeStyle = "#EADFDB";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cardX + 72, cardY + 410);
  ctx.lineTo(cardX + cardW - 72, cardY + 410);
  ctx.stroke();

  const rowX = cardX + 72;
  const maxW = cardW - 72 - 108 - 60;
  let ry = cardY + 490;
  drawInfoRow(ctx, "pin", "Hospital", req.hospital_name || "—", rowX, ry, maxW);
  ry += 130;
  drawInfoRow(ctx, "heart", "Patient", `For: ${req.patient_name || "—"}`, rowX, ry, maxW);
  if (showContact) {
    ry += 140;
    drawInfoRow(ctx, "phone", "Contact", req.contact_name || "Contact", rowX, ry, maxW, TEXT, req.contact_phone || undefined);
  }

  // QR block
  const qrSize = 300;
  const qrY = cardY + cardH - qrSize - 70;
  const qrX = cardX + cardW - 72 - qrSize;
  ctx.save();
  roundRect(ctx, qrX - 18, qrY - 18, qrSize + 36, qrSize + 36, 32);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.strokeStyle = "#EADFDB";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
  drawSquareQr(ctx, requestShareUrl(req.id), qrX, qrY, qrSize);

  // left of QR: scan prompt
  ctx.save();
  ctx.textAlign = "left";
  const tx = cardX + 72;
  const textMax = qrX - 40 - tx;
  ctx.fillStyle = TEXT;
  ctx.font = `800 46px ${FONT_DISPLAY}`;
  const lines = wrapText(ctx, isClosed ? "See current blood requests" : "Scan to view & respond", textMax, 3);
  let ly = qrY + 80;
  for (const l of lines) {
    ctx.fillText(l, tx, ly);
    ly += 58;
  }
  ctx.fillStyle = MUTED;
  ctx.font = `600 28px ${FONT_BODY}`;
  ctx.fillText("leyhadhiya.com", tx, ly + 10);
  ctx.restore();

  drawFooterPill(ctx, "Save a life today", 1790);

  return canvasToBlob(canvas);
}

// ---------------------------------------------------------------- badge
export interface BadgeStoryData {
  title: string;
  description?: string | null;
  iconName?: string | null;
  donorName?: string | null;
  bloodGroup?: string | null;
  donations?: number | null;
}

function drawBadgeEmblem(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, iconName?: string | null) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = CRIMSON;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, r - 22, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.strokeStyle = "#FFFFFF";
  ctx.fillStyle = "#FFFFFF";
  ctx.lineWidth = 12;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const k = (iconName || "Award").toLowerCase();
  if (k === "heart") {
    ctx.beginPath();
    ctx.moveTo(cx, cy + 62);
    ctx.bezierCurveTo(cx - 100, cy - 5, cx - 60, cy - 85, cx, cy - 32);
    ctx.bezierCurveTo(cx + 60, cy - 85, cx + 100, cy - 5, cx, cy + 62);
    ctx.closePath();
    ctx.fill();
  } else if (k === "star" || k === "sparkles") {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? 78 : 34;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + Math.cos(a) * rad;
      const py = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else if (k === "flame") {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 82);
    ctx.bezierCurveTo(cx + 70, cy - 20, cx + 62, cy + 70, cx, cy + 78);
    ctx.bezierCurveTo(cx - 62, cy + 70, cx - 70, cy - 10, cx - 20, cy - 40);
    ctx.bezierCurveTo(cx - 10, cy - 5, cx + 10, cy - 10, cx, cy - 82);
    ctx.closePath();
    ctx.fill();
  } else if (k === "trophy") {
    ctx.beginPath();
    ctx.moveTo(cx - 50, cy - 62);
    ctx.lineTo(cx + 50, cy - 62);
    ctx.lineTo(cx + 44, cy - 5);
    ctx.quadraticCurveTo(cx, cy + 40, cx - 44, cy - 5);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx - 62, cy - 36, 22, Math.PI * 0.5, Math.PI * 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 62, cy - 36, 22, Math.PI * 1.5, Math.PI * 0.5);
    ctx.stroke();
    ctx.fillRect(cx - 8, cy + 22, 16, 34);
    roundRect(ctx, cx - 40, cy + 54, 80, 18, 8);
    ctx.fill();
  } else if (k === "crown") {
    ctx.beginPath();
    ctx.moveTo(cx - 70, cy + 45);
    ctx.lineTo(cx - 78, cy - 40);
    ctx.lineTo(cx - 36, cy - 5);
    ctx.lineTo(cx, cy - 62);
    ctx.lineTo(cx + 36, cy - 5);
    ctx.lineTo(cx + 78, cy - 40);
    ctx.lineTo(cx + 70, cy + 45);
    ctx.closePath();
    ctx.fill();
  } else {
    // medal / award
    ctx.beginPath();
    ctx.arc(cx, cy - 14, 56, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 34, cy + 30);
    ctx.lineTo(cx - 50, cy + 86);
    ctx.lineTo(cx - 14, cy + 66);
    ctx.lineTo(cx, cy + 92);
    ctx.lineTo(cx + 14, cy + 66);
    ctx.lineTo(cx + 50, cy + 86);
    ctx.lineTo(cx + 34, cy + 30);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? 28 : 12;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + Math.cos(a) * rad;
      const py = cy - 14 + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export async function renderBadgeStory(b: BadgeStoryData): Promise<Blob> {
  await ensureFonts();
  const heart = await loadBrandHeart();
  const { canvas, ctx } = newCanvas();
  drawBackground(ctx, "crimson");
  drawBrand(ctx, 190, "Maldives Blood Donor Network", heart);

  drawPill(ctx, "ACHIEVEMENT UNLOCKED", STORY_W / 2, 372, {
    bg: "#FFFFFF",
    fg: CRIMSON_DEEP,
    font: `800 32px ${FONT_DISPLAY}`,
  });

  const cardX = 72;
  const cardY = 450;
  const cardW = STORY_W - cardX * 2;
  const cardH = 1230;
  drawCard(ctx, cardX, cardY, cardW, cardH);

  drawBadgeEmblem(ctx, STORY_W / 2, cardY + 210, 140, b.iconName);

  ctx.save();
  ctx.textAlign = "center";
  ctx.fillStyle = TEXT;
  ctx.font = `800 76px ${FONT_DISPLAY}`;
  const titleLines = wrapText(ctx, b.title || "Badge", cardW - 140, 2);
  let ty = cardY + 450;
  for (const l of titleLines) {
    ctx.fillText(l, STORY_W / 2, ty);
    ty += 88;
  }
  if (b.description) {
    ctx.fillStyle = MUTED;
    ctx.font = `500 34px ${FONT_BODY}`;
    const dl = wrapText(ctx, b.description, cardW - 180, 2);
    ty -= 30;
    for (const l of dl) {
      ctx.fillText(l, STORY_W / 2, ty);
      ty += 46;
    }
  }
  ctx.restore();

  // donor strip
  const stripY = cardY + 700;
  ctx.save();
  roundRect(ctx, cardX + 56, stripY, cardW - 112, 176, 36);
  ctx.fillStyle = "#F6ECE9";
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = MUTED;
  ctx.font = `700 24px ${FONT_BODY}`;
  ctx.fillText("EARNED BY", STORY_W / 2, stripY + 46);
  ctx.fillStyle = TEXT;
  ctx.font = `800 46px ${FONT_DISPLAY}`;
  ctx.fillText(fitText(ctx, b.donorName || "LeyHadhiya Donor", cardW - 200), STORY_W / 2, stripY + 102);
  const stats: string[] = [];
  if (b.bloodGroup) stats.push(`Blood group ${b.bloodGroup}`);
  if (typeof b.donations === "number") {
    stats.push(`${b.donations} ${b.donations === 1 ? "donation" : "donations"}`);
    const lives = b.donations * 3;
    stats.push(`${lives} ${lives === 1 ? "life" : "lives"} saved`);
  }
  if (stats.length) {
    ctx.fillStyle = CRIMSON;
    ctx.font = `700 30px ${FONT_DISPLAY}`;
    ctx.fillText(fitText(ctx, stats.join("  ·  "), cardW - 180), STORY_W / 2, stripY + 148);
  }
  ctx.restore();

  // QR
  const qrSize = 250;
  const qrY = cardY + cardH - qrSize - 64;
  const qrX = cardX + cardW - 72 - qrSize;
  ctx.save();
  roundRect(ctx, qrX - 16, qrY - 16, qrSize + 32, qrSize + 32, 28);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.strokeStyle = "#EADFDB";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
  drawSquareQr(ctx, SITE_ORIGIN, qrX, qrY, qrSize);

  ctx.save();
  ctx.textAlign = "left";
  const tx = cardX + 72;
  ctx.fillStyle = TEXT;
  ctx.font = `800 44px ${FONT_DISPLAY}`;
  const lines = wrapText(ctx, "Scan to join & donate", qrX - 40 - tx, 3);
  let ly = qrY + 80;
  for (const l of lines) {
    ctx.fillText(l, tx, ly);
    ly += 56;
  }
  ctx.fillStyle = MUTED;
  ctx.font = `600 28px ${FONT_BODY}`;
  ctx.fillText("leyhadhiya.com", tx, ly + 8);
  ctx.restore();

  drawFooterPill(ctx, "Join the Maldives Blood Donor Network", 1790);
  return canvasToBlob(canvas);
}

// ---------------------------------------------------------------- donor id
export interface DonorStoryData {
  id: string;
  full_name: string;
  blood_group?: string | null;
  avatar_url?: string | null;
  isFounder?: boolean;
  tierName?: string | null;
  donations?: number | null;
  location?: string | null;
}

function initialsOf(name: string) {
  return (name || "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "D";
}

export async function renderDonorIdStory(d: DonorStoryData): Promise<Blob> {
  await ensureFonts();
  const avatar = d.avatar_url ? await loadImage(d.avatar_url) : null;
  const [heart, brandIcon] = await Promise.all([loadBrandHeart(), loadBrandIcon()]);
  const { canvas, ctx } = newCanvas();
  drawBackground(ctx, "ink");
  drawBrand(ctx, 190, "Digital Donor ID", heart);

  drawPill(ctx, "VERIFIED BLOOD DONOR", STORY_W / 2, 372, {
    bg: CRIMSON,
    fg: "#FFFFFF",
    font: `800 32px ${FONT_DISPLAY}`,
  });

  const cardX = 72;
  const cardY = 450;
  const cardW = STORY_W - cardX * 2;
  const cardH = 1230;
  drawCard(ctx, cardX, cardY, cardW, cardH);

  // ID header strip
  ctx.save();
  roundRect(ctx, cardX, cardY, cardW, 150, 56);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.fillRect(cardX, cardY + 80, cardW, 70);
  // Brand lockup: crimson heart icon + ލޭ ހަދިޔާ + LeyHadhiya · Donor ID
  const iconSize = 92;
  const iconX = cardX + 44;
  const iconY = cardY + 75 - iconSize / 2;
  if (brandIcon && brandIcon.naturalWidth > 0) {
    ctx.save();
    roundRect(ctx, iconX, iconY, iconSize, iconSize, 24);
    ctx.clip();
    ctx.drawImage(brandIcon, iconX, iconY, iconSize, iconSize);
    ctx.restore();
  } else if (heart && heart.naturalWidth > 0) {
    const hw = (heart.naturalWidth / heart.naturalHeight) * iconSize;
    ctx.drawImage(heart, iconX + (iconSize - hw) / 2, iconY, hw, iconSize);
  }
  const stx = iconX + iconSize + 24;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.direction = "rtl";
  ctx.font = `700 50px ${FONT_THAANA}`;
  ctx.fillStyle = "#FFFFFF";
  const sdvW = ctx.measureText(BRAND_DV).width;
  ctx.fillText(BRAND_DV, stx, cardY + 70);
  ctx.direction = "ltr";
  ctx.font = `700 24px ${FONT_DISPLAY}`;
  ctx.fillStyle = "rgba(255,255,255,0.78)";
  const sSub = `${BRAND_EN}  ·  Donor ID`;
  const sSubW = ctx.measureText(sSub).width;
  ctx.fillText(sSub, stx + Math.max(0, (sdvW - sSubW) / 2), cardY + 112);
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255,255,255,0.7)";
  ctx.font = `700 30px ${FONT_BODY}`;
  ctx.fillText(`LH-${d.id.slice(0, 8).toUpperCase()}`, cardX + cardW - 64, cardY + 78);
  ctx.restore();

  // avatar
  const acx = cardX + 64 + 120;
  const acy = cardY + 330;
  const ar = 120;
  ctx.save();
  ctx.beginPath();
  ctx.arc(acx, acy, ar + 10, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(acx, acy, ar + 6, 0, Math.PI * 2);
  ctx.strokeStyle = CRIMSON;
  ctx.lineWidth = 8;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(acx, acy, ar, 0, Math.PI * 2);
  ctx.clip();
  let drewAvatar = false;
  if (avatar && avatar.naturalWidth > 0) {
    try {
      const s = Math.min(avatar.naturalWidth, avatar.naturalHeight);
      const sx = (avatar.naturalWidth - s) / 2;
      const sy = (avatar.naturalHeight - s) / 2;
      ctx.drawImage(avatar, sx, sy, s, s, acx - ar, acy - ar, ar * 2, ar * 2);
      drewAvatar = true;
    } catch {
      drewAvatar = false;
    }
  }
  if (!drewAvatar) {
    ctx.fillStyle = CRIMSON;
    ctx.fillRect(acx - ar, acy - ar, ar * 2, ar * 2);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `800 84px ${FONT_DISPLAY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initialsOf(d.full_name), acx, acy + 4);
  }
  ctx.restore();

  // name + meta
  const nx = acx + ar + 56;
  const nMax = cardX + cardW - 64 - nx - 150;
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = TEXT;
  ctx.font = `800 58px ${FONT_DISPLAY}`;
  const nameLines = wrapText(ctx, d.full_name || "Donor", nMax + 120, 2);
  let ny = cardY + 300 - (nameLines.length - 1) * 32;
  for (const l of nameLines) {
    ctx.fillText(l, nx, ny);
    ny += 66;
  }
  const chips: { text: string; bg: string; fg: string }[] = [];
  if (d.isFounder) chips.push({ text: "FOUNDER", bg: "#1B1215", fg: "#F5D27A" });
  if (d.tierName) chips.push({ text: d.tierName.toUpperCase(), bg: "#F6E4E6", fg: CRIMSON_DEEP });
  chips.push({ text: "VERIFIED", bg: "#E3F3EA", fg: "#0F7A4A" });
  let chx = nx;
  const chy = ny + 6;
  for (const c of chips) {
    ctx.font = `800 24px ${FONT_DISPLAY}`;
    const cw = ctx.measureText(c.text).width + 40;
    if (chx + cw > cardX + cardW - 200) break;
    roundRect(ctx, chx, chy - 26, cw, 52, 26);
    ctx.fillStyle = c.bg;
    ctx.fill();
    ctx.fillStyle = c.fg;
    ctx.textBaseline = "middle";
    ctx.fillText(c.text, chx + 20, chy + 1);
    chx += cw + 12;
  }
  if (d.location) {
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = MUTED;
    ctx.font = `600 28px ${FONT_BODY}`;
    ctx.fillText(fitText(ctx, d.location, nMax + 120), nx, chy + 76);
  }
  ctx.restore();

  // blood group badge top-right of identity
  if (d.blood_group) {
    ctx.save();
    const bx = cardX + cardW - 64 - 140;
    const by = cardY + 250;
    roundRect(ctx, bx, by, 140, 140, 36);
    ctx.fillStyle = CRIMSON;
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `800 64px ${FONT_DISPLAY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(d.blood_group, bx + 70, by + 74);
    ctx.restore();
  }

  // stats row
  const statY = cardY + 520;
  ctx.save();
  const cols: { label: string; value: string }[] = [
    { label: "DONOR ID", value: `LH-${d.id.slice(0, 8).toUpperCase()}` },
  ];
  if (typeof d.donations === "number") {
    cols.push({ label: "DONATIONS", value: String(d.donations) });
    cols.push({ label: "LIVES SAVED", value: String(d.donations * 3) });
  } else if (d.blood_group) {
    cols.push({ label: "BLOOD GROUP", value: d.blood_group });
  }
  const innerX = cardX + 56;
  const innerW = cardW - 112;
  roundRect(ctx, innerX, statY, innerW, 160, 36);
  ctx.fillStyle = "#F6ECE9";
  ctx.fill();
  const cw = innerW / cols.length;
  cols.forEach((c, i) => {
    const ccx = innerX + cw * i + cw / 2;
    ctx.textAlign = "center";
    ctx.fillStyle = TEXT;
    ctx.font = `800 46px ${FONT_DISPLAY}`;
    ctx.fillText(c.value, ccx, statY + 78);
    ctx.fillStyle = MUTED;
    ctx.font = `700 22px ${FONT_BODY}`;
    ctx.fillText(c.label, ccx, statY + 122);
    if (i > 0) {
      ctx.strokeStyle = "#E6D5D1";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(innerX + cw * i, statY + 36);
      ctx.lineTo(innerX + cw * i, statY + 124);
      ctx.stroke();
    }
  });
  ctx.restore();

  // QR centered
  const qrSize = 380;
  const qrX = (STORY_W - qrSize) / 2;
  const qrY = statY + 210;
  ctx.save();
  roundRect(ctx, qrX - 22, qrY - 22, qrSize + 44, qrSize + 44, 36);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.strokeStyle = "#EADFDB";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
  drawSquareQr(ctx, donorVerifyUrl(d.id), qrX, qrY, qrSize);

  ctx.save();
  ctx.textAlign = "center";
  ctx.fillStyle = MUTED;
  ctx.font = `600 28px ${FONT_BODY}`;
  ctx.fillText("Scan to verify this donor", STORY_W / 2, qrY + qrSize + 70);
  ctx.restore();

  drawFooterPill(ctx, "Verified Blood Donor", 1790);

  try {
    return await canvasToBlob(canvas);
  } catch {
    // Tainted avatar (CORS) — redraw with initials.
    if (avatar) return renderDonorIdStory({ ...d, avatar_url: null });
    throw new Error("PNG export failed");
  }
}

// ---------------------------------------------------------------- sharing
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export type ShareOutcome = "shared" | "downloaded" | "cancelled";

export async function shareStoryFile(opts: {
  blob: Blob;
  filename: string;
  title: string;
  text: string;
  url: string;
}): Promise<ShareOutcome> {
  const file = new File([opts.blob], opts.filename, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (data?: ShareData) => boolean };
  if (typeof nav.share === "function") {
    let canFiles = true;
    try {
      canFiles = typeof nav.canShare === "function" ? nav.canShare({ files: [file] }) : true;
    } catch {
      canFiles = false;
    }
    if (canFiles) {
      try {
        await nav.share({ files: [file], title: opts.title, text: opts.text });
        return "shared";
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return "cancelled";
      }
    }
    try {
      await nav.share({ title: opts.title, text: opts.text, url: opts.url });
      return "shared";
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return "cancelled";
    }
  }
  downloadBlob(opts.blob, opts.filename);
  return "downloaded";
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
