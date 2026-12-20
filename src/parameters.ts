import type { Hand } from "./constants";
import type { BuildInvertedDesignOptions } from "./generators";
import {
  DEFAULT_ACCESSORY_PARAMETERS,
  type AccessoryParameters,
} from "./geometry/accessories";
import {
  DEFAULT_MESH_SETTINGS,
  type MeshSettings,
} from "./geometry/mesh";

export interface TransmissionForm {
  rollerD: number;
  rollerStarts: number;
  rollerPitch: number;
  rollerAmplitude: number;
  rollerHand: Hand;
  rollerRadialOffset: number;

  screwD: number;
  screwAutoDiameter: boolean;
  screwStarts: number;
  screwAutoStarts: boolean;
  screwHand: Hand;
  screwProfileClearance: number;

  nutD: number;
  nutAutoDiameter: boolean;
  nutStarts: number;
  nutHand: Hand;
  nutAutoHand: boolean;
  nutClearance: number;

  rollerCount: number;
  gearModule: number;

  envelopeZSamples: number;
  envelopeTimeSamples: number;
  envelopeHarmonics: number;
}

export interface ProfileSamples {
  transverseSamples: number;
  axialSamples: number;
  coilSamples: number;
}

export interface GeneratorForm {
  transmission: TransmissionForm;
  accessories: AccessoryParameters;
  mesh: MeshSettings;
  profiles: ProfileSamples;
}

/**
 * The default is the demonstration assembly from the Python README.  The
 * Python API defaults (0.15 clearance, no screw clearance) remain available
 * in the build function, but the UI should open on a complete, meshing demo.
 */
export const createDefaultForm = (): GeneratorForm => ({
  transmission: {
    rollerD: 6,
    rollerStarts: 1,
    rollerPitch: 4,
    rollerAmplitude: 0.4,
    rollerHand: "right",
    rollerRadialOffset: 0,

    screwD: 12,
    screwAutoDiameter: true,
    screwStarts: 2,
    screwAutoStarts: true,
    screwHand: "left",
    screwProfileClearance: 0.6,

    nutD: 24,
    nutAutoDiameter: true,
    nutStarts: 2,
    nutHand: "right",
    nutAutoHand: true,
    nutClearance: 0.45,

    rollerCount: 3,
    gearModule: 1,

    envelopeZSamples: 181,
    envelopeTimeSamples: 720,
    envelopeHarmonics: 8,
  },
  accessories: { ...DEFAULT_ACCESSORY_PARAMETERS },
  mesh: { ...DEFAULT_MESH_SETTINGS },
  profiles: {
    transverseSamples: 720,
    axialSamples: 601,
    coilSamples: 65,
  },
});

export const resolveScrewDiameter = (form: GeneratorForm): number =>
  form.transmission.screwAutoDiameter
    ? 2 * form.transmission.rollerD
    : form.transmission.screwD;

export const resolveNutDiameter = (form: GeneratorForm): number =>
  form.transmission.nutAutoDiameter
    ? resolveScrewDiameter(form) + 2 * form.transmission.rollerD
    : form.transmission.nutD;

export const resolveScrewStarts = (form: GeneratorForm): number => {
  const t = form.transmission;
  if (!t.screwAutoStarts) return t.screwStarts;
  return Math.round((t.rollerStarts * resolveScrewDiameter(form)) / t.rollerD);
};

export const resolveNutHand = (form: GeneratorForm): Hand =>
  form.transmission.nutAutoHand
    ? form.transmission.rollerHand
    : form.transmission.nutHand;

export const resolveDesignOptions = (
  form: GeneratorForm,
): BuildInvertedDesignOptions => {
  const t = form.transmission;
  return {
    rollerD: t.rollerD,
    rollerStarts: t.rollerStarts,
    rollerPitch: t.rollerPitch,
    rollerAmplitude: t.rollerAmplitude,
    rollerHand: t.rollerHand,
    rollerRadialOffset: t.rollerRadialOffset,
    screwD: resolveScrewDiameter(form),
    screwStarts: resolveScrewStarts(form),
    screwHand: t.screwHand,
    nutStarts: t.nutStarts,
    nutD: resolveNutDiameter(form),
    nutHand: resolveNutHand(form),
    clearance: t.nutClearance,
    screwProfileClearance: t.screwProfileClearance,
    rollerCount: t.rollerCount,
    gearModule:
      form.accessories.includeGears &&
      form.accessories.gearScheme === "screw"
        ? t.gearModule
        : null,
    normalPhase: 0,
    useEnvelopes: true,
    envelopeZSamples: t.envelopeZSamples,
    envelopeTimeSamples: t.envelopeTimeSamples,
    envelopeHarmonics: t.envelopeHarmonics,
  };
};
