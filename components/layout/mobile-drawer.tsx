"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import type { Session } from "next-auth"
import { useMediaQuery } from "@/lib/hooks/use-media-query"
import { useReturnFocus } from "@/components/ui/dialog-focus"
import { cn } from "@/lib/utils"
import { MobileNav } from "./mobile-nav"
import { MOBILE_DRAWER_ID } from "./mobile-drawer-id"

interface MobileDrawerProps {
  open:                    boolean
  onOpenChange:            (open: boolean) => void
  session:                 Session
  worksiteName?:           string
  badgeCounts?:            Record<string, number>
  onNavigate?:             () => void
  enabledModuleIds?:       Set<string>
  disabledSubmoduleHrefs?: Set<string>
}

export function MobileDrawer({
  open,
  onOpenChange,
  session,
  worksiteName,
  badgeCounts,
  onNavigate,
  enabledModuleIds,
  disabledSubmoduleHrefs,
}: MobileDrawerProps) {
  const returnFocus = useReturnFocus()
  const desktop = useMediaQuery("(min-width: 1024px)")

  React.useEffect(() => {
    if (desktop && open) onOpenChange(false)
  }, [desktop, open, onOpenChange])

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className={cn(
            "fixed inset-0 z-40 lg:hidden bg-overlay",
            "data-[state=open]:animate-in data-[state=closed]:animate-out",
            "data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0",
            "duration-(--duration-slow)",
          )}
        />
        <DialogPrimitive.Content
          id={MOBILE_DRAWER_ID}
          aria-modal="true"
          aria-describedby={undefined}
          className={cn(
            "fixed inset-y-0 left-0 z-50 w-64 lg:hidden bg-(--color-chrome) border-r border-(--color-border)",
            "data-[state=open]:animate-in data-[state=closed]:animate-out",
            "data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left",
            "duration-(--duration-slow) ease-drawer",
          )}
          onOpenAutoFocus={returnFocus.onOpenAutoFocus}
          onFocusCapture={returnFocus.onFocusCapture}
          onCloseAutoFocus={returnFocus.onCloseAutoFocus}
        >
          <DialogPrimitive.Title className="sr-only">Menú de navegación</DialogPrimitive.Title>
          <MobileNav
            session={session}
            worksiteName={worksiteName}
            badgeCounts={badgeCounts}
            onNavigate={onNavigate}
            enabledModuleIds={enabledModuleIds}
            disabledSubmoduleHrefs={disabledSubmoduleHrefs}
          />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
