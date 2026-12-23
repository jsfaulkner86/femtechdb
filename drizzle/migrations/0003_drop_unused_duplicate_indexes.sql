-- Redundant: the unique index on (company_id, category) already serves lookups by company_id.
DROP INDEX IF EXISTS public.idx_company_categories_company_id;
-- Never used: directory search matches with ILIKE, not full-text search.
DROP INDEX IF EXISTS public.idx_companies_name;