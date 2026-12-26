import { build } from 'esbuild';
import { HOST_BUILD, CLIENT_BUILD } from './build-config.mjs';
import { rm } from 'node:fs/promises';
await rm('lib', { recursive: true, force: true });
await Promise.all([build(HOST_BUILD), build(CLIENT_BUILD)]);
await import('./verify.mjs');
