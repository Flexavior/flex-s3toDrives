#!/usr/bin/env node
import http from 'node:http';

const PORT = Number(process.env.PORT || 4569);
const BUCKET = 'demo';

const files = [
  { key: 'readme.txt', size: 1200, type: 'text/plain' },
  { key: 'manifest.json', size: 640, type: 'application/json' },
  { key: 'assets/logo.svg', size: 2200, type: 'image/svg+xml' },
  { key: 'media/brand-banner.jpg', size: 3.4 * 1024 * 1024, type: 'image/jpeg' },
  { key: 'media/promo-video.mp4', size: 12 * 1024 * 1024, type: 'video/mp4' },
  { key: 'documents/2025/summary.csv', size: 220 * 1024, type: 'text/csv' },
  { key: 'documents/2026/annual-report.pdf', size: 16 * 1024 * 1024, type: 'application/pdf' },
  { key: 'documents/2026/notes.md', size: 5400, type: 'text/markdown' },
  { key: 'documents/2026/Q4 floor plan.pdf', size: 512 * 1024, type: 'application/pdf' },
  { key: 'downloads/empty.txt', size: 0, type: 'text/plain' },
].sort((a, b) => a.key.localeCompare(b.key));

for (const file of files) {
  file.size = Math.round(file.size);
}

const etagFor = (file) => `d41d8cd9${file.key.length.toString(16).padStart(2, '0')}${file.size.toString(16)}`;

function setCors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Expose-Headers', 'ETag, Content-Length, Content-Range, Accept-Ranges');
  res.setHeader('Access-Control-Max-Age', '600');
}

function xmlEscape(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function contentFor(file) {
  const buffer = Buffer.alloc(file.size);
  const isText =
    file.type.startsWith('text/') ||
    file.type === 'application/json' ||
    file.type === 'image/svg+xml';
  if (isText) {
    const header = `Bucket Bridge demo object\nKey: ${file.key}\nBytes: ${file.size}\n\n`;
    buffer.write(header.slice(0, file.size), 'utf8');
    for (let index = header.length; index < buffer.length; index += 1) {
      buffer[index] = 0x20 + ((index * 7) % 95);
    }
  } else {
    for (let index = 0; index < buffer.length; index += 1) {
      buffer[index] = (index * 31 + 7) & 0xff;
    }
  }
  return buffer;
}

function sendList(req, res, url) {
  const prefix = url.searchParams.get('prefix') || '';
  const delimiter = url.searchParams.get('delimiter') || '';
  const folders = new Set();
  const matched = [];

  for (const file of files) {
    if (!file.key.startsWith(prefix)) continue;
    const rest = file.key.slice(prefix.length);
    if (!rest) continue;
    if (delimiter) {
      const index = rest.indexOf(delimiter);
      if (index >= 0) {
        folders.add(prefix + rest.slice(0, index + delimiter.length));
        continue;
      }
    }
    matched.push(file);
  }

  const contents = matched
    .map(
      (file) => `  <Contents>
    <Key>${xmlEscape(file.key)}</Key>
    <LastModified>2026-12-01T09:30:00.000Z</LastModified>
    <ETag>&quot;${etagFor(file)}&quot;</ETag>
    <Size>${file.size}</Size>
    <StorageClass>STANDARD</StorageClass>
  </Contents>`,
    )
    .join('\n');

  const prefixes = [...folders]
    .sort()
    .map((value) => `  <CommonPrefixes>\n    <Prefix>${xmlEscape(value)}</Prefix>\n  </CommonPrefixes>`)
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
  <Name>${BUCKET}</Name>
  <Prefix>${xmlEscape(prefix)}</Prefix>
  <KeyCount>${matched.length + folders.size}</KeyCount>
  <MaxKeys>1000</MaxKeys>
  <Delimiter>${xmlEscape(delimiter)}</Delimiter>
  <IsTruncated>false</IsTruncated>
${contents}
${prefixes}
</ListBucketResult>`;

  res.writeHead(200, {
    'Content-Type': 'application/xml; charset=utf-8',
    'Content-Length': Buffer.byteLength(xml),
    'Cache-Control': 'no-store',
  });
  res.end(req.method === 'HEAD' ? undefined : xml);
}

function sendObject(req, res, key) {
  const file = files.find((item) => item.key === key);
  if (!file) {
    const xml = '<?xml version="1.0" encoding="UTF-8"?><Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message></Error>';
    res.writeHead(404, {
      'Content-Type': 'application/xml; charset=utf-8',
      'Content-Length': Buffer.byteLength(xml),
    });
    res.end(req.method === 'HEAD' ? undefined : xml);
    return;
  }
  const body = contentFor(file);
  res.writeHead(200, {
    'Content-Type': file.type,
    'Content-Length': body.length,
    ETag: `"${etagFor(file)}"`,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

const server = http.createServer((req, res) => {
  setCors(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const bucket = segments.shift();

  if (!bucket) {
    res.writeHead(404);
    res.end('No bucket in the path.');
    return;
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && url.searchParams.get('list-type') === '2') {
    console.log(`${req.method} list ${url.searchParams.get('prefix') || '/'}`);
    sendList(req, res, url);
    return;
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    const key = segments.join('/');
    console.log(`${req.method} get ${key || '(empty key)'}`);
    sendObject(req, res, key);
    return;
  }

  res.writeHead(405);
  res.end('Method not allowed.');
});

server.listen(PORT, () => {
  console.log(`Mock S3 (CORS enabled) on http://localhost:${PORT}`);
  console.log(`  endpoint  http://localhost:${PORT}`);
  console.log('  region    us-east-1');
  console.log(`  bucket    ${BUCKET}`);
  console.log('  path-style on · any access key/secret');
  console.log(`  ${files.length} objects, up to 16 MB`);
  console.log('Development only — ignores credentials and signatures.');
});
