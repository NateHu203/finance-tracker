import { useEffect, useState } from "react";
import { Download, LoaderCircle } from "lucide-react";
import { checkForUpdate, type AvailableUpdate } from "../platform";

type Check = () => Promise<AvailableUpdate | null>;
const asked = new WeakMap<Check, Promise<AvailableUpdate | null>>();

/** The newer version, if any. Each check function runs once per launch, however many places ask. */
export function useAvailableUpdate(check: Check = checkForUpdate) {
  const [update, setUpdate] = useState<AvailableUpdate | null>(null);
  useEffect(() => {
    let live = true;
    let p = asked.get(check);
    if (!p) {
      p = check().catch(() => null); // offline or GitHub unreachable: say nothing, try next launch
      asked.set(check, p);
    }
    p.then((u) => live && setUpdate(u));
    return () => {
      live = false;
    };
  }, [check]);
  return update;
}

/** A quiet card at the foot of the sidebar when a newer version is out. Checks once per launch.
 *  `compact`: the icon rail has no room for a card, so it is one labeled icon button. */
export function UpdateNotice({ check = checkForUpdate, compact = false }: { check?: Check; compact?: boolean }) {
  const update = useAvailableUpdate(check);
  const [state, setState] = useState<"idle" | "installing" | "failed">("idle");

  if (!update) return null;

  const install = async () => {
    setState("installing");
    try {
      await update.install();
    } catch {
      setState("failed");
    }
  };

  if (compact) {
    const label = state === "failed"
      ? `Version ${update.version} didn't download. Try again`
      : state === "installing" ? "Updating…" : `Update to version ${update.version} and restart`;
    return (
      <button
        type="button"
        onClick={install}
        disabled={state === "installing"}
        aria-label={label}
        title={label}
        className="relative mx-auto mb-2 grid size-9 place-items-center rounded-lg bg-white/70 text-ink shadow-[inset_0_0_0_1px_rgba(16,18,23,.08)] transition-colors duration-200 hover:bg-white disabled:opacity-60"
      >
        {state === "installing" ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <Download size={16} strokeWidth={1.75} aria-hidden />}
        <span aria-hidden className={`absolute top-1 right-1 size-1.5 rounded-full ${state === "failed" ? "bg-[#D64541]" : "bg-[#3B5BDB]"}`} />
      </button>
    );
  }

  return (
    <div className="mb-2 rounded-lg bg-white/70 px-3 py-3 text-xs leading-relaxed shadow-[inset_0_0_0_1px_rgba(16,18,23,.08)]">
      <p className="font-medium text-ink">Version {update.version} is available</p>
      {state === "failed" && <p className="mt-0.5 text-ink-muted">The update didn't download. Check your connection and try again.</p>}
      <button
        type="button"
        onClick={install}
        disabled={state === "installing"}
        className="mt-2 rounded-md bg-[#1B1C1F] px-2.5 py-1.5 font-medium text-white transition-opacity duration-200 hover:opacity-85 disabled:opacity-60"
      >
        {state === "installing" ? "Updating…" : "Update and restart"}
      </button>
    </div>
  );
}
