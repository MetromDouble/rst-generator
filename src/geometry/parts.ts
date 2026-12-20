import {
  ExtrudeGeometry,
  Path,
  Shape,
  type BufferGeometry,
} from "three";
import type { Design } from "../Design";
import {
  deriveAccessories,
  getAccessoryIssues,
  type AccessoryParameters,
} from "./accessories";
import { buildGearProfile } from "./gearProfile";
import {
  getAssemblyBounds,
  getMeshSettingsIssues,
  orientOutward,
  type MeshSettings,
  type PartKind,
  type PartModel,
  type RawMesh,
} from "./mesh";
import { buildExternalThreadMesh, buildNutMesh } from "./threadMesh";

export const PART_COLORS = {
  screw: "#9aa6b5",
  roller: "#c47a2c",
  nut: "#3f536d",
  gear: "#e0a52a",
  ringGear: "#d58f27",
  carrier: "#5f8f7b",
} as const;

export type LocalPartKey =
  | "screw"
  | "nut"
  | "roller"
  | "screwGear"
  | "ringGear"
  | "rollerGear"
  | "carrier";

/**
 * Placement-only description of one assembly occurrence.  It is shared by
 * the browser meshes and the CAD macro generators so both produce the same
 * part list and the same placements.
 */
export interface PartDescriptor {
  id: string;
  kind: PartKind;
  localKey: LocalPartKey;
  instance?: number;
  axial?: "top" | "bottom";
  color: string;
  rotationZ: number;
  translation: [number, number, number];
}

export const colorForKind = (kind: PartKind): string => {
  if (kind === "screw") return PART_COLORS.screw;
  if (kind === "roller") return PART_COLORS.roller;
  if (kind === "nut") return PART_COLORS.nut;
  if (kind === "carrier") return PART_COLORS.carrier;
  if (kind === "ringGear") return PART_COLORS.ringGear;
  return PART_COLORS.gear;
};

export const getPartDescriptors = (
  design: Design,
  accessories: AccessoryParameters,
): PartDescriptor[] => {
  const d = deriveAccessories(design, accessories);
  const descriptors: PartDescriptor[] = [];
  const n = design.rollerCount;

  descriptors.push({
    id: "screw",
    kind: "screw",
    localKey: "screw",
    color: PART_COLORS.screw,
    rotationZ: 0,
    translation: [0, 0, 0],
  });
  descriptors.push({
    id: "nut",
    kind: "nut",
    localKey: "nut",
    color: PART_COLORS.nut,
    rotationZ: 0,
    translation: [0, 0, 0],
  });

  for (let i = 0; i < n; i++) {
    const angle = (TAU * i) / n;
    descriptors.push({
      id: `roller-${i + 1}`,
      kind: "roller",
      localKey: "roller",
      instance: i + 1,
      color: PART_COLORS.roller,
      rotationZ: 0,
      translation: [
        d.centerDistance * Math.cos(angle),
        d.centerDistance * Math.sin(angle),
        0,
      ],
    });
  }

  if (d.includeGears) {
    for (const axial of ["top", "bottom"] as const) {
      if (d.gearScheme === "screw") {
        descriptors.push({
          id: `screw-gear-${axial}`,
          kind: "screwGear",
          localKey: "screwGear",
          axial,
          color: PART_COLORS.gear,
          rotationZ: 0,
          translation: [
            0,
            0,
            axial === "top" ? d.gearTopBaseZ : d.gearBottomBaseZ,
          ],
        });
      } else {
        descriptors.push({
          id: `ring-gear-${axial}`,
          kind: "ringGear",
          localKey: "ringGear",
          axial,
          color: PART_COLORS.ringGear,
          rotationZ: 0,
          translation: [
            0,
            0,
            axial === "top" ? d.gearTopBaseZ : d.gearBottomBaseZ,
          ],
        });
      }
    }

    const centralTeeth =
      d.gearScheme === "screw" ? d.gearTeethScrew : d.gearTeethRing;
    const teethRatio = centralTeeth / d.gearTeethRoller;
    for (let i = 0; i < n; i++) {
      const angle = (TAU * i) / n;
      const x = d.centerDistance * Math.cos(angle);
      const y = d.centerDistance * Math.sin(angle);
      // A tooth of the screw gear meets a tooth space of the roller gear at
      // the line of centres. The extra phase makes all planets mesh with the
      // central gear (the standard planetary assembly relation).
      const planetPhase =
        Math.PI - Math.PI / d.gearTeethRoller + angle * (1 + teethRatio);
      for (const axial of ["top", "bottom"] as const) {
        descriptors.push({
          id: `roller-${i + 1}-gear-${axial}`,
          kind: "rollerGear",
          localKey: "rollerGear",
          instance: i + 1,
          axial,
          color: PART_COLORS.gear,
          rotationZ: planetPhase,
          translation: [
            x,
            y,
            axial === "top" ? d.gearTopBaseZ : d.gearBottomBaseZ,
          ],
        });
      }
    }
  }

  if (d.includeCarriers) {
    for (const axial of ["top", "bottom"] as const) {
      descriptors.push({
        id: `carrier-${axial}`,
        kind: "carrier",
        localKey: "carrier",
        axial,
        color: PART_COLORS.carrier,
        rotationZ: 0,
        translation: [
          0,
          0,
          axial === "top" ? d.carrierTopBaseZ : d.carrierBottomBaseZ,
        ],
      });
    }
  }

  return descriptors;
};

