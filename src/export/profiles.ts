import type { Design } from "../Design";
import type { AccessoryParameters } from "../geometry/accessories";
import type { Member } from "../Member";
import type { ProfileSamples } from "../parameters";
import {
  getDxfString,
  getSvgString,
  type Point2,
  type Polyline2,
} from "../exporters";

export type MemberKey = "roller" | "screw" | "nut";
export type ProfileView = "axial" | "transverse" | "coil";

export const MEMBER_KEYS: MemberKey[] = ["roller", "screw", "nut"];

export const getMember = (design: Design, key: MemberKey): Member => {
  if (key === "roller") return design.roller;
  if (key === "screw") return design.screw;
  return design.nut;
};

export interface EnvelopeOverlay {
  z: number[];
  raw: number[];
  fit: number[];
}

export interface ProfilePlot {
  member: MemberKey;
  view: ProfileView;
  polylines: Polyline2[];
  closed: boolean;
  xLabel: string;
  yLabel: string;
  envelope?: EnvelopeOverlay;
  equalAspect: boolean;
}

const closeLoop = (points: Point2[]): Polyline2 => {
  if (points.length === 0) return points;
  const first = points[0];
  const last = points[points.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) return [...points];
  return [...points, [first[0], first[1]]];
};

export const getAxialProfilePlot = (
  member: Member,
  samples: number,
): Polyline2[] => [member.getAxialProfile(-1.5 * member.pitch, 1.5 * member.pitch, samples)];

export const getTransverseProfilePlot = (
  member: Member,
  samples: number,
): Polyline2[] => [
  closeLoop(member.getTransverseProfile(0, samples)),
];

export const getCoilLeadProfilePlot = (
  member: Member,
  samples: number,
): Polyline2[] => [
  member.getAxialClosedProfile(
    0,
    0.25,
    Math.max(samples, samples * member.starts),
    member.starts,
  ),
];

export const getAxialClosedProfileData = (
  member: Member,
  samples: number,
  periods = 1,
): Polyline2 =>
  member.getAxialClosedProfile(0, 0.25, samples, periods);

export const getProfilePlot = (
  design: Design,
  memberKey: MemberKey,
  view: ProfileView,
  profileSamples: ProfileSamples,
): ProfilePlot => {
  const member = getMember(design, memberKey);
  if (view === "axial") {
    const envelope = design.envelopes[memberKey as "screw" | "nut"];
    return {
      member: memberKey,
      view,
      polylines: getAxialProfilePlot(member, profileSamples.axialSamples),
      closed: false,
      xLabel: "z, mm",
      yLabel: "r, mm",
      equalAspect: false,
      envelope: envelope
        ? {
            z: [...envelope.z],
            raw: [...envelope.rRaw],
            fit: [...envelope.rFit],
          }
        : undefined,
    };
  }
  if (view === "transverse") {
    return {
      member: memberKey,
      view,
      polylines: getTransverseProfilePlot(
        member,
        profileSamples.transverseSamples,
      ),
      closed: true,
      xLabel: "x, mm",
      yLabel: "y, mm",
      equalAspect: true,
    };
  }
  return {
    member: memberKey,
    view,
    polylines: getCoilLeadProfilePlot(member, profileSamples.coilSamples),
    closed: true,
    xLabel: "r, mm",
    yLabel: "z, mm",
    equalAspect: true,
  };
};

export interface ExportFile {
  name: string;
  content: string;
  mime: string;
}

const mimeByExtension = (name: string) => {
  if (name.endsWith(".svg")) return "image/svg+xml";
  if (name.endsWith(".dxf")) return "application/dxf";
  if (name.endsWith(".json")) return "application/json";
  if (name.endsWith(".csv")) return "text/csv";
  return "application/octet-stream";
};

const memberPythonReport = (member: Member) => ({
  name: member.name,
  d: member.d,
  starts: member.starts,
  pitch: member.pitch,
  lead: member.getLead(),
  hand: member.hand,
  helix_angle_deg: (member.getHelixAngle() * 180) / Math.PI,
  normal_pitch: member.getNormalPitch(),
  amplitude: member.amplitude,
  phase_deg: (member.phase * 180) / Math.PI,
  clearance: member.clearance,
  radial_offset: member.radialOffset,
  mean_radius: member.getMeanRadius(),
  major_radius: member.getMeanRadius() + member.amplitude,
  minor_radius: member.getMeanRadius() - member.amplitude,
  profile_type: member.customProfile ? "envelope" : "sine",
});

/**
 * Python screw-calc compatible report.  It keeps the snake_case keys that
 * older scripts and the README examples expect.  The extra fields at the end
 * describe the surrounding 3D assembly.
 */
