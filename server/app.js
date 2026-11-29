import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import env from './config/env.js';
import apiRoutes from './routes/index.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import AppError from './utils/AppError.js';

const app = express();

// Trust the first proxy (required on Render/reverse proxies for express-rate-limit client IPs)
app.set('trust proxy', 1);

const normalizeOrigin = (value) => String(value || '').trim().replace(/\/+$/, '');
const allowedOrigins = (env.frontendUrl || '')
  .split(',')
  .map(normalizeOrigin)
  .filter(Boolean);

app.use(helmet());
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests without an Origin header (curl, server-to-server, Render health probes)
      if (!origin) {
        return callback(null, true);
      }
      const normalizedIncoming = normalizeOrigin(origin);
      if (allowedOrigins.includes(normalizedIncoming)) {
        return callback(null, true);
      }
      return callback(new AppError('Origin not allowed by CORS policy.', 403, 'CORS_NOT_ALLOWED'));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

if (env.nodeEnv !== 'test') {
  app.use(morgan('dev'));
}

app.get('/', (_req, res) => {
  return res.status(200).json({
    success: true,
    service: 'KisanVision AI API',
    health: '/api/health',
  });
});

app.use('/api', apiRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
