import http from 'http';
import { AddressInfo } from 'net';
import {
  ApplicationFailure,
  CancelledFailure,
  Context,
} from '@temporalio/activity';
import { WorkflowFailedError } from '@temporalio/client';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { bundleWorkflowCode, Worker, WorkflowBundleWithSourceMap } from '@temporalio/worker';
import express from 'express';
import * as realActivities from '../../src/activities/supplier.activities';
import { resetSupplierState, setSupplierBehaviorOverride } from '../../src/services/supplier.service';
import supplierRouter from '../../src/routes/supplier.routes';
import { HotelSearchWorkflowInput, SupplierHotel } from '../../src/types/hotel.types';
import { hotelSearchWorkflow } from '../../src/workflows/hotel.workflow';

const BASE_INPUT: HotelSearchWorkflowInput = {
  city: 'Delhi',
  checkIn: '2026-12-10',
  checkOut: '2026-12-15',
  supplierDeadlineMs: 5000,
  activityStartToCloseTimeoutMs: 10000,
  retryPolicy: {
    initialIntervalMs: 500,
    backoffCoefficient: 2,
    maximumAttempts: 3,
  },
};

function unwrapCauseMessages(err: unknown): string {
  const parts: string[] = [];
  let current: unknown = err;
  const visited = new Set<unknown>();
  while (current && typeof current === 'object' && !visited.has(current)) {
    visited.add(current);
    const e = current as { message?: string; name?: string; type?: string; cause?: unknown };
    if (e.message) parts.push(e.message);
    if (e.type) parts.push(e.type);
    current = e.cause;
  }
  return parts.join(' | ');
}

function hasCancelledCause(err: unknown): boolean {
  let current: unknown = err;
  const visited = new Set<unknown>();
  while (current && typeof current === 'object' && !visited.has(current)) {
    visited.add(current);
    const e = current as { name?: string; cause?: unknown };
    if (current instanceof CancelledFailure || e.name === 'CancelledFailure') {
      return true;
    }
    current = e.cause;
  }
  return false;
}

