# Meta App Review — আবার জমা দেওয়ার নির্দেশিকা (pages_manage_metadata ও pages_messaging)

তারিখ: ২০২৬-১২-০৪। জমা দেওয়া হয়েছিল ২০২৬-১২-০৩ (সকাল ০৯:৩৪ GMT+6), ফলাফল ঠিক পরদিন।

## ০. চূড়ান্ত রেকর্ডিং ক্রম (২০২৬-১২-১৪ তারিখে অ্যাপের UI মিলিয়ে দেখা)

নিচের বিস্তারিত অংশের সাথে অমিল হলে এই অংশটাই ধরুন।

**দিন ১ (প্রস্তুতি ও বীজ মেসেজ)**
1. CRM: Automations → Bot ট্যাবে "Saimum Dawah" চ্যানেলের bot Off করে সেভ।
2. পুরো পথ একবার চালিয়ে দেখুন: টেস্ট অ্যাকাউন্ট থেকে মেসেজ → ইনবক্সে আসে, CRM থেকে উত্তর → Messenger-এ পৌঁছায়।
3. তারপর টেস্ট অ্যাকাউন্ট থেকে Page-কে একটা প্রশ্ন পাঠিয়ে **উত্তর না দিয়ে** রাখুন।
4. Meta ড্যাশবোর্ডে Human Agent feature অ্যাড করুন (এখনো অ্যাড করা নেই)।

**দিন ২ (২৫ ঘণ্টা পরে, ৭ দিনের মধ্যে) — এই ক্রমেই**
1. **আগে ভিডিও ৩** (Human Agent)। অন্য ভিডিওর "Hello" আগে পাঠালে ২৪ ঘণ্টার window নতুন হয়ে যায়, নোটিস আর দেখা যায় না।
2. তারপর Facebook → Settings → Business integrations থেকে "Saimum Support" সরান (নইলে অনুমতির dialog আসবে না), Facebook থেকে log out করুন।
3. **ভিডিও ১**: বোতাম "Choose a Page with Facebook" → Facebook লগইন → অনুমতি → "This is a test Page" টিক → Connect → "Connected: Saimum Dawah. The bot is off." → অন্য ব্রাউজার/ফোন থেকে মেসেজ → ইনবক্সে আসা।
4. **ভিডিও ২**: পাঠানো ও Messenger-এ পৌঁছানো (নিচের ছক)।

**রেকর্ডে যা যেন না আসে:** ইনবক্সে আসল WhatsApp গ্রাহকের নাম/নম্বর (চ্যানেল ফিল্টার **Messenger** রাখুন), পাসওয়ার্ড, ইমেইল, Graph API Explorer-এর access token।

## ১. ফলাফল

| Permission | ফল |
| --- | --- |
| `whatsapp_business_messaging` | ✅ অনুমোদিত |
| `whatsapp_business_management` | ✅ অনুমোদিত |
| `pages_show_list` | ✅ অনুমোদিত |
| `pages_read_engagement` | ✅ অনুমোদিত |
| `business_management` | ✅ অনুমোদিত |
| `pages_manage_metadata` | ❌ প্রত্যাখ্যাত |
| `pages_messaging` | ❌ প্রত্যাখ্যাত |

**কারণ দুটোতেই এক:** "Screencast Not Aligned with Use Case Details" (Developer Policy 1.6)। মানে ব্যবহারের উদ্দেশ্য Meta মেনে নিয়েছে ("use case is allowed"), সমস্যা শুধু ভিডিওতে। **অ্যাপের কোডে কোনো ত্রুটি ধরা হয়নি।** তাই নতুন ভিডিও বানিয়ে ওই দুটোর জন্য "Request again" দিলেই হবে; অনুমোদিতগুলো আবার জমা দিতে হবে না।

## ২. Meta ঠিক কী চেয়েছে

