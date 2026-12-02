import React, { useEffect } from 'react';

export function Modal({ title, subtitle, onClose, children, footer, wide }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div>
            <h3>{title}</h3>
            {subtitle ? <div className="card-sub">{subtitle}</div> : null}
          </div>
          <button className="close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Stat({ label, value, foot, tone }) {
  return (
    <div className="card stat">
      <div className="stat-label">{label}</div>
      <div className={`stat-value${tone === 'brand' ? ' brand' : ''}`}>{value}</div>
      {foot ? <div className="stat-foot">{foot}</div> : null}
    </div>
  );
}

export function Badge({ tone = 'slate', children }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Spinner() {
  return <div className="spinner" />;
}

export function Empty({ title, children }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children}
    </div>
  );
}

export function Bars({ data, format }) {
  const max = Math.max(...data.map((d) => d.amount), 1);
  return (
    <div className="bars">
      {data.map((point) => {
        const height = point.amount > 0 ? Math.max(6, Math.round((point.amount / max) * 100)) : 3;
        return (
          <div className="bar-col" key={point.label}>
            <div className="bar-value">{point.amount > 0 ? format(point.amount) : ''}</div>
            <div className="bar-track">
              <div className={`bar-fill${point.amount > 0 ? '' : ' zero'}`} style={{ height: `${height}%` }} />
            </div>
            <div className="bar-label">{point.label}</div>
          </div>
        );
      })}
    </div>
  );
}

export function Banner({ tone = 'info', children }) {
  return <div className={`banner banner-${tone}`}>{children}</div>;
}
