import { pino } from 'pino';

import { config } from './config.ts';

export const logger = pino({ name: config.appName, level: config.logLevel });
