import axios from 'axios';
import {
  HotelSearchFormValues,
  SearchHotelsErrorResponse,
  SearchHotelsSuccessResponse,
  SearchProgressResponse,
} from '../types/hotel.types';

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '';

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 25000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export interface ApiErrorInfo {
  message: string;
  isCancelled: boolean;
  isTimeout: boolean;
  isUnavailable: boolean;
  workflowId?: string;
}

export function parseApiError(error: unknown): ApiErrorInfo {
  if (axios.isAxiosError(error)) {
    if (error.code === 'ECONNABORTED' || error.message.toLowerCase().includes('timeout')) {
      return {
        message: 'The search request timed out before completing. Please try again.',
        isCancelled: false,
        isTimeout: true,
        isUnavailable: false,
      };
    }

    if (!error.response) {
      return {
        message:
          'Backend server is unavailable. Please make sure the Express API server is running.',
        isCancelled: false,
        isTimeout: false,
        isUnavailable: true,
      };
    }

    const data = error.response.data as Partial<SearchHotelsErrorResponse> | undefined;
    const status = error.response.status;
    const message = data?.message || `Request failed with status ${status}`;
    const isCancelled = status === 499 || Boolean(data?.cancelled);

    return {
      message: isCancelled ? 'Search cancelled' : message,
      isCancelled,
      isTimeout: status === 504,
      isUnavailable: status === 503,
      workflowId: data?.workflowId,
    };
  }

  return {
    message: error instanceof Error ? error.message : 'An unexpected error occurred.',
    isCancelled: false,
    isTimeout: false,
    isUnavailable: false,
  };
}

export async function searchHotels(
  payload: HotelSearchFormValues,
  searchToken: string
): Promise<SearchHotelsSuccessResponse> {
  const response = await apiClient.post<SearchHotelsSuccessResponse>(
    '/api/search-hotels',
    {
      city: payload.city.trim(),
      checkIn: payload.checkIn,
      checkOut: payload.checkOut,
    },
    {
      headers: {
        'X-Search-Token': searchToken,
      },
    }
  );
  return response.data;
}

export async function getSearchProgressByToken(
  searchToken: string
): Promise<SearchProgressResponse> {
  const response = await apiClient.get<SearchProgressResponse>(
    `/api/search-hotels/by-token/${encodeURIComponent(searchToken)}`,
    { timeout: 5000 }
  );
  return response.data;
}

export async function cancelHotelSearch(workflowId: string): Promise<{
  success: boolean;
  cancelled?: boolean;
  alreadyCompleted?: boolean;
  message: string;
}> {
  const response = await apiClient.post(
    `/api/search-hotels/${encodeURIComponent(workflowId)}/cancel`,
    {},
    { timeout: 8000 }
  );
  return response.data;
}
