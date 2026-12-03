import { TestWorkflowEnvironment } from '@temporalio/testing';
import { getAppConfig } from '../src/config/env';

async function startLocalTemporalServer(): Promise<void> {
  const config = getAppConfig();
  const [, portStr] = config.temporalAddress.split(':');
  const port = Number(portStr) || 7233;
  const uiPort = 8233;

  console.log(`[Temporal] Starting local Temporal dev server on 127.0.0.1:${port}...`);

  const env = await TestWorkflowEnvironment.createLocal({
    server: {
      ip: '127.0.0.1',
      port,
      ui: true,
      uiPort,
      namespace: config.temporalNamespace,
    },
  });

  console.log(`[Temporal] Temporal Server listening at ${env.address}`);
  console.log(`[Temporal] Temporal Web UI available at http://127.0.0.1:${uiPort}`);
  console.log('[Temporal] Press Ctrl+C to stop.');

  // Keep Node.js event loop alive until SIGINT/SIGTERM
  const keepAliveTimer = setInterval(() => {}, 60_000);

  const shutdown = async (signal: string) => {
    clearInterval(keepAliveTimer);
    console.log(`\n[Temporal] Received ${signal}. Stopping local Temporal dev server...`);
    await env.teardown();
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

startLocalTemporalServer().catch((err) => {
  console.error('[Temporal] Failed to start local Temporal dev server:', err);
  process.exit(1);
});
