-- Terms v2 (Dec 6, 2026): the business address is Shaun's home office (the warehouse fell through), and payments
-- are by card through Stripe (since Nov 27, 2026), not QuickBooks invoices. Signed agreements keep their own version.
insert into public.agreement_terms (version, delivery_terms, purchase_terms)
select 2, delivery_terms,
  replace(replace(purchase_terms,
    'Payments are made through secure QuickBooks invoices; AquaZen never sees or stores card or bank details.',
    'Card payments are processed securely by Stripe; AquaZen never sees or stores card details.'),
    '7049 Russell Ave, Burnaby, BC', '7180 Union Street, Burnaby, BC V5A 1H9')
from public.agreement_terms where version = 1
on conflict (version) do nothing;
