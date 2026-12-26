# Instructions for coding agents

The working rules of this repository are in `CLAUDE.md`; read it first.

## UI design system (permanent)

Guide: `docs/design-system/` (read before any UI work). All future modules, including IPD Phases 5, 6 and 8, must use this design system.

Hospigo uses the approved Hospigo design system v1.0 and the checked-in design guide as the only visual standard. Every new, modified, missed or currently unfinished frontend route, component, modal, drawer, wizard step, tab, print or state must use the same centralized semantic theme tokens, enterprise navy shell, page header, responsive layout, fields/tables/status and contextual interaction patterns. Both light and dark mode, touch/tablet and pen where applicable, responsive no-horizontal-scroll, real authorized tenant/branch scope and accessibility are mandatory. Never use the static reference's demo data, fake authentication/OTP, role mocks, fake API transactions, catalog or business logic. Implement using live source contracts; do not change APIs or relax access solely to match a prototype. Do not mix old UI, independent page styles, competing libraries, alternative color systems, or create unnecessary pages. Preserve existing routes and behaviors. Before merge, record inventory coverage, run lint/typecheck/build plus functional and visual regression tests, validate long/empty/error/loading/disabled data, and verify permission/module/tenant isolation and mobile/tablet interactions. If a product rule conflicts with actual authorization or clinical/financial contracts, document and obtain explicit approval for a separately tested change rather than silently broadening access. Keep the design guide and screen inventory current as development progresses.
