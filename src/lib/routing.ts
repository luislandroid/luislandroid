// Roteamento de cabos por eletrocalha.
// Monta uma rede ortogonal por planta (leitos já existentes + troncos e derivações gerados
// automaticamente) e passa cada cabo pelo caminho mais curto dentro dela. As distâncias não
// precisam ser exatas: o objetivo é um traçado lógico, como um projetista lançaria o leito.
import { normTag } from './schedule';
import type { Cable, Equipment, Point, Project, Tray } from './types';

type Seg = { a: Point; b: Point; kind: 'tray' | 'auto' };

export type NetEdge = {
  /** Nome do trecho (T1, T2...). */
  id: string;
  a: number;
  b: number;
  len: number;
  kind: 'tray' | 'auto';
  /** TAGs dos cabos que passam pelo trecho. */
  cables: string[];
};

export type Network = { nodes: Point[]; edges: NetEdge[] };

export type RouteStatus = 'ok' | 'sem-origem' | 'sem-destino' | 'plantas-diferentes' | 'sem-caminho';

export type CableRoute = {
  cable: Cable;
  status: RouteStatus;
  sheetId?: string;
  points: Point[];
  /** Trechos percorridos, na ordem. */
  edges: string[];
  lengthPx: number;
  /** Comprimento estimado em m (com folga e descidas). null = planta sem escala ou sem rota. */
  lengthM: number | null;
};

export const STATUS_LABEL: Record<RouteStatus, string> = {
  ok: 'Roteado',
  'sem-origem': 'Origem não localizada',
  'sem-destino': 'Destino não localizado',
  'plantas-diferentes': 'Pontas em plantas diferentes',
  'sem-caminho': 'Sem caminho',
};

// Toda a geometria trabalha em pixels inteiros: cantos e projeções saem das mesmas coordenadas,
// então pontos que deveriam coincidir coincidem exatamente (sem nós "quase iguais" desconectados).
const EPS = 1e-6;
const snap = (p: Point): Point => ({ x: Math.round(p.x), y: Math.round(p.y) });
const key = (p: Point) => `${Math.round(p.x)}:${Math.round(p.y)}`;
const manhattan = (p: Point, q: Point) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const isH = (s: Seg) => Math.abs(s.a.y - s.b.y) <= EPS;

function bbox(s: Seg) {
  return {
    x0: Math.min(s.a.x, s.b.x),
    x1: Math.max(s.a.x, s.b.x),
    y0: Math.min(s.a.y, s.b.y),
    y1: Math.max(s.a.y, s.b.y),
  };
}

/** Ao desenhar um leito, cada trecho novo fica horizontal ou vertical. */
export function snapOrtho(prev: Point, p: Point): Point {
  return Math.abs(p.x - prev.x) >= Math.abs(p.y - prev.y) ? { x: p.x, y: prev.y } : { x: prev.x, y: p.y };
}

/** Polilinha → segmentos ortogonais (trechos inclinados, vindos da IA, viram um "L"). */
function toSegs(points: Point[], kind: Seg['kind']): Seg[] {
  const out: Seg[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = snap(points[i - 1]);
    const b = snap(points[i]);
    if (manhattan(a, b) <= EPS) continue;
    if (Math.abs(a.x - b.x) <= EPS || Math.abs(a.y - b.y) <= EPS) out.push({ a, b, kind });
    else {
      const c = { x: b.x, y: a.y };
      out.push({ a, b: c, kind }, { a: c, b, kind });
    }
  }
  return out;
}

/** Ponto mais próximo de p sobre um segmento ortogonal. */
function nearestOn(p: Point, s: Seg): Point {
  const b = bbox(s);
  return { x: clamp(p.x, b.x0, b.x1), y: clamp(p.y, b.y0, b.y1) };
}

/**
 * Liga p ao ponto q do segmento s. Se q é o "pé" da perpendicular, é uma reta; senão
 * o leito é prolongado na própria direção até alinhar e desce até p (um "L").
 */
function connect(p: Point, q: Point, s: Seg, horizontalFirst: boolean): Seg[] {
  if (Math.abs(p.x - q.x) <= EPS || Math.abs(p.y - q.y) <= EPS) return [{ a: q, b: p, kind: 'auto' }];
  const degenerate = manhattan(s.a, s.b) <= EPS;
  const alongX = degenerate ? horizontalFirst : isH(s);
  const corner = alongX ? { x: p.x, y: q.y } : { x: q.x, y: p.y };
  return [
    { a: q, b: corner, kind: 'auto' },
    { a: corner, b: p, kind: 'auto' },
  ];
}

