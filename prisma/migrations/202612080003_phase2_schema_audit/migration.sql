-- Phase 2 Schema Audit & Tenant/Branch Isolation Hardening

-- DropForeignKey
ALTER TABLE `TicketHistory` DROP FOREIGN KEY `TicketHistory_ticketId_fkey`;

-- DropForeignKey
ALTER TABLE `ImportRecord` DROP FOREIGN KEY `ImportRecord_branchId_fkey`;

-- DropForeignKey
ALTER TABLE `Asset` DROP FOREIGN KEY `Asset_siteId_fkey`;

-- DropForeignKey
ALTER TABLE `DiagnosticResponse` DROP FOREIGN KEY `DiagnosticResponse_ticketId_fkey`;

-- DropIndex
DROP INDEX `TicketHistory_ticketId_atUtc_idx` ON `TicketHistory`;

-- DropIndex
DROP INDEX `DiagnosticResponse_ticketId_position_key` ON `DiagnosticResponse`;

-- DropIndex
DROP INDEX `FsmFeedback_reportId_key` ON `FsmFeedback`;

-- AlterTable
ALTER TABLE `Ticket` ADD COLUMN `billingSiteId` BIGINT NULL,
    ADD COLUMN `contactId` BIGINT NULL,
    ADD COLUMN `serviceSiteId` BIGINT NULL,
    MODIFY `legacyCompanyId` VARCHAR(191) NULL,
    MODIFY `zohoRecordId` VARCHAR(191) NULL,
    MODIFY `zohoStatus` VARCHAR(64) NULL;

-- AlterTable
ALTER TABLE `TicketHistory` ADD COLUMN `actorRef` VARCHAR(191) NULL,
    ADD COLUMN `branchId` BIGINT NOT NULL,
    ADD COLUMN `fromStatus` VARCHAR(128) NULL,
    ADD COLUMN `metadata` JSON NULL,
    ADD COLUMN `note` LONGTEXT NULL,
    ADD COLUMN `toStatus` VARCHAR(128) NULL;

-- AlterTable
ALTER TABLE `Visit` ADD COLUMN `engineerId` BIGINT NULL;

-- AlterTable
ALTER TABLE `Attachment` ADD COLUMN `sha256` BINARY(32) NULL;

-- AlterTable
ALTER TABLE `ImportRecord` ADD COLUMN `quarantineReason` VARCHAR(255) NULL,
    ADD COLUMN `status` VARCHAR(32) NOT NULL DEFAULT 'imported',
    MODIFY `branchId` BIGINT NULL;

-- AlterTable
ALTER TABLE `BackgroundJob` ADD COLUMN `createdAtUtc` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    ADD COLUMN `lastDiagnostic` JSON NULL,
    ADD COLUMN `lastErrorSummary` VARCHAR(512) NULL,
    ADD COLUMN `maxAttempts` INTEGER NOT NULL DEFAULT 5,
    ADD COLUMN `payload` JSON NULL,
    ADD COLUMN `startedAtUtc` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `Customer` ADD COLUMN `defaultAddressText` LONGTEXT NULL,
    ADD COLUMN `defaultBillingAddressId` VARCHAR(191) NULL,
    ADD COLUMN `defaultServiceAddressId` VARCHAR(191) NULL,
    ADD COLUMN `email` VARCHAR(191) NULL,
    ADD COLUMN `phone` VARCHAR(128) NULL;

-- AlterTable
ALTER TABLE `Contact` ADD COLUMN `firstName` VARCHAR(191) NULL,
    ADD COLUMN `lastName` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `Site` ADD COLUMN `city` VARCHAR(191) NULL,
    ADD COLUMN `kind` VARCHAR(32) NULL,
    ADD COLUMN `state` VARCHAR(191) NULL,
    ADD COLUMN `street1` LONGTEXT NULL,
    ADD COLUMN `street2` LONGTEXT NULL,
    ADD COLUMN `territoryId` VARCHAR(191) NULL,
    ADD COLUMN `territoryName` VARCHAR(191) NULL,
    ADD COLUMN `zipCode` VARCHAR(64) NULL;

-- AlterTable
ALTER TABLE `Asset` ADD COLUMN `branchId` BIGINT NOT NULL,
    ADD COLUMN `contractId` BIGINT NULL,
    ADD COLUMN `serialNumber` VARCHAR(191) NULL,
    ADD COLUMN `warrantyExpiry` VARCHAR(128) NULL,
    ADD COLUMN `warrantyProvider` VARCHAR(191) NULL,
    ADD COLUMN `warrantyRef` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `Contract` ADD COLUMN `coveredProducts` LONGTEXT NULL;

-- AlterTable
ALTER TABLE `Engineer` ADD COLUMN `email` VARCHAR(191) NULL,
    ADD COLUMN `fsmUserId` VARCHAR(191) NULL,
    ADD COLUMN `ignoredAtUtc` DATETIME(3) NULL,
    ADD COLUMN `isIgnored` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `legacyAgentId` VARCHAR(191) NULL,
    ADD COLUMN `notes` LONGTEXT NULL,
    ADD COLUMN `phone` VARCHAR(128) NULL,
    ADD COLUMN `profileId` VARCHAR(191) NULL,
    ADD COLUMN `roleTitle` VARCHAR(128) NULL,
    ADD COLUMN `status` VARCHAR(32) NOT NULL DEFAULT 'Active';

