// Salvar/abrir o arquivo de backup no celular: compartilhar (Arquivos, Drive, WhatsApp...) e seletor de arquivos.
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export async function saveBackupFile(name: string, json: string) {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  file.write(json);
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Salvar backup' });
}

export async function pickBackupFile(): Promise<string | null> {
  const res = await File.pickFileAsync({ mimeTypes: ['application/json', 'text/plain', '*/*'] });
  if (res.canceled) return null;
  return res.result.text();
}
