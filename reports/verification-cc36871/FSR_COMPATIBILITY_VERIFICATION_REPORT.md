# Custom report compatibility

The synthetic ticket assignment test asserts My Jobs, eligible calls, reassignment and loss of access. It creates a report through POST /api/service-reports/from-call/:callId after browser assignment and requires a second request to return the same report ID. A different engineer receives 403.

fieldServiceReport.pg.test.ts separately covers draft changes, photos, customer signature invalidation, review, correction, approval, PDF and access history. unifiedEmployeeAndPdf.pg.test.ts exercises short, detailed, Hindi, multi-visit and chargeable PDF generation. Only synthetic output belongs in this evidence set. No stored signed development report was regenerated.

[Six generated PDF samples](pdf/) were checked for PDF headers and end markers. The samples include [Hindi](pdf/sample-fsr-hindi.pdf), [multi-visit](pdf/sample-fsr-multi-visit.pdf) and [chargeable](pdf/sample-fsr-chargeable.pdf).
