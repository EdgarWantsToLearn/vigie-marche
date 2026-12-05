import { createServer } from 'node:http';
import app from './dist/server/index.js';

const port = Number(process.env.VIGIE_PORT || 4178);
createServer(async (req, res) => {
  try {
    const response = await app.fetch(new Request('http://127.0.0.1:' + port + req.url, { method: req.method }));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500);
    res.end('Erreur du serveur');
  }
}).listen(port, '127.0.0.1', () => process.stdout.write('http://127.0.0.1:' + port + '\n'));
