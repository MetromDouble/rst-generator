import { Member } from "./Member";
import { PeriodicProfile } from "./PeriodicProfile";

/* Result of generating one mating member as the envelope of the roller. */
export class EnvelopeResult {
  member: Member;
  z: number[] = [];
  rRaw: number[] = [];
  rFit: number[] = [];
  profile: PeriodicProfile;
  harmonicAmplitudes: number[] = [];
  rms: number;
  minRadius: number;
  maxRadius: number;
  meanRadius: number;

  constructor(fields?: Record<string, any>) {
    if (fields) {
      if (fields.member) this.member = fields.member;
      if (fields.z) this.z = fields.z;
      if (fields.rRaw) this.rRaw = fields.rRaw;
      if (fields.rFit) this.rFit = fields.rFit;
      if (fields.profile) this.profile = fields.profile;
      if (fields.harmonicAmplitudes)
        this.harmonicAmplitudes = fields.harmonicAmplitudes;
      if (fields.rms) this.rms = fields.rms;
      if (fields.minRadius) this.minRadius = fields.minRadius;
      if (fields.maxRadius) this.maxRadius = fields.maxRadius;
      if (fields.meanRadius) this.meanRadius = fields.meanRadius;
    }
  }

  summary() {
    if (!this.member) throw new Error("failed to retrieve member");
    if (!this.profile) throw new Error("failed to retrieve profile");
    return {
      member: this.member,
      samples: this.z.length,
      harmonics: this.profile.cosCoeffs,
      rmsMm: this.rms,
      minRadiusMm: this.minRadius,
      maxRadiusMm: this.maxRadius,
      meanRadiusMm: this.meanRadius,
      amplitudeMm: (this.maxRadius - this.minRadius) / 2,
      harmonicAmplitudesMm: this.harmonicAmplitudes,
    };
  }
}
