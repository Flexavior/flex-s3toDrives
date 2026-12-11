import { AwsClient } from 'aws4fetch';
import type { ByteStream, ListPage, S3Config, S3Entry, S3File } from '../types';

function clearUrlUserinfo(url: URL): void {
  url.username = '';
  url.password = '';
}

/** Strip URL-embedded userinfo; S3 auth uses access key and secret fields only. */
export function stripEndpointUserinfo(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return input;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withScheme);
    if (!url.username && !url.password) return input;
    clearUrlUserinfo(url);
    return url.toString().replace(/\/+$/, '');
  } catch {
    return input;
  }
}

export function normalizeEndpoint(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) throw new Error('Endpoint is required.');
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error('Endpoint is not a valid URL.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Endpoint must use http:// or https://.');
  }
  clearUrlUserinfo(url);
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/+$/, '');
}

export function validateConfig(config: S3Config): void {
  if (!config.region.trim()) throw new Error('Region is required (for Spaces, e.g. sgp1).');
  if (!config.bucket.trim()) throw new Error('Bucket name is required.');
  if (!config.accessKey.trim() || !config.secretKey.trim()) {
    throw new Error('Access key and secret key are required.');
  }
}

function endpointHost(config: S3Config): string {
  try {
    return new URL(normalizeEndpoint(config.endpoint)).host;
  } catch {
    return config.endpoint;
  }
}

function makeBaseUrl(config: S3Config): URL {
  const url = new URL(normalizeEndpoint(config.endpoint));
  const bucket = config.bucket.trim();
  const basePath = url.pathname.replace(/\/+$/, '');
  if (config.pathStyle) {
    if (!basePath.endsWith(`/${bucket}`)) url.pathname = `${basePath}/${bucket}`;
  } else if (!url.hostname.startsWith(`${bucket}.`)) {
    url.hostname = `${bucket}.${url.hostname}`;
  }
  return url;
}

function objectUrl(config: S3Config, key: string): string {
  const url = makeBaseUrl(config);
  const encoded = key
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/${encoded}`;
  return url.toString();
}

function ensureSigningSupport(): void {
  if (typeof globalThis.crypto?.subtle === 'undefined') {
    const origin = typeof window === 'undefined' ? 'this origin' : window.location.origin;
    throw new Error(
      `Request signing needs Web Crypto, which browsers only expose on HTTPS or localhost. This page runs on ${origin}. Serve the app over HTTPS or open it at http://localhost.`,
    );
  }
}

function makeClient(config: S3Config): AwsClient {
  return new AwsClient({
    accessKeyId: config.accessKey.trim(),
    secretAccessKey: config.secretKey.trim(),
    region: config.region.trim(),
    service: 's3',
  });
}

function tagText(element: Element, tag: string): string {
  const nodes = element.getElementsByTagName(tag);
  return nodes.length > 0 ? (nodes[0].textContent ?? '').trim() : '';
}

function networkHint(config: S3Config, error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  const origin = typeof window === 'undefined' ? 'this page' : window.location.origin;
  return `Could not load from ${endpointHost(config)}. This page runs on ${origin}; browsers hide the response unless that exact origin is in the bucket's CORS rule with GET/HEAD allowed and header *. Also check the endpoint, region, and keys. (${detail})`;
}

async function describeS3Error(response: Response): Promise<string> {
  const raw = await response.text().catch(() => '');
  let code = '';
  let message = '';
  if (raw) {
    const doc = new DOMParser().parseFromString(raw, 'application/xml');
    code = tagText(doc.documentElement, 'Code');
    message = tagText(doc.documentElement, 'Message');
  }
  const summary = code || response.statusText || 'Request failed';
  const detail = message ? ` — ${message}` : '';
  let hint = '';
  if (response.status === 403) {
    hint = ' Check that this key can list the bucket and that CORS allows this page.';
  } else if (response.status === 404) {
    hint = ' Check the bucket name, the endpoint region, and whether the endpoint needs path-style URLs.';
  } else if (response.status === 301 || response.status === 307) {
    hint = ' The bucket lives in a different region — update the region field.';
  } else if (response.status === 400) {
    hint = ' Check the region and endpoint; some providers require path-style URLs.';
  }
  return `${response.status} ${summary}${detail}.${hint}`;
}

