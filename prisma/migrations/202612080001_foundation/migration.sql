-- CreateTable
CREATE TABLE `Tenant` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(64) NOT NULL,

    UNIQUE INDEX `Tenant_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `Branch` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `tenantId` BIGINT NOT NULL,
    `code` VARCHAR(64) NOT NULL,

    UNIQUE INDEX `Branch_tenantId_code_key`(`tenantId`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `Ticket` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `localId` VARCHAR(191) NOT NULL,
    `ticketNo` TEXT NULL,
    `branchId` BIGINT NULL,
    `summary` TEXT NULL,
    `localStatus` VARCHAR(128) NULL,
    `fsmStatus` VARCHAR(128) NULL,
    `createdAtUtc` DATETIME(3) NULL,
    `customerId` BIGINT NULL,

    UNIQUE INDEX `Ticket_localId_key`(`localId`),
    INDEX `Ticket_branchId_localStatus_createdAtUtc_idx`(`branchId`, `localStatus`, `createdAtUtc`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `TicketHistory` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ticketId` BIGINT NOT NULL,
    `kind` VARCHAR(64) NOT NULL,
    `atUtc` DATETIME(3) NOT NULL,

    INDEX `TicketHistory_ticketId_atUtc_idx`(`ticketId`, `atUtc`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `CallPlan` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ticketId` BIGINT NULL,
    `planDate` DATE NOT NULL,
    `summary` TEXT NOT NULL,

    INDEX `CallPlan_planDate_id_idx`(`planDate`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `Visit` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ticketId` BIGINT NOT NULL,
    `number` INTEGER NOT NULL,
    `outcome` VARCHAR(128) NOT NULL,
    `date` DATE NOT NULL,
    `blockerId` BIGINT NULL,

    INDEX `Visit_ticketId_number_idx`(`ticketId`, `number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `Blocker` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ticketId` BIGINT NOT NULL,
    `reason` VARCHAR(128) NOT NULL,
    `status` VARCHAR(128) NOT NULL,

    INDEX `Blocker_ticketId_status_idx`(`ticketId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `Attachment` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ticketId` BIGINT NULL,
    `batchId` VARCHAR(191) NOT NULL,
    `storedName` TEXT NOT NULL,

    INDEX `Attachment_batchId_idx`(`batchId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `Feedback` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ticketId` BIGINT NOT NULL,
    `tokenHash` BINARY(32) NOT NULL,
    `expiresAtUtc` DATETIME(3) NOT NULL,
    `submittedAtUtc` DATETIME(3) NULL,

    UNIQUE INDEX `Feedback_tokenHash_key`(`tokenHash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `ImportRecord` (
    `source` VARCHAR(64) NOT NULL,
    `tableName` VARCHAR(64) NOT NULL,
    `sourceId` VARCHAR(191) NOT NULL,
    `recordHash` BINARY(32) NOT NULL,
    `importedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`source`, `tableName`, `sourceId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `BackgroundJob` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `idempotencyKey` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(64) NOT NULL,
    `status` VARCHAR(32) NOT NULL,
    `scheduledAtUtc` DATETIME(3) NOT NULL,
    `leaseUntilUtc` DATETIME(3) NULL,
    `leaseOwner` VARCHAR(191) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `finishedAtUtc` DATETIME(3) NULL,

    UNIQUE INDEX `BackgroundJob_idempotencyKey_key`(`idempotencyKey`),
    INDEX `BackgroundJob_status_scheduledAtUtc_idx`(`status`, `scheduledAtUtc`),
    INDEX `BackgroundJob_status_leaseUntilUtc_idx`(`status`, `leaseUntilUtc`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `Customer` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `branchId` BIGINT NOT NULL,
    `name` TEXT NOT NULL,

    INDEX `Customer_branchId_idx`(`branchId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `Contact` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `customerId` BIGINT NOT NULL,
    `name` TEXT NULL,
    `phone` VARCHAR(128) NULL,
    `email` TEXT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `Site` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `customerId` BIGINT NOT NULL,
    `address` TEXT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `Asset` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `siteId` BIGINT NOT NULL,
    `label` TEXT NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `Contract` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `customerId` BIGINT NOT NULL,
    `kind` VARCHAR(32) NOT NULL,
    `startDate` DATE NULL,
    `endDate` DATE NULL,
    `status` VARCHAR(64) NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `Engineer` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `branchId` BIGINT NOT NULL,
    `displayName` TEXT NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `PlanAssignment` (
    `planId` BIGINT NOT NULL,
    `engineerId` BIGINT NOT NULL,

    PRIMARY KEY (`planId`, `engineerId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `WorkOrder` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ticketId` BIGINT NOT NULL,
    `status` VARCHAR(128) NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `ServiceAppointment` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `workOrderId` BIGINT NOT NULL,
    `startUtc` DATETIME(3) NULL,
    `endUtc` DATETIME(3) NULL,
    `status` VARCHAR(128) NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `DiagnosticResponse` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `ticketId` BIGINT NOT NULL,
    `position` INTEGER NOT NULL,
    `question` TEXT NOT NULL,
    `answer` TEXT NULL,

    UNIQUE INDEX `DiagnosticResponse_ticketId_position_key`(`ticketId`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `User` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `login` VARCHAR(191) NOT NULL,
    `passwordHash` VARCHAR(255) NOT NULL,
    `disabled` BOOLEAN NOT NULL DEFAULT true,

    UNIQUE INDEX `User_login_key`(`login`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `Role` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(64) NOT NULL,

    UNIQUE INDEX `Role_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `Permission` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(128) NOT NULL,

    UNIQUE INDEX `Permission_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `RolePermission` (
    `permissionId` BIGINT NOT NULL,
    `roleId` BIGINT NOT NULL,

    PRIMARY KEY (`roleId`, `permissionId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `BranchGrant` (
    `branchId` BIGINT NOT NULL,
    `userId` BIGINT NOT NULL,
    `roleId` BIGINT NOT NULL,

    PRIMARY KEY (`branchId`, `userId`, `roleId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `AuditEvent` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `branchId` BIGINT NOT NULL,
    `action` VARCHAR(128) NOT NULL,
    `actorRef` VARCHAR(191) NULL,
    `subjectRef` VARCHAR(191) NOT NULL,
    `occurredAt` DATETIME(3) NOT NULL,

    INDEX `AuditEvent_branchId_occurredAt_idx`(`branchId`, `occurredAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `ExternalMapping` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `branchId` BIGINT NOT NULL,
    `provider` VARCHAR(64) NOT NULL,
    `moduleName` VARCHAR(64) NOT NULL,
    `externalId` VARCHAR(191) NOT NULL,
    `entityKey` VARCHAR(191) NOT NULL,

    UNIQUE INDEX `ExternalMapping_branchId_provider_moduleName_externalId_key`(`branchId`, `provider`, `moduleName`, `externalId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `IntegrationEvent` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `branchId` BIGINT NOT NULL,
    `provider` VARCHAR(64) NOT NULL,
    `idempotencyKey` VARCHAR(191) NOT NULL,
    `status` VARCHAR(64) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `IntegrationEvent_branchId_provider_idempotencyKey_key`(`branchId`, `provider`, `idempotencyKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `SyncState` (
    `branchId` BIGINT NOT NULL,
    `stream` VARCHAR(128) NOT NULL,
    `publishedVersion` VARCHAR(191) NULL,
    `lastSuccessUtc` DATETIME(3) NULL,

    PRIMARY KEY (`branchId`, `stream`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `BranchSetting` (
    `branchId` BIGINT NOT NULL,
    `name` VARCHAR(128) NOT NULL,
    `value` JSON NOT NULL,

    PRIMARY KEY (`branchId`, `name`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- AddForeignKey
ALTER TABLE `Branch` ADD CONSTRAINT `Branch_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `Tenant`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Ticket` ADD CONSTRAINT `Ticket_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Ticket` ADD CONSTRAINT `Ticket_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `Customer`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TicketHistory` ADD CONSTRAINT `TicketHistory_ticketId_fkey` FOREIGN KEY (`ticketId`) REFERENCES `Ticket`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CallPlan` ADD CONSTRAINT `CallPlan_ticketId_fkey` FOREIGN KEY (`ticketId`) REFERENCES `Ticket`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Visit` ADD CONSTRAINT `Visit_ticketId_fkey` FOREIGN KEY (`ticketId`) REFERENCES `Ticket`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Visit` ADD CONSTRAINT `Visit_blockerId_fkey` FOREIGN KEY (`blockerId`) REFERENCES `Blocker`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Blocker` ADD CONSTRAINT `Blocker_ticketId_fkey` FOREIGN KEY (`ticketId`) REFERENCES `Ticket`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Attachment` ADD CONSTRAINT `Attachment_ticketId_fkey` FOREIGN KEY (`ticketId`) REFERENCES `Ticket`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Feedback` ADD CONSTRAINT `Feedback_ticketId_fkey` FOREIGN KEY (`ticketId`) REFERENCES `Ticket`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Customer` ADD CONSTRAINT `Customer_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Contact` ADD CONSTRAINT `Contact_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `Customer`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Site` ADD CONSTRAINT `Site_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `Customer`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Asset` ADD CONSTRAINT `Asset_siteId_fkey` FOREIGN KEY (`siteId`) REFERENCES `Site`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Contract` ADD CONSTRAINT `Contract_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `Customer`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Engineer` ADD CONSTRAINT `Engineer_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PlanAssignment` ADD CONSTRAINT `PlanAssignment_planId_fkey` FOREIGN KEY (`planId`) REFERENCES `CallPlan`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PlanAssignment` ADD CONSTRAINT `PlanAssignment_engineerId_fkey` FOREIGN KEY (`engineerId`) REFERENCES `Engineer`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrder` ADD CONSTRAINT `WorkOrder_ticketId_fkey` FOREIGN KEY (`ticketId`) REFERENCES `Ticket`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceAppointment` ADD CONSTRAINT `ServiceAppointment_workOrderId_fkey` FOREIGN KEY (`workOrderId`) REFERENCES `WorkOrder`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DiagnosticResponse` ADD CONSTRAINT `DiagnosticResponse_ticketId_fkey` FOREIGN KEY (`ticketId`) REFERENCES `Ticket`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RolePermission` ADD CONSTRAINT `RolePermission_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `Role`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RolePermission` ADD CONSTRAINT `RolePermission_permissionId_fkey` FOREIGN KEY (`permissionId`) REFERENCES `Permission`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BranchGrant` ADD CONSTRAINT `BranchGrant_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BranchGrant` ADD CONSTRAINT `BranchGrant_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BranchGrant` ADD CONSTRAINT `BranchGrant_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `Role`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AuditEvent` ADD CONSTRAINT `AuditEvent_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ExternalMapping` ADD CONSTRAINT `ExternalMapping_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `IntegrationEvent` ADD CONSTRAINT `IntegrationEvent_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `SyncState` ADD CONSTRAINT `SyncState_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BranchSetting` ADD CONSTRAINT `BranchSetting_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
