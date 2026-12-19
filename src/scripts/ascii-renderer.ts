/**
 * Rec. 709 luma coefficients: how much each colour channel contributes to
 * perceived brightness. The eye is far more sensitive to green than to red,
 * and least sensitive to blue. They add up to 1.
 */
const LUMA_WEIGHTS = {
  red: 0.2126,
  green: 0.7152,
  blue: 0.0722,
} as const;

/**
 * 4×4 Bayer matrix for ordered dithering. Each cell gets a fixed threshold
 * offset from this repeating pattern, so smooth gradients and small changes
 * turn into evenly spread character flips instead of hard bands.
 */
const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
] as const;

/**
 * Black and white points applied to the sampled brightness: values at or below
 * `black` become 0, values at or above `white` become 1, and the range in
 * between is stretched to fill 0–1. This keeps near-black and near-white areas
 * perfectly empty or solid, and adds contrast to the mid-tones.
 * `white` must be greater than `black`.
 */
const LEVELS = { black: 0.05, white: 0.85 } as const;

/** Settings for the idle animation: a slow shimmer plus a CRT-style scanline */
const WAVE_DATA = {
  shimmer: {
    /** Strength of the shimmer, before the mid-tone weighting */
    amplitude: 0.12,
    /**
     * The waves summed into the shimmer. `x` and `y` set how quickly each wave
     * changes across columns and rows (its size and direction), `speed` is in
     * radians per second. Speeds that aren't multiples of each other keep the
     * combined pattern from visibly repeating.
     */
    waves: [
      { x: 0.09, y: 0.04, speed: 0.8 },
      { x: -0.05, y: 0.11, speed: 0.55 },
      { x: 0.03, y: -0.07, speed: 1.1 },
    ],
  },
  scanline: {
    /** Brightness added at the centre of the scanline, before the mid-tone weighting */
    strength: 0.15,
    /** Half-height of the scanline, in rows */
    height: 6,
    /** Seconds for the scanline to sweep from top to bottom */
    period: 7,
  },
} as const;

// Possible ramps, from empty to full:
// " ░▒▓█"
// " .',:;^Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$"
// " .:-=+*#%@"
/** Characters used to draw the image, ordered from empty to full */
const RAMP_STRING = " ░▒▓█";

/** Number of steps between the first and last ramp character */
const RAMP_STEPS = RAMP_STRING.length - 1;
if (RAMP_STEPS < 1)
  throw new Error("AsciiRenderer: RAMP_STRING needs at least 2 characters");
if (RAMP_STEPS >= 255)
  throw new Error(
    "AsciiRenderer: RAMP_STRING must have fewer than 256 characters",
  );

/**
 * The ramp character drawn as a solid, pixel-snapped rectangle instead of
 * text, so solid areas have no seams. If the ramp doesn't contain it,
 * everything is drawn as text.
 */
const SOLID_CHAR = "█";

/** Max number of columns, to limit the work per frame */
const MAX_COLUMNS = 480;

/** Max total cells (columns × rows), to limit the work per frame */
const MAX_CELLS = 60000;

/** Frames per second for the idle animation; it's slow, so 30 looks smooth */
const TARGET_FPS = 30;

/**
 * Pixels with alpha at or below this value (0–255) become empty cells, which
 * keeps the semi-transparent edges of cut-out images from forming a halo
 */
const ALPHA_THRESHOLD = 128;

/** Caps canvas resolution on very dense screens, to limit the work per frame */
const MAX_PIXEL_RATIO = 2;

/**
 * Size of one character cell, in CSS pixels
 */
type Cell = {
  width: number;
  height: number;
};

/** Everything needed to animate and draw a frame, rebuilt by layout() */
type RenderState = {
  grid: GridSize;
  cell: Cell;
  /** Brightness straight from the image (after levels), never modified */
  original: Float32Array;
  /** `original` plus effects, overwritten every frame */
  animated: Float32Array;
  /** Each cell's dither offset, already scaled to one ramp step */
  offsets: Float32Array;
  /** 1 if the cell shows the empty or full character at rest: never animated */
  frozen: Uint8Array;
  /** CSS-to-device-pixel scale of the canvas transform */
  pixelScale: number;
  /** Per wave: sin of each cell's position term (x * w.x + y * w.y) */
  waveSin: Float32Array[];
  /** Per wave: cos of each cell's position term */
  waveCos: Float32Array[];
  /** False if every cell is frozen: the animation would change nothing */
  canMove: boolean;
  /** Ramp index drawn in each cell in the last frame (255 = not drawn yet) */
  indices: Uint8Array;
};

