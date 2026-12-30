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
        onEvent('ERROR', 0, 'Native updater error: $err');
      },
    );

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
          'Purane APK me updater plugin missing hai — neeche "Download Manually (Browser)" se ek baar install karein, uske baad sabhi future updates automatic app ke andar honge!',
        );
      } catch (e) {
        onEvent('ERROR', 0, 'Could not launch updater: $e');
      }
    }();

    return sub;
  }
}
