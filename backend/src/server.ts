import { createApp } from './app';
import { getAppConfig } from './config/env';

async function startServer(): Promise<void> {
  const config = getAppConfig();
  const { app, temporalService } = createApp();

  const server = app.listen(config.port, () => {
    console.log(`[Backend] Hotel Rate Comparator API listening on http://localhost:${config.port}`);
    console.log(`[Backend] Supplier A endpoint: http://localhost:${config.port}/supplierA/hotels`);
    console.log(`[Backend] Supplier B endpoint: http://localhost:${config.port}/supplierB/hotels`);
    console.log(
      `[Backend] Temporal target: ${config.temporalAddress} (namespace: ${config.temporalNamespace}, queue: ${config.temporalTaskQueue})`
    );
  });

  const shutdown = async (signal: string) => {
    console.log(`[Backend] Received ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      await temporalService.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void startServer();
