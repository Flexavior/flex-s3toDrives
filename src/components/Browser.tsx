import { useEffect, useMemo, useRef } from 'react';
import type { BrowserState, S3Config, S3Entry } from '../types';
import { entryId } from '../lib/s3';
import { formatBytes, formatDate } from '../lib/format';
import {
  AlertIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  BucketIcon,
  FileIcon,
  FolderIcon,
  RefreshIcon,
} from './icons';

interface BrowserProps {
  connection: S3Config | null;
  browser: BrowserState | null;
  loading: boolean;
  loadingMore: boolean;
  error: string;
  filter: string;
  onFilter: (value: string) => void;
  selection: Set<string>;
  onToggleEntry: (entry: S3Entry) => void;
  onToggleAll: (entries: S3Entry[]) => void;
  onNavigate: (prefix: string) => void;
  onRefresh: () => void;
  onLoadMore: () => void;
  onTransfer: () => void;
  onOpenSetup: () => void;
  resolving: boolean;
  selectedCount: number;
  selectedBytes: number;
  transferHint: string | null;
  resolveError: string;
  resolveNotice: string;
}

function crumbs(prefix: string): Array<{ label: string; prefix: string }> {
  const parts = prefix.split('/').filter(Boolean);
  const result = [{ label: 'Bucket', prefix: '' }];
  let path = '';
  for (const part of parts) {
    path += `${part}/`;
    result.push({ label: part, prefix: path });
  }
  return result;
}

