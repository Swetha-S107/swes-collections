import type { IncomingMessage, ServerResponse } from 'node:http';
import app, { serverReady } from '../server';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  await serverReady;
  return app(req, res);
}
