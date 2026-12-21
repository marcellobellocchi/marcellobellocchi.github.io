/**
 * ASCII lens: draws an image entirely with characters whose size follows the
 * image's detail (a quadtree: small cells where the image is busy, large ones
 * where it's flat). Around the pointer the cells shrink until they become
 * pixels, so the real image shows through. Dragging turns the lens off and
 * scatters the characters away from the pointer's path, like a finger drawn
 * through sand; they spring back. The characters in flight are drawn by the
 * GPU (WebGL2), all at once, over the still portrait, which only changes when
 * a character leaves its place or comes back to it. Scrolling the surrounding stage makes the
 * portrait coarser: while it scrolls, the portrait is blended from a few
 * versions drawn in advance, so a fast scroll costs almost nothing.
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
  /**
   * Steps per viewport height: the portrait changes once per step, and the
   * frames in between reuse the last quadtree
   */
  steps: 40,
} as const;

/**
 * Versions of the portrait drawn in advance, at evenly spaced scroll
 * positions, and their resolution (canvas pixels per CSS pixel)
 */
const LEVELS = { count: 7, ratio: 1 } as const;

/** How long after the last scroll event the stage counts as scrolling, in ms */
const SCROLL_IDLE_MS = 150;

/** Summed RGB distance under which a flat cell counts as background */
const BACKGROUND_DISTANCE = 30;

/** Max brightness standard deviation of the border for a "flat" background */
const FLAT_BORDER = 0.06;

/**
 * Characters scattered by a drag. Each one is pushed on its own and springs
 * back to its place, with its own small change of distance and direction, so
 * that neighbours drift apart instead of moving as one.
 */
const SCATTER = {
  /** Radius of the push around the pointer, in CSS pixels */
  radius: 90,
  /** Share of the pointer's movement passed on along its direction */
  drag: 0.35,
  /** Push away from the pointer's path, per pixel of movement */
  spread: 0.55,
  /** Pointer movement counted per event at most, in CSS pixels */
  maxMove: 40,
  /** Distance between two pushes along a long pointer movement */
  step: 12,
  spring: 0.05,
  damping: 0.84,
  /** How much each character changes the strength of its push (0–1) */
  variation: 0.8,
  /** How far each character turns its push, at most, in radians */
  turn: 0.7,
  /** Side of the buckets that find the characters near the pointer */
  bucket: 32,
  /** Below this (offset plus speed, in CSS pixels) a character is back */
  rest: 0.3,
  /** A push weaker than this (CSS pixels per frame) leaves a character still */
  least: 0.25,
} as const;