/**
 * Number of character columns and rows
 */
type GridSize = {
  columns: number;
  rows: number;
};

/**
 * How the grid is drawn:
 * - "text": ramp characters (SOLID_CHAR as rectangles); only rows whose
 *   characters changed since the last frame are redrawn
 * - "shades": every level is a pixel-snapped rectangle with opacity
 *   level / RAMP_STEPS. No text at all: much faster, with a flat look
 */
type RenderMode = "text" | "shades";
const RENDER_MODE = "shades" as RenderMode;

/**
 * Starts an ASCII renderer on `element`, which must contain a `<canvas>` and
 * have a `data-src` attribute with a same-origin image URL. The renderer fills
 * the element's width, follows its CSS font and color, and redraws on resize,
 * zoom and pixel-ratio changes.
 *
 * @returns A cleanup function that stops the renderer, or null if it couldn't start
 */
export default async function initAsciiRenderer(
  element: HTMLElement,
): Promise<(() => void) | null> {
  const src = element.dataset.src;
  if (!src) {
    console.error("AsciiRenderer: missing data-src attribute", element);
    return null;
  }

  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = src;
  try {
    await img.decode();
  } catch (error) {
    console.error("AsciiRenderer: image failed to load", error, element);
    return null;
  }

  await document.fonts.ready;

  const canvas = element.querySelector("canvas");
  if (!canvas) {
    console.error("AsciiRenderer: no <canvas> inside element", element);
    return null;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    console.error("AsciiRenderer: could not get the canvas 2D context", canvas);
    return null;
  }

  const sampler = new OffscreenCanvas(1, 1);
  const samplerCtx = sampler.getContext("2d", { willReadFrequently: true });
  if (!samplerCtx) {
    console.error(
      "AsciiRenderer: could not get the sampler 2D context",
      sampler,
    );
    return null;
  }

  let lastWidth = 0;
  let lastRatio = 0;
  let lastFont = "";
  let state: RenderState | null = null;

  const layout = (width: number): void => {
    // A ratio below 1 would make the canvas lower-resolution than its display size
    const ratio = clamp(window.devicePixelRatio, 1, MAX_PIXEL_RATIO);
    const style = getComputedStyle(element);
    const font = getFont(style);

    if (width === lastWidth && ratio === lastRatio && font === lastFont) return;
    lastWidth = width;
    lastRatio = ratio;
    lastFont = font;

    const color = style.color;

    const cellSize = measureCell(style, ctx, font);
    const grid = measureGrid(
      width,
      cellSize,
      img.naturalWidth,
      img.naturalHeight,
    );
    if (!grid) {
      state = null;
      return;
    }

    const original = sampleImage(samplerCtx, img, grid);
    const pixelScale = resizeCanvas(
      canvas,
      ctx,
      grid,
      cellSize,
      font,
      color,
      ratio,
      width,
    );

    const cellCount = grid.columns * grid.rows;
    const offsets = new Float32Array(cellCount);
    const frozen = new Uint8Array(cellCount);
    let movingCells = 0;

    const { waves } = WAVE_DATA.shimmer;
    const waveSin = waves.map(() => new Float32Array(cellCount));
    const waveCos = waves.map(() => new Float32Array(cellCount));

    for (let y = 0; y < grid.rows; y++) {
      for (let x = 0; x < grid.columns; x++) {
        const i = y * grid.columns + x;
        for (let k = 0; k < waves.length; k++) {
          const position = x * waves[k].x + y * waves[k].y;
          waveSin[k][i] = Math.sin(position);
          waveCos[k][i] = Math.cos(position);
        }
        offsets[i] = ditherOffset(x, y) / RAMP_STEPS;
        const resting = rampIndex(original[i], offsets[i]);
        frozen[i] = resting === 0 || resting === RAMP_STEPS ? 1 : 0;
        if (!frozen[i]) movingCells++;
      }
    }

    state = {
      grid,
      cell: cellSize,
      original,
      animated: new Float32Array(cellCount),
      offsets,
      frozen,
      pixelScale,
      waveSin,
      waveCos,
      canMove: movingCells > 0,
      indices: new Uint8Array(cellCount).fill(255),
    };

    draw(ctx, state.original, state);
  };

  let frameId = 0;
  const frameInterval = 1000 / TARGET_FPS;
  let lastFrameTime = 0;

  const tick = (time: number): void => {
    frameId = requestAnimationFrame(tick);

    const elapsed = time - lastFrameTime;
    if (elapsed < frameInterval - 1) return;
    lastFrameTime = time;

    if (state) {
      state.animated.set(state.original);
      applyIdleEffect(state.animated, state, time);
      draw(ctx, state.animated, state);
    }
  };

  let visible = false;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const startLoop = (): void => {
    if (frameId) return; // already running
    frameId = requestAnimationFrame(tick);
  };

  const stopLoop = (): void => {
    if (!frameId) return; // already stopped
    cancelAnimationFrame(frameId);
    frameId = 0;
    if (state) draw(ctx, state.original, state); // leave a clean static frame
  };

  const updateLoop = (): void => {
    if (visible && !reducedMotion.matches && state?.canMove) startLoop();
    else stopLoop();
  };

  const observer = new ResizeObserver((entries) => {
    layout(entries[0].contentRect.width); // We're observing only one element here
  });
  observer.observe(element);

  const controller = new AbortController();
  watchPixelRatio(() => layout(lastWidth), controller.signal);
  window.addEventListener("resize", () => layout(lastWidth), {
    signal: controller.signal,
  });

  const visibility = new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    updateLoop();
  });
  visibility.observe(element);

  reducedMotion.addEventListener("change", updateLoop, {
    signal: controller.signal,
  });

  return () => {
    cancelAnimationFrame(frameId);
    observer.disconnect();
    visibility.disconnect();
    controller.abort();
  };
}

