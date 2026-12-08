# Foundation schema relationships

Draft, not approved for import. ImportRecord and BackgroundJob have no parent FK. Composite keys, uniqueness and indexes are defined in the Prisma schema. Reports will be projections, not redundant copies of ticket facts.

```mermaid
erDiagram
  Tenant ||--o{ Branch : tenant
  Branch |o--o{ Ticket : branch
  Customer |o--o{ Ticket : customer
  Ticket ||--o{ TicketHistory : ticket
  Ticket |o--o{ CallPlan : ticket
  Ticket ||--o{ Visit : ticket
  Blocker |o--o{ Visit : blocker
  Ticket ||--o{ Blocker : ticket
  Ticket |o--o{ Attachment : ticket
  Ticket ||--o{ Feedback : ticket
  Branch ||--o{ Customer : branch
  Customer ||--o{ Contact : customer
  Customer ||--o{ Site : customer
  Site ||--o{ Asset : site
  Customer ||--o{ Contract : customer
  Branch ||--o{ Engineer : branch
  CallPlan ||--o{ PlanAssignment : plan
  Engineer ||--o{ PlanAssignment : engineer
  Ticket ||--o{ WorkOrder : ticket
  WorkOrder ||--o{ ServiceAppointment : workOrder
  Ticket ||--o{ DiagnosticResponse : ticket
  Role ||--o{ RolePermission : role
  Permission ||--o{ RolePermission : permission
  Branch ||--o{ BranchGrant : branch
  User ||--o{ BranchGrant : user
  Role ||--o{ BranchGrant : role
  Branch ||--o{ AuditEvent : branch
  Branch ||--o{ ExternalMapping : branch
  Branch ||--o{ IntegrationEvent : branch
  Branch ||--o{ SyncState : branch
  Branch ||--o{ BranchSetting : branch
  ImportRecord {
    string source PK
    string tableName PK
    string sourceId PK
  }
  BackgroundJob {
    bigint id PK
    string idempotencyKey UK
  }
```
