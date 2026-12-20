import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

async function enroll(page: Page, email: string, easy = true) {
  await page.goto("/");
  await page.getByRole("button", { name: "Create organization" }).click();
  await page.getByLabel("Organization name").fill("Solaris test workspace");
  await page.getByLabel("Username", {exact: true}).fill("Workspace owner");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password").fill("Browser test passphrase");
  if (!easy) await page.getByLabel("Unlock my files when I sign in").uncheck();
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("heading", { name: "Encrypted vault" })).toBeVisible();
}

async function setupRecovery(page: Page, replace = false) {
  await page.getByRole("button", { name: replace ? "Replace code" : "Use a recovery code instead" }).click();
  const code = await page.locator(".recovery code").innerText();
  await page.getByLabel("I saved my recovery code").check();
  await page.getByRole("button", { name: replace ? "Confirm replacement" : "Enable recovery" }).click();
  await expect(page.getByRole("button", { name: "Replace code" })).toBeVisible({ timeout: 15000 });
  return code;
}

for (const easy of [true, false]) {
  test(`sign-in opens files in another browser for ${easy ? "new" : "upgraded"} accounts`, async ({ browser, page, baseURL }) => {
    const email = `easy-${randomUUID()}@example.org`;
    const password = "Browser test passphrase";
    const requests: string[] = [];
    if (easy) page.on("request", r => requests.push(r.postData() ?? ""));
    await enroll(page, email, easy);
    await page.getByLabel("Upload file").setInputFiles({
      name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("My original file"),
    });
    await expect(page.getByText("notes.txt")).toBeVisible();
    if (!easy) {
      await page.getByRole("button", {name:"Enable easy sign-in"}).click();
      await page.getByLabel("Current password").fill("Not my password");
      await page.getByRole("button", {name:"Confirm"}).click();
      await expect(page.getByRole("alert")).toContainText("Check your current password");
      await page.getByLabel("Current password").fill(password);
      await page.getByRole("button", {name:"Confirm"}).click();
      await expect(page.getByLabel("Current password")).toHaveCount(0, {timeout: 15000});
      await expect(page.getByText("notes.txt")).toBeVisible();
    }
    const second = await browser.newPage({baseURL});
    try {
      second.on("request", r => requests.push(r.postData() ?? ""));
      await second.goto("/#signin");
      await second.getByLabel("Email", {exact:true}).fill(email);
      await second.getByLabel("Password").fill(password);
      await second.getByRole("button", {name:"Sign in"}).click();
      await second.getByRole("button", {name:"Preview", exact:true}).click({timeout:15000});
      await expect(second.locator("pre")).toHaveText("My original file");
      expect(requests.some(body => body.includes(password))).toBe(false);
    } finally { await second.close(); }
  });
}

test("recover existing and new files in a fresh browser without replacing the original device", async ({ browser, page, baseURL }) => {
  const email = `backup-${randomUUID()}@example.org`;
  await enroll(page, email, false);
  const upload = async (target: Page, name: string) => {
    await target.getByLabel("Upload file").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(name) });
    await expect(target.getByText(name, { exact: true })).toBeVisible();
  };
  await upload(page, "before.txt");
  const original = (await (await page.request.get("/api/me")).json()).public_key;
  const requests: string[] = [];
  page.on("request", r => requests.push(r.url(), r.postData() ?? ""));
  const code = await setupRecovery(page);
  expect(requests.some(body => body.includes(code) || body.includes(code.replaceAll("-", "").toLowerCase()))).toBe(false);
  expect((await (await page.request.get("/api/me")).json()).public_key).toBe(original);
  await upload(page, "after.txt");
  const other = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  try {
    const second = await other.newPage();
    await second.goto("/#signin");
    await second.getByLabel("Email", { exact: true }).fill(email);
    await second.getByLabel("Password").fill("Browser test passphrase");
    await second.getByRole("button", { name: "Sign in" }).click();
    const restore = async (value: string) => {
      await second.getByLabel("Recovery code", { exact: true }).fill(value);
      await second.getByRole("button", { name: "Restore vault" }).click();
    };
    await expect(second.getByText("Locked file")).toHaveCount(2);
    await restore("0".repeat(64));
    await expect(second.getByRole("alert")).toContainText("could not unlock");
    await expect(second.getByText("Locked file")).toHaveCount(2);
    await restore(code);
    await expect(second.getByText("before.txt")).toBeVisible();
    await second.reload();
    await expect(second.getByText("after.txt")).toBeVisible();
    await second.locator("article").filter({ hasText: "before.txt" }).getByRole("button", {name:"Preview"}).click();
    await expect(second.locator("pre")).toHaveText("before.txt");
    await upload(second, "restored.txt");
    await page.reload();
    await expect(page.getByText("restored.txt")).toBeVisible();
    const replacement = await setupRecovery(page, true);
    await second.reload();
    await restore(code);
    await expect(second.getByRole("alert")).toContainText("could not unlock");
    await restore(replacement);
    await expect(second.getByText("restored.txt")).toBeVisible();
  } finally { await other.close(); }
});

