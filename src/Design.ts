import { HAND_SIGN } from "./constants";
import { Member } from "./Member";
import { toDeg } from "./utiities";

/* An inverted roller-screw geometry plus consistency checks. */
export class Design {
  roller: Member;
  screw: Member;
  nut: Member;
  rollerCount = 3;
  gearModule: number | undefined = 1;
  screwProfileClearance = 0;
  warnings: string[] = [];
  envelopes: Record<string, any> = {};

  constructor(
    roller: Member,
    screw: Member,
    nut: Member,
    optional?: Record<string, any>,
  ) {
    if (!this.roller) throw new Error("no roller member");
    if (!this.screw) throw new Error("no screw member");
    if (!this.nut) throw new Error("no nut member");
    this.roller = roller;
    this.screw = screw;
    this.nut = nut;
    if (optional) {
      if (optional.rollerCount) this.rollerCount = optional.rollerCount;
      if (optional.gearModule) this.gearModule = optional.gearModule;
      if (optional.screwProfileClearance !== undefined)
        this.screwProfileClearance = optional.screwProfileClearance;
    }
  }

  /* Distance between the screw axis and a roller axis, mm. */
  getCenterDistance() {
    return (this.screw.d + this.roller.d) / 2;
  }

  getNutCenterDistance() {
    return (this.nut.d - this.roller.d) / 2;
  }

  getGearTeethScrew() {
    if (!this.gearModule) return;
    return this.screw.d / this.gearModule;
  }

  getGearTeethRoller() {
    if (!this.gearModule) return;
    return this.roller.d / this.gearModule;
  }

  /* Axial screw travel per nut revolution, mm/rev (inverted PRSM). */
  getOutputFeed() {
    const P = this.roller.pitch;
    const dV = this.screw.d;
    const dP = this.roller.d;
    const dG = this.nut.d;
    const zP = this.roller.starts;
    const zG = this.nut.starts;

    return P * (1.0 - dG / (2.0 * (dV + dP))) * ((zP * dG) / dP - zG);
  }

  /* Angular-velocity ratios of the inverted PRSM for omegaNut = 1 rad/s. */
  getKinematics() {
    const dV = this.screw.d;
    const dP = this.roller.d;
    const dG = this.nut.d;
    const omegaG = 1.0;
    const omegaC = (omegaG * dG) / (2.0 * (dV + dP));
    const omegaP = omegaC * (1.0 + dV / dP);
    const feed = this.getOutputFeed();

    return {
      omegaNut: omegaG,
      omegaCarrier: omegaC,
      omegaRollerAbsolute: omegaP,
      axialFeedMmPerRev: feed,
      axialSpeedMmPerOmega: feed / (2.0 * Math.PI),
    };
  }

