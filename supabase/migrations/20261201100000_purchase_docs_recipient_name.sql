-- Destinataire extrait du justificatif (1er déc 2026, demande Geoffroy) :
-- sur les factures Amazon (carte unique = payer Geoffroy), le nom de
-- livraison identifie qui a réellement commandé (ex. Loïs).
-- receipt-extract v10 le stocke ici et, quand il matche un membre de
-- staff_profiles, pose fin_transactions.payer à son nom.
alter table public.purchase_docs add column if not exists recipient_name text;
