import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { expect } from 'chai';
import sinon from 'sinon';

import { createServer } from '../../src/server.ts';

describe('Acceptance | GET /me', function () {
  let server: Server;
  let baseUrl: string;
  let lookupCountry: sinon.SinonStub<[string], string | null>;
  let logger: { info: sinon.SinonStub<[object, string], void>; error: sinon.SinonStub<[object, string], void> };

  beforeEach(async function () {
    lookupCountry = sinon.stub<[string], string | null>().returns(null);
    logger = { info: sinon.stub(), error: sinon.stub() };
    server = createServer({ lookupCountry, logger });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async function () {
    await new Promise((resolve) => server.close(resolve));
  });

  it('responds with the country of the IP address of the client', async function () {
    // given
    lookupCountry.withArgs('203.0.113.7').returns('FR');

    // when
    const response = await fetch(`${baseUrl}/me`, { headers: { 'X-Forwarded-For': '203.0.113.7' } });

    // then
    expect(response.status).to.equal(200);
    expect(response.headers.get('content-type')).to.equal('application/json; charset=utf-8');
    expect(await response.json()).to.deep.equal({ country: 'FR' });
  });

  it('uses the first IP address when the request went through several proxies', async function () {
    // given
    lookupCountry.withArgs('203.0.113.7').returns('BE');

    // when
    const response = await fetch(`${baseUrl}/me`, {
      headers: { 'X-Forwarded-For': '203.0.113.7, 198.51.100.2, 10.0.0.1' },
    });

    // then
    expect(await response.json()).to.deep.equal({ country: 'BE' });
  });

  it('uses the address of the connection when there is no X-Forwarded-For header', async function () {
    // when
    await fetch(`${baseUrl}/me`);

    // then
    sinon.assert.calledOnceWithExactly(lookupCountry, '127.0.0.1');
  });

  it('responds with an empty object when the country is unknown', async function () {
    // given
    lookupCountry.returns(null);

    // when
    const response = await fetch(`${baseUrl}/me`, { headers: { 'X-Forwarded-For': '192.168.0.1' } });

    // then
    expect(response.status).to.equal(200);
    expect(await response.json()).to.deep.equal({});
  });

  it('ignores the query string', async function () {
    // given
    lookupCountry.withArgs('203.0.113.7').returns('FR');

    // when
    const response = await fetch(`${baseUrl}/me?foo=bar`, { headers: { 'X-Forwarded-For': '203.0.113.7' } });

    // then
    expect(await response.json()).to.deep.equal({ country: 'FR' });
  });

  it('responds to HEAD requests without a body', async function () {
    // given
    lookupCountry.withArgs('203.0.113.7').returns('FR');

    // when
    const response = await fetch(`${baseUrl}/me`, { method: 'HEAD', headers: { 'X-Forwarded-For': '203.0.113.7' } });

    // then
    expect(response.status).to.equal(200);
    expect(response.headers.get('content-length')).to.equal('16');
    expect(await response.text()).to.equal('');
  });

  it('does not expose CORS or framework headers', async function () {
    // when
    const response = await fetch(`${baseUrl}/me`);

    // then
    expect(response.headers.has('access-control-allow-origin')).to.equal(false);
    expect(response.headers.has('x-powered-by')).to.equal(false);
  });

  it('logs the country, and never the IP address', async function () {
    // given
    lookupCountry.withArgs('203.0.113.7').returns('FR');

    // when
    await fetch(`${baseUrl}/me`, { headers: { 'X-Forwarded-For': '203.0.113.7' } });

    // then
    sinon.assert.calledOnceWithExactly(logger.info, { country: 'FR' }, 'IP address matched with country');
  });

  it('logs "-" as the country when it is unknown', async function () {
    // when
    await fetch(`${baseUrl}/me`, { headers: { 'X-Forwarded-For': '192.168.0.1' } });

    // then
    sinon.assert.calledOnceWithExactly(logger.info, { country: '-' }, 'Could not match IP address with country');
  });

  it('responds with 404 on other paths', async function () {
    // when
    const response = await fetch(`${baseUrl}/8.8.8.8`);

    // then
    expect(response.status).to.equal(404);
    sinon.assert.notCalled(lookupCountry);
  });

  it('responds with 404 on other methods', async function () {
    // when
    const response = await fetch(`${baseUrl}/me`, { method: 'POST' });

    // then
    expect(response.status).to.equal(404);
    sinon.assert.notCalled(lookupCountry);
  });

  it('responds with 500 and logs the error when the lookup fails', async function () {
    // given
    const error = new Error('database is corrupted');
    lookupCountry.throws(error);

    // when
    const response = await fetch(`${baseUrl}/me`);

    // then
    expect(response.status).to.equal(500);
    sinon.assert.calledOnceWithExactly(logger.error, { err: error }, 'Request handling error');
  });
});
