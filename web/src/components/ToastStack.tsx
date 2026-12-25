import type { ToastItem } from '../types/domain';

interface ToastStackProps {
  toasts: ToastItem[];
}

export function ToastStack({ toasts }: ToastStackProps) {
  return (
    <div className="toast-container" aria-live="polite" aria-atomic="true">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast${toast.isError ? ' error' : ''}`}>
          {toast.message}
        </div>
      ))}
    </div>
  );
}
