export type Vec3 = [number, number, number];

export interface RawMesh {
  positions: Float32Array;
  indices: Uint32Array;
}

export type PartKind =
  | "screw"
  | "roller"
  | "nut"
  | "screwGear"
  | "ringGear"
  | "rollerGear"
  | "carrier";

export interface PartModel extends RawMesh {
  id: string;
  kind: PartKind;
  /** Roller number for rollers and roller gears, 1-based. */
  instance?: number;
  axial?: "top" | "bottom";
  color: string;
  /** Rotation about the local Z axis, radians. */
  rotationZ: number;
  /** Local origin in the assembly, mm. */
  translation: Vec3;
  flatShaded?: boolean;
}

export interface MeshSettings {
  /** Segments around one turn of a threaded member. */
  thetaSamples: number;
  /** Axial sections per thread pitch. */
  axialSamplesPerPitch: number;
  /** Sample points along each involute flank of a gear tooth. */
  gearProfileSamples: number;
  /** Segments of circular holes, bores and plain cylinders. */
  circleSamples: number;
}

export const DEFAULT_MESH_SETTINGS: MeshSettings = {
  thetaSamples: 144,
  axialSamplesPerPitch: 16,
  gearProfileSamples: 12,
  circleSamples: 64,
};

export const getMeshSettingsIssues = (settings: MeshSettings): string[] => {
  const issues: string[] = [];
  const check = (
    name: keyof MeshSettings,
    value: number,
    min: number,
    max: number,
  ) => {
    if (!Number.isInteger(value) || value < min || value > max)
      issues.push(`${name} must be an integer from ${min} to ${max}`);
  };
  check("thetaSamples", settings.thetaSamples, 24, 1024);
  check("axialSamplesPerPitch", settings.axialSamplesPerPitch, 4, 128);
  check("gearProfileSamples", settings.gearProfileSamples, 4, 64);
  check("circleSamples", settings.circleSamples, 12, 512);
  return issues;
};

const weldQuantum = 1e8;

/**
 * Small indexed-mesh builder with optional vertex welding.  Every face can be
 * given an approximate outward direction, so caps, shafts and thread surfaces
 * stay consistently oriented without hand-written vertex order.
 */
export class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly indices: number[] = [];
  private readonly welded = new Map<string, number>();

  vertex(x: number, y: number, z: number) {
    const qx = Math.round(x * weldQuantum);
    const qy = Math.round(y * weldQuantum);
    const qz = Math.round(z * weldQuantum);
    const key = `${qx}|${qy}|${qz}`;
    const existing = this.welded.get(key);
    if (existing !== undefined) return existing;
    const index = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.welded.set(key, index);
    return index;
  }

  private normal(a: number, b: number, c: number): Vec3 {
    const p = this.positions;
    const ax = p[a * 3];
    const ay = p[a * 3 + 1];
    const az = p[a * 3 + 2];
    const ux = p[b * 3] - ax;
    const uy = p[b * 3 + 1] - ay;
    const uz = p[b * 3 + 2] - az;
    const vx = p[c * 3] - ax;
    const vy = p[c * 3 + 1] - ay;
    const vz = p[c * 3 + 2] - az;
    return [
      uy * vz - uz * vy,
      uz * vx - ux * vz,
      ux * vy - uy * vx,
    ];
  }

  triangle(a: number, b: number, c: number, target?: Vec3) {
    let n = this.normal(a, b, c);
    if (Math.hypot(...n) < 1e-18) return;
    if (target) {
      const dot = n[0] * target[0] + n[1] * target[1] + n[2] * target[2];
      if (dot < 0) {
        [b, c] = [c, b];
      }
    }
    this.indices.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number, target?: Vec3) {
    this.triangle(a, b, c, target);
    this.triangle(a, c, d, target);
  }

  build(): RawMesh {
    return {
      positions: new Float32Array(this.positions),
      indices: new Uint32Array(this.indices),
    };
  }
}

