import { invoke } from "@tauri-apps/api/core";
import type { Db, ExecResult } from "./db";
import { migrate } from "./db";

/**
 * Every call is queued, so a transaction's statements never interleave with
 * another caller's on the shared connection.
 */
function createTauriDb(): Db {
  let chain: Promise<unknown> = Promise.resolve();
  let inTx = false;
  const queue = <T>(job: () => Promise<T>): Promise<T> => {
    if (inTx) return job();
    const next = chain.then(job, job);
    chain = next.catch(() => undefined);
    return next;
  };
  const exec = (sql: string, params: unknown[] = []) => invoke<ExecResult>("db_exec", { sql, params });
  const all = <T>(sql: string, params: unknown[] = []) => invoke<T[]>("db_all", { sql, params });
  return {
    exec: (sql, params) => queue(() => exec(sql, params)),
    all: <T>(sql: string, params?: unknown[]) => queue(() => all<T>(sql, params)),
    tx: (fn) =>
      queue(async () => {
        await exec("BEGIN");
        inTx = true;
        try {
          const out = await fn();
          inTx = false;
          await exec("COMMIT");
          return out;
        } catch (e) {
          inTx = false;
          await exec("ROLLBACK");
          throw e;
        }
      }),
  };
}

let ready: Promise<Db> | null = null;
export function openAppDb(): Promise<Db> {
  ready ??= (async () => {
    const db = createTauriDb();
    await migrate(db);
    return db;
  })();
  return ready;
}
