import axios from 'axios';
import { ApplicationFailure, CancelledFailure, Context, log } from '@temporalio/activity';
import { getAppConfig } from '../config/env';
import { FetchSupplierInput, SupplierHotel, SupplierName } from '../types/hotel.types';
import { validateSupplierPayload } from '../utils/hotel.utils';

const HEARTBEAT_INTERVAL_MS = 200;

async function fetchFromSupplier(
  supplier: SupplierName,
  input: FetchSupplierInput
): Promise<SupplierHotel[]> {
  const city = input.city?.trim();
  const checkIn = input.checkIn?.trim();
  const checkOut = input.checkOut?.trim();

  if (!city || !checkIn || !checkOut) {
    throw ApplicationFailure.nonRetryable(
      `Invalid search parameters for ${supplier}: city, checkIn, and checkOut are required.`,
      'VALIDATION_ERROR'
    );
  }

  const config = getAppConfig();
  const defaultUrl = supplier === 'Supplier A' ? config.supplierAUrl : config.supplierBUrl;
  const targetUrl = input.endpointUrl || defaultUrl;

  const ctx = Context.current();
  const cancellationSignal = ctx.cancellationSignal;

  if (cancellationSignal.aborted) {
    throw new CancelledFailure(`${supplier} activity cancelled before starting`);
  }

  // Emit periodic heartbeats so Temporal Server can deliver cancellation signals promptly.
  const heartbeatTimer = setInterval(() => {
    try {
      ctx.heartbeat({ supplier, timestamp: Date.now() });
    } catch {
      // Ignore heartbeat error if activity is already completing/cancelling
    }
  }, HEARTBEAT_INTERVAL_MS);

  try {
    ctx.heartbeat({ supplier, stage: 'requesting' });

    const response = await axios.get<string>(targetUrl, {
      params: { city, checkIn, checkOut },
      signal: cancellationSignal,
      timeout: config.activityStartToCloseTimeoutMs,
      // Keep raw string so malformed JSON is explicitly caught and classified as non-retryable
      responseType: 'text',
      transformResponse: [(rawData: unknown) => rawData],
      validateStatus: () => true,
    });

    if (cancellationSignal.aborted) {
      throw new CancelledFailure(`${supplier} activity cancelled`);
    }

    if (response.status >= 400 && response.status < 500) {
      throw ApplicationFailure.nonRetryable(
        `${supplier} rejected request with HTTP ${response.status}`,
        'CLIENT_ERROR'
      );
    }

    if (response.status >= 500) {
      throw ApplicationFailure.retryable(
        `${supplier} failed with HTTP ${response.status}`,
        'SUPPLIER_SERVER_ERROR'
      );
    }

    let parsed: unknown;
    if (typeof response.data === 'string') {
      try {
        parsed = JSON.parse(response.data);
      } catch {
        throw ApplicationFailure.nonRetryable(
          `${supplier} returned malformed JSON`,
          'MALFORMED_RESPONSE'
        );
      }
    } else {
      parsed = response.data;
    }

    try {
      return validateSupplierPayload(parsed);
    } catch (err) {
      throw ApplicationFailure.nonRetryable(
        err instanceof Error ? err.message : `${supplier} returned invalid payload`,
        'MALFORMED_RESPONSE'
      );
    }
  } catch (error) {
    if (error instanceof CancelledFailure || cancellationSignal.aborted || axios.isCancel(error)) {
      log.warn(`${supplier} activity cancelled`);
      throw new CancelledFailure(`${supplier} activity cancelled`);
    }

    if (error instanceof ApplicationFailure) {
      throw error;
    }

    if (axios.isAxiosError(error)) {
      const code = error.code || 'NETWORK_ERROR';
      throw ApplicationFailure.retryable(
        `${supplier} network/request error (${code}): ${error.message}`,
        'NETWORK_ERROR'
      );
    }

    throw ApplicationFailure.retryable(
      error instanceof Error ? error.message : `${supplier} unexpected error`,
      'UNKNOWN_SUPPLIER_ERROR'
    );
  } finally {
    clearInterval(heartbeatTimer);
  }
}

export async function fetchSupplierAHotels(
  input: Omit<FetchSupplierInput, 'supplier'>
): Promise<SupplierHotel[]> {
  return fetchFromSupplier('Supplier A', { ...input, supplier: 'Supplier A' });
}

export async function fetchSupplierBHotels(
  input: Omit<FetchSupplierInput, 'supplier'>
): Promise<SupplierHotel[]> {
  return fetchFromSupplier('Supplier B', { ...input, supplier: 'Supplier B' });
}
