import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_MODEL } from './ai';
import { PALETTE, uid } from './format';
import { deleteImage } from './imageStore';
import type { Item, Project, Settings } from './types';

const PROJECTS_KEY = 'takeoff:projects';
const SETTINGS_KEY = 'takeoff:settings';

type Store = {
  loaded: boolean;
  projects: Project[];
  settings: Settings;
  createProject: (name: string, client?: string) => Project;
  updateProject: (id: string, fn: (p: Project) => Project) => void;
  deleteProject: (id: string) => void;
  addProjects: (projects: Project[]) => void;
  saveSettings: (s: Settings) => void;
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

  useEffect(() => {
    (async () => {
      try {
        const [p, s] = await Promise.all([AsyncStorage.getItem(PROJECTS_KEY), AsyncStorage.getItem(SETTINGS_KEY)]);
        if (p) setProjects(JSON.parse(p));
        if (s) setSettings((prev) => ({ ...prev, ...JSON.parse(s) }));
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

  const value = useMemo(
    () => ({ loaded, projects, settings, createProject, updateProject, deleteProject, addProjects, saveSettings }),
    [loaded, projects, settings, createProject, updateProject, deleteProject, addProjects, saveSettings],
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
