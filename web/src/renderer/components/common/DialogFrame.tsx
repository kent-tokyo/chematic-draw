import React, { useEffect } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { panelColors } from '../../lib/theme';

interface DialogFrameProps {
  theme: 'dark' | 'light';
  titleId: string;
  title: string;
  closeLabel: string;
  closeColor: string;
  onClose: () => void;
  size: React.CSSProperties;
  children: React.ReactNode;
}

/** A centred dialog with a title and close button. Traps focus and closes on
 * Escape or a click outside it; mount it only while the dialog is open. */
export function DialogFrame({ theme, titleId, title, closeLabel, closeColor, onClose, size, children }: DialogFrameProps) {
  const dialogRef = useFocusTrap(true);
  const { bgColor, borderColor, textColor } = panelColors(theme);

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0,0,0,0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2000,
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: bgColor,
          border: `1px solid ${borderColor}`,
          borderRadius: '8px',
          ...size,
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 10px 40px rgba(0,0,0,0.3)',
        }}
      >
        <div style={{ padding: '16px', borderBottom: `1px solid ${borderColor}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 id={titleId} style={{ margin: 0, color: textColor, fontSize: '18px' }}>{title}</h2>
          <button
            onClick={onClose}
            aria-label={closeLabel}
            style={{
              background: 'none',
              border: 'none',
              fontSize: '20px',
              cursor: 'pointer',
              color: closeColor,
            }}
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
