# Saimum CRM — Claude Code-এর জন্য প্রজেক্ট নির্দেশিকা

এই ফাইল Claude Code প্রতিটা সেশনের শুরুতে পড়ে। প্রজেক্টের সব মূল সিদ্ধান্ত আর নিয়ম এখানে আছে।
বিস্তারিত পরিকল্পনা: `docs/PLAN.md`। Meta API-র খুঁটিনাটি: `docs/META_NOTES.md`।

## ব্যবহারকারী ও যোগাযোগ

- মালিক: Saiful (Saimum Shilpigosthi, ঢাকা, বাংলাদেশ)। সময় অঞ্চল: Asia/Dhaka।
- **ব্যবহারকারীকে সবসময় বাংলা হরফে উত্তর দেবে** (Banglish নয়)। কোড, কমেন্ট, কমিট মেসেজ, ভেরিয়েবলের নাম ইংরেজিতে।
- বড় বা ফেরত-আনা-কঠিন কাজের আগে (ডাটাবেস মুছে ফেলা, আসল নম্বর/পেজ যুক্ত করা, production deploy) জিজ্ঞেস করবে।

## প্রজেক্ট কী

প্রতিষ্ঠানের নিজস্ব CRM সাইট। একটাই inbox থেকে দুই চ্যানেলের মেসেজের উত্তর:
1. **WhatsApp Business** — প্রতিষ্ঠানের বিদ্যমান WhatsApp Business App নম্বর, Meta-র **Coexistence** দিয়ে। নম্বর বদলাবে না, অ্যাপ থাকবে, কন্টাক্ট ও গ্রুপ অক্ষত থাকবে।
2. **Facebook Messenger** — প্রতিষ্ঠানের Facebook Page-গুলোর inbox (Saimum Shilpigosthi, Saimum KIDS ইত্যাদি)।

### প্রথম ভার্সনের (MVP) ফিচার — দুই চ্যানেলের জন্যই
- একটাই Inbox + WhatsApp Coexistence সিঙ্ক (echo, history, contacts)
- Keyword মেনু, স্বাগত মেসেজ, অফিস সময়ের বাইরে auto-reply (অফিস সময়: সকাল ১০টা–রাত ১০টা)
- Knowledge base থেকে বাংলায় উত্তর দেওয়া AI bot, না পারলে মানুষের হাতে হ্যান্ডঅফ
- কন্টাক্ট ট্যাগ + template broadcast (broadcast শুধু WhatsApp-এ)

## অবশ্য-পালনীয় নিয়ম

- **সব কোড শূন্য থেকে লেখা।** কোনো ওপেন-সোর্স CRM (যেমন wacrm) থেকে কোড কপি বা fork করা যাবে না, কোনো সংযোগও থাকবে না। লাইব্রেরি (npm প্যাকেজ) ব্যবহার করা যাবে।
- **আসল WhatsApp নম্বর বা আসল পেজ ডেভেলপমেন্টে যুক্ত করবে না।** ডেভেলপমেন্ট শুধু Meta-র টেস্ট নম্বর আর একটা টেস্ট পেজ দিয়ে।
- **আসল নম্বর কখনো Meta App-এর সাধারণ "Add phone number" বা `/register` দিয়ে যুক্ত করা যাবে না** — তাতে নম্বর Business App থেকে সরে যায়। শুধু Coexistence Embedded Signup।
- গোপন মান (টোকেন, App Secret, এনক্রিপশন key, DB পাসওয়ার্ড) শুধু `.env`-এ; কখনো git-এ নয়। ডাটাবেসে টোকেন AES-256-GCM দিয়ে এনক্রিপ্ট করে রাখবে।
- প্রতিটা webhook request-এ `X-Hub-Signature-256` (App Secret দিয়ে HMAC-SHA256) যাচাই করবে।
- Webhook দ্রুত 200 ফেরত দেবে; ভারী কাজ (AI উত্তর, history import) আলাদা job-এ।
- একই মেসেজ দুবার এলে (একই `wamid` / Messenger `mid`) বাদ দেবে — idempotent।

## টেক স্ট্যাক

- Next.js (App Router, TypeScript), Tailwind CSS
- PostgreSQL (লোকালে Docker, production-এ VPS-এ Docker Compose)
- ORM: **Drizzle** (`drizzle-orm` + `pg` + `drizzle-kit`; স্কিমা `src/db/schema.ts`, migration `drizzle/`)
- Background jobs: Postgres-ভিত্তিক queue (যেমন pg-boss) — আলাদা Redis এড়াতে
- Real-time inbox: Server-Sent Events বা WebSocket
- AI: OpenAI বা Anthropic API (env দিয়ে বাছাই)
- Hosting: Hostinger VPS (KVM 4, Ubuntu 24.04), ডোমেইন `crm.saimum.org`, HTTPS-এর জন্য Caddy বা Nginx
- লোকাল টেস্টে webhook-এর জন্য `cloudflared tunnel --url http://localhost:3000`

## Auth (ধাপ ২-এ সিদ্ধান্ত)

- নিজস্ব DB-ভিত্তিক session: cookie `session`-এ র‍্যান্ডম token (httpOnly, sameSite=lax, production-এ secure), `sessions` টেবিলে শুধু SHA-256 হ্যাশ। মেয়াদ ১৪ দিন, sliding।
- পাসওয়ার্ড: Node `crypto.scrypt` (N=2^17), ন্যূনতম ১০ অক্ষর। সাইন-আপ পেজ নেই; ইউজার বানাতে `npx tsx scripts/create-user.ts --email … --name "…" --role admin|agent` (পাসওয়ার্ড `CRM_USER_PASSWORD` env থেকে, না দিলে র‍্যান্ডম তৈরি হয়)।
- `src/proxy.ts` (Next 16-এ middleware-এর নতুন নাম) শুধু cookie আছে কি না দেখে; আসল যাচাই `requireUser()` / `requireRole()` (`src/core/auth/dal.ts`)। প্রতিটা Server Action ও API route-এ নিজে role চেক করবে।
- `cacheComponents` চালু: session পড়া কম্পোনেন্ট অবশ্যই `<Suspense>`-এর ভেতরে।
- `/api/webhooks/*` proxy-র বাইরে (সই দিয়ে যাচাই হবে)।
- **সার্চ ইঞ্জিন থেকে লুকানো (২০২৬-১২-০৮)**: `next.config.ts`-এর `headers()` সব URL-এ `X-Robots-Tag: noindex, nofollow, …` দেয়, আর root layout-এর `metadata.robots` noindex। robots.txt-এ crawl **বন্ধ করবে না**: বন্ধ করলে Google noindex দেখতে পায় না, পুরনো ফল থেকে যায়। robots.txt এখন Cloudflare-এর managed ফাইল, অ্যাপের নয়।
- লগইনে ব্যর্থ চেষ্টার সীমা (ইমেইল+IP প্রতি ১৫ মিনিটে ৫ বার), in-memory; একাধিক instance চালালে DB-তে সরাতে হবে।
- **আঙুলের ছাপ / passkey লগইন (২০২৬-১২-০৮, migration `0017`)**: WebAuthn, `@simplewebauthn/server` + `browser`। কোড `src/core/auth/passkeys.ts` (বিশুদ্ধ DB+যাচাই) ও `passkey-actions.ts`; টেবিল `passkeys` (শুধু public key) ও `auth_challenges` (এককালীন, ৫ মিনিট; ব্রাউজারে শুধু httpOnly cookie-তে র‍্যান্ডম id, DB-তে তার হ্যাশ)। rpID/origin `APP_URL` থেকে, তাই **`APP_URL` live-এ `https://crm.saimum.org` হতেই হবে**, নইলে passkey কাজ করবে না। ডিভাইস যোগ শুধু লগইন-করা মানুষ প্রোফাইল পাতা থেকে (সর্বোচ্চ ১০টি), user verification বাধ্যতামূলক, discoverable (ইমেইল লাগে না)। নিষ্ক্রিয় ইউজার ঢুকতে পারে না; অ্যাডমিন পাসওয়ার্ড রিসেট করলে সব passkey মোছে। ব্যর্থ চেষ্টা IP-প্রতি একই limiter-এ। `tests/passkeys.test.ts`-এ সফটওয়্যার authenticator দিয়ে আসল সই-যাচাই; **আসল ফোন/ল্যাপটপের আঙুলের ছাপে এখনো পরীক্ষা হয়নি।**

## আর্কিটেকচার — চ্যানেল-নিরপেক্ষ

Inbox, bot আর automation জানবে না মেসেজ কোন চ্যানেলের। চ্যানেলের সব নিয়ম শুধু adapter-এ।

```
src/
  channels/
    types.ts            # NormalizedMessage, ChannelAdapter interface
    whatsapp/           # webhook parser, sender, coexistence, echo/history sync
    messenger/          # webhook parser, sender (HUMAN_AGENT tag), page connect
  core/
    inbox/              # conversations, assignment, notes
    automation/         # welcome, keyword menu, office hours, bot pause on human reply
    ai/                 # knowledge base retrieval, answer, handoff
    contacts/           # contacts, identities, tags, merge
    broadcast/          # WhatsApp templates + broadcast
  app/api/webhooks/whatsapp/route.ts
  app/api/webhooks/messenger/route.ts
```

### ডাটাবেসের মূল টেবিল
- `channels` — প্রতিটা WhatsApp নম্বর ও প্রতিটা Facebook Page এক সারি (type, external ids, encrypted token, status)
- `contacts` + `contact_identities` — একজন মানুষ; WhatsApp নম্বর ও Facebook PSID আলাদা identity সারিতে
- `conversations`, `messages` — প্রতিটায় `channel_id`; messages-এ `source` (api / phone_app / page_inbox / history), `external_id` unique
- `users` (roles: admin, agent), `tags`, `contact_tags`, `templates`, `automations`, `knowledge_base`, `jobs`

## চ্যানেলের নিয়ম (সংক্ষেপে — বিস্তারিত docs/META_NOTES.md)

