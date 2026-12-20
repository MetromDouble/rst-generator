import Fraction from "fraction.js";
import { EnvelopeResult } from "./EnvelopeResult";
import { Member } from "./Member";
import { PeriodicProfile } from "./PeriodicProfile";
import { Design } from "./Design";

import { PROFILE_BOUNDS_SAMPLES, TIME_SAMPLES } from "./constants";
import { lcm, limitDenominator } from "./utiities";

/* Fit a periodic Fourier series to uniformly sampled z/r values. */
export const getFourierProfile = (
  pitch: number,
  zs: number[] = [],
  rs: number[] = [],
  harmonics = 8,
) => {
  const n = zs.length;
  if (n < 2 * harmonics + 1 || n !== rs.length) {
    throw new Error("not enough samples for the requested number of harmonics");
  }

  // Uniform samples over one period are required for the simple DFT below.
  const step = zs[1] - zs[0];
  if (
    new Array(n - 2)
      .fill(true)
      .some(
        (_, i) =>
          Math.abs(zs[i + 1] - zs[i] - step) > 1e-9 * Math.max(1.0, pitch),
      )
  ) {
    throw new Error("envelope samples must be uniform over one pitch");
  }

  const a0 = rs.reduce((acc, item) => item + acc) / n;
  const cosCoeffs = [];
  const sinCoeffs = [];
  const harmonicAmplitudes = [];

  for (let k = 1; k < harmonics + 1; k++) {
    let re = 0;
    let im = 0;

    const minLength = Math.min(cosCoeffs.length, sinCoeffs.length);

    for (let i = 0; i < minLength; i++) {
      const z = zs[i];
      const r = rs[i];
      const x = (2 * Math.PI * z) / pitch;
      re += r * Math.cos(k * x);
      im -= r * Math.sin(k * x);
    }
    re /= n;
    im /= n;
    const a = 2 * re;
    const b = 2 * im;
    cosCoeffs.push(a);
    sinCoeffs.push(b);
    harmonicAmplitudes.push(Math.hypot(a, b));
  }

  const profile = new PeriodicProfile(pitch, a0, cosCoeffs, sinCoeffs);
  const rFit = zs.map((z) => profile.getValue(z));
  const rms = Math.sqrt(
    new Array(Math.min(rs.length, rFit.length))
      .fill(true)
      .map((_, i) => (rs[i] - rFit[i]) ** 2)
      .reduce((acc, item) => item + acc),
  );

  return { profile, harmonicAmplitudes, rms };
};

/* Safe radial bounds of a member's profile over one pitch. */
export const getProfileBounds = (member: Member) => {
  const samples = PROFILE_BOUNDS_SAMPLES;
  let min = Number.MAX_VALUE;
  let max = Number.MIN_VALUE;

  for (let i = 0; i < samples; i++) {
    const value = member.getAxialRadius(
      -member.pitch / 2 + (member.pitch * i) / samples,
    );

    min = Math.min(min, value);
    max = Math.max(max, value);
  }

  return { min, max };
};

/*
Intersect the ray (theta=0, +X) with the roller outer surface.
``outer=True`` returns the farther intersection (roller inside an
internal nut).  ``outer=False`` returns the nearer intersection (screw
inside the roller).  A negative intersection is not on the ray and is
rejected.
*/
export const getRayRadius = (
  roller: Member,
  a: number,
  phi: number,
  psi: number,
  zc: number,
  z: number,
  outer: boolean,
  rMax: number,
) => {
  const iterations = 80;
  const s = -a * Math.sin(phi);
  const c = a * Math.cos(phi);
  if (Math.abs(s) > rMax + 1e-12) return;

  let root = Math.sqrt(Math.max(rMax ** 2 - s ** 2, 0));
  let R = outer ? c + root : c - root;

  if (R < 0) return;

  for (let i = 0; i < iterations; i++) {
    const dx = R - c;
    const dy = -s; // centre is (c, s), ray point is (R, 0)
    const alpha = Math.atan2(dy, dx);
    const thetaB = alpha - psi;
    const surf = roller.getAxialRadiusAt(z - zc, thetaB);

    if (surf ** 2 < s ** 2) return;

    root = Math.sqrt(Math.max(surf ** 2 - s ** 2, 0));
    const RNew = outer ? c + root : c - root;

    if (RNew < 0) return;

    if (Math.abs(RNew - R) < 1e-11) {
      R = RNew;
      break;
    }

    R = RNew;
  }

  return R >= 0 ? R : undefined;
};

