import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db/database.js';
import { seedDemoData } from './seed.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = openDatabase(config.DATABASE_PATH);
  const { app, services, logger } = createApp(config, db);

  if (config.SEED_DEMO_DATA) {
    await seedDemoData(db, services.users, services.documents, logger);
  }

  const purge = setInterval(() => services.auth.purgeExpiredSessions(), 60 * 60 * 1000);
  purge.unref();

  const server = app.listen(config.PORT, () => {
    logger.info({ port: config.PORT, db: config.DATABASE_PATH }, 'Ajaia Docs API listening');
  });

  // Graceful shutdown: stop accepting connections, let in-flight requests
  // finish, then close the DB so the WAL is checkpointed cleanly.
  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    clearInterval(purge);
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
