import Redis from 'ioredis';
import config from '../config';

let redisClient: Redis | null = null;

export function getBullConnectionOptions() {
  const url = new URL(config.redis_url);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.password ? { password: url.password } : {}),
    ...(url.username ? { username: url.username } : {}),
    maxRetriesPerRequest: null as null,
  };
}

export function getRedisClient(): Redis {
  if (!redisClient) {
    redisClient = new Redis(config.redis_url, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
    redisClient.on('error', (err) => {
      console.error('Redis client error:', err.message);
    });
  }
  return redisClient;
}

export async function pingRedis(): Promise<'ok' | 'error'> {
  try {
    const client = getRedisClient();
    if (client.status === 'wait') {
      await client.connect();
    }
    const res = await client.ping();
    return res === 'PONG' ? 'ok' : 'error';
  } catch {
    return 'error';
  }
}

export async function closeRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit().catch(() => undefined);
    redisClient = null;
  }
}
