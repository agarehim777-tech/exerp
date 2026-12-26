-- Job roles for the pilot: seller, cashier, storekeeper and accountant. A new enum value cannot be used in the
-- transaction that adds it, so their permissions are in the next migration.
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'seller';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'cashier';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'storekeeper';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'accountant';