describe('Hotel Search Temporal Workflow Tests', () => {
  let testEnv: TestWorkflowEnvironment;
  let workflowBundle: WorkflowBundleWithSourceMap;

  beforeAll(async () => {
    testEnv = await TestWorkflowEnvironment.createTimeSkipping();
    workflowBundle = await bundleWorkflowCode({
      workflowsPath: require.resolve('../../src/workflows/hotel.workflow'),
    });
  }, 60000);

  afterAll(async () => {
    await testEnv?.teardown();
  });

  async function runWithMockActivities(
    activitiesImpl: Partial<typeof realActivities>,
    inputOverrides: Partial<HotelSearchWorkflowInput> = {}
  ) {
    const taskQueue = `hotel-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const worker = await Worker.create({
      connection: testEnv.nativeConnection,
      taskQueue,
      workflowBundle,
      activities: activitiesImpl,
      defaultHeartbeatThrottleInterval: '100ms',
    });

    return worker.runUntil(async () => {
      return testEnv.client.workflow.execute(hotelSearchWorkflow, {
        taskQueue,
        workflowId: `wf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        args: [{ ...BASE_INPUT, ...inputOverrides }],
      });
    });
  }

  // Scenario 1
  it('1. returns Supplier A result when Supplier A is cheaper', async () => {
    const result = await runWithMockActivities({
      fetchSupplierAHotels: async () => [
        { hotelId: 'A101', name: 'Grand Palace Hotel', price: 4200, currency: 'INR' },
        { hotelId: 'A102', name: 'City Comfort', price: 5200, currency: 'INR' },
      ],
      fetchSupplierBHotels: async () => [
        { hotelId: 'B101', name: 'Metro Crown', price: 4800, currency: 'INR' },
      ],
    });

    expect(result).toEqual({
      hotelId: 'A101',
      name: 'Grand Palace Hotel',
      price: 4200,
      currency: 'INR',
      supplier: 'Supplier A',
    });
  });

  // Scenario 2
  it('2. returns Supplier B result when Supplier B is cheaper', async () => {
    const result = await runWithMockActivities({
      fetchSupplierAHotels: async () => [
        { hotelId: 'A101', name: 'Grand Palace Hotel', price: 5100, currency: 'INR' },
      ],
      fetchSupplierBHotels: async () => [
        { hotelId: 'B101', name: 'Metro Budget Inn', price: 3900, currency: 'INR' },
      ],
    });

    expect(result).toEqual({
      hotelId: 'B101',
      name: 'Metro Budget Inn',
      price: 3900,
      currency: 'INR',
      supplier: 'Supplier B',
    });
  });

  // Scenario 3
  it('3. selects Supplier A deterministically when both suppliers return the same rate', async () => {
    const result = await runWithMockActivities({
      fetchSupplierAHotels: async () => [
        { hotelId: 'A101', name: 'Palace A', price: 4500, currency: 'INR' },
      ],
      fetchSupplierBHotels: async () => [
        { hotelId: 'B101', name: 'Palace B', price: 4500, currency: 'INR' },
      ],
    });

    expect(result.supplier).toBe('Supplier A');
    expect(result.hotelId).toBe('A101');
    expect(result.price).toBe(4500);
  });

  // Scenario 4
  it('4. returns Supplier B result when Supplier A fails and Supplier B succeeds', async () => {
    const result = await runWithMockActivities({
      fetchSupplierAHotels: async () => {
        throw ApplicationFailure.nonRetryable('Supplier A HTTP 500', 'CLIENT_ERROR');
      },
      fetchSupplierBHotels: async () => [
        { hotelId: 'B201', name: 'Surviving Hotel', price: 4700, currency: 'INR' },
      ],
    });

    expect(result).toEqual({
      hotelId: 'B201',
      name: 'Surviving Hotel',
      price: 4700,
      currency: 'INR',
      supplier: 'Supplier B',
    });
  });

  // Scenario 5
  it('5. fails with a meaningful error when both suppliers fail', async () => {
    await expect(
      runWithMockActivities(
        {
          fetchSupplierAHotels: async () => {
            throw ApplicationFailure.nonRetryable('Supplier A down', 'CLIENT_ERROR');
          },
          fetchSupplierBHotels: async () => {
            throw ApplicationFailure.nonRetryable('Supplier B down', 'CLIENT_ERROR');
          },
        },
        { retryPolicy: { initialIntervalMs: 100, backoffCoefficient: 2, maximumAttempts: 1 } }
      )
    ).rejects.toThrow();

    try {
      await runWithMockActivities(
        {
          fetchSupplierAHotels: async () => {
            throw ApplicationFailure.nonRetryable('Supplier A down', 'CLIENT_ERROR');
          },
          fetchSupplierBHotels: async () => {
            throw ApplicationFailure.nonRetryable('Supplier B down', 'CLIENT_ERROR');
          },
        },
        { retryPolicy: { initialIntervalMs: 100, backoffCoefficient: 2, maximumAttempts: 1 } }
      );
    } catch (err) {
      expect(err).toBeInstanceOf(WorkflowFailedError);
      expect(unwrapCauseMessages(err)).toContain('Both hotel suppliers failed');
    }
  });

  // Scenario 6
  it('6. returns Supplier B result when Supplier A returns empty array', async () => {
    const result = await runWithMockActivities({
      fetchSupplierAHotels: async () => [],
      fetchSupplierBHotels: async () => [
        { hotelId: 'B301', name: 'Only Available Hotel', price: 5300, currency: 'INR' },
      ],
    });

    expect(result.supplier).toBe('Supplier B');
    expect(result.hotelId).toBe('B301');
  });

  // Scenario 7
  it('7. fails with "No hotels found" when both suppliers return empty arrays', async () => {
    try {
      await runWithMockActivities({
        fetchSupplierAHotels: async () => [],
        fetchSupplierBHotels: async () => [],
      });
      throw new Error('Expected workflow to fail with No hotels found');
    } catch (err) {
      expect(err).toBeInstanceOf(WorkflowFailedError);
      const messages = unwrapCauseMessages(err);
      expect(messages).toContain('No hotels found');
      expect(messages).toContain('NO_HOTELS_FOUND');
    }
  });

  // Parallel execution verification
  it('executes Supplier A and Supplier B concurrently rather than sequentially', async () => {
    const timestamps: Record<string, number> = {};

    const result = await runWithMockActivities({
      fetchSupplierAHotels: async () => {
        timestamps.aStart = Date.now();
        await new Promise((resolve) => setTimeout(resolve, 250));
        timestamps.aEnd = Date.now();
        return [{ hotelId: 'A1', name: 'Fast A', price: 4100, currency: 'INR' }];
      },
      fetchSupplierBHotels: async () => {
        timestamps.bStart = Date.now();
        await new Promise((resolve) => setTimeout(resolve, 250));
        timestamps.bEnd = Date.now();
        return [{ hotelId: 'B1', name: 'Fast B', price: 4600, currency: 'INR' }];
      },
    });

    expect(result.supplier).toBe('Supplier A');
    // Both activities started before the first one finished
    expect(timestamps.bStart).toBeLessThan(timestamps.aEnd);
    expect(timestamps.aStart).toBeLessThan(timestamps.bEnd);
  });

  // Scenario 8
  it('8. cancels slow supplier exceeding 5s deadline and returns available supplier', async () => {
    let slowSupplierCancelled = false;
    let slowStartedResolve!: () => void;
    const slowStarted = new Promise<void>((resolve) => {
      slowStartedResolve = resolve;
    });

    const taskQueue = `hotel-timeout-${Date.now()}`;
    const worker = await Worker.create({
      connection: testEnv.nativeConnection,
      taskQueue,
      workflowBundle,
      defaultHeartbeatThrottleInterval: '100ms',
      activities: {
        fetchSupplierAHotels: async () => {
          const ctx = Context.current();
          slowStartedResolve();
          const hb = setInterval(() => {
            try {
              ctx.heartbeat();
            } catch {
              // ignore
            }
          }, 50);

          try {
            await ctx.cancelled;
            return [];
          } catch (err) {
            if (err instanceof CancelledFailure || ctx.cancellationSignal.aborted) {
              slowSupplierCancelled = true;
            }
            throw err;
          } finally {
            clearInterval(hb);
          }
        },
        fetchSupplierBHotels: async () => [
          { hotelId: 'B500', name: 'Fast Supplier B Hotel', price: 4900, currency: 'INR' },
        ],
      },
    });

    const result = await worker.runUntil(async () => {
      const handle = await testEnv.client.workflow.start(hotelSearchWorkflow, {
        taskQueue,
        workflowId: `wf-deadline-${Date.now()}`,
        args: [BASE_INPUT],
      });
      await slowStarted;
      await testEnv.sleep(5100);
      return handle.result();
    });

    expect(slowSupplierCancelled).toBe(true);
    expect(result).toEqual({
      hotelId: 'B500',
      name: 'Fast Supplier B Hotel',
      price: 4900,
      currency: 'INR',
      supplier: 'Supplier B',
    });
  });

  // Scenario 9
  it('9. retries Supplier A twice before succeeding on the third attempt', async () => {
    let supplierAAttempts = 0;

    const result = await runWithMockActivities({
      fetchSupplierAHotels: async () => {
        supplierAAttempts += 1;
        if (supplierAAttempts < 3) {
          throw ApplicationFailure.retryable(
            `Transient failure #${supplierAAttempts}`,
            'SUPPLIER_SERVER_ERROR'
          );
        }
        return [{ hotelId: 'A300', name: 'Resilient Palace', price: 3750, currency: 'INR' }];
      },
      fetchSupplierBHotels: async () => [
        { hotelId: 'B300', name: 'Backup Inn', price: 4800, currency: 'INR' },
      ],
    });

    expect(supplierAAttempts).toBe(3);
    expect(result).toEqual({
      hotelId: 'A300',
      name: 'Resilient Palace',
      price: 3750,
      currency: 'INR',
      supplier: 'Supplier A',
    });
  });

  // Scenario 10
  it('10. cancels workflow gracefully and propagates cancellation to outstanding activities', async () => {
    const taskQueue = `hotel-cancel-${Date.now()}`;
    let supplierACancelled = false;
    let supplierBCancelled = false;
    let bothStartedResolve!: () => void;
    let startedCount = 0;
    const bothStarted = new Promise<void>((resolve) => {
      bothStartedResolve = resolve;
    });

    const makeCancellableSlowActivity = (onCancelled: () => void) => async (): Promise<SupplierHotel[]> => {
      const ctx = Context.current();
      startedCount += 1;
      if (startedCount === 2) {
        bothStartedResolve();
      }
      const hb = setInterval(() => {
        try {
          ctx.heartbeat();
        } catch {
          // ignore
        }
      }, 40);

      try {
        await ctx.cancelled;
        return [];
      } catch (err) {
        if (err instanceof CancelledFailure || ctx.cancellationSignal.aborted) {
          onCancelled();
        }
        throw err;
      } finally {
        clearInterval(hb);
      }
    };

    const worker = await Worker.create({
      connection: testEnv.nativeConnection,
      taskQueue,
      workflowBundle,
      defaultHeartbeatThrottleInterval: '100ms',
      activities: {
        fetchSupplierAHotels: makeCancellableSlowActivity(() => {
          supplierACancelled = true;
        }),
        fetchSupplierBHotels: makeCancellableSlowActivity(() => {
          supplierBCancelled = true;
        }),
      },
    });

    await worker.runUntil(async () => {
      const handle = await testEnv.client.workflow.start(hotelSearchWorkflow, {
        taskQueue,
        workflowId: `wf-cancel-${Date.now()}`,
        args: [BASE_INPUT],
      });

      await bothStarted;
      await handle.cancel();

      try {
        await handle.result();
        throw new Error('Expected cancelled workflow to reject');
      } catch (err) {
        expect(err).toBeInstanceOf(WorkflowFailedError);
        expect(hasCancelledCause(err)).toBe(true);
      }
    });

    expect(supplierACancelled).toBe(true);
    expect(supplierBCancelled).toBe(true);
  });

  // Scenario 11
  it('11. rejects invalid hotel data safely when both suppliers return invalid items', async () => {
    try {
      await runWithMockActivities({
        fetchSupplierAHotels: async () => [
          { hotelId: 'BAD-A', name: 'Invalid Negative', price: -500, currency: 'INR' },
          { hotelId: '', name: 'No ID', price: 3000, currency: 'INR' },
        ],
        fetchSupplierBHotels: async () => [
          { hotelId: 'BAD-B', name: 'Zero Price', price: 0, currency: 'INR' },
        ],
      });
      throw new Error('Expected invalid data to produce workflow failure');
    } catch (err) {
      expect(err).toBeInstanceOf(WorkflowFailedError);
      expect(unwrapCauseMessages(err)).toContain('No valid hotels returned');
    }
  });

  // Scenario 12 (Real HTTP Express server + Real Activities returning malformed JSON)
  it('12. continues using valid supplier when the other supplier returns malformed JSON', async () => {
    resetSupplierState();
    setSupplierBehaviorOverride('A', { delayMs: 10, malformed: true });
    setSupplierBehaviorOverride('B', { delayMs: 10, malformed: false });

    const app = express();
    app.use('/', supplierRouter);
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const port = (server.address() as AddressInfo).port;
      const result = await runWithMockActivities(realActivities, {
        supplierAUrl: `http://127.0.0.1:${port}/supplierA/hotels`,
        supplierBUrl: `http://127.0.0.1:${port}/supplierB/hotels`,
      });

      expect(result.supplier).toBe('Supplier B');
      expect(result.hotelId).toBe('B101');
      expect(result.price).toBeGreaterThan(0);
    } finally {
      resetSupplierState();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // Scenario 13
  it('13. handles activity startToCloseTimeout retries and falls back or fails per policy', async () => {
    let attempts = 0;

    const result = await runWithMockActivities(
      {
        fetchSupplierAHotels: async () => {
          attempts += 1;
          // Hang without heartbeating so Temporal triggers startToCloseTimeout
          await Context.current().cancelled;
          return [];
        },
        fetchSupplierBHotels: async () => [
          { hotelId: 'B777', name: 'Reliable Inn', price: 4400, currency: 'INR' },
        ],
      },
      {
        activityStartToCloseTimeoutMs: 1000,
        heartbeatTimeoutMs: 5000,
        supplierDeadlineMs: 8000,
        retryPolicy: {
          initialIntervalMs: 200,
          backoffCoefficient: 2,
          maximumAttempts: 2,
        },
      }
    );

    expect(attempts).toBe(2);
    expect(result.supplier).toBe('Supplier B');
    expect(result.hotelId).toBe('B777');
  });
});