export const computeSignedVolume = (mesh: RawMesh): number => {
  const { positions: p, indices: idx } = mesh;
  let sum = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const ia = idx[i] * 3;
    const ib = idx[i + 1] * 3;
    const ic = idx[i + 2] * 3;
    const ax = p[ia];
    const ay = p[ia + 1];
    const az = p[ia + 2];
    const bx = p[ib];
    const by = p[ib + 1];
    const bz = p[ib + 2];
    const cx = p[ic];
    const cy = p[ic + 1];
    const cz = p[ic + 2];
    sum +=
      ax * (by * cz - bz * cy) +
      ay * (bz * cx - bx * cz) +
      az * (bx * cy - by * cx);
  }
  return sum / 6;
};

export const flipMesh = (mesh: RawMesh): RawMesh => {
  const indices = new Uint32Array(mesh.indices);
  for (let i = 0; i < indices.length; i += 3) {
    [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
  }
  return { positions: mesh.positions, indices };
};

export const orientOutward = (mesh: RawMesh): RawMesh =>
  computeSignedVolume(mesh) < 0 ? flipMesh(mesh) : mesh;

export const transformPoint = (
  x: number,
  y: number,
  z: number,
  rotationZ: number,
  translation: Vec3,
): Vec3 => {
  const c = Math.cos(rotationZ);
  const s = Math.sin(rotationZ);
  return [x * c - y * s + translation[0], x * s + y * c + translation[1], z + translation[2]];
};

/** Returns a copy with the part placement baked into world coordinates. */
export const toWorldMesh = (part: PartModel): RawMesh => {
  if (part.rotationZ === 0 && part.translation.every((v) => v === 0)) {
    return { positions: part.positions, indices: part.indices };
  }
  const positions = new Float32Array(part.positions.length);
  const c = Math.cos(part.rotationZ);
  const s = Math.sin(part.rotationZ);
  for (let i = 0; i < part.positions.length; i += 3) {
    const x = part.positions[i];
    const y = part.positions[i + 1];
    positions[i] = x * c - y * s + part.translation[0];
    positions[i + 1] = x * s + y * c + part.translation[1];
    positions[i + 2] = part.positions[i + 2] + part.translation[2];
  }
  return { positions, indices: part.indices };
};

export interface Bounds3 {
  min: Vec3;
  max: Vec3;
}

export const getAssemblyBounds = (parts: PartModel[]): Bounds3 => {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const part of parts) {
    const c = Math.cos(part.rotationZ);
    const s = Math.sin(part.rotationZ);
    for (let i = 0; i < part.positions.length; i += 3) {
      const x = part.positions[i];
      const y = part.positions[i + 1];
      const wx = x * c - y * s + part.translation[0];
      const wy = x * s + y * c + part.translation[1];
      const wz = part.positions[i + 2] + part.translation[2];
      if (wx < min[0]) min[0] = wx;
      if (wy < min[1]) min[1] = wy;
      if (wz < min[2]) min[2] = wz;
      if (wx > max[0]) max[0] = wx;
      if (wy > max[1]) max[1] = wy;
      if (wz > max[2]) max[2] = wz;
    }
  }
  return { min, max };
};

export const getPartWorldBounds = (part: PartModel): Bounds3 => {
  const { positions } = part;
  const c = Math.cos(part.rotationZ);
  const s = Math.sin(part.rotationZ);
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const wx = x * c - y * s + part.translation[0];
    const wy = x * s + y * c + part.translation[1];
    const wz = positions[i + 2] + part.translation[2];
    if (wx < min[0]) min[0] = wx;
    if (wy < min[1]) min[1] = wy;
    if (wz < min[2]) min[2] = wz;
    if (wx > max[0]) max[0] = wx;
    if (wy > max[1]) max[1] = wy;
    if (wz > max[2]) max[2] = wz;
  }
  return { min, max };
};
