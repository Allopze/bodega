import { createHash, randomUUID } from "node:crypto"
import { expect, type Locator, type Page } from "@playwright/test"
import postgres, { type Sql } from "postgres"

/**
 * Siembra propia del recorrido de Recursos Humanos: su faena ya abierta en Chome, una trabajadora sin cuenta, su
 * jefatura y una persona de RR. HH. Va aquí y no en `setup-db.ts` para no mover los conteos de otras specs, y al
 * terminar queda todo dado de baja. `RUN` permite repetirla sobre la misma base.
 */
const RUN = Date.now().toString(36).slice(-6).toUpperCase()

export const RRHH = {
  worksiteId: `ws-rrhh-${RUN}`,
  worksiteName: `Planta Rosal ${RUN}`,
  rosa: { workerId: `w-rrhh-rosa-${RUN}`, name: `Rosa Prueba ${RUN}`, email: `rosa.${RUN.toLowerCase()}@correo.test`, token: randomUUID() },
  jorge: { workerId: `w-rrhh-jorge-${RUN}`, name: `Jorge Jefatura ${RUN}`, email: `jorge.${RUN.toLowerCase()}@e2e.chome.cl` },
  paula: { name: `Paula Personas ${RUN}`, email: `paula.${RUN.toLowerCase()}@e2e.chome.cl` },
  /** Saldo inicial de Rosa. Con fecha de hoy, así el devengo no agrega nada. */
  openingDays: 15,
  password: "chome2026",
} as const

export function todayInChile(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" })
}

/** Lunes y viernes de la semana subsiguiente: sin fines de semana, y si cae un feriado lo cuenta la aplicación. */
export function vacationWeek(): { from: string; to: string } {
  const day = new Date(`${todayInChile()}T12:00:00Z`)
  day.setUTCDate(day.getUTCDate() + ((8 - day.getUTCDay()) % 7 || 7) + 7)
  const from = day.toISOString().slice(0, 10)
  day.setUTCDate(day.getUTCDate() + 4)
  return { from, to: day.toISOString().slice(0, 10) }
}

export async function withSql<T>(run: (sql: Sql) => Promise<T>): Promise<T> {
  const sql = postgres(process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL!, { max: 1 })
  try {
    return await run(sql)
  } finally {
    await sql.end()
  }
}