/** How quickly the lens fades out while dragging and back after, per frame */
const LENS_FADE = 0.12;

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
  /** Drawn as a solid square of the image's colour, inside the lens */
  pixel: boolean;
  /** The character, unless it is a pixel */
  glyph: string;
  /** CSS colour, worked out once when the quadtree is built */
  fill: string;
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
  /** 1 when the lens is on, 0 while dragging */
  let lensAmount = 1;
  let visible = false;
  let frame = 0;
  /** Canvas pixels per CSS pixel */
  let ratio = 1;
  /** The scattered characters, while a drag lasts or they are coming back */
  let swarm: Swarm | null = null;
  /** Draws the characters in flight, on a canvas laid over the portrait */
  const overlay = document.createElement("canvas");
  overlay.setAttribute("aria-hidden", "true");
  overlay.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  if (getComputedStyle(element).position === "static")
    element.style.position = "relative";
  canvas.after(overlay);
  // without WebGL2 a drag does not scatter: the portrait just stays still
  const sprites = createSprites(overlay);

  /** The inputs the current leaves were built from */
  let leavesKey = "";
  let leaves = new Map<number, Leaf[]>();
  /** Stage scroll, in viewport heights (0–1) */
  let scroll = 0;
  let lastScroll = -Infinity;
  /** The versions drawn in advance, built on first use */
  let levels: HTMLCanvasElement[] = [];
  /** Whether building every version has been scheduled */
  let preparing = false;

  const build = (
    pointerAt: { x: number; y: number },
    lens: number,
    minCell: number,
    detail: number,
  ) => {
    const built = new Map<number, Leaf[]>();
    collect(tables, palette, size, pointerAt, lens, minCell, detail, built);
    // fewer colour changes while drawing
    for (const list of built.values())
      list.sort((a, b) => (a.fill < b.fill ? -1 : a.fill > b.fill ? 1 : 0));
    return built;
  };

  const levelAt = (index: number): HTMLCanvasElement => {
    let level = levels[index];
    if (level) return level;
    level = document.createElement("canvas");
    level.width = level.height = Math.round(size * LEVELS.ratio);
    const levelContext = level.getContext("2d");
    if (levelContext) {
      levelContext.scale(LEVELS.ratio, LEVELS.ratio);
      const at = index / (LEVELS.count - 1);
      const away = { x: -1e4, y: -1e4 };
      const built = build(
        away,
        0,
        CELL.min + at * SCROLL.cell,
        DETAIL * (1 + at * SCROLL.detail),
      );
      draw(levelContext, size, built, font);
    }
    levels[index] = level;
    return level;
  };

  /** Builds the versions one at a time, when the browser has nothing to do */
  const prepareLevels = (index = 0) => {
    if (index >= LEVELS.count || !size) return;
    levelAt(index);
    const next = () => prepareLevels(index + 1);
    if ("requestIdleCallback" in window) requestIdleCallback(next);
    else setTimeout(next, 50);
  };

  const readScroll = () => {
    scroll = stage
      ? clamp01(-stage.getBoundingClientRect().top / innerHeight)
      : 0;
  };

  const resize = () => {
    ratio = Math.min(devicePixelRatio || 1, MAX_PIXEL_RATIO);
    size = canvas.clientWidth;
    canvas.width = Math.round(size * ratio);
    canvas.height = Math.round(size * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    swarm = null;
    sprites?.resize(canvas.width, canvas.height);
    // resizing clears the canvas: build and draw again
    leavesKey = "";
    levels = [];
    preparing = false;
    start();
  };

  /**
   * Draws a frame only when something changed, and asks for the next one
   * only while something is still moving: at rest the portrait costs nothing.
   */
  const render = (time: number) => {
    frame = 0;
    if (!visible) return;
    introStart ??= time;
    const intro = reducedMotion.matches
      ? 1
      : 1 - (1 - Math.min(1, (time - introStart) / INTRO_MS)) ** 3;
    const scrolling = time - lastScroll < SCROLL_IDLE_MS;

    // While characters are scattered, the GPU draws the ones in flight
    if (swarm && sprites) {
      const moving = stepSwarm(swarm);
      if (swarm.dirty) sprites.draw(swarm, size);
      if (moving || dragging) {
        frame = requestAnimationFrame(render);
        return;
      }
      // all back in place: carry on with the full drawing, lens included
      swarm = null;
      sprites.clear();
      leavesKey = "";
    }

    // While scrolling, blend the two nearest versions drawn in advance. Each
    // one is fully opaque near its own position, so the blend never fades.
    if (scrolling && intro === 1 && !dragging) {
      lensAmount = 0;
      const position = scroll * (LEVELS.count - 1);
      const index = Math.min(LEVELS.count - 2, Math.floor(position));
      const share = position - index;
      context.clearRect(0, 0, size, size);
      context.globalAlpha = Math.min(1, 2 * (1 - share));
      context.drawImage(levelAt(index), 0, 0, size, size);
      context.globalAlpha = Math.min(1, 2 * share);
      if (share > 0.01) context.drawImage(levelAt(index + 1), 0, 0, size, size);
      context.globalAlpha = 1;
      // the full drawing comes back once the scrolling stops
      leavesKey = "";
      frame = requestAnimationFrame(render);
      return;
    }

    const { minCell, detail } = coarseness(intro);

    const lensTarget = dragging ? 0 : 1;
    lensAmount +=
      (lensTarget - lensAmount) * (reducedMotion.matches ? 1 : LENS_FADE);
    if (Math.abs(lensTarget - lensAmount) < 0.01) lensAmount = lensTarget;

    // the pointer matters only while the lens is on and near the portrait
    const lensOn =
      lensAmount > 0 &&
      pointer.x > -LENS_RADIUS &&
      pointer.y > -LENS_RADIUS &&
      pointer.x < size + LENS_RADIUS &&
      pointer.y < size + LENS_RADIUS;
    const key = [
      size,
      minCell.toFixed(2),
      detail.toFixed(3),
      lensOn
        ? `${Math.round(pointer.x)},${Math.round(pointer.y)},${lensAmount.toFixed(2)}`
        : "",
    ].join("|");
    const changed = key !== leavesKey;
    if (changed) {
      leaves = build(pointer, lensOn ? lensAmount : 0, minCell, detail);
      leavesKey = key;
    }

    if (changed) draw(context, size, leaves, font);

    if (intro < 1 || scrolling || lensAmount !== lensTarget) {
      frame = requestAnimationFrame(render);
    } else if (!preparing) {
      preparing = true;
      prepareLevels();
    }
  };

  const start = () => {
    if (!frame && visible) frame = requestAnimationFrame(render);
  };

  /** Smallest cell and split threshold for the current scroll */
  const coarseness = (intro: number) => {
    const step = Math.round(scroll * SCROLL.steps) / SCROLL.steps;
    return {
      minCell:
        CELL.intro + (CELL.min + step * SCROLL.cell - CELL.intro) * intro,
      detail: DETAIL * (1 + step * SCROLL.detail),
    };
  };

  const toCanvas = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  canvas.addEventListener("pointermove", (event) => {
    const next = toCanvas(event);
    if (dragging && swarm) pushSwarm(swarm, next, pointer);
    pointer = next;
    start();
  });
  canvas.addEventListener("pointerdown", (event) => {
    dragging = true;
    pointer = toCanvas(event);
    if (!reducedMotion.matches && size && sprites && !swarm) {
      // the portrait without the lens, which goes off while dragging
      lensAmount = 0;
      const { minCell, detail } = coarseness(1);
      leaves = build({ x: -1e4, y: -1e4 }, 0, minCell, detail);
      leavesKey = "";
      swarm = createSwarm(leaves, size, ratio, font, context);
      if (swarm) sprites.upload(swarm.atlas);
    }
    // the drag goes on when the pointer leaves the portrait
    canvas.setPointerCapture(event.pointerId);
    start();
  });
  const release = () => {
    dragging = false;
    start();
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("pointerleave", () => {
    if (!dragging) pointer = { x: -1e4, y: -1e4 };
    start();
  });
  addEventListener(
    "scroll",
    () => {
      readScroll();
      lastScroll = performance.now();
      start();
    },
    { passive: true },
  );

  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    start();
  }).observe(element);
  readScroll();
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
  /** Strength of the lens, 0–1 */
  lensAmount: number,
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
    const lens =
      lensAmount *
      smoothstep(
        Math.max(
          0,
          1 -
            Math.hypot(centerX - pointer.x, centerY - pointer.y) / LENS_RADIUS,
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

    const pixel = cell < CELL.pixel && lens > 0.25;
    const index = Math.min(
      RAMP.length - 1,
      Math.floor(strength * 1.15 * RAMP.length),
    );
    const key = Math.round(cell * 100);
    let list = leaves.get(key);
    if (!list) leaves.set(key, (list = []));
    list.push({
      x: centerX,
      y: centerY,
      pixel,
      glyph: RAMP[index],
      // Faint colours lean toward the ink so they stay readable
      fill: css(
        pixel ? color : mix(color, palette.ink, Math.max(0, 0.55 - strength)),
        pixel ? 1 : 6,
      ),
    });
  };

  visit(0, 0, size);
}

