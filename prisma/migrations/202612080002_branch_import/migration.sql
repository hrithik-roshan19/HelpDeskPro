-- DropForeignKey
ALTER TABLE `Branch` DROP FOREIGN KEY `Branch_tenantId_fkey`;

-- DropForeignKey
ALTER TABLE `Ticket` DROP FOREIGN KEY `Ticket_branchId_fkey`;

-- DropForeignKey
ALTER TABLE `Ticket` DROP FOREIGN KEY `Ticket_customerId_fkey`;

-- DropForeignKey
ALTER TABLE `TicketHistory` DROP FOREIGN KEY `TicketHistory_ticketId_fkey`;

-- DropForeignKey
ALTER TABLE `CallPlan` DROP FOREIGN KEY `CallPlan_ticketId_fkey`;

-- DropForeignKey
ALTER TABLE `Visit` DROP FOREIGN KEY `Visit_ticketId_fkey`;

-- DropForeignKey
ALTER TABLE `Visit` DROP FOREIGN KEY `Visit_blockerId_fkey`;

-- DropForeignKey
ALTER TABLE `Blocker` DROP FOREIGN KEY `Blocker_ticketId_fkey`;

-- DropForeignKey
ALTER TABLE `Attachment` DROP FOREIGN KEY `Attachment_ticketId_fkey`;

-- DropForeignKey
ALTER TABLE `Feedback` DROP FOREIGN KEY `Feedback_ticketId_fkey`;

-- DropForeignKey
ALTER TABLE `Customer` DROP FOREIGN KEY `Customer_branchId_fkey`;

-- DropForeignKey
ALTER TABLE `Contact` DROP FOREIGN KEY `Contact_customerId_fkey`;

-- DropForeignKey
ALTER TABLE `Site` DROP FOREIGN KEY `Site_customerId_fkey`;

-- DropForeignKey
ALTER TABLE `Asset` DROP FOREIGN KEY `Asset_siteId_fkey`;

-- DropForeignKey
ALTER TABLE `Contract` DROP FOREIGN KEY `Contract_customerId_fkey`;

-- DropForeignKey
ALTER TABLE `Engineer` DROP FOREIGN KEY `Engineer_branchId_fkey`;

-- DropForeignKey
ALTER TABLE `PlanAssignment` DROP FOREIGN KEY `PlanAssignment_planId_fkey`;

-- DropForeignKey
ALTER TABLE `PlanAssignment` DROP FOREIGN KEY `PlanAssignment_engineerId_fkey`;

-- DropForeignKey
ALTER TABLE `WorkOrder` DROP FOREIGN KEY `WorkOrder_ticketId_fkey`;

-- DropForeignKey
ALTER TABLE `ServiceAppointment` DROP FOREIGN KEY `ServiceAppointment_workOrderId_fkey`;

-- DropForeignKey
ALTER TABLE `DiagnosticResponse` DROP FOREIGN KEY `DiagnosticResponse_ticketId_fkey`;

-- DropForeignKey
ALTER TABLE `RolePermission` DROP FOREIGN KEY `RolePermission_roleId_fkey`;

-- DropForeignKey
ALTER TABLE `RolePermission` DROP FOREIGN KEY `RolePermission_permissionId_fkey`;

-- DropForeignKey
ALTER TABLE `BranchGrant` DROP FOREIGN KEY `BranchGrant_branchId_fkey`;

-- DropForeignKey
ALTER TABLE `BranchGrant` DROP FOREIGN KEY `BranchGrant_userId_fkey`;

-- DropForeignKey
ALTER TABLE `BranchGrant` DROP FOREIGN KEY `BranchGrant_roleId_fkey`;

-- DropForeignKey
ALTER TABLE `AuditEvent` DROP FOREIGN KEY `AuditEvent_branchId_fkey`;

-- DropForeignKey
ALTER TABLE `ExternalMapping` DROP FOREIGN KEY `ExternalMapping_branchId_fkey`;

-- DropForeignKey
ALTER TABLE `IntegrationEvent` DROP FOREIGN KEY `IntegrationEvent_branchId_fkey`;

