# @s2d/format — Public API Contract

The `.s2d` file format and its TypeScript bindings. See `../../PLAN.md` §3.

## Goals

- **Zero-parse runtime load.** `loadScene(buffer)` returns typed views over the original `ArrayBuffer`. No copying, no JSON.parse, no allocation.
- **Compact.** Keyframes are 16 bytes laid out (≈8 bytes of useful payload) instead of ~32 in JSON.
- **Versioned.** Editor-side authoring schema has explicit migrations; binary has a `Header.version` and `flags` bitfield.

## Module Layout

| File | Purpose |
|---|---|
| `schema/scene.fbs` | Canonical FlatBuffers schema. Source of truth for the binary layout. |
| `scripts/generate.mjs` | Regenerates `src/generated/**` with `flatc-wasm` (no native binary needed). Run with `npm run generate`. |
| `src/generated/s2d/**` | Auto-generated FlatBuffers bindings (one class per file, namespaced `s2d.fb.*`). DO NOT EDIT. |
| `src/generated/scene_generated.ts` | Auto-generated aggregate re-export — preserves the historical `import * as fb from './generated/scene_generated.js'` surface used by `reader.ts` / `writer.ts`. |
| `src/types.ts` | Editor-side (authoring) document interfaces — UUIDs, optional fields, float values. |
| `src/quantize.ts` | Property-specific quantization tables (rotation -π..π, scale 0..8, position canvas-bound). |
| `src/writer.ts` | `serializeScene(authoring) → Uint8Array` |
| `src/reader.ts` | `loadScene(buffer) → SceneView` (zero-copy) |
| `src/validator.ts` | `validateScene(authoring) → ValidationResult` |
| `src/migrations.ts` | Sequential `v_n → v_{n+1}` chain. `migrate(scene, target)` walks it. |
| `bin/s2d-validate.ts` | CLI entry: validates `.s2d` or `.s2dproj`. |

## Public Exports (`@s2d/format`)

```ts
// Reader
export function loadScene(buf: ArrayBuffer | Uint8Array): SceneView;
export interface SceneView {
  readonly bb: flatbuffers.ByteBuffer;
  readonly scene: raw.Scene;     // FlatBuffers root accessor
  readonly version: number;
  readonly flags: number;
}
export class S2DFormatError extends Error {}

// Writer
export function serializeScene(scene: AuthoringScene, options?: SerializeOptions): Uint8Array;
export interface SerializeOptions {
  version?: number;
  flags?: number;
}

// Validator
export function validateScene(scene: AuthoringScene): ValidationResult;
export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
}

// Migrations
export function migrate(scene: unknown, targetVersion?: number): unknown;
export function registerMigration(from: number, to: number, fn: (s: any) => any): void;

// Quantize helpers (shared with runtime sampler)
export function quantizeI16(v: number, min: number, max: number): number;
export function dequantizeI16(q: number, min: number, max: number): number;
export function quantizeTime(seconds: number): number; // → uint16 ms
export function dequantizeTime(ms: number): number;    // → seconds
export const ROTATION_RANGE: PropertyRange;
export const SCALE_RANGE: PropertyRange;
export function positionRange(canvas): PropertyRange;
export function deformRange(canvas): PropertyRange;
export const MAX_KEYFRAME_TIME_MS = 65535;

// Authoring types — single source of truth for editor document.
export type {
  AuthoringScene, AuthoringBone, AuthoringMesh, AuthoringSlot,
  AuthoringAnimation, AuthoringStateMachine, AuthoringKeyframe,
  ValidationIssue, UUID,
};

// Low-level FlatBuffers bindings (advanced consumers only):
export * as raw from './generated/scene_generated.js';
```

## Binary Layout (Header.version = 2)

```
file_identifier: "S2D " (4 ASCII bytes at offset 4..8)
Header.magic   : 0x53324400  ("S2D\0", little-endian)
Header.version : uint16
Header.flags   : uint16
                  bit0 = atlas embedded (else external .ktx2)
```

### Keyframe Encoding

Each keyframe is a 16-byte struct:

