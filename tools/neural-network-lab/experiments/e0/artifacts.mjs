import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Окрема директорія дозволяє review не перезаписувати історичні виміри E0.
export const artifacts = process.env.E0_ARTIFACTS
  ? pathToFileURL(`${resolve(process.env.E0_ARTIFACTS)}/`)
  : new URL('./artifacts/', import.meta.url);
export const artifact = name => new URL(name, artifacts);
export const prepareArtifacts = () => mkdir(artifacts, { recursive: true });
