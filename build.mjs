import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build, transform } from 'esbuild';
import archive from './archive.mjs';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const output = new URL('./dist/server/', import.meta.url);
const [html, worker, client, css] = await Promise.all(['index.html', 'worker.mjs', 'client.js', 'styles.css'].map(read));
const compileClient = rows => build({
  stdin: {
    contents: client.replace('/* ARCHIVE_DATA */', () => JSON.stringify(rows)),
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    sourcefile: 'client.js',
  },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  write: false,
}).then(result => result.outputFiles[0].text);
const [script, { code: stylesheet }] = await Promise.all([
  compileClient([]),
  transform(css, { loader: 'css', minify: true }),
]);
const assetPath = (name, content) => '/assets/' + createHash('sha256').update(content).digest('hex').slice(0, 12) + '.' + name;
const scriptPath = assetPath('js', script);
const stylePath = assetPath('css', stylesheet);
const assets = {
  [scriptPath]: { type: 'text/javascript; charset=utf-8', content: script },
  [stylePath]: { type: 'text/css; charset=utf-8', content: stylesheet },
};
const page = html.replace('/* PAGE_STYLE */', '<link rel="stylesheet" href="' + stylePath + '">')
  .replace('<script type="module">/* CLIENT_CODE */</script>', '<script type="module" src="' + scriptPath + '"></script>');
await mkdir(output, { recursive: true });
await build({
  stdin: {
    contents: worker.replace('/* PAGE_HTML */', () => JSON.stringify(page)).replace('/* PAGE_ASSETS */', () => JSON.stringify(assets)),
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    sourcefile: 'worker.mjs',
  },
  outfile: fileURLToPath(new URL('index.js', output)),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  conditions: ['workerd'],
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
});
if (process.argv[2]) {
  const offline = (await compileClient(archive)).replace(/<\/script/gi, '<\\/script');
  await writeFile(process.argv[2], html.replace('/* PAGE_STYLE */', () => '<style>' + stylesheet + '</style>')
    .replace('/* CLIENT_CODE */', () => offline));
}
