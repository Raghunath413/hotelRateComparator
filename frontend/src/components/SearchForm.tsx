import React from 'react';
import { HotelSearchFormValues, ValidationErrors } from '../types/hotel.types';
import { getLocalTodayString } from '../utils/validation';

interface SearchFormProps {
  values: HotelSearchFormValues;
  errors: ValidationErrors;
  isLoading: boolean;
  isCancelling: boolean;
  canCancel: boolean;
  onChange: (field: keyof HotelSearchFormValues, value: string) => void;
  onSubmit: (event: React.FormEvent) => void;
  onCancel: () => void;
}

const SUGGESTED_CITIES = ['Delhi', 'Mumbai', 'Bangalore', 'Jaipur'];

export const SearchForm: React.FC<SearchFormProps> = ({
  values,
  errors,
  isLoading,
  isCancelling,
  canCancel,
  onChange,
  onSubmit,
  onCancel,
}) => {
  const today = getLocalTodayString();

  return (
    <form className="search-card" onSubmit={onSubmit} noValidate>
      <div className="form-grid">
        <div className="form-field form-field--city">
          <label htmlFor="city-input" className="field-label">
            City
          </label>
          <input
            id="city-input"
            type="text"
            placeholder="e.g. Delhi, Mumbai, Bangalore"
            value={values.city}
            onChange={(e) => onChange('city', e.target.value)}
            disabled={isLoading}
            aria-invalid={Boolean(errors.city)}
            aria-describedby={errors.city ? 'city-error' : undefined}
            className={errors.city ? 'input input--error' : 'input'}
          />
          {errors.city && (
            <p id="city-error" className="field-error" role="alert">
              {errors.city}
            </p>
          )}
          <div className="city-chips" aria-label="Popular cities">
            {SUGGESTED_CITIES.map((city) => (
              <button
                key={city}
                type="button"
                className="city-chip"
                disabled={isLoading}
                onClick={() => onChange('city', city)}
              >
                {city}
              </button>
            ))}
          </div>
        </div>

        <div className="form-field">
          <label htmlFor="checkin-input" className="field-label">
            Check-in Date
          </label>
          <input
            id="checkin-input"
            type="date"
            min={today}
            value={values.checkIn}
            onChange={(e) => onChange('checkIn', e.target.value)}
            disabled={isLoading}
            aria-invalid={Boolean(errors.checkIn)}
            aria-describedby={errors.checkIn ? 'checkin-error' : undefined}
            className={errors.checkIn ? 'input input--error' : 'input'}
          />
          {errors.checkIn && (
            <p id="checkin-error" className="field-error" role="alert">
              {errors.checkIn}
            </p>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="checkout-input" className="field-label">
            Check-out Date
          </label>
          <input
            id="checkout-input"
            type="date"
            min={values.checkIn || today}
            value={values.checkOut}
            onChange={(e) => onChange('checkOut', e.target.value)}
            disabled={isLoading}
            aria-invalid={Boolean(errors.checkOut)}
            aria-describedby={errors.checkOut ? 'checkout-error' : undefined}
            className={errors.checkOut ? 'input input--error' : 'input'}
          />
          {errors.checkOut && (
            <p id="checkout-error" className="field-error" role="alert">
              {errors.checkOut}
            </p>
          )}
        </div>
      </div>

      <div className="form-actions">
        <button
          type="submit"
          className="btn btn--primary"
          disabled={isLoading}
        >
          {isLoading ? (
            <>
              <span className="spinner" aria-hidden="true" />
              Searching Hotels...
            </>
          ) : (
            'Search Hotels'
          )}
        </button>

        {isLoading && (
          <button
            type="button"
            className="btn btn--danger"
            onClick={onCancel}
            disabled={!canCancel || isCancelling}
          >
            {isCancelling ? 'Cancelling...' : 'Cancel Search'}
          </button>
        )}
      </div>
    </form>
  );
};
