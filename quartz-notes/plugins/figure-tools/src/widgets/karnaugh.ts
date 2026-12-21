// K-map with 3 or 4 variables: click the cells (0, 1, X) and the minimal SOP
// or POS appears, with its groups drawn on the map.
import { h, s, seg } from "./_ui.js"
import { exprHTML, minimize, termHTML, cubeMinterms, type Mode } from "./_logic.js"

type Cell = 0 | 1 | "x"
// a stretch of rows or columns: first, last, open on the left/top, open on the right/bottom
type Run = [number, number, boolean, boolean]

const GRAY2 = [0, 1, 3, 2]
const COLORS = ["var(--ft-blue)", "var(--ft-red)", "var(--ft-green)", "var(--ft-purple)", "#c0822a", "#2a8f99", "#ad4d8a", "#6f7b2a"]

export default function mount(root: HTMLElement) {
  let n = 4
  let mode = "sop" as Mode
  // cell values by minterm: 0, 1 or "x"
  let f: Cell[] = new Array(16).fill(0)
  for (const m of [0, 2, 5, 7, 8, 10, 13, 15]) f[m] = 1

  const onesIn = h("input", { class: "ft-in", inputmode: "numeric", "aria-label": "mintermini a 1", style: { width: "13rem" }, oninput: fromText })
  const dcIn = h("input", { class: "ft-in", inputmode: "numeric", "aria-label": "don't care", style: { width: "9rem" }, oninput: fromText })

  root.append(
    h("h3", { text: "Mappa di Karnaugh" }),
    h("p", { class: "ft-note", text: "Clicca le caselle: 0 → 1 → X (don't care) → 0. Oppure scrivi i mintermini. I gruppi colorati sono quelli dell'espressione minima; usali per controllare la tua, non al posto dei passaggi." }),
    h("div", { class: "ft-row" }, [
      seg([[3, "3 variabili"], [4, "4 variabili"]], n, (v) => ((n = v), (f = f.slice(0, 1 << n).concat(new Array<Cell>(16).fill(0)).slice(0, 16)), sync(), draw()), "Variabili"),
      seg<Mode>([["sop", "SOP (gli 1)"], ["pos", "POS (gli 0)"]], mode, (v) => ((mode = v), draw()), "Forma"),
    ]),
    h("div", { class: "ft-row" }, [
      h("span", { class: "ft-label", text: "Σm" }),
      onesIn,
      h("span", { class: "ft-label", text: "d" }),
      dcIn,
    ]),
    h("div", { class: "ft-row" }, [
      h("button", { class: "ft-btn", type: "button", text: "Tutto a 0", onclick: () => ((f = new Array(16).fill(0)), sync(), draw()) }),
      h("button", {
        class: "ft-btn",
        type: "button",
        text: "Casuale",
        onclick: () => {
          f = f.map((_, m) => (m >= 1 << n ? 0 : Math.random() < 0.45 ? 1 : Math.random() < 0.12 ? "x" : 0))
          sync()
          draw()
        },
      }),
    ]),
  )
  const map = h("div")
  const out = h("div", { class: "ft-out" })
  root.append(map, out)

  function parse(text: string) {
    const N = 1 << n
    const list = text.split(/[^0-9]+/).filter(Boolean).map(Number)
    return list.every((m) => m < N) ? list : null
  }
  function fromText() {
    const ones = parse(onesIn.value)
    const dcs = parse(dcIn.value)
    onesIn.setAttribute("aria-invalid", String(!ones))
    dcIn.setAttribute("aria-invalid", String(!dcs))
    if (!ones || !dcs) return
    f = new Array(16).fill(0)
    for (const m of dcs) f[m] = "x"
    for (const m of ones) f[m] = 1
    draw()
  }
  function sync() {
    const N = 1 << n
    onesIn.value = [...Array(N).keys()].filter((m) => f[m] === 1).join(", ")
    dcIn.value = [...Array(N).keys()].filter((m) => f[m] === "x").join(", ")
    onesIn.setAttribute("aria-invalid", "false")
    dcIn.setAttribute("aria-invalid", "false")
  }

  function draw() {
    const N = 1 << n
    const cols = GRAY2 // A B
    const rows = n === 4 ? GRAY2 : [0, 1] // C D, or C
    const rowBits = n === 4 ? 2 : 1
    const cell = 64
    const x0 = 70
    const y0 = 52
    const W = x0 + cols.length * cell + 20
    const H = y0 + rows.length * cell + 16
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, style: { maxWidth: `${W * 1.15}px`, margin: "0 auto" } })

    const ones = [...Array(N).keys()].filter((m) => f[m] === 1)
    const dcs = [...Array(N).keys()].filter((m) => f[m] === "x")
    const { terms, primes } = minimize(n, ones, dcs, mode)

    // headers
    svg.append(s("text", { x: x0 - 8, y: y0 - 30, "text-anchor": "end", "font-size": 13, style: { fill: "var(--gray)" }, text: n === 4 ? "CD \\ AB" : "C \\ AB" }))
    cols.forEach((c, i) => svg.append(s("text", { x: x0 + i * cell + cell / 2, y: y0 - 12, "text-anchor": "middle", "font-size": 14, text: c.toString(2).padStart(2, "0") })))
    rows.forEach((r, j) => svg.append(s("text", { x: x0 - 12, y: y0 + j * cell + cell / 2 + 5, "text-anchor": "end", "font-size": 14, text: r.toString(2).padStart(rowBits, "0") })))

    // cells
    rows.forEach((r, j) =>
      cols.forEach((c, i) => {
        const m = (c << rowBits) | r
        const v = f[m]
        const x = x0 + i * cell
        const y = y0 + j * cell
        const g = s("g", {
          class: "ft-handle",
          tabindex: 0,
          role: "button",
          "aria-label": `mintermine ${m}, valore ${v === "x" ? "don't care" : v}`,
          style: { cursor: "pointer" },
        })
        const flip = () => {
          f[m] = f[m] === 0 ? 1 : f[m] === 1 ? "x" : 0
          sync()
          draw()
          map.querySelector<SVGGElement>(`[data-m="${m}"]`)?.focus()
        }
        g.dataset.m = String(m)
        g.addEventListener("click", flip)
        g.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            flip()
          }
        })
        g.append(
          s("rect", { x, y, width: cell, height: cell, style: { fill: "var(--light)", stroke: "var(--gray)", strokeWidth: 1 } }),
          s("text", { x: x + cell - 6, y: y + 14, "text-anchor": "end", "font-size": 10, style: { fill: "var(--gray)" }, text: m }),
          s("text", {
            x: x + cell / 2,
            y: y + cell / 2 + 8,
            "text-anchor": "middle",
            "font-size": 22,
            "font-weight": v === 0 ? 400 : 600,
            style: { fill: v === 0 ? "var(--gray)" : v === "x" ? "var(--ft-purple)" : "var(--dark)" },
            text: v === "x" ? "X" : v,
          }),
        )
        svg.append(g)
      }),
    )

    // groups: each one may wrap around the edges, so it is drawn piece by piece
    const runs = (positions: number[], len: number): Run[] => {
      if (positions.length === len) return [[0, len - 1, false, false]]
      const set = new Set(positions)
      const out: Run[] = []
      for (let i = 0; i < len; i++) {
        if (!set.has(i) || set.has((i - 1 + len) % len)) continue
        let k = i
        while (set.has((k + 1) % len) && (k + 1) % len !== i) k = (k + 1) % len
        if (k >= i) out.push([i, k, false, false])
        else out.push([i, len - 1, false, true], [0, k, true, false]) // wraps
      }
      return out
    }
    const clipId = `ft-kmap-clip-${Math.random().toString(36).slice(2, 8)}`
    svg.append(
      s("defs", {}, [
        s("clipPath", { id: clipId }, [s("rect", { x: x0 + 1, y: y0 + 1, width: cols.length * cell - 2, height: rows.length * cell - 2 })]),
      ]),
    )
    terms.forEach((t, gi) => {
      const cells = cubeMinterms(t)
      const colPos = cols.map((c, i) => [c, i]).filter(([c]) => cells.some((m) => m >> rowBits === c)).map(([, i]) => i)
      const rowPos = rows.map((r, j) => [r, j]).filter(([r]) => cells.some((m) => (m & ((1 << rowBits) - 1)) === r)).map(([, j]) => j)
      const color = COLORS[gi % COLORS.length]
      const inset = 5 + (gi % 4) * 3
      for (const [c1, c2, openL, openR] of runs(colPos, cols.length))
        for (const [r1, r2, openT, openB] of runs(rowPos, rows.length)) {
          // a side that continues on the other edge of the map is pushed out
          // of the map and cut by the clip, so the group looks open there
          const x = x0 + c1 * cell + (openL ? -40 : inset)
          const y = y0 + r1 * cell + (openT ? -40 : inset)
          const w = x0 + (c2 + 1) * cell + (openR ? 40 : -inset) - x
          const hh = y0 + (r2 + 1) * cell + (openB ? 40 : -inset) - y
          svg.append(
            s("rect", {
              x, y, width: w, height: hh, rx: 14,
              "clip-path": `url(#${clipId})`,
              style: { fill: color, fillOpacity: 0.1, stroke: color, strokeWidth: 2.5, pointerEvents: "none" },
            }),
          )
        }
    })
    map.replaceChildren(svg)

    const name = mode === "sop" ? "SOP minima" : "POS minima"
    const zeros = [...Array(N).keys()].filter((m) => f[m] === 0)
    const lines = [
      `f = Σm(${ones.join(", ") || "–"})${dcs.length ? ` + d(${dcs.join(", ")})` : ""} = ΠM(${zeros.join(", ") || "–"})${dcs.length ? ` · D(${dcs.join(", ")})` : ""}`,
      `${name}: <b class="ft-big">f = ${exprHTML(n, terms, mode)}</b>`,
    ]
    if (terms.length)
      lines.push(
        terms
          .map((t, gi) => `<span style="color:${COLORS[gi % COLORS.length]}">■</span> ${termHTML(n, t, mode)} copre ${cubeMinterms(t).sort((a, b) => a - b).join(", ")}`)
          .join("<br>"),
      )
    lines.push(`<span class="ft-note">${primes.length} implicanti primi in tutto, ${terms.length} usati</span>`)
    out.innerHTML = lines.join("<br>")
  }

  sync()
  draw()
}
