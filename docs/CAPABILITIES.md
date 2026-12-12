# Capabilities and validation

The CLI has three execution modes: explicit JSON document, standalone native workspace, and an explicitly selected live browser host. Command discovery and schemas report mode restrictions at runtime. Build the package before using its installed CLI; direct source execution skips build-time adapters.

## Implemented areas

- Atomic document/workspace/live edits, revision checks, idempotent request replay and history.
- Nodes, edges, groups, layout, selection, viewport, templates and data-based previews.
- Projects, asset library, prompt library, native archives, backup, restore and reference-safe cleanup.
- Text/image/audio/video task submission, task records, workers, result export, partial outcomes and recovery.
- Browser bridge and host adapter for the matching Infinite Canvas host snapshot.
- Shared command schemas across CLI, SDK, REPL and MCP.

## Evidence and limits

The independent development candidate completed 30 automated tests on Windows with Node.js 24. It also completed an installed-package smoke journey and focused native-browser journeys. Re-run results for this publication copy are recorded locally under ignored `output/` after `pnpm verify`. The checked-in summary is in [validation.json](../artifacts/validation.json); GitHub CI must be evaluated from its actual run.

The 24 built-in model protocol adapters have local HTTP/SSE loopback coverage. These fixtures prove local request/response and task handling only; **real external supplier validation is pending**. No paid or credentialed supplier calls are included in CI.

Live host integration targets the immutable Infinite Canvas 1.0.0 snapshot with protocol 12 and archive v4. Other host versions require compatibility review. Live undo/redo and edit replay are scoped to the current host page session. Generated results retain their task records; changed nodes are not silently overwritten. Image previews render actual image data where available; audio and video are structural placeholders, not browser screenshots.

The first GitHub Ubuntu runs passed on Node.js 22 and 24. The initial Windows run exposed a test fixture dependency on `tar.exe` handling Unicode temporary paths; the fixture now creates its archive with the pinned JavaScript tar library and is awaiting the Windows rerun. macOS and broad production certification remain unverified.

See [commands](COMMANDS.md), [recovery](RECOVERY.md), [host adapter](HOST_ADAPTER.md) and [native bridge](NATIVE_BRIDGE.md) for operational requirements.
