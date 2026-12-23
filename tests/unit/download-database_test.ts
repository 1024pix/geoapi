import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import { expect } from 'chai';
import sinon from 'sinon';

import {
  downloadDatabase,
  type DownloadOptions,
  extractFileFromTar,
  parseChecksum,
} from '../../scripts/download-database.ts';

const DOWNLOAD_URL = 'https://download.maxmind.com/geoip/databases/GeoLite2-Country/download';

type TarEntry = {
  name: string;
  prefix?: string;
  type?: string;
  content?: string | Buffer;
};

type Archive = {
  archive: Buffer;
  checksum: string;
};

describe('Unit | download-database', function () {
  describe('#parseChecksum', function () {
    it('returns the checksum of a .sha256 file', function () {
      // given
      const checksum = 'a'.repeat(64);

      // when
      const result = parseChecksum(`${checksum}  GeoLite2-Country_20261222.tar.gz\n`);

      // then
      expect(result).to.equal(checksum);
    });

    it('returns the checksum in lowercase', function () {
      // when
      const result = parseChecksum('AB'.repeat(32));

      // then
      expect(result).to.equal('ab'.repeat(32));
    });

    it('throws when the content is not a SHA-256 checksum', function () {
      // when
      const call = () => parseChecksum('Invalid license key');

      // then
      expect(call).to.throw('MaxMind did not answer with a SHA-256 checksum');
    });
  });

  describe('#extractFileFromTar', function () {
    it('returns the content of the wanted file', function () {
      // given
      const tar = createTar([
        { name: 'GeoLite2-Country_20261222/', type: '5' },
        { name: 'GeoLite2-Country_20261222/LICENSE.txt', content: 'license' },
        { name: 'GeoLite2-Country_20261222/GeoLite2-Country.mmdb', content: 'database content' },
        { name: 'GeoLite2-Country_20261222/COPYRIGHT.txt', content: 'copyright' },
      ]);

      // when
      const content = extractFileFromTar(tar, (name) => name.endsWith('.mmdb'));

      // then
      expect(content?.toString()).to.equal('database content');
    });

    it('returns a file whose size is a multiple of the block size', function () {
      // given
      const database = Buffer.alloc(1024, 7);
      const tar = createTar([
        { name: 'before.txt', content: Buffer.alloc(512, 1) },
        { name: 'GeoLite2-Country.mmdb', content: database },
      ]);

      // when
      const content = extractFileFromTar(tar, (name) => name.endsWith('.mmdb'));

      // then
      expect(content?.equals(database)).to.equal(true);
    });

    it('uses the prefix field of long file names', function () {
      // given
      const tar = createTar([{ name: 'GeoLite2-Country.mmdb', prefix: 'some/long/directory', content: 'database' }]);
      const isWanted = sinon.stub<[string], boolean>().returns(true);

      // when
      extractFileFromTar(tar, isWanted);

      // then
      sinon.assert.calledOnceWithExactly(isWanted, 'some/long/directory/GeoLite2-Country.mmdb');
    });

    it('ignores entries that are not regular files', function () {
      // given
      const tar = createTar([{ name: 'directory.mmdb/', type: '5' }]);

      // when
      const content = extractFileFromTar(tar, (name) => name.includes('.mmdb'));

      // then
      expect(content).to.equal(null);
    });

    it('returns null when no file is wanted', function () {
      // given
      const tar = createTar([{ name: 'LICENSE.txt', content: 'license' }]);

      // when
      const content = extractFileFromTar(tar, (name) => name.endsWith('.mmdb'));

      // then
      expect(content).to.equal(null);
    });

    it('throws when the archive is truncated', function () {
      // given
      const tar = createTar([{ name: 'GeoLite2-Country.mmdb', content: Buffer.alloc(2000, 7) }]).subarray(0, 1024);

      // when
      const call = () => extractFileFromTar(tar, (name) => name.endsWith('.mmdb'));

      // then
      expect(call).to.throw('The archive is truncated');
    });
  });

  describe('#downloadDatabase', function () {
    let directory: string;
    let destination: string;

    beforeEach(async function () {
      directory = await mkdtemp(path.join(os.tmpdir(), 'geoapi-test-'));
      destination = path.join(directory, 'data', 'GeoLite2-Country.mmdb');
    });

    afterEach(async function () {
      await rm(directory, { recursive: true, force: true });
    });

    it('writes the database of the archive to the destination', async function () {
      // given
      const fetch = createFetch(
        createArchive([
          { name: 'GeoLite2-Country_20261222/LICENSE.txt', content: 'license' },
          { name: 'GeoLite2-Country_20261222/GeoLite2-Country.mmdb', content: 'database content' },
        ]),
      );

      // when
      const result = await downloadDatabase({ accountId: '123456', licenseKey: 'secret', destination, fetch });

      // then
      expect(await readFile(destination, 'utf8')).to.equal('database content');
      expect(result).to.deep.equal({ destination, size: 16 });
    });

    it('authenticates with the account ID and the license key', async function () {
      // given
      const fetch = createFetch(createArchive([{ name: 'GeoLite2-Country.mmdb', content: 'database' }]));

      // when
      await downloadDatabase({ accountId: '123456', licenseKey: 'secret', destination, fetch });

      // then
      const expectedOptions = {
        headers: { authorization: `Basic ${Buffer.from('123456:secret').toString('base64')}` },
      };
      sinon.assert.calledTwice(fetch);
      sinon.assert.calledWithExactly(fetch.firstCall, `${DOWNLOAD_URL}?suffix=tar.gz.sha256`, expectedOptions);
      sinon.assert.calledWithExactly(fetch.secondCall, `${DOWNLOAD_URL}?suffix=tar.gz`, expectedOptions);
    });

    const incompleteCredentials: Pick<DownloadOptions, 'accountId' | 'licenseKey'>[] = [
      { accountId: undefined, licenseKey: 'secret' },
      { accountId: '123456', licenseKey: '' },
    ];
    incompleteCredentials.forEach(function (credentials) {
      it(`fails without calling MaxMind when credentials are ${JSON.stringify(credentials)}`, async function () {
        // given
        const fetch = sinon.stub<Parameters<typeof globalThis.fetch>, Promise<Response>>();

        // when
        const error = await catchError(downloadDatabase({ ...credentials, destination, fetch }));

        // then
        expect(error.message).to.equal('Missing MAX_MIND_ACCOUNT_ID or MAX_MIND_LICENSE_KEY');
        sinon.assert.notCalled(fetch);
      });
    });

    it('fails when MaxMind rejects the credentials', async function () {
      // given
      const fetch = sinon
        .stub<Parameters<typeof globalThis.fetch>, Promise<Response>>()
        .resolves(new Response('Invalid license key', { status: 401, statusText: 'Unauthorized' }));

      // when
      const error = await catchError(
        downloadDatabase({ accountId: '123456', licenseKey: 'wrong', destination, fetch }),
      );

      // then
      expect(error.message).to.equal('MaxMind answered 401 Unauthorized for GeoLite2-Country (tar.gz.sha256)');
      expect(error.message).not.to.include('wrong');
    });

    it('fails when the archive does not match its checksum', async function () {
      // given
      const { archive } = createArchive([{ name: 'GeoLite2-Country.mmdb', content: 'database' }]);
      const fetch = createFetch({ archive, checksum: '0'.repeat(64) });

      // when
      const error = await catchError(
        downloadDatabase({ accountId: '123456', licenseKey: 'secret', destination, fetch }),
      );

      // then
      expect(error.message).to.match(/^Checksum mismatch for GeoLite2-Country: expected 0{64}, got [0-9a-f]{64}$/);
      expect(await fileExists(destination)).to.equal(false);
    });

    it('fails when the archive contains no database', async function () {
      // given
      const fetch = createFetch(createArchive([{ name: 'LICENSE.txt', content: 'license' }]));

      // when
      const error = await catchError(
        downloadDatabase({ accountId: '123456', licenseKey: 'secret', destination, fetch }),
      );

      // then
      expect(error.message).to.equal('No .mmdb file found in the GeoLite2-Country archive');
      expect(await fileExists(destination)).to.equal(false);
    });
  });
});

