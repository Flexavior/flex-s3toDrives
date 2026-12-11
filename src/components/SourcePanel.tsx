import { useState } from 'react';
import type { Prefs, S3Config } from '../types';
import { BucketIcon, LockIcon } from './icons';

interface SourcePanelProps {
  prefs: Prefs;
  updatePrefs: (patch: Partial<Prefs>) => void;
  accessKey: string;
  secretKey: string;
  onAccessKey: (value: string) => void;
  onSecretKey: (value: string) => void;
  connecting: boolean;
  error: string;
  connection: S3Config | null;
  onConnect: () => void;
  onDisconnect: () => void;
  onOpenSetup: () => void;
}

export function SourcePanel({
  prefs,
  updatePrefs,
  accessKey,
  secretKey,
  onAccessKey,
  onSecretKey,
  connecting,
  error,
  connection,
  onConnect,
  onDisconnect,
  onOpenSetup,
}: SourcePanelProps) {
  const [showSecret, setShowSecret] = useState(false);

  return (
    <section className="card">
      <header className="card-head">
        <span className="card-icon">
          <BucketIcon />
        </span>
        <div className="card-title">
          <h2>Source</h2>
          <p>S3-compatible bucket</p>
        </div>
        {connection && <span className="badge badge-ok">Connected</span>}
      </header>

      {connection ? (
        <div className="card-body">
          <dl className="kv">
            <div>
              <dt>Endpoint</dt>
              <dd className="mono">{connection.endpoint}</dd>
            </div>
            <div>
              <dt>Bucket</dt>
              <dd className="mono">{connection.bucket}</dd>
            </div>
            <div>
              <dt>Region</dt>
              <dd className="mono">{connection.region}</dd>
            </div>
            <div>
              <dt>URL style</dt>
              <dd>{connection.pathStyle ? 'Path-style' : 'Virtual-hosted'}</dd>
            </div>
          </dl>
          <p className="hint secure-note">
            <LockIcon width={14} height={14} />
            Keys stay in this tab&apos;s memory until you disconnect or reload.
          </p>
          <button type="button" className="btn btn-ghost btn-block" onClick={onDisconnect}>
            Disconnect
          </button>
        </div>
      ) : (
        <form
          className="card-body"
          onSubmit={(event) => {
            event.preventDefault();
            onConnect();
          }}
        >
          <label className="field">
            <span>Endpoint</span>
            <input
              type="text"
              value={prefs.endpoint}
              onChange={(event) => updatePrefs({ endpoint: event.target.value })}
              placeholder="https://sgp1.digitaloceanspaces.com"
              spellCheck={false}
              autoComplete="off"
            />
            <em>Spaces: https://&lt;region&gt;.digitaloceanspaces.com</em>
          </label>

          <div className="field-row">
            <label className="field">
              <span>Region</span>
              <input
                type="text"
                value={prefs.region}
                onChange={(event) => updatePrefs({ region: event.target.value })}
                placeholder="sgp1"
                spellCheck={false}
                autoComplete="off"
              />
            </label>
            <label className="field">
              <span>Bucket</span>
              <input
                type="text"
                value={prefs.bucket}
                onChange={(event) => updatePrefs({ bucket: event.target.value })}
                placeholder="my-bucket"
                spellCheck={false}
                autoComplete="off"
              />
            </label>
          </div>

          <label className="field">
            <span>Access key</span>
            <input
              type="text"
              value={accessKey}
              onChange={(event) => onAccessKey(event.target.value)}
              placeholder="DO00…"
              spellCheck={false}
              autoComplete="off"
            />
          </label>

          <label className="field">
            <span>Secret key</span>
            <span className="input-with-action">
              <input
                type={showSecret ? 'text' : 'password'}
                value={secretKey}
                onChange={(event) => onSecretKey(event.target.value)}
                placeholder="••••••••••••"
                spellCheck={false}
                autoComplete="off"
              />
              <button
                type="button"
                className="input-action"
                onClick={() => setShowSecret((value) => !value)}
              >
                {showSecret ? 'Hide' : 'Show'}
              </button>
            </span>
          </label>

          <label className="check">
            <input
              type="checkbox"
              checked={prefs.pathStyle}
              onChange={(event) => updatePrefs({ pathStyle: event.target.checked })}
            />
            <span>
              Path-style URLs
              <em>Needed for MinIO, localhost, and most non-Spaces endpoints.</em>
            </span>
          </label>

          {error && (
            <div className="error-box" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="btn btn-primary btn-block" disabled={connecting}>
            {connecting ? (
              <>
                <span className="spinner" aria-hidden="true" /> Connecting…
              </>
            ) : (
              'Connect bucket'
            )}
          </button>

          <p className="hint secure-note">
            <LockIcon width={14} height={14} />
            Keys are never saved or logged.
            <button type="button" className="link" onClick={onOpenSetup}>
              Setup &amp; CORS
            </button>
          </p>
        </form>
      )}
    </section>
  );
}
