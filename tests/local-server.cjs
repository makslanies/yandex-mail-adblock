const { createServer } = require('node:http');
const { once } = require('node:events');

async function startServer() {
  const requests = [];
  const state = { version: "empty", rules: [], unavailable: false, submissionStatus: 201 };
  const server = createServer(async (request, response) => {
    if (request.method === 'GET') {
      response.writeHead(state.unavailable ? 503 : 200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ version: state.version, rules: state.rules }));
      return;
    }
    request.setEncoding('utf8');
    let body = '';
    for await (const chunk of request) body += chunk;
    requests.push({ method: request.method, path: request.url, body });
    response.writeHead(state.submissionStatus, { 'Content-Type': 'application/json' });
    response.end('{"ok":true}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${server.address().port}/rules`,
    requests,
    state,
    async stop() {
      server.close();
      server.closeAllConnections();
      await once(server, 'close');
    }
  };
}

module.exports = { startServer };