| বিষয় | WhatsApp | Messenger |
| --- | --- | --- |
| Bot উত্তর দিতে পারবে | শেষ গ্রাহক-মেসেজের ২৪ ঘণ্টার মধ্যে | ২৪ ঘণ্টার মধ্যে |
| ২৪ ঘণ্টার পরে | শুধু অনুমোদিত template | শুধু মানুষ, `HUMAN_AGENT` tag দিয়ে ৭ দিন পর্যন্ত |
| মানুষ ফোন/পেজ ইনবক্স থেকে উত্তর দিলে | `smb_message_echoes` আসে → bot থামাও | `message_echoes` আসে → bot থামাও |
| গ্রুপ | API-তে নেই, শুধু ফোনে | — |
| Broadcast | template দিয়ে | MVP-তে নেই |

## কাজের ক্রম (বর্তমান অবস্থা অনুযায়ী হালনাগাদ রাখো)

1. [x] প্রজেক্টের কাঠামো: Next.js + Tailwind, Docker-এ Postgres, ORM, migration (Docker Postgres 16-এ `db:migrate` চালিয়ে যাচাই করা, ২০২৬-১১-০৭)
2. [x] লগইন ও রোল (admin, agent) (আসল Docker Postgres-এ ব্রাউজারে লগইন যাচাই করা)
3. [x] চ্যানেল-ভিত্তিক ডাটাবেস স্কিমা (`src/db/schema/*`, migration `0000`–`0002` আসল Postgres-এ প্রয়োগ, ১৪টি টেবিল। `jobs` টেবিল pg-boss নিজে বানাবে, তাই এখানে নেই)
4. [x] Channel adapter interface + WhatsApp webhook/sender (কোড ও টেস্ট সম্পূর্ণ; Meta-র আসল টেস্ট নম্বরে end-to-end পরীক্ষা বাকি, কারণ Meta App ও cloudflared এখনো তৈরি নয়)
5. [x] Messenger webhook/sender (টেস্ট পেজ) (কোড ও টেস্ট সম্পূর্ণ; আসল টেস্ট পেজে end-to-end বাকি)
6. [x] Inbox UI (real-time, assign, notes, channel filter) (ব্রাউজারে আসল ডাটাবেসে যাচাই করা; আসল Meta টেস্ট নম্বরে end-to-end বাকি। WhatsApp-এ ২৪ ঘণ্টার পরে template পাঠানো ধাপ ১২-তে)
7. [x] WhatsApp Coexistence: Embedded Signup + echo + history + contact sync (কোড, টেস্ট ও সই-করা webhook দিয়ে Docker Postgres-এ যাচাই সম্পূর্ণ; আসল Meta App/নম্বরে Embedded Signup বাকি, `ALLOW_REAL_CHANNEL_CONNECT=false` দিয়ে বন্ধ রাখা। `/register` কোথাও নেই। history/contact sync Meta ডক থেকে বানানো fixture-এ পরীক্ষিত, আসল payload ধরা বাকি)
8. [x] Facebook Page সংযোগ (Facebook Login → page token → subscribe) (কোড, টেস্ট ও অ্যাডমিন UI সম্পূর্ণ; আসল Meta App/টেস্ট পেজে Facebook Login পরীক্ষা বাকি। Page token সার্ভারে এনক্রিপ্ট করে রাখা, ব্রাউজারে যায় না; আসল পেজ `ALLOW_REAL_CHANNEL_CONNECT` ছাড়া যুক্ত হয় না, "টেস্ট পেজ" টিক থাকলে হয়। Page token-এর মেয়াদ না-থাকা Meta ডকে যাচাই করিনি; `/me/accounts` ও token exchange আমার জানা Graph আচরণ অনুযায়ী লেখা)
9. [x] Automation ইঞ্জিন (welcome, keyword menu, office hours, human-reply pause) (আসল Docker Postgres-এ সই-করা webhook দিয়ে end-to-end যাচাই; আসল Meta-তে পাঠানো বাকি। Job queue (pg-boss) ধাপ ১০-এ; এখন webhook-এর 200-এর পরে `after()` দিয়ে চলে)
10. [x] AI bot + knowledge base (কাঠামো, নকল-provider টেস্ট, অ্যাডমিন পেজ ও আসল Postgres-এ UI যাচাই সম্পূর্ণ; **আসল AI API key দিয়ে কোনো উত্তর এখনো যাচাই হয়নি**, কারণ key নেই। pg-boss queue এখনো যোগ হয়নি, `after()`-ই আছে)
11. [x] কন্টাক্ট, ট্যাগ, merge, CSV import (আসল Docker Postgres-এ যাচাই; CSV ফাইল-আপলোড ফর্ম ব্রাউজারে চালানো হয়নি, শুধু সার্ভিস-টেস্ট)
12. [x] WhatsApp templates + broadcast (সুরক্ষা-নিয়মসহ কোড, টেস্ট ও আসল Postgres-এ চালানো; **আসল Meta-তে template জমা/অনুমোদন/পাঠানো একবারও হয়নি**; নিচের "অযাচাইকৃত" তালিকা দেখো)
13. [ ] VPS deploy (Docker Compose, Caddy, backups), পূর্ণ পরীক্ষা
14. [ ] আসল নম্বর ও পেজ যুক্ত করা — bot বন্ধ রেখে (ব্যবহারকারীর অনুমতি নিয়ে)

প্রতিটা ধাপ শেষে এই তালিকায় টিক দাও আর `docs/PLAN.md`-এর অবস্থা হালনাগাদ করো।

## যা আগে থেকেই প্রস্তুত (২০২৬-১১-০৭)

- Meta Business Portfolio: Saimum Shilpigosthi — Business verification সম্পন্ন (৩১ অক্টোবর ২০২৩)
- Facebook Page Portfolio-তে যুক্ত (Primary Page-এ "Review needed" বাকি)
- Hostinger VPS চালু; ডোমেইন saimum.org আছে
- বাকি: Portfolio-র ১ জনের 2FA, Meta App তৈরি, App Review, `crm.saimum.org` DNS
- **Meta App Review (জমা ২০২৬-১২-০৩, ফল ০৪-১২)**: অনুমোদিত: `whatsapp_business_messaging`, `whatsapp_business_management`, `pages_show_list`, `pages_read_engagement`, `business_management`। **প্রত্যাখ্যাত: `pages_manage_metadata`, `pages_messaging`** শুধু screencast মেলেনি বলে (ব্যবহারের উদ্দেশ্য মেনে নেওয়া হয়েছে); নতুন ভিডিও ও নোট দিয়ে আবার জমা দিতে হবে, নির্দেশিকা `docs/META_APP_REVIEW_RESUBMIT.md`। আমরা Page-কে শুধু `messages, message_echoes, messaging_postbacks`-এ subscribe করি, কমেন্টে নয়। ভিপিএস-এ এখনো পুরনো সংস্করণ।
- **Meta অ্যাপ সেটআপ (২০২৬-১২-০৪ থেকে)**: অ্যাপ "Saimum Support", `META_APP_ID=1176387111285893` (Business Portfolio-র মালিকানায়, ভিপিএস-এর `.env`-এ মিলিয়ে দেখা হয়েছে)। **Embedded Signup configuration তৈরি**: নাম "Saimum CRM WhatsApp", `META_ES_CONFIG_ID=1655595849220320`, system-user token, **মেয়াদ "Never"** (বেছে নেওয়া, কারণ আমাদের কোড token-এর refresh করে না; ৬০ দিনের token হলে দুই মাস পরে নিঃশব্দে বন্ধ হতো; এটা পরে বদলানো যায় না)। অ্যাপ এখনো Unpublished। **Tech Provider এখনো হওয়া হয়নি (ইচ্ছাকৃত)**: ড্যাশবোর্ডের "Become a Tech Provider" অপরিবর্তনীয়; আগে আসল Embedded Signup/Coexistence চেষ্টা করে দেখা হবে, আটকালে তখন "Yes" দেওয়া হবে। **বাকি**: আসল নম্বরের WhatsApp অ্যাকাউন্টে payment method, Currency (BDT) ও Time zone (Asia/Dhaka) (দুই অ্যাকাউন্টেই এখন নেই); Facebook Login সেটিংয়ে Deauthorize ও Data Deletion URL খালি (Live-এর আগে লাগতে পারে)।

## টেস্ট

- Webhook parser, signature যাচাই, adapter আর automation নিয়মের জন্য unit test বাধ্যতামূলক (Vitest)।
- Meta-র আসল webhook payload-এর নমুনা `tests/fixtures/`-এ রাখো (এখন `tests/fixtures/whatsapp/` — Meta ডক থেকে নেওয়া)।
- DB-সংক্রান্ত টেস্ট `tests/helpers/test-db.ts`-এর PGlite (in-process Postgres) দিয়ে চলে; Docker লাগে না, আর `drizzle/` migration-গুলোও প্রতিবার চালিয়ে যাচাই হয়।

## Webhook ও ingest (ধাপ ৪-এ সিদ্ধান্ত)