-- DropForeignKey
ALTER TABLE `SyncState` DROP FOREIGN KEY `SyncState_branchId_fkey`;

-- DropForeignKey
ALTER TABLE `BranchSetting` DROP FOREIGN KEY `BranchSetting_branchId_fkey`;

-- DropIndex
DROP INDEX `BackgroundJob_idempotencyKey_key` ON `BackgroundJob`;

-- AlterTable
ALTER TABLE `Ticket` ADD COLUMN `addressText` LONGTEXT NULL,
    ADD COLUMN `affected` LONGTEXT NULL,
    ADD COLUMN `agent` LONGTEXT NULL,
    ADD COLUMN `altContactName` LONGTEXT NULL,
    ADD COLUMN `altContactPhone` LONGTEXT NULL,
    ADD COLUMN `billingAddressId` LONGTEXT NULL,
    ADD COLUMN `category` LONGTEXT NULL,
    ADD COLUMN `chargeLines` LONGTEXT NULL,
    ADD COLUMN `closedAtUtc` DATETIME(3) NULL,
    ADD COLUMN `closedAtUtcSource` LONGTEXT NULL,
    ADD COLUMN `closedWithoutFeedback` BIGINT NULL,
    ADD COLUMN `companyName` LONGTEXT NULL,
    ADD COLUMN `contactName` LONGTEXT NULL,
    ADD COLUMN `contractId` BIGINT NULL,
    ADD COLUMN `createdAtUtcSource` LONGTEXT NULL,
    ADD COLUMN `description` LONGTEXT NULL,
    ADD COLUMN `device` LONGTEXT NULL,
    ADD COLUMN `email` LONGTEXT NULL,
    ADD COLUMN `fsmStatusAtUtc` DATETIME(3) NULL,
    ADD COLUMN `fsmStatusAtUtcSource` LONGTEXT NULL,
    ADD COLUMN `fsmTechnician` LONGTEXT NULL,
    ADD COLUMN `isClosed` BIGINT NULL,
    ADD COLUMN `legacyAmcId` LONGTEXT NULL,
    ADD COLUMN `legacyCompanyId` LONGTEXT NULL,
    ADD COLUMN `legacyContactId` LONGTEXT NULL,
    ADD COLUMN `phone` LONGTEXT NULL,
    ADD COLUMN `priority` LONGTEXT NULL,
    ADD COLUMN `rawPayload` LONGTEXT NULL,
    ADD COLUMN `serviceAddressId` LONGTEXT NULL,
    ADD COLUMN `serviceId` LONGTEXT NULL,
    ADD COLUMN `serviceName` LONGTEXT NULL,
    ADD COLUMN `sla` LONGTEXT NULL,
    ADD COLUMN `statusAtUtc` DATETIME(3) NULL,
    ADD COLUMN `statusAtUtcSource` LONGTEXT NULL,
    ADD COLUMN `statusBy` LONGTEXT NULL,
    ADD COLUMN `statusNote` LONGTEXT NULL,
    ADD COLUMN `subcategory` LONGTEXT NULL,
    ADD COLUMN `territoryId` LONGTEXT NULL,
    ADD COLUMN `territoryName` LONGTEXT NULL,
    ADD COLUMN `warranty` LONGTEXT NULL,
    ADD COLUMN `warrantyExpiry` LONGTEXT NULL,
    ADD COLUMN `warrantyProvider` LONGTEXT NULL,
    ADD COLUMN `warrantyRef` LONGTEXT NULL,
    ADD COLUMN `zohoAttempts` BIGINT NULL,
    ADD COLUMN `zohoError` LONGTEXT NULL,
    ADD COLUMN `zohoHttpCode` BIGINT NULL,
    ADD COLUMN `zohoMessage` LONGTEXT NULL,
    ADD COLUMN `zohoRecordId` LONGTEXT NULL,
    ADD COLUMN `zohoRecordUid` LONGTEXT NULL,
    ADD COLUMN `zohoStatus` LONGTEXT NULL,
    ADD COLUMN `zohoSyncedAtUtc` DATETIME(3) NULL,
    ADD COLUMN `zohoSyncedAtUtcSource` LONGTEXT NULL,
    MODIFY `ticketNo` LONGTEXT NULL,
    MODIFY `branchId` BIGINT NOT NULL,
    MODIFY `summary` LONGTEXT NULL;

