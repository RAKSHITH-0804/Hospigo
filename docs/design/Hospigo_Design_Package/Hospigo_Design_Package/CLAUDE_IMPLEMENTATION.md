# Hospigo UI/UX refactoring — implementation brief

Use the seven PNGs and Hospigo.html as visual and interaction references, not replacement application source. OPD is already implemented. Audit the actual repository before editing. Preserve routes, API contracts, schemas, authentication, tenant/branch isolation, permissions, clinical workflows, payment and refund semantics, printing and tests. Do not introduce mock data or demo role selection into production. Do not start new modules until UI regression review is complete.

## Design tokens
Navigation #101C32; primary #2458DB; background #F5F7FA; surface #FFFFFF; text #18243A; muted #65748B; border #DFE5ED. Semantic success, warning and danger must include text, not colour alone. Use Inter if already available locally, otherwise system sans (the prototype uses system sans). Body 14px, page heading 28–30px, section 17–18px, labels 12–14px. Spacing scale 4/8/12/16/24/32; controls 7–8px radius, panels 12px. Consistent outline icons from existing library; the cross mark is provisional. Use subtle 150–200ms transitions and reduced-motion support. Aim for WCAG 2.2 AA, visible focus, labelled controls, keyboard navigation and appropriate touch targets.

## Seven reference pages
1. Modules: retain branch matrix, bulk controls, enabled count and explicit save/discard. Preserve unsaved edits and warn on navigation. Confirm destructive module changes and show dependencies. Server-side authorization and audit remain mandatory.
2. Onboarding success: step progress, completion summary, one-time credentials, branch codes, next steps. Never persist plaintext passwords or expose them in logs. Keep the existing HQ destination routes (the prototype's dashboard link is illustrative only).
3. Branches: searchable cards, status, access code, module summary, edit and regenerate actions. Add table view for large branch counts if useful. Preserve existing branch permissions, validation and code rotation semantics.
4. Sign-in: split brand/form layout; single column on mobile. Existing branch code + login ID/email + password. Real backend resolves roles; never allow users to select their own role. Preserve password reset and error flows. No new unauthenticated tenant disclosures.
5. Reception: compact desktop queue table, separate visit/payment statuses, filters, search, registration and contextual payment actions. Preserve existing patient registration fields, token rules, refund request, print and test billing. Mobile: use accessible horizontal table scrolling or equivalent cards. No receptionist clinical completion actions.
6. Doctor: persistent patient context, vitals, history, symptoms, diagnosis, medicine rows, tests, advice, follow-up, sticky save/review controls. Keep all existing clinical fields, validation, permissions, order routing and print templates. Confirm before finalizing. Use existing draft mechanism; do not silently change clinical record persistence. Distinguish unknown allergies from no known allergies.
7. Admin: period/branch controls, KPI cards, activity chart, refund approval centre, doctor breakdown. Use actual backend metrics, correct aggregation and date ranges. Approval/rejection must preserve existing policy, audit and financial reconciliation.

## Apply across the whole implemented application
Inventory all pages and states, including registration, patient profile/history, doctor queue, tests to bill, collections, approvals, staff, fees, prices, reports, print settings, onboarding steps and existing dialogs. Refactor shared shell, role-aware navigation, page headers, buttons, inputs, tables, status badges, cards, drawers, modals, notifications, charts, loading/empty/error states and print layouts. Keep navigation labels and features that exist in the repository even if absent in the seven screenshots. Use current dependencies first; propose new dependencies separately. Do not copy prototype inline JavaScript or demo state into production.

## Delivery gates
- First provide route inventory, existing components, proposed changes and any functional risks.
- Establish shared tokens/components, then migrate HQ, authentication, reception, doctor and admin incrementally.
- Test at desktop 1440/1280, tablet 768 and mobile 390px. Verify keyboard, focus restoration, modal trapping, contrast, long labels, empty/error/loading states and reduced motion.
- Run existing unit/integration/E2E tests and add UI regression coverage for branch isolation, role permissions, registration, payment, consultation, tests billing, refund and print flows.
- Report changed files, screenshots, test results and unresolved blockers. Do not claim production readiness based on the prototype.

## Prototype limitations
Self-contained HTML with inline CSS/JS, no CDN. Seven reference screens only. Preview selector, sample credentials, payments, approvals and branch edits are local simulations; state resets on reload. Some navigation links explicitly indicate reference-only routes. Printing uses browser print, not clinical document templates. No actual authentication, persistence, real-time integration or clinical submission. iOS file preview may suppress JavaScript; use a browser or serve the HTML as a static page. PNGs are browser captures of the same HTML to keep visuals consistent.