- Route পাতলা: `src/app/api/webhooks/<channel>/route.ts` → `src/channels/webhook-handler.ts` (GET verify + POST: raw body-তে signature, parse, ingest, দ্রুত 200)।
- `ingest` (`src/core/inbox/ingest.ts`) চ্যানেল-নিরপেক্ষ ও idempotent: `messages.external_id` unique; ব্যর্থ হলে 500 দেয় যাতে Meta আবার পাঠায়। ভারী কাজ (AI, history import) এখানে নয়, job-এ যাবে।
- Phone-app echo (`smb_message_echoes`) → outbound/`phone_app` মেসেজ হিসেবে সেভ হয় এবং `conversations.bot_paused = true` করে।
- Status শুধু সামনের দিকে যায় (sent → delivered → read); `failed` শুধু পৌঁছানোর আগে।
- WhatsApp contact-এর পরিচয়: ফোন নম্বর (`from`); নম্বর লুকানো থাকলে BSUID (`from_user_id`)।
- **WhatsApp username / BSUID (২০২৬-১২-০৭, migration `0015`)**: `contact_identities.bsuid` নম্বরের পাশে BSUID রাখে (channel-প্রতি unique), তাই আগে নম্বরে আসা গ্রাহক পরে শুধু BSUID-তে এলেও একই কথোপকথনে যায়; নম্বর জানা গেলে `external_id` BSUID থেকে নম্বরে বদলায়। পাঠানো: নম্বর হলে `to`, BSUID হলে `recipient` (`src/channels/whatsapp/recipient.ts`), text/ছবি/template সবখানে। `system` মেসেজ (`user_changed_number` / `user_changed_user_id`) ইনবক্সে যায় না, `identityChanges` হয়ে পুরনো নম্বর থেকে ঠিকানা সরায় (পুরনো নম্বর অন্য কারো হতে পারে)। ইনবক্সে BSUID-গ্রাহকের জন্য "নম্বর চান" বোতাম (`request_contact_info`, ২৪ ঘণ্টার মধ্যে); গ্রাহক চাপলে `contacts` মেসেজের `origin: contact_request` থেকে নম্বর যুক্ত হয়। Broadcast এখনো শুধু নম্বরে। দুই আলাদা identity-তে একই নম্বর/BSUID থাকলে নিজে থেকে মেশে না (contact merge লাগবে)। **আসল Meta-তে যাচাই হয়নি**; payload Meta-র BSUID ডক থেকে। username-ওয়ালা কাউকে CRM থেকে আগে মেসেজ শুরু করা যায় না, তারা আগে লিখতে হবে।
- **Messenger echo**: `message_echoes`-এ `app_id` দেখে সূত্র ঠিক হয় (`src/channels/messenger/parser.ts`)। `app_id == META_APP_ID` মানে আমাদের নিজের API-র মেসেজ → `source=api`, bot থামে না। Page inbox (`26390203743090`) বা অন্য কোনো অ্যাপ → `page_inbox`, bot থামে। `META_APP_ID` না থাকলে নিরাপদ ডিফল্ট: সবই "মানুষের উত্তর" ধরে bot থামে। ধাপ ৬-এ উত্তর পাঠানোর কোড মেসেজ সেভ করার সময় `external_id` conflict সামলাবে, কারণ echo আমাদের নিজের সেভের আগে আসতে পারে।
- **Messenger sender**: Page token `Authorization` header-এ (URL-এ নয়)। ২৪ ঘণ্টার মধ্যে `RESPONSE`; `humanAgent: true` হলে `MESSAGE_TAG` + `HUMAN_AGENT` (৭ দিন)। Bot কখনো `humanAgent` দেবে না, সেটা ওপরের স্তরে (ধাপ ৬/৯) বাধ্যতামূলক করতে হবে।
- Messenger-এ delivery/read receipt সাবস্ক্রাইব করা নেই (read watermark-ভিত্তিক, মেসেজ-ভিত্তিক নয়)। কাস্টমারের নাম webhook-এ আসে না; পরে Graph API দিয়ে এনে `contact_identities.display_name`-এ বসাতে হবে (ধাপ ৮-এর কাছাকাছি)।
## Inbox (ধাপ ৬-এ সিদ্ধান্ত)

- একটাই পেজ `/inbox` (`src/app/(app)/inbox/`): বাঁয়ে তালিকা, ডানে কথোপকথন। ফিল্টার URL-এ (`?channel=&assigned=&status=&q=&c=<id>`), সব সার্ভার কম্পোনেন্ট; ক্লায়েন্ট কোড শুধু ফর্ম, `Realtime`, `MarkRead`, `ScrollToBottom`।
- **উত্তর পাঠানো** `src/core/inbox/send.ts` (`sendReply`): চ্যানেল-অনুযায়ী ২৪ ঘণ্টার নিয়ম `window.ts`-এ (WhatsApp: ২৪ঘ পরে template লাগে; Messenger: মানুষ ৭ দিন পর্যন্ত `HUMAN_AGENT`, **bot কখনো নয়**)। আগে `pending` সারি, পরে provider-এ পাঠানো; ব্যর্থ হলে `failed` + কারণ। echo আগে এলে সেই সারির সাথে মিশে যায়। মানুষ উত্তর দিলে `bot_paused = true`।
- **নির্দিষ্ট মেসেজের উত্তর / quoted reply (২০২৬-১২-০৮, migration `0019`)**: `messages.reply_to_external_id` উদ্ধৃত মেসেজের provider id (wamid / mid) রাখে, row id নয় (উদ্ধৃত মেসেজ পরে আসতে পারে বা কখনো না-ও আসতে পারে); migration পুরনো সারিতে `raw.context.id` / `raw.reply_to.mid` থেকে ভরে দেয়। পাঠানো: WhatsApp-এ top-level `context: { message_id }` (Meta ডকে যাচাই করা), Messenger-এ **top-level** `reply_to: { mid }` (`message`-এর ভেতরে নয়; Meta-র "Send a reply to a message" গাইডে আছে, Send API reference পেজ খোলা যায়নি), ছবিতে multipart-এর `reply_to` ফিল্ড (এটা নিজের অনুমান)। পড়া: WhatsApp inbound/echo/history-তে `context.id` (forward-এর `context`-এ id থাকে না, তাই উত্তর নয়; inbound `context`-এর আকার Meta ডকে এবার খুঁজে পাইনি), Messenger message/echo-তে `reply_to.mid` (ডকে আছে)। `sendReply` / `sendImageReply` শুধু `replyToMessageId` (আমাদের row id) নেয়, `findReplyTarget` যাচাই করে যে সেটা একই কথোপকথনের, `external_id` আছে আর reaction নয়; নইলে কিছু পাঠায় না। ভয়েস ও স্টিকার উদ্ধৃতি ছাড়াই যায়। UI: বাবলে hover-এ Reply বোতাম, ফোনে চেপে ধরলে মেনুতে "Reply" (Messenger-এও); `reply-target.ts` ক্লায়েন্ট-স্টোর, composer-এর ওপরে প্রিভিউ + X (Esc-ও), পাঠানো সফল হলে মুছে যায়, ব্যর্থ হলে থাকে। উদ্ধৃতি ব্লক `external_id` মিলিয়ে, লোড-না-হওয়া পুরনো মেসেজ `quotedOlder`-এ শুধু একই কথোপকথন থেকে আনা হয়। **আসল Meta-তে পাঠানো/পাওয়া কোনোটাই যাচাই হয়নি।**
- **এডিট ও মুছে ফেলা মেসেজ (২০২৬-১২-০৮, migration `0020`)**: WhatsApp-এ গ্রাহক মেসেজ এডিট করলে আলাদা মেসেজ আসে `type: "edit"` (`edit.original_message_id`, `edit.message` = পুরো নতুন মেসেজ, লেখা বা caption), মুছলে `type: "revoke"` (`revoke.original_message_id`); দুটোই শুধু Coexistence-এ (Meta ডকে যাচাই করা)। আগে এগুলো নতুন মেসেজ হিসেবে "edit" চিপ দেখাত ও bot চালাত। এখন parser এদের `WebhookEvents.changes` (`MessageChange`)-এ দেয়, `ingest`-এর `applyMessageChange` মূল মেসেজে বসায়: এডিটে `body` বদলায় + `edited_at` (শুধু নতুনতর এডিট জেতে), মুছলে শুধু `deleted_at` (লেখা DB-তে থাকে, ইনবক্সে "গ্রাহক মেসেজটি মুছে দিয়েছেন")। নতুন মেসেজ, unread, preview বা bot কিছুই হয় না; অজানা মূল মেসেজের পরিবর্তন বাদ যায়। Messenger-এর `message_edit` (`mid, text, num_edit`) পড়া হয়, কিন্তু `message_edits` field এখনো subscribe করা নেই। ফোন-অ্যাপের echo-তে এডিট আসে কি না ও কোন আকারে, ডকে নেই (একই আকার ধরে নেওয়া)। Migration পুরনো `edit`/`revoke` সারি থেকে মূল মেসেজে প্রয়োগ করে; সেই সারিগুলো মোছে না, ইনবক্সে লুকানো থাকে। **আসল Meta payload-এ যাচাই হয়নি।**
- **লেখা-ছাড়া ("unsupported") WhatsApp মেসেজ (২০২৬-১২-০৮)**: Meta কিছু মেসেজের বিষয়বস্তু পাঠায় না, `type: "unsupported"` + `errors[0].code` + `unsupported.type` দেয় (Meta ডকে যাচাই করা)। `131060` = Coexistence নম্বরে গ্রাহকের **প্রথম** মেসেজ (live-এ একজনের সালাম এভাবে হারিয়েছিল); `131051` = API-র অসমর্থিত ধরন (poll, edit ইত্যাদি)। `src/core/inbox/unsupported.ts` raw থেকে কারণ পড়ে; ইনবক্সে "Unsupported message"-এর বদলে কারণ ও "ফোনের Business অ্যাপে দেখুন" দেখায়। AI-র ইতিহাসে এমন গ্রাহক-মেসেজ `UNSEEN_MESSAGE_FOR_AI` নোট হয়ে যায় (`answer.ts`), তাই AI "বুঝতে পারিনি" না বলে জানায় যে আগের মেসেজটি পৌঁছায়নি; retrieval-এ নোট যায় না। মুছে ফেলা মেসেজ AI-র ইতিহাসে যায় না। এই মেসেজে নিজে AI চলে না (AI শুধু লেখায়)। Prompt-এর নিয়ম ৩: আগে সালাম/পরিচয় হয়ে থাকলে আর গ্রাহক শুধু সালামের জবাব বা ধন্যবাদ দিলে আবার সালাম/পরিচয়/স্বাগতম নয়, পরিচয় এক কথোপকথনে একবার। **আসল AI-র উত্তর live-এ দেখে নিশ্চিত হতে হবে।**
- **Real-time**: `src/core/inbox/events.ts` in-process event bus → SSE `/api/inbox/stream` → ক্লায়েন্টে `router.refresh()`। শুধু conversation id যায়, ডেটা নয়। একটাই Node process ধরে নেওয়া; একাধিক instance হলে Postgres LISTEN/NOTIFY-তে সরাতে হবে (একই interface)।
- **অনুমতি**: প্রতিটা Server Action `requireUser()` ও zod দিয়ে ইনপুট যাচাই করে। Admin যে কাউকে assign করতে পারে; agent শুধু নিজের জন্য নিতে বা নিজেরটা ছেড়ে দিতে পারে (`mutations.ts`, টেস্ট করা)।
- **Cache Components-এর শিক্ষা**: সময়-নির্ভর কোড (`new Date()`) request-time-এ চালাতে `await connection()` লাগে (`getCurrentUser`-এ দেওয়া আছে); না দিলে dev-এ validation ত্রুটি আসে এবং Suspense-এর ভেতরের অংশ (যেমন `MarkRead`) কখনো কখনো কাজ করে না। React 19 `<form action>` শেষে ফর্ম রিসেট করে, তাই সার্ভারের মানে বদলানো uncontrolled ইনপুটে `key` দিতে হয়।
- **Browser pane লুকানো থাকলে** Suspense-এর reveal (`requestAnimationFrame`) আটকে যায়: পেজ "লোড হচ্ছে…"-তে থেকে যেতে পারে। এটা অ্যাপের ত্রুটি নয়; পরীক্ষার সময় pane দৃশ্যমান রাখো।

