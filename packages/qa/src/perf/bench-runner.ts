import type { BenchScene } from './scene-gen.js';
import type { DeviceProfile } from './devices.js';

/**
 * Minimal interface a runtime must implement to be benched. The intent is
 * that `@s2d/runtime`'s `Player` (and any test doubles) satisfy this shape
 * without us depending on the concrete class at compile time.
 */
export interface BenchRuntime {
  loadScene(scene: BenchScene): Promise<void> | void;
  /**
   * Render exactly one frame and resolve once the GPU work has been
   * submitted. Implementations should `await device.queue.onSubmittedWorkDone()`
   * when available so we get accurate GPU timings.
   */
  renderFrame(timeMs: number): Promise<{ cpuMs: number; gpuMs: number } | void> | { cpuMs: number; gpuMs: number } | void;
  dispose?(): void;
}

export interface BenchOptions {
  /** Number of warm-up frames before sampling. Default 30. */
  warmupFrames?: number;
  /** Number of sampled frames. Default 600 (~10s at 60fps). */
  frames?: number;
  /** Optional device profile to attach to the report. */
  device?: DeviceProfile;
  /** Wall-clock time per simulated frame (ms). Default 16.6667. */
  frameStepMs?: number;
  /** Optional progress hook. */
  onFrame?: (frameIdx: number, totalFrames: number) => void;
}

export interface FrameSample {
  index: number;
  totalMs: number;
  cpuMs: number;
  gpuMs: number;
}

export interface BenchResult {
  sceneName: string;
  deviceId?: string;
  frames: number;
  /** Wall-clock duration of the sampled window in ms. */
  durationMs: number;
  fps: { avg: number; min: number; max: number };
  cpuMs: { p50: number; p95: number; p99: number; avg: number };
  gpuMs: { p50: number; p95: number; p99: number; avg: number };
  totalMs: { p50: number; p95: number; p99: number; avg: number };
  /** Bucketed frame-time histogram, ms bucket -> count. */
  histogram: Record<string, number>;
  /** Number of GC pauses observed via PerformanceObserver (Node 16+). */
  gcPauses: number;
  /** Raw frame samples (omitted in JSON export by callers if too large). */
  samples: FrameSample[];
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sorted[lo]!;
  const frac = rank - lo;
  return sorted[lo]! * (1 - frac) + sorted[hi]! * frac;
}

function avg(xs: number[]): number {
  if (xs.length === 0) return 0;
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

function histogramOf(times: number[]): Record<string, number> {
  // 1ms buckets up to 33ms, then a long-frame catch-all.
  const buckets: Record<string, number> = {};
  for (const t of times) {
    const b = t >= 33 ? '33+' : `${Math.floor(t)}-${Math.floor(t) + 1}`;
    buckets[b] = (buckets[b] ?? 0) + 1;
  }
  return buckets;
}

/** Cross-runtime monotonic clock (Node + browser). */
function now(): number {
  // performance is globally available on Node 16+ and all browsers.
  return performance.now();
}

interface GcObserver {
  count: number;
  stop(): void;
}

function startGcObserver(): GcObserver {
  let count = 0;
  let stop = () => {};
  try {
    // Use dynamic eval so bundlers don't try to resolve perf_hooks in browser builds.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const req: any =
      typeof (globalThis as unknown as { require?: unknown }).require === 'function'
        ? (globalThis as unknown as { require: (m: string) => unknown }).require
        : undefined;
    if (req) {
      const { PerformanceObserver } = req('node:perf_hooks') as {
        PerformanceObserver: new (cb: (list: { getEntries(): unknown[] }) => void) => {
          observe(opts: { entryTypes: string[] }): void;
          disconnect(): void;
        };
      };
      const obs = new PerformanceObserver((list) => {
        count += list.getEntries().length;
      });
      obs.observe({ entryTypes: ['gc'] });
      stop = () => obs.disconnect();
    }
  } catch {
    /* GC observation unavailable (browser) — leave count at 0. */
  }
  return {
    get count() {
      return count;
    },
    stop,
  };
}

/**
 * Drive a runtime through a synthetic scene and measure per-frame timings.
 */
export async function runBench(
  scene: BenchScene,
  runtime: BenchRuntime,
  options: BenchOptions = {},
): Promise<BenchResult> {
  const {
    warmupFrames = 30,
    frames = 600,
    device,
    frameStepMs = 1000 / 60,
    onFrame,
  } = options;

  await runtime.loadScene(scene);

  // Warm-up — JIT, shader compile, pipeline cache.
  for (let i = 0; i < warmupFrames; i++) {
    await runtime.renderFrame(i * frameStepMs);
  }

  const gc = startGcObserver();
  const samples: FrameSample[] = [];

  const startWall = now();
  for (let i = 0; i < frames; i++) {
    const t0 = now();
    const measured = (await runtime.renderFrame(
      (warmupFrames + i) * frameStepMs,
    )) as { cpuMs: number; gpuMs: number } | undefined | void;
    const t1 = now();
    const totalMs = t1 - t0;
    const cpuMs = measured?.cpuMs ?? totalMs;
    const gpuMs = measured?.gpuMs ?? 0;
    samples.push({ index: i, totalMs, cpuMs, gpuMs });
    onFrame?.(i, frames);
  }
  const durationMs = now() - startWall;
  gc.stop();

  const totals = samples.map((s) => s.totalMs).sort((a, b) => a - b);
  const cpus = samples.map((s) => s.cpuMs).sort((a, b) => a - b);
  const gpus = samples.map((s) => s.gpuMs).sort((a, b) => a - b);

  const fpsSeries = samples.map((s) => 1000 / Math.max(s.totalMs, 0.001));

  return {
    sceneName: scene.name,
    ...(device?.id !== undefined ? { deviceId: device.id } : {}),
    frames,
    durationMs,
    fps: {
      avg: avg(fpsSeries),
      min: Math.min(...fpsSeries),
      max: Math.max(...fpsSeries),
    },
    cpuMs: {
      p50: percentile(cpus, 50),
      p95: percentile(cpus, 95),
      p99: percentile(cpus, 99),
      avg: avg(cpus),
    },
    gpuMs: {
      p50: percentile(gpus, 50),
      p95: percentile(gpus, 95),
      p99: percentile(gpus, 99),
      avg: avg(gpus),
    },
    totalMs: {
      p50: percentile(totals, 50),
      p95: percentile(totals, 95),
      p99: percentile(totals, 99),
      avg: avg(totals),
    },
    histogram: histogramOf(totals),
    gcPauses: gc.count,
    samples,
  };
}

/**
 * Strip raw samples and write a JSON-friendly report suitable for the
 * perf gate baselines.
 */
export function summarizeResult(result: BenchResult): Omit<BenchResult, 'samples'> {
  const { samples: _samples, ...rest } = result;
  return rest;
}
