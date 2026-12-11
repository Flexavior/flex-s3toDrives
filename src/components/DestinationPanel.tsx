import type { LocalMode, Prefs } from '../types';
import { folderPickerHint, type FolderPickerStatus } from '../lib/local';
import {
  CloudIcon,
  CheckIcon,
  FolderIcon,
  HardDriveIcon,
  LockIcon,
  DownloadIcon,
} from './icons';

interface DestinationPanelProps {
  tab: 'local' | 'drive';
  onTab: (tab: 'local' | 'drive') => void;
  localMode: LocalMode;
  onLocalMode: (mode: LocalMode) => void;
  pickerStatus: FolderPickerStatus;
  directory: FileSystemDirectoryHandle | null;
  picking: boolean;
  onPick: () => void;
  onClear: () => void;
  localError: string;
  prefs: Prefs;
  updatePrefs: (patch: Partial<Prefs>) => void;
  driveToken: { token: string; expiresAt: number } | null;
  signingIn: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  driveError: string;
  onOpenSetup: () => void;
}

export function DestinationPanel({
  tab,
  onTab,
  localMode,
  onLocalMode,
  pickerStatus,
  directory,
  picking,
  onPick,
  onClear,
  localError,
  prefs,
  updatePrefs,
  driveToken,
  signingIn,
  onSignIn,
  onSignOut,
  driveError,
  onOpenSetup,
}: DestinationPanelProps) {
  const signedIn = Boolean(driveToken);
  const canPickFolder = pickerStatus === 'ready';
  const badge =
    tab === 'local'
      ? localMode === 'folder'
        ? directory
          ? 'Folder ready'
          : 'Folder'
        : 'Downloads'
      : signedIn
        ? 'Signed in'
        : 'Google Drive';

  return (
    <section className="card">
      <header className="card-head">
        <span className="card-icon">
          {tab === 'local' ? <HardDriveIcon /> : <CloudIcon />}
        </span>
        <div className="card-title">
          <h2>Destination</h2>
          <p>Where files land</p>
        </div>
        <span className={`badge ${(tab === 'local' && directory) || signedIn ? 'badge-ok' : ''}`}>
          {badge}
        </span>
      </header>

      <div className="card-body">
        <div className="segmented" role="tablist" aria-label="Destination type">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'local'}
            className={tab === 'local' ? 'is-active' : ''}
            onClick={() => onTab('local')}
          >
            <HardDriveIcon width={15} height={15} />
            Local
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'drive'}
            className={tab === 'drive' ? 'is-active' : ''}
            onClick={() => onTab('drive')}
          >
            <CloudIcon width={15} height={15} />
            Google Drive
          </button>
        </div>

        {tab === 'local' ? (
          <div className="pane">
            {!canPickFolder && (
              <div className="info-box" role="status">
                {folderPickerHint(pickerStatus)}
              </div>
            )}

            <label className={`option ${localMode === 'folder' ? 'is-selected' : ''}`}>
              <input
                type="radio"
                name="local-mode"
                checked={localMode === 'folder'}
                disabled={!canPickFolder}
                onChange={() => onLocalMode('folder')}
              />
              <span className="option-body">
                <span className="option-title">
                  <FolderIcon width={15} height={15} /> Folder on disk
                </span>
                <span className="option-desc">
                  {canPickFolder
                    ? 'Streams every file into a folder you pick. Handles large files without buffering them in memory.'
                    : 'Unavailable in this browser or page context — see the note above.'}
                </span>
              </span>
            </label>

            {localMode === 'folder' && (
              <div className="folder-row">
                <span className="folder-name" title={directory?.name ?? ''}>
                  <FolderIcon width={15} height={15} />
                  {directory ? directory.name : 'No folder chosen'}
                </span>
                <span className="folder-actions">
                  {directory && (
                    <button type="button" className="btn btn-sm btn-ghost" onClick={onClear}>
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={onPick}
                    disabled={picking || !canPickFolder}
                  >
                    {picking ? 'Choosing…' : directory ? 'Change' : 'Choose folder'}
                  </button>
                </span>
              </div>
            )}

            <label className={`option ${localMode === 'downloads' ? 'is-selected' : ''}`}>
              <input
                type="radio"
                name="local-mode"
                checked={localMode === 'downloads'}
                onChange={() => onLocalMode('downloads')}
              />
              <span className="option-body">
                <span className="option-title">
                  <DownloadIcon width={15} height={15} /> Browser downloads
                </span>
                <span className="option-desc">
                  Saves one file per download into your browser&apos;s download folder. Chrome
                  may ask once to allow multiple downloads; Safari and in-app previews can open
                  each finished file in a new tab.
                </span>
              </span>
            </label>

            {localError && (
              <div className="error-box" role="alert">
                {localError}
              </div>
            )}
          </div>
        ) : (
          <div className="pane">
            <label className="field">
              <span>Google OAuth Client ID</span>
              <input
                type="text"
                value={prefs.clientId}
                onChange={(event) => updatePrefs({ clientId: event.target.value })}
                placeholder="1234567890-abc.apps.googleusercontent.com"
                spellCheck={false}
                autoComplete="off"
              />
              <em>
                Public identifier from Google Cloud Console.{' '}
                <button type="button" className="link" onClick={onOpenSetup}>
                  Setup steps
                </button>
              </em>
            </label>

            {driveToken ? (
              <div className="auth-row">
                <span className="signed-in">
                  <CheckIcon width={15} height={15} /> Signed in
                  <em>token until {new Date(driveToken.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</em>
                </span>
                <button type="button" className="btn btn-sm btn-ghost" onClick={onSignOut}>
                  Sign out
                </button>
              </div>
            ) : (
              <div className="auth-row">
                <span className="signed-out">No Google session</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={onSignIn}
                  disabled={signingIn || !prefs.clientId.trim()}
                >
                  {signingIn ? (
                    <>
                      <span className="spinner" aria-hidden="true" /> Signing in…
                    </>
                  ) : (
                    'Sign in with Google'
                  )}
                </button>
              </div>
            )}

            <div className="field-row">
              <label className="field">
                <span>Shared Drive ID</span>
                <input
                  type="text"
                  value={prefs.driveId}
                  onChange={(event) => updatePrefs({ driveId: event.target.value })}
                  placeholder="0AJ…"
                  spellCheck={false}
                  autoComplete="off"
                />
              </label>
              <label className="field">
                <span>Folder ID</span>
                <input
                  type="text"
                  value={prefs.folderId}
                  onChange={(event) => updatePrefs({ folderId: event.target.value })}
                  placeholder="optional"
                  spellCheck={false}
                  autoComplete="off"
                />
              </label>
            </div>
            <p className="hint">
              Leave both blank to upload to My Drive. Shared Drive needs a Workspace account
              and edit access. Folder IDs come from the Drive URL.
            </p>

            <label className="check">
              <input
                type="checkbox"
                checked={prefs.preserveStructure}
                onChange={(event) => updatePrefs({ preserveStructure: event.target.checked })}
              />
              <span>
                Preserve folder structure
                <em>Recreates bucket folders inside the destination.</em>
              </span>
            </label>

            {driveError && (
              <div className="error-box" role="alert">
                {driveError}
              </div>
            )}

            <p className="hint secure-note">
              <LockIcon width={14} height={14} />
              Google tokens live in this tab only and expire in about an hour.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
