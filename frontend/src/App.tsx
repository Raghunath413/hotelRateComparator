import React, { useEffect, useRef, useState } from 'react';
import { HotelResultCard } from './components/HotelResultCard';
import { SearchForm } from './components/SearchForm';
import { SearchProgressCard } from './components/SearchProgressCard';
import {
  cancelHotelSearch,
  getSearchProgressByToken,
  parseApiError,
  searchHotels,
} from './services/hotelApi';
import {
  HotelResult,
  HotelSearchFormValues,
  ValidationErrors,
  WorkflowProgress,
} from './types/hotel.types';
import {
  addDaysToDateString,
  getLocalTodayString,
  validateHotelSearchForm,
} from './utils/validation';

function createSearchToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `search-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const App: React.FC = () => {
  const today = getLocalTodayString();

  const [formValues, setFormValues] = useState<HotelSearchFormValues>({
    city: 'Delhi',
    checkIn: addDaysToDateString(today, 1),
    checkOut: addDaysToDateString(today, 3),
  });
  const [validationErrors, setValidationErrors] = useState<ValidationErrors>({});
  const [isLoading, setIsLoading] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [activeWorkflowId, setActiveWorkflowId] = useState<string | null>(null);
  const [progress, setProgress] = useState<WorkflowProgress | null>(null);
  const [result, setResult] = useState<HotelResult | null>(null);
  const [completedWorkflowId, setCompletedWorkflowId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [lastQuery, setLastQuery] = useState<HotelSearchFormValues | null>(null);

  const inFlightRef = useRef(false);
  const workflowIdRef = useRef<string | null>(null);
  const searchTokenRef = useRef<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopPolling();
    };
  }, []);

  const handleFieldChange = (field: keyof HotelSearchFormValues, value: string) => {
    setFormValues((prev) => ({ ...prev, [field]: value }));
    setValidationErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleSearchSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (inFlightRef.current) {
      return;
    }

    const errors = validateHotelSearchForm(formValues);
    setValidationErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    inFlightRef.current = true;
    setIsLoading(true);
    setIsCancelling(false);
    setResult(null);
    setCompletedWorkflowId(null);
    setErrorMessage(null);
    setStatusNotice(null);
    setActiveWorkflowId(null);
    workflowIdRef.current = null;
    setProgress(null);

    const token = createSearchToken();
    searchTokenRef.current = token;
    const submittedQuery: HotelSearchFormValues = {
      city: formValues.city.trim(),
      checkIn: formValues.checkIn,
      checkOut: formValues.checkOut,
    };
    setLastQuery(submittedQuery);

    stopPolling();
    pollTimerRef.current = window.setInterval(async () => {
      if (!inFlightRef.current || searchTokenRef.current !== token) {
        return;
      }
      try {
        const statusData = await getSearchProgressByToken(token);
        if (!inFlightRef.current || searchTokenRef.current !== token) {
          return;
        }
        if (statusData.workflowId) {
          workflowIdRef.current = statusData.workflowId;
          setActiveWorkflowId(statusData.workflowId);
        }
        if (statusData.progress) {
          setProgress(statusData.progress);
        }
      } catch {
        // Non-fatal polling error while workflow initializes or finishes
      }
    }, 250);

    try {
      const response = await searchHotels(submittedQuery, token);
      setResult(response.data);
      setCompletedWorkflowId(response.workflowId);
    } catch (error) {
      const parsed = parseApiError(error);
      if (parsed.isCancelled) {
        setStatusNotice('Search cancelled');
      } else {
        setErrorMessage(parsed.message);
      }
    } finally {
      stopPolling();
      inFlightRef.current = false;
      searchTokenRef.current = null;
      setIsLoading(false);
      setIsCancelling(false);
    }
  };

  const handleCancelSearch = async () => {
    if (!inFlightRef.current || isCancelling) {
      return;
    }

    setIsCancelling(true);

    try {
      let targetWorkflowId = workflowIdRef.current;

      if (!targetWorkflowId && searchTokenRef.current) {
        const statusData = await getSearchProgressByToken(searchTokenRef.current);
        if (statusData.workflowId) {
          targetWorkflowId = statusData.workflowId;
          workflowIdRef.current = statusData.workflowId;
          setActiveWorkflowId(statusData.workflowId);
        }
      }

      if (!targetWorkflowId) {
        setErrorMessage('Workflow is still initializing; please retry cancelling.');
        setIsCancelling(false);
        return;
      }

      const cancelResult = await cancelHotelSearch(targetWorkflowId);
      if (cancelResult.alreadyCompleted) {
        setStatusNotice(cancelResult.message);
      }
    } catch (error) {
      const parsed = parseApiError(error);
      setErrorMessage(parsed.message);
      setIsCancelling(false);
    }
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header__badge">Temporal Workflow Orchestration</div>
        <h1 className="app-header__title">Hotel Rate Comparator</h1>
        <p className="app-header__subtitle">
          Queries independent hotel suppliers in parallel with a 5-second deadline, automatic
          retries, and deterministic cheapest-rate selection.
        </p>
      </header>

      <main className="app-main">
        <SearchForm
          values={formValues}
          errors={validationErrors}
          isLoading={isLoading}
          isCancelling={isCancelling}
          canCancel={isLoading}
          onChange={handleFieldChange}
          onSubmit={handleSearchSubmit}
          onCancel={handleCancelSearch}
        />

        {isLoading && <SearchProgressCard workflowId={activeWorkflowId} progress={progress} />}

        {statusNotice && !isLoading && (
          <div className="alert alert--warning" role="status">
            <strong>{statusNotice}</strong>
            <span>The active Temporal workflow was cancelled safely.</span>
          </div>
        )}

        {errorMessage && !isLoading && (
          <div className="alert alert--error" role="alert">
            <strong>Unable to complete hotel search</strong>
            <span>{errorMessage}</span>
          </div>
        )}

        {result && !isLoading && lastQuery && (
          <HotelResultCard
            hotel={result}
            workflowId={completedWorkflowId}
            city={lastQuery.city}
            checkIn={lastQuery.checkIn}
            checkOut={lastQuery.checkOut}
          />
        )}
      </main>
    </div>
  );
};

export default App;
