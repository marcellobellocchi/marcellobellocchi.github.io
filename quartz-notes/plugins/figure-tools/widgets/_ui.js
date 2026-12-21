// Small helpers shared by the widgets: DOM and SVG elements, segmented
// buttons, and a cartesian plane with draggable vectors.

const SVGNS = "http://www.w3.org/2000/svg"

export function h(tag, attrs = {}, children = []) {
  const node = document.createElement(tag)
  setAttrs(node, attrs)
  for (const c of [].concat(children)) if (c != null && c !== false) node.append(c)
  return node
}

export function s(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVGNS, tag)
  setAttrs(node, attrs)
  for (const c of [].concat(children)) if (c != null && c !== false) node.append(c)
  return node
}

function setAttrs(node, attrs) {
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue
    if (k === "text") node.textContent = v
    else if (k === "html") node.innerHTML = v
    else if (k === "style" && typeof v === "object") Object.assign(node.style, v)
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v)
    else node.setAttribute(k, v === true ? "" : v)
  }
}

// a row of buttons where exactly one is pressed
export function seg(options, value, onChange, label) {
  const buttons = options.map(([v, text]) =>
    h("button", {
      class: "ft-btn",
      type: "button",
      "aria-pressed": String(v === value),
      text,
      onclick: (e) => {
        for (const b of buttons) b.setAttribute("aria-pressed", String(b === e.currentTarget))
        onChange(v)
      },
    }),
  )
  const group = h("span", { class: "ft-seg", role: "group", "aria-label": label ?? "" }, buttons)
  return group
}

// a button that toggles between 0 and 1
export function toggle(text, value, onChange) {
  const b = h("button", {
    class: "ft-btn",
    type: "button",
    "aria-pressed": String(!!value),
    onclick: () => {
      value = value ? 0 : 1
      b.setAttribute("aria-pressed", String(!!value))
      b.textContent = `${text} = ${value}`
      onChange(value)
    },
  })
  b.textContent = `${text} = ${value}`
  b.set = (v) => {
    value = v
    b.setAttribute("aria-pressed", String(!!value))
    b.textContent = `${text} = ${value}`
  }
  return b
}

// complement written with an overline, as in the notes; one bar per letter,
// so that A̅B̅ does not read as the complement of AB
export function lit(name, negated) {
  return negated ? `<span class="ft-not">${name}</span>` : name
}

// numbers in Italian style, without useless decimals
export function num(x, digits = 2) {
  if (Math.abs(x) < 1e-9) x = 0
  const r = Number(x.toFixed(digits))
  return String(r).replace(".", ",").replace("-", "−")
}

// with decimal commas the coordinates are separated by a semicolon
export function vec(v, digits = 2) {
  const [x, y] = [num(v[0], digits), num(v[1], digits)]
  return x.includes(",") || y.includes(",") ? `(${x}; ${y})` : `(${x}, ${y})`
}

// ---------- cartesian plane ----------