  /* Return a list of problems; an empty list means the design passes. */
  check(tol = 1e-7) {
    const centerDistance = this.getCenterDistance();
    const nutCenterDistance = this.getNutCenterDistance();
    const expectedNutD = this.screw.d + 2 * this.roller.d;

    const rollerMeanRadius = this.roller.getMeanRadius();
    const nutMeanRadius = this.nut.getMeanRadius();
    const screwMeanRadius = this.screw.getMeanRadius();

    // Physical room for the rollers.
    const rollerOuter =
      centerDistance + rollerMeanRadius + this.roller.amplitude;
    const nutGroove = nutMeanRadius + this.nut.amplitude;

    // External/external screw-roller pair: their radial projections must
    // overlap (the crest of one enters the root of the other), but their
    // root circles must not overlap.  These are necessary, not sufficient,
    // 2D conditions; the actual 3D contact is checked in CAD.
    const screwOuter = screwMeanRadius + this.screw.amplitude;
    const screwInner = screwMeanRadius - this.screw.amplitude;
    const rollerOuterRadius = rollerMeanRadius + this.roller.amplitude;
    const rollerInnerRadius = rollerMeanRadius - this.roller.amplitude;

    const problems = [];

    const rollerHelixAngle = this.roller.getHelixAngle();
    const screwHelixAngle = this.screw.getHelixAngle();

    // Inverted scheme: roller <-> screw has no relative axial motion.
    // Equal helix angle is the no-axial-slip condition at that pair.
    if (Math.abs(rollerHelixAngle - screwHelixAngle) > tol) {
      problems.push(
        [
          `roller/screw helix angles differ: `,
          `${toDeg(rollerHelixAngle)} deg vs `,
          `${toDeg(screwHelixAngle)} deg `,
          `(inverted type needs equal helix angles, opposite hands)`,
        ].join(""),
      );
    }

    if (HAND_SIGN[this.roller.hand] === HAND_SIGN[this.screw.hand]) {
      problems.push(
        "roller and screw must have opposite hands (external/external)",
      );
    }

    if (HAND_SIGN[this.nut.hand] !== HAND_SIGN[this.roller.hand]) {
      problems.push("nut and roller should have the same hand (internal mesh)");
    }

    // The inverted PRSM kinematics (and the envelope generation) use the
    // same axial pitch on all three members.  Leads and helix angles then
    // differ because the numbers of starts and diameters differ.
    if (Math.abs(this.roller.pitch - this.screw.pitch) > 1e-9) {
      problems.push(
        "roller and screw must have the same axial pitch for this kinematics",
      );
    }

    if (Math.abs(this.roller.pitch - this.nut.pitch) > 1e-9) {
      problems.push(
        [
          "roller and nut must have the same axial pitch for this kinematics; ",
          "use the envelope, not a normal-pitch correction, to obtain the nut profile",
        ].join(""),
      );
    }

    // Diametral layout.
    if (Math.abs(this.nut.d - expectedNutD) > 1e-6) {
      problems.push(
        [
          `nut pitch diameter should be screw + 2*roller = `,
          `${expectedNutD} mm, got ${this.nut.d} mm`,
        ].join(""),
      );
    }

    if (Math.abs(centerDistance - nutCenterDistance) > 1e-6) {
      problems.push([
        `screw-roller and nut-roller center distances differ: `,
        `${centerDistance} vs ${nutCenterDistance} mm`,
      ]);
    }

    // The analytic bounds are compared with the sampled/fitted envelope;
    // allow a small numerical tolerance for the finite time sweep.
    if (rollerOuter > nutGroove + 1e-3) {
      problems.push(
        [
          `roller crest exceeds the nut groove: `,
          `roller reach ${rollerOuter} mm, nut groove ${nutGroove} mm`,
        ].join(),
      );
    }

    if (screwOuter + rollerOuterRadius <= centerDistance + 1e-6) {
      problems.push(
        [
          `screw and roller crests do not reach each other: `,
          `${screwOuter + rollerOuterRadius} <= ${centerDistance} mm`,
        ].join(""),
      );
    }
    if (screwInner + rollerInnerRadius >= centerDistance - 1e-6) {
      problems.push(
        [
          `screw and roller root circles overlap: `,
          `${screwInner + rollerInnerRadius} >= ${centerDistance} mm`,
        ].join(""),
      );
    }

    // Number of thread starts / roller locations.
    // For a planetary roller screw the difference of the signed starts on
    // the nut and screw bounds the number of identical roller positions.
    if (this.screw.starts != this.nut.starts) {
      const available = Math.abs(this.screw.starts - this.nut.starts);
      if (this.rollerCount > available) {
        problems.push(
          [
            `${this.rollerCount} rollers requested, but the start `,
            `difference allows only ${available} equivalent positions`,
          ].join(""),
        );
      }
    }
    // If the starts are equal all positions are equivalent; no restriction.

    // Gear synchronisation (only if a gear module was supplied).
    if (this.gearModule) {
      const zs = this.getGearTeethScrew();
      const zr = this.getGearTeethRoller();
      if (zs && zr) {
        if (
          Math.abs(zs - Math.round(zs)) > 1e-6 ||
          Math.abs(zr - Math.round(zr)) > 1e-6
        ) {
          problems.push(
            [
              `gear teeth counts are not integers for module `,
              `${this.gearModule}: Zs=${zs}, Zr=${zr}`,
            ].join(""),
          );
        } else {
          if (this.rollerCount > 0) {
            if (
              Math.abs(
                (zs + zr) / this.rollerCount -
                  Math.round((zs + zr) / this.rollerCount),
              ) > 1e-6
            ) {
              problems.push(
                [
                  `equally spaced rollers do not satisfy the gear `,
                  `assembly condition (Zs+Zr)/N = `,
                  `(${zs}+${zr})/${this.rollerCount} is not an integer`,
                ].join(""),
              );
            }
          }
        }
      }
    }

    return problems;
  }

  summary() {
    const problems = this.check();

    return {
      type: "inverted planetary roller screw",
      rollerCount: this.rollerCount,
      centerDistance: this.getCenterDistance(),
      members: {
        roller: this.roller.summary(),
        screw: this.screw.summary(),
        nut: this.nut.summary(),
      },
      gearModule: this.gearModule,
      gearTeeth: {
        screw: this.getGearTeethScrew(),
        roller: this.getGearTeethRoller(),
      },
      outputFeedMmPerRev: this.getOutputFeed(),
      kinematics: this.getKinematics(),
      envelopes: Object.entries(this.envelopes).reduce((acc, [k, v]: [string, any]) => {
        acc[k] = v.summary();
        return acc;
      }, {}),
      problems,
    };
  }
}
