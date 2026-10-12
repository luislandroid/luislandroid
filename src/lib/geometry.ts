import type { Item, Measurement, Point, Project, Sheet } from './types';

export function dist(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Área do polígono (fórmula do laço), em px². */
export function polygonArea(points: Point[]) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

export function polylineLength(points: Point[]) {
  let len = 0;
  for (let i = 1; i < points.length; i++) len += dist(points[i - 1], points[i]);
  return len;
}

export function centroid(points: Point[]): Point {
  const n = points.length || 1;
  return {
    x: points.reduce((s, p) => s + p.x, 0) / n,
    y: points.reduce((s, p) => s + p.y, 0) / n,
  };
}

/** Quantidade bruta da medição na unidade base (m², m ou un). null = planta sem escala. */
export function rawQuantity(m: Measurement, sheet: Sheet | undefined): number | null {
  if (m.type === 'count') return m.points.length;
  const ppm = sheet?.pixelsPerMeter;
  if (!ppm) return null;
  if (m.type === 'area') return polygonArea(m.points) / (ppm * ppm);
  return polylineLength(m.points) / ppm;
}

export function unitFor(item: Pick<Item, 'type' | 'height'>) {
  if (item.type === 'area') return 'm²';
  if (item.type === 'linear') return item.height ? 'm²' : 'm';
  return 'un';
}

/** Quantidade de uma medição já convertida para a unidade do item (ex.: parede = m × altura). */
export function itemQuantity(m: Measurement, item: Item, sheet: Sheet | undefined) {
  const q = rawQuantity(m, sheet);
  if (q == null) return null;
  if (item.type === 'linear' && item.height) return q * item.height;
  return q;
}

export type ItemSummary = {
  item: Item;
  unit: string;
  measured: number;
  withWaste: number;
  subtotal: number;
  count: number;
  /** Medições ignoradas porque a planta ainda não tem escala. */
  uncalibrated: number;
};

export function summarize(project: Project) {
  const sheets = new Map(project.sheets.map((s) => [s.id, s]));
  const rows: ItemSummary[] = project.items.map((item) => {
    let measured = 0;
    let count = 0;
    let uncalibrated = 0;
    for (const m of project.measurements) {
      if (m.itemId !== item.id) continue;
      count++;
      const q = itemQuantity(m, item, sheets.get(m.sheetId));
      if (q == null) uncalibrated++;
      else measured += q;
    }
    const withWaste = measured * (1 + (item.wastePct || 0) / 100);
    return {
      item,
      unit: unitFor(item),
      measured,
      withWaste,
      subtotal: withWaste * (item.unitPrice || 0),
      count,
      uncalibrated,
    };
  });
  const direct = rows.reduce((s, r) => s + r.subtotal, 0);
  const bdi = direct * ((project.bdiPct || 0) / 100);
  return { rows, direct, bdi, total: direct + bdi };
}

export function pointInPolygon(p: Point, poly: Point[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function distToSegment(p: Point, a: Point, b: Point) {
  const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  if (!l2) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2));
  return dist(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
}

/** Encontra a medição sob o toque. `tol` em pixels da imagem. Contagens e linhas têm prioridade sobre áreas. */
export function hitTest(p: Point, measurements: Measurement[], tol: number): Measurement | undefined {
  for (const m of [...measurements].reverse()) {
    if (m.type === 'count' && m.points.some((q) => dist(p, q) <= tol * 1.4)) return m;
    if (m.type === 'linear' && m.points.some((q, i) => i > 0 && distToSegment(p, m.points[i - 1], q) <= tol)) return m;
  }
  return [...measurements].reverse().find((m) => m.type === 'area' && pointInPolygon(p, m.points));
}
