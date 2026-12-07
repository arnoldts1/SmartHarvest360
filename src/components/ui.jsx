import React, { useEffect } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

export function Brand({ large = false }) {
  return (
    <div className={`brand ${large ? "logo-large" : ""}`}>
      <span className="brand-mark"><img src="/favicon.svg" alt="" /></span>
      <div><strong>SmartHarvest</strong><small>360 · STORAGE INTELLIGENCE</small></div>
    </div>
  );
}

export function PageHeading({ eyebrow, title, description, actions }) {
  return (
    <section className="page-heading">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions}
    </section>
  );
}

const conditionLabels = { normal: "Normal", warning: "Warning", critical: "Critical", unknown: "No data" };

export function ConditionBadge({ condition = "unknown", label }) {
  return <span className={`condition-tag ${condition}`}><i />{label ?? conditionLabels[condition] ?? "Unknown"}</span>;
}

export function SeverityBadge({ severity }) {
  return <span className={`severity-badge ${severity ?? "info"}`}>{severity ?? "info"}</span>;
}

export function MetricCard({ label, value, unit, icon, tone }) {
  return (
    <article className={`metric-card ${tone ?? ""}`}>
      <div className="metric-label">{icon}<span>{label}</span></div>
      <strong>{value === null || value === undefined ? "—" : value}{unit && value !== null && value !== undefined && <small>{unit}</small>}</strong>
    </article>
  );
}

export function EmptyState({ icon, title, description, action }) {
  return (
    <div className="empty-block">
      {icon}
      <strong>{title}</strong>
      {description && <span>{description}</span>}
      {action}
    </div>
  );
}

export function LoadingBlock({ label = "Loading…", rows = 3 }) {
  return (
    <div className="skeleton-stack" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, index) => <span key={index} />)}
    </div>
  );
}

export function ErrorNotice({ message, onRetry, title = "Something went wrong" }) {
  if (!message) return null;
  return (
    <div className="error-banner" role="alert">
      <strong>{title}</strong>
      <span>{message}</span>
      {onRetry && <button type="button" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function Field({ label, hint, children, className = "" }) {
  return (
    <label className={`field ${className}`}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Modal({ open, onClose, title, description, children, footer, wide = false }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div className={`modal-card ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <div>
            <h2>{title}</h2>
            {description && <p>{description}</p>}
          </div>
          <button type="button" className="icon-button" onClick={() => onClose?.()} aria-label="Close dialog"><X size={18} /></button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-footer">{footer}</footer>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, description, confirmLabel = "Confirm", busy = false, tone = "danger" }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className={`primary-button compact ${tone}`} onClick={onConfirm} disabled={busy}>
            {busy ? "Working…" : confirmLabel}
          </button>
        </>
      }
    >
      <p className="confirm-text">{description}</p>
    </Modal>
  );
}

export function ToastViewport({ toasts, onDismiss }) {
  return (
    <div className="toast-viewport" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.tone}`}>
          {toast.tone === "error" ? <AlertTriangle size={16} /> : toast.tone === "info" ? <Info size={16} /> : <CheckCircle2 size={16} />}
          <span>{toast.message}</span>
          <button type="button" onClick={() => onDismiss(toast.id)} aria-label="Dismiss message"><X size={14} /></button>
        </div>
      ))}
    </div>
  );
}

export function Pagination({ page, pageSize, total, onChange }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  return (
    <div className="pagination">
      <button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</button>
      <span>Page {page} of {pages}</span>
      <button type="button" disabled={page >= pages} onClick={() => onChange(page + 1)}>Next</button>
    </div>
  );
}