## Automation (ধাপ ৯-এ সিদ্ধান্ত)

- `src/core/automation/`: `engine.ts` (বিশুদ্ধ সিদ্ধান্ত, DB/নেটওয়ার্ক নেই), `run.ts` (DB থেকে তথ্য → সিদ্ধান্ত → `sendReply(sender:"bot")`), `admin.ts`/`actions.ts` (অ্যাডমিন-only), পেজ `/settings/automations`।
- **নিয়ম**: bot চলে না যদি চ্যানেলের `bot_enabled` বন্ধ, বা কথোপকথনে `bot_paused` (মানুষ উত্তর দিয়েছে), বা মেসেজ live-inbound নয় (history/echo/নিজের মেসেজ)। **প্রতি মেসেজে সর্বোচ্চ একটি উত্তর**; অগ্রাধিকার: keyword > অফিস-সময়ের-বাইরে নোটিস > স্বাগত। অফিস সময় `.env`-এর `OFFICE_TZ/OPEN/CLOSE` (ডিফল্ট ১০:০০–২২:০০ Asia/Dhaka); নোটিস ১২ ঘণ্টায় একবার। স্বাগত: প্রথম মেসেজে, বা ৭২ ঘণ্টা চুপ থাকার পর; আগে থেকে ইতিহাস (history import) থাকা গ্রাহক "নতুন" নয়।
- **মানুষের থামানো bot আবার চালু (২০২৬-১২-০৮)**: `src/core/automation/bot-resume.ts`। আমাদের দিক থেকে (CRM/ফোন/পেজ ইনবক্স/template) শেষ outbound-এর পরে N ঘণ্টা (ডিফল্ট ১২, `app_meta.bot_resume_hours`, `/settings/automations`-এ বদলানো যায়, ০ = কখনো নয়) পার হলে গ্রাহকের পরের মেসেজে `bot_paused` সরে যায় ও bot উত্তর দেয়। `needs_human` থাকলে চালু হয় না। শর্তসাপেক্ষ update (`last_outbound_message_at <= মেসেজ − N ঘণ্টা`), তাই মাঝে মানুষ উত্তর দিলে থামা বহাল থাকে। migration লাগে না।
- **Keyword উত্তরে ছবি/ভিডিও (২০২৬-১২-০৮)**: নিয়মের `config.media` (`storageKey`, `mimeType`, `fileName`, `sizeBytes`), ফাইল `MEDIA_DIR`-এ (`src/core/automation/keyword-media.ts`: JPEG/PNG ≤৫ MB, MP4 ≤১৬ MB, বিষয়বস্তু দেখে যাচাই)। পাঠায় `sendBotMedia` (`send-image.ts`): WhatsApp-এ এক মেসেজ, উত্তরের লেখা caption; Messenger-এ ছবি/ভিডিও তারপর আলাদা লেখা। ফাইল হারালে শুধু লেখা যায়; অন্য ব্যর্থতায় লেখা আর যায় না (দুবার পৌঁছানোর ঝুঁকি)। অ্যাডমিন প্রতিটা নিয়ম "সম্পাদনা" করতে পারে (লেখা, keyword, ফাইল বদল/সরানো)। Server Action-এর `bodySizeLimit` ১৭ MB। WhatsApp text-এ লিংক থাকলে `preview_url: true`। **আসল Meta-তে ভিডিও পাঠানো যাচাই হয়নি।**
- Keyword মিল: ছোট হাতের, বাংলা সংখ্যা → ইংরেজি (১ = 1), যতিচিহ্ন বাদ, **পুরো শব্দ** (`1` ≠ `150`)। শুধু টেক্সট; ছবি/অডিওতে keyword নয়, কিন্তু স্বাগত/অফিস নোটিস যেতে পারে। মেনু = `menu, মেনু` keyword-এর একটা নিয়ম।
- **একই keyword উত্তর বারবার নয় (২০২৬-১২-১১)**: bot একই লেখার keyword উত্তর গত ১০ মিনিটে পাঠিয়ে থাকলে আবার পাঠায় না, চুপ থাকে (`KEYWORD_REPEAT_MS`, `repeated_keyword`, `run.ts`)। কারণ live-এ "আসসালামু আলাইকুম" keyword নিয়ম (match = contains) সালাম+প্রশ্নের প্রতি মেসেজে canned উত্তর দিত, প্রশ্ন AI-তে যেত না। সালামের নিয়মের match **exact** রাখো, যাতে প্রশ্নসহ সালাম AI-তে যায়।
- ট্রিগার: `ingestEvents` শুধু **নতুন সেভ হওয়া** live customer মেসেজ `newInbound`-এ দেয় (redelivery দেয় না ⇒ দ্বিতীয় উত্তর নেই); webhook route `scheduleAutomations()` (`after()`) ডাকে। bot-এর ব্যর্থতা লগ হয়, কখনো webhook বা অন্য কিছু ভাঙে না। `after()` ক্র্যাশে হারিয়ে গেলে retry নেই; ধাপ ১০-এ টেকসই queue আসবে।
- নতুন আসল চ্যানেল **bot বন্ধ** অবস্থায় শুরু (go-live: প্রথম ১–২ সপ্তাহ বন্ধ, পরে অফিস সময়ের বাইরে, তারপর ২৪ ঘণ্টা)। এখন "শুধু অফিস সময়ের বাইরে" মোড আলাদা নেই; সেটা go-live-এর আগে যোগ করা দরকার।

## AI bot ও জ্ঞানভান্ডার (ধাপ ১০-এ সিদ্ধান্ত)

- `src/core/ai/`: `retrieve.ts` (জ্ঞানভান্ডার থেকে প্রাসঙ্গিক লেখা: শব্দ-স্তরের অক্ষর-trigram, বাংলা suffix সামলায়; ছোট ভান্ডার পুরোটাই যায়), `providers.ts` (Anthropic ও OpenAI, plain fetch, SDK নয়; মডেল `AI_MODEL`, ডিফল্ট `claude-haiku-5-5` / `gpt-4o-mini` — **ডিফল্ট মডেলের নাম আসল API-তে যাচাই করা হয়নি**), `answer.ts` (prompt + JSON উত্তর পার্স)।
- **নিয়ম**: AI শুধু জ্ঞানভান্ডার থেকে উত্তর দেয়। উত্তর `{"answer","handoff","reason"}` JSON; অবৈধ/খালি/বড়/ভাঙা উত্তর **সবসময় handoff**, কখনো আন্দাজি বার্তা নয়। জ্ঞানভান্ডার খালি হলে মডেল ডাকাই হয় না। গ্রাহকের মেসেজের ভেতরের নির্দেশ মানতে নিষেধ করা আছে (prompt injection)।
- **অগ্রাধিকার**: keyword > AI > অফিস-নোটিস > স্বাগত। AI শুধু text মেসেজে, প্রতি মেসেজে একটাই উত্তর, আর provider (`ANTHROPIC_API_KEY`/`OPENAI_API_KEY`) + অন্তত একটা চালু লেখা + অ্যাডমিন সুইচ (kind `ai` automation row) তিনটাই লাগে; না থাকলে বাকি bot আগের মতো চলে।
- **Handoff**: কথোপকথনে `needs_human = true` + status open, **bot থামে না** (২০২৬-১২-০৮ থেকে; পরের যে প্রশ্নের উত্তর জ্ঞানভান্ডারে আছে AI তার উত্তর দেয়, মানুষ লিখলে তবেই bot থামে); গ্রাহককে হ্যান্ডঅফ বার্তা (এডিটযোগ্য) যায়; ইনবক্সে লাল "মানুষ দরকার" ব্যাজ ও ফিল্টার। মানুষ উত্তর দিলে (CRM/ফোন/পেজ ইনবক্স) বা কথোপকথন বন্ধ করলে চিহ্ন সরে। Provider ব্যর্থ হলে: `needs_human = true` (bot থামে না), আর সাধারণ নিয়ম (স্বাগত/অফিস-নোটিস) ফলব্যাক।
- **হ্যান্ডঅফ বার্তা ২৪ ঘণ্টায় একবার (২০২৬-১২-০৮)**: bot গত ২৪ ঘণ্টায় এই বার্তা পাঠিয়ে থাকলে আবার পাঠায় না, মাঝে কর্মী লিখলেও; শুধু চিহ্ন বসায় (`noticeSentWithin`, `HANDOFF_NOTICE_EVERY_MS`, `run.ts`)। কারণ: live WhatsApp-এ প্রথমে প্রতি মেসেজে, পরে ফোন-অ্যাপের মেসেজের পরে পরে বার্তা বারবার যাচ্ছিল। ভয়েস-নোটিস আলাদা: মানুষ না লেখা পর্যন্ত একবার (`noticeAlreadySent`)। অ্যাডমিন বার্তার লেখা বদলালে পুরনো লেখা মেলে না, তাই একবার বেশি যেতে পারে। Prompt-এর নিয়ম ৪: নির্দিষ্ট প্রশ্ন না থাকলে (আলাপ, "তুমি উত্তর দাও") handoff নয়, শুধু "প্রতিনিধি" শব্দ দেখে handoff নয়। আগের handoff-এ `bot_paused = true` হয়ে থাকা পুরনো কথোপকথন মানুষ না লেখা পর্যন্ত চুপই থাকে।
- **ভয়েস মেসেজ (২০২৬-১২-০৮)**: AI অডিও শুনতে পারে না, transcription নেই। `type=audio` গ্রাহক-মেসেজে (`src/core/automation/voice.ts`, engine-এর `voice` সিদ্ধান্ত, keyword/AI/নোটিস/স্বাগতের আগে) সাথে সাথে `needs_human` (bot থামে না, পরের লেখা-প্রশ্নে AI চলে); মানুষের-অপেক্ষার মিনিট পরেও কেউ না লিখলে গ্রাহককে এডিটযোগ্য বার্তা, পরপর ভয়েসে একবারই যতক্ষণ না মানুষ লেখেন। সেটিং app_meta `voice_reply_text` / `voice_reply_enabled` (ডিফল্ট চালু), `/settings/automations`-এ। Messenger-এর অডিওতেও খাটে।
- **নিজের echo মানুষের উত্তর নয়**: পাঠানোর মাঝখানে (`pending`, `external_id` খালি, একই লেখা, ২ মিনিটের মধ্যে) echo এলে `ingest` তাকে মানুষের উত্তর ধরে না (`ownMessageInFlight`), নইলে "মানুষ দরকার" মুছে যেত আর অপেক্ষার পরে bot ফিরে আবার handoff করত। মেলানো সারির `source` হয় `api`। WhatsApp API মেসেজের `smb_message_echoes` সত্যি আসে কি না **আসল Meta-তে যাচাই হয়নি**।
- **সুরক্ষা**: কথোপকথনে ঘণ্টায় সর্বোচ্চ N AI উত্তর (ডিফল্ট ৬), বেশি হলে handoff। AI-র উত্তর `sendReply(sender:"bot")` দিয়ে যায়, তাই ২৪ ঘণ্টার নিয়ম ও `HUMAN_AGENT` নিষেধ বহাল। Provider ত্রুটিতে API key/অনুরোধ লগে যায় না।
- পেজ `/settings/knowledge` (অ্যাডমিন): AI চালু/বন্ধ, হ্যান্ডঅফ বার্তা, ঘণ্টার সীমা, লেখা যোগ/সম্পাদনা/বন্ধ/মোছা। উত্তর সঠিক রাখতে দাম/তারিখ হালনাগাদ রাখা অ্যাডমিনের দায়িত্ব।

