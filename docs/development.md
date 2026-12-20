# Solaris developer guide

Start with the [local Docker Compose setup](../README.md#run-locally). Compose builds the React client, serves it through Nginx and runs the FastAPI backend. The `init` service migrates PostgreSQL and enables versioning in MinIO before the API starts.

## Project map

| Path | Responsibility |
| --- | --- |
| [`apps/frontend/src/features/`](../apps/frontend/src/features/) | Registration, invitations, vault transfers, sharing and reports |
| [`apps/frontend/src/crypto/`](../apps/frontend/src/crypto/) | Web Crypto file format, recovery and IndexedDB device keys |
| [`apps/backend/solaris/`](../apps/backend/solaris/) | FastAPI identity, permissions, quotas, audit and signed storage requests |
| [`apps/backend/migrations/`](../apps/backend/migrations/) | Alembic database migrations |
| [`apps/backend/tests/`](../apps/backend/tests/) | API, permissions, migration and storage tests |
| [`apps/frontend/tests/`](../apps/frontend/tests/) | Web Crypto tests and Playwright browser workflows |
| [`infra/storage/`](../infra/storage/) and [`compose.yaml`](../compose.yaml) | Local services, network settings and persistent volumes |

## Run the checks

Start each of the first two command blocks in the repository root.

### Backend

Use Python 3.12 or newer in a virtual environment.

```sh
cd apps/backend
python -m pip install -e ".[test]"
python -m pytest -q
```

### Frontend

Use Node.js 22.18 or newer with npm.

```sh
cd apps/frontend
npm ci
npm test
npm run build
```

### Browser workflows

Keep the local stack and Mailpit running. From `apps/frontend`, run:

```sh
npx playwright install chromium
npx playwright test
```

The browser suite creates sample accounts and files. By default it uses `http://localhost:8080` and `http://localhost:8025`. Set `SOLARIS_URL` or `MAILPIT_URL` to override those addresses. Set `BROWSER_CHANNEL=chrome` to use an installed Chrome browser.

## Operations

- **Storage:** PostgreSQL and MinIO use separate persistent volumes. Back up the database and its [referenced object versions](architecture.md#operations) together.
- **Cleanup:** From the repository root, run `docker compose run --rm api python -m solaris.maintenance` to clear expired sessions and invitations, remove abandoned uploads older than 24 hours and retry eligible object deletions.
- **Presence:** A visible signed-in browser reports activity every 30 seconds. A member appears offline after 90 seconds without an update from any session.
- **Audit:** Preview and download events record authorization. They do not prove that someone read or saved a file.
- **Recovery:** Enabling recovery on an existing account supports up to 1,000 file grants. See the [security model](security.md#cross-browser-unlock) for the key format and trade-offs.

## Send invitations to real inboxes

Set these values in the API environment or the Compose `.env` file:

| Setting | Value |
| --- | --- |
| `PUBLIC_APP_URL` | The HTTPS address recipients can reach |
| `SMTP_HOST`, `SMTP_PORT` | Your mail provider’s host and port |
| `SMTP_SECURITY` | `starttls` or `tls`, as required by the provider |
| `SMTP_FROM` | An authorized sender address |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | Provider credentials, if required |

For Compose, run `docker compose up -d --force-recreate api` to apply the settings. A `localhost` link works only on the host computer. Remote deployments also need reachable storage URLs, secure cookies and browser CORS and CSP settings for the public origin. Keep Mailpit local.

## Temporary Cloudflare demo

The project demonstration used a local build with `S3_SAME_ORIGIN` support in `storage.py` and a `/solaris-vault` proxy in `vite.config.ts`. Check for both before following these steps. Without them, remote browsers cannot reach the local file store through the tunnel.

These steps assume a **native development stack using Vite preview** with the API on `127.0.0.1:8000`, MinIO on `127.0.0.1:9000` and bucket `solaris-vault`. The default Compose web container uses Nginx and does not load the Vite preview settings.

1. Install [cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/). In a separate terminal, run `cloudflared tunnel --url http://localhost:8080`. Keep it open and copy the generated HTTPS URL.
2. Set `PUBLIC_APP_URL` to that exact `https://…trycloudflare.com` URL in **both** the API and Vite preview environments.
3. For the API, also set `S3_PUBLIC_ENDPOINT=http://127.0.0.1:9000`, `S3_SAME_ORIGIN=true` and `COOKIE_SECURE=true`. Restart the API with these settings.
4. From `apps/frontend`, run `npm run build`, then start or restart preview with `npx vite preview --host 127.0.0.1 --port 8080 --strictPort`.
5. Open the public URL and test an upload and download with sample data. Preview allows the configured hostname and proxies signed file transfers. If using Mailpit, forward each person their own invitation link.
6. Press **Ctrl+C** in the tunnel terminal to stop public access. Restart the API and preview with their original local settings. A new Quick Tunnel gets a new URL and a separate browser key store.