// A square plane from -range to range. draw() is called again after every
// drag; handles are points the reader can move with mouse or finger.
export function plane(root, { range = 5, step = 0.5, size = 440 } = {}) {
  const pad = 14
  const scale = (size - 2 * pad) / (2 * range)
  const X = (x) => pad + (x + range) * scale
  const Y = (y) => pad + (range - y) * scale

  const svg = s("svg", { viewBox: `0 0 ${size} ${size}`, role: "img", style: { maxWidth: `${size}px`, margin: "0 auto", overflow: "hidden" } })
  const defs = s("defs")
  svg.append(defs)

  const grid = s("g")
  for (let i = -range; i <= range; i++) {
    const strong = i === 0
    const style = { stroke: strong ? "var(--gray)" : "var(--lightgray)", strokeWidth: strong ? 1.5 : 1 }
    grid.append(s("line", { x1: X(i), y1: Y(-range), x2: X(i), y2: Y(range), style }))
    grid.append(s("line", { x1: X(-range), y1: Y(i), x2: X(range), y2: Y(i), style }))
    if (i !== 0 && i % 2 === 0) {
      grid.append(s("text", { x: X(i), y: Y(0) + 14, "text-anchor": "middle", "font-size": 10, style: { fill: "var(--gray)" }, text: String(i).replace("-", "−") }))
      grid.append(s("text", { x: X(0) - 6, y: Y(i) + 3.5, "text-anchor": "end", "font-size": 10, style: { fill: "var(--gray)" }, text: String(i).replace("-", "−") }))
    }
  }
  svg.append(grid)
  const layer = s("g")
  const handles = s("g")
  svg.append(layer, handles)
  root.append(svg)

  const markers = new Map()
  function marker(color) {
    if (markers.has(color)) return markers.get(color)
    const id = `ft-arrow-${Math.random().toString(36).slice(2, 8)}`
    defs.append(
      s("marker", { id, viewBox: "0 0 10 10", refX: 8.5, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" }, [
        s("path", { d: "M0,0 L10,5 L0,10 z", style: { fill: color } }),
      ]),
    )
    markers.set(color, id)
    return id
  }

  const api = {
    svg,
    X,
    Y,
    clear() {
      layer.replaceChildren()
    },
    arrow(from, to, color, { label, dashed, width = 2.5, labelOffset = [17, -14] } = {}) {
      if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 1e-9) {
        layer.append(s("circle", { cx: X(to[0]), cy: Y(to[1]), r: 3.5, style: { fill: color } }))
      } else {
        layer.append(
          s("line", {
            x1: X(from[0]),
            y1: Y(from[1]),
            x2: X(to[0]),
            y2: Y(to[1]),
            "marker-end": `url(#${marker(color)})`,
            style: { stroke: color, strokeWidth: width, strokeDasharray: dashed ? "5 4" : "none" },
          }),
        )
      }
      if (label) api.label(to, label, color, labelOffset)
    },
    line(a, b, color, { dashed = true, width = 1.5 } = {}) {
      layer.append(
        s("line", {
          x1: X(a[0]),
          y1: Y(a[1]),
          x2: X(b[0]),
          y2: Y(b[1]),
          style: { stroke: color, strokeWidth: width, strokeDasharray: dashed ? "5 4" : "none" },
        }),
      )
    },
    // the whole line through the origin with direction d
    through(d, color) {
      const n = Math.hypot(d[0], d[1])
      if (n < 1e-9) return
      const k = (range * 1.5) / n
      api.line([-d[0] * k, -d[1] * k], [d[0] * k, d[1] * k], color, { dashed: true, width: 1.25 })
    },
    polygon(points, color, opacity = 0.18) {
      layer.append(
        s("polygon", {
          points: points.map((p) => `${X(p[0])},${Y(p[1])}`).join(" "),
          style: { fill: color, fillOpacity: opacity, stroke: color, strokeOpacity: 0.6, strokeWidth: 1 },
        }),
      )
    },
    label(p, text, color, [dx, dy] = [17, -14]) {
      const x = Math.min(Math.max(X(p[0]) + dx, 10), size - 10)
      const y = Math.min(Math.max(Y(p[1]) + dy, 12), size - 6)
      layer.append(
        s("text", {
          x,
          y,
          "font-size": 13,
          "font-weight": 600,
          "text-anchor": dx < 0 ? "end" : "start",
          style: { fill: color, paintOrder: "stroke", stroke: "var(--light)", strokeWidth: 4, strokeLinejoin: "round" },
          text,
        }),
      )
    },
    raw(node) {
      layer.append(node)
    },
    // a draggable point; get() reads it, set(p) stores the new position
    handle(get, set, color, onChange, name) {
      const ring = s("circle", { r: 14, class: "ft-handle", tabindex: 0, role: "slider", "aria-label": name ?? "", style: { fill: color, fillOpacity: 0.18, stroke: color, strokeWidth: 1.5 } })
      handles.append(ring)
      const place = () => {
        const p = get()
        ring.setAttribute("cx", X(p[0]))
        ring.setAttribute("cy", Y(p[1]))
        ring.setAttribute("aria-valuetext", vec(p))
      }
      const toPlane = (e) => {
        const pt = svg.createSVGPoint()
        pt.x = e.clientX
        pt.y = e.clientY
        const q = pt.matrixTransform(svg.getScreenCTM().inverse())
        const snap = (v) => Math.min(range, Math.max(-range, Math.round(v / step) * step))
        return [snap((q.x - pad) / scale - range), snap(range - (q.y - pad) / scale)]
      }
      ring.addEventListener("pointerdown", (e) => {
        ring.setPointerCapture(e.pointerId)
        e.preventDefault()
      })
      ring.addEventListener("pointermove", (e) => {
        if (!ring.hasPointerCapture(e.pointerId)) return
        const p = toPlane(e)
        const old = get()
        if (p[0] === old[0] && p[1] === old[1]) return
        set(p)
        place()
        onChange()
      })
      ring.addEventListener("keydown", (e) => {
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key]
        if (!d) return
        e.preventDefault()
        const p = get()
        set([Math.min(range, Math.max(-range, p[0] + d[0])), Math.min(range, Math.max(-range, p[1] + d[1]))])
        place()
        onChange()
      })
      place()
      return { place }
    },
  }
  return api
}
