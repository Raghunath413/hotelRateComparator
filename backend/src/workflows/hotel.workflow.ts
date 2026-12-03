import {
  ActivityCancellationType,
  ApplicationFailure,
  CancellationScope,
  CancelledFailure,
  defineQuery,
  isCancellation,
  proxyActivities,
  setHandler,
  sleep,
} from '@temporalio/workflow';
import type * as activities from '../activities/supplier.activities';
import {
  HotelResult,
  HotelSearchWorkflowInput,
  SupplierHotel,
  SupplierName,
  WorkflowProgress,
} from '../types/hotel.types';
import { isValidCalendarDate, selectCheapestHotel, SupplierOutcome } from '../utils/hotel.utils';

export const getSearchProgressQuery = defineQuery<WorkflowProgress>('getSearchProgress');

class SupplierDeadlineError extends Error {
  constructor(supplier: SupplierName, deadlineMs: number) {
    super(`${supplier} exceeded the ${deadlineMs}ms response deadline`);
    this.name = 'SupplierDeadlineError';
  }
}

/**
 * Executes a supplier activity inside an isolated cancellable child scope guarded
 * by a deterministic Temporal timer. If the supplier exceeds `deadlineMs`, only that
 * supplier's child scope is cancelled; if the parent workflow itself is cancelled,
 * cancellation propagates cleanly without being swallowed.
 */
async function executeSupplierWithDeadline(
  supplier: SupplierName,
  deadlineMs: number,
  task: () => Promise<SupplierHotel[]>
): Promise<SupplierHotel[]> {
  const activityScope = new CancellationScope({ cancellable: true });
  const timerScope = new CancellationScope({ cancellable: true });
  let deadlineExceeded = false;
  let unexpectedTimerError: unknown = null;

  // Attach rejection handler immediately so workflow-level cancellation never triggers
  // an unhandled rejection inside Temporal's deterministic VM.
  const timerPromise = timerScope
    .run(async () => {
      await sleep(deadlineMs);
      deadlineExceeded = true;
      activityScope.cancel();
    })
    .catch((err: unknown) => {
      if (!isCancellation(err)) {
        unexpectedTimerError = err;
      }
    });

  try {
    const hotels = await activityScope.run(task);
    timerScope.cancel();
    await timerPromise;
    if (unexpectedTimerError) {
      throw unexpectedTimerError;
    }
    return hotels;
  } catch (err) {
    timerScope.cancel();
    await timerPromise;

    // If the entire workflow was cancelled externally, never mask it as a supplier timeout
    if (CancellationScope.current().consideredCancelled) {
      throw err;
    }

    if (deadlineExceeded && isCancellation(err)) {
      throw new SupplierDeadlineError(supplier, deadlineMs);
    }

    throw err;
  }
}

function extractErrorMessage(reason: unknown): string {
  if (reason instanceof Error) {
    // Unwrap Temporal ActivityFailure cause message if present for cleaner reporting
    const maybeCause = (reason as Error & { cause?: unknown }).cause;
    if (maybeCause instanceof Error && maybeCause.message) {
      return maybeCause.message;
    }
    return reason.message;
  }
  return String(reason);
}

