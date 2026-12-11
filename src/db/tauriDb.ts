import { invoke } from "@tauri-apps/api/core";
import type { Db, ExecResult } from "./db";
import { migrate } from "./db";

type Transport = {
  exec: (sql: string, params: unknown[]) => Promise<ExecResult>;
  all: <T>(sql: string, params: unknown[]) => Promise<T[]>;
};

/**
 * A Db over one shared connection. Every call is queued, so a transaction's
 * statements never interleave with another caller's.
 */
export function createQueuedDb(t: Transport): Db {
  let chain: Promise<unknown> = Promise.resolve();
  let inTx = false;
  const queue = <T>(job: () => Promise<T>): Promise<T> => {
    if (inTx) return job();
    const next = chain.then(job, job);
    chain = next.catch(() => undefined);
    return next;
  };
  return {
    exec: (sql, params = []) => queue(() => t.exec(sql, params)),
    all: <T>(sql: string, params: unknown[] = []) => queue(() => t.all<T>(sql, params)),
    tx: (fn) =>
      queue(async () => {
        await t.exec("BEGIN", []);
        inTx = true;
        try {
          const out = await fn();
          inTx = false;
          await t.exec("COMMIT", []);
          return out;
        } catch (e) {
          inTx = false;
          await t.exec("ROLLBACK", []);
          throw e;
        }
      }),
  };
}

const tauriTransport: Transport = {
  exec: (sql, params) => invoke<ExecResult>("db_exec", { sql, params }),
  all: <T>(sql: string, params: unknown[]) => invoke<T[]>("db_all", { sql, params }),
};

/** Development only: the Vite dev server serves the demo database (see scripts/demo/devDbBridge.ts). */
const devHttpTransport: Transport = {
  exec: (sql, params) => post("exec", sql, params),
  all: (sql, params) => post("all", sql, params),
};
async function post<T>(op: string, sql: string, params: unknown[]): Promise<T> {
  const r = await fetch("/__dev_db", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op, sql, params }) });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error);
  return body.result;
}

let ready: Promise<Db> | null = null;
export function openAppDb(): Promise<Db> {
  ready ??= (async () => {
    const inTauri = "__TAURI_INTERNALS__" in window;
    if (!inTauri && !import.meta.env.DEV) throw new Error("Open this app from the Finance app, not a browser.");
    const db = createQueuedDb(inTauri ? tauriTransport : devHttpTransport);
    await migrate(db);
    return db;
  })();
  return ready;
}
