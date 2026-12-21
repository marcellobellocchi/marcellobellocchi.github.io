// Click an image in a note: it opens full screen, with zoom (wheel, pinch,
// double click, + and -) and pan (drag). Images listed in WIDGETS also get a
// "Prova" tab with an interactive version of the diagram, loaded on demand
// from static/plugins/figure-tools/<name>.js. A widget module exports
// default function mount(element) and may return a cleanup function.

// A script, not a module: Quartz inlines it in the page and does not accept
// import or export. So these declarations extend the global types directly.

// set by Quartz on every page
interface Window {
  quartzStaticUrl?: string
  addCleanup?: (fn: () => void) => void
}
interface DocumentEventMap {
  nav: CustomEvent
  render: CustomEvent
  prenav: CustomEvent
}

type Tab = "fig" | "try"
type WidgetModule = { default: (root: HTMLElement) => (() => void) | void }

// key: the image file name lowercased with everything but letters and digits removed
const WIDGETS: Record<string, string> = {
  computerarchitecturecampiieee754: "ieee754",
  computerarchitectureruotadelcomplementoadue: "complemento-a-due",
  computerarchitecturemappadikarnaugh: "karnaugh",
  computerarchitectureportelogiche: "porte-logiche",
  computerarchitecturemultiplexeredecoder: "mux-decoder",
  computerarchitectureromapunti: "rom",
  computerarchitecturelatcheflipflop: "latch-flip-flop",
  linearalgebrasommadivettori: "somma-vettori",
  linearalgebradeterminantecomearea: "determinante",
  linearalgebraproiezionesuunaretta: "proiezione",
  linearalgebraautovettori: "autovettori",
}

const MIN_SCALE = 1
const MAX_SCALE = 8

function widgetFor(img: HTMLImageElement): string | null {
  const src = decodeURIComponent(img.getAttribute("src") ?? "")
  const file = src.split("/").pop()!.replace(/\.[a-z0-9]+$/i, "")
  return WIDGETS[file.toLowerCase().replace(/[^a-z0-9]/g, "")] ?? null
}

// the caption is the italic line in the paragraph right after the image
function captionNode(img: HTMLImageElement): HTMLElement | null {
  const block = img.closest(".el-p") ?? img.closest("p")
  return block?.nextElementSibling?.querySelector<HTMLElement>(":scope > p > em:only-child, :scope > em:only-child") ?? null
}

// plain text for labels: the file name without extension (the caption may hold formulas)
function captionFor(img: HTMLImageElement): string {
  return (img.getAttribute("alt") ?? "").replace(/\.[a-z]+$/i, "")
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean | null | undefined> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "text") node.textContent = String(v)
    else if (v !== false && v != null) node.setAttribute(k, v === true ? "" : v)
  }
  for (const child of children) node.append(child)
  return node
}

// the caption as written under the image, formulas included
function captionBox(img: HTMLImageElement, fallback: string): HTMLDivElement {
  const box = el("div", { class: "ft-caption" })
  const em = captionNode(img)
  if (em) box.append(...[...em.childNodes].map((n) => n.cloneNode(true)))
  else box.textContent = fallback
  return box
}

