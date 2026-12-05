import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import archive from './archive.mjs';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const output = new URL('./dist/server/', import.meta.url);
const [html, worker, client] = await Promise.all(['index.html', 'worker.mjs', 'client.js'].map(read));
const script = client.replace('/* ARCHIVE_DATA */', () => JSON.stringify(archive).replaceAll('<', '\\u003c'));
const page = html.replace('/* CLIENT_CODE */', () => script);
await mkdir(output, { recursive: true });
await build({
  stdin: {
    contents: worker.replace('/* PAGE_HTML */', () => JSON.stringify(page)),
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    sourcefile: 'worker.mjs',
  },
  outfile: fileURLToPath(new URL('index.js', output)),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  conditions: ['workerd'],
  target: 'es2022',
});
if (process.argv[2]) await writeFile(process.argv[2], page);
