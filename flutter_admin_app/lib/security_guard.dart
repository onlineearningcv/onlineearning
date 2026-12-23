import 'package:flutter/services.dart';

class SecurityGuardResult {
  final bool safe;
  final String reason;
  const SecurityGuardResult({required this.safe, required this.reason});
}

class SecurityGuard {
  static const MethodChannel _channel = MethodChannel('cv.onlineearning/security');
  static const String _expectedSig = String.fromEnvironment('EXPECTED_SIG_SHA256', defaultValue: '');

  static Future<SecurityGuardResult> verifyIntegrity({required String expectedPackage}) async {
    try {
      final res = await _channel.invokeMapMethod<String, dynamic>('checkIntegrity', {
        'expectedPackage': expectedPackage,
        'expectedSig': _expectedSig,
      });
      if (res == null) return const SecurityGuardResult(safe: true, reason: '');
      return SecurityGuardResult(safe: res['safe'] == true, reason: (res['reason'] ?? '').toString());
    } on MissingPluginException {
      return const SecurityGuardResult(safe: true, reason: '');
    } catch (_) {
      return const SecurityGuardResult(safe: true, reason: '');
    }
  }
}
