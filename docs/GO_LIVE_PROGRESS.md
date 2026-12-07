# Go-live অগ্রগতি (ধাপ ১–৮)

শেষ হালনাগাদ: ২০২৬-১২-০৪। 👤 = আপনার কাজ, 🤖 = আমার কাজ।
চিহ্ন: [x] শেষ, [~] আংশিক বা যাচাই বাকি, [ ] বাকি।
প্রতিটা কাজ শেষ হলে এখানে টিক দিন বা আমাকে বলুন, আমি হালনাগাদ করব।
(প্রযুক্তিগত চেকলিস্ট: `docs/GO_LIVE_CHECKLIST.md`)

## ধাপ ১ — Meta-তে দেখে নেওয়া
- [~] ১. Tech Provider শর্ত: ইচ্ছাকৃতভাবে এখনো গ্রহণ করা হয়নি। Embedded Signup/Coexistence আটকালে তখন "Yes"।
- [~] ২. Embedded Signup সংস্করণ v4/v5: নতুন configuration (`1655595849220320`) তৈরি হয়েছে, সংস্করণ আলাদা করে দেখা হয়নি।
- [x] ৩. WhatsApp অ্যাকাউন্টে payment method, Currency BDT, Timezone Asia/Dhaka (আপনি করেছেন বলেছেন)।
- [x] ৪. ফোনে WhatsApp Business অ্যাপ সর্বশেষ সংস্করণে।
- [x] ৫. Publish: পরিকল্পনায় "এখন নয়" ছিল, কিন্তু আসল webhook আসতে Live লাগে বলে ২০২৬-১২-০৪ তারিখে Publish করা হয়েছে।

## ধাপ ২ — ভিপিএস-এ নতুন সংস্করণ
- [x] ১. ব্যাকআপ: ডাটাবেসে কিছু নেই বলে আপনি বাদ দিয়েছেন (আসল ডেটা আসার আগে ব্যাকআপ-ব্যবস্থা লাগবে, ধাপ ৮)।
- [x] ২. নতুন কোড তোলা (Coolify, commit `40ffa86`), migration `0007`–`0014` প্রয়োগ (২০২৬-১২-০৪), `.env` ঠিক (`META_WEBHOOK_VERIFY_TOKEN`, `META_ES_CONFIG_ID`, `ALLOW_REAL_CHANNEL_CONNECT=true`)।
- [x] ২ক. Redeploy হয়েছে: commit `9de44a9` (WhatsApp বোতামের SDK ঠিক) লাইভ।
- [x] ৩. লগইন ঠিক আছে।
- [x] ৪. ডেভ ইউজার: লাইভ সাইটের Team পেজে নেই (শুধু লোকাল ডেটা ছিল)।
- [ ] ৫. Gemini key বাতিল করে নতুন নেওয়া (শুধু Configuration পেজে বসাবেন)।
- [x] ৬. Persistent volume `saimum-media` → `/data/media` ও `MEDIA_DIR=/data/media` বসানো, Redeploy হয়েছে (২০২৬-১২-০৪)। ছবি পাঠিয়ে লেখা যাচ্ছে কি না দেখা বাকি।

## ধাপ ৩ — Messenger টেস্ট (টেস্ট Page দিয়ে)
- [~] ১. টেস্ট Page "Saimum Dawah" যুক্ত, Test/Active দেখাচ্ছে।
- [ ] ২. টেস্ট অ্যাকাউন্ট থেকে মেসেজ → ইনবক্সে আসে?
- [ ] ৩. CRM থেকে উত্তর → Messenger-এ পৌঁছায়?
- [ ] ৪. ⏰ Human Agent ভিডিওর জন্য একটা মেসেজ পাঠিয়ে উত্তর না দিয়ে রাখা (২৫ ঘণ্টা আগে)।

## ধাপ ৪ — তিনটা ভিডিও (`docs/META_APP_REVIEW_RESUBMIT.md`)
- [ ] ভিডিও ১: Page সংযোগ ও মেসেজ আসা
- [ ] ভিডিও ২: CRM থেকে পাঠানো ও Messenger-এ একই মেসেজ
- [ ] ভিডিও ৩: ২৫ ঘণ্টা পুরনো কথোপকথনে হাতে উত্তর (Human Agent)
- [ ] ইংরেজি ক্যাপশন যোগ