export async function seedRrhh() {
  await withSql((sql) => sql.begin(async (tx) => {
    const now = new Date().toISOString()
    const today = todayInChile()
    const { rosa, jorge, paula } = RRHH

    // La base E2E no trae el rol `trabajador`, y el de RR. HH. del fixture sólo ve la sincronización con Talana.
    await tx`insert into roles (id, name, label, is_global) values ('rol-trabajador', 'trabajador', 'Trabajador', false) on conflict do nothing`
    await tx`
      insert into role_permissions (role_id, permission_id)
      select r.id, p.id from roles r, permissions p where r.name = 'trabajador' and p.name = 'rrhh:self:use'
      on conflict do nothing`
    const hrRole = `rol-rrhh-${RUN}`
    await tx`insert into roles (id, name, label, is_global) values (${hrRole}, ${`rrhh_modulo_${RUN}`}, 'Recursos Humanos E2E', true)`
    await tx`insert into role_permissions (role_id, permission_id) select ${hrRole}, id from permissions where name like 'rrhh:%'`

    await tx`insert into worksites (id, name, code, is_active) values (${RRHH.worksiteId}, ${RRHH.worksiteName}, ${`RH-${RUN}`}, true)`
    for (const person of [rosa, jorge]) {
      const [firstName, ...rest] = person.name.split(" ")
      await tx`
        insert into workers (id, first_name, last_name, position, worksite_id, is_active)
        values (${person.workerId}, ${firstName!}, ${rest.join(" ")}, 'Operaria de prueba', ${RRHH.worksiteId}, true)`
    }

    const account = async (name: string, email: string, workerId: string | null, roleId: string) => {
      const id = `u-${email.split("@")[0]}`
      await tx`
        insert into users (id, name, email, hashed_password, is_active, worker_id)
        select ${id}, ${name}, ${email}, hashed_password, true, ${workerId} from users where email = 'admin@e2e.chome.cl'`
      await tx`insert into user_roles (user_id, role_id) values (${id}, ${roleId})`
      return id
    }
    const [workerRole] = await tx`select id from roles where name = 'trabajador'`
    const jorgeId = await account(jorge.name, jorge.email, jorge.workerId, workerRole!.id)
    await tx`insert into worksite_users (user_id, worksite_id, is_primary) values (${jorgeId}, ${RRHH.worksiteId}, true)`
    const paulaId = await account(paula.name, paula.email, null, hrRole)

    await tx`
      insert into hr_worksites (worksite_id, absences_source, opened_at, opened_by_user_id)
      values (${RRHH.worksiteId}, 'chome', ${now}, ${paulaId})`
    for (const [person, manager, email] of [[rosa, jorge.workerId, rosa.email], [jorge, null, jorge.email]] as const) {
      await tx`
        insert into hr_people (worker_id, personal_email, manager_worker_id, seniority_on, absences_source, absences_switched_at, absences_switched_by_user_id)
        values (${person.workerId}, ${email}, ${manager}, '2022-03-01', 'chome', ${now}, ${paulaId})`
      for (const [bucket, days] of [["normal", RRHH.openingDays], ["progresivo", 0]] as const) {
        await tx`
          insert into hr_vacation_entries (id, worker_id, bucket, kind, days, effective_on)
          values (${randomUUID()}, ${person.workerId}, ${bucket}, 'apertura', ${days}, ${today})`
      }
    }

    // Los correos están apagados en E2E: se siembra la misma invitación que RR. HH. manda desde Personas, con el
    // enlace conocido.
    await tx`
      insert into user_invitations (id, email, name, worker_id, token_hash, role_ids_json, worksite_assignments_json, invited_by_user_id, expires_at, last_sent_at, send_count)
      values (${randomUUID()}, ${rosa.email}, ${rosa.name}, ${rosa.workerId}, ${createHash("sha256").update(rosa.token).digest("hex")},
        ${JSON.stringify([workerRole!.id])}, ${JSON.stringify([{ worksiteId: RRHH.worksiteId, isPrimary: true }])}, ${paulaId},
        ${new Date(Date.now() + 86_400_000).toISOString()}, ${now}, 1)`
  }))
}

/** Da de baja lo sembrado: una faena activa agranda las pantallas de otras suites. */
export async function retireRrhh() {
  await withSql(async (sql) => {
    // Por su ficha y no por su correo: a Rosa se lo cambian durante el recorrido.
    await sql`update users set is_active = false where email = ${RRHH.paula.email} or worker_id in (select id from workers where worksite_id = ${RRHH.worksiteId})`
    await sql`update workers set is_active = false where worksite_id = ${RRHH.worksiteId}`
    await sql`update worksites set is_active = false, deactivated_at = now() where id = ${RRHH.worksiteId}`
  })
}

/** Elige un día en un `DatePicker`, avanzando de mes si hace falta. */
export async function pickDay(page: Page, trigger: Locator, isoDay: string) {
  await trigger.click()
  const calendar = page.getByRole("dialog").filter({ has: page.getByRole("grid") }).last()
  await expect(calendar.getByRole("grid")).toBeVisible()
  const cell = calendar.locator(`[data-day="${isoDay}"]:not([data-outside]) button`)
  const nextMonth = calendar.getByRole("navigation").getByRole("button").last()
  for (let month = 0; month < 3 && (await cell.count()) === 0; month += 1) await nextMonth.click()
  await cell.click()
  await expect(calendar).toBeHidden()
}
