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

const MAX_COLUMNS = 160;

/**
 * Describes the size of a character cell in CSS pixels
 */
type Cell = {
  width: number;
  height: number;
};

type GridSize = {
  columns: number;
  rows: number;
};

export default async function initAsciiRenderer(
  element: HTMLElement,
  src: string,
): Promise<void> {
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
  } catch (error) {
    console.error(`AsciiRenderer failed.`, error, element);
    return;
  }

  await document.fonts.ready;

  const canvas = element.querySelector("canvas");
  if (!canvas) {
    console.error("Canvas element not found", element);
    return;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    console.error("Render context not found", canvas);
    return;
  }

  const layout = (width: number): void => {
    const cellSize = measureCells(element, ctx);
    const grid = measureGrid(
      width,
      cellSize,
      img.naturalWidth,
      img.naturalHeight,
    );
    if (!grid) return;
  };

  const observer = new ResizeObserver((entries) => {
    layout(entries[0].contentRect.width); //We're observing only one element here
  });
  observer.observe(element);
}

/**
 *  Measures the size of one character's cell in the element's computed fonts.
 *  Also sets `ctx.font`. Assumes monospace font, and that fonts have finished
 *  loading.
 */
function measureCells(
  element: HTMLElement,
  ctx: CanvasRenderingContext2D,
): Cell {
  const style = getComputedStyle(element);
  ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;

  const width = ctx.measureText("M").width;
  return { width, height: parseFloat(style.fontSize) };
}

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

  const columns = clamp(
    Math.floor(containerWidth / cellSize.width),
    1,
    MAX_COLUMNS,
  );
  const gridWidth = columns * cellSize.width;
  const gridHeight = (gridWidth * imgHeight) / imgWidth;
  const exactRows = gridHeight / cellSize.height;
  const rows = Math.max(Math.round(exactRows), 1);

  return { columns, rows };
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
  if (!ramp) throw new Error("ramp must not be empty");

  const brightnessClamped = clamp(brightness, 0, 1);
  const index = Math.round(brightnessClamped * (ramp.length - 1));
  return ramp[index];
}

/**
 * Clamps a value between a min and a max. Min must not be greater than max
 */
function clamp(value: number, min: number, max: number): number {
  if (min > max)
    throw new Error("Min value must not be greater or equal than max");

  return Math.min(Math.max(value, min), max);
}
