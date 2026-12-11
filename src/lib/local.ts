import type { ByteStream } from '../types';

const ILLEGAL_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g;
const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export type FolderPickerStatus = 'ready' | 'insecure' | 'embedded' | 'unsupported';

function inEmbeddedFrame(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function folderPickerStatus(): FolderPickerStatus {
  if (!window.isSecureContext) return 'insecure';
  if (typeof window.showDirectoryPicker !== 'function') {
    return inEmbeddedFrame() ? 'embedded' : 'unsupported';
  }
  return 'ready';
}

export function supportsFolderPicker(): boolean {
  return folderPickerStatus() === 'ready';
}

export function folderPickerHint(status: FolderPickerStatus): string {
  switch (status) {
    case 'insecure':
      return 'Folder writing needs a secure page. Open the app at http://localhost:<port> or over HTTPS; plain-HTTP LAN addresses cannot use it. Browser downloads still work.';
    case 'embedded':
      return 'Folder writing is blocked inside an embedded preview. Open the app in its own browser tab, then pick a folder.';
    case 'unsupported':
      return 'Folder writing needs a desktop Chromium browser (Chrome, Edge, Brave, Opera) on Windows, macOS, or Linux. Safari, Firefox, and mobile browsers can only use Browser downloads.';
    default:
      return '';
  }
}

export async function pickDirectory(): Promise<FileSystemDirectoryHandle | null> {
  if (typeof window.showDirectoryPicker !== 'function') {
    throw new Error(folderPickerHint(folderPickerStatus()));
  }
  try {
    return await window.showDirectoryPicker({ id: 'bucket-bridge-target', mode: 'readwrite' });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    if (
      error instanceof DOMException &&
      (error.name === 'SecurityError' || error.name === 'NotAllowedError')
    ) {
      throw new Error(
        inEmbeddedFrame()
          ? 'The browser blocked the folder picker inside an embedded page. Open the app in its own tab and try again.'
          : 'The browser blocked folder access. Allow file-system access for this site and try again.',
      );
    }
    throw error;
  }
}

function sanitizeSegment(segment: string): string {
  let clean = segment.replace(ILLEGAL_CHARS, '_').trim();
  clean = clean.replace(/[. ]+$/g, '');
  if (!clean) clean = '_';
  if (RESERVED_NAMES.test(clean)) clean = `_${clean}`;
  return clean;
}

function pathParts(relativePath: string): string[] {
  return relativePath
    .split('/')
    .filter((part) => part && part !== '.')
    .map(sanitizeSegment);
}

export function baseName(relativePath: string): string {
  const parts = pathParts(relativePath);
  return parts[parts.length - 1] ?? 'download';
}

async function resolveDirectory(
  root: FileSystemDirectoryHandle,
  parts: string[],
): Promise<FileSystemDirectoryHandle> {
  let directory = root;
  for (const part of parts) {
    directory = await directory.getDirectoryHandle(part, { create: true });
  }
  return directory;
}

export async function writeStreamToFolder(
  root: FileSystemDirectoryHandle,
  relativePath: string,
  body: ByteStream,
  signal: AbortSignal,
  onProgress: (bytes: number) => void,
): Promise<void> {
  const parts = pathParts(relativePath);
  const fileName = parts.pop();
  if (!fileName) throw new Error('The object key does not contain a usable file name.');
  const directory = await resolveDirectory(root, parts);
  const fileHandle = await directory.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    const reader = body.getReader();
    for (;;) {
      if (signal.aborted) throw new DOMException('Canceled', 'AbortError');
      const { done, value } = await reader.read();
      if (done) break;
      await writable.write(value);
      onProgress(value.byteLength);
    }
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => {});
    throw error;
  }
}

export async function saveToDownloads(
  relativePath: string,
  body: ByteStream,
  signal: AbortSignal,
  onProgress: (bytes: number) => void,
): Promise<void> {
  const reader = body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  for (;;) {
    if (signal.aborted) throw new DOMException('Canceled', 'AbortError');
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    onProgress(value.byteLength);
  }
  const blob = new Blob(chunks as BlobPart[], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = baseName(relativePath);
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Keep the URL alive just long enough for the browser to commit the save, then release the blob.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
