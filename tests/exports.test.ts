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
    expect(Object.keys(report.accessories).length).toBe(22);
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

  it("supports the floating ring, the demo screw scheme and thread-only export", () => {
    const { form, design } = prepare();
    const ring = getCadData(design, form.accessories, form.mesh);
    expect(ring.gearScheme).toBe("ring");
    expect(ring.gears?.ring).toBeDefined();
    expect(ring.gears?.screw).toBeUndefined();
    expect(ring.gears?.ring?.teeth).toBe(28);
    expect(ring.parts.some((part) => part.kind === "ringGear")).toBe(true);

    const screwAcc = {
      ...form.accessories,
      gearScheme: "screw" as const,
    };
    const screwDesign = buildInvertedDesign(
      resolveDesignOptions({ ...form, accessories: screwAcc }),
    );
    const screw = getCadData(screwDesign, screwAcc, form.mesh);
    expect(screw.gears?.screw).toBeDefined();
    expect(screw.gears?.ring).toBeUndefined();
    expect(screw.gearScheme).toBe("screw");

    const threadOnly = {
      ...form.accessories,
      includeGears: false,
      includeCarriers: false,
    };
    const simple = getCadData(design, threadOnly, form.mesh);
    expect(simple.gears).toBeNull();
    expect(simple.parts.map((part) => part.id)).toEqual([
      "screw",
      "nut",
      "roller-1",
      "roller-2",
      "roller-3",
    ]);
    expect(getFreeCADMacro(simple)).toContain("if any(part[\"localKey\"] == \"carrier\"");
    const simpleScript = JSON.parse(
      getSolidCraftScript(design, threadOnly, form.mesh),
    ) as { commands: Array<{ command: string; params: Record<string, unknown> }> };
    expect(
      simpleScript.commands.some((step) =>
        JSON.stringify(step).includes("RingGearProfile"),
      ),
    ).toBe(false);
  });

  it("adds one extra lead at each end of every SolidCraft thread coil", () => {
    const { form, design } = prepare();
    const script = JSON.parse(
      getSolidCraftScript(design, form.accessories, form.mesh),
    ) as { commands: Array<{ command: string; params: Record<string, unknown> }> };
    const command = (name: string, key: string, value: unknown) =>
      script.commands.find(
        (step) => step.command === name && step.params[key] === value,
      );
    const screwLead = design.screw.getLead();
    const screwCore = command("solid.cylinder", "body_name", "Screw");
    expect(screwCore?.params.height).toBeCloseTo(
      form.accessories.threadLength + 2 * screwLead,
      10,
    );
    const screwCoil = command("solid.coil", "sketch", "ScrewThreadProfile");
    expect(screwCoil?.params.revolutions).toBeCloseTo(
      form.accessories.threadLength / screwLead + 1,
      10,
    );
    const nutLead = design.nut.getLead();
    const nutTool = command("solid.cylinder", "body_name", "NutTool");
    expect(nutTool?.params.height).toBeCloseTo(
      form.accessories.nutLength + 2 * nutLead,
      10,
    );
    const nutCoil = command("solid.coil", "sketch", "NutThreadProfile");
    expect(nutCoil?.params.revolutions).toBeCloseTo(
      form.accessories.nutLength / nutLead + 1,
      10,
    );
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
