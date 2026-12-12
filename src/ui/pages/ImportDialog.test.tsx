import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { migrate } from "@/db/db";
import { openTestDb } from "@/db/sqliteTest";
import { AppRoutes } from "@/App";

const boa = new Uint8Array(readFileSync("tests/fixtures/boa-sample.csv"));

async function setup(path = "/welcome") {
  const db = openTestDb();
  await migrate(db);
  render(<AppRoutes db={db} initialPath={path} today="2026-12-11" />);
  await screen.findByRole("navigation", { name: "Main" });
  return db;
}

function drop(name: string, bytes: Uint8Array<ArrayBuffer>, type = "") {
  const file = new File([bytes.slice()], name, { type });
  fireEvent.drop(screen.getByRole("main"), { dataTransfer: { files: [file], types: ["Files"] } });
}

describe("Import", () => {
  it("a file that isn't a statement shows why and writes nothing", async () => {
    const db = await setup();
    drop("photo.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), "image/png");
    expect(await screen.findByText("This isn't a Robinhood or BoA statement.")).toBeInTheDocument();
    expect(await db.all("SELECT * FROM statements")).toEqual([]);
  });

  it("importing the BoA sample adds its 6 transactions and opens the overview", async () => {
    const db = await setup();
    drop("stmt.csv", boa);
    expect(await screen.findByRole("heading", { name: "Import November statement" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Import 6" }));
    await waitFor(async () => expect((await db.all<{ n: number }>("SELECT count(*) n FROM txns"))[0].n).toBe(6));
    expect(await screen.findByRole("radiogroup", { name: "Month" })).toBeInTheDocument();
  });

  it("the same file a second time says it was already imported", async () => {
    await setup();
    drop("stmt.csv", boa);
    await userEvent.click(await screen.findByRole("button", { name: "Import 6" }));
    await screen.findByRole("radiogroup", { name: "Month" });
    drop("stmt-again.csv", boa);
    expect(await screen.findByText(/^This file was already imported on [A-Z][a-z]{2} \d{1,2}, \d{4}\.$/)).toBeInTheDocument();
  });

  it("a file whose rows are all already imported can still be added as another source", async () => {
    const db = await setup();
    drop("stmt.csv", boa);
    await userEvent.click(await screen.findByRole("button", { name: "Import 6" }));
    await screen.findByRole("radiogroup", { name: "Month" });
    // Same rows, different file (e.g. the PDF of a month already imported as CSV).
    drop("stmt-copy.csv", new Uint8Array([...boa, 10]));
    await userEvent.click(await screen.findByRole("button", { name: "Add as another source" }));
    await waitFor(async () => expect((await db.all<{ n: number }>("SELECT count(*) n FROM statements"))[0].n).toBe(2));
    expect((await db.all<{ n: number }>("SELECT count(*) n FROM txns"))[0].n).toBe(6);
    expect((await db.all<{ n: number }>("SELECT count(*) n FROM txn_sources"))[0].n).toBe(12);
  });
});
