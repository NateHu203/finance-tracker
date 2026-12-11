import { useEffect, useState } from "react";
import { checkForUpdate, type AvailableUpdate } from "../platform";

/** A quiet card at the foot of the sidebar when a newer version is out. Checks once per launch. */
export function UpdateNotice({ check = checkForUpdate }: { check?: () => Promise<AvailableUpdate | null> }) {
  const [update, setUpdate] = useState<AvailableUpdate | null>(null);
  const [state, setState] = useState<"idle" | "installing" | "failed">("idle");

  useEffect(() => {
    let live = true;
    check()
      .then((u) => live && setUpdate(u))
      .catch(() => {}); // offline or GitHub unreachable: say nothing, try next launch
    return () => {
      live = false;
    };
  }, [check]);

  if (!update) return null;

  const install = async () => {
    setState("installing");
    try {
      await update.install();
    } catch {
      setState("failed");
    }
  };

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
