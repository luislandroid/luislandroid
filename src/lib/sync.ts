// Sincronização dos projetos com um repositório privado do GitHub.
//
// No repositório:  projects/<id>.json  (projeto sem imagens)   images/<sheetId>.jpg  (planta)
// No aparelho:     SyncState guarda, por projeto, o sha do arquivo remoto e o updatedAt local da última sincronização.
// Assim dá para saber quem mudou desde a última vez: só o aparelho (envia), só o GitHub (baixa) ou os dois (conflito:
// as duas versões ficam, a deste aparelho vira uma cópia). Exclusões dos dois lados também são propagadas.
import { uid } from './format';
import { base64ToText, deleteFile, getRepo, listDir, putFile, readBlob, textToBase64, type Entry, type GithubConfig } from './github';
import { findImage, readImageBase64, saveImage } from './imageStore';
import type { Project, Sheet } from './types';

export type SyncState = { projects: Record<string, { sha: string; at: number }>; lastSync?: number };
export const emptySyncState = (): SyncState => ({ projects: {} });

export type SyncPlan = {
  /** Projetos baixados. `expectedAt` = updatedAt local quando a sincronização começou (null = não existia). */
  upserts: { project: Project; expectedAt: number | null }[];
  /** Projetos apagados no GitHub por outro aparelho. */
  removals: { id: string; expectedAt: number }[];
  /** Cópias criadas em conflitos (já enviadas). */
  adds: Project[];
  state: SyncState;
  summary: { sent: number; received: number; deleted: number; conflicts: number; errors: string[] };
};

export function isConfigured(cfg: Partial<GithubConfig> | undefined): cfg is GithubConfig {
  return !!cfg?.token && !!cfg?.repo && /^[\w.-]+\/[\w.-]+$/.test(cfg.repo);
}

/** Confere se o repositório existe, é privado e aceita escrita. */
export async function checkRepo(cfg: GithubConfig) {
  const repo = await getRepo(cfg);
  if (!repo.private)
    throw new Error(
      `O repositório ${repo.full_name} é público: plantas e orçamentos ficariam visíveis para todos. Use um repositório privado.`,
    );
  if (repo.permissions && !repo.permissions.push)
    throw new Error('O token não tem permissão de escrita neste repositório (Contents: Read and write).');
  return repo;
}

/** Há algo neste aparelho que ainda não foi para o GitHub? */
export function hasLocalChanges(projects: Project[], state: SyncState) {
  const ids = new Set(projects.map((p) => p.id));
  return projects.some((p) => state.projects[p.id]?.at !== p.updatedAt) || Object.keys(state.projects).some((id) => !ids.has(id));
}

const projectPath = (id: string) => `projects/${id}.json`;
const imagePath = (sheetId: string) => `images/${sheetId}.jpg`;

/** O caminho da imagem no aparelho não vale em outro aparelho: vai vazio para o GitHub. */
const forUpload = (p: Project) => textToBase64(JSON.stringify({ ...p, sheets: p.sheets.map((s) => ({ ...s, imageRef: '' })) }, null, 1));