-- AlterTable
ALTER TABLE `PlanAssignment` ADD COLUMN `position` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `WorkOrder` ADD COLUMN `billingStatus` VARCHAR(128) NULL,
    ADD COLUMN `completedAtUtc` DATETIME(3) NULL,
    ADD COLUMN `summary` LONGTEXT NULL,
    ADD COLUMN `workOrderNo` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `ServiceAppointment` ADD COLUMN `appointmentName` VARCHAR(191) NULL,
    ADD COLUMN `dispatchedAtUtc` DATETIME(3) NULL,
    ADD COLUMN `summary` LONGTEXT NULL,
    ADD COLUMN `territoryId` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `AppointmentTechnician` ADD COLUMN `isLead` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `position` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `DiagnosticResponse` ADD COLUMN `branchId` BIGINT NOT NULL,
    ADD COLUMN `choice` VARCHAR(128) NULL,
    ADD COLUMN `equipmentType` VARCHAR(128) NULL,
    ADD COLUMN `kind` VARCHAR(64) NULL,
    ADD COLUMN `reportedProblem` LONGTEXT NULL;

-- AlterTable
ALTER TABLE `AuditEvent` ADD COLUMN `metadata` JSON NULL,
    ADD COLUMN `outcome` VARCHAR(32) NULL;

-- AlterTable
ALTER TABLE `IntegrationEvent` ADD COLUMN `attempts` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `eventType` VARCHAR(64) NULL,
    ADD COLUMN `lastAttemptUtc` DATETIME(3) NULL,
    ADD COLUMN `lastErrorCode` VARCHAR(128) NULL;

-- AlterTable
ALTER TABLE `SyncState` ADD COLUMN `lastAttemptUtc` DATETIME(3) NULL,
    ADD COLUMN `lastError` LONGTEXT NULL,
    ADD COLUMN `lastSuccessfulDate` DATE NULL,
    ADD COLUMN `metadata` JSON NULL,
    ADD COLUMN `snapshotRefreshed` BOOLEAN NULL,
    ADD COLUMN `snapshotWarning` LONGTEXT NULL;

-- AlterTable
ALTER TABLE `CacheSnapshot` ADD COLUMN `checksum` BINARY(32) NULL,
    ADD COLUMN `recordCount` INTEGER NULL;

-- CreateIndex
CREATE INDEX `Ticket_branchId_createdAtUtc_idx` ON `Ticket`(`branchId`, `createdAtUtc`);

-- CreateIndex
CREATE INDEX `Ticket_branchId_zohoStatus_idx` ON `Ticket`(`branchId`, `zohoStatus`);

-- CreateIndex
CREATE INDEX `Ticket_branchId_legacyCompanyId_idx` ON `Ticket`(`branchId`, `legacyCompanyId`);

-- CreateIndex
CREATE INDEX `Ticket_branchId_zohoRecordId_idx` ON `Ticket`(`branchId`, `zohoRecordId`);

-- CreateIndex
CREATE UNIQUE INDEX `Ticket_branchId_localId_key` ON `Ticket`(`branchId`, `localId`);

-- CreateIndex
CREATE INDEX `TicketHistory_branchId_ticketId_atUtc_idx` ON `TicketHistory`(`branchId`, `ticketId`, `atUtc`);

-- CreateIndex
CREATE INDEX `CallPlan_branchId_planDate_id_idx` ON `CallPlan`(`branchId`, `planDate`, `id`);

-- CreateIndex
CREATE INDEX `CallPlan_branchId_ticketId_idx` ON `CallPlan`(`branchId`, `ticketId`);

-- CreateIndex
CREATE INDEX `Visit_branchId_ticketId_number_idx` ON `Visit`(`branchId`, `ticketId`, `number`);

-- CreateIndex
CREATE INDEX `Visit_branchId_outcome_idx` ON `Visit`(`branchId`, `outcome`);

-- CreateIndex
CREATE UNIQUE INDEX `Visit_branchId_id_key` ON `Visit`(`branchId`, `id`);

-- CreateIndex
CREATE INDEX `Blocker_branchId_ticketId_status_idx` ON `Blocker`(`branchId`, `ticketId`, `status`);

-- CreateIndex
CREATE INDEX `Blocker_branchId_status_idx` ON `Blocker`(`branchId`, `status`);

-- CreateIndex
CREATE INDEX `Attachment_branchId_batchId_idx` ON `Attachment`(`branchId`, `batchId`);

-- CreateIndex
CREATE INDEX `Attachment_branchId_ticketId_idx` ON `Attachment`(`branchId`, `ticketId`);

-- CreateIndex
CREATE INDEX `Feedback_branchId_ticketId_idx` ON `Feedback`(`branchId`, `ticketId`);

-- CreateIndex
CREATE INDEX `Feedback_branchId_submittedAtUtc_idx` ON `Feedback`(`branchId`, `submittedAtUtc`);

