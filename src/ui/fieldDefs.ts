import type { GeneratorForm } from "../parameters";
import {
  resolveNutDiameter,
  resolveNutHand,
  resolveScrewDiameter,
  resolveScrewStarts,
} from "../parameters";

export interface NumberFieldDef {
  kind: "number";
  path: string;
  labelKey: string;
  unitKey?: string;
  min: number;
  max: number;
  integer?: boolean;
  helpKey?: string;
  autoFlagPath?: string;
  autoResolve?: (form: GeneratorForm) => number;
}

export interface SelectFieldDef {
  kind: "select";
  path: string;
  labelKey: string;
  options: Array<{ value: string; labelKey: string }>;
  helpKey?: string;
  autoFlagPath?: string;
  autoResolve?: (form: GeneratorForm) => string;
}

export interface CheckboxFieldDef {
  kind: "checkbox";
  path: string;
  labelKey: string;
  helpKey?: string;
}

export type FieldDef = NumberFieldDef | SelectFieldDef | CheckboxFieldDef;

export interface FieldSubgroupDef {
  titleKey?: string;
  fields: FieldDef[];
}

export interface FieldGroupDef {
  id: string;
  titleKey: string;
  open: boolean;
  subgroups: FieldSubgroupDef[];
}

const handOptions = [
  { value: "right", labelKey: "hand.right" },
  { value: "left", labelKey: "hand.left" },
];

const number = (
  path: string,
  labelKey: string,
  unitKey: string | undefined,
  min: number,
  max: number,
  extra: Partial<NumberFieldDef> = {},
): NumberFieldDef => ({
  kind: "number",
  path,
  labelKey,
  unitKey,
  min,
  max,
  ...extra,
});

const checkbox = (
  path: string,
  labelKey: string,
  extra: Partial<CheckboxFieldDef> = {},
): CheckboxFieldDef => ({
  kind: "checkbox",
  path,
  labelKey,
  ...extra,
});

