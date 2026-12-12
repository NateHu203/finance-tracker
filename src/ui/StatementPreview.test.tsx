import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes } from "@/App";
import { freshDb, importFile, statement } from "@/test/importHelper";
import { StatementPreview } from "./StatementPreview";

const CSV = "Date,Description,Amount\n2026-11-03,BLUE BOTTLE,5.50\n2026-11-04,SWEETGREEN,15.10\n";

/** Outside Tauri the preview fetches the stored path; serve these files for it. */
function serve(files: Record<string, string>) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) =>
    String(url) in files ? new Response(files[String(url)]) : new Response("", { status: 404 }),
  );
}

afterEach(() => vi.restoreAllMocks());

describe("StatementPreview", () => {
  it("shows a CSV as numbered lines and marks the transaction's line", async () => {
    serve({ "/s/nov.csv": CSV });
    render(<StatementPreview target={{ fileName: "nov.csv", storedPath: "/s/nov.csv", line: 3 }} onClose={() => {}} />);
    const dialog = screen.getByRole("dialog", { name: "nov.csv" });
    const marked = await within(dialog).findByRole("row", { current: true });
    expect(marked).toHaveTextContent("3");
    expect(marked).toHaveTextContent("SWEETGREEN");
    expect(within(dialog).getAllByRole("row")).toHaveLength(3);
    expect(within(dialog).getByText("Line 3")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Open in Preview" })).toBeInTheDocument();
  });

  it("says so when the stored file is gone", async () => {
    serve({});
    render(<StatementPreview target={{ fileName: "gone.pdf", storedPath: "/s/gone.pdf" }} onClose={() => {}} />);
    expect(await screen.findByText(/isn't in the app's data folder anymore/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open in Preview" })).toBeNull();
  });

  it("closes from its close button", async () => {
    serve({ "/s/nov.csv": CSV });
    const onClose = vi.fn();
    render(<StatementPreview target={{ fileName: "nov.csv", storedPath: "/s/nov.csv" }} onClose={onClose} />);
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("opens from the Statements page menu with the account and period", async () => {
    const db = await freshDb();
    await importFile(db, "statement_2026-11.pdf", statement([["2026-11-28", 1840, "SWEETGREEN"]]));
    const [{ stored_path }] = await db.all<{ stored_path: string }>("SELECT stored_path FROM statements");
    serve({ [stored_path]: CSV });
    render(<AppRoutes db={db} initialPath="/statements" today="2026-12-11" />);
    await userEvent.click(await screen.findByRole("button", { name: "Actions for statement_2026-11.pdf" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Preview original file" }));
    const dialog = screen.getByRole("dialog", { name: "statement_2026-11.pdf" });
    expect(dialog).toHaveTextContent("Robinhood Gold · Nov 28");
  });
});
