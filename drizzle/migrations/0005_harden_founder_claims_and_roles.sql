-- 1. Role checks: a signed-in user may only ask about their own roles.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role = _role
  )
  AND (
    _user_id = (SELECT auth.uid())
    OR coalesce((SELECT auth.role()), '') NOT IN ('authenticated', 'anon')
  )
$function$;

-- 2. Company claims: use the account's own confirmed email, never the typed one.
CREATE OR REPLACE FUNCTION public.process_founder_claim()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    company_website TEXT;
    email_domain TEXT;
    website_domain TEXT;
    account_email TEXT;
    account_confirmed_at TIMESTAMPTZ;
    free_email_providers TEXT[] := ARRAY[
        'gmail.com', 'yahoo.com', 'yahoo.co.uk', 'yahoo.co.in',
        'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
        'icloud.com', 'me.com', 'mac.com',
        'aol.com', 'protonmail.com', 'proton.me',
        'mail.com', 'zoho.com', 'yandex.com',
        'gmx.com', 'gmx.net', 'tutanota.com',
        'fastmail.com', 'hey.com', 'pm.me'
    ];
BEGIN
    -- Always discard any client-supplied privileged values before verification.
    NEW.status := 'pending';
    NEW.domain_verified := false;
    NEW.reviewed_at := NULL;

    -- The claim is judged on the email of the signed-in account, not on what was typed.
    SELECT email, email_confirmed_at INTO account_email, account_confirmed_at
    FROM auth.users
    WHERE id = NEW.user_id;

    IF account_email IS NULL THEN
        RAISE EXCEPTION 'A claim needs an account with an email address';
    END IF;

    NEW.user_email := account_email;

    -- An unconfirmed address proves nothing: leave the claim for manual review.
    IF account_confirmed_at IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT website_url INTO company_website
    FROM public.companies
    WHERE id = NEW.company_id;

    email_domain := lower(split_part(account_email, '@', 2));

    IF email_domain = '' OR email_domain = ANY(free_email_providers) THEN
        RETURN NEW;
    END IF;

    IF company_website IS NOT NULL THEN
        website_domain := lower(regexp_replace(
            regexp_replace(company_website, '^https?://(www\.)?', ''),
            '[/:?#].*$', ''
        ));

        IF website_domain <> '' AND (
           email_domain = website_domain
           OR website_domain = 'www.' || email_domain
           OR (email_domain LIKE '%.' || website_domain AND length(email_domain) > length(website_domain) + 1)
        ) THEN
            NEW.domain_verified := true;
            NEW.status := 'approved';
            NEW.reviewed_at := now();

            UPDATE public.companies
            SET claimed_by = NEW.user_id
            WHERE id = NEW.company_id
              AND claimed_by IS NULL;
        END IF;
    END IF;

    RETURN NEW;
END;
$function$;

-- 3. Withdrawing or deleting an approved claim removes the owner's edit access.
CREATE OR REPLACE FUNCTION public.revoke_company_ownership_on_claim_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF OLD.status = 'approved'
     AND (TG_OP = 'DELETE' OR NEW.status IS DISTINCT FROM 'approved') THEN
    UPDATE public.companies
    SET claimed_by = NULL
    WHERE id = OLD.company_id
      AND claimed_by = OLD.user_id;
  END IF;
  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS on_founder_claim_revoked ON public.founder_claims;
CREATE TRIGGER on_founder_claim_revoked
AFTER UPDATE OR DELETE ON public.founder_claims
FOR EACH ROW EXECUTE FUNCTION public.revoke_company_ownership_on_claim_change();

-- 4. Ownership changes made by the claim rules above are allowed; direct ones by founders are not.
CREATE OR REPLACE FUNCTION public.prevent_founder_privileged_updates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- Service role bypasses this check entirely
  IF current_setting('role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;

  -- Admin users may change any field
  IF auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  -- Non-admin (founder) updates: block changes to privileged columns
  IF NEW.is_verified IS DISTINCT FROM OLD.is_verified THEN
    RAISE EXCEPTION 'Only admins can change is_verified';
  END IF;
  -- pg_trigger_depth() > 1 means the change comes from the claim triggers, not from the caller's own statement
  IF NEW.claimed_by IS DISTINCT FROM OLD.claimed_by AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'Only admins can change claimed_by';
  END IF;
  IF NEW.source_url IS DISTINCT FROM OLD.source_url THEN
    RAISE EXCEPTION 'Only admins can change source_url';
  END IF;
  IF NEW.continent IS DISTINCT FROM OLD.continent THEN
    RAISE EXCEPTION 'Only admins can change continent';
  END IF;
  IF NEW.country IS DISTINCT FROM OLD.country THEN
    RAISE EXCEPTION 'Only admins can change country';
  END IF;
  IF NEW.state IS DISTINCT FROM OLD.state THEN
    RAISE EXCEPTION 'Only admins can change state';
  END IF;
  IF NEW.commercialization_phase IS DISTINCT FROM OLD.commercialization_phase THEN
    RAISE EXCEPTION 'Only admins can change commercialization_phase';
  END IF;
  IF NEW.category IS DISTINCT FROM OLD.category THEN
    RAISE EXCEPTION 'Only admins can change category';
  END IF;

  RETURN NEW;
END;
$function$;

-- 5. A founder-created company can never start out verified.
CREATE OR REPLACE FUNCTION public.enforce_founder_company_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_setting('role', true) = 'service_role' OR auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;
  NEW.is_verified := false;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS enforce_founder_company_insert_trg ON public.companies;
CREATE TRIGGER enforce_founder_company_insert_trg
BEFORE INSERT ON public.companies
FOR EACH ROW EXECUTE FUNCTION public.enforce_founder_company_insert();

-- Trigger functions are never called directly.
REVOKE EXECUTE ON FUNCTION public.process_founder_claim() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.revoke_company_ownership_on_claim_change() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_founder_company_insert() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prevent_founder_privileged_updates() FROM PUBLIC, anon, authenticated;