import { useState } from 'react';
import { CopyIcon } from './icons';

function CodeBlock({ code, label }: { code: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(code);
      setState('copied');
    } catch {
      setState('failed');
    }
    window.setTimeout(() => setState('idle'), 1800);
  }

  return (
    <div className="snippet">
      <div className="snippet-bar">
        <span>{label}</span>
        <button type="button" className="btn btn-sm btn-ghost" onClick={copy}>
          <CopyIcon width={13} height={13} />
          {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy'}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

const REGIONS: Array<[string, string]> = [
  ['nyc3', 'https://nyc3.digitaloceanspaces.com'],
  ['sfo3', 'https://sfo3.digitaloceanspaces.com'],
  ['ams3', 'https://ams3.digitaloceanspaces.com'],
  ['sgp1', 'https://sgp1.digitaloceanspaces.com'],
  ['fra1', 'https://fra1.digitaloceanspaces.com'],
  ['syd1', 'https://syd1.digitaloceanspaces.com'],
  ['blr1', 'https://blr1.digitaloceanspaces.com'],
];

export function SetupTab({ onLoadDemo }: { onLoadDemo: () => void }) {
  const rawOrigin = window.location.origin;
  const origin = rawOrigin === 'null' ? 'https://your-app.example' : rawOrigin;
  const origins = Array.from(new Set(['http://localhost:5173', origin]));

  const corsXml = `<?xml version="1.0" encoding="UTF-8"?>
<CORSConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
  <CORSRule>
${origins.map((item) => `    <AllowedOrigin>${item}</AllowedOrigin>`).join('\n')}
    <AllowedMethod>GET</AllowedMethod>
    <AllowedMethod>HEAD</AllowedMethod>
    <AllowedHeader>*</AllowedHeader>
    <ExposeHeader>ETag</ExposeHeader>
    <ExposeHeader>Content-Length</ExposeHeader>
    <MaxAgeSeconds>3600</MaxAgeSeconds>
  </CORSRule>
</CORSConfiguration>`;

  const corsCommands = `# Spaces keys go in the usual AWS variables
export AWS_ACCESS_KEY_ID="YOUR_SPACES_KEY"
export AWS_SECRET_ACCESS_KEY="YOUR_SPACES_SECRET"

# Save the XML above as cors.xml, then apply it:
aws s3api put-bucket-cors \\
  --bucket YOUR_BUCKET \\
  --cors-configuration file://cors.xml \\
  --endpoint-url https://sgp1.digitaloceanspaces.com

# Check what is applied:
aws s3api get-bucket-cors \\
  --bucket YOUR_BUCKET \\
  --endpoint-url https://sgp1.digitaloceanspaces.com`;

  const demoCommands = `# Terminal 1 — the SPA
npm install
npm run dev        # http://localhost:5173

# Terminal 2 — a local S3-compatible bucket for testing
npm run mock:s3    # http://localhost:4569`;

  return (
    <section className="panel setup">
      <header className="setup-head">
        <h1>Setup &amp; help</h1>
        <p>
          Everything here happens in your browser. The bucket needs to allow this page
          through CORS, and Google uploads need an OAuth client you own.
        </p>
      </header>

      <div className="setup-section">
        <h2>
          <span>1</span>Connect a DigitalOcean Space
        </h2>
        <ol className="steps">
          <li>
            In the DigitalOcean control panel, open <strong>API → Spaces keys</strong> and
            create a key pair. Spaces keys work for the whole account, not one bucket.
          </li>
          <li>
            Copy the access key and secret into the Source panel. Use the region endpoint
            from the table below; the bucket must already exist.
          </li>
          <li>Leave path-style off for Spaces. Turn it on for MinIO, localhost, or most other S3-compatible services.</li>
        </ol>
        <div className="table-card">
          <table>
            <thead>
              <tr>
                <th>Region</th>
                <th>Endpoint</th>
              </tr>
            </thead>
            <tbody>
              {REGIONS.map(([region, endpoint]) => (
                <tr key={region}>
                  <td className="mono">{region}</td>
                  <td className="mono">{endpoint}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="setup-section">
        <h2>
          <span>2</span>Allow this page (CORS)
        </h2>
        <p>
          A browser cannot read bucket listings without a CORS rule. This is the most common
          reason a connection fails with “Failed to fetch”. The rule must include the exact
          origin you open the app from, including the port.
        </p>
        <CodeBlock code={corsXml} label="cors.xml" />
        <p className="hint">
          Not using Spaces? Apply the same CORS XML with your provider&apos;s S3-compatible
          endpoint (MinIO, R2, B2, AWS S3).
        </p>
        <CodeBlock code={corsCommands} label="Apply with AWS CLI" />
      </div>

      <div className="setup-section">
        <h2>
          <span>3</span>Authorize Google Drive
        </h2>
        <ol className="steps">
          <li>
            Open <span className="mono">console.cloud.google.com</span> and create or select a
            project, then enable the <strong>Google Drive API</strong> under APIs &amp; Services.
          </li>
          <li>
            Configure the OAuth consent screen as <strong>External</strong> and add your Google
            account as a test user (or use Internal if this is a Workspace-only tool). The app
            requests the <span className="mono">drive</span> scope, which is sensitive: testing
            mode works for test users without verification.
          </li>
          <li>
            Create an <strong>OAuth client ID → Web application</strong>. Add these authorized
            JavaScript origins:
            <div className="origin-list">
              {origins.map((item) => (
                <code key={item}>{item}</code>
              ))}
            </div>
          </li>
          <li>
            Paste the client ID into the Destination panel and sign in. The client ID is public;
            no client secret is used or stored.
          </li>
        </ol>
        <p className="hint">
          Tokens last about an hour. For Shared Drives, the account needs edit access and the
          ID comes from the shared drive URL; a folder ID is the last segment of a folder URL.
        </p>
      </div>

      <div className="setup-section">
        <h2>
          <span>4</span>Try it locally
        </h2>
        <p>
          The repo ships a mock S3 bucket with CORS enabled, a few folders, and files up to
          16 MB. It ignores credentials, so any values work.
        </p>
        <CodeBlock code={demoCommands} label="Terminal" />
        <div className="demo-values">
          <span>Endpoint <code>http://localhost:4569</code></span>
          <span>Region <code>us-east-1</code></span>
          <span>Bucket <code>demo</code></span>
          <span>Keys <code>any</code></span>
          <span>Path-style <code>on</code></span>
        </div>
        <button type="button" className="btn" onClick={onLoadDemo}>
          Fill demo connection fields
        </button>
        <p className="hint">
          The mock server is development-only; never deploy it. Demo fields replace the
          endpoint/region/bucket values but never touch saved secrets.
        </p>
      </div>

      <div className="setup-section">
        <h2>
          <span>5</span>Security model
        </h2>
        <ul className="security-list">
          <li>
            S3 keys exist only in this tab&apos;s memory. They are not written to storage,
            cookies, logs, or telemetry, and disappear on reload.
          </li>
          <li>
            Google tokens also stay in memory. Non-secret preferences (endpoint, bucket,
            client ID, drive IDs) are saved locally for convenience.
          </li>
          <li>
            All downloads stream through the browser from the bucket to the destination. The
            app never uploads files to a third-party server of its own.
          </li>
          <li>Use a private window when working on a shared machine, and disconnect when done.</li>
          <li>Browser permission checks are UX only — the S3 key decides what is actually readable.</li>
        </ul>
      </div>
    </section>
  );
}
