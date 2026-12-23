import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TabBar } from "./AppShell";

describe("TabBar update dot", () => {
  it("marks the More tab when a new version is out, since the notice lives on More", async () => {
    render(<MemoryRouter><TabBar check={async () => ({ version: "0.2.0", install: async () => {} })} /></MemoryRouter>);
    expect(await screen.findByRole("link", { name: "More, version 0.2.0 available" })).toBeInTheDocument();
  });

  it("no mark when up to date", async () => {
    const check = vi.fn(async () => null);
    render(<MemoryRouter><TabBar check={check} /></MemoryRouter>);
    await vi.waitFor(() => expect(check).toHaveBeenCalled());
    expect(screen.getByRole("link", { name: "More" })).toBeInTheDocument();
  });
});
