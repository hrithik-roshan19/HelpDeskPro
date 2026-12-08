# PHP to Express compatibility map

All 38 literal registered paths below map one-to-one to the same public path on the target. The two home aliases and feedback form serve React views; CSV and attachments keep their non-JSON content types. **No Express equivalent is implemented yet.** Line numbers refer to the original router.php. Keys and status codes below are literal references in the dispatch block; delegated validators and response shaping also apply (do not treat these lists as exhaustive schemas). Unset method guards on several legacy write paths must not become unauthenticated GET mutations in the target.

| Public path (legacy → target) | Router line | Delegated files | Query keys | JSON keys in router | Explicit status codes |
|---|---:|---|---|---|---|
| `/` | 11 | — | — | — | 500 |
| `/index.php` | 11 | — | — | — | 500 |
| `/submit_ticket.php` | 27 | submit_ticket.php | — | — | — |
| `/tickets.json` | 32 | db.php, ticket_status.php, status_sync.php, visits.php | view, limit | — | 500 |
| `/feedback` | 83 | — | — | — | 500 |
| `/feedback-data.json` | 96 | feedback.php | t | — | 500 |
| `/feedback-submit` | 108 | feedback.php | — | t | 405, 400, 500 |
| `/feedback.json` | 139 | feedback.php | — | local_id | 500 |
| `/fsm-feedback.json` | 163 | fsm_feedback.php | — | — | 500 |
| `/feedback-record` | 185 | feedback.php | — | local_id, recorded_by | 400, 500 |
| `/ticket-status` | 209 | ticket_status.php | — | local_id, status, note, by | 500, 400 |
| `/ticket-delete` | 244 | delete.php | — | also_fsm, local_ids, local_id | 405, 400, 500 |
| `/today.json` | 276 | today.php | date | — | 500 |
| `/export.csv` | 289 | export.php | type, from, to | — | 500 |
| `/sync-status.json` | 305 | status_sync.php | — | — | 500 |
| `/sync-status-state.json` | 318 | status_sync.php | — | — | — |
| `/duplicate-check.json` | 326 | status_sync.php | company_id, summary | — | 500 |
| `/charges.json` | 351 | charges.php | id | update_rates, rates, local_id, lines, extra | 500 |
| `/amc.json` | 400 | amc.php | report, company_id | delete_id | 500 |
| `/engineer-schedule.json` | 443 | assign.php | names, date | — | 500 |
| `/assign-engineer` | 462 | assign.php | — | — | 500 |
| `/plan-to-call` | 477 | planner.php, db.php, fsm_client.php, assign.php | — | plan_id, service_id | 400, 500 |
| `/planner.json` | 613 | planner.php, visits.php | date | delete_id, sent_date, engineer | 500 |
| `/agent-ignore` | 662 | import_agents.php | — | restore, name, email, fsm_user_id | 500 |
| `/import-agents.json` | 693 | import_agents.php | — | — | 500 |
| `/import-fsm.json` | 706 | import_fsm.php | — | remove, pages | 500 |
| `/visit-outcome` | 725 | visits.php | — | — | 400, 500 |
| `/pending-calls.json` | 745 | visits.php, blockers.php | — | — | 500 |
| `/create-in-fsm` | 764 | db.php, fsm_client.php, assign.php | — | local_id | 400, 500 |
| `/visits.json` | 859 | visits.php | — | — | 500 |
| `/blockers.json` | 884 | blockers.php | — | — | 500 |
| `/blocker-resolve` | 909 | blockers.php | — | id, note | 500 |
| `/upload` | 926 | attachments.php | — | — | 405, 500 |
| `/attachment` | 945 | attachments.php | id | — | 400, 500 |
| `/attachment-delete` | 962 | attachments.php | — | id, batch_id | — |
| `/fsm-data.json` | 974 | fsm_client.php | refresh | — | 500 |
| `/agents.json` | 987 | — | — | — | 400, 409, 405 |
| `/ticket-detail.json` | 1039 | db.php, attachments.php, blockers.php, visits.php, feedback.php, fsm_client.php, fsm_feedback.php | id | — | 500, 404 |

## Service inventory

Names below identify implementation entry points, including directly invokable PHP utilities. Administrative probes, OAuth bootstrap, importer and scheduler entry points are not public React routes. Do not expose PHP static-file fallback in Express.

