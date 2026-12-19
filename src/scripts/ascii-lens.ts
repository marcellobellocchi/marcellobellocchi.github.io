/**
 * ASCII lens: draws an image entirely with characters whose size follows the
 * image's detail (a quadtree: small cells where the image is busy, large ones
 * where it's flat). Around the pointer the cells shrink until they become
 * pixels, so the real image shows through. Dragging scatters the characters,
 * which spring back, and scrolling the surrounding stage makes it coarser.
 *
 * Works with any image: the background and the colours are read from it.
 */

/** Characters from faintest to strongest */
const RAMP = ".:-=+*#%@";

/** Side of the square the image is sampled at, in image pixels */
const SAMPLE_SIZE = 512;

/** Cell sizes, in CSS pixels */
const CELL = {
  /** Largest cell: bigger ones are always split */
  max: 48,
  /** Smallest cell away from the lens */
  min: 3,
  /** Smallest cell at the centre of the lens */
  lens: 2.2,
  /** Inside the lens, cells smaller than this are drawn as solid squares */
  pixel: 5,
  /** Smallest cell when the intro starts */
  intro: 40,
} as const;

/** A cell splits when its brightness standard deviation × its size exceeds this */
const DETAIL = 2.2;

/**
 * Cells whose contrast with the background is below this (0–1) are not drawn.
 * Keeps compression noise and faint specks around the subject from showing
 * up as stray characters. Larger cells need up to `large` more: a big cell
 * that barely differs from the background would otherwise be drawn as one
 * oversized dot.
 */
const MIN_CONTRAST = { base: 0.08, large: 0.3 } as const;

/** Lens radius, in CSS pixels */
const LENS_RADIUS = 120;

/** How long the intro takes to resolve from coarse to fine, in ms */
const INTRO_MS = 1500;

/** Effect of scrolling the stage by one viewport height */
const SCROLL = {
  /** Added to the smallest cell size */
  cell: 20,
  /** Multiplies the split threshold */
  detail: 5,
} as const;

/** Summed RGB distance under which a flat cell counts as background */
const BACKGROUND_DISTANCE = 30;

/** Max brightness standard deviation of the border for a "flat" background */
const FLAT_BORDER = 0.06;

/** Spring grid that moves the characters when dragged */
const SCATTER = {
  /** Grid spacing, in CSS pixels */
  spacing: 28,
  /** Radius of the push, in grid cells */
  radius: 4,
  /** Share of the pointer movement passed on to the characters */
  push: 0.9,
  /** Random extra push, in CSS pixels */
  jitter: 14,
  spring: 0.06,
  damping: 0.88,
} as const;

/** Caps canvas resolution on very dense screens, to limit the work per frame */
const MAX_PIXEL_RATIO = 2;

type Rgb = [number, number, number];

/** Colours read from the image */
type Palette = {
  background: Rgb;
  /** Brightness of the background, 0–1 */
  backgroundLuma: number;
  /** True when the image's border is a single flat colour */
  flatBackground: boolean;
  dark: boolean;
  /** Text colour that contrasts with the background */
  ink: Rgb;
  /** The most saturated colour that stands out from the background */
  accent: Rgb;
};

/**
 * Summed-area tables of the sampled image, so the mean and variance of any
 * rectangle cost four lookups. Each has (SAMPLE_SIZE + 1)² entries.
 */
type Tables = {
  luma: Float64Array;
  lumaSquared: Float64Array;
  red: Float64Array;
  green: Float64Array;
  blue: Float64Array;
};

/** One quadtree leaf, ready to draw */
type Leaf = {
  x: number;
  y: number;
  /** Lens strength at the leaf, 0–1 */
  lens: number;
  /** Contrast with the background, 0–1 */
  strength: number;
  color: Rgb;
};

