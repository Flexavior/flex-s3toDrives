import { useEffect } from 'react';
import type { ResolvedFile, TransferTarget } from '../types';
import { DOWNLOADS_MODE_WARNING } from '../lib/downloads-warning';
import { formatBytes } from '../lib/format';
import { AlertIcon } from './icons';

export interface PendingBatch {
  files: ResolvedFile[];
  totalBytes: number;
  target: TransferTarget;
  skipped: number;
}

interface ConfirmTransferModalProps {
  batch: PendingBatch;
  onCancel: () => void;
  onConfirm: () => void;
}

function destinationLabel(target: TransferTarget): string {
  if (target.kind === 'local') {
    return target.mode === 'folder'
      ? `Folder · ${target.dir?.name ?? 'selected folder'}`
      : 'Browser downloads';
  }
  if (target.folderId) return `Google Drive · folder ${target.folderId}`;
  if (target.driveId) return `Google Drive · shared drive ${target.driveId}`;
  return 'Google Drive · My Drive';
}

export function ConfirmTransferModal({ batch, onCancel, onConfirm }: ConfirmTransferModalProps) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const largest = batch.files.reduce((max, file) => Math.max(max, file.size), 0);
  const browserDownloads =
    batch.target.kind === 'local' && batch.target.mode === 'downloads';
  const multiDownload = browserDownloads && batch.files.length > 1;

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 id="confirm-title">Start transfer?</h2>
        <p className="modal-sub">
          Files stream straight from the bucket to the destination — this tab holds no copy
          on any server.
        </p>

        <dl className="summary">
          <div>
            <dt>Files</dt>
            <dd>{batch.files.length.toLocaleString()}</dd>
          </div>
          <div>
            <dt>Total size</dt>
            <dd>{formatBytes(batch.totalBytes)}</dd>
          </div>
          <div>
            <dt>Largest file</dt>
            <dd>{formatBytes(largest)}</dd>
          </div>
          <div>
            <dt>Destination</dt>
            <dd>{destinationLabel(batch.target)}</dd>
          </div>
        </dl>

        {batch.skipped > 0 && (
          <p className="hint">
            {batch.skipped} file{batch.skipped === 1 ? '' : 's'} already transferred to this
            destination in this session — skipped.
          </p>
        )}

        {batch.target.kind === 'drive' ? (
          <p className="hint">
            Folder structure {batch.target.preserveStructure ? 'is preserved' : 'is flattened'}.
            Google tokens expire after about an hour; long transfers may need a re-sign-in.
          </p>
        ) : batch.target.mode === 'downloads' ? (
          <div
            className={multiDownload ? 'modal-warn' : 'info-box modal-note'}
            role={multiDownload ? 'alert' : 'status'}
          >
            {multiDownload && <AlertIcon width={16} height={16} />}
            <div>
              <p className="modal-warn-title">Allow multiple file downloads?</p>
              <p className="modal-warn-body">{DOWNLOADS_MODE_WARNING}</p>
              <p className="hint modal-warn-foot">
                Chrome may ask once to allow automatic downloads. Files are saved one at a time to
                reduce load, but tabs may still open per browser behavior.
              </p>
            </div>
          </div>
        ) : (
          <p className="hint">
            Subfolders are recreated inside the selected folder. Existing files with the same
            name are replaced.
          </p>
        )}

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={multiDownload ? 'btn btn-danger' : 'btn btn-primary'}
            onClick={onConfirm}
            autoFocus
          >
            {multiDownload
              ? `Download ${batch.files.length.toLocaleString()} files anyway`
              : 'Start transfer'}
          </button>
        </div>
      </div>
    </div>
  );
}
