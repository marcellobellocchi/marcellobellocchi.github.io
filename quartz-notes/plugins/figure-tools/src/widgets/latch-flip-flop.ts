// D latch and D flip-flop on the same signals: draw D (click or drag on its
// line) and compare the two outputs.
import { h, s } from "./_ui.js"

const SLOTS = 32
const PERIOD = 4 // slots per clock period: 2 low, then 2 high

export default function mount(root: HTMLElement) {
  const clk = Array.from({ length: SLOTS }, (_, k) => (k % PERIOD >= PERIOD / 2 ? 1 : 0))
  let d: number[] = Array.from({ length: SLOTS }, (_, k) => [3, 4, 5, 9, 10, 15, 16, 17, 18, 19, 25, 26].includes(k) ? 1 : 0)

  const box = h("div")
  const out = h("p", { class: "ft-note" })
  root.append(
    h("h3", { text: "Latch D e flip-flop D" }),
    h("p", { class: "ft-note", text: "Disegna D cliccando o trascinando sulla sua riga. Il latch è trasparente mentre CLK = 1 (zone ombreggiate) e copia D; il flip-flop guarda D solo sul fronte di salita del clock (linee tratteggiate), prendendo il valore che D ha appena prima." }),
    h("div", { class: "ft-row" }, [
      h("button", { class: "ft-btn", type: "button", text: "Casuale", onclick: () => ((d = d.map(() => (Math.random() < 0.45 ? 1 : 0))), draw()) }),
      h("button", { class: "ft-btn", type: "button", text: "D tutto a 0", onclick: () => ((d = d.map(() => 0)), draw()) }),
    ]),
    box,
    out,
  )

  function simulate() {
    const latch = []
    const ff = []
    let ql = 0
    let qf = 0
    for (let k = 0; k < SLOTS; k++) {
      if (clk[k]) ql = d[k]
      if (k > 0 && clk[k] && !clk[k - 1]) qf = d[k - 1]
      latch.push(ql)
      ff.push(qf)
    }
    return { latch, ff }
  }

  const x0 = 96
  const sw = 18
  const lanes: Record<string, number> = { CLK: 30, D: 90, "Q latch": 150, "Q flip-flop": 210 }
  const hgt = 30

  function wave(values: number[], y: number, color: string, width = 2.5) {
    let d0 = ""
    values.forEach((v, k) => {
      const x = x0 + k * sw
      const yy = y + (v ? 0 : hgt)
      d0 += k === 0 ? `M${x},${yy}` : ` L${x},${yy}`
      d0 += ` L${x + sw},${yy}`
    })
    return s("path", { d: d0, style: { fill: "none", stroke: color, strokeWidth: width, strokeLinejoin: "round" } })
  }

  let painting: number | null = null
  function slotAt(svg: SVGSVGElement, e: PointerEvent) {
    const pt = svg.createSVGPoint()
    pt.x = e.clientX
    pt.y = e.clientY
    const q = pt.matrixTransform(svg.getScreenCTM()!.inverse())
    const k = Math.floor((q.x - x0) / sw)
    return k >= 0 && k < SLOTS ? k : null
  }

  function draw() {
    const { latch, ff } = simulate()
    const W = x0 + SLOTS * sw + 10
    const svg = s("svg", { viewBox: `0 0 ${W} 260` })

    // windows where the latch is transparent, and rising edges
    for (let k = 0; k < SLOTS; k++) {
      if (clk[k] && (k === 0 || !clk[k - 1])) {
        svg.append(s("rect", { x: x0 + k * sw, y: 18, width: (PERIOD / 2) * sw, height: 230, style: { fill: "var(--ft-purple)", fillOpacity: 0.07 } }))
        svg.append(s("line", { x1: x0 + k * sw, y1: 18, x2: x0 + k * sw, y2: 248, style: { stroke: "var(--ft-blue)", strokeOpacity: 0.6, strokeWidth: 1.25, strokeDasharray: "4 4" } }))
      }
    }
    // slots where the two outputs differ
    for (let k = 0; k < SLOTS; k++)
      if (latch[k] !== ff[k]) svg.append(s("rect", { x: x0 + k * sw, y: lanes["Q latch"] - 6, width: sw, height: 102, style: { fill: "var(--ft-red)", fillOpacity: 0.1 } }))

    for (const [name, y] of Object.entries(lanes))
      svg.append(s("text", { x: 4, y: y + hgt / 2 + 5, "font-size": 13, "font-weight": 600, text: name, style: { fill: name === "D" ? "var(--ft-green)" : "currentColor" } }))

    svg.append(
      wave(clk, lanes.CLK, "var(--ft-gray)", 2),
      wave(d, lanes.D, "var(--ft-green)"),
      wave(latch, lanes["Q latch"], "var(--ft-purple)"),
      wave(ff, lanes["Q flip-flop"], "var(--ft-blue)"),
    )

    // the D lane can be painted
    const hit = s("rect", { x: x0, y: lanes.D - 12, width: SLOTS * sw, height: hgt + 24, class: "ft-handle", style: { fill: "transparent", cursor: "crosshair" } })
    hit.addEventListener("pointerdown", (e) => {
      const k = slotAt(svg, e)
      if (k === null) return
      hit.setPointerCapture(e.pointerId)
      painting = 1 - d[k]
      d[k] = painting
      draw()
    })
    svg.append(hit)
    box.replaceChildren(svg)

    const diff = latch.filter((v, k) => v !== ff[k]).length
    out.textContent = diff
      ? `Nelle zone rosse le due uscite sono diverse (${diff} intervalli su ${SLOTS}): sono i momenti in cui D cambia mentre CLK = 1, e il latch lo segue subito.`
      : "Ora le due uscite coincidono: D non cambia mai mentre CLK = 1. Prova a farlo cambiare dentro una zona ombreggiata."
  }

  // painting continues across redraws, so listen on the container
  box.addEventListener("pointermove", (e) => {
    if (painting === null || !e.buttons) return
    const svg = box.querySelector("svg")
    if (!svg) return
    const k = slotAt(svg, e)
    if (k === null || d[k] === painting) return
    d[k] = painting
    draw()
  })
  const stop = () => (painting = null)
  box.addEventListener("pointerup", stop)
  box.addEventListener("pointercancel", stop)

  draw()
}
