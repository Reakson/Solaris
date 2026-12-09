# Solaris

An encrypted data vault and secure file-sharing platform for small organizations, powered by hybrid cryptography and role-based access control.

Solaris is a local pilot of an encrypted organization vault. An owner can upload a file, grant access to a teammate's enrolled browser, and revoke future downloads. File contents and filenames are encrypted before leaving the browser. This version is intended for evaluation with sample data.

## Run the complete application

From the repository root on a machine with Docker Compose v2:

```powershell
Copy-Item .env.example .env
docker compose up --build -d
```

On Linux/macOS use `cp .env.example .env`. Open **http://localhost:8080**. Use that exact origin: Web Crypto and the device key store are tied to the browser origin, and the local storage service allows it. The first build compiles the pinned MinIO release and can take several minutes. `docker compose logs init api web` shows migration, API, and web startup status. The database and ciphertext persist in separate named volumes.

### Try the sharing workflow

1. Choose **Create organization**, enter an organization name, username, email, and password of at least 12 characters. This enrolls the browser and creates an admin account.
2. Under **Team & access**, enter a teammate's email and click **Send invitation**. The default local SMTP server, Mailpit, captures the message at **http://localhost:8025** instead of sending it to an external inbox.
3. In a **second persistent browser profile**, open the emailed link and select **Request access**. The admin can **Approve** or **Deny** it under **Join requests**. Once approved, the invitation page lets the recipient choose their username and password and enroll. They can reopen the same email link to check status until it expires.
4. New teammates join as Readers. To change permissions after enrollment, open **Team & access → Member directory → Edit role**, choose Reader, Editor, or Admin, then **Save role**. An admin cannot edit their own role. In **File vault**, upload a sample file, choose **Access**, and grant the recipient access. In the recipient profile, refresh the vault and download it.
5. Revoke access from the owner profile. Refresh the recipient vault; the file disappears and new download requests are denied. An already-issued link remains valid for up to 60 seconds, and previously downloaded copies remain readable.
6. To remove your own file from the vault for everyone, select **Delete** and confirm the filename. Only an admin or editor who owns the file can do this. Deletion is recorded in the activity feed.

**Team overview** shows the member count, usernames, roles and presence. A visible signed-in browser sends a heartbeat every 30 seconds; after 90 seconds without one its member appears offline unless another session is active. The activity feed distinguishes authorized downloads from in-app text preview requests (`.txt`, `.md`, `.csv`, `.json`, `.log`, up to 1 MiB). Neither event proves a person read or saved a file.

### Deliver to real inboxes

Configure the API environment (or Compose `.env`) with a reachable HTTPS `PUBLIC_APP_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURITY` (`starttls` or `tls`), `SMTP_FROM` (an authorized sender), and the provider's `SMTP_USERNAME` / `SMTP_PASSWORD` if required. Recreate the API container after changing its environment. `localhost` invitation URLs work only on the host computer. For remote use, the application, storage URLs and browser CORS/CSP must also be deployed for the public origin. Keep the development inbox loopback-only.

**There is one organization and one enrolled browser per account.** There is no device recovery in this version. Losing the browser profile or clearing site data permanently loses that device's ability to decrypt files. Signing in again does not recreate its private key.

## Project map

| Path | Responsibility |
| --- | --- |
| `apps/frontend/src/features/` | Sign-in and enrollment, organization invitations, vault transfers, sharing, audit UI |
| `apps/frontend/src/crypto/` | Web Crypto envelope format and IndexedDB device key store |
| `apps/backend/solaris/` | FastAPI identity, authorization, metadata, quotas, audit, direct storage signing |
| `apps/backend/migrations/` | Alembic migrations for PostgreSQL |
| `apps/backend/tests/` | API, authorization, migration, and storage integration tests |
| `apps/frontend/tests/` | Web Crypto tests and a two-browser Playwright workflow |
| `infra/storage/`, `compose.yaml` | Local versioned object storage, PostgreSQL, API and same-origin web entry point |
| `docs/architecture.md` | Data flow, role matrix, scaling, and operations |
| `docs/security.md` | Encryption format, trust model, limitations, and production gaps |

## Development checks

Backend (Python 3.12+, preferably in a virtual environment):

```powershell
cd apps/backend
python -m pip install -e ".[test]"
python -m pytest -q
```

Frontend (Node 22.18+):

```powershell
cd apps/frontend
npm ci
npm test
npm run build
```

With the Compose stack running, from `apps/frontend`:

```powershell
npx playwright install chromium
npx playwright test
```

The browser test creates new sample accounts and files. Set `SOLARIS_URL` to test a different local origin or `BROWSER_CHANNEL=chrome` to use installed Chrome.

Use `docker compose stop` to stop the stack without removing data. For an existing stack, `docker compose run --rm api python -m solaris.maintenance` cleans expired sessions, invitations, abandoned uploads older than 24 hours, and any residual object versions for deleted files.
