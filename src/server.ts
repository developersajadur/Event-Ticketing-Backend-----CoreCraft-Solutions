import { Server } from 'http';
import app from './app';
import config from './app/config';
import { closeRedis } from './app/jobs/redis';
import prisma from './app/shared/prisma';

let server: Server;

async function bootstrap() {
  try {
    await prisma.$connect();
    server = app.listen(config.port, () => {
      console.log(`Server running on http://localhost:${config.port}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

async function shutdown(signal: string) {
  console.log(`${signal} received. Shutting down gracefully...`);
  if (server) {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
  await closeRedis();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

void bootstrap();
