-- Data only: the expense categories a project ticks are codes of the admin's expense category list
-- (docs/DECISION_LOG.md and docs/BUSINESS_RULES.md, the volunteer's expenses): the setting
-- `categories` of the volunteer_expenses component held entries of a code and a label, and now
-- holds the codes alone, so one set of names serves every report. A project's component and a
-- saved template's copy of it change alike; an entry already a code stays as it is.
CREATE OR REPLACE FUNCTION "pg_temp"."category_codes"(list jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_agg(CASE WHEN jsonb_typeof(e) = 'object' THEN e -> 'code' ELSE e END
                            ORDER BY n)
           -- an entry with no code names nothing and is left out
           FILTER (WHERE jsonb_typeof(e) = 'string' OR jsonb_typeof(e -> 'code') = 'string'),
         '[]'::jsonb)
    FROM jsonb_array_elements(list) WITH ORDINALITY AS t(e, n)
$$;

UPDATE "project_components"
   SET "settings" = jsonb_set("settings", '{categories}',
                              "pg_temp"."category_codes"("settings" -> 'categories'))
 WHERE "component_key" = 'volunteer_expenses'
   AND jsonb_typeof("settings" -> 'categories') = 'array';

UPDATE "project_templates" t
   SET "definition" = jsonb_set(t."definition", '{components}', (
         SELECT jsonb_agg(CASE
                  WHEN c ->> 'componentKey' = 'volunteer_expenses'
                   AND jsonb_typeof(c -> 'settings' -> 'categories') = 'array'
                  THEN jsonb_set(c, '{settings,categories}',
                                 "pg_temp"."category_codes"(c -> 'settings' -> 'categories'))
                  ELSE c END ORDER BY n)
           FROM jsonb_array_elements(t."definition" -> 'components') WITH ORDINALITY AS x(c, n)))
 WHERE jsonb_typeof(t."definition" -> 'components') = 'array'
   AND jsonb_array_length(t."definition" -> 'components') > 0;