function draw(
  context: CanvasRenderingContext2D,
  size: number,
  leaves: Map<number, Leaf[]>,
  font: string,
): void {
  context.clearRect(0, 0, size, size);
  context.textAlign = "center";
  context.textBaseline = "middle";
  let fill = "";

  for (const [key, list] of leaves) {
    const cell = key / 100;
    context.font = `600 ${cell * 1.25}px ${font}`;
    for (const leaf of list) {
      if (leaf.fill !== fill) context.fillStyle = fill = leaf.fill;
      if (leaf.pixel) {
        context.fillRect(
          leaf.x - cell / 2,
          leaf.y - cell / 2,
          cell + 0.4,
          cell + 0.4,
        );
      } else {
        context.fillText(leaf.glyph, leaf.x, leaf.y);
      }
    }
  }
}

/** The characters of the portrait as particles, while they are scattered */
type Swarm = {
  leaves: Leaf[];
  /** Cell size of each character */
  cells: Float32Array;
  offsetX: Float32Array;
  offsetY: Float32Array;
  velocityX: Float32Array;
  velocityY: Float32Array;
  /** Each character's own turn and stretch of its push */
  turnCos: Float32Array;
  turnSin: Float32Array;
  moving: Uint8Array;
  /** The characters that are moving: the only ones drawn one by one */
  active: number[];
  /** Characters by square of side SCATTER.bucket, from their place at rest */
  buckets: Map<number, number[]>;
  columns: number;
  /** The portrait's canvas: every character that is not moving */
  layer: CanvasRenderingContext2D;
  /** Every character drawn once, to be copied instead of written */
  atlas: HTMLCanvasElement;
  /** Where each character is in the atlas, in canvas pixels: x, y, width, height */
  sprites: Float32Array;
  /** Canvas pixels per CSS pixel */
  ratio: number;
  font: string;
  /** Whether something changed since the last frame drawn */
  dirty: boolean;
};