export const FIELD_GROUPS: FieldGroupDef[] = [
  {
    id: "assembly",
    titleKey: "group.assembly",
    open: true,
    subgroups: [
      {
        titleKey: "subgroup.assemblyOptions",
        fields: [
          checkbox(
            "accessories.includeGears",
            "field.assembly.includeGears",
            { helpKey: "help.assembly.includeGears" },
          ),
          {
            kind: "select",
            path: "accessories.gearScheme",
            labelKey: "field.assembly.gearScheme",
            options: [
              { value: "ring", labelKey: "gearScheme.ring" },
              { value: "screw", labelKey: "gearScheme.screw" },
            ],
            helpKey: "help.assembly.gearScheme",
          },
          checkbox(
            "accessories.includeCarriers",
            "field.assembly.includeCarriers",
            { helpKey: "help.assembly.includeCarriers" },
          ),
        ],
      },
    ],
  },
  {
    id: "transmission",
    titleKey: "group.transmission",
    open: true,
    subgroups: [
      {
        titleKey: "subgroup.roller",
        fields: [
          number(
            "transmission.rollerD",
            "field.roller.diameter",
            "unit.mm",
            0.1,
            2000,
            { integer: false },
          ),
          number(
            "transmission.rollerStarts",
            "field.roller.starts",
            undefined,
            1,
            64,
            { integer: true },
          ),
          number(
            "transmission.rollerPitch",
            "field.roller.pitch",
            "unit.mm",
            0.05,
            1000,
            { integer: false },
          ),
          number(
            "transmission.rollerAmplitude",
            "field.roller.amplitude",
            "unit.mm",
            0,
            1000,
            { integer: false },
          ),
          {
            kind: "select",
            path: "transmission.rollerHand",
            labelKey: "field.roller.hand",
            options: handOptions,
          },
          number(
            "transmission.rollerRadialOffset",
            "field.roller.radialOffset",
            "unit.mm",
            -1000,
            1000,
            { integer: false, helpKey: "help.roller.radialOffset" },
          ),
        ],
      },
      {
        titleKey: "subgroup.screw",
        fields: [
          number(
            "transmission.screwD",
            "field.screw.diameter",
            "unit.mm",
            0.1,
            4000,
            {
              integer: false,
              autoFlagPath: "transmission.screwAutoDiameter",
              autoResolve: resolveScrewDiameter,
            },
          ),
          number(
            "transmission.screwStarts",
            "field.screw.starts",
            undefined,
            1,
            128,
            {
              integer: true,
              autoFlagPath: "transmission.screwAutoStarts",
              autoResolve: resolveScrewStarts,
            },
          ),
          {
            kind: "select",
            path: "transmission.screwHand",
            labelKey: "field.screw.hand",
            options: handOptions,
          },
          number(
            "transmission.screwProfileClearance",
            "field.screw.profileClearance",
            "unit.mm",
            0,
            1000,
            {
              integer: false,
              helpKey: "help.screw.profileClearance",
            },
          ),
        ],
      },
      {
        titleKey: "subgroup.nut",
        fields: [
          number(
            "transmission.nutD",
            "field.nut.diameter",
            "unit.mm",
            0.1,
            6000,
            {
              integer: false,
              autoFlagPath: "transmission.nutAutoDiameter",
              autoResolve: resolveNutDiameter,
            },
          ),
          number(
            "transmission.nutStarts",
            "field.nut.starts",
            undefined,
            1,
            128,
            { integer: true },
          ),
          {
            kind: "select",
            path: "transmission.nutHand",
            labelKey: "field.nut.hand",
            options: handOptions,
            autoFlagPath: "transmission.nutAutoHand",
            autoResolve: (form) => resolveNutHand(form),
          },
          number(
            "transmission.nutClearance",
            "field.nut.clearance",
            "unit.mm",
            0,
            1000,
            { integer: false, helpKey: "help.nut.clearance" },
          ),
        ],
      },
      {
        titleKey: "subgroup.common",
        fields: [
          number(
            "transmission.rollerCount",
            "field.common.rollerCount",
            undefined,
            1,
            24,
            { integer: true },
          ),
        ],
      },
    ],
  },
  {
    id: "profile",
    titleKey: "group.profile",
    open: true,
    subgroups: [
      {
        titleKey: "subgroup.profile2d",
        fields: [
          number(
            "profiles.transverseSamples",
            "field.profile.transverseSamples",
            undefined,
            16,
            20000,
            { integer: true },
          ),
          number(
            "profiles.axialSamples",
            "field.profile.axialSamples",
            undefined,
            2,
            20000,
            {
              integer: true,
              helpKey: "help.profile.axialSamples",
            },
          ),
          number(
            "profiles.coilSamples",
            "field.profile.coilSamples",
            undefined,
            8,
            5000,
            {
              integer: true,
              helpKey: "help.profile.coilSamples",
            },
          ),
        ],
      },
      {
        titleKey: "subgroup.envelope",
        fields: [
          number(
            "transmission.envelopeZSamples",
            "field.envelope.zSamples",
            undefined,
            5,
            20000,
            {
              integer: true,
              helpKey: "help.envelope.zSamples",
            },
          ),
          number(
            "transmission.envelopeTimeSamples",
            "field.envelope.timeSamples",
            undefined,
            16,
            20000,
            {
              integer: true,
              helpKey: "help.envelope.timeSamples",
            },
          ),
          number(
            "transmission.envelopeHarmonics",
            "field.envelope.harmonics",
            undefined,
            1,
            64,
            {
              integer: true,
              helpKey: "help.envelope.harmonics",
            },
          ),
        ],
      },
    ],
  },
  {
    id: "hardware",
    titleKey: "group.hardware",
    open: false,
    subgroups: [
      {
        titleKey: "subgroup.threads",
        fields: [
          number(
            "accessories.threadLength",
            "field.hardware.threadLength",
            "unit.mm",
            0.1,
            5000,
            { integer: false },
          ),
          number(
            "accessories.nutLength",
            "field.hardware.nutLength",
            "unit.mm",
            0.1,
            5000,
            { integer: false },
          ),
          number(
            "accessories.nutOuterDiameter",
            "field.hardware.nutOuterDiameter",
            "unit.mm",
            0.1,
            10000,
            { integer: false },
          ),
          number(
            "accessories.screwShaftDiameter",
            "field.hardware.screwShaftDiameter",
            "unit.mm",
            0.05,
            8000,
            { integer: false },
          ),
          number(
            "accessories.screwShaftLength",
            "field.hardware.screwShaftLength",
            "unit.mm",
            0.1,
            20000,
            { integer: false },
          ),
          number(
            "accessories.rollerJournalDiameter",
            "field.hardware.rollerJournalDiameter",
            "unit.mm",
            0.05,
            4000,
            { integer: false },
          ),
          number(
            "accessories.rollerJournalLength",
            "field.hardware.rollerJournalLength",
            "unit.mm",
            0.1,
            20000,
            { integer: false },
          ),
        ],
      },
      {
        titleKey: "subgroup.gears",
        fields: [
          number(
            "transmission.gearModule",
            "field.hardware.screwGearModule",
            "unit.mm",
            0.01,
            1000,
            {
              integer: false,
              helpKey: "help.hardware.screwGearModule",
            },
          ),
          number(
            "accessories.ringGearModule",
            "field.hardware.ringGearModule",
            "unit.mm",
            0.01,
            1000,
            {
              integer: false,
              helpKey: "help.hardware.ringGearModule",
            },
          ),
          number(
            "accessories.rollerGearTeeth",
            "field.hardware.rollerGearTeeth",
            undefined,
            3,
            1000,
            {
              integer: true,
              helpKey: "help.hardware.rollerGearTeeth",
            },
          ),
          number(
            "accessories.ringBoreClearance",
            "field.hardware.ringBoreClearance",
            "unit.mm",
            0,
            1000,
            {
              integer: false,
              helpKey: "help.hardware.ringBoreClearance",
            },
          ),
          number(
            "accessories.gearFaceWidth",
            "field.hardware.gearFaceWidth",
            "unit.mm",
            0.05,
            2000,
            { integer: false },
          ),
          number(
            "accessories.gearInboardGap",
            "field.hardware.gearInboardGap",
            "unit.mm",
            0,
            2000,
            {
              integer: false,
              helpKey: "help.hardware.gearInboardGap",
            },
          ),
          number(
            "accessories.gearPressureAngle",
            "field.hardware.gearPressureAngle",
            "unit.deg",
            1,
            34,
            { integer: false },
          ),
          number(
            "accessories.gearBacklash",
            "field.hardware.gearBacklash",
            "unit.mm",
            0,
            200,
            {
              integer: false,
              helpKey: "help.hardware.gearBacklash",
            },
          ),
          number(
            "accessories.gearClearance",
            "field.hardware.gearClearance",
            undefined,
            0,
            0.6,
            {
              integer: false,
              helpKey: "help.hardware.gearClearance",
            },
          ),
        ],
      },
      {
        titleKey: "subgroup.carriers",
        fields: [
          number(
            "accessories.carrierThickness",
            "field.hardware.carrierThickness",
            "unit.mm",
            0.05,
            1000,
            { integer: false },
          ),
          number(
            "accessories.carrierGap",
            "field.hardware.carrierGap",
            "unit.mm",
            0,
            1000,
            { integer: false },
          ),
          number(
            "accessories.carrierOuterDiameter",
            "field.hardware.carrierOuterDiameter",
            "unit.mm",
            0.1,
            10000,
            { integer: false },
          ),
          number(
            "accessories.carrierClearance",
            "field.hardware.carrierClearance",
            "unit.mm",
            0,
            1000,
            {
              integer: false,
              helpKey: "help.hardware.carrierClearance",
            },
          ),
        ],
      },
    ],
  },
  {
    id: "mesh",
    titleKey: "group.mesh",
    open: false,
    subgroups: [
      {
        fields: [
          number(
            "mesh.thetaSamples",
            "field.mesh.thetaSamples",
            undefined,
            24,
            1024,
            {
              integer: true,
              helpKey: "help.mesh.thetaSamples",
            },
          ),
          number(
            "mesh.axialSamplesPerPitch",
            "field.mesh.axialSamplesPerPitch",
            undefined,
            4,
            128,
            {
              integer: true,
              helpKey: "help.mesh.axialSamplesPerPitch",
            },
          ),
          number(
            "mesh.gearProfileSamples",
            "field.mesh.gearProfileSamples",
            undefined,
            4,
            64,
            {
              integer: true,
              helpKey: "help.mesh.gearProfileSamples",
            },
          ),
          number(
            "mesh.circleSamples",
            "field.mesh.circleSamples",
            undefined,
            12,
            512,
            {
              integer: true,
              helpKey: "help.mesh.circleSamples",
            },
          ),
        ],
      },
    ],
  },
];

export const findFieldDef = (path: string): FieldDef | undefined => {
  for (const group of FIELD_GROUPS) {
    for (const subgroup of group.subgroups) {
      const found = subgroup.fields.find((field) => field.path === path);
      if (found) return found;
    }
  }
  return undefined;
};
