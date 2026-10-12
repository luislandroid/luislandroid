import type { ImportedImage } from './importPlans';

export async function pickPdf(): Promise<ImportedImage[]> {
  throw new Error('No celular, importe a planta como imagem (foto, print ou PNG/JPG). PDF está disponível na versão web.');
}
