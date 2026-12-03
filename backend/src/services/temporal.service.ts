import {
  ApplicationFailure,
  CancelledFailure,
  Client,
  Connection,
  WorkflowExecutionStatusName,
  WorkflowFailedError,
  WorkflowNotFoundError,
} from '@temporalio/client';
import { v4 as uuidv4 } from 'uuid';
import { getAppConfig } from '../config/env';
import {
  HotelResult,
  HotelSearchRequest,
  HotelSearchWorkflowInput,
  WorkflowProgress,
} from '../types/hotel.types';
import { getSearchProgressQuery, hotelSearchWorkflow } from '../workflows/hotel.workflow';

export interface SearchWorkflowResult {
  workflowId: string;
  result: HotelResult;
}

export interface CancelWorkflowResult {
  found: boolean;
  cancelled: boolean;
  alreadyCompleted: boolean;
  status?: WorkflowExecutionStatusName;
  message: string;
}

export interface WorkflowStatusResult {
  workflowId: string;
  status: WorkflowExecutionStatusName | 'UNKNOWN';
  progress?: WorkflowProgress;
}

export class NoHotelsFoundError extends Error {
  constructor(
    message: string,
    public readonly workflowId: string
  ) {
    super(message);
    this.name = 'NoHotelsFoundError';
  }
}

export class SuppliersFailedError extends Error {
  constructor(
    message: string,
    public readonly workflowId: string
  ) {
    super(message);
    this.name = 'SuppliersFailedError';
  }
}

export class WorkflowCancelledError extends Error {
  constructor(
    message: string,
    public readonly workflowId: string
  ) {
    super(message);
    this.name = 'WorkflowCancelledError';
  }
}

export class TemporalUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TemporalUnavailableError';
  }
}

export interface ITemporalService {
  startAndWaitSearch(
    request: HotelSearchRequest,
    options?: { searchToken?: string; onWorkflowStarted?: (workflowId: string) => void }
  ): Promise<SearchWorkflowResult>;
  cancelSearch(workflowId: string): Promise<CancelWorkflowResult>;
  getWorkflowStatus(workflowId: string): Promise<WorkflowStatusResult | null>;
  getWorkflowIdByToken(searchToken: string): string | undefined;
  checkHealth(): Promise<boolean>;
  close(): Promise<void>;
}

function isCancelledCause(error: unknown): boolean {
  let current: unknown = error;
  const visited = new Set<unknown>();

  while (current && typeof current === 'object' && !visited.has(current)) {
    visited.add(current);
    if (current instanceof CancelledFailure) {
      return true;
    }
    const errObj = current as { name?: string; message?: string; cause?: unknown };
    if (errObj.name === 'CancelledFailure') {
      return true;
    }
    current = errObj.cause;
  }

  return false;
}

function extractRootApplicationFailure(error: unknown): ApplicationFailure | null {
  let current: unknown = error;
  const visited = new Set<unknown>();

  while (current && typeof current === 'object' && !visited.has(current)) {
    visited.add(current);
    if (current instanceof ApplicationFailure) {
      return current;
    }
    current = (current as { cause?: unknown }).cause;
  }

  return null;
}

export class TemporalService implements ITemporalService {
  private connection: Connection | null = null;
  private client: Client | null = null;
  private readonly tokenToWorkflowId = new Map<string, string>();
  private readonly overrideUrls?: { supplierAUrl?: string; supplierBUrl?: string };

  constructor(options?: {
    client?: Client;
    supplierAUrl?: string;
    supplierBUrl?: string;
  }) {
    if (options?.client) {
      this.client = options.client;
    }
    if (options?.supplierAUrl || options?.supplierBUrl) {
      this.overrideUrls = {
        supplierAUrl: options.supplierAUrl,
        supplierBUrl: options.supplierBUrl,
      };
    }
  }

  private async getClient(): Promise<Client> {
    if (this.client) {
      return this.client;
    }

    const config = getAppConfig();
    try {
      this.connection = await Connection.connect({ address: config.temporalAddress });
      this.client = new Client({
        connection: this.connection,
        namespace: config.temporalNamespace,
      });
      return this.client;
    } catch (error) {
      this.connection = null;
      this.client = null;
      const details = error instanceof Error ? error.message : String(error);
      throw new TemporalUnavailableError(
        `Unable to connect to Temporal server at ${config.temporalAddress}: ${details}`
      );
    }
  }

  getWorkflowIdByToken(searchToken: string): string | undefined {
    return this.tokenToWorkflowId.get(searchToken);
  }

