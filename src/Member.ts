import type { PeriodicProfile } from "./PeriodicProfile";
import {
  HAND_SIGN,
  AXIAL_PROFILE_SAMPLES,
  TRANSVERSE_SAMPLES,
  AXIAL_CLOSED_PROFILE_SAMPLES,
  normalizeHand,
  type Hand,
} from "./constants";
import { toDeg } from "./utilities";

export interface MemberOptions {
  hand?: string;
  amplitude?: number;
  phase?: number;
  clearance?: number;
  radialOffset?: number;
  customProfile?: PeriodicProfile;
}

/* One helical threaded member. */
export class Member {
  name: string;
  /* pitch diameter, mm */
  d: number;
  starts: number;
  /* axial pitch (distance between adjacent turns), mm */
  pitch: number;
  /* "right"|"left" handedness */
  hand: Hand = "right";
  /* radial amplitude of the sinusoidal profile, mm */
  amplitude = 0.4;
  /* profile phase at theta=0, z=0, radians */
  phase = 0;
  /* extra mean radius, mm (used for the nut) */
  clearance = 0;
  /* assembly fit offset; negative shrinks the member */
  radialOffset = 0;
  customProfile?: PeriodicProfile;

  constructor(
    name: string,
    d: number,
    starts: number,
    pitch: number,
    optional: MemberOptions = {},
  ) {
    if (!name) throw new Error("no name defined for member");
    if (!Number.isFinite(d) || d <= 0)
      throw new Error(`${name}: pitch diameter must be > 0`);
    if (!Number.isInteger(starts) || starts < 1)
      throw new Error(`${name}: starts must be an integer >= 1`);
    if (!Number.isFinite(pitch) || pitch <= 0)
      throw new Error(`${name}: pitch must be > 0`);
    this.name = name;
    this.d = d;
    this.starts = starts;
    this.pitch = pitch;

    if (optional.hand !== undefined) this.hand = normalizeHand(optional.hand, name);
    if (optional.amplitude !== undefined) {
      if (!Number.isFinite(optional.amplitude) || optional.amplitude < 0)
        throw new Error(`${name}: amplitude must be >= 0`);
      this.amplitude = optional.amplitude;
    }
    if (optional.phase !== undefined) {
      if (!Number.isFinite(optional.phase))
        throw new Error(`${name}: phase must be finite`);
      this.phase = optional.phase;
    }
    if (optional.clearance !== undefined) {
      if (!Number.isFinite(optional.clearance) || optional.clearance < 0)
        throw new Error(`${name}: clearance must be >= 0`);
      this.clearance = optional.clearance;
    }
    if (optional.radialOffset !== undefined) {
      if (!Number.isFinite(optional.radialOffset))
        throw new Error(`${name}: radial offset must be finite`);
      this.radialOffset = optional.radialOffset;
    }
    if (optional.customProfile !== undefined) {
      this.customProfile = optional.customProfile;
    }
  }

  get handSign() {
    return HAND_SIGN[this.hand];
  }

  getLead() {
    return this.starts * this.pitch;
  }

  /* Helix angle at the pitch diameter, radians. */
  getHelixAngle() {
    return Math.atan(this.getLead() / (Math.PI * this.d));
  }

  /* Axial pitch projected onto the normal to the helix, mm. */
  getNormalPitch() {
    return this.pitch * Math.cos(this.getHelixAngle());
  }

  getMeanRadius() {
    return this.d / 2 + this.clearance + this.radialOffset;
  }

  /* Radius of the surface in the axial half-plane theta=0. */
  getAxialRadius(z: number) {
    return this.getProfileValue(z);
  }

  /* Radial profile as a function of the helical phase u = z - h L theta/(2pi). */
  getProfileValue(u: number) {
    if (this.customProfile) {
      return this.customProfile.getValue(u);
    }

    return (
      this.getMeanRadius() +
      this.amplitude * Math.cos((2.0 * Math.PI * u) / this.pitch + this.phase)
    );
  }

