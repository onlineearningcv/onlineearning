/**
 * Central platform & APK version registry.
 *
 * CARRY-5 VERSIONING RULE (enforced on EVERY release/update):
 * Each semantic digit rolls over at 5 -> increments the next higher digit by 1 and resets to 0.
 * Example sequence:
 *   1.0.2 -> 1.0.3 -> 1.0.4 -> 1.0.5 -> 1.1.0 -> 1.1.1 -> ... -> 1.5.5 -> 2.0.0
 */
export const VERSION_EPOCH = 11;
export const APP_VERSION = 'v2.0.0';
export const APK_VERSION = 'v2.0.0';
export const ADMIN_APK_VERSION = 'v2.0.0';
export const BUYER_APK_VERSION = 'v2.0.0';

export const USER_APK_FILE = `OnlineEarning_${APK_VERSION}.apk`;
export const ADMIN_APK_FILE = `OnlineEarningAdmin_${ADMIN_APK_VERSION}.apk`;
export const BUYER_APK_FILE = `OnlineEarningBuyer_${BUYER_APK_VERSION}.apk`;

export function incrementBase6Version(version: string): string {
  const m = String(version || '').match(/(\d+)\.(\d+)\.(\d+)/);
  if (!m) return 'v1.0.3';
  let major = Number(m[1]);
  let minor = Number(m[2]);
  let patch = Number(m[3]) + 1;
  if (patch > 5) {
    patch = 0;
    minor += 1;
  }
  if (minor > 5) {
    minor = 0;
    major += 1;
  }
  const clean = `${major}.${minor}.${patch}`;
  return String(version).trim().toLowerCase().startsWith('v') ? `v${clean}` : clean;
}
