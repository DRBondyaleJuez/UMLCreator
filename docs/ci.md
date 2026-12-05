# Diagrams in CI

The repository root is also a GitHub Action (`action.yml`). In any repository it:

1. finds every `*.diagram.yaml`, validates it and renders it to a folder (the job fails when a
   diagram has errors, with `file:line` messages in the log);
2. on pull requests, draws each changed diagram **before** (the base commit) and **after** (the
   pull request) as PNG, and posts one comment with them side by side. Later pushes to the pull
   request update that same comment.

## Use it in another repository

Add `.github/workflows/diagrams.yml`:

```yaml
name: Diagrams

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: write # push the preview images to the diagram-previews branch
  pull-requests: write # write the comment

jobs:
  diagrams:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: DRBondyaleJuez/UMLCreator@main
        with:
          paths: docs # folders to search; default: the whole repository
      # Optional: keep the rendered SVGs as a downloadable artifact.
      - uses: actions/upload-artifact@v4
        with:
          name: diagrams
          path: rendered-diagrams
```

| Input             | Default               | Meaning                                     |
| ----------------- | --------------------- | ------------------------------------------- |
| `paths`           | `.`                   | Folders to search, separated by spaces.     |
| `output-dir`      | `rendered-diagrams`   | Where the images go, mirroring the folders. |
| `format`          | `svg`                 | `svg` or `png` for `output-dir`.            |
| `comment`         | `true`                | Post before/after images on pull requests.  |
| `previews-branch` | `diagram-previews`    | Branch that stores the comment's images.    |
| `github-token`    | `${{ github.token }}` | Token for pushing images and commenting.    |

Output: `changed`, the number of diagrams the pull request changes.

## How the comment gets its images

A comment can only show images that have an address. The action pushes the PNGs to the
`diagram-previews` branch (created on first use, in folders `pr-<number>/<commit>/`) and links to
them; the branch holds nothing else and can be deleted at any time (old comments then lose their
images). Readers need access to the repository to see them, as with any file in it.

Pull requests from **forks** get a read-only token from GitHub, so there the action renders and
validates but skips the comment with a warning instead of failing.

## The same from the command line

```powershell
pnpm dstudio ci render docs --out rendered-diagrams
pnpm dstudio ci diff --base origin/main --out diagram-diff
```

`ci diff` compares the files on disk with the `--base` commit and writes `before`/`after` PNGs and
`comment.md` to `--out`; `--image-url` sets the address the comment links the images to.
