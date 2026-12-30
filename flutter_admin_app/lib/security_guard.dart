import 'dart:async';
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

class NativeOtaUpdater {
  static const MethodChannel _cmd = MethodChannel('cv.onlineearning/ota');
  static const EventChannel _events = EventChannel('cv.onlineearning/ota_progress');
  static DateTime? _lastFallbackLaunchAt;

  static bool canTriggerSingleFallback() {
    final now = DateTime.now();
    if (_lastFallbackLaunchAt != null && now.difference(_lastFallbackLaunchAt!).inSeconds < 5) {
      return false;
    }
    _lastFallbackLaunchAt = now;
    return true;
  }

  static String resolveExactSingleApkUrl({
    required String rawUrl,
    required String tag,
    required String filePrefix,
    required String version,
    required String defaultUrl,
  }) {
    final cleanVer = version.trim().isEmpty
        ? ''
        : (version.trim().startsWith('v') || version.trim().startsWith('V')
            ? version.trim()
            : 'v${version.trim()}');
    final u = rawUrl.trim();
    if (u.startsWith('https://github.com/onlineearningcv/onlineearning/releases/download/$tag/$filePrefix') &&
        u.endsWith('.apk') &&
        !u.contains(' ') &&
        (cleanVer.isEmpty || u.contains(cleanVer))) {
      return u;
    }
    if (cleanVer.isNotEmpty) {
      return 'https://github.com/onlineearningcv/onlineearning/releases/download/$tag/${filePrefix}_$cleanVer.apk';
    }
    return defaultUrl;
  }

  static Future<bool> canInstallPackages() async {
    try {
      final ok = await _cmd.invokeMethod<bool>('canInstallPackages');
      return ok ?? true;
    } catch (_) {
      return true;
    }
  }

  static Future<void> openInstallPermissionSettings() async {
    try {
      await _cmd.invokeMethod('openInstallPermissionSettings');
    } catch (_) {}
  }

  static StreamSubscription<dynamic>? startUpdate({
    required String url,
    required String fileName,
    required void Function(String status, int progress, String message) onEvent,
  }) {
    StreamSubscription<dynamic>? sub;
    try {
      sub = _events.receiveBroadcastStream().listen(
        (raw) {
          if (raw is Map) {
            final st = (raw['status'] ?? 'DOWNLOADING').toString();
            final prog = (raw['progress'] as num?)?.toInt() ?? 0;
            final msg = (raw['message'] ?? '').toString();
            onEvent(st, prog, msg);
          }
        },
        onError: (err) {
          final s = err.toString();
          onEvent(
            'ERROR',
            0,
            s.contains('MissingPluginException')
                ? 'Purane APK me auto-installer missing hai — neeche "Download ONLY Admin APK" se 1 baar install karein!'
                : 'Native updater error: $err',
          );
        },
      );
    } catch (_) {}

    () async {
      try {
        final allowed = await canInstallPackages();
        if (!allowed) {
          onEvent(
            'PERMISSION_NEEDED',
            0,
            'Android Settings me "Allow from this source" ON karein, phir wapas aakar Retry Update dabayein.',
          );
          await openInstallPermissionSettings();
          return;
        }
        await _cmd.invokeMethod('startOtaUpdate', {
          'url': url,
          'fileName': fileName,
        });
      } on MissingPluginException {
        onEvent(
          'ERROR',
          0,
          'Purane APK me updater plugin missing hai — neeche "Download ONLY Admin APK" se ek baar install karein, uske baad sabhi updates automatic in-app honge!',
        );
      } catch (e) {
        final s = e.toString();
        onEvent(
          'ERROR',
          0,
          s.contains('MissingPluginException')
              ? 'Purane APK me updater plugin missing hai — neeche "Download ONLY Admin APK" se ek baar install karein!'
              : 'Could not launch updater: $e',
        );
      }
    }();

    return sub;
  }
}
