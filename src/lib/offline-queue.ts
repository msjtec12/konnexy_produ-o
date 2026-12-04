import { openDB, type IDBPDatabase } from "idb";

export interface OfflineMutation {
  clientMutationId: string;
  kind: "TASK_ACTION" | "CHECKLIST_TOGGLE" | "REPORT_ISSUE";
  payload: Record<string, unknown>;
  label: string;
  createdAt: string;
  requiresOnlineValidation: boolean;
  status: "PENDING" | "CONFLICT" | "REJECTED";
  errorMessage?: string;
}

const DB_NAME = "konnexy_operacao_offline";
const DB_VERSION = 1;
const STORE_MUTATIONS = "pending_mutations";
const STORE_SNAPSHOT = "tasks_snapshot";

let dbPromise: Promise<IDBPDatabase> | null = null;

function getOfflineDb() {
  if (typeof window === "undefined") {
    throw new Error("IndexedDB só está disponível no navegador.");
  }
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_MUTATIONS)) {
          db.createObjectStore(STORE_MUTATIONS, {
            keyPath: "clientMutationId",
          });
        }
        if (!db.objectStoreNames.contains(STORE_SNAPSHOT)) {
          db.createObjectStore(STORE_SNAPSHOT);
        }
      },
    });
  }
  return dbPromise;
}

export function createMutationId(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `mut_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function enqueueOfflineMutation(
  item: Omit<OfflineMutation, "createdAt" | "status">
): Promise<OfflineMutation> {
  const db = await getOfflineDb();
  const record: OfflineMutation = {
    ...item,
    createdAt: new Date().toISOString(),
    status: "PENDING",
  };
  await db.put(STORE_MUTATIONS, record);
  return record;
}

export async function listOfflineMutations(): Promise<OfflineMutation[]> {
  const db = await getOfflineDb();
  const all = (await db.getAll(STORE_MUTATIONS)) as OfflineMutation[];
  return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function removeOfflineMutation(clientMutationId: string) {
  const db = await getOfflineDb();
  await db.delete(STORE_MUTATIONS, clientMutationId);
}

export async function updateOfflineMutationStatus(
  clientMutationId: string,
  status: "PENDING" | "CONFLICT" | "REJECTED",
  errorMessage?: string
) {
  const db = await getOfflineDb();
  const current = (await db.get(
    STORE_MUTATIONS,
    clientMutationId
  )) as OfflineMutation | undefined;
  if (!current) return;
  await db.put(STORE_MUTATIONS, {
    ...current,
    status,
    errorMessage,
  });
}

export async function saveTasksSnapshot(tasks: unknown[]) {
  const db = await getOfflineDb();
  await db.put(
    STORE_SNAPSHOT,
    { savedAt: new Date().toISOString(), tasks },
    "latest"
  );
}

export async function loadTasksSnapshot<T>(): Promise<{
  savedAt: string;
  tasks: T[];
} | null> {
  const db = await getOfflineDb();
  const data = await db.get(STORE_SNAPSHOT, "latest");
  return (data as { savedAt: string; tasks: T[] } | undefined) ?? null;
}

export async function flushOfflineMutations(): Promise<{
  applied: number;
  conflicts: number;
  rejected: number;
}> {
  const pending = (await listOfflineMutations()).filter(
    (m) => m.status === "PENDING"
  );
  if (pending.length === 0) {
    return { applied: 0, conflicts: 0, rejected: 0 };
  }

  const res = await fetch("/api/operacao/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mutations: pending.map((m) => ({
        clientMutationId: m.clientMutationId,
        kind: m.kind,
        payload: m.payload,
      })),
    }),
  });

  if (!res.ok) {
    throw new Error(`Falha ao sincronizar fila (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as {
    results: Array<{
      clientMutationId: string;
      status: "APPLIED" | "CONFLICT" | "REJECTED";
      result?: { error?: string };
    }>;
  };

  let applied = 0;
  let conflicts = 0;
  let rejected = 0;

  for (const r of data.results) {
    if (r.status === "APPLIED") {
      await removeOfflineMutation(r.clientMutationId);
      applied++;
    } else if (r.status === "CONFLICT") {
      await updateOfflineMutationStatus(
        r.clientMutationId,
        "CONFLICT",
        r.result?.error || "Conflito com alteração no servidor."
      );
      conflicts++;
    } else {
      await updateOfflineMutationStatus(
        r.clientMutationId,
        "REJECTED",
        r.result?.error || "Operação rejeitada pelo servidor."
      );
      rejected++;
    }
  }

  return { applied, conflicts, rejected };
}
