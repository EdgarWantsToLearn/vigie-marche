import { mkdir, readFile, writeFile } from 'node:fs/promises';
import archive from './archive.mjs';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const output = new URL('./dist/server/', import.meta.url);
const [html, worker, client, edgar, amf] = await Promise.all(['index.html', 'worker.mjs', 'client.js', 'edgar.mjs', 'amf.mjs'].map(read));
const script = client.replace('/* ARCHIVE_DATA */', () => JSON.stringify(archive).replaceAll('<', '\\u003c'));
const page = html.replace('/* CLIENT_CODE */', () => script);
await mkdir(output, { recursive: true });
const withoutImports = source => source.replace(/^import .*;\r?\n/gm, '');
const entrypoint = withoutImports(worker).replace('/* PAGE_HTML */', () => JSON.stringify(page));
const feeds = [edgar, amf].map(source => withoutImports(source).replace(/^export /gm, '')).join('\n');
await writeFile(new URL('index.js', output), feeds + '\nconst archive = ' + JSON.stringify(archive) + ';\n' + entrypoint);
if (process.argv[2]) await writeFile(process.argv[2], page);
