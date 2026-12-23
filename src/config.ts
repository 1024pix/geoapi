import { fileURLToPath } from 'node:url';

export type Config = {
  appName: string;
  port: number;
  logLevel: string;
  databasePath: string;
};

const env = process.env;

export const config: Config = {
  appName: env.APP_NAME || 'geoapi',
  port: Number(env.PORT) || 8080,
  logLevel: env.LOGGING_LEVEL || 'info',
  databasePath: fileURLToPath(new URL('../data/GeoLite2-Country.mmdb', import.meta.url)),
};
