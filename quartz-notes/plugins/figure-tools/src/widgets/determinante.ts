// The determinant as a signed area: drag the images of e1 and e2, which are
// the columns of T.
import { h, num, plane, type Point } from "./_ui.js"

export default function mount(root: HTMLElement) {
  let a: Point = [2, 1] // T e1, first column
  let b: Point = [1, 2] // T e2, second column

  root.append(
    h("h3", { text: "Determinante come area" }),
    h("p", { class: "ft-note", text: "Trascina T e₁ e T e₂, cioè le colonne di T. Il quadrato unitario diventa il parallelogramma colorato: la sua area è |det T|, il segno dice se l'orientamento resta lo stesso o si capovolge." }),
  )
  const p = plane(root, { range: 4 })
  const out = h("div", { class: "ft-out" })
  root.append(out)

  const blue = "var(--ft-blue)"
  const red = "var(--ft-red)"
  const green = "var(--ft-green)"
  const gray = "var(--ft-gray)"
  const purple = "var(--ft-purple)"

  function draw() {
    p.clear()
    const det = a[0] * b[1] - b[0] * a[1]
    p.polygon([[0, 0], [1, 0], [1, 1], [0, 1]], gray, 0.12)
    const color = Math.abs(det) < 1e-9 ? gray : det > 0 ? green : red
    p.polygon([[0, 0], a, [a[0] + b[0], a[1] + b[1]], b], color, 0.22)
    p.arrow([0, 0], a, blue, { label: "T e₁" })
    p.arrow([0, 0], b, purple, { label: "T e₂" })

    const m = `T = ( ${num(a[0])}  ${num(b[0])} ; ${num(a[1])}  ${num(b[1])} )`
    const calc = `det T = ${num(a[0])} · ${num(b[1])} − ${num(b[0])} · ${num(a[1])} = <b>${num(det)}</b>`
    let what: string
    if (Math.abs(det) < 1e-9) what = `<span class="ft-bad">area 0: le colonne sono dipendenti, il piano viene schiacciato su una retta (o su un punto) e T non è invertibile</span>`
    else if (det > 0) what = `<span class="ft-ok">area ${num(det)}, orientamento conservato: da T e₁ a T e₂ si gira in senso antiorario, come da e₁ a e₂</span>`
    else what = `<span class="ft-bad">area ${num(-det)}, orientamento invertito: da T e₁ a T e₂ si gira in senso orario</span>`
    out.innerHTML = `${m}<br>${calc}<br>${what}`
  }

  p.handle(() => a, (q) => (a = q), blue, draw, "T e1")
  p.handle(() => b, (q) => (b = q), purple, draw, "T e2")
  draw()
}
