import { describe, expect, test } from "vitest";
import { sumColumn } from "./index.ts";

describe("sumColumn (ADR-0036)", () => {
  test("adds one column and gives zero for a report without rows", () => {
    const rows = [
      { name: "a", loans: 2, fines: 150 },
      { name: "b", loans: 3, fines: 0 },
    ];
    expect(sumColumn(rows, "loans")).toBe(5);
    expect(sumColumn(rows, "fines")).toBe(150);
    expect(sumColumn([] as typeof rows, "loans")).toBe(0);
  });
});
