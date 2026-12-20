import { More } from "./ui/pages/More";
import { Accounts } from "./ui/pages/Accounts";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { HashRouter, MemoryRouter, Navigate, Route, Routes } from "react-router-dom";
import type { Db } from "@/db/db";
import { openAppDb } from "@/db/tauriDb";
import { countStatements } from "@/db/repo";
import { DataProvider, localToday, useQuery } from "@/ui/data";
import { chooseStatementFiles, type DroppedFile } from "@/ui/platform";
import { AppShell } from "@/ui/shell/AppShell";
import { Overview } from "@/ui/pages/Overview";
import { Transactions } from "@/ui/pages/Transactions";
import { FirstLaunch } from "@/ui/pages/FirstLaunch";
import { Categories } from "@/ui/pages/Categories";
import { Rules } from "@/ui/pages/Rules";
import { Statements } from "@/ui/pages/Statements";
import { ImportDialog } from "@/ui/pages/ImportDialog";

/** Pages that need data send a first-time user to the welcome screen. */
function NeedsData({ children }: { children: ReactNode }) {
  const n = useQuery(countStatements, []);
  if (n === undefined) return null;
  return n === 0 ? <Navigate to="/welcome" replace /> : <>{children}</>;
}

function Screens() {
  const [pending, setPending] = useState<DroppedFile[]>([]);
  const onFiles = useCallback((files: DroppedFile[]) => files.length && setPending(files), []);
  const choose = useCallback(async () => onFiles(await chooseStatementFiles()), [onFiles]);

  return (
    <AppShell onFiles={onFiles} onChooseFile={choose}>
      <Routes>
        <Route path="/" element={<Navigate to="/overview" replace />} />
        <Route path="/overview" element={<NeedsData><Overview onImport={choose} /></NeedsData>} />
        <Route path="/transactions" element={<Transactions />} />
        <Route path="/categories" element={<Categories />} />
        <Route path="/rules" element={<Rules />} />
        <Route path="/statements" element={<Statements onImport={choose} />} />
        <Route path="/accounts" element={<Accounts />} />
        <Route path="/more" element={<More onImport={choose} />} />
        <Route path="/welcome" element={<FirstLaunch onChooseFile={choose} />} />
        <Route path="*" element={<Navigate to="/overview" replace />} />
      </Routes>
      {pending.length > 0 && <ImportDialog files={pending} onClose={() => setPending([])} />}
    </AppShell>
  );
}

/** The whole app for a given database. Tests pass an in-memory db, a start path and a fixed date. */
export function AppRoutes({ db, initialPath, today }: { db: Db; initialPath?: string; today?: string }) {
  const screens = (
    <DataProvider db={db} today={today ?? localToday()}>
      <Screens />
    </DataProvider>
  );
  return initialPath ? <MemoryRouter initialEntries={[initialPath]}>{screens}</MemoryRouter> : <HashRouter>{screens}</HashRouter>;
}

export default function App() {
  const [db, setDb] = useState<Db>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    openAppDb().then(setDb, (e) => setError(String(e)));
  }, []);
  if (error) return <p className="p-8 text-sm">Couldn't open the database: {error}</p>;
  return db ? <AppRoutes db={db} /> : null;
}
