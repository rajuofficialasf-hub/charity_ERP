-- Reverses 20261205130000_expense_category_codes (docs/architecture/ADR/ADR-003-prisma-with-down-sql.md):
-- each ticked code becomes an entry of the code and its label again, the label read from the
-- admin's expense category list (the code itself in both languages where the list lacks it).
CREATE OR REPLACE FUNCTION "pg_temp"."category_entries"(list jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(jsonb_agg(CASE WHEN jsonb_typeof(e) = 'string'
                              THEN jsonb_build_object('code', e #>> '{}', 'label',
                                     jsonb_build_object('bn', coalesce(r."label_bn", e #>> '{}'),
                                                        'en', coalesce(r."label_en", e #>> '{}')))
                              ELSE e END ORDER BY n), '[]'::jsonb)
    FROM jsonb_array_elements(list) WITH ORDINALITY AS t(e, n)
    LEFT JOIN "reference_lists" r
           ON r."list_key" = 'expense_category_default' AND r."code" = e #>> '{}'
$$;

UPDATE "project_components"
   SET "settings" = jsonb_set("settings", '{categories}',
                              "pg_temp"."category_entries"("settings" -> 'categories'))
 WHERE "component_key" = 'volunteer_expenses'
   AND jsonb_typeof("settings" -> 'categories') = 'array';

UPDATE "project_templates" t
   SET "definition" = jsonb_set(t."definition", '{components}', (
         SELECT jsonb_agg(CASE
                  WHEN c ->> 'componentKey' = 'volunteer_expenses'
                   AND jsonb_typeof(c -> 'settings' -> 'categories') = 'array'
                  THEN jsonb_set(c, '{settings,categories}',
                                 "pg_temp"."category_entries"(c -> 'settings' -> 'categories'))
                  ELSE c END ORDER BY n)
           FROM jsonb_array_elements(t."definition" -> 'components') WITH ORDINALITY AS x(c, n)))
 WHERE jsonb_typeof(t."definition" -> 'components') = 'array'
   AND jsonb_array_length(t."definition" -> 'components') > 0;