## ধাপ ৫ — Meta-তে আবার জমা
- [ ] তিনটা একসাথে "Request again", নোট কপি করে বসানো। প্রত্যাখ্যাত: `pages_manage_metadata`, `pages_messaging`, আর নতুন Human Agent।

## ধাপ ৬ — WhatsApp চালু (অপেক্ষার সময়ে)
- [x] Webhook verify হয়েছে (`https://crm.saimum.org/api/webhooks/whatsapp`)।
- [x] ৫টি field সাবস্ক্রাইব: `messages`, `smb_message_echoes`, `history`, `smb_app_state_sync`, `message_template_status_update`।
- [ ] ১. Meta-র টেস্ট নম্বরে পরীক্ষা (এখন আসল নম্বরে সরাসরি যাওয়ার কথা চলছে, ঝুঁকি বুঝে সিদ্ধান্ত)।
- [ ] ২. ভুল বেরোলে 🤖 ঠিক করা।
- [ ] ৩. আসল নম্বর Coexistence-এ যুক্ত (আপনার স্পষ্ট "হ্যাঁ", bot বন্ধ, QR স্ক্যান; SMS/কল code চাইলে থামুন)।
- [ ] ৪. যুক্ত করার ২৪ ঘণ্টার মধ্যে contact ও history sync।
- [ ] ৫. প্রথম ১–২ সপ্তাহ শুধু মানুষ উত্তর।
- [ ] ৬. তারপর bot ধাপে ধাপে: শুধু অফিস বন্ধে, পরে সবসময়।
- [ ] ৭. যুক্ত হওয়ার পর `ALLOW_REAL_CHANNEL_CONNECT=false` আবার।

## ধাপ ৭ — Meta অনুমোদন দিলে (Messenger)
- [ ] আসল Facebook Page যুক্ত (আগে টেস্ট Page-এ আবার পরীক্ষা)
- [ ] Human Agent পরীক্ষা (২৪ ঘণ্টা পরের কথোপকথনে উত্তর যায় কি না)
- [ ] bot প্রথমে বন্ধ, পরে ধাপে ধাপে
- [x] Publish (Live): করা হয়েছে (ধাপ ১.৫ দেখুন)

## ধাপ ৮ — যেকোনো সময়
- [ ] জ্ঞানভান্ডারে সঠিক তথ্য (দাম, তারিখ, ঠিকানা)
- [ ] আসল AI key বসিয়ে উত্তরের মান দেখা
- [ ] কর্মীদের অ্যাকাউন্ট খোলা
- [ ] ডাটাবেস ব্যাকআপ প্রতিদিন চালু করা (এখন নেই)
- [ ] 🤖 ফোনের ছোট UI সমস্যা, Facebook কমেন্ট ফিচার, নতুন কাজ
- [ ] Facebook Login সেটিংয়ে Data Deletion URL (`https://crm.saimum.org/data-deletion`) বসানো; Deauthorize ঐচ্ছিক

## শিক্ষা / ঝুঁকি (২০২৬-১২-০৪)
- Redeploy-তে migration নিজে চলে না। চালাতে হয়: `docker exec -w /app $(docker ps -qf name=huhqr4wpqwkaivwoyoej7bjp) npm run db:migrate` (ভিপিএস-এর টার্মিনালে)। অ্যাপের ডাটাবেস container: `4sxv22kya6iuwnfxy9zbplmm` (postgres:18)।
- Coolify-তে env বদলালে Restart যথেষ্ট নয়, Redeploy লাগে।
- Facebook SDK দুই বোতামে একসাথে লোড করলে একটা আটকে যেত; এখন `src/lib/facebook-sdk.ts` একবারই লোড করে।

## Meta সাপোর্ট কেস (২০২৬-১২-০৪)
- Meta Pro Team (এজেন্ট Fabio), রেফারেন্স ID `1955870549125053`।
- সমস্যা: Embedded Signup-এর শেষ ধাপে #3441128 (অ্যাপ ও WABA একই Portfolio-তে), তাই `smb_app_data` ত্রুটি 131000 subcode 10; ইতিহাস ও কন্টাক্ট সিঙ্ক হচ্ছে না। সিঙ্কের সময়সীমা ২০২৬-১২-০৫ বিকেল ৫:৪৮।
- WABA `435891169602556`, নম্বর ID `481955834991236` (`CONNECTED`, `is_on_biz_app: true`)। CRM চ্যানেল token দিয়ে যুক্ত (bot বন্ধ)।
