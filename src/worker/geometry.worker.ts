import { serializeDesign } from "../designSnapshot";
import { buildInvertedDesign } from "../generators";
import { buildAssemblyModel } from "../geometry/parts";
import type { Design } from "../Design";
import { resolveDesignOptions, type GeneratorForm } from "../parameters";
import type { GeometryRequest, GeometryResponse } from "./protocol";

type WorkerContext = {
  onmessage: ((event: MessageEvent<GeometryRequest>) => void) | null;
  postMessage: (message: GeometryResponse) => void;
};

const context = self as unknown as WorkerContext;

let cachedKey = "";
let cachedDesign: Design | null = null;

const getDesign = (form: GeneratorForm): Design => {
  const options = resolveDesignOptions(form);
  const key = JSON.stringify(options);
  if (cachedDesign && key === cachedKey) return cachedDesign;
  cachedDesign = buildInvertedDesign(options);
  cachedKey = key;
  return cachedDesign;
};

context.onmessage = (event) => {
  const request = event.data;
  try {
    const design = getDesign(request.form);
    if (request.type === "design") {
      context.postMessage({
        type: "design",
        id: request.id,
        ok: true,
        snapshot: serializeDesign(design),
      });
    } else {
      const model = buildAssemblyModel(
        design,
        request.form.accessories,
        request.form.mesh,
      );
      context.postMessage({
        type: "assembly",
        id: request.id,
        ok: true,
        model,
      });
    }
  } catch (error) {
    context.postMessage({
      type: request.type,
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
