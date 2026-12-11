import { render, screen } from "@testing-library/react";
import { PaceChart } from "./PaceChart";

function chart() {
  render(
    <PaceChart
      month="2026-12"
      asOfDay={3}
      showToday
      current={[1000, 2500, 4000]}
      previous={[800, 1500, 2000, 3000]}
      daily={[1000, 1500, 1500, null]}
      currentName="Dec"
      previousName="Nov"
    />,
  );
  const svg = screen.getByRole("img", { name: /Spending so far in Dec/ });
  return { svg, line: svg.querySelector('[data-series="current"]')! };
}

test("the dot and gap marker are placed in a box exactly as tall as the chart, not one that also holds the daily bars", () => {
  const { svg } = chart();
  const box = svg.parentElement!;
  const dot = box.querySelector("[data-mark='dot']");
  const gap = box.querySelector("[data-mark='gap']");
  expect(dot).not.toBeNull();
  expect(gap).not.toBeNull();
  expect(box.querySelector(".pace-bar")).toBeNull();
});

test("the current line is revealed by clipping, not a pathLength dash (WebKit mis-measures it with non-scaling strokes)", () => {
  const { line } = chart();
  expect(line.getAttribute("pathLength")).toBeNull();
  expect(line.getAttribute("class") ?? "").not.toContain("pace-draw");
});
