export type ByteStream = ReadableStream<Uint8Array<ArrayBuffer>>;

export interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  pathStyle: boolean;
}

export interface S3File {
  kind: 'file';
  key: string;
  name: string;
  size: number;
  lastModified: string | null;
}

export interface S3Folder {
  kind: 'folder';
  prefix: string;
  name: string;
}

export type S3Entry = S3File | S3Folder;

export interface ListPage {
  entries: S3Entry[];
  nextToken: string | null;
}

export interface BrowserState {
  prefix: string;
  entries: S3Entry[];
  nextToken: string | null;
}

export interface ResolvedFile {
  key: string;
  name: string;
  relativePath: string;
  size: number;
}

export type LocalMode = 'folder' | 'downloads';

export interface LocalTarget {
  kind: 'local';
  mode: LocalMode;
  dir: FileSystemDirectoryHandle | null;
}

export interface DriveTarget {
  kind: 'drive';
  token: string;
  driveId: string;
  folderId: string;
  preserveStructure: boolean;
}

export type TransferTarget = LocalTarget | DriveTarget;

export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'canceled';

export interface TransferJob {
  id: string;
  key: string;
  name: string;
  relativePath: string;
  size: number;
  destination: string;
  status: JobStatus;
  transferred: number;
  error: string | null;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface Prefs {
  endpoint: string;
  region: string;
  bucket: string;
  pathStyle: boolean;
  clientId: string;
  driveId: string;
  folderId: string;
  preserveStructure: boolean;
}
