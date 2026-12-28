"use client"

import * as React from "react"
import Link from "next/link"
import type { Session } from "next-auth"
import { CaretUpDown, SignOut } from "@phosphor-icons/react"
import { Avatar } from "@/components/ui/avatar"
import { Tooltip } from "@/components/ui/tooltip"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { useSignOut } from "./use-sign-out"
import { getAdminAreas } from "./admin-nav"

/**
 * ¿Mostrar «Mis vacaciones y permisos»? Lo decide el layout del servidor (`hasMyHr`) y lo publica `AppShell`: así el
 * dato llega al menú sin pasar por las barras de escritorio y de teléfono.
 */
export const MyHrLinkContext = React.createContext(false)

interface SidebarUserProfileProps {
  session: Session
  collapsed?: boolean
}

/**
 * Perfil de usuario anclado al fondo de la sidebar.
 *
 * - Expandido: avatar + nombre + email (con dropdown de acciones)
 * - Colapsado (rail): solo avatar con tooltip
 */
const SidebarUserProfileInner = React.memo(function SidebarUserProfileInner({
  session,
  collapsed = false,
}: SidebarUserProfileProps) {
  const { isSigningOut, handleSignOut } = useSignOut()

  const name = session.user.name ?? session.user.email ?? ""
  const email = session.user.email ?? ""

  if (collapsed) {
    return (
      <div className="flex flex-col items-center gap-1 border-t border-(--color-border) py-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-(--color-primary) cursor-pointer"
              aria-label="Abrir menú de usuario"
            >
              <Tooltip content={name} side="right" delayDuration={250}>
                <span><Avatar name={name} size="sm" /></span>
              </Tooltip>
            </button>
          </DropdownMenuTrigger>
          <UserDropdownContent
            session={session}
            isSigningOut={isSigningOut}
            onSignOut={handleSignOut}
          />
        </DropdownMenu>
      </div>
    )
  }

  return (
    <div className="border-t border-(--color-border) px-2.5 py-2.5">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center gap-2.5 rounded-xl p-1.5 text-left transition-colors duration-(--duration-fast) hover:bg-nav-hover-bg focus:outline-none focus-visible:ring-2 focus-visible:ring-(--color-primary) cursor-pointer"
            aria-label="Abrir menú de usuario"
          >
            <Avatar name={name} size="default" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-(--color-text) leading-tight">{name}</p>
              <p className="truncate text-xs text-(--color-text-subtle) leading-tight mt-0.5">{email}</p>
            </div>
            <CaretUpDown size={16} aria-hidden className="text-(--color-text-faint) shrink-0" />
          </button>
        </DropdownMenuTrigger>
        <UserDropdownContent
          session={session}
          isSigningOut={isSigningOut}
          onSignOut={handleSignOut}
        />
      </DropdownMenu>
    </div>
  )
})

function UserDropdownContent({
  session,
  isSigningOut,
  onSignOut,
}: {
  session: Session
  isSigningOut: boolean
  onSignOut: () => void
}) {
  // No basta con "tiene algún permiso admin:*": eso mostraría el link a
  // usuarios cuyo único permiso admin no corresponde a ningún destino visible
  // en el sidebar (ver components/layout/admin-nav.ts), llevándolos a un
  // callejón sin salida.
  const hasAdminAccess = getAdminAreas(session).length > 0
  const showMyHr = React.useContext(MyHrLinkContext)

  return (
    <DropdownMenuContent side="top" align="start" sideOffset={8} className="min-w-[13rem]">
      <DropdownMenuLabel>
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-semibold text-(--color-text)">{session.user.name}</span>
          <span
            title={session.user.email ?? undefined}
            className="text-xs text-(--color-text-subtle) font-normal truncate max-w-[12rem]"
          >
            {session.user.email}
          </span>
        </div>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem asChild>
        <Link
          href="/perfil"
          className="flex items-center gap-2 text-sm text-(--color-text) w-full cursor-pointer"
        >
          Mi perfil
        </Link>
      </DropdownMenuItem>
      {showMyHr && (
        <DropdownMenuItem asChild>
          <Link href="/mi" className="flex items-center gap-2 text-sm text-(--color-text) w-full cursor-pointer">
            Mis vacaciones y permisos
          </Link>
        </DropdownMenuItem>
      )}
      {hasAdminAccess && (
        <DropdownMenuItem asChild>
          <Link
            href="/admin"
            className="flex items-center gap-2 text-sm text-(--color-text) w-full cursor-pointer"
          >
            Administración
          </Link>
        </DropdownMenuItem>
      )}
      {hasAdminAccess && <DropdownMenuSeparator />}
      <DropdownMenuItem asChild>
        <button
          type="button"
          onClick={onSignOut}
          disabled={isSigningOut}
          className="flex w-full items-center gap-2 text-(--color-danger-ink) disabled:cursor-wait disabled:opacity-70"
        >
          <SignOut size={16} />
          <span>{isSigningOut ? "Cerrando..." : "Cerrar sesión"}</span>
        </button>
      </DropdownMenuItem>
    </DropdownMenuContent>
  )
}

export const SidebarUserProfile = SidebarUserProfileInner
