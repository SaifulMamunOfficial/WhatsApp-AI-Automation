# Messenger টেস্ট — ধাপে ধাপে (শুধু টেস্ট Page "Saimum Dawah")

সাইট: https://crm.saimum.org  (অ্যাপের ভাষা **English** রাখুন)

> ⚠️ **আসল Page (Saimum Shilpigosthi, Saimum KIDS) কখনো যুক্ত করবেন না।**
> ⚠️ **Facebook-এর ধাপগুলোতে আপনাকে নিজে থাকতে হবে** (লগইন, অনুমতি দেওয়া, Messenger থেকে মেসেজ)। এগুলো আমি করতে পারি না।

## আগে ঠিক করে নিন
- [ ] "গ্রাহক" হিসেবে একটা Facebook অ্যাকাউন্ট নিন। এটার Meta অ্যাপে **Tester বা Developer role** থাকতে হবে। (অ্যাপের `pages_messaging` অনুমোদন না আসা পর্যন্ত শুধু role-ধারীরা মেসেজ পাঠাতে পারে।)
- [ ] Settings → Channels-এ "Saimum Dawah" **Active** আছে কি না দেখুন।
- [ ] Meta Dashboard → Webhooks → Page: URL `https://crm.saimum.org/api/webhooks/messenger`, ক্ষেত্র `messages`, `message_echoes`, `messaging_postbacks`।
- [ ] সার্ভারে `META_APP_SECRET` ও `META_APP_ID` বসানো আছে কি না (না থাকলে সব webhook বাতিল হবে)।

## ক) গ্রাহক মেসেজ পাঠায় → ইনবক্সে আসে
1. টেস্ট অ্যাকাউন্টে Messenger খুলুন (messenger.com বা ফোন)।
2. "Saimum Dawah" Page-এ গিয়ে লিখুন: `Hello, test 1` এবং পাঠান।
3. CRM-এ `/inbox` খুলুন।
4. ১০ সেকেন্ডের মধ্যে নতুন কথোপকথন আসার কথা (Messenger ট্যাগসহ)।
5. খুলে দেখুন লেখা `Hello, test 1` ঠিক আছে।

কিছু না এলে: Meta Dashboard-এ webhook-এর "Test" চালান, আর Coolify-র লগে `/api/webhooks/messenger` দেখুন।
> মনে রাখুন: গ্রাহকের নাম এখন দেখাবে না, নামের জায়গায় নম্বর (PSID) দেখাতে পারে। কোডে এখনো Graph থেকে নাম আনা হয়নি।

## খ) CRM থেকে উত্তর → Messenger-এ পৌঁছায়
1. ইনবক্সে ওই কথোপকথন খুলুন।
2. ইংরেজিতে লিখুন: `Hello! This is a reply from Saimum CRM (test).`
3. **Send** চাপুন। মেসেজের অবস্থা `sent` হবে।
4. Messenger-এ দেখুন একই লেখা এসেছে।
5. ইনবক্সে একই মেসেজ **দুবার** দেখালে জানাবেন (echo মেলানোর ভুল)।
6. লাল ত্রুটি এলে লেখাটা আমাকে দিন। বিশেষ করে `(#10)` বা `tag` সংক্রান্ত হলে।

## গ) ২৫ ঘণ্টা অপেক্ষার মেসেজ (Human Agent ভিডিওর জন্য)
1. **ভিডিও রেকর্ডের কমপক্ষে ২৫ ঘণ্টা আগে** টেস্ট অ্যাকাউন্ট থেকে Page-কে একটা প্রশ্ন পাঠান। যেমন: `What are your opening hours?`
2. CRM-এ এই কথোপকথনে **উত্তর দেবেন না**। bot বন্ধ আছে কি না দেখুন (Settings → Automations)।
3. আজকের সময় লিখে রাখুন: ______ ।
4. ২৫ ঘণ্টা পরে (কিন্তু ৭ দিনের মধ্যে) ইনবক্সে ওই কথোপকথন খুলুন। নিচে নীল নোটিস থাকার কথা: *"The 24 hours have passed. You can still reply (Human Agent) until …"*
5. হাতে লিখে উত্তর পাঠান, Messenger-এ পৌঁছানো দেখুন।
6. ত্রুটি এলে (যেমন tag গ্রহণ হয়নি) লেখাটা আমাকে দিন। অ্যাপে Human Agent feature অনুমোদন না হলে Meta আটকাতে পারে। এটা আগে থেকেই সম্ভব, ভিডিও তখন সফল-ক্ষেত্র দেখাবে না।

## ঘ) তিনটা রেকর্ডিং (বিস্তারিত: `docs/META_APP_REVIEW_RESUBMIT.md` ধারা ৪, ৫, ৯)
সব ভিডিও: `https://crm.saimum.org`-এ, **English UI**, ≥১২৮০×৭২০, ৫ মিনিটের কম, পাসওয়ার্ড বা অন্য ট্যাব না দেখিয়ে। ইংরেজি ক্যাপশন লিখুন।

**ভিডিও ১ — pages_manage_metadata**
1. লগইন করা অ্যাডমিন, Settings → Channels।
2. "Pick a page with Facebook" চেপে Facebook Login ও **অনুমতির ডায়ালগ ধীরে দেখান**।
3. Page বেছে "This is a test page" টিক দিয়ে Connect, সফল বার্তা।
4. Subscribe-এর প্রমাণ: Graph API Explorer-এ `GET /{page-id}/subscribed_apps` (বা Dashboard → Webhooks)। `messages, message_echoes, messaging_postbacks` দেখা যায়।
5. পাশাপাশি দুই উইন্ডো: **একই Page**-কে মেসেজ পাঠানো, CRM ইনবক্সে কয়েক সেকেন্ডে আসা।
(কমেন্টের কথা বলবেন না, অ্যাপ কমেন্ট নেয় না।)

**ভিডিও ২ — pages_messaging**
1. সংযুক্ত Page (নামসহ) দেখান।
2. গ্রাহক Messenger থেকে প্রশ্ন পাঠায়, ইনবক্সে আসে।
3. **একটানা, কাটছাঁট ছাড়া:** CRM থেকে ইংরেজি উত্তর লিখে Send → Messenger-এ **হুবহু একই লেখা** পৌঁছানো (Page-এর নাম দৃশ্যমান)।

**ভিডিও ৩ — Human Agent**
1. ইনবক্সে ২৫ ঘণ্টার পুরনো কথোপকথন, শেষ গ্রাহক-মেসেজের সময়সহ।
2. নীল নোটিস দেখান ("The 24 hours have passed…")।
3. হাতে লিখে উত্তর পাঠান ও **একটানা** Messenger-এ পৌঁছানো দেখান।

ভিডিও বানানোর পর `docs/GO_LIVE_PROGRESS.md`-এ টিক দিন, তারপর Meta-তে "Request again"।
