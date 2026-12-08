import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/index.js';
import { createLogger } from '../../src/utils/logger.js';

export const TEST_ENV = Object.freeze({
  NODE_ENV: 'test',
  APP_VERSION: '9.9.9-test',
  GIT_SHA: 'abc1234def',
  BUILD_TIME: '2026-12-03T10:00:00Z',
  DATABASE_URL: 'postgres://127.0.0.1:1/formflow_unused',
  RATE_LIMIT_MAX: '100000',
  USER_LOGIN_RATE_LIMIT_MAX: '100000',
  REGISTER_RATE_LIMIT_MAX: '100000',
  PASSWORD_CHANGE_RATE_LIMIT_MAX: '100000',
});

export function buildTestConfig(overrides = {}) {
  return loadConfig({ ...TEST_ENV, ...overrides });
}

/** App with a fake database whose health can be toggled. */
export function buildAppWithFakeDb({ dbUp = true, env = {}, extra = {} } = {}) {
  const config = buildTestConfig(env);
  const logger = createLogger({ level: 'silent' });
  const db = { up: dbUp, async ping() { return this.up; }, ...extra };
  return { app: createApp({ config, logger, db }), db, config };
}