function weightedMedian(values: { v: number; w: number }[]) {
  const sorted = [...values].sort((a, b) => a.v - b.v);
  const half = sorted.reduce((s, x) => s + x.w, 0) / 2;
  let acc = 0;
  for (const x of sorted) {
    acc += x.w;
    if (acc >= half) return x.v;
  }
  return sorted[sorted.length - 1]?.v ?? 0;
}

function touches(s: Seg, t: Seg) {
  const a = bbox(s);
  const b = bbox(t);
  return a.x0 <= b.x1 + EPS && b.x0 <= a.x1 + EPS && a.y0 <= b.y1 + EPS && b.y0 <= a.y1 + EPS;
}

/** Leitos desenhados soltos (sem se tocar) são interligados pelo menor "L". */
function joinComponents(segs: Seg[], horizontalFirst: boolean) {
  const comp = segs.map((_, i) => i);
  const find = (i: number): number => (comp[i] === i ? i : (comp[i] = find(comp[i])));
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++) if (touches(segs[i], segs[j])) comp[find(i)] = find(j);

  for (;;) {
    const root = find(0);
    let best: { d: number; p: Point; q: Point; s: Seg } | null = null;
    for (let i = 0; i < segs.length; i++) {
      if (find(i) !== root) continue;
      for (let j = 0; j < segs.length; j++) {
        if (find(j) === root) continue;
        for (const [from, to] of [
          [segs[j], segs[i]],
          [segs[i], segs[j]],
        ]) {
          for (const p of [from.a, from.b]) {
            const q = nearestOn(p, to);
            const d = manhattan(p, q);
            if (!best || d < best.d) best = { d, p, q, s: to };
          }
        }
      }
    }
    if (!best) return segs;
    const added = connect(best.p, best.q, best.s, horizontalFirst);
    segs.push(...added);
    // Recalcula os componentes com os trechos novos.
    for (let i = comp.length; i < segs.length; i++) comp.push(i);
    for (let i = 0; i < segs.length; i++)
      for (let j = Math.max(i + 1, segs.length - added.length); j < segs.length; j++)
        if (touches(segs[i], segs[j])) comp[find(i)] = find(j);
  }
}

type Terminal = { key: string; p: Point; weight: number };

/**
 * Gera os segmentos da rede: leitos existentes (interligados) ou, sem eles, um tronco principal
 * na direção de maior espalhamento dos equipamentos. Depois cada equipamento é ligado ao ponto
 * mais próximo da rede (estilo Prim / árvore de Steiner retilínea), o que faz as derivações
 * compartilharem os mesmos leitos em vez de cada cabo seguir sozinho.
 */
function buildSegments(terminals: Terminal[], trays: Seg[]): Seg[] {
  const xs = terminals.map((t) => t.p.x);
  const ys = terminals.map((t) => t.p.y);
  const horizontalFirst = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
  const segs = trays.length ? joinComponents([...trays], horizontalFirst) : [];
  const pending = [...terminals];

  if (!segs.length && pending.length) {
    if (pending.length >= 3) {
      if (horizontalFirst) {
        const y = weightedMedian(pending.map((t) => ({ v: t.p.y, w: t.weight })));
        segs.push({ a: { x: Math.min(...xs), y }, b: { x: Math.max(...xs), y }, kind: 'auto' });
      } else {
        const x = weightedMedian(pending.map((t) => ({ v: t.p.x, w: t.weight })));
        segs.push({ a: { x, y: Math.min(...ys) }, b: { x, y: Math.max(...ys) }, kind: 'auto' });
      }
    } else {
      // Poucos equipamentos: parte do que tem mais cabos (normalmente o painel).
      const seed = [...pending].sort((a, b) => b.weight - a.weight)[0];
      segs.push({ a: seed.p, b: seed.p, kind: 'auto' });
    }
  }

  // Melhor ligação de cada equipamento pendente; a cada passo só os trechos novos são testados.
  const best = pending.map(() => ({ d: Infinity, q: { x: 0, y: 0 } as Point, s: segs[0] }));
  const relax = (from: number) => {
    pending.forEach((t, i) => {
      for (let k = from; k < segs.length; k++) {
        const q = nearestOn(t.p, segs[k]);
        const d = manhattan(t.p, q);
        if (d < best[i].d) best[i] = { d, q, s: segs[k] };
      }
    });
  };
  relax(0);
  while (pending.length) {
    let i = 0;
    for (let k = 1; k < pending.length; k++) if (best[k].d < best[i].d) i = k;
    const [t] = pending.splice(i, 1);
    const [b] = best.splice(i, 1);
    const from = segs.length;
    if (b.d > EPS) segs.push(...connect(t.p, b.q, b.s, horizontalFirst));
    relax(from);
  }
  return segs.filter((s) => manhattan(s.a, s.b) > EPS);
}

