import Fraction from "fraction.js";

export const toDeg = (rad: number) => (rad * 180) / Math.PI;
export const toRad = (deg: number) => deg * (Math.PI / 180);

export const range = (lo: number, hi: number) =>
  [...Array(hi - lo + 1)].map((_, i) => lo + i);
export const gcd = (a: number, b: number) => (b == 0 ? a : gcd(b, a % b));
export const lcm = (a: number, b: number) => (a / gcd(a, b)) * b;
export const lcmAll = (ns: number[]) => ns.reduce(lcm, 1);

export const fmt = (v: number) => {
  return (typeof v === "number" ? v : Number.parseFloat(v))
    .toFixed(6)
    .replace(/\.?0+$/gm, "");
};

/*
  Closest Fraction to self with denominator at most maxDenominator.

  > Fraction(3.141592653589793).limitDenominator(10)
  Fraction(22, 7)
  > Fraction(3.141592653589793).limitDenominator(100)
  Fraction(311, 99)
  > Fraction(4321, 8765).limitDenominator(10000)
  Fraction(4321, 8765)
*/
export const limitDenominator = (frac: Fraction, limit: number): Fraction => {
  // Algorithm notes: For any real number x, define a *best upper
  // approximation* to x to be a rational number p/q such that:
  //
  //   (1) p/q >= x, and
  //   (2) if p/q > r/s >= x then s > q, for any rational r/s.
  //
  // Define *best lower approximation* similarly.  Then it can be
  // proved that a rational number is a best upper or lower
  // approximation to x if, and only if, it is a convergent or
  // semiconvergent of the (unique shortest) continued fraction
  // associated to x.
  //
  // To find a best rational approximation with denominator <= M,
  // we find the best upper and lower approximations with
  // denominator <= M and take whichever of these is closer to x.
  // In the event of a tie, the bound with smaller denominator is
  // chosen.  If both denominators are equal (which can happen
  // only when maxDenominator === 1 and self is midway between
  // two integers) the lower bound - i.e., the floor of self, is
  // taken.

  if (limit < 1) {
    throw new Error("limit should be at least 1");
  }
  const limitN = BigInt(limit);
  if (frac["d"] < limitN) {
    return frac;
  }

  let p0 = 0n;
  let q0 = 1n;
  let p1 = 1n;
  let q1 = 0n;
  let n = frac["n"];
  let d = frac["d"];

  while (true) {
    const a = n / d;
    const q2 = q0 + a * q1;
    if (q2 > limitN) break;
    const _p0 = p1;
    const _q0 = q1;
    const _p1 = p0 + a * p1;
    const _q1 = q2;
    p0 = _p0;
    q0 = _q0;
    p1 = _p1;
    q1 = _q1;
    const _n = d;
    const _d = n - a * d;
    n = _n;
    d = _d;
  }

  const k = (limitN - q0) / q1;

  const bound1 = new Fraction(frac["s"] * (p0 + k * p1), q0 + k * q1);
  const bound2 = new Fraction(frac["s"] * p1, q1);

  if (
    bound2.sub(frac.valueOf()).abs().valueOf() <=
    bound1.sub(frac.valueOf()).abs().valueOf()
  ) {
  }
  return bound1;
};