function parseList(xml: string): ListPage {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('The bucket returned a listing that is not XML. Check the endpoint URL.');
  }
  const root = doc.documentElement;
  const entries: S3Entry[] = [];

  const contents = doc.getElementsByTagName('Contents');
  for (let index = 0; index < contents.length; index += 1) {
    const element = contents[index];
    const key = tagText(element, 'Key');
    if (!key) continue;
    const parsedSize = Number.parseInt(tagText(element, 'Size'), 10);
    const lastModified = tagText(element, 'LastModified');
    entries.push({
      kind: 'file',
      key,
      name: key.slice(key.lastIndexOf('/') + 1) || key,
      size: Number.isFinite(parsedSize) ? parsedSize : 0,
      lastModified: lastModified || null,
    });
  }

  const prefixes = doc.getElementsByTagName('CommonPrefixes');
  for (let index = 0; index < prefixes.length; index += 1) {
    const value = tagText(prefixes[index], 'Prefix');
    if (!value) continue;
    const prefix = value.endsWith('/') ? value : `${value}/`;
    const trimmed = prefix.slice(0, -1);
    entries.push({
      kind: 'folder',
      prefix,
      name: trimmed.slice(trimmed.lastIndexOf('/') + 1) || trimmed,
    });
  }

  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });

  const truncated = tagText(root, 'IsTruncated') === 'true';
  const nextToken = truncated ? tagText(root, 'NextContinuationToken') || null : null;
  return { entries, nextToken };
}

export async function listObjects(
  config: S3Config,
  prefix: string,
  token: string | null,
  delimiter: string | null = '/',
): Promise<ListPage> {
  validateConfig(config);
  ensureSigningSupport();
  const url = makeBaseUrl(config);
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/`;
  url.searchParams.set('list-type', '2');
  if (delimiter) url.searchParams.set('delimiter', delimiter);
  if (prefix) url.searchParams.set('prefix', prefix);
  url.searchParams.set('max-keys', '1000');
  if (token) url.searchParams.set('continuation-token', token);

  let response: Response;
  try {
    response = await makeClient(config).fetch(url.toString(), {
      method: 'GET',
      cache: 'no-store',
    });
  } catch (error) {
    throw new Error(networkHint(config, error));
  }
  if (!response.ok) throw new Error(await describeS3Error(response));
  const xml = await response.text();
  return parseList(xml);
}

export async function listAllFiles(config: S3Config, prefix: string): Promise<S3File[]> {
  const files: S3File[] = [];
  let token: string | null = null;
  let pages = 0;
  do {
    const page = await listObjects(config, prefix, token, null);
    for (const entry of page.entries) {
      if (entry.kind === 'file') files.push(entry);
    }
    token = page.nextToken;
    pages += 1;
    if (pages > 1000) {
      throw new Error('Stopped after 1,000 listing pages; narrow the folder selection.');
    }
  } while (token);
  return files;
}

export interface ObjectStream {
  body: ByteStream;
  size: number | null;
}

export async function openObjectStream(
  config: S3Config,
  key: string,
  signal: AbortSignal,
): Promise<ObjectStream> {
  ensureSigningSupport();
  let response: Response;
  try {
    response = await makeClient(config).fetch(objectUrl(config, key), {
      method: 'GET',
      cache: 'no-store',
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw new DOMException('Canceled', 'AbortError');
    throw new Error(networkHint(config, error));
  }
  if (!response.ok) throw new Error(await describeS3Error(response));
  if (!response.body) throw new Error('This browser did not expose a readable response body.');
  const header = response.headers.get('content-length');
  const size = header && /^\d+$/.test(header) ? Number(header) : null;
  return { body: response.body, size };
}

export function entryId(entry: S3Entry): string {
  return entry.kind === 'file' ? `file:${entry.key}` : `folder:${entry.prefix}`;
}