**pages_manage_metadata** (রিভিউয়ারের নোট): আবার রেকর্ড করুন
1. আপনার অ্যাপ কোথায় Page-এর ইভেন্টে subscribe করে (বা Page-এর সেটিং বদলায়), আর
2. একটা নমুনা webhook ইভেন্ট (উদাহরণ: নতুন কমেন্টের নোটিফিকেশন) আপনার অ্যাপে এসে পৌঁছাচ্ছে, **যে Page সেটআপের সময় দেখানো হয়েছে সেই একই Page-এর**।

**pages_messaging** (রিভিউয়ারের নোট): ভিডিওতে অ্যাপের UI থেকে একটা মেসেজ পাঠানো আর **একই মেসেজ native Messenger-এ** পৌঁছাতে দেখানো হয়নি। আবার রেকর্ড করুন: (১) asset বাছাই (Page/অ্যাকাউন্ট দৃশ্যমান), (২) অ্যাপ থেকে লাইভ পাঠানো, (৩) native client-এ পৌঁছানো মেসেজ।

**দুটোর জন্যই সাধারণ চাহিদা:** সম্পূর্ণ Meta login flow; ব্যবহারকারী অ্যাপকে অনুমতি দিচ্ছেন (dialog-সহ); পুরো ব্যবহার প্রথম থেকে শেষ; **ইংরেজি UI, ক্যাপশন ও tooltip, বোতামের মানে ব্যাখ্যা**। আমাদের অ্যাপের ডিফল্ট UI ইংরেজি, তাই ভাষা ঠিকই আছে।

> একটা সতর্কতা: রিভিউয়ারের নোটে "কমেন্ট নোটিফিকেশন" নমুনা হিসেবে এসেছে। **আমাদের অ্যাপ কমেন্ট নেয় না** (কমেন্ট ইনবক্স ভবিষ্যতের কাজ)। আমরা Page-কে subscribe করি শুধু `messages`, `message_echoes`, `messaging_postbacks`-এ (`src/channels/messenger/pages.ts`)। তাই ভিডিওতে **মেসেজের webhook** দেখান, আর জমার নোটে কমেন্টের কথা লিখবেন না (যা অ্যাপ করে না, তা দাবি করলে আরেকবার প্রত্যাখ্যান হতে পারে)।

## ৩. রেকর্ডিংয়ের আগে (প্রস্তুতি)

- [ ] **একটা টেস্ট Page** ব্যবহার করুন (আসল Saimum Page নয়; প্রজেক্টের নিয়ম)। অ্যাপে "This is a test page" টিক দিয়ে যুক্ত হবে।
- [ ] "গ্রাহক" হিসেবে এমন একটা Facebook অ্যাকাউন্ট নিন যার Meta App-এ **Tester/Developer role** আছে (অ্যাপ Development mode-এ থাকলে শুধু তারাই মেসেজ পাঠাতে/পেতে পারে)।
- [ ] **ভিপিএস-এর সাইট `https://crm.saimum.org`-এ** রেকর্ড করুন (লোকালহোস্ট নয়), যাতে URL-এ আসল ডোমেইন দেখা যায়। ডেভ সার্ভারের নকল token-এ মেসেজ পৌঁছায় না।
- [ ] আগে নিজে একবার পুরোটা চালিয়ে দেখুন: Facebook Login, Page তালিকা, সংযুক্ত করা, Messenger থেকে মেসেজ পাঠালে ইনবক্সে আসা, ইনবক্স থেকে উত্তর Messenger-এ পৌঁছানো। এর কোনোটা কাজ না করলে ভিডিও বানিয়ে লাভ নেই।
- [ ] Meta Developer Dashboard-এ webhook URL (`https://crm.saimum.org/api/webhooks/messenger`) ও verify token ঠিক আছে কি না, আর `META_APP_SECRET` সার্ভারের `.env`-এ আছে কি না দেখুন (না থাকলে সব webhook বাতিল হয়)।
- [ ] অ্যাপের ভাষা **English** রাখুন (সাইডবারের language বোতাম), ব্রাউজারের ভাষাও English।
- [ ] রেকর্ডার: Windows-এ OBS বা Win+G; রেজোলিউশন অন্তত ১২৮০×৭২০; ক্যাপশন যোগ করতে Clipchamp বা CapCut। ভিডিও ৫ মিনিটের মধ্যে রাখা ভালো।
- [ ] নিজের ব্যক্তিগত তথ্য (পাসওয়ার্ড, অন্য ট্যাব, ইমেইল) পর্দায় রাখবেন না।

