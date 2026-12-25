import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_MODEL } from './ai';
import { PALETTE, uid } from './format';
import { deleteImage } from './imageStore';
import { emptySyncState, hasLocalChanges, isConfigured, runSync, type SyncState } from './sync';
import type { Item, Project, Settings } from './types';

const PROJECTS_KEY = 'takeoff:projects';
const SETTINGS_KEY = 'takeoff:settings';
const SYNC_KEY = 'takeoff:sync';
const AUTO_SYNC_DELAY = 15000;

export type SyncStatus = {
  running: boolean;
  message: string;
  error?: string;
  lastSync?: number;
  /** Há mudanças neste aparelho ainda não enviadas. */
  pending: boolean;
};

type Store = {
  loaded: boolean;
  projects: Project[];
  settings: Settings;
  createProject: (name: string, client?: string) => Project;
  updateProject: (id: string, fn: (p: Project) => Project) => void;
  deleteProject: (id: string) => void;
  addProjects: (projects: Project[]) => void;
  saveSettings: (s: Settings) => void;
  sync: SyncStatus;
  syncNow: () => Promise<void>;
  /** Esquece o estado de sincronização (ao trocar de repositório). */
  resetSync: () => void;
};

const Ctx = createContext<Store | null>(null);

export function defaultItems(): Item[] {
  return [
    { id: uid(), name: 'Piso cerâmico', type: 'area', color: PALETTE[0], unitPrice: 85, wastePct: 10 },
    {
      id: uid(),
      name: 'Pintura de paredes (pé-direito 2,80 m)',
      type: 'linear',
      color: PALETTE[1],
      unitPrice: 28,
      wastePct: 5,
      height: 2.8,
    },
    { id: uid(), name: 'Rodapé', type: 'linear', color: PALETTE[2], unitPrice: 32, wastePct: 5 },
    { id: uid(), name: 'Portas', type: 'count', color: PALETTE[3], unitPrice: 650, wastePct: 0 },
    { id: uid(), name: 'Tomadas', type: 'count', color: PALETTE[4], unitPrice: 65, wastePct: 0 },
  ];
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [settings, setSettings] = useState<Settings>({ apiKey: '', model: DEFAULT_MODEL });
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [syncState, setSyncState] = useState<SyncState>(emptySyncState);
  const [sync, setSync] = useState<Omit<SyncStatus, 'pending'>>({ running: false, message: '' });
  const live = useRef({ projects, settings, syncState, running: false });
  useEffect(() => {
    live.current = { ...live.current, projects, settings, syncState };
  });

  useEffect(() => {
    (async () => {
      try {
        const [p, s, st] = await Promise.all([
          AsyncStorage.getItem(PROJECTS_KEY),
          AsyncStorage.getItem(SETTINGS_KEY),
          AsyncStorage.getItem(SYNC_KEY),
        ]);
        if (p) setProjects(JSON.parse(p));
        if (s) setSettings((prev) => ({ ...prev, ...JSON.parse(s) }));
        if (st) {
          const parsed: SyncState = JSON.parse(st);
          setSyncState(parsed);
          setSync((x) => ({ ...x, lastSync: parsed.lastSync }));
        }
      } finally {
        setLoaded(true);
      }
    })();
  }, []);

  useEffect(() => {
    if (!loaded) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      AsyncStorage.setItem(PROJECTS_KEY, JSON.stringify(projects)).catch(() => {});
    }, 300);
  }, [projects, loaded]);

  const createProject = useCallback((name: string, client = '') => {
    const now = Date.now();
    const project: Project = {
      id: uid(),
      name: name.trim() || 'Novo projeto',
      client,
      address: '',
      bdiPct: 20,
      createdAt: now,
      updatedAt: now,
      sheets: [],
      items: defaultItems(),
      measurements: [],
    };
    setProjects((ps) => [project, ...ps]);
    return project;
  }, []);

  const updateProject = useCallback((id: string, fn: (p: Project) => Project) => {
    setProjects((ps) => ps.map((p) => (p.id === id ? { ...fn(p), updatedAt: Date.now() } : p)));
  }, []);

  const deleteProject = useCallback((id: string) => {
    setProjects((ps) => {
      ps.find((p) => p.id === id)?.sheets.forEach((s) => deleteImage(s.imageRef));
      return ps.filter((p) => p.id !== id);
    });
  }, []);

  const addProjects = useCallback((list: Project[]) => setProjects((ps) => [...list, ...ps]), []);

  const saveSettings = useCallback((s: Settings) => {
    setSettings(s);
    AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(s)).catch(() => {});
  }, []);

  const syncNow = useCallback(async () => {
    const { settings: cfg, projects: snapshot, syncState: prev } = live.current;
    if (!isConfigured(cfg.github) || live.current.running) return;
    live.current.running = true;
    setSync((x) => ({ ...x, running: true, message: 'Sincronizando…', error: undefined }));
    try {
      const plan = await runSync(cfg.github, snapshot, prev, (message) => setSync((x) => ({ ...x, message })));
      const state = plan.state;
      setProjects((ps) => {
        let next = ps;
        for (const r of plan.removals) {
          const cur = next.find((p) => p.id === r.id);
          if (!cur) continue;
          if (cur.updatedAt !== r.expectedAt) continue; // editado durante a sincronização: fica
          cur.sheets.forEach((s) => deleteImage(s.imageRef));
          next = next.filter((p) => p.id !== r.id);
        }
        for (const u of plan.upserts) {
          const cur = next.find((p) => p.id === u.project.id);
          if (!cur) {
            next = [u.project, ...next];
          } else if (cur.updatedAt === u.expectedAt) {
            const keep = new Set(u.project.sheets.map((s) => s.id));
            cur.sheets.filter((s) => !keep.has(s.id)).forEach((s) => deleteImage(s.imageRef));
            next = next.map((p) => (p.id === u.project.id ? u.project : p));
          } else {
            delete state.projects[u.project.id]; // editado durante a sincronização: vira conflito na próxima
          }
        }
        return plan.adds.length ? [...plan.adds, ...next] : next;
      });
      setSyncState(state);
      AsyncStorage.setItem(SYNC_KEY, JSON.stringify(state)).catch(() => {});
      const { sent, received, deleted, conflicts, errors } = plan.summary;
      const parts = [sent && `${sent} enviado(s)`, received && `${received} recebido(s)`, deleted && `${deleted} excluído(s)`].filter(
        Boolean,
      );
      setSync({
        running: false,
        lastSync: state.lastSync,
        message: conflicts
          ? `${conflicts} conflito(s): a versão deste aparelho foi mantida como cópia.`
          : parts.length
            ? parts.join(' · ')
            : 'Tudo sincronizado.',
        error: errors.length ? errors.join('\n') : undefined,
      });
    } catch (e: any) {
      setSync((x) => ({ ...x, running: false, message: '', error: e?.message ?? String(e) }));
    } finally {
      live.current.running = false;
    }
  }, []);

  const resetSync = useCallback(() => {
    const st = emptySyncState();
    setSyncState(st);
    setSync({ running: false, message: '' });
    AsyncStorage.setItem(SYNC_KEY, JSON.stringify(st)).catch(() => {});
  }, []);

  const configured = isConfigured(settings.github);
  const pending = configured && hasLocalChanges(projects, syncState);

  // Sincroniza ao abrir o app.
  useEffect(() => {
    if (loaded && configured) syncNow();
  }, [loaded, configured, syncNow]);

  // E alguns segundos depois da última edição (depois de um erro, espera mais antes de tentar de novo).
  useEffect(() => {
    if (!loaded || !pending || sync.running) return;
    const t = setTimeout(syncNow, sync.error ? AUTO_SYNC_DELAY * 4 : AUTO_SYNC_DELAY);
    return () => clearTimeout(t);
  }, [loaded, pending, projects, sync.running, sync.error, syncNow]);

  const syncStatus = useMemo(() => ({ ...sync, pending }), [sync, pending]);

  const value = useMemo(
    () => ({
      loaded,
      projects,
      settings,
      createProject,
      updateProject,
      deleteProject,
      addProjects,
      saveSettings,
      sync: syncStatus,
      syncNow,
      resetSync,
    }),
    [loaded, projects, settings, createProject, updateProject, deleteProject, addProjects, saveSettings, syncStatus, syncNow, resetSync],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore fora do StoreProvider');
  return s;
}

export function useProject(id: string | undefined) {
  const { projects, updateProject } = useStore();
  const project = projects.find((p) => p.id === id);
  const update = useCallback((fn: (p: Project) => Project) => id && updateProject(id, fn), [id, updateProject]);
  return { project, update };
}
