export type Point = { x: number; y: number };

export type MeasureType = 'area' | 'linear' | 'count';

/** Um item de orçamento (no Takeoff tradicional: "condição"). */
export type Item = {
  id: string;
  name: string;
  type: MeasureType;
  color: string;
  unitPrice: number;
  /** Perda / desperdício em % aplicado sobre a quantidade medida. */
  wastePct: number;
  /** Só para itens lineares: se > 0, converte comprimento em área (ex.: paredes). */
  height?: number;
};

export type Sheet = {
  id: string;
  name: string;
  /** Referência da imagem (arquivo no celular ou id no IndexedDB na web). */
  imageRef: string;
  width: number;
  height: number;
  /** Pixels da imagem por metro real. Indefinido até calibrar a escala. */
  pixelsPerMeter?: number;
};

export type Measurement = {
  id: string;
  sheetId: string;
  itemId: string;
  type: MeasureType;
  points: Point[];
  label?: string;
  source: 'manual' | 'ai';
};

export type Project = {
  id: string;
  name: string;
  client: string;
  address: string;
  /** BDI / margem em %. */
  bdiPct: number;
  createdAt: number;
  updatedAt: number;
  sheets: Sheet[];
  items: Item[];
  measurements: Measurement[];
};

export type Settings = {
  apiKey: string;
  model: string;
};
