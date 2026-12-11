import { readFileSync } from "node:fs";

const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const shell = readFileSync("src/ui/shell/AppShell.tsx", "utf8");

describe("window", () => {
  // A transparent window shows macOS's sidebar glass through the app, which turns grey
  // in dark mode or over a dark wallpaper; the app must look the same as the design.
  it("is opaque, with no macOS glass behind the sidebar", () => {
    const w = conf.app.windows[0];
    expect(w.transparent ?? false).toBe(false);
    expect(w.windowEffects).toBeUndefined();
    expect(conf.app.macOSPrivateApi ?? false).toBe(false);
  });

  it("paints the sidebar's light base in the app too, not only in a browser", () => {
    expect(shell).toMatch(/className="relative flex h-full bg-\[#ECEEF3\]"/);
  });
});