function open(img: HTMLImageElement, startTab: Tab) {
  const widget = widgetFor(img)
  const caption = captionFor(img)
  const opener = document.activeElement

  // ---- layout ----
  const tabFig = el("button", { class: "ft-tab", type: "button", "aria-pressed": "true", text: "Figura" })
  const tabTry = widget ? el("button", { class: "ft-tab", type: "button", "aria-pressed": "false", text: "Prova" }) : null
  const zoomOut = el("button", { class: "ft-icon", type: "button", "aria-label": "Riduci", title: "Riduci (−)", text: "−" })
  const zoomReset = el("button", { class: "ft-icon ft-level", type: "button", "aria-label": "Dimensioni originali", title: "Dimensioni originali (0)", text: "100%" })
  const zoomIn = el("button", { class: "ft-icon", type: "button", "aria-label": "Ingrandisci", title: "Ingrandisci (+)", text: "+" })
  const close = el("button", { class: "ft-icon ft-close", type: "button", "aria-label": "Chiudi", title: "Chiudi (Esc)", text: "×" })
  const zoomGroup = el("div", { class: "ft-zoom" }, [zoomOut, zoomReset, zoomIn])

  const picture = el("img", { src: img.currentSrc || img.src, alt: img.alt ?? "", draggable: "false" })
  if (/\.svg($|\?)/i.test(picture.src)) picture.classList.add("ft-vector")
  const stage = el("div", { class: "ft-stage" }, [picture])
  const panel = el("div", { class: "ft-panel", hidden: true })

  const bar = el("div", { class: "ft-bar" }, [
    captionBox(img, caption),
    el("div", { class: "ft-tabs" }, tabTry ? [tabFig, tabTry] : []),
    zoomGroup,
    close,
  ])
  const overlay = el("div", { class: "ft-overlay", role: "dialog", "aria-modal": "true", "aria-label": caption }, [bar, stage, panel])
  document.body.append(overlay)
  document.documentElement.classList.add("ft-lock")
  requestAnimationFrame(() => overlay.classList.add("ft-open"))

  // ---- zoom and pan ----
  let scale = 1
  let tx = 0
  let ty = 0

  function apply(animate: boolean) {
    picture.style.transition = animate ? "transform 0.18s ease-out" : "none"
    picture.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`
    zoomReset.textContent = `${Math.round(scale * 100)}%`
    stage.classList.toggle("ft-zoomed", scale > 1)
  }

  // keep the point (px, py) of the stage where it is while the scale changes
  function zoomAt(next: number, px: number, py: number, animate: boolean) {
    next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next))
    const r = stage.getBoundingClientRect()
    const cx = px - r.left - r.width / 2
    const cy = py - r.top - r.height / 2
    tx = cx - (next / scale) * (cx - tx)
    ty = cy - (next / scale) * (cy - ty)
    scale = next
    if (scale === 1) tx = ty = 0
    clampPan()
    apply(animate)
  }

  // the picture may not leave the stage entirely
  function clampPan() {
    const r = stage.getBoundingClientRect()
    const w = picture.offsetWidth * scale
    const h = picture.offsetHeight * scale
    const mx = Math.max(0, (w - r.width) / 2 + r.width * 0.25)
    const my = Math.max(0, (h - r.height) / 2 + r.height * 0.25)
    tx = Math.min(mx, Math.max(-mx, tx))
    ty = Math.min(my, Math.max(-my, ty))
  }

  function center(): [number, number] {
    const r = stage.getBoundingClientRect()
    return [r.left + r.width / 2, r.top + r.height / 2]
  }

  zoomIn.addEventListener("click", () => zoomAt(scale * 1.5, ...center(), true))
  zoomOut.addEventListener("click", () => zoomAt(scale / 1.5, ...center(), true))
  zoomReset.addEventListener("click", () => zoomAt(1, ...center(), true))

  stage.addEventListener(
    "wheel",
    (e: WheelEvent) => {
      e.preventDefault()
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      zoomAt(scale * Math.exp(-dy * 0.0018), e.clientX, e.clientY, false)
    },
    { passive: false },
  )

  stage.addEventListener("dblclick", (e) => {
    zoomAt(scale > 1 ? 1 : 2.5, e.clientX, e.clientY, true)
  })

  // pointers: one drags, two pinch; a tap on the empty stage closes
  const pointers = new Map<number, { x: number; y: number }>()
  let moved = false
  let pinch: { d: number; scale: number } | null = null
  let lastTap = 0
  let tapTimer = 0

  stage.addEventListener("pointerdown", (e) => {
    stage.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    moved = false
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), scale }
    }
  })

  stage.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId)
    if (!prev) return
    const cur = { x: e.clientX, y: e.clientY }
    pointers.set(e.pointerId, cur)
    if (Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y) > 0) moved = true
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      zoomAt((pinch.scale * d) / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2, false)
    } else if (pointers.size === 1 && scale > 1) {
      tx += cur.x - prev.x
      ty += cur.y - prev.y
      clampPan()
      apply(false)
    }
  })

  function release(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return
    pointers.delete(e.pointerId)
    if (pointers.size < 2) pinch = null
    if (e.type !== "pointerup" || moved || pointers.size > 0) return
    // double tap on touch screens (dblclick does not fire there)
    if (e.pointerType === "touch") {
      const now = Date.now()
      if (now - lastTap < 300) {
        lastTap = 0
        clearTimeout(tapTimer)
        zoomAt(scale > 1 ? 1 : 2.5, e.clientX, e.clientY, true)
        return
      }
      lastTap = now
    }
    // a tap on the empty background closes; on touch, wait to see whether
    // it is the first half of a double tap
    if (e.target === stage && scale === 1) {
      if (e.pointerType === "touch") tapTimer = window.setTimeout(shut, 300)
      else shut()
    }
  }
  stage.addEventListener("pointerup", release)
  stage.addEventListener("pointercancel", release)

  // ---- tabs ----
  let unmount: (() => void) | null = null
  let loaded = false

  async function show(tab: Tab) {
    const onTry = tab === "try"
    tabFig.setAttribute("aria-pressed", String(!onTry))
    tabTry?.setAttribute("aria-pressed", String(onTry))
    stage.hidden = onTry
    panel.hidden = !onTry
    zoomGroup.hidden = onTry
    if (!onTry || loaded) return
    loaded = true
    panel.replaceChildren(el("p", { class: "ft-note", text: "Caricamento…" }))
    try {
      const base = window.quartzStaticUrl ?? new URL("static/", document.baseURI).href
      const mod: WidgetModule = await import(new URL(`plugins/figure-tools/${widget}.js`, base).href)
      const root = el("div", { class: "ft-w" })
      panel.replaceChildren(root)
      unmount = mod.default(root) ?? null
    } catch (err) {
      loaded = false
      panel.replaceChildren(el("p", { class: "ft-note", text: "Non è stato possibile caricare la versione interattiva." }))
      console.error(err)
    }
  }
  tabFig.addEventListener("click", () => show("fig"))
  tabTry?.addEventListener("click", () => show("try"))

  // ---- closing ----
  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault()
      shut()
    } else if (!stage.hidden && !(e.target as Element | null)?.closest?.("input, textarea, select")) {
      if (e.key === "+" || e.key === "=") zoomAt(scale * 1.5, ...center(), true)
      else if (e.key === "-") zoomAt(scale / 1.5, ...center(), true)
      else if (e.key === "0") zoomAt(1, ...center(), true)
    }
    // keep the focus inside the dialog
    if (e.key === "Tab") {
      const items = [...overlay.querySelectorAll<HTMLElement>("button, input, select, [tabindex]")].filter(
        (n) => !n.closest("[hidden]") && !(n as HTMLButtonElement).disabled,
      )
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
  }
  document.addEventListener("keydown", onKey)
  close.addEventListener("click", shut)
  const onResize = () => {
    clampPan()
    apply(false)
  }
  window.addEventListener("resize", onResize)

  let closed = false
  function shut() {
    if (closed) return
    closed = true
    document.removeEventListener("keydown", onKey)
    document.removeEventListener("prenav", shut)
    try {
      unmount?.()
    } catch {
      // a widget that fails to clean up must not keep the viewer open
    }
    window.removeEventListener("resize", onResize)
    clearTimeout(tapTimer)
    document.documentElement.classList.remove("ft-lock")
    overlay.classList.remove("ft-open")
    setTimeout(() => overlay.remove(), 160)
    if (opener instanceof HTMLElement && document.contains(opener)) opener.focus({ preventScroll: true })
  }
  document.addEventListener("prenav", shut)

  close.focus({ preventScroll: true })
  show(startTab === "try" && widget ? "try" : "fig")
}

function setup() {
  const images = document.querySelectorAll<HTMLImageElement>("article img")
  for (const img of images) {
    if (img.dataset.ftReady || img.closest(".popover, a, .ft-overlay")) continue
    img.dataset.ftReady = "1"
    img.classList.add("ft-zoomable")
    img.setAttribute("tabindex", "0")
    img.setAttribute("role", "button")
    const widget = widgetFor(img)
    img.setAttribute("aria-label", `Apri a schermo intero: ${captionFor(img)}`)

    const onClick = () => open(img, "fig")
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault()
        open(img, "fig")
      }
    }
    img.addEventListener("click", onClick)
    img.addEventListener("keydown", onKey)
    window.addCleanup?.(() => {
      img.removeEventListener("click", onClick)
      img.removeEventListener("keydown", onKey)
    })

    if (widget) {
      const button = el("button", { class: "ft-try", type: "button", text: "Versione interattiva" })
      const onTry = () => open(img, "try")
      button.addEventListener("click", onTry)
      img.after(button)
      window.addCleanup?.(() => {
        button.removeEventListener("click", onTry)
        button.remove()
        delete img.dataset.ftReady
      })
    }
  }
}

// The "pencil" filter of light mode: the diagrams look drawn by an unsteady
// hand (a small displacement) with a grainy line (a noise mask). The CSS uses
// it only once html.ft-drawn is set, so that it never points to a missing
// filter. It sits outside <body>, which Quartz replaces on every navigation.
function addPencil() {
  if (!document.getElementById("ft-pencil")) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    svg.setAttribute("aria-hidden", "true")
    svg.setAttribute("width", "0")
    svg.setAttribute("height", "0")
    svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden"
    svg.innerHTML =
      '<filter id="ft-pencil" x="-2%" y="-2%" width="104%" height="104%" color-interpolation-filters="sRGB">' +
      '<feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="3" result="w"/>' +
      '<feDisplacementMap in="SourceGraphic" in2="w" scale="3" xChannelSelector="R" yChannelSelector="G" result="d"/>' +
      '<feTurbulence type="fractalNoise" baseFrequency="0.6" numOctaves="2" seed="8" result="g"/>' +
      '<feColorMatrix in="g" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 2.2 0 0 0 -0.1" result="m"/>' +
      '<feComposite in="d" in2="m" operator="in"/></filter>'
    document.documentElement.append(svg)
  }
  document.documentElement.classList.add("ft-drawn")
}

addPencil()
document.addEventListener("nav", setup)
document.addEventListener("render", setup)
