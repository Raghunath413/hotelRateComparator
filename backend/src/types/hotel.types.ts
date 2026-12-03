export type SupplierName = 'Supplier A' | 'Supplier B';

export interface SupplierHotel {
  hotelId: string;
  name: string;
  price: number;
  currency: string;
}

export interface HotelResult extends SupplierHotel {
  supplier: SupplierName;
}

export interface HotelSearchRequest {
  city: string;
  checkIn: string;
  checkOut: string;
}

export interface RetryPolicyConfig {
  initialIntervalMs: number;
  backoffCoefficient: number;
  maximumAttempts: number;
}

export interface HotelSearchWorkflowInput extends HotelSearchRequest {
  supplierDeadlineMs?: number;
  activityStartToCloseTimeoutMs?: number;
  heartbeatTimeoutMs?: number;
  retryPolicy?: RetryPolicyConfig;
  supplierAUrl?: string;
  supplierBUrl?: string;
}

export interface FetchSupplierInput {
  supplier: SupplierName;
  city: string;
  checkIn: string;
  checkOut: string;
  endpointUrl?: string;
}

export type SupplierProgressStatus =
  | 'pending'
  | 'success'
  | 'empty'
  | 'failed'
  | 'timed_out'
  | 'cancelled';

export type WorkflowStage =
  | 'STARTING'
  | 'QUERYING_SUPPLIERS'
  | 'COMPARING_RATES'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'FAILED';

export interface WorkflowProgress {
  stage: WorkflowStage;
  message: string;
  supplierAStatus: SupplierProgressStatus;
  supplierBStatus: SupplierProgressStatus;
}

export interface SupplierBehaviorConfig {
  delayMs: number;
  failure: boolean;
  empty: boolean;
  networkError: boolean;
  malformed: boolean;
  failCount: number;
}

export interface SearchHotelsSuccessResponse {
  success: true;
  workflowId: string;
  data: HotelResult;
}

export interface SearchHotelsErrorResponse {
  success: false;
  workflowId?: string;
  cancelled?: boolean;
  message: string;
  errors?: string[];
}

export type SearchHotelsResponse = SearchHotelsSuccessResponse | SearchHotelsErrorResponse;
