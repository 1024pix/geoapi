// Downloads the GeoLite2 Country database from MaxMind into data/.
// See https://dev.maxmind.com/geoip/updating-databases/#directly-downloading-databases

import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

export type DownloadOptions = {
  /** MaxMind account ID */
  accountId: string | undefined;
  /** MaxMind license key */
  licenseKey: string | undefined;
  /** Path of the .mmdb file to write */
  destination?: string;
  fetch?: typeof globalThis.fetch;
};

export type DownloadResult = {
  destination: string;
  size: number;
};

const EDITION = 'GeoLite2-Country';
const DOWNLOAD_URL = `https://download.maxmind.com/geoip/databases/${EDITION}/download`;
const DEFAULT_DESTINATION = fileURLToPath(new URL(`../data/${EDITION}.mmdb`, import.meta.url));
const TAR_BLOCK_SIZE = 512;

/**
 * Downloads the database archive, checks its integrity and writes the .mmdb file it contains.
 */
export async function downloadDatabase({
  accountId,
  licenseKey,
  destination = DEFAULT_DESTINATION,
  fetch = globalThis.fetch,
}: DownloadOptions): Promise<DownloadResult> {
  if (!accountId || !licenseKey) {
    throw new Error('Missing MAX_MIND_ACCOUNT_ID or MAX_MIND_LICENSE_KEY');
  }

  // MaxMind redirects to a presigned URL on another host. fetch follows the redirect and does not send the
  // Authorization header to that other host.
  const authorization = `Basic ${Buffer.from(`${accountId}:${licenseKey}`).toString('base64')}`;
  const download = async (suffix: string): Promise<Buffer> => {
    const response = await fetch(`${DOWNLOAD_URL}?suffix=${suffix}`, { headers: { authorization } });
    if (!response.ok) {
      const status = [response.status, response.statusText].filter(Boolean).join(' ');
      throw new Error(`MaxMind answered ${status} for ${EDITION} (${suffix})`);
    }
    return Buffer.from(await response.arrayBuffer());
  };

  const expectedChecksum = parseChecksum((await download('tar.gz.sha256')).toString('utf8'));
  const archive = await download('tar.gz');

  const actualChecksum = createHash('sha256').update(archive).digest('hex');
  if (actualChecksum !== expectedChecksum) {
    throw new Error(`Checksum mismatch for ${EDITION}: expected ${expectedChecksum}, got ${actualChecksum}`);
  }

  const database = extractFileFromTar(gunzipSync(archive), (name) => name.endsWith('.mmdb'));
  if (!database) {
    throw new Error(`No .mmdb file found in the ${EDITION} archive`);
  }

  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, database);

  return { destination, size: database.length };
}

/**
 * Returns the SHA-256 checksum, in lowercase hexadecimal, of the content of a .sha256 file
 * ("<checksum>  <file name>").
 */
export function parseChecksum(text: string): string {
  const checksum = (text.trim().split(/\s+/)[0] ?? '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(checksum)) {
    throw new Error('MaxMind did not answer with a SHA-256 checksum');
  }
  return checksum;
}

/**
 * Reads an uncompressed tar archive (ustar format) and returns the content of the first regular file whose name is
 * wanted, or null when there is none.
 */
export function extractFileFromTar(tar: Buffer, isWanted: (name: string) => boolean): Buffer | null {
  let offset = 0;

  while (offset + TAR_BLOCK_SIZE <= tar.length) {
    const header = tar.subarray(offset, offset + TAR_BLOCK_SIZE);
    const isEndOfArchive = header.every((byte) => byte === 0);
    if (isEndOfArchive) {
      break;
    }

    const name = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    const size = Number.parseInt(readTarString(header, 124, 12).trim(), 8) || 0;
    const type = readTarString(header, 156, 1);
    const isRegularFile = type === '0' || type === '';

    const contentStart = offset + TAR_BLOCK_SIZE;
    if (contentStart + size > tar.length) {
      throw new Error('The archive is truncated');
    }

    if (isRegularFile && isWanted(prefix ? `${prefix}/${name}` : name)) {
      return tar.subarray(contentStart, contentStart + size);
    }

    offset = contentStart + Math.ceil(size / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;
  }

  return null;
}

function readTarString(header: Buffer, start: number, length: number): string {
  const field = header.subarray(start, start + length);
  const end = field.indexOf(0);
  return field.toString('utf8', 0, end === -1 ? length : end);
}

const isRunFromCommandLine = process.argv[1] === fileURLToPath(import.meta.url);
if (isRunFromCommandLine) {
  try {
    const { destination, size } = await downloadDatabase({
      accountId: process.env.MAX_MIND_ACCOUNT_ID,
      licenseKey: process.env.MAX_MIND_LICENSE_KEY,
    });
    console.log(`${EDITION} database written to ${destination} (${size} bytes)`);
  } catch (error) {
    // A failed download must fail the build: the application cannot start without the database.
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`ERROR: could not download the ${EDITION} database: ${reason}`);
    process.exitCode = 1;
  }
}
