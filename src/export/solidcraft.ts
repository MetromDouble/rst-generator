import type { Design } from "../Design";
import {
  deriveAccessories,
  getAccessoryIssues,
  type AccessoryParameters,
} from "../geometry/accessories";
import { buildGearProfile } from "../geometry/gearProfile";
import type { MeshSettings } from "../geometry/mesh";
import {
  getPartDescriptors,
  PART_COLORS,
  type PartDescriptor,
} from "../geometry/parts";
import { getDxfString } from "../exporters";
import { getAxialClosedProfileData, getMember } from "./profiles";

export interface SolidCraftCommand {
  command: string;
  params: Record<string, unknown>;
}

const cap = (text: string) => text[0].toUpperCase() + text.slice(1);

/**
 * SolidCraft body names.  They are deliberately stable because the generated
 * script refers to bodies by name for cuts, moves and per-part exports.
 */
export const getSolidCraftBodyName = (descriptor: PartDescriptor): string => {
  switch (descriptor.kind) {
    case "screw":
      return "Screw";
    case "nut":
      return "Nut";
    case "roller":
      return `Roller_${descriptor.instance}`;
    case "screwGear":
      return `ScrewGear_${cap(descriptor.axial ?? "")}`;
    case "ringGear":
      return `RingGear_${cap(descriptor.axial ?? "")}`;
    case "rollerGear":
      return `RollerGear_${descriptor.instance}_${cap(descriptor.axial ?? "")}`;
    case "carrier":
      return `Carrier_${cap(descriptor.axial ?? "")}`;
  }
};

const circle = (radius: number, samples: number): [number, number][] =>
  Array.from({ length: samples }, (_, i) => {
    const a = (2 * Math.PI * i) / samples;
    return [radius * Math.cos(a), radius * Math.sin(a)] as [number, number];
  });

const gearDxfWithBore = (
  teeth: number,
  module: number,
  boreRadius: number,
  accessories: AccessoryParameters,
  mesh: MeshSettings,
): string => {
  const profile = buildGearProfile({
    teeth,
    module,
    pressureAngleDeg: accessories.gearPressureAngle,
    backlash: accessories.gearBacklash,
    clearance: accessories.gearClearance,
    flankSamples: mesh.gearProfileSamples,
  });
  return getDxfString(
    [profile.outer, circle(boreRadius, mesh.circleSamples)],
    ["gear", "bore"],
    [true, true],
  );
};

const threadDxf = (
  design: Design,
  key: "screw" | "roller" | "nut",
  mesh: MeshSettings,
): { dxf: string; lowerRadius: number } => {
  const member = getMember(design, key);
  const samplesPerPitch = Math.max(65, mesh.axialSamplesPerPitch * 4);
  const profile = getAxialClosedProfileData(
    member,
    samplesPerPitch * member.starts,
    member.starts,
  );
  const lowerRadius = member.getMeanRadius() - member.amplitude - 0.25;
  if (!(lowerRadius > 0)) {
    throw new Error(`${key}: thread root is below the axis; reduce amplitude`);
  }
  return {
    dxf: getDxfString([profile], [key], [true]),
    lowerRadius,
  };
};

/**
 * Generate a self-contained SolidCraft command script.
 *
 * The script uses the same proven modeling strategy as the reference
 * SolidCraft demonstration: insert the closed coil profile DXF, sweep it with
 * solid.coil, trim the body, then add shafts, gears, carriers and colours.
 * It finishes with native .sc and STEP/STL exports, including per-part files.
 */
