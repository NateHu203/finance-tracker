import { readFileSync } from "node:fs";
import path from "node:path";

const css = () => readFileSync(path.join(__dirname, "theme.css"), "utf8");

describe("theme.css", () => {
  it("bundles Satoshi from local files, never the web", () => {
    const c = css();
    expect(c).toMatch(/@font-face\s*{[^}]*font-family:\s*"Satoshi"/);
    expect(c).toMatch(/url\(["']?\.\.?\/[^)]*Satoshi-Medium\.woff2/);
    expect(c).not.toMatch(/url\(["']?https?:/);
  });

  it("rounds corners on a small scale that matches the window", () => {
    const c = css();
    for (const t of ["--radius: 8px", "--radius-sm: 4px", "--radius-md: 6px", "--radius-lg: 8px", "--radius-xl: 12px"]) expect(c).toContain(t);
  });

  it("defines the palette tokens", () => {
    const c = css();
    for (const t of ["--ink: #1B1C1F", "--ink-muted: #5F6166", "--sheet: #FFFFFF", "--panel: #F7F6F4", "--over: #D64541", "--under: #1F9D6B"]) {
      expect(c).toContain(t);
    }
  });
});
