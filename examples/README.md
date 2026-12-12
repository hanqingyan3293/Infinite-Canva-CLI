# Examples

Run these from a built source checkout, or replace `node bin/ic-canvas.mjs` with your installed `ic-canvas` executable. Use a new work directory for each experiment.

## Offline batches

```sh
node bin/ic-canvas.mjs --document ./scene.json project create --id scene
node bin/ic-canvas.mjs --document ./scene.json --dry-run apply --input examples/operations.json
node bin/ic-canvas.mjs --document ./scene.json --request-id edit-001 apply --input examples/operations.json
node bin/ic-canvas.mjs --document ./scene.json render --output ./overview.svg
```

Use UTF-8 files for long text. An operation file avoids nested JSON quoting in PowerShell. [operations.json](operations.json) contains a single text-node insertion. Reusing a request ID requires the same target and exact input.

## Workspace SDK

```sh
node examples/sdk-workspace.mjs ./my-sdk-workspace
```

[sdk-workspace.mjs](sdk-workspace.mjs) creates a project, applies a revision-checked edit and confirms a save. [sdk-host.ts](sdk-host.ts) illustrates the CanvasHost interface. External consumers first install a local package tarball, then import `@local/infinite-canvas-cli`.

## Provider configuration and generation

Copy [channel.example.json](channel.example.json) to a private `channels.json`. Replace the endpoint, model names and protocols with a provider you control; the example is a placeholder, not a running server. Leave credentials out of tracked files. Use `schema channel.key` for the exact environment-variable or key-file contract.

```sh
node bin/ic-canvas.mjs --config ./cli.json --workspace ./canvas-demo project create --id demo
node bin/ic-canvas.mjs --config ./cli.json --workspace ./canvas-demo project open demo
node bin/ic-canvas.mjs --config ./cli.json channel import --input ./channels.json
node bin/ic-canvas.mjs --config ./cli.json model list --capability image
node bin/ic-canvas.mjs --config ./cli.json node add --id image-output --type image
node bin/ic-canvas.mjs --config ./cli.json --request-id image-001 generate run image-output --mode image --model GROUP::MODEL --prompt "A quiet forest"
node bin/ic-canvas.mjs --config ./cli.json --jsonl task watch image-001 --timeout 900
node bin/ic-canvas.mjs --config ./cli.json task export image-001 --output ./result.png
node bin/ic-canvas.mjs --config ./cli.json worker stop
```

Replace `GROUP::MODEL` with the exact ID from `model list`. Generation can incur supplier charges. Check task status, partial and outcomes. Stopping the watch does not cancel the task. After a lost receipt, query the original task ID.

## Live host and agents

[native-host.patch](native-host.patch) is tied to the frozen upstream snapshot; review it before applying. Follow [NATIVE_BRIDGE.md](../docs/NATIVE_BRIDGE.md) and [MCP.md](../docs/MCP.md). The bundled [Skill](../skills/ic-canvas-cli/SKILL.md) is optional and is not installed globally.
