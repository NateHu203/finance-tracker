/** Everything that touches the Mac (files, dialogs, opening documents). No-ops outside Tauri. */

export interface DroppedFile {
  name: string;
  bytes: Uint8Array;
}

export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;

async function readPaths(paths: string[]): Promise<DroppedFile[]> {
  const { readFile } = await import("@tauri-apps/plugin-fs");
  return Promise.all(paths.map(async (p) => ({ name: baseName(p), bytes: await readFile(p) })));
}

/** Files dropped anywhere on the window. Tauri delivers paths instead of browser File objects. */
export async function listenForFileDrops(on: { hover: (over: boolean) => void; drop: (files: DroppedFile[]) => void }) {
  if (!isTauri()) return () => {};
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  return getCurrentWebview().onDragDropEvent(async (e) => {
    if (e.payload.type === "enter" || e.payload.type === "over") on.hover(true);
    else if (e.payload.type === "leave") on.hover(false);
    else if (e.payload.type === "drop") {
      on.hover(false);
      on.drop(await readPaths(e.payload.paths));
    }
  });
}

export async function chooseStatementFiles(): Promise<DroppedFile[]> {
  if (!isTauri()) return [];
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({ multiple: true, filters: [{ name: "Statements", extensions: ["pdf", "csv"] }] });
  if (!picked) return [];
  return readPaths(Array.isArray(picked) ? picked : [picked]);
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes.slice().buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Keeps a copy of the original statement in the app's data folder. Returns where it went. */
export async function storeStatementFile(file: DroppedFile, sha: string): Promise<string> {
  const ext = (file.name.match(/\.[a-z0-9]+$/i)?.[0] ?? "").toLowerCase();
  if (!isTauri()) return `statements/${sha}${ext}`;
  const { appDataDir, join } = await import("@tauri-apps/api/path");
  const { mkdir, writeFile } = await import("@tauri-apps/plugin-fs");
  const dir = await join(await appDataDir(), "statements");
  await mkdir(dir, { recursive: true });
  const path = await join(dir, `${sha}${ext}`);
  await writeFile(path, file.bytes);
  return path;
}

export async function removeStatementFile(path: string): Promise<void> {
  if (!isTauri()) return;
  const { remove, exists } = await import("@tauri-apps/plugin-fs");
  if (await exists(path)) await remove(path);
}

/** The original statement's bytes: from the app's data folder, or from the dev server outside Tauri. */
export async function readStatementFile(path: string): Promise<Uint8Array> {
  if (!isTauri()) {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`Couldn't read ${path}`);
    return new Uint8Array(await res.arrayBuffer());
  }
  const { readFile } = await import("@tauri-apps/plugin-fs");
  return readFile(path);
}

/** Opens the original statement in the Mac's default app (Preview for PDFs). */
export async function openStatementFile(path: string): Promise<void> {
  if (!isTauri()) return;
  const { openPath } = await import("@tauri-apps/plugin-opener");
  await openPath(path);
}

export interface AvailableUpdate {
  version: string;
  /** Downloads and installs the update, then restarts the app. */
  install: () => Promise<void>;
}

/** Asks GitHub Releases for a newer signed version. Null when up to date or outside Tauri. */
export async function checkForUpdate(): Promise<AvailableUpdate | null> {
  if (!isTauri()) return null;
  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await check();
  if (!update) return null;
  return {
    version: update.version,
    install: async () => {
      await update.downloadAndInstall();
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    },
  };
}
