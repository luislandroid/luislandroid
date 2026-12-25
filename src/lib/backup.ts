// Backup dos projetos: um arquivo .json com os projetos e as imagens das plantas (base64).
// Serve para não perder dados ao trocar de aparelho/navegador e para mandar um projeto a um colega.
import { uid } from './format';
import { readImageBase64, saveImage } from './imageStore';
import type { Project } from './types';

const FORMAT = 'takeoff-ai-backup';
const VERSION = 1;

export type BackupFile = {
  format: typeof FORMAT;
  version: number;
  exportedAt: string;
  projects: Project[];
  /** Imagens por id da planta (sheet.id), em JPEG base64. */
  images: Record<string, string>;
};

export async function buildBackup(projects: Project[]): Promise<BackupFile> {
  const images: Record<string, string> = {};
  for (const p of projects) {
    for (const sh of p.sheets) {
      try {
        images[sh.id] = await readImageBase64(sh.imageRef);
      } catch {
        // imagem perdida: o projeto vai sem ela
      }
    }
  }
  return { format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), projects, images };
}

export function backupFileName(projects: Project[]) {
  const date = new Date().toISOString().slice(0, 10);
  const base = projects.length === 1 ? projects[0].name.replace(/[^\w-]+/g, '_') : 'takeoff-backup';
  return `${base}-${date}.json`;
}

export function parseBackup(text: string): BackupFile {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('O arquivo não é um backup válido.');
  }
  if (data?.format !== FORMAT || !Array.isArray(data.projects)) throw new Error('O arquivo não é um backup do TakeOff AI.');
  if (data.version > VERSION) throw new Error('Este backup foi feito por uma versão mais nova do app. Atualize o app.');
  return { ...data, images: data.images ?? {} };
}

/**
 * Prepara os projetos do backup para entrar no app: grava as imagens e gera ids novos para as plantas.
 * Projetos cujo id já existe no aparelho entram como cópia (nada é sobrescrito).
 */
export async function restoreBackup(backup: BackupFile, existingIds: Set<string>): Promise<Project[]> {
  const out: Project[] = [];
  for (const src of backup.projects) {
    const copy = existingIds.has(src.id);
    const sheetMap = new Map<string, string>();
    const sheets = [];
    for (const sh of src.sheets ?? []) {
      const id = uid();
      sheetMap.set(sh.id, id);
      const b64 = backup.images[sh.id];
      const imageRef = b64 ? await saveImage(id, b64) : '';
      sheets.push({ ...sh, id, imageRef });
    }
    const remap = <T extends { sheetId?: string }>(list: T[] | undefined) =>
      list?.map((x) => (x.sheetId ? { ...x, sheetId: sheetMap.get(x.sheetId) ?? x.sheetId } : x));
    out.push({
      ...src,
      id: copy ? uid() : src.id,
      name: copy ? `${src.name} (restaurado)` : src.name,
      sheets,
      items: src.items ?? [],
      measurements: remap(src.measurements) ?? [],
      equipment: remap(src.equipment),
      trays: remap(src.trays),
      updatedAt: Date.now(),
    });
    existingIds.add(out[out.length - 1].id);
  }
  return out;
}
