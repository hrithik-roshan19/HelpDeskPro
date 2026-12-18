# Code consolidation

Direct Create Call scheduling previously wrote the team, status, activity and notification separately from planner scheduling. It now delegates to scheduleInTransaction. The customer-facing form no longer presents a competing field engineer selector or a checkbox to create an early dispatch record. The older API inputs remain accepted for existing callers. Shared visitTerms maps stored coverage and quoted charges.

The in-progress modal was adapted into AssignEngineerView. Existing planner conversion, legacy ticket endpoints and historical adapters remain because the regression suite exercises them. No dependency or migration was removed. No old records were deleted.
