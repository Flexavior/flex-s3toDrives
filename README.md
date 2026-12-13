# Bucket to Drives

A static, browser-only SPA by **Flexavior** that copies files from any S3-compatible bucket to **Google Drive** (Shared Drive or My Drive) or to your **local disk**.

Licensed under the [MIT License](LICENSE).

Works with DigitalOcean Spaces, AWS S3, MinIO, Backblaze B2, Cloudflare R2, and other S3-compatible services. There is no backend: the tab talks directly to the bucket and to Google, so credentials never leave the browser's memory.

## Features

- Browse buckets with breadcrumbs, filtering, multi-select, and pagination
- Select a folder and expand it recursively into the exact file list before transfer
- Two destinations:
  - **Google Drive** via browser OAuth (Google Identity Services), resumable uploads, optional Shared Drive and folder structure preservation
  - **Local disk** via the File System Access API (streams chunks straight to disk); falls back to browser downloads where the API is unavailable
- Streaming transfers — files are not buffered in memory (downloads fallback excluded)
- Queue engine with 1–5 parallel jobs, per-file progress and speed, cancel, retry, and clear-finished
- Built-in **Setup & help** tab that generates the bucket CORS rule for your origin, AWS CLI commands, and Google OAuth steps
- Bundled mock S3 server for a fully working local demo

## Requirements

- Node.js **>= 20.19** (only for development and building; the deployed app is static)
- A bucket whose CORS policy allows your app origin (the Setup tab generates it)
- For Drive uploads: a Google OAuth **Web application** Client ID with your app origin authorized

### Browser and OS support

| Capability | Windows | macOS | Linux | Mobile (Android / iOS) |
| ---------- | ------- | ----- | ----- | ---------------------- |
| Browse, Drive transfer, browser downloads fallback | Any modern browser | Any modern browser | Any modern browser | Any modern browser |
| **Folder on disk** (streams directly to a chosen folder) | Chrome, Edge, Brave, Opera | Chrome, Edge, Brave, Opera (not Safari) | Chrome, Edge, Brave, Opera | Not available |

Folder writing uses the File System Access API (`showDirectoryPicker`, Chrome 86+). Safari on macOS/iOS, Firefox, and Chrome for Android do not implement it — the app disables folder mode there and explains why in the Destination panel; Browser downloads still work. Every platform needs a secure origin (`http://localhost` or HTTPS) for request signing.

- Written paths are sanitized for all platforms: Windows-illegal characters (`<>:"/\|?*`), trailing dots/spaces, and reserved device names are rewritten, and paths use `/` segments that map cleanly on macOS and Linux.
- On case-insensitive filesystems (Windows, default macOS), two bucket keys that differ only in case map to the same file — the later one overwrites the earlier one.

## Quick start

```bash
npm install
npm run dev
```

Open the printed URL (Vite default `http://localhost:5173`).

### Demo bucket

A mock S3 server with sample files is included:

```bash
npm run mock:s3   # serves http://localhost:4569, bucket "demo"
```

Then connect with:

| Field     | Value                      |
| --------- | -------------------------- |
| Endpoint  | `http://localhost:4569`    |
| Region    | `us-east-1`                |
| Bucket    | `demo`                     |
| Access key| any value                  |
| Secret key| any value                  |
| Path-style URLs | **checked**          |

Or click **Fill demo connection fields** in the Setup & help tab.

## Production build and local service

```bash
npm run build     # type-check + bundle into dist/
npm start         # builds, then serves dist/ on http://localhost:4173
```

`npm start` is `npm run build && vite preview --host --port 4173`, so a single command always serves the current source. For a pre-built artifact without rebuilding, use `npm run preview`.

## Deploy

The app is fully static — deploy the contents of `dist/` and you are done. There is no server runtime, database, or environment variable.

| Host | Build command | Publish directory |
| ---- | ------------- | ----------------- |
| Netlify | `npm run build` | `dist` |
| Vercel | `npm run build` (or framework preset Vite) | `dist` |
| Cloudflare Pages | `npm run build` | `dist` |
| GitHub Pages | `npm run build` | `dist` |
| Any static server / nginx / S3 | `npm run build` | copy `dist/` |

Notes:

- Only an HTTPS origin (or `http://localhost`) can use the Google OAuth popup in production; register that exact origin in Google Cloud.
- Request signing uses Web Crypto, which browsers expose only on secure origins. A plain-HTTP LAN preview such as `http://192.168.x.x:4173` cannot connect to the bucket — use `http://localhost` or HTTPS.
- Hosting under a subpath (e.g. GitHub Pages project sites) requires setting `base` in `vite.config.ts`, for example `base: '/bucket-bridge/'`.
- The app has a single route, so no SPA rewrite rules are needed.

After deploying, add the new origin to:

