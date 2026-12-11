const BN = "০১২৩৪৫৬৭৮৯";
export const toAscii = (s: string) => s.replace(/[০-৯]/g, (d) => String(BN.indexOf(d)));
