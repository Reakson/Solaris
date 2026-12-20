# Solaris

Solaris is an encrypted file vault for small teams. Your browser encrypts each file and its name before upload. You choose who can open it, and you can stop future downloads without deleting the file.

**Got an invitation?** Open the link, choose **Request access**, then wait for an Owner or Admin to approve you. Return to the same link, enter a username and password, and choose **Join workspace**. You don’t need to install anything. Invitation links expire after 24 hours.

[Run locally](#run-locally) · [Try file sharing](#try-file-sharing) · [Compare roles](#workspace-roles) · [Open files on another device](#open-files-on-another-device) · [Troubleshooting](#troubleshooting)

![Solaris File vault showing a sample CSV shared with one teammate and the Revoke button](docs/solaris-vault.png)

## Run locally

This pilot is designed for **sample data**. You need [Git](https://git-scm.com/downloads), [Docker with Compose v2](https://docs.docker.com/compose/install/), and a recent browser. Start Docker before running the commands below.

### 1. Get the project

```sh
git clone https://github.com/Reakson/Solaris.git
cd Solaris
```

Already have a copy? Open a terminal in the folder containing `compose.yaml` and continue below.

### 2. Create your local settings

Run the command for your system **once**. If you already have a `.env` file, keep it.

**Windows PowerShell**

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

**macOS or Linux**

```sh
cp -n .env.example .env
```

### 3. Start Solaris

```sh
docker compose up --build -d
```

The first build can take several minutes. Open **[http://localhost:8080](http://localhost:8080)**. You should see **Create organization** and **Accept invitation**.

| Local address | What it opens |
| --- | --- |
| [localhost:8080](http://localhost:8080) | Solaris — create a workspace, sign in and manage files |
| [localhost:8025](http://localhost:8025) | Mailpit — read invitation emails sent by the local demo |
| [localhost:8080/api/health](http://localhost:8080/api/health) | API health check — expect `{"status":"ok"}` |

To pause the demo, run `docker compose stop`. To resume it with your accounts and files, run `docker compose start`.

## Try file sharing

Use **two separate browser profiles** on the same computer, such as Chrome and Firefox. Two tabs in one profile share a sign-in. You can use the example addresses below without creating real email accounts.

### Create a team

1. **Owner:** In the first browser, choose **Create organization**. Enter `Lotus Studio`, `Dara`, `dara@example.org` and a unique password of at least 12 characters. Leave **Unlock my files when I sign in on other devices** checked and select **Create workspace**.
2. **Owner:** Open **Team & access**, enter `sokha@example.org` and choose **Send invitation**.
3. **Teammate:** In the second browser, open [Mailpit](http://localhost:8025). Open Sokha’s invitation, follow the link and select **Request access**.
4. **Owner:** Under **Team & access → Join requests**, choose **Approve**. If the request is missing, select **Refresh monitor**.
5. **Teammate:** Return to the invitation page, set a username and password, and select **Join workspace**. You’ll join as a **Reader** with an empty vault.

### Share a file and revoke access

1. **Owner:** Go to **File vault → Upload a file**. Pick a small text file, such as `notes.txt`. It starts private.
2. **Owner:** Select **Access** beside the file, then **Grant access** next to `sokha@example.org`.
3. **Reader:** Refresh **File vault**. The file should say **Shared with you**. Try **Preview** and **Download**.
4. **Owner:** Select **Access → Revoke**. When the Reader refreshes, the file disappears. Open **Security report** to see the grant, preview, download and revocation.

**Revoke** stops new download links for one person. A link already issued can work for up to 60 seconds. **Delete** asks you to confirm the filename and removes the file from everyone’s vault. Neither action erases copies someone already downloaded.

## Workspace roles

**A role controls what you can do. Sharing controls which files you can open.** Even the Owner and Admins need someone to share a teammate’s private file with them.

| Role | What you can do |
| --- | --- |
| **Owner** | Everything an Admin can do, plus appoint or demote Admins, transfer ownership and delete the organization. |
| **Admin** | Everything an Editor can do, plus invite and approve teammates, assign non-admin roles and review activity. |
| **Editor** | Upload files, share or delete your own files, and open files shared with you. |
| **Reader** | Preview and download files shared with you. This is the starting role for invited teammates. |
| **Auditor** | Review activity and the 30-day security report. Vault access is suspended, including access to previously shared files. |

To change a role, open **Team & access → Member directory → Edit role**, choose a role and select **Save role**.

<details>
<summary>Transfer ownership or delete an organization</summary>

Only the Owner can use **Team & access → Organization ownership**. Both actions require the Owner’s password.

- **Transfer ownership:** Choose a current Admin. The previous Owner becomes an Admin. Individual files keep their original owners.
- **Delete organization:** Type the exact organization name to confirm. This permanently removes the workspace, its accounts, invitations, files and activity history.

</details>

## Open files on another device

**With the default settings, sign in with your email and password.** Your files unlock automatically. Use a strong, unique password because anyone who knows it can also open your vault.

- **Older account or browser-only setup:** In the original browser where your files open, choose **File vault → Enable easy sign-in** and confirm your password once. This replaces any previous recovery code.
- **Prefer a separate code?** Uncheck password unlock at signup. In the original vault, select **Use a recovery code instead**, save the code somewhere safe and select **Enable recovery**. On another browser, sign in, enter the code and select **Restore vault**. You can replace a lost code in the original browser.

Before clearing browser data, verify that your files open in a second browser. Without the original browser key or a working backup, a password alone cannot restore older files.

## Troubleshooting

| Problem | What to try |
| --- | --- |
| The site won’t open or returns an error | Check `docker compose ps -a` and `docker compose logs init api web`. The `init` service should exit with code `0`. Check that ports `8080`, `8025` and `9000` are free before startup. |
| The invitation never arrived in Gmail | Local invitations go to [Mailpit](http://localhost:8025). For a remote demo, ask the host to forward your personal link. |
| An email address is already registered | Sign in or use another sample address, such as `reader2@example.org`. Each address can belong to only one account. |
| I joined but can’t see a file | Ask the file owner to grant you access, then refresh. Joining a team alone doesn’t share its files. |
| Upload or preview is missing | Only Owners, Admins and Editors can upload, up to 25 MiB per file. Preview supports `.txt`, `.md`, `.csv`, `.json` and `.log` files up to 1 MiB. |
| My old vault is locked | Try the original browser profile and exact site address. `localhost`, `127.0.0.1` and a temporary tunnel URL each have separate browser storage. |

## Learn more

- [Project report (PDF)](docs/Solaris-Project-Report.pdf) — illustrated walkthrough, design, implementation and test results.
- [Architecture](docs/architecture.md) — data flow, permission matrix, storage and operations.
- [Security model](docs/security.md) — AES-256-GCM, RSA-OAEP, password recovery and limitations.
- [Developer guide](docs/development.md) — source map, tests, maintenance, email delivery and Cloudflare demos.