export async function hotelSearchWorkflow(
  input: HotelSearchWorkflowInput
): Promise<HotelResult> {
  const city = typeof input.city === 'string' ? input.city.trim() : '';
  const checkIn = typeof input.checkIn === 'string' ? input.checkIn.trim() : '';
  const checkOut = typeof input.checkOut === 'string' ? input.checkOut.trim() : '';

  if (
    !city ||
    !isValidCalendarDate(checkIn) ||
    !isValidCalendarDate(checkOut) ||
    checkOut <= checkIn
  ) {
    throw ApplicationFailure.nonRetryable(
      'Invalid search parameters: valid city, checkIn, and checkOut (checkOut > checkIn) are required.',
      'VALIDATION_ERROR'
    );
  }

  const progress: WorkflowProgress = {
    stage: 'STARTING',
    message: `Starting hotel rate search for ${city}`,
    supplierAStatus: 'pending',
    supplierBStatus: 'pending',
  };

  setHandler(getSearchProgressQuery, () => progress);

  const retryPolicy = input.retryPolicy ?? {
    initialIntervalMs: 500,
    backoffCoefficient: 2,
    maximumAttempts: 3,
  };

  const supplierDeadlineMs = input.supplierDeadlineMs ?? 5000;
  const startToCloseTimeout = input.activityStartToCloseTimeoutMs ?? 10000;
  const heartbeatTimeout = input.heartbeatTimeoutMs ?? 1000;

  const { fetchSupplierAHotels, fetchSupplierBHotels } = proxyActivities<typeof activities>({
    startToCloseTimeout,
    heartbeatTimeout,
    cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
    retry: {
      initialInterval: retryPolicy.initialIntervalMs,
      backoffCoefficient: retryPolicy.backoffCoefficient,
      maximumAttempts: retryPolicy.maximumAttempts,
      nonRetryableErrorTypes: ['VALIDATION_ERROR', 'MALFORMED_RESPONSE', 'CLIENT_ERROR'],
    },
  });

  progress.stage = 'QUERYING_SUPPLIERS';
  progress.message = 'Querying Supplier A and Supplier B in parallel...';

  const runSupplierBranch = (
    supplier: SupplierName,
    invokeActivity: () => Promise<SupplierHotel[]>,
    setStatus: (status: WorkflowProgress['supplierAStatus']) => void
  ): Promise<SupplierOutcome> =>
    executeSupplierWithDeadline(supplier, supplierDeadlineMs, invokeActivity).then(
      (hotels): SupplierOutcome => {
        setStatus(hotels.length === 0 ? 'empty' : 'success');
        return { supplier, status: 'fulfilled', hotels };
      },
      (reason: unknown): SupplierOutcome => {
        if (CancellationScope.current().consideredCancelled && isCancellation(reason)) {
          setStatus('cancelled');
          throw reason;
        }
        setStatus(reason instanceof SupplierDeadlineError ? 'timed_out' : 'failed');
        return {
          supplier,
          status: 'rejected',
          hotels: [],
          errorMessage: extractErrorMessage(reason),
        };
      }
    );

  const supplierATask = runSupplierBranch(
    'Supplier A',
    () => fetchSupplierAHotels({ city, checkIn, checkOut, endpointUrl: input.supplierAUrl }),
    (status) => {
      progress.supplierAStatus = status;
    }
  );

  const supplierBTask = runSupplierBranch(
    'Supplier B',
    () => fetchSupplierBHotels({ city, checkIn, checkOut, endpointUrl: input.supplierBUrl }),
    (status) => {
      progress.supplierBStatus = status;
    }
  );

  let settledA: PromiseSettledResult<SupplierOutcome>;
  let settledB: PromiseSettledResult<SupplierOutcome>;

  try {
    [settledA, settledB] = await Promise.allSettled([supplierATask, supplierBTask]);
  } catch (err) {
    if (CancellationScope.current().consideredCancelled || isCancellation(err)) {
      progress.stage = 'CANCELLED';
      progress.message = 'Search cancelled';
      throw err;
    }
    throw err;
  }

  // If workflow cancellation occurred during execution, propagate cancellation immediately
  if (CancellationScope.current().consideredCancelled) {
    progress.stage = 'CANCELLED';
    progress.message = 'Search cancelled';
    if (settledA.status === 'rejected' && isCancellation(settledA.reason)) {
      throw settledA.reason;
    }
    if (settledB.status === 'rejected' && isCancellation(settledB.reason)) {
      throw settledB.reason;
    }
    throw new CancelledFailure('Hotel search workflow cancelled');
  }

  const outcomeA: SupplierOutcome =
    settledA.status === 'fulfilled'
      ? settledA.value
      : {
          supplier: 'Supplier A',
          status: 'rejected',
          hotels: [],
          errorMessage: extractErrorMessage(settledA.reason),
        };

  const outcomeB: SupplierOutcome =
    settledB.status === 'fulfilled'
      ? settledB.value
      : {
          supplier: 'Supplier B',
          status: 'rejected',
          hotels: [],
          errorMessage: extractErrorMessage(settledB.reason),
        };

  progress.stage = 'COMPARING_RATES';
  progress.message = 'Comparing available hotel rates...';

  const selection = selectCheapestHotel(outcomeA, outcomeB);

  if (selection.kind === 'NO_HOTELS') {
    progress.stage = 'FAILED';
    progress.message = selection.message;
    throw ApplicationFailure.nonRetryable(selection.message, 'NO_HOTELS_FOUND');
  }

  if (selection.kind === 'SUPPLIERS_FAILED') {
    progress.stage = 'FAILED';
    progress.message = selection.message;
    throw ApplicationFailure.nonRetryable(selection.message, 'SUPPLIERS_FAILED');
  }

  progress.stage = 'COMPLETED';
  progress.message = `Cheapest hotel found via ${selection.result.supplier}`;

  return selection.result;
}
