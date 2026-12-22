import { sql } from "drizzle-orm"
import { pdtpActivities, pdtpCatalogActivityRevisions } from "@/db/schema"

/**
 * Cómo se nombra una actividad anual en toda la vinculación: el título de la
 * revisión de catálogo que la actividad adoptó y, si no tiene identidad de
 * catálogo, su texto. Es la misma regla que el editor del programa
 * (`catalog?.title ?? activity.activity`), para que la actividad se llame igual
 * en el editor, en el Centro de vinculaciones y en la ficha del instrumento.
 *
 * Subconsulta correlacionada contra `pdtp_activities` (sin alias en la consulta
 * externa); el índice único (actividad de catálogo, revisión) la hace puntual.
 *
 * Va anidada en otro `sql` a propósito: en un `select` de una sola tabla Drizzle
 * quita el nombre de la tabla a las columnas del fragmento de primer nivel, y
 * `catalog_activity_id` quedaba comparándose consigo misma.
 */
const displayTitle = sql`COALESCE((
  SELECT ${pdtpCatalogActivityRevisions.title} FROM ${pdtpCatalogActivityRevisions}
  WHERE ${pdtpCatalogActivityRevisions.catalogActivityId} = ${pdtpActivities.catalogActivityId}
    AND ${pdtpCatalogActivityRevisions.revision} = ${pdtpActivities.catalogRevision}
), ${pdtpActivities.activity})`

export const pdtpActivityDisplayTitleSql = sql<string>`${displayTitle}`
