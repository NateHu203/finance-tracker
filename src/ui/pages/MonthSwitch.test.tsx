import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { MonthSwitch } from "./Overview";

test("the sliding pill follows the selected month after the web font loads and widths change", async () => {
  let width = 40;
  const ow = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => width });
  let loaded!: () => void;
  const ready = new Promise<void>((r) => (loaded = r));
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready } });
  try {
    render(<MonthSwitch months={["2026-11", "2026-12"]} value="2026-12" onChange={() => {}} thisYear={2026} />);
    const pill = screen.getByRole("radiogroup").querySelector("[data-pill]") as HTMLElement;
    expect(pill.style.width).toBe("40px");
    width = 52;
    await act(async () => {
      loaded();
      await ready;
    });
    expect(pill.style.width).toBe("52px");
  } finally {
    if (ow) Object.defineProperty(HTMLElement.prototype, "offsetWidth", ow);
    delete (document as { fonts?: unknown }).fonts;
  }
});

const months = ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
function Live({ all = months, start = "2026-12", thisYear = 2026 }: { all?: string[]; start?: string; thisYear?: number }) {
  const [m, setM] = useState(start);
  return <MonthSwitch months={all} value={m} onChange={setM} thisYear={thisYear} />;
}
const shown = () => screen.getAllByRole("radio").map((b) => b.textContent);
const selected = () => screen.getByRole("radio", { checked: true }).textContent;

test("shows the four latest months, with arrows to step one month at a time", () => {
  render(<Live />);
  expect(shown()).toEqual(["Sep", "Oct", "Nov", "Dec"]);
  fireEvent.click(screen.getByRole("button", { name: "Earlier month" }));
  expect(selected()).toBe("Nov");
  expect(shown()).toEqual(["Sep", "Oct", "Nov", "Dec"]);
});

test("stepping past the left edge slides the months by one", () => {
  render(<Live />);
  const back = screen.getByRole("button", { name: "Earlier month" });
  for (let i = 0; i < 4; i++) fireEvent.click(back);
  expect(selected()).toBe("Aug");
  expect(shown()).toEqual(["Aug", "Sep", "Oct", "Nov"]);
  fireEvent.click(screen.getByRole("button", { name: "Later month" }));
  expect(selected()).toBe("Sep");
  expect(shown()).toEqual(["Aug", "Sep", "Oct", "Nov"]);
});

test("the arrows stop at the first and last month with data", () => {
  render(<Live start="2026-12" />);
  expect(screen.getByRole("button", { name: "Later month" })).toBeDisabled();
  const back = screen.getByRole("button", { name: "Earlier month" });
  for (let i = 0; i < 10; i++) fireEvent.click(back);
  expect(selected()).toBe("May");
  expect(back).toBeDisabled();
});

test("a month from another year shows its year", () => {
  render(<Live all={["2025-11", "2025-12", "2026-01", "2026-02"]} start="2026-02" />);
  expect(shown()).toEqual(["Nov \u201925", "Dec \u201925", "Jan", "Feb"]);
});

test("a month picked from a link outside the four shown is brought into view", () => {
  render(<MonthSwitch months={months} value="2026-06" onChange={() => {}} thisYear={2026} />);
  expect(shown()).toEqual(["Jun", "Jul", "Aug", "Sep"]);
});

test("with one month there are no arrows", () => {
  render(<MonthSwitch months={["2026-12"]} value="2026-12" onChange={() => {}} thisYear={2026} />);
  expect(screen.queryByRole("button", { name: "Earlier month" })).toBeNull();
});

test("two quick clicks step two months even before the page has caught up", () => {
  const picked: string[] = [];
  render(<MonthSwitch months={months} value="2026-12" onChange={(m) => picked.push(m)} thisYear={2026} />);
  const back = screen.getByRole("button", { name: "Earlier month" });
  fireEvent.click(back);
  fireEvent.click(back);
  expect(picked).toEqual(["2026-11", "2026-10"]);
});