/**
 * Turns the leaves into particles and draws them, still, on `layer`: the
 * portrait's own canvas, which then keeps the characters that don't move
 */
function createSwarm(
  leaves: Map<number, Leaf[]>,
  size: number,
  ratio: number,
  font: string,
  layer: CanvasRenderingContext2D,
): Swarm | null {
  draw(layer, size, leaves, font);

  const list: Leaf[] = [];
  const cellList: number[] = [];
  for (const [key, group] of leaves) {
    for (const leaf of group) {
      list.push(leaf);
      cellList.push(key / 100);
    }
  }
  const count = list.length;
  const columns = Math.ceil(size / SCATTER.bucket) + 1;
  const buckets = new Map<number, number[]>();
  const turnCos = new Float32Array(count);
  const turnSin = new Float32Array(count);
  list.forEach((leaf, i) => {
    const key =
      Math.floor(leaf.y / SCATTER.bucket) * columns +
      Math.floor(leaf.x / SCATTER.bucket);
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, (bucket = []));
    bucket.push(i);
    const a = hash(leaf.x, leaf.y);
    const b = hash(leaf.y + 17.1, leaf.x - 5.3);
    const stretch = 1 + (a - 0.5) * 2 * SCATTER.variation;
    const turn = (b - 0.5) * 2 * SCATTER.turn;
    turnCos[i] = Math.cos(turn) * stretch;
    turnSin[i] = Math.sin(turn) * stretch;
  });

  const atlas = buildAtlas(list, cellList, ratio, font);
  if (!atlas) return null;

  return {
    leaves: list,
    cells: Float32Array.from(cellList),
    offsetX: new Float32Array(count),
    offsetY: new Float32Array(count),
    velocityX: new Float32Array(count),
    velocityY: new Float32Array(count),
    turnCos,
    turnSin,
    moving: new Uint8Array(count),
    active: [],
    buckets,
    columns,
    layer,
    atlas: atlas.canvas,
    sprites: atlas.sprites,
    ratio,
    font,
    // the first frame shows the portrait without the lens
    dirty: true,
  };
}

