// Importação de PDF (somente web): carrega o pdf.js do CDN e rasteriza cada página.
import type { ImportedImage } from './importPlans';

const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const MAX_SIDE = 2400;
export const MAX_PAGES = 30;

let loading: Promise<any> | null = null;

export function loadPdfJs(): Promise<any> {
  const w = window as any;
  if (w.pdfjsLib) return Promise.resolve(w.pdfjsLib);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = PDFJS;
    s.onload = () => {
      w.pdfjsLib.GlobalWorkerOptions.workerSrc = WORKER;
      resolve(w.pdfjsLib);
    };
    s.onerror = () => {
      loading = null;
      reject(new Error('Não foi possível carregar o leitor de PDF.'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export function chooseFile(accept = 'application/pdf'): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

/** Rasteriza a página em JPEG (lado maior = MAX_SIDE). O viewport serve para converter coordenadas do PDF. */
export async function renderPage(page: any) {
  const v1 = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: MAX_SIDE / Math.max(v1.width, v1.height) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return { base64: dataUrl.split(',')[1], width: canvas.width, height: canvas.height, viewport };
}

export async function openPdf(file: File) {
  const pdfjs = await loadPdfJs();
  return pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
}

export async function pickPdf(): Promise<ImportedImage[]> {
  const file = await chooseFile();
  if (!file) return [];
  const doc = await openPdf(file);
  const base = file.name.replace(/\.pdf$/i, '');
  const out: ImportedImage[] = [];
  for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
    const img = await renderPage(await doc.getPage(n));
    out.push({ name: doc.numPages > 1 ? `${base} - p${n}` : base, base64: img.base64, width: img.width, height: img.height });
  }
  return out;
}
