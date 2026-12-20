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
  gearScheme: "screw" | "ring";
  gearModule: number | null;
  gearTeethScrew: number;
  gearTeethRing: number;
  gearTeethRoller: number;
  gearEnabled: boolean;
  includeGears: boolean;
  includeCarriers: boolean;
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
    gearTopOuterZ: number;
    gearBottomBaseZ: number;
    carrierTopBaseZ: number;
    carrierBottomBaseZ: number;
    carrierThickness: number;
  };
  parts: PartDescriptor[];
  gears: {
    screw?: CadGearData;
    ring?: CadGearData;
    roller?: CadGearData;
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
  const issues = getAccessoryIssues(design, accessories);
  if (issues.length) throw new Error(issues.join("; "));

  const d = deriveAccessories(design, accessories);

  const flankSamples = meshSettings.gearProfileSamples;
  const gearCommon = {
    pressureAngleDeg: accessories.gearPressureAngle,
    backlash: accessories.gearBacklash,
    clearance: accessories.gearClearance,
    flankSamples,
  };
  let gears: CadData["gears"] = null;
  if (d.includeGears) {
    const module = d.gearModuleActive;
    if (!module) throw new Error("gear module is not available for CAD export");
    gears = {};
    if (d.gearScheme === "screw") {
      gears.screw = {
        teeth: d.gearTeethScrew,
        module,
        ...gearCommon,
        faceWidth: accessories.gearFaceWidth,
        boreRadius: d.gearBoreScrewRadius,
        outer: buildGearProfile({
          teeth: d.gearTeethScrew,
          module,
          ...gearCommon,
        }).outer,
      };
    } else {
      gears.ring = {
        teeth: d.gearTeethRing,
        module,
        ...gearCommon,
        faceWidth: accessories.gearFaceWidth,
        boreRadius: d.gearBoreScrewRadius,
        outer: buildGearProfile({
          teeth: d.gearTeethRing,
          module,
          ...gearCommon,
        }).outer,
      };
    }
    gears.roller = {
      teeth: d.gearTeethRoller,
      module,
      ...gearCommon,
      faceWidth: accessories.gearFaceWidth,
      boreRadius: d.gearBoreRollerRadius,
      outer: buildGearProfile({
        teeth: d.gearTeethRoller,
        module,
        ...gearCommon,
      }).outer,
    };
  }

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
    gearScheme: d.gearScheme,
    gearModule: d.gearModuleActive,
    gearTeethScrew: d.gearTeethScrew,
    gearTeethRing: d.gearTeethRing,
    gearTeethRoller: d.gearTeethRoller,
    gearEnabled: d.includeGears,
    includeGears: d.includeGears,
    includeCarriers: d.includeCarriers,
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
      gearTopOuterZ: d.gearTopOuterZ,
      gearBottomBaseZ: d.gearBottomBaseZ,
      carrierTopBaseZ: d.carrierTopBaseZ,
      carrierBottomBaseZ: d.carrierBottomBaseZ,
      carrierThickness: d.carrierThickness,
    },
    parts,
    gears,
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