## ৪. ভিডিও ১ — pages_manage_metadata

**লক্ষ্য:** লগইন → অনুমতি দেওয়া → অ্যাপ Page-কে subscribe করছে → একই Page-এর ইভেন্ট অ্যাপে আসছে।

| # | দৃশ্য | পর্দায় যা থাকবে | ক্যাপশন (ইংরেজি, ভিডিওর ওপর লিখুন) |
| --- | --- | --- | --- |
| ১ | শুরু | `crm.saimum.org`-এ লগইন করা অ্যাডমিন, Settings → Channels | "Saimum CRM: a shared inbox for Facebook Page Messenger. We use pages_manage_metadata to subscribe a Page to our webhook." |
| ২ | Meta login | "Pick a page with Facebook" বোতাম চাপা → Facebook Login ডায়ালগ → অনুমতির তালিকা (pages_show_list, pages_messaging, pages_manage_metadata) → Continue | "The admin logs in with Facebook and grants the requested permissions." (ডায়ালগ ধীরে দেখান, থামুন) |
| ৩ | Page বাছাই | অ্যাপে Page-এর তালিকা, টেস্ট Page-এর নামসহ; "This is a test page" টিক; Connect চাপা | "The admin selects this Page. The name of the Page is shown here." |
| ৪ | **Subscribe হওয়া** | সফল বার্তা "Connected: <Page নাম>"; তারপর Meta-র প্রমাণ: Graph API Explorer-এ `GET /{page-id}/subscribed_apps` (Page token দিয়ে) যেখানে আমাদের অ্যাপ ও fields `messages, message_echoes, messaging_postbacks` দেখা যায়; অথবা Dashboard → Webhooks → Page | "On Connect, our server calls POST /{page-id}/subscribed_apps. The Page is now subscribed to: messages, message_echoes, messaging_postbacks." |
| ৫ | **Webhook ইভেন্ট** | পাশাপাশি দুই উইন্ডো: বাঁয়ে Messenger-এ টেস্ট অ্যাকাউন্ট থেকে ওই **একই Page**-কে "Hello" পাঠানো (Page-এর নাম হেডারে); ডানে CRM ইনবক্সে কয়েক সেকেন্ডে কথোপকথন দেখা দেওয়া, চ্যানেলের নামে একই Page | "A customer sends a message to the same Page. Our webhook receives the event and the message appears in the inbox within seconds." |
| ৬ | শেষ | ইনবক্সে মেসেজের পাশে চ্যানেল ও সময় | "This is how the app uses pages_manage_metadata: to receive the Page's messaging events." |

## ৫. ভিডিও ২ — pages_messaging

**লক্ষ্য:** Page দৃশ্যমান → অ্যাপ থেকে লাইভ পাঠানো → একই মেসেজ native Messenger-এ।

| # | দৃশ্য | পর্দায় যা থাকবে | ক্যাপশন |
| --- | --- | --- | --- |
| ১ | Asset বাছাই | Settings → Channels-এ সংযুক্ত টেস্ট Page (নামসহ, "active"); পুরো লগইন flow আবার সংক্ষেপে দেখাতে পারেন | "The connected asset is this Facebook Page." |
| ২ | গ্রাহক মেসেজ দেয় | Messenger-এ টেস্ট অ্যাকাউন্ট থেকে Page-কে একটা প্রশ্ন; ইনবক্সে আসা (এতে ২৪ ঘণ্টার window খোলে, তাই উত্তর পাঠানো যাবে) | "A customer asks a question on Messenger. It appears in the inbox." |
| ৩ | **অ্যাপ থেকে পাঠানো (লাইভ)** | কথোপকথন খুলে উত্তর লেখা, যেমন "Hello! This is a reply from Saimum CRM (test)." → **Send** চাপা; মেসেজের অবস্থা sent দেখা | "The agent types a reply and presses Send. The app calls the Send API with pages_messaging." |
| ৪ | **native client-এ পৌঁছানো** | Messenger (messenger.com বা ফোনের অ্যাপ) যেখানে ওই Page-এর চ্যাটে **হুবহু একই লেখা** এসেছে; Page-এর নাম ওপরে | "The same message is delivered in the native Messenger client." |

