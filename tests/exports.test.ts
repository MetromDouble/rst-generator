import { describe, expect, it } from "vitest";
import { buildInvertedDesign } from "../src/generators";
import { createDefaultForm, resolveDesignOptions } from "../src/parameters";
import { getProfileBundle } from "../src/export/profiles";
import { getCadData } from "../src/export/cadData";
import { getFreeCADMacro } from "../src/export/freecadMacro";
import { getSolidCraftScript } from "../src/export/solidcraft";
import { getStlBinary } from "../src/geometry/stl";
import { buildAssemblyModel } from "../src/geometry/parts";
import { buildZip } from "../src/export/zip";

const prepare = () => {
  const form = createDefaultForm();
  const design = buildInvertedDesign(resolveDesignOptions(form));
  return { form, design };
};

describe("export bundle", () => {
  it("contains the Python-compatible profile set", () => {
    const { form, design } = prepare();
    const files = getProfileBundle(design, form.profiles, {
      accessories: { ...form.accessories } as Record<string, number>,
    });
    const names = new Set(files.map((file) => file.name));
    expect(names.has("roller_axial_profile.svg")).toBe(true);
    expect(names.has("nut_transverse_profile.dxf")).toBe(true);
    expect(names.has("screw_coil_lead_profile.dxf")).toBe(true);
    expect(names.has("transverse_overlay.svg")).toBe(true);
    expect(names.has("design.json")).toBe(true);
    expect(names.has("nut_envelope_samples.csv")).toBe(true);

    const axial = files.find((file) => file.name === "roller_axial_profile.dxf");
    expect(axial?.content).toContain("70\n0");
    expect(axial?.content).not.toContain("70\n1");

    const report = JSON.parse(
      files.find((file) => file.name === "design.json")?.content ?? "{}",
    );
    expect(report.type).toBe("inverted planetary roller screw");
    expect(report.output_feed_mm_per_rev).toBeCloseTo(8 / 3, 12);
    expect(report.members.screw.profile_type).toBe("envelope");
    expect(Object.keys(report.accessories).length).toBe(16);
  });

  it("writes a valid binary STL header and triangle count", () => {
    const { form, design } = prepare();
    const assembly = buildAssemblyModel(
      design,
      form.accessories,
      form.mesh,
    );
    const buffer = getStlBinary(assembly.parts, true);
    const view = new DataView(buffer);
    expect(String.fromCharCode(...new Uint8Array(buffer, 0, 2))).toBe("RS");
    expect(view.getUint32(80, true)).toBe(assembly.triangleCount);
    expect(buffer.byteLength).toBe(84 + 50 * assembly.triangleCount);
  });

  it("generates FreeCAD and SolidCraft macros with the same part list", () => {
    const { form, design } = prepare();
    const cad = getCadData(design, form.accessories, form.mesh);
    expect(cad.parts).toHaveLength(15);
    expect(cad.members.screw.profile.kind).toBe("fourier");
    expect(cad.members.roller.profile.kind).toBe("sine");
    const freecad = getFreeCADMacro(cad);
    expect(freecad).toContain("Part.makeLoft");
    expect(freecad).toContain("Import.export");
    expect(freecad).toContain("RST_Assembly.FCStd");
    expect(freecad).toContain('"parts":');
    const solidcraft = getSolidCraftScript(
      design,
      form.accessories,
      form.mesh,
    );
    const script = JSON.parse(solidcraft) as {
      commands: Array<{ command: string; params?: Record<string, unknown> }>;
    };
    expect(script.commands.some((step) => step.command === "solid.coil")).toBe(
      true,
    );
    expect(
      script.commands.some(
        (step) =>
          step.command === "file.export" &&
          JSON.stringify(step).includes("RST_part_screw.step"),
      ),
    ).toBe(true);
  });

  it("writes zip archives with local file headers", () => {
    const archive = buildZip([{ name: "a.txt", data: "hello" }]);
    expect(archive[0]).toBe(0x50);
    expect(archive[1]).toBe(0x4b);
    expect(archive[2]).toBe(0x03);
    expect(archive[3]).toBe(0x04);
    expect(archive.length).toBeGreaterThan(22);
  });
});
