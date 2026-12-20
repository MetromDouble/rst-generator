import { describe, expect, it } from "vitest";
import { FIELD_GROUPS } from "../src/ui/fieldDefs";
import { createDefaultForm } from "../src/parameters";
import { t } from "../src/ui/i18n";

const getAtPath = (object: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((current, key) => {
    if (current && typeof current === "object") {
      return (current as Record<string, unknown>)[key];
    }
    return undefined;
  }, object);

describe("parameter panel", () => {
  it("maps every field to the form and has both translations", () => {
    const form = createDefaultForm();
    const keys = new Set<string>();
    for (const group of FIELD_GROUPS) {
      keys.add(group.titleKey);
      for (const subgroup of group.subgroups) {
        if (subgroup.titleKey) keys.add(subgroup.titleKey);
        for (const field of subgroup.fields) {
          expect(getAtPath(form, field.path)).not.toBeUndefined();
          if (field.autoFlagPath) {
            expect(getAtPath(form, field.autoFlagPath)).not.toBeUndefined();
          }
          keys.add(field.labelKey);
          if (field.unitKey) keys.add(field.unitKey);
          if (field.helpKey) keys.add(field.helpKey);
          if (field.kind === "select") {
            for (const option of field.options) keys.add(option.labelKey);
          }
        }
      }
    }
    for (const key of keys) {
      expect(t("ru", key)).not.toBe(key);
      expect(t("en", key)).not.toBe(key);
    }
  });
});
