import { stripEndpointUserinfo } from './s3';
import type { Prefs } from '../types';

const STORAGE_KEY = 'bucket-bridge:prefs:v1';

export const DEFAULT_PREFS: Prefs = {
  endpoint: 'https://sgp1.digitaloceanspaces.com',
  region: 'sgp1',
  bucket: '',
  pathStyle: false,
  clientId: '',
  driveId: '',
  folderId: '',
  preserveStructure: true,
};

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<Record<keyof Prefs, unknown>>;
    return {
      endpoint: stripEndpointUserinfo(
        asString(parsed.endpoint, DEFAULT_PREFS.endpoint),
      ),
      region: asString(parsed.region, DEFAULT_PREFS.region),
      bucket: asString(parsed.bucket, DEFAULT_PREFS.bucket),
      pathStyle: asBool(parsed.pathStyle, DEFAULT_PREFS.pathStyle),
      clientId: asString(parsed.clientId, DEFAULT_PREFS.clientId),
      driveId: asString(parsed.driveId, DEFAULT_PREFS.driveId),
      folderId: asString(parsed.folderId, DEFAULT_PREFS.folderId),
      preserveStructure: asBool(parsed.preserveStructure, DEFAULT_PREFS.preserveStructure),
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(prefs: Prefs): void {
  try {
    const safe = { ...prefs, endpoint: stripEndpointUserinfo(prefs.endpoint) };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // Storage can be unavailable in private modes; preferences are best-effort.
  }
}
