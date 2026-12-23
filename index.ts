import { config } from './src/config.ts';
import { openCountryLookup } from './src/country-lookup.ts';
import { logger } from './src/logger.ts';
import { createServer } from './src/server.ts';

try {
  const lookupCountry = await openCountryLookup(config.databasePath);
  const server = createServer({ lookupCountry, logger });

  server.listen(config.port, () => {
    logger.info(`listening on *: ${config.port}`);
  });

  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      logger.info(`${signal} received, stopping the server`);
      server.close(() => {
        logger.info('server stopped');
      });
    });
  }
} catch (error) {
  logger.fatal({ err: error }, 'Error starting server');
  process.exitCode = 1;
}