**গুরুত্বপূর্ণ:** ধাপ ৩ আর ৪ একটানা, কাটছাঁট ছাড়া, যাতে বোঝা যায় এটা লাইভ। বাংলা নয়, ইংরেজি লেখা পাঠান।

## ৬. জমার নোট (Submission notes: কপি করে বসান)

**pages_manage_metadata:**
> Saimum CRM is an internal shared inbox for our business's Facebook Page Messenger. An admin connects a Page through Facebook Login. We use pages_manage_metadata only to subscribe that Page to our webhook (POST /{page-id}/subscribed_apps with fields messages, message_echoes, messaging_postbacks), so that customer messages sent to the Page reach our inbox. The screencast shows the full login and permission grant, the Page being subscribed, and a message sent to the same Page arriving in our app. The app UI is in English.

**pages_messaging:**
> Our agents reply to customers who message our Facebook Page, from the CRM inbox. The screencast shows the connected Page, a customer message arriving, an agent sending a reply from the app UI (live), and the same reply appearing in the native Messenger client. We reply within the 24-hour standard messaging window; after it, only a human agent replies, using the human agent tag (requested separately).

(দুটোতেই লিখুন যে অ্যাপ Facebook Login ব্যবহার করে, server-to-server বা system user token নয়, তাই login flow দৃশ্যমান।)

## ৭. জমা দেওয়ার পরের ধাপ

1. Developer Dashboard → App Review → Permissions and features → ওই দুটোতে নতুন ভিডিও ও নোট বসিয়ে **Request again**।
2. ফলাফল আসা পর্যন্ত আবার ভিপিএস-এর সংস্করণে বড় বদল করবেন না (আগের নিয়ম)।
3. দুটোই অনুমোদিত হলে `docs/GO_LIVE_CHECKLIST.md`-এর ধাপ ২ থেকে শুরু।

## ৮. আমরা চাইলে অ্যাপে যা যোগ করতে পারি (ভিডিও আরও পরিষ্কার করতে)

- চ্যানেল কার্ডে "Subscribed events: messages, message_echoes, messaging_postbacks" লেখা (রিভিউয়ার সরাসরি দেখতে পাবেন subscribe কোথায় হয়)।
- চ্যানেল কার্ডে "Last event received: <সময়>" (সর্বশেষ আসা মেসেজের সময় থেকে, নতুন টেবিল লাগে না)।
এগুলো ভিপিএস-এ তুলতে হবে, তাই ভিডিওতে দেখাতে চাইলে আগে deploy করতে হবে; না চাইলে বাদ দেওয়া যায়।

## ৯. Human Agent feature (তৃতীয় ভিডিও, একই জমায় দিন)

আমাদের Messenger উত্তর ২৪ ঘণ্টার পরেও (৭ দিন পর্যন্ত) মানুষ দিতে পারে `HUMAN_AGENT` tag দিয়ে। Meta-র Features Reference-এ "Human Agent" আলাদা feature হিসেবে আছে, তার জন্য আলাদা screencast-সহ রিভিউ লাগে। **আপনি এটা এখনো জমা দেননি।** `pages_messaging` অনুমোদন হলেও এটা ছাড়া ২৪ ঘণ্টা পরের উত্তর কাজ নাও করতে পারে।

