// Minimal sum of products (or product of sums) of a function of up to 4
// variables, by brute force: with so few variables every cube can be listed.
// A cube is { value, mask }: the bits in mask are the variables it drops.

import { lit } from "./_ui.js"

export type Cube = { value: number; mask: number }
export type Mode = "sop" | "pos"
type Prime = Cube & { cells: number[] }

export const VARS = ["A", "B", "C", "D"]

function cubeMinterms({ value, mask }: Cube): number[] {
  const out: number[] = []
  // all subsets of mask, added to value
  let sub = mask
  for (;;) {
    out.push(value | sub)
    if (sub === 0) break
    sub = (sub - 1) & mask
  }
  return out
}

const popcount = (x: number) => x.toString(2).replace(/0/g, "").length

// `target`: minterms that must be covered; `free`: minterms that may be (don't care)
function cover(n: number, target: Set<number>, free: Set<number>): { terms: Prime[]; primes: Prime[] } {
  const N = 1 << n
  const allowed = new Set([...target, ...free])
  if (target.size === 0) return { terms: [], primes: [] }

  const valid: Prime[] = []
  for (let mask = 0; mask < N; mask++)
    for (let value = 0; value < N; value++) {
      if (value & mask) continue
      const cells = cubeMinterms({ value, mask })
      if (cells.every((m) => allowed.has(m))) valid.push({ value, mask, cells })
    }
  const contains = (big: Prime, small: Prime) => (small.mask & big.mask) === small.mask && (small.value & ~big.mask) === big.value && big !== small
  const primes = valid.filter((c) => !valid.some((d) => d.mask !== c.mask && contains(d, c)) && c.cells.some((m) => target.has(m)))

  // exact cover of the target, fewest terms first, then fewest literals
  let best: { sel: Prime[]; cost: [number, number] } | null = null
  const cost = (sel: Prime[]): [number, number] => [sel.length, sel.reduce((k, c) => k + n - popcount(c.mask), 0)]
  const better = (a: [number, number], b?: [number, number]) => !b || a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])
  function search(left: Set<number>, chosen: Prime[]) {
    if (best && chosen.length > best.cost[0]) return
    if (left.size === 0) {
      const c = cost(chosen)
      if (better(c, best?.cost)) best = { sel: [...chosen], cost: c }
      return
    }
    const first = Math.min(...left)
    for (const p of primes) {
      if (!p.cells.includes(first)) continue
      const rest = new Set([...left].filter((m) => !p.cells.includes(m)))
      chosen.push(p)
      search(rest, chosen)
      chosen.pop()
    }
  }
  search(new Set(target), [])
  return { terms: best!.sel, primes }
}

// mode "sop": cover the ones; mode "pos": cover the zeros
export function minimize(n: number, ones: number[], dcs: number[], mode: Mode = "sop") {
  const N = 1 << n
  const on = new Set(ones)
  const dc = new Set(dcs)
  const zeros = new Set([...Array(N).keys()].filter((m) => !on.has(m) && !dc.has(m)))
  return mode === "sop" ? cover(n, on, dc) : cover(n, zeros, dc)
}

// a product (SOP) or a sum (POS) as HTML with overlines
export function termHTML(n: number, { value, mask }: Cube, mode: Mode = "sop"): string {
  const parts: string[] = []
  for (let i = 0; i < n; i++) {
    const bit = n - 1 - i
    if (mask & (1 << bit)) continue
    const one = (value >> bit) & 1
    parts.push(lit(VARS[i], mode === "sop" ? !one : !!one))
  }
  if (mode === "sop") return parts.length ? parts.join("") : "1"
  return parts.length ? (parts.length > 1 ? `(${parts.join(" + ")})` : parts[0]) : "0"
}

export function exprHTML(n: number, terms: Cube[], mode: Mode = "sop"): string {
  // fewest literals first, then in alphabetical order (A before B, A before Ā)
  terms = [...terms].sort((p, q) => popcount(q.mask) - popcount(p.mask) || q.value - p.value)
  if (mode === "sop") return terms.length ? terms.map((t) => termHTML(n, t, "sop")).join(" + ") : "0"
  return terms.length ? terms.map((t) => termHTML(n, t, "pos")).join("") : "1"
}

export { cubeMinterms }
