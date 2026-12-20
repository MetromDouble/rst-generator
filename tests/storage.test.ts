import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultForm } from "../src/parameters";
import {
  SLOT_COUNT,
  deleteSlot,
  loadAutoSave,
  loadSlots,
  sanitizeForm,
  sanitizeView,
  saveAutoSave,
  saveSlot,
  storageAvailable,
} from "../src/ui/storage";

const memoryStorage = (): Storage => {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    clear: () => data.clear(),
    key: (index) => Array.from(data.keys())[index] ?? null,
    get length() {
      return data.size;
    },
  };
};

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("stored settings", () => {
  it("sanitizes untrusted form data and keeps defaults for bad values", () => {
    const raw = {
      transmission: {
        rollerD: 7.5,
        rollerStarts: 2,
        screwAutoDiameter: false,
        screwD: 12,
      },
      accessories: {
        includeGears: false,
        gearScheme: "screw",
        carrierOuterDiameter: 30,
        rollerGearTeeth: 2.2,
        unknown: 1,
      },
      profiles: { transverseSamples: 500, axialSamples: -3 },
    };
    const form = sanitizeForm(raw);
    expect(form.transmission.rollerD).toBe(7.5);
    expect(form.transmission.rollerStarts).toBe(2);
    expect(form.transmission.screwAutoDiameter).toBe(false);
    expect(form.accessories.includeGears).toBe(false);
    expect(form.accessories.gearScheme).toBe("screw");
    expect(form.accessories.carrierOuterDiameter).toBe(30);
    expect(form.accessories.rollerGearTeeth).toBe(8);
    expect(form.profiles.transverseSamples).toBe(500);
    expect(form.profiles.axialSamples).toBe(601);
    expect(sanitizeView({ smoothShading: false }).smoothShading).toBe(false);
    expect(sanitizeView({ smoothShading: "no" }).smoothShading).toBe(true);
    expect(sanitizeForm(null)).toEqual(createDefaultForm());
  });

  it("stores and restores the auto-saved form and view", () => {
    expect(storageAvailable()).toBe(true);
    const form = createDefaultForm();
    form.transmission.rollerD = 7;
    form.accessories.includeGears = false;
    const ok = saveAutoSave({
      form,
      view: { smoothShading: false },
    });
    expect(ok).toBe(true);
    const loaded = loadAutoSave();
    expect(loaded?.form.transmission.rollerD).toBe(7);
    expect(loaded?.form.accessories.includeGears).toBe(false);
    expect(loaded?.view.smoothShading).toBe(false);
    expect(loaded?.savedAt).toBeGreaterThan(0);
  });

  it("supports six independent manual slots", () => {
    const form = createDefaultForm();
    form.transmission.rollerD = 8.5;
    expect(loadSlots()).toHaveLength(SLOT_COUNT);
    expect(saveSlot(2, { form, view: { smoothShading: true } })).toBe(true);
    expect(loadSlots()[2]?.form.transmission.rollerD).toBe(8.5);
    expect(loadSlots()[0]).toBeNull();
    expect(deleteSlot(2)).toBe(true);
    expect(loadSlots()[2]).toBeNull();
    expect(deleteSlot(99)).toBe(false);
  });

  it("ignores broken JSON and unknown versions", () => {
    localStorage.setItem("rst-autosave", "{broken");
    expect(loadAutoSave()).toBeNull();
    localStorage.setItem(
      "rst-autosave",
      JSON.stringify({ version: 999, form: {}, view: {} }),
    );
    expect(loadAutoSave()).toBeNull();
    localStorage.setItem(
      "rst-slots",
      JSON.stringify({ version: 999, slots: [{}] }),
    );
    expect(loadSlots().every((slot) => slot === null)).toBe(true);
  });
});
