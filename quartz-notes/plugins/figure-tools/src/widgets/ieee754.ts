// IEEE 754 in single (32 bit) and half (16 bit) precision: type a number or
// a hex pattern, or click the bits; every field is explained.
import { h, seg } from "./_ui.js"

type Width = 32 | 16
type Format = { e: number; f: number; bias: number; name: string }
type Field = "s" | "e" | "f"

const FORMATS: Record<Width, Format> = {
  32: { e: 8, f: 23, bias: 127, name: "single" },
  16: { e: 5, f: 10, bias: 15, name: "half" },
}

// bits (as a BigInt-free array of 0/1, MSB first) <-> value
function decode(bits: number[], fmt: Format) {
  const { e: ne, f: nf, bias } = fmt
  const s = bits[0]
  const E = parseInt(bits.slice(1, 1 + ne).join(""), 2)
  const F = parseInt(bits.slice(1 + ne).join(""), 2)
  const maxE = (1 << ne) - 1
  let value
  let kind
  if (E === maxE) {
    kind = F === 0 ? "inf" : "nan"
    value = F === 0 ? (s ? -Infinity : Infinity) : NaN
  } else if (E === 0) {
    kind = F === 0 ? "zero" : "denormal"
    value = (s ? -1 : 1) * F * 2 ** (1 - bias - nf)
  } else {
    kind = "normal"
    value = (s ? -1 : 1) * (1 + F / 2 ** nf) * 2 ** (E - bias)
  }
  return { s, E, F, value, kind }
}

// round to nearest, ties to even, as the hardware does
function encode(x: number, fmt: Format): number[] {
  const { e: ne, f: nf, bias } = fmt
  const total = 1 + ne + nf
  const toBits = (s: number, E: number, F: number) => [s, ...E.toString(2).padStart(ne, "0"), ...F.toString(2).padStart(nf, "0")].map(Number)
  const s = x < 0 || Object.is(x, -0) ? 1 : 0
  const maxE = (1 << ne) - 1
  if (Number.isNaN(x)) return toBits(0, maxE, 1 << (nf - 1))
  const a = Math.abs(x)
  if (a === Infinity) return toBits(s, maxE, 0)
  if (a === 0) return toBits(s, 0, 0)
  if (total === 32) {
    const dv = new DataView(new ArrayBuffer(4))
    dv.setFloat32(0, x)
    return dv.getUint32(0).toString(2).padStart(32, "0").split("").map(Number)
  }
  const rne = (v: number) => {
    const r = Math.floor(v)
    const d = v - r
    return d > 0.5 || (d === 0.5 && r % 2 === 1) ? r + 1 : r
  }
  const emin = 1 - bias
  let e = Math.floor(Math.log2(a))
  if (2 ** e > a) e--
  if (2 ** (e + 1) <= a) e++
  if (e < emin) {
    // denormal (or zero): multiples of 2^(emin - nf); 2^nf rounds up to the smallest normal
    const F = rne(a / 2 ** (emin - nf))
    return F >= 1 << nf ? toBits(s, 1, F - (1 << nf)) : toBits(s, 0, F)
  }
  let F = rne((a / 2 ** e - 1) * 2 ** nf)
  if (F === 1 << nf) {
    F = 0
    e++
  }
  if (e + bias >= maxE) return toBits(s, maxE, 0) // overflow: infinity
  return toBits(s, e + bias, F)
}

const COLORS: Record<Field, string> = { s: "var(--ft-red)", e: "var(--ft-green)", f: "var(--ft-blue)" }

