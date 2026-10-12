import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';

export type ImportedImage = { name: string; base64: string; width: number; height: number };

const MAX_SIDE = 2400;

/** Redimensiona para no máximo MAX_SIDE px e devolve JPEG em base64. */
export async function normalizeImage(uri: string, maxSide = MAX_SIDE, compress = 0.85) {
  const ctx = ImageManipulator.manipulate(uri);
  const probe = await ctx.renderAsync();
  const { width, height } = probe;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const out =
    scale < 1
      ? await ImageManipulator.manipulate(uri)
          .resize({ width: Math.round(width * scale), height: Math.round(height * scale) })
          .renderAsync()
      : probe;
  const saved = await out.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
  return { base64: saved.base64 ?? '', width: saved.width, height: saved.height };
}

export async function pickImages(): Promise<ImportedImage[]> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    quality: 1,
  });
  if (res.canceled) return [];
  const out: ImportedImage[] = [];
  for (const [i, asset] of res.assets.entries()) {
    const img = await normalizeImage(asset.uri);
    out.push({ name: asset.fileName?.replace(/\.[^.]+$/, '') || `Planta ${i + 1}`, ...img });
  }
  return out;
}

export async function takePhoto(): Promise<ImportedImage[]> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) throw new Error('Permissão da câmera negada.');
  const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
  if (res.canceled) return [];
  const img = await normalizeImage(res.assets[0].uri);
  return [{ name: 'Foto da planta', ...img }];
}

export const canImportPdf = Platform.OS === 'web';
