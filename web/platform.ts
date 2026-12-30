import { createApi } from "../src/server/api";
import { MemoryRepository } from "../src/server/memory-repo";
import {
  AppError,
  type StorageAdapter,
  type Transport,
} from "../src/core/types";
import { browserRandom, hashText, recoverVault } from "../src/core/crypto";
import { UsService } from "../src/core/service";
import { createTransport } from "../src/core/transport";
import { createCipherCache, setOfflineAccount } from "./cipherCache";
import { webOutbox } from "./recordOutbox";

export const trialTokens = new WeakMap<UsService, string>();
export function createHostedService(account: string, sessionEnded: () => void, trialToken?: string) {
  const vaultStorage = () => trialToken ? sessionStorage : localStorage;
  const prefix = `us.web.${account}.`;
  const transport = createTransport(async (action, data, signal) => {
    const unlocked = service.secrets;
    const response = await fetch(trialToken ? "/api/trial/space" : "/api/space", {
      credentials: trialToken ? "omit" : "same-origin",
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", "X-Us-Account": account, ...(trialToken ? { "X-Us-Trial": trialToken } : {}) },
      body: JSON.stringify({ action, data }),
    });
    if (response.status === 401) {
      service.lock();
      sessionEnded();
      throw new AppError("AUTH_REQUIRED", "网站登录已过期，请重新登录");
    }
    if (response.status >= 500) throw new Error("Website unavailable");
    const result = await response.json();
    if (!trialToken && ["DEVICE_REVOKED", "DEVICE_UNBOUND", "MEMBER_REQUIRED", "SPACE_CLOSED"].includes(result.error?.code))
      setOfflineAccount(null);
    if (!trialToken && action === "getSpace" && result.success && unlocked && unlocked === service.secrets)
      setOfflineAccount(result.data?.status === "active" ? account : null);
    return result;
  }, { hosted: true });
  transport.webDeviceChallenges = true;
  transport.webRecordSync = true;
  const accessStorage = <T>(operation: () => T): T => {
    try { return operation(); }
    catch {
      throw new AppError("LOCAL_STORAGE_UNAVAILABLE", "浏览器本机存储不可用或空间不足，请释放空间后重试");
    }
  };
  const cipherCache = createCipherCache(account, () => {
    try { return localStorage.getItem(prefix + "cipherCache") === "true"; }
    catch { return false; }
  });
  const service = new UsService(transport, {
    get: (key) => accessStorage(() => vaultStorage().getItem(prefix + key)),
    set: (key, value) => accessStorage(() => vaultStorage().setItem(prefix + key, value)),
    remove: (key) => accessStorage(() => vaultStorage().removeItem(prefix + key)),
  }, browserRandom, {
    recordReceipts: true, managedPhotos: true, ...(trialToken ? {} : { cipherCache, outbox: webOutbox }),
    enrollmentLock: async (work) => {
      if (!navigator.locks) throw new AppError("LOCKS_UNAVAILABLE", "当前浏览器无法安全完成首次登记，请更新浏览器后重试");
      return await navigator.locks.request(`us-web-enrollment:${account}`, { ifAvailable: true }, async (lock) => lock ? work() : undefined);
    },
  });
  if (trialToken) trialTokens.set(service, trialToken);
  return service;
}
export function createBrowserService(mode: "demo" | "personal") {
  const prefix = `us.${mode}.`;
  const storage: StorageAdapter = {
    get: (k) => localStorage.getItem(prefix + k),
    set: (k, v) => localStorage.setItem(prefix + k, v),
    remove: (k) => localStorage.removeItem(prefix + k),
  };
  return createLocalService(storage);
}
export function createLocalService(storage: StorageAdapter) {
  let userId = storage.get("userId");
  if (!userId) {
    userId = crypto.randomUUID().replace(/-/g, "");
    storage.set("userId", userId);
  }
  const repo = new MemoryRepository(
    JSON.parse(storage.get("database") || "{}"),
    (data) => storage.set("database", JSON.stringify(data)),
  );
  const api = createApi({
    runtime: { mode: "local" },
    repo,
    now: Date.now,
    id: () => crypto.randomUUID().replace(/-/g, ""),
    hash: hashText,
    filePut: async (path, bytes) => {
      storage.set(`file.${path}`, bytes);
      return path;
    },
    fileGet: async (path) => storage.get(`file.${path}`) || "{}",
    fileDelete: async (path) => storage.remove(`file.${path}`),
  });
  const transport: Transport = {
    async call<T>(action: string, data = {}): Promise<T> {
      const reply = await api(userId!, action, data);
      if (!reply.success)
        throw new AppError(reply.error!.code, reply.error!.message);
      return reply.data as T;
    },
  };
  return new UsService(transport, storage, browserRandom);
}

export async function stageBackup(
  backup: any,
  recoveryKey: string,
  password: string,
): Promise<Record<string, string>> {
  if (
    backup?.format !== "UsBackup" ||
    ![1, 2].includes(backup.version) ||
    typeof backup.database !== "string"
  )
    throw new AppError("INVALID_BACKUP", "请选择有效的 Us 加密备份");
  const recovered = recoverVault(backup.vault, recoveryKey);
  const database = JSON.parse(backup.database);
  if (!database || typeof database !== "object" || Array.isArray(database))
    throw new AppError("INVALID_BACKUP", "备份数据库格式不正确");
  const values: Record<string, string> = {
    userId: recovered.userId,
    database: backup.database,
  };
  for (const [name, value] of Object.entries(backup.files || {})) {
    if (
      !/^file\.encrypted\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\.enc$/.test(name) ||
      typeof value !== "string"
    )
      throw new AppError("INVALID_BACKUP", "备份中的文件路径不正确");
    values[name] = value;
  }
  const storage: StorageAdapter = {
    get: (k) => values[k] ?? null,
    set: (k, v) => {
      values[k] = v;
    },
    remove: (k) => {
      delete values[k];
    },
  };
  // Validate recovery in isolation. A bad key, identity, or database never touches live storage.
  const staged = createLocalService(storage);
  await staged.recover(backup.vault, recoveryKey, password);
  if (staged.unreadable)
    throw new AppError(
      "INVALID_BACKUP",
      "备份中有无法解密的记录，原空间未被覆盖",
    );
  return values;
}
export function commitBackup(
  mode: "demo" | "personal",
  values: Record<string, string>,
) {
  const previous = new Map<string, string | null>();
  try {
    for (const [key, value] of Object.entries(values)) {
      const name = `us.${mode}.${key}`;
      previous.set(name, localStorage.getItem(name));
      localStorage.setItem(name, value);
    }
    localStorage.setItem("us.mode", mode);
  } catch (error) {
    for (const [key, value] of previous) {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
    throw new AppError(
      "STORAGE_FULL",
      "本机存储空间不足，恢复未完成，原数据已保留",
    );
  }
}
export function download(
  name: string,
  data: string | Blob,
  mime = "application/json",
) {
  const url = URL.createObjectURL(typeof data === "string" ? new Blob([data], { type: mime }) : data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
