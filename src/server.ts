import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { getClientIp } from './client-ip.ts';
import type { LookupCountry } from './country-lookup.ts';

/** The part of the logger that the server needs. */
export type RequestLogger = {
  info: (fields: object, message: string) => void;
  error: (fields: object, message: string) => void;
};

export type ServerDependencies = {
  lookupCountry: LookupCountry;
  logger: RequestLogger;
};

const ME_PATH = /^\/me\/?$/i;

/**
 * Creates the HTTP server. It is not listening yet.
 */
export function createServer(dependencies: ServerDependencies): Server {
  return http.createServer((request, response) => {
    try {
      handleRequest(request, response, dependencies);
    } catch (error) {
      dependencies.logger.error({ err: error }, 'Request handling error');
      if (!response.headersSent) {
        response.writeHead(500);
      }
      response.end();
    }
  });
}

function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  { lookupCountry, logger }: ServerDependencies,
): void {
  const isReadMethod = request.method === 'GET' || request.method === 'HEAD';
  const path = (request.url ?? '').split('?')[0] ?? '';

  if (!isReadMethod || !ME_PATH.test(path)) {
    response.writeHead(404);
    response.end();
    return;
  }

  const country = lookupCountry(getClientIp(request));
  const body = JSON.stringify(country ? { country } : {});

  response.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  response.end(request.method === 'HEAD' ? undefined : body);

  // The IP address is personal data: only the country is logged.
  if (country) {
    logger.info({ country }, 'IP address matched with country');
  } else {
    logger.info({ country: '-' }, 'Could not match IP address with country');
  }
}