| offset | size | field         | notes                                           |
|--------|------|---------------|-------------------------------------------------|
| 0      | 2    | `time`        | uint16 milliseconds, max 65535 (≈65.5 s)        |
| 2      | 8    | `value[4]`    | 4× int16 quantized to property range            |
| 10     | 2    | `tangentIn`   | 2× int8, normalized -1..1 (divide by 127)       |
| 12     | 2    | `tangentOut`  | 2× int8                                         |
| 14     | 1    | `interp`      | 0=stepped, 1=linear, 2=cubic, 3=ease            |
| 15     | 1    | (pad)         |                                                 |

**Clip-length limit:** because `time` is `uint16` ms, a single animation clip cannot exceed **65 535 ms ≈ 65.5 seconds**. The validator rejects keyframes past this limit (`KF_TIME_OVERFLOW`). Longer animations must be split or change schema (v3+).

### Quantization Ranges

| Property | Range                       | Notes                                  |
|----------|-----------------------------|----------------------------------------|
| rotation | `-π .. +π`                  | radians                                |
| scale    | `0 .. 8`                    | per-axis                               |
| position | `-max(W,H) .. +max(W,H)`    | depends on canvas size                 |
| deform   | `-0.25·max(W,H) .. +0.25·…` | per-vertex offset                      |

The full table is implemented in `src/quantize.ts` (`rangeForBoneProperty`, `deformRange`).

## CLI

```bash
# Validate a binary (cheap: header check + counts)
s2d-validate scene.s2d

# Validate an authoring JSON (runs migrations, then validateScene)
s2d-validate project.s2dproj
```

Exit codes:
- `0` — valid (or binary header OK).
- `1` — validation failure or unreadable file.
- `2` — usage error.

## Migrations

The migration registry is a linked chain of `v_n → v_{n+1}` transformers operating on plain JS objects. To add a v2→v3 migration:

```ts
import { registerMigration } from '@s2d/format';

registerMigration(2, 3, (scene) => ({
  ...scene,
  header: { ...scene.header, version: 3 },
  // ...transformations
}));
```

`migrate(scene, target)` walks the chain in order; it throws if any step is missing.

## Validation Checks

`validateScene` returns all issues (does not short-circuit). Code prefixes:

| Code prefix | Domain          |
|-------------|-----------------|
| `BONE_*`    | Skeleton        |
| `MESH_*`    | Mesh + skinning |
| `SLOT_*`    | Slots           |
| `ANIM_*`    | Animation refs  |
| `KF_*`      | Keyframes       |
| `EVENT_*`   | Event tracks    |
| `STATE_*`   | State machine   |
| `TRANS_*`   | Transitions     |
| `SM_*`      | State machine root |

`result.ok === false` iff any issue has `severity === 'error'`. Warnings (e.g. `SLOT_COLOR_RANGE`) don't fail the validation but should be surfaced in the editor UI.

## Codegen

The FlatBuffers TypeScript bindings under `src/generated/` are generated from `schema/scene.fbs` by `scripts/generate.mjs`, which drives [`flatc-wasm`](https://www.npmjs.com/package/flatc-wasm) — the upstream FlatBuffers compiler compiled to WebAssembly. No native `flatc` binary is required.

```bash
# Regenerate after editing schema/scene.fbs:
npm run generate

# Verify the committed bindings match the schema (CI / pre-publish gate):
npm run generate:check
```

`generate:check` re-runs codegen in memory and SHA-256 hashes every emitted file against the committed copy. It exits non-zero if anything has drifted or if any auto-generated file is now stale, prompting you to commit a fresh `npm run generate`.

Equivalent `flatc` invocation (for reference): `flatc --ts --gen-object-api --gen-name-strings --keep-prefix -o src/generated schema/scene.fbs`.

Consumers of the bindings should keep importing them through `src/generated/scene_generated.ts`, which re-exports the namespaced classes (`Scene`, `SceneT`, `Bone`, `BoneT`, …) as a flat module — the same shape `reader.ts` and `writer.ts` rely on.

## Stability

The binary layout (`schema/scene.fbs`) is **frozen** at each released `Header.version`. Authoring TypeScript types may change without bumping the binary version provided the new shape still serializes into the same binary.

## Dependencies

- `flatbuffers` (runtime) — Builder + ByteBuffer.
- `flatc-wasm` (devDep) — drives `scripts/generate.mjs` to regenerate `src/generated/**` from the schema.
- `@s2d/math` (peer/workspace) — shared quantization & matrix types (currently locally inlined; will be removed when math exports `quantizeI16`).
