import { useState } from "react";
import type { ShareMode } from "@/core/split";

const KEY = "finance.shareMode";

const read = (): ShareMode => {
  try {
    return localStorage.getItem(KEY) === "full" ? "full" : "mine";
  } catch {
    return "mine";
  }
};

/** Whether totals show my share of split transactions or the full amounts. Kept on this Mac, not in the database. */
export function useShareMode(): [ShareMode, (m: ShareMode) => void] {
  const [mode, setMode] = useState<ShareMode>(read);
  const set = (m: ShareMode) => {
    setMode(m);
    try {
      localStorage.setItem(KEY, m);
    } catch {
      /* storage unavailable: the choice lasts until the screen closes */
    }
  };
  return [mode, set];
}
