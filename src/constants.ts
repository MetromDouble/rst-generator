export type Hand = "right" | "left";

export const TRANSVERSE_SAMPLES = 720;
export const TIME_SAMPLES = 720;
export const AXIAL_PROFILE_SAMPLES = 400;
export const AXIAL_CLOSED_PROFILE_SAMPLES = 301;
export const PROFILE_BOUNDS_SAMPLES = 181;
export const COIL_SAMPLES = 65;

export const HAND_SIGN: Record<Hand, number> = { right: 1, left: -1 };

/**
 * Accept the short aliases used by the original Python tool while keeping the
 * rest of the TypeScript code on the two canonical hand names.
 */
export const normalizeHand = (value: string, memberName?: string): Hand => {
  const normalized = value.trim().toLowerCase();
  const hand =
    normalized === "right" || normalized === "rh"
      ? "right"
      : normalized === "left" || normalized === "lh"
        ? "left"
        : undefined;
  if (!hand) {
    const prefix = memberName ? `${memberName}: ` : "";
    throw new Error(`${prefix}hand must be 'right' or 'left'`);
  }
  return hand;
};
