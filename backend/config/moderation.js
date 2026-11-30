export const blockedTerms = ["fuck", "fucking", "shit", "bitch", "asshole", "cunt", "nigger", "faggot"];
export const blockedDomains = ["bit.ly", "tinyurl.com"];
// Only these exact hosts may be linked. Review each addition before deployment.
export const allowedLinkHosts = [];
export const countryLanguages = { IN: ["hi", "en", "bn", "ta", "te", "mr", "gu", "kn", "ml", "pa"], US: ["en", "es"], GB: ["en"], CA: ["en", "fr"], BD: ["bn", "en"], FR: ["fr"], DE: ["de"], ES: ["es"], BR: ["pt"] };
export const limits = { accountMinute: 10, accountTenMinutes: 30, ipTenMinutes: 120, translationMinute: 20, captchaFromAttempt: 4, captchaAfterBlocks: 2, captchaScore: 0.5 };
