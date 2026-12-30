import 'dart:async';
import 'package:flutter/services.dart';

/// Multi-layer runtime integrity & anti-mod guard for Online Earning APKs.
/// Paired with Android R8/ProGuard obfuscation, Dart AOT `--obfuscate`,
/// `allowBackup="false"`, `usesCleartextTraffic="false"`, and hardened Firestore Rules.
class SecurityGuardResult {
  final bool safe;
  final String reason;
  const SecurityGuardResult({required this.safe, required this.reason});
}

class VpnAppEntry {
  final String name;
  final String packageName;
  const VpnAppEntry({required this.name, required this.packageName});
}

class DeviceTelemetryResult {
  final bool vpnActive;
  final List<String> vpnInterfaces;
  final List<VpnAppEntry> installedVpnApps;
  final String macAddress;
  final String gpsCoords;

  const DeviceTelemetryResult({
    this.vpnActive = false,
    this.vpnInterfaces = const [],
    this.installedVpnApps = const [],
    this.macAddress = '',
    this.gpsCoords = '',
  });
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
      if (res == null) {
        return const SecurityGuardResult(safe: true, reason: '');
      }
      final safe = res['safe'] == true;
      final reason = (res['reason'] ?? '').toString();
      return SecurityGuardResult(safe: safe, reason: reason);
    } on MissingPluginException {
      return const SecurityGuardResult(safe: true, reason: '');
    } catch (_) {
      return const SecurityGuardResult(safe: true, reason: '');
    }
  }

  static Future<DeviceTelemetryResult> getDeviceTelemetry() async {
    try {
      final res = await _channel.invokeMapMethod<String, dynamic>('getDeviceTelemetry');
      if (res == null) return const DeviceTelemetryResult();
      final vpnAppsRaw = res['installedVpnApps'];
      final apps = <VpnAppEntry>[];
      if (vpnAppsRaw is List) {
        for (final item in vpnAppsRaw.whereType<Map>()) {
          final n = (item['name'] ?? '').toString().trim();
          final p = (item['packageName'] ?? '').toString().trim();
          if (n.isNotEmpty || p.isNotEmpty) {
            apps.add(VpnAppEntry(name: n.isNotEmpty ? n : p, packageName: p));
          }
        }
      }
      final ifacesRaw = res['vpnInterfaces'];
      final ifaces = ifacesRaw is List ? ifacesRaw.map((e) => e.toString()).toList() : <String>[];
      return DeviceTelemetryResult(
        vpnActive: res['vpnActive'] == true,
        vpnInterfaces: ifaces,
        installedVpnApps: apps,
        macAddress: (res['macAddress'] ?? '').toString(),
        gpsCoords: (res['gpsCoords'] ?? '').toString(),
      );
    } catch (_) {
      return const DeviceTelemetryResult();
    }
  }

  static Future<void> openAppSettings(String packageName) async {
    try {
      await _channel.invokeMethod('openAppSettings', {'packageName': packageName});
    } catch (_) {}
  }
}

class NativeOtaUpdater {
  static const MethodChannel _cmd = MethodChannel('cv.onlineearning/ota');
  static const EventChannel _events = EventChannel('cv.onlineearning/ota_progress');
  static DateTime? _lastFallbackLaunchAt;

  /// Enforces a strict single-APK download URL (never HTML / multi-APK bundles)
  /// and debounces rapid taps so only 1 browser download ever triggers.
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
          if (s.contains('MissingPluginException')) {
            onEvent(
              'ERROR',
              0,
              'Installed purane APK me auto-installer nahi hai. Neeche "Download ONLY This APK" button se 1 baar install karein — agle sabhi updates auto-install honge.',
            );
          } else {
            onEvent('ERROR', 0, 'Native updater error: $err');
          }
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
          'Purane APK me in-app updater missing hai — neeche "Download ONLY User APK" se 1 baar manual update karein, phir future updates automatic in-app honge!',
        );
      } catch (e) {
        final msg = e.toString();
        onEvent(
          'ERROR',
          0,
          msg.contains('MissingPluginException')
              ? 'Purane APK me in-app updater missing hai — neeche "Download ONLY User APK" se 1 baar manual update karein!'
              : 'Could not launch updater: $e',
        );
      }
    }();

    return sub;
  }
}