export default async function initAsciiLens(
  element: HTMLElement,
): Promise<void> {
  const canvas = element.querySelector("canvas");
  const context = canvas?.getContext("2d");
  const src = element.dataset.src;
  if (!canvas || !context || !src) return;

  const image = await loadImage(src);
  const { tables, palette } = analyse(image);
  if (element.dataset.palette === "page") applyPalette(palette);

  const font = getComputedStyle(element).fontFamily;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const stage = element.closest<HTMLElement>("[data-scroll-stage]");

  let size = 0;
  let pointer = { x: -1e4, y: -1e4 };
  let dragging = false;
  let introStart: number | null = null;
  let visible = false;
  let frame = 0;
  let grid = createGrid(0);

  const resize = () => {
    const ratio = Math.min(devicePixelRatio || 1, MAX_PIXEL_RATIO);
    size = canvas.clientWidth;
    canvas.width = Math.round(size * ratio);
    canvas.height = Math.round(size * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    grid = createGrid(size);
  };

  const render = (time: number) => {
    frame = 0;
    if (!visible) return;
    introStart ??= time;
    const intro = reducedMotion.matches
      ? 1
      : 1 - (1 - Math.min(1, (time - introStart) / INTRO_MS)) ** 3;
    const scroll = stage
      ? clamp01(-stage.getBoundingClientRect().top / innerHeight)
      : 0;
    const minCell =
      CELL.intro + (CELL.min + scroll * SCROLL.cell - CELL.intro) * intro;
    const detail = DETAIL * (1 + scroll * SCROLL.detail);

    const leaves = new Map<number, Leaf[]>();
    collect(tables, palette, size, pointer, minCell, detail, leaves);
    if (!reducedMotion.matches) stepGrid(grid);
    draw(context, size, leaves, palette, grid, font);
    frame = requestAnimationFrame(render);
  };

  const start = () => {
    if (!frame && visible) frame = requestAnimationFrame(render);
  };

  const toCanvas = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  canvas.addEventListener("pointermove", (event) => {
    const next = toCanvas(event);
    if (dragging && !reducedMotion.matches) push(grid, next, pointer);
    pointer = next;
  });
  canvas.addEventListener("pointerdown", (event) => {
    dragging = true;
    pointer = toCanvas(event);
  });
  addEventListener("pointerup", () => (dragging = false));
  canvas.addEventListener("pointerleave", () => {
    pointer = { x: -1e4, y: -1e4 };
    dragging = false;
  });

  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    start();
  }).observe(element);
  resize();
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

/**
 * Samples the image into a centred square and builds its tables and palette
 */
function analyse(image: HTMLImageElement): {
  tables: Tables;
  palette: Palette;
} {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SAMPLE_SIZE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("AsciiLens: no 2D context");
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  context.drawImage(
    image,
    (image.naturalWidth - side) / 2,
    (image.naturalHeight - side) / 2,
    side,
    side,
    0,
    0,
    SAMPLE_SIZE,
    SAMPLE_SIZE,
  );
  const pixels = context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;

  const stride = SAMPLE_SIZE + 1;
  const tables: Tables = {
    luma: new Float64Array(stride * stride),
    lumaSquared: new Float64Array(stride * stride),
    red: new Float64Array(stride * stride),
    green: new Float64Array(stride * stride),
    blue: new Float64Array(stride * stride),
  };
  const border = {
    red: 0,
    green: 0,
    blue: 0,
    luma: 0,
    lumaSquared: 0,
    count: 0,
  };

  for (let y = 0; y < SAMPLE_SIZE; y++) {
    for (let x = 0; x < SAMPLE_SIZE; x++) {
      const i = (y * SAMPLE_SIZE + x) * 4;
      const [red, green, blue] = [pixels[i], pixels[i + 1], pixels[i + 2]];
      const value = luma(red, green, blue);
      const j = (y + 1) * stride + x + 1;
      const add = (table: Float64Array, v: number) => {
        table[j] = v + table[j - 1] + table[j - stride] - table[j - stride - 1];
      };
      add(tables.luma, value);
      add(tables.lumaSquared, value * value);
      add(tables.red, red);
      add(tables.green, green);
      add(tables.blue, blue);

      if (x < 3 || y < 3 || x >= SAMPLE_SIZE - 3 || y >= SAMPLE_SIZE - 3) {
        border.red += red;
        border.green += green;
        border.blue += blue;
        border.luma += value;
        border.lumaSquared += value * value;
        border.count++;
      }
    }
  }

  const backgroundLuma = border.luma / border.count;
  const borderDeviation = Math.sqrt(
    Math.max(0, border.lumaSquared / border.count - backgroundLuma ** 2),
  );
  const dark = backgroundLuma < 0.45;
  const ink: Rgb = dark ? [245, 245, 245] : [12, 12, 16];
  const background: Rgb = [
    border.red / border.count,
    border.green / border.count,
    border.blue / border.count,
  ];

  return {
    tables,
    palette: {
      background,
      backgroundLuma,
      flatBackground: borderDeviation < FLAT_BORDER,
      dark,
      ink,
      accent: findAccent(pixels, backgroundLuma, ink),
    },
  };
}

/**
 * Average of the pixels weighted by saturation and contrast with the
 * background, pushed toward the ink until it's readable on the background
 */
