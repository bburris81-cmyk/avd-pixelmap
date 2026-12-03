/**
 * Client-side canvas renderer for Pixel Map and Test Pattern PNGs.
 * Uses the browser Canvas API — no server required.
 * Font: Verdana Bold (available natively in all browsers).
 */

import type { PixelMapInput } from "../../../shared/schema";

const RED = "#DC1A1A";

// ── helpers ─────────────────────────────────────────────────────────────────

function makeDropShadow(ctx: CanvasRenderingContext2D) {
  ctx.shadowColor = "rgba(0,0,0,0.8)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetX = 4;
  ctx.shadowOffsetY = 4;
}

function clearShadow(ctx: CanvasRenderingContext2D) {
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

export interface TextBounds { x0: number; y0: number; x1: number; y1: number; }

/** Every label drawn on the current pixel map, for the post-render cut-off audit. */
let drawnLabels: { text: string; box: TextBounds }[] = [];

/**
 * Draw text centered on (cx, cy). Optionally rotated -90° for vertical labels.
 *
 * Cut-off guard: before drawing, the text is measured. If it is wider than the
 * allowed region (bounds, or the whole canvas by default) the font shrinks until
 * it fits, then the center is clamped so the full text box stays inside the
 * region. No label can run off the canvas edge.
 */
function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  fontSize: number,
  color: string,
  shadow: boolean,
  vertical = false,
  bounds?: TextBounds
) {
  const cW = ctx.canvas.width;
  const cH = ctx.canvas.height;
  // Region is always intersected with the canvas itself
  const b: TextBounds = {
    x0: Math.max(0, bounds?.x0 ?? 0),
    y0: Math.max(0, bounds?.y0 ?? 0),
    x1: Math.min(cW, bounds?.x1 ?? cW),
    y1: Math.min(cH, bounds?.y1 ?? cH),
  };
  const pad = Math.max(6, Math.round(fontSize * 0.25));
  const along = (vertical ? b.y1 - b.y0 : b.x1 - b.x0) - pad * 2;

  // Shrink font until the text fits along its axis
  let fs = fontSize;
  ctx.font = `bold ${fs}px Verdana`;
  while (fs > 8 && ctx.measureText(text).width > along) {
    fs -= 1;
    ctx.font = `bold ${fs}px Verdana`;
  }
  const textW = ctx.measureText(text).width;
  const textH = fs * 1.2;
  const halfX = (vertical ? textH : textW) / 2 + pad;
  const halfY = (vertical ? textW : textH) / 2 + pad;

  // Clamp center so the whole text box stays inside the region
  const clamp = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  const x = clamp(cx, b.x0 + halfX, b.x1 - halfX);
  const y = clamp(cy, b.y0 + halfY, b.y1 - halfY);
  drawnLabels.push({ text, box: { x0: x - halfX + pad, y0: y - halfY + pad, x1: x + halfX - pad, y1: y + halfY - pad } });

  ctx.save();
  ctx.translate(x, y);
  if (vertical) ctx.rotate(-Math.PI / 2);

  ctx.font = `bold ${fs}px Verdana`;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (shadow) makeDropShadow(ctx);
  else clearShadow(ctx);

  ctx.fillText(text, 0, 0);
  clearShadow(ctx);
  ctx.restore();
}

/** Post-render check: returns any label whose box extends past the canvas edge. */
export function auditTextBounds(cW: number, cH: number): string[] {
  return drawnLabels
    .filter(({ box }) => box.x0 < 0 || box.y0 < 0 || box.x1 > cW || box.y1 > cH)
    .map(({ text }) => text);
}

// ── Pixel Map ────────────────────────────────────────────────────────────────

