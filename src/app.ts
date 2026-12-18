import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Application, Request, Response } from 'express';
import helmet from 'helmet';
import status from 'http-status';
import swaggerUi from 'swagger-ui-express';
import config from './app/config';
import { swaggerSpec } from './app/config/swagger';
import { pingRedis } from './app/jobs/redis';
import globalErrorHandler from './app/middlewares/globalErrorhandler';
import notFound from './app/middlewares/notFound';
import { appLimiter } from './app/middlewares/rateLimiter';
import routes from './app/routes';
import prisma from './app/shared/prisma';

const app: Application = express();

app.use(
  helmet({
    contentSecurityPolicy: false,
  }),
);
app.use(
  cors({
    origin: config.client_url,
    credentials: true,
  }),
);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.get('/api-docs.json', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json');
  res.send(swaggerSpec);
});
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

app.use('/api', appLimiter);

app.get('/api/health', async (_req: Request, res: Response) => {
  let dbStatus: 'ok' | 'error' = 'error';
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbStatus = 'ok';
  } catch {
    dbStatus = 'error';
  }

  const redisStatus = await pingRedis();
  const isHealthy = dbStatus === 'ok' && redisStatus === 'ok';

  res.status(isHealthy ? status.OK : status.SERVICE_UNAVAILABLE).json({
    success: isHealthy,
    statusCode: isHealthy ? status.OK : status.SERVICE_UNAVAILABLE,
    message: isHealthy ? 'Service is healthy' : 'Service degraded',
    data: {
      database: dbStatus,
      redis: redisStatus,
      timestamp: new Date().toISOString(),
    },
  });
});

app.use('/api', routes);

app.use(notFound);
app.use(globalErrorHandler);

export default app;