function createArchive(entries: TarEntry[]): Archive {
  const archive = gzipSync(createTar(entries));
  const checksum = createHash('sha256').update(archive).digest('hex');
  return { archive, checksum };
}

// A fetch that answers like MaxMind: the checksum file, then the archive.
function createFetch({ archive, checksum }: Archive) {
  const fetch = sinon.stub<Parameters<typeof globalThis.fetch>, Promise<Response>>();
  fetch
    .withArgs(`${DOWNLOAD_URL}?suffix=tar.gz.sha256`)
    .resolves(new Response(`${checksum}  GeoLite2-Country_20261222.tar.gz\n`));
  fetch.withArgs(`${DOWNLOAD_URL}?suffix=tar.gz`).resolves(new Response(new Uint8Array(archive)));
  return fetch;
}

async function catchError(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
  }
  throw new Error('Expected the promise to be rejected with an error');
}

async function fileExists(file: string): Promise<boolean> {
  try {
    await readFile(file);
    return true;
  } catch {
    return false;
  }
}

// Builds a tar archive in ustar format.
function createTar(entries: TarEntry[]): Buffer {
  const blocks: Buffer[] = [];

  for (const { name, prefix = '', type = '0', content = '' } of entries) {
    const data = Buffer.from(content);
    const header = Buffer.alloc(512);

    header.write(name, 0, 100);
    header.write('0000644\0', 100); // mode
    header.write('0000000\0', 108); // uid
    header.write('0000000\0', 116); // gid
    header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124);
    header.write('00000000000\0', 136); // modification time
    header.write(type, 156);
    header.write('ustar\x0000', 257);
    header.write(prefix, 345, 155);

    // The checksum is computed with the checksum field itself filled with spaces.
    header.write('        ', 148);
    const checksum = header.reduce((sum, byte) => sum + byte, 0);
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148);

    const padding = Buffer.alloc((512 - (data.length % 512)) % 512);
    blocks.push(header, data, padding);
  }

  blocks.push(Buffer.alloc(1024)); // end of archive
  return Buffer.concat(blocks);
}
