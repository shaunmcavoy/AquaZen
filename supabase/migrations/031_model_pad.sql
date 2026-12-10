-- A pad per model (Dec 10, 2026, Shaun: swim spas need their own pad per model; hot tubs keep the pad per series).
-- product_costs.pad: NULL = use the line's pad. Effective pad = coalesce(product_costs.pad, product_lines.pad, 0),
-- used by sales_catalogue() and sales_deal_after() (both redefined as in 003/004 with that one change).
alter table public.product_costs add column if not exists pad numeric;
