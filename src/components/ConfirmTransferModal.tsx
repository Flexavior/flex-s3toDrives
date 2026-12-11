import { useEffect } from 'react';
import type { ResolvedFile, TransferTarget } from '../types';
import { formatBytes } from '../lib/format';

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
          <p className="hint">
            Chrome may ask once to allow multiple automatic downloads. All files land in the
            same folder.
            {batch.files.length > 20 &&
              ' For batches this size, Folder on disk (desktop Chrome or Edge) is the reliable path — it writes each file directly instead of triggering one browser save per file.'}
          </p>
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
          <button type="button" className="btn btn-primary" onClick={onConfirm} autoFocus>
            Start transfer
          </button>
        </div>
      </div>
    </div>
  );
}
