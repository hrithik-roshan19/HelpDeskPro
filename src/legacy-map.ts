// Source metadata only. Order is parent-first for transactional import.
export const legacyMap = {
  "amc": {
    "model": "Contract",
    "columns": {
      "id": { "field": "id", "kind": "integer", "required": true },
      "title": { "field": "title", "kind": "text", "required": false },
      "company_id": { "field": "legacyCompanyId", "kind": "text", "required": false },
      "company_name": { "field": "companyName", "kind": "text", "required": true },
      "contact_name": { "field": "contactName", "kind": "text", "required": false },
      "phone": { "field": "phone", "kind": "text", "required": false },
      "start_date": { "field": "startDate", "kind": "date", "required": true },
      "end_date": { "field": "endDate", "kind": "date", "required": true },
      "value": { "field": "value", "kind": "text", "required": false },
      "notes": { "field": "notes", "kind": "text", "required": false },
      "status": { "field": "status", "kind": "text", "required": false },
      "created_at": { "field": "createdAtUtc", "kind": "instant", "required": true }
    }
  },
  "tickets": {
    "model": "Ticket",
    "columns": {
      "id": { "field": "id", "kind": "integer", "required": true },
      "local_id": { "field": "localId", "kind": "text", "required": true },
      "ticket_no": { "field": "ticketNo", "kind": "text", "required": false },
      "created_at": { "field": "createdAtUtc", "kind": "instant", "required": true },
      "company_id": { "field": "legacyCompanyId", "kind": "text", "required": false },
      "company_name": { "field": "companyName", "kind": "text", "required": false },
      "contact_id": { "field": "legacyContactId", "kind": "text", "required": false },
      "contact_name": { "field": "contactName", "kind": "text", "required": false },
      "phone": { "field": "phone", "kind": "text", "required": false },
      "email": { "field": "email", "kind": "text", "required": false },
      "service_id": { "field": "serviceId", "kind": "text", "required": false },
      "service_name": { "field": "serviceName", "kind": "text", "required": false },
      "territory_id": { "field": "territoryId", "kind": "text", "required": false },
      "territory_name": { "field": "territoryName", "kind": "text", "required": false },
      "service_address_id": { "field": "serviceAddressId", "kind": "text", "required": false },
      "billing_address_id": { "field": "billingAddressId", "kind": "text", "required": false },
      "address_text": { "field": "addressText", "kind": "text", "required": false },
      "category": { "field": "category", "kind": "text", "required": false },
      "subcategory": { "field": "subcategory", "kind": "text", "required": false },
      "summary": { "field": "summary", "kind": "text", "required": false },
      "description": { "field": "description", "kind": "text", "required": false },
      "priority": { "field": "priority", "kind": "text", "required": false },
      "sla": { "field": "sla", "kind": "text", "required": false },
      "agent": { "field": "agent", "kind": "text", "required": false },
      "device": { "field": "device", "kind": "text", "required": false },
      "affected": { "field": "affected", "kind": "text", "required": false },
      "warranty": { "field": "warranty", "kind": "text", "required": false },
      "warranty_provider": { "field": "warrantyProvider", "kind": "text", "required": false },
      "warranty_expiry": { "field": "warrantyExpiry", "kind": "text", "required": false },
      "warranty_ref": { "field": "warrantyRef", "kind": "text", "required": false },
      "zoho_status": { "field": "zohoStatus", "kind": "text", "required": false },
      "zoho_record_id": { "field": "zohoRecordId", "kind": "text", "required": false },
      "zoho_record_uid": { "field": "zohoRecordUid", "kind": "text", "required": false },
      "zoho_http_code": { "field": "zohoHttpCode", "kind": "integer", "required": false },
      "zoho_message": { "field": "zohoMessage", "kind": "text", "required": false },
      "zoho_error": { "field": "zohoError", "kind": "text", "required": false },
      "zoho_synced_at": { "field": "zohoSyncedAtUtc", "kind": "instant", "required": false },
      "zoho_attempts": { "field": "zohoAttempts", "kind": "integer", "required": false },
      "raw_payload": { "field": "rawPayload", "kind": "text", "required": false },
      "diagnostics": { "field": "diagnostics", "kind": "text", "required": false },
      "fsm_status": { "field": "fsmStatus", "kind": "text", "required": false },
      "fsm_status_at": { "field": "fsmStatusAtUtc", "kind": "instant", "required": false },
      "is_closed": { "field": "isClosed", "kind": "integer", "required": false },
      "local_status": { "field": "localStatus", "kind": "text", "required": false },
      "status_note": { "field": "statusNote", "kind": "text", "required": false },
      "status_by": { "field": "statusBy", "kind": "text", "required": false },
      "status_at": { "field": "statusAtUtc", "kind": "instant", "required": false },
      "closed_at": { "field": "closedAtUtc", "kind": "instant", "required": false },
      "closed_without_feedback": { "field": "closedWithoutFeedback", "kind": "integer", "required": false },
      "charge_lines": { "field": "chargeLines", "kind": "text", "required": false },
      "fsm_technician": { "field": "fsmTechnician", "kind": "text", "required": false },
      "alt_contact_name": { "field": "altContactName", "kind": "text", "required": false },
      "alt_contact_phone": { "field": "altContactPhone", "kind": "text", "required": false },
      "amc_id": { "field": "legacyAmcId", "kind": "text", "required": false }
    }
  },
  "blockers": {
    "model": "Blocker",
    "columns": {
      "id": { "field": "id", "kind": "integer", "required": true },
      "local_id": { "field": "localId", "kind": "text", "required": true },
      "reason_code": { "field": "reason", "kind": "text", "required": true },
      "reason_label": { "field": "reasonLabel", "kind": "text", "required": false },
      "responsible": { "field": "responsible", "kind": "text", "required": false },
      "severity": { "field": "severity", "kind": "text", "required": false },
      "details": { "field": "details", "kind": "text", "required": false },
      "reported_by": { "field": "reportedBy", "kind": "text", "required": false },
      "reported_at": { "field": "reportedAtUtc", "kind": "instant", "required": true },
      "expected_clear_on": { "field": "expectedClearOn", "kind": "text", "required": false },
      "revisit_on": { "field": "revisitOn", "kind": "text", "required": false },
      "billable": { "field": "billable", "kind": "integer", "required": false },
      "status": { "field": "status", "kind": "text", "required": false },
      "resolved_at": { "field": "resolvedAtUtc", "kind": "instant", "required": false },
      "resolution_note": { "field": "resolutionNote", "kind": "text", "required": false },
      "batch_id": { "field": "batchId", "kind": "text", "required": false }
    }
  },
  "visits": {
    "model": "Visit",
    "columns": {
      "id": { "field": "id", "kind": "integer", "required": true },
      "local_id": { "field": "localId", "kind": "text", "required": true },
      "visit_no": { "field": "number", "kind": "integer", "required": true },
      "visit_date": { "field": "date", "kind": "date", "required": true },
      "engineer": { "field": "engineer", "kind": "text", "required": false },
      "outcome": { "field": "outcome", "kind": "text", "required": true },
      "blocker_id": { "field": "blockerId", "kind": "integer", "required": false },
      "notes": { "field": "notes", "kind": "text", "required": false },
      "next_visit_on": { "field": "nextVisitOn", "kind": "text", "required": false },
      "logged_at": { "field": "loggedAtUtc", "kind": "instant", "required": true }
    }
  },
  "deleted_tickets": {
    "model": "DeletedTicket",
    "columns": {
      "id": { "field": "id", "kind": "integer", "required": true },
      "local_id": { "field": "localId", "kind": "text", "required": true },
      "ticket_no": { "field": "ticketNo", "kind": "text", "required": false },
      "company_name": { "field": "companyName", "kind": "text", "required": false },
      "summary": { "field": "summary", "kind": "text", "required": false },
      "created_at": { "field": "createdAtUtc", "kind": "instant", "required": false },
      "zoho_record_id": { "field": "zohoRecordId", "kind": "text", "required": false },
      "fsm_deleted": { "field": "fsmDeleted", "kind": "integer", "required": false },
      "deleted_at": { "field": "deletedAtUtc", "kind": "instant", "required": true },
      "snapshot": { "field": "snapshot", "kind": "text", "required": false }
    }
  },
  "attachments": {
    "model": "Attachment",
    "columns": {
      "id": { "field": "id", "kind": "integer", "required": true },
      "batch_id": { "field": "batchId", "kind": "text", "required": true },
      "local_id": { "field": "localId", "kind": "text", "required": false },
      "original_name": { "field": "originalName", "kind": "text", "required": true },
      "stored_name": { "field": "storedName", "kind": "text", "required": true },
      "mime_type": { "field": "mimeType", "kind": "text", "required": false },
      "kind": { "field": "kind", "kind": "text", "required": false },
      "size_bytes": { "field": "sizeBytes", "kind": "integer", "required": false },
      "caption": { "field": "caption", "kind": "text", "required": false },
      "uploaded_at": { "field": "uploadedAtUtc", "kind": "instant", "required": true },
      "fsm_file_id": { "field": "fsmFileId", "kind": "text", "required": false },
      "fsm_status": { "field": "fsmStatus", "kind": "text", "required": false }
    }
  },
  "feedback": {
    "model": "Feedback",
    "columns": {
      "id": { "field": "id", "kind": "integer", "required": true },
      "local_id": { "field": "localId", "kind": "text", "required": true },
      "token": { "field": "tokenHash", "kind": "digest", "required": true },
      "created_at": { "field": "createdAtUtc", "kind": "instant", "required": true },
      "expires_at": { "field": "expiresAtUtc", "kind": "instant", "required": true },
      "sent_at": { "field": "sentAtUtc", "kind": "instant", "required": false },
      "submitted_at": { "field": "submittedAtUtc", "kind": "instant", "required": false },
      "overall": { "field": "overall", "kind": "integer", "required": false },
      "engineer": { "field": "engineer", "kind": "integer", "required": false },
      "resolved": { "field": "resolved", "kind": "text", "required": false },
      "comments": { "field": "comments", "kind": "text", "required": false },
      "engineer_name": { "field": "engineerName", "kind": "text", "required": false },
      "responder_ip": { "field": "responderIp", "kind": "text", "required": false },
      "source": { "field": "source", "kind": "text", "required": false },
      "recorded_by": { "field": "recordedBy", "kind": "text", "required": false }
    }
  },
  "fsm_feedback": {
    "model": "FsmFeedback",
    "columns": {
      "id": { "field": "id", "kind": "integer", "required": true },
      "report_id": { "field": "reportId", "kind": "text", "required": true },
      "local_id": { "field": "localId", "kind": "text", "required": false },
      "work_order_id": { "field": "externalWorkOrderId", "kind": "text", "required": false },
      "appointment_id": { "field": "externalAppointmentId", "kind": "text", "required": false },
      "appointment_name": { "field": "appointmentName", "kind": "text", "required": false },
      "rating": { "field": "rating", "kind": "integer", "required": false },
      "comments": { "field": "comments", "kind": "text", "required": false },
      "signed_by": { "field": "signedBy", "kind": "text", "required": false },
      "technician_notes": { "field": "technicianNotes", "kind": "text", "required": false },
      "report_time": { "field": "reportTimeUtc", "kind": "instant", "required": false },
      "fetched_at": { "field": "fetchedAtUtc", "kind": "instant", "required": true }
    }
  },
  "planner": {
    "model": "CallPlan",
    "columns": {
      "id": { "field": "id", "kind": "integer", "required": true },
      "plan_date": { "field": "planDate", "kind": "date", "required": true },
      "local_id": { "field": "localId", "kind": "text", "required": false },
      "summary": { "field": "summary", "kind": "text", "required": true },
      "company": { "field": "company", "kind": "text", "required": false },
      "contact": { "field": "contact", "kind": "text", "required": false },
      "phone": { "field": "phone", "kind": "text", "required": false },
      "address": { "field": "address", "kind": "text", "required": false },
      "time_from": { "field": "timeFrom", "kind": "text", "required": false },
      "time_to": { "field": "timeTo", "kind": "text", "required": false },
      "engineers": { "field": "legacyEngineers", "kind": "text", "required": false },
      "priority": { "field": "priority", "kind": "text", "required": false },
      "notes": { "field": "notes", "kind": "text", "required": false },
      "sent_at": { "field": "sentAtUtc", "kind": "instant", "required": false },
      "created_at": { "field": "createdAtUtc", "kind": "instant", "required": true },
      "company_id": { "field": "legacyCompanyId", "kind": "text", "required": false },
      "contact_id": { "field": "legacyContactId", "kind": "text", "required": false },
      "address_id": { "field": "addressId", "kind": "text", "required": false }
    }
  }
} as const;
export type LegacyTable = keyof typeof legacyMap;
