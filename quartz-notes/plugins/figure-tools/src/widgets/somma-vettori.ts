// Sum and difference of two vectors: drag the tips of u and v.
import { h, num, plane, seg, vec, type Point } from "./_ui.js"

type Op = "sum" | "diff"

export default function mount(root: HTMLElement) {
  let u: Point = [3, 1]
  let v: Point = [1, 2.5]
  let op = "sum" as Op

  root.append(
    h("h3", { text: "Somma di vettori" }),
    h("p", { class: "ft-note", text: "Trascina le punte di u e v. La somma è la diagonale del parallelogramma che hanno come lati; la differenza u − v va dalla punta di v alla punta di u." }),
    h("div", { class: "ft-row" }, [seg<Op>([["sum", "u + v"], ["diff", "u − v"]], op, (x) => ((op = x), draw()), "Operazione")]),
  )
  const p = plane(root, { range: 5 })
  const out = h("div", { class: "ft-out" })
  root.append(out)

  const blue = "var(--ft-blue)"
  const red = "var(--ft-red)"
  const purple = "var(--ft-purple)"

  function draw() {
    p.clear()
    if (op === "sum") {
      const w = [u[0] + v[0], u[1] + v[1]]
      p.polygon([[0, 0], u, w, v], purple, 0.08)
      p.arrow(u, w, red, { dashed: true, width: 1.5 })
      p.arrow(v, w, blue, { dashed: true, width: 1.5 })
      p.arrow([0, 0], w, purple, { label: "u + v" })
      out.innerHTML = `u = ${vec(u)}, v = ${vec(v)}<br><b>u + v</b> = (${fmt(u[0])} + ${fmt(v[0])}, ${fmt(u[1])} + ${fmt(v[1])}) = <b>${vec(w)}</b>`
    } else {
      const w = [u[0] - v[0], u[1] - v[1]]
      p.arrow(v, u, purple, { dashed: true, width: 1.5 })
      p.arrow([0, 0], w, purple, { label: "u − v" })
      out.innerHTML = `u = ${vec(u)}, v = ${vec(v)}<br><b>u − v</b> = (${fmt(u[0])} − ${fmt(v[0])}, ${fmt(u[1])} − ${fmt(v[1])}) = <b>${vec(w)}</b><br><span class="ft-note">la freccia tratteggiata, da v a u, è lo stesso vettore spostato</span>`
    }
    p.arrow([0, 0], u, blue, { label: "u" })
    p.arrow([0, 0], v, red, { label: "v" })
  }
  const fmt = (x: number) => (x < 0 ? `(${num(x)})` : num(x))

  p.handle(() => u, (q) => (u = q), blue, draw, "punta di u")
  p.handle(() => v, (q) => (v = q), red, draw, "punta di v")
  draw()
}
