# Architecture and source

The repository keeps the CLI implementation separate from the Infinite Canvas application source it adapts.

- `src/cli` parses commands and formats JSON/JSONL output.
- `src/core` implements command contracts, documents, edits, archives, tasks, recovery and validation.
- `src/adapters` connects document, workspace and live targets to shared command handling.
- `src/browser` exposes the small host-facing browser adapter.
- `vendor/infinite-canvas` is the immutable upstream source snapshot.
- `scripts/build.mjs` uses esbuild aliases and explicit adapters for upstream storage records, logging and model results.

The frozen source is Infinite Canvas 1.0.0, agent protocol 12, archive v4. Its 911 files are checked against [source-manifest.json](../artifacts/source-manifest.json). This is a provenance record for the included snapshot, not a claim that it is the latest upstream release. Keep vendor byte-for-byte unchanged; put adaptations in `src/` and build scripts.

## Execution modes

`document` edits one explicitly named JSON document with file locking and durable transaction records. It does not submit model requests.

`workspace` uses the native filesystem storage model in a standalone directory. A single owner holds the lock. Long-running generation may use a dedicated worker so it can continue after the initiating terminal exits.

`live` binds an explicit local service URL, browser client ID and project ID. The bridge operates through the host's CanvasSession and can reuse its save queue and model task engine. The host patch is version-specific; confirm compatibility before applying it.

## Built package boundary

The supported CLI entry is `bin/ic-canvas.mjs` loading generated files from `dist/`. Esbuild plugins replace selected upstream imports and package aliases; running TypeScript directly with tsx does not apply these transformations. Install and runtime examples should use the built package.

The `@local/infinite-canvas-cli` scope is retained for compatibility with the host patch and SDK examples. It is not an npm registry namespace promised by this repository. Local tarballs can be installed directly; registry publication is not configured.

## Safety boundaries

Targets are explicit and remain fixed for an MCP or REPL session. A lost submission receipt is not permission to send the request again. Cancellation and remote supplier cancellation are separate states. Workspace backups may contain provider secrets. See [SECURITY.md](../SECURITY.md) and [recovery](RECOVERY.md).
