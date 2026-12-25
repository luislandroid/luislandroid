// Leitura do cable schedule e localização de TAGs de equipamentos em texto de PDF.
// Funções puras (sem DOM): recebem a grade de células ou os textos com posição.
import { parseNum, uid } from './format';
import type { Cable, Point } from './types';

/** TAG comparável: "MCC-01", "mcc 01" e "MCC_01" viram "MCC01". */
export const normTag = (t: string) =>
  t
    .normalize('NFD')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

export type Field = 'tag' | 'from' | 'to' | 'type' | 'size' | 'length';
export type ColumnMap = Partial<Record<Field, number>>;

export const FIELD_LABEL: Record<Field, string> = {
  tag: 'TAG do cabo',
  from: 'De (origem)',
  to: 'Para (destino)',
  type: 'Tipo',
  size: 'Seção / formação',
  length: 'Comprimento (m)',
};

/** Grade de células (linhas × colunas), vinda de Excel, CSV ou de uma tabela em PDF. */
export type Grid = { name: string; rows: string[][] };

export type Schedule = { header: string[]; rows: string[][]; map: ColumnMap; source: string };

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9²]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

/** Reconhece o cabeçalho de uma coluna (português e inglês). */
export function classifyHeader(text: string): Field | null {
  const w = words(text);
  if (!w.length) return null;
  const has = (...k: string[]) => k.some((x) => w.includes(x));
  const aboutCable = has('cabo', 'cable', 'tag', 'circuito', 'circuit');
  if (has('end') && has('a')) return 'from';
  if (has('end') && has('b')) return 'to';
  if (has('from', 'origem', 'origin', 'source', 'start') || (w[0] === 'de' && !aboutCable)) return 'from';
  if (has('to', 'destino', 'destination', 'end') || ((w[0] === 'para' || w[0] === 'ate') && !aboutCable)) return 'to';
  if (has('length', 'comprimento', 'comp', 'len', 'metragem', 'distancia', 'lenght')) return 'length';
  if (has('size', 'secao', 'seccao', 'bitola', 'mm2', 'mm²', 'section', 'csa')) return 'size';
  if (has('type', 'tipo', 'spec', 'especificacao', 'construction', 'formacao', 'cores', 'modelo', 'designation')) return 'type';
  if (aboutCable || has('id', 'ref', 'no', 'nº', 'numero', 'number', 'item')) return 'tag';
  return null;
}

function detectMap(header: string[]): ColumnMap {
  const map: ColumnMap = {};
  header.forEach((h, i) => {
    const f = classifyHeader(h);
    if (f && map[f] == null) map[f] = i;
  });
  return map;
}

/** Acha a linha de cabeçalho (a que reconhece mais colunas, com origem e destino) e o mapeamento. */
export function detectSchedule(grids: Grid[]): Schedule | null {
  let best: { score: number; grid: Grid; row: number; map: ColumnMap } | null = null;
  for (const grid of grids) {
    for (let i = 0; i < Math.min(40, grid.rows.length); i++) {
      const map = detectMap(grid.rows[i]);
      const score = Object.keys(map).length + (map.from != null && map.to != null ? 10 : 0);
      if (!best || score > best.score) best = { score, grid, row: i, map };
    }
  }
  if (!best) return null;
  const { grid, row, map } = best;
  const width = Math.max(...grid.rows.map((r) => r.length));
  const pad = (r: string[]) => Array.from({ length: width }, (_, i) => (r[i] ?? '').toString().trim());
  return { header: pad(grid.rows[row]), rows: grid.rows.slice(row + 1).map(pad), map, source: grid.name };
}

export function scheduleToCables(s: Schedule): Cable[] {
  const { map } = s;
  const cell = (r: string[], f: Field) => (map[f] != null ? (r[map[f]!] ?? '').trim() : '');
  const headerNorm = s.header.map((h) => words(h).join(' '));
  const out: Cable[] = [];
  for (const r of s.rows) {
    const from = cell(r, 'from');
    const to = cell(r, 'to');
    if (!from || !to) continue;
    // Cabeçalho repetido (tabelas de várias páginas).
    if (map.from != null && words(from).join(' ') === headerNorm[map.from]) continue;
    const len = parseNum(cell(r, 'length').replace(/[^\d.,]/g, ''));
    out.push({
      id: uid(),
      tag: cell(r, 'tag') || `C${String(out.length + 1).padStart(3, '0')}`,
      from,
      to,
      type: cell(r, 'type') || undefined,
      size: cell(r, 'size') || undefined,
      length: len > 0 ? len : undefined,
    });
  }
  return out;
}

/** CSV/TXT com separador detectado (; , ou tab) e aspas. */
export function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cur);
      cur = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else cur += c;
  }
  if (cur || row.length) rows.push([...row, cur]);
  return rows.filter((r) => r.some((c) => c.trim()));
}

// ---------------------------------------------------------------------------
// Texto de PDF com posição

