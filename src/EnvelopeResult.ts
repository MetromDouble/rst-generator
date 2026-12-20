import type { PeriodicProfile } from "./PeriodicProfile";

export type EnvelopeMemberName = "screw" | "nut";

export interface EnvelopeResultInit {
  member: EnvelopeMemberName;
  z: number[];
  rRaw: number[];
  rFit: number[];
  profile: PeriodicProfile;
  harmonicAmplitudes: number[];
  rms: number;
  minRadius: number;
  maxRadius: number;
  meanRadius: number;
}

/* Result of generating one mating member as the envelope of the roller. */
export class EnvelopeResult {
  member: EnvelopeMemberName;
  z: number[];
  rRaw: number[];
  rFit: number[];
  profile: PeriodicProfile;
  harmonicAmplitudes: number[];
  rms: number;
  minRadius: number;
  maxRadius: number;
  meanRadius: number;

  constructor(init: EnvelopeResultInit) {
    this.member = init.member;
    this.z = init.z;
    this.rRaw = init.rRaw;
    this.rFit = init.rFit;
    this.profile = init.profile;
    this.harmonicAmplitudes = init.harmonicAmplitudes;
    this.rms = init.rms;
    this.minRadius = init.minRadius;
    this.maxRadius = init.maxRadius;
    this.meanRadius = init.meanRadius;
  }

  summary() {
    return {
      member: this.member,
      samples: this.z.length,
      harmonics: this.profile.cosCoeffs.length,
      rmsMm: this.rms,
      minRadiusMm: this.minRadius,
      maxRadiusMm: this.maxRadius,
      meanRadiusMm: this.meanRadius,
      amplitudeMm: (this.maxRadius - this.minRadius) / 2,
      harmonicAmplitudesMm: this.harmonicAmplitudes,
    };
  }
}