-- CreateIndex
CREATE INDEX `Feedback_branchId_expiresAtUtc_idx` ON `Feedback`(`branchId`, `expiresAtUtc`);

-- CreateIndex
CREATE INDEX `ImportRecord_branchId_status_idx` ON `ImportRecord`(`branchId`, `status`);

-- CreateIndex
CREATE INDEX `BackgroundJob_branchId_kind_status_idx` ON `BackgroundJob`(`branchId`, `kind`, `status`);

-- CreateIndex
CREATE INDEX `Contact_branchId_customerId_idx` ON `Contact`(`branchId`, `customerId`);

-- CreateIndex
CREATE INDEX `Site_branchId_customerId_idx` ON `Site`(`branchId`, `customerId`);

-- CreateIndex
CREATE INDEX `Asset_branchId_siteId_idx` ON `Asset`(`branchId`, `siteId`);

-- CreateIndex
CREATE INDEX `Asset_branchId_contractId_idx` ON `Asset`(`branchId`, `contractId`);

-- CreateIndex
CREATE UNIQUE INDEX `Asset_branchId_id_key` ON `Asset`(`branchId`, `id`);

-- CreateIndex
CREATE INDEX `Contract_branchId_status_endDate_idx` ON `Contract`(`branchId`, `status`, `endDate`);

-- CreateIndex
CREATE INDEX `Contract_branchId_customerId_idx` ON `Contract`(`branchId`, `customerId`);

-- CreateIndex
CREATE INDEX `Engineer_branchId_status_isIgnored_idx` ON `Engineer`(`branchId`, `status`, `isIgnored`);

-- CreateIndex
CREATE INDEX `Engineer_branchId_fsmUserId_idx` ON `Engineer`(`branchId`, `fsmUserId`);

-- CreateIndex
CREATE INDEX `PlanAssignment_branchId_engineerId_idx` ON `PlanAssignment`(`branchId`, `engineerId`);

-- CreateIndex
CREATE INDEX `WorkOrder_branchId_ticketId_idx` ON `WorkOrder`(`branchId`, `ticketId`);

-- CreateIndex
CREATE INDEX `ServiceAppointment_branchId_workOrderId_idx` ON `ServiceAppointment`(`branchId`, `workOrderId`);

-- CreateIndex
CREATE INDEX `ServiceAppointment_branchId_startUtc_idx` ON `ServiceAppointment`(`branchId`, `startUtc`);

-- CreateIndex
CREATE INDEX `AppointmentTechnician_branchId_engineerId_idx` ON `AppointmentTechnician`(`branchId`, `engineerId`);

-- CreateIndex
CREATE UNIQUE INDEX `DiagnosticResponse_branchId_ticketId_position_key` ON `DiagnosticResponse`(`branchId`, `ticketId`, `position`);

-- CreateIndex
CREATE INDEX `DeletedTicket_branchId_deletedAtUtc_idx` ON `DeletedTicket`(`branchId`, `deletedAtUtc`);

-- CreateIndex
CREATE INDEX `FsmFeedback_branchId_ticketId_idx` ON `FsmFeedback`(`branchId`, `ticketId`);

-- CreateIndex
CREATE UNIQUE INDEX `FsmFeedback_branchId_reportId_key` ON `FsmFeedback`(`branchId`, `reportId`);

-- AddForeignKey
ALTER TABLE `Ticket` ADD CONSTRAINT `Ticket_branchId_contactId_fkey` FOREIGN KEY (`branchId`, `contactId`) REFERENCES `Contact`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Ticket` ADD CONSTRAINT `Ticket_branchId_serviceSiteId_fkey` FOREIGN KEY (`branchId`, `serviceSiteId`) REFERENCES `Site`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Ticket` ADD CONSTRAINT `Ticket_branchId_billingSiteId_fkey` FOREIGN KEY (`branchId`, `billingSiteId`) REFERENCES `Site`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `TicketHistory` ADD CONSTRAINT `TicketHistory_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `TicketHistory` ADD CONSTRAINT `TicketHistory_branchId_ticketId_fkey` FOREIGN KEY (`branchId`, `ticketId`) REFERENCES `Ticket`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Visit` ADD CONSTRAINT `Visit_branchId_engineerId_fkey` FOREIGN KEY (`branchId`, `engineerId`) REFERENCES `Engineer`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ImportRecord` ADD CONSTRAINT `ImportRecord_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Contact` ADD CONSTRAINT `Contact_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Site` ADD CONSTRAINT `Site_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Asset` ADD CONSTRAINT `Asset_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Asset` ADD CONSTRAINT `Asset_branchId_siteId_fkey` FOREIGN KEY (`branchId`, `siteId`) REFERENCES `Site`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Asset` ADD CONSTRAINT `Asset_branchId_contractId_fkey` FOREIGN KEY (`branchId`, `contractId`) REFERENCES `Contract`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `DiagnosticResponse` ADD CONSTRAINT `DiagnosticResponse_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `DiagnosticResponse` ADD CONSTRAINT `DiagnosticResponse_branchId_ticketId_fkey` FOREIGN KEY (`branchId`, `ticketId`) REFERENCES `Ticket`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
