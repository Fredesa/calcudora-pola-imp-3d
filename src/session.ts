import { withFixedSettings, type Analysis, type PrintJob, type Settings } from './types';

export const SESSION_KEY = 'amapola-web-session-v1';
export type Draft = Record<keyof Settings, string>;

type StoredJob = Omit<PrintJob, 'sourceFile' | 'analysis'> & {
  analysis: Analysis;
  sourceFileMeta?: { originalName: string; storageName: string };
};

export type WorkspaceSnapshot = {
  version: 1;
  savedAt: string;
  selectedId: string;
  settings?: Settings;
  jobs: StoredJob[];
};

function settingsToDraft(settings: Settings): Draft {
  return Object.fromEntries(
    Object.entries(withFixedSettings(settings)).map(([key, value]) => [key, String(value)]),
  ) as Draft;
}

function stripJob(job: PrintJob): StoredJob {
  const { sourceFile, ...rest } = job;
  return {
    ...rest,
    sourceFileMeta: sourceFile ? {
      originalName: sourceFile.originalName,
      storageName: sourceFile.storageName,
    } : undefined,
  };
}

export function saveWorkspaceSnapshot(snapshot: {
  jobs: PrintJob[];
  selectedId: string;
  settings?: Settings;
}) {
  const payload: WorkspaceSnapshot = {
    version: 1,
    savedAt: new Date().toISOString(),
    selectedId: snapshot.selectedId,
    settings: snapshot.settings,
    jobs: snapshot.jobs.map(stripJob),
  };
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(payload));
  } catch {
    /* límite de almacenamiento */
  }
}

export function restoreWorkspaceFromLocal(): {
  jobs: PrintJob[];
  selectedId: string;
  draft?: Draft;
} | undefined {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as WorkspaceSnapshot;
    if (parsed.version !== 1 || !parsed.jobs.length) return undefined;
    const jobs: PrintJob[] = parsed.jobs.map(stored => ({
      id: stored.id,
      name: stored.name,
      quantity: stored.quantity,
      gramsOverride: stored.gramsOverride,
      hoursOverride: stored.hoursOverride,
      analysis: stored.analysis,
    }));
    return {
      jobs,
      selectedId: jobs.some(j => j.id === parsed.selectedId) ? parsed.selectedId : jobs[0].id,
      draft: parsed.settings ? settingsToDraft(parsed.settings) : undefined,
    };
  } catch {
    return undefined;
  }
}

export function emptyManualJob(): PrintJob {
  return {
    id: crypto.randomUUID(),
    name: 'Cotización manual',
    quantity: 1,
    gramsOverride: '',
    hoursOverride: '',
    analysis: { kind: 'manual', warnings: ['Introduce peso y tiempo para cotizar.'] },
  };
}