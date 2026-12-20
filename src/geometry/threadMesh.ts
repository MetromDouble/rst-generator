import type { Member } from "../Member";
import { getProfileBounds } from "../generators";
import { MeshBuilder, orientOutward, type RawMesh, type Vec3 } from "./mesh";

const TAU = Math.PI * 2;

export interface ThreadMeshOptions {
  thetaSamples: number;
  axialSamplesPerPitch: number;
}

export interface ExternalThreadMeshOptions extends ThreadMeshOptions {
  threadLength: number;
  shaftRadius: number;
  shaftLength: number;
}

export interface NutMeshOptions extends ThreadMeshOptions {
  length: number;
  outerRadius: number;
}

const circleRows = (
  builder: MeshBuilder,
  radius: number,
  z: number,
  nTheta: number,
) => {
  const row: number[] = [];
  for (let j = 0; j <= nTheta; j++) {
    const theta = (TAU * j) / nTheta;
    row.push(
      builder.vertex(radius * Math.cos(theta), radius * Math.sin(theta), z),
    );
  }
  return row;
};

const addDiskCap = (
  builder: MeshBuilder,
  row: number[],
  z: number,
  targetZ: 1 | -1,
) => {
  const center = builder.vertex(0, 0, z);
  for (let j = 0; j < row.length - 1; j++) {
    builder.triangle(center, row[j], row[j + 1], [0, 0, targetZ]);
  }
};

/**
 * Screw or roller: an external thread of length threadLength on a shaft of
 * length shaftLength.  The shaft is assumed to be symmetric about z=0.  The
 * thread surface itself is the boundary r = member.axial_radius_at(z, theta).
 */
export const buildExternalThreadMesh = (
  member: Member,
  {
    threadLength,
    shaftRadius,
    shaftLength,
    thetaSamples,
    axialSamplesPerPitch,
  }: ExternalThreadMeshOptions,
): RawMesh => {
  if (!(threadLength > 0)) throw new Error("threadLength must be > 0");
  if (!(shaftLength >= threadLength))
    throw new Error("shaftLength must be at least threadLength");
  if (!(shaftRadius > 0)) throw new Error("shaftRadius must be > 0");
  if (shaftRadius >= getProfileBounds(member).min)
    throw new Error("shaft radius must be smaller than the thread root radius");
  if (!Number.isInteger(thetaSamples) || thetaSamples < 8)
    throw new Error("thetaSamples must be an integer >= 8");
  if (!Number.isInteger(axialSamplesPerPitch) || axialSamplesPerPitch < 2)
    throw new Error("axialSamplesPerPitch must be an integer >= 2");

  const builder = new MeshBuilder();
  const nTheta = thetaSamples;
  const z0 = -threadLength / 2;
  const z1 = threadLength / 2;
  const nZ = Math.max(
    8,
    Math.ceil((threadLength / member.pitch) * axialSamplesPerPitch),
  );

  const rows: number[][] = [];
  for (let i = 0; i <= nZ; i++) {
    const z = z0 + ((z1 - z0) * i) / nZ;
    const row: number[] = [];
    for (let j = 0; j <= nTheta; j++) {
      const theta = (TAU * j) / nTheta;
      const r = member.getAxialRadiusAt(z, theta);
      row.push(builder.vertex(r * Math.cos(theta), r * Math.sin(theta), z));
    }
    rows.push(row);
  }

  for (let i = 0; i < nZ; i++) {
    for (let j = 0; j < nTheta; j++) {
      const thetaMid = (TAU * (j + 0.5)) / nTheta;
      const outward: Vec3 = [Math.cos(thetaMid), Math.sin(thetaMid), 0];
      builder.quad(
        rows[i][j],
        rows[i][j + 1],
        rows[i + 1][j + 1],
        rows[i + 1][j],
        outward,
      );
    }
  }

  const threadTop = rows[nZ];
  const threadBottom = rows[0];
  const extendsBeyondThread = shaftLength - threadLength > 1e-9;

  if (!extendsBeyondThread) {
    addDiskCap(builder, threadTop, z1, 1);
    addDiskCap(builder, threadBottom, z0, -1);
    return orientOutward(builder.build());
  }

  const innerTop = circleRows(builder, shaftRadius, z1, nTheta);
  const innerBottom = circleRows(builder, shaftRadius, z0, nTheta);

  // Shoulders between the thread boundary and the shaft at both ends.
  for (let j = 0; j < nTheta; j++) {
    builder.quad(
      threadTop[j],
      threadTop[j + 1],
      innerTop[j + 1],
      innerTop[j],
      [0, 0, 1],
    );
    builder.quad(
      threadBottom[j],
      threadBottom[j + 1],
      innerBottom[j + 1],
      innerBottom[j],
      [0, 0, -1],
    );
  }

  const zFarTop = shaftLength / 2;
  const zFarBottom = -shaftLength / 2;
  const farTop = circleRows(builder, shaftRadius, zFarTop, nTheta);
  const farBottom = circleRows(builder, shaftRadius, zFarBottom, nTheta);

  for (let j = 0; j < nTheta; j++) {
    const thetaMid = (TAU * (j + 0.5)) / nTheta;
    const outward: Vec3 = [Math.cos(thetaMid), Math.sin(thetaMid), 0];
    builder.quad(innerTop[j], innerTop[j + 1], farTop[j + 1], farTop[j], outward);
    builder.quad(
      innerBottom[j],
      innerBottom[j + 1],
      farBottom[j + 1],
      farBottom[j],
      outward,
    );
  }
  addDiskCap(builder, farTop, zFarTop, 1);
  addDiskCap(builder, farBottom, zFarBottom, -1);

  return orientOutward(builder.build());
};

