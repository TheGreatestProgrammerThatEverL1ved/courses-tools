import { access, cp, rm } from 'node:fs/promises';
import { join } from 'node:path';

// npm runs a workspace's build command from that workspace's directory.
const source = join(process.cwd(), 'public');
const destination = join(process.cwd(), 'dist');

await access(join(source, 'index.html'));
await rm(destination, { recursive: true, force: true });
await cp(source, destination, { recursive: true });
