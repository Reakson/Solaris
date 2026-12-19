import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

async function enroll(page: Page, email: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Create organization" }).click();
  await page.getByLabel("Organization name").fill("Solaris test workspace");
  await page.getByLabel("Username", {exact: true}).fill("Workspace owner");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password").fill("Browser test passphrase");
  await page.getByRole("button", { name: "Enroll this device" }).click();
  await expect(page.getByRole("heading", { name: "Encrypted vault" })).toBeVisible();
}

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
    await reader.getByRole("button", {name: "Enroll this device"}).click();
    await expect(reader.getByRole("heading", {name:"Encrypted vault"})).toBeVisible();
    await expect(reader.getByLabel("Upload file")).toHaveCount(0);
    await page.getByRole("button", {name:"Refresh monitor"}).click();
    await page.getByRole("button", {name:`Edit role for ${readerEmail}`}).click();
    await page.getByLabel("Workspace role").selectOption("editor");
    await page.getByRole("button", {name:"Save role"}).click();
    await expect(page.getByText("Member role updated.")).toBeVisible();
    await reader.reload();
    await expect(reader.getByLabel("Upload file")).toBeVisible();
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
    await page.getByRole("link", {name:"Team & access"}).click();
    await page.getByRole("button", {name: "Refresh monitor"}).click();
    await expect(page.getByText("Invited reader", {exact:true})).toBeVisible();
    await expect(page.getByText("Requested a file preview")).toBeVisible();
    await expect(page.getByText("Requested a download")).toBeVisible();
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
  } finally { await other.close(); }
});
