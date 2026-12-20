import { useEffect, useState } from "react";

/** Which frame the app wears: the full sidebar, an icon rail, or a phone-style tab bar. */
export type Shell = "full" | "rail" | "phone";

const FULL = "(min-width: 1000px)";
const RAIL = "(min-width: 720px)";

function current(): Shell {
  if (typeof window === "undefined" || !window.matchMedia) return "full";
  if (window.matchMedia(FULL).matches) return "full";
  return window.matchMedia(RAIL).matches ? "rail" : "phone";
}

export function useShell(): Shell {
  const [shell, setShell] = useState(current);
  useEffect(() => {
    if (!window.matchMedia) return;
    const lists = [window.matchMedia(FULL), window.matchMedia(RAIL)];
    const update = () => setShell(current());
    lists.forEach((l) => l.addEventListener("change", update));
    return () => lists.forEach((l) => l.removeEventListener("change", update));
  }, []);
  return shell;
}