export function Browser({
  connection,
  browser,
  loading,
  loadingMore,
  error,
  filter,
  onFilter,
  selection,
  onToggleEntry,
  onToggleAll,
  onNavigate,
  onRefresh,
  onLoadMore,
  onTransfer,
  onOpenSetup,
  resolving,
  selectedCount,
  selectedBytes,
  transferHint,
  resolveError,
  resolveNotice,
}: BrowserProps) {
  const allRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    if (!browser) return [];
    const query = filter.trim().toLowerCase();
    if (!query) return browser.entries;
    return browser.entries.filter((entry) => entry.name.toLowerCase().includes(query));
  }, [browser, filter]);

  const selectedVisible = useMemo(
    () => filtered.filter((entry) => selection.has(entryId(entry))).length,
    [filtered, selection],
  );

  useEffect(() => {
    if (allRef.current) {
      allRef.current.indeterminate = selectedVisible > 0 && selectedVisible < filtered.length;
    }
  }, [selectedVisible, filtered.length]);

  if (!connection) {
    return (
      <section className="panel browser-panel">
        <div className="empty">
          <span className="empty-icon">
            <BucketIcon width={26} height={26} />
          </span>
          <h2>Connect a bucket to begin</h2>
          <p>
            Enter the endpoint, region, bucket, and keys in the Source panel. Files are read
            directly by this tab — no server in between.
          </p>
          <div className="empty-steps">
            <div>
              <span>1</span>Connect any S3-compatible bucket
            </div>
            <div>
              <span>2</span>Pick files or whole folders
            </div>
            <div>
              <span>3</span>Send to Drive or your disk
            </div>
          </div>
          <button type="button" className="btn" onClick={onOpenSetup}>
            Open setup guide
          </button>
          <p className="empty-foot">
            Works with DigitalOcean Spaces, MinIO, Backblaze B2, Cloudflare R2, and AWS S3.
          </p>
        </div>
      </section>
    );
  }

  const parts = (browser?.prefix ?? '').split('/').filter(Boolean);
  const upPrefix = parts.length > 1 ? `${parts.slice(0, -1).join('/')}/` : '';
  const breadcrumbItems = crumbs(browser?.prefix ?? '');

  return (
    <section className="panel browser-panel">
      <div className="browser-toolbar">
        <nav className="crumbs" aria-label="Folder path">
          {breadcrumbItems.map((item, index) => {
            const isLast = index === breadcrumbItems.length - 1;
            return (
              <span className="crumb" key={item.prefix || 'root'}>
                {isLast ? (
                  <span className="crumb-current">{item.label}</span>
                ) : (
                  <button
                    type="button"
                    className="crumb-link"
                    onClick={() => onNavigate(item.prefix)}
                  >
                    {item.label}
                  </button>
                )}
                {!isLast && (
                  <span className="crumb-sep" aria-hidden="true">
                    <ChevronRightIcon />
                  </span>
                )}
              </span>
            );
          })}
          {loading && <span className="loading-tag">Loading…</span>}
        </nav>
        <div className="toolbar-actions">
          <div className="icon-btn-group" role="group" aria-label="Folder navigation">
            <button
              type="button"
              className="icon-btn"
              onClick={() => onNavigate(upPrefix)}
              disabled={!browser?.prefix}
              aria-label="Parent folder"
              title="Parent folder"
            >
              <ChevronLeftIcon width={18} height={18} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onRefresh}
              aria-label="Refresh folder"
              title="Refresh folder"
            >
              <RefreshIcon />
            </button>
          </div>
        </div>
      </div>

      <div className="browser-controls">
        <input
          className="filter-input"
          type="search"
          value={filter}
          onChange={(event) => onFilter(event.target.value)}
          placeholder="Filter this folder"
          aria-label="Filter this folder"
        />
        <span className="selection-info" aria-live="polite">
          {selectedCount > 0
            ? `${selectedCount} selected · ${formatBytes(selectedBytes)}`
            : `${filtered.length} item${filtered.length === 1 ? '' : 's'}`}
        </span>
        <button
          type="button"
          className="btn btn-primary browser-transfer-btn"
          onClick={onTransfer}
          disabled={selectedCount === 0 || resolving || Boolean(transferHint)}
          title={transferHint ?? undefined}
        >
          {resolving ? (
            <>
              <span className="spinner" aria-hidden="true" /> Preparing…
            </>
          ) : (
            'Transfer'
          )}
        </button>
      </div>

      {transferHint && selectedCount > 0 && <p className="transfer-hint">{transferHint}</p>}
      {resolveNotice && (
        <div className="info-box inline-note" role="status">
          {resolveNotice}
        </div>
      )}
      {resolveError && (
        <div className="error-box inline-error" role="alert">
          <AlertIcon width={15} height={15} /> {resolveError}
        </div>
      )}
      {error && (
        <div className="error-box inline-error" role="alert">
          <AlertIcon width={15} height={15} /> {error}
          <button type="button" className="link" onClick={onRefresh}>
            Retry
          </button>
        </div>
      )}

      {loading && (!browser || browser.entries.length === 0) && !error ? (
        <div className="skeleton" aria-label="Loading objects">
          {Array.from({ length: 7 }).map((_, index) => (
            <div className="skeleton-row" key={index}>
              <span />
              <span />
              <span />
            </div>
          ))}
        </div>
      ) : (
        <div className={`table-wrap ${loading ? 'is-refreshing' : ''}`}>
          <table className="table">
            <thead>
              <tr>
                <th className="col-check">
                  <input
                    ref={allRef}
                    type="checkbox"
                    checked={filtered.length > 0 && selectedVisible === filtered.length}
                    onChange={() => onToggleAll(filtered)}
                    disabled={filtered.length === 0}
                    aria-label="Select all visible"
                  />
                </th>
                <th>Name</th>
                <th className="col-size">Size</th>
                <th className="col-modified">Modified</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((entry) => {
                const id = entryId(entry);
                const selected = selection.has(id);
                return (
                  <tr key={id} className={selected ? 'is-selected' : ''}>
                    <td className="col-check">
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => onToggleEntry(entry)}
                        aria-label={`Select ${entry.name}`}
                      />
                    </td>
                    <td className="col-name">
                      {entry.kind === 'folder' ? (
                        <button
                          type="button"
                          className="name-btn"
                          onClick={() => onNavigate(entry.prefix)}
                          title={entry.prefix}
                        >
                          <span className="row-icon folder">
                            <FolderIcon width={17} height={17} />
                          </span>
                          <span className="name-text">
                            {entry.name}
                            <span className="folder-slash">/</span>
                          </span>
                        </button>
                      ) : (
                        <span className="name-static" title={entry.key}>
                          <span className="row-icon">
                            <FileIcon width={17} height={17} />
                          </span>
                          <span className="name-text">{entry.name}</span>
                        </span>
                      )}
                    </td>
                    <td className="col-size value">
                      {entry.kind === 'file' ? formatBytes(entry.size) : '—'}
                    </td>
                    <td className="col-modified value">
                      {entry.kind === 'file' ? formatDate(entry.lastModified) : '—'}
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={4}>
                    <div className="table-empty">
                      {filter.trim()
                        ? `Nothing matches “${filter.trim()}”.`
                        : 'This folder is empty.'}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <div className="browser-foot">
        <span>
          {browser
            ? `${browser.entries.length} object${browser.entries.length === 1 ? '' : 's'} loaded`
            : 'No listing yet'}
        </span>
        {browser?.nextToken && (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={onLoadMore}
            disabled={loadingMore}
          >
            {loadingMore ? 'Loading…' : 'Load more'}
          </button>
        )}
      </div>
    </section>
  );
}
