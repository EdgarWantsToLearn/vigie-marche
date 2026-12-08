import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build, transform } from 'esbuild';
import archive from './archive.mjs';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const output = new URL('./dist/server/', import.meta.url);
const [html, worker, client, css] = await Promise.all(['index.html', 'worker.mjs', 'client.js', 'styles.css'].map(read));
const toolsCss = await read('unified-tools.css');
const compilePanel = async name => (await build({
  entryPoints: [fileURLToPath(new URL(name, import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  write: false,
})).outputFiles[0].text;
const assetPath = (name, content) => '/assets/' + createHash('sha256').update(content).digest('hex').slice(0, 12) + '.' + name;
const lazyModules = ['./home-panel.js', './ideas-panel.js', './funds-panel.js', './unified-tools-panel.js', './integrated-portfolio.js'];
const panelAssets = await Promise.all(lazyModules.map(async name => {
  const content = await compilePanel(name);
  return { name, content, path: assetPath('js', content) };
}));
const clientTemplate = (rows, lazyPanels) => {
  const contents = client.replace('/* ARCHIVE_DATA */', () => JSON.stringify(rows));
  return lazyPanels ? panelAssets.reduce((code, { name, path }) => code.replace(name, path), contents) : contents;
};
const compileClient = (rows, lazyPanels) => build({
  stdin: {
    contents: clientTemplate(rows, lazyPanels),
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    sourcefile: 'client.js',
  },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  external: lazyPanels ? panelAssets.map(({ path }) => path) : [],
  write: false,
}).then(result => result.outputFiles[0].text);
const [script, { code: stylesheet }] = await Promise.all([
  compileClient([], true),
  transform(css + '\n' + toolsCss, { loader: 'css', minify: true }),
]);
const scriptPath = assetPath('js', script);
const stylePath = assetPath('css', stylesheet);
const assets = {
  ...Object.fromEntries(panelAssets.map(({ path, content }) => [path, { type: 'text/javascript; charset=utf-8', content }])),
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
  loader: { '.png': 'binary' },
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
});
if (process.argv[2]) {
  const offline = (await compileClient(archive, false)).replace(/<\/script/gi, '<\\/script');
  await writeFile(process.argv[2], html.replace('/* PAGE_STYLE */', () => '<style>' + stylesheet + '</style>')
    .replace('/* CLIENT_CODE */', () => offline));
}
