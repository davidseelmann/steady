import { useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'

interface BottomSheetProps {
  isOpen: boolean
  title: string
  onClose: () => void
  footer?: ReactNode
  children: ReactNode
}

export function BottomSheet({ isOpen, title, onClose, footer, children }: BottomSheetProps) {
  useEffect(() => {
    if (!isOpen) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', handleKey)
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="sheet-panel">
        <div className="sheet-top">
          <div className="sheet-grabber" />
          <div className="sheet-header">
            <h2 className="sheet-title">{title}</h2>
            <button
              id="close-sheet-btn"
              type="button"
              className="close-circle-btn"
              onClick={onClose}
              aria-label="Close sheet"
            >
              <X size={18} />
            </button>
          </div>
        </div>
        {footer ? (
          <>
            <div className="sheet-body">{children}</div>
            <div className="sheet-footer">{footer}</div>
          </>
        ) : (
          children
        )}
      </div>
    </div>
  )
}