/**
 * Pushes the characters near the pointer's path: away from it, and a little
 * along the movement. Long jumps between two events are walked in steps, so a
 * fast drag leaves a continuous trail. A character that starts moving leaves
 * a hole in the picture of the portrait, and is drawn on its own from then.
 */
function pushSwarm(
  swarm: Swarm,
  to: { x: number; y: number },
  from: { x: number; y: number },
): void {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length < 0.5) return;
  const scale = Math.min(length, SCATTER.maxMove) / length;
  const steps = Math.max(1, Math.ceil(length / SCATTER.step));
  const moveX = ((to.x - from.x) * scale) / steps;
  const moveY = ((to.y - from.y) * scale) / steps;
  const speed = Math.hypot(moveX, moveY);
  const reach = Math.ceil(SCATTER.radius / SCATTER.bucket);

  for (let step = 1; step <= steps; step++) {
    const px = from.x + ((to.x - from.x) * step) / steps;
    const py = from.y + ((to.y - from.y) * step) / steps;
    const column = Math.floor(px / SCATTER.bucket);
    const row = Math.floor(py / SCATTER.bucket);
    for (let j = row - reach; j <= row + reach; j++) {
      for (let i = column - reach; i <= column + reach; i++) {
        if (i < 0 || j < 0 || i >= swarm.columns) continue;
        const bucket = swarm.buckets.get(j * swarm.columns + i);
        if (!bucket) continue;
        for (const k of bucket) {
          const leaf = swarm.leaves[k];
          const awayX = leaf.x + swarm.offsetX[k] - px;
          const awayY = leaf.y + swarm.offsetY[k] - py;
          const distance = Math.hypot(awayX, awayY);
          if (distance >= SCATTER.radius) continue;
          const falloff = smoothstep(1 - distance / SCATTER.radius);
          // right under the pointer there is no "away": push sideways
          const [unitX, unitY] =
            distance > 1
              ? [awayX / distance, awayY / distance]
              : [-moveY / speed, moveX / speed];
          const pushX =
            (moveX * SCATTER.drag + unitX * speed * SCATTER.spread) * falloff;
          const pushY =
            (moveY * SCATTER.drag + unitY * speed * SCATTER.spread) * falloff;
          if (
            !swarm.moving[k] &&
            Math.abs(pushX) + Math.abs(pushY) < SCATTER.least
          )
            continue;
          swarm.velocityX[k] +=
            pushX * swarm.turnCos[k] - pushY * swarm.turnSin[k];
          swarm.velocityY[k] +=
            pushX * swarm.turnSin[k] + pushY * swarm.turnCos[k];
          if (!swarm.moving[k]) {
            swarm.moving[k] = 1;
            swarm.active.push(k);
            repaint(swarm, k);
          }
        }
      }
    }
  }
  swarm.dirty = true;
}

/**
 * Springs the moving characters back. One that is back in place goes into the
 * picture again and stops costing work. Returns whether any is still moving.
 */
function stepSwarm(swarm: Swarm): boolean {
  const { active } = swarm;
  for (let n = active.length - 1; n >= 0; n--) {
    const k = active[n];
    swarm.velocityX[k] =
      (swarm.velocityX[k] - swarm.offsetX[k] * SCATTER.spring) *
      SCATTER.damping;
    swarm.velocityY[k] =
      (swarm.velocityY[k] - swarm.offsetY[k] * SCATTER.spring) *
      SCATTER.damping;
    swarm.offsetX[k] += swarm.velocityX[k];
    swarm.offsetY[k] += swarm.velocityY[k];
    const left =
      Math.abs(swarm.offsetX[k]) +
      Math.abs(swarm.offsetY[k]) +
      Math.abs(swarm.velocityX[k]) +
      Math.abs(swarm.velocityY[k]);
    if (left < SCATTER.rest) {
      swarm.offsetX[k] = swarm.offsetY[k] = 0;
      swarm.velocityX[k] = swarm.velocityY[k] = 0;
      swarm.moving[k] = 0;
      active[n] = active[active.length - 1];
      active.pop();
      repaint(swarm, k);
      // the GPU layer must drop it too
      swarm.dirty = true;
    }
  }
  if (active.length) swarm.dirty = true;
  return active.length > 0;
}

