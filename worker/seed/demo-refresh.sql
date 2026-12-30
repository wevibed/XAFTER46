-- HARARE DISCOVERY: refresh the DEMO listings so their stock looks recently confirmed.
-- demo.sql stamps listings with the day it was generated, so after a week the demo shows "Call to confirm".
-- Run this any time before showing the demo. It changes only listings with source 'demo_seed', and adds or removes nothing.
UPDATE business_products
SET last_confirmed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || (1 + abs(random()) % 20) || ' hours'),
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE source = 'demo_seed' AND availability_status IN ('in_stock', 'out_of_stock');
