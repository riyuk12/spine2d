/**
 * Device profiles used by the bench runner + Playwright projects.
 *
 * Budgets are per-frame at the canonical 100-element scene from PLAN.md §17.
 */

export interface DeviceProfile {
  id: string;
  label: string;
  /** CSS viewport in logical pixels. */
  viewport: { width: number; height: number };
  /** Device pixel ratio. */
  dpr: number;
  /** UA string used by the Playwright project. */
  userAgent: string;
  /** True when the device is a phone (touch + mobile chrome flags). */
  isMobile: boolean;
  hasTouch: boolean;
  /**
   * Perf budget at the 100-element rung. Frame total = cpu + gpu + idle.
   * Numbers are in milliseconds.
   */
  budget: {
    cpuMs: number;
    gpuMs: number;
    totalMs: number;
    /** Sustained FPS target (must hit p95 ≥ this). */
    minFps: number;
  };
}

export const PIXEL_6A: DeviceProfile = {
  id: 'pixel-6a',
  label: 'Pixel 6a — mid-tier Android',
  viewport: { width: 412, height: 915 },
  dpr: 2.625,
  userAgent:
    'Mozilla/5.0 (Linux; Android 13; Pixel 6a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  isMobile: true,
  hasTouch: true,
  budget: { cpuMs: 7, gpuMs: 4, totalMs: 12, minFps: 55 },
};

export const IPHONE_12: DeviceProfile = {
  id: 'iphone-12',
  label: 'iPhone 12 — baseline iOS',
  viewport: { width: 390, height: 844 },
  dpr: 3,
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  isMobile: true,
  hasTouch: true,
  budget: { cpuMs: 6, gpuMs: 3, totalMs: 10, minFps: 58 },
};

export const DESKTOP_CHROME: DeviceProfile = {
  id: 'desktop-chrome',
  label: 'Desktop Chrome — reference',
  viewport: { width: 1920, height: 1080 },
  dpr: 1,
  userAgent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  isMobile: false,
  hasTouch: false,
  budget: { cpuMs: 3, gpuMs: 2, totalMs: 6, minFps: 60 },
};

export const DEVICE_PROFILES: ReadonlyArray<DeviceProfile> = [
  PIXEL_6A,
  IPHONE_12,
  DESKTOP_CHROME,
];

export function getProfile(id: string): DeviceProfile {
  const p = DEVICE_PROFILES.find((d) => d.id === id);
  if (!p) throw new Error(`Unknown device profile: ${id}`);
  return p;
}
