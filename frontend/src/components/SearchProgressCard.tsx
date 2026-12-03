import React from 'react';
import { SupplierProgressStatus, WorkflowProgress } from '../types/hotel.types';

interface SearchProgressCardProps {
  workflowId: string | null;
  progress: WorkflowProgress | null;
}

const STATUS_LABELS: Record<SupplierProgressStatus, string> = {
  pending: 'Querying...',
  success: 'Responded',
  empty: 'No rooms',
  failed: 'Failed',
  timed_out: 'Timed out (>5s)',
  cancelled: 'Cancelled',
};

export const SearchProgressCard: React.FC<SearchProgressCardProps> = ({
  workflowId,
  progress,
}) => {
  return (
    <section className="progress-card" aria-live="polite" aria-label="Search Progress">
      <div className="progress-header">
        <div className="progress-title-row">
          <span className="pulse-dot" aria-hidden="true" />
          <h2>Temporal Workflow Running</h2>
        </div>
        {workflowId && (
          <span className="workflow-pill" title="Temporal Workflow ID">
            ID: <code>{workflowId}</code>
          </span>
        )}
      </div>

      <p className="progress-message">
        {progress?.message || 'Starting parallel supplier queries via Temporal...'}
      </p>

      <div className="supplier-status-grid">
        <div className={`supplier-badge supplier-badge--${progress?.supplierAStatus || 'pending'}`}>
          <span className="supplier-badge__name">Supplier A</span>
          <span className="supplier-badge__status">
            {STATUS_LABELS[progress?.supplierAStatus || 'pending']}
          </span>
        </div>
        <div className={`supplier-badge supplier-badge--${progress?.supplierBStatus || 'pending'}`}>
          <span className="supplier-badge__name">Supplier B</span>
          <span className="supplier-badge__status">
            {STATUS_LABELS[progress?.supplierBStatus || 'pending']}
          </span>
        </div>
      </div>
    </section>
  );
};
