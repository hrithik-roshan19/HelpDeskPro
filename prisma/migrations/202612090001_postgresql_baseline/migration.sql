-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Tenant" (
    "id" BIGSERIAL NOT NULL,
    "code" VARCHAR(64) NOT NULL,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Branch" (
    "id" BIGSERIAL NOT NULL,
    "tenantId" BIGINT NOT NULL,
    "code" VARCHAR(64) NOT NULL,

    CONSTRAINT "Branch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ticket" (
    "id" BIGSERIAL NOT NULL,
    "localId" VARCHAR(191) NOT NULL,
    "ticketNo" TEXT,
    "branchId" BIGINT NOT NULL,
    "summary" TEXT,
    "localStatus" VARCHAR(128),
    "fsmStatus" VARCHAR(128),
    "createdAtUtc" TIMESTAMPTZ(3),
    "customerId" BIGINT,
    "contactId" BIGINT,
    "serviceSiteId" BIGINT,
    "billingSiteId" BIGINT,
    "contractId" BIGINT,
    "createdAtUtcSource" TEXT,
    "legacyCompanyId" VARCHAR(191),
    "companyName" TEXT,
    "legacyContactId" TEXT,
    "contactName" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "serviceId" TEXT,
    "serviceName" TEXT,
    "territoryId" TEXT,
    "territoryName" TEXT,
    "serviceAddressId" TEXT,
    "billingAddressId" TEXT,
    "addressText" TEXT,
    "category" TEXT,
    "subcategory" TEXT,
    "description" TEXT,
    "priority" TEXT,
    "sla" TEXT,
    "agent" TEXT,
    "device" TEXT,
    "affected" TEXT,
    "warranty" TEXT,
    "warrantyProvider" TEXT,
    "warrantyExpiry" TEXT,
    "warrantyRef" TEXT,
    "zohoStatus" VARCHAR(64),
    "zohoRecordId" VARCHAR(191),
    "zohoRecordUid" TEXT,
    "zohoHttpCode" BIGINT,
    "zohoMessage" TEXT,
    "zohoError" TEXT,
    "zohoSyncedAtUtc" TIMESTAMPTZ(3),
    "zohoSyncedAtUtcSource" TEXT,
    "zohoAttempts" BIGINT,
    "rawPayload" TEXT,
    "diagnostics" TEXT,
    "fsmStatusAtUtc" TIMESTAMPTZ(3),
    "fsmStatusAtUtcSource" TEXT,
    "isClosed" BIGINT,
    "statusNote" TEXT,
    "statusBy" TEXT,
    "statusAtUtc" TIMESTAMPTZ(3),
    "statusAtUtcSource" TEXT,
    "closedAtUtc" TIMESTAMPTZ(3),
    "closedAtUtcSource" TEXT,
    "closedWithoutFeedback" BIGINT,
    "chargeLines" TEXT,
    "fsmTechnician" TEXT,
    "altContactName" TEXT,
    "altContactPhone" TEXT,
    "legacyAmcId" TEXT,

    CONSTRAINT "Ticket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketHistory" (
    "id" BIGSERIAL NOT NULL,
    "branchId" BIGINT NOT NULL,
    "ticketId" BIGINT NOT NULL,
    "kind" VARCHAR(64) NOT NULL,
    "actorRef" VARCHAR(191),
    "fromStatus" VARCHAR(128),
    "toStatus" VARCHAR(128),
    "note" TEXT,
    "metadata" JSONB,
    "atUtc" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TicketHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallPlan" (
    "id" BIGSERIAL NOT NULL,
    "ticketId" BIGINT,
    "planDate" DATE NOT NULL,
    "summary" TEXT NOT NULL,
    "branchId" BIGINT NOT NULL,
    "planDateSource" TEXT,
    "localId" TEXT,
    "company" TEXT,
    "contact" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "timeFrom" TEXT,
    "timeTo" TEXT,
    "legacyEngineers" TEXT,
    "priority" TEXT,
    "notes" TEXT,
    "sentAtUtc" TIMESTAMPTZ(3),
    "sentAtUtcSource" TEXT,
    "createdAtUtc" TIMESTAMPTZ(3) NOT NULL,
    "createdAtUtcSource" TEXT,
    "legacyCompanyId" TEXT,
    "legacyContactId" TEXT,
    "addressId" TEXT,

    CONSTRAINT "CallPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Visit" (
    "id" BIGSERIAL NOT NULL,
    "ticketId" BIGINT NOT NULL,
    "number" BIGINT NOT NULL,
    "outcome" VARCHAR(128) NOT NULL,
    "date" DATE NOT NULL,
    "blockerId" BIGINT,
    "engineerId" BIGINT,
    "branchId" BIGINT NOT NULL,
    "localId" TEXT NOT NULL,
    "dateSource" TEXT,
    "engineer" TEXT,
    "notes" TEXT,
    "nextVisitOn" TEXT,
    "loggedAtUtc" TIMESTAMPTZ(3) NOT NULL,
    "loggedAtUtcSource" TEXT,

    CONSTRAINT "Visit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Blocker" (
    "id" BIGSERIAL NOT NULL,
    "ticketId" BIGINT NOT NULL,
    "reason" VARCHAR(128) NOT NULL,
    "status" VARCHAR(128),
    "branchId" BIGINT NOT NULL,
    "localId" TEXT NOT NULL,
    "reasonLabel" TEXT,
    "responsible" TEXT,
    "severity" TEXT,
    "details" TEXT,
    "reportedBy" TEXT,
    "reportedAtUtc" TIMESTAMPTZ(3) NOT NULL,
    "reportedAtUtcSource" TEXT,
    "expectedClearOn" TEXT,
    "revisitOn" TEXT,
    "billable" BIGINT,
    "resolvedAtUtc" TIMESTAMPTZ(3),
    "resolvedAtUtcSource" TEXT,
    "resolutionNote" TEXT,
    "batchId" TEXT,

    CONSTRAINT "Blocker_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attachment" (
    "id" BIGSERIAL NOT NULL,
    "ticketId" BIGINT,
    "batchId" VARCHAR(191) NOT NULL,
    "storedName" TEXT NOT NULL,
    "branchId" BIGINT NOT NULL,
    "localId" TEXT,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT,
    "kind" TEXT,
    "sizeBytes" BIGINT,
    "sha256" BYTEA,
    "caption" TEXT,
    "uploadedAtUtc" TIMESTAMPTZ(3) NOT NULL,
    "uploadedAtUtcSource" TEXT,
    "fsmFileId" TEXT,
    "fsmStatus" TEXT,

    CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Feedback" (
    "id" BIGSERIAL NOT NULL,
    "ticketId" BIGINT NOT NULL,
    "tokenHash" BYTEA NOT NULL,
    "expiresAtUtc" TIMESTAMPTZ(3) NOT NULL,
    "submittedAtUtc" TIMESTAMPTZ(3),
    "branchId" BIGINT NOT NULL,
    "localId" TEXT NOT NULL,
    "createdAtUtc" TIMESTAMPTZ(3) NOT NULL,
    "createdAtUtcSource" TEXT,
    "expiresAtUtcSource" TEXT,
    "sentAtUtc" TIMESTAMPTZ(3),
    "sentAtUtcSource" TEXT,
    "submittedAtUtcSource" TEXT,
    "overall" BIGINT,
    "engineer" BIGINT,
    "resolved" TEXT,
    "comments" TEXT,
    "engineerName" TEXT,
    "responderIp" TEXT,
    "source" TEXT,
    "recordedBy" TEXT,

    CONSTRAINT "Feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportRecord" (
    "source" VARCHAR(64) NOT NULL,
    "tableName" VARCHAR(64) NOT NULL,
    "sourceId" VARCHAR(191) NOT NULL,
    "recordHash" BYTEA NOT NULL,
    "importedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "branchId" BIGINT,
    "targetHash" BYTEA NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'imported',
    "quarantineReason" VARCHAR(255),

    CONSTRAINT "ImportRecord_pkey" PRIMARY KEY ("source","tableName","sourceId")
);

-- CreateTable
CREATE TABLE "BackgroundJob" (
    "id" BIGSERIAL NOT NULL,
    "idempotencyKey" VARCHAR(191) NOT NULL,
    "kind" VARCHAR(64) NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "scheduledAtUtc" TIMESTAMPTZ(3) NOT NULL,
    "startedAtUtc" TIMESTAMPTZ(3),
    "leaseUntilUtc" TIMESTAMPTZ(3),
    "leaseOwner" VARCHAR(191),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "finishedAtUtc" TIMESTAMPTZ(3),
    "createdAtUtc" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "branchId" BIGINT NOT NULL,
    "payload" JSONB,
    "lastFailureCode" VARCHAR(128),
    "lastErrorSummary" VARCHAR(512),
    "lastDiagnostic" JSONB,
    "lastAttemptUtc" TIMESTAMPTZ(3),
    "retryAfterUtc" TIMESTAMPTZ(3),

    CONSTRAINT "BackgroundJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customer" (
    "id" BIGSERIAL NOT NULL,
    "branchId" BIGINT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" VARCHAR(128),
    "email" VARCHAR(191),
    "defaultServiceAddressId" VARCHAR(191),
    "defaultBillingAddressId" VARCHAR(191),
    "defaultAddressText" TEXT,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contact" (
    "id" BIGSERIAL NOT NULL,
    "branchId" BIGINT NOT NULL,
    "customerId" BIGINT NOT NULL,
    "name" TEXT,
    "firstName" VARCHAR(191),
    "lastName" VARCHAR(191),
    "phone" VARCHAR(128),
    "email" TEXT,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Site" (
    "id" BIGSERIAL NOT NULL,
    "branchId" BIGINT NOT NULL,
    "customerId" BIGINT NOT NULL,
    "kind" VARCHAR(32),
    "address" TEXT,
    "street1" TEXT,
    "street2" TEXT,
    "city" VARCHAR(191),
    "state" VARCHAR(191),
    "zipCode" VARCHAR(64),
    "territoryId" VARCHAR(191),
    "territoryName" VARCHAR(191),

    CONSTRAINT "Site_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Asset" (
    "id" BIGSERIAL NOT NULL,
    "branchId" BIGINT NOT NULL,
    "siteId" BIGINT NOT NULL,
    "contractId" BIGINT,
    "label" TEXT NOT NULL,
    "serialNumber" VARCHAR(191),
    "warrantyProvider" VARCHAR(191),
    "warrantyExpiry" VARCHAR(128),
    "warrantyRef" VARCHAR(191),

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contract" (
    "id" BIGSERIAL NOT NULL,
    "customerId" BIGINT,
    "kind" VARCHAR(32) NOT NULL,
    "startDate" DATE,
    "endDate" DATE,
    "status" VARCHAR(64),
    "branchId" BIGINT NOT NULL,
    "title" TEXT,
    "legacyCompanyId" TEXT,
    "companyName" TEXT NOT NULL,
    "contactName" TEXT,
    "phone" TEXT,
    "startDateSource" TEXT,
    "endDateSource" TEXT,
    "value" TEXT,
    "notes" TEXT,
    "coveredProducts" TEXT,
    "createdAtUtc" TIMESTAMPTZ(3) NOT NULL,
    "createdAtUtcSource" TEXT,

    CONSTRAINT "Contract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Engineer" (
    "id" BIGSERIAL NOT NULL,
    "branchId" BIGINT NOT NULL,
    "legacyAgentId" VARCHAR(191),
    "fsmUserId" VARCHAR(191),
    "profileId" VARCHAR(191),
    "displayName" TEXT NOT NULL,
    "roleTitle" VARCHAR(128),
    "phone" VARCHAR(128),
    "email" VARCHAR(191),
    "status" VARCHAR(32) NOT NULL DEFAULT 'Active',
    "notes" TEXT,
    "isIgnored" BOOLEAN NOT NULL DEFAULT false,
    "ignoredAtUtc" TIMESTAMPTZ(3),

    CONSTRAINT "Engineer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanAssignment" (
    "planId" BIGINT NOT NULL,
    "engineerId" BIGINT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "branchId" BIGINT NOT NULL,

    CONSTRAINT "PlanAssignment_pkey" PRIMARY KEY ("planId","engineerId")
);

-- CreateTable
CREATE TABLE "WorkOrder" (
    "id" BIGSERIAL NOT NULL,
    "ticketId" BIGINT NOT NULL,
    "workOrderNo" VARCHAR(191),
    "summary" TEXT,
    "status" VARCHAR(128),
    "billingStatus" VARCHAR(128),
    "completedAtUtc" TIMESTAMPTZ(3),
    "branchId" BIGINT NOT NULL,

    CONSTRAINT "WorkOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceAppointment" (
    "id" BIGSERIAL NOT NULL,
    "workOrderId" BIGINT NOT NULL,
    "appointmentName" VARCHAR(191),
    "summary" TEXT,
    "territoryId" VARCHAR(191),
    "startUtc" TIMESTAMPTZ(3),
    "endUtc" TIMESTAMPTZ(3),
    "dispatchedAtUtc" TIMESTAMPTZ(3),
    "status" VARCHAR(128),
    "branchId" BIGINT NOT NULL,

    CONSTRAINT "ServiceAppointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiagnosticResponse" (
    "id" BIGSERIAL NOT NULL,
    "branchId" BIGINT NOT NULL,
    "ticketId" BIGINT NOT NULL,
    "position" INTEGER NOT NULL,
    "equipmentType" VARCHAR(128),
    "choice" VARCHAR(128),
    "kind" VARCHAR(64),
    "reportedProblem" TEXT,
    "question" TEXT NOT NULL,
    "answer" TEXT,

    CONSTRAINT "DiagnosticResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" BIGSERIAL NOT NULL,
    "login" VARCHAR(191) NOT NULL,
    "passwordHash" VARCHAR(255) NOT NULL,
    "disabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Role" (
    "id" BIGSERIAL NOT NULL,
    "code" VARCHAR(64) NOT NULL,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Permission" (
    "id" BIGSERIAL NOT NULL,
    "code" VARCHAR(128) NOT NULL,

    CONSTRAINT "Permission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RolePermission" (
    "permissionId" BIGINT NOT NULL,
    "roleId" BIGINT NOT NULL,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("roleId","permissionId")
);

-- CreateTable
CREATE TABLE "BranchGrant" (
    "branchId" BIGINT NOT NULL,
    "userId" BIGINT NOT NULL,
    "roleId" BIGINT NOT NULL,

    CONSTRAINT "BranchGrant_pkey" PRIMARY KEY ("branchId","userId","roleId")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" BIGSERIAL NOT NULL,
    "branchId" BIGINT NOT NULL,
    "action" VARCHAR(128) NOT NULL,
    "actorRef" VARCHAR(191),
    "subjectRef" VARCHAR(191) NOT NULL,
    "outcome" VARCHAR(32),
    "metadata" JSONB,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalMapping" (
    "id" BIGSERIAL NOT NULL,
    "branchId" BIGINT NOT NULL,
    "provider" VARCHAR(64) NOT NULL,
    "moduleName" VARCHAR(64) NOT NULL,
    "externalId" VARCHAR(191) NOT NULL,
    "customerId" BIGINT,
    "contactId" BIGINT,
    "siteId" BIGINT,
    "engineerId" BIGINT,
    "ticketId" BIGINT,
    "workOrderId" BIGINT,
    "appointmentId" BIGINT,

    CONSTRAINT "ExternalMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationEvent" (
    "id" BIGSERIAL NOT NULL,
    "branchId" BIGINT NOT NULL,
    "provider" VARCHAR(64) NOT NULL,
    "eventType" VARCHAR(64),
    "idempotencyKey" VARCHAR(191) NOT NULL,
    "status" VARCHAR(64) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" VARCHAR(128),
    "lastAttemptUtc" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntegrationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncState" (
    "branchId" BIGINT NOT NULL,
    "stream" VARCHAR(128) NOT NULL,
    "publishedVersion" VARCHAR(191),
    "lastSuccessUtc" TIMESTAMPTZ(3),
    "lastAttemptUtc" TIMESTAMPTZ(3),
    "lastError" TEXT,
    "snapshotRefreshed" BOOLEAN,
    "snapshotWarning" TEXT,
    "lastSuccessfulDate" DATE,
    "metadata" JSONB,

    CONSTRAINT "SyncState_pkey" PRIMARY KEY ("branchId","stream")
);

-- CreateTable
CREATE TABLE "BranchSetting" (
    "branchId" BIGINT NOT NULL,
    "name" VARCHAR(128) NOT NULL,
    "value" JSONB NOT NULL,

    CONSTRAINT "BranchSetting_pkey" PRIMARY KEY ("branchId","name")
);

-- CreateTable
CREATE TABLE "DeletedTicket" (
    "branchId" BIGINT NOT NULL,
    "id" BIGSERIAL NOT NULL,
    "localId" TEXT NOT NULL,
    "ticketNo" TEXT,
    "companyName" TEXT,
    "summary" TEXT,
    "createdAtUtc" TIMESTAMPTZ(3),
    "createdAtUtcSource" TEXT,
    "zohoRecordId" TEXT,
    "fsmDeleted" BIGINT,
    "deletedAtUtc" TIMESTAMPTZ(3) NOT NULL,
    "deletedAtUtcSource" TEXT,
    "snapshot" TEXT,

    CONSTRAINT "DeletedTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FsmFeedback" (
    "branchId" BIGINT NOT NULL,
    "ticketId" BIGINT,
    "id" BIGSERIAL NOT NULL,
    "reportId" VARCHAR(191) NOT NULL,
    "localId" TEXT,
    "externalWorkOrderId" TEXT,
    "externalAppointmentId" TEXT,
    "appointmentName" TEXT,
    "rating" BIGINT,
    "comments" TEXT,
    "signedBy" TEXT,
    "technicianNotes" TEXT,
    "reportTimeUtc" TIMESTAMPTZ(3),
    "reportTimeUtcSource" TEXT,
    "fetchedAtUtc" TIMESTAMPTZ(3) NOT NULL,
    "fetchedAtUtcSource" TEXT,

    CONSTRAINT "FsmFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppointmentTechnician" (
    "branchId" BIGINT NOT NULL,
    "appointmentId" BIGINT NOT NULL,
    "engineerId" BIGINT NOT NULL,
    "isLead" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AppointmentTechnician_pkey" PRIMARY KEY ("appointmentId","engineerId")
);

-- CreateTable
CREATE TABLE "CacheSnapshot" (
    "branchId" BIGINT NOT NULL,
    "stream" VARCHAR(128) NOT NULL,
    "version" VARCHAR(191) NOT NULL,
    "fetchedAtUtc" TIMESTAMPTZ(3) NOT NULL,
    "recordCount" INTEGER,
    "checksum" BYTEA,
    "payload" JSONB NOT NULL,

    CONSTRAINT "CacheSnapshot_pkey" PRIMARY KEY ("branchId","stream","version")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_code_key" ON "Tenant"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Branch_tenantId_code_key" ON "Branch"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_localId_key" ON "Ticket"("localId");

-- CreateIndex
CREATE INDEX "Ticket_branchId_localStatus_createdAtUtc_idx" ON "Ticket"("branchId", "localStatus", "createdAtUtc");

-- CreateIndex
CREATE INDEX "Ticket_branchId_createdAtUtc_idx" ON "Ticket"("branchId", "createdAtUtc");

-- CreateIndex
CREATE INDEX "Ticket_branchId_zohoStatus_idx" ON "Ticket"("branchId", "zohoStatus");

-- CreateIndex
CREATE INDEX "Ticket_branchId_legacyCompanyId_idx" ON "Ticket"("branchId", "legacyCompanyId");

-- CreateIndex
CREATE INDEX "Ticket_branchId_zohoRecordId_idx" ON "Ticket"("branchId", "zohoRecordId");

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_branchId_id_key" ON "Ticket"("branchId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_branchId_localId_key" ON "Ticket"("branchId", "localId");

-- CreateIndex
CREATE INDEX "TicketHistory_branchId_ticketId_atUtc_idx" ON "TicketHistory"("branchId", "ticketId", "atUtc");

-- CreateIndex
CREATE INDEX "CallPlan_branchId_planDate_id_idx" ON "CallPlan"("branchId", "planDate", "id");

-- CreateIndex
CREATE INDEX "CallPlan_branchId_ticketId_idx" ON "CallPlan"("branchId", "ticketId");

-- CreateIndex
CREATE INDEX "CallPlan_planDate_id_idx" ON "CallPlan"("planDate", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CallPlan_branchId_id_key" ON "CallPlan"("branchId", "id");

-- CreateIndex
CREATE INDEX "Visit_branchId_ticketId_number_idx" ON "Visit"("branchId", "ticketId", "number");

-- CreateIndex
CREATE INDEX "Visit_branchId_outcome_idx" ON "Visit"("branchId", "outcome");

-- CreateIndex
CREATE INDEX "Visit_ticketId_number_idx" ON "Visit"("ticketId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Visit_branchId_id_key" ON "Visit"("branchId", "id");

-- CreateIndex
CREATE INDEX "Blocker_branchId_ticketId_status_idx" ON "Blocker"("branchId", "ticketId", "status");

-- CreateIndex
CREATE INDEX "Blocker_branchId_status_idx" ON "Blocker"("branchId", "status");

-- CreateIndex
CREATE INDEX "Blocker_ticketId_status_idx" ON "Blocker"("ticketId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Blocker_branchId_id_key" ON "Blocker"("branchId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Blocker_branchId_ticketId_id_key" ON "Blocker"("branchId", "ticketId", "id");

-- CreateIndex
CREATE INDEX "Attachment_branchId_batchId_idx" ON "Attachment"("branchId", "batchId");

-- CreateIndex
CREATE INDEX "Attachment_branchId_ticketId_idx" ON "Attachment"("branchId", "ticketId");

-- CreateIndex
CREATE INDEX "Attachment_batchId_idx" ON "Attachment"("batchId");

-- CreateIndex
CREATE UNIQUE INDEX "Feedback_tokenHash_key" ON "Feedback"("tokenHash");

-- CreateIndex
CREATE INDEX "Feedback_branchId_ticketId_idx" ON "Feedback"("branchId", "ticketId");

-- CreateIndex
CREATE INDEX "Feedback_branchId_submittedAtUtc_idx" ON "Feedback"("branchId", "submittedAtUtc");

-- CreateIndex
CREATE INDEX "Feedback_branchId_expiresAtUtc_idx" ON "Feedback"("branchId", "expiresAtUtc");

-- CreateIndex
CREATE INDEX "ImportRecord_branchId_status_idx" ON "ImportRecord"("branchId", "status");

-- CreateIndex
CREATE INDEX "BackgroundJob_branchId_kind_status_idx" ON "BackgroundJob"("branchId", "kind", "status");

-- CreateIndex
CREATE INDEX "BackgroundJob_status_scheduledAtUtc_idx" ON "BackgroundJob"("status", "scheduledAtUtc");

-- CreateIndex
CREATE INDEX "BackgroundJob_status_leaseUntilUtc_idx" ON "BackgroundJob"("status", "leaseUntilUtc");

-- CreateIndex
CREATE UNIQUE INDEX "BackgroundJob_branchId_idempotencyKey_key" ON "BackgroundJob"("branchId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "Customer_branchId_idx" ON "Customer"("branchId");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_branchId_id_key" ON "Customer"("branchId", "id");

-- CreateIndex
CREATE INDEX "Contact_branchId_customerId_idx" ON "Contact"("branchId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "Contact_branchId_id_key" ON "Contact"("branchId", "id");

-- CreateIndex
CREATE INDEX "Site_branchId_customerId_idx" ON "Site"("branchId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "Site_branchId_id_key" ON "Site"("branchId", "id");

-- CreateIndex
CREATE INDEX "Asset_branchId_siteId_idx" ON "Asset"("branchId", "siteId");

-- CreateIndex
CREATE INDEX "Asset_branchId_contractId_idx" ON "Asset"("branchId", "contractId");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_branchId_id_key" ON "Asset"("branchId", "id");

-- CreateIndex
CREATE INDEX "Contract_branchId_status_endDate_idx" ON "Contract"("branchId", "status", "endDate");

-- CreateIndex
CREATE INDEX "Contract_branchId_customerId_idx" ON "Contract"("branchId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "Contract_branchId_id_key" ON "Contract"("branchId", "id");

-- CreateIndex
CREATE INDEX "Engineer_branchId_status_isIgnored_idx" ON "Engineer"("branchId", "status", "isIgnored");

-- CreateIndex
CREATE INDEX "Engineer_branchId_fsmUserId_idx" ON "Engineer"("branchId", "fsmUserId");

-- CreateIndex
CREATE UNIQUE INDEX "Engineer_branchId_id_key" ON "Engineer"("branchId", "id");

-- CreateIndex
CREATE INDEX "PlanAssignment_branchId_engineerId_idx" ON "PlanAssignment"("branchId", "engineerId");

-- CreateIndex
CREATE INDEX "WorkOrder_branchId_ticketId_idx" ON "WorkOrder"("branchId", "ticketId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkOrder_branchId_id_key" ON "WorkOrder"("branchId", "id");

-- CreateIndex
CREATE INDEX "ServiceAppointment_branchId_workOrderId_idx" ON "ServiceAppointment"("branchId", "workOrderId");

-- CreateIndex
CREATE INDEX "ServiceAppointment_branchId_startUtc_idx" ON "ServiceAppointment"("branchId", "startUtc");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceAppointment_branchId_id_key" ON "ServiceAppointment"("branchId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DiagnosticResponse_branchId_ticketId_position_key" ON "DiagnosticResponse"("branchId", "ticketId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "User_login_key" ON "User"("login");

-- CreateIndex
CREATE UNIQUE INDEX "Role_code_key" ON "Role"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Permission_code_key" ON "Permission"("code");

-- CreateIndex
CREATE INDEX "AuditEvent_branchId_occurredAt_idx" ON "AuditEvent"("branchId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalMapping_branchId_provider_moduleName_externalId_key" ON "ExternalMapping"("branchId", "provider", "moduleName", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationEvent_branchId_provider_idempotencyKey_key" ON "IntegrationEvent"("branchId", "provider", "idempotencyKey");

-- CreateIndex
CREATE INDEX "DeletedTicket_branchId_deletedAtUtc_idx" ON "DeletedTicket"("branchId", "deletedAtUtc");

-- CreateIndex
CREATE INDEX "FsmFeedback_branchId_ticketId_idx" ON "FsmFeedback"("branchId", "ticketId");

-- CreateIndex
CREATE UNIQUE INDEX "FsmFeedback_branchId_reportId_key" ON "FsmFeedback"("branchId", "reportId");

-- CreateIndex
CREATE INDEX "AppointmentTechnician_branchId_engineerId_idx" ON "AppointmentTechnician"("branchId", "engineerId");

-- AddForeignKey
ALTER TABLE "Branch" ADD CONSTRAINT "Branch_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_branchId_customerId_fkey" FOREIGN KEY ("branchId", "customerId") REFERENCES "Customer"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_branchId_contactId_fkey" FOREIGN KEY ("branchId", "contactId") REFERENCES "Contact"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_branchId_serviceSiteId_fkey" FOREIGN KEY ("branchId", "serviceSiteId") REFERENCES "Site"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_branchId_billingSiteId_fkey" FOREIGN KEY ("branchId", "billingSiteId") REFERENCES "Site"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_branchId_contractId_fkey" FOREIGN KEY ("branchId", "contractId") REFERENCES "Contract"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TicketHistory" ADD CONSTRAINT "TicketHistory_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TicketHistory" ADD CONSTRAINT "TicketHistory_branchId_ticketId_fkey" FOREIGN KEY ("branchId", "ticketId") REFERENCES "Ticket"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CallPlan" ADD CONSTRAINT "CallPlan_branchId_ticketId_fkey" FOREIGN KEY ("branchId", "ticketId") REFERENCES "Ticket"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CallPlan" ADD CONSTRAINT "CallPlan_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_branchId_ticketId_fkey" FOREIGN KEY ("branchId", "ticketId") REFERENCES "Ticket"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_branchId_ticketId_blockerId_fkey" FOREIGN KEY ("branchId", "ticketId", "blockerId") REFERENCES "Blocker"("branchId", "ticketId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_branchId_engineerId_fkey" FOREIGN KEY ("branchId", "engineerId") REFERENCES "Engineer"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Blocker" ADD CONSTRAINT "Blocker_branchId_ticketId_fkey" FOREIGN KEY ("branchId", "ticketId") REFERENCES "Ticket"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Blocker" ADD CONSTRAINT "Blocker_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_branchId_ticketId_fkey" FOREIGN KEY ("branchId", "ticketId") REFERENCES "Ticket"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_branchId_ticketId_fkey" FOREIGN KEY ("branchId", "ticketId") REFERENCES "Ticket"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ImportRecord" ADD CONSTRAINT "ImportRecord_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "BackgroundJob" ADD CONSTRAINT "BackgroundJob_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_branchId_customerId_fkey" FOREIGN KEY ("branchId", "customerId") REFERENCES "Customer"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Site" ADD CONSTRAINT "Site_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Site" ADD CONSTRAINT "Site_branchId_customerId_fkey" FOREIGN KEY ("branchId", "customerId") REFERENCES "Customer"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_branchId_siteId_fkey" FOREIGN KEY ("branchId", "siteId") REFERENCES "Site"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_branchId_contractId_fkey" FOREIGN KEY ("branchId", "contractId") REFERENCES "Contract"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_branchId_customerId_fkey" FOREIGN KEY ("branchId", "customerId") REFERENCES "Customer"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Engineer" ADD CONSTRAINT "Engineer_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PlanAssignment" ADD CONSTRAINT "PlanAssignment_branchId_planId_fkey" FOREIGN KEY ("branchId", "planId") REFERENCES "CallPlan"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PlanAssignment" ADD CONSTRAINT "PlanAssignment_branchId_engineerId_fkey" FOREIGN KEY ("branchId", "engineerId") REFERENCES "Engineer"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PlanAssignment" ADD CONSTRAINT "PlanAssignment_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_branchId_ticketId_fkey" FOREIGN KEY ("branchId", "ticketId") REFERENCES "Ticket"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ServiceAppointment" ADD CONSTRAINT "ServiceAppointment_branchId_workOrderId_fkey" FOREIGN KEY ("branchId", "workOrderId") REFERENCES "WorkOrder"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ServiceAppointment" ADD CONSTRAINT "ServiceAppointment_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DiagnosticResponse" ADD CONSTRAINT "DiagnosticResponse_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DiagnosticResponse" ADD CONSTRAINT "DiagnosticResponse_branchId_ticketId_fkey" FOREIGN KEY ("branchId", "ticketId") REFERENCES "Ticket"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "Permission"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "BranchGrant" ADD CONSTRAINT "BranchGrant_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "BranchGrant" ADD CONSTRAINT "BranchGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "BranchGrant" ADD CONSTRAINT "BranchGrant_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExternalMapping" ADD CONSTRAINT "ExternalMapping_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExternalMapping" ADD CONSTRAINT "ExternalMapping_branchId_customerId_fkey" FOREIGN KEY ("branchId", "customerId") REFERENCES "Customer"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExternalMapping" ADD CONSTRAINT "ExternalMapping_branchId_contactId_fkey" FOREIGN KEY ("branchId", "contactId") REFERENCES "Contact"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExternalMapping" ADD CONSTRAINT "ExternalMapping_branchId_siteId_fkey" FOREIGN KEY ("branchId", "siteId") REFERENCES "Site"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExternalMapping" ADD CONSTRAINT "ExternalMapping_branchId_engineerId_fkey" FOREIGN KEY ("branchId", "engineerId") REFERENCES "Engineer"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExternalMapping" ADD CONSTRAINT "ExternalMapping_branchId_ticketId_fkey" FOREIGN KEY ("branchId", "ticketId") REFERENCES "Ticket"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExternalMapping" ADD CONSTRAINT "ExternalMapping_branchId_workOrderId_fkey" FOREIGN KEY ("branchId", "workOrderId") REFERENCES "WorkOrder"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExternalMapping" ADD CONSTRAINT "ExternalMapping_branchId_appointmentId_fkey" FOREIGN KEY ("branchId", "appointmentId") REFERENCES "ServiceAppointment"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "IntegrationEvent" ADD CONSTRAINT "IntegrationEvent_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SyncState" ADD CONSTRAINT "SyncState_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "SyncState" ADD CONSTRAINT "SyncState_branchId_stream_publishedVersion_fkey" FOREIGN KEY ("branchId", "stream", "publishedVersion") REFERENCES "CacheSnapshot"("branchId", "stream", "version") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "BranchSetting" ADD CONSTRAINT "BranchSetting_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DeletedTicket" ADD CONSTRAINT "DeletedTicket_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FsmFeedback" ADD CONSTRAINT "FsmFeedback_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FsmFeedback" ADD CONSTRAINT "FsmFeedback_branchId_ticketId_fkey" FOREIGN KEY ("branchId", "ticketId") REFERENCES "Ticket"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AppointmentTechnician" ADD CONSTRAINT "AppointmentTechnician_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AppointmentTechnician" ADD CONSTRAINT "AppointmentTechnician_branchId_appointmentId_fkey" FOREIGN KEY ("branchId", "appointmentId") REFERENCES "ServiceAppointment"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AppointmentTechnician" ADD CONSTRAINT "AppointmentTechnician_branchId_engineerId_fkey" FOREIGN KEY ("branchId", "engineerId") REFERENCES "Engineer"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CacheSnapshot" ADD CONSTRAINT "CacheSnapshot_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

