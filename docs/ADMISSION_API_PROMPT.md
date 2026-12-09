# Prompt for the admission-site project (copy everything below the line into that project's Claude Code chat)

---

You are working on the Saimum Shilpigosthi admission and student portal (`academy.saimum.org`). It has an applicant status page (`/status-check`, where an applicant enters a registration number such as `SRI-2284` plus the mobile number used on the application) and a student portal (`/student-profile`, for regular students who have a 12-digit student ID). Tuition fees for regular students are tracked here as dues.

## Goal

Add a small, read-only, machine-to-machine HTTP API so that our separate CRM (a different project that answers students on WhatsApp) can ask: "is this phone number a student or applicant?" and "what is the status and payment situation of this applicant or student?". The CRM will call these endpoints from its server with a secret key. Nothing here is for browsers.

Please do the work in this order:
1. **Read the existing code first**: how `/status-check` looks up an applicant (registration number + mobile), how the six progress stages are computed, how the 200 taka registration fee "due" state is decided, how student tuition dues are stored, and how phone numbers are stored (format). Reuse the same lookup and stage logic so the API always agrees with what the website shows. Do not duplicate business rules in a second place that could drift.
2. If anything below conflicts with how the data really is stored, or you must guess something, **stop and ask me** rather than inventing it.
3. Do not change any existing page's behaviour. Do not deploy. Do not run anything against production data.

## Endpoints

All under `/api/crm/`, JSON only, HTTPS only in production.

### 1. `GET /api/crm/lookup?mobile=<number>`
Used first, when a WhatsApp message arrives, to learn who the sender is. Accept `8801XXXXXXXXX`, `01XXXXXXXXX`, `+8801XXXXXXXXX` and Bangla digits; normalize to one canonical form for matching.

Response `200`:
```json
{ "matches": [ { "kind": "applicant", "department": "সংগীত", "ref_hint": "SRI-22••" } ] }
```
- `kind` is `"applicant"` or `"student"`.
- `department` is the department name as shown on the site (সংগীত, আবৃত্তি, ক্বিরাত, অভিনয়), or `null` if not set.
- `ref_hint` is a **partial** identifier only (last 2 characters masked for registration numbers, only the last 4 digits for a 12-digit student ID). Never return the full registration number or student ID here.
- Return at most 5 matches; `{ "matches": [] }` when nothing matches. A parent may have several children, so several matches is normal.
- Never return names, addresses, parents' details, photos, emails, or the full mobile number.

### 2. `POST /api/crm/status`
Body: `{ "id": "SRI-2284", "mobile": "01886530672" }` where `id` is either an applicant registration number (case-insensitive, accept `sri-2284`) or a 12-digit student ID (accept Bangla digits and stray spaces). `mobile` is the mobile number given at application/admission time (same matching rule as the website's status page: both must match).

Response `200` when found and mobile matches, for an applicant:
```json
{
  "found": true,
  "kind": "applicant",
  "department": "সংগীত",
  "stage": "primary_selection",
  "stage_label": "প্রাথমিক বাছাই",
  "stage_state": "pending",
  "payment": { "status": "due", "amount_due": 200 },
  "next_step": "প্রাথমিক বাছাইয়ের ফলাফলের জন্য অপেক্ষা করুন"
}
```
- `stage` is one of: `application_submitted`, `primary_selection`, `workshop`, `final_exam`, `merit_offer`, `regular_admission` (the six steps shown on the website's progress bar, in that order). `stage_label` is the Bangla label exactly as the website shows it.
- `stage_state` is `pending`, `completed` or `rejected`, whatever the website distinguishes. Add other values only if the site really has them, and tell me.
- `payment.status` is `paid` or `due`; `amount_due` is a whole number of taka (0 when paid).
- `next_step` is a short Bangla sentence derived from the stage (use the site's own wording if it has any).

For a regular student:
```json
{
  "found": true,
  "kind": "student",
  "department": "সংগীত",
  "dues": { "months": 2, "amount": 2400, "months_label": "অক্টোবর, নভেম্বর" }
}
```
- `months` is the number of tuition months currently unpaid, `amount` the total unpaid tuition in whole taka, `months_label` the unpaid month names (Bangla) if the data has them, otherwise omit the field.
- If nothing is due: `{ "months": 0, "amount": 0 }`.

Not found, wrong mobile, or malformed input: always the same response so it cannot be used to guess valid IDs: status `200` with `{ "found": false }`. Do not say which part was wrong. (Use `400` only for a request that is not valid JSON or is missing fields entirely, and `401` for a bad key.)

## Security requirements (important)

- **Authentication**: `Authorization: Bearer <key>`. Keep the key in an environment variable (e.g. `CRM_API_KEY`), compare in constant time, never log it, never return it. If the variable is unset the endpoints must respond `503` (not open). Provide a short note on how I generate a long random key and set it.
- **Read-only**: these endpoints must not write, update, send SMS/email, or trigger anything. No admin or other routes under `/api/crm/`.
- **Minimal data**: return only the fields above. Nothing else, ever, even if it is convenient.
- **Rate limiting**: per key and per mobile number, e.g. 10 requests per minute per mobile on `/status`, 30 per minute overall per key; return `429` with `Retry-After`. Count failed (`found: false`) attempts toward the limit so IDs cannot be enumerated.
- **Logging**: log time, endpoint, result (`found` true/false), and masked identifiers only (last 4 characters). Never log full mobile numbers, IDs, or the key.
- **No caching** headers that allow shared caches (`Cache-Control: no-store`).
- **Constant-ish timing**: do not let "ID exists, wrong mobile" be distinguishable from "ID does not exist" by response content or by an obviously different path.
- Validate input strictly (zod or equivalent), cap body size, ignore unknown fields.
- Add CORS **none** (server-to-server only).

## Tests

Write automated tests for: both digit systems and phone formats; case-insensitive registration numbers; right ID + wrong mobile → `found:false`; unknown ID → `found:false` with an identical body; masking in `lookup`; multiple matches for one mobile; every stage value; paid vs due; student with dues and without; missing/wrong key → `401`; key unset → `503`; rate limit → `429`; no sensitive field ever present in any response (assert on the full JSON). Run the existing test suite and show that nothing else broke.

## What to give me back

A short report (Bangla is fine) with: the exact URLs, one real-shaped example response per case (with fake data), how to set the key, any place where the data did not match what I described above (and what you chose), and anything you want me to decide. Do not include real student data in the report or in tests.
