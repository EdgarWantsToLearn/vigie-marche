import { createServer } from 'node:http';
import app from './dist/server/index.js';
import { companyMarketResponse } from './quote-bridge.mjs';

const port = Number(process.env.VIGIE_PORT || 4178);
const marketPort = Number(process.env.VIGIE_MARKET_PORT || 8765);
createServer(async (req, res) => {
  try {
    const request = new Request('http://127.0.0.1:' + port + req.url, { method: req.method });
    const response = new URL(request.url).pathname === '/api/company-market'
      ? await companyMarketResponse(request, marketPort)
      : await app.fetch(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500);
    res.end('Erreur du serveur');
  }
}).listen(port, '127.0.0.1', () => process.stdout.write('http://127.0.0.1:' + port + '\n'));
