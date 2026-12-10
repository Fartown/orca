// The fork's additions to the phone page (attachments, continuation, mentions) are counted against
// their own measured allowance; upstream's fence covers upstream's own page only.
// Never raise it to admit unrelated growth.
export const FORK_MOBILE_WEB_BUNDLE_ALLOWANCE_BYTES = 360 * 1024
