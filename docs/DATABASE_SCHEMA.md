# SQLite source catalog and proposed MySQL mapping

Inspected sqlite_schema using Node's read-only SQLite handle and mode=ro&immutable=1. No record payloads were selected. This is schema metadata, not a consistent live backup or a migration. Recheck a transactionally consistent source snapshot at import.

| Source | MySQL domain and relationship to retain |
|---|---|
| tickets | Ticket: retain numeric id and unique opaque local_id separately from ticket_no and remote IDs. Preserve raw payload, diagnostics, charges, status, warranty and contact snapshots even after normalization. |
| deleted_tickets | Historical deletion event and snapshot; must survive loss of the active ticket. |
| blockers, visits | Both refer to local_id; visits.blocker_id optional. Preserve visit_no, reported date and next-visit date. |
| attachments | Batch-scoped until linked; nullable local_id; migrate bytes separately and reconcile against metadata. |
| feedback, fsm_feedback | Distinct feedback channels; preserve token semantics/expiry securely. External report IDs unique, some external feedback unlinked. |
| planner | Stable row id, optional ticket; preserve date, time window and sent_at. Normalize engineer selections only after identity resolution. |
| amc | Contract keyed by id; preserve tickets.amc_id as source text until validated. |
| sqlite_sequence | SQLite internal allocation state, not a domain table. Reserve target sequences above all historical IDs. |

Master data, ignored agents, snapshots and job state also exist outside SQLite. Catalog those sources locally; never seed real data. There is no authoritative branch, login or role table. Do not derive access from company display names. Before enforcing FKs, quantify unresolved references, preserve source strings, and quarantine ambiguities. Use binary-safe comparisons for external IDs; UTC instants and local DATE values are different types.

## Actual SQLite DDL (including indexes)