-- AlterTable
ALTER TABLE `CallPlan` ADD COLUMN `address` LONGTEXT NULL,
    ADD COLUMN `addressId` LONGTEXT NULL,
    ADD COLUMN `branchId` BIGINT NOT NULL,
    ADD COLUMN `company` LONGTEXT NULL,
    ADD COLUMN `contact` LONGTEXT NULL,
    ADD COLUMN `createdAtUtc` DATETIME(3) NOT NULL,
    ADD COLUMN `createdAtUtcSource` LONGTEXT NULL,
    ADD COLUMN `legacyCompanyId` LONGTEXT NULL,
    ADD COLUMN `legacyContactId` LONGTEXT NULL,
    ADD COLUMN `legacyEngineers` LONGTEXT NULL,
    ADD COLUMN `localId` LONGTEXT NULL,
    ADD COLUMN `notes` LONGTEXT NULL,
    ADD COLUMN `phone` LONGTEXT NULL,
    ADD COLUMN `planDateSource` LONGTEXT NULL,
    ADD COLUMN `priority` LONGTEXT NULL,
    ADD COLUMN `sentAtUtc` DATETIME(3) NULL,
    ADD COLUMN `sentAtUtcSource` LONGTEXT NULL,
    ADD COLUMN `timeFrom` LONGTEXT NULL,
    ADD COLUMN `timeTo` LONGTEXT NULL,
    MODIFY `summary` LONGTEXT NOT NULL;

-- AlterTable
ALTER TABLE `Visit` ADD COLUMN `branchId` BIGINT NOT NULL,
    ADD COLUMN `dateSource` LONGTEXT NULL,
    ADD COLUMN `engineer` LONGTEXT NULL,
    ADD COLUMN `localId` LONGTEXT NOT NULL,
    ADD COLUMN `loggedAtUtc` DATETIME(3) NOT NULL,
    ADD COLUMN `loggedAtUtcSource` LONGTEXT NULL,
    ADD COLUMN `nextVisitOn` LONGTEXT NULL,
    ADD COLUMN `notes` LONGTEXT NULL,
    MODIFY `number` BIGINT NOT NULL;

-- AlterTable
ALTER TABLE `Blocker` ADD COLUMN `batchId` LONGTEXT NULL,
    ADD COLUMN `billable` BIGINT NULL,
    ADD COLUMN `branchId` BIGINT NOT NULL,
    ADD COLUMN `details` LONGTEXT NULL,
    ADD COLUMN `expectedClearOn` LONGTEXT NULL,
    ADD COLUMN `localId` LONGTEXT NOT NULL,
    ADD COLUMN `reasonLabel` LONGTEXT NULL,
    ADD COLUMN `reportedAtUtc` DATETIME(3) NOT NULL,
    ADD COLUMN `reportedAtUtcSource` LONGTEXT NULL,
    ADD COLUMN `reportedBy` LONGTEXT NULL,
    ADD COLUMN `resolutionNote` LONGTEXT NULL,
    ADD COLUMN `resolvedAtUtc` DATETIME(3) NULL,
    ADD COLUMN `resolvedAtUtcSource` LONGTEXT NULL,
    ADD COLUMN `responsible` LONGTEXT NULL,
    ADD COLUMN `revisitOn` LONGTEXT NULL,
    ADD COLUMN `severity` LONGTEXT NULL,
    MODIFY `status` VARCHAR(128) NULL;

-- AlterTable
ALTER TABLE `Attachment` ADD COLUMN `branchId` BIGINT NOT NULL,
    ADD COLUMN `caption` LONGTEXT NULL,
    ADD COLUMN `fsmFileId` LONGTEXT NULL,
    ADD COLUMN `fsmStatus` LONGTEXT NULL,
    ADD COLUMN `kind` LONGTEXT NULL,
    ADD COLUMN `localId` LONGTEXT NULL,
    ADD COLUMN `mimeType` LONGTEXT NULL,
    ADD COLUMN `originalName` LONGTEXT NOT NULL,
    ADD COLUMN `sizeBytes` BIGINT NULL,
    ADD COLUMN `uploadedAtUtc` DATETIME(3) NOT NULL,
    ADD COLUMN `uploadedAtUtcSource` LONGTEXT NULL,
    MODIFY `storedName` LONGTEXT NOT NULL;

