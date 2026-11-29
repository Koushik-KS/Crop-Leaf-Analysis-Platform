import app from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import env from './config/env.js';

let server;

const startServer = async () => {
  try {
    if (!env.jwtSecret) {
      throw new Error('JWT_SECRET is not configured in server environment variables.');
    }

    await connectDatabase();

    server = app.listen(env.port, () => {
      console.log(`KisanVision AI server listening on port ${env.port} (${env.nodeEnv})`);
    });
    // Allow sufficient request lifetime for sequential single and multi-image AI workflows
    server.requestTimeout = 370000;
    server.headersTimeout = 65000;
    server.keepAliveTimeout = 65000;
  } catch (err) {
    console.error('Failed to start KisanVision AI server:', err.message);
    process.exit(1);
  }
};

const shutdownGracefully = (signal) => {
  console.log(`Received ${signal}. Shutting down KisanVision AI server...`);
  if (server) {
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  } else {
    process.exit(0);
  }
};

startServer();

process.on('SIGTERM', () => shutdownGracefully('SIGTERM'));
process.on('SIGINT', () => shutdownGracefully('SIGINT'));

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Promise Rejection:', reason?.message || reason);
  if (server) {
    server.close(async () => {
      await disconnectDatabase();
      process.exit(1);
    });
  } else {
    process.exit(1);
  }
});
