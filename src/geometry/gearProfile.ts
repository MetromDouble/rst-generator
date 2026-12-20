export type Point2 = [number, number];

export interface GearProfileOptions {
  teeth: number;
  module: number;
  pressureAngleDeg: number;
  /** Backlash in mm, removed from the tooth thickness on the pitch circle. */
  backlash: number;
  /** Root clearance as a fraction of the module (0.25 is the standard). */
  clearance: number;
  /** Number of intervals along each involute flank. */
  flankSamples: number;
}

export interface GearProfile {
  outer: Point2[];
  pitchRadius: number;
  baseRadius: number;
  tipRadius: number;
  rootRadius: number;
  pressureAngle: number;
}

const inv = (angle: number) => Math.tan(angle) - angle;

const signedArea = (pts: Point2[]) => {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    area += x0 * y1 - x1 * y0;
  }
  return area / 2;
};

/**
 * Build a standard full-depth involute spur gear outline.  Tooth centers are
 * on the local +X axis.  The root below the base circle is approximated by a
 * radial flank (no trochoid fillet), which is sufficient for visual models,
 * STL and the generated CAD macros.
 */
export const buildGearProfile = ({
  teeth,
  module,
  pressureAngleDeg,
  backlash,
  clearance,
  flankSamples,
}: GearProfileOptions): GearProfile => {
  if (!Number.isInteger(teeth) || teeth < 3)
    throw new Error("gear teeth must be an integer >= 3");
  if (!(module > 0)) throw new Error("gear module must be > 0");
  if (!(pressureAngleDeg > 0 && pressureAngleDeg < 35))
    throw new Error("gear pressure angle must be between 0 and 35 degrees");
  if (!(clearance >= 0 && clearance <= 0.6))
    throw new Error("gear clearance must be between 0 and 0.6");
  if (backlash < 0) throw new Error("gear backlash must be >= 0");
  if (!Number.isInteger(flankSamples) || flankSamples < 2)
    throw new Error("gear flankSamples must be an integer >= 2");

  const pressureAngle = (pressureAngleDeg * Math.PI) / 180;
  const pitchRadius = (module * teeth) / 2;
  const baseRadius = pitchRadius * Math.cos(pressureAngle);
  const tipRadius = pitchRadius + module;
  const rootRadius = pitchRadius - module * (1 + clearance);
  if (rootRadius <= 0) throw new Error("gear root radius must be > 0");
  if (tipRadius <= baseRadius)
    throw new Error("gear tooth tip is below the base circle");

  const halfToothAtPitch = Math.PI / (2 * teeth) - backlash / (2 * pitchRadius);
  if (halfToothAtPitch <= 0)
    throw new Error("backlash is too large for this gear");
  const baseHalfAngle = halfToothAtPitch + inv(pressureAngle);

  const halfAngleAt = (radius: number) => {
    if (radius <= baseRadius) return baseHalfAngle;
    return baseHalfAngle - inv(Math.acos(baseRadius / radius));
  };

  const tipHalfAngle = halfAngleAt(tipRadius);
  if (tipHalfAngle <= 0) throw new Error("gear tooth is pointed; reduce addendum");

  const rootHalfAngle = halfAngleAt(rootRadius);
  const angularPitch = (2 * Math.PI) / teeth;
  if (angularPitch - 2 * rootHalfAngle <= 1e-6)
    throw new Error("gear teeth overlap at the root circle");

  const tipArcSamples = 4;
  const rootArcSamples = 3;
  const outer: Point2[] = [];

  for (let tooth = 0; tooth < teeth; tooth++) {
    const center = tooth * angularPitch;
    const radii: number[] = [];
    if (rootRadius < baseRadius - 1e-12) {
      radii.push(rootRadius, baseRadius);
      for (let j = 1; j <= flankSamples; j++) {
        radii.push(baseRadius + ((tipRadius - baseRadius) * j) / flankSamples);
      }
    } else {
      for (let j = 0; j <= flankSamples; j++) {
        radii.push(rootRadius + ((tipRadius - rootRadius) * j) / flankSamples);
      }
    }

    // Left flank: root to tip, clockwise side of the tooth.
    for (const radius of radii) {
      const angle = center - halfAngleAt(radius);
      outer.push([radius * Math.cos(angle), radius * Math.sin(angle)]);
    }

    // Tip arc, from the left flank to the right flank through the tooth center.
    for (let j = 1; j <= tipArcSamples; j++) {
      const angle =
        center - tipHalfAngle + (2 * tipHalfAngle * j) / tipArcSamples;
      outer.push([tipRadius * Math.cos(angle), tipRadius * Math.sin(angle)]);
    }

    // Right flank: just below the tip back down to the root.
    for (let j = radii.length - 2; j >= 0; j--) {
      const radius = radii[j];
      const angle = center + halfAngleAt(radius);
      outer.push([radius * Math.cos(angle), radius * Math.sin(angle)]);
    }

    // Root arc up to (but not including) the next tooth's first point.
    for (let j = 1; j < rootArcSamples; j++) {
      const angle =
        center +
        rootHalfAngle +
        ((angularPitch - 2 * rootHalfAngle) * j) / rootArcSamples;
      outer.push([rootRadius * Math.cos(angle), rootRadius * Math.sin(angle)]);
    }
  }

  if (signedArea(outer) < 0) outer.reverse();

  return {
    outer,
    pitchRadius,
    baseRadius,
    tipRadius,
    rootRadius,
    pressureAngle,
  };
};
