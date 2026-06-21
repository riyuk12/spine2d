# spine2d studio — conventions

Single source of truth for the invariants this app holds.
Read this BEFORE any change that touches the renderer, FK, the bone tool, or the doc model. Update it AFTER any decision a future contributor would want to know.

## Architecture

- **Single rig per project.** One unified skeleton, one mesh atlas, one set of animations. No collections / data-blocks. (This is the Spine / Rive / Toon Boom default; the previous `apps/editor` per-cut-collection model is deliberately abandoned.)
- **Mode-based UI.** Five mutually-exclusive editor modes that share one document but render distinct viewports / panels: **Atlas** (region cutting from imported images) → **Rig** (bones + weights + constraints) → **Animate** (timeline + keyframes) → **Layout** (scene placement). Compose is reserved.
- **Vanilla JS + Vite.** No React, no TypeScript yet. Surgical enhancements come in as plain ES modules matching mmp's shape; TypeScript migration is opt-in per file when value justifies the tax.
- **EventBus** (`utils/EventBus.js`) decouples panels. Producers `emit(name, payload)`; consumers `on(name, handler)`. Treat events as the integration surface between panels — direct cross-panel imports are a smell.

## Coordinate spaces

- **World space**: 2D, units = source-atlas pixels. Origin at the project origin.
- **Atlas space**: same as world during authoring. UVs are vertex-position ÷ atlas size (computed at mesh creation, `MeshHelper.fromPolygon`).
- **Y direction**: matches mmp's existing convention — verified by inspecting `Bone.worldTip = (0, length)` and the IK solver's `-π/2` correction. Y conventions are renderer-internal; document any change here.
- **Screen space**: viewport CSS px; conversions live in viewport input handlers (`MouseHandler`) and the renderer's view matrix.

## Matrix layout

- **`Mat3` = 3x3 column-major, 9-float `Float32Array`.** Stored row-by-row in memory as `[a, b, c, d, e, f, g, h, i]` representing:
  ```
  | a d g |
  | b e h |
  | c f i |
  ```
- All math via `math/Mat3.js`. Do not hand-roll matrix code.
- The 2x3 affine layout (`[a, b, c, d, tx, ty]`) used by the legacy `@s2d/document` packages is **not** used in studio. If we port code in, convert at the boundary.

## Bone model

- **Bone state**: `{id, name, parentId, localTransform: {x, y, rotation, scaleX, scaleY}, length, ikTargetBoneId, ikBendDir}`.
- **No shear.** No `inheritRotation` / `inheritScale` flags. (Add only if a real use-case demands it.)
- **No collection field.** Single rig.
- **IK is a bone property** (`ikTargetBoneId`, `ikBendDir`), not a separate constraint table. (Spine-style separate constraints will be introduced only when FABRIK chains ≥3 land.)

## FK + rest pose

- **FK is a single forward pass.** `BoneHierarchy.updateAll()` walks roots → children via DFS, computing `worldMatrix = parentWorld × computeLocal()`.
- **Rest pose is per-bone, captured once.** `node.captureRestPose()` sets `node.inverseRestMatrix = invert(worldMatrix)`. Persists across FK passes.
- **Trigger for re-capture**: explicit user action ("Capture Rest Pose") OR bone topology changes (add/remove/reparent). `bone/transform` does NOT invalidate rest pose — it would force `skin = world × inverse(world) = identity` and break deformation.
- **Skinning matrix**: `skin[b] = world[b] × inverseRest[b]`. Identity when rest pose hasn't been captured (renderer fallback).

## Skin palette

- **Fixed 64 bones**, `Float32Array(64 * 9)` = 576 floats per frame.
- Slot 0 is **not** reserved as identity here (mmp differs from the legacy `apps/editor` convention).
- Bone index in palette = `BoneHierarchy.indexMap.get(boneId)`. Stable per skeleton rebuild.
- Bones beyond index 63 are silently skipped; uploads to the GPU only ever send 64.

## Mesh

- **Each region** has a polygon outline (atlas-pixel coords), vertex list, index list, and per-vertex skin bindings.
- **Triangulation** via `earcut` today (outline-only). Higher-density interior tessellation may come from `@s2d/mesh.autoMesh` later — when it does, the vertex layout (`{id, pos, uv}`) must stay identical so existing skin bindings survive.
- **UVs** = `(vertex.pos.x / atlasW, vertex.pos.y / atlasH)`, computed at vertex creation, NOT re-derived later.

## Skin weights

- **Per-vertex, up to 4 bone influences**, normalized to sum to 1 (`SkinHelper.setWeight` enforces both rules).
- Storage: `skin.regionBindings[regionId][vertexId] = [{boneId, weight}, ...]`.
- **Weight painting** is the canonical workflow (`SkinHelper.paintBrush`). Auto-weight (heat diffusion) is an optional initial pass, not a hidden hook.
- **Re-weight triggers**: explicit user action only. NEVER fire on every `bone/add` — that's the cascading-bug pattern the legacy editor hit.

