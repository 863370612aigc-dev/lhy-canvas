"use client"

import { createContext, useContext, type ReactNode } from "react"

export type CanvasProjectContextValue = {
  projectId: string
  persistenceKey: string
}

const CanvasProjectContext = createContext<CanvasProjectContextValue | null>(null)

export function CanvasProjectProvider({
  value,
  children,
}: {
  value: CanvasProjectContextValue
  children: ReactNode
}) {
  return <CanvasProjectContext.Provider value={value}>{children}</CanvasProjectContext.Provider>
}

export function useCanvasProjectContext() {
  return useContext(CanvasProjectContext)
}
