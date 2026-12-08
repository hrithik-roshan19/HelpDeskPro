-- Add Ticket.diagnostics raw legacy column and drop redundant single-column FK indexes left over from 0001_foundation

-- DropIndex
DROP INDEX `Asset_siteId_fkey` ON `Asset`;

-- DropIndex
DROP INDEX `Attachment_ticketId_fkey` ON `Attachment`;

-- DropIndex
DROP INDEX `CallPlan_ticketId_fkey` ON `CallPlan`;

-- DropIndex
DROP INDEX `Contact_customerId_fkey` ON `Contact`;

-- DropIndex
DROP INDEX `Contract_customerId_fkey` ON `Contract`;

-- DropIndex
DROP INDEX `Feedback_ticketId_fkey` ON `Feedback`;

-- DropIndex
DROP INDEX `PlanAssignment_engineerId_fkey` ON `PlanAssignment`;

-- DropIndex
DROP INDEX `ServiceAppointment_workOrderId_fkey` ON `ServiceAppointment`;

-- DropIndex
DROP INDEX `Site_customerId_fkey` ON `Site`;

-- DropIndex
DROP INDEX `Ticket_customerId_fkey` ON `Ticket`;

-- DropIndex
DROP INDEX `Visit_blockerId_fkey` ON `Visit`;

-- DropIndex
DROP INDEX `WorkOrder_ticketId_fkey` ON `WorkOrder`;

-- AlterTable
ALTER TABLE `Ticket` ADD COLUMN `diagnostics` LONGTEXT NULL;
