-- 3 déc 2026 (demande Geoffroy) : 1er email de paiement réécrit.
-- Dates avec jour + année (format calculé côté client, PaymentEmailDialog),
-- intro "Here's the payment link for your deposit:" ({{payment_name}}),
-- mention du blocage des dates 7 jours (texte seulement, aucune libération auto).
update public.email_templates
set subject = 'Your stay at Quinta do Amor 🌿',
    body_top = $t$Hi {{first_name}},

{{stay_line}}.

{{payment_intro}}$t$,
    body_bottom = $t$We'll hold your dates for 7 days to give you time to make the payment. Your booking is confirmed as soon as the payment comes through, and your invoice will follow by email.

If anything feels unclear, just let me know.

Looking forward to welcoming you at Quinta do Amor!

Warmly,
Geo$t$,
    updated_at = now()
where key = 'payment_request';

update public.email_templates
set body = $t$Here's the payment link for {{payment_name}}:$t$,
    updated_at = now()
where key = 'snippet.payment_intro_single';
