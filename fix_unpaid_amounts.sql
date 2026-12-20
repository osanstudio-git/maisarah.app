-- Unpaid Sales Register lines saved with Amount 0 while the balance owed is in the contract value
-- (staff chose "Post-Delivery (After Work)"). Sets Amount to the amount owed. Safe to re-run.

-- STEP 1: see the affected lines (select only this query and run it)
SELECT date, employee_name, company_name, service_name, amount, total_agreed_amount, remaining_balance
FROM public.dsr_entries
WHERE status = 'Unpaid'
  AND COALESCE(amount, 0) = 0
  AND COALESCE(NULLIF(remaining_balance, 0), total_agreed_amount, 0) > 0
ORDER BY date DESC;

-- STEP 2: correct them (the result lists every line changed)
UPDATE public.dsr_entries
SET amount              = COALESCE(NULLIF(remaining_balance, 0), total_agreed_amount),
    profit              = COALESCE(NULLIF(remaining_balance, 0), total_agreed_amount) - COALESCE(gov_fee, 0),
    remaining_balance   = COALESCE(NULLIF(remaining_balance, 0), total_agreed_amount),
    total_agreed_amount = GREATEST(COALESCE(total_agreed_amount, 0), COALESCE(NULLIF(remaining_balance, 0), total_agreed_amount))
WHERE status = 'Unpaid'
  AND COALESCE(amount, 0) = 0
  AND COALESCE(NULLIF(remaining_balance, 0), total_agreed_amount, 0) > 0
RETURNING date, employee_name, company_name, service_name, amount;
