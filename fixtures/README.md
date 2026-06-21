# spine2d fixtures

Binary test fixtures consumed by the `@s2d/qa` harness, unit tests
across packages, and Playwright golden tests.

These files are **not** generated automatically — they are authored once
by the asset / format teams (see PLAN.md §3, §5) and committed (or
fetched via Git LFS, TBD) so every developer and CI run sees identical
input bytes.

The loader (`@s2d/qa/fixtures`) walks upward from a caller to find
`pnpm-workspace.yaml` and resolves this directory. Override with the
`S2D_FIXTURES_DIR` env var when running tests against a custom set.

## Canonical fixture set

| File                      | Purpose                                                   | Notes                                       |
| ------------------------- | --------------------------------------------------------- | ------------------------------------------- |
| `simple-character.s2d`    | Smoke fixture: 1 mesh, 4 bones, 1 idle clip               | Renderer / runtime / sampler tests          |
| `simple-character.ktx2`   | Atlas paired with `simple-character.s2d`                  | Single 512×512 page, ETC2 + ASTC            |
| `simple-character.s2dproj`| Editor project mirror of the above (JSON)                 | Document model, undo, save/load tests       |
| `100-elements.s2d`        | Perf rung @ 100 elements (PLAN.md §17 budget target)      | Used by `s2d-bench` integration tests       |
| `500-elements.s2d`        | Perf rung @ 500 elements (editor max scene)               | Stress-tests batcher + bone texture sizing  |
| `weights-extreme.s2d`     | Vertices with 4-bone weights at extremes (0/0/0/255 etc.) | Skinning numeric stability                  |
| `deform-flag.s2d`         | No bones, free-form deform animation only                 | Workflow B (PLAN.md §19)                    |
| `state-machine-locomotion.s2d` | Idle/walk/run with `speed` input + 1D blend tree     | State machine + runtime input tests         |
| `migrate-v1.s2d`          | An older-version file used to exercise format migrations  | `@s2d/format` migration framework           |
| `corrupt-truncated.s2d`   | File truncated mid-mesh — must fail-fast cleanly          | Validator / loader error path               |

## Format

- `.s2d` — binary, FlatBuffers schema from PLAN.md §3.
- `.ktx2` — Basis Universal compressed atlas.
- `.s2dproj` — JSON editor project file.

## Generation

Until the asset pipeline is online, fixtures are produced by:

1. Authoring a small scene in the editor (manual or scripted).
2. Running the exporter to emit `.s2d` + `.ktx2`.
3. Committing the resulting files into this directory.

The fuzz suite (`@s2d/qa/fuzz`) does **not** read these files — it
generates pathological scenes in memory. This directory is reserved for
*reference* inputs whose bytes are part of the regression contract.
