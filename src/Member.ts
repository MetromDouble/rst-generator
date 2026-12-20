import { PeriodicProfile } from "./PeriodicProfile";
import {
  HAND_SIGN,
  AXIAL_PROFILE_SAMPLES,
  TRANSVERSE_SAMPLES,
  AXIAL_CLOSED_PROFILE_SAMPLES,
} from "./constants";
import { toDeg } from "./utiities";

/* One helical threaded member. */
export class Member {
  name: string;
  /* pitch diameter, mm */
  d: number;
  starts: number;
  /* axial pitch (distance between adjacent turns), mm */
  pitch: number;
  /* "right"|"left" handedness */
  hand: "right" | "left" = "right";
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
    optional?: Record<string, any>,
  ) {
    if (!name) throw new Error("no name defined for member");
    if (d <= 0) throw new Error("pitch diameter must be > 0");
    if (starts < 1) throw new Error("starts must be >= 1");
    if (pitch <= 0) throw new Error("pitch must be > 0");
    this.name = name;
    this.d = d;
    this.starts = starts;
    this.pitch = pitch;

    if (optional) {
      if (optional.hand) {
        const hand = optional.hand.toLowerCase();
        if (!HAND_SIGN[hand]) throw new Error("hand must be 'right' or 'left'");
        this.hand = hand;
      }
      if (optional.amplitude) {
        if (optional.amplitude <= 0) throw new Error("amplitude must be >= 0");
        this.amplitude = optional.amplitude;
      }
      if (optional.phase) {
        this.phase = optional.phase;
      }
      if (optional.clearance) {
        if (optional.clearance <= 0) throw new Error("clearance must be >= 0");
        this.clearance = optional.clearance;
      }
      if (optional.radialOffset) {
        this.radialOffset = optional.radialOffset;
      }
      if (optional.customProfile) {
        this.customProfile = optional.customProfile;
      }
    }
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
      z - (HAND_SIGN[this.hand] * this.getLead() * theta) / (2.0 * Math.PI);
    return this.getProfileValue(u);
  }

  /* Open axial profile as (z, r) points. */
  getAxialProfile(z0: number, z1: number, samples = AXIAL_PROFILE_SAMPLES) {
    if (samples < 2) throw new Error("samples must be >= 2");
    const pts = [];

    for (let i = 0; i < samples + 1; i++) {
      const z = z0 + ((z1 - z0) * i) / samples;
      pts.push([z, this.getAxialRadius(z)]);
    }

    return pts;
  }

  /* Closed transverse section at z as (x, y) points. */
  getTransverseProfile(z = 0, samples = TRANSVERSE_SAMPLES) {
    if (samples < 16) throw new Error("samples must be >= 16");
    const pts = [];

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
    if (periods < 1) throw new Error("periods must be >= 1");
    const z0 = zCenter - (periods * this.pitch) / 2.0;
    const z1 = zCenter + (periods * this.pitch) / 2.0;
    const rMin = this.getMeanRadius() - this.amplitude;
    const rLow = rMin - Math.max(lowerMargin, 0.0);

    const top = [];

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