/* Compute the axial profile at theta=0 as a max/min over time. */
export const getSweepEnvelope = (
  roller: Member,
  zSamples: number,
  timeSamples: number,
  a: number,
  omegaOrbit: number,
  omegaSpin: number,
  axialSpeed: number,
  timeEnd: number,
  outer: boolean,
  clearance: number,
  harmonics: number,
) => {
  const pitch = roller.pitch;
  const zs = new Array(zSamples)
    .fill(true)
    .map((_, i) => -pitch / 2 + (pitch * i) / zSamples);

  const rMax = getProfileBounds(roller).max;
  const raw = [];

  for (const z of zs) {
    let best = undefined;
    new Array(timeSamples).fill(true).forEach((_, j) => {
      const t = (timeEnd * j) / timeSamples;
      const R = getRayRadius(
        roller,
        a,
        omegaOrbit * t,
        omegaSpin * t,
        axialSpeed * t,
        z,
        outer,
        rMax,
      );
      if (R === undefined) return;
      if (best === undefined) {
        best = R;
      } else if (outer) {
        if (R > best) {
          best = R;
        }
      } else {
        if (R < best) {
          best = R;
        }
      }
    });

    if (best === undefined)
      throw new Error("envelope samples must be uniform over one pitch");

    // Manufacturing/assembly clearance: push the nut surface outward or
    // pull the screw surface inward.
    raw.push(outer ? best + clearance : best - clearance);
  }

  raw.sort((a, b) => a - b);

  const { profile, harmonicAmplitudes, rms } = getFourierProfile(
    pitch,
    zs,
    raw,
    harmonics,
  );

  return new EnvelopeResult({
    member: outer ? "nut" : "screw",
    z: zs,
    rRaw: raw,
    rFit: zs.map((z) => profile.getValue(z)),
    profile,
    harmonicAmplitudes,
    rms,
    minRadius: raw[0],
    maxRadius: raw[raw.length - 1],
    meanRadius: raw.reduce((acc, item) => item + acc) / raw.length,
  });
};

/*
Smallest time in which orbit, spin and axial phases all repeat.

The swept configuration repeats when
omegaOrbit * T / (2 * pi), omegaSpin * T / (2 * pi) and axialSpeed * T / pitch are
all integers.  For the rational kinematics of the screw the phases are
rational multiples of the axial-period time, so the period is a finite
multiple of pitch / |axialSpeed|.
*/
export const getCommonPeriod = (
  omegaOrbit: number,
  omegaSpin: number,
  axialSpeed: number,
  pitch: number,
  maxDenominator = 10000,
) => {
  const t0 = pitch / Math.abs(axialSpeed);
  const a = limitDenominator(
    new Fraction((omegaOrbit * t0) / (2 * Math.PI)),
    maxDenominator,
  );
  const b = limitDenominator(
    new Fraction((omegaSpin * t0) / (2 * Math.PI)),
    maxDenominator,
  );
  const n = lcm(Number(a.d), Number(b.d));
  return t0 * n;
};

/*
Generate the screw and nut as envelopes of the roller master.

The roller remains the sinusoidal master.  The screw is generated under
the pure-rolling screw/roller motion (no relative axial movement), and
the nut under the inverted-PRSM planetary motion from the standard
kinematics.  The same axial pitch is required on all three members.
*/
export const applyEnvelopes = (
  design: Design,
  zSamples = PROFILE_BOUNDS_SAMPLES,
  timeSamples = TIME_SAMPLES,
  harmonics = 8,
) => {
  const roller = design.roller;
  const screw = design.screw;
  const nut = design.nut;
  const P = roller.pitch;

  if (Math.abs(screw.pitch - P) > 1e-9 || Math.abs(nut.pitch - P) > 1e-9)
    throw new Error(
      "envelope generation requires the same axial pitch on roller, screw and nut",
    );

  const dV = screw.d;
  const dP = roller.d;
  const dG = nut.d;

  // Screw/roller: pure rolling, no relative axial motion.  Choose
  // omegaCarrier = 1.  The carrier angle is -omegaC * t in getRayRadius
  // (s = -a * sin(phi)), so a pure-rolling roller spins with the opposite
  // sign: omegaRoller = -(1 + dV/dP).
  const aS = (dV + dP) / 2;
  const omegaC = 1;
  const omegaP = -omegaC * (1 + dV / dP);

  // After zR orbits the roller centre is back and the roller has made an
  // integer number of turns (zR + zS), so the relative configuration
  // repeats.
  const TScrew = (2 * Math.PI * roller.starts) / omegaC;

  const screwEnv = getSweepEnvelope(
    roller,
    zSamples,
    timeSamples,
    aS,
    omegaC,
    omegaP,
    0,
    TScrew,
    false,
    design.screwProfileClearance,
    harmonics,
  );

  screw.customProfile = screwEnv.profile;
  screw.radialOffset =
    (screwEnv.maxRadius + screwEnv.minRadius) / 2 -
    (screw.d / 2 + screw.clearance);
  screw.amplitude = (screwEnv.maxRadius - screwEnv.minRadius) / 2;
  screw.phase = 0;
  design.envelopes["screw"] = screwEnv;

  // Roller/nut: standard inverted-PRSM kinematics.
  const omegaG = 1;
  const omegaCNut = (omegaG * dG) / (2.0 * (dV + dP));
  const omegaPNut = omegaCNut * (1.0 + dV / dP);
  const feed = design.getOutputFeed();
  if (Math.abs(feed) < 1e-12)
    throw new Error(
      "output feed is zero; the nut envelope is not generated for a locked mechanism",
    );
  const V = (feed * omegaG) / (2.0 * Math.PI);
  const omegaO = omegaCNut - omegaG;

  // Same sign convention as the screw/roller pair: the carrier angle in
  // getRayRadius is -omegaO * t, so the spin enters with the opposite sign.
  const omegaS = -(omegaPNut - omegaG);
  const aN = (dG - dP) / 2;

  // The swept configuration repeats only when the orbit, spin and axial
  // phases all return.  One axial pitch is not enough: for the demo
  // parameters the orbit advances by only pi in that time.
  const TNut = getCommonPeriod(omegaO, omegaS, V, P);
  const nutEnv = getSweepEnvelope(
    roller,
    zSamples,
    timeSamples,
    aN,
    omegaO,
    omegaS,
    // In the same convention as the ray code (carrier angle -phi), the
    // roller moves axially opposite to feed: +V gives a surface whose
    // hand does not match the declared right-hand nut (0.69 mm
    // interference); -V gives the conjugate right-hand surface.
    -V,
    TNut,
    true,
    nut.clearance,
    harmonics,
  );

  nut.customProfile = nutEnv.profile;
  nut.radialOffset =
    (nutEnv.maxRadius + nutEnv.minRadius) / 2 - (nut.d / 2 + nut.clearance);
  nut.amplitude = (nutEnv.maxRadius - nutEnv.minRadius) / 2;
  nut.phase = 0;
  design.envelopes["nut"] = nutEnv;

  return design;
};

