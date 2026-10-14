// No celular a leitura de Excel/PDF não está disponível: use a versão web.
import type { ImportedImage } from './importPlans';
import type { FoundTag, Grid } from './schedule';

export const canImportCableFiles = false;

const MSG = 'A leitura do cable schedule e do PDF de equipamentos está disponível na versão web do app.';

export async function pickScheduleFile(): Promise<Grid[] | null> {
  throw new Error(MSG);
}

export type EquipmentPdfPage = { image: ImportedImage; found: FoundTag[] };

export async function pickEquipmentPdf(tags: string[], onProgress?: (msg: string) => void): Promise<EquipmentPdfPage[]> {
  throw new Error(MSG);
}
