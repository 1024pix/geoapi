import { expect } from 'chai';

import { getClientIp, type RequestWithClientAddress } from '../../src/client-ip.ts';

describe('Unit | client-ip', function () {
  describe('#getClientIp', function () {
    it('returns the address of the connection when there is no X-Forwarded-For header', function () {
      // given
      const request: RequestWithClientAddress = { headers: {}, socket: { remoteAddress: '192.0.2.1' } };

      // when
      const ip = getClientIp(request);

      // then
      expect(ip).to.equal('192.0.2.1');
    });

    it('returns the first address of the X-Forwarded-For header', function () {
      // given
      const request: RequestWithClientAddress = {
        headers: { 'x-forwarded-for': '203.0.113.7, 198.51.100.2, 10.0.0.1' },
        socket: { remoteAddress: '192.0.2.1' },
      };

      // when
      const ip = getClientIp(request);

      // then
      expect(ip).to.equal('203.0.113.7');
    });

    it('ignores spaces around the forwarded address', function () {
      // given
      const request: RequestWithClientAddress = {
        headers: { 'x-forwarded-for': '  203.0.113.7  ,198.51.100.2' },
        socket: {},
      };

      // when
      const ip = getClientIp(request);

      // then
      expect(ip).to.equal('203.0.113.7');
    });

    it('returns the address of the connection when the X-Forwarded-For header is empty', function () {
      // given
      const request: RequestWithClientAddress = {
        headers: { 'x-forwarded-for': '' },
        socket: { remoteAddress: '192.0.2.1' },
      };

      // when
      const ip = getClientIp(request);

      // then
      expect(ip).to.equal('192.0.2.1');
    });

    it('returns an IPv4 address when it is mapped in an IPv6 address', function () {
      // given
      const request: RequestWithClientAddress = { headers: {}, socket: { remoteAddress: '::ffff:192.0.2.1' } };

      // when
      const ip = getClientIp(request);

      // then
      expect(ip).to.equal('192.0.2.1');
    });

    it('returns IPv6 addresses unchanged', function () {
      // given
      const request: RequestWithClientAddress = { headers: { 'x-forwarded-for': '2001:db8::1' }, socket: {} };

      // when
      const ip = getClientIp(request);

      // then
      expect(ip).to.equal('2001:db8::1');
    });

    it('returns an empty string when no address is known', function () {
      // given
      const request: RequestWithClientAddress = { headers: {}, socket: {} };

      // when
      const ip = getClientIp(request);

      // then
      expect(ip).to.equal('');
    });
  });
});
