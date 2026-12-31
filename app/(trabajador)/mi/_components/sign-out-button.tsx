"use client"

import { Button } from "@/components/ui/button"
import { useSignOut } from "@/components/layout/use-sign-out"

export function SignOutButton() {
  const { isSigningOut, handleSignOut } = useSignOut("/mi/entrar")
  return (
    <Button type="button" variant="ghost" size="lg" className="text-sm" onClick={handleSignOut} disabled={isSigningOut}>
      {isSigningOut ? "Cerrando..." : "Cerrar sesión"}
    </Button>
  )
}
