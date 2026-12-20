import Fraction from "fraction.js";

export const toDeg = (rad: number) => (rad * 180) / Math.PI;
export const toRad = (deg: number) => deg * (Math.PI / 180);

export const range = (lo: number, hi: number) =>
  Array.from({ length: Math.max(0, Math.floor(hi) - Math.ceil(lo) + 1) }, (_, i) => Math.ceil(lo) + i);

export const gcd = (a: number, b: number): number => {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
};

export const lcm = (a: number, b: number): number => {
  if (a === 0 || b === 0) return 0;
  return (a / gcd(a, b)) * b;
};

export const lcmAll = (ns: number[]): number => ns.reduce(lcm, 1);

export const fmt = (v: number): string => {
  const value = typeof v === "number" ? v : Number.parseFloat(v);
  if (!Number.isFinite(value)) throw new Error(`cannot format non-finite number: ${v}`);
  return value.toFixed(6).replace(/\.?0+$/, "");
};

/**
 * Closest fraction to ``frac`` with denominator at most ``limit``.
 *
 * This is a port of Python's ``fractions.Fraction.limit_denominator``.  The
 * original TypeScript port computed both candidates but always returned the
 * upper one, which made envelope periods slightly wrong for some designs.
 */
export const limitDenominator = (frac: Fraction, limit: number): Fraction => {
  const limitN = BigInt(Math.trunc(limit));
  if (limitN < 1n) throw new Error("limit should be at least 1");
  if (frac.d <= limitN) return frac;

  let p0 = 0n;
  let q0 = 1n;
  let p1 = 1n;
  let q1 = 0n;
  let n = frac.n;
  let d = frac.d;

  while (true) {
    const a = n / d;
    const q2 = q0 + a * q1;
    if (q2 > limitN) break;
    [p0, q0, p1, q1] = [p1, q1, p0 + a * p1, q2];
    [n, d] = [d, n - a * d];
  }

  const k = (limitN - q0) / q1;
  const bound1 = new Fraction(frac.s * (p0 + k * p1), q0 + k * q1);
  const bound2 = new Fraction(frac.s * p1, q1);

  return bound2.sub(frac).abs().lte(bound1.sub(frac).abs()) ? bound2 : bound1;
};
