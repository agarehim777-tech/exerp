ALTER TABLE public.cash_accounts
  ADD COLUMN IF NOT EXISTS code TEXT;

UPDATE public.cash_accounts
   SET code = coalesce(nullif(trim(account_no), ''), 'ACC-' || left(id::text, 8))
 WHERE code IS NULL;

NOTIFY pgrst, 'reload schema';