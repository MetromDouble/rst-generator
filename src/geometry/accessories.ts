import type { Design } from "../Design";
import { getProfileBounds } from "../generators";

/**
 * Dimensions that are not part of the original screw-calc geometry.  The
 * defaults reproduce the SolidCraft demonstration where possible; the
 * carriers, their axial placement and the explicit carrier dimensions are
 * additions needed for a complete assembly.
 */
export interface AccessoryParameters {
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

  /** Synchronising spur gears. */
  gearFaceWidth: number;
  /** Axial gap between the thread end and the inner face of a gear, mm. */
  gearInboardGap: number;
  gearPressureAngle: number;
  gearBacklash: number;
  gearClearance: number;

  /** Roller carrier/separator plates. */
  carrierThickness: number;
  /** Axial gap between a gear's outer face and the carrier, mm. */
  carrierGap: number;
  carrierOuterDiameter: number;
  /** Radial running clearance of the carrier bore and roller holes, mm. */
  carrierClearance: number;
}

export const DEFAULT_ACCESSORY_PARAMETERS: AccessoryParameters = {
  threadLength: 16,
  nutLength: 16,
  nutOuterDiameter: 36,

  screwShaftDiameter: 8.4,
  screwShaftLength: 60,
  rollerJournalDiameter: 3,
  rollerJournalLength: 36,

  gearFaceWidth: 4,
  gearInboardGap: 2,
  gearPressureAngle: 20,
  gearBacklash: 0.1,
  gearClearance: 0.25,

  carrierThickness: 2,
  carrierGap: 1,
  carrierOuterDiameter: 28,
  carrierClearance: 0.1,
};

export interface DerivedAccessories {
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
  gearTeethRoller: number;
  gearEnabled: boolean;
  gearTopBaseZ: number;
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
}

const finite = (value: number) => Number.isFinite(value);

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
  const gearTeethScrew =
    design.gearModule && design.gearModule > 0
      ? Math.round(design.screw.d / design.gearModule)
      : 0;
  const gearTeethRoller =
    design.gearModule && design.gearModule > 0
      ? Math.round(design.roller.d / design.gearModule)
      : 0;

  const gearTopBaseZ = accessories.threadLength / 2 + accessories.gearInboardGap;
  const gearBottomBaseZ = -(gearTopBaseZ + accessories.gearFaceWidth);
  const carrierTopBaseZ =
    gearTopBaseZ +
    accessories.gearFaceWidth +
    accessories.carrierGap;
  const carrierTopCenterZ =
    carrierTopBaseZ + accessories.carrierThickness / 2;
  const carrierBottomBaseZ =
    -carrierTopBaseZ - accessories.carrierThickness;
  const carrierBottomCenterZ =
    carrierBottomBaseZ + accessories.carrierThickness / 2;

  const gearEnabled =
    gearTeethScrew > 0 &&
    gearTeethRoller > 0 &&
    gearTeethScrew <= 1000 &&
    gearTeethRoller <= 1000;

  return {
    centerDistance,
    screwShaftRadius,
    rollerJournalRadius,
    nutOuterRadius,
    carrierOuterRadius,
    carrierBoreRadius,
    carrierRollerHoleRadius,
    gearBoreScrewRadius: screwShaftRadius,
    gearBoreRollerRadius: rollerJournalRadius,
    gearTeethScrew,
    gearTeethRoller,
    gearEnabled,
    gearTopBaseZ,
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
    if (!finite(value)) issues.push(`${name} must be a finite number`);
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
  if (a.gearPressureAngle <= 0 || a.gearPressureAngle >= 35)
    issues.push("gearPressureAngle must be between 0 and 35 degrees");
  if (a.gearBacklash < 0) issues.push("gearBacklash must be >= 0");
  if (a.gearClearance < 0 || a.gearClearance > 0.6)
    issues.push("gearClearance must be between 0 and 0.6");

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

  const nutReach = a.nutLength / 2;
  if (nutReach > d.gearTopBaseZ - 0.5)
    issues.push(
      "nut is too long: it would run into the synchronising gears; shorten nutLength or move the gears out",
    );

  if (d.carrierOuterRadius <= d.centerDistance + d.carrierRollerHoleRadius + 0.5)
    issues.push(
      "carrier outer diameter is too small for the roller journals; increase carrierOuterDiameter",
    );
  if (d.carrierBoreRadius >= d.centerDistance - d.carrierRollerHoleRadius - 0.5)
    issues.push(
      "carrier bore and roller holes overlap; reduce carrierClearance or increase center distance",
    );

  const carrierOuterFace = Math.abs(d.carrierTopBaseZ) + a.carrierThickness;
  if (a.screwShaftLength / 2 < carrierOuterFace + 0.5)
    issues.push(
      "screw shaft is too short to pass through the carrier; increase screwShaftLength",
    );
  if (a.rollerJournalLength / 2 < carrierOuterFace + 0.5)
    issues.push(
      "roller journals are too short to pass through the carrier; increase rollerJournalLength",
    );

  if (d.gearEnabled) {
    if (
      !Number.isInteger(design.screw.d / (design.gearModule ?? 1)) ||
      !Number.isInteger(design.roller.d / (design.gearModule ?? 1))
    ) {
      issues.push(
        "gear teeth counts must be integers; adjust the module or pitch diameters",
      );
    }
    if (d.gearTeethScrew < 6 || d.gearTeethRoller < 6)
      issues.push("gear teeth counts must be at least 6 for the part generator");
    if (d.gearTeethScrew > 1000 || d.gearTeethRoller > 1000)
      issues.push("gear teeth counts must be at most 1000");
    const module = design.gearModule ?? 1;
    const screwGearRoot = module * (d.gearTeethScrew / 2 - 1 - a.gearClearance);
    const rollerGearRoot = module * (d.gearTeethRoller / 2 - 1 - a.gearClearance);
    if (d.gearBoreScrewRadius >= screwGearRoot)
      issues.push(
        "screw shaft is too wide for the screw gear root; reduce screwShaftDiameter or the module",
      );
    if (d.gearBoreRollerRadius >= rollerGearRoot)
      issues.push(
        "roller journal is too wide for the roller gear root; reduce rollerJournalDiameter",
      );
  } else {
    issues.push("synchronising gears are disabled (gearModule is zero)");
  }

  return [...new Set(issues)];
};