/**
 * Measures the size of one character cell in the given font: the width of the
 * widest ramp character, and a height equal to the font size.
 * Also sets `ctx.font`. Assumes fonts have finished loading.
 */
function measureCell(
  style: CSSStyleDeclaration,
  ctx: CanvasRenderingContext2D,
  font: string,
): Cell {
  ctx.font = font;

  const widths = [...RAMP_STRING].map((ch) => ctx.measureText(ch).width);
  const width = Math.max(...widths);
  return { width, height: parseFloat(style.fontSize) };
}

/**
 * Calculates how many columns and rows fit the container while keeping the
 * image's proportions. Columns: as many cells as fit the width, capped at
 * MAX_COLUMNS. Rows: chosen so the grid has the image's aspect ratio. If the
 * total exceeds MAX_CELLS, the columns are reduced to fit.
 *
 * @returns The grid size, or null if any input is not greater than 0
 */
function measureGrid(
  containerWidth: number,
  cellSize: Cell,
  imgWidth: number,
  imgHeight: number,
): GridSize | null {
  const valid = [
    containerWidth,
    cellSize.width,
    cellSize.height,
    imgWidth,
    imgHeight,
  ].every((value) => value > 0);
  if (!valid) return null;

  const rowsFor = (columns: number): number => {
    const gridWidth = columns * cellSize.width;
    const gridHeight = (gridWidth * imgHeight) / imgWidth;
    const exactRows = gridHeight / cellSize.height;

    return Math.max(Math.round(exactRows), 1); // actual rows
  };

  let columns = clamp(
    Math.floor(containerWidth / cellSize.width),
    1,
    MAX_COLUMNS,
  );
  let rows = rowsFor(columns);

  if (columns * rows > MAX_CELLS) {
    const factor = MAX_CELLS / (columns * rows);
    columns = Math.max(Math.floor(columns * Math.sqrt(factor)), 1);
    rows = rowsFor(columns);
  }

  return { columns, rows };
}

/**
 * Samples the image at one pixel per grid cell and returns each cell's
 * brightness, from 0 (dark) to 1 (bright), row by row from the top left.
 * Cells with alpha at or below ALPHA_THRESHOLD are 0; LEVELS is applied to
 * the rest. Also resizes (and so clears) the sampler canvas to the grid size.
 */
function sampleImage(
  samplerCtx: OffscreenCanvasRenderingContext2D,
  img: HTMLImageElement,
  grid: GridSize,
): Float32Array {
  samplerCtx.canvas.width = grid.columns;
  samplerCtx.canvas.height = grid.rows;
  samplerCtx.drawImage(img, 0, 0, grid.columns, grid.rows);
  const pixels = samplerCtx.getImageData(0, 0, grid.columns, grid.rows).data;

  const cellCount = grid.rows * grid.columns;
  const brightnessValues = new Float32Array(cellCount);

  for (let i = 0; i < cellCount; i++) {
    const offset = i * 4;
    const red = pixels[offset];
    const green = pixels[offset + 1];
    const blue = pixels[offset + 2];
    const alpha = pixels[offset + 3];

    if (alpha <= ALPHA_THRESHOLD) continue;
    const value = luma(red, green, blue);
    brightnessValues[i] = clamp(
      (value - LEVELS.black) / (LEVELS.white - LEVELS.black),
      0,
      1,
    );
  }

  return brightnessValues;
}

