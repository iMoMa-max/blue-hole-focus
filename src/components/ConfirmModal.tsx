import React from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  message,
  confirmLabel = '确认',
  cancelLabel = '取消',
  danger = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex: 70 }}
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '420px', width: 'min(420px, 92vw)' }}
      >
        <div className="modal-header" style={{ marginBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
            <AlertTriangle
              size={20}
              style={{ color: danger ? '#fb7185' : '#fbbf24', flexShrink: 0 }}
            />
            <h2 id="confirm-modal-title" className="modal-title" style={{ fontSize: '16px' }}>
              {title}
            </h2>
          </div>
          <button type="button" className="btn icon-btn" onClick={onCancel} aria-label="关闭确认框">
            <X size={15} />
          </button>
        </div>

        <p
          style={{
            margin: '0 0 18px',
            fontSize: '13.5px',
            lineHeight: 1.6,
            color: 'var(--text-secondary)',
          }}
        >
          {message}
        </p>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <button type="button" className="btn" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
            autoFocus
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