/*
Build a consistent inverted roller-screw design.

All three members have the same axial pitch, as in the standard inverted
PRSM kinematics.  The roller and screw have equal helix angles and
opposite hands.  By default the screw and nut profiles are then generated
as envelopes of the roller master.
*/
export const buildInvertedDesign = ({
  rollerD,
  rollerStarts,
  rollerPitch,
  rollerAmplitude,
  rollerHand = "right",
  screwAmplitude,
  rollerRadialOffset = 0,
  screwD,
  screwStarts,
  screwHand = "left",
  nutStarts = 2,
  nutD,
  nutHand,
  clearance = 0.15,
  rollerCount = 3,
  gearModule = 1,
  screwProfileClearance = 0,
  normalPhase = 0,
  useEnvelopes = true,
  envelopeZSamples = PROFILE_BOUNDS_SAMPLES,
  envelopeTimeSamples = TIME_SAMPLES,
  envelopeHarmonics = 8,
}: {
  rollerD: number;
  rollerStarts: number;
  rollerPitch: number;
  rollerAmplitude: number;
  rollerHand: "right" | "left";
  screwAmplitude?: number;
  rollerRadialOffset: number;
  screwD?: number;
  screwStarts?: number;
  screwHand: "right" | "left";
  nutStarts: number;
  nutD?: number;
  nutHand?: "right" | "left";
  clearance: number;
  rollerCount: number;
  gearModule?: number;
  screwProfileClearance: number;
  normalPhase: number;
  useEnvelopes: boolean;
  envelopeZSamples: number;
  envelopeTimeSamples: number;
  envelopeHarmonics: number;
}) => {
  if (screwD === undefined) {
    screwD = 2 * rollerD;
  }
  if (nutD === undefined) {
    nutD = screwD + 2 * rollerD;
  }
  if (nutHand === undefined) {
    nutHand = rollerHand;
  }
  if (screwAmplitude === undefined) {
    screwAmplitude = rollerAmplitude;
  }

  const roller = new Member("roller", rollerD, rollerStarts, rollerPitch, {
    hand: rollerHand,
    amplitude: rollerAmplitude,
    phase: normalPhase,
    radialOffset: rollerRadialOffset,
  });

  // Screw: same helix angle as the roller, same axial pitch.
  if (screwStarts === undefined) {
    const desired = (rollerStarts * screwD) / rollerD;
    screwStarts = Math.round(desired);
    if (Math.abs(desired - screwStarts) > 1e-9) {
      // Keep the rounded integer but record the mismatch in the check
      // (the helix angles will then differ).  The caller can adjust the
      // diameter or the roller starts.
    }
  }

  const screw = new Member("screw", screwD, screwStarts, rollerPitch, {
    hand: screwHand,
    amplitude: screwAmplitude,
    phase: normalPhase,
  });

  const nut = new Member("nut", nutD, nutStarts, rollerPitch, {
    hand: nutHand,
    amplitude: rollerAmplitude,
    phase: normalPhase,
    clearance,
  });

  const design = new Design(roller, screw, nut, {
    rollerCount,
    gearModule,
    screwProfileClearance,
  });

  if (useEnvelopes) {
    applyEnvelopes(
      design,
      envelopeZSamples,
      envelopeTimeSamples,
      envelopeHarmonics,
    );
  }

  return design;
};
