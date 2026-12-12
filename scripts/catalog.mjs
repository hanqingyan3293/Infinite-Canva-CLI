import {writeFile} from 'node:fs/promises';
import {discoverCommands,describeCommand} from '../dist/index.js';
const catalog=discoverCommands();
await writeFile(new URL('../artifacts/command-catalog.json',import.meta.url),JSON.stringify({...catalog,schemas:catalog.catalog.map(command=>describeCommand(command.command))},null,2)+String.fromCharCode(10));
