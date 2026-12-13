import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Browser } from './components/Browser';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ConfirmTransferModal, type PendingBatch } from './components/ConfirmTransferModal';
import { DestinationPanel } from './components/DestinationPanel';
import { SetupTab } from './components/SetupTab';
import { SourcePanel } from './components/SourcePanel';
import { TransferDrawer } from './components/TransferDrawer';
import { BucketIcon, DriveUploadIcon, LockIcon } from './components/icons';
import {
  entryId,
  listAllFiles,
  listObjects,
  normalizeEndpoint,
  stripEndpointUserinfo,
  validateConfig,
} from './lib/s3';
import {
  acknowledgeDownloadsWarning,
  DOWNLOADS_MODE_WARNING,
  hasAcknowledgedDownloadsWarning,
} from './lib/downloads-warning';
import { folderPickerHint, folderPickerStatus, pickDirectory, supportsFolderPicker } from './lib/local';
import { signInToDrive, type DriveSessionToken } from './lib/drive';
import { loadPrefs, savePrefs } from './lib/prefs';
import { TransferEngine } from './lib/transfer';
import type {
  BrowserState,
  LocalMode,
  Prefs,
  ResolvedFile,
  S3Config,
  S3Entry,
  TransferTarget,
} from './types';

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : 'Something went wrong.';
}

type ViewTab = 'files' | 'setup';

interface GuardedAction {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  run: () => void;
}

