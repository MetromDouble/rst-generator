import type { Design } from "../Design";
import type { Member } from "../Member";
import {
  deriveAccessories,
  getAccessoryIssues,
  type AccessoryParameters,
} from "../geometry/accessories";
import { buildGearProfile } from "../geometry/gearProfile";
import type { MeshSettings } from "../geometry/mesh";
import {
  getPartDescriptors,
  type PartDescriptor,
} from "../geometry/parts";

export type ProfileKind = "sine" | "fourier";

export interface MemberProfileCadData {
  kind: ProfileKind;
  pitch: number;
  a0?: number;
  cos?: number[];
  sin?: number[];
  meanRadius?: number;
  amplitude?: number;
  phase?: number;
}

export interface MemberCadData {
  name: string;
  pitch: number;
  lead: number;
  hand: -1 | 1;
  profile: MemberProfileCadData;
}

export interface CadGearData {
  teeth: number;
  module: number;
  pressureAngleDeg: number;
  backlash: number;
  clearance: number;
  faceWidth: number;
  boreRadius: number;
  outer: [number, number][];
}

export interface CadSamples {
  thetaSamples: number;
  axialSamplesPerPitch: number;
  gearProfileSamples: number;
}

export interface CadData {
  units: "mm";
  members: {
    screw: MemberCadData;
    roller: MemberCadData;
    nut: MemberCadData;
  };
  centerDistance: number;
  rollerCount: number;
  gearModule: number;
  gearTeethScrew: number;
  gearTeethRoller: number;
  gearEnabled: boolean;
  accessories: AccessoryParameters;
  derived: {
    screwShaftRadius: number;
    rollerJournalRadius: number;
    nutOuterRadius: number;
    carrierOuterRadius: number;
    carrierBoreRadius: number;
    carrierRollerHoleRadius: number;
    gearBoreScrewRadius: number;
    gearBoreRollerRadius: number;
    gearTopBaseZ: number;
    gearBottomBaseZ: number;
    carrierTopBaseZ: number;
    carrierBottomBaseZ: number;
    carrierThickness: number;
  };
  parts: PartDescriptor[];
  gears: {
    screw: CadGearData;
    roller: CadGearData;
  } | null;
  samples: CadSamples;
}

const memberToCadData = (member: Member): MemberCadData => {
  const profile: MemberProfileCadData = member.customProfile
    ? {
        kind: "fourier",
        pitch: member.pitch,
        a0: member.customProfile.a0,
        cos: [...member.customProfile.cosCoeffs],
        sin: [...member.customProfile.sinCoeffs],
      }
    : {
        kind: "sine",
        pitch: member.pitch,
        meanRadius: member.getMeanRadius(),
        amplitude: member.amplitude,
        phase: member.phase,
      };
  return {
    name: member.name,
    pitch: member.pitch,
    lead: member.getLead(),
    hand: member.handSign as -1 | 1,
    profile,
  };
};

export const getCadData = (
  design: Design,
  accessories: AccessoryParameters,
  meshSettings: MeshSettings,
): CadData => {
  const issues = getAccessoryIssues(design, accessories).filter(
    (issue) => issue !== "synchronising gears are disabled (gearModule is zero)",
  );
  if (issues.length) throw new Error(issues.join("; "));
  if (!design.gearModule) {
    throw new Error("synchronising gears must be enabled for CAD export");
  }

  const d = deriveAccessories(design, accessories);
  if (!d.gearEnabled)
    throw new Error("gear geometry is not available for the current module");

  const flankSamples = meshSettings.gearProfileSamples;
  const screwProfile = buildGearProfile({
    teeth: d.gearTeethScrew,
    module: design.gearModule,
    pressureAngleDeg: accessories.gearPressureAngle,
    backlash: accessories.gearBacklash,
    clearance: accessories.gearClearance,
    flankSamples,
  });
  const rollerProfile = buildGearProfile({
    teeth: d.gearTeethRoller,
    module: design.gearModule,
    pressureAngleDeg: accessories.gearPressureAngle,
    backlash: accessories.gearBacklash,
    clearance: accessories.gearClearance,
    flankSamples,
  });

  const parts = getPartDescriptors(design, accessories);
  return {
    units: "mm",
    members: {
      screw: memberToCadData(design.screw),
      roller: memberToCadData(design.roller),
      nut: memberToCadData(design.nut),
    },
    centerDistance: d.centerDistance,
    rollerCount: design.rollerCount,
    gearModule: design.gearModule,
    gearTeethScrew: d.gearTeethScrew,
    gearTeethRoller: d.gearTeethRoller,
    gearEnabled: d.gearEnabled,
    accessories: { ...accessories },
    derived: {
      screwShaftRadius: d.screwShaftRadius,
      rollerJournalRadius: d.rollerJournalRadius,
      nutOuterRadius: d.nutOuterRadius,
      carrierOuterRadius: d.carrierOuterRadius,
      carrierBoreRadius: d.carrierBoreRadius,
      carrierRollerHoleRadius: d.carrierRollerHoleRadius,
      gearBoreScrewRadius: d.gearBoreScrewRadius,
      gearBoreRollerRadius: d.gearBoreRollerRadius,
      gearTopBaseZ: d.gearTopBaseZ,
      gearBottomBaseZ: d.gearBottomBaseZ,
      carrierTopBaseZ: d.carrierTopBaseZ,
      carrierBottomBaseZ: d.carrierBottomBaseZ,
      carrierThickness: d.carrierThickness,
    },
    parts,
    gears: {
      screw: {
        teeth: d.gearTeethScrew,
        module: design.gearModule,
        pressureAngleDeg: accessories.gearPressureAngle,
        backlash: accessories.gearBacklash,
        clearance: accessories.gearClearance,
        faceWidth: accessories.gearFaceWidth,
        boreRadius: d.gearBoreScrewRadius,
        outer: screwProfile.outer,
      },
      roller: {
        teeth: d.gearTeethRoller,
        module: design.gearModule,
        pressureAngleDeg: accessories.gearPressureAngle,
        backlash: accessories.gearBacklash,
        clearance: accessories.gearClearance,
        faceWidth: accessories.gearFaceWidth,
        boreRadius: d.gearBoreRollerRadius,
        outer: rollerProfile.outer,
      },
    },
    samples: {
      thetaSamples: Math.max(32, Math.min(256, meshSettings.thetaSamples)),
      axialSamplesPerPitch: Math.max(
        8,
        Math.min(64, meshSettings.axialSamplesPerPitch),
      ),
      gearProfileSamples: flankSamples,
    },
  };
};
