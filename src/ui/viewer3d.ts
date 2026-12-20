import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  FrontSide,
  GridHelper,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Plane,
  RepeatWrapping,
  Scene,
  ShapeUtils,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { AssemblyModel } from "../geometry/parts";
import type { PartModel, Vec3 } from "../geometry/mesh";

export type SectionAxis = "x" | "y" | "z";

export interface SectionState {
  enabled: boolean;
  axis: SectionAxis;
  offset: number;
  invert: boolean;
  fill: boolean;
}

interface ViewerPart {
  part: PartModel;
  mesh: Mesh;
  material: MeshStandardMaterial;
  geometry: BufferGeometry;
  worldPositions: Float32Array;
}

const SECTION_NUDGE = 1e-4;

const axisInfo = (axis: SectionAxis) => {
  if (axis === "x") {
    return {
      u: (_x: number, y: number, z: number): [number, number] => [y, z],
      world: (u: number, v: number, offset: number): Vec3 => [offset, u, v],
    };
  }
  if (axis === "y") {
    return {
      u: (x: number, _y: number, z: number): [number, number] => [z, x],
      world: (u: number, v: number, offset: number): Vec3 => [v, offset, u],
    };
  }
  return {
    u: (x: number, y: number, _z: number): [number, number] => [x, y],
    world: (u: number, v: number, offset: number): Vec3 => [u, v, offset],
  };
};

const signedArea = (loop: [number, number][]) => {
  let area = 0;
  for (let i = 0; i < loop.length; i++) {
    const [x0, y0] = loop[i];
    const [x1, y1] = loop[(i + 1) % loop.length];
    area += x0 * y1 - x1 * y0;
  }
  return area / 2;
};

const pointInPolygon = (
  point: [number, number],
  polygon: [number, number][],
) => {
  const [px, py] = point;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const intersects =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
};

const pointKey = (point: [number, number]) =>
  `${Math.round(point[0] * 100000)}|${Math.round(point[1] * 100000)}`;

const edgeKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

const createHatchTexture = () => {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = "#c7d0dc";
  ctx.lineWidth = 7;
  for (let x = -64; x <= 128; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 64, 0);
    ctx.stroke();
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  return texture;
};

/**
 * Three.js 3D viewport for the assembly.  The viewport deliberately owns only
 * the scene; the app builds the surrounding controls and part tree.
 */
export class Viewer3D {
  private readonly container: HTMLElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera: PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly root = new Group();
  private readonly resizeObserver: ResizeObserver;
  private readonly capMaterial: MeshBasicMaterial;
  private readonly hatchTexture: CanvasTexture | null;
  private grid: GridHelper | null = null;
  private readonly parts = new Map<string, ViewerPart>();
  private readonly clippingPlane = new Plane();
  private capMesh: Mesh | null = null;
  private assembly: AssemblyModel | null = null;
  private section: SectionState = {
    enabled: false,
    axis: "z",
    offset: 0,
    invert: false,
    fill: true,
  };
  private meshDirty = false;
  private capsFrame = 0;
  private active = true;
  private lastClippingEnabled = false;
  private smoothShading = true;

