import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildInvertedDesign } from "../src/generators";
import { createDefaultForm, resolveDesignOptions } from "../src/parameters";
import { getCadData } from "../src/export/cadData";
import { getFreeCADMacro } from "../src/export/freecadMacro";
import { getSolidCraftScript } from "../src/export/solidcraft";

const form = createDefaultForm();
const design = buildInvertedDesign(resolveDesignOptions(form));
const data = getCadData(design, form.accessories, form.mesh);
const outDir = process.argv[2] ?? path.resolve("tmp-demo");
mkdirSync(outDir, { recursive: true });
const target = path.join(outDir, "RST_FreeCAD.FCMacro");
writeFileSync(target, getFreeCADMacro(data), "utf8");
console.log(`wrote ${target}`);

const solidCraft = path.join(outDir, "RST_SolidCraft.json");
writeFileSync(
  solidCraft,
  getSolidCraftScript(design, form.accessories, form.mesh),
  "utf8",
);
console.log(`wrote ${solidCraft}`);