/**
 * Sizes the canvas to fill the container width, keeping the grid's
 * proportions, and prepares the context for drawing in grid units: the grid
 * is scaled to fit the container, and the pixel ratio is applied for sharp
 * rendering on dense screens.
 *
 * Side effects: resizing clears the canvas and resets the context; the
 * transform, font, colour and text baseline are then set again.
 *
 * @returns The CSS-to-device-pixel scale it applied
 */
function resizeCanvas(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  grid: GridSize,
  cell: Cell,
  font: string,
  color: string,
  ratio: number,
  containerWidth: number,
): number {
  const gridWidth = grid.columns * cell.width;
  const scale = containerWidth / gridWidth;
  const displayHeight = grid.rows * cell.height * scale;

  canvas.style.width = `${containerWidth}px`;
  canvas.style.height = `${displayHeight}px`;
  canvas.width = Math.round(containerWidth * ratio);
  canvas.height = Math.round(displayHeight * ratio);

  ctx.setTransform(ratio * scale, 0, 0, ratio * scale, 0, 0);
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = "top";

  return ratio * scale;
}

/**
 * Idle animation: a slow shimmer made of several overlapping waves, plus a
 * soft scanline sweeping down like an old CRT refresh (see WAVE_DATA).
 *
 * Modifies `brightness` in place. Frozen cells (those showing the empty or
 * full character at rest) are left unchanged. The others are shifted most in
 * the mid-tones and least near black and white. All movement is slow, never
 * flashing.
 */
function applyIdleEffect(
  brightness: Float32Array,
  state: RenderState,
  time: number,
): void {
  const { grid, frozen, waveSin, waveCos } = state;
  const { shimmer, scanline } = WAVE_DATA;
  const seconds = time / 1000;

  const sinTime = shimmer.waves.map((w) => Math.sin(seconds * w.speed));
  const cosTime = shimmer.waves.map((w) => Math.cos(seconds * w.speed));
  const waveCount = shimmer.waves.length;

  const sweepRows = grid.rows + scanline.height * 2;
  const progress = (seconds / scanline.period) % 1;
  const scanlineRow = progress * sweepRows - scanline.height;

  for (let y = 0; y < grid.rows; y++) {
    const distance = (y - scanlineRow) / scanline.height;
    const glow = scanline.strength * Math.exp(-distance * distance);

    for (let x = 0; x < grid.columns; x++) {
      const i = y * grid.columns + x;
      if (frozen[i]) continue;

      const current = brightness[i];
      let wave = 0;
      for (let k = 0; k < waveCount; k++) {
        wave += waveSin[k][i] * cosTime[k] + waveCos[k][i] * sinTime[k];
      }
      wave /= waveCount;

      const weight = 4 * current * (1 - current);
      brightness[i] = current + (shimmer.amplitude * wave + glow) * weight ** 2;
    }
  }
}

/**
 * Draws the grid in the current RENDER_MODE. Expects the context set up by
 * resizeCanvas.
 */
function draw(
  ctx: CanvasRenderingContext2D,
  values: Float32Array,
  state: RenderState,
): void {
  if (RENDER_MODE == "shades") drawShades(ctx, values, state);
  else drawText(ctx, values, state);
}

function drawShades(
  ctx: CanvasRenderingContext2D,
  values: Float32Array,
  state: RenderState,
): void {
  const { grid, cell, offsets, pixelScale } = state;
  // paths[k] collects the rectangles for level k + 1 (level 0 is empty)
  const paths = Array.from({ length: RAMP_STEPS }, () => new Path2D());

  for (let y = 0; y < grid.rows; y++) {
    let runLevel = 0;
    let runStart = 0;

    // One step past the last column, with level 0, closes the last run
    for (let x = 0; x <= grid.columns; x++) {
      const i = y * grid.columns + x;
      const level = x < grid.columns ? rampIndex(values[i], offsets[i]) : 0;
      if (level === runLevel) continue;
      if (runLevel > 0) {
        addSolidRect(paths[runLevel - 1], runStart, x, y, cell, pixelScale);
      }
      runLevel = level;
      runStart = x;
    }
  }

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (let k = 0; k < RAMP_STEPS; k++) {
    ctx.globalAlpha = (k + 1) / RAMP_STEPS;
    ctx.fill(paths[k]);
  }
  ctx.restore();
}

