# spine2d studio — bug pattern catalog

Every cascade or non-obvious failure we've hit in this codebase or its predecessors, with the root cause, the fix, and the lesson.
**Read this BEFORE making changes in the same vicinity** — it's a cheap insurance policy against re-hitting the same wall.

---

## 1. Y-axis convention mismatch (cutoutCommit)
**Symptom**: cutout mesh renders upside-down or offset to the world origin. Visually, the cut piece appears far from where it was drawn.
**Cause**: storing mesh verts in bone-local space (`x - cx, y - cy`) when the renderer expects them in world-at-bind space. Also: storing in world-Y-up when the renderer Y-negates at pack time.
**Fix**: verts are stored in doc-Y-down (image-pixel) coords; renderer's `restY = -py` converts to world-Y-up at pack. Bone bind position is world-Y-up.
**Lesson**: name every coordinate space explicitly at the storage boundary. Any function that converts between spaces gets a `// space: X → Y` comment.

## 2. Rest pose captured at animated state
**Symptom**: skinned mesh never deforms. Skin matrix ends up `world × inverse(world) = identity` forever.
**Cause**: `invalidateRestPose()` called on every `bone/transform` (pose-tool drags). Next frame recaptures the inverse rest matrix at the *animated* pose, so subsequent edits look identity.
**Fix**: only `bone/add` / `bone/remove` / `bone/reparent` invalidate the rest pose. `bone/transform` MUST NOT. Document this contract at the autoRemeshHook.
**Lesson**: cache invalidation is a contract, not a reflex. Spell out which events invalidate the cache.

## 3. `firstInstance != 0` silently drops WebGPU indirect draws
**Symptom**: skinned mesh renders nothing. No console error, no validation error visible.
**Cause**: WebGPU's `drawIndexedIndirect` silently drops calls if `firstInstance != 0` without the `indirect-first-instance` device feature. We were packing `boneBase` into that slot.
**Fix**: hardcode `firstInstance = 0` in the indirect record; pass `boneBase` via uniform / shader-side palette offset instead.
**Lesson**: when WebGPU "does nothing," it's usually validation rejecting silently. Add a debug-overlay path that prints the indirect buffer contents.

## 4. `toFloat16` subnormal wrap (`setUint16` truncation)
**Symptom**: vertex positions near zero render at extreme negative coords, mesh triangle off-screen.
**Cause**: subnormal float16 encoding returned a value > 16 bits which got silently truncated by `setUint16(..., 0xFFFF)`. For ~7.5e-6 input the output was 30912.
**Fix**: flush subnormals (range below 2^-14) to signed zero before encoding.
**Lesson**: f16 has subnormal range that's smaller than f32; encoders must check. Always test near-zero values explicitly.

## 5. Vite dual-module singleton duplication
**Symptom**: changing some shared state appears to take effect, but other consumers read stale values. Two copies of the "singleton."
**Cause**: Vite served the same module via two different URLs (one via package import, one via `/@fs/` deep-link), creating two distinct module instances each with their own `let _state`.
**Fix**: park singleton state on `globalThis` under a known key:
```js
const KEY = '__s2d_xxx__';
const state = (globalThis[KEY] ??= { ... });
```
**Lesson**: in dev mode under Vite, module-level `let` is not a reliable singleton. For anything that must be unique per page, use `globalThis`.

## 6. Auto-fit camera reads the first canvas in DOM (size race)
**Symptom**: just-imported image renders as an invisible 5%-zoom dot off-screen. User reports "image disappeared."
**Cause**: `document.querySelector('canvas')` returns the FIRST canvas in DOM order — which is the asset-browser thumbnail (~80×80 px), not the viewport. With viewport reported as 36×22, the fit math collapses to the 0.05 lower clamp.
**Fix**: tag the viewport's WebGPU canvas with `data-s2d-viewport-canvas`; query specifically. Plus: reject canvas measurements below 200×150 (filters out the pre-React-layout snapshot).
**Lesson**: never trust `querySelector` to pick the "right" element. Always target by a specific marker.

## 7. New bones routed to "Default" collection (wrong active collection)
**Symptom**: user imports a character, draws bones, bones land in `Default` collection instead of the character's collection. Visible: hierarchy shows bones under wrong parent.
**Cause**: BoneTool's parent / collection resolver consults selection. After import nothing is selected, so it falls back to `collectionOrder[0]` = `Default`.
**Fix (legacy editor)**: auto-select the imported collection's root bone after import. (In studio: single-rig model makes this issue impossible.)
**Lesson**: when a tool's behavior depends on "active X," the bootstrap state must be explicit. Don't rely on lucky-default fallbacks.

## 8. Auto-remesh hook fires globally, cascades into unrelated collections
**Symptom**: drawing one bone in collection A re-weights meshes in collection B, invalidates rest poses globally, then poses look "broken" everywhere.
**Cause**: `invalidateRestPose()` called with no args clears the whole cache, not just the affected collection. Plus the hook re-weighted *every* mesh in every collection.
**Fix (legacy)**: pass a collectionId; scope the invalidation. (In studio: single rig, single rest pose, less surface.)
**Lesson**: hooks must have a declared scope. A side-effect that "touches everything" is the same as no scope.

## 9. `setBoneTransform` writes bind, not pose (mode ambiguity)
**Symptom**: user drags the bone in Pose mode expecting to author an animation; instead the rest pose itself moves.
**Cause**: `setBoneTransform` always writes to `bone.bind.position`. In animation mode, the user expected a keyframe write. The command had no mode awareness.
**Fix (studio plan)**: explicit mode boundary. Bind writes only happen in setup mode; animation mode wraps the same gesture as a keyframe write at the current time.
**Lesson**: edit-time intent is determined by the active mode. Commands must route to the right write path based on it.

## 10. Browser tab going hidden throttles rAF, breaks automation
**Symptom**: Chrome auto-tests fail intermittently; animations look frozen.
**Cause**: Chrome throttles `requestAnimationFrame` to ~1 Hz when the tab is backgrounded.
**Fix**: tests should activate the tab before frame-counting; renderer should not assume rAF runs at 60 Hz.
**Lesson**: don't write logic that assumes frame cadence. Always use elapsed `dt`.

---

## 11. New schema field forgotten in runtime node constructor
**Symptom**: FABRIK only walked 2 bones up the chain even though the effector had `ikChainLength = 3` set on the data object. Test reported tip at the wrong world position; no error.
**Cause**: `data/schema.js`'s `createBone` was extended with `ikChainLength`, but `core/Bone.js`'s `BoneNode` constructor wasn't updated to copy it into the runtime node. `effectorNode.ikChainLength ?? 2` resolved to `2` because the runtime node never received the field.
**Fix**: every schema field that participates in runtime math must be copied into `BoneNode` (and any other runtime wrapper). Treat the schema + node pair as a single contract.
**Lesson**: when adding a field to a plain-data shape, audit every runtime wrapper that consumes it. Symptom is always silent: the default value masks the absence.

## Add new entries with this template

```
## <number>. <one-line symptom>
**Symptom**: what the user / I saw.
**Cause**: why it happened, mechanistically.
**Fix**: what made it stop.
**Lesson**: the rule to follow next time.
```
