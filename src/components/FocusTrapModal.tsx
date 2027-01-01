import React, { useEffect, useRef } from 'react';

interface FocusTrapModalProps {
  open: boolean;
  labelledBy: string;
  onClose: () => void;
  variant?: 'modal' | 'sheet';
  maxWidthClass?: string;
  children: React.ReactNode;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export function FocusTrapModal({
  open,
  labelledBy,
  onClose,
  variant = 'modal',
  maxWidthClass = 'max-w-2xl',
  children,
}: FocusTrapModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const el = containerRef.current;
    if (el) {
      const focusables = el.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        el.focus();
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === 'Tab' && containerRef.current) {
        const focusables = Array.from(
          containerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((node) => node.offsetParent !== null || node === document.activeElement);

        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey) {
          if (document.activeElement === first || !containerRef.current.contains(document.activeElement)) {
            event.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !containerRef.current.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
        previousFocusRef.current.focus();
      }
    };
  }, [open, onClose]);

  if (!open) return null;

  const isSheet = variant === 'sheet';

  return (
    <div
      className={
        isSheet
          ? 'fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-4'
          : 'fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4'
      }
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={containerRef}
        tabIndex={-1}
        className={
          isSheet
            ? `pb-safe max-h-[88vh] w-full ${maxWidthClass} overflow-y-auto rounded-t-xl border border-[#5C6275] bg-[#14161B] shadow-2xl focus:outline-none sm:rounded-lg`
            : `max-h-[90vh] w-full ${maxWidthClass} overflow-y-auto rounded-lg border border-[#5C6275] bg-[#14161B] shadow-2xl focus:outline-none`
        }
      >
        {children}
      </div>
    </div>
  );
}
