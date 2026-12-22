# Inpatient (IPD) decisions

## Phase 1: permissions, IP number, words, menu (23 Dec 2026, branch feature/ipd-p1-foundations)

- 20 `ipd.*` permission codes. Admin and Super Admin hold all of them; approval and set-up codes are in no other ready-made role and not on the floor list. `ipd.discharge` is not on the floor list either.
- IP number: series `IP_ADMISSION`, `2026/0409`. Reset never, 1 April or 1 January (default); locked once a number is given or a start number is set.

## Phase 2: wards, rooms, beds, rates (branch feature/ipd-p2-wards-beds)

- Everything is per hospital and branch. The branch comes from the sign-in token only.
- Room rates are append only (database triggers). A rate change is a new row from today or a later date; a date in the past is refused. Of two rows for one date the newest counts.
- Nothing is deleted. "Remove" sets `removed_at`, is refused once a patient has been there (`IpdOccupancy.hasHadPatient`), and frees the name.
- A category that is switched off takes no new ward. Wards already in it stay in use.
- IPD setup is its own screen under Inpatient (`/app/ipd/setup`), not a Settings section. IP numbers stay on the Bill numbers screen, which the setup screen links to.
- The hospital starter creates no wards or rooms. Only the development data (`dev:reset`) has an example set of 70 beds.
- The design folder held no IPD ward or admission screens (only sheets 41, 43 and 44), so the screens follow the written scope in the look of the existing pages.

### Not done

- No Excel export of wards or beds (none asked for).
- The bed board does not show patients; they arrive with admissions.
