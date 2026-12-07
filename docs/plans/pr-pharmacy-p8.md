Title: Pharmacy P8: business profile, number series and billing settings

## What this is

The pharmacy can be a separate business. Each branch (or the hospital as a default) gets its own legal name, address, GSTIN, one or more drug licences and its own bill, credit note and receipt number formats (financial year from the hospital setting). Rounding, GST on discount, print paper and text width are settings.

## What changes

- Migration `20261208090000_pharmacy_business_profile`: `pharmacy_business_profiles`, `pharmacy_drug_licences`, `pharmacy_number_counters`; four columns on `pharmacy_settings`.
- API: `GET/PUT /pharmacy/profile`, `POST /pharmacy/profile/number-preview`, `POST/PATCH ... /licences`, `GET/PUT /pharmacy/billing-settings`.
- All 13 new permission codes are defined here, once (`seeds/modules/pharmacy.ts`, `pharmacy-stock.config.ts`, web `pharmacy-permissions.ts`), and the two role templates are updated: the Pharmacist gets `sales.pricechange`, `offers.apply`, `credit.sell`, `credit.settle`, `returns.create`, `shift.use`; the Pharmacy Admin gets every code.
- Number counters are taken inside the sale transaction, so a failed sale never skips a number.

## Who may do it

Reading the profile needs `settings.write` or `sales.read`; changing it needs `settings.write`.

## How it was tested

API spec `pharmacy-billing-profile.endpoints.spec.ts` (permissions, branch override, hospital isolation, licences, format preview, settings); roles spec and isolation spec updated.

## Rules kept

- Money is integer paise; posted money is never edited or deleted (a mistake is a reversal entry).
- Every new tenant table has forced row level security; nothing is deleted, only switched off.
- No hospital name, size or colour is hardcoded; the words live in settings.
- Built as a local branch, not pushed. Merge in order P8 to P19.
