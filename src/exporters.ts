import { fmt } from "./utilities";

export type Point2 = [number, number];
export type Polyline2 = Point2[];

export interface SvgOptions {
  title?: string;
  colored?: boolean;
  yUp?: boolean;
  margin?: number;
}

const escapeXml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

/* Write one or more polylines to a millimetre-sized SVG. */
export const getSvgString = (
  polylines: Polyline2[] = [],
  {
    title = "screw-calc profile",
    colored = false,
    yUp = true,
    margin = 2,
  }: SvgOptions = {},
) => {
  const allPoints = polylines.flat(1);
  if (!allPoints.length) throw new Error("no points to export");

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const [x, y] of allPoints) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  minX -= margin;
  maxX += margin;
  minY -= margin;
  maxY += margin;
  const w = Math.max(maxX - minX, 1e-6);
  const h = Math.max(maxY - minY, 1e-6);

  // SVG's Y axis points down. Flip it around the vertical centre so +y is up.
  const transform = yUp
    ? ` transform="translate(0 ${fmt(maxY + minY)}) scale(1 -1)"`
    : "";

  const colors = [
    "#1f4e79",
    "#b45309",
    "#2f855a",
    "#7c3aed",
    "#be123c",
    "#0e7490",
  ];
  const defaultColor = "#111827";

  const parts = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(w)}mm" ` +
      `height="${fmt(h)}mm" viewBox="${fmt(minX)} ${fmt(minY)} ${fmt(w)} ${fmt(h)}">`,
    `<title>${escapeXml(title)}</title>`,
    `<g${transform} fill="none" stroke-width="0.15" stroke-linejoin="round" stroke-linecap="round">`,
  ];

  for (let i = 0; i < polylines.length; i++) {
    const line = polylines[i];
    const color = colored ? colors[i % colors.length] : defaultColor;
    const d = line
      .map(([x, y], j) => `${j === 0 ? "M" : "L"}${fmt(x)} ${fmt(y)}`)
      .join(" ");
    parts.push(`<path d="${d}" stroke="${color}"/>`);
  }

  parts.push("</g>");
  parts.push("</svg>\n");

  return parts.join("\n");
};

/* Write a minimal ASCII DXF (R12) with POLYLINE entities in millimetres. */
export const getDxfString = (
  polylines: Polyline2[] = [],
  layers?: string[],
  closed?: boolean[],
) => {
  const layerList = layers ?? new Array(polylines.length).fill("0");
  const closedList = closed ?? new Array(polylines.length).fill(true);
  const out = [
    "0",
    "SECTION",
    "2",
    "HEADER",
    "9",
    "$ACADVER",
    "1",
    "AC1009",
    "9",
    "$INSUNITS",
    "70",
    "4",
    "0",
    "ENDSEC",
    "0",
    "SECTION",
    "2",
    "ENTITIES",
  ];

  const count = Math.min(polylines.length, layerList.length, closedList.length);
  for (let i = 0; i < count; i++) {
    const line = polylines[i];
    const layer = layerList[i];
    const isClosed = closedList[i];

    if (line.length === 0) continue;

    out.push("0", "POLYLINE", "8", layer, "66", "1", "70", isClosed ? "1" : "0");

    for (const [x, y] of line) {
      out.push("0", "VERTEX", "8", layer, "10", fmt(x), "20", fmt(y), "30", "0");
    }
    out.push("0", "SEQEND", "8", layer);
  }

  out.push("0", "ENDSEC", "0", "EOF");
  return out.join("\n") + "\n";
};
