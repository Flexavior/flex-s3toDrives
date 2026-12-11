import type { ByteStream } from '../types';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const CHUNK_SIZE = 8 * 1024 * 1024;

export interface DriveSessionToken {
  token: string;
  expiresAt: number;
}

let gisPromise: Promise<void> | null = null;

export function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gisPromise) {
    gisPromise = new Promise<void>((resolve, reject) => {
      const selector = 'script[src="https://accounts.google.com/gsi/client"]';
      const existing = document.querySelector<HTMLScriptElement>(selector);
      if (existing) {
        existing.addEventListener('load', () => resolve());
        existing.addEventListener('error', () => reject(new Error('Could not load Google Identity Services.')));
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Could not load Google Identity Services.'));
      document.head.append(script);
    });
    gisPromise.catch(() => {
      gisPromise = null;
    });
  }
  return gisPromise;
}

export async function signInToDrive(clientId: string): Promise<DriveSessionToken> {
  const id = clientId.trim();
  if (!id) throw new Error('Paste your Google OAuth Client ID first.');
  await loadGis();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google sign-in is still loading. Try again in a moment.');
  }
  return new Promise<DriveSessionToken>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: id,
      scope: DRIVE_SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description || response.error || 'Google sign-in failed.'));
          return;
        }
        const seconds = response.expires_in ?? 3600;
        resolve({ token: response.access_token, expiresAt: Date.now() + seconds * 1000 });
      },
      error_callback: (error) => {
        const message =
          error.type === 'popup_closed'
            ? 'Sign-in popup was closed.'
            : error.message || 'Google sign-in failed.';
        reject(new Error(message));
      },
    });
    try {
      client.requestAccessToken();
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

async function driveError(response: Response): Promise<Error> {
  let detail = '';
  try {
    const payload = (await response.json()) as {
      error?: { message?: string; errors?: Array<{ reason?: string }> };
    };
    detail = payload.error?.message ?? '';
    if (!detail) detail = payload.error?.errors?.[0]?.reason ?? '';
  } catch {
    // Body may be empty for some errors.
  }
  let hint = '';
  if (response.status === 401) {
    hint = ' Sign in again — browser Google tokens last about an hour.';
  } else if (response.status === 403) {
    hint = ' Confirm the Drive API is enabled and this account can upload to the shared drive.';
  } else if (response.status === 404) {
    hint = ' Check the shared drive ID and destination folder ID.';
  }
  return new Error(`Google Drive ${response.status}${detail ? ` — ${detail}` : ''}.${hint}`);
}

export function sanitizeDriveName(name: string): string {
  const clean = name.replace(/[/\\\u0000-\u001f]/g, '_').trim();
  return clean || 'untitled';
}

function escapeQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

const MIME_TYPES: Record<string, string> = {
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  xml: 'application/xml',
  html: 'text/html',
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  zip: 'application/zip',
  gz: 'application/gzip',
  tar: 'application/x-tar',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export function inferMimeType(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot < 0) return 'application/octet-stream';
  return MIME_TYPES[name.slice(dot + 1).toLowerCase()] ?? 'application/octet-stream';
}

async function createFolder(token: string, parentId: string, name: string): Promise<string> {
  const response = await fetch(`${DRIVE_API}/files?supportsAllDrives=true&fields=id`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId] }),
  });
  if (!response.ok) throw await driveError(response);
  const payload = (await response.json()) as { id?: string };
  if (!payload.id) throw new Error('Google Drive did not return an ID for the new folder.');
  return payload.id;
}

export class DriveFolders {
  private token: string;
  private root: string;
  private cache = new Map<string, Promise<string>>();

  constructor(token: string, root: string) {
    this.token = token;
    this.root = root;
  }

  ensure(parts: string[]): Promise<string> {
    if (parts.length === 0) return Promise.resolve(this.root);
    const key = parts.join('/');
    const cached = this.cache.get(key);
    if (cached) return cached;
    const promise = this.resolve(parts);
    this.cache.set(key, promise);
    promise.catch(() => this.cache.delete(key));
    return promise;
  }

  private async resolve(parts: string[]): Promise<string> {
    const parentId = await this.ensure(parts.slice(0, -1));
    const name = sanitizeDriveName(parts[parts.length - 1]);
    return this.findOrCreate(parentId, name);
  }

