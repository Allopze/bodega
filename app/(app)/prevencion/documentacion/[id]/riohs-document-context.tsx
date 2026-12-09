"use client"

import * as React from "react"

/**
 * Le dice a la pestaña Distribución si el documento es el Reglamento Interno
 * (GOB-03): ahí la exención pide medio y archivo de constancia y la entrega a
 * quien no tiene sesión se registra con su firma. Un contexto y no una prop
 * para no atravesar el visor del documento, que no necesita saberlo; sin
 * proveedor (el visor rápido) el valor es `false` y el servidor rechaza lo que
 * un RIOHS no admite.
 */
const RiohsDocumentContext = React.createContext(false)

export function RiohsDocumentProvider({ isRiohs, children }: { isRiohs: boolean; children: React.ReactNode }) {
  return <RiohsDocumentContext.Provider value={isRiohs}>{children}</RiohsDocumentContext.Provider>
}

export function useIsRiohsDocument(): boolean {
  return React.useContext(RiohsDocumentContext)
}
