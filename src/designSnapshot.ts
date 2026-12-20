import type { Design } from "./Design";
import { Design as DesignClass } from "./Design";
import { EnvelopeResult } from "./EnvelopeResult";
import { Member, type MemberOptions } from "./Member";
import { PeriodicProfile } from "./PeriodicProfile";
import type { Hand } from "./constants";

export interface ProfileSnapshot {
  pitch: number;
  a0: number;
  cosCoeffs: number[];
  sinCoeffs: number[];
}

export interface MemberSnapshot {
  name: string;
  d: number;
  starts: number;
  pitch: number;
  hand: Hand;
  amplitude: number;
  phase: number;
  clearance: number;
  radialOffset: number;
  customProfile?: ProfileSnapshot;
}

export interface EnvelopeSnapshot {
  member: "screw" | "nut";
  z: number[];
  rRaw: number[];
  rFit: number[];
  profile: ProfileSnapshot;
  harmonicAmplitudes: number[];
  rms: number;
  minRadius: number;
  maxRadius: number;
  meanRadius: number;
}

export interface DesignSnapshot {
  roller: MemberSnapshot;
  screw: MemberSnapshot;
  nut: MemberSnapshot;
  rollerCount: number;
  gearModule: number | null;
  screwProfileClearance: number;
  warnings: string[];
  envelopes: Partial<Record<"screw" | "nut", EnvelopeSnapshot>>;
}

const profileToSnapshot = (profile: PeriodicProfile): ProfileSnapshot => ({
  pitch: profile.pitch,
  a0: profile.a0,
  cosCoeffs: [...profile.cosCoeffs],
  sinCoeffs: [...profile.sinCoeffs],
});

const profileFromSnapshot = (snapshot: ProfileSnapshot) =>
  new PeriodicProfile(
    snapshot.pitch,
    snapshot.a0,
    [...snapshot.cosCoeffs],
    [...snapshot.sinCoeffs],
  );

const memberToSnapshot = (member: Member): MemberSnapshot => ({
  name: member.name,
  d: member.d,
  starts: member.starts,
  pitch: member.pitch,
  hand: member.hand,
  amplitude: member.amplitude,
  phase: member.phase,
  clearance: member.clearance,
  radialOffset: member.radialOffset,
  customProfile: member.customProfile
    ? profileToSnapshot(member.customProfile)
    : undefined,
});

const memberFromSnapshot = (snapshot: MemberSnapshot) => {
  const options: MemberOptions = {
    hand: snapshot.hand,
    amplitude: snapshot.amplitude,
    phase: snapshot.phase,
    clearance: snapshot.clearance,
    radialOffset: snapshot.radialOffset,
    customProfile: snapshot.customProfile
      ? profileFromSnapshot(snapshot.customProfile)
      : undefined,
  };
  return new Member(
    snapshot.name,
    snapshot.d,
    snapshot.starts,
    snapshot.pitch,
    options,
  );
};

const envelopeToSnapshot = (envelope: EnvelopeResult): EnvelopeSnapshot => ({
  member: envelope.member,
  z: [...envelope.z],
  rRaw: [...envelope.rRaw],
  rFit: [...envelope.rFit],
  profile: profileToSnapshot(envelope.profile),
  harmonicAmplitudes: [...envelope.harmonicAmplitudes],
  rms: envelope.rms,
  minRadius: envelope.minRadius,
  maxRadius: envelope.maxRadius,
  meanRadius: envelope.meanRadius,
});

const envelopeFromSnapshot = (snapshot: EnvelopeSnapshot) =>
  new EnvelopeResult({
    member: snapshot.member,
    z: [...snapshot.z],
    rRaw: [...snapshot.rRaw],
    rFit: [...snapshot.rFit],
    profile: profileFromSnapshot(snapshot.profile),
    harmonicAmplitudes: [...snapshot.harmonicAmplitudes],
    rms: snapshot.rms,
    minRadius: snapshot.minRadius,
    maxRadius: snapshot.maxRadius,
    meanRadius: snapshot.meanRadius,
  });

export const serializeDesign = (design: Design): DesignSnapshot => ({
  roller: memberToSnapshot(design.roller),
  screw: memberToSnapshot(design.screw),
  nut: memberToSnapshot(design.nut),
  rollerCount: design.rollerCount,
  gearModule: design.gearModule,
  screwProfileClearance: design.screwProfileClearance,
  warnings: [...design.warnings],
  envelopes: {
    screw: design.envelopes.screw
      ? envelopeToSnapshot(design.envelopes.screw)
      : undefined,
    nut: design.envelopes.nut
      ? envelopeToSnapshot(design.envelopes.nut)
      : undefined,
  },
});

export const deserializeDesign = (snapshot: DesignSnapshot): Design => {
  const design = new DesignClass(
    memberFromSnapshot(snapshot.roller),
    memberFromSnapshot(snapshot.screw),
    memberFromSnapshot(snapshot.nut),
    {
      rollerCount: snapshot.rollerCount,
      gearModule: snapshot.gearModule,
      screwProfileClearance: snapshot.screwProfileClearance,
    },
  );
  design.warnings = [...snapshot.warnings];
  if (snapshot.envelopes.screw) {
    design.envelopes.screw = envelopeFromSnapshot(snapshot.envelopes.screw);
  }
  if (snapshot.envelopes.nut) {
    design.envelopes.nut = envelopeFromSnapshot(snapshot.envelopes.nut);
  }
  return design;
};