export const getDesignReport = (
  design: Design,
  accessories?: AccessoryParameters,
) => {
  const envelopeReport = (key: "screw" | "nut") => {
    const envelope = design.envelopes[key];
    if (!envelope) return null;
    return {
      member: envelope.member,
      samples: envelope.z.length,
      harmonics: envelope.profile.cosCoeffs.length,
      rms_mm: envelope.rms,
      min_radius_mm: envelope.minRadius,
      max_radius_mm: envelope.maxRadius,
      mean_radius_mm: envelope.meanRadius,
      amplitude_mm: (envelope.maxRadius - envelope.minRadius) / 2,
      harmonic_amplitudes_mm: envelope.harmonicAmplitudes,
    };
  };

  const report: Record<string, unknown> = {
    type: "inverted planetary roller screw",
    roller_count: design.rollerCount,
    center_distance: design.getCenterDistance(),
    members: {
      roller: memberPythonReport(design.roller),
      screw: memberPythonReport(design.screw),
      nut: memberPythonReport(design.nut),
    },
    gear_module: design.gearModule,
    gear_teeth: {
      screw: design.getGearTeethScrew() ?? null,
      roller: design.getGearTeethRoller() ?? null,
    },
    output_feed_mm_per_rev: design.getOutputFeed(),
    kinematics: {
      omega_nut: 1,
      omega_carrier: (design.nut.d) / (2 * (design.screw.d + design.roller.d)),
      omega_roller_absolute:
        ((design.nut.d) / (2 * (design.screw.d + design.roller.d))) *
        (1 + design.screw.d / design.roller.d),
      axial_feed_mm_per_rev: design.getOutputFeed(),
      axial_speed_mm_per_omega: design.getOutputFeed() / (2 * Math.PI),
    },
    envelopes: {
      screw: envelopeReport("screw"),
      nut: envelopeReport("nut"),
    },
    problems: design.check(),
    warnings: design.warnings,
  };
  if (accessories) report.accessories = accessories;
  return report;
};

export interface ProfileBundleOptions {
  formats?: Array<"svg" | "dxf">;
  includeReport?: boolean;
  includeEnvelopeCsv?: boolean;
  accessories?: AccessoryParameters;
}

/**
 * Recreate the profile bundle of the Python exporter.  Unlike the original,
 * the open axial DXF profiles are not flagged as closed.
 */
export const getProfileBundle = (
  design: Design,
  samples: ProfileSamples,
  options: ProfileBundleOptions = {},
): ExportFile[] => {
  const formats = options.formats ?? ["svg", "dxf"];
  const files: ExportFile[] = [];

  const add = (
    name: string,
    polylines: Polyline2[],
    {
      title,
      layers,
      closed,
      colored,
    }: {
      title?: string;
      layers?: string[];
      closed?: boolean[];
      colored?: boolean;
    } = {},
  ) => {
    if (formats.includes("svg")) {
      const fileName = `${name}.svg`;
      files.push({
        name: fileName,
        content: getSvgString(polylines, {
          title: title ?? name,
          colored: colored ?? false,
          yUp: true,
        }),
        mime: mimeByExtension(fileName),
      });
    }
    if (formats.includes("dxf")) {
      const fileName = `${name}.dxf`;
      files.push({
        name: fileName,
        content: getDxfString(
          polylines,
          layers,
          closed ?? polylines.map(() => true),
        ),
        mime: mimeByExtension(fileName),
      });
    }
  };

  for (const key of MEMBER_KEYS) {
    const member = getMember(design, key);
    add(`${key}_axial_profile`, getAxialProfilePlot(member, samples.axialSamples), {
      title: `${key} axial profile`,
      closed: [false],
    });

    add(
      `${key}_transverse_profile`,
      getTransverseProfilePlot(member, samples.transverseSamples),
      {
        title: `${key} transverse profile (z=0)`,
        layers: [key],
        closed: [true],
      },
    );

    add(`${key}_coil_profile`, [
      member.getAxialClosedProfile(0, 0.25, samples.coilSamples, 1),
    ], {
      title: `${key} coil profile (radial x, axial y)`,
      layers: [key],
      closed: [true],
    });

    add(
      `${key}_coil_lead_profile`,
      getCoilLeadProfilePlot(member, samples.coilSamples),
      {
        title: `${key} coil profile over one lead (radial x, axial y)`,
        layers: [key],
        closed: [true],
      },
    );
  }

  const overlay: Polyline2[] = [];
  for (const key of MEMBER_KEYS) {
    overlay.push(
      ...getTransverseProfilePlot(
        getMember(design, key),
        samples.transverseSamples,
      ),
    );
  }
  add("transverse_overlay", overlay, {
    title: "transverse overlay (not an assembly check)",
    layers: [...MEMBER_KEYS],
    closed: overlay.map(() => true),
    colored: true,
  });

  if (options.includeReport !== false) {
    const fileName = "design.json";
    files.push({
      name: fileName,
      content:
        JSON.stringify(
          getDesignReport(design, options.accessories),
          null,
          2,
        ) + "\n",
      mime: mimeByExtension(fileName),
    });
  }

  if (options.includeEnvelopeCsv !== false) {
    for (const key of ["screw", "nut"] as const) {
      const envelope = design.envelopes[key];
      if (!envelope) continue;
      const lines = ["z_mm,r_raw_mm,r_fitted_mm"];
      for (let i = 0; i < envelope.z.length; i++) {
        lines.push(
          `${envelope.z[i].toFixed(9)},${envelope.rRaw[i].toFixed(9)},${envelope.rFit[i].toFixed(9)}`,
        );
      }
      const fileName = `${key}_envelope_samples.csv`;
      files.push({
        name: fileName,
        content: lines.join("\n") + "\n",
        mime: mimeByExtension(fileName),
      });
    }
  }

  return files;
};