/** Um trecho de texto do PDF, já em pixels da imagem da página (y para baixo). */
export type TextItem = {
  str: string;
  page: number;
  /** Início da linha de base. */
  x: number;
  y: number;
  /** Comprimento ao longo da direção do texto e altura da fonte. */
  w: number;
  h: number;
  /** Direção do texto (vetor unitário). Horizontal = (1, 0). */
  dx: number;
  dy: number;
};

type Line = { page: number; text: string; items: TextItem[]; /** posição de cada caractere de text */ at: Point[]; h: number };

/**
 * Agrupa os trechos em linhas de texto (inclusive textos girados). Um espaço maior que
 * `splitGap` × altura da fonte quebra a linha (rótulos vizinhos na planta não se misturam).
 */
export function buildLines(items: TextItem[], splitGap = 1.2): Line[] {
  const groups = new Map<string, TextItem[]>();
  for (const it of items) {
    if (!it.str.trim()) continue;
    const ang = Math.round((Math.atan2(it.dy, it.dx) * 180) / Math.PI / 5) * 5;
    const k = `${it.page}:${ang}`;
    const g = groups.get(k) ?? [];
    g.push(it);
    groups.set(k, g);
  }
  const lines: Line[] = [];
  for (const g of groups.values()) {
    const { dx, dy } = g[0];
    const along = (it: TextItem) => it.x * dx + it.y * dy;
    const perp = (it: TextItem) => -it.x * dy + it.y * dx;
    const sorted = [...g].sort((a, b) => perp(a) - perp(b) || along(a) - along(b));
    let band: TextItem[] = [];
    const flush = () => {
      band.sort((a, b) => along(a) - along(b));
      let cur: TextItem[] = [];
      const emit = () => {
        if (!cur.length) return;
        let text = '';
        const at: Point[] = [];
        cur.forEach((it, i) => {
          if (i > 0) {
            const prev = cur[i - 1];
            const gap = along(it) - (along(prev) + prev.w);
            if (gap > it.h * 0.15) {
              text += ' ';
              at.push({ x: it.x, y: it.y });
            }
          }
          const n = it.str.length || 1;
          for (let c = 0; c < it.str.length; c++) at.push({ x: it.x + (dx * it.w * c) / n, y: it.y + (dy * it.w * c) / n });
          at.push({ x: it.x + dx * it.w, y: it.y + dy * it.w }); // fim do trecho (sentinela)
          text += it.str + '\u0000';
        });
        lines.push({ page: cur[0].page, text, items: cur, at, h: Math.max(...cur.map((c) => c.h)) });
        cur = [];
      };
      for (const it of band) {
        const prev = cur[cur.length - 1];
        if (prev && along(it) - (along(prev) + prev.w) > Math.max(it.h, prev.h) * splitGap) emit();
        cur.push(it);
      }
      emit();
      band = [];
    };
    for (const it of sorted) {
      const ref = band[0];
      if (ref && Math.abs(perp(it) - perp(ref)) > Math.max(ref.h, it.h) * 0.5) flush();
      band.push(it);
    }
    flush();
  }
  return lines;
}

/** Regex que aceita o TAG com ou sem separadores: "MCC-01" casa com "MCC 01", "MCC01", "MCC_01". */
function tagRegex(tag: string) {
  const chunks = tag.toUpperCase().match(/[A-Z]+|[0-9]+/g);
  if (!chunks) return null;
  return new RegExp(`(?<![A-Z0-9])${chunks.join('[\\s\\-_./\\u0000]*')}(?![A-Z0-9])`, 'g');
}

/**
 * TAG genérico de equipamento, usado quando ainda não há cable schedule: "MCC-01", "P-101A",
 * "STM-B-PJB-014", "STM-M-DCN-RCK-01". Segmentos separados por hífen, com pelo menos um dígito;
 * números de desenho longos (carimbo) ficam de fora pelo tamanho.
 */
const GENERIC_TAG = /(?<![A-Z0-9-])[A-Z][A-Z0-9]{0,7}(?:-[A-Z0-9]{1,8}){1,4}(?![A-Z0-9-])/g;

export type FoundTag = { tag: string; page: number; pos: Point };

/**
 * Localiza TAGs nas linhas de texto do PDF. Quando o mesmo TAG aparece várias vezes (rótulo na
 * planta e de novo numa tabela, legenda ou nota), fica a ocorrência mais perto dos equipamentos
 * que aparecem uma vez só, que estão no desenho. Sem essa referência, fica a mais "isolada".
 */
