import { AdminSectionNav } from "@/components/admin/admin-section-nav"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requireAuth, can } from "@/lib/auth/can"
import { db } from "@/db"
import { users } from "@/db/schema"
import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { visibleUserIdsForAdminScope } from "@/lib/auth/admin-user-scope"
import { operatingAccount } from "@/lib/auth/self-service-accounts"
import { PageContainer } from "@/components/ui/page-container"
import { listActiveSubstitutions } from "@/lib/services/substitutions"
import { SuplenciasClient } from "./suplencias-client"

export const metadata: Metadata = {
  title: "Suplencias",
  description: "Gestión de reemplazos temporales para ausencias de rol",
}

export default async function SuplenciasPage() {
  const session = await requireAuth()
  if (!can(session, "admin:users")) {
    redirect("/admin")
  }

  // Igual que /admin/usuarios: un admin de faena sólo ve (y el servidor sólo le
  // deja crear, extender o revocar) suplencias de usuarios de sus faenas.
  const visibleUserIds = await visibleUserIdsForAdminScope(db, session)
  const userScope = visibleUserIds === undefined
    ? undefined
    : visibleUserIds.length > 0
      ? inArray(users.id, visibleUserIds)
      : sql`false`

  // Dos lecturas independientes: corren en paralelo en vez de encadenarse.
  const [activeUsers, allSubstitutions] = await Promise.all([
    // Lista de usuarios titulares activos
    db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(and(operatingAccount, eq(users.isTemporary, false), userScope))
      .orderBy(asc(users.name)),
    // Lista de suplencias (temporales)
    listActiveSubstitutions(),
  ])
  const visible = visibleUserIds === undefined ? null : new Set(visibleUserIds)
  const substitutions = visible ? allSubstitutions.filter((row) => visible.has(row.user.id)) : allSubstitutions

  return (
    <PageContainer width="wide">
      <SuplenciasClient
        navigation={<AdminSectionNav session={session} href="/admin/suplencias" />}
        activeUsers={activeUsers}
        substitutions={substitutions}
      />
    </PageContainer>
  )
}
