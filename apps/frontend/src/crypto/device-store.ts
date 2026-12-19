import { newDevice } from "./envelope";

function store(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("solaris-device", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("keys");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function enrollDevice() {
  const device = await newDevice();
  const db = await store();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("keys", "readwrite");
      tx.objectStore("keys").put(device.privateKey, device.publicKey);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Device key could not be saved."));
    });
  } finally { db.close(); }
  return device.publicKey;
}

export async function deviceKey(publicKey: string): Promise<CryptoKey | undefined> {
  const db = await store();
  try {
    return await new Promise<CryptoKey | undefined>((resolve, reject) => {
      const req = db.transaction("keys").objectStore("keys").get(publicKey);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally { db.close(); }
}
