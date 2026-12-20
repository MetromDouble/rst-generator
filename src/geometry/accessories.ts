import type { Design } from "../Design";
import { getProfileBounds } from "../generators";

export type GearScheme = "screw" | "ring";

/**
 * Dimensions that are not part of the original screw-calc geometry.  The
 * defaults reproduce the demonstration assembly where possible; the
 * carriers, their axial placement and the explicit carrier dimensions are
 * additions needed for a complete assembly.
 *
 * Synchronising gears are optional.  Two schemes are available:
 *
 *  - "screw": the classic demonstration with gears attached to the screw and
 *    a roller gear whose pitch radius equals the roller radius;
 *  - "ring": a floating external gear ring on the screw axis, not attached to
 *    the screw, meshing with smaller roller gears.  The ring synchronises the
 *    rollers with each other.  It is deliberately a kinematic demonstrator;
 *    its bearing/support is outside the scope of the model.
 */
export interface AccessoryParameters {
  includeGears: boolean;
  gearScheme: GearScheme;
  includeCarriers: boolean;

  /** Length of the threaded part of the screw and of every roller, mm. */
  threadLength: number;
  /** Axial length of the nut, mm. */
  nutLength: number;
  /** Outside diameter of the nut, mm. */
  nutOuterDiameter: number;

  /** Smooth shaft of the screw between the two carrier plates, mm. */
  screwShaftDiameter: number;
  screwShaftLength: number;
  /** Journals on both ends of every roller, mm. */
  rollerJournalDiameter: number;
  rollerJournalLength: number;

  /** Gear face width, axial gap and involute parameters. */
  gearFaceWidth: number;
  /** Axial gap between the thread end and the inner face of a gear, mm. */
  gearInboardGap: number;
  gearPressureAngle: number;
  gearBacklash: number;
  gearClearance: number;

  /** Floating synchronising ring: module, roller pinion size and bore gap. */
  ringGearModule: number;
  rollerGearTeeth: number;
  ringBoreClearance: number;

  /** Roller carrier/separator plates. */
  carrierThickness: number;
  /** Axial gap between a gear's outer face and the carrier, mm. */
  carrierGap: number;
  carrierOuterDiameter: number;
  /** Radial running clearance of the carrier bore and roller holes, mm. */
  carrierClearance: number;
}

export const DEFAULT_ACCESSORY_PARAMETERS: AccessoryParameters = {
  includeGears: true,
  gearScheme: "ring",
  includeCarriers: true,

  threadLength: 16,
  nutLength: 16,
  nutOuterDiameter: 36,

  screwShaftDiameter: 8.4,
  screwShaftLength: 60,
  // The floating ring uses small pinions; the journals must still fit their
  // roots.  Keeping the default at 2.4 mm leaves useful wall thickness for
  // the default 0.5 module / 8-tooth roller gear.
  rollerJournalDiameter: 2.4,
  rollerJournalLength: 36,

  gearFaceWidth: 4,
  gearInboardGap: 2,
  gearPressureAngle: 20,
  gearBacklash: 0.1,
  gearClearance: 0.25,

  ringGearModule: 0.5,
  rollerGearTeeth: 8,
  ringBoreClearance: 0.25,

  carrierThickness: 2,
  carrierGap: 1,
  // A carrier that can fit inside the nut bore.  This is also useful for a
  // long nut that encloses the whole synchronising station.
  carrierOuterDiameter: 23,
  carrierClearance: 0.1,
};

export interface DerivedAccessories {
  includeGears: boolean;
  includeCarriers: boolean;
  gearScheme: GearScheme;

  centerDistance: number;
  screwShaftRadius: number;
  rollerJournalRadius: number;
  nutOuterRadius: number;
  carrierOuterRadius: number;
  carrierBoreRadius: number;
  carrierRollerHoleRadius: number;
  gearBoreScrewRadius: number;
  gearBoreRollerRadius: number;
  gearTeethScrew: number;
  gearTeethRing: number;
  gearTeethRoller: number;
  gearModuleActive: number | null;
  gearEnabled: boolean;
  screwGearEnabled: boolean;
  ringGearEnabled: boolean;

