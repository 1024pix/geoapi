import type { IncomingHttpHeaders } from 'node:http';

/** The parts of an HTTP request that are needed to find the IP address of the client. */
export type RequestWithClientAddress = {
  headers: IncomingHttpHeaders;
  socket: { remoteAddress?: string | undefined };
};

const IPV4_MAPPED_PREFIX = /^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i;

/**
 * Returns the IP address of the client that made the request, or an empty string when it is unknown.
 *
 * The application runs behind proxies, which list the addresses the request went through in X-Forwarded-For:
 * the first one is the client. Without the header, the address of the connection is used.
 */
export function getClientIp(request: RequestWithClientAddress): string {
  const header = request.headers['x-forwarded-for'];
  const forwardedFor = Array.isArray(header) ? header[0] : header;
  const firstForwardedIp = forwardedFor?.split(',')[0]?.trim();
  const ip = firstForwardedIp || request.socket.remoteAddress || '';

  return ip.replace(IPV4_MAPPED_PREFIX, '');
}
