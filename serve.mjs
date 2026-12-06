import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import app from './dist/server/index.js';
import { financeResponse } from './unified-gateway.mjs';
import { openHistoryDatabase } from './local-storage.mjs';

const port = Number(process.env.VIGIE_PORT || 4178);
const marketPort = Number(process.env.VIGIE_MARKET_PORT || 8765);
const db = openHistoryDatabase(process.env.VIGIE_DATA_DIR || fileURLToPath(new URL('./.vigie-data/', import.meta.url)));
const local = { DB: db };
const context = { waitUntil(task) { Promise.resolve(task).catch(error => console.warn('Actualisation', error.message)); } };
const hosts = new Set(['127.0.0.1:' + port, 'localhost:' + port]);
createServer(async (req, res) => {
  try {
    if (!hosts.has(req.headers.host) || !req.url?.startsWith('/') || req.url.startsWith('//')) {
      res.writeHead(400).end();
      return;
    }
    const request = new Request('http://' + req.headers.host + req.url, {
      method: req.method,
      headers: req.headers,
      ...(req.method === 'POST' && { body: Readable.toWeb(req), duplex: 'half' }),
    });
    const response = await financeResponse(request, marketPort) ?? await app.fetch(request, local, context);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500);
    res.end('Erreur du serveur');
  }
}).listen(port, '127.0.0.1', () => process.stdout.write('http://127.0.0.1:' + port + '\n'));

const collect = () => context.waitUntil(app.fetch(new Request('http://127.0.0.1:' + port + '/api/refresh', { method: 'POST' }), local, context));
collect();
setInterval(collect, 120_000).unref();
