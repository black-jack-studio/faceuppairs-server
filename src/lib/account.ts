import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

import { iCloudGet, iCloudRemove, iCloudSet } from "../../modules/pairs-icloud";

import { api } from "./api";

// Anonymous player account: an id + secret token issued by the server on first launch.
// Written to three places on purpose:
//  - SecureStore: on iOS the Keychain survives an uninstall, so a reinstall keeps the account.
//  - AsyncStorage: on Android SecureStore is wiped on uninstall and excluded from Auto Backup,
//    while AsyncStorage is backed up, so a restore onto a new phone keeps the account.
//  - iCloud key-value storage (iOS): it follows the Apple ID, so the same player installing the
//    game on another iPhone or iPad finds the same account (and, through the cloud save, their
//    coins and progress). A player once lost theirs going from iPad to iPhone.
const KEY = "faceup-pairs.account";
const PENDING_DELETION_KEY = "faceup-pairs.pending-deletion";
const SECURE_OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

export interface Credentials {
  id: string;
  token: string;
}

let cached: Credentials | null = null;
let registering: Promise<Credentials | null> | null = null;
// iCloud is waited on once per launch at most (a fresh install, before creating an account).
let iCloudLooked = false;
// On a fresh install iCloud's data can take a moment to arrive: worth a short wait rather than
// creating a second account.
const ICLOUD_WAIT_MS = 3000;

function parse(raw: string | null): Credentials | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Credentials>;
    return typeof value.id === "string" && typeof value.token === "string" ? { id: value.id, token: value.token } : null;
  } catch {
    return null;
  }
}

async function saveLocal(credentials: Credentials) {
  const raw = JSON.stringify(credentials);
  await Promise.all([
    SecureStore.setItemAsync(KEY, raw, SECURE_OPTIONS).catch(() => {}),
    AsyncStorage.setItem(KEY, raw).catch(() => {}),
  ]);
}

async function save(credentials: Credentials) {
  await saveLocal(credentials);
  // A brand-new account: offered to iCloud only if nothing better is there (see syncICloudAccount).
  if (!parse(await iCloudGet(KEY))) writeICloud(credentials, 0);
}

/** iCloud's copy also says how far that account got, so devices agree on which one to keep. */
interface ICloudAccount extends Credentials {
  weight: number;
}

function parseICloud(raw: string | null): ICloudAccount | null {
  const credentials = parse(raw);
  if (!credentials || !raw) return null;
  const weight = (JSON.parse(raw) as { weight?: unknown }).weight;
  return { ...credentials, weight: typeof weight === "number" ? weight : 0 };
}

function writeICloud(credentials: Credentials, weight: number) {
  iCloudSet(KEY, JSON.stringify({ id: credentials.id, token: credentials.token, weight }));
}

export async function getCredentials(): Promise<Credentials | null> {
  if (cached) return cached;
  const secure = await SecureStore.getItemAsync(KEY, SECURE_OPTIONS).catch(() => null);
  const stored = parse(secure) ?? parse(await AsyncStorage.getItem(KEY).catch(() => null));
  if (stored) {
    cached = stored;
    // Re-copy to whichever store lost it (e.g. restored from an Android backup).
    await saveLocal(stored);
    return stored;
  }
  // Nothing on this device: the same Apple ID may have an account from another device.
  if (!iCloudLooked) {
    iCloudLooked = true;
    const fromICloud = parse(await iCloudGet(KEY, ICLOUD_WAIT_MS));
    if (fromICloud) {
      cached = fromICloud;
      await saveLocal(fromICloud);
      return fromICloud;
    }
  }
  return null;
}

/**
 * Keeps one account per Apple ID across devices. `weight` is how much this device's account has
 * been played (levels, runs, a purchase). iCloud holds the account that got the furthest:
 *  - nothing in iCloud yet, or the same account: iCloud gets this one (with its weight);
 *  - iCloud's account got further and this device's is still next to empty (`fresh`): switch
 *    to it — the cloud save then brings its coins and progress;
 *  - this device's got further: it becomes iCloud's account, for the next devices.
 * A device with real progress of its own never loses it. Returns whether this device switched.
 */
export async function syncICloudAccount(weight: number, fresh: boolean): Promise<boolean> {
  const local = await getCredentials();
  if (!local) return false;
  const remote = parseICloud(await iCloudGet(KEY));
  if (!remote || remote.id === local.id) {
    writeICloud(local, Math.max(weight, remote?.weight ?? 0));
    return false;
  }
  if (fresh && remote.weight > weight) {
    cached = { id: remote.id, token: remote.token };
    await saveLocal(cached);
    return true;
  }
  if (weight > remote.weight) writeICloud(local, weight);
  return false;
}

/**
 * Returns the account, creating it on the server the first time. Null when offline.
 * `timeoutMs` keeps a game start snappy when the network is bad (see START_TIMEOUT_MS).
 */
export async function ensureAccount(timeoutMs?: number): Promise<Credentials | null> {
  const existing = await getCredentials();
  if (existing) return existing;
  registering ??= (async () => {
    const res = await api.register(timeoutMs);
    if (!res.ok) return null;
    cached = res.data;
    await save(res.data);
    return res.data;
  })().finally(() => {
    registering = null;
  });
  return registering;
}

/**
 * The server answered 401: this device holds an account it doesn't know (wiped database, an old
 * account from another server). Forgets it locally so `ensureAccount` registers a new one.
 */
export async function forgetUnknownAccount(): Promise<void> {
  const unknown = cached;
  cached = null;
  // The same dead account in iCloud would come straight back on the next launch.
  if (unknown && parse(await iCloudGet(KEY))?.id === unknown.id) iCloudRemove(KEY);
  iCloudLooked = true;
  await Promise.all([
    SecureStore.deleteItemAsync(KEY, SECURE_OPTIONS).catch(() => {}),
    AsyncStorage.removeItem(KEY).catch(() => {}),
  ]);
}

/**
 * "Delete my data": forgets the account on this device right away, and deletes it on the
 * server now or — when offline — on the next launch that has a connection.
 */
export async function deleteAccount(): Promise<void> {
  const credentials = await getCredentials();
  cached = null;
  // "Delete my data" means on every device: iCloud forgets the account too.
  iCloudRemove(KEY);
  iCloudLooked = true;
  await Promise.all([
    SecureStore.deleteItemAsync(KEY, SECURE_OPTIONS).catch(() => {}),
    AsyncStorage.removeItem(KEY).catch(() => {}),
  ]);
  if (!credentials) return;
  const res = await api.deleteMe(credentials);
  if (!res.ok && res.status !== 401) {
    await AsyncStorage.setItem(PENDING_DELETION_KEY, JSON.stringify(credentials)).catch(() => {});
  }
}

/** Retries a server-side deletion that failed while offline. */
export async function flushPendingDeletion(): Promise<void> {
  const pending = parse(await AsyncStorage.getItem(PENDING_DELETION_KEY).catch(() => null));
  if (!pending) return;
  const res = await api.deleteMe(pending);
  if (res.ok || res.status === 401) await AsyncStorage.removeItem(PENDING_DELETION_KEY).catch(() => {});
}