  constructor(container: HTMLElement) {
    this.container = container;
    this.renderer = new WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.localClippingEnabled = true;
    this.renderer.domElement.className = "viewer-canvas";
    container.append(this.renderer.domElement);

    this.camera = new PerspectiveCamera(38, 1, 0.1, 5000);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.85;
    this.controls.target.set(0, 0, 0);
    this.controls.addEventListener("change", () => this.render());

    this.scene.add(this.root);
    this.scene.add(new HemisphereLight(0xffffff, 0x7c8798, 1.1));
    const key = new DirectionalLight(0xffffff, 2.35);
    key.position.set(80, -120, 160);
    this.scene.add(key);
    const fill = new DirectionalLight(0xdbeafe, 0.9);
    fill.position.set(-90, 95, 80);
    this.scene.add(fill);

    this.hatchTexture = createHatchTexture();
    this.capMaterial = new MeshBasicMaterial({
      vertexColors: true,
      map: this.hatchTexture ?? undefined,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.capMesh = new Mesh(new BufferGeometry(), this.capMaterial);
    this.capMesh.frustumCulled = false;
    this.capMesh.visible = false;
    this.capMesh.renderOrder = 5;
    this.scene.add(this.capMesh);

    this.loadGrid(null);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    window.requestAnimationFrame(() => this.resize());
  }

  setAssembly(assembly: AssemblyModel) {
    this.assembly = assembly;
    this.clearMeshes();
    const world = new Float32Array(assembly.parts.reduce((sum, part) => sum + part.positions.length, 0));
    let cursor = 0;
    for (const part of assembly.parts) {
      const geometry = new BufferGeometry();
      geometry.setAttribute(
        "position",
        new BufferAttribute(part.positions, 3),
      );
      geometry.setIndex(new BufferAttribute(part.indices, 1));
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      const material = new MeshStandardMaterial({
        color: new Color(part.color),
        roughness: 0.52,
        metalness: 0.18,
        flatShading: !this.smoothShading || part.flatShaded === true,
        side: FrontSide,
        clippingPlanes: [],
      });
      const mesh = new Mesh(geometry, material);
      mesh.position.set(
        part.translation[0],
        part.translation[1],
        part.translation[2],
      );
      mesh.rotation.z = part.rotationZ;
      mesh.name = part.id;
      mesh.frustumCulled = true;
      this.root.add(mesh);
      this.parts.set(part.id, {
        part,
        mesh,
        material,
        geometry,
        worldPositions: part.positions,
      });
      // Keep one shared array in the item, copied once below, instead of
      // asking each part to transform its own vertices at section time.
      const item = this.parts.get(part.id);
      if (item) {
        const start = cursor;
        cursor += part.positions.length;
        const worldPart = world.subarray(start, cursor);
        const c = Math.cos(part.rotationZ);
        const s = Math.sin(part.rotationZ);
        for (let i = 0; i < part.positions.length; i += 3) {
          const x = part.positions[i];
          const y = part.positions[i + 1];
          const z = part.positions[i + 2];
          worldPart[i] = x * c - y * s + part.translation[0];
          worldPart[i + 1] = x * s + y * c + part.translation[1];
          worldPart[i + 2] = z + part.translation[2];
        }
        item.worldPositions = worldPart;
      }
    }

    this.applyClipping();
    this.fitView();
    this.loadGrid(assembly);
    this.markCapsDirty();
  }

  setVisibility(partId: string, visible: boolean) {
    const item = this.parts.get(partId);
    if (!item) return;
    item.mesh.visible = visible;
    if (this.section.enabled && this.section.fill) this.markCapsDirty();
    this.render();
  }

  setSection(section: SectionState) {
    const changed =
      section.axis !== this.section.axis ||
      section.offset !== this.section.offset ||
      section.enabled !== this.section.enabled ||
      section.invert !== this.section.invert ||
      section.fill !== this.section.fill;
    this.section = { ...section };
    if (!changed) return;
    this.applyClipping();
    if (this.section.enabled && this.section.fill) this.markCapsDirty();
    else if (this.capMesh) this.capMesh.visible = false;
    this.render();
  }

  setSmoothShading(enabled: boolean) {
    if (this.smoothShading === enabled) return;
    this.smoothShading = enabled;
    for (const item of this.parts.values()) {
      const flat = !enabled || item.part.flatShaded === true;
      if (item.material.flatShading !== flat) {
        item.material.flatShading = flat;
        item.material.needsUpdate = true;
      }
    }
    this.render();
  }

  resetView() {
    this.fitView();
  }

  setActive(active: boolean) {
    if (this.active === active) return;
    this.active = active;
    if (active) {
      this.resize();
      this.render();
    }
  }

  resize() {
    const width = Math.max(1, Math.floor(this.container.clientWidth));
    const height = Math.max(1, Math.floor(this.container.clientHeight));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  render() {
    if (!this.active) return;
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.resizeObserver.disconnect();
    for (const item of this.parts.values()) {
      item.geometry.dispose();
      item.material.dispose();
    }
    this.parts.clear();
    this.capMesh?.geometry.dispose();
    this.capMaterial.dispose();
    this.hatchTexture?.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private clearMeshes() {
    for (const child of [...this.root.children]) {
      this.root.remove(child);
    }
    for (const item of this.parts.values()) {
      item.geometry.dispose();
      item.material.dispose();
    }
    this.parts.clear();
    if (this.capMesh) this.capMesh.visible = false;
  }

  private loadGrid(assembly: AssemblyModel | null) {
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.geometry.dispose();
      const material = this.grid.material;
      if (Array.isArray(material)) material.forEach((item) => item.dispose());
      else material.dispose();
    }
    if (!assembly) return;
    const { bounds } = assembly;
    const span = Math.max(
      bounds.max[0] - bounds.min[0],
      bounds.max[1] - bounds.min[1],
      10,
    );
    const size = Math.max(60, span * 2.4);
    const grid = new GridHelper(size, 24, 0x8b9bb0, 0xc6d0dc);
    grid.rotation.x = Math.PI / 2;
    grid.position.set(
      (bounds.min[0] + bounds.max[0]) / 2,
      (bounds.min[1] + bounds.max[1]) / 2,
      bounds.min[2] - Math.max(1, (bounds.max[2] - bounds.min[2]) * 0.03),
    );
    grid.material.transparent = true;
    grid.material.opacity = 0.6;
    this.grid = grid;
    this.scene.add(grid);
  }

  private fitView() {
    if (!this.assembly) return;
    const { bounds } = this.assembly;
    const center = new Vector3(
      (bounds.min[0] + bounds.max[0]) / 2,
      (bounds.min[1] + bounds.max[1]) / 2,
      (bounds.min[2] + bounds.max[2]) / 2,
    );
    const radius = Math.max(
      1,
      0.5 *
        Math.hypot(
          bounds.max[0] - bounds.min[0],
          bounds.max[1] - bounds.min[1],
          bounds.max[2] - bounds.min[2],
        ),
    );
    const distance = (radius / Math.sin((this.camera.fov * Math.PI) / 360)) * 1.08;
    const direction = new Vector3(1, -1.35, 0.9).normalize();
    this.camera.position.copy(center).addScaledVector(direction, distance);
    this.camera.near = Math.max(0.1, radius / 200);
    this.camera.far = Math.max(2000, radius * 50);
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(center);
    this.controls.update();
    this.render();
  }

  private applyClipping() {
    const enabled = this.section.enabled;
    const sign = this.section.invert ? 1 : -1;
    const cut = this.section.offset + SECTION_NUDGE;
    const normal = new Vector3(
      this.section.axis === "x" ? sign : 0,
      this.section.axis === "y" ? sign : 0,
      this.section.axis === "z" ? sign : 0,
    );
    this.clippingPlane.set(normal, -sign * cut);
    for (const item of this.parts.values()) {
      item.material.clippingPlanes = enabled ? [this.clippingPlane] : [];
      if (enabled !== this.lastClippingEnabled) item.material.needsUpdate = true;
    }
    this.lastClippingEnabled = enabled;
  }

  private markCapsDirty() {
    if (!this.section.enabled || !this.section.fill) return;
    if (this.meshDirty) return;
    this.meshDirty = true;
    if (this.capsFrame) return;
    this.capsFrame = window.requestAnimationFrame(() => {
      this.capsFrame = 0;
      this.meshDirty = false;
      this.rebuildCaps();
      this.render();
    });
  }

  private rebuildCaps() {
    if (!this.section.enabled || !this.section.fill || !this.assembly) {
      if (this.capMesh) this.capMesh.visible = false;
      return;
    }
    const info = axisInfo(this.section.axis);
    const offset = this.section.offset + SECTION_NUDGE;
    const positions: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];

    for (const item of this.parts.values()) {
      if (!item.mesh.visible) continue;
      const loops2D = this.sectionLoops(item, offset, info.u);
      if (!loops2D.length) continue;
      const depth = loops2D.map((loop, i) =>
        loops2D.reduce(
          (count, other, j) =>
            i !== j && pointInPolygon(loop[0], other) ? count + 1 : count,
          0,
        ),
      );
      const color = new Color(item.part.color);
      for (let i = 0; i < loops2D.length; i++) {
        if (depth[i] % 2 !== 0) continue;
        const contour = loops2D[i];
        const holes = loops2D.filter(
          (other, j) =>
            depth[j] === depth[i] + 1 && pointInPolygon(other[0], contour),
        );
        if (Math.abs(signedArea(contour)) < 1e-8) continue;
        const contourVec = contour.map(([u, v]) => new Vector2(u, v));
        const holeVecs = holes.map((hole) =>
          hole.map(([u, v]) => new Vector2(u, v)),
        );
        const all = [...contourVec, ...holeVecs.flat()];
        const faces = ShapeUtils.triangulateShape(contourVec, holeVecs);
        for (const face of faces) {
          for (const index of face) {
            const point = all[index];
            if (!point) continue;
            const [x, y, z] = info.world(point.x, point.y, offset);
            positions.push(x, y, z);
            colors.push(color.r, color.g, color.b);
            uvs.push(point.x / 2, point.y / 2);
          }
        }
      }
    }

    if (!this.capMesh) return;
    this.capMesh.geometry.dispose();
    if (!positions.length) {
      this.capMesh.geometry = new BufferGeometry();
      this.capMesh.visible = false;
      return;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(positions), 3),
    );
    geometry.setAttribute(
      "color",
      new BufferAttribute(new Float32Array(colors), 3),
    );
    geometry.setAttribute(
      "uv",
      new BufferAttribute(new Float32Array(uvs), 2),
    );
    geometry.computeBoundingSphere();
    this.capMesh.geometry = geometry;
    this.capMesh.visible = true;
  }

  private sectionLoops(
    item: ViewerPart,
    offset: number,
    project: (x: number, y: number, z: number) => [number, number],
  ): [number, number][][] {
    const positions = item.worldPositions;
    const indices = item.part.indices;
    const axis = this.section.axis;
    const pointMap = new Map<string, [number, number]>();
    const adjacency = new Map<string, string[]>();
    const edges = new Set<string>();

    const coordinate = (index: number) => {
      const base = index * 3;
      return axis === "x"
        ? positions[base]
        : axis === "y"
          ? positions[base + 1]
          : positions[base + 2];
    };

    const addPoint = (point: [number, number]) => {
      const key = pointKey(point);
      if (!pointMap.has(key)) pointMap.set(key, point);
      return key;
    };

    for (let t = 0; t < indices.length; t += 3) {
      const ia = indices[t];
      const ib = indices[t + 1];
      const ic = indices[t + 2];
      const da = coordinate(ia) - offset;
      const db = coordinate(ib) - offset;
      const dc = coordinate(ic) - offset;
      const eps = 1e-7;
      if (
        (da > eps && db > eps && dc > eps) ||
        (da < -eps && db < -eps && dc < -eps) ||
        (Math.abs(da) <= eps && Math.abs(db) <= eps && Math.abs(dc) <= eps)
      ) {
        continue;
      }

      const trianglePoints: [number, number][] = [];
      const localKeys = new Set<string>();
      const addLocal = (point: [number, number]) => {
        const key = pointKey(point);
        if (!localKeys.has(key)) {
          localKeys.add(key);
          trianglePoints.push(point);
        }
      };

      const examineEdge = (from: number, to: number, dFrom: number, dTo: number) => {
        const fx = positions[from * 3];
        const fy = positions[from * 3 + 1];
        const fz = positions[from * 3 + 2];
        const tx = positions[to * 3];
        const ty = positions[to * 3 + 1];
        const tz = positions[to * 3 + 2];
        if (Math.abs(dFrom) <= eps) addLocal(project(fx, fy, fz));
        if (Math.abs(dTo) <= eps) addLocal(project(tx, ty, tz));
        if ((dFrom > eps && dTo < -eps) || (dFrom < -eps && dTo > eps)) {
          const ratio = dFrom / (dFrom - dTo);
          addLocal(
            project(
              fx + (tx - fx) * ratio,
              fy + (ty - fy) * ratio,
              fz + (tz - fz) * ratio,
            ),
          );
        }
      };
      examineEdge(ia, ib, da, db);
      examineEdge(ib, ic, db, dc);
      examineEdge(ic, ia, dc, da);

      if (trianglePoints.length < 2) continue;
      let p0 = trianglePoints[0];
      let p1 = trianglePoints[1];
      let best = (p0[0] - p1[0]) ** 2 + (p0[1] - p1[1]) ** 2;
      for (let i = 0; i < trianglePoints.length; i++) {
        for (let j = i + 1; j < trianglePoints.length; j++) {
          const distance =
            (trianglePoints[i][0] - trianglePoints[j][0]) ** 2 +
            (trianglePoints[i][1] - trianglePoints[j][1]) ** 2;
          if (distance > best) {
            best = distance;
            p0 = trianglePoints[i];
            p1 = trianglePoints[j];
          }
        }
      }
      if (best < 1e-16) continue;

      const keyA = addPoint(p0);
      const keyB = addPoint(p1);
      if (keyA === keyB) continue;
      const eKey = edgeKey(keyA, keyB);
      if (edges.has(eKey)) continue;
      edges.add(eKey);
      const aList = adjacency.get(keyA);
      if (aList) aList.push(keyB);
      else adjacency.set(keyA, [keyB]);
      const bList = adjacency.get(keyB);
      if (bList) bList.push(keyA);
      else adjacency.set(keyB, [keyA]);
    }

    const used = new Set<string>();
    const loops: [number, number][][] = [];
    for (const [start, neighbours] of adjacency) {
      for (const first of neighbours) {
        const firstEdge = edgeKey(start, first);
        if (used.has(firstEdge)) continue;
        used.add(firstEdge);
        const loop: [number, number][] = [pointMap.get(start)!, pointMap.get(first)!];
        let current = first;
        let closed = false;
        for (let guard = 0; guard <= edges.size + 2; guard++) {
          const candidates = adjacency.get(current) ?? [];
          const next = candidates.find(
            (candidate) => !used.has(edgeKey(current, candidate)),
          );
          if (!next) break;
          used.add(edgeKey(current, next));
          if (next === start) {
            closed = true;
            break;
          }
          loop.push(pointMap.get(next)!);
          current = next;
        }
        if (closed && loop.length >= 3) loops.push(loop);
      }
    }
    return loops;
  }
}
