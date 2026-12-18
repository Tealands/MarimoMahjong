import { describe, expect, it } from "vitest";
import { classifyBrowserDevice } from "./device";

describe("classifyBrowserDevice", () => {
  it("detects an iPhone as mobile", () => {
    expect(classifyBrowserDevice(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)",
      5,
      390,
      true,
    ).kind).toBe("mobile");
  });

  it("detects an Android phone as mobile", () => {
    expect(classifyBrowserDevice(
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit Mobile",
      5,
      412,
      true,
    ).kind).toBe("mobile");
  });

  it("detects an iPad as tablet", () => {
    expect(classifyBrowserDevice(
      "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)",
      5,
      1024,
      true,
    ).kind).toBe("tablet");
  });

  it("detects a desktop browser as desktop", () => {
    expect(classifyBrowserDevice(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      0,
      1440,
      false,
    ).kind).toBe("desktop");
  });
});
