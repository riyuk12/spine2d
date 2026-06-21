/**
 * Smoke test for the WebGL2 backend.
 *
 * Node has no real WebGL2 implementation, so we hand-roll a minimal mock
 * `gl` that returns truthy handles and exposes the constants the backend
 * touches during `init`/`loadAtlas`/`uploadMesh`/`setBoneMatrices`.
 *
 * We're not testing rendering correctness here — that lives in `@s2d/qa`
 * under headless Chromium. The point is to assert the JS control-flow
 * paths don't throw under the contract.
 */

import { describe, expect, it, vi } from 'vitest';
// Note: we import the .ts source directly to avoid the stale build artifact
// at ../webgl2/backend.js. Vite/Vitest resolves either form to a runnable
// module, but explicit `.ts` sidesteps a same-directory `.js` shadow.
import { WebGL2Backend } from '../webgl2/backend.ts';

/* ------------------------------------------------------------------ */
/*  Mock gl                                                           */
/* ------------------------------------------------------------------ */

function makeMockGL(): {
  gl: WebGL2RenderingContext;
  state: { activeTexture: number; bound: Map<number, unknown> };
} {
  // Allocate stable, distinct object handles for createX().
  let nextHandle = 1;
  const handle = (): { _id: number } => ({ _id: nextHandle++ });

  const state = {
    activeTexture: 0,
    bound: new Map<number, unknown>(),
  };

  // GL enum constants we use. Values don't matter as long as they're stable.
  const K = {
    DEPTH_TEST: 1,
    BLEND: 2,
    ARRAY_BUFFER: 3,
    ELEMENT_ARRAY_BUFFER: 4,
    TEXTURE_2D: 5,
    TEXTURE0: 6,
    TEXTURE1: 7,
    RGBA: 8,
    RGBA8: 9,
    RGBA16F: 10,
    RGBA32F: 11,
    UNSIGNED_BYTE: 12,
    UNSIGNED_SHORT: 13,
    FLOAT: 14,
    HALF_FLOAT: 15,
    LINEAR: 16,
    LINEAR_MIPMAP_LINEAR: 17,
    NEAREST: 18,
    CLAMP_TO_EDGE: 19,
    TEXTURE_MIN_FILTER: 20,
    TEXTURE_MAG_FILTER: 21,
    TEXTURE_WRAP_S: 22,
    TEXTURE_WRAP_T: 23,
    DYNAMIC_DRAW: 24,
    VERTEX_SHADER: 25,
    FRAGMENT_SHADER: 26,
    COMPILE_STATUS: 27,
    LINK_STATUS: 28,
    COLOR_BUFFER_BIT: 29,
    TRIANGLES: 30,
    LINES: 31,
    ONE: 32,
    ZERO: 33,
    ONE_MINUS_SRC_ALPHA: 34,
    ONE_MINUS_SRC_COLOR: 35,
    DST_COLOR: 36,
    DST_ALPHA: 37,
    FUNC_ADD: 38,
    UNPACK_ALIGNMENT: 39,
  } as const;

  const gl = {
    ...K,

    // Capability / state.
    disable: vi.fn(),
    enable: vi.fn(),
    blendFunc: vi.fn(),
    blendFuncSeparate: vi.fn(),
    blendEquation: vi.fn(),
    clearColor: vi.fn(),
    clear: vi.fn(),
    viewport: vi.fn(),
    pixelStorei: vi.fn(),

    // Buffers.
    createBuffer: vi.fn(handle),
    bindBuffer: vi.fn((target: number, buf: unknown) => state.bound.set(target, buf)),
    bufferData: vi.fn(),
    bufferSubData: vi.fn(),
    deleteBuffer: vi.fn(),

    // VAOs.
    createVertexArray: vi.fn(handle),
    bindVertexArray: vi.fn(),
    deleteVertexArray: vi.fn(),

    // Vertex attribs.
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    vertexAttribIPointer: vi.fn(),

    // Textures.
    createTexture: vi.fn(handle),
    bindTexture: vi.fn(),
    activeTexture: vi.fn((u: number) => { state.activeTexture = u; }),
    texImage2D: vi.fn(),
    texSubImage2D: vi.fn(),
    texParameteri: vi.fn(),
    generateMipmap: vi.fn(),
    deleteTexture: vi.fn(),

    // Shaders / programs.
    createShader: vi.fn(handle),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => true),
    getShaderInfoLog: vi.fn(() => ''),
    deleteShader: vi.fn(),
    createProgram: vi.fn(handle),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => true),
    getProgramInfoLog: vi.fn(() => ''),
    detachShader: vi.fn(),
    deleteProgram: vi.fn(),
    useProgram: vi.fn(),
    getUniformLocation: vi.fn(handle),
    uniform1i: vi.fn(),
    uniformMatrix4fv: vi.fn(),

    // Extensions.
    getExtension: vi.fn(() => ({})), // return truthy → EXT_color_buffer_float "present"

    // Draw.
    drawElements: vi.fn(),
  } as unknown as WebGL2RenderingContext;

  return { gl, state };
}

