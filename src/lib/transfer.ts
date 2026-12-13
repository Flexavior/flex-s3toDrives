import { openObjectStream } from './s3';
import { baseName, saveToDownloads, writeStreamToFolder } from './local';
import {
  DriveFolders,
  inferMimeType,
  sanitizeDriveName,
  uploadStreamToDrive,
} from './drive';
import type {
  ResolvedFile,
  S3Config,
  TransferJob,
  TransferTarget,
} from '../types';

const NOTIFY_INTERVAL_MS = 150;

const directoryIds = new WeakMap<FileSystemDirectoryHandle, number>();
let nextDirectoryId = 0;

function directoryId(dir: FileSystemDirectoryHandle): number {
  let id = directoryIds.get(dir);
  if (id === undefined) {
    nextDirectoryId += 1;
    id = nextDirectoryId;
    directoryIds.set(dir, id);
  }
  return id;
}

function targetSignature(target: TransferTarget): string {
  if (target.kind === 'local') {
    return target.mode === 'folder' && target.dir
      ? `local:folder#${directoryId(target.dir)}`
      : 'local:downloads';
  }
  return `drive|${target.driveId}|${target.folderId}|${target.preserveStructure ? 1 : 0}`;
}

function fileSignature(file: Pick<TransferJob, 'key' | 'size' | 'relativePath'>): string {
  return `${file.key}\u0000${file.size}\u0000${file.relativePath}`;
}

export function isRetryable(job: TransferJob): boolean {
  return job.status === 'error' || job.status === 'canceled';
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : 'Unknown error.';
}

export class TransferEngine {
  private jobs: TransferJob[] = [];
  private queue: string[] = [];
  private controllers = new Map<string, AbortController>();
  private listeners = new Set<() => void>();
  private version = 0;
  private timer: number | null = null;
  private running = 0;
  private concurrency = 3;
  private config: S3Config | null = null;
  private target: TransferTarget | null = null;
  private folders: DriveFolders | null = null;
  private sequence = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => this.version;

  getJobs = (): TransferJob[] => this.jobs;

  getConcurrency = (): number => this.concurrency;

  isBusy(): boolean {
    return this.jobs.some((job) => job.status === 'queued' || job.status === 'running');
  }

  setConcurrency(value: number): void {
    this.concurrency = Math.min(5, Math.max(1, Math.round(value)));
    this.emit();
    this.pump();
  }

  pendingFiles(files: ResolvedFile[], target: TransferTarget): ResolvedFile[] {
    const signature = targetSignature(target);
    const done = new Set(
      this.jobs
        .filter((job) => job.status === 'done' && job.destination === signature)
        .map(fileSignature),
    );
    return files.filter((file) => !done.has(fileSignature(file)));
  }

  begin(files: ResolvedFile[], config: S3Config, target: TransferTarget): number {
    if (this.isBusy()) {
      throw new Error('A transfer is already running. Wait for it to finish first.');
    }
    this.config = config;
    this.applyTarget(target);
    const destination = targetSignature(target);
    const pending = this.pendingFiles(files, target);

    const created: TransferJob[] = pending.map((file) => ({
      id: `job-${(this.sequence += 1)}`,
      key: file.key,
      name: file.name,
      relativePath: file.relativePath,
      size: file.size,
      destination,
      status: 'queued' as const,
      transferred: 0,
      error: null,
      startedAt: null,
      finishedAt: null,
    }));
    this.jobs = [...this.jobs, ...created];
    this.queue.push(...created.map((job) => job.id));
    this.emit();
    this.pump();
    return files.length - pending.length;
  }

  cancel(id: string): void {
    const job = this.jobs.find((item) => item.id === id);
    if (!job) return;
    if (job.status === 'queued') {
      job.status = 'canceled';
      job.finishedAt = Date.now();
      this.queue = this.queue.filter((item) => item !== id);
      this.emit();
      return;
    }
    if (job.status === 'running') {
      this.controllers.get(id)?.abort();
    }
  }

  cancelAll(): void {
    for (const job of this.jobs) {
      if (job.status === 'running') {
        this.controllers.get(job.id)?.abort();
      } else if (job.status === 'queued') {
        job.status = 'canceled';
        job.finishedAt = Date.now();
      }
    }
    this.queue = [];
    this.emit();
  }

