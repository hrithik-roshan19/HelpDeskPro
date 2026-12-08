# Security assessment — not accepted

Legacy global data and cached credentials must remain outside target Git and the web root. A branch ownership or access grant cannot be inferred from the nine legacy tables. No live secret values inspected; no claims about historical leakage. Tenant authorization, cookie lifecycle, CSRF, upload validation and rate limiting on the target have not been tested.
