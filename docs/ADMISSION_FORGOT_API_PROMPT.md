# Instructions for the admission/academy site project: extend `POST /api/crm/status` so the CRM bot can find a forgotten registration number

Paste everything below into the site's chat.

---

## Why

The CRM's WhatsApp/Messenger bot already calls `POST /api/crm/status` with `{ id, mobile }` (Bearer `CRM_API_KEY`). Customers often forget their registration number, and today the bot can only send them to the website's "রেজিস্ট্রেশন নম্বর ভুলে গেছেন?" button. We want the bot to do the same thing inside the chat: ask for mobile + birth date, and answer. The data stays on this site; the CRM must not receive or store anyone's birth dates or a list of numbers. So the check has to happen here, behind the existing API.

## What to change (extend the existing endpoint, do not add a new one)

`POST /api/crm/status` currently accepts `{ "id": "...", "mobile": "..." }`. Keep that exactly as it is (same behaviour, same response), and make it accept a second form:

```json
{ "mobile": "01711000001", "birth_date": "2014-05-12", "name": "optional" }
```
(no `id`). When `id` is absent and `birth_date` is present, this is a "forgot my registration number" lookup:

1. **First read the code behind the website's "forgot registration number" button and reuse its lookup and normalisation**, so the website and the API can never disagree. Do not write a second copy of the matching rules.
2. `mobile`: same accepted formats as today (01…, 8801…, +8801…, Bangla digits).
3. `birth_date`: ISO `YYYY-MM-DD` only (the bot already turns whatever the customer typed, Bangla or English, into ISO). Anything else → `400`.
4. Applicants only (registration numbers `SRI-…`). Student IDs (12 digits) are never looked up this way.
5. `name` (optional) is only sent after a previous answer said `multiple`. Use it only to choose between records that already matched mobile + birth date. Compare leniently: trim, collapse spaces, ignore case, normalise Unicode Bangla; a match if one contains the other is fine.

### Responses (HTTP 200)

- Exactly one applicant matches: the **same object `/status` returns today for that applicant** (stage, payment, kind, departments, …) **plus one new field** `"registration_no": "SRI-2241"`. This lets the bot show the number and the status from one call.
- More than one matches and no `name` was given: `{ "found": true, "multiple": true }` (no numbers, names or counts).
- Nothing matches (wrong date, unknown mobile, or `name` given but matches none, or still more than one after `name`): `{ "found": false }`. The body must be identical in every no-match case; never hint which part was wrong.

`registration_no` is returned **only** in this new form, never in the old `{id, mobile}` form. No other new fields. Never return the name, mobile, birth date or anything personal.

### Limits

This form is a guessing target (someone could try many birth dates for one mobile). Rate-limit it separately and more strictly than the old form, counting every attempt whether it matches or not: for example 5 attempts per mobile per hour and 30 per IP per hour → `429`. Existing codes stay: `401` bad/missing key, `503` key not configured, `429` rate limited, `400` malformed body.

### Tests to add

Both digit systems and phone formats; ISO-only date (other formats → 400); right mobile + wrong date → `found:false`; wrong mobile → identical `found:false`; unique match → status object + `registration_no`; two applicants on one mobile with the same birth date → `multiple`, then right name → status + number, wrong name → `found:false`; siblings (same mobile, different dates) each get their own number; the old `{id, mobile}` form unchanged and never contains `registration_no`; rate limit → 429; assert the response JSON of the new form contains no field except the existing status fields plus `registration_no`. Run the full existing test suite.

When finished, tell me the exact request and response shape you built, so the CRM side can be checked against it.