-- AlterTable
ALTER TABLE `Feedback` ADD COLUMN `branchId` BIGINT NOT NULL,
    ADD COLUMN `comments` LONGTEXT NULL,
    ADD COLUMN `createdAtUtc` DATETIME(3) NOT NULL,
    ADD COLUMN `createdAtUtcSource` LONGTEXT NULL,
    ADD COLUMN `engineer` BIGINT NULL,
    ADD COLUMN `engineerName` LONGTEXT NULL,
    ADD COLUMN `expiresAtUtcSource` LONGTEXT NULL,
    ADD COLUMN `localId` LONGTEXT NOT NULL,
    ADD COLUMN `overall` BIGINT NULL,
    ADD COLUMN `recordedBy` LONGTEXT NULL,
    ADD COLUMN `resolved` LONGTEXT NULL,
    ADD COLUMN `responderIp` LONGTEXT NULL,
    ADD COLUMN `sentAtUtc` DATETIME(3) NULL,
    ADD COLUMN `sentAtUtcSource` LONGTEXT NULL,
    ADD COLUMN `source` LONGTEXT NULL,
    ADD COLUMN `submittedAtUtcSource` LONGTEXT NULL;

-- AlterTable
ALTER TABLE `ImportRecord` ADD COLUMN `branchId` BIGINT NOT NULL,
    ADD COLUMN `targetHash` BINARY(32) NOT NULL;

-- AlterTable
ALTER TABLE `BackgroundJob` ADD COLUMN `branchId` BIGINT NOT NULL,
    ADD COLUMN `lastAttemptUtc` DATETIME(3) NULL,
    ADD COLUMN `lastFailureCode` VARCHAR(128) NULL,
    ADD COLUMN `retryAfterUtc` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `Customer` MODIFY `name` LONGTEXT NOT NULL;

-- AlterTable
ALTER TABLE `Contact` ADD COLUMN `branchId` BIGINT NOT NULL,
    MODIFY `name` LONGTEXT NULL,
    MODIFY `email` LONGTEXT NULL;

-- AlterTable
ALTER TABLE `Site` ADD COLUMN `branchId` BIGINT NOT NULL,
    MODIFY `address` LONGTEXT NULL;

-- AlterTable
ALTER TABLE `Asset` MODIFY `label` LONGTEXT NOT NULL;

-- AlterTable
ALTER TABLE `Contract` ADD COLUMN `branchId` BIGINT NOT NULL,
    ADD COLUMN `companyName` LONGTEXT NOT NULL,
    ADD COLUMN `contactName` LONGTEXT NULL,
    ADD COLUMN `createdAtUtc` DATETIME(3) NOT NULL,
    ADD COLUMN `createdAtUtcSource` LONGTEXT NULL,
    ADD COLUMN `endDateSource` LONGTEXT NULL,
    ADD COLUMN `legacyCompanyId` LONGTEXT NULL,
    ADD COLUMN `notes` LONGTEXT NULL,
    ADD COLUMN `phone` LONGTEXT NULL,
    ADD COLUMN `startDateSource` LONGTEXT NULL,
    ADD COLUMN `title` LONGTEXT NULL,
    ADD COLUMN `value` LONGTEXT NULL,
    MODIFY `customerId` BIGINT NULL;

-- AlterTable
ALTER TABLE `Engineer` MODIFY `displayName` LONGTEXT NOT NULL;

-- AlterTable
ALTER TABLE `PlanAssignment` ADD COLUMN `branchId` BIGINT NOT NULL;

-- AlterTable
ALTER TABLE `WorkOrder` ADD COLUMN `branchId` BIGINT NOT NULL;

-- AlterTable
ALTER TABLE `ServiceAppointment` ADD COLUMN `branchId` BIGINT NOT NULL;

