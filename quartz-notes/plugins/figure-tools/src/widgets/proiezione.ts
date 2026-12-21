// Orthogonal projection of v on the line spanned by s.
import { h, num, plane, s as svgEl, vec, type Point } from "./_ui.js"

export default function mount(root: HTMLElement) {
  let v: Point = [1, 3]
  let d: Point = [3, 1]

  root.append(
    h("h3", { text: "Proiezione su una retta" }),
    h("p", { class: "ft-note", text: "Trascina v e s. La proiezione di v sulla retta [s] è il multiplo di s più vicino a v: quello che resta, v − proj(v), è perpendicolare a s." }),
  )
  const p = plane(root, { range: 5 })
  const out = h("div", { class: "ft-out" })
  root.append(out)

  const blue = "var(--ft-blue)"
  const red = "var(--ft-red)"
  const green = "var(--ft-green)"
  const purple = "var(--ft-purple)"

  function draw() {
    p.clear()
    p.through(d, "var(--ft-gray)")
    const ss = d[0] * d[0] + d[1] * d[1]
    if (ss < 1e-9) {
      p.arrow([0, 0], v, blue, { label: "v" })
      out.innerHTML = `<span class="ft-bad">s = 0 non genera una retta: spostalo</span>`
      return
    }
    const vs = v[0] * d[0] + v[1] * d[1]
    const c = vs / ss
    const pr = [c * d[0], c * d[1]]
    const r = [v[0] - pr[0], v[1] - pr[1]]

    // right angle mark at the foot of the perpendicular
    const nr = Math.hypot(r[0], r[1])
    if (nr > 0.3 && Math.hypot(pr[0], pr[1]) > 0.3) {
      const k = 0.28
      const ud = [d[0] / Math.sqrt(ss), d[1] / Math.sqrt(ss)]
      const ur = [r[0] / nr, r[1] / nr]
      const back = Math.sign(c) || 1
      const a1 = [pr[0] - back * ud[0] * k, pr[1] - back * ud[1] * k]
      const a2 = [a1[0] + ur[0] * k, a1[1] + ur[1] * k]
      const a3 = [pr[0] + ur[0] * k, pr[1] + ur[1] * k]
      p.raw(svgEl("polyline", { points: [a1, a2, a3].map((q) => `${p.X(q[0])},${p.Y(q[1])}`).join(" "), style: { fill: "none", stroke: "var(--gray)", strokeWidth: 1.25 } }))
    }

    p.arrow(pr, v, red, { dashed: true, width: 2, label: "v − proj(v)", labelOffset: [10, 4] })
    p.arrow([0, 0], d, purple, { label: "s", labelOffset: [17, 20] })
    p.arrow([0, 0], pr, green, { label: "proj(v)", labelOffset: [-10, 22], width: 3 })
    p.arrow([0, 0], v, blue, { label: "v" })

    const check = r[0] * d[0] + r[1] * d[1]
    out.innerHTML =
      `v · s = ${num(vs)}, &nbsp; s · s = ${num(ss)}<br>` +
      `<b>proj(v)</b> = (v · s / s · s) s = ${num(c, 3)} · ${vec(d)} = <b>${vec(pr)}</b><br>` +
      `v − proj(v) = ${vec(r)}, &nbsp; (v − proj(v)) · s = ${num(check)} <span class="ft-ok">perpendicolare</span>`
  }

  p.handle(() => v, (q) => (v = q), blue, draw, "punta di v")
  p.handle(() => d, (q) => (d = q), purple, draw, "punta di s")
  draw()
}
