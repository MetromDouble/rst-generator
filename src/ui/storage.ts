import { createDefaultForm, type GeneratorForm } from "../parameters";
import { FIELD_GROUPS, type FieldDef } from "./fieldDefs";

export const SLOT_COUNT = 6;

const AUTO_SAVE_KEY = "rst-autosave";
const SLOTS_KEY = "rst-slots";
const STORAGE_VERSION = 1;

export interface StoredView {
  smoothShading: boolean;
}

export interface StoredProject {
  form: GeneratorForm;
  view: StoredView;
}

export interface StoredSlot extends StoredProject {
  savedAt: number;
}

export interface StoredAutoSave extends StoredProject {
  savedAt: number;
}

type UnknownRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is UnknownRecord =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const getAtPath = (object: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((current, key) => {
    if (current && typeof current === "object") {
      return (current as UnknownRecord)[key];
    }
    return undefined;
  }, object);

const setAtPath = (object: UnknownRecord, path: string, value: unknown) => {
  const keys = path.split(".");
  let current = object;
  for (let i = 0; i < keys.length - 1; i++) {
    const next = current[keys[i]];
    if (!isRecord(next)) return;
    current = next;
  }
  current[keys[keys.length - 1]] = value;
};

const numberMatches = (
  def: Extract<FieldDef, { kind: "number" }>,
  value: unknown,
): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= def.min &&
  value <= def.max &&
  (!def.integer || Number.isInteger(value));

/**
 * Rebuild a form from untrusted localStorage data.  Unknown fields are
 * dropped, missing fields fall back to defaults and malformed values are
 * ignored.  This keeps old saves usable after new parameters are added.
 */
export const sanitizeForm = (raw: unknown): GeneratorForm => {
  const form = createDefaultForm();
  if (!isRecord(raw)) return form;

  for (const group of FIELD_GROUPS) {
    for (const subgroup of group.subgroups) {
      for (const field of subgroup.fields) {
        const value = getAtPath(raw, field.path);
        if (field.kind === "number" && numberMatches(field, value)) {
          setAtPath(form as unknown as UnknownRecord, field.path, value);
        } else if (
          field.kind === "select" &&
          typeof value === "string" &&
          field.options.some((option) => option.value === value)
        ) {
          setAtPath(form as unknown as UnknownRecord, field.path, value);
        } else if (field.kind === "checkbox" && typeof value === "boolean") {
          setAtPath(form as unknown as UnknownRecord, field.path, value);
        }

        if (field.kind !== "checkbox" && field.autoFlagPath) {
          const auto = getAtPath(raw, field.autoFlagPath);
          if (typeof auto === "boolean") {
            setAtPath(form as unknown as UnknownRecord, field.autoFlagPath, auto);
          }
        }
      }
    }
  }
  return form;
};

export const sanitizeView = (raw: unknown): StoredView => {
  if (!isRecord(raw)) return { smoothShading: true };
  return {
    smoothShading:
      typeof raw.smoothShading === "boolean" ? raw.smoothShading : true,
  };
};

const parseRecord = (key: string): UnknownRecord | null => {
  try {
    const text = localStorage.getItem(key);
    if (!text) return null;
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const storedAt = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

export const loadAutoSave = (): StoredAutoSave | null => {
  const raw = parseRecord(AUTO_SAVE_KEY);
  if (!raw || raw.version !== STORAGE_VERSION || !isRecord(raw.form)) {
    return null;
  }
  return {
    savedAt: storedAt(raw.savedAt),
    form: sanitizeForm(raw.form),
    view: sanitizeView(raw.view),
  };
};

export const saveAutoSave = (project: StoredProject): boolean => {
  try {
    localStorage.setItem(
      AUTO_SAVE_KEY,
      JSON.stringify({
        version: STORAGE_VERSION,
        savedAt: Date.now(),
        form: project.form,
        view: project.view,
      }),
    );
    return true;
  } catch {
    return false;
  }
};

export const loadSlots = (): Array<StoredSlot | null> => {
  const empty = Array.from({ length: SLOT_COUNT }, () => null);
  const raw = parseRecord(SLOTS_KEY);
  if (!raw || raw.version !== STORAGE_VERSION || !Array.isArray(raw.slots)) {
    return empty;
  }
  const savedSlots = raw.slots;
  return empty.map((_, index) => {
    const entry = savedSlots[index];
    if (!isRecord(entry) || !isRecord(entry.form)) return null;
    return {
      savedAt: storedAt(entry.savedAt),
      form: sanitizeForm(entry.form),
      view: sanitizeView(entry.view),
    };
  });
};

const writeSlots = (slots: Array<StoredSlot | null>): boolean => {
  try {
    localStorage.setItem(
      SLOTS_KEY,
      JSON.stringify({ version: STORAGE_VERSION, slots }),
    );
    return true;
  } catch {
    return false;
  }
};

export const saveSlot = (
  index: number,
  project: StoredProject,
): boolean => {
  if (!Number.isInteger(index) || index < 0 || index >= SLOT_COUNT) {
    return false;
  }
  const slots = loadSlots();
  slots[index] = {
    savedAt: Date.now(),
    form: project.form,
    view: project.view,
  };
  return writeSlots(slots);
};

export const deleteSlot = (index: number): boolean => {
  if (!Number.isInteger(index) || index < 0 || index >= SLOT_COUNT) {
    return false;
  }
  const slots = loadSlots();
  slots[index] = null;
  return writeSlots(slots);
};

export const storageAvailable = (): boolean => {
  try {
    const key = "rst-storage-test";
    localStorage.setItem(key, "1");
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
};