function findAccent(
  pixels: Uint8ClampedArray,
  backgroundLuma: number,
  ink: Rgb,
): Rgb {
  let red = 0;
  let green = 0;
  let blue = 0;
  let weight = 0;
  // Every fourth pixel is plenty for an average
  for (let i = 0; i < pixels.length; i += 16) {
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const max = Math.max(r, g, b);
    const saturation = max ? (max - Math.min(r, g, b)) / max : 0;
    const w =
      saturation * saturation * Math.abs(luma(r, g, b) - backgroundLuma);
    red += r * w;
    green += g * w;
    blue += b * w;
    weight += w;
  }
  let accent: Rgb =
    weight > 1 ? [red / weight, green / weight, blue / weight] : [...ink];
  for (
    let step = 0;
    step < 4 && Math.abs(luma(...accent) - backgroundLuma) < 0.45;
    step++
  ) {
    accent = mix(accent, ink, 0.35);
  }
  return accent;
}

/** Exposes the palette to the page as CSS custom properties */
function applyPalette(palette: Palette): void {
  const root = document.documentElement;
  const background = palette.flatBackground
    ? palette.background
    : palette.dark
      ? ([13, 13, 16] as Rgb)
      : ([255, 255, 255] as Rgb);
  root.style.setProperty("--page-bg", css(background));
  root.style.setProperty("--page-fg", css(palette.ink));
  root.style.setProperty("--page-accent", css(palette.accent));
  root.style.colorScheme = palette.dark ? "dark" : "light";
}

/**
 * Walks the quadtree over the canvas and groups the leaves to draw by size
 */
function collect(
  tables: Tables,
  palette: Palette,
  size: number,
  pointer: { x: number; y: number },
  minCell: number,
  detail: number,
  leaves: Map<number, Leaf[]>,
): void {
  if (!size) return;
  const contrastRange = Math.max(
    palette.backgroundLuma,
    1 - palette.backgroundLuma,
  );

  const visit = (x: number, y: number, cell: number) => {
    const x0 = Math.floor((x / size) * SAMPLE_SIZE);
    const y0 = Math.floor((y / size) * SAMPLE_SIZE);
    const x1 = Math.min(
      SAMPLE_SIZE,
      Math.max(x0 + 1, Math.round(((x + cell) / size) * SAMPLE_SIZE)),
    );
    const y1 = Math.min(
      SAMPLE_SIZE,
      Math.max(y0 + 1, Math.round(((y + cell) / size) * SAMPLE_SIZE)),
    );
    const area = (x1 - x0) * (y1 - y0);
    const sum = (table: Float64Array) => areaSum(table, x0, y0, x1, y1) / area;
    const mean = sum(tables.luma);
    const deviation = Math.sqrt(
      Math.max(0, sum(tables.lumaSquared) - mean * mean),
    );
    const color: Rgb = [sum(tables.red), sum(tables.green), sum(tables.blue)];

    const isBackground =
      palette.flatBackground &&
      deviation < 0.03 &&
      distance(color, palette.background) < BACKGROUND_DISTANCE;
    if (isBackground) return;

    const centerX = x + cell / 2;
    const centerY = y + cell / 2;
    // Without a flat background, the edges of the square dissolve
    const edge = palette.flatBackground
      ? 0
      : edgeFade(centerX / size, centerY / size);
    const lens = smoothstep(
      Math.max(
        0,
        1 - Math.hypot(centerX - pointer.x, centerY - pointer.y) / LENS_RADIUS,
      ),
    );
    const smallest = minCell + (CELL.lens - minCell) * lens;

    const split =
      cell / 2 >= smallest &&
      (cell > CELL.max ||
        deviation * cell * (1 - edge) > detail ||
        lens > 0.02);
    if (split) {
      const half = cell / 2;
      visit(x, y, half);
      visit(x + half, y, half);
      visit(x, y + half, half);
      visit(x + half, y + half, half);
      return;
    }

    const fade = 1 - edge * edge;
    if (hash(centerX, centerY) > fade + 0.15) return;
    const strength =
      Math.min(
        1,
        Math.abs(mean - palette.backgroundLuma) / contrastRange + deviation,
      ) * fade;
    if (strength < MIN_CONTRAST.base + (cell / CELL.max) * MIN_CONTRAST.large)
      return;

    const key = Math.round(cell * 100);
    let list = leaves.get(key);
    if (!list) leaves.set(key, (list = []));
    list.push({ x: centerX, y: centerY, lens, strength, color });
  };

  visit(0, 0, size);
}