export async function runSync(cfg: GithubConfig, local: Project[], prev: SyncState, onProgress?: (msg: string) => void): Promise<SyncPlan> {
  const state: SyncState = { projects: { ...prev.projects } };
  const plan: SyncPlan = {
    upserts: [],
    removals: [],
    adds: [],
    state,
    summary: { sent: 0, received: 0, deleted: 0, conflicts: 0, errors: [] },
  };
  const say = (m: string) => onProgress?.(m);

  say('Conectando ao GitHub…');
  await checkRepo(cfg);
  const remoteProjects = new Map<string, Entry>();
  for (const e of await listDir(cfg, 'projects')) if (e.name.endsWith('.json')) remoteProjects.set(e.name.slice(0, -5), e);
  const remoteImages = new Map<string, Entry>();
  for (const e of await listDir(cfg, 'images')) if (e.name.endsWith('.jpg')) remoteImages.set(e.name.slice(0, -4), e);

  const localById = new Map(local.map((p) => [p.id, p]));

  const ensureImagesUploaded = async (p: Project) => {
    for (const sh of p.sheets) {
      if (remoteImages.has(sh.id) || !sh.imageRef) continue;
      const b64 = await readImageBase64(sh.imageRef).catch(() => '');
      if (!b64) continue;
      const sha = await putFile(cfg, imagePath(sh.id), b64, `TakeOff: planta "${sh.name}" (${p.name})`);
      remoteImages.set(sh.id, { name: `${sh.id}.jpg`, path: imagePath(sh.id), sha, size: 0, type: 'file' });
    }
  };

  const upload = async (p: Project, sha?: string) => {
    say(`Enviando "${p.name}"…`);
    await ensureImagesUploaded(p);
    const newSha = await putFile(cfg, projectPath(p.id), forUpload(p), `TakeOff: ${sha ? 'atualiza' : 'novo projeto'} "${p.name}"`, sha);
    state.projects[p.id] = { sha: newSha, at: p.updatedAt };
    plan.summary.sent++;
  };

  const download = async (e: Entry): Promise<Project> => {
    const p: Project = JSON.parse(base64ToText(await readBlob(cfg, e.sha)));
    say(`Baixando "${p.name}"…`);
    const sheets: Sheet[] = [];
    for (const sh of p.sheets ?? []) {
      let ref = await findImage(sh.id);
      const img = remoteImages.get(sh.id);
      if (!ref && img) ref = await saveImage(sh.id, await readBlob(cfg, img.sha));
      sheets.push({ ...sh, imageRef: ref ?? '' });
    }
    return { ...p, sheets };
  };

  /** Conflito: a versão do GitHub fica com o id; a deste aparelho vira uma cópia (com imagens próprias) e é enviada. */
  const keepBoth = async (mine: Project, e: Entry) => {
    const theirs = await download(e);
    state.projects[theirs.id] = { sha: e.sha, at: theirs.updatedAt };
    plan.upserts.push({ project: theirs, expectedAt: mine.updatedAt });
    const copy = await cloneProject(mine, `${mine.name} (cópia deste aparelho)`);
    await upload(copy);
    plan.adds.push(copy);
    plan.summary.conflicts++;
  };

  const ids = new Set([...localById.keys(), ...remoteProjects.keys(), ...Object.keys(prev.projects)]);
  for (const id of ids) {
    const L = localById.get(id);
    const R = remoteProjects.get(id);
    const S = prev.projects[id];
    try {
      if (L && R) {
        const localChanged = !S || S.at !== L.updatedAt;
        const remoteChanged = !S || S.sha !== R.sha;
        if (S && !localChanged && !remoteChanged) continue;
        if (S && localChanged && !remoteChanged) await upload(L, R.sha);
        else if (S && !localChanged && remoteChanged) {
          const p = await download(R);
          state.projects[id] = { sha: R.sha, at: p.updatedAt };
          plan.upserts.push({ project: p, expectedAt: L.updatedAt });
          plan.summary.received++;
        } else {
          // mudou dos dois lados, ou primeira sincronização com o mesmo projeto nos dois
          const theirs = await download(R);
          if (theirs.updatedAt === L.updatedAt) state.projects[id] = { sha: R.sha, at: L.updatedAt };
          else {
            await keepBoth(L, R);
          }
        }
      } else if (L && !R) {
        if (S && S.at === L.updatedAt) {
          // apagado no GitHub (por outro aparelho) e sem mudanças aqui: apaga aqui também
          plan.removals.push({ id, expectedAt: L.updatedAt });
          delete state.projects[id];
          plan.summary.deleted++;
        } else await upload(L); // novo, ou mudou aqui depois de apagado lá: mantém
      } else if (!L && R) {
        if (S && S.sha === R.sha) {
          say('Apagando projeto excluído…');
          await deleteFile(cfg, projectPath(id), R.sha, 'TakeOff: projeto excluído');
          delete state.projects[id];
          plan.summary.deleted++;
        } else {
          // novo no GitHub, ou editado lá depois de apagado aqui: a edição vence
          const p = await download(R);
          state.projects[id] = { sha: R.sha, at: p.updatedAt };
          plan.upserts.push({ project: p, expectedAt: null });
          plan.summary.received++;
        }
      } else delete state.projects[id];
    } catch (e: any) {
      plan.summary.errors.push(`${L?.name ?? id}: ${e?.message ?? e}`);
    }
  }

  // Remove do GitHub as plantas que nenhum projeto usa mais (só se tudo deu certo, para não apagar nada por engano).
  if (!plan.summary.errors.length) {
    const removed = new Set(plan.removals.map((r) => r.id));
    const used = new Set<string>();
    for (const p of [...local.filter((p) => !removed.has(p.id)), ...plan.upserts.map((u) => u.project), ...plan.adds])
      p.sheets.forEach((s) => used.add(s.id));
    for (const [sheetId, e] of remoteImages) {
      if (used.has(sheetId) || !e.sha) continue;
      await deleteFile(cfg, imagePath(sheetId), e.sha, 'TakeOff: remove planta sem uso').catch(() => {});
    }
  }

  state.lastSync = Date.now();
  return plan;
}

/** Duplica um projeto com ids novos (projeto e plantas) e cópias das imagens. */
export async function cloneProject(src: Project, name: string): Promise<Project> {
  const map = new Map<string, string>();
  const sheets: Sheet[] = [];
  for (const sh of src.sheets) {
    const id = uid();
    map.set(sh.id, id);
    const b64 = sh.imageRef ? await readImageBase64(sh.imageRef).catch(() => '') : '';
    sheets.push({ ...sh, id, imageRef: b64 ? await saveImage(id, b64) : '' });
  }
  const remap = <T extends { sheetId?: string }>(list: T[] | undefined) =>
    list?.map((x) => (x.sheetId ? { ...x, sheetId: map.get(x.sheetId) ?? x.sheetId } : x));
  return {
    ...src,
    id: uid(),
    name,
    sheets,
    measurements: remap(src.measurements) ?? [],
    equipment: remap(src.equipment),
    trays: remap(src.trays),
    updatedAt: Date.now(),
  };
}
