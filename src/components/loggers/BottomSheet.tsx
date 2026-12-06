import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'

interface BottomSheetProps {
  isOpen: boolean
  title: string
  onClose: () => void
  headerSlot?: ReactNode
  footer?: ReactNode
  children: ReactNode
}

export function BottomSheet({
  isOpen,
  title,
  onClose,
  headerSlot,
  footer,
  children,
}: BottomSheetProps) {
  const [dragY, setDragY] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const touchStartYRef = useRef<number | null>(null)

  useEffect(() => {
    if (!isOpen) return
    setDragY(0)
    setIsDragging(false)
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

  const handleTouchStart = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement
    if (target.closest('button, input, select, textarea, a')) return
    touchStartYRef.current = e.touches[0].clientY
    setIsDragging(true)
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null) return
    const delta = e.touches[0].clientY - touchStartYRef.current
    if (delta > 0) {
      setDragY(delta)
    } else {
      setDragY(0)
    }
  }

  const handleTouchEnd = () => {
    if (touchStartYRef.current === null) return
    touchStartYRef.current = null
    setIsDragging(false)
    if (dragY > 84) {
      setDragY(0)
      onClose()
    } else {
      setDragY(0)
    }
  }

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
      <div
        className="sheet-panel"
        style={
          dragY > 0
            ? {
                transform: `translateY(${dragY}px)`,
                transition: isDragging ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
              }
            : undefined
        }
      >
        <div
          className="sheet-top"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
        >
          <div className="sheet-grabber" aria-hidden="true" />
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
          {headerSlot}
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