- amc.php: dbDriver, ensureAmcTables, amcCountdown, amcStatuses, saveAmc, deleteAmc, listAmc, amcReport, amcForCompany, amcRenewalsDue
- assign.php: dbDriver, fsmUtcOffset, agentByName, fsmResourceMap, fsmWorkOrderForAppointment, fsmExistingAppointment, fsmRolloverStatusIsTerminal, fsmRolloverDateTimeForDate, fsmRolloverResponseFailed, fsmRescheduleWorkOrderAppointments, fsmBookAppointment, fsmAssignEngineer, assignEngineer, fsmEngineerSchedule, fsmDispatchAppointment
- attachments.php: dbDriver, attachDir, ensureAttachmentTable, kindFromMime, handleAttachmentUpload, linkAttachmentsToTicket, ticketAttachments, deleteAttachment, serveAttachment
- blockers.php: dbDriver, blockerReasons, blockerReasonLabel, blockerResponsibleParties, ensureBlockerTable, createBlocker, resolveBlocker, ticketBlockers, openBlockerLabelsByTicket, openBlockers, blockerStats, daysSince
- charges.php: ticketWorkOrderId, readCharges, saveCharges, updateServiceRate
- company_probe.php: call
- db.php: dbDriver, ticketDb, createSchema, importLegacyLog, insertTicket, updateTicketZoho, listTickets, getTicket, pendingSyncTickets, ticketRowToView, ticketRowToSummaryView, ticketRowToListView, updateTicketDetails
- delete.php: dbDriver, ensureDeletionLog, purgeTicketFiles, fsmWorkOrderAppointments, fsmDeleteRecord, fsmDeleteWorkOrder, deleteTicket, deleteTickets
- export.php: dbDriver, tableColumns, exportCsv
- feedback.php: dbDriver, ensureFeedbackTable, feedbackTokenFor, feedbackContext, submitFeedback, ticketFeedback, feedbackList, feedbackPending, feedbackStats, recordFeedbackByPhone
- fetch_fsm_ids.php: httpCall
- fsm_cache_refresh.php: 
- fsm_client.php: fsmLoadEnv, fsmEnv, fsmConfig, fsmConfigMissing, zohoHttpRequestRaw, zohoHttpRequestForm, zohoHttpRequestJson, fsmGet, fsmRecords, fsmPageHasMoreRecords, fsmFetchAllPages, fsmAddressText, fsmBuildMasterData, fsmDecodeMasterDataCache, fsmReadMasterDataCache, fsmMasterData, fsmNormalizePriority, fsmBuildDescription, fsmCreateWorkOrder, fsmFetchWorkOrderStatuses, fsmStatusIsClosed, fsmUpdateWorkOrderStatus, fsmServiceLookup, fsmServicePrice, fsmServiceUnit
- fsm_feedback.php: dbDriver, ensureFsmFeedbackTable, fsmAppointmentToWorkOrder, extractReportFeedback, syncFsmFeedback, ticketFsmFeedback, feedbackComparison, fsmFeedbackStats
- fsm_probe.php: call
- fsm_status_sync_task.php: 
- fsm_sync_diagnostics.php: fsmSyncDiagnostic
- get_refresh_token.php: 
- import_agents.php: fsmProfileNames, engineerProfilePatterns, agentsFile, ignoredAgentsFile, readIgnoredAgents, ignoreAgent, unignoreAgent, agentIsIgnored, readAgents, writeAgents, normaliseFsmUser, importFsmAgents
- import_fsm.php: dbDriver, importLookups, addressFromWorkOrder, serviceFromWorkOrder, importFsmWorkOrders, removeImportedTickets
- index.php: 
- planner.php: dbDriver, ensurePlannerTable, planEngineers, addPlanRow, deletePlanRow, markPlanSent, planForDate, planLoad, planRowById, linkPlanToTicket, plannerRolloverStatusIsTerminal, plannerRolloverState, writePlannerRolloverState, rolloverIncompletePlannerCalls
- planner_rollover.php: 
- resource_probe.php: 
- router.php: 
- status_sync.php: dbDriver, ensureStatusColumns, syncStatusesFromFsm, fsmStatusSyncState, writeFsmStatusSyncState, syncStatusesFromFsmLocked, fsmStatusToLocal, openTicketsForCompany, summarySimilarity
- submit_ticket.php: 
- ticket_status.php: dbDriver, ticketStatuses, ensureStatusFields, setTicketStatus, statusCounts
- today.php: dbDriver, slaHours, slaDueAt, todayDashboard
- today_fsm_cache.php: todayFsmSnapshotPath, todayFsmSnapshotIsAvailable, todayFsmSnapshotIsStale, todayFsmJobsForDate, persistTodayFsmSnapshot, readTodayFsmSnapshot, writeTodayFsmSnapshot, markTodayFsmSnapshotFailure
- users_probe.php: 
- visits.php: dbDriver, visitCost, ensureVisitTable, visitOutcomes, logVisit, ticketVisits, visitCounts, visitKpis, repeatWatchlist, recordVisitOutcome, ticketHasFeedback, pendingCalls, plannerBacklog
- wo_test.php: attempt, cleanup
- zoho_token_manager.php: __construct, getAccessToken, withAuthorizedZohoRequest, forceRefresh, isExpiring, refreshAccessToken, requestRefresh, withTokenLock, readStateFromHandle, persistState, getTokenRecordFromState, shouldRetryUnauthorized, isRetryableRefreshError, getRetryDelayMs
