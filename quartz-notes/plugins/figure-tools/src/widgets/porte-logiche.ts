// The basic gates: switch A and B and every gate shows its output; the
// matching row of the truth table lights up.
import { h, s, toggle } from "./_ui.js"

type Gate = { name: string; f: (a: number, b: number) => number; one?: boolean; expr: string }

const GATES: Gate[] = [
  { name: "BUF", f: (a) => a, one: true, expr: "Y = A" },
  { name: "NOT", f: (a) => 1 - a, one: true, expr: 'Y = <span style="text-decoration:overline">A</span>' },
  { name: "AND", f: (a, b) => a & b, expr: "Y = AB" },
  { name: "OR", f: (a, b) => a | b, expr: "Y = A + B" },
  { name: "XOR", f: (a, b) => a ^ b, expr: "Y = A ⊕ B" },
  { name: "NAND", f: (a, b) => 1 - (a & b), expr: 'Y = <span style="text-decoration:overline">AB</span>' },
  { name: "NOR", f: (a, b) => 1 - (a | b), expr: 'Y = <span style="text-decoration:overline">A + B</span>' },
  { name: "XNOR", f: (a, b) => 1 - (a ^ b), expr: 'Y = <span style="text-decoration:overline">A ⊕ B</span>' },
]

// gate body between x = 30 and x = 80, inputs on the left, output on the right
function body(name: string) {
  const kind = ({ NAND: "AND", NOR: "OR", XNOR: "XOR" } as Record<string, string>)[name] ?? name
  const bubble = ["NOT", "NAND", "NOR", "XNOR"].includes(name)
  const parts: string[] = []
  if (kind === "AND") parts.push("M30,10 H55 A25,25 0 0 1 55,60 H30 Z")
  if (kind === "OR" || kind === "XOR") parts.push("M28,10 Q42,35 28,60 Q62,60 80,35 Q62,10 28,10 Z")
  if (kind === "XOR") parts.push("M20,10 Q34,35 20,60")
  if (kind === "BUF" || kind === "NOT") parts.push("M30,12 L72,35 L30,58 Z")
  const end = kind === "BUF" || kind === "NOT" ? 72 : 80
  return { parts, bubble, end }
}

export default function mount(root: HTMLElement) {
  let a = 0
  let b = 1
  const grid = h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: "0.6rem" } })
  const table = h("div", { class: "ft-out", style: { padding: "0" } })

  root.append(
    h("h3", { text: "Porte logiche" }),
    h("p", { class: "ft-note", text: "Cambia gli ingressi: i fili a 1 sono verdi, quelli a 0 grigi. NOT e BUF usano solo A." }),
    h("div", { class: "ft-row" }, [toggle("A", a, (v) => ((a = v), draw())), toggle("B", b, (v) => ((b = v), draw()))]),
    grid,
    table,
  )

  const wire = (v: number) => ({ stroke: v ? "var(--ft-green)" : "var(--ft-gray)", strokeWidth: v ? 3 : 2 })

  function draw() {
    grid.replaceChildren()
    for (const g of GATES) {
      const y = g.f(a, b)
      const { parts, bubble, end } = body(g.name)
      const out0 = end + (bubble ? 10 : 0)
      const svg = s("svg", { viewBox: "0 0 150 70", style: { maxWidth: "190px" } }, [
        ...(g.one
          ? [s("line", { x1: 4, y1: 35, x2: 30, y2: 35, style: wire(a) })]
          : [s("line", { x1: 4, y1: 22, x2: 34, y2: 22, style: wire(a) }), s("line", { x1: 4, y1: 48, x2: 34, y2: 48, style: wire(b) })]),
        s("line", { x1: out0, y1: 35, x2: 128, y2: 35, style: wire(y) }),
        ...parts.map((d, i) => s("path", { d, style: { fill: i === 0 ? "var(--light)" : "none", stroke: "var(--ft-blue)", strokeWidth: 2 } })),
        bubble && s("circle", { cx: end + 5, cy: 35, r: 5, style: { fill: "var(--light)", stroke: "var(--ft-blue)", strokeWidth: 2 } }),
        s("text", { x: 140, y: 40, "text-anchor": "middle", "font-size": 15, "font-weight": 700, style: { fill: y ? "var(--ft-green)" : "var(--gray)" }, text: y }),
      ])
      grid.append(
        h("div", { style: { border: "1px solid var(--lightgray)", padding: "0.5rem 0.6rem", background: "var(--light)" } }, [
          h("div", { class: "ft-label", style: { display: "flex", justifyContent: "space-between" } }, [h("span", { text: g.name }), h("span", { html: g.expr, style: { textTransform: "none" } })]),
          svg,
        ]),
      )
    }

    // truth table with the current row highlighted
    const head = ["A", "B", ...GATES.map((g) => g.name)]
    const rows = [0, 1, 2, 3].map((i) => {
      const ra = i >> 1
      const rb = i & 1
      const on = ra === a && rb === b
      return h(
        "tr",
        { style: on ? { background: "color-mix(in srgb, var(--ft-green) 18%, transparent)", fontWeight: 600 } : {} },
        [ra, rb, ...GATES.map((g) => g.f(ra, rb))].map((v) => h("td", { text: v, style: { padding: "0.25rem 0.5rem", textAlign: "center" } })),
      )
    })
    table.replaceChildren(
      h("table", { style: { width: "100%", borderCollapse: "collapse", margin: 0 } }, [
        h("thead", {}, [h("tr", {}, head.map((t) => h("th", { text: t, style: { padding: "0.35rem 0.5rem", textAlign: "center" } })))]),
        h("tbody", {}, rows),
      ]),
    )
  }
  draw()
}