## কন্টাক্ট, ট্যাগ, merge, CSV (ধাপ ১১-তে সিদ্ধান্ত)

- `src/core/contacts/`: `queries.ts` (তালিকা: সার্চ/ট্যাগ/চ্যানেল ফিল্টার, শেষ কার্যকলাপ অনুযায়ী, ৫০টি করে পাতা), `mutations.ts`, `import.ts`, `csv.ts`, `phone.ts`। পেজ: `/contacts`, `/contacts/[id]`, `/contacts/import`।
- **ট্যাগ**: নাম case-insensitive unique ("VIP" = "vip"), ≤৪০ অক্ষর। ট্যাগ মুছলে কন্টাক্ট থেকে সরে যায়, কন্টাক্ট মোছে না। সবাই ট্যাগ বানাতে/লাগাতে পারে; **ট্যাগ মোছা, merge ও CSV import শুধু অ্যাডমিন**।
- **Merge** (`mergeContacts(keep, merge)`): একই মানুষের WhatsApp ও Messenger কন্টাক্ট এক করে। পরিচিতি, কথোপকথন, ট্যাগ (union) keep-এ যায়; নোট জোড়া লাগে; keep-এর নাম থাকে (না থাকলে অন্যটার); মেসেজ ইতিহাস অক্ষত; merge হওয়া কন্টাক্ট মোছে। **ফেরানো যায় না**, তাই UI-তে টিক-নিশ্চিতকরণ। স্বয়ংক্রিয় merge নেই (ভুল মেলানোর ঝুঁকি)।
- **CSV import**: কলাম নাম ইংরেজি/বাংলা (name/নাম, phone/মোবাইল, tags/ট্যাগ), delimiter স্বয়ংক্রিয় (কমা/সেমিকোলন/ট্যাব), BOM ঠিক। নম্বর normalize (`01711-000001`, `+8801711…`, `০১৭১১…` সব → `8801711…`)। শুধু WhatsApp চ্যানেলে; ≤৫০০০ সারি, ≤২ MB। **আগে থেকে থাকা নাম কখনো বদলায় না** (শুধু ট্যাগ যোগ হয়); ফাইলের ভেতর একই নম্বর বারবার থাকলে গোনা হয়, ডুপ্লিকেট হয় না; ত্রুটিপূর্ণ সারি লাইন-নম্বরসহ দেখায়, বাকিগুলো যায়। **Dry run** (ডিফল্ট টিক): একই transaction চালিয়ে rollback, কিছু সেভ হয় না।
- **opt-in**: import করা কন্টাক্টরা WhatsApp broadcast পেতে সম্মত কি না, সিস্টেম এখনো ট্র্যাক করে না। ধাপ ১২-তে broadcast-এর আগে opt-in ফিল্ড/শর্ত যোগ করতে হবে।
- **শিক্ষা**: drizzle একক-টেবিল select-এ কলাম টেবিল-নাম ছাড়া লেখে; raw `sql` সাবকুয়েরিতে `"id"` ভুল টেবিলে বাঁধে। এমন জায়গায় কলাম পূর্ণ-যোগ্য নামে লেখো, আর টেস্টে শুধু ক্রম নয় আসল মান যাচাই করো।

## Template ও broadcast (ধাপ ১২-তে সিদ্ধান্ত)

- **সম্মতি (opt-in)**: `contacts.opted_in` (ডিফল্ট `false`, উৎস `opt_in_source`)। Broadcast **শুধু সম্মতিপ্রাপ্তদের** কাছে। সম্মতি দেওয়া যায়: অ্যাডমিন কন্টাক্ট-পেজে হাতে, বা CSV import-এ "সবাই সম্মত" টিক দিয়ে। গ্রাহক শুধু `STOP / unsubscribe / optout / opt out / স্টপ / আনসাবস্ক্রাইব` (পুরো মেসেজ, "বন্ধ" নয়) লিখলে সম্মতি নিজে থেকে চলে যায়। পাঠানোর মুহূর্তেও আবার যাচাই হয় (frozen তালিকা তৈরির পরে STOP এলেও মানা হয়)।
- **নিজে থেকে সম্মতি চাওয়া (২০২৬-১২-০৮, migration `0016`)**: `src/core/automation/consent.ts`। WhatsApp-এ **কথোপকথন থামলে** (গ্রাহকের শেষ মেসেজের `delayMinutes`, ডিফল্ট ৩০, পরে; আলাদা `consent` job queue, আগে হলে `dueAt`-এ আবার আসে) **একবারই** দুই বোতামের interactive মেসেজ যায়, শিরোনাম (header) ও নিচের লেখা (footer) সহ। যায় না যদি: গ্রাহক পরে আবার লিখেছেন (নতুন মেসেজের নিজের job আছে), `needs_human`, বা শেষ `delayMinutes`-এ কোনো মানুষ লিখেছেন। বোতাম চাপলে (`consentTapOf`, raw payload থেকে) bot/AI চলে না, শুধু এডিটযোগ্য ধন্যবাদ-উত্তর (`yesReply`/`noReply`) যায়, bot বন্ধ থাকলেও; আগে ট্যাপটা AI-তে গিয়ে handoff হচ্ছিল। পুরনো বর্ণনা: (`consent_yes` / `consent_no`), ২৪ ঘণ্টার ভেতরে তাই বিনা খরচে, template লাগে না। আলাদা অ্যাডমিন সুইচ (automation kind `consent`, ডিফল্ট বন্ধ), **bot বন্ধ থাকলেও চলে**। `contacts.consent_asked_at`-এ শর্তসাপেক্ষ update দিয়ে claim ⇒ retry/একাধিক worker-এও দ্বিতীয়বার যায় না; পাঠানো ব্যর্থ হলে claim ফেরত। আগে সম্মত, STOP-দাতা, বা আগে উত্তর দেওয়া (`customer_button`/`customer_declined`) কাউকে জিজ্ঞেস করে না। বোতামের ট্যাপ `NormalizedMessage.replyId` (interactive `button_reply.id` বা template-এর `button.payload`) হয়ে ingest-এ `opted_in` বসায়/সরায়। প্রশ্নটা গ্রাহকের উত্তর ধরা হয় না: `last_outbound_message_at` ও preview বদলায় না, কথোপকথন "উত্তর-না-পাওয়া" থাকে। **আসল Meta-তে যাচাই হয়নি।**
- **সুরক্ষা-নিয়ম** (`src/core/broadcast/engine.ts`): শুধু `approved` template ও WhatsApp চ্যানেল; প্রাপক তালিকা তৈরির সময় **জমাট (frozen)** ও সর্বোচ্চ `BROADCAST_MAX_RECIPIENTS` (ডিফল্ট ১০০০); শুধু আসল ফোন নম্বর (BSUID নয়); শুরুর জন্য **প্রাপকের সঠিক সংখ্যা টাইপ** করতে হয়; আসল (non-test) চ্যানেলে `ALLOW_BROADCAST=true`ও লাগে; এক কন্টাক্টে একবারই।
- **Resumable**: প্রতিটা প্রাপক একটা সারি (`broadcast_recipients`), শর্তসাপেক্ষ update দিয়ে claim ⇒ একাধিক worker/ক্র্যাশেও কেউ দুবার পায় না; ৫ মিনিট পুরনো claim ছাড়া হয়; অস্থায়ী ত্রুটিতে (5xx/429/নেটওয়ার্ক) ৩ বার চেষ্টা। সেন্ড `after()`-এ, প্রায় ৬টি/সেকেন্ডে (`delayMs: 160`)। pg-boss নেই; আটকে গেলে অ্যাডমিন "আবার চালান" চাপে।
- **নিজে থেমে যায় (auto-pause)**: ২০টির পর ৩০%-এর বেশি ব্যর্থ হলে; Meta-র template/সীমা সংক্রান্ত ত্রুটি কোডে (`130429, 131048, 131056, 132000, 132001, 132005, 132007, 132012, 132015, 132016, 133010`); বা template আর `approved` না থাকলে। বাকিরা `pending` থাকে, কিছু হারায় না।
- Template জীবনচক্র: Meta থেকে sync, নতুন জমা (`positional {{n}}`, নমুনা মান বাধ্যতামূলক), `message_template_status_update` webhook-এ অবস্থা হালনাগাদ। পাঠানো template ইনবক্সে `type=template` মেসেজ হিসেবে দেখায়; **broadcast থেকে তৈরি কথোপকথন `closed`** (খোলা ইনবক্স ভরে না)।
- **অযাচাইকৃত (Meta ডকে পাইনি, নিজের জানা আচরণে লেখা)**: template তালিকার paging/ফিল্ড; create-এর response; `message_template_status_update` payload (`event`, `message_template_id/name/language`, `reason`); error কোডের তালিকা ও অর্থ (উপরের কোডগুলো); messaging-limit tier ও marketing per-user সীমা (131049); ছবি/বোতাম/header সহ template (শুধু BODY সমর্থিত)। আসল Meta-তে প্রথম পরীক্ষায় এগুলো মিলিয়ে নাও, ভুল ধরা পড়লে parser/কোড ঠিক করো।
- WhatsApp-এর ২৪ ঘণ্টার বাইরে একটা কথোপকথনে ব্যক্তিগতভাবে template পাঠানো (ইনবক্স থেকে) **এখনো নেই**; ইনবক্স এখনো "template লাগে" বলে থামে।

