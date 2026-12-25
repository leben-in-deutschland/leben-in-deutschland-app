// ADR-054. Explicitly opt in on loopback. Never ship payment routes in the static site or Capacitor apps.
import { createServer } from 'node:http';
import { realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import next from 'next';
import { catalogue, checkout } from './material-checkout.mjs';

const hostname = '127.0.0.1';
const port = 3918;
const origin = `http://${hostname}:${port}`;
const directory = await realpath(process.env.LID_MATERIAL_DIR || process.env.HIVE_ARTIFACTS || '.');
if ((directory + sep).startsWith(resolve('../..') + sep)) throw new Error('Set LID_MATERIAL_DIR outside the repository.');
const payments = checkout({ origin, directory, prices: await catalogue() });
process.env.NEXT_PUBLIC_MATERIAL_PREVIEW = 'sandbox';
const app = next({ dev: true, hostname, port, webpack: true });
await app.prepare();
const site = app.getRequestHandler();
createServer((req, res) => {
    if (req.url.startsWith('/api/material/')) return payments(req, res);
    return site(req, res);
}).listen(port, hostname, () => console.log(`Stripe sandbox only: ${origin}/#material`));
