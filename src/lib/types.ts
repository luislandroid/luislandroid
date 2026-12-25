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
  /** Módulo de cabos: equipamentos localizados na planta, cable schedule e eletrocalhas existentes. */
  equipment?: Equipment[];
  cables?: Cable[];
  trays?: Tray[];
  routing?: RoutingSettings;
};

/** Equipamento (painel, motor, caixa de passagem...) identificado pelo TAG. */
export type Equipment = {
  id: string;
  tag: string;
  /** Planta e posição (pixels da imagem). Sem posição = ainda não localizado. */
  sheetId?: string;
  pos?: Point;
  source: 'pdf' | 'ai' | 'manual';
};

/** Uma linha do cable schedule. */
export type Cable = {
  id: string;
  tag: string;
  from: string;
  to: string;
  type?: string;
  size?: string;
  /** Comprimento informado no schedule (m), se houver. */
  length?: number;
};

/** Trecho de eletrocalha / leito já previsto na planta (desenhado ou detectado pela IA). Sempre ortogonal. */
export type Tray = {
  id: string;
  sheetId: string;
  points: Point[];
  /** manual = desenhada; ai = IA; color = detectada pela cor na planta. */
  source: 'manual' | 'ai' | 'color';
};

export type RoutingSettings = {
  /** Folga sobre o comprimento roteado, em %. */
  slackPct: number;
  /** Descida/subida em cada ponta (do leito até o equipamento), em m. */
  dropM: number;
};

export type Settings = {
  apiKey: string;
  model: string;
  /** Sincronização com um repositório privado do GitHub (token fica só neste aparelho). */
  github?: { token: string; repo: string };
};
