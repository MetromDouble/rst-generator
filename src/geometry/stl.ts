import type { PartModel } from "./mesh";

const writeVector = (
  view: DataView,
  offset: number,
  x: number,
  y: number,
  z: number,
) => {
  view.setFloat32(offset, x, true);
  view.setFloat32(offset + 4, y, true);
  view.setFloat32(offset + 8, z, true);
};

/**
 * Binary STL writer.  ``applyPlacement`` turns each part's local mesh into
 * assembly coordinates; pass false to export one part in its own frame.
 */
export const getStlBinary = (
  parts: PartModel[],
  applyPlacement = true,
): ArrayBuffer => {
  const triangleCount = parts.reduce(
    (sum, part) => sum + part.indices.length / 3,
    0,
  );
  const buffer = new ArrayBuffer(84 + triangleCount * 50);
  const view = new DataView(buffer);
  const header = "RST generator binary STL, units: mm";
  for (let i = 0; i < Math.min(header.length, 80); i++) {
    view.setUint8(i, header.charCodeAt(i));
  }
  view.setUint32(80, triangleCount, true);
  let offset = 84;

  for (const part of parts) {
    const p = part.positions;
    const idx = part.indices;
    const c = Math.cos(part.rotationZ);
    const s = Math.sin(part.rotationZ);
    const get = (i: number): [number, number, number] => {
      const x = p[i * 3];
      const y = p[i * 3 + 1];
      const z = p[i * 3 + 2];
      if (!applyPlacement) return [x, y, z];
      return [
        x * c - y * s + part.translation[0],
        x * s + y * c + part.translation[1],
        z + part.translation[2],
      ];
    };

    for (let i = 0; i < idx.length; i += 3) {
      const a = get(idx[i]);
      const b = get(idx[i + 1]);
      const cc = get(idx[i + 2]);
      const ux = b[0] - a[0];
      const uy = b[1] - a[1];
      const uz = b[2] - a[2];
      const vx = cc[0] - a[0];
      const vy = cc[1] - a[1];
      const vz = cc[2] - a[2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz);
      if (len > 0) {
        nx /= len;
        ny /= len;
        nz /= len;
      }
      writeVector(view, offset, nx, ny, nz);
      offset += 12;
      writeVector(view, offset, a[0], a[1], a[2]);
      offset += 12;
      writeVector(view, offset, b[0], b[1], b[2]);
      offset += 12;
      writeVector(view, offset, cc[0], cc[1], cc[2]);
      offset += 12;
      view.setUint16(offset, 0, true);
      offset += 2;
    }
  }

  return buffer;
};
