const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const num = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2, minimumFractionDigits: 2 });

export const money = (v: number) => brl.format(Number.isFinite(v) ? v : 0);
export const qty = (v: number) => num.format(Number.isFinite(v) ? v : 0);

/** Converte "1.234,5" ou "1234.5" em número. */
export function parseNum(text: string): number {
  const t = text.trim().replace(/\s/g, '');
  if (!t) return 0;
  const normalized = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
  const v = Number(normalized);
  return Number.isFinite(v) ? v : 0;
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const PALETTE = ['#E4572E', '#2E86AB', '#29A35A', '#F2A541', '#8E44AD', '#D7263D', '#1B998B', '#3F51B5', '#FF6F91', '#6D6875'];