  /* Radius of the helical surface at axial coordinate z and angle theta. */
  getAxialRadiusAt(z: number, theta: number) {
    const u =
      z - (this.handSign * this.getLead() * theta) / (2.0 * Math.PI);
    return this.getProfileValue(u);
  }

  /* Open axial profile as (z, r) points. */
  getAxialProfile(z0: number, z1: number, samples = AXIAL_PROFILE_SAMPLES) {
    if (!Number.isInteger(samples) || samples < 2)
      throw new Error("samples must be an integer >= 2");
    const pts: [number, number][] = [];

    for (let i = 0; i < samples + 1; i++) {
      const z = z0 + ((z1 - z0) * i) / samples;
      pts.push([z, this.getAxialRadius(z)]);
    }

    return pts;
  }

  /* Closed transverse section at z as (x, y) points. */
  getTransverseProfile(z = 0, samples = TRANSVERSE_SAMPLES) {
    if (!Number.isInteger(samples) || samples < 16)
      throw new Error("samples must be an integer >= 16");
    const pts: [number, number][] = [];

    for (let i = 0; i < samples; i++) {
      const th = (2.0 * Math.PI * i) / samples;
      const r = this.getAxialRadiusAt(z, th);
      pts.push([r * Math.cos(th), r * Math.sin(th)]);
    }

    return pts;
  }

  /*
     Closed profile for a CAD coil.

     * The top boundary contains ``periods`` full periods of the sinusoidal
     surface around zCenter.  The lower boundary is a straight line below
     the thread root.  Coordinates are (radial, axial), in mm.

     * ``periods=1`` gives a profile spanning one pitch.  For a multi-start
       thread this can be used to make one coil per start.
     * ``periods=starts`` gives a profile spanning the whole lead.  A single
       coil with this profile and pitch=lead generates the complete
       multi-start thread.
   */
  getAxialClosedProfile(
    zCenter = 0,
    lowerMargin = 0.25,
    samples = AXIAL_CLOSED_PROFILE_SAMPLES,
    periods = 1,
  ) {
    if (!Number.isInteger(periods) || periods < 1)
      throw new Error("periods must be an integer >= 1");
    if (!Number.isInteger(samples) || samples < 1)
      throw new Error("samples must be an integer >= 1");
    if (!Number.isFinite(lowerMargin))
      throw new Error("lower margin must be finite");
    const z0 = zCenter - (periods * this.pitch) / 2.0;
    const z1 = zCenter + (periods * this.pitch) / 2.0;
    const rMin = this.getMeanRadius() - this.amplitude;
    const rLow = rMin - Math.max(lowerMargin, 0.0);

    const top: [number, number][] = [];

    for (let i = 0; i < samples + 1; i++) {
      const z = z0 + ((z1 - z0) * i) / samples;
      top.push([this.getAxialRadius(z), z]);
    }

    // Close the region: top from z0 to z1, then down to the lower line,
    // back along the lower line, and up to the start.
    const pts = [...top];
    pts.push([rLow, z1]);
    pts.push([rLow, z0]);
    pts.push([top[0][0], z0]);

    return pts;
  }

  summary() {
    return {
      name: this.name,
      d: this.d,
      starts: this.starts,
      pitch: this.pitch,
      lead: this.getLead(),
      hand: this.hand,
      helixAngleDeg: toDeg(this.getHelixAngle()),
      normalPitch: this.getNormalPitch(),
      amplitude: this.amplitude,
      phaseDeg: toDeg(this.phase),
      clearance: this.clearance,
      radialOffset: this.radialOffset,
      meanRadius: this.getMeanRadius(),
      majorRadius: this.getMeanRadius() + this.amplitude,
      minorRadius: this.getMeanRadius() - this.amplitude,
      profileType: this.customProfile ? "envelope" : "sine",
    };
  }
}
