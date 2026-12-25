// Armazenamento das imagens das plantas no celular (Android/iOS): arquivos no diretório do app.
import { File, Paths } from 'expo-file-system';

export async function saveImage(id: string, base64Jpeg: string): Promise<string> {
  const file = new File(Paths.document, `sheet-${id}.jpg`);
  if (file.exists) file.delete();
  file.create();
  file.write(base64Jpeg, { encoding: 'base64' });
  return file.uri;
}

export async function loadImageUri(ref: string): Promise<string> {
  return ref;
}

export async function deleteImage(ref: string) {
  try {
    const file = new File(ref);
    if (file.exists) file.delete();
  } catch {
    // arquivo já removido
  }
}

/** Conteúdo da imagem em base64 (para o backup). */
export async function readImageBase64(ref: string): Promise<string> {
  return new File(ref).base64();
}

/** Referência local da imagem da planta, se ela já estiver neste aparelho. */
export async function findImage(sheetId: string): Promise<string | null> {
  const file = new File(Paths.document, `sheet-${sheetId}.jpg`);
  return file.exists ? file.uri : null;
}