function draw(
  context: CanvasRenderingContext2D,
  size: number,
  leaves: Map<number, Leaf[]>,
  palette: Palette,
  grid: Grid,
  font: string,
): void {
  context.clearRect(0, 0, size, size);
  context.textAlign = "center";
  context.textBaseline = "middle";

  for (const [key, list] of leaves) {
    const cell = key / 100;
    context.font = `600 ${cell * 1.25}px ${font}`;
    for (const leaf of list) {
      const [dx, dy] = offsetAt(grid, leaf.x, leaf.y);
      const x = leaf.x + dx;
      const y = leaf.y + dy;

      if (cell < CELL.pixel && leaf.lens > 0.25) {
        context.fillStyle = css(leaf.color);
        context.fillRect(x - cell / 2, y - cell / 2, cell + 0.4, cell + 0.4);
        continue;
      }

      const index = Math.min(
        RAMP.length - 1,
        Math.floor(leaf.strength * 1.15 * RAMP.length),
      );
      // Faint colours lean toward the ink so they stay readable
      context.fillStyle = css(
        mix(leaf.color, palette.ink, Math.max(0, 0.55 - leaf.strength)),
      );
      context.fillText(RAMP[index], x, y);
    }
  }
}

/** Displacement and velocity of each point of the scatter grid */
type Grid = {
  columns: number;
  offsetX: Float32Array;
  offsetY: Float32Array;
  velocityX: Float32Array;
  velocityY: Float32Array;
};

function createGrid(size: number): Grid {
  const columns = Math.ceil(size / SCATTER.spacing) + 1;
  const count = columns * columns;
  return {
    columns,
    offsetX: new Float32Array(count),
    offsetY: new Float32Array(count),
    velocityX: new Float32Array(count),
    velocityY: new Float32Array(count),
  };
}

/** Pushes the grid points near the pointer along its movement */
function push(
  grid: Grid,
  to: { x: number; y: number },
  from: { x: number; y: number },
): void {
  const moveX = to.x - from.x;
  const moveY = to.y - from.y;
  const column = Math.round(to.x / SCATTER.spacing);
  const row = Math.round(to.y / SCATTER.spacing);
  for (let j = row - SCATTER.radius; j <= row + SCATTER.radius; j++) {
    for (let i = column - SCATTER.radius; i <= column + SCATTER.radius; i++) {
      if (i < 0 || j < 0 || i >= grid.columns || j >= grid.columns) continue;
      const falloff = Math.max(
        0,
        1 - Math.hypot(i - column, j - row) / SCATTER.radius,
      );
      const k = j * grid.columns + i;
      grid.velocityX[k] +=
        (moveX * SCATTER.push + (Math.random() - 0.5) * SCATTER.jitter) *
        falloff;
      grid.velocityY[k] +=
        (moveY * SCATTER.push + (Math.random() - 0.5) * SCATTER.jitter) *
        falloff;
    }
  }
}

/** Springs every grid point back toward rest */
function stepGrid(grid: Grid): void {
  for (let k = 0; k < grid.offsetX.length; k++) {
    grid.velocityX[k] =
      (grid.velocityX[k] - grid.offsetX[k] * SCATTER.spring) * SCATTER.damping;
    grid.velocityY[k] =
      (grid.velocityY[k] - grid.offsetY[k] * SCATTER.spring) * SCATTER.damping;
    grid.offsetX[k] += grid.velocityX[k];
    grid.offsetY[k] += grid.velocityY[k];
  }
}

function offsetAt(grid: Grid, x: number, y: number): [number, number] {
  const last = grid.columns - 1;
  const column = clamp(Math.round(x / SCATTER.spacing), 0, last);
  const row = clamp(Math.round(y / SCATTER.spacing), 0, last);
  const k = row * grid.columns + column;
  return [grid.offsetX[k], grid.offsetY[k]];
}

/** Sum of a summed-area table over the rectangle [x0, x1) × [y0, y1) */
function areaSum(
  table: Float64Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const stride = SAMPLE_SIZE + 1;
  return (
    table[y1 * stride + x1] -
    table[y0 * stride + x1] -
    table[y1 * stride + x0] +
    table[y0 * stride + x0]
  );
}

/** 0 inside, rising to 1 at the edges of the square (u and v are 0–1) */
function edgeFade(u: number, v: number): number {
  const x = Math.abs(u * 2 - 1);
  const y = Math.abs(v * 2 - 1);
  return clamp01((Math.max(x, y) * 0.6 + Math.hypot(x, y) * 0.4 - 0.55) / 0.45);
}

/** Stable pseudo-random number in [0, 1) for a position */
function hash(x: number, y: number): number {
  const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

/** Rec. 709 luma, 0–1 */
function luma(red: number, green: number, blue: number): number {
  return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
}

function distance(a: Rgb, b: Rgb): number {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
}

function mix(a: Rgb, b: Rgb, amount: number): Rgb {
  return [
    a[0] + (b[0] - a[0]) * amount,
    a[1] + (b[1] - a[1]) * amount,
    a[2] + (b[2] - a[2]) * amount,
  ];
}

function css(color: Rgb): string {
  return `rgb(${Math.round(color[0])} ${Math.round(color[1])} ${Math.round(color[2])})`;
}

function smoothstep(value: number): number {
  return value * value * (3 - 2 * value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}