-- AlterTable
ALTER TABLE `DiagnosticResponse` MODIFY `question` LONGTEXT NOT NULL,
    MODIFY `answer` LONGTEXT NULL;

-- AlterTable
ALTER TABLE `ExternalMapping` DROP COLUMN `entityKey`,
    ADD COLUMN `appointmentId` BIGINT NULL,
    ADD COLUMN `contactId` BIGINT NULL,
    ADD COLUMN `customerId` BIGINT NULL,
    ADD COLUMN `engineerId` BIGINT NULL,
    ADD COLUMN `siteId` BIGINT NULL,
    ADD COLUMN `ticketId` BIGINT NULL,
    ADD COLUMN `workOrderId` BIGINT NULL;

-- CreateTable
CREATE TABLE `DeletedTicket` (
    `branchId` BIGINT NOT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `localId` LONGTEXT NOT NULL,
    `ticketNo` LONGTEXT NULL,
    `companyName` LONGTEXT NULL,
    `summary` LONGTEXT NULL,
    `createdAtUtc` DATETIME(3) NULL,
    `createdAtUtcSource` LONGTEXT NULL,
    `zohoRecordId` LONGTEXT NULL,
    `fsmDeleted` BIGINT NULL,
    `deletedAtUtc` DATETIME(3) NOT NULL,
    `deletedAtUtcSource` LONGTEXT NULL,
    `snapshot` LONGTEXT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `FsmFeedback` (
    `branchId` BIGINT NOT NULL,
    `ticketId` BIGINT NULL,
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `reportId` VARCHAR(191) NOT NULL,
    `localId` LONGTEXT NULL,
    `externalWorkOrderId` LONGTEXT NULL,
    `externalAppointmentId` LONGTEXT NULL,
    `appointmentName` LONGTEXT NULL,
    `rating` BIGINT NULL,
    `comments` LONGTEXT NULL,
    `signedBy` LONGTEXT NULL,
    `technicianNotes` LONGTEXT NULL,
    `reportTimeUtc` DATETIME(3) NULL,
    `reportTimeUtcSource` LONGTEXT NULL,
    `fetchedAtUtc` DATETIME(3) NOT NULL,
    `fetchedAtUtcSource` LONGTEXT NULL,

    UNIQUE INDEX `FsmFeedback_reportId_key`(`reportId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `AppointmentTechnician` (
    `branchId` BIGINT NOT NULL,
    `appointmentId` BIGINT NOT NULL,
    `engineerId` BIGINT NOT NULL,

    PRIMARY KEY (`appointmentId`, `engineerId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `CacheSnapshot` (
    `branchId` BIGINT NOT NULL,
    `stream` VARCHAR(128) NOT NULL,
    `version` VARCHAR(191) NOT NULL,
    `fetchedAtUtc` DATETIME(3) NOT NULL,
    `payload` JSON NOT NULL,

    PRIMARY KEY (`branchId`, `stream`, `version`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateIndex
CREATE UNIQUE INDEX `Ticket_branchId_id_key` ON `Ticket`(`branchId`, `id`);

-- CreateIndex
CREATE UNIQUE INDEX `CallPlan_branchId_id_key` ON `CallPlan`(`branchId`, `id`);

-- CreateIndex
CREATE UNIQUE INDEX `Blocker_branchId_id_key` ON `Blocker`(`branchId`, `id`);

-- CreateIndex
CREATE UNIQUE INDEX `Blocker_branchId_ticketId_id_key` ON `Blocker`(`branchId`, `ticketId`, `id`);

-- CreateIndex
CREATE UNIQUE INDEX `BackgroundJob_branchId_idempotencyKey_key` ON `BackgroundJob`(`branchId`, `idempotencyKey`);

-- CreateIndex
CREATE UNIQUE INDEX `Customer_branchId_id_key` ON `Customer`(`branchId`, `id`);

-- CreateIndex
CREATE UNIQUE INDEX `Contact_branchId_id_key` ON `Contact`(`branchId`, `id`);

-- CreateIndex
CREATE UNIQUE INDEX `Site_branchId_id_key` ON `Site`(`branchId`, `id`);

-- CreateIndex
CREATE UNIQUE INDEX `Contract_branchId_id_key` ON `Contract`(`branchId`, `id`);

-- CreateIndex
CREATE UNIQUE INDEX `Engineer_branchId_id_key` ON `Engineer`(`branchId`, `id`);

-- CreateIndex
CREATE UNIQUE INDEX `WorkOrder_branchId_id_key` ON `WorkOrder`(`branchId`, `id`);

-- CreateIndex
CREATE UNIQUE INDEX `ServiceAppointment_branchId_id_key` ON `ServiceAppointment`(`branchId`, `id`);

-- AddForeignKey
ALTER TABLE `Branch` ADD CONSTRAINT `Branch_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Ticket` ADD CONSTRAINT `Ticket_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Ticket` ADD CONSTRAINT `Ticket_branchId_customerId_fkey` FOREIGN KEY (`branchId`, `customerId`) REFERENCES `Customer`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Ticket` ADD CONSTRAINT `Ticket_branchId_contractId_fkey` FOREIGN KEY (`branchId`, `contractId`) REFERENCES `Contract`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `TicketHistory` ADD CONSTRAINT `TicketHistory_ticketId_fkey` FOREIGN KEY (`ticketId`) REFERENCES `Ticket`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `CallPlan` ADD CONSTRAINT `CallPlan_branchId_ticketId_fkey` FOREIGN KEY (`branchId`, `ticketId`) REFERENCES `Ticket`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `CallPlan` ADD CONSTRAINT `CallPlan_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Visit` ADD CONSTRAINT `Visit_branchId_ticketId_fkey` FOREIGN KEY (`branchId`, `ticketId`) REFERENCES `Ticket`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Visit` ADD CONSTRAINT `Visit_branchId_ticketId_blockerId_fkey` FOREIGN KEY (`branchId`, `ticketId`, `blockerId`) REFERENCES `Blocker`(`branchId`, `ticketId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Visit` ADD CONSTRAINT `Visit_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Blocker` ADD CONSTRAINT `Blocker_branchId_ticketId_fkey` FOREIGN KEY (`branchId`, `ticketId`) REFERENCES `Ticket`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Blocker` ADD CONSTRAINT `Blocker_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Attachment` ADD CONSTRAINT `Attachment_branchId_ticketId_fkey` FOREIGN KEY (`branchId`, `ticketId`) REFERENCES `Ticket`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Attachment` ADD CONSTRAINT `Attachment_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Feedback` ADD CONSTRAINT `Feedback_branchId_ticketId_fkey` FOREIGN KEY (`branchId`, `ticketId`) REFERENCES `Ticket`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Feedback` ADD CONSTRAINT `Feedback_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ImportRecord` ADD CONSTRAINT `ImportRecord_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `BackgroundJob` ADD CONSTRAINT `BackgroundJob_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Customer` ADD CONSTRAINT `Customer_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Contact` ADD CONSTRAINT `Contact_branchId_customerId_fkey` FOREIGN KEY (`branchId`, `customerId`) REFERENCES `Customer`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Site` ADD CONSTRAINT `Site_branchId_customerId_fkey` FOREIGN KEY (`branchId`, `customerId`) REFERENCES `Customer`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Asset` ADD CONSTRAINT `Asset_siteId_fkey` FOREIGN KEY (`siteId`) REFERENCES `Site`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Contract` ADD CONSTRAINT `Contract_branchId_customerId_fkey` FOREIGN KEY (`branchId`, `customerId`) REFERENCES `Customer`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Contract` ADD CONSTRAINT `Contract_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Engineer` ADD CONSTRAINT `Engineer_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `PlanAssignment` ADD CONSTRAINT `PlanAssignment_branchId_planId_fkey` FOREIGN KEY (`branchId`, `planId`) REFERENCES `CallPlan`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `PlanAssignment` ADD CONSTRAINT `PlanAssignment_branchId_engineerId_fkey` FOREIGN KEY (`branchId`, `engineerId`) REFERENCES `Engineer`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `PlanAssignment` ADD CONSTRAINT `PlanAssignment_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `WorkOrder` ADD CONSTRAINT `WorkOrder_branchId_ticketId_fkey` FOREIGN KEY (`branchId`, `ticketId`) REFERENCES `Ticket`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `WorkOrder` ADD CONSTRAINT `WorkOrder_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ServiceAppointment` ADD CONSTRAINT `ServiceAppointment_branchId_workOrderId_fkey` FOREIGN KEY (`branchId`, `workOrderId`) REFERENCES `WorkOrder`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ServiceAppointment` ADD CONSTRAINT `ServiceAppointment_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `DiagnosticResponse` ADD CONSTRAINT `DiagnosticResponse_ticketId_fkey` FOREIGN KEY (`ticketId`) REFERENCES `Ticket`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `RolePermission` ADD CONSTRAINT `RolePermission_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `Role`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `RolePermission` ADD CONSTRAINT `RolePermission_permissionId_fkey` FOREIGN KEY (`permissionId`) REFERENCES `Permission`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `BranchGrant` ADD CONSTRAINT `BranchGrant_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `BranchGrant` ADD CONSTRAINT `BranchGrant_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `BranchGrant` ADD CONSTRAINT `BranchGrant_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `Role`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `AuditEvent` ADD CONSTRAINT `AuditEvent_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ExternalMapping` ADD CONSTRAINT `ExternalMapping_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ExternalMapping` ADD CONSTRAINT `ExternalMapping_branchId_customerId_fkey` FOREIGN KEY (`branchId`, `customerId`) REFERENCES `Customer`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ExternalMapping` ADD CONSTRAINT `ExternalMapping_branchId_contactId_fkey` FOREIGN KEY (`branchId`, `contactId`) REFERENCES `Contact`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ExternalMapping` ADD CONSTRAINT `ExternalMapping_branchId_siteId_fkey` FOREIGN KEY (`branchId`, `siteId`) REFERENCES `Site`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ExternalMapping` ADD CONSTRAINT `ExternalMapping_branchId_engineerId_fkey` FOREIGN KEY (`branchId`, `engineerId`) REFERENCES `Engineer`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ExternalMapping` ADD CONSTRAINT `ExternalMapping_branchId_ticketId_fkey` FOREIGN KEY (`branchId`, `ticketId`) REFERENCES `Ticket`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ExternalMapping` ADD CONSTRAINT `ExternalMapping_branchId_workOrderId_fkey` FOREIGN KEY (`branchId`, `workOrderId`) REFERENCES `WorkOrder`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ExternalMapping` ADD CONSTRAINT `ExternalMapping_branchId_appointmentId_fkey` FOREIGN KEY (`branchId`, `appointmentId`) REFERENCES `ServiceAppointment`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `IntegrationEvent` ADD CONSTRAINT `IntegrationEvent_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `SyncState` ADD CONSTRAINT `SyncState_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `SyncState` ADD CONSTRAINT `SyncState_branchId_stream_publishedVersion_fkey` FOREIGN KEY (`branchId`, `stream`, `publishedVersion`) REFERENCES `CacheSnapshot`(`branchId`, `stream`, `version`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `BranchSetting` ADD CONSTRAINT `BranchSetting_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `DeletedTicket` ADD CONSTRAINT `DeletedTicket_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `FsmFeedback` ADD CONSTRAINT `FsmFeedback_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `FsmFeedback` ADD CONSTRAINT `FsmFeedback_branchId_ticketId_fkey` FOREIGN KEY (`branchId`, `ticketId`) REFERENCES `Ticket`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `AppointmentTechnician` ADD CONSTRAINT `AppointmentTechnician_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `AppointmentTechnician` ADD CONSTRAINT `AppointmentTechnician_branchId_appointmentId_fkey` FOREIGN KEY (`branchId`, `appointmentId`) REFERENCES `ServiceAppointment`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `AppointmentTechnician` ADD CONSTRAINT `AppointmentTechnician_branchId_engineerId_fkey` FOREIGN KEY (`branchId`, `engineerId`) REFERENCES `Engineer`(`branchId`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `CacheSnapshot` ADD CONSTRAINT `CacheSnapshot_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
