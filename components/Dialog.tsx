'use client';

import { X } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import type React from 'react';

export type DialogWidth = 'sm' | 'md' | 'lg' | 'xl';

const focusableSelector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const widthClasses: Record<DialogWidth, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-4xl',
};

export function Dialog({
  isOpen,
  onClose,
  title,
  icon,
  width = 'md',
  closeOnBackdrop = true,
  scrollable = false,
  stopBackdropPropagation = false,
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  icon?: React.ReactNode;
  width?: DialogWidth;
  closeOnBackdrop?: boolean;
  scrollable?: boolean;
  stopBackdropPropagation?: boolean;
  children: React.ReactNode;
}): React.JSX.Element | null {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusedElementRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;

    previousFocusedElementRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

    const getFocusableElements = (): HTMLElement[] => {
      const dialog = dialogRef.current;
      return dialog ? Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector)) : [];
    };

    const focusFirstElement = () => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      (getFocusableElements()[0] ?? dialog).focus();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab') return;

      const dialog = dialogRef.current;
      if (!dialog) return;

      const focusableElements = getFocusableElements();
      if (focusableElements.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];
      const activeElement = document.activeElement;

      if (event.shiftKey && (activeElement === firstElement || !dialog.contains(activeElement))) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && (activeElement === lastElement || !dialog.contains(activeElement))) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    focusFirstElement();

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocusedElementRef.current?.focus();
      previousFocusedElementRef.current = null;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const titleElement = (
    <h2 id={titleId} className="mb-2 pr-12 text-lg font-bold text-slate-800 flex items-center gap-2">
      {icon}
      {title}
    </h2>
  );

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-[200] p-4"
      onMouseDown={(event) => {
        if (stopBackdropPropagation) event.stopPropagation();
        if (closeOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`bg-white rounded-xl shadow-xl w-full overflow-hidden relative animate-in fade-in zoom-in duration-200 ${widthClasses[width]}${scrollable ? ' max-h-[90vh] flex flex-col' : ''}`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="閉じる"
          className="absolute right-4 top-4 p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-md transition-colors"
        >
          <X className="h-5 w-5" />
        </button>
        {scrollable ? (
          <>
            <div className="px-6 pt-6">
              {titleElement}
            </div>
            <div className="flex-1 overflow-y-auto px-6 pb-6">
              {children}
            </div>
          </>
        ) : (
          <div className="p-6">
            {titleElement}
            {children}
          </div>
        )}
      </div>
    </div>
  );
}