1. The bucket CORS rule (Setup & help tab generates the XML with your origin).
2. The OAuth Client ID's **Authorized JavaScript origins**.

## Configure the bucket (CORS)

Browsers need CORS to list and download objects. In bucket settings, apply the XML shown in the app's **Setup & help** tab. Template:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<CORSConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
  <CORSRule>
    <AllowedOrigin>https://YOUR-APP-ORIGIN</AllowedOrigin>
    <AllowedOrigin>http://localhost:5173</AllowedOrigin>
    <AllowedMethod>GET</AllowedMethod>
    <AllowedMethod>HEAD</AllowedMethod>
    <AllowedHeader>*</AllowedHeader>
    <ExposeHeader>ETag</ExposeHeader>
    <ExposeHeader>Content-Length</ExposeHeader>
    <ExposeHeader>Content-Range</ExposeHeader>
    <ExposeHeader>Accept-Ranges</ExposeHeader>
    <MaxAgeSeconds>3600</MaxAgeSeconds>
  </CORSRule>
</CORSConfiguration>
```

For DigitalOcean Spaces, apply it with the AWS CLI (the exact command is generated in the Setup tab):

```bash
aws s3api put-bucket-cors \
  --bucket YOUR_BUCKET \
  --cors-configuration file://cors.json \
  --endpoint-url https://sgp1.digitaloceanspaces.com \
  --region sgp1
```

## Configure Google Drive

1. Create or select a project in Google Cloud Console.
2. Enable the **Google Drive API**.
3. Configure the OAuth consent screen. For testing, add your own account as a test user.
4. Create an **OAuth Client ID** of type **Web application** and add authorized JavaScript origins:
   - `http://localhost:5173` (and `http://localhost:4173` if using `npm start`)
   - your deployed HTTPS origin
5. Paste the Client ID into **Destination → Google Drive** and sign in.
6. Optional: enter a **Shared Drive ID** (uploads use `supportsAllDrives`) and a destination **Folder ID** (blank targets the Drive root). Leave both blank for My Drive.

The app requests the `https://www.googleapis.com/auth/drive` scope because Shared Drive uploads require it.

## Security model

- S3 access/secret keys live only in React state in the current tab. They are never written to storage, logged, or sent anywhere except the bucket.
- The Drive access token also lives only in tab memory and expires in about an hour; sign in again to refresh.
- The only persisted state is non-secret preferences (endpoint, region, bucket, path style, OAuth Client ID, Drive/folder IDs, preserve-structure) under `localStorage` key `bucket-bridge:prefs:v1`.
- No analytics, telemetry, or keystroke capture exists in the app.
- Use a least-privilege Spaces key (read-only list/get) where possible, and avoid using shared or public machines.

## Scripts

| Script | Purpose |
| ------ | ------- |
| `npm run dev` | Vite dev server with HMR |
| `npm run build` | Type-check and build `dist/` |
| `npm start` | Build and serve `dist/` on port 4173 |
| `npm run preview` | Serve an existing build (Vite default 4173) |
| `npm run lint` | oxlint |
| `npm run mock:s3` | Local mock S3 bucket on port 4569 (override with `PORT`) |

## Project structure

```
src/
  lib/        s3.ts, drive.ts, local.ts, transfer.ts, prefs.ts
  components/ SourcePanel, DestinationPanel, Browser, TransferDrawer,
              ConfirmTransferModal, SetupTab, icons
  App.tsx     app state and orchestration
tools/
  mock-s3.mjs local CORS-enabled mock bucket for demos and testing
```

## Troubleshooting

| Symptom | Fix |
| ------- | --- |
| `Cannot read properties of undefined (reading 'importKey')` | The page is not a secure context. Open the app at `http://localhost` or over HTTPS — Web Crypto is unavailable on plain-HTTP LAN addresses |
| `Failed to fetch` connecting | Check the endpoint URL, the bucket's CORS rule, and whether the endpoint is HTTPS |
| `403 SignatureDoesNotMatch` | Re-enter keys; check region; toggle **Path-style URLs** |
| `301` / redirect errors | Endpoint or region does not match the bucket's region |
| Drive `403 insufficientFilePermissions` | The account needs edit access to the target Shared Drive folder |
| Chrome asks to allow multiple downloads | Expected in Browser downloads mode — allow it once. For large batches use **Folder on disk** (desktop Chrome/Edge) |
| Folder on disk disabled | Read the note above the option: it needs desktop Chrome or Edge, a secure page (`http://localhost` or HTTPS), and a normal browser tab rather than an embedded preview iframe |
| Completed downloads open in new tabs | The app warns before multi-file browser downloads and runs them **one at a time**; browsers may still open JPEGs/PDFs in tabs. For bulk transfers use **Folder on disk** (desktop Chrome/Edge) |