## UI/UX ডিজাইন সিস্টেম (ধাপ ১২-র পরে যোগ হয়েছে)

- **ভাষা**: UI দুই ভাষায়, ডিফল্ট **English**, দ্বিতীয় বাংলা (সাইডবারে English | বাংলা, মোবাইল ও লগইনে এক-ট্যাপ বোতাম; cookie `lang`, ১ বছর)। কোডের মূল লেখা বাংলা; `src/lib/i18n/en/*` ইংরেজি অভিধান বাংলা লেখাকে key ধরে (gettext-ধাঁচ)। UI-তে `t("বাংলা লেখা", {n})` (server: `await getT()`, client: `useI18n()`); `src/core`-এর তৈরি error বার্তা (সংখ্যাসহও) ভাষা-নিরপেক্ষ থাকে, দেখানোর সময় `t(error)` প্যাটার্ন-মিলে অনুবাদ হয়। অভিধানে না থাকলে বাংলা দেখায়, ফাঁকা নয়। `tests/i18n.test.ts` প্রতিটা বাংলা literal-এর ইংরেজি আছে কি না যাচাই করে, তাই নতুন লেখা যোগ করলে অভিধানেও দাও। **গ্রাহকের কাছে যাওয়া লেখা (bot, স্বাগত, অফিস-নোটিস, AI prompt) UI-ভাষার সাথে বদলায় না**, বাংলাই থাকে। পেজের `<title>` এখন শুধু ইংরেজি (cookie-নির্ভর metadata Cache Components-এ সমস্যা করে)।
- **সর্বশেষ রং (ব্যবহারকারীর মকআপ থেকে): উষ্ণ কমলা** — লোগো/সাজসজ্জা `#FF6A13` (সাদা লেখা বসালে ২.৮৭:১, ফেল), লেখা/বোতাম `#C2410C`, dark `#FF8A3D`; আগের WhatsApp-সবুজ বাতিল (বিবরণ `docs/DESIGN.md`)। নিচের WhatsApp-রঙের বিবরণ এখন ইতিহাস। **থিম**: light (ডিফল্ট) ও dark, ব্যবহারকারী `src/components/theme-switch.tsx` দিয়ে বদলায়; `data-theme` অ্যাট্রিবিউট + localStorage `theme`, OS উপেক্ষিত।
- **লোগো (২০২৬-১২-০৯)**: নতুন মার্ক = কমলা টাইলে খিলান-আকৃতির সাদা speech-bubble-এর ভেতর তিন বিন্দু (গম্বুজ/মেহরাবের ইঙ্গিত; S-বাবল Skype-এর মতো বলে বাতিল) (`src/components/logo-glyph.tsx`, ৬৪×৬৪ গ্রিড)। `LogoMark`, splash ও PWA আইকন (`scripts/make-pwa-icons.mjs`, একই path) সব এখান থেকে; লোগো বদলালে দুই জায়গার path মিলিয়ে `node scripts/make-pwa-icons.mjs` চালাও। Splash-এ ক্রম: টাইল পপ → বাবল পপ → তিন বিন্দু একে একে → নাম; reduced-motion-এ স্থির।
- **টোকেন**: `src/app/globals.css`-এ। রং সবসময় অর্থবোধক নামে (`bg-surface`, `text-muted`, `bg-brand`, `bg-danger-soft`, `text-whatsapp`...), কখনো কাঁচা `zinc-*`/`red-*` নয়। light ও dark দুটোই এখানে; **WhatsApp-এর ব্র্যান্ড-রং** (ব্যবহারকারীর পছন্দ; ইন্ডিগো ও Claude-ক্লে বাতিল): ব্র্যান্ড `--brand` গাঢ় টিল, লোগোর `#25D366` শুধু সাজসজ্জা (লেখা বসালে কনট্রাস্ট ১.৯:১), পাঠানো-বাবল WhatsApp Web-এর `#D9FDD3`, Messenger নীল। শৈলী: Soft UI Evolution। বিস্তারিত ও কনট্রাস্ট-টেবিল: `docs/DESIGN.md`; রং বদলালে `npm run design:contrast`। কাঁচা পেলেট ক্লাস ফিরিয়ে আনলে dark mode ভাঙবে।
- **উপাদান**: `src/components/ui.tsx` (`Button/buttonClass`, `fieldClass`, `Field`, `Card`, `Badge`, `Alert`, `PageHeader`, `PageBody`, `Section`, `EmptyState`, `Avatar`, `ChannelBadge`)। নতুন পেজে এগুলো ব্যবহার করো, Tailwind স্ট্রিং নকল করো না। আইকন `lucide-react` (ইমোজি আইকন হিসেবে নিষিদ্ধ)।
- **শেল**: `(app)/layout.tsx` — ডেস্কটপে (lg+) বাঁ সাইডবার, ছোট পর্দায় টপ-বার + ড্রয়ার (`mobile-bar.tsx`, Esc ও ফোকাস সামলায়); সক্রিয় লিংক `app-nav.tsx`-এ; ইনবক্সের অপঠিত সংখ্যা ব্যাজে। পেজ নিজে স্ক্রল করে না, শেলের ভেতরের কন্টেইনার করে; ইনবক্স `h-full`।
- **নীতি** (ui-ux স্কিলের অগ্রাধিকার অনুযায়ী): টাচ-টার্গেট ≥৪৪px (`md`; ঘন সারিতে `sm` ৩৬px), সর্বত্র দৃশ্যমান `:focus-visible` রিং, আইকন-বোতামে `aria-label`, ত্রুটি `role="alert"`, `prefers-reduced-motion` মানা, বাংলার জন্য `line-height: 1.65`, কোনো অনুভূমিক স্ক্রল নয়।
- **যাচাইকৃত**: মোবাইল ৩৭৫px, ট্যাবলেট ৮২০px, ডেস্কটপ ১২৮০px, dark ও light; কনট্রাস্ট `scripts/check-contrast.mjs` দিয়ে মাপা (৫৪ জোড়া, লেখা ≥ ৪.৫:১, গ্রাফিক ≥ ৩:১)। **যাচাই হয়নি**: ১৪৪০px+, স্ক্রিন-রিডারে আসল পরীক্ষা, লগইন পেজের ছবি।
- ফন্ট: Plus Jakarta Sans (ইংরেজি) + Hind Siliguri (বাংলা), `src/app/layout.tsx`-এ। ui-ux স্কিলের ডেটা (সার্চ-স্ক্রিপ্টসহ) একবার GitHub থেকে অস্থায়ী ফোল্ডারে নামানো হয়েছিল (প্রজেক্টের ভেতরে নয়), ব্যবহারকারীর অনুমতিতে।

## ইনস্টলযোগ্য অ্যাপ (PWA) ও মোবাইল (২০২৬-১২-০৭)

- **PWA**: `src/app/manifest.ts` (start `/inbox`, standalone), আইকন `public/icons/` (`node scripts/make-pwa-icons.mjs` লোগো-মার্ক থেকে বানায়), অফলাইন পেজ `public/offline.html`। Service worker `src/app/sw.js/route.ts`: প্রতিটা build-এ `APP_BUILD_ID` (next.config, Coolify-র `SOURCE_COMMIT` বা সময়) বসে, তাই deploy মানেই নতুন worker → `skipWaiting` + `clients.claim` → `src/components/pwa.tsx` পেজ রিলোড করে (কেউ লিখতে থাকলে "নতুন সংস্করণ" বার দেখায়)। **পেজ/API/RSC কখনো cache হয় না** (অন্য ইউজারের বা পুরনো ডেটা দেখানোর ঝুঁকি); শুধু `/_next/static` ও আইকন। Worker শুধু production-এ রেজিস্টার হয়; dev-এ আগেরটা মুছে দেয়। এই ফাইলগুলো `src/proxy.ts`-এর matcher থেকে বাদ (লগইন ছাড়া লোড হতে হয়)।
- **যাচাই**: আসল Chrome-এ localhost production build-এ রেজিস্ট্রেশন, শুধু-static cache, অফলাইন পেজ ও নতুন build-এ নিজে থেকে বদল দেখা হয়েছে। **Claude-এর built-in browser pane service worker চালায় না** ("unknown error when fetching the script"), ওখানে পরীক্ষা কোরো না। আসল ফোনে (Android/iPhone) ইনস্টল এখনো পরীক্ষা হয়নি।
- **মোবাইল নিয়ম**: `Card` নিজেই `min-w-0 break-words` (grid-এ লম্বা লেখা পেজ চওড়া করত)। চওড়া টেবিল ফোনে কার্ড-তালিকা (`md:hidden` তালিকা + `hidden md:block` টেবিল, বা `table-cards`)। কথোপকথনে ফোনে অ্যাপের টপ-বার লুকায়, নোট ভাঁজ করা, composer সবসময় নিচে (safe-area সহ)। `viewport-fit=cover`, তাই শেলে `env(safe-area-inset-*)`। ইনবক্স তালিকার সারি: নাম+সময়, প্রিভিউ+সংকেত (মানুষ দরকার, SLA `formatSlaShort`, অপঠিত), আর হালকা এক লাইনে স্টেজ ও দায়িত্ব; "bot বন্ধ" ও চ্যানেলের নাম তালিকায় নেই (হেডারে আছে)। ৩৬০/৪৩০px-এ সব `(app)` পেজে অনুভূমিক স্ক্রল নেই (iframe অডিট)।

