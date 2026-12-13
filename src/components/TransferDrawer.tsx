import { useState, useSyncExternalStore } from 'react';
import { isRetryable, type TransferEngine } from '../lib/transfer';
import type { TransferJob, TransferTarget } from '../types';
import { formatBytes, formatSpeed, percent } from '../lib/format';
import {
  AlertIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
} from './icons';

const STATUS_LABEL: Record<TransferJob['status'], string> = {
  queued: 'Queued',
  running: 'Transferring',
  done: 'Done',
  error: 'Failed',
  canceled: 'Canceled',
};

function JobState({ status }: { status: TransferJob['status'] }) {
  if (status === 'running') {
    return (
      <span className="job-state running">
        <span className="spinner" aria-hidden="true" />
      </span>
    );
  }
  if (status === 'done') {
    return (
      <span className="job-state done">
        <CheckIcon width={15} height={15} />
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span className="job-state error">
        <AlertIcon width={15} height={15} />
      </span>
    );
  }
  if (status === 'canceled') {
    return (
      <span className="job-state canceled">
        <CloseIcon width={13} height={13} />
      </span>
    );
  }
  return (
    <span className="job-state queued">
      <span className="queue-dot" />
    </span>
  );
}

function JobRow({
  job,
  onCancel,
  onRetry,
}: {
  job: TransferJob;
  onCancel: () => void;
  onRetry: () => void;
}) {
  const isActive = job.status === 'running' || job.status === 'queued';
  const elapsed = job.startedAt ? Math.max(0.001, (Date.now() - job.startedAt) / 1000) : 0;
  const speed = job.status === 'running' && elapsed > 0 ? job.transferred / elapsed : 0;
  const showPath = job.relativePath !== job.name;

  return (
    <div className={`job job-${job.status}`}>
      <JobState status={job.status} />
      <div className="job-main">
        <div className="job-name" title={job.key}>
          {job.name}
        </div>
        {showPath && <div className="job-path">{job.relativePath}</div>}
      </div>
      <div className="job-progress">
        <div className="bar">
          <span style={{ width: `${percent(job.transferred, job.size)}%` }} />
        </div>
        <div className="job-meta">
          <span className="job-status-text">{STATUS_LABEL[job.status]}</span>
          <span>
            {formatBytes(job.transferred)} / {formatBytes(job.size)}
          </span>
          {job.status === 'running' && speed > 0 && (
            <span className="job-speed">{formatSpeed(speed)}</span>
          )}
        </div>
        {job.error && <div className="job-error-text">{job.error}</div>}
      </div>
      <div className="job-actions">
        {isActive && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
        {isRetryable(job) && (
          <button type="button" className="btn btn-sm" onClick={onRetry}>
            Retry
          </button>
        )}
      </div>
    </div>
  );
}

export function TransferDrawer({
  engine,
  retryTarget,
  serialDownloads = false,
}: {
  engine: TransferEngine;
  retryTarget: () => TransferTarget | null;
  serialDownloads?: boolean;
}) {
  useSyncExternalStore(engine.subscribe, engine.getVersion);
  const [open, setOpen] = useState(true);
  const [retryNotice, setRetryNotice] = useState('');
  const jobs = engine.getJobs();
  if (jobs.length === 0) return null;

  const active = jobs.filter(
    (job) => job.status === 'queued' || job.status === 'running',
  ).length;
  const done = jobs.filter((job) => job.status === 'done').length;
  const failed = jobs.filter((job) => job.status === 'error').length;
  const canceled = jobs.filter((job) => job.status === 'canceled').length;
  const retryable = jobs.filter(isRetryable).length;

  const requestRetry = (jobId?: string): void => {
    setRetryNotice('');
    const fresh = retryTarget();
    if (!fresh) {
      setRetryNotice(
        'The destination is not ready — finish setting it up in the Destination panel, then retry.',
      );
      return;
    }
    if (jobId) engine.retry(jobId, fresh);
    else engine.retryAll(fresh);
  };
  const finished = jobs.length - active;
  const total = jobs.reduce((sum, job) => sum + job.size, 0);
  const moved = jobs.reduce((sum, job) => sum + Math.min(job.transferred, job.size), 0);
  const overall = total > 0 ? percent(moved, total) : (finished / jobs.length) * 100;

  return (
    <section className={`panel drawer ${open ? '' : 'is-collapsed'}`}>
      <div className="drawer-head">
        <div className="drawer-title">
          <h2>Transfers</h2>
          <span className="drawer-counts">
            {active} active · {done} done
            {failed > 0 && <span className="count-failed"> · {failed} failed</span>}
            {canceled > 0 && <span className="count-canceled"> · {canceled} canceled</span>}
          </span>
        </div>

        <div className="overall">
          <div className="bar">
            <span style={{ width: `${overall}%` }} />
          </div>
          <span className="overall-pct">{Math.round(overall)}%</span>
        </div>

        <div className="drawer-actions">
          <label className="parallel">
            Parallel
            <select
              value={serialDownloads ? 1 : engine.getConcurrency()}
              onChange={(event) => engine.setConcurrency(Number(event.target.value))}
              aria-label="Parallel transfers"
              disabled={serialDownloads}
              title={
                serialDownloads
                  ? 'Browser downloads run one file at a time to limit tab spam.'
                  : undefined
              }
            >
              {[1, 2, 3, 4, 5].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          {retryable > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => requestRetry()}
            >
              Retry all
            </button>
          )}
          {active > 0 && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => engine.cancelAll()}>
              Cancel all
            </button>
          )}
          {finished > 0 && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => engine.clearFinished()}>
              Clear completed
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={() => setOpen((value) => !value)}
            aria-label={open ? 'Collapse transfers' : 'Expand transfers'}
            aria-expanded={open}
          >
            <ChevronDownIcon className={`icon-chevron${open ? ' is-open' : ''}`} />
          </button>
        </div>
      </div>

      {open && (
        <div className="job-list">
          {retryNotice && (
            <div className="info-box drawer-note" role="status">
              {retryNotice}
            </div>
          )}
          {jobs.map((job) => (
            <JobRow
              key={job.id}
              job={job}
              onCancel={() => engine.cancel(job.id)}
              onRetry={() => requestRetry(job.id)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
