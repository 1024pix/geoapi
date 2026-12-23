import { expect } from 'chai';
import sinon from 'sinon';

import { createCountryLookup, openCountryLookup } from '../../src/country-lookup.ts';

describe('Unit | country-lookup', function () {
  describe('#createCountryLookup', function () {
    it('returns the ISO code of the country of the IP address', function () {
      // given
      const reader = { get: sinon.stub() };
      reader.get
        .withArgs('203.0.113.7')
        .returns({ country: { iso_code: 'FR' }, registered_country: { iso_code: 'US' } });
      const lookupCountry = createCountryLookup(reader);

      // when
      const country = lookupCountry('203.0.113.7');

      // then
      expect(country).to.equal('FR');
    });

    it('supports IPv6 addresses', function () {
      // given
      const reader = { get: sinon.stub() };
      reader.get.withArgs('2001:db8::1').returns({ country: { iso_code: 'BE' } });
      const lookupCountry = createCountryLookup(reader);

      // when
      const country = lookupCountry('2001:db8::1');

      // then
      expect(country).to.equal('BE');
    });

    it('returns null when the IP address is not in the database', function () {
      // given
      const reader = { get: sinon.stub().returns(null) };
      const lookupCountry = createCountryLookup(reader);

      // when
      const country = lookupCountry('192.168.0.1');

      // then
      expect(country).to.equal(null);
    });

    it('returns null when the database has no country for the IP address', function () {
      // given
      const reader = { get: sinon.stub().returns({ registered_country: { iso_code: 'US' } }) };
      const lookupCountry = createCountryLookup(reader);

      // when
      const country = lookupCountry('203.0.113.7');

      // then
      expect(country).to.equal(null);
    });

    ['', 'not-an-ip', '999.1.1.1', '203.0.113.7:8080'].forEach(function (invalidIp) {
      it(`returns null without reading the database when the IP address is "${invalidIp}"`, function () {
        // given
        const reader = { get: sinon.stub() };
        const lookupCountry = createCountryLookup(reader);

        // when
        const country = lookupCountry(invalidIp);

        // then
        expect(country).to.equal(null);
        expect(reader.get.called).to.equal(false);
      });
    });
  });

  describe('#openCountryLookup', function () {
    it('explains how to get the database when the file does not exist', async function () {
      // when
      const error = await openCountryLookup('/nonexistent/GeoLite2-Country.mmdb').catch((error: unknown) => error);

      // then
      expect(error).to.be.an.instanceOf(Error);
      expect((error as Error).message).to.equal(
        'Geolocation database not found at /nonexistent/GeoLite2-Country.mmdb. Run "npm run build" to download it.',
      );
    });
  });
});