  retry(id: string, target?: TransferTarget): boolean {
    const job = this.jobs.find((item) => item.id === id);
    if (!job || !isRetryable(job)) return false;
    this.requeue(job, target);
    this.emit();
    this.pump();
    return true;
  }

  retryAll(target?: TransferTarget): number {
    const retryable = this.jobs.filter(isRetryable);
    if (retryable.length === 0) return 0;
    for (const job of retryable) this.requeue(job, target);
    this.emit();
    this.pump();
    return retryable.length;
  }

  private requeue(job: TransferJob, target?: TransferTarget): void {
    if (target) {
      this.applyTarget(target);
      job.destination = targetSignature(target);
    }
    job.status = 'queued';
    job.transferred = 0;
    job.error = null;
    job.startedAt = null;
    job.finishedAt = null;
    if (!this.queue.includes(job.id)) this.queue.push(job.id);
  }

  clearFinished(): void {
    this.jobs = this.jobs.filter(
      (job) =>
        job.status === 'queued' || job.status === 'running' || job.status === 'error',
    );
    this.emit();
  }

  private applyTarget(target: TransferTarget): void {
    const previous = this.target;
    this.target = target;
    if (target.kind !== 'drive') {
      this.folders = null;
      return;
    }
    const unchanged =
      previous?.kind === 'drive' &&
      previous.token === target.token &&
      previous.driveId === target.driveId &&
      previous.folderId === target.folderId;
    if (!unchanged) {
      this.folders = new DriveFolders(target.token, target.folderId || target.driveId || 'root');
    }
  }

  private activeConcurrency(): number {
    const target = this.target;
    if (target?.kind === 'local' && target.mode === 'downloads') {
      return 1;
    }
    return this.concurrency;
  }

  private pump(): void {
    if (!this.config || !this.target) return;
    const limit = this.activeConcurrency();
    while (this.running < limit) {
      const id = this.queue.shift();
      if (!id) return;
      const job = this.jobs.find((item) => item.id === id);
      if (!job || job.status !== 'queued') continue;
      this.running += 1;
      void this.run(job).finally(() => {
        this.running -= 1;
        this.pump();
      });
    }
  }

  private async run(job: TransferJob): Promise<void> {
    const config = this.config;
    const target = this.target;
    if (!config || !target) return;

    const controller = new AbortController();
    this.controllers.set(job.id, controller);
    job.status = 'running';
    job.startedAt = Date.now();
    this.emitNow();

    try {
      const object = await openObjectStream(config, job.key, controller.signal);
      const onProgress = (bytes: number): void => {
        job.transferred += bytes;
        this.scheduleEmit();
      };

      if (target.kind === 'local') {
        if (target.mode === 'folder' && target.dir) {
          await writeStreamToFolder(
            target.dir,
            job.relativePath,
            object.body,
            controller.signal,
            onProgress,
          );
        } else {
          await saveToDownloads(job.relativePath, object.body, controller.signal, onProgress);
        }
      } else {
        const folders = this.folders;
        if (!folders) throw new Error('Drive folder state was lost; start the transfer again.');
        const parts = target.preserveStructure
          ? job.relativePath.split('/').filter(Boolean).slice(0, -1)
          : [];
        const folderId = await folders.ensure(parts);
        await uploadStreamToDrive({
          token: target.token,
          name: sanitizeDriveName(baseName(job.relativePath)),
          parentId: folderId,
          size: job.size,
          mimeType: inferMimeType(job.relativePath),
          body: object.body,
          signal: controller.signal,
          onProgress,
        });
      }

      job.transferred = job.size;
      job.status = 'done';
      job.finishedAt = Date.now();
    } catch (error) {
      if (controller.signal.aborted) {
        job.status = 'canceled';
      } else {
        job.status = 'error';
        job.error = errorMessage(error);
      }
      job.finishedAt = Date.now();
    } finally {
      this.controllers.delete(job.id);
      this.emitNow();
    }
  }

  private scheduleEmit(): void {
    if (this.timer !== null) return;
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.emit();
    }, NOTIFY_INTERVAL_MS);
  }

  private emitNow(): void {
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    this.emit();
  }

  private emit(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}
