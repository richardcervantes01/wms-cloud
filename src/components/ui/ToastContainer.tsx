import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import type { ToastMessage } from '../../types/wms';

interface ToastContainerProps {
  toasts: ToastMessage[];
}

export function ToastContainer({ toasts }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-5 bottom-5 z-50 flex max-w-sm flex-col gap-2"
    >
      {toasts.map((t) => {
        const styles =
          t.tipo === 'error'
            ? 'border-red-200 bg-red-50 text-red-900'
            : t.tipo === 'info'
              ? 'border-slate-200 bg-white text-slate-900'
              : 'border-slate-800 bg-slate-900 text-white';

        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-center gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium shadow-lg ${styles}`}
          >
            {t.tipo === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            ) : t.tipo === 'info' ? (
              <Info className="h-4 w-4 shrink-0 text-sky-600" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            )}
            <span>{t.mensaje}</span>
          </div>
        );
      })}
    </div>
  );
}