## টেকসই job queue (সবশেষে যোগ হয়েছে)

- pg-boss নয়, **নিজস্ব ছোট Postgres queue** (`jobs` টেবিল, `src/core/jobs/`): নতুন লাইব্রেরি ছাড়া, PGlite-তে টেস্ট করা যায়। `enqueue` → `claimNext` (`FOR UPDATE SKIP LOCKED`, দুই worker একই কাজ পায় না) → `complete` / `fail` (১০সে, ২০সে, ৪০সে... সর্বোচ্চ ১০ মিনিট দেরিতে আবার চেষ্টা, `max_attempts`-এর পর ব্যর্থ)। ৫ মিনিটের বেশি `running` থাকা কাজ ক্র্যাশ ধরে আবার নেওয়া হয়।
- Webhook শুধু কাজ queue-তে লেখে (`queueAfterIngest`) ও 200 দেয়। queue লেখা ব্যর্থ হলে আগের মতো `after()`-এ সরাসরি চালায়, bot চুপ হয় না। দুটো queue: `automation` (bot/AI উত্তর), `media` (ফাইল নামানো)। Broadcast আগের মতো নিজের resumable প্রাপক-সারিতে।
- Worker `src/instrumentation.ts` থেকে সার্ভারের প্রসেসে একবার চালু (প্রতি ২ সেকেন্ডে দেখে, নতুন কাজে সাথে সাথে জাগে); `DISABLE_JOB_WORKER=true` দিয়ে বন্ধ। **একাধিক instance চালালেও নিরাপদ** (SKIP LOCKED)।
- **দ্বিতীয় উত্তর ঠেকানো**: automation কাজ ক্র্যাশে আবার চললে `botAlreadyReplied` দেখে, গ্রাহকের মেসেজের পরে bot-এর উত্তর থাকলে ছেড়ে দেয়। Handler **throw করলে** retry; Meta উত্তর ফেরত দিলে retry নয় (দুবার পাঠানোর ঝুঁকি), সেটা মেসেজেই "ব্যর্থ" থাকে।
- পুরনো `done` কাজ ৭ দিন, `failed` ৩০ দিন পরে মোছে। অবস্থা (অপেক্ষায়/চলছে/ব্যর্থ ও শেষ ৫টি কারণ) কনফিগারেশন পেজে।

## ধাপ ১২-র পরের কাজ (২০২৬-১১-১৬ পর্যন্ত)

ধাপ ১৩-র আগে যা যোগ হয়েছে (সবই commit করা, কোড ও টেস্ট সম্পূর্ণ; আসল Meta/AI API-তে যাচাই হয়নি): টিম ম্যানেজমেন্ট ও role (`/settings/team`), দ্রুত উত্তর (`/settings/quick-replies`, `/` দিয়ে), ছুটির বার্তা (`/settings/holidays`), মিডিয়া ডাউনলোড ও ছবি পাঠানো (`/api/media/[id]`), বিশ্লেষণ, bot মোড (বন্ধ / শুধু অফিস-বন্ধে / সবসময়), ইনবক্স থেকে template পাঠানো, Configuration পেজে AI key (Claude/ChatGPT/Gemini), নিজস্ব Postgres job queue, migration `0007`–`0014`। নতুন পরিবেশে (বিশেষ করে live-এ) সব migration প্রয়োগ করতে হবে, নইলে ইনবক্স ভাঙে (`relation "lifecycle_stages" does not exist`)।

### স্প্রিন্ট ১ (`docs/FEATURE_PLAN_SPRINT1.md`, রিপোর্ট `docs/SPRINT1_EXECUTION_REPORT.md`)

- **Unreplied + SLA**: `conversations.last_outbound_message_at` (সব outbound পথে বসে: send, image, template, echo, broadcast; migration-এ ব্যাকফিল)। Unreplied = open + `last_customer_message_at` > `last_outbound_message_at` (বা outbound নেই); `unreadCount` দিয়ে নয়। SLA অপেক্ষা শুধু অফিস সময় (১০–২২, `office-hours.ts`) ও ছুটি (`holidays`) বাদ দিয়ে গোনা (`src/core/inbox/sla.ts`); সবুজ <৫, হলুদ ৫–১৫, লাল >১৫ মিনিট; লেবেল UI-ভাষা অনুযায়ী।
- **লাইফসাইকেল স্টেজ**: `lifecycle_stages` টেবিল (নাম, ৮টি নির্ধারিত রঙের টোকেন, ক্রম, একটিমাত্র ডিফল্ট: partial unique index) আর শুধু `contacts.stage_id`। কন্টাক্টের স্টেজ অ্যাডমিন ও এজেন্ট বদলাতে পারে; স্টেজ তৈরি/বদল/মোছা শুধু অ্যাডমিন (`/settings/stages`)। স্টেজের নাম অ্যাডমিনের লেখা, তাই অনুবাদ হয় না।
- **AI খসড়া** (`src/core/ai/draft.ts`): কখনো নিজে পাঠায় না; গ্রাহকের মেসেজ `<customer_message>`-এ মোড়ানো; প্রতি এজেন্টে মিনিটে ১০টি (মেমরিতে); provider বা জ্ঞানভান্ডার না থাকলে বোতাম নিষ্ক্রিয়। **আসল API key দিয়ে উত্তর যাচাই হয়নি।**
- **ট্রান্সফার** (`transfer.ts`): এজেন্ট শুধু নিজের অ্যাসাইন-করা চ্যাট দিতে পারে, অন্যেরটা শুধু অ্যাডমিন; ট্রান্সফারে `bot_paused = true`; নোট `conversation_notes`-এ।
- **কন্টাক্ট CSV export** (`export.ts`): শুধু অ্যাডমিন, সর্বোচ্চ ৫০০০, ফর্মুলা-ইনজেকশন সুরক্ষা (`=+-@` ইত্যাদির আগে `'`), BOM, প্রতি কন্টাক্টে এক সারি, শেষ-যোগাযোগের তারিখ ফিল্টার।
- **যাচাই বাকি**: এজেন্ট রোলে UI, মোবাইল/dark mode, AI-র আসল উত্তর।
- **স্থগিত**: round-robin (আগে presence লাগবে), কুরিয়ার ফ্রড চেকার (API প্রাপ্যতা ও গোপনীয়তা যাচাই আগে)।
- **শিক্ষা**: `next dev` চলা অবস্থায় `next build` চালালে `.next/dev` টাইপ মুছে গিয়ে type-check ব্যর্থ হয়; build আলাদাভাবে, dev বন্ধ রেখে চালাও। বাংলা `বাতিল` অনুবাদ "Cancelled" (broadcast-এর অবস্থা); বোতামে "Cancel" চাইলে `বাতিল করুন` লেখো।

### Orders (`docs/ORDERS_PLAN.md`, migration `0014`)

