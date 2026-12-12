import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Db } from "@/db/db";

interface DataCtx {
  db: Db;
  /** Today's date (YYYY-MM-DD); injectable so tests are stable. */
  today: string;
  /** Bumped after every write so open screens re-read. */
  version: number;
  changed: () => void;
}

const Ctx = createContext<DataCtx | null>(null);

export function DataProvider({ db, today, children }: { db: Db; today: string; children: ReactNode }) {
  const [version, setVersion] = useState(0);
  return <Ctx.Provider value={{ db, today, version, changed: () => setVersion((v) => v + 1) }}>{children}</Ctx.Provider>;
}

export function useData(): DataCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useData outside DataProvider");
  return c;
}

/** Runs a read against the database; re-runs when deps change or after any write. */
export function useQuery<T>(fn: (db: Db) => Promise<T>, deps: unknown[]): T | undefined {
  const { db, version } = useData();
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let live = true;
    fn(db).then((v) => live && setValue(v));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, version, ...deps]);
  return value;
}

export const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
