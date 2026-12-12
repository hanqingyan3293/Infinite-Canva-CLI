# Release preparation

The source repository is available on GitHub at [hanqingyan3293/Infinite-Canva-CLI](https://github.com/hanqingyan3293/Infinite-Canva-CLI), on the `main` branch. The package remains a release candidate; no GitHub Release or npm registry publication has been made.

## Verify a clean checkout

Use Node.js 24 and pnpm 11.25.0:

```sh
pnpm install --frozen-lockfile
pnpm verify
pnpm audit:publication
pnpm release:prepare
pnpm smoke:package
```

`pnpm verify` checks the immutable vendor manifest, builds, typechecks, runs tests and audits publication boundaries. A timestamped result is written to ignored `output/publication-check.json`. `pnpm release:prepare` creates a local CLI tarball, source archive, SHA-256 sums and a manifest in ignored `release/`. `pnpm smoke:package` extracts the tarball into a separate temporary consumer and checks the installed CLI and SDK.

The npm-format tarball is a convenience for local distribution. Package name `@local/infinite-canvas-cli` and `private: true` are preserved for native integration compatibility; the workflow does not publish it to the npm registry.

## GitHub metadata

[repository-metadata.json](../repository-metadata.json) records the applied About description, topics and issue labels. To intentionally update them later, run `node scripts/apply-github-metadata.mjs OWNER/REPO` via the GitHub CLI.

The workflow under `.github/workflows/release-artifacts.yml` is manual. It only validates and uploads build artifacts; it does not create a GitHub Release or publish to a package registry. CI under `.github/workflows/ci.yml` runs on pushes and pull requests.

Before creating a version tag, update `package.json`, the CLI/MCP version strings, `CHANGELOG.md` and validation status together. Record actual CI/provider limits. Never claim a GitHub release, supplier test or platform check before it exists.
