CREATE TABLE "it_asset_code_counters" (
	"prefix" text PRIMARY KEY NOT NULL,
	"last" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "it_asset_code_counters_last_valid" CHECK ("it_asset_code_counters"."last" >= 0)
);
--> statement-breakpoint
ALTER TABLE "it_asset_types" ADD COLUMN "code_prefix" text;--> statement-breakpoint
DO $$
DECLARE
  rec RECORD;
  normalized text;
  words text[];
  word text;
  sig_count int;
  first_word text;
  initials text;
  candidate text;
  base_candidate text;
  suffix int;
  has_conflict boolean;
BEGIN
  FOR rec IN SELECT id, name FROM it_asset_types ORDER BY created_at, id LOOP
    normalized := upper(translate(rec.name,
      'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ',
      'AAAAAEEEEIIIIOOOOOUUUUNCAAAAAEEEEIIIIOOOOOUUUUNC'));
    normalized := trim(regexp_replace(normalized, '[^A-Z0-9]+', ' ', 'g'));
    words := regexp_split_to_array(normalized, ' ');
    sig_count := 0;
    initials := '';
    first_word := '';
    FOREACH word IN ARRAY words LOOP
      IF word ~ '^[A-Z]' AND NOT (word = ANY(ARRAY['DE','DEL','LA','EL','LOS','LAS','Y','E','A','AL','U','O','PARA','CON','POR','EN'])) THEN
        sig_count := sig_count + 1;
        IF sig_count = 1 THEN first_word := word; END IF;
        initials := initials || left(word, 1);
      END IF;
    END LOOP;
    IF sig_count = 0 THEN
      candidate := 'GEN';
    ELSIF sig_count = 1 THEN
      candidate := left(first_word, 3);
    ELSE
      candidate := initials;
    END IF;
    candidate := left(candidate, 5);
    IF length(candidate) < 2 THEN
      candidate := rpad(candidate, 2, 'X');
    END IF;
    base_candidate := candidate;
    suffix := 1;
    LOOP
      SELECT EXISTS (
        SELECT 1 FROM it_asset_types t
        WHERE t.id <> rec.id AND upper(t.code_prefix) = candidate
      ) INTO has_conflict;
      EXIT WHEN NOT has_conflict;
      suffix := suffix + 1;
      candidate := left(base_candidate, GREATEST(1, 5 - length(suffix::text))) || suffix::text;
    END LOOP;
    UPDATE it_asset_types SET code_prefix = candidate WHERE id = rec.id;
  END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "it_asset_types" ALTER COLUMN "code_prefix" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "it_asset_types_code_prefix_unique" ON "it_asset_types" USING btree ("code_prefix");--> statement-breakpoint
ALTER TABLE "it_asset_types" ADD CONSTRAINT "it_asset_types_code_prefix_valid" CHECK ("it_asset_types"."code_prefix" ~ '^[A-Z][A-Z0-9]{1,4}$');