  private async findOrCreate(parentId: string, name: string): Promise<string> {
    const query = `'${escapeQuery(parentId)}' in parents and name = '${escapeQuery(name)}' and mimeType = '${FOLDER_MIME}' and trashed = false`;
    const url = new URL(`${DRIVE_API}/files`);
    url.searchParams.set('q', query);
    url.searchParams.set('fields', 'files(id)');
    url.searchParams.set('pageSize', '1');
    url.searchParams.set('supportsAllDrives', 'true');
    url.searchParams.set('includeItemsFromAllDrives', 'true');
    url.searchParams.set('corpora', 'allDrives');
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${this.token}` },
      cache: 'no-store',
    });
    if (!response.ok) throw await driveError(response);
    const payload = (await response.json()) as { files?: Array<{ id?: string }> };
    const existing = payload.files?.[0]?.id;
    if (existing) return existing;
    return createFolder(this.token, parentId, name);
  }
}

async function startUploadSession(
  token: string,
  name: string,
  parentId: string,
  mimeType: string,
  size: number,
): Promise<string> {
  const response = await fetch(
    `${UPLOAD_API}/files?uploadType=resumable&supportsAllDrives=true&fields=id`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(size),
      },
      body: JSON.stringify({ name, mimeType, parents: [parentId] }),
    },
  );
  if (!response.ok) throw await driveError(response);
  const session = response.headers.get('Location');
  if (!session) {
    throw new Error('Google Drive accepted the upload but did not expose a session URL (CORS).');
  }
  return session;
}

async function putChunk(
  sessionUrl: string,
  chunk: Uint8Array<ArrayBuffer>,
  start: number,
  total: number,
  mimeType: string,
  signal: AbortSignal,
): Promise<void> {
  const end = start + chunk.byteLength - 1;
  const response = await fetch(sessionUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': mimeType,
      'Content-Range': `bytes ${start}-${end}/${total}`,
    },
    body: chunk,
    signal,
  });
  if (response.status === 308) return;
  if (!response.ok) throw await driveError(response);
}

async function uploadEmptyFile(
  token: string,
  name: string,
  parentId: string,
  mimeType: string,
): Promise<void> {
  const boundary = `bucket_bridge_${Date.now()}`;
  const metadata = JSON.stringify({ name, mimeType, parents: [parentId] });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
    `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n\r\n`,
    `--${boundary}--`,
  ]);
  const response = await fetch(`${UPLOAD_API}/files?uploadType=multipart&supportsAllDrives=true`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
    },
    body,
  });
  if (!response.ok) throw await driveError(response);
}

export interface UploadStreamOptions {
  token: string;
  name: string;
  parentId: string;
  size: number;
  mimeType: string;
  body: ByteStream;
  signal: AbortSignal;
  onProgress: (uploadedBytes: number) => void;
}

export async function uploadStreamToDrive(options: UploadStreamOptions): Promise<void> {
  const { token, name, parentId, size, mimeType, body, signal, onProgress } = options;
  if (size <= 0) {
    await uploadEmptyFile(token, name, parentId, mimeType);
    onProgress(0);
    return;
  }
  const sessionUrl = await startUploadSession(token, name, parentId, mimeType, size);
  const reader = body.getReader();
  const buffer = new Uint8Array(CHUNK_SIZE);
  let filled = 0;
  let uploaded = 0;
  try {
    let received = 0;
    for (;;) {
      if (signal.aborted) throw new DOMException('Canceled', 'AbortError');
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > size) {
        throw new Error('The object grew after listing; start a fresh transfer.');
      }
      let offset = 0;
      while (offset < value.byteLength) {
        const take = Math.min(CHUNK_SIZE - filled, value.byteLength - offset);
        buffer.set(value.subarray(offset, offset + take), filled);
        filled += take;
        offset += take;
        if (filled === CHUNK_SIZE) {
          await putChunk(sessionUrl, buffer, uploaded, size, mimeType, signal);
          uploaded += CHUNK_SIZE;
          onProgress(CHUNK_SIZE);
          filled = 0;
        }
      }
    }
    if (filled > 0) {
      await putChunk(sessionUrl, buffer.subarray(0, filled), uploaded, size, mimeType, signal);
      uploaded += filled;
      onProgress(filled);
    }
  } finally {
    reader.releaseLock();
  }
  if (uploaded !== size) {
    throw new Error(`The object ended after ${uploaded} of ${size} bytes; it may have changed during transfer.`);
  }
}
