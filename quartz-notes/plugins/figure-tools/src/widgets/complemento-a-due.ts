// The two's complement wheel: pick A and B, see the sum as steps around the
// wheel and as a column addition with carries, and when it overflows.
import { h, s, seg } from "./_ui.js"

type Op = "+" | "-"

export default function mount(root: HTMLElement) {
  let n = 4
  let a = 5
  let b = 4
  let op = "+" as Op

  const min = () => -(1 << (n - 1))
  const max = () => (1 << (n - 1)) - 1
  const bin = (v: number) => ((v + (1 << n)) % (1 << n)).toString(2).padStart(n, "0")

  const aIn: HTMLInputElement = h("input", { class: "ft-range", type: "range", "aria-label": "A", oninput: () => ((a = +aIn.value), draw()) })
  const bIn: HTMLInputElement = h("input", { class: "ft-range", type: "range", "aria-label": "B", oninput: () => ((b = +bIn.value), draw()) })
  const aOut = h("span", { class: "ft-label" })
  const bOut = h("span", { class: "ft-label" })

  root.append(
    h("h3", { text: "Ruota del complemento a due" }),
    h("p", { class: "ft-note", text: "Scegli A e B (anche cliccando un numero sulla ruota, che diventa A). Sommare B vuol dire fare B passi in senso orario; se l'arco attraversa la linea rossa tra il massimo e il minimo, c'è overflow." }),
    h("div", { class: "ft-row" }, [
      seg([[3, "3 bit"], [4, "4 bit"], [5, "5 bit"], [6, "6 bit"]], n, (v) => ((n = v), clamp(), draw()), "Bit"),
      seg<Op>([["+", "A + B"], ["-", "A − B"]], op, (v) => ((op = v), draw()), "Operazione"),
    ]),
    h("div", { class: "ft-row" }, [h("span", { class: "ft-label", text: "A" }), aIn, aOut, h("span", { class: "ft-label", text: "B" }), bIn, bOut]),
  )
  const wheel = h("div")
  const out = h("div", { class: "ft-out" })
  root.append(wheel, out)

  function clamp() {
    a = Math.min(max(), Math.max(min(), a))
    b = Math.min(max(), Math.max(min(), b))
  }

  function draw() {
    // −B of the minimum does not exist in n bits: in A − B, B starts one higher
    if (op === "-" && b === min()) b = min() + 1
    aIn.min = String(min())
    bIn.min = String(op === "-" ? min() + 1 : min())
    aIn.max = bIn.max = String(max())
    aIn.value = String(a)
    bIn.value = String(b)
    aOut.textContent = `${fmt(a)} = ${bin(a)}`
    bOut.textContent = `${fmt(b)} = ${bin(b)}`

    const N = 1 << n
    // A − B is computed as A + (−B): the second addend, as bits
    const addend = ((op === "+" ? b : (~b + 1)) % N + N) % N // bit pattern of the second addend
    const addSigned = addend >= N / 2 ? addend - N : addend
    const exact = op === "+" ? a + b : a - b
    const res = (((a + N) % N) + addend) % N
    const resSigned = res >= N / 2 ? res - N : res
    const overflow = exact > max() || exact < min()

    // ---- wheel ----
    const W = 520
    const cx = W / 2
    const cy = 250
    const R = 175
    const angle = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / N
    const pt = (i: number, r: number) => [cx + r * Math.cos(angle(i)), cy + r * Math.sin(angle(i))]
    const svg = s("svg", { viewBox: `0 0 ${W} 500`, style: { maxWidth: "520px", margin: "0 auto" } })
    svg.append(s("circle", { cx, cy, r: R, style: { fill: "none", stroke: "var(--lightgray)", strokeWidth: 2 } }))
    // the line between max and min
    const half = N / 2
    const mid = (angle(half - 1) + angle(half)) / 2
    svg.append(
      s("line", {
        x1: cx + (R - 30) * Math.cos(mid),
        y1: cy + (R - 30) * Math.sin(mid),
        x2: cx + (R + 34) * Math.cos(mid),
        y2: cy + (R + 34) * Math.sin(mid),
        style: { stroke: "var(--ft-red)", strokeWidth: 3 },
      }),
    )

    // the arc of the second addend, from A
    const steps = addSigned
    const ia = (a + N) % N
    if (steps !== 0) {
      const r = R - 42
      const [x1, y1] = pt(ia, r)
      const [x2, y2] = pt(ia + steps, r)
      const large = Math.abs(steps) > N / 2 ? 1 : 0
      const sweep = steps > 0 ? 1 : 0
      const color = overflow ? "var(--ft-red)" : "var(--ft-green)"
      svg.append(
        s("defs", {}, [
          s("marker", { id: "ft-cad-arrow", viewBox: "0 0 10 10", refX: 7, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto" }, [
            s("path", { d: "M0,0 L10,5 L0,10 z", style: { fill: color } }),
          ]),
        ]),
        s("path", { d: `M${x1},${y1} A${r},${r} 0 ${large} ${sweep} ${x2},${y2}`, "marker-end": "url(#ft-cad-arrow)", style: { fill: "none", stroke: color, strokeWidth: 4 } }),
      )
    }

    const small = n >= 5
    for (let i = 0; i < N; i++) {
      const v = i >= half ? i - N : i
      const [x, y] = pt(i, R)
      const isA = i === ia
      const isRes = i === res
      const g = s("g", { class: "ft-handle", style: { cursor: "pointer" }, role: "button", tabindex: 0, "aria-label": `A = ${v}` })
      const pick = () => ((a = v), draw())
      g.addEventListener("click", pick)
      g.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), pick()))
      const fill = isRes ? (overflow ? "var(--ft-red)" : "var(--ft-green)") : isA ? "var(--ft-blue)" : "var(--light)"
      g.append(
        s("circle", { cx: x, cy: y, r: small ? 9 : 15, style: { fill, stroke: i >= half ? "var(--ft-red)" : "var(--ft-blue)", strokeWidth: 1.5 } }),
        s("text", { x, y: y + (small ? 3.5 : 5), "text-anchor": "middle", "font-size": small ? 9 : 13, "font-weight": 600, style: { fill: isA || isRes ? "var(--light)" : "currentColor" }, text: fmt(v) }),
      )
      if (!small || n === 5) {
        const [bx, by] = pt(i, R + (small ? 24 : 36))
        g.append(s("text", { x: bx, y: by + 4, "text-anchor": "middle", "font-size": small ? 8.5 : 12, style: { fill: "var(--gray)" }, text: bin(v) }))
      }
      svg.append(g)
    }
    svg.append(
      s("text", { x: cx, y: cy - 6, "text-anchor": "middle", "font-size": 15, style: { fill: "var(--gray)" }, text: `${n} bit` }),
      s("text", { x: cx, y: cy + 16, "text-anchor": "middle", "font-size": 13, style: { fill: "var(--gray)" }, text: `da ${fmt(min())} a ${fmt(max())}` }),
    )
    wheel.replaceChildren(svg)

    // ---- column addition, as done by hand ----
    const A = bin(a)
    const B = addend.toString(2).padStart(n, "0")
    const R2 = res.toString(2).padStart(n, "0")
    // carry out of each column, from the MSB (index 0) to the LSB
    const carryOut = new Array(n).fill(0)
    let carry = 0
    for (let i = n - 1; i >= 0; i--) {
      carry = (+A[i] + +B[i] + carry) >> 1
      carryOut[i] = carry
    }
    const cout = carryOut[0]
    const cinMsb = n > 1 ? carryOut[1] : 0
    // n + 1 columns: the extra one on the left holds the final carry
    const row = (label: string, cells: string[]) => label.padEnd(10) + cells.join(" ")
    const carriesRow = [cout ? "1" : " ", ...carryOut.slice(1).map((c) => (c ? "1" : " ")), " "]
    const lines = []
    if (op === "-") lines.push(`A − B = A + (−B), &nbsp; −B = complemento a uno di ${bin(b)}, più 1 = ${B}`)
    lines.push(
      `<pre style="margin:0.3rem 0;font:inherit;line-height:1.45">` +
        [
          row("riporti", carriesRow),
          row("A", [" ", ...A]) + `    ${fmt(a)}`,
          row(op === "+" ? "B" : "−B", [" ", ...B]) + `    ${fmt(addSigned)}`,
          "─".repeat(10 + 2 * (n + 1)),
          row("", [cout ? "<s>1</s>" : " ", ...R2]) + `    ${fmt(resSigned)}`,
        ].join("\n") +
        `</pre>`,
    )
    const carries = `riporto entrante nel bit di segno ${cinMsb}, uscente ${cout}`
    if (overflow)
      lines.push(
        `<span class="ft-bad">overflow: il risultato vero ${fmt(exact)} non sta in ${n} bit (da ${fmt(min())} a ${fmt(max())}). ` +
          `Gli addendi hanno lo stesso segno e il risultato ha segno diverso (${carries}: sono diversi).</span>`,
      )
    else
      lines.push(
        `<span class="ft-ok">nessun overflow: ${fmt(a)} ${op === "+" ? "+" : "−"} ${b < 0 ? `(${fmt(b)})` : fmt(b)} = ${fmt(resSigned)}` +
          `${cout ? ", il riporto finale si butta" : ""} (${carries}: sono uguali)</span>`,
      )
    out.innerHTML = lines.join("<br>")
  }
  const fmt = (v: number) => String(v).replace("-", "−")

  draw()
}
