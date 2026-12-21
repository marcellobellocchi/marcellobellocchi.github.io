// Eigenvectors of a 2x2 matrix: drag v and watch A v. When they lie on the
// same line, v is an eigenvector.
import { h, num, plane, vec, type Point } from "./_ui.js"

export default function mount(root: HTMLElement) {
  let A = [2, 1, 1, 2] // a b ; c d
  let v: Point = [1, 0]

  const cells = A.map((x, i) =>
    h("input", {
      class: "ft-in",
      type: "number",
      step: "0.5",
      value: x,
      "aria-label": ["a", "b", "c", "d"][i],
      style: { width: "4.5rem" },
      oninput: (e: Event) => {
        const input = e.target as HTMLInputElement
        const n = parseFloat(input.value)
        input.setAttribute("aria-invalid", String(!Number.isFinite(n)))
        if (Number.isFinite(n)) {
          A[i] = n
          draw()
        }
      },
    }),
  )
  const matrix = h("span", { style: { display: "inline-grid", gridTemplateColumns: "auto auto", gap: "4px", padding: "2px 8px", borderLeft: "2px solid var(--gray)", borderRight: "2px solid var(--gray)" } }, cells)

  const presets: [string, number[]][] = [
    ["2 1 ; 1 2", [2, 1, 1, 2]],
    ["rotazione", [0, -1, 1, 0]],
    ["taglio", [1, 1, 0, 1]],
    ["riflessione", [1, 0, 0, -1]],
    ["3 1 ; 0 2", [3, 1, 0, 2]],
  ]

  root.append(
    h("h3", { text: "Autovalori e autovettori" }),
    h("p", { class: "ft-note", text: "Trascina v. In generale A v punta da un'altra parte; quando v e A v stanno sulla stessa retta, v è un autovettore e il rapporto tra le due frecce è l'autovalore. Le rette tratteggiate verdi sono gli autospazi." }),
    h("div", { class: "ft-row" }, [h("span", { class: "ft-label", text: "A =" }), matrix]),
    h(
      "div",
      { class: "ft-row" },
      presets.map(([name, m]) =>
        h("button", {
          class: "ft-btn",
          type: "button",
          text: name,
          onclick: () => {
            A = [...m]
            cells.forEach((c, i) => ((c.value = String(A[i])), c.setAttribute("aria-invalid", "false")))
            draw()
          },
        }),
      ),
    ),
  )
  const p = plane(root, { range: 5 })
  const out = h("div", { class: "ft-out" })
  root.append(out)

  const blue = "var(--ft-blue)"
  const red = "var(--ft-red)"
  const green = "var(--ft-green)"

  function eigen() {
    const [a, b, c, d] = A
    const tr = a + d
    const det = a * d - b * c
    const disc = tr * tr - 4 * det
    if (disc < -1e-9) return { tr, det, disc, list: [] }
    const r = Math.sqrt(Math.max(0, disc))
    const ls = r < 1e-9 ? [tr / 2] : [(tr + r) / 2, (tr - r) / 2]
    const list: { l: number; dir: Point | null }[] = []
    for (const l of ls) {
      if (Math.abs(b) > 1e-9) list.push({ l, dir: [b, l - a] })
      else if (Math.abs(c) > 1e-9) list.push({ l, dir: [l - d, c] })
      else if (Math.abs(a - d) < 1e-9) list.push({ l, dir: null }) // multiple of the identity
      else list.push({ l, dir: Math.abs(l - a) < 1e-9 ? [1, 0] : [0, 1] })
    }
    return { tr, det, disc, list }
  }

  function draw() {
    p.clear()
    const [a, b, c, d] = A
    const Av = [a * v[0] + b * v[1], c * v[0] + d * v[1]]
    const e = eigen()
    for (const { dir } of e.list) if (dir) p.through(dir, green)

    const nv = Math.hypot(...v)
    const cross = v[0] * Av[1] - v[1] * Av[0]
    const isEigen = nv > 1e-9 && Math.abs(cross) < 1e-9
    p.arrow([0, 0], Av, isEigen ? green : red, { label: "A v", width: 3 })
    p.arrow([0, 0], v, blue, { label: "v" })

    const lines = [`v = ${vec(v)}, &nbsp; <b>A v</b> = (${num(a)}·${num(v[0])} + ${num(b)}·${num(v[1])}, ${num(c)}·${num(v[0])} + ${num(d)}·${num(v[1])}) = <b>${vec(Av)}</b>`]
    if (nv < 1e-9) lines.push(`<span class="ft-note">v = 0 non è mai un autovettore: spostalo</span>`)
    else if (isEigen) {
      const l = (Av[0] * v[0] + Av[1] * v[1]) / (nv * nv)
      lines.push(`<span class="ft-ok">A v = ${num(l)} · v: v è un autovettore, con autovalore λ = ${num(l)}</span>`)
    } else lines.push(`<span class="ft-bad">A v non è un multiplo di v: v non è un autovettore</span>`)

    lines.push(`det(A − λI) = λ² − ${num(e.tr)} λ + ${num(e.det)}, &nbsp; Δ = ${num(e.disc)}`)
    if (!e.list.length) lines.push(`nessun autovalore reale: nessuna retta resta ferma (A ruota tutti i vettori)`)
    else
      lines.push(
        e.list
          .map(({ l, dir }) => `λ = <b>${num(l)}</b>` + (dir ? `, autospazio generato da ${vec(dir)}` : `, ogni vettore è un autovettore`))
          .join("<br>"),
      )
    out.innerHTML = lines.join("<br>")
  }

  p.handle(() => v, (q) => (v = q), blue, draw, "punta di v")
  draw()
}
