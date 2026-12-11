import { toAscii } from "./flow-text";

// "I forgot my registration number": the bot looks it up from mobile + birth date (the same two
// things the site's own "forgot" button asks), deterministically. Student IDs are not looked up:
// those people already hold an ID card, so a person helps.

export const FORGOT_ASK_MOBILE = "আবেদনের সময় যে মোবাইল নম্বর দিয়েছিলেন, সেটা লিখুন।";
export const FORGOT_ASK_DOB = "শিক্ষার্থীর জন্ম তারিখ লিখুন (যেমন ১২-০৫-২০১৪)।";
export const FORGOT_BAD_DOB = "জন্ম তারিখটা বুঝতে পারিনি। দিন-মাস-বছর আকারে লিখুন, যেমন ১২-০৫-২০১৪।";
export const FORGOT_ASK_NAME = "এই তথ্যে একাধিক আবেদন পাওয়া গেছে। শিক্ষার্থীর নামটা লিখুন।";
export const FORGOT_NOT_MATCHED = "তথ্য মেলেনি। মোবাইল নম্বর আর জন্ম তারিখ (দিন-মাস-বছর) আবার দেখে লিখুন।";
export const FORGOT_STUDENT = "স্টুডেন্ট আইডি আপনার আইডি কার্ডে দেওয়া আছে। কার্ড খুঁজে না পেলে আমাদের একজন প্রতিনিধি আপনাকে জানাবেন।";

export const FORGOT_STATES: string[] = [FORGOT_ASK_MOBILE, FORGOT_ASK_DOB, FORGOT_BAD_DOB, FORGOT_ASK_NAME, FORGOT_NOT_MATCHED];

const FORGOT = /ভুল(ে)?\s*(গে|গি|যা)|মনে\s*(নেই|নাই|পড়ছে\s*না|পড়ছেনা)|হারিয়ে|জানি\s*না|জানিনা|খুঁজে\s*পাচ্ছি|পাচ্ছি\s*না|পাইনা|\b(?:vule|bhule|bule|vul|bhul)\s*(?:gechi|gesi|gese|giyechi|giyechhi|gechhi|gisi|jai|gelam)\b|\bmone\s*(?:nei|nai|nay|ney)\b|\bhariye\b|\bjani\s*na\b|forgot|forgotten|\blost\b|don'?t\s*(remember|know)|can'?t\s*(find|remember)/i;
const NUMBERISH = /নম্বর|নাম্বার|নং|আইডি|\bid\b|number|nambar|nomber|\bno\b/i;
const REGISTRATION = /রেজিস্ট্রেশন|রেজিষ্ট্রেশন|রেজিঃ|রেজি\b|registration|\breg\b|আইডি|\bid\b/i;
const ASK_VALUE = /\b(?:registration|reg|id|number|nambar|nomber)\b.{0,20}\b(?:ber|bair|khuje|khuj|find)\b|\b(?:ber|bair|khuje)\s*(?:kore|kor|kr)\b.{0,20}\b(?:registration|reg|id|number|nambar)\b|(নম্বর|নাম্বার|নং|আইডি|\bid\b|number).{0,14}(কত|বের|খুঁজে|জানা|পাঠা)|(বের|খুঁজে).{0,14}(নম্বর|নাম্বার|আইডি)/i;
const STUDENT_ID = /স্টুডেন্ট|ছাত্র\s*আইডি|শিক্ষার্থী\s*(আইডি|id)|student|১২\s*ডিজিট|12\s*digit|আইডি\s*কার্ড/i;

export type ForgotIntent = "registration" | "student" | null;

/** Does this text say the customer cannot find their registration number (or student ID)? */
export function forgotIntent(text: string): ForgotIntent {
  const t = toAscii(text);
  if (/\d{3,}/.test(t) && /SRI/i.test(t)) return null; // they gave a number; nothing to look up
  if (!REGISTRATION.test(t) || !NUMBERISH.test(t)) return null;
  if (!FORGOT.test(t) && !ASK_VALUE.test(t)) return null;
  return STUDENT_ID.test(t) ? "student" : "registration";
}