  ringBoreRadius: number;
  ringGearTeethExact: number;
  ringGearPitchRadius: number;
  ringGearTipRadius: number;
  ringGearRootRadius: number;
  ringGearOuterRadius: number;
  rollerGearPitchRadius: number;
  rollerGearTipRadius: number;
  rollerGearRootRadius: number;
  rollerGearMaxRadius: number;

  gearTopBaseZ: number;
  gearTopOuterZ: number;
  gearBottomBaseZ: number;
  carrierTopBaseZ: number;
  carrierTopCenterZ: number;
  carrierBottomBaseZ: number;
  carrierBottomCenterZ: number;
  threadLength: number;
  nutLength: number;
  gearFaceWidth: number;
  gearPressureAngle: number;
  gearBacklash: number;
  gearClearance: number;
  carrierThickness: number;
  screwMinRadius: number;
  rollerMinRadius: number;
  nutMaxInnerRadius: number;
  nutMinInnerRadius: number;
}

const finite = (value: number) => Number.isFinite(value);
const FIT_MARGIN = 0.2;

export const deriveAccessories = (
  design: Design,
  accessories: AccessoryParameters,
): DerivedAccessories => {
  const centerDistance = design.getCenterDistance();
  const screwShaftRadius = accessories.screwShaftDiameter / 2;
  const rollerJournalRadius = accessories.rollerJournalDiameter / 2;
  const nutOuterRadius = accessories.nutOuterDiameter / 2;
  const carrierOuterRadius = accessories.carrierOuterDiameter / 2;
  const carrierBoreRadius = screwShaftRadius + accessories.carrierClearance;
  const carrierRollerHoleRadius =
    rollerJournalRadius + accessories.carrierClearance;
  const ringBoreRadius =
    screwShaftRadius + accessories.ringBoreClearance;

  const activeGearModule =
    accessories.gearScheme === "screw"
      ? design.gearModule
      : accessories.ringGearModule;

  let gearTeethScrew = 0;
  let gearTeethRing = 0;
  let gearTeethRoller = 0;
  let gearBoreScrewRadius = screwShaftRadius;
  let gearBoreRollerRadius = rollerJournalRadius;
  let rollerGearPitchRadius = 0;
  let rollerGearTipRadius = 0;
  let rollerGearRootRadius = 0;
  let rollerGearMaxRadius = 0;
  let ringGearTeethExact = 0;
  let ringGearPitchRadius = 0;
  let ringGearTipRadius = 0;
  let ringGearRootRadius = 0;
  let ringGearOuterRadius = 0;

  if (accessories.includeGears && activeGearModule && activeGearModule > 0) {
    const module = activeGearModule;
    if (accessories.gearScheme === "screw") {
      gearTeethScrew = Math.round(design.screw.d / module);
      gearTeethRoller = Math.round(design.roller.d / module);
      gearBoreScrewRadius = screwShaftRadius;
    } else {
      gearTeethRoller = accessories.rollerGearTeeth;
      ringGearTeethExact =
        (2 * centerDistance) / module - accessories.rollerGearTeeth;
      ringGearTeethExact = Number.isFinite(ringGearTeethExact)
        ? ringGearTeethExact
        : 0;
      gearTeethRing = Math.round(ringGearTeethExact);
      gearBoreScrewRadius = ringBoreRadius;
    }
    gearBoreRollerRadius = rollerJournalRadius;
    rollerGearPitchRadius = (module * gearTeethRoller) / 2;
    rollerGearTipRadius = rollerGearPitchRadius + module;
    rollerGearRootRadius =
      module * (gearTeethRoller / 2 - 1 - accessories.gearClearance);
    rollerGearMaxRadius = centerDistance + rollerGearTipRadius;
    if (accessories.gearScheme === "ring") {
      ringGearPitchRadius = (module * gearTeethRing) / 2;
      ringGearTipRadius = ringGearPitchRadius + module;
      ringGearRootRadius =
        ringGearPitchRadius - module * (1 + accessories.gearClearance);
      ringGearOuterRadius = ringGearTipRadius;
    }
  }

  const screwGearEnabled =
    accessories.includeGears &&
    accessories.gearScheme === "screw" &&
    gearTeethScrew > 0 &&
    gearTeethRoller > 0 &&
    gearTeethScrew <= 1000 &&
    gearTeethRoller <= 1000;
  const ringGearEnabled =
    accessories.includeGears &&
    accessories.gearScheme === "ring" &&
    gearTeethRing > 0 &&
    gearTeethRoller > 0 &&
    gearTeethRing <= 1000 &&
    gearTeethRoller <= 1000;
  const gearEnabled = screwGearEnabled || ringGearEnabled;

  const gearTopBaseZ =
    accessories.threadLength / 2 +
    (accessories.includeGears ? accessories.gearInboardGap : 0);
  const gearTopOuterZ =
    gearTopBaseZ + (accessories.includeGears ? accessories.gearFaceWidth : 0);
  const gearBottomBaseZ = accessories.includeGears
    ? -(gearTopBaseZ + accessories.gearFaceWidth)
    : 0;
  const carrierTopBaseZ = gearTopOuterZ + accessories.carrierGap;
  const carrierTopCenterZ =
    carrierTopBaseZ + accessories.carrierThickness / 2;
  const carrierBottomBaseZ =
    -carrierTopBaseZ - accessories.carrierThickness;
  const carrierBottomCenterZ =
    carrierBottomBaseZ + accessories.carrierThickness / 2;

  return {
    includeGears: accessories.includeGears,
    includeCarriers: accessories.includeCarriers,
    gearScheme: accessories.gearScheme,
    centerDistance,
    screwShaftRadius,
    rollerJournalRadius,
    nutOuterRadius,
    carrierOuterRadius,
    carrierBoreRadius,
    carrierRollerHoleRadius,
    gearBoreScrewRadius,
    gearBoreRollerRadius,
    gearTeethScrew,
    gearTeethRing,
    gearTeethRoller,
    gearModuleActive: accessories.includeGears ? activeGearModule : null,
    gearEnabled,
    screwGearEnabled,
    ringGearEnabled,
    ringBoreRadius,
    ringGearTeethExact,
    ringGearPitchRadius,
    ringGearTipRadius,
    ringGearRootRadius,
    ringGearOuterRadius,
    rollerGearPitchRadius,
    rollerGearTipRadius,
    rollerGearRootRadius,
    rollerGearMaxRadius,
    gearTopBaseZ,
    gearTopOuterZ,
    gearBottomBaseZ,
    carrierTopBaseZ,
    carrierTopCenterZ,
    carrierBottomBaseZ,
    carrierBottomCenterZ,
    threadLength: accessories.threadLength,
    nutLength: accessories.nutLength,
    gearFaceWidth: accessories.gearFaceWidth,
    gearPressureAngle: accessories.gearPressureAngle,
    gearBacklash: accessories.gearBacklash,
    gearClearance: accessories.gearClearance,
    carrierThickness: accessories.carrierThickness,
    screwMinRadius: getProfileBounds(design.screw).min,
    rollerMinRadius: getProfileBounds(design.roller).min,
    nutMaxInnerRadius: getProfileBounds(design.nut).max,
    nutMinInnerRadius: getProfileBounds(design.nut).min,
  };
};

