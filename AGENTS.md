# Repository instructions

Keep vendor/infinite-canvas immutable. Verify it with pnpm source:verify; implement adaptations in src/ and scripts/model-adapter.mjs. Preserve upstream licenses and unknown document fields.

Use explicit, isolated test workspaces and loopback ports. Never load a user's default canvas, configuration, provider keys, or unrelated project. Only stop processes whose ownership has been verified.

Build before using bin/ic-canvas.mjs or running tests. Direct tsx source execution bypasses build adapters. Use focused tests while editing and pnpm verify at delivery boundaries.

Do not describe loopback providers as real supplier validation. Keep docs/CAPABILITIES.md and artifacts/validation.json factual. GitHub metadata preparation must not push or edit a remote unless the user authorizes publication.
