import { useEffect } from 'react'

export interface ToastState {
  message: string
  actionLabel?: string
  onAction?: () => void
}

export default function Toast({ toast, onDone }: { toast: ToastState; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, toast.onAction ? 6000 : 3200)
    return () => clearTimeout(t)
  }, [toast, onDone])

  return (
    <div className="toast-wrap">
      <div className="toast" role="status">
        <span>{toast.message}</span>
        {toast.onAction ? (
          <button
            onClick={() => {
              toast.onAction?.()
              onDone()
            }}
          >
            {toast.actionLabel ?? 'Undo'}
          </button>
        ) : null}
      </div>
    </div>
  )
}
