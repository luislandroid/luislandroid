// Detecção de eletrocalhas desenhadas na planta pela cor (ex.: leitos em ciano num layout).
// Função pura sobre os pixels RGBA da imagem: devolve os eixos dos trechos, só horizontais e verticais.
import type { Point } from './types';

export type Pixels = { width: number; height: number; data: Uint8ClampedArray | Uint8Array };
export type Rgb = [number, number, number];

const CELL = 6; // px por célula da grade de análise
const TOL = 70; // distância RGB aceita para "mesma cor"

function colorAt(px: Pixels, x: number, y: number): Rgb {
  const i = (Math.round(y) * px.width + Math.round(x)) * 4;
  return [px.data[i], px.data[i + 1], px.data[i + 2]];
}

const saturation = ([r, g, b]: Rgb) => Math.max(r, g, b) - Math.min(r, g, b);

/**
 * Cor da eletrocalha no ponto tocado: o pixel mais saturado (colorido) perto do toque;
 * se tudo for cinza, o mais escuro que não seja fundo branco.
 */
export function sampleColor(px: Pixels, p: Point, radius = 8): Rgb | null {
  let best: Rgb | null = null;
  let bestScore = -1;
  for (let y = Math.max(0, p.y - radius); y <= Math.min(px.height - 1, p.y + radius); y++)
    for (let x = Math.max(0, p.x - radius); x <= Math.min(px.width - 1, p.x + radius); x++) {
      const c = colorAt(px, x, y);
      const sat = saturation(c);
      const dark = 765 - (c[0] + c[1] + c[2]);
      if (dark < 60) continue; // fundo
      const score = sat > 40 ? 1000 + sat : dark / 10;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
  return best;
}

/** Grade de células com a cor-alvo, já "fechada" para unir os trilhos e travessas de um leito. */
function colorGrid(px: Pixels, target: Rgb) {
  const gw = Math.ceil(px.width / CELL);
  const gh = Math.ceil(px.height / CELL);
  const hits = new Uint16Array(gw * gh);
  const t2 = TOL * TOL;
  for (let y = 0; y < px.height; y++)
    for (let x = 0; x < px.width; x++) {
      const i = (y * px.width + x) * 4;
      const dr = px.data[i] - target[0];
      const dg = px.data[i + 1] - target[1];
      const db = px.data[i + 2] - target[2];
      if (dr * dr + dg * dg + db * db <= t2) hits[((y / CELL) | 0) * gw + ((x / CELL) | 0)]++;
    }
  let on = new Uint8Array(gw * gh);
  for (let i = 0; i < on.length; i++) on[i] = hits[i] >= 2 ? 1 : 0;
  // Fechamento (dilata e erode 2 células): preenche o miolo de leitos desenhados como "escada".
  const morph = (src: Uint8Array, dilate: boolean) => {
    const out = new Uint8Array(src.length);
    for (let y = 0; y < gh; y++)
      for (let x = 0; x < gw; x++) {
        let v = dilate ? 0 : 1;
        for (let dy = -2; dy <= 2 && v === (dilate ? 0 : 1); dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            const s = xx < 0 || yy < 0 || xx >= gw || yy >= gh ? 0 : src[yy * gw + xx];
            if (dilate && s) {
              v = 1;
              break;
            }
            if (!dilate && !s) {
              v = 0;
              break;
            }
          }
        out[y * gw + x] = v;
      }
    return out;
  };
  on = morph(morph(on, true), false);
  return { on, gw, gh };
}

/**
 * Eixos das eletrocalhas da cor `target`. Cada célula pertence a um trecho horizontal se a
 * faixa horizontal que a contém é bem mais comprida que a vertical (e vice-versa); as faixas
 * viram segmentos pelo centro. Trechos curtos (textos, símbolos) são descartados.
 */
export function detectTrays(px: Pixels, target: Rgb): Point[][] {
  const { on, gw, gh } = colorGrid(px, target);
  const minLen = Math.max(8, Math.round(Math.max(gw, gh) * 0.03));
  const hRun = new Uint16Array(gw * gh);
  const vRun = new Uint16Array(gw * gh);
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; ) {
      if (!on[y * gw + x]) {
        x++;
        continue;
      }
      let e = x;
      while (e < gw && on[y * gw + e]) e++;
      for (let k = x; k < e; k++) hRun[y * gw + k] = e - x;
      x = e;
    }
  for (let x = 0; x < gw; x++)
    for (let y = 0; y < gh; ) {
      if (!on[y * gw + x]) {
        y++;
        continue;
      }
      let e = y;
      while (e < gh && on[e * gw + x]) e++;
      for (let k = y; k < e; k++) vRun[k * gw + x] = e - y;
      y = e;
    }

  const out: Point[][] = [];
  for (const horizontal of [true, false]) {
    const mark = new Uint8Array(gw * gh);
    for (let i = 0; i < mark.length; i++) {
      const [along, across] = horizontal ? [hRun[i], vRun[i]] : [vRun[i], hRun[i]];
      // Cruzamentos (as duas faixas compridas) entram nos dois sentidos, para os eixos se encontrarem.
      mark[i] = on[i] && along >= minLen && (along >= 2 * across || across >= minLen) ? 1 : 0;
    }
    // Componentes conexos → um eixo por componente.
    const seen = new Uint8Array(gw * gh);
    for (let start = 0; start < mark.length; start++) {
      if (!mark[start] || seen[start]) continue;
      let x0 = gw;
      let x1 = 0;
      let y0 = gh;
      let y1 = 0;
      let sum = 0;
      let n = 0;
      const stack = [start];
      seen[start] = 1;
      while (stack.length) {
        const i = stack.pop()!;
        const x = i % gw;
        const y = (i / gw) | 0;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
        sum += horizontal ? y : x;
        n++;
        for (const j of [i - 1, i + 1, i - gw, i + gw]) {
          if (j < 0 || j >= mark.length || seen[j] || !mark[j]) continue;
          if ((j === i - 1 || j === i + 1) && ((j / gw) | 0) !== y) continue;
          seen[j] = 1;
          stack.push(j);
        }
      }
      const length = horizontal ? x1 - x0 + 1 : y1 - y0 + 1;
      const thick = horizontal ? y1 - y0 + 1 : x1 - x0 + 1;
      if (length < minLen || thick * 1.5 > length) continue;
      const mid = (sum / n + 0.5) * CELL;
      out.push(
        horizontal
          ? [
              { x: x0 * CELL, y: mid },
              { x: (x1 + 1) * CELL, y: mid },
            ]
          : [
              { x: mid, y: y0 * CELL },
              { x: mid, y: (y1 + 1) * CELL },
            ],
      );
    }
  }
  return dropStrays(out);
}

/**
 * Agrupa os trechos que se tocam e descarta grupos pequenos perto do maior (logos, símbolos ou
 * textos da mesma cor no carimbo). Redes separadas de tamanho parecido ficam.
 */
function dropStrays(segs: Point[][]): Point[][] {
  const gap = CELL * 3;
  const box = (s: Point[]) => ({
    x0: Math.min(s[0].x, s[1].x) - gap,
    x1: Math.max(s[0].x, s[1].x) + gap,
    y0: Math.min(s[0].y, s[1].y) - gap,
    y1: Math.max(s[0].y, s[1].y) + gap,
  });
  const boxes = segs.map(box);
  const group = segs.map((_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1) group[find(i)] = find(j);
    }
  const total = new Map<number, number>();
  segs.forEach((s, i) => total.set(find(i), (total.get(find(i)) ?? 0) + Math.abs(s[1].x - s[0].x) + Math.abs(s[1].y - s[0].y)));
  const biggest = Math.max(0, ...total.values());
  return segs.filter((_, i) => total.get(find(i))! >= biggest * 0.25);
}
