import { describe, expect, it } from "vitest";
import { buildInvertedDesign } from "../src/generators";
import {
  DEFAULT_ACCESSORY_PARAMETERS,
  getAccessoryIssues,
} from "../src/geometry/accessories";
import {
  DEFAULT_MESH_SETTINGS,
  computeSignedVolume,
  type MeshSettings,
} from "../src/geometry/mesh";
import { buildAssemblyModel } from "../src/geometry/parts";

const demo = () =>
  buildInvertedDesign({
    rollerD: 6,
    rollerStarts: 1,
    rollerPitch: 4,
    rollerAmplitude: 0.4,
    rollerHand: "right",
    screwD: 12,
    screwStarts: 2,
    screwHand: "left",
    nutD: 24,
    nutStarts: 2,
    nutHand: "right",
    clearance: 0.45,
    screwProfileClearance: 0.6,
    rollerCount: 3,
    gearModule: 1,
  });

const fastMeshSettings: MeshSettings = {
  ...DEFAULT_MESH_SETTINGS,
  thetaSamples: 48,
  axialSamplesPerPitch: 8,
  gearProfileSamples: 8,
  circleSamples: 32,
};

describe("assembly mesh", () => {
  it("builds every part with positive volume and finite coordinates", () => {
    const design = demo();
    expect(getAccessoryIssues(design, DEFAULT_ACCESSORY_PARAMETERS)).toEqual([]);
    const assembly = buildAssemblyModel(
      design,
      DEFAULT_ACCESSORY_PARAMETERS,
      fastMeshSettings,
    );

    expect(assembly.parts).toHaveLength(15);
    const ids = new Set(assembly.parts.map((part) => part.id));
    expect(ids.size).toBe(15);
    expect(assembly.triangleCount).toBeGreaterThan(1000);

    for (const part of assembly.parts) {
      expect(part.positions.every(Number.isFinite)).toBe(true);
      expect(computeSignedVolume(part)).toBeGreaterThan(0);
    }

    expect(assembly.bounds.min[2]).toBeCloseTo(-30, 6);
    expect(assembly.bounds.max[2]).toBeCloseTo(30, 6);
  });

  it("returns closed, manifold part meshes", () => {
    const design = demo();
    const assembly = buildAssemblyModel(
      design,
      DEFAULT_ACCESSORY_PARAMETERS,
      fastMeshSettings,
    );
    for (const part of assembly.parts) {
      const canonical = new Uint32Array(part.positions.length / 3);
      const welded = new Map<string, number>();
      for (let i = 0; i < canonical.length; i++) {
        const key = [
          Math.round(part.positions[i * 3] * 1e5),
          Math.round(part.positions[i * 3 + 1] * 1e5),
          Math.round(part.positions[i * 3 + 2] * 1e5),
        ].join(",");
        let index = welded.get(key);
        if (index === undefined) {
          index = welded.size;
          welded.set(key, index);
        }
        canonical[i] = index;
      }
      const edges = new Map<string, number>();
      for (let i = 0; i < part.indices.length; i += 3) {
        for (let e = 0; e < 3; e++) {
          const a = canonical[part.indices[i + e]];
          const b = canonical[part.indices[i + ((e + 1) % 3)]];
          if (a === b) continue;
          const key = a < b ? `${a},${b}` : `${b},${a}`;
          edges.set(key, (edges.get(key) ?? 0) + 1);
        }
      }
      for (const count of edges.values()) expect(count).toBe(2);
    }
  });

  it("omits gears and carriers independently", () => {
    const design = demo();
    const threadOnly = {
      ...DEFAULT_ACCESSORY_PARAMETERS,
      includeGears: false,
      includeCarriers: false,
    };
    const none = buildAssemblyModel(design, threadOnly, fastMeshSettings);
    expect(none.parts.map((part) => part.id)).toEqual([
      "screw",
      "nut",
      "roller-1",
      "roller-2",
      "roller-3",
    ]);

    const withCarriers = {
      ...DEFAULT_ACCESSORY_PARAMETERS,
      includeGears: false,
    };
    const carriers = buildAssemblyModel(
      design,
      withCarriers,
      fastMeshSettings,
    );
    expect(carriers.parts.filter((part) => part.kind === "carrier")).toHaveLength(
      2,
    );
    expect(carriers.parts.some((part) => part.kind === "ringGear")).toBe(false);

    const withGears = {
      ...DEFAULT_ACCESSORY_PARAMETERS,
      includeCarriers: false,
    };
    const gears = buildAssemblyModel(design, withGears, fastMeshSettings);
    expect(gears.parts.filter((part) => part.kind === "ringGear")).toHaveLength(
      2,
    );
    expect(gears.parts.filter((part) => part.kind === "carrier")).toHaveLength(
      0,
    );
  });

  it("reports optional parts that cannot fit inside the nut", () => {
    const design = demo();
    const carrierIssues = getAccessoryIssues(design, {
      ...DEFAULT_ACCESSORY_PARAMETERS,
      carrierOuterDiameter: 30,
    });
    expect(carrierIssues.some((issue) => issue.includes("carrier does not fit"))).toBe(
      true,
    );
    const noCarrier = getAccessoryIssues(design, {
      ...DEFAULT_ACCESSORY_PARAMETERS,
      includeCarriers: false,
      carrierOuterDiameter: 30,
    });
    expect(noCarrier).toEqual([]);

    const gearIssues = getAccessoryIssues(design, {
      ...DEFAULT_ACCESSORY_PARAMETERS,
      rollerGearTeeth: 20,
    });
    expect(
      gearIssues.some((issue) => issue.includes("do not fit inside the nut")),
    ).toBe(true);
    const noGear = getAccessoryIssues(design, {
      ...DEFAULT_ACCESSORY_PARAMETERS,
      includeGears: false,
      rollerGearTeeth: 20,
    });
    expect(noGear).toEqual([]);
  });
});