export function renderPixelMap(input: PixelMapInput): HTMLCanvasElement {
  const { mediaWidth: mW, mediaHeight: mH, canvasWidth: cW, canvasHeight: cH } = input;

  const canvas = document.createElement("canvas");
  canvas.width = cW;
  canvas.height = cH;
  const ctx = canvas.getContext("2d")!;
  drawnLabels = [];

  // ── Black canvas background
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, cW, cH);

  // ── Gray viewable media area (solid, clean)
  ctx.fillStyle = "#464646";
  ctx.fillRect(0, 0, Math.min(mW, cW), Math.min(mH, cH));

  // ── Adaptive font sizes
  const dimFont   = Math.max(20, Math.min(72, Math.round(Math.min(cW, cH) * 0.02)));
  const labelFont = Math.max(24, Math.min(72, Math.round(Math.min(mW, mH) * 0.055)));
  const instrFont = Math.max(24, Math.min(72, Math.round(Math.min(cW, cH) * 0.023)));

  // ── "Viewable Media" center label — clamp to visible canvas area
  const vmCx = Math.min(mW, cW) / 2;
  const vmCy = Math.min(mH, cH) / 2;
  drawText(ctx, "Viewable Media", vmCx, vmCy, labelFont, RED, true, false,
    { x0: dimFont * 2.5, y0: 0, x1: Math.min(mW, cW), y1: Math.min(mH, cH) });

  // ── Dynamic placement: instructions in larger black region, No Media in smaller
  const rightW  = Math.max(0, cW - mW);
  const bottomH = Math.max(0, cH - mH);
  const rightArea  = rightW * cH;
  const bottomArea = cW * bottomH;

  // ── Fit-to-width helper: shrink font until text fits within maxWidth
  function fitFont(text: string, startSize: number, maxWidth: number): number {
    let fs = startSize;
    ctx.font = `bold ${fs}px Verdana`;
    while (fs > 12 && ctx.measureText(text).width > maxWidth * 0.9) {
      fs -= 2;
      ctx.font = `bold ${fs}px Verdana`;
    }
    return fs;
  }

  // "No Media / Leave Black"
  if (rightW > 0 && bottomH > 0) {
    if (bottomArea >= rightArea && rightW > 80) {
      // Right strip: fit text to available width, center within media height to avoid canvas-height label
      const nmFont = fitFont("Leave Black", instrFont, rightW - 20);
      const nmCy = Math.min(mH, cH) / 2;
      const rightBox = { x0: mW, y0: 0, x1: cW - dimFont * 2.5, y1: cH };
      drawText(ctx, "No Media",    mW + rightW / 2, nmCy - nmFont * 0.6, nmFont, RED, false, false, rightBox);
      drawText(ctx, "Leave Black", mW + rightW / 2, nmCy + nmFont * 0.6, nmFont, RED, false, false, rightBox);
    } else if (rightArea > bottomArea && bottomH > 80) {
      // Bottom strip: fit text to available width
      const nmFont = fitFont("No Media — Leave Black", instrFont, cW * 0.9);
      // Centered under the media area, but clamped so it never runs off the left/right edge
      drawText(ctx, "No Media — Leave Black", mW / 2, mH + bottomH / 2, nmFont, RED, false, false,
        { x0: 0, y0: mH, x1: cW, y1: cH - (dimFont * 1.5 + 8) });
    }
  }

  // Instructions — in the larger black region when the block fits there at a
  // legible size. When the black strip is too short (or too narrow), the block
  // moves up into the bottom-center of the viewable media area instead, with a
  // drop shadow so it reads against the gray. It is never shrunk to squeeze in.
  // Reserve space for the dimension label at the very bottom/right edge
  const dimReserve = dimFont * 2 + 20;
  const minInstrFont = Math.max(24, Math.round(instrFont * 0.75));
  const line1 = `Create Viewable Media at ${mW} x ${mH}`;
  const line2 = `Place within ${cW} x ${cH} project`;
  const line3 = "Render as MP4 @20-25mbps";
  // 3-line block spans iY - 2.1f .. iY + 2.1f (lines at -1.5f, -0.1f, +1.5f)
  const blockHalf = (f: number) => f * 2.1;
  const blockPad = (f: number) => Math.max(10, Math.round(f * 0.4));

  let instrPlaced = false;

  if (bottomArea >= rightArea && bottomH > 0) {
    const usableTop = mH;
    const usableBot = cH - dimReserve;
    const iFont = fitFont(line1, instrFont, cW * 0.95);
    const need = blockHalf(iFont) * 2 + blockPad(iFont) * 2;
    if (iFont >= minInstrFont && usableBot - usableTop >= need) {
      const iY = usableTop + (usableBot - usableTop) / 2;
      drawText(ctx, line1, cW / 2, iY - iFont * 1.5, iFont, RED, false);
      drawText(ctx, line2, cW / 2, iY - iFont * 0.1, iFont, RED, false);
      drawText(ctx, line3, cW / 2, iY + iFont * 1.5, iFont, RED, false);
      instrPlaced = true;
    }
  } else if (rightArea > bottomArea && rightW > 0) {
    const iX = mW + rightW / 2;
    const iY = cH / 2;
    const iFont = fitFont(line3, instrFont, rightW);
    const lh = iFont * 1.4;
    // Must also fit width-wise for the widest wrapped line
    ctx.font = `bold ${iFont}px Verdana`;
    const widest = Math.max(...["Create Viewable Media", `at ${mW} x ${mH}`, "Place within", `${cW} x ${cH} project`, line3]
      .map(t => ctx.measureText(t).width));
    if (iFont >= minInstrFont && widest <= rightW - 2 * blockPad(iFont) - dimFont * 2.5) {
      drawText(ctx, "Create Viewable Media",  iX, iY - lh * 2.5, iFont, RED, false);
      drawText(ctx, `at ${mW} x ${mH}`,       iX, iY - lh * 1.5, iFont, RED, false);
      drawText(ctx, "Place within",           iX, iY - lh * 0.3, iFont, RED, false);
      drawText(ctx, `${cW} x ${cH} project`,  iX, iY + lh * 0.7, iFont, RED, false);
      drawText(ctx, line3,                    iX, iY + lh * 2,   iFont, RED, false);
      instrPlaced = true;
    }
  }

  if (!instrPlaced) {
    // Fallback: bottom-center of the viewable media, just above its bottom edge.
    const visW = Math.min(mW, cW);
    const visH = Math.min(mH, cH);
    const iFont = Math.max(minInstrFont, fitFont(line1, instrFont, visW - dimFont * 5));
    const pad = blockPad(iFont);
    // If the canvas-width label sits inside the media (no black strip below), stay above it
    const bottomLimit = bottomH >= dimReserve ? visH : Math.min(visH, cH - dimReserve);
    const iY = bottomLimit - pad - blockHalf(iFont);
    const mediaBox = { x0: dimFont * 2.5, y0: 0, x1: visW, y1: bottomLimit };
    drawText(ctx, line1, visW / 2, iY - iFont * 1.5, iFont, RED, true, false, mediaBox);
    drawText(ctx, line2, visW / 2, iY - iFont * 0.1, iFont, RED, true, false, mediaBox);
    drawText(ctx, line3, visW / 2, iY + iFont * 1.5, iFont, RED, true, false, mediaBox);
  }

  // ── Dimension callouts — clamped to visible canvas bounds
  const dimM = dimFont + 10;

  // Media width — top center (clamped within canvas)
  const mwLabelX = Math.min(mW / 2, cW - dimFont * 2);
  drawText(ctx, String(mW), mwLabelX, dimM, dimFont, RED, true);

  // Media height — left edge, vertical (clamped within canvas)
  const mhLabelY = Math.min(mH / 2, cH - dimFont * 2);
  drawText(ctx, String(mH), dimM, mhLabelY, dimFont, RED, true, true);

  // Canvas width — bottom center, but avoid overlapping instruction text
  // Place it at the very bottom edge
  drawText(ctx, String(cW), cW / 2, cH - dimFont / 2 - 4, dimFont, RED, bottomH < dimFont * 1.5);

  // Canvas height — right edge, vertical
  // If right strip is narrow and has "No Media" text, push below media boundary
  const chLabelY = (rightW > 0 && rightW < 400)
    ? Math.min(mH, cH) / 2 + instrFont * 2.5
    : cH / 2;
  drawText(ctx, String(cH), cW - dimM, chLabelY, dimFont, RED, false, true);

  // ── Thin red divider lines
  ctx.strokeStyle = "rgba(220,26,26,0.5)";
  ctx.lineWidth = 3;
  if (rightW > 0) {
    ctx.beginPath(); ctx.moveTo(mW, 0); ctx.lineTo(mW, Math.min(mH, cH)); ctx.stroke();
  }
  if (bottomH > 0) {
    ctx.beginPath(); ctx.moveTo(0, mH); ctx.lineTo(Math.min(mW, cW), mH); ctx.stroke();
  }

  // ── Final cut-off check: every label must sit fully inside the canvas
  const clipped = auditTextBounds(cW, cH);
  if (clipped.length) console.warn("Pixel map text outside canvas:", clipped);

  return canvas;
}