export default function App() {
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs());
  const [accessKey, setAccessKey] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [connection, setConnection] = useState<S3Config | null>(null);
  const [browser, setBrowser] = useState<BrowserState | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [listError, setListError] = useState('');
  const [connectError, setConnectError] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [selection, setSelection] = useState<Set<string>>(() => new Set());
  const [filter, setFilter] = useState('');
  const [tab, setTab] = useState<ViewTab>('files');

  const [destTab, setDestTab] = useState<'local' | 'drive'>('local');
  const [localMode, setLocalMode] = useState<LocalMode>(() =>
    supportsFolderPicker() ? 'folder' : 'downloads',
  );
  const [localDir, setLocalDir] = useState<FileSystemDirectoryHandle | null>(null);
  const [picking, setPicking] = useState(false);
  const [localError, setLocalError] = useState('');
  const [driveToken, setDriveToken] = useState<DriveSessionToken | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [driveError, setDriveError] = useState('');

  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState('');
  const [resolveNotice, setResolveNotice] = useState('');
  const [batch, setBatch] = useState<PendingBatch | null>(null);
  const [guard, setGuard] = useState<GuardedAction | null>(null);

  const [engine] = useState(() => new TransferEngine());
  useSyncExternalStore(engine.subscribe, engine.getVersion);
  const transferring = engine.isBusy();

  useEffect(() => {
    if (!transferring) return;
    const warn = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [transferring]);

  useEffect(() => {
    savePrefs(prefs);
  }, [prefs]);

  const updatePrefs = useCallback((patch: Partial<Prefs>) => {
    setPrefs((previous) => {
      const next = { ...previous, ...patch };
      if (patch.endpoint !== undefined) {
        next.endpoint = stripEndpointUserinfo(patch.endpoint);
      }
      return next;
    });
  }, []);

  const connect = useCallback(async () => {
    if (connecting) return;
    setConnectError('');
    let config: S3Config;
    try {
      const endpoint = normalizeEndpoint(prefs.endpoint);
      config = {
        endpoint,
        region: prefs.region.trim(),
        bucket: prefs.bucket.trim(),
        accessKey: accessKey.trim(),
        secretKey: secretKey.trim(),
        pathStyle: prefs.pathStyle,
      };
      validateConfig(config);
    } catch (error) {
      setConnectError(errorText(error));
      return;
    }

    setConnecting(true);
    try {
      const page = await listObjects(config, '', null);
      setConnection(config);
      setBrowser({ prefix: '', entries: page.entries, nextToken: page.nextToken });
      setPrefs((previous) => ({
        ...previous,
        endpoint: config.endpoint,
        region: config.region,
        bucket: config.bucket,
      }));
      setSelection(new Set());
      setFilter('');
      setListError('');
      setResolveError('');
      setLocalError('');
      setDriveError('');
      setTab('files');
    } catch (error) {
      setConnectError(errorText(error));
    } finally {
      setConnecting(false);
    }
  }, [prefs, accessKey, secretKey, connecting]);

  const disconnect = useCallback(() => {
    setConnection(null);
    setBrowser(null);
    setSelection(new Set());
    setFilter('');
    setListError('');
    setResolveError('');
    setAccessKey('');
    setSecretKey('');
    setConnectError('');
    setDriveToken(null);
  }, []);

  const navigate = useCallback(
    async (prefix: string) => {
      if (!connection) return;
      setSelection(new Set());
      setFilter('');
      setResolveError('');
      setListError('');
      setBrowser({ prefix, entries: [], nextToken: null });
      setLoading(true);
      try {
        const page = await listObjects(connection, prefix, null);
        setBrowser({ prefix, entries: page.entries, nextToken: page.nextToken });
      } catch (error) {
        setListError(errorText(error));
      } finally {
        setLoading(false);
      }
    },
    [connection],
  );

  const refresh = useCallback(async () => {
    if (!connection) return;
    const prefix = browser?.prefix ?? '';
    setListError('');
    setLoading(true);
    try {
      const page = await listObjects(connection, prefix, null);
      setBrowser({ prefix, entries: page.entries, nextToken: page.nextToken });
    } catch (error) {
      setListError(errorText(error));
    } finally {
      setLoading(false);
    }
  }, [connection, browser?.prefix]);

  const activeTransferCount = (): number =>
    engine.getJobs().filter((job) => job.status === 'queued' || job.status === 'running')
      .length;

  const refreshWithGuard = (): void => {
    if (!engine.isBusy()) {
      void refresh();
      return;
    }
    const count = activeTransferCount();
    setGuard({
      title: 'Transfer is still running',
      body: `${count} file${count === 1 ? ' is' : 's are'} queued or transferring. Refreshing reloads this folder listing only; the transfer keeps running in the Transfers panel.`,
      confirmLabel: 'Refresh anyway',
      run: () => {
        void refresh();
      },
    });
  };

  const disconnectWithGuard = (): void => {
    if (!engine.isBusy()) {
      disconnect();
      return;
    }
    const count = activeTransferCount();
    setGuard({
      title: 'Cancel the transfer and disconnect?',
      body: `${count} file${count === 1 ? ' is' : 's are'} queued or transferring. Disconnecting cancels the remaining files and clears the bucket session. Files already saved are untouched.`,
      confirmLabel: 'Disconnect and cancel',
      danger: true,
      run: () => {
        engine.cancelAll();
        disconnect();
      },
    });
  };

  const signOutWithGuard = (): void => {
    const signOut = (): void => {
      setDriveToken(null);
      setDriveError('');
    };
    const driveJobs = engine
      .getJobs()
      .filter(
        (job) =>
          (job.status === 'queued' || job.status === 'running') &&
          job.destination.startsWith('drive|'),
      );
    if (driveJobs.length === 0) {
      signOut();
      return;
    }
    setGuard({
      title: 'Sign out of Google Drive?',
      body: `${driveJobs.length} Drive upload${driveJobs.length === 1 ? ' is' : 's are'} queued or transferring. Running uploads keep their current token until it expires; failed files will need a new sign-in before retrying.`,
      confirmLabel: 'Sign out anyway',
      danger: true,
      run: signOut,
    });
  };

  const loadMore = useCallback(async () => {
    if (!connection || !browser?.nextToken || loadingMore) return;
    const token = browser.nextToken;
    setLoadingMore(true);
    setListError('');
    try {
      const page = await listObjects(connection, browser.prefix, token);
      setBrowser((previous) =>
        previous && previous.prefix === browser.prefix
          ? {
              ...previous,
              entries: [...previous.entries, ...page.entries],
              nextToken: page.nextToken,
            }
          : previous,
      );
    } catch (error) {
      setListError(errorText(error));
    } finally {
      setLoadingMore(false);
    }
  }, [connection, browser, loadingMore]);

  const toggleEntry = useCallback((entry: S3Entry) => {
    setSelection((previous) => {
      const next = new Set(previous);
      const id = entryId(entry);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setResolveError('');
  }, []);

  const toggleAll = useCallback((entries: S3Entry[]) => {
    setSelection((previous) => {
      const next = new Set(previous);
      const allSelected = entries.every((entry) => next.has(entryId(entry)));
      for (const entry of entries) {
        const id = entryId(entry);
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
    setResolveError('');
  }, []);

  const selectedEntries = useMemo(
    () => (browser?.entries ?? []).filter((entry) => selection.has(entryId(entry))),
    [browser, selection],
  );
  const selectedBytes = useMemo(
    () =>
      selectedEntries.reduce(
        (sum, entry) => sum + (entry.kind === 'file' ? entry.size : 0),
        0,
      ),
    [selectedEntries],
  );

  const requestLocalMode = useCallback(
    (mode: LocalMode) => {
      setLocalError('');
      if (
        mode === 'downloads' &&
        localMode !== 'downloads' &&
        !hasAcknowledgedDownloadsWarning()
      ) {
        setGuard({
          title: 'Allow multiple file downloads?',
          body: DOWNLOADS_MODE_WARNING,
          confirmLabel: 'Use browser downloads',
          danger: true,
          run: () => {
            acknowledgeDownloadsWarning();
            setLocalMode('downloads');
          },
        });
        return;
      }
      setLocalMode(mode);
    },
    [localMode],
  );

  const chooseFolder = useCallback(async () => {
    setLocalError('');
    setPicking(true);
    try {
      const handle = await pickDirectory();
      if (handle) {
        setLocalDir(handle);
        setLocalMode('folder');
      }
    } catch (error) {
      setLocalError(errorText(error));
    } finally {
      setPicking(false);
    }
  }, []);

  const signIn = useCallback(async () => {
    setDriveError('');
    setSigningIn(true);
    try {
      const token = await signInToDrive(prefs.clientId);
      setDriveToken(token);
    } catch (error) {
      setDriveError(errorText(error));
    } finally {
      setSigningIn(false);
    }
  }, [prefs.clientId]);

  const buildingTarget = (): TransferTarget | null => {
    if (destTab === 'local') {
      if (localMode === 'folder') {
        if (!localDir) return null;
        return { kind: 'local', mode: 'folder', dir: localDir };
      }
      return { kind: 'local', mode: 'downloads', dir: null };
    }
    if (!driveToken || driveToken.expiresAt <= Date.now() + 30_000) return null;
    return {
      kind: 'drive',
      token: driveToken.token,
      driveId: prefs.driveId.trim(),
      folderId: prefs.folderId.trim(),
      preserveStructure: prefs.preserveStructure,
    };
  };

  const driveSessionValid = Boolean(
    driveToken && driveToken.expiresAt > Date.now() + 30_000,
  );
  const pickerStatus = folderPickerStatus();

  let transferHint: string | null = null;
  if (engine.isBusy()) {
    transferHint = 'A transfer is already running — wait for it to finish or clear it first.';
  } else if (destTab === 'local') {
    if (localMode === 'folder' && pickerStatus !== 'ready') {
      transferHint = folderPickerHint(pickerStatus);
    } else if (localMode === 'folder' && !localDir) {
      transferHint = 'Choose a folder, or switch Local to Downloads.';
    }
  } else if (!driveToken) {
    transferHint = 'Sign in to Google Drive in the Destination panel.';
  } else if (!driveSessionValid) {
    transferHint = 'Google session expired — sign in again in the Destination panel.';
  }

  const prepareTransfer = async (): Promise<void> => {
    if (!connection || !browser || selectedEntries.length === 0) return;
    setResolveError('');
    setResolveNotice('');
    const target = buildingTarget();
    if (!target) {
      setResolveError(transferHint ?? 'The destination is not ready.');
      return;
    }
    setResolving(true);
    try {
      const base = browser.prefix;
      const files = new Map<string, ResolvedFile>();
      const add = (file: { key: string; name: string; size: number }): void => {
        if (files.has(file.key)) return;
        files.set(file.key, {
          key: file.key,
          name: file.name,
          size: file.size,
          relativePath: file.key.slice(base.length),
        });
      };

      for (const entry of selectedEntries) {
        if (entry.kind === 'file') {
          add(entry);
        } else {
          const listed = await listAllFiles(connection, entry.prefix);
          for (const file of listed) add(file);
        }
      }

      const resolved = [...files.values()];
      if (resolved.length === 0) {
        setResolveError('The selected folders contain no files.');
        return;
      }
      const pending = engine.pendingFiles(resolved, target);
      const skipped = resolved.length - pending.length;
      if (pending.length === 0) {
        setResolveNotice(
          resolved.length === 1
            ? 'The selected file was already transferred to this destination in this session — nothing to do.'
            : `All ${resolved.length} selected files were already transferred to this destination in this session — nothing to do.`,
        );
        return;
      }
      if (skipped > 0) {
        setResolveNotice(
          `${skipped} file${skipped === 1 ? '' : 's'} already transferred to this destination in this session — skipped.`,
        );
      }
      const totalBytes = pending.reduce((sum, file) => sum + file.size, 0);
      setBatch({ files: pending, totalBytes, target, skipped });
    } catch (error) {
      setResolveError(errorText(error));
    } finally {
      setResolving(false);
    }
  };

  const confirmTransfer = (): void => {
    if (!batch || !connection) return;
    try {
      engine.begin(batch.files, connection, batch.target);
      setBatch(null);
      setSelection(new Set());
      setFilter('');
      setResolveError('');
    } catch (error) {
      setBatch(null);
      setResolveError(errorText(error));
    }
  };

  const loadDemo = (): void => {
    setPrefs((previous) => ({
      ...previous,
      endpoint: 'http://localhost:4569',
      region: 'us-east-1',
      bucket: 'demo',
      pathStyle: true,
    }));
    setAccessKey('demo-key');
    setSecretKey('demo-secret');
    setConnectError('');
    setTab('files');
  };

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">
            <BucketIcon width={22} height={22} />
          </span>
          <div className="brand-text">
            <span className="brand-name">Bucket to Drives</span>
            <span className="brand-tag">Flexavior · S3 bucket to Drive or disk in your browser</span>
          </div>
        </div>
        <div className="topbar-status chip-group">
          {connection ? (
            <span className="badge badge-live">
              <span className="live-dot" />
              {connection.bucket}
            </span>
          ) : (
            <span className="badge">Not connected</span>
          )}
          <span className="badge badge-quiet">
            <LockIcon width={13} height={13} />
            Keys stay in this tab
          </span>
        </div>
      </header>

      <div className="layout">
        <aside className="sidebar">
          <SourcePanel
            prefs={prefs}
            updatePrefs={updatePrefs}
            accessKey={accessKey}
            secretKey={secretKey}
            onAccessKey={setAccessKey}
            onSecretKey={setSecretKey}
            connecting={connecting}
            error={connectError}
            connection={connection}
            onConnect={() => {
              void connect();
            }}
            onDisconnect={disconnectWithGuard}
            onOpenSetup={() => setTab('setup')}
          />
          <DestinationPanel
            tab={destTab}
            onTab={setDestTab}
            localMode={localMode}
            onLocalMode={requestLocalMode}
            pickerStatus={pickerStatus}
            directory={localDir}
            picking={picking}
            onPick={() => {
              void chooseFolder();
            }}
            onClear={() => setLocalDir(null)}
            localError={localError}
            prefs={prefs}
            updatePrefs={updatePrefs}
            driveToken={driveToken}
            signingIn={signingIn}
            onSignIn={() => {
              void signIn();
            }}
            onSignOut={signOutWithGuard}
            driveError={driveError}
            onOpenSetup={() => setTab('setup')}
          />
        </aside>

        <main className="main">
          <div className="main-tabs" role="tablist" aria-label="Views">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'files'}
              className={tab === 'files' ? 'is-active' : ''}
              onClick={() => setTab('files')}
            >
              <BucketIcon width={15} height={15} />
              Files
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'setup'}
              className={tab === 'setup' ? 'is-active' : ''}
              onClick={() => setTab('setup')}
            >
              <DriveUploadIcon width={15} height={15} />
              Setup &amp; help
            </button>
          </div>

          {tab === 'files' ? (
            <>
              <Browser
                connection={connection}
                browser={browser}
                loading={loading}
                loadingMore={loadingMore}
                error={listError}
                filter={filter}
                onFilter={setFilter}
                selection={selection}
                onToggleEntry={toggleEntry}
                onToggleAll={toggleAll}
                onNavigate={(prefix) => {
                  void navigate(prefix);
                }}
                onRefresh={refreshWithGuard}
                onLoadMore={() => {
                  void loadMore();
                }}
                onTransfer={() => {
                  void prepareTransfer();
                }}
                onOpenSetup={() => setTab('setup')}
                resolving={resolving}
                selectedCount={selectedEntries.length}
                selectedBytes={selectedBytes}
                transferHint={transferHint}
                resolveError={resolveError}
                resolveNotice={resolveNotice}
              />
              <TransferDrawer
                engine={engine}
                retryTarget={buildingTarget}
                serialDownloads={destTab === 'local' && localMode === 'downloads'}
              />
            </>
          ) : (
            <SetupTab onLoadDemo={loadDemo} />
          )}
        </main>
      </div>

      <footer className="footer">
        <p className="footer-brand">
          © {new Date().getFullYear()} Flexavior · MIT License
        </p>
        <p className="footer-meta">
          Static SPA — no backend · files stream from the bucket to the destination in this tab
        </p>
        <div className="footer-links">
          <a href="https://github.com/Flexavior/flex-s3toDrives" target="_blank" rel="noopener noreferrer">
            Source on GitHub
          </a>
        </div>
      </footer>

      {batch && (
        <ConfirmTransferModal
          batch={batch}
          onCancel={() => setBatch(null)}
          onConfirm={confirmTransfer}
        />
      )}

      {guard && (
        <ConfirmDialog
          title={guard.title}
          body={guard.body}
          confirmLabel={guard.confirmLabel}
          danger={guard.danger}
          onCancel={() => setGuard(null)}
          onConfirm={() => {
            const action = guard.run;
            setGuard(null);
            action();
          }}
        />
      )}
    </div>
  );
}