test("email invitation, admin approval, preview, download and revocation", async ({ browser, page, baseURL, request }) => {
  const id = randomUUID();
  const readerEmail = `reader-${id}@example.org`;
  await enroll(page, `owner-${id}@example.org`);
  await page.getByRole("link", {name:"Invite a teammate"}).click();
  await expect(page.getByLabel("Teammate email")).toBeInViewport();
  await page.getByLabel("Teammate email").fill(readerEmail);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(`Invitation sent to ${readerEmail}.`, {exact: false})).toBeVisible();
  const inbox = process.env.MAILPIT_URL ?? "http://localhost:8025";
  const results = await (await request.get(`${inbox}/api/v1/search`, { params: { query: `to:${readerEmail}` } })).json();
  const email = await (await request.get(`${inbox}/api/v1/message/${results.messages[0].ID}`)).json();
  const link = email.Text.match(/https?:\/\/\S+\/#invite=[\w-]+/)[0];
  const other = await browser.newContext({ baseURL });
  try {
    const reader = await other.newPage();
    await reader.goto(link);
    await reader.getByRole("button", {name: "Request access"}).click();
    await expect(reader.getByText("Waiting for approval")).toBeVisible();
    await page.getByRole("button", {name: "Refresh monitor"}).click();
    await page.getByRole("button", {name: "Approve", exact:true}).click();
    await reader.getByLabel("Username", {exact:true}).fill("Invited reader");
    await reader.getByLabel("Password").fill("Browser test passphrase");
    await reader.getByLabel("Unlock my files when I sign in").uncheck();
    await reader.getByRole("button", {name: "Join workspace"}).click();
    await expect(reader.getByRole("heading", {name:"Encrypted vault"})).toBeVisible();
    await expect(reader.getByLabel("Upload file")).toHaveCount(0);
    await page.getByRole("button", {name:"Refresh monitor"}).click();
    await page.getByRole("button", {name:`Edit role for ${readerEmail}`}).click();
    await page.getByLabel("Workspace role").selectOption("editor");
    await page.getByRole("button", {name:"Save role"}).click();
    await expect(page.getByText("Member role updated.")).toBeVisible();
    await reader.reload();
    await expect(reader.getByLabel("Upload file")).toBeVisible();
    const recoveryCode = await setupRecovery(reader);
    await page.getByRole("link", {name:"File vault"}).click();
    const name = "sample-payroll.csv";
    const contents = "name,amount\nsample,100";
    await page.getByLabel("Upload file").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(contents) });
    await expect(page.getByText(name, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Access", exact: true }).click();
    await page.getByRole("button", { name: "Grant access" }).click();
    await expect(page.getByRole("button", { name: "Revoke" })).toBeVisible();
    await reader.reload(); // Reads the persisted private key from IndexedDB.
    await expect(reader.getByText(name, { exact: true })).toBeVisible();
    await reader.getByRole("button", {name:"Preview", exact:true}).click();
    await expect(reader.locator("pre")).toHaveText(contents);
    const result = reader.waitForEvent("download");
    await reader.getByRole("button", { name: "Download" }).click();
    const downloaded = await result;
    expect(downloaded.suggestedFilename()).toBe(name);
    expect(await readFile((await downloaded.path())!, "utf8")).toBe(contents);
    // Simulate a lost browser profile in this isolated test context.
    await reader.evaluate(() => new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase("solaris-device");
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    }));
    await reader.reload();
    await reader.getByLabel("Recovery code", {exact:true}).fill(recoveryCode);
    await reader.getByRole("button", {name:"Restore vault"}).click();
    await reader.getByRole("button", {name:"Preview", exact:true}).click();
    await expect(reader.locator("pre")).toHaveText(contents);
    await page.getByRole("link", {name:"Team & access"}).click();
    await page.getByRole("button", {name: "Refresh monitor"}).click();
    await expect(page.getByText("Invited reader", {exact:true})).toBeVisible();
    await expect(page.getByText("Requested a file preview")).toHaveCount(2);
    await expect(page.getByText("Requested a download")).toBeVisible();
    async function assignRole(role: "auditor" | "editor" | "admin") {
      await page.getByRole("button", {name:`Edit role for ${readerEmail}`}).click();
      await page.getByLabel("Workspace role").selectOption(role);
      await page.getByRole("button", {name:"Save role"}).click();
      await expect(page.getByText("Member role updated.")).toBeVisible();
      await expect(page.locator(".roster li").filter({hasText:readerEmail}).locator(".role-chip")).toHaveText(role);
      await reader.reload();
    }
    await assignRole("auditor");
    await expect(reader.getByRole("heading", {name:"Security report"})).toBeVisible();
    await expect(reader.getByRole("link", {name:"File vault"})).toHaveCount(0);
    await expect(reader.getByRole("link", {name:"Team & access"})).toHaveCount(0);
    await expect(reader.getByText("Requested a download")).toBeVisible();
    await assignRole("editor");
    await expect(reader.getByText(name, {exact:true})).toBeVisible();
    await page.getByRole("link", {name:"File vault"}).click();
    await page.getByRole("button", {name:"Access",exact:true}).click();
    await page.getByRole("button", { name: "Revoke" }).click();
    await expect(page.getByRole("button", { name: "Grant access" })).toBeVisible();
    await reader.reload();
    await expect(reader.getByRole("heading", { name: "Your vault is empty" })).toBeVisible();
    page.once("dialog", dialog => dialog.dismiss());
    await page.getByRole("button", {name:"Delete", exact:true}).click();
    await expect(page.getByText(name, {exact:true})).toBeVisible();
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", {name:"Delete", exact:true}).click();
    await expect(page.getByRole("heading", { name: "Your vault is empty" })).toBeVisible();
    await page.getByRole("link", {name:"Team & access"}).click();
    await assignRole("admin");
    await page.getByRole("button", {name:"Transfer ownership"}).click();
    await page.getByLabel("New owner").selectOption({ label: readerEmail });
    await page.getByLabel("Your password").fill("Browser test passphrase");
    await page.getByRole("button", {name:"Confirm transfer"}).click();
    await expect(page.getByText("Ownership transferred. You are now an Admin.")).toBeVisible();
    await expect(page.getByRole("button", {name:"Delete organization"})).toHaveCount(0);
    await reader.reload();
    await reader.getByRole("link", {name:"Team & access"}).click();
    await reader.getByRole("button", {name:"Delete organization"}).click();
    await reader.getByLabel("Type Solaris test workspace to confirm").fill("Solaris test workspace");
    await reader.getByLabel("Your password").fill("Browser test passphrase");
    await reader.getByRole("button", {name:"Permanently delete organization"}).click();
    await expect(reader.getByRole("button", {name:"Create organization"})).toBeVisible();
  } finally { await other.close(); }
});