  async startAndWaitSearch(
    request: HotelSearchRequest,
    options?: { searchToken?: string; onWorkflowStarted?: (workflowId: string) => void }
  ): Promise<SearchWorkflowResult> {
    const config = getAppConfig();
    const client = await this.getClient();
    const workflowId = `hotel-search-${uuidv4()}`;

    if (options?.searchToken) {
      this.tokenToWorkflowId.set(options.searchToken, workflowId);
    }

    const workflowInput: HotelSearchWorkflowInput = {
      city: request.city.trim(),
      checkIn: request.checkIn.trim(),
      checkOut: request.checkOut.trim(),
      supplierDeadlineMs: config.supplierDeadlineMs,
      activityStartToCloseTimeoutMs: config.activityStartToCloseTimeoutMs,
      retryPolicy: {
        initialIntervalMs: config.retryInitialIntervalMs,
        backoffCoefficient: config.retryBackoffCoefficient,
        maximumAttempts: config.retryMaxAttempts,
      },
      supplierAUrl: this.overrideUrls?.supplierAUrl ?? config.supplierAUrl,
      supplierBUrl: this.overrideUrls?.supplierBUrl ?? config.supplierBUrl,
    };

    try {
      const handle = await client.workflow.start(hotelSearchWorkflow, {
        taskQueue: config.temporalTaskQueue,
        workflowId,
        args: [workflowInput],
      });

      options?.onWorkflowStarted?.(workflowId);

      const result = await handle.result();
      return { workflowId, result };
    } catch (error) {
      if (error instanceof WorkflowFailedError) {
        if (isCancelledCause(error)) {
          throw new WorkflowCancelledError('Search cancelled', workflowId);
        }

        const appFailure = extractRootApplicationFailure(error);
        if (appFailure) {
          if (appFailure.type === 'NO_HOTELS_FOUND') {
            throw new NoHotelsFoundError(appFailure.message || 'No hotels found', workflowId);
          }
          if (appFailure.type === 'SUPPLIERS_FAILED') {
            throw new SuppliersFailedError(
              appFailure.message || 'Both hotel suppliers failed',
              workflowId
            );
          }
          throw new SuppliersFailedError(appFailure.message, workflowId);
        }

        throw new SuppliersFailedError(error.message, workflowId);
      }

      if (error instanceof TemporalUnavailableError) {
        throw error;
      }

      throw new TemporalUnavailableError(
        error instanceof Error ? error.message : 'Temporal workflow execution failed'
      );
    } finally {
      if (options?.searchToken) {
        // Retain token briefly for late status polls, then evict cleanly
        const token = options.searchToken;
        setTimeout(() => {
          this.tokenToWorkflowId.delete(token);
        }, 15000).unref();
      }
    }
  }

  async cancelSearch(workflowId: string): Promise<CancelWorkflowResult> {
    const client = await this.getClient();
    const handle = client.workflow.getHandle(workflowId);

    try {
      const description = await handle.describe();
      const status = description.status.name;

      if (status !== 'RUNNING') {
        return {
          found: true,
          cancelled: false,
          alreadyCompleted: true,
          status,
          message: `Workflow already finished with status ${status}`,
        };
      }

      await handle.cancel();
      return {
        found: true,
        cancelled: true,
        alreadyCompleted: false,
        status: 'RUNNING',
        message: 'Search cancellation requested',
      };
    } catch (error) {
      if (error instanceof WorkflowNotFoundError) {
        return {
          found: false,
          cancelled: false,
          alreadyCompleted: false,
          message: `Workflow ${workflowId} was not found`,
        };
      }
      throw error;
    }
  }

  async getWorkflowStatus(workflowId: string): Promise<WorkflowStatusResult | null> {
    const client = await this.getClient();
    const handle = client.workflow.getHandle(workflowId);

    try {
      const description = await handle.describe();
      const status = description.status.name;
      let progress: WorkflowProgress | undefined;

      try {
        progress = await handle.query(getSearchProgressQuery);
      } catch {
        // Query may fail briefly before first workflow task completes or after eviction
      }

      return { workflowId, status, progress };
    } catch (error) {
      if (error instanceof WorkflowNotFoundError) {
        return null;
      }
      throw error;
    }
  }

  async checkHealth(): Promise<boolean> {
    try {
      const client = await this.getClient();
      await client.workflowService.getSystemInfo({});
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    if (this.connection) {
      await this.connection.close();
      this.connection = null;
      this.client = null;
    }
  }
}
