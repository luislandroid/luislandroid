// Pixels da imagem da planta (web): desenha num canvas no tamanho original.
import type { Pixels } from './trayDetect';

export const canReadPixels = true;

const cache = new Map<string, Promise<Pixels>>();

export function readPixels(uri: string): Promise<Pixels> {
  let p = cache.get(uri);
  if (!p) {
    p = new Promise<Pixels>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        resolve({ width: data.width, height: data.height, data: data.data });
      };
      img.onerror = () => reject(new Error('Não foi possível ler a imagem da planta.'));
      img.src = uri;
    });
    cache.clear(); // guarda só a planta atual: a grade de pixels é grande
    cache.set(uri, p);
  }
  return p;
}