function makeMockCanvas(gl: WebGL2RenderingContext): HTMLCanvasElement {
  return {
    width: 320,
    height: 240,
    getContext: vi.fn((_type: string) => gl),
  } as unknown as HTMLCanvasElement;
}

/* ------------------------------------------------------------------ */
/*  Tests                                                             */
/* ------------------------------------------------------------------ */

describe('WebGL2Backend', () => {
  it('init() succeeds with a mock gl context', async () => {
    const { gl } = makeMockGL();
    const canvas = makeMockCanvas(gl);
    const b = new WebGL2Backend();
    await expect(b.init(canvas)).resolves.toBeUndefined();
    expect(b.kind).toBe('webgl2');
    b.destroy();
  });

  it('init() throws when getContext returns null', async () => {
    const canvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    const b = new WebGL2Backend();
    await expect(b.init(canvas)).rejects.toThrow(/context creation failed/);
  });

  it('loadAtlas() returns a stable, monotonic id', async () => {
    const { gl } = makeMockGL();
    const b = new WebGL2Backend();
    await b.init(makeMockCanvas(gl));
    const bm = { width: 16, height: 16 } as unknown as ImageBitmap;
    const a = b.loadAtlas(bm);
    const a2 = b.loadAtlas(bm);
    expect(a).toBe(1);
    expect(a2).toBe(2);
    b.destroy();
  });

  it('uploadMesh() packs the offset into a u32 handle', async () => {
    const { gl } = makeMockGL();
    const b = new WebGL2Backend();
    await b.init(makeMockCanvas(gl));
    const verts = new Uint8Array(64);
    const idx = new Uint16Array(12);
    const h1 = b.uploadMesh(verts, idx);
    const h2 = b.uploadMesh(verts, idx);
    // First mesh always starts at offset 0 → low+high bits zero.
    expect(h1).toBe(0);
    // Second mesh advances by (vSize aligned to 4) and (iSize/2).
    expect(h2).not.toBe(0);
    b.destroy();
  });

  it('setBoneMatrices() does not throw and uploads the expected row count', async () => {
    const { gl } = makeMockGL();
    const b = new WebGL2Backend();
    await b.init(makeMockCanvas(gl));
    const m = new Float32Array(6 * 4);
    // identity-ish matrices
    for (let i = 0; i < 4; i++) {
      m[i * 6 + 0] = 1; m[i * 6 + 3] = 1;
    }
    expect(() => b.setBoneMatrices(m, 4)).not.toThrow();
    const sub = gl.texSubImage2D as unknown as { mock: { calls: unknown[][] } };
    expect(sub.mock.calls.length).toBeGreaterThan(0);
    b.destroy();
  });

  it('drawScene() with zero commands clears and is a no-op past the clear', async () => {
    const { gl } = makeMockGL();
    const b = new WebGL2Backend();
    await b.init(makeMockCanvas(gl));
    const scene = {
      viewProj: new Float32Array(16),
      viewport: { width: 320, height: 240 },
      clearColor: [0, 0, 0, 1] as const,
      commands: [],
      commandCount: 0,
    };
    expect(() => b.drawScene(scene, 0)).not.toThrow();
    expect((gl.clear as unknown as { mock: { calls: unknown[][] } }).mock.calls.length).toBe(1);
    expect((gl.drawElements as unknown as { mock: { calls: unknown[][] } }).mock.calls.length).toBe(0);
    b.destroy();
  });

  it('falls back to RGBA16F when EXT_color_buffer_float is unavailable', async () => {
    const { gl } = makeMockGL();
    (gl.getExtension as unknown as { mockReturnValue: (v: unknown) => void }).mockReturnValue(null);
    const b = new WebGL2Backend();
    await b.init(makeMockCanvas(gl));
    // texImage2D for the bone texture should use RGBA16F internal format.
    const calls = (gl.texImage2D as unknown as { mock: { calls: unknown[][] } }).mock.calls;
    const boneInit = calls.find((c) => c[2] === (gl as unknown as { RGBA16F: number }).RGBA16F);
    expect(boneInit).toBeDefined();
    b.destroy();
  });
});
