// Importação de cable schedule (Excel, CSV ou PDF) e da planta de equipamentos em PDF (somente web).
import type { ImportedImage } from './importPlans';
import { MAX_PAGES, chooseFile, openPdf, renderPage } from './pdf.web';
import { locateTags, parseCsv, tableFromText, type FoundTag, type Grid, type TextItem } from './schedule';

const XLSX_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';

export const canImportCableFiles = true;

let xlsxLoading: Promise<any> | null = null;

function loadXlsx(): Promise<any> {
  const w = window as any;
  if (w.XLSX) return Promise.resolve(w.XLSX);
  xlsxLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = XLSX_URL;
    s.onload = () => resolve(w.XLSX);
    s.onerror = () => {
      xlsxLoading = null;
      reject(new Error('Não foi possível carregar o leitor de Excel.'));
    };
    document.head.appendChild(s);
  });
  return xlsxLoading;
}

function decode(buf: ArrayBuffer) {
  const utf8 = new TextDecoder('utf-8').decode(buf);
  return utf8.includes('�') ? new TextDecoder('windows-1252').decode(buf) : utf8;
}

/** Textos da página em pixels da imagem renderizada (mesmo sistema de coordenadas da planta). */
async function pageText(page: any, viewport: any, pageNo: number): Promise<TextItem[]> {
  const content = await page.getTextContent();
  const out: TextItem[] = [];
  for (const it of content.items as any[]) {
    if (!it.str) continue;
    const [a, b, c, d, e, f] = it.transform as number[];
    const size = Math.hypot(c, d) || Math.hypot(a, b);
    const len = Math.hypot(a, b) || 1;
    const [x0, y0] = viewport.convertToViewportPoint(e, f);
    const [x1, y1] = viewport.convertToViewportPoint(e + (a / len) * it.width, f + (b / len) * it.width);
    const [hx, hy] = viewport.convertToViewportPoint(e + (c / (Math.hypot(c, d) || 1)) * size, f + (d / (Math.hypot(c, d) || 1)) * size);
    const w = Math.hypot(x1 - x0, y1 - y0);
    const h = Math.hypot(hx - x0, hy - y0);
    // Direção do texto; trechos de um caractere só não têm comprimento confiável.
    const dirLen = w || 1;
    out.push({ str: it.str, page: pageNo, x: x0, y: y0, w, h: h || 1, dx: w ? (x1 - x0) / dirLen : 1, dy: w ? (y1 - y0) / dirLen : 0 });
  }
  return out;
}

/** Abre o cable schedule. Devolve as grades (uma por aba do Excel, ou a tabela reconstruída do PDF). */
export async function pickScheduleFile(): Promise<Grid[] | null> {
  const file = await chooseFile('.xlsx,.xlsm,.xls,.ods,.csv,.txt,.pdf,application/pdf');
  if (!file) return null;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const buf = await file.arrayBuffer();
  if (ext === 'csv' || ext === 'txt') return [{ name: file.name, rows: parseCsv(decode(buf)) }];
  if (ext === 'pdf' || file.type === 'application/pdf') {
    const doc = await openPdf(file);
    const items: TextItem[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      items.push(...(await pageText(page, page.getViewport({ scale: 1 }), n)));
    }
    const grid = tableFromText(items, file.name);
    if (!grid.rows.length) throw new Error('Não encontrei uma tabela com colunas de origem e destino (From/To, De/Para) neste PDF.');
    return [grid];
  }
  const XLSX = await loadXlsx();
  const wb = XLSX.read(buf, { type: 'array' });
  return wb.SheetNames.map((name: string) => ({
    name: `${file.name} › ${name}`,
    rows: (XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' }) as unknown[][]).map((r) =>
      r.map((c) => (c == null ? '' : String(c))),
    ),
  }));
}

export type EquipmentPdfPage = { image: ImportedImage; found: FoundTag[] };

/**
 * Lê o PDF da planta: localiza os TAGs (do cable schedule, ou qualquer TAG com cara de equipamento)
 * pelo texto do PDF. Só as páginas onde algo foi achado viram plantas; se nada for achado, todas
 * viram (para localizar manualmente ou com IA).
 */
export async function pickEquipmentPdf(tags: string[], onProgress?: (msg: string) => void): Promise<EquipmentPdfPage[]> {
  const file = await chooseFile();
  if (!file) return [];
  const doc = await openPdf(file);
  const base = file.name.replace(/\.pdf$/i, '');
  const pages: { n: number; found: FoundTag[]; page: any }[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    onProgress?.(`Lendo página ${n} de ${doc.numPages}…`);
    const page = await doc.getPage(n);
    const v1 = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 2400 / Math.max(v1.width, v1.height) });
    pages.push({ n, page, found: locateTags(await pageText(page, viewport, n), tags) });
  }
  const useful = pages.filter((p) => p.found.length);
  const chosen = (useful.length ? useful : pages).slice(0, MAX_PAGES);
  const out: EquipmentPdfPage[] = [];
  for (const p of chosen) {
    onProgress?.(`Gerando imagem da página ${p.n}…`);
    const img = await renderPage(p.page);
    out.push({
      image: { name: doc.numPages > 1 ? `${base} - p${p.n}` : base, base64: img.base64, width: img.width, height: img.height },
      found: p.found,
    });
  }
  return out;
}
