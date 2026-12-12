# Infinite Canvas CLI

A CLI, SDK and MCP server for editing Infinite Canvas projects and managing media generation workflows.

[简体中文](README.md) · [Commands](docs/COMMANDS.md) · [Native integration](docs/NATIVE_BRIDGE.md) · [Validation scope](docs/CAPABILITIES.md)

This independent project targets basketikun's [Infinite Canvas](https://github.com/basketikun/infinite-canvas). The repository is named Infinite-Canva-CLI; the executable is `ic-canvas`. It is unrelated to the Canva design platform. Most detailed guides and command help currently use Chinese.

## Features

- Nodes, edges, groups, layout, templates, selection and viewport editing.
- Atomic edit batches, revision checks, request replay and persistent document/workspace history.
- Projects, assets, prompts, channels, models, native ZIP archives, backups and recovery.
- Text, image, audio and video task execution, result export, partial outcomes and durable workers.
- Native browser bridge sharing the host's save queue, history and model task engine.
- JSON/JSONL, REPL, MCP, shell completion and TypeScript SDK using shared command schemas.

## Quick start

Use Node.js 22+ and pnpm 11.25.0. Windows / Node.js 24 passes locally. The first Ubuntu CI runs passed on Node.js 22 and 24; Windows is rerunning after a test portability fix. macOS is unverified. Clone this repository, enter its directory, then run:

```sh
pnpm install --frozen-lockfile
pnpm build
node bin/ic-canvas.mjs --help
node bin/ic-canvas.mjs --config ./cli.json --workspace ./canvas-demo project create --id demo --title "Demo"
node bin/ic-canvas.mjs --config ./cli.json --workspace ./canvas-demo project open demo
node bin/ic-canvas.mjs --config ./cli.json node add --id intro --text "Hello, Infinite Canvas"
node bin/ic-canvas.mjs --config ./cli.json inspect
node bin/ic-canvas.mjs --config ./cli.json project export --output ./demo.zip
node bin/ic-canvas.mjs --config ./cli.json project close
```

Target flags precede the subcommand. Document mode edits an explicit JSON file; workspace mode runs without a web app; live mode requires the native host integration and an explicit client/project. See [examples](examples/README.md) and [MCP configuration](docs/MCP.md).

## Distribution and development

This is release candidate `0.1.0-rc.1`. It is not published to npm. Run `pnpm release:prepare` to create a local installation tarball, source archive and checksums. The preserved package name is `@local/infinite-canvas-cli`; install its tarball before importing it from another application.

```sh
pnpm verify
pnpm release:prepare
pnpm smoke:package
```

Windows / Node.js 24 has been tested locally. Ubuntu CI passed on Node.js 22 and 24. The Windows CI run is being repeated after replacing a tar.exe-based test fixture that failed on Unicode temporary paths. macOS is unverified. The 24 protocol fixtures use owned HTTP/SSE loopback providers; real supplier validation is pending. Native integration targets the frozen 1.0.0 snapshot, not arbitrary upstream releases. Rendering is a data-based preview, not a browser screenshot.

See [contributing](CONTRIBUTING.md), [publishing](docs/PUBLISHING.md), [security](SECURITY.md) and [architecture](docs/ARCHITECTURE.md).

## License and attribution

MIT. The immutable 911-file Infinite Canvas 1.0.0 source snapshot by basketikun is preserved under `vendor/infinite-canvas`, with its original copyright notices. See [LICENSE](LICENSE), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [the source manifest](artifacts/source-manifest.json). Independent CLI additions and adapters live in `src/` and `scripts/`.
