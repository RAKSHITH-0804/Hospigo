Title: Pharmacy P13: offers and ad-hoc discounts

## What this is

Offers module (percent or amount, dated, all items or chosen medicines or forms, automatic or coupon, limits) and ad-hoc discounts that need their own permission and a reason (no fixed percentage). One offer per bill; GST is worked out after the discount (setting, default on; manager to confirm).

## What changes

- Migration `20261208130000_pharmacy_offers`: offers, targets, redemptions (append-only); `allow_offer_stacking` setting.
- API: `/pharmacy/offers` (create, change, switch off); `couponCode`, per-line `discountPaise` and `billDiscount` on quote and sale.
- Limits are counted under a lock on the offer, so two bills cannot take the last use.

## Who may do it

`offers.manage`, `offers.apply`, `sales.discount` (admin only).

## How it was tested

API spec `pharmacy-discounts.endpoints.spec.ts`.

## Rules kept

- Money is integer paise; posted money is never edited or deleted (a mistake is a reversal entry).
- Every new tenant table has forced row level security; nothing is deleted, only switched off.
- No hospital name, size or colour is hardcoded; the words live in settings.
- Built as a local branch, not pushed. Merge in order P8 to P19.
