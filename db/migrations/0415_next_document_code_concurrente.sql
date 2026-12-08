-- `next_document_code` estrena la serie de un prefijo y año con
-- `CREATE SEQUENCE IF NOT EXISTS`, que NO es atómico entre transacciones: si dos
-- documentos del mismo prefijo piden el primer folio del año a la vez (el 1 de
-- enero, o un prefijo nuevo), la segunda espera la fila de catálogo de la
-- primera y, cuando ésta confirma, falla con 23505 sobre
-- `pg_class_relname_nsp_index`. La transacción entera (una OC, una recepción,
-- una entrega) caía con un error crudo. Se vio al probar dos entregas
-- simultáneas contra Postgres real (2026-12-08).
--
-- Ahora la creación sólo se intenta si la serie no existe, y el choque con otra
-- transacción que la creó al mismo tiempo se ignora: la serie ya está y
-- `nextval` la usa. El camino de siempre (la serie existe) no abre una
-- subtransacción. Idempotente: CREATE OR REPLACE.
CREATE OR REPLACE FUNCTION next_document_code(p_prefix text, p_year int)
RETURNS int
LANGUAGE plpgsql
AS $$
DECLARE
  seq_name text := 'code_seq_' || lower(p_prefix) || '_' || p_year::text;
  next_val int;
BEGIN
  IF to_regclass(quote_ident(seq_name)) IS NULL THEN
    BEGIN
      EXECUTE format(
        'CREATE SEQUENCE IF NOT EXISTS %I AS int MINVALUE 1 NO CYCLE',
        seq_name
      );
    EXCEPTION
      WHEN unique_violation OR duplicate_table THEN
        NULL;
    END;
  END IF;
  EXECUTE format('SELECT nextval(%L)', seq_name) INTO next_val;
  RETURN next_val;
END;
$$;
