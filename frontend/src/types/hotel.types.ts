export type SupplierName = 'Supplier A' | 'Supplier B';

export interface HotelResult {
  hotelId: string;
  name: string;
  price: number;
  currency: string;
  supplier: SupplierName;
}

export interface HotelSearchFormValues {
  city: string;
  checkIn: string;
  checkOut: string;
}

export interface ValidationErrors {
  city?: string;
  checkIn?: string;
  checkOut?: string;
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

export interface SearchProgressResponse {
  success: boolean;
  pending?: boolean;
  workflowId?: string;
  status?: string;
  progress?: WorkflowProgress | null;
  message?: string;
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
