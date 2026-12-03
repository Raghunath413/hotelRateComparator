import path from 'path';
import dotenv from 'dotenv';
import { SupplierBehaviorConfig } from '../types/hotel.types';

// Load root .env if present, then backend/.env if present
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function parseBoolean(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined || value === '') return defaultValue;
  return value.toLowerCase() === 'true';
}

function parseNumber(value: string | undefined, defaultValue: number): number {
  if (value === undefined || value === '') return defaultValue;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : defaultValue;
}

export interface AppConfig {
  port: number;
  nodeEnv: string;
  frontendUrl: string;
  temporalAddress: string;
  temporalNamespace: string;
  temporalTaskQueue: string;
  supplierAUrl: string;
  supplierBUrl: string;
  supplierDeadlineMs: number;
  activityStartToCloseTimeoutMs: number;
  retryInitialIntervalMs: number;
  retryBackoffCoefficient: number;
  retryMaxAttempts: number;
}

export function getAppConfig(): AppConfig {
  const port = parseNumber(process.env.PORT, 5000);
  return {
    port,
    nodeEnv: process.env.NODE_ENV || 'development',
    frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
    temporalAddress: process.env.TEMPORAL_ADDRESS || 'localhost:7233',
    temporalNamespace: process.env.TEMPORAL_NAMESPACE || 'default',
    temporalTaskQueue: process.env.TEMPORAL_TASK_QUEUE || 'hotel-search-queue',
    supplierAUrl: process.env.SUPPLIER_A_URL || `http://localhost:${port}/supplierA/hotels`,
    supplierBUrl: process.env.SUPPLIER_B_URL || `http://localhost:${port}/supplierB/hotels`,
    supplierDeadlineMs: parseNumber(process.env.SUPPLIER_DEADLINE_MS, 5000),
    activityStartToCloseTimeoutMs: parseNumber(
      process.env.ACTIVITY_START_TO_CLOSE_TIMEOUT_MS,
      10000
    ),
    retryInitialIntervalMs: parseNumber(process.env.RETRY_INITIAL_INTERVAL_MS, 500),
    retryBackoffCoefficient: parseNumber(process.env.RETRY_BACKOFF_COEFFICIENT, 2),
    retryMaxAttempts: parseNumber(process.env.RETRY_MAX_ATTEMPTS, 3),
  };
}

export function getSupplierBehaviorFromEnv(supplier: 'A' | 'B'): SupplierBehaviorConfig {
  const prefix = supplier === 'A' ? 'SUPPLIER_A' : 'SUPPLIER_B';
  return {
    delayMs: parseNumber(process.env[`${prefix}_DELAY_MS`], supplier === 'A' ? 500 : 1000),
    failure: parseBoolean(process.env[`${prefix}_FAILURE`], false),
    empty: parseBoolean(process.env[`${prefix}_EMPTY`], false),
    networkError: parseBoolean(process.env[`${prefix}_NETWORK_ERROR`], false),
    malformed: parseBoolean(process.env[`${prefix}_MALFORMED`], false),
    failCount: parseNumber(process.env[`${prefix}_FAIL_COUNT`], 0),
  };
}
