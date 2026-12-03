import React from 'react';
import { HotelResult } from '../types/hotel.types';

interface HotelResultCardProps {
  hotel: HotelResult;
  workflowId: string | null;
  city: string;
  checkIn: string;
  checkOut: string;
}

export const HotelResultCard: React.FC<HotelResultCardProps> = ({
  hotel,
  workflowId,
  city,
  checkIn,
  checkOut,
}) => {
  const formattedPrice = new Intl.NumberFormat('en-IN').format(hotel.price);

  return (
    <section className="result-card result-card--cheapest" aria-label="Cheapest Hotel Result">
      <div className="result-card__top">
        <div>
          <span className="cheapest-badge">Cheapest Available Rate</span>
          <h2 className="result-card__hotel-name">{hotel.name}</h2>
          <p className="result-card__meta">
            {city} &bull; {checkIn} to {checkOut}
          </p>
        </div>

        <div className="result-card__price-box">
          <span className="result-card__currency">{hotel.currency}</span>
          <span className="result-card__price">{formattedPrice}</span>
          <span className="result-card__per-stay">Lowest verified rate</span>
        </div>
      </div>

      <dl className="result-details">
        <div className="result-details__item">
          <dt>Hotel Name</dt>
          <dd>{hotel.name}</dd>
        </div>
        <div className="result-details__item">
          <dt>Hotel ID</dt>
          <dd>
            <code>{hotel.hotelId}</code>
          </dd>
        </div>
        <div className="result-details__item">
          <dt>Supplier</dt>
          <dd>
            <span className="supplier-pill">{hotel.supplier}</span>
          </dd>
        </div>
        <div className="result-details__item">
          <dt>Currency</dt>
          <dd>{hotel.currency}</dd>
        </div>
        <div className="result-details__item">
          <dt>Price</dt>
          <dd>
            {hotel.currency} {formattedPrice}
          </dd>
        </div>
        {workflowId && (
          <div className="result-details__item">
            <dt>Workflow ID</dt>
            <dd>
              <code>{workflowId}</code>
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
};