## Animation

- **Track shape**: `{boneId, property, keyframes: [{time, value, easing, inTangent?, outTangent?}, ...]}`.
- **Properties**: one of `x`, `y`, `rotation`, `scaleX`, `scaleY`. Each property is its own track.
- **Event tracks**: `{boneId: null, property: 'event', name, keyframes: [{time, value: payload}]}` — never have a bone, never carry tangents, fire via `dispatchEventsInRange` on each forward tick.
- **Time in seconds.** Keyframe times rounded to ms (`Math.round(t * 1000) / 1000`).
- **Interpolation modes** (per `keyframe.easing`):
  - `'linear'` (default) — straight lerp.
  - `'stepped'` — hold this key's value until the next key's time.
  - `'bezier'` — cubic-bezier eased via `core/Bezier.js`'s `bezierEase`. The start keyframe's `outTangent` and the next keyframe's `inTangent` define `(P1, P2)` per the CSS `cubic-bezier(x1, y1, x2, y2)` convention. Tangent shape: `{dt, dv}` where `dt ∈ [0, 1]` is a time-fraction and `dv` is a normalised value offset (matches `@s2d/document`'s BezierTangent).
- **Rotation interpolation** uses shortest-arc (`AnimHelper.lerpAngle`) to handle ±π wrap-around. Translations and scales are pure linear lerp.
- **Animation events**: fire in half-open `(prevTime, currentTime]` intervals via `core/AnimationEvents.js`. `AnimationState.tick` drives them automatically; on loop wrap the dispatcher fires twice — `(prev, duration]` then `(0, next]` — so boundary events fire exactly once per cycle. Backward seeks (`setTime`) do NOT fire events.
- **Event listeners** subscribe via `EventBus.on('animation:event', listener)`.

## IK

- **Two solvers**: `solve2BoneIK` (analytic law-of-cosines) for `ikChainLength === 2` and `solveFabrik` (FABRIK iterations) for `ikChainLength >= 3`. `solveIK(hierarchy, effectorNode)` dispatches.
- **Effector-side configuration**: each effector bone carries `ikTargetBoneId`, `ikBendDir`, and `ikChainLength`. Walk up `ikChainLength - 1` parents from the effector to find the chain root.
- **Calling order**: solve IK → `hierarchy.updateAll()` → render. Never solve mid-FK.
- **Schema ↔ node parity**: every new field on `data/schema.js`'s bone shape must be copied into `core/Bone.js`'s `BoneNode` constructor. The dispatcher reads from the runtime node — a missing field silently defaults and IK breaks without an error.

## State

- **Three state singletons**: `ProjectState` (regions, bones, skin, animations), `AnimationState` (active animation, playhead, playback), `SelectionState` (selected entities).
- **Mutation rule**: every `ProjectState` mutation method calls `Undo.push(label)` **before** the mutation. Undo / redo use JSON-snapshot of the project blob (atlas bitmap + GPU buffers are excluded — they're derived).
- **Pose drags coalesce**: `ProjectState.updateBoneTransform` does NOT push an undo entry (it fires per pointer-move). Pose tools should call `ProjectState.beginPoseDrag(label)` at gesture start; the resulting snapshot covers the whole drag.
- **`Undo.silent`**: set automatically while applying a snapshot so reentrant calls don't push their own entries. Tests can read `Undo.canUndo()` / `Undo.canRedo()`.
- **`loadProject` clears the undo stack** — restoring a different document resets history.
- **No global side effects.** State changes notify via `EventBus`, not via direct subscriptions across modules.

## Tools

- **Tools live in `input/`**: `BoneTool`, `PolyDrawTool`, `VertexEditTool`, `WeightPaintTool`.
- **MouseHandler** is the dispatcher — it owns the active tool and forwards pointer events.
- **Tools mutate state directly** (no command layer yet). When undo lands, tools wrap their mutations in `dispatch(command)` calls.

## Pre-flight checklist for every change

Before any code touches a file, this must appear in the response or in a comment:

```
Purpose:   the workflow step this serves
Scope:     single sentence describing what changes
NOT doing: explicit list of out-of-scope concerns
Verify:    Chrome walkthrough + state dump + visual check
```

If I can't fill all four lines, I'm not ready to code.

## Workflow contract

Studio's canonical user loop:

```
import → cut → mesh → rig → weight → constraints → pose → animate → export
```

No "assemble" step (single-rig model). No detours. Each step is anchored to one of the modes:

- `Atlas` mode covers: **import, cut, mesh**
- `Rig` mode covers: **rig, weight, constraints, pose**
- `Animate` mode covers: **animate**
- `Layout` mode covers: scene placement (post-rig composition)
- Export: top-bar `Export JSON` button

Any change must serve one of these steps. If it doesn't, it doesn't ship.
