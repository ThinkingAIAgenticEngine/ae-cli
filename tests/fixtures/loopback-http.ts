import assert from 'node:assert/strict';
import { once } from 'node:events';
import http, { type IncomingMessage } from 'node:http';

type LoopbackHandler = (url: URL, request: IncomingMessage) => Response | Promise<Response>;

export function deferResponse() {
  let markStarted!: () => void;
  let complete!: (response: Response) => void;
  const started = new Promise<void>(resolve => { markStarted = resolve; });
  const response = new Promise<Response>(resolve => { complete = resolve; });
  return {
    complete,
    respond: () => { markStarted(); return response; },
    waitForRequest(operation: Promise<unknown>) {
      return Promise.race([
        started,
        operation.then(() => assert.fail('The operation completed without reaching the deferred HTTP response')),
      ]);
    },
  };
}

export async function startLoopbackHttp(handler: LoopbackHandler) {
  let failure: unknown;
  const server = http.createServer(async (request, response) => {
    try {
      const result = await handler(new URL(request.url!, host), request);
      const body = Buffer.from(await result.arrayBuffer());
      response.writeHead(result.status, Object.fromEntries(result.headers)).end(body);
    } catch (error) {
      failure ??= error;
      response.destroy();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const host = `http://127.0.0.1:${address.port}`;
  return {
    host,
    async close() {
      const closed = new Promise<void>((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
      });
      server.closeAllConnections();
      await closed;
      if (failure) throw failure;
    },
  };
}