function drawText(
  ctx: CanvasRenderingContext2D,
  values: Float32Array,
  state: RenderState,
): void {
  const { grid, offsets, indices } = state;

  for (let y = 0; y < grid.rows; y++) {
    let changed = false;
    for (let x = 0; x < grid.columns; x++) {
      const i = y * grid.columns + x;
      const index = rampIndex(values[i], offsets[i]);
      if (index !== indices[i]) {
        indices[i] = index;
        changed = true;
      }
    }
    if (changed) drawTextRow(ctx, state, y);
  }
}

function drawTextRow(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  y: number,
): void {
  const { grid, cell, pixelScale, indices } = state;
  const top = Math.round(y * cell.height * pixelScale);
  const bottom = Math.round((y + 1) * cell.width * pixelScale);

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.rect(0, top, ctx.canvas.width, bottom - top);
  ctx.clip();
  ctx.clearRect(0, top, ctx.canvas.width, bottom - top);
  ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);

  const solids = new Path2D();
  let text = "";
  let textStart = 0;
  let solidStart = -1;

  const flushText = (): void => {
    if (text) ctx.fillText(text, textStart * cell.width, y * cell.height);
    text = "";
  };

  const flushSolid = (end: number): void => {
    if (solidStart < 0) return;
    addSolidRect(solids, solidStart, end, y, cell, pixelScale);
    solidStart = -1;
  };

  for (let x = 0; x < grid.columns; x++) {
    const ch = RAMP_STRING[indices[y * grid.columns + x]];

    if (ch === SOLID_CHAR) {
      flushText();
      if (solidStart < 0) solidStart = x;
    } else if (ch === " ") {
      flushText();
      flushSolid(x);
    } else {
      flushSolid(x);
      if (!text) textStart = x;
      text += ch;
    }
  }

  flushText();
  flushSolid(grid.columns);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fill(solids);
  ctx.restore();
}

/**
 * Calls `onChange` every time the device pixel ratio changes (moving the
 * window to a screen with a different density, or zooming).
 *
 * Works by listening to a media query that matches only the current ratio;
 * when it stops matching, it calls `onChange` and starts listening again for
 * the new ratio. Stops when `signal` is aborted.
 */
function watchPixelRatio(onChange: () => void, signal: AbortSignal): void {
  if (signal.aborted) return;

  const query = window.matchMedia(
    `(resolution: ${window.devicePixelRatio}dppx)`,
  );
  query.addEventListener(
    "change",
    () => {
      onChange();
      watchPixelRatio(onChange, signal);
    },
    { once: true, signal },
  );
}

/**
 * Adds to `path` a rectangle covering cells `start` (inclusive) to `end`
 * (exclusive) of row `y`, in device pixels. Edges are rounded to whole pixels
 * from the cell boundaries, so neighbouring rectangles meet exactly.
 */
function addSolidRect(
  path: Path2D,
  start: number,
  end: number,
  y: number,
  cell: Cell,
  pixelScale: number,
): void {
  const left = Math.round(start * cell.width * pixelScale);
  const right = Math.round(end * cell.width * pixelScale);
  const top = Math.round(y * cell.height * pixelScale);
  const bottom = Math.round((y + 1) * cell.height * pixelScale);
  path.rect(left, top, right - left, bottom - top);
}

/** @returns A canvas `font` string built from the computed style */
function getFont(style: CSSStyleDeclaration): string {
  return `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
}

/**
 * Ordered-dithering offset for the cell at column `x`, row `y`, from the
 * repeating BAYER_4X4 pattern.
 *
 * @returns A value between about -0.47 and +0.47, in ramp steps
 */
function ditherOffset(x: number, y: number): number {
  const bayerNum = BAYER_4X4[y % 4][x % 4];
  return (bayerNum + 0.5) / 16 - 0.5;
}

/**
 * Perceived brightness of a pixel from its RGB values (0–255), using the
 * Rec. 709 weights.
 *
 * @returns A value from 0 (black) to 1 (white)
 */
function luma(red: number, green: number, blue: number): number {
  return (
    (red * LUMA_WEIGHTS.red +
      green * LUMA_WEIGHTS.green +
      blue * LUMA_WEIGHTS.blue) /
    255
  );
}

/**
 * Index in RAMP_STRING of the character drawn for `value`, given the cell's
 * precomputed dither `offset` (see RenderState.offsets).
 */
function rampIndex(value: number, offset: number): number {
  return Math.round(clamp01(value + offset) * RAMP_STEPS);
}

/**
 * Clamps a value between a min and a max. Min must not be greater than max
 */
function clamp(value: number, min: number, max: number): number {
  if (min > max)
    throw new Error("AsciiRenderer: min value must not be greater than max");

  return Math.min(Math.max(value, min), max);
}

/** Clamps a value between 0 and 1. Unchecked version of clamp, for hot loops */
function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}
