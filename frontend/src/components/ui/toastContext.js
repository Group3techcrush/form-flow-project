import { createContext, useContext } from 'react'

export const ToastContext = createContext(null)

/** show({ message, tone }) and dismiss(id) from the nearest <ToastProvider>. */
export function useToast() {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast must be used inside <ToastProvider>')
  return context
}
