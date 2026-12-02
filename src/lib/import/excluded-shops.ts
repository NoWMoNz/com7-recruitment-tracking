/**
 * Shop IDs in HR's quota report that the system does not track at all: the quota import makes no branch, no
 * Quota line and no vacancy for them. 641 is "Drop Point iCare", an iCare service point rather than a shop.
 */
export const EXCLUDED_SHOPS: readonly string[] = ["641"];
