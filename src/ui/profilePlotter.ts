import { t, type Lang } from "./i18n";

export interface ProfilePlotData {
  polylines: [number, number][][];
  envelope?: { z: number[]; raw: number[]; fit: number[] };
  xLabel: string;
  yLabel: string;
  equalAspect: boolean;
}

const niceStep = (range: number, count: number): number => {
  const raw = range / Math.max(1, count);
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const factor =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return factor * magnitude;
};

const ticksFor = (min: number, max: number, count: number): number[] => {
  if (!(max > min) || !Number.isFinite(min) || !Number.isFinite(max)) {
    return Number.isFinite(min) ? [min] : [];
  }
  const step = niceStep(max - min, count);
  const start = Math.ceil(min / step) * step;
  const result: number[] = [];
  for (
    let value = start;
    value <= max + step * 1e-9;
    value += step
  ) {
    result.push(Number(value.toPrecision(12)));
  }
  return result;
};

const formatTick = (value: number): string => {
  if (Math.abs(value) < 1e-12) return "0";
  const abs = Math.abs(value);
  if (abs >= 10000 || abs < 0.001) return value.toExponential(2);
  return Number(value.toPrecision(6)).toString();
};

/**
 * Small dependency-free 2D plot.  It draws with a uniform pixel-space zoom
 * and pan so labels stay readable at every zoom level.
 */
