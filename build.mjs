import { mkdir, readFile, writeFile } from 'node:fs/promises';
import archive from './archive.mjs';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const output = new URL('./dist/server/', import.meta.url);
const [html, worker, client, edgar] = await Promise.all(['index.html', 'worker.mjs', 'client.js', 'edgar.mjs'].map(read));
const script = client.replace('/* ARCHIVE_DATA */', () => JSON.stringify(archive).replaceAll('<', '\\u003c'));
const page = html.replace('/* CLIENT_CODE */', () => script);
await mkdir(output, { recursive: true });
const entrypoint = worker.replace(/^import .*;\r?\n/gm, '').replace('/* PAGE_HTML */', () => JSON.stringify(page));
const edgarModule = edgar.replace(/^export /gm, '');
await writeFile(new URL('index.js', output), edgarModule + '\nconst archive = ' + JSON.stringify(archive) + ';\n' + entrypoint);
if (process.argv[2]) await writeFile(process.argv[2], page);