```sql
CREATE INDEX idx_amc_company ON amc (company_id);

CREATE INDEX idx_attach_batch ON attachments (batch_id);

CREATE INDEX idx_attach_local ON attachments (local_id);

CREATE INDEX idx_blocker_status ON blockers (status);

CREATE INDEX idx_blocker_ticket ON blockers (local_id);

CREATE INDEX idx_fb_ticket ON feedback (local_id);

CREATE INDEX idx_fb_token ON feedback (token);

CREATE INDEX idx_fsmfb_local ON fsm_feedback (local_id);

CREATE INDEX idx_fsmfb_wo ON fsm_feedback (work_order_id);

CREATE INDEX idx_plan_date ON planner (plan_date);

CREATE INDEX idx_tickets_company ON tickets (company_id);

CREATE INDEX idx_tickets_created ON tickets (created_at DESC);

CREATE INDEX idx_tickets_status_id ON tickets (local_status, id);

CREATE INDEX idx_tickets_zoho    ON tickets (zoho_status);

CREATE INDEX idx_visit_outcome ON visits (outcome);

CREATE INDEX idx_visit_ticket ON visits (local_id);

CREATE INDEX idx_visit_ticket_outcome ON visits (local_id, outcome);

CREATE TABLE amc (+
            id           INTEGER PRIMARY KEY AUTOINCREMENT,+
            title        TEXT,+
            company_id   TEXT,+
            company_name TEXT NOT NULL,+
            contact_name TEXT,+
            phone        TEXT,+
            start_date   TEXT NOT NULL,+
            end_date     TEXT NOT NULL,+
            value        TEXT,+
            notes        TEXT,+
            status       TEXT DEFAULT 'active',+
            created_at   TEXT NOT NULL+
        );

CREATE TABLE attachments (+
            id            INTEGER PRIMARY KEY AUTOINCREMENT,+
            batch_id      TEXT NOT NULL,+
            local_id      TEXT,+
            original_name TEXT NOT NULL,+
            stored_name   TEXT NOT NULL,+
            mime_type     TEXT,+
            kind          TEXT,+
            size_bytes    INT,+
            caption       TEXT,+
            uploaded_at   TEXT NOT NULL,+
            fsm_file_id   TEXT,+
            fsm_status    TEXT+
        );

CREATE TABLE blockers (+
            id                INTEGER PRIMARY KEY AUTOINCREMENT,+
            local_id          TEXT NOT NULL,+
            reason_code       TEXT NOT NULL,+
            reason_label      TEXT,+
            responsible       TEXT,+
            severity          TEXT,+
            details           TEXT,+
            reported_by       TEXT,+
            reported_at       TEXT NOT NULL,+
            expected_clear_on TEXT,+
            revisit_on        TEXT,+
            billable          INT DEFAULT 0,+
            status            TEXT DEFAULT 'open',+
            resolved_at       TEXT,+
            resolution_note   TEXT,+
            batch_id          TEXT+
        );

CREATE TABLE deleted_tickets (+
            id             INTEGER PRIMARY KEY AUTOINCREMENT,+
            local_id       TEXT NOT NULL,+
            ticket_no      TEXT,+
            company_name   TEXT,+
            summary        TEXT,+
            created_at     TEXT,+
            zoho_record_id TEXT,+
            fsm_deleted    INT DEFAULT 0,+
            deleted_at     TEXT NOT NULL,+
            snapshot       TEXT+
        );

CREATE TABLE feedback (+
            id            INTEGER PRIMARY KEY AUTOINCREMENT,+
            local_id      TEXT NOT NULL,+
            token         TEXT NOT NULL UNIQUE,+
            created_at    TEXT NOT NULL,+
            expires_at    TEXT NOT NULL,+
            sent_at       TEXT,+
            submitted_at  TEXT,+
            overall       INT,+
            engineer      INT,+
            resolved      TEXT,+
            comments      TEXT,+
            engineer_name TEXT,+
            responder_ip  TEXT+
        , source TEXT, recorded_by TEXT);

CREATE TABLE fsm_feedback (+
            id               INTEGER PRIMARY KEY AUTOINCREMENT,+
            report_id        TEXT NOT NULL UNIQUE,+
            local_id         TEXT,+
            work_order_id    TEXT,+
            appointment_id   TEXT,+
            appointment_name TEXT,+
            rating           INT,+
            comments         TEXT,+
            signed_by        TEXT,+
            technician_notes TEXT,+
            report_time      TEXT,+
            fetched_at       TEXT NOT NULL+
        );

CREATE TABLE planner (+
            id         INTEGER PRIMARY KEY AUTOINCREMENT,+
            plan_date  TEXT NOT NULL,+
            local_id   TEXT,+
            summary    TEXT NOT NULL,+
            company    TEXT,+
            contact    TEXT,+
            phone      TEXT,+
            address    TEXT,+
            time_from  TEXT,+
            time_to    TEXT,+
            engineers  TEXT,+
            priority   TEXT,+
            notes      TEXT,+
            sent_at    TEXT,+
            created_at TEXT NOT NULL+
        , company_id TEXT, contact_id TEXT, address_id TEXT);

CREATE TABLE sqlite_sequence(name,seq);

CREATE TABLE tickets (+
        id                 INTEGER PRIMARY KEY AUTOINCREMENT,+
        local_id           TEXT NOT NULL UNIQUE,+
        ticket_no          TEXT,+
        created_at         TEXT NOT NULL,+
+
        company_id         TEXT,+
        company_name       TEXT,+
        contact_id         TEXT,+
        contact_name       TEXT,+
        phone              TEXT,+
        email              TEXT,+
+
        service_id         TEXT,+
        service_name       TEXT,+
        territory_id       TEXT,+
        territory_name     TEXT,+
        service_address_id TEXT,+
        billing_address_id TEXT,+
        address_text       TEXT,+
+
        category           TEXT,+
        subcategory        TEXT,+
        summary            TEXT,+
        description        TEXT,+
        priority           TEXT,+
        sla                TEXT,+
        agent              TEXT,+
        device             TEXT,+
        affected           TEXT,+
        warranty           TEXT,+
        warranty_provider  TEXT,+
        warranty_expiry    TEXT,+
        warranty_ref       TEXT,+
+
        zoho_status        TEXT DEFAULT 'pending',+
        zoho_record_id     TEXT,+
        zoho_record_uid    TEXT,+
        zoho_http_code     INTEGER,+
        zoho_message       TEXT,+
        zoho_error         TEXT,+
        zoho_synced_at     TEXT,+
        zoho_attempts      INTEGER DEFAULT 0,+
+
        raw_payload        TEXT+
    , diagnostics TEXT, fsm_status TEXT, fsm_status_at TEXT, is_closed INT DEFAULT 0, local_status TEXT, status_note TEXT, status_by TEXT, status_at TEXT, closed_at TEXT, closed_without_feedback INT DEFAULT 0, charge_lines TEXT, fsm_technician TEXT, alt_contact_name TEXT, alt_contact_phone TEXT, amc_id TEXT);

CREATE TABLE visits (+
            id           INTEGER PRIMARY KEY AUTOINCREMENT,+
            local_id     TEXT NOT NULL,+
            visit_no     INT NOT NULL,+
            visit_date   TEXT NOT NULL,+
            engineer     TEXT,+
            outcome      TEXT NOT NULL,+
            blocker_id   INT,+
            notes        TEXT,+
            next_visit_on TEXT,+
            logged_at    TEXT NOT NULL+
        );
```
