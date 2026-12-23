import maxmind, { type CountryResponse } from 'maxmind';

/**
 * Returns the ISO 3166-1 alpha-2 code of the country of an IP address, or null when the address is invalid or not in
 * the database.
 */
export type LookupCountry = (ip: string) => string | null;

/** The part of a MaxMind database reader that is needed to look up a country. */
export type CountryReader = {
  get: (ip: string) => CountryResponse | null;
};

/**
 * Loads a MaxMind country database (.mmdb file) in memory.
 */
export async function openCountryLookup(databasePath: string): Promise<LookupCountry> {
  let reader: CountryReader;
  try {
    reader = await maxmind.open<CountryResponse>(databasePath);
  } catch (error) {
    if (isFileNotFoundError(error)) {
      throw new Error(`Geolocation database not found at ${databasePath}. Run "npm run build" to download it.`, {
        cause: error,
      });
    }
    throw error;
  }

  return createCountryLookup(reader);
}

export function createCountryLookup(reader: CountryReader): LookupCountry {
  return function lookupCountry(ip) {
    if (!maxmind.validate(ip)) {
      return null;
    }

    return reader.get(ip)?.country?.iso_code ?? null;
  };
}

function isFileNotFoundError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
