import { NativeConnection, Worker } from '@temporalio/worker';
import * as activities from './activities/supplier.activities';
import { getAppConfig } from './config/env';

async function runWorker(): Promise<void> {
  const config = getAppConfig();
  console.log(`[Worker] Connecting to Temporal at ${config.temporalAddress}...`);

  const connection = await NativeConnection.connect({
    address: config.temporalAddress,
  });

  try {
    const worker = await Worker.create({
      connection,
      namespace: config.temporalNamespace,
      taskQueue: config.temporalTaskQueue,
      workflowsPath: require.resolve('./workflows/hotel.workflow'),
      activities,
      defaultHeartbeatThrottleInterval: '250ms',
    });

    console.log(
      `[Worker] Listening on task queue "${config.temporalTaskQueue}" in namespace "${config.temporalNamespace}"`
    );

    const handleShutdown = (signal: string) => {
      console.log(`[Worker] Received ${signal}, shutting down worker...`);
      worker.shutdown();
    };

    process.once('SIGINT', () => handleShutdown('SIGINT'));
    process.once('SIGTERM', () => handleShutdown('SIGTERM'));

    await worker.run();
  } finally {
    await connection.close();
    console.log('[Worker] Temporal connection closed.');
  }
}

runWorker().catch((error) => {
  console.error('[Worker] Fatal worker error:', error);
  process.exit(1);
});
