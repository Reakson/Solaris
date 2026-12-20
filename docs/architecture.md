# Architecture

The React client and FastAPI service are independent deployments. Nginx serves the built client and proxies `/api/` to FastAPI on the same origin. API workers share PostgreSQL, including sessions and grants; they need no sticky sessions. File bytes travel directly between the browser and private S3-compatible storage.

## Request flow

1. The organization creator becomes Owner and enrolls an RSA public key. Invitations bind a new member to an email and organization. After approval and enrollment, the member starts as Reader; the Owner and Admins assign roles in the dashboard. Only token digests are stored. Invitations expire after 24 hours; sessions after 12 hours.
2. The browser generates a fresh AES key and encrypts the file and name. `POST /api/files` reserves ciphertext bytes (default organization limit: 1 GiB, configurable via `ORG_QUOTA_BYTES`), records the owner's wrapped key, and returns a five-minute signed POST form constrained to one key and one object size. Reservations serialize on the organization's database row.
3. After sending the ciphertext, the owner calls `/complete`. The API checks storage metadata and pins the immutable object version. A retry is safe; incomplete uploads are hidden. The client caps plaintext at 25 MiB because this format operates on a whole file in memory.
4. An owner sharing an existing file unwraps its AES key locally and wraps it for the selected member's public key. The API validates ownership and organization membership, then commits the grant and audit entry together.
5. The list endpoint returns only completed files with a grant for the authenticated member, in pages of 50. To download, the client requests a short-lived URL for the pinned version and authenticates the ciphertext locally. A download audit event records **authorization**, not proof the file was read.
6. Password unlock adds a secondary public key and an encrypted backup at enrollment. Sign-in derives a separate wrapping key locally and opens this backup on a new browser. Users can opt out and use an independent recovery code instead. For existing accounts, the original browser proves possession of its enrolled key and supplies a secondary wrap for every existing grant, including pending uploads. The API applies the backup and wraps atomically. New uploads and shares check the recipient's current recovery key under a row lock; stale clients must refresh. Revocation deletes both wraps in the same grant.

## Permissions

| Operation | Reader | Editor | Admin | Owner | Auditor |
| --- | --- | --- | --- | --- | --- |
| List organization members and public keys | Yes | Yes | Yes | Yes | No |
| List and download files | Granted | Granted | Granted | Granted | No |
| Upload | No | Yes | Yes | Yes | No |
| Share, revoke or delete | No | Own files | Own files | Own files | No |
| Invite, approve and assign non-admin roles | No | No | Yes | Yes | No |
| View activity and 30-day security report | No | No | Yes | Yes | Yes |
| Appoint/demote Admins, transfer ownership, delete organization | No | No | No | Yes | No |

Migration 0008 promotes the earliest enrolled current Admin in each legacy organization. A partial unique index allows at most one Owner. Role edits and password-confirmed ownership transfers serialize on the organization row. Transfers swap roles in one transaction without moving file ownership. Auditor access suspends grants without erasing them; revocation still removes a grant. Existing downloads and already-issued links retain the usual limits.

Organization deletion verifies the Owner's credential and exact organization name, removes sessions and tenant data in one transaction, and queues versioned object cleanup for the existing maintenance job. A background purge also runs immediately after commit.

The backend checks permissions on requests. Composite foreign keys prevent cross-organization owners and grants. The pilot has no multi-organization identity, external sharing, administrative override for file decryption, or primary device rotation.

## Operations

- Run migrations once per deployment (`alembic upgrade head`). Compose runs them in the `init` service and enables bucket versioning before starting the API.
- A pending file reserves quota immediately. Run `python -m solaris.maintenance` periodically to reclaim stale reservations. It locks and processes one abandoned file at a time; it never deletes a completed file. The quota measures logical ciphertext bytes, not storage provider billing (e.g., replayed POSTs can create extra versions).
- Preserve the **database and the exact referenced object versions** together when backing up. A lifecycle rule that purges noncurrent versions indiscriminately can destroy live files. Server backups cannot restore a lost recipient device key.
- Owner-confirmed deletion atomically removes the file record and its grants, releases its logical quota, and records an audit event. The API then purges object versions. Maintenance retries deferred cleanup and checks for late uploads after signed upload forms expire; backups and previously downloaded copies are unaffected.
- For hosted S3, configure the internal and browser-reachable endpoints, signing region, bucket CORS, TLS, and least-privilege credentials. Limit bucket initialization and cleanup permissions to operator jobs. The root credentials and HTTP cookie setting in Compose are for loopback development.
- Scale API replicas separately from object storage. Introduce multipart/resumable transfers only with a separately versioned encryption format. Existing v1 envelopes must remain readable.