export function locateTags(items: TextItem[], tags: string[]): FoundTag[] {
  const lines = buildLines(items).map((l) => ({ ...l, upper: l.text.toUpperCase(), norm: normTag(l.text) }));
  const candidates = new Map<string, { score: number; found: FoundTag }[]>();

  const consider = (tag: string, line: (typeof lines)[number], start: number, end: number) => {
    const a = line.at[start];
    const b = line.at[end];
    if (!a || !b) return;
    const it = line.items[0];
    // Centro do texto: meio da linha de base, deslocado meia altura "para cima" do texto.
    const pos = { x: (a.x + b.x) / 2 + it.dy * line.h * 0.35, y: (a.y + b.y) / 2 - it.dx * line.h * 0.35 };
    const score = line.norm.length - normTag(tag).length;
    const k = normTag(tag);
    const list = candidates.get(k) ?? [];
    list.push({ score, found: { tag, page: line.page, pos } });
    candidates.set(k, list);
  };

  if (tags.length) {
    const unique = [...new Map(tags.map((t) => [normTag(t), t])).entries()].filter(([k]) => k);
    for (const [k, tag] of unique) {
      const re = tagRegex(tag);
      if (!re) continue;
      for (const line of lines) {
        if (!line.norm.includes(k)) continue;
        for (const m of line.upper.matchAll(re)) consider(tag, line, m.index!, m.index! + m[0].length);
      }
    }
  } else {
    for (const line of lines)
      for (const m of line.upper.matchAll(GENERIC_TAG))
        if (/\d/.test(m[0]) && m[0].length <= 24) consider(m[0], line, m.index!, m.index! + m[0].length);
  }

  // Referência: mediana (por página) das posições dos TAGs que aparecem uma vez só.
  const anchors = new Map<number, Point[]>();
  for (const list of candidates.values())
    if (list.length === 1) anchors.set(list[0].found.page, [...(anchors.get(list[0].found.page) ?? []), list[0].found.pos]);
  const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const centers = new Map(
    [...anchors].filter(([, pts]) => pts.length >= 3).map(([page, pts]) => [page, { x: median(pts.map((p) => p.x)), y: median(pts.map((p) => p.y)) }]),
  );
  return [...candidates.values()].map((list) => {
    const rank = (c: (typeof list)[number]) => {
      const center = centers.get(c.found.page);
      // A distância decide; o "isolamento" do texto só desempata.
      return center ? Math.hypot(c.found.pos.x - center.x, c.found.pos.y - center.y) + c.score * 0.01 : c.score;
    };
    return list.reduce((a, b) => (rank(b) < rank(a) ? b : a)).found;
  });
}

/**
 * Reconstrói uma tabela (cable schedule em PDF) a partir dos textos: linhas por altura,
 * colunas pelas posições do cabeçalho. Páginas sem cabeçalho reaproveitam o da anterior.
 */
export function tableFromText(items: TextItem[], name: string): Grid {
  const horizontal = items.filter((it) => Math.abs(it.dy) < 0.2 && it.str.trim());
  const lines = buildLines(horizontal, Infinity)
    .map((l) => {
      // Células: trechos separados por um espaço largo.
      const cells: { text: string; x0: number; x1: number }[] = [];
      for (const it of l.items) {
        const last = cells[cells.length - 1];
        if (last && it.x - last.x1 < it.h * 0.6) {
          last.text += (it.x - last.x1 > it.h * 0.15 ? ' ' : '') + it.str;
          last.x1 = it.x + it.w;
        } else cells.push({ text: it.str, x0: it.x, x1: it.x + it.w });
      }
      return { page: l.page, y: l.items[0].y, cells: cells.map((c) => ({ ...c, text: c.text.trim() })) };
    })
    .sort((a, b) => a.page - b.page || a.y - b.y);
  let cols: { x0: number; x1: number; text: string }[] | null = null;
  let header: string[] | null = null;
  const rows: string[][] = [];
  for (const l of lines) {
    l.cells.sort((a, b) => a.x0 - b.x0);
    const map = detectMap(l.cells.map((c) => c.text));
    if (map.from != null && map.to != null) {
      cols = l.cells.map((c, i, all) => ({
        text: c.text,
        x0: i === 0 ? -Infinity : (all[i - 1].x1 + c.x0) / 2,
        x1: i === all.length - 1 ? Infinity : (c.x1 + all[i + 1].x0) / 2,
      }));
      header ??= cols.map((c) => c.text);
      continue;
    }
    if (!cols) continue;
    const row = cols.map(() => '');
    for (const c of l.cells) {
      let bi = 0;
      let bo = -Infinity;
      cols.forEach((col, i) => {
        const overlap = Math.min(c.x1, col.x1) - Math.max(c.x0, col.x0);
        if (overlap > bo) {
          bo = overlap;
          bi = i;
        }
      });
      row[bi] = row[bi] ? `${row[bi]} ${c.text}` : c.text;
    }
    rows.push(row);
  }
  if (!header) return { name, rows: [] };

  // Texto quebrado em duas linhas: linha sem origem e sem destino completa a anterior.
  const map = detectMap(header);
  const out: string[][] = [];
  for (const r of rows) {
    const prev = out[out.length - 1];
    if (prev && map.from != null && map.to != null && !r[map.from] && !r[map.to])
      r.forEach((c, i) => c && (prev[i] = prev[i] ? `${prev[i]} ${c}` : c));
    else out.push(r);
  }
  return { name, rows: [header, ...out] };
}
