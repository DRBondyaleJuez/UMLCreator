# Contributing

Work through [docs/roadmap.md](docs/roadmap.md) one subtask at a time: one commit per subtask with
the Conventional Commit message the roadmap gives, one branch and one pull request per phase. Before
committing, run:

```sh
pnpm format && pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

## Snapshot tests

Some tests compare output with files committed to the repo, so an accidental change fails loudly:

| What                         | Snapshot files                                     | Compared as                                                   |
| ---------------------------- | -------------------------------------------------- | ------------------------------------------------------------- |
| Rendered SVG of each example | `packages/render/src/__snapshots__/examples/*.svg` | text, line by line                                            |
| The same SVG as an image     | `packages/render/src/__snapshots__/examples/*.png` | pixel by pixel, with a small tolerance                        |
| JSON Schema                  | `packages/core/schema/v1.json`                     | text (regenerate with `pnpm schema`)                          |
| Character widths             | `packages/render/src/fontMetrics.ts`               | none; regenerate with `pnpm --filter @diagram/render metrics` |

Every file in `examples/` is rendered in the light and the dark theme.

### When a visual snapshot test fails

1. Read the SVG diff in the test output. Each shape, line and label is on its own line, so the diff
   names what moved, e.g. `fill="#dbeafe"` became `fill="#bfdbfe"`.
2. For an image failure, open the folder the message names (`packages/render/.visual-diff/`,
   ignored by git). It has `<name>.actual.png`, what was drawn now, and `<name>.diff.png`, with the
   changed pixels in red.
3. Decide:
   - **The change is a mistake:** fix the code and run the tests again.
   - **The change is on purpose** (a new colour, better spacing, a new example): update the
     snapshots, look at the new images, and commit them with the code change.

```sh
pnpm test:update
git diff --stat packages/render/src/__snapshots__/
```

`-u` rewrites every snapshot that differs, so run it only once the remaining failures are all
intended. New examples get their snapshots written on the first local run. CI never writes
snapshots: a missing one fails the build.

## Adding an example

Add `examples/<type>-<topic>.diagram.yaml`, check it with `pnpm dstudio validate`, render it with
`pnpm dstudio render`, then run `pnpm test` to create its snapshots and commit them.
