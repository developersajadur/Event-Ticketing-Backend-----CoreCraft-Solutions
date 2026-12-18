import { RequestHandler } from 'express';
import status from 'http-status';

const notFound: RequestHandler = (_req, res, _next) => {
  res.status(status.NOT_FOUND).json({
    success: false,
    statusCode: status.NOT_FOUND,
    message: 'API Not Found !!',
    errorSources: [{ path: '', message: 'Route does not exist' }],
  });
};

export default notFound;
