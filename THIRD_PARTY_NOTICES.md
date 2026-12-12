# Third-party notices

## Infinite Canvas source

This CLI reuses and adapts source from [basketikun's Infinite Canvas project](https://github.com/basketikun/infinite-canvas) under the MIT License. The frozen 1.0.0 source snapshot contains 911 files. Its SHA256 is in artifacts/source-manifest.json. The MIT text is in LICENSE. Copyright notices in the snapshot remain intact.

The independent CLI additions and adapters are in src. The vendored snapshot is immutable.

## Direct runtime dependencies

Versions are pinned in package.json and pnpm-lock.yaml. These dependencies are installed as separate packages and are not bundled into the CLI artifact. Their declared package licenses are:

| Package | Version | Declared license |
|---|---:|---|
| @modelcontextprotocol/server | 2.5.0 | Apache-2.0 |
| @noble/hashes | 2.0.1 | MIT |
| aws4fetch | 1.0.20 | MIT |
| axios | 1.13.2 | MIT |
| commander | 14.0.2 | MIT |
| eventsource-parser | 3.0.6 | MIT |
| fast-json-stable-stringify | 2.1.0 | MIT |
| fflate | 0.8.2 | MIT |
| file-type | 21.1.1 | MIT |
| fs-native-extensions | 1.5.3 | Apache-2.0 |
| ipaddr.js | 2.3.0 | MIT |
| marked | 17.0.1 | MIT |
| mediainfo.js | 0.3.9 | BSD-2-Clause |
| mime | 4.1.0 | MIT |
| modern-tar | 0.7.6 | MIT |
| nanoid | 5.1.6 | MIT |
| npm-package-arg | 13.0.2 | ISC |
| proper-lockfile | 4.1.2 | MIT |
| semver | 7.7.3 | ISC |
| sharp | 0.34.5 | Apache-2.0 |
| winston | 3.19.0 | MIT |
| zod | 3.25.76 | MIT |
| zod4 | 4.2.0 | MIT |

Transitive dependencies retain their own package notices in the package manager installation. Review all direct and transitive package metadata for the intended redistribution jurisdiction. The CLI package MIT license does not replace upstream or dependency licenses.
