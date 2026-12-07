Title: Pharmacy P17: moving the old software's lists in

## What this is

Medicines, suppliers and opening stock come in through the existing import batch engine (preview, approve, exceptions). New: a "How to fill" sheet in the downloadable templates, many more heading names understood (Item Code, Item Name, Mfg, HSN/SAC, Qty per Pack, GST ...), and a PDF, Word or old .xls is refused with its own reason telling the person to convert it to Excel first.

## What changes

- No migration. Changed behaviour on purpose: an old `.xls` used to answer NOT_XLSX, now OLD_OFFICE_NOT_SUPPORTED (one existing test updated).
- Web copy for the three new reasons in the two upload screens.

## Who may do it

As before (`masters.write`, `stock.import`).

## How it was tested

API spec `pharmacy-old-data-import.endpoints.spec.ts`; existing import specs green.

## Rules kept

- Money is integer paise; posted money is never edited or deleted (a mistake is a reversal entry).
- Every new tenant table has forced row level security; nothing is deleted, only switched off.
- No hospital name, size or colour is hardcoded; the words live in settings.
- Built as a local branch, not pushed. Merge in order P8 to P19.
