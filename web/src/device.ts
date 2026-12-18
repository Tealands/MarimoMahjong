import { useEffect, useState } from "react";

export type DeviceKind = "desktop" | "tablet" | "mobile";
export type PointerKind = "fine" | "coarse";

export interface BrowserDeviceInfo {
  kind: DeviceKind;
  pointer: PointerKind;
  touchEnabled: boolean;
}

export function classifyBrowserDevice(
  userAgent: string,
  maxTouchPoints: number,
  viewportWidth: number,
  coarsePointer: boolean,
): BrowserDeviceInfo {
  const ua = userAgent.toLowerCase();
  const isIPhone = /iphone|ipod/.test(ua);
  const isAndroidPhone = /android/.test(ua) && /mobile/.test(ua);
  const isIPad = /ipad/.test(ua) || (/macintosh/.test(ua) && maxTouchPoints > 1);
  const isAndroidTablet = /android/.test(ua) && !/mobile/.test(ua);
  const isPhoneUa = isIPhone || isAndroidPhone;
  const isTabletUa = isIPad || isAndroidTablet;

  let kind: DeviceKind;
  if (isPhoneUa || (coarsePointer && viewportWidth < 600)) {
    kind = "mobile";
  } else if (isTabletUa || (coarsePointer && viewportWidth < 1100)) {
    kind = "tablet";
  } else {
    kind = "desktop";
  }

  const touchEnabled = maxTouchPoints > 0 || coarsePointer;
  return {
    kind,
    pointer: coarsePointer ? "coarse" : "fine",
    touchEnabled,
  };
}

export function detectBrowserDevice(): BrowserDeviceInfo {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { kind: "desktop", pointer: "fine", touchEnabled: false };
  }

  const coarsePointer = typeof window.matchMedia === "function"
    ? window.matchMedia("(pointer: coarse)").matches
    : false;

  return classifyBrowserDevice(
    navigator.userAgent,
    navigator.maxTouchPoints ?? 0,
    window.innerWidth,
    coarsePointer,
  );
}

export function useBrowserDevice(): BrowserDeviceInfo {
  const [device, setDevice] = useState(detectBrowserDevice);

  useEffect(() => {
    function update() {
      const next = detectBrowserDevice();
      setDevice(next);
      document.documentElement.dataset.device = next.kind;
      document.documentElement.dataset.pointer = next.pointer;
      document.documentElement.dataset.touch = String(next.touchEnabled);
    }

    update();
    window.addEventListener("resize", update);
    const coarsePointer = typeof window.matchMedia === "function"
      ? window.matchMedia("(pointer: coarse)")
      : null;
    coarsePointer?.addEventListener("change", update);

    return () => {
      window.removeEventListener("resize", update);
      coarsePointer?.removeEventListener("change", update);
    };
  }, []);

  return device;
}
