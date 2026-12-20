import { describe, expect, it } from "vitest";
import Fraction from "fraction.js";
import { Member } from "../src/Member";
import {
  buildInvertedDesign,
  getFourierProfile,
  getCommonPeriod,
} from "../src/generators";
import { getDxfString, getSvgString } from "../src/exporters";
import { fmt, limitDenominator } from "../src/utilities";

const demo = () =>
  buildInvertedDesign({
    rollerD: 6,
    rollerStarts: 1,
    rollerPitch: 4,
    rollerAmplitude: 0.4,
    rollerHand: "right",
    screwAmplitude: 0.4,
    screwD: 12,
    screwStarts: 2,
    screwHand: "left",
    nutD: 24,
    nutStarts: 2,
    nutHand: "right",
    clearance: 0.45,
    screwProfileClearance: 0.6,
    rollerCount: 3,
    gearModule: 1,
  });

describe("port parity with the Python reference", () => {
  it("builds the README demo with the same key results", () => {
    const design = demo();
    expect(design.check()).toEqual([]);
    expect(design.getOutputFeed()).toBeCloseTo(8 / 3, 12);
    expect(design.getCenterDistance()).toBe(9);

    expect(design.screw.getMeanRadius()).toBeCloseTo(5.399969874678348, 12);
    expect(design.nut.getMeanRadius()).toBeCloseTo(12.449969874678347, 10);
    expect(design.envelopes.screw?.rms).toBeCloseTo(5.384978055059484e-6, 12);
    expect(design.envelopes.nut?.rms).toBeCloseTo(8.086002505771864e-5, 12);

    expect(design.envelopes.screw?.harmonicAmplitudes[0]).toBeCloseTo(
      0.4000044880603734,
      12,
    );
    expect(design.envelopes.screw?.harmonicAmplitudes[1]).toBeLessThan(1e-5);
    expect(design.envelopes.nut?.harmonicAmplitudes[0]).toBeCloseTo(
      0.3992419718342162,
      10,
    );
    expect(design.envelopes.nut?.harmonicAmplitudes[1]).toBeCloseTo(
      0.004321196252640329,
      10,
    );
    expect(design.envelopes.nut?.summary().harmonics).toBe(8);
    expect(design.envelopes.nut?.summary().member).toBe("nut");
  });

  it("keeps envelope raw samples aligned with z", () => {
    const env = demo().envelopes.nut;
    expect(env).toBeDefined();
    if (!env) return;
    for (let i = 0; i < env.z.length; i++) {
      expect(env.z[i]).toBeCloseTo(-2 + (4 * i) / env.z.length, 12);
    }
    const reconstructed = env.profile.getValue(env.z[10]);
    expect(env.rFit[10]).toBeCloseTo(reconstructed, 14);
  });

  it("reports inconsistent helix angles like the Python tool", () => {
    const design = buildInvertedDesign({
      rollerD: 6,
      rollerStarts: 1,
      rollerPitch: 4,
      rollerAmplitude: 0.4,
      screwD: 12,
      screwStarts: 5,
      nutStarts: 2,
      nutD: 24,
      clearance: 0,
      rollerCount: 3,
    });
    expect(design.check().some((problem) => problem.includes("helix"))).toBe(
      true,
    );
  });
});

describe("Fourier fit", () => {
  it("recovers a sinusoid instead of producing zero coefficients", () => {
    const pitch = 4;
    const n = 181;
    const zs = Array.from({ length: n }, (_, i) => -pitch / 2 + (pitch * i) / n);
    const phase = 0.3;
    const rs = zs.map((z) => 2 + 0.5 * Math.cos((2 * Math.PI * z) / pitch + phase));
    const { profile, harmonicAmplitudes, rms } = getFourierProfile(pitch, zs, rs, 8);
    expect(profile.a0).toBeCloseTo(2, 12);
    expect(harmonicAmplitudes[0]).toBeCloseTo(0.5, 12);
    expect(harmonicAmplitudes[1]).toBeLessThan(1e-12);
    expect(rms).toBeLessThan(1e-12);
  });

  it("divides the RMS by the number of samples", () => {
    const pitch = 4;
    const n = 181;
    const zs = Array.from({ length: n }, (_, i) => -pitch / 2 + (pitch * i) / n);
    const rs = zs.map((z) => 2 + 0.5 * Math.cos((2 * Math.PI * z) / pitch) + 0.1);
    const { profile, rms } = getFourierProfile(pitch, zs, rs, 8);
    expect(profile.a0).toBeCloseTo(2.1, 12);
    expect(rms).toBeLessThan(1e-12);
  });
});

describe("utilities", () => {
  it("finds the closest bounded-denominator fraction", () => {
    const f = limitDenominator(new Fraction(Math.PI), 10);
    expect(f.toFraction()).toBe("22/7");
    const second = limitDenominator(new Fraction(Math.PI), 100);
    expect(second.toFraction()).toBe("311/99");
  });

  it("formats millimetre numbers without corrupting the integer part", () => {
    expect(fmt(0)).toBe("0");
    expect(fmt(100)).toBe("100");
    expect(fmt(123.45)).toBe("123.45");
  });

  it("finds the finite common period of the demo nut envelope", () => {
    const design = demo();
    const omegaG = 1;
    const omegaC =
      (omegaG * design.nut.d) / (2 * (design.screw.d + design.roller.d));
    const omegaP = omegaC * (1 + design.screw.d / design.roller.d);
    const V = design.getOutputFeed() / (2 * Math.PI);
    const period = getCommonPeriod(omegaC - omegaG, -(omegaP - omegaG), V, 4);
    // t0 = 3*pi; the orbit/spin phases need a factor of 2.
    expect(period).toBeCloseTo(Math.PI * 6, 12);
  });
});

describe("member and design edge cases", () => {
  it("allows amplitude 0 but rejects a negative amplitude", () => {
    const m = new Member("m", 10, 1, 2, { amplitude: 0 });
    expect(m.amplitude).toBe(0);
    expect(() => new Member("m", 10, 1, 2, { amplitude: -0.1 })).toThrow();
  });

  it("can disable gear synchronisation with module 0", () => {
    const design = buildInvertedDesign({
      rollerD: 6,
      rollerStarts: 1,
      rollerPitch: 4,
      rollerAmplitude: 0.4,
      gearModule: 0,
      useEnvelopes: false,
    });
    expect(design.gearModule).toBeNull();
    expect(design.getGearTeethScrew()).toBeUndefined();
    expect(design.check().some((problem) => problem.includes("gear"))).toBe(false);
  });
});

describe("exporters", () => {
  it("writes a titled, y-up SVG", () => {
    const svg = getSvgString(
      [
        [
          [0, 0],
          [10, 0],
          [10, 10],
        ],
      ],
      { title: "test profile", yUp: true },
    );
    expect(svg).toContain("<title>test profile</title>");
    expect(svg).toContain('transform="translate(0 10) scale(1 -1)"');
    expect(svg).not.toContain("{title}");
  });

  it("uses the closed-array length in DXF and keeps every requested flag", () => {
    const dxf = getDxfString(
      [
        [
          [0, 0],
          [1, 0],
          [1, 1],
        ],
        [
          [0, 0],
          [0, 1],
        ],
      ],
      ["a", "b"],
      [true, false],
    );
    const flags = dxf.split("\n").filter((line, i, all) => all[i - 1] === "70");
    expect(flags).toEqual(["4", "1", "0"]);
  });
});