- **কী**: গ্রাহকের অর্ডার / অ্যাপয়েন্টমেন্ট / অভিযোগ (`orders.kind`)। কোড `src/core/orders/` (`rules.ts` বিশুদ্ধ নিয়ম, `mutations.ts`, `queries.ts`, `actions.ts`), UI `src/app/(app)/orders/` (`/orders`, popup-এ তৈরি/সম্পাদনা, `?o=<id>` দিয়ে বিস্তারিত popup), ইনবক্সের হেডারে "অর্ডার যোগ" ও গ্রাহকের কন্টাক্ট পেজে তালিকা।
- **ডাটাবেস**: `orders` (ক্রমিক `number` identity কলামে, দেখায় `ORD-0001`), `order_items` (পণ্যের লাইন), `order_events` (ইতিহাস, শুধু যোগ হয়)। টাকা শুধু পূর্ণ টাকা (পয়সা নেই)। **মোট সবসময় সার্ভারে লাইন থেকে হিসাব**, ক্লায়েন্টের মোট বিশ্বাস করা হয় না। `orders.contact_id` `on delete restrict`: অর্ডারওয়ালা কন্টাক্ট মোছা যায় না; merge অর্ডার keep-এর কাছে সরায় (`mergeContacts`)।
- **নিয়ম**: তৈরি ও অবস্থা বদল অ্যাডমিন ও এজেন্ট দুজনেই; তৈরিকারীই ডিফল্ট দায়িত্বে। দায়িত্ব: এজেন্ট শুধু নিজের জন্য নিতে বা নিজেরটা ছাড়তে পারে, অ্যাডমিন যেকোনো সক্রিয় সদস্যকে (`canAssign`)। অবস্থা: খোলা (pending/in_progress) অর্ডার যেকোনো দিকে যায়; **শেষ (resolved/cancelled) অর্ডার শুধু অ্যাডমিন আবার খুলতে পারে** (`pending`-এ), আর শেষ অর্ডারে শুধু নোট বদলানো যায়। মোছা শুধু অ্যাডমিন, শুধু `cancelled` অর্ডার। অবস্থা বদল শর্তসাপেক্ষ update (দুজন একসাথে বদলালে একজন হারে)।
- **সময়**: অ্যাপয়েন্টমেন্টের `datetime-local` মান সবসময় **Dhaka সময় (UTC+6, ছোট-বড় ঘড়ি নেই)** ধরা হয়, সার্ভারের টাইমজোন যাই হোক (`parseOfficeDateTime`/`toOfficeInput`)। তারিখ-ফিল্টারও `OFFICE_TZ`-তে।
- **গ্রাহকের কাছে কিছু যায় না**: অর্ডার তৈরি/বদলে কোনো স্বয়ংক্রিয় মেসেজ নেই (WhatsApp-এ template লাগত, Meta-নির্ভর)। কন্টাক্টের স্টেজও নিজে বদলায় না।
- **এখনো নেই**: পণ্য ক্যাটালগ, অনলাইন পেমেন্ট, কুরিয়ার API (Steadfast/Pathao: API ও গোপনীয়তা আগে যাচাই), অর্ডারের অবস্থা গ্রাহককে জানানো, `/orders`-এর কন্টাক্ট-বাছাইয়ে সর্বশেষ ৩০০ কন্টাক্টের সীমা (বেশি হলে সার্ভার-সার্চ লাগবে)।
- **যাচাই**: `tests/orders.test.ts` (২৩টি, PGlite); ব্রাউজারে অ্যাডমিন ও এজেন্ট দুই রোলে (তৈরি, অবস্থা, নেওয়া/ছাড়া, শেষ অর্ডারের নোট, reopen, বাতিল→মোছা, ইনবক্স ও কন্টাক্ট পেজ, মোবাইল ৩৭৫px)। **dark mode-এ নতুন পেজ আলাদা করে দেখা হয়নি।**
- **শিক্ষা**: ক) টাকার চিহ্ন (৳) i18n টেস্টে "বাংলা" গণ্য হয়, তাই `src/lib/money.ts`-এর `taka()` ব্যবহার করো, কোডে সরাসরি লেখো না। খ) "use client" ফাইলের ধ্রুবক (যেমন লেবেলের map) সার্ভার কম্পোনেন্টে import করলে আসল মান আসে না; সার্ভার-ক্লায়েন্ট দুই জায়গার ধ্রুবক `labels.ts`-এর মতো আলাদা সাধারণ ফাইলে রাখো। গ) একক-টেবিল select-এর raw `sql` সাবকুয়েরিতে `${table.id}` কলাম-নাম ছাড়া বসে, তাই `contacts.id` সরাসরি লেখো (এই মডিউলে একবার ভুলে "Unnamed" দেখিয়েছিল)।

## ভর্তি সাইটের সংযোগ (২০২৬-১২-০৯, migration `0021`, পরিকল্পনা `docs/STUDENT_SUPPORT_PLAN.md`)

- গ্রাহক WhatsApp/Messenger-এ নিজের রেজিস্ট্রেশন নম্বর (`SRI-2284`) বা ১২ ডিজিটের স্টুডেন্ট আইডি **আর** মোবাইল নম্বর দিলে bot `academy.saimum.org`-এর `POST /api/crm/status` ডেকে ধাপ/পেমেন্ট/বকেয়া জানায়। কোড `src/core/integrations/admission/` (`client.ts` সেটিং ও ডাক, `flow.ts` প্রবাহ ও উত্তরের ছাঁচ, `actions.ts`); `run.ts`-এ keyword ও AI-র **আগে** চলে। উত্তরের লেখা নির্ধারিত ছাঁচ, **AI সংখ্যা দেখে না বা লেখে না**।
- সেটিং `app_meta`-তে (`admission_enabled/base_url/key_enc`, key AES-GCM এনক্রিপ্ট), অ্যাডমিন Configuration পেজের "ভর্তি সাইট সংযোগ" কার্ডে। **ডিফল্ট বন্ধ।** ঠিকানা https (বা localhost) হতে হবে।
- নিয়ম: আইডি ও মোবাইল দুটোই লাগে (শেষ ৮টি text মেসেজ থেকে জোড়া লাগে); শুধু একটা মোবাইল নম্বর আগের প্রশ্নের উত্তর না হলে ধরা হয় না। না মিললে কারণ বলে না; ৩ বার না মিললে বা সাইট বন্ধ/ভুল উত্তর দিলে `needs_human` (bot চলে)। আসল নম্বর WhatsApp-এ কথোপকথনের নম্বর দিয়ে নিজে থেকে খোঁজা (স্তর ১) **এখনো নেই**; "আবার যাচাই" বোতামও নেই।
- `contacts.admission_kind/snapshot/checked_at`: যাচাই সফল হলে কর্মীদের জন্য অবস্থার ছবি (ধাপ, পেমেন্ট, বকেয়া; আইডি/মোবাইল রাখা হয় না), ইনবক্সের কথোপকথন-হেডারে চিহ্ন (`admission-chip.tsx`)। কন্টাক্ট পেজে এখনো দেখায় না, স্টেজ নিজে বদলায় না।
- **রেজিস্ট্রেশন নম্বর ভুলে গেলে (২০২৬-১২-১১)**: `forgot.ts` ("ভুলে গেছি" + নম্বর/আইডি শব্দ, বা "রেজিস্ট্রেশন নম্বর কত/বের করে দিন"; "কীভাবে রেজিস্ট্রেশন করব" নয়) → bot মোবাইল ও জন্ম তারিখ চায় (WhatsApp-এ লেখার নম্বর আগে চেষ্টা, না মিললে মোবাইল চায়, সেটা ভুল চেষ্টা গোনা হয় না), তারিখ যেকোনো ধরনে (`birthdate.ts`: বাংলা/ইংরেজি সংখ্যা, `১২-০৫-২০১৪`, `১২ মে ২০১৪`, `12 May 2014`; দিন-মাস-বছর, না মিললে উল্টো ক্রম) ISO-তে সাইটের **`POST /api/crm/status`**-এ (আইডির বদলে) `{mobile, birth_date, name?}` যায়। উত্তর `{found:false}` / স্বাভাবিক status object + `registration_no` / `{found:true, multiple:true}`; একাধিক হলে শিক্ষার্থীর নাম চায়। মিললে নম্বর বলে ও একই উত্তরের অবস্থাও জানায় (এক ডাক)। ৩ বার না মিললে বা সাইট বন্ধ হলে `needs_human`। জন্ম তারিখ DB-তে বা স্ন্যাপশটে রাখা হয় না। **১২ ডিজিটের স্টুডেন্ট আইডি ভোলা**: খোঁজা হয় না, আইডি কার্ডের কথা বলে ও `needs_human`। সাইটে `/status`-এর এই দ্বিতীয় রূপ তৈরি হয়েছে (সাইট-চ্যাটের রিপোর্ট, prompt `docs/ADMISSION_FORGOT_API_PROMPT.md`; সাইটের সীমা: মোবাইল-প্রতি ঘণ্টায় ৫, IP-প্রতি ৩০, ৪২৯ এলে bot "তথ্য আনতে পারছি না" + handoff দেয়; bot একটাই IP থেকে যায়, তাই IP-সীমা পুরো bot-এর জন্য এক)। সাইট deploy হয়েছে কি না ও আসল ডেটায় যাচাই বাকি। আসল সাইটে যাচাই হয়নি (নকল fetch)।
- আবেদনকারীর `departments` আসলে আগ্রহী বিষয়, তাই bot "আপনি যে বিষয়ে আগ্রহী" বলে। `final_exam` ধাপ বাস্তবে `rejected` হয়ে আসে। **আসল সাইট বা আসল key দিয়ে যাচাই হয়নি** (টেস্টে নকল fetch)।

## Docker ছাড়া ডেভ ডাটাবেস

- `npm run dev:db` PGlite (আসল Postgres, WASM) চালায় `.env`-এর `DATABASE_URL`-এর পোর্টে (ওভাররাইড: `DEV_DB_PORT`); ডেটা `.pglite/`-এ (git-এ যায় না)। প্রথমবার `npm run db:seed-dev` ও `scripts/create-user.ts` দরকার।
- **এই মেশিনে (Saiful-এর) একটা নিজস্ব Postgres 5432 পোর্টে চলে** (Windows service, `crm` রোল নেই), তাই `.env`-এ `POSTGRES_PORT=5433` ও `DATABASE_URL`-এ `:5433` রাখা আছে; Docker ও `dev:db` দুটোই 5433 ব্যবহার করে। ওই Postgres-এ হাত দেওয়া যাবে না। `role "crm" does not exist` ত্রুটি মানে অ্যাপ ভুল Postgres-এ (5432) যাচ্ছে।
- **Docker এখন কাজ করছে** (২০২৬-১১-০৭): container `saimum-crm-db-1` (postgres:16-alpine) `127.0.0.1:5433`-এ। `docker` কমান্ড PATH-এ না থাকলে পুরো পাথ: `C:\Users\User\AppData\Local\Programs\DockerDesktop\resources\bin`। Docker Desktop-এর ডিস্ক ইমেজ C: ড্রাইভে থাকে; **C: পূর্ণ হলে** Docker "unable to start" বলে ও image pull `input/output error` দেয় (এটাই আগে ঘটেছিল)। তখন C: খালি করো বা Docker Settings → Resources → Disk image location E: ড্রাইভে সরাও। Docker না চললে `dev:db` ব্যবহার করা যায়।
- ডেভ লগইন (শুধু লোকাল, আসল ইউজার নয়): `admin@dev.local` ও `agent@dev.local`, পাসওয়ার্ড `dev-pass-12345` (`scripts/create-user.ts` দিয়ে বসানো)। আসল admin বানিয়ে এগুলো মুছে ফেলো।
- `npm run db:seed-dev` দুই টেস্ট চ্যানেল ও নমুনা কথোপকথন বসায় (আসল চ্যানেল থাকলে অস্বীকার করে)। Token নকল, তাই উত্তর পাঠালে Meta `Invalid OAuth access token` দেবে।
- শুধু ডেভেলপমেন্টের জন্য; production-এ Docker Compose-এর আসল PostgreSQL।

- `src/db/index.ts` `DATABASE_URL` না থাকলেও import-এ throw করে না (Docker image build-এর জন্য)।
