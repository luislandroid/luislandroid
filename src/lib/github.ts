// Cliente mínimo da API REST do GitHub (Contents + Git Blobs), usado pela sincronização.
// Funciona igual na web e no celular: só fetch e base64 em JS puro.

export type GithubConfig = { token: string; repo: string };

export class GithubError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const API = 'https://api.github.com';

async function gh<T>(cfg: GithubConfig, path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}/repos/${cfg.repo}${path}`, {
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${cfg.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch {
    throw new GithubError('Sem conexão com o GitHub.', 0);
  }
  if (!res.ok) {
    const body: any = await res.json().catch(() => ({}));
    const msg =
      res.status === 401
        ? 'Token inválido ou expirado.'
        : res.status === 403 && /rate limit/i.test(body.message ?? '')
          ? 'Limite de uso da API do GitHub atingido. Tente daqui a pouco.'
          : res.status === 403
            ? 'O token não tem permissão de escrita neste repositório (Contents: Read and write).'
            : res.status === 404 && path === ''
              ? 'Repositório não encontrado, ou o token não tem acesso a ele.'
              : `GitHub: ${body.message ?? res.status}`;
    throw new GithubError(msg, res.status);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export type RepoInfo = { private: boolean; default_branch: string; permissions?: { push?: boolean }; full_name: string };

export function getRepo(cfg: GithubConfig) {
  return gh<RepoInfo>(cfg, '');
}

export type Entry = { name: string; path: string; sha: string; size: number; type: string };

/** Lista uma pasta. Pasta inexistente = vazia. */
export async function listDir(cfg: GithubConfig, dir: string): Promise<Entry[]> {
  try {
    const out = await gh<Entry[] | Entry>(cfg, `/contents/${dir}`);
    return Array.isArray(out) ? out.filter((e) => e.type === 'file') : [];
  } catch (e) {
    if (e instanceof GithubError && e.status === 404) return [];
    throw e;
  }
}

/** Conteúdo de um arquivo em base64 pelo sha (blobs aceitam até 100 MB; Contents só 1 MB). */
export async function readBlob(cfg: GithubConfig, sha: string): Promise<string> {
  const b = await gh<{ content: string; encoding: string }>(cfg, `/git/blobs/${sha}`);
  return b.content.replace(/\s/g, '');
}

/** Cria ou atualiza um arquivo. `sha` = versão atual (obrigatório ao atualizar). Devolve o novo sha. */
export async function putFile(cfg: GithubConfig, path: string, base64: string, message: string, sha?: string): Promise<string> {
  const out = await gh<{ content: { sha: string } }>(cfg, `/contents/${path}`, {
    method: 'PUT',
    body: JSON.stringify({ message, content: base64, ...(sha ? { sha } : {}) }),
  });
  return out.content.sha;
}

export async function deleteFile(cfg: GithubConfig, path: string, sha: string, message: string) {
  await gh(cfg, `/contents/${path}`, { method: 'DELETE', body: JSON.stringify({ message, sha }) });
}

// ---- base64 <-> texto UTF-8, sem depender de btoa/TextEncoder (nem todo motor JS do celular tem) ----

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else {
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
  }
  return out;
}

export function textToBase64(text: string): string {
  const b = utf8Bytes(text);
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out +=
      B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < b.length ? B64[n & 63] : '=');
  }
  return out;
}

export function base64ToText(base64: string): string {
  const clean = base64.replace(/[^A-Za-z0-9+/]/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64.indexOf(clean[i]) << 18) |
      (B64.indexOf(clean[i + 1]) << 12) |
      ((B64.indexOf(clean[i + 2] ?? 'A') & 63) << 6) |
      (B64.indexOf(clean[i + 3] ?? 'A') & 63);
    bytes.push((n >> 16) & 255);
    if (clean[i + 2] !== undefined) bytes.push((n >> 8) & 255);
    if (clean[i + 3] !== undefined) bytes.push(n & 255);
  }
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i];
    let c: number;
    if (b < 0x80) {
      c = b;
      i += 1;
    } else if (b < 0xe0) {
      c = ((b & 31) << 6) | (bytes[i + 1] & 63);
      i += 2;
    } else if (b < 0xf0) {
      c = ((b & 15) << 12) | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63);
      i += 3;
    } else {
      c = ((b & 7) << 18) | ((bytes[i + 1] & 63) << 12) | ((bytes[i + 2] & 63) << 6) | (bytes[i + 3] & 63);
      i += 4;
    }
    out += String.fromCodePoint(c);
  }
  return out;
}