const TAU = Math.PI * 2;

const addCircle = (path: Shape | Path, cx: number, cy: number, radius: number, n: number) => {
  for (let i = 0; i < n; i++) {
    const a = (TAU * i) / n;
    const x = cx + radius * Math.cos(a);
    const y = cy + radius * Math.sin(a);
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  path.closePath();
};

const geometryToRaw = (geometry: BufferGeometry): RawMesh => {
  const position = geometry.getAttribute("position");
  if (!position) throw new Error("extruded geometry has no positions");
  const positions = Float32Array.from(position.array as ArrayLike<number>);
  const index = geometry.getIndex();
  let indices: Uint32Array;
  if (index) {
    indices = Uint32Array.from(index.array as ArrayLike<number>);
  } else {
    indices = new Uint32Array(positions.length / 3);
    for (let i = 0; i < indices.length; i++) indices[i] = i;
  }
  return orientOutward({ positions, indices });
};

const buildExtrudedGear = (
  teeth: number,
  module: number,
  boreRadius: number,
  accessories: AccessoryParameters,
  settings: MeshSettings,
): RawMesh => {
  const profile = buildGearProfile({
    teeth,
    module,
    pressureAngleDeg: accessories.gearPressureAngle,
    backlash: accessories.gearBacklash,
    clearance: accessories.gearClearance,
    flankSamples: settings.gearProfileSamples,
  });
  const shape = new Shape();
  profile.outer.forEach(([x, y], i) => {
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  if (boreRadius > 0) {
    const hole = new Path();
    addCircle(hole, 0, 0, boreRadius, settings.circleSamples);
    shape.holes.push(hole);
  }
  const geometry = new ExtrudeGeometry(shape, {
    depth: accessories.gearFaceWidth,
    bevelEnabled: false,
    curveSegments: 1,
    steps: 1,
  });
  const raw = geometryToRaw(geometry);
  geometry.dispose();
  return raw;
};

const buildExtrudedCarrier = (
  design: Design,
  accessories: AccessoryParameters,
  settings: MeshSettings,
): RawMesh => {
  const d = deriveAccessories(design, accessories);
  const shape = new Shape();
  addCircle(shape, 0, 0, d.carrierOuterRadius, settings.circleSamples);

  const bore = new Path();
  addCircle(bore, 0, 0, d.carrierBoreRadius, settings.circleSamples);
  shape.holes.push(bore);

  for (let i = 0; i < design.rollerCount; i++) {
    const angle = (TAU * i) / design.rollerCount;
    const hole = new Path();
    addCircle(
      hole,
      d.centerDistance * Math.cos(angle),
      d.centerDistance * Math.sin(angle),
      d.carrierRollerHoleRadius,
      settings.circleSamples,
    );
    shape.holes.push(hole);
  }

  const geometry = new ExtrudeGeometry(shape, {
    depth: accessories.carrierThickness,
    bevelEnabled: false,
    curveSegments: 1,
    steps: 1,
  });
  const raw = geometryToRaw(geometry);
  geometry.dispose();
  return raw;
};

export interface AssemblyModel {
  parts: PartModel[];
  bounds: ReturnType<typeof getAssemblyBounds>;
  triangleCount: number;
  vertexCount: number;
  meshSettings: MeshSettings;
}

/**
 * Build the complete assembly as local meshes with simple rigid placements.
 * Threads and plain shafts are built as one closed boundary; gears and
 * carriers are extruded from 2D profiles.  Every returned mesh has its local
 * Z axis along the shaft.
 */
export const buildAssemblyModel = (
  design: Design,
  accessories: AccessoryParameters,
  meshSettings: MeshSettings,
): AssemblyModel => {
  const settingsIssues = getMeshSettingsIssues(meshSettings);
  if (settingsIssues.length) throw new Error(settingsIssues.join("; "));

  const issueList = getAccessoryIssues(design, accessories);
  if (issueList.length) throw new Error(issueList.join("; "));

  const d = deriveAccessories(design, accessories);
  const thetaSamples = meshSettings.thetaSamples;
  const axialSamplesPerPitch = meshSettings.axialSamplesPerPitch;

  const localMeshes: Partial<Record<LocalPartKey, RawMesh>> = {};
  localMeshes.screw = buildExternalThreadMesh(design.screw, {
    threadLength: accessories.threadLength,
    shaftRadius: d.screwShaftRadius,
    shaftLength: accessories.screwShaftLength,
    thetaSamples,
    axialSamplesPerPitch,
  });
  localMeshes.nut = buildNutMesh(design.nut, {
    length: accessories.nutLength,
    outerRadius: d.nutOuterRadius,
    thetaSamples,
    axialSamplesPerPitch,
  });
  localMeshes.roller = buildExternalThreadMesh(design.roller, {
    threadLength: accessories.threadLength,
    shaftRadius: d.rollerJournalRadius,
    shaftLength: accessories.rollerJournalLength,
    thetaSamples,
    axialSamplesPerPitch,
  });

  const module = d.gearModuleActive;
  if (d.includeGears) {
    if (!module) throw new Error("gear module is not available");
    if (d.gearScheme === "screw") {
      localMeshes.screwGear = buildExtrudedGear(
        d.gearTeethScrew,
        module,
        d.gearBoreScrewRadius,
        accessories,
        meshSettings,
      );
    } else {
      localMeshes.ringGear = buildExtrudedGear(
        d.gearTeethRing,
        module,
        d.gearBoreScrewRadius,
        accessories,
        meshSettings,
      );
    }
    localMeshes.rollerGear = buildExtrudedGear(
      d.gearTeethRoller,
      module,
      d.gearBoreRollerRadius,
      accessories,
      meshSettings,
    );
  }
  if (d.includeCarriers) {
    localMeshes.carrier = buildExtrudedCarrier(
      design,
      accessories,
      meshSettings,
    );
  }

  const parts: PartModel[] = getPartDescriptors(design, accessories).map(
    (descriptor) => {
      const mesh = localMeshes[descriptor.localKey];
      if (!mesh) throw new Error(`no local mesh for ${descriptor.localKey}`);
      return {
        ...descriptor,
        ...mesh,
        flatShaded:
          descriptor.kind === "screwGear" ||
          descriptor.kind === "ringGear" ||
          descriptor.kind === "rollerGear" ||
          descriptor.kind === "carrier",
      };
    },
  );

  const triangleCount = parts.reduce(
    (sum, part) => sum + part.indices.length / 3,
    0,
  );
  const vertexCount = parts.reduce(
    (sum, part) => sum + part.positions.length / 3,
    0,
  );

  return {
    parts,
    bounds: getAssemblyBounds(parts),
    triangleCount,
    vertexCount,
    meshSettings,
  };
};