/** Quebra os segmentos em todos os cruzamentos/encontros e monta o grafo. */
function buildGraph(segs: Seg[], terminals: Point[]): { net: Network; nodeOf: Map<string, number> } {
  const nodes: Point[] = [];
  const nodeOf = new Map<string, number>();
  const node = (p: Point) => {
    const k = key(p);
    let i = nodeOf.get(k);
    if (i == null) {
      i = nodes.length;
      nodes.push(p);
      nodeOf.set(k, i);
    }
    return i;
  };
  const edges = new Map<string, NetEdge>();

  segs.forEach((s, si) => {
    const b = bbox(s);
    const pts: Point[] = [s.a, s.b];
    segs.forEach((t, ti) => {
      if (ti === si) return;
      const c = bbox(t);
      const x0 = Math.max(b.x0, c.x0);
      const x1 = Math.min(b.x1, c.x1);
      const y0 = Math.max(b.y0, c.y0);
      const y1 = Math.min(b.y1, c.y1);
      if (x0 <= x1 + EPS && y0 <= y1 + EPS) pts.push({ x: x0, y: y0 }, { x: Math.max(x0, x1), y: Math.max(y0, y1) });
    });
    for (const p of terminals) if (p.x >= b.x0 - EPS && p.x <= b.x1 + EPS && p.y >= b.y0 - EPS && p.y <= b.y1 + EPS) pts.push(p);

    const along = isH(s) ? (p: Point) => p.x : (p: Point) => p.y;
    const fixed = isH(s) ? (p: Point) => ({ x: p.x, y: s.a.y }) : (p: Point) => ({ x: s.a.x, y: p.y });
    const ids = [...new Set(pts.sort((p, q) => along(p) - along(q)).map((p) => node(fixed(p))))];
    for (let i = 1; i < ids.length; i++) {
      const [a, c] = ids[i - 1] < ids[i] ? [ids[i - 1], ids[i]] : [ids[i], ids[i - 1]];
      const k = `${a}-${c}`;
      const prev = edges.get(k);
      if (prev) {
        if (s.kind === 'tray') prev.kind = 'tray';
        continue;
      }
      edges.set(k, { id: '', a, b: c, len: manhattan(nodes[a], nodes[c]), kind: s.kind, cables: [] });
    }
  });

  const list = [...edges.values()].filter((e) => e.len > 0);
  list.forEach((e, i) => (e.id = `T${i + 1}`));
  return { net: { nodes, edges: list }, nodeOf };
}

/** Dijkstra a partir de um nó; devolve a aresta de chegada de cada nó. */
function shortestFrom(net: Network, adj: number[][], src: number) {
  const distTo = new Float64Array(net.nodes.length).fill(Infinity);
  const via = new Int32Array(net.nodes.length).fill(-1);
  distTo[src] = 0;
  const heap: [number, number][] = [[0, src]];
  const push = (item: [number, number]) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up][0] <= heap[i][0]) break;
      [heap[up], heap[i]] = [heap[i], heap[up]];
      i = up;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [d, u] = pop();
    if (d > distTo[u]) continue;
    for (const ei of adj[u]) {
      const e = net.edges[ei];
      const v = e.a === u ? e.b : e.a;
      const nd = d + e.len;
      if (nd < distTo[v]) {
        distTo[v] = nd;
        via[v] = ei;
        push([nd, v]);
      }
    }
  }
  return via;
}

/** Remove vértices intermediários alinhados. */
function simplify(points: Point[]) {
  return points.filter((p, i) => {
    if (i === 0 || i === points.length - 1) return true;
    const a = points[i - 1];
    const b = points[i + 1];
    return !((Math.abs(a.x - p.x) <= EPS && Math.abs(b.x - p.x) <= EPS) || (Math.abs(a.y - p.y) <= EPS && Math.abs(b.y - p.y) <= EPS));
  });
}

/** Equipamentos localizados, por TAG normalizado. */
export function equipmentIndex(equipment: Equipment[] = []) {
  const map = new Map<string, Equipment>();
  for (const e of equipment) {
    const k = normTag(e.tag);
    if (!k) continue;
    const prev = map.get(k);
    if (!prev || (!prev.pos && e.pos)) map.set(k, e);
  }
  return map;
}

export type RoutingResult = {
  networks: Map<string, Network>;
  routes: CableRoute[];
};