/**
 * Draws again, on the still portrait, the area of character k: cleared, then
 * every character that is not moving and reaches into it, written exactly as
 * in the full drawing. Called when k leaves its place (so it leaves a clean
 * hole) and when it comes back (so it is drawn in its place).
 */
function repaint(swarm: Swarm, k: number): void {
  const { layer, leaves, cells, ratio, columns } = swarm;
  const reach = (cell: number) => cell * 0.8;
  const leaf = leaves[k];
  const half = reach(cells[k]);
  // whole canvas pixels, so the edges are cleared completely
  const left = Math.floor((leaf.x - half) * ratio) / ratio;
  const top = Math.floor((leaf.y - half) * ratio) / ratio;
  const right = Math.ceil((leaf.x + half) * ratio) / ratio;
  const bottom = Math.ceil((leaf.y + half) * ratio) / ratio;

  layer.save();
  layer.beginPath();
  layer.rect(left, top, right - left, bottom - top);
  layer.clip();
  layer.clearRect(left, top, right - left, bottom - top);
  layer.textAlign = "center";
  layer.textBaseline = "middle";

  // neighbours are found by bucket; the largest cells reach one bucket further
  const extra = Math.ceil(CELL.max / SCATTER.bucket);
  const fromColumn = Math.floor(left / SCATTER.bucket) - extra;
  const toColumn = Math.floor(right / SCATTER.bucket) + extra;
  const fromRow = Math.floor(top / SCATTER.bucket) - extra;
  const toRow = Math.floor(bottom / SCATTER.bucket) + extra;
  let font = "";
  for (let j = fromRow; j <= toRow; j++) {
    for (let i = fromColumn; i <= toColumn; i++) {
      if (i < 0 || j < 0 || i >= columns) continue;
      for (const n of swarm.buckets.get(j * columns + i) ?? []) {
        if (swarm.moving[n]) continue;
        const other = leaves[n];
        const size = reach(cells[n]);
        if (
          other.x + size < left ||
          other.x - size > right ||
          other.y + size < top ||
          other.y - size > bottom
        )
          continue;
        const wanted = `600 ${cells[n] * 1.25}px ${swarm.font}`;
        if (wanted !== font) layer.font = font = wanted;
        layer.fillStyle = other.fill;
        layer.fillText(other.glyph, other.x, other.y);
      }
    }
  }
  layer.restore();
}

/**
 * Draws every different character (glyph, size and colour) once, in rows on
 * one canvas, and tells where each character of the list is in it
 */
function buildAtlas(
  leaves: Leaf[],
  cells: number[],
  ratio: number,
  font: string,
): { canvas: HTMLCanvasElement; sprites: Float32Array } | null {
  const sprites = new Float32Array(leaves.length * 4);
  const kinds = new Map<string, number[]>();
  leaves.forEach((leaf, k) => {
    const key = `${leaf.pixel ? "■" : leaf.glyph}|${cells[k]}|${leaf.fill}`;
    let list = kinds.get(key);
    if (!list) kinds.set(key, (list = []));
    list.push(k);
  });

  // a square box around each glyph, a little larger than its cell
  const side = (k: number) => Math.ceil(cells[k] * 1.5 * ratio) + 2;
  const order = [...kinds.values()].sort((a, b) => side(b[0]) - side(a[0]));
  const area = order.reduce((sum, list) => sum + side(list[0]) ** 2, 0);
  const width = Math.min(
    4096,
    Math.max(256, Math.ceil(Math.sqrt(area) * 1.15)),
  );

  // rows of boxes, tallest first
  const places: [number, number][] = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const list of order) {
    const box = side(list[0]);
    if (x + box > width) {
      x = 0;
      y += rowHeight;
      rowHeight = 0;
    }
    places.push([x, y]);
    x += box;
    rowHeight = Math.max(rowHeight, box);
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.min(4096, y + rowHeight);
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.textAlign = "center";
  context.textBaseline = "middle";
  order.forEach((list, n) => {
    const k = list[0];
    const box = side(k);
    const [left, top] = places[n];
    const leaf = leaves[k];
    const cell = cells[k] * ratio;
    context.fillStyle = leaf.fill;
    if (leaf.pixel) {
      context.fillRect(
        left + box / 2 - cell / 2,
        top + box / 2 - cell / 2,
        cell + 0.4 * ratio,
        cell + 0.4 * ratio,
      );
    } else {
      context.font = `600 ${cell * 1.25}px ${font}`;
      context.fillText(leaf.glyph, left + box / 2, top + box / 2);
    }
    for (const same of list) sprites.set([left, top, box, box], same * 4);
  });
  return { canvas, sprites };
}