/**
 * Nut: a hollow cylinder whose inner boundary is the envelope thread of the
 * roller.  The name "inner" here follows the cavity, so the surface normals
 * point toward the axis.
 */
export const buildNutMesh = (
  member: Member,
  { length, outerRadius, thetaSamples, axialSamplesPerPitch }: NutMeshOptions,
): RawMesh => {
  if (!(length > 0)) throw new Error("nut length must be > 0");
  if (!(outerRadius > 0)) throw new Error("nut outer radius must be > 0");
  if (!Number.isInteger(thetaSamples) || thetaSamples < 8)
    throw new Error("thetaSamples must be an integer >= 8");
  if (!Number.isInteger(axialSamplesPerPitch) || axialSamplesPerPitch < 2)
    throw new Error("axialSamplesPerPitch must be an integer >= 2");

  const builder = new MeshBuilder();
  const nTheta = thetaSamples;
  const z0 = -length / 2;
  const z1 = length / 2;
  const nZ = Math.max(
    8,
    Math.ceil((length / member.pitch) * axialSamplesPerPitch),
  );

  const innerRows: number[][] = [];
  let maxInner = -Infinity;
  for (let i = 0; i <= nZ; i++) {
    const z = z0 + ((z1 - z0) * i) / nZ;
    const row: number[] = [];
    for (let j = 0; j <= nTheta; j++) {
      const theta = (TAU * j) / nTheta;
      const r = member.getAxialRadiusAt(z, theta);
      maxInner = Math.max(maxInner, r);
      row.push(builder.vertex(r * Math.cos(theta), r * Math.sin(theta), z));
    }
    innerRows.push(row);
  }
  if (outerRadius <= maxInner + 1e-6)
    throw new Error("nut outer radius must exceed the maximum inner thread radius");

  for (let i = 0; i < nZ; i++) {
    for (let j = 0; j < nTheta; j++) {
      const thetaMid = (TAU * (j + 0.5)) / nTheta;
      const inward: Vec3 = [-Math.cos(thetaMid), -Math.sin(thetaMid), 0];
      builder.quad(
        innerRows[i][j],
        innerRows[i][j + 1],
        innerRows[i + 1][j + 1],
        innerRows[i + 1][j],
        inward,
      );
    }
  }

  const topInner = innerRows[nZ];
  const bottomInner = innerRows[0];
  const outerTop = circleRows(builder, outerRadius, z1, nTheta);
  const outerBottom = circleRows(builder, outerRadius, z0, nTheta);

  for (let j = 0; j < nTheta; j++) {
    const thetaMid = (TAU * (j + 0.5)) / nTheta;
    const outward: Vec3 = [Math.cos(thetaMid), Math.sin(thetaMid), 0];
    builder.quad(outerBottom[j], outerBottom[j + 1], outerTop[j + 1], outerTop[j], outward);
    builder.quad(topInner[j], topInner[j + 1], outerTop[j + 1], outerTop[j], [0, 0, 1]);
    builder.quad(
      bottomInner[j],
      bottomInner[j + 1],
      outerBottom[j + 1],
      outerBottom[j],
      [0, 0, -1],
    );
  }

  return orientOutward(builder.build());
};
