import { describe, expect, it, vi } from 'vitest';

import { AssetPipeline } from '../worker-client.js';
import type {
  AssetPipelineAPI,
  Atlas,
  ImportedAsset,
} from '../types.js';

/**
 * Comlink is a runtime peer that may not be installed in CI; we mock the
 * module entirely so this test exercises the AssetPipeline plumbing without
 * touching a real Worker or a real Comlink. The mock implements just enough
 * of the `wrap` API to forward calls to an in-memory stub of the worker API.
 */
vi.mock('comlink', () => {
  return {
    wrap: <T>(_endpoint: unknown): T => {
      // The endpoint is opaque to us in this test; the stub API we want is
      // injected via a module-scoped reference.
      return stubApi as unknown as T;
    },
    expose: () => {
      /* not used in this test */
    },
  };
});

const stubApi: AssetPipelineAPI = {
  importFiles: vi.fn(async (files: File[]) =>
    files.map<ImportedAsset>((f, i) => ({
      id: `mock-${i}`,
      name: f.name,
      // `bitmap` is opaque in tests — cast through unknown.
      bitmap: { width: 32, height: 32, close: () => {} } as unknown as ImageBitmap,
      pivot: { x: 16, y: 16 },
      originalSize: { w: 32, h: 32 },
      trimmedRect: { x: 0, y: 0, w: 32, h: 32 },
    })),
  ),
  buildAtlas: vi.fn(
    async (assets: ImportedAsset[], maxSize = 2048): Promise<Atlas> => ({
      width: maxSize,
      height: maxSize,
      format: 'rgba8',
      data: new Uint8Array(4),
      rects: assets.map((a) => ({
        assetId: a.id,
        x: 0,
        y: 0,
        w: a.bitmap.width,
        h: a.bitmap.height,
        rotated: false,
      })),
    }),
  ),
  compressKtx2: vi.fn(async () => new Uint8Array([1, 2, 3, 4])),
};

describe('AssetPipeline (worker-client)', () => {
  it('lazy-initialises the worker only on first call', () => {
    const factory = vi.fn(() => ({ terminate: () => {} }) as unknown as Worker);
    const p = new AssetPipeline({ createWorker: factory });
    expect(factory).not.toHaveBeenCalled();
    // Trigger ensure() via a public call:
    void p.importFiles([]);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('reuses the same worker across multiple calls', async () => {
    const factory = vi.fn(() => ({ terminate: () => {} }) as unknown as Worker);
    const p = new AssetPipeline({ createWorker: factory });

    const file = new File(['x'], 'a.png', { type: 'image/png' });
    const assets = await p.importFiles([file]);
    expect(assets).toHaveLength(1);
    expect(assets[0]!.name).toBe('a.png');

    const atlas = await p.buildAtlas(assets, 256);
    expect(atlas.width).toBe(256);
    expect(atlas.rects).toHaveLength(1);

    const ktx = await p.compressKtx2(atlas);
    expect(ktx).toEqual(new Uint8Array([1, 2, 3, 4]));

    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('terminates the worker on dispose and re-creates on next call', () => {
    const terminate = vi.fn();
    const factory = vi.fn(
      () => ({ terminate }) as unknown as Worker,
    );
    const p = new AssetPipeline({ createWorker: factory });
    void p.importFiles([]);
    expect(factory).toHaveBeenCalledTimes(1);
    p.dispose();
    expect(terminate).toHaveBeenCalledTimes(1);
    void p.importFiles([]);
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it('uses an explicit endpoint when provided (skips factory)', async () => {
    const factory = vi.fn();
    const endpoint = {} as unknown as {
      postMessage: () => void;
      addEventListener: () => void;
      removeEventListener: () => void;
    };
    const p = new AssetPipeline({
      createWorker: factory as unknown as () => Worker,
      endpoint: endpoint as never,
    });
    const file = new File(['y'], 'b.png');
    const assets = await p.importFiles([file]);
    expect(assets).toHaveLength(1);
    expect(factory).not.toHaveBeenCalled();
  });
});