/** Draws the characters in flight with WebGL2, copied from the atlas */
type Sprites = {
  resize: (width: number, height: number) => void;
  upload: (atlas: HTMLCanvasElement) => void;
  draw: (swarm: Swarm, size: number) => void;
  clear: () => void;
};

const VERTEX_SHADER = `#version 300 es
in vec2 position;
in vec4 sprite;
uniform vec2 canvasSize;
uniform vec2 atlasSize;
uniform float ratio;
out vec2 uv;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 point = position + (corner - 0.5) * sprite.zw / ratio;
  vec2 clip = point / canvasSize * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  uv = (sprite.xy + corner * sprite.zw) / atlasSize;
}`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
uniform sampler2D atlas;
in vec2 uv;
out vec4 color;
void main() {
  color = texture(atlas, uv);
}`;

function createSprites(canvas: HTMLCanvasElement): Sprites | null {
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true });
  if (!gl) return null;
  const shader = (type: number, source: string) => {
    const created = gl.createShader(type);
    if (!created) return null;
    gl.shaderSource(created, source);
    gl.compileShader(created);
    return gl.getShaderParameter(created, gl.COMPILE_STATUS) ? created : null;
  };
  const vertex = shader(gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragment = shader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  // one instance per character: x, y, then its box in the atlas
  const buffer = gl.createBuffer();
  gl.bindVertexArray(gl.createVertexArray());
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const attribute = (name: string, size: number, offset: number) => {
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, 24, offset);
    gl.vertexAttribDivisor(location, 1);
  };
  attribute("position", 2, 0);
  attribute("sprite", 4, 8);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const canvasSize = uniform("canvasSize");
  const atlasSize = uniform("atlasSize");
  const ratioAt = uniform("ratio");

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  let data = new Float32Array(0);
  return {
    resize(width, height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
      gl.clear(gl.COLOR_BUFFER_BIT);
    },
    upload(atlas) {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        atlas,
      );
      gl.uniform2f(atlasSize, atlas.width, atlas.height);
    },
    draw(swarm, size) {
      const { active, leaves, offsetX, offsetY, sprites } = swarm;
      if (data.length < active.length * 6) {
        data = new Float32Array(Math.max(1024, active.length * 2) * 6);
      }
      active.forEach((k, n) => {
        const at = n * 6;
        data[at] = leaves[k].x + offsetX[k];
        data[at + 1] = leaves[k].y + offsetY[k];
        data.set(sprites.subarray(k * 4, k * 4 + 4), at + 2);
      });
      gl.bufferData(
        gl.ARRAY_BUFFER,
        data.subarray(0, active.length * 6),
        gl.STREAM_DRAW,
      );
      gl.uniform2f(canvasSize, size, size);
      gl.uniform1f(ratioAt, swarm.ratio);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, active.length);
      swarm.dirty = false;
    },
    clear() {
      gl.clear(gl.COLOR_BUFFER_BIT);
    },
  };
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

/** `step` rounds each channel to a multiple of it */
function css(color: Rgb, step = 1): string {
  const [red, green, blue] = color.map((c) => Math.round(c / step) * step);
  return `rgb(${red} ${green} ${blue})`;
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