export default function mount(root: HTMLElement) {
  let width: Width = 32
  let bits = encode(-58.25, FORMATS[32])
  let typed: string | null = "-58,25" // what the reader typed, to show the rounding error

  const decIn = h("input", { class: "ft-in", inputmode: "decimal", "aria-label": "Numero decimale", style: { width: "11rem" } })
  const hexIn = h("input", { class: "ft-in", "aria-label": "Esadecimale", style: { width: "9rem" } })
  const bitRow = h("div", { class: "ft-bits" })
  const out = h("div", { class: "ft-out" })

  root.append(
    h("h3", { text: "IEEE 754" }),
    h("p", { class: "ft-note", text: "Scrivi un numero decimale (anche 2,5 o -0.1) o un esadecimale, oppure clicca i bit. Rosso il segno, verde l'esponente, blu la frazione. All'esame il formato è spesso half precision, a 16 bit." }),
    h("div", { class: "ft-row" }, [
      seg<Width>([[32, "32 bit (single)"], [16, "16 bit (half)"]], width, (w) => {
        width = w
        const v = (typed !== null ? parseDec(typed) : decode(bits, FORMATS[32 === w ? 16 : 32]).value) ?? 0
        bits = encode(v, FORMATS[w])
        render()
      }, "Formato"),
    ]),
    h("div", { class: "ft-row" }, [h("span", { class: "ft-label", text: "decimale" }), decIn, h("span", { class: "ft-label", text: "hex" }), hexIn]),
    bitRow,
    out,
  )

  function parseDec(text: string): number | undefined {
    const t = text.trim().toLowerCase().replace(/\s/g, "").replace("−", "-").replace(",", ".")
    if (/^[+-]?(inf|infinity|∞)$/.test(t)) return t.startsWith("-") ? -Infinity : Infinity
    if (t === "nan") return NaN
    if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(t)) return undefined
    return Number(t)
  }

  decIn.addEventListener("input", () => {
    const v = parseDec(decIn.value)
    decIn.setAttribute("aria-invalid", String(v === undefined))
    if (v === undefined) return
    typed = decIn.value
    bits = encode(v, FORMATS[width])
    render("dec")
  })
  hexIn.addEventListener("input", () => {
    const t = hexIn.value.trim().replace(/^0x/i, "").replace(/\s/g, "")
    const ok = new RegExp(`^[0-9a-fA-F]{1,${width / 4}}$`).test(t)
    hexIn.setAttribute("aria-invalid", String(!ok))
    if (!ok) return
    typed = null
    bits = parseInt(t, 16).toString(2).padStart(width, "0").split("").map(Number)
    render("hex")
  })

  function render(from?: "dec" | "hex") {
    const fmt = FORMATS[width]
    const { e: ne, bias } = fmt
    const d = decode(bits, fmt)
    const hex = "0x" + parseInt(bits.join(""), 2).toString(16).toUpperCase().padStart(width / 4, "0")

    if (from !== "dec") {
      decIn.value = Number.isNaN(d.value) ? "NaN" : String(d.value).replace("Infinity", "inf").replace(".", ",")
      decIn.setAttribute("aria-invalid", "false")
    }
    if (from !== "hex") {
      hexIn.value = hex
      hexIn.setAttribute("aria-invalid", "false")
    }

    // bits
    bitRow.replaceChildren()
    bits.forEach((b, i) => {
      const field: Field = i === 0 ? "s" : i <= ne ? "e" : "f"
      if (i === 1 || i === 1 + ne) bitRow.append(h("span", { class: "ft-gap" }))
      bitRow.append(
        h("button", {
          class: "ft-bit",
          type: "button",
          "aria-pressed": String(!!b),
          "aria-label": `bit ${width - 1 - i}`,
          style: { "--c": COLORS[field] },
          text: b,
          onclick: () => {
            bits[i] ^= 1
            typed = null
            render()
            bitRow.querySelectorAll<HTMLButtonElement>(".ft-bit")[i].focus()
          },
        }),
      )
    })

    // explanation
    const sBits = String(bits[0])
    const eBits = bits.slice(1, 1 + ne).join("")
    const fBits = bits.slice(1 + ne).join("")
    const fShort = fBits.replace(/0+$/, "")
    const color = (c: Field, t: string) => `<span style="color:${COLORS[c]}">${t}</span>`
    const lines = [
      `${color("s", sBits)} ${color("e", eBits)} ${color("f", fBits)} = <b>${hex}</b>`,
      `${color("s", "S")} = ${d.s}: segno ${d.s ? "negativo" : "positivo"}`,
    ]
    const val = fmtValue(d.value)
    if (d.kind === "normal") {
      const exp = d.E - bias
      lines.push(
        `${color("e", "E")} = ${eBits}₂ = ${d.E}, &nbsp; esponente vero = E − ${bias} = ${exp}`,
        `${color("f", "F")} = ${fShort || "0"}…, &nbsp; mantissa = 1,${fShort || "0"}₂`,
        `valore = ${d.s ? "−" : "+"}1,${fShort || "0"}₂ × 2^${exp}${plain(fShort, exp, d.s)} = <b class="ft-big">${val}</b>`,
      )
    } else if (d.kind === "zero") {
      lines.push(`E = 0 e F = 0: è lo zero (${d.s ? "−0" : "+0"}; i due zeri valgono lo stesso)`)
    } else if (d.kind === "denormal") {
      lines.push(
        `E = 0 e F ≠ 0: numero denormalizzato, senza l'1 implicito, con esponente fisso 1 − ${bias} = ${1 - bias}`,
        `valore = ${d.s ? "−" : "+"}0,${fBits.replace(/0+$/, "")}₂ × 2^${1 - bias} = <b class="ft-big">${val}</b>`,
      )
    } else if (d.kind === "inf") {
      lines.push(`E tutto a 1 e F = 0: <b>${d.s ? "−" : "+"}∞</b>`)
    } else {
      lines.push(`E tutto a 1 e F ≠ 0: <b>NaN</b> (not a number)`)
    }

    // what got lost when the typed number was stored
    if (typed !== null) {
      const want = parseDec(typed)
      if (want !== undefined && Number.isFinite(want)) {
        if (want !== d.value) {
          const kind = Math.abs(d.value) === Infinity ? "overflow: troppo grande, diventa ∞" : d.value === 0 && want !== 0 ? "underflow: troppo piccolo, diventa 0" : `non è rappresentabile esattamente: arrotondato al più vicino, errore ${fmtValue(Math.abs(d.value - want))}`
          lines.push(`<span class="ft-bad">${fmtValue(want)} ${kind}</span>`)
        } else lines.push(`<span class="ft-ok">${fmtValue(want)} è rappresentato esattamente</span>`)
      }
    }
    out.innerHTML = lines.join("<br>")
  }

  // 1,F × 2^exp written as a plain binary number, when it is short enough
  function plain(fShort: string, exp: number, s: number) {
    if (exp < -8 || exp > 24) return ""
    let digits = "1" + fShort
    let point = 1 + exp
    if (point <= 0) {
      digits = "0".repeat(1 - point) + digits
      point = 1
    }
    if (digits.length < point) digits = digits.padEnd(point, "0")
    const int = digits.slice(0, point)
    const frac = digits.slice(point)
    return ` = ${s ? "−" : ""}${int}${frac ? "," + frac : ""}₂`
  }

  function fmtValue(v: number) {
    if (Number.isNaN(v)) return "NaN"
    if (Math.abs(v) === Infinity) return v < 0 ? "−∞" : "+∞"
    const t = Math.abs(v) >= 1e-6 && Math.abs(v) < 1e15 ? String(v) : v.toExponential()
    return t.replace("-", "−").replace(".", ",")
  }

  render()
}