export const getSolidCraftScript = (
  design: Design,
  accessories: AccessoryParameters,
  mesh: MeshSettings,
): string => {
  const issues = getAccessoryIssues(design, accessories);
  if (issues.length) throw new Error(issues.join("; "));

  const d = deriveAccessories(design, accessories);

  const descriptors = getPartDescriptors(design, accessories);
  const commands: SolidCraftCommand[] = [];
  const add = (command: string, params: Record<string, unknown>) =>
    commands.push({ command, params });

  const addSketch = (name: string, plane: "XZ" | "XY", dxf: string) => {
    add("sketch.create", { plane, name });
    add("sketch.insert_dxf", { text: dxf, at: [0, 0], align: "origin" });
    add("sketch.finish", {});
  };

  const addExternalThread = (
    key: "screw" | "roller",
    bodyName: string,
    sketchName: string,
    trimName: string,
    shaftRadius: number,
    shaftLength: number,
    clockwise: boolean,
  ) => {
    const member = getMember(design, key);
    const lead = member.getLead();
    const length = accessories.threadLength;
    // A coil sketch spans one whole lead.  Sweeping it over N turns covers
    // (N + 1) leads, and the ends of that sweep are the most expensive to
    // trim correctly.  One extra lead beyond each final end is required:
    // with only `length + lead` the thread is still one turn short at both
    // ends after the trim.  The extra material is removed by the trim below.
    const buildLength = length + 2 * lead;
    const { dxf, lowerRadius } = threadDxf(design, key, mesh);
    const trimRadius = Math.max(20, member.getMeanRadius() + member.amplitude + 5);
    add("solid.cylinder", {
      radius: lowerRadius,
      height: buildLength,
      base: [0, 0, -lead / 2],
      axis: "Z",
      operation: "new",
      body_name: bodyName,
    });
    addSketch(sketchName, "XZ", dxf);
    add("solid.coil", {
      sketch: sketchName,
      pitch: lead,
      revolutions: (buildLength - lead) / lead,
      axis: "Z",
      base: [0, 0, 0],
      operation: "join",
      targets: [bodyName],
      clockwise,
    });
    add("solid.move", {
      bodies: [bodyName],
      translate: [0, 0, -(buildLength - lead) / 2],
    });
    add("solid.cylinder", {
      radius: trimRadius,
      height: length,
      base: [0, 0, -length / 2],
      axis: "Z",
      operation: "new",
      body_name: trimName,
    });
    add("solid.combine", {
      target: bodyName,
      tools: [trimName],
      operation: "intersect",
    });
    add("solid.cylinder", {
      radius: shaftRadius,
      height: shaftLength,
      base: [0, 0, -shaftLength / 2],
      axis: "Z",
      operation: "join",
      targets: [bodyName],
    });
  };

  addExternalThread(
    "screw",
    "Screw",
    "ScrewThreadProfile",
    "ScrewTrim",
    d.screwShaftRadius,
    accessories.screwShaftLength,
    design.screw.hand === "left",
  );

  const rollerNames: string[] = [];
  for (let i = 0; i < design.rollerCount; i++) {
    rollerNames.push(`Roller_${i + 1}`);
  }
  addExternalThread(
    "roller",
    rollerNames[0],
    "RollerThreadProfile_1",
    "RollerTrim_1",
    d.rollerJournalRadius,
    accessories.rollerJournalLength,
    design.roller.hand === "left",
  );

  const nutMember = design.nut;
  const nutLead = nutMember.getLead();
  const nutLength = accessories.nutLength;
  // Same one-lead margin at each end as for the external threads above.
  const nutBuildLength = nutLength + 2 * nutLead;
  const nutProfile = threadDxf(design, "nut", mesh);
  const nutTrimRadius = Math.max(
    20,
    nutMember.getMeanRadius() + nutMember.amplitude + 5,
  );
  add("solid.cylinder", {
    radius: nutProfile.lowerRadius,
    height: nutBuildLength,
    base: [0, 0, -nutLead / 2],
    axis: "Z",
    operation: "new",
    body_name: "NutTool",
  });
  addSketch("NutThreadProfile", "XZ", nutProfile.dxf);
  add("solid.coil", {
    sketch: "NutThreadProfile",
    pitch: nutLead,
    revolutions: (nutBuildLength - nutLead) / nutLead,
    axis: "Z",
    base: [0, 0, 0],
    operation: "join",
    targets: ["NutTool"],
    clockwise: nutMember.hand === "left",
  });
  add("solid.move", {
    bodies: ["NutTool"],
    translate: [0, 0, -(nutBuildLength - nutLead) / 2],
  });
  add("solid.cylinder", {
    radius: nutTrimRadius,
    height: nutLength,
    base: [0, 0, -nutLength / 2],
    axis: "Z",
    operation: "new",
    body_name: "NutTrim",
  });
  add("solid.combine", {
    target: "NutTool",
    tools: ["NutTrim"],
    operation: "intersect",
  });
  add("solid.cylinder", {
    radius: d.nutOuterRadius,
    height: nutLength,
    base: [0, 0, -nutLength / 2],
    axis: "Z",
    operation: "new",
    body_name: "Nut",
  });
  add("solid.combine", {
    target: "Nut",
    tools: ["NutTool"],
    operation: "cut",
  });

  if (d.includeGears) {
    const module = d.gearModuleActive;
    if (!module) throw new Error("gear module is unavailable");
    if (d.gearScheme === "screw") {
      addSketch(
        "ScrewGearProfile",
        "XY",
        gearDxfWithBore(
          d.gearTeethScrew,
          module,
          d.gearBoreScrewRadius,
          accessories,
          mesh,
        ),
      );
    } else {
      addSketch(
        "RingGearProfile",
        "XY",
        gearDxfWithBore(
          d.gearTeethRing,
          module,
          d.gearBoreScrewRadius,
          accessories,
          mesh,
        ),
      );
    }
    addSketch(
      "RollerGearProfile",
      "XY",
      gearDxfWithBore(
        d.gearTeethRoller,
        module,
        d.gearBoreRollerRadius,
        accessories,
        mesh,
      ),
    );
  }

  for (const descriptor of descriptors) {
    if (
      descriptor.kind !== "screwGear" &&
      descriptor.kind !== "ringGear" &&
      descriptor.kind !== "rollerGear"
    )
      continue;
    const bodyName = getSolidCraftBodyName(descriptor);
    add("solid.extrude", {
      sketch:
        descriptor.kind === "screwGear"
          ? "ScrewGearProfile"
          : descriptor.kind === "ringGear"
            ? "RingGearProfile"
            : "RollerGearProfile",
      distance: accessories.gearFaceWidth,
      operation: "new",
      body_name: bodyName,
    });
    add("solid.move", {
      bodies: [bodyName],
      axis: [0, 0, 1],
      angle: `${(descriptor.rotationZ * 180) / Math.PI} deg`,
      origin: [0, 0, 0],
      translate: descriptor.translation,
    });
  }

  for (const descriptor of descriptors) {
    if (descriptor.kind !== "carrier") continue;
    const bodyName = getSolidCraftBodyName(descriptor);
    const baseZ = descriptor.translation[2];
    add("solid.cylinder", {
      radius: d.carrierOuterRadius,
      height: accessories.carrierThickness,
      base: [0, 0, baseZ],
      axis: "Z",
      operation: "new",
      body_name: bodyName,
    });
    const cutHeight = accessories.carrierThickness + 0.2;
    const cutBase = baseZ - 0.1;
    add("solid.cylinder", {
      radius: d.carrierBoreRadius,
      height: cutHeight,
      base: [0, 0, cutBase],
      axis: "Z",
      operation: "cut",
      targets: [bodyName],
    });
    for (let i = 0; i < design.rollerCount; i++) {
      const angle = (2 * Math.PI * i) / design.rollerCount;
      add("solid.cylinder", {
        radius: d.carrierRollerHoleRadius,
        height: cutHeight,
        base: [
          d.centerDistance * Math.cos(angle),
          d.centerDistance * Math.sin(angle),
          cutBase,
        ],
        axis: "Z",
        operation: "cut",
        targets: [bodyName],
      });
    }
  }

  // Move the original roller out of the origin and copy the rest of the set.
  if (design.rollerCount > 0) {
    add("solid.move", {
      bodies: [rollerNames[0]],
      translate: [d.centerDistance, 0, 0],
    });
    for (let i = 1; i < design.rollerCount; i++) {
      const angle = (2 * Math.PI * i) / design.rollerCount;
      const x = d.centerDistance * Math.cos(angle);
      const y = d.centerDistance * Math.sin(angle);
      add("solid.move", {
        bodies: [rollerNames[0]],
        translate: [x - d.centerDistance, y, 0],
        copy: true,
        body_name: rollerNames[i],
      });
    }
  }

  // Restrained colours for the visual design.
  const byKind = (kind: PartDescriptor["kind"]) =>
    descriptors
      .filter((descriptor) => descriptor.kind === kind)
      .map((descriptor) => getSolidCraftBodyName(descriptor));
  const colorGroups: Array<[PartDescriptor["kind"], string]> = [
    ["screw", PART_COLORS.screw],
    ["roller", PART_COLORS.roller],
    ["nut", PART_COLORS.nut],
    ["screwGear", PART_COLORS.gear],
    ["ringGear", PART_COLORS.ringGear],
    ["rollerGear", PART_COLORS.gear],
    ["carrier", PART_COLORS.carrier],
  ];
  for (const [kind, color] of colorGroups) {
    const bodies = byKind(kind);
    if (bodies.length) add("appearance.assign", { bodies, color });
  }

  const chord = Math.min(
    1,
    Math.max(
      0.001,
      design.roller.pitch /
        (Math.max(4, mesh.axialSamplesPerPitch) * 8),
    ),
  );

  add("file.save", { path: "RST_Assembly.sc", overwrite: true });
  add("file.export", { path: "RST_Assembly.step" });
  add("file.export", { path: "RST_Assembly.stl", chord });
  for (const descriptor of descriptors) {
    const bodyName = getSolidCraftBodyName(descriptor);
    add("file.export", {
      path: `RST_part_${descriptor.id}.step`,
      bodies: [bodyName],
    });
    add("file.export", {
      path: `RST_part_${descriptor.id}.stl`,
      bodies: [bodyName],
      chord,
    });
  }

  return JSON.stringify({ commands }, null, 2);
};