**Meta ডকে যা নিশ্চিত পাওয়া গেছে (features-reference ও policy-overview পেজ):**
- tag-টা ২৪ ঘণ্টার উত্তর-সীমা ৭ দিনে বাড়ায়, গ্রাহকের শেষ মেসেজ থেকে গোনা।
- ব্যবহারের উদ্দেশ্য: সাধারণ ২৪ ঘণ্টায় যে সমস্যা মেটানো যায়নি, সেখানে মানুষের সহায়তা। অ্যাপে/গ্রাহকের কাছে জানানো থাকতে হবে যে ২৪ ঘণ্টার পরে ব্যবসা সরাসরি inbox-এ উত্তর দেবে।
- **Screencast-এ দেখাতে হবে:** মানুষ এজেন্ট ব্যবসার অ্যাপ থেকে Messenger গ্রাহককে উত্তর দিচ্ছে, **গ্রাহকের শেষ মেসেজের ৭ দিনের মধ্যে**, হাতে লিখে ও হাতে পাঠিয়ে; আর মেসেজটা গ্রাহকের inbox-এ পৌঁছেছে। **একটানা এক টেকে**, স্ক্রিনশট যথেষ্ট নয়।
- রিভিউয়ার যেন অ্যাপে feature-টা পরীক্ষা করতে পারেন; না পারলে অনুমোদন হয় না।
- Tag শুধু অনুমোদিত ব্যবহারে। আমাদের bot কখনো `humanAgent` দেয় না (কোডে বাধ্যতামূলক), শুধু মানুষ দেয়, তাই নীতির সাথে মেলে।
- জমার সংখ্যায় সীমা: একসাথে ৩টি জমা চলতে পারে, আর ৩০ দিনে ১৫টি।

**অনিশ্চিত (ডকের পেজ খালি এসেছিল):** tag-এর লেখার ঠিক রূপ। Meta-র features-reference-এ ছোট হাতের `human_agent` লেখা, আমাদের কোডে `HUMAN_AGENT` (`src/channels/messenger/sender.ts`)। প্রথম আসল পরীক্ষায় API ত্রুটি দিলে এটাই প্রথম দেখবেন।

**ভিডিও ৩ রেকর্ডের কৌশল:** একটা কথোপকথন লাগবে যেখানে গ্রাহকের শেষ মেসেজ **২৪ ঘণ্টার বেশি কিন্তু ৭ দিনের কম** পুরনো। তাই রেকর্ডের **অন্তত ২৫ ঘণ্টা আগে** টেস্ট অ্যাকাউন্ট থেকে Page-কে একটা প্রশ্ন পাঠিয়ে রাখুন।

| # | দৃশ্য | ক্যাপশন |
| --- | --- | --- |
| ১ | ইনবক্সে ওই কথোপকথন; দেখা যায় শেষ মেসেজ ২৪ ঘণ্টার বেশি পুরনো (সময়সহ) | "The customer's last message is older than 24 hours but within 7 days." |
| ২ | কথোপকথনের নিচে অ্যাপের নীল নোটিস (ইংরেজি UI-তে): "The 24 hours have passed. You can still reply (Human Agent) until <সময়>." (`conversation-view.tsx`-এ আছে) | "The standard window has ended. A human agent can still reply within 7 days with the human agent tag." |
| ৩ | এজেন্ট হাতে লিখে উত্তর পাঠায় | "A human agent types the reply manually and presses Send." |
| ৪ | **একটানা**: Messenger-এ একই উত্তর পৌঁছেছে | "The same reply is received in the customer's Messenger inbox." |

**জমার নোট (Human Agent):**
> Our team replies to customers who messaged our Facebook Page, from our CRM inbox. When a customer's issue cannot be resolved within the 24-hour window, a human agent replies manually (typed and sent by the person, never by a bot) within 7 days of the customer's last message, using the human agent tag. Our automated bot never uses this tag. The screencast shows the manual reply sent from the app and received in the customer's Messenger inbox.

## ১০. Meta ডক মিলিয়ে যা জানা গেল (২০২৬-১২-০৪)

ডক পড়া হয়েছে স্বয়ংক্রিয়ভাবে; কিছু পেজ খালি (JavaScript-নির্ভর) বা ৪০৪ এসেছে, তাই নিচে "নিশ্চিত" আর "অনিশ্চিত" আলাদা।