/**
 * Problems that would make a browser mesh or a CAD build invalid.  The list
 * is intentionally separate from Design.check(): those checks describe the
 * thread kinematics, these describe the surrounding mechanical parts.
 */
export const getAccessoryIssues = (
  design: Design,
  accessories: AccessoryParameters,
): string[] => {
  const issues: string[] = [];
  const d = deriveAccessories(design, accessories);
  const a = accessories;

  for (const [name, value] of Object.entries(a)) {
    if (typeof value === "number" && !finite(value)) {
      issues.push(`${name} must be a finite number`);
    }
  }
  if (typeof a.includeGears !== "boolean") {
    issues.push("includeGears must be a boolean");
  }
  if (typeof a.includeCarriers !== "boolean") {
    issues.push("includeCarriers must be a boolean");
  }
  if (a.gearScheme !== "screw" && a.gearScheme !== "ring") {
    issues.push("gearScheme must be screw or ring");
  }

  const positiveFields: Array<[string, number]> = [
    ["threadLength", a.threadLength],
    ["nutLength", a.nutLength],
    ["nutOuterDiameter", a.nutOuterDiameter],
    ["screwShaftDiameter", a.screwShaftDiameter],
    ["screwShaftLength", a.screwShaftLength],
    ["rollerJournalDiameter", a.rollerJournalDiameter],
    ["rollerJournalLength", a.rollerJournalLength],
    ["gearFaceWidth", a.gearFaceWidth],
    ["carrierThickness", a.carrierThickness],
    ["carrierOuterDiameter", a.carrierOuterDiameter],
  ];
  for (const [name, value] of positiveFields) {
    if (value <= 0) issues.push(`${name} must be > 0`);
  }
  if (a.gearInboardGap < 0) issues.push("gearInboardGap must be >= 0");
  if (a.carrierGap < 0) issues.push("carrierGap must be >= 0");
  if (a.carrierClearance < 0) issues.push("carrierClearance must be >= 0");
  if (a.ringBoreClearance < 0) issues.push("ringBoreClearance must be >= 0");
  if (a.gearPressureAngle <= 0 || a.gearPressureAngle >= 35)
    issues.push("gearPressureAngle must be between 0 and 35 degrees");
  if (a.gearBacklash < 0) issues.push("gearBacklash must be >= 0");
  if (a.gearClearance < 0 || a.gearClearance > 0.6)
    issues.push("gearClearance must be between 0 and 0.6");
  if (a.includeGears && a.gearScheme === "ring") {
    if (a.ringGearModule <= 0) issues.push("ringGearModule must be > 0");
    if (!Number.isInteger(a.rollerGearTeeth))
      issues.push("rollerGearTeeth must be an integer");
  }

  if (d.screwShaftRadius >= d.screwMinRadius)
    issues.push(
      "screw shaft is wider than the screw thread root; reduce screwShaftDiameter",
    );
  if (d.rollerJournalRadius >= d.rollerMinRadius)
    issues.push(
      "roller journal is wider than the roller thread root; reduce rollerJournalDiameter",
    );
  if (d.nutOuterRadius <= d.nutMaxInnerRadius + 0.5)
    issues.push(
      "nut wall is too thin; increase nutOuterDiameter or reduce the nut clearance",
    );
  if (a.screwShaftLength < a.threadLength)
    issues.push("screwShaftLength must be at least threadLength");
  if (a.rollerJournalLength < a.threadLength)
    issues.push("rollerJournalLength must be at least threadLength");

  if (
    a.includeGears &&
    a.gearScheme === "screw" &&
    a.nutLength / 2 > d.gearTopBaseZ - 0.5
  )
    issues.push(
      "nut is too long: it would run into the synchronising gears; shorten nutLength or move the gears out",
    );

  if (a.includeGears) {
    if (a.includeGears && a.gearScheme === "screw") {
      const module = design.gearModule ?? 0;
      if (!(module > 0)) {
        issues.push("screw gears are enabled but the screw gear module is not positive");
      } else {
        if (
          !Number.isInteger(design.screw.d / module) ||
          !Number.isInteger(design.roller.d / module)
        ) {
          issues.push(
            "gear teeth counts must be integers; adjust the module or pitch diameters",
          );
        }
        if (d.gearTeethScrew < 6 || d.gearTeethRoller < 6)
          issues.push(
            "gear teeth counts must be at least 6 for the part generator",
          );
        if (d.gearTeethScrew > 1000 || d.gearTeethRoller > 1000)
          issues.push("gear teeth counts must be at most 1000");
        const screwGearRoot =
          module * (d.gearTeethScrew / 2 - 1 - a.gearClearance);
        const rollerGearRoot =
          module * (d.gearTeethRoller / 2 - 1 - a.gearClearance);
        if (d.gearBoreScrewRadius >= screwGearRoot)
          issues.push(
            "screw shaft is too wide for the screw gear root; reduce screwShaftDiameter or the module",
          );
        if (d.gearBoreRollerRadius >= rollerGearRoot)
          issues.push(
            "roller journal is too wide for the roller gear root; reduce rollerJournalDiameter",
          );
      }
      if (a.screwShaftLength / 2 < d.gearTopOuterZ + 0.5)
        issues.push(
          "screw shaft is too short for the screw gear; increase screwShaftLength",
        );
    } else if (a.gearScheme === "ring") {
      const module = a.ringGearModule;
      if (module > 0) {
        const exact = d.ringGearTeethExact;
        const ringTeeth = d.gearTeethRing;
        if (Math.abs(exact - Math.round(exact)) > 1e-6) {
          issues.push(
            "ring gear teeth count must be an integer; adjust ringGearModule",
          );
        }
        if (!Number.isInteger(a.rollerGearTeeth))
          issues.push("rollerGearTeeth must be an integer");
        if (ringTeeth < 6 || a.rollerGearTeeth < 6)
          issues.push(
            "gear teeth counts must be at least 6 for the part generator",
          );
        if (ringTeeth > 1000 || a.rollerGearTeeth > 1000)
          issues.push("gear teeth counts must be at most 1000");
        if (
          design.rollerCount > 0 &&
          Math.abs(
            (ringTeeth + a.rollerGearTeeth) / design.rollerCount -
              Math.round((ringTeeth + a.rollerGearTeeth) / design.rollerCount),
          ) > 1e-6
        ) {
          issues.push(
            "equally spaced rollers do not satisfy the ring gear assembly condition (Zring+Zroller)/N is not an integer",
          );
        }
        if (d.ringGearRootRadius <= d.gearBoreScrewRadius)
          issues.push(
            "floating ring is too narrow for its bore; increase ringGearModule or reduce ringBoreClearance",
          );
        if (d.rollerGearRootRadius <= d.gearBoreRollerRadius)
          issues.push(
            "roller journal is too wide for the roller gear root; reduce rollerJournalDiameter",
          );
        if (d.rollerGearMaxRadius > d.nutMinInnerRadius - FIT_MARGIN)
          issues.push(
            "synchronising gears do not fit inside the nut; increase nut diameter or reduce the gear module/teeth",
          );
      }
    }
    if (a.rollerJournalLength / 2 < d.gearTopOuterZ + 0.5)
      issues.push(
        "roller journals are too short for the synchronising gears; increase rollerJournalLength",
      );
  }

  if (a.includeCarriers) {
    if (
      d.carrierOuterRadius <=
      d.centerDistance + d.carrierRollerHoleRadius + 0.5
    )
      issues.push(
        "carrier outer diameter is too small for the roller journals; increase carrierOuterDiameter",
      );
    if (
      d.carrierBoreRadius >=
      d.centerDistance - d.carrierRollerHoleRadius - 0.5
    )
      issues.push(
        "carrier bore and roller holes overlap; reduce carrierClearance or increase center distance",
      );
    if (d.carrierOuterRadius > d.nutMinInnerRadius - FIT_MARGIN)
      issues.push(
        "carrier does not fit inside the nut; reduce carrierOuterDiameter or increase nut diameter",
      );

    const carrierOuterFace =
      Math.abs(d.carrierTopBaseZ) + a.carrierThickness;
    if (a.screwShaftLength / 2 < carrierOuterFace + 0.5)
      issues.push(
        "screw shaft is too short to pass through the carrier; increase screwShaftLength",
      );
    if (a.rollerJournalLength / 2 < carrierOuterFace + 0.5)
      issues.push(
        "roller journals are too short to pass through the carrier; increase rollerJournalLength",
      );
  }

  return [...new Set(issues)];
};
