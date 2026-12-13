export const DOWNLOADS_ACK_STORAGE_KEY = 'bucket-bridge:downloads-warning-ack:v1';

export const DOWNLOADS_MODE_WARNING = `Each file goes to your default Downloads folder. This app cannot stop the browser from also opening some files (especially JPEGs, PDFs, and HTML) in new tabs. Large batches may open many tabs depending on your browser and settings.

For hundreds of files without extra tabs, use Folder on disk (desktop Chrome or Edge) instead.`;

export function hasAcknowledgedDownloadsWarning(): boolean {
  try {
    return sessionStorage.getItem(DOWNLOADS_ACK_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function acknowledgeDownloadsWarning(): void {
  try {
    sessionStorage.setItem(DOWNLOADS_ACK_STORAGE_KEY, '1');
  } catch {
    // Private mode — warn again next time.
  }
}

export function isBrowserDownloadsTarget(
  target: { kind: string; mode?: string } | null | undefined,
): boolean {
  return target?.kind === 'local' && target.mode === 'downloads';
}