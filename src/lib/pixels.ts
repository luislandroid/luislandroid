// No celular a leitura dos pixels da planta não está disponível: use a versão web.
import type { Pixels } from './trayDetect';

export const canReadPixels = false;

export async function readPixels(uri: string): Promise<Pixels> {
  throw new Error('A detecção de eletrocalhas pela cor está disponível na versão web do app.');
}
