import { act, render, screen } from "@testing-library/react";
import { MonthSwitch } from "./Overview";

test("the sliding pill follows the selected month after the web font loads and widths change", async () => {
  let width = 40;
  const ow = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => width });
  let loaded!: () => void;
  const ready = new Promise<void>((r) => (loaded = r));
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready } });
  try {
    render(<MonthSwitch months={["2026-11", "2026-12"]} value="2026-12" onChange={() => {}} />);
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