export class ProfilePlotter {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly resizeObserver: ResizeObserver;
  private plot: ProfilePlotData | null = null;
  private lang: Lang = "ru";
  private showRaw = true;
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private width = 0;
  private height = 0;
  private baseSx = 1;
  private baseSy = 1;
  private originX = 0;
  private originY = 0;
  private minX = 0;
  private maxY = 1;
  private dragging = false;
  private lastPoint = { x: 0, y: 0 };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2d canvas is not available");
    this.ctx = ctx;
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement ?? canvas);

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("dblclick", this.onDoubleClick);
    window.requestAnimationFrame(() => this.resize());
  }

  setPlot(plot: ProfilePlotData, lang: Lang, showRaw: boolean) {
    this.plot = plot;
    this.lang = lang;
    this.showRaw = showRaw;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.draw();
  }

  clear(lang: Lang) {
    this.plot = null;
    this.lang = lang;
    this.draw();
  }

  setLanguage(lang: Lang) {
    this.lang = lang;
    this.draw();
  }

  setShowRaw(showRaw: boolean) {
    this.showRaw = showRaw;
    this.draw();
  }

  resetView() {
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.draw();
  }

  private onDoubleClick = () => this.resetView();

  private onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    this.dragging = true;
    this.lastPoint = { x: event.clientX, y: event.clientY };
    this.canvas.setPointerCapture(event.pointerId);
    this.canvas.classList.add("is-dragging");
  };

  private onPointerMove = (event: PointerEvent) => {
    if (!this.dragging) return;
    this.panX += event.clientX - this.lastPoint.x;
    this.panY += event.clientY - this.lastPoint.y;
    this.lastPoint = { x: event.clientX, y: event.clientY };
    this.draw();
  };

  private onPointerUp = (event: PointerEvent) => {
    if (!this.dragging) return;
    this.dragging = false;
    this.canvas.classList.remove("is-dragging");
    if (this.canvas.hasPointerCapture(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId);
    }
  };

  private onWheel = (event: WheelEvent) => {
    event.preventDefault();
    if (!this.plot) return;
    const bounds = this.canvas.getBoundingClientRect();
    const px = event.clientX - bounds.left;
    const py = event.clientY - bounds.top;
    const factor = Math.exp(-event.deltaY * 0.001);
    const newZoom = Math.min(60, Math.max(0.2, this.zoom * factor));
    const ratio = newZoom / this.zoom;
    this.panX = px - this.originX - (px - this.originX - this.panX) * ratio;
    this.panY = py - this.originY - (py - this.originY - this.panY) * ratio;
    this.zoom = newZoom;
    this.draw();
  };

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width));
    const height = Math.max(1, Math.floor(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  private computeBaseTransform() {
    const plot = this.plot;
    if (!plot) return false;
    const all = plot.polylines.flat();
    if (this.showRaw && plot.envelope) {
      for (let i = 0; i < plot.envelope.z.length; i++) {
        all.push([plot.envelope.z[i], plot.envelope.raw[i]]);
      }
    }
    if (!all.length) return false;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [x, y] of all) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    let dx = maxX - minX;
    let dy = maxY - minY;
    if (dx <= 0) dx = 1;
    if (dy <= 0) dy = 1;
    const padX = dx * 0.05;
    const padY = dy * 0.08;
    minX -= padX;
    maxX += padX;
    minY -= padY;
    maxY += padY;

    const left = 62;
    const right = 18;
    const top = 16;
    const bottom = 40;
    const plotW = Math.max(1, this.width - left - right);
    const plotH = Math.max(1, this.height - top - bottom);
    const sx = plotW / (maxX - minX);
    const sy = plotH / (maxY - minY);
    let baseSx = sx;
    let baseSy = sy;
    let originX = left;
    let originY = top;
    if (plot.equalAspect) {
      const scale = Math.min(sx, sy);
      baseSx = scale;
      baseSy = scale;
      originX = left + (plotW - (maxX - minX) * scale) / 2;
      originY = top + (plotH - (maxY - minY) * scale) / 2;
    }
    this.baseSx = baseSx;
    this.baseSy = baseSy;
    this.originX = originX;
    this.originY = originY;
    this.minX = minX;
    this.maxY = maxY;
    return true;
  }

  private toScreen(x: number, y: number): [number, number] {
    return [
      this.originX + (x - this.minX) * this.baseSx * this.zoom + this.panX,
      this.originY + (this.maxY - y) * this.baseSy * this.zoom + this.panY,
    ];
  }

  private fromScreenX(px: number): number {
    return (
      this.minX +
      (px - this.originX - this.panX) / (this.baseSx * this.zoom)
    );
  }

  private fromScreenY(py: number): number {
    return (
      this.maxY -
      (py - this.originY - this.panY) / (this.baseSy * this.zoom)
    );
  }

  private draw() {
    const ctx = this.ctx;
    const width = this.width;
    const height = this.height;
    if (width <= 0 || height <= 0) return;
    ctx.save();
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    // The context transform is set in resize(); drawing coordinates are CSS px.
    const plot = this.plot;
    if (!plot || !this.computeBaseTransform()) {
      ctx.fillStyle = "#64748b";
      ctx.font = "13px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("—", width / 2, height / 2);
      return;
    }

    const left = 62;
    const right = 18;
    const top = 16;
    const bottom = 40;
    const plotLeft = left;
    const plotTop = top;
    const plotRight = width - right;
    const plotBottom = height - bottom;
    const plotW = Math.max(1, plotRight - plotLeft);
    const plotH = Math.max(1, plotBottom - plotTop);

    const visibleMinX = this.fromScreenX(plotLeft);
    const visibleMaxX = this.fromScreenX(plotRight);
    const visibleMinY = this.fromScreenY(plotBottom);
    const visibleMaxY = this.fromScreenY(plotTop);

    const xTicks = ticksFor(
      visibleMinX,
      visibleMaxX,
      Math.max(3, Math.floor(plotW / 82)),
    );
    const yTicks = ticksFor(
      visibleMinY,
      visibleMaxY,
      Math.max(3, Math.floor(plotH / 50)),
    );

    ctx.save();
    ctx.beginPath();
    ctx.rect(plotLeft, plotTop, plotW, plotH);
    ctx.clip();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(plotLeft, plotTop, plotW, plotH);

    // Grid.
    ctx.lineWidth = 1;
    for (const value of xTicks) {
      const [px] = this.toScreen(value, 0);
      if (px < plotLeft - 1 || px > plotRight + 1) continue;
      ctx.strokeStyle = Math.abs(value) < 1e-12 ? "#cbd5e1" : "#eef1f5";
      ctx.beginPath();
      ctx.moveTo(px, plotTop);
      ctx.lineTo(px, plotBottom);
      ctx.stroke();
    }
    for (const value of yTicks) {
      const [, py] = this.toScreen(0, value);
      if (py < plotTop - 1 || py > plotBottom + 1) continue;
      ctx.strokeStyle = Math.abs(value) < 1e-12 ? "#cbd5e1" : "#eef1f5";
      ctx.beginPath();
      ctx.moveTo(plotLeft, py);
      ctx.lineTo(plotRight, py);
      ctx.stroke();
    }

    // Profile lines.
    ctx.strokeStyle = "#1f4e79";
    ctx.lineWidth = 1.6;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const line of plot.polylines) {
      if (!line.length) continue;
      ctx.beginPath();
      line.forEach(([x, y], index) => {
        const [px, py] = this.toScreen(x, y);
        if (index === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }

    // Raw envelope points.
    if (this.showRaw && plot.envelope) {
      ctx.fillStyle = "#d97706";
      for (let i = 0; i < plot.envelope.z.length; i++) {
        const [px, py] = this.toScreen(
          plot.envelope.z[i],
          plot.envelope.raw[i],
        );
        ctx.beginPath();
        ctx.arc(px, py, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // Border and ticks.
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1;
    ctx.strokeRect(plotLeft, plotTop, plotW, plotH);
    ctx.fillStyle = "#64748b";
    ctx.font = "11px system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const value of yTicks) {
      const [, py] = this.toScreen(0, value);
      if (py < plotTop - 0.5 || py > plotBottom + 0.5) continue;
      ctx.fillText(formatTick(value), plotLeft - 7, py);
      ctx.strokeStyle = "#cbd5e1";
      ctx.beginPath();
      ctx.moveTo(plotLeft - 4, py);
      ctx.lineTo(plotLeft, py);
      ctx.stroke();
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const value of xTicks) {
      const [px] = this.toScreen(value, 0);
      if (px < plotLeft - 0.5 || px > plotRight + 0.5) continue;
      ctx.fillText(formatTick(value), px, plotBottom + 7);
      ctx.strokeStyle = "#cbd5e1";
      ctx.beginPath();
      ctx.moveTo(px, plotBottom);
      ctx.lineTo(px, plotBottom + 4);
      ctx.stroke();
    }

    const mm = t(this.lang, "unit.mm");
    ctx.fillStyle = "#475569";
    ctx.font = "12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(plot.xLabel.replace("mm", mm), plotLeft + plotW / 2, height - 8);
    ctx.save();
    ctx.translate(16, plotTop + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(plot.yLabel.replace("mm", mm), 0, 0);
    ctx.restore();
  }
}
