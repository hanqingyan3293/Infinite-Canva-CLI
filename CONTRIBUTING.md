# Contributing

Use Node.js 24, pnpm 11.25.0 and Git. Start from a clean clone:

```sh
pnpm install --frozen-lockfile
pnpm verify
```

The repository-local pnpm policy allows the pinned sharp install hook. No global build policy is changed. Dependencies are exact versions; update the lockfile deliberately.

## Development

Build with `pnpm build`, then use `node bin/ic-canvas.mjs`. Build adapters supply upstream logging, atomic storage and model-result behavior. Direct tsx execution bypasses these adapters and is only for focused debugging.

Keep `vendor/infinite-canvas` byte-for-byte unchanged; `pnpm source:verify` checks it. Put changes in `src/` and the explicit build adapters. New commands must share input validation, errors and output contracts across CLI/SDK/MCP. Preserve unknown document fields and never silently switch targets or repeat uncertain supplier submissions.

Use isolated temporary workspaces and loopback ports. The test suite uses owned provider fixtures; do not introduce real keys, paid calls or access to default user workspaces. Run focused tests while editing, then `pnpm verify` at a delivery boundary. It verifies provenance, builds, typechecks, runs the suite and audits public source files. Local receipts are written under ignored `output/`.

## Pull requests

Explain the concrete problem, resulting behavior, relevant tests and limitations. Include a regression test for behavior changes where it can prove the failure. Do not add tests that merely restate a small documentation or formatting change. Update command schemas and guides when behavior changes.

Do not commit workspaces, credentials, raw local browser receipts, build inputs, node_modules, generated bundles or installation tarballs. Use the issue forms for reproducible bugs and feature requests. Security issues follow [SECURITY.md](SECURITY.md).

## Release preparation

Run `pnpm release:prepare` and `pnpm smoke:package` after verification. See [PUBLISHING.md](docs/PUBLISHING.md). The workflows only validate and upload build artifacts; pushing a tag does not automatically create a public release or publish an npm package.
