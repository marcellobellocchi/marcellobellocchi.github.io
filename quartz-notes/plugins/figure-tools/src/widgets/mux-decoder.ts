// Multiplexer 4:1 and decoder 2:4: set the select lines and the data, and
// follow which input reaches the output.
import { h, lit, s, toggle } from "./_ui.js"

export default function mount(root: HTMLElement) {
  const d = [0, 1, 1, 0]
  let s1 = 1
  let s0 = 0
  let a1 = 1
  let a0 = 0

  const muxBox = h("div")
  const muxOut = h("div", { class: "ft-out" })
  const decBox = h("div")
  const decOut = h("div", { class: "ft-out" })

  root.append(
    h("h3", { text: "Multiplexer 4:1" }),
    h("p", { class: "ft-note", text: "S₁S₀ scrive in binario il numero dell'ingresso che passa all'uscita. Cambia i selettori e i dati." }),
    h("div", { class: "ft-row" }, [
      h("span", { class: "ft-label", text: "selettori" }),
      toggle("S₁", s1, (v) => ((s1 = v), draw())),
      toggle("S₀", s0, (v) => ((s0 = v), draw())),
      h("span", { class: "ft-label", text: "dati" }),
      ...d.map((v, i) => toggle(`D${"₀₁₂₃"[i]}`, v, (x) => ((d[i] = x), draw()))),
    ]),
    muxBox,
    muxOut,
    h("h3", { text: "Decoder 2:4", style: { marginTop: "1.6rem" } }),
    h("p", { class: "ft-note", text: "Si accende una sola uscita, quella col numero scritto dagli ingressi: ogni uscita è un mintermine." }),
    h("div", { class: "ft-row" }, [toggle("A₁", a1, (v) => ((a1 = v), draw())), toggle("A₀", a0, (v) => ((a0 = v), draw()))]),
    decBox,
    decOut,
  )

  const wire = (v: number, on = true) => ({ stroke: !on ? "var(--lightgray)" : v ? "var(--ft-green)" : "var(--ft-gray)", strokeWidth: on ? 3 : 2 })

  function draw() {
    // ---- mux ----
    const sel = s1 * 2 + s0
    const y = d[sel]
    const ys = [40, 80, 120, 160]
    const mux = s("svg", { viewBox: "0 0 420 230", style: { maxWidth: "460px", margin: "0 auto" } })
    ys.forEach((yy, i) => {
      mux.append(
        s("text", { x: 40, y: yy + 5, "text-anchor": "end", "font-size": 14, text: `D${i} = ${d[i]}`, style: { fill: i === sel ? "currentColor" : "var(--gray)" } }),
        s("line", { x1: 48, y1: yy, x2: 170, y2: yy, style: wire(d[i], i === sel) }),
        s("text", { x: 182, y: yy + 5, "font-size": 12, style: { fill: "var(--gray)" }, text: i }),
      )
    })
    // the path inside the mux
    mux.append(s("path", { d: `M175,${ys[sel]} C215,${ys[sel]} 215,100 250,100`, style: { fill: "none", ...wire(y) } }))
    mux.append(
      s("path", { d: "M170,15 L250,45 L250,155 L170,185 Z", style: { fill: "none", stroke: "var(--ft-blue)", strokeWidth: 2 } }),
      s("line", { x1: 250, y1: 100, x2: 330, y2: 100, style: wire(y) }),
      s("text", { x: 340, y: 106, "font-size": 16, "font-weight": 700, text: `Y = ${y}`, style: { fill: y ? "var(--ft-green)" : "var(--gray)" } }),
      s("line", { x1: 200, y1: 225, x2: 200, y2: 174, style: wire(s1) }),
      s("line", { x1: 225, y1: 225, x2: 225, y2: 164, style: wire(s0) }),
      s("text", { x: 196, y: 222, "text-anchor": "end", "font-size": 12, text: `S₁=${s1}` }),
      s("text", { x: 230, y: 222, "font-size": 12, text: `S₀=${s0}` }),
    )
    muxBox.replaceChildren(mux)
    const terms = [0, 1, 2, 3].map((i) => {
      const t = `${lit("S₁", !(i >> 1))}${lit("S₀", !(i & 1))}D${"₀₁₂₃"[i]}`
      return i === sel ? `<b>${t}</b>` : `<span style="opacity:0.55">${t}</span>`
    })
    muxOut.innerHTML = `Y = ${terms.join(" + ")}<br>S₁S₀ = ${s1}${s0} = ${sel}: passa D${sel}, quindi <b>Y = ${y}</b>. Gli altri termini valgono 0 perché il loro prodotto di selettori è 0.`

    // ---- decoder ----
    const on = a1 * 2 + a0
    const dec = s("svg", { viewBox: "0 0 420 210", style: { maxWidth: "460px", margin: "0 auto" } })
    dec.append(
      s("text", { x: 40, y: 75, "text-anchor": "end", "font-size": 14, text: `A₁ = ${a1}` }),
      s("line", { x1: 48, y1: 70, x2: 150, y2: 70, style: wire(a1) }),
      s("text", { x: 40, y: 135, "text-anchor": "end", "font-size": 14, text: `A₀ = ${a0}` }),
      s("line", { x1: 48, y1: 130, x2: 150, y2: 130, style: wire(a0) }),
      s("rect", { x: 150, y: 20, width: 90, height: 170, style: { fill: "none", stroke: "var(--ft-purple)", strokeWidth: 2 } }),
      s("text", { x: 195, y: 110, "text-anchor": "middle", "font-size": 15, "font-weight": 600, text: "2:4", style: { fill: "var(--ft-purple)" } }),
    )
    for (let i = 3; i >= 0; i--) {
      const yy = 40 + (3 - i) * 43
      const v = i === on ? 1 : 0
      dec.append(
        s("line", { x1: 240, y1: yy, x2: 320, y2: yy, style: wire(v) }),
        s("text", { x: 330, y: yy + 5, "font-size": 14, "font-weight": v ? 700 : 400, text: `Y${i} = ${v}`, style: { fill: v ? "var(--ft-green)" : "var(--gray)" } }),
      )
    }
    decBox.replaceChildren(dec)
    const names = [0, 1, 2, 3].map((i) => {
      const t = `Y${i} = ${lit("A₁", !(i >> 1))}${lit("A₀", !(i & 1))}`
      return i === on ? `<b>${t}</b>` : t
    })
    decOut.innerHTML = `${names.join(", &nbsp; ")}<br>A₁A₀ = ${a1}${a0} = ${on}: si accende solo Y${on}`
  }
  draw()
}
