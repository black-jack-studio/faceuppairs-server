import { requireOptionalNativeModule } from "expo";

interface PairsICloudNative {
  isAvailable(): boolean;
  get(key: string, timeoutMs: number): Promise<string | null>;
  set(key: string, value: string): void;
  remove(key: string): void;
}

// iOS only. Null on Android and on a build made before this module existed: everything below
// then quietly does nothing.
const native = requireOptionalNativeModule<PairsICloudNative>("PairsICloud");

export function iCloudAvailable(): boolean {
  try {
    return native?.isAvailable() ?? false;
  } catch {
    return false;
  }
}

/** Reads a value from iCloud key-value storage, waiting up to `timeoutMs` on a fresh install. */
export async function iCloudGet(key: string, timeoutMs = 0): Promise<string | null> {
  if (!native) return null;
  try {
    return await native.get(key, timeoutMs);
  } catch {
    return null;
  }
}

export function iCloudSet(key: string, value: string): void {
  try {
    native?.set(key, value);
  } catch {
    // iCloud unavailable: the account stays on this device, as before.
  }
}

export function iCloudRemove(key: string): void {
  try {
    native?.remove(key);
  } catch {
    // Nothing to remove.
  }
}