export function routeProject(project: Project): RoutingResult {
  const cables = project.cables ?? [];
  const eq = equipmentIndex(project.equipment);
  const settings = project.routing ?? { slackPct: 10, dropM: 2 };
  const sheets = new Map(project.sheets.map((s) => [s.id, s]));
  const routes: CableRoute[] = [];
  const bySheet = new Map<string, { route: CableRoute; from: Equipment; to: Equipment }[]>();

  for (const cable of cables) {
    const from = eq.get(normTag(cable.from));
    const to = eq.get(normTag(cable.to));
    const route: CableRoute = { cable, status: 'ok', points: [], edges: [], lengthPx: 0, lengthM: null };
    routes.push(route);
    if (!from?.pos || !from.sheetId || !sheets.has(from.sheetId)) route.status = 'sem-origem';
    else if (!to?.pos || !to.sheetId || !sheets.has(to.sheetId)) route.status = 'sem-destino';
    else if (from.sheetId !== to.sheetId) route.status = 'plantas-diferentes';
    else {
      route.sheetId = from.sheetId;
      const list = bySheet.get(from.sheetId) ?? [];
      list.push({ route, from, to });
      bySheet.set(from.sheetId, list);
    }
  }

  const networks = new Map<string, Network>();
  for (const sheet of project.sheets) {
    const jobs = bySheet.get(sheet.id) ?? [];
    const trays: Seg[] = (project.trays ?? []).filter((t: Tray) => t.sheetId === sheet.id).flatMap((t) => toSegs(t.points, 'tray'));
    if (!jobs.length && !trays.length) continue;

    const terminals = new Map<string, Terminal>();
    for (const { from, to } of jobs)
      for (const e of [from, to]) {
        const k = key(e.pos!);
        const t = terminals.get(k);
        if (t) t.weight++;
        else terminals.set(k, { key: k, p: snap(e.pos!), weight: 1 });
      }
    const termList = [...terminals.values()];
    const segs = termList.length ? buildSegments(termList, trays) : trays;
    const { net, nodeOf } = buildGraph(
      segs,
      termList.map((t) => t.p),
    );
    networks.set(sheet.id, net);

    const adj: number[][] = net.nodes.map(() => []);
    net.edges.forEach((e, i) => {
      adj[e.a].push(i);
      adj[e.b].push(i);
    });
    const cache = new Map<number, Int32Array>();
    const ppm = sheet.pixelsPerMeter;

    for (const { route, from, to } of jobs) {
      const src = nodeOf.get(key(from.pos!));
      const dst = nodeOf.get(key(to.pos!));
      if (src == null || dst == null) {
        route.status = 'sem-caminho';
        continue;
      }
      if (src === dst) {
        route.points = [net.nodes[src], net.nodes[dst]];
      } else {
        let via = cache.get(src);
        if (!via) cache.set(src, (via = shortestFrom(net, adj, src)));
        const pathEdges: number[] = [];
        for (let v = dst; v !== src; ) {
          const ei = via[v];
          if (ei < 0) break;
          pathEdges.push(ei);
          const e = net.edges[ei];
          v = e.a === v ? e.b : e.a;
        }
        if (via[dst] < 0) {
          route.status = 'sem-caminho';
          continue;
        }
        pathEdges.reverse();
        const pts = [net.nodes[src]];
        let cur = src;
        for (const ei of pathEdges) {
          const e = net.edges[ei];
          cur = e.a === cur ? e.b : e.a;
          pts.push(net.nodes[cur]);
          e.cables.push(route.cable.tag);
          route.lengthPx += e.len;
        }
        route.points = simplify(pts);
        route.edges = pathEdges.map((ei) => net.edges[ei].id);
      }
      if (ppm) route.lengthM = (route.lengthPx / ppm) * (1 + (settings.slackPct || 0) / 100) + 2 * (settings.dropM || 0);
    }
  }
  return { networks, routes };
}

export type TagInfo = { key: string; tag: string; eq?: Equipment; located: boolean; cables: number };

/** Todos os equipamentos do projeto: os citados no cable schedule e os já cadastrados/localizados. */
export function tagList(project: Project): TagInfo[] {
  const eq = equipmentIndex(project.equipment);
  const sheets = new Set(project.sheets.map((s) => s.id));
  const map = new Map<string, TagInfo>();
  const add = (tag: string, cable: boolean) => {
    const key = normTag(tag);
    if (!key) return;
    let info = map.get(key);
    if (!info) {
      const e = eq.get(key);
      info = { key, tag: e?.tag ?? tag, eq: e, located: !!(e?.pos && e.sheetId && sheets.has(e.sheetId)), cables: 0 };
      map.set(key, info);
    }
    if (cable) info.cables++;
  };
  for (const c of project.cables ?? []) {
    add(c.from, true);
    add(c.to, true);
  }
  for (const e of project.equipment ?? []) add(e.tag, false);
  return [...map.values()].sort((a, b) => a.tag.localeCompare(b.tag, 'pt-BR', { numeric: true }));
}
