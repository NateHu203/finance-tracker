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

  it("uses square corners everywhere", () => {
    expect(css()).toMatch(/--radius:\s*0(rem|px)?\s*;/);
  });

  it("defines the palette tokens", () => {
    const c = css();
    for (const t of ["--ink: #1B1C1F", "--ink-muted: #5F6166", "--sheet: #0E0F12", "--panel: #15161B", "--over: #F07167", "--under: #5BC495"]) {
      expect(c).toContain(t);
    }
  });
});
