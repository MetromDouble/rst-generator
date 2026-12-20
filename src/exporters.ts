import { fmt } from "./utiities";

/* Write one or more polylines to a millimetre-sized SVG. */
export const getSvgString = (
  polylines: [number, number][][] = [],
  colored: boolean = false,
  yUp: boolean = true,
  margin: number = 2,
) => {
  const allPoints = polylines.flat(1);
  if (!allPoints.length) throw new Error("no points to export");

  let minX = Number.MAX_VALUE;
  let maxX = Number.MIN_VALUE;
  let minY = Number.MAX_VALUE;
  let maxY = Number.MIN_VALUE;

  allPoints.forEach((point) => {
    minX = Math.min(minX, point[0]);
    maxX = Math.max(maxX, point[0]);
    minY = Math.min(minY, point[1]);
    maxY = Math.max(maxY, point[1]);
  });
  minX -= margin;
  maxX += margin;
  minY -= margin;
  maxY += margin;
  const w = Math.max(maxX - minX, 1e-6);
  const h = Math.max(maxY - minY, 1e-6);

  // If yUp, flip around the vertical centre of the viewBox so +y is up.
  const transform = ` transform="translate(0 ${yUp ? fmt(-maxY - minY) : fmt(maxY + minY)}) scale(1 -1)"`;

  const defaultColor = "#000000";
  const colors = [
    "#1f4e79",
    "#b45309",
    "#2f855a",
    "#7c3aed",
    "#be123c",
    "#0e7490",
  ];

  const parts = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(w)}mm" `,
    `height="${fmt(h)}mm" viewBox="${fmt(minX)} ${fmt(minY)} ${fmt(w)} ${fmt(h)}">`,
    `<title>{title}</title>`,
    `<g${transform} fill="none" stroke-width="0.15" stroke-linejoin="round" stroke-linecap="round">`,
  ];

  for (let i = 0; i < polylines.length; i++) {
    const line = polylines[i];
    const color = colored ? colors[i % colors.length] : defaultColor;
    const d = [" "];
    for (let j = 0; j < line.length; j++) {
      const [x, y] = line[j];
      d.push(`${j === 0 ? "M" : "L"}${fmt(x)} ${fmt(y)}`);
    }
    parts.push(`<path d="${d.join("")}" stroke="${color}"/>`);
  }

  parts.push("</g>");
  parts.push("</svg>\n");

  return parts.join("\n");
};

/* Write a minimal ASCII DXF (R12) with POLYLINE entities in millimetres. */
export const getDxfString = (
  polylines: [number, number][][] = [],
  layers?: string[],
  closed?: boolean[],
) => {
  let _layers: string[] = layers;
  let _closed: boolean[] = closed;
  if (!layers) {
    _layers = new Array(polylines.length).fill("0");
  }
  if (!closed) {
    _closed = new Array(polylines.length).fill(true);
  }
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

  new Array(Math.min(polylines.length, _layers.length, _layers.length))
    .fill(true)
    .forEach((_, i) => {
      const line = polylines[i];
      const layer = _layers[i];
      const isClosed = _closed[i];

      if (line.length === 0) return;

      out.push(
        ...["0", "POLYLINE", "8", layer, "66", "1", "70", isClosed ? "1" : "0"],
      );

      line.forEach(([x, y]) => {
        out.push(
          ...["0", "VERTEX", "8", layer, "10", fmt(x), "20", fmt(y), "30", "0"],
        );
      });
      out.push(...["0", "SEQEND", "8", layer]);
    });

  out.push(...["0", "ENDSEC", "0", "EOF", "\n"]);

  return out.join("\n");
};
