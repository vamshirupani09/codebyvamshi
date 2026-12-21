import { describe, expect, test } from "bun:test";
import { getSafeReturnPath } from "../lib/safe-return-path.ts";

describe("getSafeReturnPath", () => {
  test("preserves valid local paths and their search state", () => {
    expect(getSafeReturnPath("/dashboard?tab=progress#week")).toBe("/dashboard?tab=progress#week");
  });

  test("rejects external, protocol-relative, and backslash-based destinations", () => {
    expect(getSafeReturnPath("https://evil.example/login")).toBeUndefined();
    expect(getSafeReturnPath("//evil.example/login")).toBeUndefined();
    expect(getSafeReturnPath("/\\evil.example/login")).toBeUndefined();
  });
});