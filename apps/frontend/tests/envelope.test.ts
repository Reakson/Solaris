import { strict as assert } from "node:assert";
import { test } from "node:test";
import { filename, newDevice, openContent, seal, unwrap, wrap } from "../src/crypto/envelope.ts";

test("owner and recipient decrypt the same file; tampering or an unrelated key fails", async () => {
  const [owner, recipient] = await Promise.all([newDevice(), newDevice()]);
  assert.equal(owner.privateKey.extractable, false);
  const file = new File(["sample payroll"], "ប្រាក់ខែ.csv");
  const { envelope, content } = await seal(file, owner.publicKey);
  assert.notEqual(envelope.name_iv, envelope.content_iv);
  await assert.rejects(unwrap(envelope, recipient.privateKey));
  const ownerKey = await unwrap(envelope, owner.privateKey, true);
  const shared = { ...envelope, wrapped_key: await wrap(ownerKey, recipient.publicKey) };
  const key = await unwrap(shared, recipient.privateKey);
  assert.equal(await filename(shared, key), file.name);
  assert.equal(new TextDecoder().decode(await openContent(shared, key, content)), "sample payroll");
  new Uint8Array(content)[0] ^= 1;
  await assert.rejects(openContent(shared, key, content));
  await assert.rejects(unwrap({ ...shared, envelope_version: 2 }, recipient.privateKey));
});
