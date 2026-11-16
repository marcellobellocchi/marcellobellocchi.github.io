/**
 * Rec. 709 coefficients to weight how much of
 * the brightness of a picture a certain color makes.
 * The human eye doesn't perceive all the colors with
 * the same brightness
 */
const LUMA_WEIGHTS = {
  red: 0.2126,
  green: 0.7152,
  blue: 0.0722,
} as const;

/** default ramp string */
const RAMP_STRING = " .:-=+*#%@";

/** Max columns to preserve performance*/
const MAX_COLUMNS = 160;

/** Max total cells (columns × rows), to limit the work per frame */
const MAX_CELLS = 15000;

/** Cells at or below this threshold become empty, to prevent halos */
const ALPHA_THRESHOLD = 128;

/** caps canvas resolution on very dense screens to preserve performance */
const MAX_PIXEL_RATIO = 2;

/**
 * Describes the size of a character cell in CSS pixels
 */
type Cell = {
  width: number;
  height: number;
};

/**
 *  Number of character columns and rows
 */
type GridSize = {
  columns: number;
  rows: number;
};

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
    console.error("AsciiRenderer: could not get the canvas 2 context", canvas);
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
    if (!grid) return;

    const brightness = sampleImage(samplerCtx, img, grid);
    resizeCanvas(canvas, ctx, grid, cellSize, font, color, ratio, width);
    draw(ctx, brightness, grid, cellSize);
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

  return () => {
    observer.disconnect();
    controller.abort();
  };
}

/**
 *  Measures the size of one character's cell in the element's computed fonts.
 *  Also sets `ctx.font`. Assumes monospace font, and that fonts have finished
 *  loading.
 */
function measureCell(
  style: CSSStyleDeclaration,
  ctx: CanvasRenderingContext2D,
  font: string,
): Cell {
  ctx.font = font;

  const width = ctx.measureText("M").width;
  return { width, height: parseFloat(style.fontSize) };
}

/**
 *  Calculates the size of the grid where the ascii will be displayed.
 *  All parameters must be greater than 0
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
    columns = Math.max(Math.floor(columns / Math.sqrt(factor)), 1);
    rows = rowsFor(columns);
  }

  return { columns, rows };
}

/**
 * Samples pixels and returns the correct brightness values for the cells.
 * Also resizes sampler canvas to grid size, thus clearing it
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
    brightnessValues[i] = luma(red, green, blue);
  }

  return brightnessValues;
}

/**
 * Sizes the canvas to fill the container width. The grid is scaled to
 * fill the container. Resizing clears the canvas and resets the context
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
): void {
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
}

/**
 * Clears canvas and writes brightness grid as text. Expects context already
 * set up by resizeCanvas
 */
function draw(
  ctx: CanvasRenderingContext2D,
  brightness: Float32Array,
  grid: GridSize,
  cell: Cell,
): void {
  ctx.clearRect(0, 0, grid.columns * cell.width, grid.rows * cell.height);

  for (let y = 0; y < grid.rows; y++) {
    let line = "";
    for (let x = 0; x < grid.columns; x++) {
      line += charForLuma(brightness[y * grid.columns + x]);
    }
    ctx.fillText(line, 0, y * cell.height);
  }
}

/**
 *  Calls `onChange` every time the device pixel ratio changes.
 *  Stops its function when `signal` is aborted.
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

/** @returns the string for the font used in the page */
function getFont(style: CSSStyleDeclaration): string {
  return `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
}

/**
 * Takes a pixel's rgb values and returns a value from 0 to 1 indicating its brightness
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
 * Takes in the luma of a pixel and returns the ascii character for its brightness
 * from a selected ramp. Ramp must not be empty, luma is clamped between 0 and 1
 */
function charForLuma(brightness: number, ramp: string = RAMP_STRING): string {
  if (!ramp) throw new Error("AsciiRenderer: ramp must not be empty");

  const brightnessClamped = clamp(brightness, 0, 1);
  const index = Math.round(brightnessClamped * (ramp.length - 1));
  return ramp[index];
}

/**
 * Clamps a value between a min and a max. Min must not be greater than max
 */
function clamp(value: number, min: number, max: number): number {
  if (min > max)
    throw new Error("AsciiRenderer: min value must not be greater than max");

  return Math.min(Math.max(value, min), max);
}
