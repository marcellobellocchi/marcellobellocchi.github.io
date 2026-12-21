// ROM with dot notation: click the crossings to store 1s, set the address
// with A and B, and read the word. Each bitline is a function of A and B.
import { h, s, toggle } from "./_ui.js"
import { exprHTML, minimize } from "./_logic.js"

export default function mount(root: HTMLElement) {
  // dots[address][bit], bits X Y Z; as in the figure: X = AB, Y = A + B, Z = AB̄
  const dots = [
    [0, 0, 0],
    [0, 1, 0],
    [0, 1, 1],
    [1, 1, 0],
  ]
  let A = 1
  let B = 0
  const names = ["X", "Y", "Z"]

  const box = h("div")
  const out = h("div", { class: "ft-out" })
  root.append(
    h("h3", { text: "ROM 4 × 3 a punti" }),
    h("p", { class: "ft-note", text: "Clicca un incrocio per mettere o togliere un punto (cella a 1). A e B scelgono la riga che il decoder accende: in uscita c'è la parola di quella riga." }),
    h("div", { class: "ft-row" }, [toggle("A", A, (v) => ((A = v), draw())), toggle("B", B, (v) => ((B = v), draw()))]),
    box,
    out,
  )

  function draw() {
    const addr = A * 2 + B
    const xs = [250, 330, 410]
    const rowY = (r: number) => 60 + (3 - r) * 55 // address 3 on top
    const svg = s("svg", { viewBox: "0 0 470 330", style: { maxWidth: "520px", margin: "0 auto" } })

    svg.append(
      s("line", { x1: 10, y1: 120, x2: 60, y2: 120, style: { stroke: A ? "var(--ft-green)" : "var(--ft-gray)", strokeWidth: 2.5 } }),
      s("text", { x: 14, y: 112, "font-size": 13, text: `A=${A}` }),
      s("line", { x1: 10, y1: 180, x2: 60, y2: 180, style: { stroke: B ? "var(--ft-green)" : "var(--ft-gray)", strokeWidth: 2.5 } }),
      s("text", { x: 14, y: 172, "font-size": 13, text: `B=${B}` }),
      s("rect", { x: 60, y: 35, width: 70, height: 220, rx: 6, style: { fill: "none", stroke: "var(--ft-purple)", strokeWidth: 2 } }),
      s("text", { x: 95, y: 150, "text-anchor": "middle", "font-size": 15, "font-weight": 600, text: "2:4", style: { fill: "var(--ft-purple)" } }),
    )
    for (let r = 3; r >= 0; r--) {
      const y = rowY(r)
      const on = r === addr
      svg.append(
        s("line", { x1: 130, y1: y, x2: 450, y2: y, style: { stroke: on ? "var(--ft-blue)" : "color-mix(in srgb, var(--ft-blue) 40%, transparent)", strokeWidth: on ? 4 : 2 } }),
        s("text", { x: 138, y: y - 7, "font-size": 12, text: `AB = ${r.toString(2).padStart(2, "0")}`, style: { fill: on ? "var(--ft-blue)" : "var(--gray)" } }),
      )
    }
    xs.forEach((x, k) => {
      const v = dots[addr][k]
      svg.append(
        s("line", { x1: x, y1: 25, x2: x, y2: 285, style: { stroke: "var(--ft-green)", strokeWidth: 2 } }),
        s("text", { x, y: 18, "text-anchor": "middle", "font-size": 14, "font-weight": 600, text: names[k], style: { fill: "var(--ft-green)" } }),
        s("text", { x, y: 310, "text-anchor": "middle", "font-size": 17, "font-weight": 700, text: v, style: { fill: v ? "var(--ft-green)" : "var(--gray)" } }),
      )
    })
    // the crossings
    for (let r = 0; r < 4; r++)
      xs.forEach((x, k) => {
        const y = rowY(r)
        const on = dots[r][k]
        const g = s("g", { class: "ft-handle", role: "switch", tabindex: 0, "aria-checked": String(!!on), "aria-label": `riga ${r}, ${names[k]}`, style: { cursor: "pointer" } })
        const flip = () => {
          dots[r][k] ^= 1
          draw()
          box.querySelector<SVGGElement>(`[aria-label="riga ${r}, ${names[k]}"]`)?.focus()
        }
        g.addEventListener("click", flip)
        g.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), flip()))
        g.append(
          s("circle", { cx: x, cy: y, r: 16, style: { fill: "transparent" } }),
          on
            ? s("circle", { cx: x, cy: y, r: 7, style: { fill: r === addr ? "var(--ft-blue)" : "var(--ft-gray)" } })
            : s("circle", { cx: x, cy: y, r: 6, style: { fill: "none", stroke: "var(--lightgray)", strokeWidth: 1.5, strokeDasharray: "2 2" } }),
        )
        svg.append(g)
      })
    box.replaceChildren(svg)

    const word = dots[addr].join("")
    const funcs = names.map((n, k) => {
      const ones = [0, 1, 2, 3].filter((r) => dots[r][k])
      const { terms } = minimize(2, ones, [], "sop")
      return `${n} = Σm(${ones.join(", ") || "–"}) = <b>${exprHTML(2, terms, "sop")}</b>`
    })
    out.innerHTML = `indirizzo AB = ${A}${B}: si legge la riga ${addr}, <b class="ft-big">XYZ = ${word}</b><br>${funcs.join("<br>")}`
  }
  draw()
}