**নিশ্চিত:**
- **Standard vs Advanced access:** Standard শুধু অ্যাপের role-ধারীদের (Admin/Developer/Tester) জন্য। Advanced যেকোনো ব্যবহারকারীর জন্য, লাগে Business Verification (আপনার আছে) ও App Review। Webhook-এও একই: অচেনা গ্রাহকের মেসেজ পেতে Advanced লাগে। অর্থাৎ **Messenger-এ আসল গ্রাহকের জন্য `pages_messaging` অনুমোদন ছাড়া চলবে না।**
- অ্যাপ শুধু role-ধারীরা ব্যবহার করলে Standard-ই যথেষ্ট।
- **WhatsApp খরচ:** প্রতি মেসেজ ভিত্তিতে (২০২৫-০৭-০১ থেকে কথোপকথন-ভিত্তিক নয়)। খরচ লাগে: marketing, utility, authentication template, আর বিনামূল্যে সীমার বাইরের service মেসেজ। বিনামূল্যে: গ্রাহক থেকে ব্যবসায় মেসেজ; খোলা service window-এর ভেতরে utility; প্রতি নম্বরে মাসে প্রথম ১,০০০ service মেসেজ (২০২৬-১০-০১ থেকে)। শুধু পৌঁছানো মেসেজে চার্জ। দর বাজার ও ধরন অনুযায়ী, পেজে সংখ্যা ছিল না, Meta-র rate card CSV দেখতে হবে।
- **Payment method:** Solution Partner না হলে ব্যবসাকে Messaging অ্যাকাউন্টে payment method যুক্ত করতে হবে। পেজ সতর্ক করছে payment method না থাকলে ২০২৬-১০-০১-এর পর service মেসেজও আটকে যায়।
- **Coexistence:** Embedded Signup-এর একটা কনফিগারেশন (`featureType: "whatsapp_business_app_onboarding"`; v5-এ ডিফল্ট)। WhatsApp Business অ্যাপের সংস্করণ **২.২৪.১৭ বা তার বেশি** লাগে। সংযোগের **২৪ ঘণ্টার মধ্যে** contact ও history sync করতে হয়। Coexistence নম্বরের throughput স্থির ২০ মেসেজ/সেকেন্ড। Cloud API-তেও ২৪ ঘণ্টার window প্রযোজ্য।
- Embedded Signup দিয়ে গ্রাহক onboard করতে প্রতিটা permission-এ Advanced access লাগে (আমাদের দুটো WhatsApp permission অনুমোদিত)। Business Verification onboard-এ বাধ্যতামূলক নয়; না থাকলে ৭ দিনে ১০টি নতুন অ্যাকাউন্টের সীমা, থাকলে ২০০।
- **Embedded Signup v2 ও v3 ২০২৬-১০-১৫ তারিখে বন্ধ হয়ে গেছে।** (নিচে করণীয়।)

**অনিশ্চিত:**
- **Tech Provider শর্ত:** Coexistence পেজের শর্ত তালিকায় লেখা "You must already be a Solution Partner or Tech Provider"। নিজের নম্বর নিজের অ্যাপ দিয়ে সংযোগে এটা লাগে কি না, পেজে সরাসরি বলা নেই। Meta-র Tech Provider শর্তাবলি গ্রহণ করা আছে কি না আপনার Business Settings-এ দেখুন।
- অ্যাপ **Unpublished (Development) থাকলে** আসল গ্রাহকের সাথে WhatsApp চলবে কি না। ডক বলছে Live-এ যেতে হবে "App Review শেষ করার পরে" (পরামর্শ), এবং Messenger webhook-এর পূর্বশর্তে "Publish your Meta app" আছে। Publish-এর আগে App Review বাধ্যতামূলক কি না, ডকে নেই।
- `pages_manage_metadata` আলাদা অনুমোদন লাগে কি না তা ডকে স্পষ্ট নয় (যদিও আপনার ক্ষেত্রে রিভিউ হয়েছে ও ভিডিও চেয়েছে)।
- Page admin অ্যাপ-role গণ্য হয় কি না।
- Messaging limit-এর ধাপ-সংখ্যা।