// ── Test Pattern (Pixl Grid–inspired) ────────────────────────────────────────

const TILE_PALETTE = [
  "#1a3a6e", "#2d6e2d", "#6e1a6e", "#1a6e6e", "#6e4e1a", "#6e1a3a",
  "#2d4e6e", "#4e6e1a", "#3a1a6e", "#6e2d1a", "#1a6e3a", "#6e1a4e",
];

export function renderTestPattern(input: PixelMapInput): HTMLCanvasElement {
  const { mediaWidth: mW, mediaHeight: mH, canvasWidth: cW, canvasHeight: cH,
          tileWidth: tW, tileHeight: tH, tilesWide, tilesTall } = input;

  const canvas = document.createElement("canvas");
  canvas.width = cW;
  canvas.height = cH;
  const ctx = canvas.getContext("2d")!;

  // Black background
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, cW, cH);

  // ── Reserve zones for grayscale ramp (top) and SMPTE bars (bottom)
  const rampH = Math.max(20, Math.round(mH * 0.05));
  const barH  = Math.max(24, Math.round(mH * 0.08));

  // ── Tile grid
  const tileFontSize = Math.max(8, Math.min(28, Math.round(Math.min(tW, tH) * 0.12)));

  for (let row = 0; row < tilesTall; row++) {
    for (let col = 0; col < tilesWide; col++) {
      const x = col * tW;
      const y = row * tH;
      const colorIdx = (row * tilesWide + col) % TILE_PALETTE.length;

      ctx.fillStyle = TILE_PALETTE[colorIdx];
      ctx.fillRect(x, y, tW, tH);

      // Place tile ID in the safe zone
      const tileCy = y + tH / 2;
      const safeTop = rampH + tileFontSize * 0.6;
      const safeBot = (mH - barH) - tileFontSize * 0.6;
      const labelY = Math.max(safeTop, Math.min(safeBot, tileCy));

      const label = `${row + 1},${col + 1}`;
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.font = `bold ${tileFontSize}px Verdana`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      makeDropShadow(ctx);
      ctx.fillText(label, x + tW / 2, labelY);
      clearShadow(ctx);
    }
  }

  // ── White grid lines (1px between tiles)
  ctx.strokeStyle = "rgba(255,255,255,0.5)";
  ctx.lineWidth = 1;
  for (let col = 0; col <= tilesWide; col++) {
    const x = col * tW;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, mH); ctx.stroke();
  }
  for (let row = 0; row <= tilesTall; row++) {
    const y = row * tH;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(mW, y); ctx.stroke();
  }

  // ── Grayscale ramp (top strip)
  const rampSteps = 16;
  const rampStepW = mW / rampSteps;
  for (let i = 0; i < rampSteps; i++) {
    const v = Math.round((i / (rampSteps - 1)) * 255);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.round(i * rampStepW), 0, Math.ceil(rampStepW), rampH);
  }
  // Label
  const rampLabelFs = Math.max(8, Math.min(14, Math.round(rampH * 0.5)));
  ctx.save();
  ctx.font = `bold ${rampLabelFs}px Verdana`;
  ctx.fillStyle = "rgba(128,128,128,0.8)";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText("0–255", mW - 6, rampH / 2);
  ctx.restore();

  // ── SMPTE color bars (bottom strip)
  const barY = mH - barH;
  const barColors = ["#ffffff", "#ffff00", "#00ffff", "#00ff00", "#ff00ff", "#ff0000", "#0000ff", "#000000"];
  const barW = mW / barColors.length;
  barColors.forEach((color, i) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(i * barW), barY, Math.ceil(barW), barH);
  });

  // ── Center crosshairs
  const cx = mW / 2;
  const cy = mH / 2;

  ctx.strokeStyle = "rgba(255,255,255,0.6)";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(mW, cy); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, mH); ctx.stroke();

  // ── Center alignment circles
  const radius = Math.round(Math.min(mW, mH) * 0.25);
  ctx.strokeStyle = "rgba(255,255,255,0.45)";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.stroke();

  ctx.strokeStyle = "rgba(255,255,255,0.3)";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, Math.round(radius * 0.5), 0, Math.PI * 2); ctx.stroke();

  // ── Corner quarter-circles
  const cornerR = Math.round(Math.min(mW, mH) * 0.12);
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0,  0,  cornerR, 0,            Math.PI / 2);   ctx.stroke();
  ctx.beginPath(); ctx.arc(mW, 0,  cornerR, Math.PI / 2,  Math.PI);       ctx.stroke();
  ctx.beginPath(); ctx.arc(mW, mH, cornerR, Math.PI,      Math.PI * 1.5); ctx.stroke();
  ctx.beginPath(); ctx.arc(0,  mH, cornerR, Math.PI * 1.5, Math.PI * 2);  ctx.stroke();

  // ── Center info box
  const boxW = Math.min(mW * 0.45, 600);
  const boxH = Math.min(mH * 0.22, 180);
  ctx.fillStyle = "rgba(0,0,0,0.75)";
  ctx.fillRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH);

  ctx.strokeStyle = "rgba(255,255,255,0.3)";
  ctx.lineWidth = 2;
  ctx.strokeRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH);

  // "AV Dimensions" brand text
  const logoFont = Math.max(16, Math.min(44, Math.round(boxH * 0.22)));
  drawText(ctx, "AV Dimensions", cx, cy - boxH * 0.22, logoFont, "#ffffff", true);

  // Resolution label
  const resFont = Math.max(13, Math.min(36, Math.round(boxH * 0.18)));
  drawText(ctx, `${mW} x ${mH}`, cx, cy + boxH * 0.06, resFont, "#ffffff", false);

  // Canvas label
  const canvasFont = Math.max(10, Math.min(26, Math.round(boxH * 0.13)));
  drawText(ctx, `Canvas: ${cW} x ${cH}`, cx, cy + boxH * 0.3, canvasFont, "rgba(255,255,255,0.6)", false);

  // ── Raster box — thin white border around full media area
  ctx.strokeStyle = "rgba(255,255,255,0.7)";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, mW - 2, mH - 2);

  return canvas;
}

// ── Download helper ──────────────────────────────────────────────────────────

/**
 * Render to canvas and trigger a PNG download in the browser.
 */
export function downloadRenderedPng(
  mode: "map" | "test",
  input: PixelMapInput,
  projectName?: string
) {
  const canvas = mode === "test"
    ? renderTestPattern(input)
    : renderPixelMap(input);

  const name = projectName
    ? projectName.replace(/[^a-zA-Z0-9 _-]/g, "")
    : mode === "test"
      ? `AVD_TestPattern_${input.mediaWidth}x${input.mediaHeight}`
      : `AVD_PixelMap_${input.mediaWidth}x${input.mediaHeight}`;

  // Convert canvas to blob and download
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, "image/png");
}
