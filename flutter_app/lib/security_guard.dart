import 'package:flutter/services.dart';

/// Multi-layer runtime integrity & anti-mod guard for Online Earning APKs.
/// Paired with Android R8/ProGuard obfuscation, Dart AOT `--obfuscate`,
/// `allowBackup="false"`, `usesCleartextTraffic="false"`, and hardened Firestore Rules.
class SecurityGuardResult {
  final bool safe;
  final String reason;
  const SecurityGuardResult({required this.safe, required this.reason});
}

class SecurityGuard {
  static const MethodChannel _channel = MethodChannel('cv.onlineearning/security');

  // Optional permanent release keystore SHA-256 injected at CI build time:
  // --dart-define=EXPECTED_SIG_SHA256=<HEX_NO_COLONS>
  static const String _expectedSig = String.fromEnvironment('EXPECTED_SIG_SHA256', defaultValue: '');

  static Future<SecurityGuardResult> verifyIntegrity({required String expectedPackage}) async {
    try {
      final res = await _channel.invokeMapMethod<String, dynamic>('checkIntegrity', {
        'expectedPackage': expectedPackage,
        'expectedSig': _expectedSig,
      });
      if (res == null) {
        return const SecurityGuardResult(safe: true, reason: '');
      }
      final safe = res['safe'] == true;
      final reason = (res['reason'] ?? '').toString();
      return SecurityGuardResult(safe: safe, reason: reason);
    } on MissingPluginException {
      // Non-Android / unit test fallback
      return const SecurityGuardResult(safe: true, reason: '');
    } catch (_) {
      return const SecurityGuardResult(safe: true, reason: '');
    }
  }
}
