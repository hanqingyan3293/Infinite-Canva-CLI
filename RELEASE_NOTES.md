# 0.1.0-rc.1

This candidate provides an independent Infinite Canvas CLI, SDK, REPL and MCP server. It supports document/workspace editing and native live integration, media/task workflows, archives and recovery.

## Installation

Download the installation tarball and SHA256SUMS.txt from an actual release when one exists, verify its digest, then install in an application directory:

```sh
npm install /absolute/path/to/local-infinite-canvas-cli-0.1.0-rc.1.tgz
npx --no-install ic-canvas --help
```

Use Node.js 24. The source archive requires `pnpm install --frozen-lockfile` and `pnpm build`. Both archives preserve MIT notices. No npm registry publication is implied.

Native live mode needs the host patch and bridge plugin; see [NATIVE_BRIDGE.md](docs/NATIVE_BRIDGE.md). Existing workspaces should be backed up before integration.

## Validation limits

The automated suite uses owned HTTP/SSE fixtures. Real supplier validation is pending. Windows/Node.js 24 was tested locally; GitHub CI results must be read from the actual run. macOS is not verified. See [CAPABILITIES.md](docs/CAPABILITIES.md) and the validation artifact attached to a candidate, when available.
