import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:url_launcher/url_launcher.dart';

import 'firebase_options.dart';
import 'face_verify.dart';
import 'security_guard.dart';
import 'admin_vault_and_bonus.dart';
import 'admin_buyer_control.dart';

const int kAdminVersionEpoch = 14;

Uint8List? decodeDataUrlBytes(dynamic raw) {
  final str = (raw ?? '').toString().trim();
  if (str.isEmpty) return null;
  try {
    final b64 = str.contains(',') ? str.split(',').last : str;
    if (b64.length < 16) return null;
    return base64Decode(b64);
  } catch (_) {
    return null;
  }
}

dynamic _sanitizeFirestoreVal(dynamic v) {
  if (v == null || v is bool || v is num || v is String) return v;
  if (v is Timestamp) return v.millisecondsSinceEpoch;
  if (v is DateTime) return v.millisecondsSinceEpoch;
  if (v is List) return v.map(_sanitizeFirestoreVal).where((e) => e != null).toList();
  if (v is Map) {
    final out = <String, dynamic>{};
    v.forEach((k, val) {
      final clean = _sanitizeFirestoreVal(val);
      if (clean != null) out[k.toString()] = clean;
    });
    return out;
  }
  return v.toString();
}

Map<String, dynamic> sanitizeForFirestore(Map<String, dynamic> src) {
  final out = <String, dynamic>{};
  src.forEach((k, v) {
    final clean = _sanitizeFirestoreVal(v);
    if (clean != null) out[k] = clean;
  });
  return out;
}

double _cosineAdmin(List<double> a, List<double> b) {
  if (a.isEmpty || a.length != b.length) return 0;
  double dot = 0, na = 0, nb = 0;
  for (int i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na < 1e-9 || nb < 1e-9) return 0;
  return (dot / (math.sqrt(na) * math.sqrt(nb))).clamp(-1.0, 1.0);
}

double compareAdminUserFaceVectors(List<double>? a, List<double>? b) {
  if (a == null || b == null || a.isEmpty || a.length != b.length) return 0;
  if (a.length == 96) {
    final gSim = math.max(0.0, _cosineAdmin(a.sublist(0, 16), b.sublist(0, 16)));
    final tSim = math.max(0.0, _cosineAdmin(a.sublist(16, 80), b.sublist(16, 80)));
    final pSim = math.max(0.0, _cosineAdmin(a.sublist(80, 96), b.sublist(80, 96)));
    return (0.35 * gSim + 0.40 * tSim + 0.25 * pSim) * 100.0;
  }
  return math.max(0.0, _cosineAdmin(a, b)) * 100.0;
}

// Executive Dark Navy + Emerald + Sky Command Center Palette matching AdminDesk.tsx
const Color kBgDark = Color(0xFF030A17);
const Color kCardDark = Color(0xFF081426);
const Color kCardSubtle = Color(0xFF050E1D);
const Color kBorderBlue = Color(0xFF1E3A5F);
const Color kEmerald = Color(0xFF10B981);
const Color kSky = Color(0xFF38BDF8);
const Color kAmber = Color(0xFFF59E0B);
const Color kRose = Color(0xFFF43F5E);
const Color kIndigo = Color(0xFF6366F1);

const List<String> kPhonePresets = [
  'Redmi Note 7',
  'Redmi Note 8',
  'Redmi Note 9',
  'Redmi Note 10',
  'Realme Narzo',
  'Samsung Galaxy',
  'Vivo / Oppo',
  'Other / Custom',
];

const List<String> kRejectReasons = [
  'Details provided are invalid or fake',
  'Gmail already used / duplicate submission',
  'Wrong password — login failed during verification',
  'DOB or Recovery does not match requirements',
  'Screenshots not clear or edited',
  'Task steps incomplete',
  'Suspended due to policy violation',
  'Multiple accounts from same device',
  'WhatsApp share count insufficient',
  'Special login box verification failed',
  'Account disabled by Google',
  'Temporary mail / non-Gmail address submitted',
  'Phone verification failed (OTP / security check)',
  'Incorrect task code or proof',
  'Low quality / spam submission',
  'Self-referral detected',
  'UPI / Payout details mismatched',
  'Expired offer window',
  'Re-submit with clear details',
  'Rejected by admin audit',
];

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp(options: AdminFirebaseOptions.android);
  FirebaseFirestore.instance.settings = const Settings(
    persistenceEnabled: true,
    cacheSizeBytes: Settings.CACHE_SIZE_UNLIMITED,
  );
  final check = await SecurityGuard.verifyIntegrity(expectedPackage: AdminFirebaseOptions.expectedPackage);
  runApp(OnlineEarningAdminApp(securityCheck: check));
}

String fmtINR(num v) => '₹${v.toDouble().toStringAsFixed(2)}';

String maskEmail(String? raw) {
  if (raw == null || raw.trim().isEmpty) return '—';
  final s = raw.trim();
  final idx = s.indexOf('@');
  if (idx <= 0) return s.length <= 4 ? s : '${s.substring(0, 4)}****';
  final local = s.substring(0, idx);
  final dom = s.substring(idx);
  if (local.length <= 4) return '$local****$dom';
  return '${local.substring(0, 4)}${'*' * (local.length - 4)}$dom';
}

String nowFormatted() {
  final now = DateTime.now();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  final h12 = now.hour % 12 == 0 ? 12 : now.hour % 12;
  final ampm = now.hour >= 12 ? 'pm' : 'am';
  return '${now.day.toString().padLeft(2, '0')} ${months[now.month - 1]} ${now.year}, $h12:${now.minute.toString().padLeft(2, '0')} $ampm';
}

String todayShort() {
  final now = DateTime.now();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return '${now.day.toString().padLeft(2, '0')} ${months[now.month - 1]} ${now.year}';
}

int parseMillis(dynamic v) {
  if (v is Timestamp) return v.millisecondsSinceEpoch;
  if (v is num) return v.toInt();
  if (v is String) {
    final asInt = int.tryParse(v.trim());
    if (asInt != null) return asInt;
    final dt = DateTime.tryParse(v.trim());
    if (dt != null) return dt.millisecondsSinceEpoch;
  }
  return 0;
}

int sortCreatedDesc(Map<String, dynamic> a, Map<String, dynamic> b) {
  final ma = parseMillis(a['createdAt'] ?? a['timestamp'] ?? a['updatedAt']);
  final mb = parseMillis(b['createdAt'] ?? b['timestamp'] ?? b['updatedAt']);
  if (ma != mb) return mb.compareTo(ma);
  return (b['id'] ?? '').toString().compareTo((a['id'] ?? '').toString());
}

// Semantic Version & Multi-Source (GitHub Releases + Firestore + RTDB) Update Checker
List<int> parseSemVer(String raw) {
  final clean = raw.trim().replaceFirst(RegExp(r'^[vV]'), '').split('+').first;
  final parts = clean.split('.');
  int p(int i) => i < parts.length ? (int.tryParse(parts[i].replaceAll(RegExp(r'\D'), '')) ?? 0) : 0;
  return [p(0), p(1), p(2)];
}

int compareSemVer(String a, String b) {
  final pa = parseSemVer(a);
  final pb = parseSemVer(b);
  for (int i = 0; i < 3; i++) {
    if (pa[i] != pb[i]) return pa[i].compareTo(pb[i]);
  }
  return 0;
}

Future<Map<String, String>?> fetchLatestAdminApkRelease({User? adminUser}) async {
  String bestVer = '';
  String bestUrl = AdminFirebaseOptions.adminApkDownloadUrl;
  String bestNotes = 'New OE Admin APK update is ready with improved verification & sync.';

  void consider(String ver, {String? url, String? notes}) {
    final cleanVer = ver.trim();
    if (cleanVer.isEmpty || cleanVer == 'null') return;
    if (parseSemVer(cleanVer).every((n) => n == 0)) return;
    if (bestVer.isEmpty || compareSemVer(cleanVer, bestVer) > 0) {
      bestVer = cleanVer.startsWith('v') || cleanVer.startsWith('V') ? cleanVer : 'v$cleanVer';
      bestUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
        rawUrl: url ?? '',
        tag: 'latest-admin-apk',
        filePrefix: 'OnlineEarningAdmin',
        version: bestVer,
        defaultUrl: AdminFirebaseOptions.adminApkDownloadUrl,
      );
      if (notes != null && notes.trim().isNotEmpty) bestNotes = notes.trim();
    } else if (compareSemVer(cleanVer, bestVer) == 0 &&
        url != null &&
        url.contains('OnlineEarningAdmin_$bestVer.apk')) {
      bestUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
        rawUrl: url,
        tag: 'latest-admin-apk',
        filePrefix: 'OnlineEarningAdmin',
        version: bestVer,
        defaultUrl: AdminFirebaseOptions.adminApkDownloadUrl,
      );
    }
  }

  // 1. GitHub Releases API (works even before sign-in on Login / Face Gate!)
  try {
    final ghRes = await http
        .get(
          Uri.parse('https://api.github.com/repos/onlineearningcv/onlineearning/releases/tags/latest-admin-apk'),
          headers: {'Accept': 'application/vnd.github+json'},
        )
        .timeout(const Duration(seconds: 7));
    if (ghRes.statusCode == 200) {
      final rel = jsonDecode(ghRes.body);
      if (rel is Map) {
        final text = '${rel['name'] ?? ''} ${rel['body'] ?? ''}';
        final m = RegExp(r'v?(\d+\.\d+\.\d+)').firstMatch(text);
        String? assetUrl;
        final assets = rel['assets'];
        if (m != null) {
          final verStr = 'v${m.group(1)}';
          final exactName = 'OnlineEarningAdmin_$verStr.apk';
          if (assets is List) {
            for (final a in assets.whereType<Map>()) {
              final aname = (a['name'] ?? '').toString();
              final dl = (a['browser_download_url'] ?? '').toString();
              if (dl.startsWith(AdminFirebaseOptions.trustedReleasePrefix) &&
                  (aname == exactName || (assetUrl == null && aname == 'OnlineEarningAdmin.apk'))) {
                assetUrl = dl;
              }
            }
          }
          assetUrl ??= 'https://github.com/onlineearningcv/onlineearning/releases/download/latest-admin-apk/$exactName';
          consider(verStr, url: assetUrl, notes: (rel['body'] ?? '').toString());
        }
      }
    }
  } catch (_) {}

  // 2. Firestore settings/portal (require versionEpoch >= kAdminVersionEpoch)
  try {
    final fsSnap = await FirebaseFirestore.instance.collection('settings').doc('portal').get().timeout(const Duration(seconds: 6));
    if (fsSnap.exists) {
      final fsData = fsSnap.data();
      final fsEpoch = (fsData?['versionEpoch'] as num?)?.toInt() ?? 0;
      final fsVer = (fsData?['adminApkVersion'] ?? '').toString().trim();
      if (fsVer.isNotEmpty && fsEpoch >= kAdminVersionEpoch) {
        final norm = fsVer.startsWith('v') ? fsVer : 'v$fsVer';
        consider(
          norm,
          url: 'https://github.com/onlineearningcv/onlineearning/releases/download/latest-admin-apk/OnlineEarningAdmin_$norm.apk',
          notes: 'Admin Update $norm is ready with Native OTA Updater, Recycle Bin & Face Verify.',
        );
      }
    }
  } catch (_) {}

  // 3. Firebase RTDB adminAppVersion (require versionEpoch >= kAdminVersionEpoch)
  try {
    final token = await (adminUser ?? FirebaseAuth.instance.currentUser)?.getIdToken();
    final q = token != null && token.isNotEmpty ? '?auth=${Uri.encodeComponent(token)}' : '';
    final res = await http
        .get(Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/adminAppVersion.json$q'))
        .timeout(const Duration(seconds: 7));
    if (res.statusCode == 200) {
      final raw = jsonDecode(res.body);
      final rtEpoch = raw is Map ? ((raw['versionEpoch'] as num?)?.toInt() ?? 0) : 0;
      final rtVer = raw is Map ? (raw['version'] ?? raw['appVersion'] ?? '').toString().trim() : '';
      if (rtEpoch >= kAdminVersionEpoch && rtVer.isNotEmpty && rtVer != 'null') {
        final norm = rtVer.startsWith('v') ? rtVer : 'v$rtVer';
        final candidate = (raw as Map)['apkUrl']?.toString().trim() ?? '';
        consider(
          norm,
          url: candidate.isNotEmpty
              ? candidate
              : 'https://github.com/onlineearningcv/onlineearning/releases/download/latest-admin-apk/OnlineEarningAdmin_$norm.apk',
          notes: raw['notes']?.toString(),
        );
      }
    }
  } catch (_) {}

  if (bestVer.isEmpty || compareSemVer(bestVer, AdminFirebaseOptions.appVersion) <= 0) return null;
  return {'version': bestVer, 'url': bestUrl, 'notes': bestNotes};
}

// Case-insensitive status normalizers matching src/services/firestoreSync.ts
String normSubStatus(dynamic raw) {
  final s = (raw ?? 'Pending').toString().trim().toLowerCase();
  if (s == 'approved') return 'Approved';
  if (s == 'rejected' || s == 'failed') return 'Rejected';
  return 'Pending';
}

String normWdStatus(dynamic raw) {
  final s = (raw ?? 'Pending').toString().trim().toLowerCase();
  if (s == 'paid' || s == 'approved' || s == 'completed' || s == 'success') return 'Paid';
  if (s == 'rejected' || s == 'failed' || s == 'declined') return 'Rejected';
  return 'Pending';
}

String normUserStatus(dynamic raw) {
  final s = (raw ?? 'active').toString().trim().toLowerCase();
  if (s == 'suspended') return 'suspended';
  if (s == 'pending_review' || s == 'pending') return 'pending_review';
  return 'active';
}

String inferTaskCode(Map<String, dynamic> s) {
  final code = (s['taskCode'] ?? '').toString().trim().toLowerCase();
  if (code.isNotEmpty) return code;
  final title = (s['taskTitle'] ?? '').toString().toLowerCase();
  if (title.contains('gmail')) return 'smart_gmail';
  if (title.contains('image') || title.contains('screenshot')) return 'image_task';
  if (title.contains('whatsapp')) return 'whatsapp_share';
  if (title.contains('instagram') || title.contains('video') || title.contains('reel')) return 'instagram_video';
  if (title.contains('special') || title.contains('login')) return 'special_login';
  if (title.contains('telegram')) return 'telegram_join';
  return 'custom';
}

num subAmount(Map<String, dynamic> s) => (s['creditedAmount'] ?? s['amount'] ?? s['reward'] ?? 0) as num;
String subProof(Map<String, dynamic> s) => (s['proofSummary'] ?? s['proof'] ?? '').toString();

String fmtDateValue(dynamic raw) {
  if (raw == null) return '';
  int ms = 0;
  if (raw is Timestamp) {
    ms = raw.millisecondsSinceEpoch;
  } else if (raw is num) {
    ms = raw < 1000000000000 ? (raw * 1000).toInt() : raw.toInt();
  } else {
    final s = raw.toString().trim();
    if (s.isEmpty) return '';
    final asInt = int.tryParse(s);
    if (asInt != null) {
      ms = asInt < 1000000000000 ? asInt * 1000 : asInt;
    } else {
      final dt = DateTime.tryParse(s);
      if (dt != null) ms = dt.millisecondsSinceEpoch;
      else return s;
    }
  }
  if (ms <= 0) return '';
  final dt = DateTime.fromMillisecondsSinceEpoch(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  final h12 = dt.hour % 12 == 0 ? 12 : dt.hour % 12;
  final ampm = dt.hour >= 12 ? 'pm' : 'am';
  return '${dt.day.toString().padLeft(2, '0')} ${months[dt.month - 1]} ${dt.year}, $h12:${dt.minute.toString().padLeft(2, '0')} $ampm';
}

String wdMethod(Map<String, dynamic> w) {
  final pm = w['paymentMethod'] is Map ? Map<String, dynamic>.from(w['paymentMethod']) : const <String, dynamic>{};
  final raw = (w['method'] ?? pm['type'] ?? 'UPI').toString().trim().toLowerCase();
  if (raw == 'bank') return 'Bank';
  if (raw == 'voucher' || raw == 'redeem') return 'Voucher';
  if (raw == 'recharge') return 'Recharge';
  return 'UPI';
}

String wdDest(Map<String, dynamic> w) {
  final pm = w['paymentMethod'] is Map ? Map<String, dynamic>.from(w['paymentMethod']) : const <String, dynamic>{};
  final bank = w['bankDetails'] is Map ? Map<String, dynamic>.from(w['bankDetails']) : const <String, dynamic>{};
  final v = w['destination'] ?? w['upiId'] ?? pm['upiId'] ?? pm['accountNumber'] ?? bank['accountNumber'] ?? w['details'] ?? w['accountNumber'] ?? '';
  return v.toString().trim().isEmpty ? '—' : v.toString();
}

String wdNote(Map<String, dynamic> w) {
  final parts = <String>[];
  final base = (w['note'] ?? w['remark'] ?? w['adminRemark'] ?? '').toString().trim();
  if (base.isNotEmpty) parts.add(base);
  final utr = (w['utr'] ?? '').toString().trim();
  if (utr.isNotEmpty && utr.toLowerCase() != 'no utr found') parts.add('UTR: $utr');
  final rc = (w['redeemCode'] ?? '').toString().trim();
  if (rc.isNotEmpty) parts.add('Code: $rc');
  return parts.join(' • ');
}

class OnlineEarningAdminApp extends StatelessWidget {
  final SecurityGuardResult securityCheck;
  const OnlineEarningAdminApp({super.key, required this.securityCheck});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'OE Admin',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark().copyWith(
        scaffoldBackgroundColor: kBgDark,
        colorScheme: const ColorScheme.dark(primary: kEmerald, secondary: kSky, surface: kCardDark),
        appBarTheme: const AppBarTheme(backgroundColor: kCardDark, foregroundColor: Colors.white, elevation: 0),
        cardColor: kCardDark,
      ),
      home: securityCheck.safe ? const _AdminGlobalUpdateGate(child: AdminAuthGate()) : _AdminTamperScreen(reason: securityCheck.reason),
    );
  }
}

class _AdminGlobalUpdateGate extends StatefulWidget {
  final Widget child;
  const _AdminGlobalUpdateGate({required this.child});

  @override
  State<_AdminGlobalUpdateGate> createState() => _AdminGlobalUpdateGateState();
}

class _AdminGlobalUpdateGateState extends State<_AdminGlobalUpdateGate> with WidgetsBindingObserver {
  bool _updateRequired = false;
  String _remoteVer = '';
  String _remoteNotes = '';
  String _remoteUrl = AdminFirebaseOptions.adminApkDownloadUrl;
  bool _downloading = false;
  double _progress = 0;
  String _dlStatus = '';
  String? _otaError;
  StreamSubscription<User?>? _authSub;
  StreamSubscription? _otaSub;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _checkUpdateNow();
    _authSub = FirebaseAuth.instance.authStateChanges().listen((u) {
      if (u != null) _checkUpdateNow();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _authSub?.cancel();
    _otaSub?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _checkUpdateNow();
    }
  }

  Future<void> _checkUpdateNow() async {
    final upd = await fetchLatestAdminApkRelease();
    if (!mounted || upd == null) return;
    setState(() {
      _updateRequired = true;
      _remoteVer = upd['version'] ?? '';
      _remoteUrl = upd['url'] ?? AdminFirebaseOptions.adminApkDownloadUrl;
      _remoteNotes = upd['notes'] ?? 'New Admin APK update is ready.';
    });
  }

  void _startOta() {
    final safeUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
      rawUrl: _remoteUrl,
      tag: 'latest-admin-apk',
      filePrefix: 'OnlineEarningAdmin',
      version: _remoteVer,
      defaultUrl: AdminFirebaseOptions.adminApkDownloadUrl,
    );
    final cleanVer = _remoteVer.replaceAll(RegExp(r'[^0-9A-Za-z._-]'), '_');
    final destFile = cleanVer.isEmpty ? 'OnlineEarningAdmin.apk' : 'OnlineEarningAdmin_$cleanVer.apk';
    setState(() {
      _downloading = true;
      _progress = 0;
      _otaError = null;
      _dlStatus = 'Downloading $_remoteVer...';
    });
    _otaSub?.cancel();
    _otaSub = NativeOtaUpdater.startUpdate(
      url: safeUrl,
      fileName: destFile,
      onEvent: (status, prog, msg) {
        if (!mounted) return;
        if (status == 'DOWNLOADING') {
          setState(() {
            _progress = prog.toDouble();
            _dlStatus = msg.isNotEmpty ? msg : 'Downloading $_remoteVer: $prog%';
          });
        } else if (status == 'INSTALLING') {
          setState(() {
            _progress = 100;
            _downloading = false;
            _dlStatus = 'Installer opened — tap Install / Update.';
          });
        } else if (status == 'PERMISSION_NEEDED') {
          setState(() {
            _downloading = false;
            _otaError = msg.isNotEmpty ? msg : 'Allow "Install unknown apps" for OE Admin, then tap Retry Update.';
          });
        } else {
          setState(() {
            _downloading = false;
            _otaError = msg.isNotEmpty ? msg : 'In-app update failed ($status). Tap Retry or open Browser Download.';
          });
        }
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    if (!_updateRequired) return widget.child;
    return PopScope(
      canPop: false,
      child: Scaffold(
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const Icon(Icons.system_update, size: 70, color: kEmerald),
                const SizedBox(height: 14),
                Text('Admin Update Required ($_remoteVer)', style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w900)),
                const SizedBox(height: 8),
                Text('Installed: ${AdminFirebaseOptions.appVersion}  →  Latest: $_remoteVer', style: const TextStyle(color: kSky, fontWeight: FontWeight.w700)),
                const SizedBox(height: 12),
                Text(_remoteNotes, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white70)),
                const SizedBox(height: 18),
                if (_otaError != null) ...[
                  Container(
                    padding: const EdgeInsets.all(12),
                    margin: const EdgeInsets.only(bottom: 14),
                    decoration: BoxDecoration(color: kRose.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(12), border: Border.all(color: kRose)),
                    child: Text(_otaError!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w600)),
                  ),
                ],
                if (_downloading) ...[
                  LinearProgressIndicator(value: _progress / 100, minHeight: 10, borderRadius: BorderRadius.circular(10), color: kEmerald),
                  const SizedBox(height: 8),
                  Text(_dlStatus, style: const TextStyle(color: kEmerald, fontWeight: FontWeight.w700)),
                ] else ...[
                  SizedBox(
                    width: double.infinity,
                    height: 52,
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
                      onPressed: _startOta,
                      icon: const Icon(Icons.download_for_offline),
                      label: Text(_otaError != null ? 'Retry Auto Update (In-App)' : 'Auto Update Admin APK', style: const TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                  const SizedBox(height: 10),
                  SizedBox(
                    width: double.infinity,
                    height: 46,
                    child: OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: kSky,
                        side: const BorderSide(color: kSky),
                      ),
                      onPressed: () {
                        if (!NativeOtaUpdater.canTriggerSingleFallback()) return;
                        final singleUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
                          rawUrl: _remoteUrl,
                          tag: 'latest-admin-apk',
                          filePrefix: 'OnlineEarningAdmin',
                          version: _remoteVer,
                          defaultUrl: AdminFirebaseOptions.adminApkDownloadUrl,
                        );
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(content: Text('Downloading ONLY OE Admin APK ($_remoteVer)...')),
                        );
                        launchUrl(Uri.parse(singleUrl), mode: LaunchMode.externalApplication);
                      },
                      icon: const Icon(Icons.open_in_browser, color: kSky),
                      label: Text('Download ONLY Admin APK ($_remoteVer)', style: const TextStyle(color: kSky, fontWeight: FontWeight.w800)),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _AdminTamperScreen extends StatelessWidget {
  final String reason;
  const _AdminTamperScreen({required this.reason});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Icon(Icons.gpp_bad, size: 70, color: kRose),
              const SizedBox(height: 16),
              const Text('Admin Security Block', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
              const SizedBox(height: 10),
              Text('Tampered or unsafe device environment detected.\n($reason)', textAlign: TextAlign.center, style: const TextStyle(color: Colors.white70)),
            ],
          ),
        ),
      ),
    );
  }
}

class AdminAuthGate extends StatelessWidget {
  const AdminAuthGate({super.key});

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: FirebaseAuth.instance.authStateChanges(),
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return const Scaffold(body: Center(child: CircularProgressIndicator(color: kEmerald)));
        }
        final user = snap.data;
        if (user == null || (user.email ?? '').toLowerCase() != AdminFirebaseOptions.adminEmail) {
          return AdminLoginScreen(wrongAccountEmail: user?.email);
        }
        return _AdminFaceLockGate(adminUser: user);
      },
    );
  }
}

// ============================================================================
// SIGNED-IN FACE VERIFICATION LOCK GATE (ANTI-SPOOF BLINK + IDENTITY MATCH)
// ============================================================================
class _AdminFaceLockGate extends StatefulWidget {
  final User adminUser;
  const _AdminFaceLockGate({required this.adminUser});

  @override
  State<_AdminFaceLockGate> createState() => _AdminFaceLockGateState();
}

class _AdminFaceLockGateState extends State<_AdminFaceLockGate> {
  bool _loading = true;
  bool _unlocked = false;
  bool _pinUnlocked = false;
  EnrolledAdminFace? _enrolledFace;
  String? _error;
  bool _showPasswordUnlock = false;
  final _passCtrl = TextEditingController();
  bool _reauthBusy = false;

  @override
  void initState() {
    super.initState();
    _loadFaceGate();
  }

  @override
  void dispose() {
    _passCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadFaceGate() async {
    final f = await AdminFaceStorage.loadLocalFirstThenSyncOnce();
    if (!mounted) return;
    setState(() {
      _enrolledFace = f;
      _loading = false;
      _unlocked = f == null || !f.requireFaceEveryOpen;
    });
  }

  Future<void> _startFaceUnlock() async {
    final f = _enrolledFace;
    if (f == null) return;
    setState(() => _error = null);
    final res = await Navigator.of(context).push<FaceSessionResult>(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => AdminFaceScannerScreen(
          mode: FaceSessionMode.verifyUnlock,
          adminEmail: widget.adminUser.email ?? AdminFirebaseOptions.adminEmail,
          existingFace: f,
        ),
      ),
    );
    if (!mounted || res == null) return;
    if (res.success) {
      setState(() => _unlocked = true);
    } else if (res.errorMessage.isNotEmpty) {
      setState(() => _error = res.errorMessage);
    }
  }

  Future<void> _unlockWithPassword() async {
    final pw = _passCtrl.text;
    if (pw.isEmpty) {
      setState(() => _error = 'Admin password daalein.');
      return;
    }
    setState(() {
      _reauthBusy = true;
      _error = null;
    });
    try {
      final cred = EmailAuthProvider.credential(
        email: AdminFirebaseOptions.adminEmail,
        password: pw,
      );
      await widget.adminUser.reauthenticateWithCredential(cred);
      if (mounted) setState(() => _unlocked = true);
    } on FirebaseAuthException catch (e) {
      if (mounted) setState(() => _error = e.message ?? 'Wrong admin password.');
    } finally {
      if (mounted) setState(() => _reauthBusy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator(color: kSky)));
    }
    if (_unlocked || _enrolledFace == null) {
      if (!_pinUnlocked) {
        return AdminVaultPinGateScreen(
          onUnlocked: () => setState(() => _pinUnlocked = true),
          onSignOut: () => FirebaseAuth.instance.signOut(),
        );
      }
      return AdminCommandShell(
        adminUser: widget.adminUser,
        onLockApp: () async {
          final latest = await AdminFaceStorage.loadLocalFirstThenSyncOnce();
          if (!mounted) return;
          if (latest == null) {
            setState(() => _pinUnlocked = false);
            return;
          }
          setState(() {
            _enrolledFace = latest;
            _unlocked = false;
            _pinUnlocked = false;
            _showPasswordUnlock = false;
            _error = null;
          });
        },
      );
    }

    final previewBytes = _enrolledFace!.previewBytes;
    return Scaffold(
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Column(
            children: [
              const SizedBox(height: 18),
              Container(
                padding: const EdgeInsets.all(6),
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  border: Border.all(color: kSky, width: 2.5),
                ),
                child: ClipOval(
                  child: previewBytes != null
                      ? Image.memory(previewBytes, width: 92, height: 92, fit: BoxFit.cover)
                      : const SizedBox(
                          width: 92,
                          height: 92,
                          child: Icon(Icons.face_retouching_natural, size: 54, color: kSky),
                        ),
                ),
              ),
              const SizedBox(height: 14),
              const Text('Admin Face Lock Active', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: Colors.white)),
              const SizedBox(height: 4),
              Text(widget.adminUser.email ?? AdminFirebaseOptions.adminEmail, style: const TextStyle(color: kSky, fontSize: 12, fontWeight: FontWeight.w600)),
              const SizedBox(height: 6),
              Text(
                'Need >= ${(_enrolledFace!.samples.length >= 5 ? 4 : _enrolledFace!.samples.length)}/${_enrolledFace!.samples.length} Bg-Removed DB Faces Matched • Threshold ${(_enrolledFace!.threshold * 100).toInt()}% (Cached Locally)',
                textAlign: TextAlign.center,
                style: const TextStyle(color: Colors.white60, fontSize: 11),
              ),
              const SizedBox(height: 20),
              if (_error != null) ...[
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: kRose.withValues(alpha: 0.16),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: kRose),
                  ),
                  child: Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700)),
                ),
                const SizedBox(height: 16),
              ],
              SizedBox(
                width: double.infinity,
                height: 54,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16))),
                  onPressed: _startFaceUnlock,
                  icon: const Icon(Icons.face_unlock_outlined),
                  label: const Text('Face Verify & Unlock Admin', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                ),
              ),
              const SizedBox(height: 14),
              TextButton.icon(
                onPressed: () => setState(() => _showPasswordUnlock = !_showPasswordUnlock),
                icon: const Icon(Icons.password, color: kSky, size: 18),
                label: Text(_showPasswordUnlock ? 'Hide Password Option' : 'Use Admin Password Instead', style: const TextStyle(color: kSky, fontWeight: FontWeight.w700)),
              ),
              if (_showPasswordUnlock) ...[
                const SizedBox(height: 10),
                TextField(
                  controller: _passCtrl,
                  obscureText: true,
                  decoration: InputDecoration(
                    prefixIcon: const Icon(Icons.lock, color: kSky),
                    hintText: 'Confirm Admin Password',
                    filled: true,
                    fillColor: kCardDark,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: kBorderBlue)),
                  ),
                ),
                const SizedBox(height: 10),
                SizedBox(
                  width: double.infinity,
                  height: 48,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: kSky, foregroundColor: kBgDark, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
                    onPressed: _reauthBusy ? null : _unlockWithPassword,
                    child: _reauthBusy
                        ? const CircularProgressIndicator()
                        : const Text('Verify Password & Unlock', style: TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ),
              ],
              const SizedBox(height: 20),
              OutlinedButton.icon(
                onPressed: () => FirebaseAuth.instance.signOut(),
                icon: const Icon(Icons.logout, color: kRose, size: 17),
                label: const Text('Full Sign Out', style: TextStyle(color: kRose, fontWeight: FontWeight.w700)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ============================================================================
// ADMIN LOGIN (DUAL OPTION: PASSWORD LOGIN + FACE VERIFY LOGIN)
// ============================================================================
class AdminLoginScreen extends StatefulWidget {
  final String? wrongAccountEmail;
  const AdminLoginScreen({super.key, this.wrongAccountEmail});

  @override
  State<AdminLoginScreen> createState() => _AdminLoginScreenState();
}

class _AdminLoginScreenState extends State<AdminLoginScreen> {
  final _emailCtrl = TextEditingController(text: AdminFirebaseOptions.adminEmail);
  final _passCtrl = TextEditingController();
  bool _obscure = true;
  bool _loading = false;
  String? _error;
  bool _faceTabSelected = false;
  EnrolledAdminFace? _cachedFace;
  bool _faceVerifiedInLogin = false;
  double _faceMatchScore = 0.0;

  @override
  void initState() {
    super.initState();
    if (widget.wrongAccountEmail != null) {
      FirebaseAuth.instance.signOut();
      _error = 'Access denied for ${widget.wrongAccountEmail}. Use admin account.';
    }
    _loadCachedFace();
  }

  Future<void> _loadCachedFace() async {
    final f = await AdminFaceStorage.loadLocal();
    if (mounted) {
      setState(() => _cachedFace = f);
    }
  }

  @override
  void dispose() {
    _emailCtrl.dispose();
    _passCtrl.dispose();
    super.dispose();
  }

  Future<void> _runFaceLoginCheck() async {
    final f = _cachedFace;
    if (f == null) {
      setState(() => _error = 'Pehle Password se login karke Settings -> Admin Face Setup me face save karein.');
      return;
    }
    setState(() => _error = null);
    final res = await Navigator.of(context).push<FaceSessionResult>(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => AdminFaceScannerScreen(
          mode: FaceSessionMode.verifyUnlock,
          adminEmail: AdminFirebaseOptions.adminEmail,
          existingFace: f,
        ),
      ),
    );
    if (!mounted || res == null) return;
    if (res.success) {
      setState(() {
        _faceVerifiedInLogin = true;
        _faceMatchScore = res.matchScore;
        _error = null;
      });
    } else if (res.errorMessage.isNotEmpty) {
      setState(() {
        _faceVerifiedInLogin = false;
        _error = res.errorMessage;
      });
    }
  }

  Future<void> _login() async {
    final em = _emailCtrl.text.trim();
    final pw = _passCtrl.text;
    if (em.toLowerCase() != AdminFirebaseOptions.adminEmail) {
      setState(() => _error = 'Only admin account (${AdminFirebaseOptions.adminEmail}) is allowed.');
      return;
    }
    if (pw.isEmpty) {
      setState(() => _error = 'Enter your admin password.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await FirebaseAuth.instance.signInWithEmailAndPassword(email: em, password: pw);
    } on FirebaseAuthException catch (e) {
      setState(() => _error = e.message ?? 'Admin login failed.');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final faceBytes = _cachedFace?.previewBytes;
    return Scaffold(
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Column(
            children: [
              const SizedBox(height: 16),
              ClipOval(
                child: Image.asset('assets/logo.png', width: 82, height: 82, fit: BoxFit.cover, errorBuilder: (_, __, ___) => const Icon(Icons.admin_panel_settings, size: 60, color: kEmerald)),
              ),
              const SizedBox(height: 12),
              const Text('OE Admin', style: TextStyle(fontSize: 28, fontWeight: FontWeight.w900, color: Colors.white)),
              const Text('Executive Command Center • ${AdminFirebaseOptions.appVersion}', style: TextStyle(fontSize: 12, color: kSky, fontWeight: FontWeight.w600)),
              const SizedBox(height: 22),

              // Both Login Options: Password Login | Face Verify Login
              Container(
                padding: const EdgeInsets.all(4),
                decoration: BoxDecoration(
                  color: kCardDark,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: kBorderBlue),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: GestureDetector(
                        onTap: () => setState(() {
                          _faceTabSelected = false;
                          _error = null;
                        }),
                        child: Container(
                          padding: const EdgeInsets.symmetric(vertical: 11),
                          decoration: BoxDecoration(
                            color: !_faceTabSelected ? kEmerald : Colors.transparent,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: const Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Icon(Icons.lock_outline, size: 16, color: Colors.white),
                              SizedBox(width: 6),
                              Text('Password Login', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5, color: Colors.white)),
                            ],
                          ),
                        ),
                      ),
                    ),
                    Expanded(
                      child: GestureDetector(
                        onTap: () => setState(() {
                          _faceTabSelected = true;
                          _error = null;
                        }),
                        child: Container(
                          padding: const EdgeInsets.symmetric(vertical: 11),
                          decoration: BoxDecoration(
                            color: _faceTabSelected ? kSky : Colors.transparent,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Icon(Icons.face, size: 16, color: _faceTabSelected ? kBgDark : Colors.white),
                              const SizedBox(width: 6),
                              Text(
                                'Face Login',
                                style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5, color: _faceTabSelected ? kBgDark : Colors.white),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 18),

              if (_faceTabSelected && _cachedFace == null) ...[
                Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: kCardDark,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: kAmber.withValues(alpha: 0.6)),
                  ),
                  child: Column(
                    children: [
                      const Icon(Icons.face_retouching_off, size: 46, color: kAmber),
                      const SizedBox(height: 10),
                      const Text('Admin Face Set Nahi Hai', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 15, color: Colors.white)),
                      const SizedBox(height: 6),
                      const Text(
                        'Pehli baar "Password Login" se login karein aur Settings -> Admin Face Setup me 6-step guided face capture (Up, Down, Left, Right, Blink Eye) complete karein.',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: Colors.white70, fontSize: 12, height: 1.4),
                      ),
                      const SizedBox(height: 14),
                      SizedBox(
                        width: double.infinity,
                        child: ElevatedButton(
                          style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
                          onPressed: () => setState(() => _faceTabSelected = false),
                          child: const Text('Go to Password Login', style: TextStyle(fontWeight: FontWeight.w800)),
                        ),
                      ),
                    ],
                  ),
                ),
              ] else ...[
                if (_faceTabSelected && _cachedFace != null) ...[
                  Container(
                    padding: const EdgeInsets.all(14),
                    margin: const EdgeInsets.only(bottom: 14),
                    decoration: BoxDecoration(
                      color: kCardDark,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: _faceVerifiedInLogin ? kEmerald : kSky),
                    ),
                    child: Column(
                      children: [
                        Row(
                          children: [
                            ClipOval(
                              child: faceBytes != null
                                  ? Image.memory(faceBytes, width: 52, height: 52, fit: BoxFit.cover)
                                  : const Icon(Icons.face, size: 46, color: kSky),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    _faceVerifiedInLogin
                                        ? 'Face Matched ✅ (${(_faceMatchScore * 100).toStringAsFixed(1)}%)'
                                        : 'Admin Face Registered',
                                    style: TextStyle(
                                      fontWeight: FontWeight.w900,
                                      fontSize: 13.5,
                                      color: _faceVerifiedInLogin ? kEmerald : Colors.white,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    _faceVerifiedInLogin
                                        ? 'Session restore karne ke liye niche password confirm karein (Next time Lock App use karein so zero password lagega).'
                                        : 'Blink Eye + Random Pose Liveness verification karein.',
                                    style: const TextStyle(color: Colors.white60, fontSize: 11),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        SizedBox(
                          width: double.infinity,
                          height: 46,
                          child: ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: _faceVerifiedInLogin ? kEmerald : kSky,
                              foregroundColor: _faceVerifiedInLogin ? Colors.white : kBgDark,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                            ),
                            onPressed: _runFaceLoginCheck,
                            icon: const Icon(Icons.face),
                            label: Text(
                              _faceVerifiedInLogin ? 'Face Verified ✅ — Re-Verify' : 'Scan Face Now (Blink + Liveness)',
                              style: const TextStyle(fontWeight: FontWeight.w800),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
                TextField(
                  controller: _emailCtrl,
                  decoration: InputDecoration(
                    prefixIcon: const Icon(Icons.admin_panel_settings, color: kSky),
                    hintText: 'Admin Email',
                    filled: true,
                    fillColor: kCardDark,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: kBorderBlue)),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _passCtrl,
                  obscureText: _obscure,
                  decoration: InputDecoration(
                    prefixIcon: const Icon(Icons.lock, color: kSky),
                    suffixIcon: IconButton(icon: Icon(_obscure ? Icons.visibility_off : Icons.visibility), onPressed: () => setState(() => _obscure = !_obscure)),
                    hintText: _faceTabSelected ? 'Confirm Admin Password' : 'Admin Password',
                    filled: true,
                    fillColor: kCardDark,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: kBorderBlue)),
                  ),
                ),
                if (_error != null) ...[
                  const SizedBox(height: 12),
                  Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: kRose, fontSize: 12, fontWeight: FontWeight.w600)),
                ],
                const SizedBox(height: 18),
                SizedBox(
                  width: double.infinity,
                  height: 52,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16))),
                    onPressed: (_loading || (_faceTabSelected && !_faceVerifiedInLogin)) ? null : _login,
                    child: _loading
                        ? const CircularProgressIndicator(color: Colors.white)
                        : Text(
                            _faceTabSelected
                                ? (_faceVerifiedInLogin ? 'Complete Face + Password Login' : 'First Scan Face Above')
                                : 'Login to Admin Desk',
                            style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                          ),
                  ),
                ),
              ],
              const SizedBox(height: 24),
              const Text('Secured • Face Liveness • FLAG_SECURE • Anti-Tamper', style: TextStyle(fontSize: 10.5, color: Colors.white38)),
            ],
          ),
        ),
      ),
    );
  }
}

// ============================================================================
// SECTION IDENTIFIERS FOR EXECUTIVE DRAWER & BOTTOM BAR
// ============================================================================
enum AdminSection {
  overview,
  verifications,
  withdrawals,
  users,
  tasks,
  referrals,
  bonuses,
  buyers,
  flags,
  warnings,
  tickets,
  notices,
  recycleBin,
  settings,
}

// ============================================================================
// EXECUTIVE ADMIN COMMAND SHELL + FORCE UPDATE GATE + SHARED LIVE STREAMS
// ============================================================================
class AdminCommandShell extends StatefulWidget {
  final User adminUser;
  final VoidCallback? onLockApp;
  const AdminCommandShell({super.key, required this.adminUser, this.onLockApp});

  @override
  State<AdminCommandShell> createState() => _AdminCommandShellState();
}

class _AdminCommandShellState extends State<AdminCommandShell> with WidgetsBindingObserver {
  AdminSection _section = AdminSection.overview;
  bool _updateBlocked = false;
  String _remoteVer = AdminFirebaseOptions.appVersion;
  String _remoteNotes = 'New admin update required.';
  String _remoteUrl = AdminFirebaseOptions.adminApkDownloadUrl;
  bool _downloading = false;
  double _progress = 0;
  String _dlStatus = '';

  final List<StreamSubscription> _subs = [];
  List<Map<String, dynamic>> _submissions = [];
  List<Map<String, dynamic>> _withdrawals = [];
  List<Map<String, dynamic>> _users = [];
  List<Map<String, dynamic>> _tasks = [];
  List<Map<String, dynamic>> _complaints = [];
  List<Map<String, dynamic>> _referrals = [];
  List<Map<String, dynamic>> _bonusClaims = [];
  List<Map<String, dynamic>> _notices = [];
  List<Map<String, dynamic>> _recycleBin = [];
  List<Map<String, dynamic>> _buyerProfiles = [];
  List<Map<String, dynamic>> _buyerGmails = [];
  Map<String, dynamic> _portalSettings = {};

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _checkAdminUpdate());
    _bindLiveStreams();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _checkAdminUpdate();
    }
  }

  List<Map<String, dynamic>> _rtdbWithdrawals = [];
  List<Map<String, dynamic>> _fsWithdrawals = [];
  List<Map<String, dynamic>> _rtdbSubmissions = [];
  List<Map<String, dynamic>> _fsSubmissions = [];
  Map<String, Map<String, dynamic>> _rtdbBuyerProfiles = {};
  Map<String, Map<String, dynamic>> _fsBuyerProfiles = {};
  Map<String, Map<String, dynamic>> _rtdbBuyerGmails = {};
  Map<String, Map<String, dynamic>> _fsBuyerGmails = {};
  Map<String, int> _rtdbBuyersDeleted = {};
  Map<String, int> _rtdbGmailsUnassigned = {};
  final Set<String> _checkedPrivUids = {};

  void _emitMergedBuyerProfiles() {
    final merged = <String, Map<String, dynamic>>{};
    _rtdbBuyerProfiles.forEach((k, v) {
      final delMs = _rtdbBuyersDeleted[k] ?? 0;
      final ms = (v['updatedAtMs'] as num?)?.toInt() ?? 0;
      if (delMs <= 0 || delMs < ms) merged[k] = v;
    });
    _fsBuyerProfiles.forEach((k, v) {
      final delMs = _rtdbBuyersDeleted[k] ?? 0;
      final fsMs = (v['updatedAtMs'] as num?)?.toInt() ?? 0;
      if (delMs > 0 && delMs >= fsMs) return;
      final prev = merged[k];
      final rtMs = (prev?['updatedAtMs'] as num?)?.toInt() ?? 0;
      if (prev == null || fsMs >= rtMs) merged[k] = v;
    });
    if (mounted) setState(() => _buyerProfiles = merged.values.toList());
  }

  void _emitMergedBuyerGmails() {
    final merged = <String, Map<String, dynamic>>{};
    _rtdbBuyerGmails.forEach((k, v) {
      final uMs = _rtdbGmailsUnassigned[k] ?? 0;
      final ms = (v['updatedAtMs'] as num?)?.toInt() ?? 0;
      if (uMs <= 0 || uMs < ms) merged[k] = v;
    });
    _fsBuyerGmails.forEach((k, v) {
      final uMs = _rtdbGmailsUnassigned[k] ?? 0;
      final fsMs = (v['updatedAtMs'] as num?)?.toInt() ?? 0;
      if (uMs > 0 && uMs >= fsMs) return;
      final prev = merged[k];
      final rtMs = (prev?['updatedAtMs'] as num?)?.toInt() ?? 0;
      if (prev == null || fsMs >= rtMs) merged[k] = v;
    });
    final list = merged.values.toList()
      ..sort((a, b) => ((a['seqNo'] as num?)?.toInt() ?? 0).compareTo((b['seqNo'] as num?)?.toInt() ?? 0));
    if (mounted) setState(() => _buyerGmails = list);
  }

  Future<void> _fetchRtdbBuyers() async {
    try {
      final token = await widget.adminUser.getIdToken();
      final q = token != null && token.isNotEmpty ? '?auth=$token' : '';
      final [pRes, gRes, dRes, uRes] = await Future.wait([
        http.get(Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/buyerProfiles.json$q')).timeout(const Duration(seconds: 8)),
        http.get(Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/buyerGmails.json$q')).timeout(const Duration(seconds: 8)),
        http.get(Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/buyerProfilesDeleted.json$q')).timeout(const Duration(seconds: 8)),
        http.get(Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/buyerUnassigned.json$q')).timeout(const Duration(seconds: 8)),
      ]);
      if (dRes.statusCode == 200) {
        final dd = jsonDecode(dRes.body);
        if (dd is Map && !dd.containsKey('error')) {
          _rtdbBuyersDeleted = {for (final e in dd.entries) e.key.toString(): (e.value as num?)?.toInt() ?? 0};
        }
      }
      if (uRes.statusCode == 200) {
        final ud = jsonDecode(uRes.body);
        if (ud is Map && !ud.containsKey('error')) {
          _rtdbGmailsUnassigned = {for (final e in ud.entries) e.key.toString(): (e.value as num?)?.toInt() ?? 0};
        }
      }
      if (pRes.statusCode == 200) {
        final pd = jsonDecode(pRes.body);
        if (pd == null) {
          _rtdbBuyerProfiles = {};
          _emitMergedBuyerProfiles();
        } else if (pd is Map && !pd.containsKey('error')) {
          _rtdbBuyerProfiles = {
            for (final e in pd.entries)
              if (e.value is Map)
                e.key.toString(): <String, dynamic>{...Map<String, dynamic>.from(e.value as Map), 'id': e.key.toString(), 'uid': e.key.toString()}
          };
          _emitMergedBuyerProfiles();
        }
      }
      if (gRes.statusCode == 200) {
        final gd = jsonDecode(gRes.body);
        if (gd == null) {
          _rtdbBuyerGmails = {};
          _emitMergedBuyerGmails();
        } else if (gd is Map && !gd.containsKey('error')) {
          _rtdbBuyerGmails = {
            for (final e in gd.entries)
              if (e.value is Map)
                e.key.toString(): <String, dynamic>{...Map<String, dynamic>.from(e.value as Map), 'id': e.key.toString()}
          };
          _emitMergedBuyerGmails();
        }
      }
    } catch (_) {}
  }

  void _emitMergedSubmissions() {
    final map = <String, Map<String, dynamic>>{};
    for (final r in _rtdbSubmissions) {
      map[(r['id'] ?? '').toString()] = r;
    }
    for (final f in _fsSubmissions) {
      map[(f['id'] ?? '').toString()] = f;
    }
    final list = map.values.toList()..sort(sortCreatedDesc);
    if (mounted) setState(() => _submissions = list);
  }

  void _emitMergedWithdrawals() {
    final map = <String, Map<String, dynamic>>{};
    for (final r in _rtdbWithdrawals) {
      map[(r['id'] ?? '').toString()] = r;
    }
    for (final f in _fsWithdrawals) {
      map[(f['id'] ?? '').toString()] = f;
    }
    final list = map.values.toList()..sort(sortCreatedDesc);
    if (mounted) setState(() => _withdrawals = list);
  }

  Future<void> _fetchRtdbSubmissions() async {
    try {
      final token = await widget.adminUser.getIdToken();
      final uri = Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/submissions.json${token != null && token.isNotEmpty ? "?auth=$token" : ""}');
      final res = await http.get(uri).timeout(const Duration(seconds: 8));
      if (res.statusCode != 200) return;
      final data = jsonDecode(res.body);
      if (data is Map && !data.containsKey('error')) {
        _rtdbSubmissions = data.entries
            .where((e) => e.value is Map && (e.value as Map)['deletedInRecycleBin'] != true)
            .map((e) => <String, dynamic>{...Map<String, dynamic>.from(e.value as Map), 'id': e.key.toString()})
            .toList();
        _emitMergedSubmissions();
      }
    } catch (_) {}
  }

  Future<void> _fetchRtdbWithdrawals() async {
    try {
      final token = await widget.adminUser.getIdToken();
      final uri = Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/withdrawals.json${token != null && token.isNotEmpty ? "?auth=$token" : ""}');
      final res = await http.get(uri).timeout(const Duration(seconds: 8));
      if (res.statusCode != 200) return;
      final data = jsonDecode(res.body);
      if (data is Map && !data.containsKey('error')) {
        _rtdbWithdrawals = data.entries
            .where((e) => e.value is Map && (e.value as Map)['deletedInRecycleBin'] != true)
            .map((e) => <String, dynamic>{...Map<String, dynamic>.from(e.value as Map), 'id': e.key.toString()})
            .toList();
        _emitMergedWithdrawals();
      }
    } catch (_) {}
  }

  Future<void> _backfillMissingUserContacts(List<Map<String, dynamic>> usersList) async {
    for (final u in usersList) {
      final uid = (u['id'] ?? '').toString();
      if (uid.isEmpty || _checkedPrivUids.contains(uid)) continue;
      final hasEm = (u['email'] ?? '').toString().trim().isNotEmpty;
      final hasPh = (u['phone'] ?? u['mobile'] ?? '').toString().trim().isNotEmpty;
      if (hasEm && hasPh) {
        _checkedPrivUids.add(uid);
        continue;
      }
      _checkedPrivUids.add(uid);
      try {
        final pSnap = await FirebaseFirestore.instance.collection('users').doc(uid).collection('private').doc('info').get();
        if (!pSnap.exists) continue;
        final p = pSnap.data() ?? {};
        final em = (p['email'] ?? '').toString().trim();
        final ph = (p['phone'] ?? p['mobile'] ?? '').toString().trim();
        if ((!hasEm && em.isNotEmpty) || (!hasPh && ph.isNotEmpty)) {
          if (mounted) {
            setState(() {
              for (final item in _users) {
                if ((item['id'] ?? '') == uid) {
                  if (!hasEm && em.isNotEmpty) item['email'] = em;
                  if (!hasPh && ph.isNotEmpty) item['phone'] = ph;
                }
              }
            });
          }
        }
      } catch (_) {}
    }
  }

  void _bindLiveStreams() {
    _fetchRtdbSubmissions();
    _fetchRtdbWithdrawals();
    _fetchRtdbBuyers();
    final db = FirebaseFirestore.instance;
    _subs.add(db.collection('buyerProfiles').limit(300).snapshots().listen((snap) {
      _fsBuyerProfiles = {
        for (final d in snap.docs) d.id: <String, dynamic>{...d.data(), 'id': d.id, 'uid': d.id}
      };
      _emitMergedBuyerProfiles();
    }, onError: (_) => _fetchRtdbBuyers()));
    _subs.add(db.collection('buyerGmails').limit(1000).snapshots().listen((snap) {
      _fsBuyerGmails = {
        for (final d in snap.docs) d.id: <String, dynamic>{...d.data(), 'id': d.id}
      };
      _emitMergedBuyerGmails();
    }, onError: (_) => _fetchRtdbBuyers()));
    _subs.add(db.collection('submissions').limit(2000).snapshots().listen((snap) {
      _fsSubmissions = snap.docs.map((d) => <String, dynamic>{...d.data(), 'id': d.id}).toList();
      _emitMergedSubmissions();
    }));
    _subs.add(db.collection('withdrawals').limit(2000).snapshots().listen((snap) {
      _fsWithdrawals = snap.docs.map((d) => <String, dynamic>{...d.data(), 'id': d.id}).toList();
      _emitMergedWithdrawals();
    }));
    _subs.add(db.collection('users').limit(400).snapshots().listen((snap) {
      final list = snap.docs.map((d) => <String, dynamic>{...d.data(), 'id': d.id}).toList()..sort(sortCreatedDesc);
      if (mounted) setState(() => _users = list);
      _backfillMissingUserContacts(list);
    }));
    _subs.add(db.collection('tasks').limit(100).snapshots().listen((snap) {
      final list = snap.docs.map((d) => <String, dynamic>{...d.data(), 'id': d.id}).toList();
      if (mounted) setState(() => _tasks = list);
    }));
    _subs.add(db.collection('complaints').limit(200).snapshots().listen((snap) {
      final list = snap.docs.map((d) => <String, dynamic>{...d.data(), 'id': d.id}).toList()..sort(sortCreatedDesc);
      if (mounted) setState(() => _complaints = list);
    }));
    _subs.add(db.collection('referrals').limit(300).snapshots().listen((snap) {
      final list = snap.docs.map((d) => <String, dynamic>{...d.data(), 'id': d.id}).toList()..sort(sortCreatedDesc);
      if (mounted) setState(() => _referrals = list);
    }));
    _subs.add(db.collection('bonusClaims').limit(250).snapshots().listen((snap) {
      final list = snap.docs.map((d) => <String, dynamic>{...d.data(), 'id': d.id}).toList()..sort(sortCreatedDesc);
      if (mounted) setState(() => _bonusClaims = list);
    }));
    _subs.add(db.collection('notices').limit(100).snapshots().listen((snap) {
      final list = snap.docs.map((d) => <String, dynamic>{...d.data(), 'id': d.id}).toList()..sort(sortCreatedDesc);
      if (mounted) setState(() => _notices = list);
    }));
    _subs.add(db.collection('recycleBin').limit(150).snapshots().listen((snap) {
      final list = snap.docs.map((d) => <String, dynamic>{...d.data(), 'id': d.id}).toList()..sort(sortCreatedDesc);
      if (mounted) setState(() => _recycleBin = list);
    }));
    _subs.add(db.collection('settings').doc('portal').snapshots().listen((snap) {
      if (mounted && snap.exists) setState(() => _portalSettings = snap.data() ?? {});
    }));
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    for (final s in _subs) {
      s.cancel();
    }
    super.dispose();
  }

  Future<void> _checkAdminUpdate({bool manual = false}) async {
    try {
      final upd = await fetchLatestAdminApkRelease(adminUser: widget.adminUser);
      if (upd != null) {
        if (mounted) {
          setState(() {
            _updateBlocked = true;
            _remoteVer = upd['version'] ?? '';
            _remoteNotes = upd['notes'] ?? 'New Admin APK update is ready.';
            _remoteUrl = upd['url'] ?? AdminFirebaseOptions.adminApkDownloadUrl;
          });
        }
      } else if (manual && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Admin APK is up to date!')));
      }
    } catch (_) {
      if (manual && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Could not check updates. Check internet.')));
      }
    }
  }

  void _startOta() {
    final safeUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
      rawUrl: _remoteUrl,
      tag: 'latest-admin-apk',
      filePrefix: 'OnlineEarningAdmin',
      version: _remoteVer,
      defaultUrl: AdminFirebaseOptions.adminApkDownloadUrl,
    );
    final cleanVer = _remoteVer.replaceAll(RegExp(r'[^0-9A-Za-z._-]'), '_');
    final destFile = cleanVer.isEmpty ? 'OnlineEarningAdmin.apk' : 'OnlineEarningAdmin_$cleanVer.apk';
    setState(() {
      _downloading = true;
      _progress = 0;
      _dlStatus = 'Starting download...';
    });
    NativeOtaUpdater.startUpdate(
      url: safeUrl,
      fileName: destFile,
      onEvent: (status, prog, msg) {
        if (!mounted) return;
        if (status == 'DOWNLOADING') {
          setState(() {
            _progress = prog.toDouble();
            _dlStatus = msg.isNotEmpty ? msg : 'Downloading $prog%...';
          });
        } else if (status == 'INSTALLING') {
          setState(() {
            _progress = 100;
            _downloading = false;
            _dlStatus = 'Installer opened — tap Install / Update.';
          });
        } else if (status == 'PERMISSION_NEEDED') {
          setState(() {
            _downloading = false;
            _dlStatus = msg.isNotEmpty ? msg : 'Allow "Install unknown apps" for OE Admin, then tap Retry.';
          });
        } else {
          setState(() {
            _downloading = false;
            _dlStatus = msg.isNotEmpty ? msg : 'Update interrupted ($status). Tap Retry or Browser Fallback.';
          });
        }
      },
    );
  }

  int _bottomIndexFor(AdminSection s) {
    switch (s) {
      case AdminSection.overview:
        return 0;
      case AdminSection.verifications:
        return 1;
      case AdminSection.withdrawals:
        return 2;
      case AdminSection.users:
        return 3;
      default:
        return 4;
    }
  }

  String _sectionTitle(AdminSection s) {
    switch (s) {
      case AdminSection.overview:
        return 'Overview & Hisab';
      case AdminSection.verifications:
        return 'Task Verifications';
      case AdminSection.withdrawals:
        return 'Payout Desk';
      case AdminSection.users:
        return 'Registered Users';
      case AdminSection.tasks:
        return 'Task Manager';
      case AdminSection.referrals:
        return '3-Level Referral Tree';
      case AdminSection.bonuses:
        return 'Bonus Program & Claims';
      case AdminSection.buyers:
        return 'Buyer Control System';
      case AdminSection.flags:
        return 'Flags & Duplicates Tree';
      case AdminSection.warnings:
        return 'User Warnings';
      case AdminSection.tickets:
        return 'Complaints & Replies';
      case AdminSection.notices:
        return 'Notice Board';
      case AdminSection.recycleBin:
        return 'Recycle Bin';
      case AdminSection.settings:
        return 'System Settings';
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_updateBlocked) {
      return PopScope(
        canPop: false,
        child: Scaffold(
          body: SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const Icon(Icons.system_update, size: 70, color: kEmerald),
                  const SizedBox(height: 14),
                  Text('Admin Update Required ($_remoteVer)', style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w900)),
                  const SizedBox(height: 8),
                  Text('Installed: ${AdminFirebaseOptions.appVersion} -> Required: $_remoteVer', style: const TextStyle(color: kSky, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 12),
                  Text(_remoteNotes, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white70)),
                  const SizedBox(height: 22),
                  if (_downloading) ...[
                    LinearProgressIndicator(value: _progress / 100, minHeight: 10, borderRadius: BorderRadius.circular(10), color: kEmerald),
                    const SizedBox(height: 8),
                    Text(_dlStatus, style: const TextStyle(color: kEmerald, fontWeight: FontWeight.w700)),
                  ] else ...[
                    if (_dlStatus.isNotEmpty) ...[
                      Text(_dlStatus, textAlign: TextAlign.center, style: const TextStyle(color: kAmber, fontSize: 12, fontWeight: FontWeight.w700)),
                      const SizedBox(height: 10),
                    ],
                    SizedBox(
                      width: double.infinity,
                      height: 52,
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
                        onPressed: _startOta,
                        icon: const Icon(Icons.download_for_offline),
                        label: const Text('Auto Update Admin APK', style: TextStyle(fontWeight: FontWeight.w800)),
                      ),
                    ),
                    const SizedBox(height: 10),
                    SizedBox(
                      width: double.infinity,
                      height: 46,
                      child: OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: kSky,
                          side: const BorderSide(color: kSky),
                        ),
                        onPressed: () {
                          if (!NativeOtaUpdater.canTriggerSingleFallback()) return;
                          final singleUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
                            rawUrl: _remoteUrl,
                            tag: 'latest-admin-apk',
                            filePrefix: 'OnlineEarningAdmin',
                            version: _remoteVer,
                            defaultUrl: AdminFirebaseOptions.adminApkDownloadUrl,
                          );
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(content: Text('Downloading ONLY OE Admin APK ($_remoteVer)...')),
                          );
                          launchUrl(Uri.parse(singleUrl), mode: LaunchMode.externalApplication);
                        },
                        icon: const Icon(Icons.open_in_browser, color: kSky, size: 18),
                        label: Text('Download ONLY Admin APK ($_remoteVer)', style: const TextStyle(color: kSky, fontWeight: FontWeight.w800)),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      );
    }

    final pendingSubsCount = _submissions.where((s) => normSubStatus(s['status']) == 'Pending').length;
    final pendingWdCount = _withdrawals.where((w) => normWdStatus(w['status']) == 'Pending').length;
    final openTicketsCount = _complaints.where((c) => (c['status'] ?? 'Open').toString().toLowerCase() != 'resolved').length;

    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(_sectionTitle(_section), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
            Text('Command Center • ${AdminFirebaseOptions.appVersion}', style: const TextStyle(fontSize: 10.5, color: kSky, fontWeight: FontWeight.w600)),
          ],
        ),
        actions: [
          if (pendingSubsCount > 0)
            GestureDetector(
              onTap: () => setState(() => _section = AdminSection.verifications),
              child: Container(
                margin: const EdgeInsets.symmetric(vertical: 13, horizontal: 4),
                padding: const EdgeInsets.symmetric(horizontal: 8),
                decoration: BoxDecoration(color: kAmber.withValues(alpha: 0.2), borderRadius: BorderRadius.circular(12), border: Border.all(color: kAmber)),
                alignment: Alignment.center,
                child: Text('$pendingSubsCount Pending', style: const TextStyle(color: kAmber, fontSize: 10.5, fontWeight: FontWeight.w800)),
              ),
            ),
          if (widget.onLockApp != null)
            IconButton(
              icon: const Icon(Icons.face_retouching_natural, color: kEmerald),
              tooltip: 'Lock App (Face Unlock)',
              onPressed: widget.onLockApp,
            ),
          IconButton(icon: const Icon(Icons.system_update, color: kSky), tooltip: 'Check Update', onPressed: () => _checkAdminUpdate(manual: true)),
          IconButton(icon: const Icon(Icons.logout, color: kRose), tooltip: 'Logout', onPressed: () => FirebaseAuth.instance.signOut()),
        ],
      ),
      drawer: _buildExecutiveDrawer(pendingSubsCount, pendingWdCount, openTicketsCount),
      body: _buildBody(),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _bottomIndexFor(_section),
        backgroundColor: kCardDark,
        indicatorColor: kEmerald.withValues(alpha: 0.22),
        onDestinationSelected: (i) {
          setState(() {
            if (i == 0) _section = AdminSection.overview;
            if (i == 1) _section = AdminSection.verifications;
            if (i == 2) _section = AdminSection.withdrawals;
            if (i == 3) _section = AdminSection.users;
            if (i == 4) _section = AdminSection.tickets;
          });
        },
        destinations: [
          const NavigationDestination(icon: Icon(Icons.dashboard_outlined), selectedIcon: Icon(Icons.dashboard, color: kEmerald), label: 'Overview'),
          NavigationDestination(
            icon: Badge(isLabelVisible: pendingSubsCount > 0, label: Text('$pendingSubsCount'), child: const Icon(Icons.fact_check_outlined)),
            selectedIcon: const Icon(Icons.fact_check, color: kEmerald),
            label: 'Verify',
          ),
          NavigationDestination(
            icon: Badge(isLabelVisible: pendingWdCount > 0, label: Text('$pendingWdCount'), child: const Icon(Icons.payments_outlined)),
            selectedIcon: const Icon(Icons.payments, color: kEmerald),
            label: 'Payouts',
          ),
          const NavigationDestination(icon: Icon(Icons.people_outline), selectedIcon: Icon(Icons.people, color: kEmerald), label: 'Users'),
          NavigationDestination(
            icon: Badge(isLabelVisible: openTicketsCount > 0, label: Text('$openTicketsCount'), child: const Icon(Icons.support_agent_outlined)),
            selectedIcon: const Icon(Icons.support_agent, color: kEmerald),
            label: 'Tickets',
          ),
        ],
      ),
    );
  }

  Widget _buildExecutiveDrawer(int pendingSubs, int pendingWd, int openTickets) {
    final warnedUsers = _users.where((u) => (u['adminWarning'] ?? '').toString().trim().isNotEmpty).length;
    final pendingRefCount = _referrals.where((r) => (r['bonusStatus'] ?? 'Pending').toString() == 'Pending').length;
    final pendingBonusCount = _bonusClaims.where((b) => (b['status'] ?? 'Pending').toString() == 'Pending').length;
    final pendingBuyersCount = _buyerProfiles.where((b) => (b['status'] ?? '').toString() == 'Pending').length;
    return Drawer(
      backgroundColor: kCardSubtle,
      child: SafeArea(
        child: ListView(
          padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 10),
          children: [
            Container(
              padding: const EdgeInsets.all(14),
              margin: const EdgeInsets.only(bottom: 10),
              decoration: BoxDecoration(color: kCardDark, borderRadius: BorderRadius.circular(14), border: Border.all(color: kBorderBlue)),
              child: Row(
                children: [
                  ClipOval(child: Image.asset('assets/logo.png', width: 42, height: 42, fit: BoxFit.cover, errorBuilder: (_, __, ___) => const Icon(Icons.admin_panel_settings, color: kEmerald, size: 34))),
                  const SizedBox(width: 10),
                  const Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('OnlineEarning Admin', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 14)),
                        Text('Full Executive Suite • ${AdminFirebaseOptions.appVersion}', style: TextStyle(color: kEmerald, fontSize: 10.5, fontWeight: FontWeight.w700)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            _drawerTile(AdminSection.overview, Icons.dashboard, 'Overview & Hisab'),
            _drawerTile(AdminSection.verifications, Icons.fact_check, 'Task Verifications', badge: pendingSubs, badgeColor: kAmber),
            _drawerTile(AdminSection.withdrawals, Icons.payments, 'Withdrawal Payouts', badge: pendingWd, badgeColor: kSky),
            _drawerTile(AdminSection.users, Icons.people, 'Registered Users (${_users.length})'),
            _drawerTile(AdminSection.tasks, Icons.assignment, 'Task Manager (${_tasks.length})'),
            _drawerTile(AdminSection.referrals, Icons.account_tree_outlined, 'Referral Tree (3-Lvl)', badge: pendingRefCount, badgeColor: kEmerald),
            _drawerTile(AdminSection.bonuses, Icons.card_giftcard, 'Bonus Program', badge: pendingBonusCount, badgeColor: kAmber),
            _drawerTile(AdminSection.buyers, Icons.shopping_bag, 'Buyers & Controls (${_buyerProfiles.length})', badge: pendingBuyersCount, badgeColor: kEmerald),
            const Divider(color: kBorderBlue, height: 18),
            _drawerTile(AdminSection.flags, Icons.account_tree, 'Flags & Duplicates Tree', badgeColor: kRose),
            _drawerTile(AdminSection.warnings, Icons.warning_amber, 'Warnings List', badge: warnedUsers, badgeColor: kAmber),
            _drawerTile(AdminSection.tickets, Icons.support_agent, 'Complaints & Tickets', badge: openTickets, badgeColor: kAmber),
            _drawerTile(AdminSection.notices, Icons.campaign, 'Notice Board (${_notices.length})'),
            _drawerTile(AdminSection.recycleBin, Icons.delete_outline, 'Recycle Bin (${_recycleBin.length})'),
            _drawerTile(AdminSection.settings, Icons.settings, 'Portal & APK Settings'),
          ],
        ),
      ),
    );
  }

  Widget _drawerTile(AdminSection sec, IconData icon, String title, {int badge = 0, Color badgeColor = kEmerald}) {
    final active = _section == sec;
    return ListTile(
      dense: true,
      selected: active,
      selectedTileColor: kEmerald.withValues(alpha: 0.16),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      leading: Icon(icon, size: 20, color: active ? kEmerald : Colors.white70),
      title: Text(title, style: TextStyle(fontSize: 13, fontWeight: active ? FontWeight.w800 : FontWeight.w600, color: active ? Colors.white : Colors.white70)),
      trailing: badge > 0
          ? Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              decoration: BoxDecoration(color: badgeColor.withValues(alpha: 0.2), borderRadius: BorderRadius.circular(10), border: Border.all(color: badgeColor)),
              child: Text('$badge', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: badgeColor)),
            )
          : null,
      onTap: () {
        Navigator.pop(context);
        setState(() => _section = sec);
      },
    );
  }

  Widget _buildBody() {
    switch (_section) {
      case AdminSection.overview:
        return _ExecutiveOverviewTab(
          users: _users,
          submissions: _submissions,
          withdrawals: _withdrawals,
          complaints: _complaints,
          portalSettings: _portalSettings,
          onNavigate: (s) => setState(() => _section = s),
          onInspectUser: (u) => Navigator.push(
            context,
            MaterialPageRoute(
              builder: (_) => FullInspectUserScreen(user: u, allSubmissions: _submissions, allWithdrawals: _withdrawals),
            ),
          ),
        );
      case AdminSection.verifications:
        return _VerificationsTab(
          submissions: _submissions,
          users: _users,
          withdrawals: _withdrawals,
          onRtdbDeleted: (id) {
            _rtdbSubmissions.removeWhere((e) => (e['id'] ?? '').toString() == id);
            _emitMergedSubmissions();
          },
          onSyncRtdb: _fetchRtdbSubmissions,
        );
      case AdminSection.withdrawals:
        return _WithdrawalsAdminTab(
          withdrawals: _withdrawals,
          users: _users,
          allSubmissions: _submissions,
          onRtdbDeleted: (id) {
            _rtdbWithdrawals.removeWhere((e) => (e['id'] ?? '').toString() == id);
            _emitMergedWithdrawals();
          },
        );
      case AdminSection.users:
        return _UsersAdminTab(users: _users, submissions: _submissions, withdrawals: _withdrawals);
      case AdminSection.tasks:
        return _TaskManagerTab(tasks: _tasks);
      case AdminSection.referrals:
        return AdminReferralTreeTab(referrals: _referrals, users: _users);
      case AdminSection.bonuses:
        return AdminBonusProgramTab(portalSettings: _portalSettings, users: _users, bonusClaims: _bonusClaims);
      case AdminSection.buyers:
        return AdminBuyerControlTab(
          users: _users,
          submissions: _submissions,
          buyerProfiles: _buyerProfiles,
          buyerGmails: _buyerGmails,
          onRefreshRtdb: _fetchRtdbBuyers,
        );
      case AdminSection.flags:
        return _FlagsTreeTab(users: _users, submissions: _submissions, withdrawals: _withdrawals);
      case AdminSection.warnings:
        return _WarningsAdminTab(users: _users, allSubmissions: _submissions, allWithdrawals: _withdrawals);
      case AdminSection.tickets:
        return _TicketsAdminTab(complaints: _complaints);
      case AdminSection.notices:
        return _NoticesAdminTab(notices: _notices);
      case AdminSection.recycleBin:
        return _RecycleBinTab(items: _recycleBin);
      case AdminSection.settings:
        return _SettingsAdminTab(portalSettings: _portalSettings, users: _users, submissions: _submissions, withdrawals: _withdrawals);
    }
  }
}

// ============================================================================
// 1. OVERVIEW & FINANCIAL HISAB + HOSTING/MAINTENANCE + QUICK NAVIGATION
// ============================================================================
class _ExecutiveOverviewTab extends StatelessWidget {
  final List<Map<String, dynamic>> users;
  final List<Map<String, dynamic>> submissions;
  final List<Map<String, dynamic>> withdrawals;
  final List<Map<String, dynamic>> complaints;
  final Map<String, dynamic> portalSettings;
  final ValueChanged<AdminSection> onNavigate;
  final ValueChanged<Map<String, dynamic>> onInspectUser;

  const _ExecutiveOverviewTab({
    required this.users,
    required this.submissions,
    required this.withdrawals,
    required this.complaints,
    required this.portalSettings,
    required this.onNavigate,
    required this.onInspectUser,
  });

  @override
  Widget build(BuildContext context) {
    final approvedSubs = submissions.where((s) => normSubStatus(s['status']) == 'Approved').toList();
    final pendingSubs = submissions.where((s) => normSubStatus(s['status']) == 'Pending').toList();
    final rejectedSubs = submissions.where((s) => normSubStatus(s['status']) == 'Rejected').toList();
    final paidWd = withdrawals.where((w) => normWdStatus(w['status']) == 'Paid').toList();
    final pendingWd = withdrawals.where((w) => normWdStatus(w['status']) == 'Pending').toList();
    final openTickets = complaints.where((c) => (c['status'] ?? 'Open').toString().toLowerCase() != 'resolved').length;

    num paidOut = 0;
    for (final w in paidWd) {
      paidOut += (w['amount'] ?? 0) as num;
    }
    num gmailPaid = 0, waPaid = 0, socialPaid = 0, pendingQueueAmt = 0;
    for (final s in approvedSubs) {
      final c = inferTaskCode(s);
      final amt = subAmount(s);
      if (c == 'smart_gmail') gmailPaid += amt;
      else if (c == 'whatsapp_share') waPaid += amt;
      else socialPaid += amt;
    }
    for (final s in pendingSubs) {
      pendingQueueAmt += subAmount(s);
    }

    final hostingOn = portalSettings['hostingEnabled'] != false;
    final maintOn = portalSettings['maintenanceMode'] == true;

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        // Top Executive Stat Grid matching AdminDesk.tsx
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 10,
          crossAxisSpacing: 10,
          childAspectRatio: 1.55,
          children: [
            _kpiCard('Registered Users', '${users.length}', 'Active Portal Members', kSky, () => onNavigate(AdminSection.users)),
            _kpiCard('Pending Tasks', '${pendingSubs.length}', 'Approved: ${approvedSubs.length} • Rej: ${rejectedSubs.length}', kAmber, () => onNavigate(AdminSection.verifications)),
            _kpiCard('Pending Withdrawals', '${pendingWd.length}', 'Paid Out: ${fmtINR(paidOut)}', kEmerald, () => onNavigate(AdminSection.withdrawals)),
            _kpiCard('Open Tickets', '$openTickets', 'Click to Reply & Resolve', kRose, () => onNavigate(AdminSection.tickets)),
          ],
        ),
        const SizedBox(height: 12),

        // Category-Wise Financial Hisab
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: kCardDark, borderRadius: BorderRadius.circular(16), border: Border.all(color: kBorderBlue)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                children: [
                  Icon(Icons.analytics, color: kEmerald, size: 18),
                  SizedBox(width: 8),
                  Text('Category-Wise Financial Hisab', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                ],
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  _hisabPill('Total Paid Out', fmtINR(paidOut), kEmerald),
                  _hisabPill('Gmail Paid', fmtINR(gmailPaid), kSky),
                  _hisabPill('WhatsApp Paid', fmtINR(waPaid), const Color(0xFF34D399)),
                  _hisabPill('Social / Special', fmtINR(socialPaid), kIndigo),
                  _hisabPill('Pending Queue', fmtINR(pendingQueueAmt), kAmber),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // Quick Controls: Hosting + Maintenance + Broadcast
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: kCardDark, borderRadius: BorderRadius.circular(16), border: Border.all(color: kBorderBlue)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Live Command Controls', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5, color: kSky)),
              const SizedBox(height: 8),
              SwitchListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                title: const Text('Website Hosting Active', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                subtitle: Text(hostingOn ? 'Portal is ONLINE' : 'Portal paused (OFF)', style: TextStyle(fontSize: 11, color: hostingOn ? kEmerald : kRose)),
                value: hostingOn,
                activeColor: kEmerald,
                onChanged: (v) => FirebaseFirestore.instance.collection('settings').doc('portal').set({'hostingEnabled': v, 'updatedAt': FieldValue.serverTimestamp()}, SetOptions(merge: true)),
              ),
              SwitchListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                title: const Text('Maintenance Mode', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                subtitle: Text(maintOn ? 'Users see Maintenance screen' : 'Normal operation', style: TextStyle(fontSize: 11, color: maintOn ? kAmber : Colors.white54)),
                value: maintOn,
                activeColor: kAmber,
                onChanged: (v) => FirebaseFirestore.instance.collection('settings').doc('portal').set({'maintenanceMode': v, 'updatedAt': FieldValue.serverTimestamp()}, SetOptions(merge: true)),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
                    onPressed: () => onNavigate(AdminSection.tasks),
                    icon: const Icon(Icons.add_task, size: 16),
                    label: const Text('Create / Manage Tasks', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                  ),
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(backgroundColor: kSky, foregroundColor: kBgDark),
                    onPressed: () => onNavigate(AdminSection.notices),
                    icon: const Icon(Icons.campaign, size: 16),
                    label: const Text('Broadcast Notice', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                  ),
                  OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(foregroundColor: kRose, side: const BorderSide(color: kRose)),
                    onPressed: () => onNavigate(AdminSection.flags),
                    icon: const Icon(Icons.account_tree, size: 16),
                    label: const Text('Duplicates Tree', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // Latest Registered Users Preview
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            const Text('Recent Members', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
            TextButton(onPressed: () => onNavigate(AdminSection.users), child: const Text('See All ->')),
          ],
        ),
        ...users.take(4).map((u) => Container(
              margin: const EdgeInsets.only(bottom: 8),
              child: ListTile(
                tileColor: kCardDark,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: const BorderSide(color: kBorderBlue)),
                leading: CircleAvatar(backgroundColor: kEmerald.withValues(alpha: 0.2), child: Text((u['name'] ?? 'M').toString().isNotEmpty ? (u['name'] ?? 'M').toString()[0].toUpperCase() : 'M', style: const TextStyle(color: kEmerald, fontWeight: FontWeight.w900))),
                title: Text((u['name'] ?? 'Member').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5)),
                subtitle: Text('${u['email'] ?? '—'} • ${u['phone'] ?? 'No phone'}', style: const TextStyle(fontSize: 11, color: Colors.white60)),
                trailing: Text(fmtINR((u['balance'] ?? 0) as num), style: const TextStyle(fontWeight: FontWeight.w900, color: kEmerald)),
                onTap: () => onInspectUser(u),
              ),
            )),
      ],
    );
  }

  Widget _kpiCard(String title, String val, String sub, Color color, VoidCallback onTap) => InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: kCardDark, borderRadius: BorderRadius.circular(14), border: Border.all(color: color.withValues(alpha: 0.45))),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(title, style: const TextStyle(fontSize: 11.5, color: Colors.white70, fontWeight: FontWeight.w700)),
              Text(val, style: TextStyle(fontSize: 24, fontWeight: FontWeight.w900, color: color)),
              Text(sub, style: const TextStyle(fontSize: 10, color: Colors.white54), maxLines: 1, overflow: TextOverflow.ellipsis),
            ],
          ),
        ),
      );

  Widget _hisabPill(String label, String value, Color color) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
        decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(10), border: Border.all(color: color.withValues(alpha: 0.4))),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: const TextStyle(fontSize: 10, color: Colors.white60)),
            Text(value, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w900, color: color)),
          ],
        ),
      );
}

// ============================================================================
// 2. TASK VERIFICATIONS TAB (Fixed case-insensitive Approved/Rejected + Mobile/Web + Category + Masked Copy!)
// ============================================================================
class _VerificationsTab extends StatefulWidget {
  final List<Map<String, dynamic>> submissions;
  final List<Map<String, dynamic>> users;
  final List<Map<String, dynamic>> withdrawals;
  final void Function(String id)? onRtdbDeleted;
  final Future<void> Function()? onSyncRtdb;
  const _VerificationsTab({required this.submissions, required this.users, required this.withdrawals, this.onRtdbDeleted, this.onSyncRtdb});

  @override
  State<_VerificationsTab> createState() => _VerificationsTabState();
}

class _VerificationsTabState extends State<_VerificationsTab> {
  String _status = 'All';
  String _approvedSub = 'All Approved'; // All Approved | Mobile Verified | Web Verified
  String _mobileOutcome = 'All'; // All | Success | Fail
  String _cat = 'all';
  String _search = '';

  @override
  Widget build(BuildContext context) {
    final allCount = widget.submissions.length;
    final pendCount = widget.submissions.where((s) => normSubStatus(s['status']) == 'Pending').length;
    final appCount = widget.submissions.where((s) => normSubStatus(s['status']) == 'Approved').length;
    final rejCount = widget.submissions.where((s) => normSubStatus(s['status']) == 'Rejected').length;

    final filtered = widget.submissions.where((s) {
      final st = normSubStatus(s['status']);
      if (_status != 'All' && st != _status) return false;
      if (_status == 'Approved') {
        final hasPhone = (s['reviewPhone'] ?? '').toString().trim().isNotEmpty;
        final isFail = (s['reviewPhoneStatus'] ?? '').toString().toLowerCase() == 'fail';
        if (_approvedSub == 'Mobile Verified') {
          if (!hasPhone) return false;
          if (_mobileOutcome == 'Success' && isFail) return false;
          if (_mobileOutcome == 'Fail' && !isFail) return false;
        } else if (_approvedSub == 'Web Verified') {
          if (hasPhone) return false;
        }
      }
      final code = inferTaskCode(s);
      if (_cat != 'all' && code != _cat) return false;
      if (_search.trim().isNotEmpty) {
        final q = _search.trim().toLowerCase();
        final blob = '${s['userName'] ?? ''} ${s['taskTitle'] ?? ''} ${s['submittedEmail'] ?? ''} ${subProof(s)} ${s['id'] ?? ''}'.toLowerCase();
        if (!blob.contains(q)) return false;
      }
      return true;
    }).toList();

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 6),
          child: TextField(
            onChanged: (v) => setState(() => _search = v),
            decoration: InputDecoration(
              hintText: 'Search email, member name, ID...',
              prefixIcon: const Icon(Icons.search, color: kSky, size: 19),
              filled: true,
              fillColor: kCardDark,
              isDense: true,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: kBorderBlue)),
            ),
          ),
        ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Row(
            children: [
              _stChip('All', allCount, kSky),
              const SizedBox(width: 6),
              _stChip('Pending', pendCount, kAmber),
              const SizedBox(width: 6),
              _stChip('Approved', appCount, kEmerald),
              const SizedBox(width: 6),
              _stChip('Rejected', rejCount, kRose),
              if (widget.onSyncRtdb != null) ...[
                const SizedBox(width: 6),
                ActionChip(
                  avatar: const Icon(Icons.sync, size: 15, color: kSky),
                  label: const Text('Sync Cloud RTDB', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: kSky)),
                  onPressed: () async {
                    await widget.onSyncRtdb!();
                    if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Synced Cloud RTDB submissions!')));
                  },
                ),
              ],
            ],
          ),
        ),
        if (_status == 'Rejected' && rejCount > 0)
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 6, 12, 2),
            child: SizedBox(
              width: double.infinity,
              child: ElevatedButton.icon(
                style: ElevatedButton.styleFrom(backgroundColor: kRose, foregroundColor: Colors.white),
                onPressed: () async {
                  final rejected = widget.submissions.where((s) => normSubStatus(s['status']) == 'Rejected').toList();
                  if (rejected.isEmpty) return;
                  try {
                    final db = FirebaseFirestore.instance;
                    for (int idx = 0; idx < rejected.length; idx += 140) {
                      final end = math.min(idx + 140, rejected.length);
                      final chunk = rejected.sublist(idx, end);
                      final batch = db.batch();
                      for (final s in chunk) {
                        final id = (s['id'] ?? '').toString();
                        final binId = 'BIN-SUB-${id.replaceAll(RegExp(r"[^a-zA-Z0-9_-]"), "")}';
                        final label = '${s['userName'] ?? 'Member'} • ${s['submittedEmail'] ?? s['taskTitle'] ?? id} (Rejected)';
                        batch.set(db.collection('recycleBin').doc(binId), {
                          'id': binId,
                          'kind': 'submission',
                          'label': label,
                          'deletedAt': nowFormatted(),
                          'payload': sanitizeForFirestore(s),
                          'updatedAt': FieldValue.serverTimestamp(),
                        });
                        batch.delete(db.collection('submissions').doc(id));
                      }
                      await batch.commit();
                    }
                    try {
                      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
                      await Future.wait(
                        rejected.map((s) {
                          final id = (s['id'] ?? '').toString();
                          widget.onRtdbDeleted?.call(id);
                          return http.patch(
                            Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/submissions/$id.json${token != null && token.isNotEmpty ? "?auth=$token" : ""}'),
                            body: jsonEncode({'deletedInRecycleBin': true}),
                          ).catchError((_) => http.Response('', 500));
                        }),
                      );
                    } catch (_) {}
                    if (context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Moved ${rejected.length} rejected submissions to Recycle Bin!')));
                    }
                  } catch (e) {
                    if (context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Bulk Recycle error: $e')));
                    }
                  }
                },
                icon: const Icon(Icons.delete_sweep, size: 17),
                label: Text('Move All Rejected ($rejCount) to Recycle Bin', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12)),
              ),
            ),
          ),
        if (_status == 'Approved') ...[
          const SizedBox(height: 6),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Row(
              children: ['All Approved', 'Mobile Verified', 'Web Verified'].map((m) {
                return Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text(m, style: const TextStyle(fontSize: 11)),
                    selected: _approvedSub == m,
                    selectedColor: kSky.withValues(alpha: 0.28),
                    onSelected: (_) => setState(() => _approvedSub = m),
                  ),
                );
              }).toList(),
            ),
          ),
          if (_approvedSub == 'Mobile Verified')
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              child: Row(
                children: ['All', 'Success', 'Fail'].map((o) {
                  return Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: ChoiceChip(
                      label: Text(o == 'Success' ? '✅ Phone Success' : o == 'Fail' ? '❌ Phone Fail' : 'All Mobile', style: const TextStyle(fontSize: 11)),
                      selected: _mobileOutcome == o,
                      selectedColor: o == 'Fail' ? kRose.withValues(alpha: 0.3) : kEmerald.withValues(alpha: 0.3),
                      onSelected: (_) => setState(() => _mobileOutcome = o),
                    ),
                  );
                }).toList(),
              ),
            ),
        ],
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          child: Row(
            children: const [
              ('all', 'All Categories'),
              ('smart_gmail', 'Gmail'),
              ('image_task', '🖼️ Images'),
              ('whatsapp_share', 'WhatsApp'),
              ('instagram_video', 'Video'),
              ('special_login', 'Special'),
              ('telegram_join', 'Telegram'),
            ].map((pair) {
              return Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ChoiceChip(
                  label: Text(pair.$2, style: const TextStyle(fontSize: 11)),
                  selected: _cat == pair.$1,
                  selectedColor: kEmerald.withValues(alpha: 0.28),
                  onSelected: (_) => setState(() => _cat = pair.$1),
                ),
              );
            }).toList(),
          ),
        ),
        Expanded(
          child: filtered.isEmpty
              ? Center(child: Text('No $_status submissions match filters.', style: const TextStyle(color: Colors.white54)))
              : ListView.builder(
                  padding: const EdgeInsets.all(12),
                  itemCount: filtered.length,
                  itemBuilder: (ctx, i) {
                    final s = filtered[i];
                    final st = normSubStatus(s['status']);
                    final subEm = (s['submittedEmail'] ?? '').toString();
                    final amt = subAmount(s);
                    final phoneTag = (s['reviewPhone'] ?? '').toString();
                    final phoneFail = (s['reviewPhoneStatus'] ?? '').toString().toLowerCase() == 'fail';
                    final color = st == 'Approved' ? kEmerald : st == 'Rejected' ? kRose : kAmber;

                    return Card(
                      color: kCardDark,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: color.withValues(alpha: 0.45))),
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        title: Row(
                          children: [
                            Expanded(child: Text((s['taskTitle'] ?? 'Task').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5))),
                            Text(fmtINR(amt), style: TextStyle(fontWeight: FontWeight.w900, color: color, fontSize: 14)),
                          ],
                        ),
                        subtitle: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const SizedBox(height: 3),
                            Text('${s['userName'] ?? 'User'} • ${subEm.isNotEmpty ? maskEmail(subEm) : subProof(s)}', style: const TextStyle(fontSize: 12, color: Colors.white70)),
                            if ((s['submittedIp'] ?? '').toString().isNotEmpty || (s['submittedDeviceId'] ?? '').toString().isNotEmpty)
                              Text(
                                'Audit: ${(s['submittedIp'] ?? '').toString()} ${(s['submittedDeviceId'] ?? '').toString()}'.trim(),
                                style: const TextStyle(fontSize: 10.5, color: kAmber, fontFamily: 'monospace'),
                              ),
                            const SizedBox(height: 4),
                            Wrap(
                              spacing: 6,
                              runSpacing: 4,
                              children: [
                                _miniBadge(st, color),
                                if ((s['proofImage'] ?? '').toString().isNotEmpty)
                                  _miniBadge('🖼️ Image Proof', kEmerald),
                                if (s['submittedVpnDetected'] == true)
                                  _miniBadge('⚠️ VPN', kRose),
                                if (phoneTag.isNotEmpty)
                                  _miniBadge(phoneFail ? '❌ $phoneTag' : '📱 $phoneTag', phoneFail ? kRose : kSky)
                                else if (st == 'Approved')
                                  _miniBadge('💻 Web Verified', kIndigo),
                                Text((s['submittedAt'] ?? '').toString(), style: const TextStyle(fontSize: 10.5, color: Colors.white38)),
                              ],
                            ),
                          ],
                        ),
                        trailing: st == 'Rejected'
                            ? IconButton(
                                tooltip: 'Move Rejected to Recycle Bin',
                                icon: const Icon(Icons.delete_outline, color: kRose),
                                onPressed: () => _moveSubToBin(context, s),
                              )
                            : const Icon(Icons.chevron_right, color: kSky),
                        onTap: () => _openSubmissionSheet(s),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Future<void> _moveSubToBin(BuildContext context, Map<String, dynamic> s) async {
    final id = (s['id'] ?? '').toString();
    final binId = 'BIN-SUB-${id.replaceAll(RegExp(r"[^a-zA-Z0-9_-]"), "")}';
    final label = '${s['userName'] ?? 'Member'} • ${s['submittedEmail'] ?? s['taskTitle'] ?? id} (Rejected)';
    await FirebaseFirestore.instance.collection('recycleBin').doc(binId).set({
      'id': binId,
      'kind': 'submission',
      'label': label,
      'deletedAt': nowFormatted(),
      'payload': sanitizeForFirestore(s),
      'updatedAt': FieldValue.serverTimestamp(),
    });
    await FirebaseFirestore.instance.collection('submissions').doc(id).delete().catchError((_) {});
    try {
      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
      await http.patch(
        Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/submissions/$id.json${token != null && token.isNotEmpty ? "?auth=$token" : ""}'),
        body: jsonEncode({'deletedInRecycleBin': true}),
      );
    } catch (_) {}
    widget.onRtdbDeleted?.call(id);
  }

  Widget _stChip(String label, int count, Color color) => ChoiceChip(
        label: Text('$label ($count)', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700)),
        selected: _status == label,
        selectedColor: color.withValues(alpha: 0.3),
        onSelected: (_) => setState(() => _status = label),
      );

  Widget _miniBadge(String text, Color c) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
        decoration: BoxDecoration(color: c.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(8), border: Border.all(color: c.withValues(alpha: 0.5))),
        child: Text(text, style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: c)),
      );

  void _openSubmissionSheet(Map<String, dynamic> s) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: kCardDark,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
      builder: (ctx) => _SubmissionVerifyModal(
        s: s,
        onFullInspect: () {
          final uid = (s['userId'] ?? '').toString();
          final matched = widget.users.firstWhere((u) => u['id'] == uid, orElse: () => {'id': uid, 'name': s['userName'] ?? 'Member', 'balance': 0});
          Navigator.pop(ctx);
          Navigator.push(
            context,
            MaterialPageRoute(
              builder: (_) => FullInspectUserScreen(user: matched, allSubmissions: widget.submissions, allWithdrawals: widget.withdrawals),
            ),
          );
        },
      ),
    );
  }
}

class _SubmissionVerifyModal extends StatefulWidget {
  final Map<String, dynamic> s;
  final VoidCallback onFullInspect;
  const _SubmissionVerifyModal({required this.s, required this.onFullInspect});

  @override
  State<_SubmissionVerifyModal> createState() => _SubmissionVerifyModalState();
}

class _SubmissionVerifyModalState extends State<_SubmissionVerifyModal> {
  bool _showDetails = false;
  bool _copiedEmail = false;
  bool _copiedPass = false;
  bool _copiedProof = false;
  late TextEditingController _amtCtrl;
  late TextEditingController _remarkCtrl;
  String _selectedPhone = 'Redmi Note 7';
  final _customPhoneCtrl = TextEditingController();
  String _verifyType = 'web'; // 'web' | 'phone'
  String _rejectReason = kRejectReasons.first;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    final isGmail = inferTaskCode(widget.s) == 'smart_gmail';
    final rawAmt = subAmount(widget.s);
    // Gmail default min ₹14 enforced cleanly!
    final initAmt = isGmail ? (rawAmt > 0 && rawAmt < 20 ? rawAmt : 14) : (rawAmt > 0 ? rawAmt : 10);
    _amtCtrl = TextEditingController(text: initAmt.toString());
    _remarkCtrl = TextEditingController(text: (widget.s['adminRemark'] ?? '').toString());
    final existingPhone = (widget.s['reviewPhone'] ?? '').toString();
    if (existingPhone.isNotEmpty) {
      if (kPhonePresets.contains(existingPhone)) {
        _selectedPhone = existingPhone;
      } else {
        _selectedPhone = 'Other / Custom';
        _customPhoneCtrl.text = existingPhone;
      }
      _verifyType = 'phone';
    }
  }

  @override
  void dispose() {
    _amtCtrl.dispose();
    _remarkCtrl.dispose();
    _customPhoneCtrl.dispose();
    super.dispose();
  }

  String get _finalPhone => _selectedPhone == 'Other / Custom' ? _customPhoneCtrl.text.trim() : _selectedPhone;

  @override
  Widget build(BuildContext context) {
    final s = widget.s;
    final st = normSubStatus(s['status']);
    final email = (s['submittedEmail'] ?? '').toString();
    final pass = (s['submittedPassword'] ?? '').toString();
    final proof = subProof(s);
    final reviewedAt = (s['reviewedAt'] ?? '').toString();
    final phoneAt = (s['reviewPhoneAt'] ?? '').toString();
    final phoneTag = (s['reviewPhone'] ?? '').toString();
    final phoneFail = (s['reviewPhoneStatus'] ?? '').toString().toLowerCase() == 'fail';

    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.86,
      maxChildSize: 0.96,
      builder: (_, scroll) => ListView(
        controller: scroll,
        padding: const EdgeInsets.fromLTRB(18, 18, 18, 28),
        children: [
          Row(
            children: [
              Expanded(child: Text((s['taskTitle'] ?? 'Submission').toString(), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w900))),
              IconButton(
                tooltip: 'View Full Details & Timestamps',
                icon: Icon(_showDetails ? Icons.visibility : Icons.visibility_off, color: kSky),
                onPressed: () => setState(() => _showDetails = !_showDetails),
              ),
            ],
          ),
          Text('Member: ${s['userName'] ?? 'User'} • Status: $st', style: const TextStyle(color: Colors.white60, fontSize: 12)),
          const SizedBox(height: 8),
          Row(
            children: [
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(foregroundColor: kSky, side: const BorderSide(color: kBorderBlue)),
                onPressed: widget.onFullInspect,
                icon: const Icon(Icons.person_search, size: 16),
                label: const Text('Full Inspect User', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
              ),
              const SizedBox(width: 8),
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(foregroundColor: kAmber, side: const BorderSide(color: kAmber)),
                onPressed: () => _quickWarnUser(context, (s['userId'] ?? '').toString(), (s['userName'] ?? 'User').toString()),
                icon: const Icon(Icons.warning_amber, size: 16),
                label: const Text('Warn User', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
              ),
            ],
          ),
          const SizedBox(height: 12),

          if (email.isNotEmpty)
            _copyRow('Submitted Gmail', _showDetails ? email : maskEmail(email), _copiedEmail, () {
              Clipboard.setData(ClipboardData(text: email));
              setState(() => _copiedEmail = true);
            }),
          if (pass.isNotEmpty)
            _copyRow('Password', _showDetails ? pass : '••••••••', _copiedPass, () {
              Clipboard.setData(ClipboardData(text: pass));
              setState(() => _copiedPass = true);
            }),
          if (proof.isNotEmpty)
            _copyRow('Proof Summary', proof, _copiedProof, () {
              Clipboard.setData(ClipboardData(text: proof));
              setState(() => _copiedProof = true);
            }),
          if (decodeDataUrlBytes(s['proofImage']) != null) ...[
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(color: kBgDark, borderRadius: BorderRadius.circular(12), border: Border.all(color: kEmerald.withValues(alpha: 0.45))),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('🖼️ Uploaded Image / Screenshot Proof', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: kEmerald)),
                  const SizedBox(height: 8),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(8),
                    child: Image.memory(
                      decodeDataUrlBytes(s['proofImage'])!,
                      height: 200,
                      width: double.infinity,
                      fit: BoxFit.contain,
                    ),
                  ),
                ],
              ),
            ),
          ],

          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: kBgDark, borderRadius: BorderRadius.circular(12), border: Border.all(color: kBorderBlue)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Submitted: ${s['submittedAt'] ?? '—'}', style: const TextStyle(fontSize: 11.5, color: Colors.white70)),
                if ((s['submittedIp'] ?? s['ip'] ?? '').toString().isNotEmpty)
                  Text('Live IP at Submit: ${s['submittedIp'] ?? s['ip']}', style: const TextStyle(fontSize: 11.5, color: kAmber, fontFamily: 'monospace')),
                if ((s['submittedDeviceId'] ?? s['deviceId'] ?? '').toString().isNotEmpty)
                  Text('Device / MAC ID: ${s['submittedDeviceId'] ?? s['deviceId']}', style: const TextStyle(fontSize: 11.5, color: kSky, fontFamily: 'monospace')),
                if ((s['submittedLocation'] ?? s['location'] ?? '').toString().isNotEmpty)
                  Text('Location: ${s['submittedLocation'] ?? s['location']}', style: const TextStyle(fontSize: 11.5, color: kEmerald)),
                if (s['submittedVpnDetected'] == true)
                  Text('⚠️ VPN/Proxy: ${s['submittedVpnInfo'] ?? 'Detected'}', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: kRose)),
                if (reviewedAt.isNotEmpty) Text('Reviewed: $reviewedAt (${s['reviewedBy'] ?? 'Admin'})', style: const TextStyle(fontSize: 11.5, color: kSky)),
                if (phoneTag.isNotEmpty)
                  Text('${phoneFail ? "❌ Phone Failed" : "✅ Phone Verified"}: $phoneTag${phoneAt.isNotEmpty ? " @ $phoneAt" : ""}',
                      style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: phoneFail ? kRose : kEmerald)),
              ],
            ),
          ),

          const SizedBox(height: 14),
          const Text('Verify Mode (Web / Mobile Phone)', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: kSky)),
          const SizedBox(height: 6),
          Row(
            children: [
              Expanded(
                child: ChoiceChip(
                  label: const Text('💻 Web Verified'),
                  selected: _verifyType == 'web',
                  selectedColor: kSky.withValues(alpha: 0.28),
                  onSelected: (_) => setState(() => _verifyType = 'web'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: ChoiceChip(
                  label: const Text('📱 Phone Verified'),
                  selected: _verifyType == 'phone',
                  selectedColor: kEmerald.withValues(alpha: 0.28),
                  onSelected: (_) => setState(() => _verifyType = 'phone'),
                ),
              ),
            ],
          ),
          if (_verifyType == 'phone' || st == 'Approved') ...[
            const SizedBox(height: 10),
            DropdownButtonFormField<String>(
              value: _selectedPhone,
              dropdownColor: kCardDark,
              decoration: InputDecoration(labelText: 'Phone Model (Redmi Note 7 default)', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
              items: kPhonePresets.map((p) => DropdownMenuItem(value: p, child: Text(p))).toList(),
              onChanged: (v) => setState(() => _selectedPhone = v ?? 'Redmi Note 7'),
            ),
            if (_selectedPhone == 'Other / Custom') ...[
              const SizedBox(height: 8),
              TextField(controller: _customPhoneCtrl, decoration: InputDecoration(labelText: 'Custom Phone Model', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)))),
            ],
          ],

          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _amtCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(labelText: 'Credit Amount (₹)', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                flex: 2,
                child: TextField(
                  controller: _remarkCtrl,
                  decoration: InputDecoration(labelText: 'Admin Remark', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
                ),
              ),
            ],
          ),

          if (st == 'Pending') ...[
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              value: _rejectReason,
              isExpanded: true,
              dropdownColor: kCardDark,
              decoration: InputDecoration(labelText: 'Rejection Reason Preset (20 Presets)', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
              items: kRejectReasons.map((r) => DropdownMenuItem(value: r, child: Text(r, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12)))).toList(),
              onChanged: (v) => setState(() => _rejectReason = v ?? kRejectReasons.first),
            ),
            const SizedBox(height: 14),
            Row(
              children: [
                Expanded(
                  child: SizedBox(
                    height: 48,
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
                      onPressed: _busy ? null : _approvePending,
                      icon: const Icon(Icons.check_circle),
                      label: const Text('Approve & Credit', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: SizedBox(
                    height: 48,
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(backgroundColor: kRose, foregroundColor: Colors.white),
                      onPressed: _busy ? null : _rejectPending,
                      icon: const Icon(Icons.cancel),
                      label: const Text('Reject', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                ),
              ],
            ),
          ] else ...[
            const SizedBox(height: 14),
            Row(
              children: [
                Expanded(
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white, padding: const EdgeInsets.symmetric(vertical: 12)),
                    onPressed: _busy ? null : () => _savePhoneOutcome('success'),
                    icon: const Icon(Icons.phone_android),
                    label: const Text('Phone Success ✅', style: TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(backgroundColor: kRose, foregroundColor: Colors.white, padding: const EdgeInsets.symmetric(vertical: 12)),
                    onPressed: _busy ? null : () => _savePhoneOutcome('fail'),
                    icon: const Icon(Icons.phonelink_erase),
                    label: const Text('Phone Fail ❌', style: TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  Widget _copyRow(String label, String val, bool copied, VoidCallback onCopy) => Container(
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(color: kBgDark, borderRadius: BorderRadius.circular(12), border: Border.all(color: copied ? kEmerald : kBorderBlue)),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(label, style: const TextStyle(fontSize: 10, color: Colors.white54)),
                  Text(val, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5, fontFamily: 'monospace')),
                ],
              ),
            ),
            ElevatedButton.icon(
              style: ElevatedButton.styleFrom(backgroundColor: copied ? kEmerald : kBorderBlue, foregroundColor: Colors.white, padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8)),
              onPressed: onCopy,
              icon: Icon(copied ? Icons.check_circle : Icons.copy, size: 15),
              label: Text(copied ? 'Copied' : 'Copy', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12)),
            ),
          ],
        ),
      );

  Future<void> _approvePending() async {
    setState(() => _busy = true);
    try {
      final credit = num.tryParse(_amtCtrl.text.trim()) ?? 14;
      final idStr = widget.s['id'].toString();
      final sRef = FirebaseFirestore.instance.collection('submissions').doc(idStr);
      final uRef = FirebaseFirestore.instance.collection('users').doc(widget.s['userId'].toString());
      final code = inferTaskCode(widget.s);
      await FirebaseFirestore.instance.runTransaction((tx) async {
        final cur = await tx.get(sRef);
        if (cur.exists && normSubStatus(cur.data()?['status']) == 'Approved') return;
        final patch = <String, dynamic>{
          'id': idStr,
          'userId': widget.s['userId'] ?? '',
          'userName': widget.s['userName'] ?? '',
          'taskCode': code,
          'taskTitle': widget.s['taskTitle'] ?? '',
          'proofSummary': subProof(widget.s),
          if (widget.s['submittedEmail'] != null) 'submittedEmail': widget.s['submittedEmail'],
          if (widget.s['submittedPassword'] != null) 'submittedPassword': widget.s['submittedPassword'],
          'amount': subAmount(widget.s),
          'status': 'Approved',
          'creditedAmount': credit,
          'adminRemark': _remarkCtrl.text.trim().isEmpty ? 'Verified & credited' : _remarkCtrl.text.trim(),
          'reviewedAt': nowFormatted(),
          'reviewedBy': AdminFirebaseOptions.adminEmail,
          'verifyType': _verifyType,
          'updatedAt': FieldValue.serverTimestamp(),
        };
        if (_verifyType == 'phone' && _finalPhone.isNotEmpty) {
          patch['reviewPhone'] = _finalPhone;
          patch['reviewPhoneStatus'] = 'success';
          patch['reviewPhoneAt'] = nowFormatted();
        }
        tx.set(sRef, patch, SetOptions(merge: true));
        tx.set(uRef, {
          'balance': FieldValue.increment(credit),
          'totalEarned': FieldValue.increment(credit),
          if (code == 'smart_gmail') 'verifiedGmails': FieldValue.increment(1),
          'updatedAt': FieldValue.serverTimestamp(),
        }, SetOptions(merge: true));
      });
      try {
        final token = await FirebaseAuth.instance.currentUser?.getIdToken();
        await http.patch(
          Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/submissions/$idStr.json${token != null && token.isNotEmpty ? "?auth=$token" : ""}'),
          body: jsonEncode({
            'status': 'approved',
            'creditedAmount': credit,
            'adminRemark': _remarkCtrl.text.trim().isEmpty ? 'Verified & credited' : _remarkCtrl.text.trim(),
            'reviewedAt': DateTime.now().millisecondsSinceEpoch,
            'verifiedBy': AdminFirebaseOptions.adminEmail,
          }),
        );
      } catch (_) {}
      if (mounted) Navigator.pop(context);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _rejectPending() async {
    setState(() => _busy = true);
    try {
      final idStr = widget.s['id'].toString();
      final reason = _remarkCtrl.text.trim().isNotEmpty ? _remarkCtrl.text.trim() : _rejectReason;
      await FirebaseFirestore.instance.collection('submissions').doc(idStr).set({
        'id': idStr,
        'userId': widget.s['userId'] ?? '',
        'userName': widget.s['userName'] ?? '',
        'taskCode': inferTaskCode(widget.s),
        'taskTitle': widget.s['taskTitle'] ?? '',
        'proofSummary': subProof(widget.s),
        if (widget.s['submittedEmail'] != null) 'submittedEmail': widget.s['submittedEmail'],
        if (widget.s['submittedPassword'] != null) 'submittedPassword': widget.s['submittedPassword'],
        'amount': subAmount(widget.s),
        'status': 'Rejected',
        'adminRemark': reason,
        'reviewedAt': nowFormatted(),
        'reviewedBy': AdminFirebaseOptions.adminEmail,
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
      try {
        final token = await FirebaseAuth.instance.currentUser?.getIdToken();
        await http.patch(
          Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/submissions/$idStr.json${token != null && token.isNotEmpty ? "?auth=$token" : ""}'),
          body: jsonEncode({
            'status': 'rejected',
            'adminRemark': reason,
            'reviewedAt': DateTime.now().millisecondsSinceEpoch,
          }),
        );
      } catch (_) {}
      if (mounted) Navigator.pop(context);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _savePhoneOutcome(String outcome) async {
    setState(() => _busy = true);
    try {
      final idStr = widget.s['id'].toString();
      await FirebaseFirestore.instance.collection('submissions').doc(idStr).set({
        'reviewPhone': _finalPhone.isEmpty ? 'Redmi Note 7' : _finalPhone,
        'reviewPhoneStatus': outcome,
        'reviewPhoneAt': nowFormatted(),
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
      if (mounted) Navigator.pop(context);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }
}

void _quickWarnUser(BuildContext context, String uid, String name) {
  if (uid.isEmpty) return;
  final ctrl = TextEditingController();
  showDialog(
    context: context,
    builder: (ctx) => AlertDialog(
      backgroundColor: kCardDark,
      title: Text('Send Warning -> $name'),
      content: TextField(controller: ctrl, maxLines: 3, decoration: const InputDecoration(hintText: 'Enter warning message...')),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
        ElevatedButton(
          style: ElevatedButton.styleFrom(backgroundColor: kAmber, foregroundColor: Colors.black),
          onPressed: () async {
            await FirebaseFirestore.instance.collection('users').doc(uid).update({
              'adminWarning': ctrl.text.trim(),
              'adminWarningDismissed': false,
              'updatedAt': FieldValue.serverTimestamp(),
            });
            if (ctx.mounted) Navigator.pop(ctx);
          },
          child: const Text('Send Warning', style: TextStyle(fontWeight: FontWeight.w800)),
        ),
      ],
    ),
  );
}

// ============================================================================
// 3. WITHDRAWAL PAYOUTS TAB (Case-insensitive Paid / Rejected / Pending + Refund!)
// ============================================================================
class _WithdrawalsAdminTab extends StatefulWidget {
  final List<Map<String, dynamic>> withdrawals;
  final List<Map<String, dynamic>> users;
  final List<Map<String, dynamic>> allSubmissions;
  final void Function(String id)? onRtdbDeleted;
  const _WithdrawalsAdminTab({required this.withdrawals, required this.users, required this.allSubmissions, this.onRtdbDeleted});

  @override
  State<_WithdrawalsAdminTab> createState() => _WithdrawalsAdminTabState();
}

class _WithdrawalsAdminTabState extends State<_WithdrawalsAdminTab> {
  String _filter = 'All';

  @override
  Widget build(BuildContext context) {
    final allCount = widget.withdrawals.length;
    final pendCount = widget.withdrawals.where((w) => normWdStatus(w['status']) == 'Pending').length;
    final paidCount = widget.withdrawals.where((w) => normWdStatus(w['status']) == 'Paid').length;
    final rejCount = widget.withdrawals.where((w) => normWdStatus(w['status']) == 'Rejected').length;

    final filtered = _filter == 'All'
        ? widget.withdrawals
        : widget.withdrawals.where((w) => normWdStatus(w['status']) == _filter).toList();

    return Column(
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
          child: Row(
            children: [
              _chip('All', allCount, kSky),
              const SizedBox(width: 6),
              _chip('Pending', pendCount, kAmber),
              const SizedBox(width: 6),
              _chip('Paid', paidCount, kEmerald),
              const SizedBox(width: 6),
              _chip('Rejected', rejCount, kRose),
            ],
          ),
        ),
        if (_filter == 'Rejected' && rejCount > 0)
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 4, 12, 2),
            child: SizedBox(
              width: double.infinity,
              child: ElevatedButton.icon(
                style: ElevatedButton.styleFrom(backgroundColor: kRose, foregroundColor: Colors.white),
                onPressed: () async {
                  final rejected = widget.withdrawals.where((w) => normWdStatus(w['status']) == 'Rejected').toList();
                  if (rejected.isEmpty) return;
                  try {
                    final db = FirebaseFirestore.instance;
                    for (int idx = 0; idx < rejected.length; idx += 140) {
                      final end = math.min(idx + 140, rejected.length);
                      final chunk = rejected.sublist(idx, end);
                      final batch = db.batch();
                      for (final w in chunk) {
                        final id = (w['id'] ?? '').toString();
                        final binId = 'BIN-WD-${id.replaceAll(RegExp(r"[^a-zA-Z0-9_-]"), "")}';
                        final label = '${w['userName'] ?? 'Member'} • ${fmtINR((w['amount'] ?? 0) as num)} (${wdMethod(w)})';
                        batch.set(db.collection('recycleBin').doc(binId), {
                          'id': binId,
                          'kind': 'withdrawal',
                          'label': label,
                          'deletedAt': nowFormatted(),
                          'payload': sanitizeForFirestore(w),
                          'updatedAt': FieldValue.serverTimestamp(),
                        });
                        batch.delete(db.collection('withdrawals').doc(id));
                      }
                      await batch.commit();
                    }
                    try {
                      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
                      await Future.wait(
                        rejected.map((w) {
                          final id = (w['id'] ?? '').toString();
                          widget.onRtdbDeleted?.call(id);
                          return http.patch(
                            Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/withdrawals/$id.json${token != null && token.isNotEmpty ? "?auth=$token" : ""}'),
                            body: jsonEncode({'deletedInRecycleBin': true}),
                          ).catchError((_) => http.Response('', 500));
                        }),
                      );
                    } catch (_) {}
                    if (mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Moved ${rejected.length} rejected withdrawals to Recycle Bin!')));
                    }
                  } catch (e) {
                    if (mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Bulk Recycle error: $e')));
                    }
                  }
                },
                icon: const Icon(Icons.delete_sweep, size: 17),
                label: Text('Move All Rejected ($rejCount) to Recycle Bin', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12)),
              ),
            ),
          ),
        Expanded(
          child: filtered.isEmpty
              ? Center(child: Text('No $_filter payout requests.', style: const TextStyle(color: Colors.white54)))
              : ListView.builder(
                  padding: const EdgeInsets.all(12),
                  itemCount: filtered.length,
                  itemBuilder: (ctx, i) {
                    final w = filtered[i];
                    final st = normWdStatus(w['status']);
                    final amt = (w['amount'] ?? 0) as num;
                    final taxAmt = (w['taxAmount'] ?? 0) as num;
                    final totalDebited = (w['totalDeducted'] ?? amt) as num;
                    final bankName = (w['bankName'] ?? '').toString();
                    final bankIfsc = (w['bankIfsc'] ?? '').toString();
                    final matchedUserObj = widget.users.firstWhere(
                      (e) => e['id'] == (w['userId'] ?? '').toString(),
                      orElse: () => <String, dynamic>{},
                    );
                    final liveFaceBytes = decodeDataUrlBytes(w['facePreview']);
                    final baseFaceBytes = decodeDataUrlBytes(w['baselineFacePreview'] ?? matchedUserObj['withdrawalFacePreview']);
                    final selfMatchPct = w['faceSelfMatchPct'];
                    final dupFlag = (w['faceDuplicateFlag'] ?? '').toString();
                    final dest = wdDest(w);
                    final color = st == 'Paid' ? kEmerald : st == 'Rejected' ? kRose : kAmber;

                    return Card(
                      color: kCardDark,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: dupFlag.isNotEmpty ? kRose : color.withValues(alpha: 0.45))),
                      margin: const EdgeInsets.only(bottom: 10),
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(child: Text('${w['userName'] ?? 'User'} • ${wdMethod(w)}${bankName.isNotEmpty ? " ($bankName)" : ""}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5))),
                                Text(fmtINR(amt), style: TextStyle(fontWeight: FontWeight.w900, color: color, fontSize: 16)),
                              ],
                            ),
                            if (taxAmt > 0)
                              Padding(
                                padding: const EdgeInsets.only(top: 3),
                                child: Text(
                                  'Payout ${fmtINR(amt)} + 25% Tax ${fmtINR(taxAmt)} = Wallet Debit ${fmtINR(totalDebited)}',
                                  style: const TextStyle(fontSize: 11, color: kAmber, fontWeight: FontWeight.w700),
                                ),
                              ),
                            const SizedBox(height: 4),
                            Row(
                              children: [
                                Expanded(child: Text('${bankIfsc.isNotEmpty ? "IFSC: $bankIfsc • " : ""}$dest', style: const TextStyle(color: kSky, fontWeight: FontWeight.w700, fontSize: 12.5))),
                                IconButton(
                                  icon: const Icon(Icons.copy, size: 17, color: kSky),
                                  onPressed: () {
                                    Clipboard.setData(ClipboardData(text: dest));
                                    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Payout destination copied')));
                                  },
                                ),
                              ],
                            ),
                            if (liveFaceBytes != null || baseFaceBytes != null || dupFlag.isNotEmpty) ...[
                              const SizedBox(height: 6),
                              Container(
                                padding: const EdgeInsets.all(8),
                                decoration: BoxDecoration(
                                  color: kBgDark,
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(color: dupFlag.isNotEmpty ? kRose : kEmerald.withValues(alpha: 0.4)),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        if (baseFaceBytes != null) ...[
                                          Column(children: [
                                            ClipRRect(borderRadius: BorderRadius.circular(8), child: Image.memory(baseFaceBytes, width: 46, height: 46, fit: BoxFit.cover)),
                                            const SizedBox(height: 2),
                                            const Text('Registered', style: TextStyle(fontSize: 9.5, color: Colors.white60)),
                                          ]),
                                          const SizedBox(width: 10),
                                        ],
                                        if (liveFaceBytes != null) ...[
                                          Column(children: [
                                            ClipRRect(borderRadius: BorderRadius.circular(8), child: Image.memory(liveFaceBytes, width: 46, height: 46, fit: BoxFit.cover)),
                                            const SizedBox(height: 2),
                                            const Text('Live Scan', style: TextStyle(fontSize: 9.5, color: kSky)),
                                          ]),
                                          const SizedBox(width: 10),
                                        ],
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                selfMatchPct != null
                                                    ? 'Self Match: ${(selfMatchPct as num).toStringAsFixed(1)}%'
                                                    : 'First Withdrawal Face Registered',
                                                style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: w['faceSelfMismatch'] == true ? kRose : kEmerald),
                                              ),
                                              if (dupFlag.isNotEmpty)
                                                Text('🚨 $dupFlag', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: kRose)),
                                            ],
                                          ),
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                            ],
                            Text('Status: $st • ${fmtDateValue(w['requestedAt'] ?? w['paidAt'] ?? w['createdAt'])}', style: TextStyle(fontSize: 11.5, color: color, fontWeight: FontWeight.w700)),
                            if (wdNote(w).isNotEmpty)
                              Text('Note: ${wdNote(w)}', style: const TextStyle(fontSize: 11, color: Colors.white60)),
                            const SizedBox(height: 8),
                            Row(
                              children: [
                                TextButton.icon(
                                  onPressed: () {
                                    final uid = (w['userId'] ?? '').toString();
                                    final u = widget.users.firstWhere((e) => e['id'] == uid, orElse: () => {'id': uid, 'name': w['userName'] ?? 'Member', 'balance': 0});
                                    Navigator.push(context, MaterialPageRoute(builder: (_) => FullInspectUserScreen(user: u, allSubmissions: widget.allSubmissions, allWithdrawals: widget.withdrawals)));
                                  },
                                  icon: const Icon(Icons.person_search, size: 15, color: kSky),
                                  label: const Text('Inspect User', style: TextStyle(color: kSky, fontSize: 11.5)),
                                ),
                                const Spacer(),
                                if (st == 'Pending') ...[
                                  ElevatedButton.icon(
                                    style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
                                    onPressed: () => _handlePayout(w, 'Paid', ''),
                                    icon: const Icon(Icons.check, size: 15),
                                    label: const Text('Mark Paid', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                                  ),
                                  const SizedBox(width: 8),
                                  ElevatedButton.icon(
                                    style: ElevatedButton.styleFrom(backgroundColor: kRose, foregroundColor: Colors.white),
                                    onPressed: () => _promptRejectNote(w),
                                    icon: const Icon(Icons.undo, size: 15),
                                    label: const Text('Reject & Refund', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                                  ),
                                ] else if (st == 'Rejected') ...[
                                  ElevatedButton.icon(
                                    style: ElevatedButton.styleFrom(backgroundColor: kRose.withValues(alpha: 0.2), foregroundColor: kRose),
                                    onPressed: () => _moveWdToBin(w),
                                    icon: const Icon(Icons.delete_outline, size: 15),
                                    label: const Text('Delete -> Bin', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                                  ),
                                ],
                              ],
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _chip(String label, int count, Color c) => ChoiceChip(
        label: Text('$label ($count)', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700)),
        selected: _filter == label,
        selectedColor: c.withValues(alpha: 0.3),
        onSelected: (_) => setState(() => _filter = label),
      );

  void _promptRejectNote(Map<String, dynamic> w) {
    final noteCtrl = TextEditingController(text: 'Invalid payout details - refunded to wallet');
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: kCardDark,
        title: const Text('Reject & Refund Payout?'),
        content: TextField(controller: noteCtrl, decoration: const InputDecoration(labelText: 'Admin Note')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: kRose, foregroundColor: Colors.white),
            onPressed: () {
              Navigator.pop(ctx);
              _handlePayout(w, 'Rejected', noteCtrl.text.trim());
            },
            child: const Text('Reject & Refund'),
          ),
        ],
      ),
    );
  }

  Future<void> _moveWdToBin(Map<String, dynamic> w) async {
    final id = (w['id'] ?? '').toString();
    final binId = 'BIN-WD-${id.replaceAll(RegExp(r"[^a-zA-Z0-9_-]"), "")}';
    final label = '${w['userName'] ?? 'Member'} • ${fmtINR((w['amount'] ?? 0) as num)} (${wdMethod(w)})';
    await FirebaseFirestore.instance.collection('recycleBin').doc(binId).set({
      'id': binId,
      'kind': 'withdrawal',
      'label': label,
      'deletedAt': nowFormatted(),
      'payload': sanitizeForFirestore(w),
      'updatedAt': FieldValue.serverTimestamp(),
    });
    await FirebaseFirestore.instance.collection('withdrawals').doc(id).delete().catchError((_) {});
    try {
      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
      await http.patch(
        Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/withdrawals/$id.json${token != null && token.isNotEmpty ? "?auth=$token" : ""}'),
        body: jsonEncode({'deletedInRecycleBin': true}),
      );
    } catch (_) {}
    widget.onRtdbDeleted?.call(id);
  }

  Future<void> _handlePayout(Map<String, dynamic> w, String target, String note) async {
    final idStr = w['id'].toString();
    final wRef = FirebaseFirestore.instance.collection('withdrawals').doc(idStr);
    final uRef = FirebaseFirestore.instance.collection('users').doc(w['userId'].toString());
    final amt = (w['amount'] ?? 0) as num;
    final refundAmt = (w['totalDeducted'] ?? w['amount'] ?? 0) as num;
    await FirebaseFirestore.instance.runTransaction((tx) async {
      final cur = await tx.get(wRef);
      if (cur.exists && normWdStatus(cur.data()?['status']) != 'Pending') return;
      tx.set(wRef, {
        'id': idStr,
        'userId': w['userId'] ?? '',
        'userName': w['userName'] ?? '',
        'method': wdMethod(w),
        'destination': wdDest(w),
        'amount': amt,
        'status': target,
        if (target == 'Paid') 'paidAt': nowFormatted(),
        if (note.isNotEmpty) 'note': note,
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
      if (target == 'Rejected') {
        tx.set(uRef, {'balance': FieldValue.increment(refundAmt), 'updatedAt': FieldValue.serverTimestamp()}, SetOptions(merge: true));
      }
    });
    try {
      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
      await http.patch(
        Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/withdrawals/$idStr.json${token != null && token.isNotEmpty ? "?auth=$token" : ""}'),
        body: jsonEncode({
          'status': target == 'Paid' ? 'approved' : 'rejected',
          if (note.isNotEmpty) 'remark': note,
          'reviewedAt': DateTime.now().millisecondsSinceEpoch,
        }),
      );
    } catch (_) {}
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Marked $target')));
  }
}

// ============================================================================
// 4. REGISTERED USERS + SORT + FILTER + FULL INSPECT + MULTI-USER COMPARE
// ============================================================================
class _UsersAdminTab extends StatefulWidget {
  final List<Map<String, dynamic>> users;
  final List<Map<String, dynamic>> submissions;
  final List<Map<String, dynamic>> withdrawals;
  const _UsersAdminTab({required this.users, required this.submissions, required this.withdrawals});

  @override
  State<_UsersAdminTab> createState() => _UsersAdminTabState();
}

class _UsersAdminTabState extends State<_UsersAdminTab> {
  String _search = '';
  String _sort = 'newest';
  String _statusFilter = 'all';
  final Set<String> _compareIds = {};

  @override
  Widget build(BuildContext context) {
    final list = widget.users.where((u) {
      if (_statusFilter != 'all' && normUserStatus(u['status']) != _statusFilter) return false;
      if (_search.trim().isNotEmpty) {
        final q = _search.trim().toLowerCase();
        final blob = '${u['name'] ?? ''} ${u['email'] ?? ''} ${u['phone'] ?? ''} ${u['ipAddress'] ?? ''} ${u['deviceId'] ?? ''} ${u['id'] ?? ''}'.toLowerCase();
        if (!blob.contains(q)) return false;
      }
      return true;
    }).toList();

    list.sort((a, b) {
      switch (_sort) {
        case 'az':
          return (a['name'] ?? '').toString().toLowerCase().compareTo((b['name'] ?? '').toString().toLowerCase());
        case 'za':
          return (b['name'] ?? '').toString().toLowerCase().compareTo((a['name'] ?? '').toString().toLowerCase());
        case 'balance':
          return ((b['balance'] ?? 0) as num).compareTo((a['balance'] ?? 0) as num);
        case 'earner':
          return ((b['totalEarned'] ?? 0) as num).compareTo((a['totalEarned'] ?? 0) as num);
        case 'oldest':
          return sortCreatedDesc(b, a);
        default:
          return sortCreatedDesc(a, b);
      }
    });

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 6),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  onChanged: (v) => setState(() => _search = v),
                  decoration: InputDecoration(
                    hintText: 'Search name, Gmail, phone, IP, Device...',
                    prefixIcon: const Icon(Icons.search, color: kSky, size: 19),
                    isDense: true,
                    filled: true,
                    fillColor: kCardDark,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: kBorderBlue)),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              DropdownButton<String>(
                value: _sort,
                dropdownColor: kCardDark,
                items: const [
                  DropdownMenuItem(value: 'newest', child: Text('Newest')),
                  DropdownMenuItem(value: 'oldest', child: Text('Oldest')),
                  DropdownMenuItem(value: 'az', child: Text('A -> Z')),
                  DropdownMenuItem(value: 'za', child: Text('Z -> A')),
                  DropdownMenuItem(value: 'balance', child: Text('High Bal')),
                  DropdownMenuItem(value: 'earner', child: Text('Top Earner')),
                ],
                onChanged: (v) => setState(() => _sort = v ?? 'newest'),
              ),
            ],
          ),
        ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Row(
            children: [
              _stChip('all', 'All (${widget.users.length})'),
              const SizedBox(width: 6),
              _stChip('active', 'Active'),
              const SizedBox(width: 6),
              _stChip('pending_review', 'Pending Review'),
              const SizedBox(width: 6),
              _stChip('suspended', 'Suspended'),
              if (_compareIds.length >= 2) ...[
                const SizedBox(width: 8),
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(backgroundColor: kIndigo, foregroundColor: Colors.white),
                  onPressed: _openMultiCompare,
                  icon: const Icon(Icons.compare_arrows, size: 16),
                  label: Text('Compare (${_compareIds.length})', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                ),
              ],
            ],
          ),
        ),
        Expanded(
          child: ListView.builder(
            padding: const EdgeInsets.all(12),
            itemCount: list.length,
            itemBuilder: (ctx, i) {
              final u = list[i];
              final uid = (u['id'] ?? '').toString();
              final st = normUserStatus(u['status']);
              final bal = (u['balance'] ?? 0) as num;
              final checked = _compareIds.contains(uid);
              final paidSum = widget.withdrawals.where((w) => w['userId'] == uid && normWdStatus(w['status']) == 'Paid').fold<num>(0, (p, w) => p + ((w['amount'] ?? 0) as num));

              return Card(
                color: kCardDark,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: st == 'suspended' ? kRose : checked ? kIndigo : kBorderBlue)),
                margin: const EdgeInsets.only(bottom: 10),
                child: ListTile(
                  leading: Checkbox(
                    value: checked,
                    activeColor: kIndigo,
                    onChanged: (v) => setState(() => v == true ? _compareIds.add(uid) : _compareIds.remove(uid)),
                  ),
                  title: Row(
                    children: [
                      Expanded(child: Text((u['name'] ?? 'Member').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14))),
                      Text(fmtINR(bal), style: const TextStyle(color: kEmerald, fontWeight: FontWeight.w900, fontSize: 14)),
                    ],
                  ),
                  subtitle: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Gmail: ${u['email'] ?? '—'}', style: const TextStyle(fontSize: 11.5, color: kSky)),
                      Text('Phone: ${u['phone'] ?? '—'} • Paid Out: ${fmtINR(paidSum)} • ${st.toUpperCase()}', style: const TextStyle(fontSize: 11, color: Colors.white60)),
                      if ((u['ipAddress'] ?? '').toString().isNotEmpty || (u['deviceId'] ?? '').toString().isNotEmpty)
                        Text('IP: ${u['ipAddress'] ?? '—'} • Dev: ${u['deviceId'] ?? '—'}', style: const TextStyle(fontSize: 10, color: Colors.white38)),
                    ],
                  ),
                  trailing: const Icon(Icons.chevron_right, color: kSky),
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) => FullInspectUserScreen(user: u, allSubmissions: widget.submissions, allWithdrawals: widget.withdrawals),
                    ),
                  ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }

  Widget _stChip(String key, String label) => ChoiceChip(
        label: Text(label, style: const TextStyle(fontSize: 11.5)),
        selected: _statusFilter == key,
        selectedColor: kSky.withValues(alpha: 0.25),
        onSelected: (_) => setState(() => _statusFilter = key),
      );

  void _openMultiCompare() {
    final selected = widget.users.where((u) => _compareIds.contains(u['id'])).toList();
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: kCardDark,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
      builder: (_) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.78,
        builder: (_, sc) => ListView(
          controller: sc,
          padding: const EdgeInsets.all(18),
          children: [
            const Text('Multi-User Inspect Compare', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: kSky)),
            const SizedBox(height: 12),
            ...selected.map((u) => Container(
                  margin: const EdgeInsets.only(bottom: 10),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(color: kBgDark, borderRadius: BorderRadius.circular(12), border: Border.all(color: kBorderBlue)),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('${u['name'] ?? 'Member'} (${normUserStatus(u['status']).toUpperCase()})', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5)),
                      Text('Email: ${u['email'] ?? '—'} • Phone: ${u['phone'] ?? '—'}', style: const TextStyle(fontSize: 12, color: kSky)),
                      Text('Balance: ${fmtINR((u['balance'] ?? 0) as num)} • Earned: ${fmtINR((u['totalEarned'] ?? 0) as num)}', style: const TextStyle(fontSize: 12, color: kEmerald)),
                      Text('IP: ${u['ipAddress'] ?? '—'} • Device/MAC: ${u['deviceId'] ?? '—'} • Loc: ${u['location'] ?? '—'}', style: const TextStyle(fontSize: 11, color: Colors.white60)),
                    ],
                  ),
                )),
          ],
        ),
      ),
    );
  }
}

// ============================================================================
// FULL INSPECT USER SCREEN (Reads private/info subdoc too + Balance + History + Actions)
// ============================================================================
class FullInspectUserScreen extends StatefulWidget {
  final Map<String, dynamic> user;
  final List<Map<String, dynamic>> allSubmissions;
  final List<Map<String, dynamic>> allWithdrawals;
  const FullInspectUserScreen({super.key, required this.user, required this.allSubmissions, required this.allWithdrawals});

  @override
  State<FullInspectUserScreen> createState() => _FullInspectUserScreenState();
}

class _FullInspectUserScreenState extends State<FullInspectUserScreen> {
  Map<String, dynamic> _privateInfo = {};

  @override
  void initState() {
    super.initState();
    _loadPrivate();
  }

  Future<void> _loadPrivate() async {
    final uid = (widget.user['id'] ?? '').toString();
    if (uid.isEmpty) return;
    try {
      final snap = await FirebaseFirestore.instance.collection('users').doc(uid).collection('private').doc('info').get();
      if (snap.exists && mounted) setState(() => _privateInfo = snap.data() ?? {});
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final uid = (widget.user['id'] ?? '').toString();
    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance.collection('users').doc(uid).snapshots(),
      builder: (context, snap) {
        final u = snap.data?.data() ?? widget.user;
        final st = normUserStatus(u['status']);
        final bal = (u['balance'] ?? 0) as num;
        final email = (_privateInfo['email'] ?? u['email'] ?? '—').toString();
        final phone = (_privateInfo['phone'] ?? u['phone'] ?? '—').toString();
        final saved = (u['savedPayment'] is Map) ? Map<String, dynamic>.from(u['savedPayment']) : _privateInfo;
        final userSubs = widget.allSubmissions.where((s) => s['userId'] == uid).toList();
        final userWds = widget.allWithdrawals.where((w) => w['userId'] == uid).toList();

        return Scaffold(
          appBar: AppBar(title: Text('Inspect: ${u['name'] ?? 'User'}')),
          body: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(color: kCardDark, borderRadius: BorderRadius.circular(16), border: Border.all(color: kBorderBlue)),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text((u['name'] ?? 'Member').toString(), style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w900)),
                    const SizedBox(height: 4),
                    Text('Gmail: $email', style: const TextStyle(color: kSky, fontSize: 13)),
                    Text('Phone: $phone • Status: ${st.toUpperCase()}', style: const TextStyle(color: Colors.white70, fontSize: 12.5)),
                    if (st == 'suspended' && (u['suspendedAt'] ?? '').toString().isNotEmpty)
                      Text('Suspended At: ${u['suspendedAt']}', style: const TextStyle(color: kRose, fontSize: 11.5, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 8),
                    Text('Wallet: ${fmtINR(bal)} • Total Earned: ${fmtINR((u['totalEarned'] ?? 0) as num)}', style: const TextStyle(color: kEmerald, fontWeight: FontWeight.w900, fontSize: 15)),
                    const SizedBox(height: 6),
                    Text('IP: ${u['ipAddress'] ?? '—'} • Device/MAC: ${u['deviceId'] ?? '—'}\nLocation: ${u['location'] ?? '—'}\nJoined: ${u['joinedAt'] ?? '—'}',
                        style: const TextStyle(fontSize: 11, color: Colors.white54)),
                    if ((saved['upiId'] ?? '').toString().isNotEmpty || (saved['bankAccount'] ?? '').toString().isNotEmpty) ...[
                      const Divider(color: kBorderBlue, height: 18),
                      const Text('Saved Payout Details:', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: kSky)),
                      Text(
                        '${(saved['bankName'] ?? '').toString().isNotEmpty ? "${saved['bankName']} • " : ""}Bank: ${saved['bankAccount'] ?? '—'} (${saved['bankIfsc'] ?? '—'})${(saved['upiId'] ?? '').toString().isNotEmpty ? " • Legacy UPI: ${saved['upiId']}" : ""}',
                        style: const TextStyle(fontSize: 11.5, color: Colors.white70),
                      ),
                    ],
                    if (decodeDataUrlBytes(u['withdrawalFacePreview']) != null || (u['faceFraudFlag'] ?? '').toString().isNotEmpty) ...[
                      const Divider(color: kBorderBlue, height: 18),
                      Row(
                        children: [
                          if (decodeDataUrlBytes(u['withdrawalFacePreview']) != null) ...[
                            ClipRRect(
                              borderRadius: BorderRadius.circular(10),
                              child: Image.memory(decodeDataUrlBytes(u['withdrawalFacePreview'])!, width: 52, height: 52, fit: BoxFit.cover),
                            ),
                            const SizedBox(width: 10),
                          ],
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Text('Registered Withdrawal Face', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: kEmerald)),
                                if ((u['faceFraudFlag'] ?? '').toString().isNotEmpty)
                                  Text('🚨 ${u['faceFraudFlag']}', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: kRose)),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(backgroundColor: kSky, foregroundColor: kBgDark),
                      onPressed: () => _editBalance(context, uid, bal),
                      icon: const Icon(Icons.edit),
                      label: const Text('Edit Balance', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(backgroundColor: kAmber, foregroundColor: Colors.black),
                      onPressed: () => _quickWarnUser(context, uid, (u['name'] ?? 'User').toString()),
                      icon: const Icon(Icons.warning_amber),
                      label: const Text('Warn', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(backgroundColor: st == 'suspended' ? kEmerald : kRose, foregroundColor: Colors.white),
                      onPressed: () => FirebaseFirestore.instance.collection('users').doc(uid).update({
                        'status': st == 'suspended' ? 'active' : 'suspended',
                        'suspendedAt': st == 'suspended' ? '' : nowFormatted(),
                        'updatedAt': FieldValue.serverTimestamp(),
                      }),
                      icon: Icon(st == 'suspended' ? Icons.check : Icons.block),
                      label: Text(st == 'suspended' ? 'Activate' : 'Suspend', style: const TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              Text('User Withdrawals (${userWds.length})', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14, color: kSky)),
              const SizedBox(height: 6),
              ...userWds.map((w) => ListTile(
                    dense: true,
                    tileColor: kCardDark,
                    title: Text('${wdMethod(w)} • ${wdDest(w)}'),
                    subtitle: Text('${normWdStatus(w['status'])} • ${fmtDateValue(w['requestedAt'] ?? w['createdAt'])}${wdNote(w).isNotEmpty ? " • ${wdNote(w)}" : ""}'),
                    trailing: Text(fmtINR((w['amount'] ?? 0) as num), style: const TextStyle(fontWeight: FontWeight.w900, color: kEmerald)),
                  )),
              const SizedBox(height: 16),
              Text('User Submissions (${userSubs.length})', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14, color: kSky)),
              const SizedBox(height: 6),
              ...userSubs.map((s) => ListTile(
                    dense: true,
                    tileColor: kCardDark,
                    title: Text((s['taskTitle'] ?? 'Task').toString()),
                    subtitle: Text('${normSubStatus(s['status'])} • ${s['submittedEmail'] != null ? maskEmail(s['submittedEmail'].toString()) : subProof(s)}'),
                    trailing: Text(fmtINR(subAmount(s)), style: const TextStyle(fontWeight: FontWeight.w900)),
                  )),
            ],
          ),
        );
      },
    );
  }

  void _editBalance(BuildContext context, String uid, num current) {
    final c = TextEditingController(text: current.toString());
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: kCardDark,
        title: const Text('Update Wallet Balance'),
        content: TextField(controller: c, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'New Balance (₹)')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
            onPressed: () async {
              final v = num.tryParse(c.text.trim()) ?? current;
              await FirebaseFirestore.instance.collection('users').doc(uid).update({'balance': v.toDouble(), 'updatedAt': FieldValue.serverTimestamp()});
              if (ctx.mounted) Navigator.pop(ctx);
            },
            child: const Text('Save'),
          ),
        ],
      ),
    );
  }
}

// ============================================================================
// 5. TASK MANAGER TAB (Create, Pause/Resume, Edit Reward, Delete to Recycle Bin!)
// ============================================================================
class _TaskManagerTab extends StatelessWidget {
  final List<Map<String, dynamic>> tasks;
  const _TaskManagerTab({required this.tasks});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton.extended(
        backgroundColor: kEmerald,
        foregroundColor: Colors.white,
        onPressed: () => _openTaskEditor(context, null),
        icon: const Icon(Icons.add),
        label: const Text('New Task', style: TextStyle(fontWeight: FontWeight.w800)),
      ),
      body: tasks.isEmpty
          ? const Center(child: Text('No custom tasks yet. Tap + New Task.', style: TextStyle(color: Colors.white54)))
          : ListView.builder(
              padding: const EdgeInsets.fromLTRB(12, 12, 12, 80),
              itemCount: tasks.length,
              itemBuilder: (ctx, i) {
                final t = tasks[i];
                final active = t['active'] != false;
                return Card(
                  color: kCardDark,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: active ? kEmerald.withValues(alpha: 0.45) : kBorderBlue)),
                  margin: const EdgeInsets.only(bottom: 10),
                  child: ListTile(
                    title: Text((t['title'] ?? 'Task').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                    subtitle: Text('${t['code'] ?? 'custom'} • ${t['rewardLabel'] ?? ''} • ${active ? "ACTIVE" : "PAUSED"}', style: TextStyle(fontSize: 11.5, color: active ? kEmerald : kAmber)),
                    trailing: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Switch(
                          value: active,
                          activeColor: kEmerald,
                          onChanged: (v) => FirebaseFirestore.instance.collection('tasks').doc(t['id'].toString()).update({'active': v, 'updatedAt': FieldValue.serverTimestamp()}),
                        ),
                        IconButton(icon: const Icon(Icons.edit, color: kSky, size: 19), onPressed: () => _openTaskEditor(context, t)),
                        IconButton(
                          icon: const Icon(Icons.delete_outline, color: kRose, size: 19),
                          onPressed: () async {
                            final id = t['id'].toString();
                            await FirebaseFirestore.instance.collection('recycleBin').doc('RB-${DateTime.now().millisecondsSinceEpoch}').set({
                              'kind': 'task',
                              'title': t['title'] ?? 'Task',
                              'deletedAt': nowFormatted(),
                              'payload': t,
                              'createdAt': FieldValue.serverTimestamp(),
                            });
                            await FirebaseFirestore.instance.collection('tasks').doc(id).delete();
                          },
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
    );
  }

  void _openTaskEditor(BuildContext context, Map<String, dynamic>? existing) {
    final titleCtrl = TextEditingController(text: (existing?['title'] ?? '').toString());
    final catCtrl = TextEditingController(text: (existing?['category'] ?? 'Micro-Task').toString());
    final minCtrl = TextEditingController(text: (existing?['minReward'] ?? 14).toString());
    final maxCtrl = TextEditingController(text: (existing?['maxReward'] ?? 35).toString());
    final descCtrl = TextEditingController(text: (existing?['shortDesc'] ?? '').toString());
    String code = (existing?['code'] ?? 'smart_gmail').toString();

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: kCardDark,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => Padding(
          padding: EdgeInsets.fromLTRB(18, 18, 18, MediaQuery.of(ctx).viewInsets.bottom + 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(existing == null ? 'Create New Task' : 'Edit Task', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w900)),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                value: const ['smart_gmail', 'image_task', 'whatsapp_share', 'instagram_video', 'special_login', 'telegram_join', 'app_review'].contains(code) ? code : 'smart_gmail',
                dropdownColor: kCardDark,
                decoration: const InputDecoration(labelText: 'Task System Engine'),
                items: const [
                  DropdownMenuItem(value: 'smart_gmail', child: Text('Smart Gmail Creation')),
                  DropdownMenuItem(value: 'image_task', child: Text('Image / Screenshot Upload Task')),
                  DropdownMenuItem(value: 'whatsapp_share', child: Text('WhatsApp Share Engine')),
                  DropdownMenuItem(value: 'instagram_video', child: Text('Instagram / Video Task')),
                  DropdownMenuItem(value: 'special_login', child: Text('Special 100-Box Login')),
                  DropdownMenuItem(value: 'telegram_join', child: Text('Telegram / Social Task')),
                  DropdownMenuItem(value: 'app_review', child: Text('Custom Review / Survey')),
                ],
                onChanged: (v) => setS(() => code = v ?? 'smart_gmail'),
              ),
              const SizedBox(height: 8),
              TextField(controller: titleCtrl, decoration: const InputDecoration(labelText: 'Task Title')),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(child: TextField(controller: minCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Min ₹'))),
                  const SizedBox(width: 8),
                  Expanded(child: TextField(controller: maxCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Max ₹'))),
                ],
              ),
              const SizedBox(height: 8),
              TextField(controller: descCtrl, decoration: const InputDecoration(labelText: 'Short Description')),
              const SizedBox(height: 14),
              ElevatedButton(
                style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white, padding: const EdgeInsets.symmetric(vertical: 14)),
                onPressed: () async {
                  final id = (existing?['id'] ?? 'TASK-${DateTime.now().millisecondsSinceEpoch}').toString();
                  final minR = num.tryParse(minCtrl.text.trim()) ?? 10;
                  final maxR = num.tryParse(maxCtrl.text.trim()) ?? minR;
                  await FirebaseFirestore.instance.collection('tasks').doc(id).set({
                    'id': id,
                    'code': code,
                    'title': titleCtrl.text.trim(),
                    'category': catCtrl.text.trim(),
                    'minReward': minR,
                    'maxReward': maxR,
                    'rewardLabel': '₹$minR–₹$maxR',
                    'shortDesc': descCtrl.text.trim(),
                    'active': true,
                    'createdLabel': todayShort(),
                    'updatedAt': FieldValue.serverTimestamp(),
                  }, SetOptions(merge: true));
                  if (ctx.mounted) Navigator.pop(ctx);
                },
                child: const Text('Save Task', style: TextStyle(fontWeight: FontWeight.w800)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ============================================================================
// 6. FLAGS & DUPLICATES TREE VIEW (Device ID/MAC, IP, Duplicate Gmails + Direct Review!)
// ============================================================================
class _FlagsTreeTab extends StatelessWidget {
  final List<Map<String, dynamic>> users;
  final List<Map<String, dynamic>> submissions;
  final List<Map<String, dynamic>> withdrawals;
  const _FlagsTreeTab({required this.users, required this.submissions, required this.withdrawals});

  @override
  Widget build(BuildContext context) {
    final byMac = <String, List<Map<String, dynamic>>>{};
    final byIp = <String, List<Map<String, dynamic>>>{};
    final byGmail = <String, List<Map<String, dynamic>>>{};

    for (final u in users) {
      final dev = (u['deviceId'] ?? '').toString().trim();
      final ip = (u['ipAddress'] ?? '').toString().trim();
      if (dev.isNotEmpty) byMac.putIfAbsent(dev, () => []).add(u);
      if (ip.isNotEmpty) byIp.putIfAbsent(ip, () => []).add(u);
    }
    for (final s in submissions) {
      final em = (s['submittedEmail'] ?? '').toString().trim().toLowerCase();
      if (em.isNotEmpty) byGmail.putIfAbsent(em, () => []).add(s);
    }

    final dupMacs = byMac.entries.where((e) => e.value.length > 1).toList();
    final dupIps = byIp.entries.where((e) => e.value.length > 1).toList();
    final dupGmails = byGmail.entries.where((e) => e.value.length > 1).toList();

    // Shared Bank Accounts across different User IDs
    final byBank = <String, Map<String, Map<String, dynamic>>>{};
    for (final u in users) {
      final sp = u['savedPayment'] is Map ? u['savedPayment'] as Map : const {};
      final acct = (sp['bankAccount'] ?? '').toString().replaceAll(RegExp(r'[^A-Za-z0-9]'), '').toUpperCase();
      if (acct.length >= 6) {
        byBank.putIfAbsent(acct, () => {})[(u['id'] ?? '').toString()] = u;
      }
    }
    for (final w in withdrawals) {
      final key = (w['bankAccountKey'] ?? '').toString().replaceAll(RegExp(r'[^A-Za-z0-9]'), '').toUpperCase();
      final uid = (w['userId'] ?? '').toString();
      if (key.length >= 6 && uid.isNotEmpty) {
        final uObj = users.firstWhere((u) => u['id'] == uid, orElse: () => {'id': uid, 'name': w['userName'] ?? 'Member', 'email': ''});
        byBank.putIfAbsent(key, () => {})[uid] = uObj;
      }
    }
    final dupBanks = byBank.entries.where((e) => e.value.length > 1).toList();

    // Duplicate Faces across different User IDs
    final faceUsers = users.where((u) => u['withdrawalFaceSig'] is List && (u['withdrawalFaceSig'] as List).isNotEmpty).toList();
    final dupFaceClusters = <Map<String, dynamic>>[];
    final pairedKeys = <String>{};
    for (int i = 0; i < faceUsers.length; i++) {
      final u1 = faceUsers[i];
      final s1 = (u1['withdrawalFaceSig'] as List).map((e) => (e as num?)?.toDouble() ?? 0.0).toList();
      for (int j = i + 1; j < faceUsers.length; j++) {
        final u2 = faceUsers[j];
        final s2 = (u2['withdrawalFaceSig'] as List).map((e) => (e as num?)?.toDouble() ?? 0.0).toList();
        final pct = compareAdminUserFaceVectors(s1, s2);
        if (pct >= 84.0) {
          final pairKey = '${u1['id']}_${u2['id']}';
          pairedKeys.add(pairKey);
          dupFaceClusters.add({'pct': pct, 'u1': u1, 'u2': u2});
        }
      }
    }
    for (final u in users) {
      final flag = (u['faceFraudFlag'] ?? '').toString();
      final mUid = (u['faceMatchedUid'] ?? '').toString();
      if (flag.isNotEmpty && mUid.isNotEmpty && !pairedKeys.contains('${u['id']}_$mUid') && !pairedKeys.contains('${mUid}_${u['id']}')) {
        final u2 = users.firstWhere((e) => e['id'] == mUid, orElse: () => {'id': mUid, 'name': mUid, 'email': ''});
        dupFaceClusters.add({'pct': (u['faceMatchedPct'] ?? 90) as num, 'u1': u, 'u2': u2});
      }
    }

    final flaggedAccounts = users.where((u) => normUserStatus(u['status']) != 'active' || (u['faceFraudFlag'] ?? '').toString().isNotEmpty).toList();

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        _treeHeader('Duplicate Face Identity Clusters (${dupFaceClusters.length})', kRose),
        if (dupFaceClusters.isEmpty)
          const Padding(
            padding: EdgeInsets.only(bottom: 10),
            child: Text('No duplicate faces detected across accounts.', style: TextStyle(fontSize: 11.5, color: Colors.white54)),
          )
        else
          ...dupFaceClusters.map((c) {
            final u1 = c['u1'] as Map<String, dynamic>;
            final u2 = c['u2'] as Map<String, dynamic>;
            final b1 = decodeDataUrlBytes(u1['withdrawalFacePreview']);
            final b2 = decodeDataUrlBytes(u2['withdrawalFacePreview']);
            final pct = (c['pct'] as num).toStringAsFixed(1);
            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: kCardDark, borderRadius: BorderRadius.circular(12), border: Border.all(color: kRose)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('🚨 Duplicate Face Match: $pct% Similarity', style: const TextStyle(fontWeight: FontWeight.w900, color: kRose, fontSize: 13)),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      if (b1 != null) ClipRRect(borderRadius: BorderRadius.circular(8), child: Image.memory(b1, width: 46, height: 46, fit: BoxFit.cover)),
                      const SizedBox(width: 8),
                      Expanded(child: Text('${u1['name'] ?? 'User'} (${u1['email'] ?? ''})', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700))),
                      TextButton(
                        onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => FullInspectUserScreen(user: u1, allSubmissions: submissions, allWithdrawals: withdrawals))),
                        child: const Text('Inspect', style: TextStyle(fontSize: 11)),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      if (b2 != null) ClipRRect(borderRadius: BorderRadius.circular(8), child: Image.memory(b2, width: 46, height: 46, fit: BoxFit.cover)),
                      const SizedBox(width: 8),
                      Expanded(child: Text('${u2['name'] ?? 'User'} (${u2['email'] ?? ''})', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700))),
                      TextButton(
                        onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => FullInspectUserScreen(user: u2, allSubmissions: submissions, allWithdrawals: withdrawals))),
                        child: const Text('Inspect', style: TextStyle(fontSize: 11)),
                      ),
                    ],
                  ),
                ],
              ),
            );
          }),
        const SizedBox(height: 12),
        _treeHeader('Shared Bank Accounts Across Users (${dupBanks.length})', kAmber),
        ...dupBanks.map((e) => _clusterCard(context, 'Bank A/C: ${e.key}', e.value.values.toList(), isUser: true)),
        const SizedBox(height: 12),
        if (dupMacs.any((e) => e.value.length >= 3 && e.value.any((u) => normUserStatus(u['status']) == 'active')))
          Container(
            margin: const EdgeInsets.only(bottom: 12),
            child: ElevatedButton.icon(
              style: ElevatedButton.styleFrom(backgroundColor: kRose, foregroundColor: Colors.white, padding: const EdgeInsets.symmetric(vertical: 12)),
              onPressed: () async {
                int blocked = 0;
                for (final e in dupMacs) {
                  if (e.value.length >= 3) {
                    for (final u in e.value) {
                      if (normUserStatus(u['status']) == 'active') {
                        await FirebaseFirestore.instance.collection('users').doc(u['id'].toString()).update({
                          'status': 'suspended',
                          'suspendedAt': nowFormatted(),
                          'suspiciousReason': 'Multiple accounts (3+) on same device/MAC',
                          'updatedAt': FieldValue.serverTimestamp(),
                        });
                        blocked++;
                      }
                    }
                  }
                }
                if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Blocked $blocked suspicious multi-device accounts.')));
              },
              icon: const Icon(Icons.block),
              label: const Text('Block All Critical Suspicious (3+ MAC)', style: TextStyle(fontWeight: FontWeight.w800)),
            ),
          ),
        _treeHeader('Duplicate Device / MAC Clusters (${dupMacs.length})', kRose),
        ...dupMacs.map((e) => _clusterCard(context, 'Device/MAC: ${e.key}', e.value, isUser: true)),
        const SizedBox(height: 12),
        _treeHeader('Duplicate IP Clusters (${dupIps.length})', kAmber),
        ...dupIps.map((e) => _clusterCard(context, 'IP Address: ${e.key}', e.value, isUser: true)),
        const SizedBox(height: 12),
        _treeHeader('Duplicate Submitted Gmails (${dupGmails.length})', kSky),
        ...dupGmails.map((e) => _clusterCard(context, 'Gmail: ${maskEmail(e.key)}', e.value, isUser: false)),
        const SizedBox(height: 12),
        _treeHeader('Suspended / Pending Review Accounts (${flaggedAccounts.length})', kIndigo),
        ...flaggedAccounts.map((u) => ListTile(
              tileColor: kCardDark,
              title: Text('${u['name'] ?? 'Member'} • ${normUserStatus(u['status']).toUpperCase()}'),
              subtitle: Text('${u['email'] ?? '—'} • ${u['suspendedAt'] ?? ''}'),
              trailing: const Icon(Icons.chevron_right, color: kSky),
              onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => FullInspectUserScreen(user: u, allSubmissions: submissions, allWithdrawals: withdrawals))),
            )),
      ],
    );
  }

  Widget _treeHeader(String t, Color c) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Text(t, style: TextStyle(fontWeight: FontWeight.w900, color: c, fontSize: 13.5)),
      );

  Widget _clusterCard(BuildContext context, String title, List<Map<String, dynamic>> items, {required bool isUser}) => Container(
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: kCardDark, borderRadius: BorderRadius.circular(12), border: Border.all(color: kBorderBlue)),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('├─ $title (${items.length} matches)', style: const TextStyle(fontWeight: FontWeight.w800, color: Colors.white, fontSize: 12.5)),
            ...items.map((it) => Padding(
                  padding: const EdgeInsets.only(left: 14, top: 6),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          isUser ? '└── ${it['name'] ?? 'User'} (${it['email'] ?? ''})' : '└── ${it['userName'] ?? 'User'} • ${normSubStatus(it['status'])} • ${it['submittedAt'] ?? ''}',
                          style: const TextStyle(fontSize: 11.5, color: Colors.white70),
                        ),
                      ),
                      if (isUser)
                        TextButton(
                          onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => FullInspectUserScreen(user: it, allSubmissions: submissions, allWithdrawals: withdrawals))),
                          child: const Text('Inspect', style: TextStyle(fontSize: 11)),
                        ),
                    ],
                  ),
                )),
          ],
        ),
      );
}

// ============================================================================
// 7. WARNINGS LIST TAB
// ============================================================================
class _WarningsAdminTab extends StatelessWidget {
  final List<Map<String, dynamic>> users;
  final List<Map<String, dynamic>> allSubmissions;
  final List<Map<String, dynamic>> allWithdrawals;
  const _WarningsAdminTab({required this.users, required this.allSubmissions, required this.allWithdrawals});

  @override
  Widget build(BuildContext context) {
    final warned = users.where((u) => (u['adminWarning'] ?? '').toString().trim().isNotEmpty).toList();
    if (warned.isEmpty) return const Center(child: Text('No active user warnings.', style: TextStyle(color: Colors.white54)));
    return ListView.builder(
      padding: const EdgeInsets.all(12),
      itemCount: warned.length,
      itemBuilder: (ctx, i) {
        final u = warned[i];
        return Card(
          color: kCardDark,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: const BorderSide(color: kAmber)),
          margin: const EdgeInsets.only(bottom: 10),
          child: ListTile(
            title: Text((u['name'] ?? 'Member').toString(), style: const TextStyle(fontWeight: FontWeight.w800)),
            subtitle: Text('Warning: ${u['adminWarning']}\nStatus: ${normUserStatus(u['status']).toUpperCase()}', style: const TextStyle(color: Colors.white70, fontSize: 12)),
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                IconButton(
                  icon: const Icon(Icons.clear, color: kEmerald),
                  tooltip: 'Clear Warning',
                  onPressed: () => FirebaseFirestore.instance.collection('users').doc(u['id'].toString()).update({'adminWarning': '', 'adminWarningDismissed': true}),
                ),
                IconButton(
                  icon: const Icon(Icons.person_search, color: kSky),
                  onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => FullInspectUserScreen(user: u, allSubmissions: allSubmissions, allWithdrawals: allWithdrawals))),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

// ============================================================================
// 8. COMPLAINTS & TICKETS TAB
// ============================================================================
class _TicketsAdminTab extends StatelessWidget {
  final List<Map<String, dynamic>> complaints;
  const _TicketsAdminTab({required this.complaints});

  @override
  Widget build(BuildContext context) {
    if (complaints.isEmpty) return const Center(child: Text('No support tickets.', style: TextStyle(color: Colors.white54)));
    return ListView.builder(
      padding: const EdgeInsets.all(12),
      itemCount: complaints.length,
      itemBuilder: (ctx, i) {
        final c = complaints[i];
        final resolved = (c['status'] ?? 'Open').toString().toLowerCase() == 'resolved';
        final isPay = (c['complaintKind'] ?? '').toString() == 'payment' || (c['id'] ?? '').toString().startsWith('PAYCMP');
        final proofB64 = (c['proofImage'] ?? '').toString();
        Uint8List? proofBytes;
        if (proofB64.contains('base64,')) {
          try {
            proofBytes = base64Decode(proofB64.split('base64,').last);
          } catch (_) {}
        }
        return Card(
          color: kCardDark,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: resolved ? kEmerald : (isPay ? kRose : kAmber))),
          margin: const EdgeInsets.only(bottom: 10),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    if (isPay) ...[
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                        margin: const EdgeInsets.only(right: 6),
                        decoration: BoxDecoration(color: kAmber.withValues(alpha: 0.2), borderRadius: BorderRadius.circular(6)),
                        child: const Text('PAYMENT', style: TextStyle(color: kAmber, fontSize: 10, fontWeight: FontWeight.w900)),
                      ),
                    ],
                    Expanded(child: Text((c['subject'] ?? 'Ticket').toString(), style: const TextStyle(fontWeight: FontWeight.w800))),
                    Text((c['status'] ?? (resolved ? 'Resolved' : 'Open')).toString(), style: TextStyle(color: resolved ? kEmerald : kAmber, fontWeight: FontWeight.w800, fontSize: 12)),
                  ],
                ),
                Text('${c['userName'] ?? 'User'} • ${c['category'] ?? ''}', style: const TextStyle(fontSize: 11.5, color: kSky)),
                if (isPay) ...[
                  const SizedBox(height: 4),
                  Text(
                    'Txn: ${c['paymentTxnId'] ?? '-'} • Amount: ₹${c['paymentAmount'] ?? '-'} • Status: ${c['paymentStatus'] ?? '-'}${(c['paymentUtr'] ?? '').toString().isNotEmpty ? ' • UTR: ${c['paymentUtr']}' : ''}',
                    style: const TextStyle(fontSize: 11, color: kAmber, fontWeight: FontWeight.w700),
                  ),
                ],
                const SizedBox(height: 6),
                Text((c['message'] ?? '').toString(), style: const TextStyle(fontSize: 12.5, color: Colors.white70)),
                if (proofBytes != null) ...[
                  const SizedBox(height: 8),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(8),
                    child: Image.memory(proofBytes, height: 140, fit: BoxFit.contain),
                  ),
                ],
                if ((c['reply'] ?? '').toString().isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text('Reply: ${c['reply']}', style: const TextStyle(fontSize: 12, color: kEmerald)),
                ],
                const SizedBox(height: 8),
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
                  onPressed: () => _replyTicket(context, c),
                  icon: const Icon(Icons.reply, size: 16),
                  label: Text(resolved ? 'Edit Reply' : 'Reply & Resolve', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12)),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  void _replyTicket(BuildContext context, Map<String, dynamic> c) {
    final ctrl = TextEditingController(text: (c['reply'] ?? '').toString());
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: kCardDark,
        title: const Text('Reply & Resolve Ticket'),
        content: TextField(controller: ctrl, maxLines: 4, decoration: const InputDecoration(hintText: 'Write admin response...')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
            onPressed: () async {
              await FirebaseFirestore.instance.collection('complaints').doc(c['id'].toString()).update({
                'status': 'Resolved',
                'reply': ctrl.text.trim(),
                'updatedAt': FieldValue.serverTimestamp(),
              });
              if (ctx.mounted) Navigator.pop(ctx);
            },
            child: const Text('Send & Resolve'),
          ),
        ],
      ),
    );
  }
}

// ============================================================================
// 9. NOTICE BOARD TAB
// ============================================================================
class _NoticesAdminTab extends StatelessWidget {
  final List<Map<String, dynamic>> notices;
  const _NoticesAdminTab({required this.notices});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton.extended(
        backgroundColor: kSky,
        foregroundColor: kBgDark,
        onPressed: () => _addNotice(context),
        icon: const Icon(Icons.campaign),
        label: const Text('Post Notice', style: TextStyle(fontWeight: FontWeight.w800)),
      ),
      body: ListView.builder(
        padding: const EdgeInsets.fromLTRB(12, 12, 12, 80),
        itemCount: notices.length,
        itemBuilder: (ctx, i) {
          final n = notices[i];
          return Card(
            color: kCardDark,
            margin: const EdgeInsets.only(bottom: 10),
            child: ListTile(
              title: Text((n['title'] ?? 'Update').toString(), style: const TextStyle(fontWeight: FontWeight.w800)),
              subtitle: Text('${n['date'] ?? ''} • ${n['message'] ?? ''}', style: const TextStyle(fontSize: 12, color: Colors.white70)),
              trailing: IconButton(
                icon: const Icon(Icons.delete_outline, color: kRose),
                onPressed: () => FirebaseFirestore.instance.collection('notices').doc(n['id'].toString()).delete(),
              ),
            ),
          );
        },
      ),
    );
  }

  void _addNotice(BuildContext context) {
    final title = TextEditingController();
    final msg = TextEditingController();
    String cat = 'notification';
    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          backgroundColor: kCardDark,
          title: const Text('Broadcast Notice'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              DropdownButtonFormField<String>(
                value: cat,
                dropdownColor: kCardDark,
                items: const [
                  DropdownMenuItem(value: 'notification', child: Text('Notification')),
                  DropdownMenuItem(value: 'whats_new', child: Text("What's New")),
                  DropdownMenuItem(value: 'app_update', child: Text('App Update')),
                ],
                onChanged: (v) => setS(() => cat = v ?? 'notification'),
              ),
              TextField(controller: title, decoration: const InputDecoration(labelText: 'Title')),
              TextField(controller: msg, maxLines: 3, decoration: const InputDecoration(labelText: 'Message')),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
              onPressed: () async {
                final id = 'nt_${DateTime.now().millisecondsSinceEpoch}';
                await FirebaseFirestore.instance.collection('notices').doc(id).set({
                  'id': id,
                  'category': cat,
                  'title': title.text.trim(),
                  'message': msg.text.trim(),
                  'date': todayShort(),
                  'isNew': true,
                  'createdAt': FieldValue.serverTimestamp(),
                });
                if (ctx.mounted) Navigator.pop(ctx);
              },
              child: const Text('Publish'),
            ),
          ],
        ),
      ),
    );
  }
}

// ============================================================================
// 10. RECYCLE BIN TAB
// ============================================================================
class _RecycleBinTab extends StatelessWidget {
  final List<Map<String, dynamic>> items;
  const _RecycleBinTab({required this.items});

  Future<void> _restoreItem(BuildContext context, Map<String, dynamic> r) async {
    final kind = (r['kind'] ?? '').toString().toLowerCase();
    final rawPayload = r['payload'];
    final payload = rawPayload is Map ? Map<String, dynamic>.from(rawPayload) : <String, dynamic>{};
    final db = FirebaseFirestore.instance;
    if (kind == 'submission') {
      final sid = (payload['id'] ?? r['id'].toString().replaceFirst('BIN-SUB-', '')).toString();
      await db.collection('submissions').doc(sid).set({...payload, 'id': sid, 'updatedAt': FieldValue.serverTimestamp()}, SetOptions(merge: true));
      try {
        final token = await FirebaseAuth.instance.currentUser?.getIdToken();
        await http.patch(
          Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/submissions/$sid.json${token != null && token.isNotEmpty ? "?auth=$token" : ""}'),
          body: jsonEncode({'deletedInRecycleBin': null}),
        );
      } catch (_) {}
    } else if (kind == 'withdrawal') {
      final wid = (payload['id'] ?? r['id'].toString().replaceFirst('BIN-WD-', '')).toString();
      await db.collection('withdrawals').doc(wid).set({...payload, 'id': wid, 'updatedAt': FieldValue.serverTimestamp()}, SetOptions(merge: true));
      try {
        final token = await FirebaseAuth.instance.currentUser?.getIdToken();
        await http.patch(
          Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/withdrawals/$wid.json${token != null && token.isNotEmpty ? "?auth=$token" : ""}'),
          body: jsonEncode({'deletedInRecycleBin': null}),
        );
      } catch (_) {}
    } else if (kind == 'task') {
      final tid = (payload['id'] ?? r['id'].toString()).toString();
      await db.collection('tasks').doc(tid).set({...payload, 'id': tid, 'updatedAt': FieldValue.serverTimestamp()}, SetOptions(merge: true));
    } else if (kind == 'notice') {
      final nid = (payload['id'] ?? 'nt_${DateTime.now().millisecondsSinceEpoch}').toString();
      await db.collection('notices').doc(nid).set({...payload, 'id': nid, 'createdAt': FieldValue.serverTimestamp()}, SetOptions(merge: true));
    } else if (kind == 'worker') {
      final wid = (payload['uid'] ?? r['id'].toString()).toString();
      await db.collection('workers').doc(wid).set({...payload, 'uid': wid, 'updatedAt': FieldValue.serverTimestamp()}, SetOptions(merge: true));
    }
    await db.collection('recycleBin').doc(r['id'].toString()).delete();
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Restored ${r['label'] ?? r['id']}!')));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (items.isEmpty) return const Center(child: Text('Recycle bin is empty.', style: TextStyle(color: Colors.white54)));
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 2),
          child: SizedBox(
            width: double.infinity,
            child: ElevatedButton.icon(
              style: ElevatedButton.styleFrom(backgroundColor: kRose, foregroundColor: Colors.white),
              onPressed: () async {
                final batch = FirebaseFirestore.instance.batch();
                for (final r in items) {
                  batch.delete(FirebaseFirestore.instance.collection('recycleBin').doc(r['id'].toString()));
                }
                await batch.commit();
              },
              icon: const Icon(Icons.delete_forever, size: 17),
              label: Text('Empty Recycle Bin (${items.length})', style: const TextStyle(fontWeight: FontWeight.w800)),
            ),
          ),
        ),
        Expanded(
          child: ListView.builder(
            padding: const EdgeInsets.all(12),
            itemCount: items.length,
            itemBuilder: (ctx, i) {
              final r = items[i];
              return Card(
                color: kCardDark,
                margin: const EdgeInsets.only(bottom: 8),
                child: ListTile(
                  title: Text('${r['kind'] ?? 'item'}: ${r['label'] ?? r['title'] ?? r['id']}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13)),
                  subtitle: Text('Deleted: ${r['deletedAt'] ?? ''}', style: const TextStyle(fontSize: 11, color: Colors.white54)),
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      IconButton(
                        tooltip: 'Restore',
                        icon: const Icon(Icons.restore, color: kEmerald),
                        onPressed: () => _restoreItem(context, r),
                      ),
                      IconButton(
                        tooltip: 'Delete Forever',
                        icon: const Icon(Icons.delete_forever, color: kRose),
                        onPressed: () => FirebaseFirestore.instance.collection('recycleBin').doc(r['id'].toString()).delete(),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}

// ============================================================================
// 11. SYSTEM SETTINGS & APK VERSION CONTROL TAB
// ============================================================================
class _SettingsAdminTab extends StatefulWidget {
  final Map<String, dynamic> portalSettings;
  final List<Map<String, dynamic>> users;
  final List<Map<String, dynamic>> submissions;
  final List<Map<String, dynamic>> withdrawals;
  const _SettingsAdminTab({required this.portalSettings, required this.users, required this.submissions, required this.withdrawals});

  @override
  State<_SettingsAdminTab> createState() => _SettingsAdminTabState();
}

class _SettingsAdminTabState extends State<_SettingsAdminTab> {
  final _userApkVerCtrl = TextEditingController(text: AdminFirebaseOptions.appVersion);
  final _adminApkVerCtrl = TextEditingController(text: AdminFirebaseOptions.appVersion);
  bool _saving = false;
  EnrolledAdminFace? _enrolledFace;
  bool _faceLoading = true;
  double _threshold = 0.86;

  @override
  void initState() {
    super.initState();
    _loadFace();
  }

  Future<void> _loadFace({bool forceDbSync = false}) async {
    final f = forceDbSync
        ? await AdminFaceStorage.loadFromCloudAndSyncCache()
        : await AdminFaceStorage.loadLocalFirstThenSyncOnce();
    if (!mounted) return;
    setState(() {
      _enrolledFace = f;
      _threshold = (f?.threshold ?? 0.87).clamp(0.84, 0.96);
      _faceLoading = false;
    });
  }

  Future<void> _setupFace() async {
    final res = await Navigator.of(context).push<FaceSessionResult>(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => AdminFaceScannerScreen(
          mode: FaceSessionMode.enrollSetup,
          adminEmail: AdminFirebaseOptions.adminEmail,
          setupThreshold: _threshold,
        ),
      ),
    );
    if (!mounted || res == null || !res.success) return;
    setState(() => _enrolledFace = res.enrolledFace);
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('✅ Admin Face Setup complete & saved securely (Anti-Spoof Active)!')),
    );
  }

  Future<void> _testFaceVerify() async {
    final f = _enrolledFace;
    if (f == null) return;
    final res = await Navigator.of(context).push<FaceSessionResult>(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => AdminFaceScannerScreen(
          mode: FaceSessionMode.verifyUnlock,
          adminEmail: AdminFirebaseOptions.adminEmail,
          existingFace: f,
        ),
      ),
    );
    if (!mounted || res == null) return;
    await _loadFace();
    if (!mounted) return;
    final pct = (res.matchScore * 100).toStringAsFixed(1);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          res.success
              ? '✅ Face Verified Successfully! Match Score: $pct%'
              : (res.errorMessage.isNotEmpty ? res.errorMessage : '❌ Face did not match!'),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final faceBytes = _enrolledFace?.previewBytes;
    final dbPortraits = _enrolledFace?.dbPortraitBytes ?? const <Uint8List>[];

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        const Admin12DigitPinManagerCard(),
        // ADMIN FACE SECURITY & GUIDED LIVENESS SETUP CARD
        Container(
          padding: const EdgeInsets.all(14),
          margin: const EdgeInsets.only(bottom: 12),
          decoration: BoxDecoration(
            color: kCardDark,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: _enrolledFace != null ? kEmerald : kAmber),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  ClipOval(
                    child: faceBytes != null
                        ? Image.memory(faceBytes, width: 52, height: 52, fit: BoxFit.cover)
                        : Container(
                            width: 52,
                            height: 52,
                            color: kCardSubtle,
                            child: Icon(Icons.face_retouching_natural, color: _enrolledFace != null ? kEmerald : kAmber, size: 30),
                          ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text('Admin Face Security Setup', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 15, color: Colors.white)),
                        const SizedBox(height: 2),
                        Text(
                          _faceLoading
                              ? 'Loading face status...'
                              : _enrolledFace != null
                                  ? (_enrolledFace!.hasFiveDbFaces
                                      ? '5/5 Bg-Removed DB Faces Cached ✅ • Strict >= 4/5 Match'
                                      : 'Legacy (<5 faces) ⚠️ Re-Enroll 5 Faces Now!')
                                  : 'Not Enrolled ⚠️ • Setup 5 Faces Now',
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w700,
                            color: _enrolledFace != null && _enrolledFace!.hasFiveDbFaces ? kEmerald : kAmber,
                          ),
                        ),
                        if (_enrolledFace != null && _enrolledFace!.lastVerifiedAt.isNotEmpty)
                          Text(
                            'Last Match: ${(_enrolledFace!.lastMatchScore * 100).toStringAsFixed(0)}% (${_enrolledFace!.lastVerifiedAt})',
                            style: const TextStyle(fontSize: 10.5, color: Colors.white60),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
              if (dbPortraits.isNotEmpty) ...[
                const SizedBox(height: 10),
                Text(
                  'Phone-Cached DB Faces (${dbPortraits.length}/5 • Background Stripped):',
                  style: const TextStyle(fontSize: 10.5, color: kSky, fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: List.generate(dbPortraits.length, (i) {
                    return Container(
                      width: 44,
                      height: 52,
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: kEmerald.withValues(alpha: 0.7)),
                      ),
                      clipBehavior: Clip.antiAlias,
                      child: Image.memory(dbPortraits[i], fit: BoxFit.cover),
                    );
                  }),
                ),
              ],
              const SizedBox(height: 10),
              const Text(
                'Aadhaar FaceRD Engine: 5 pose captures save hote hain (Background Remove ke saath). Unlock sirf tab hoga jab aapke phone me cached 5 DB images me se kam-se-kam 4/5 match honge — capture score par nahi.',
                style: TextStyle(fontSize: 11, color: Colors.white70),
              ),
              const SizedBox(height: 10),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text('Match Strictness: ${(_threshold * 100).toInt()}%', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: kSky)),
                  const Text('84% — 96%', style: TextStyle(fontSize: 10.5, color: Colors.white54)),
                ],
              ),
              Slider(
                value: _threshold.clamp(0.84, 0.96),
                min: 0.84,
                max: 0.96,
                divisions: 12,
                activeColor: kEmerald,
                onChanged: (v) => setState(() => _threshold = v),
                onChangeEnd: (v) async {
                  if (_enrolledFace != null) {
                    final next = _enrolledFace!.copyWith(threshold: v);
                    await AdminFaceStorage.saveEverywhere(next);
                    if (mounted) setState(() => _enrolledFace = next);
                  }
                },
              ),
              if (_enrolledFace != null)
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  activeColor: kEmerald,
                  title: const Text('Require Face Verification on App Open', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                  value: _enrolledFace!.requireFaceEveryOpen,
                  onChanged: (val) async {
                    final next = _enrolledFace!.copyWith(requireFaceEveryOpen: val);
                    await AdminFaceStorage.saveEverywhere(next);
                    if (mounted) setState(() => _enrolledFace = next);
                  },
                ),
              const SizedBox(height: 8),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
                  onPressed: _setupFace,
                  icon: const Icon(Icons.face),
                  label: Text(_enrolledFace != null ? 'Re-Enroll 5 Admin Faces (FaceRD)' : 'Setup 5 Admin Faces (FaceRD)', style: const TextStyle(fontWeight: FontWeight.w800)),
                ),
              ),
              if (_enrolledFace != null) ...[
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: _testFaceVerify,
                        icon: const Icon(Icons.verified_user, color: kSky, size: 17),
                        label: const Text('Verify 4/5', style: TextStyle(color: kSky, fontWeight: FontWeight.w700)),
                      ),
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () async {
                          await _loadFace(forceDbSync: true);
                          if (mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(content: Text('DB Faces synced to phone cache ✅')),
                            );
                          }
                        },
                        icon: const Icon(Icons.sync, color: kEmerald, size: 17),
                        label: const Text('Sync DB', style: TextStyle(color: kEmerald, fontWeight: FontWeight.w700)),
                      ),
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () async {
                          await AdminFaceStorage.clearEverywhere();
                          if (mounted) {
                            setState(() => _enrolledFace = null);
                            ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Saved Admin Face data deleted.')));
                          }
                        },
                        icon: const Icon(Icons.delete_forever, color: kRose, size: 17),
                        label: const Text('Remove', style: TextStyle(color: kRose, fontWeight: FontWeight.w700)),
                      ),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: kCardDark, borderRadius: BorderRadius.circular(14), border: Border.all(color: kBorderBlue)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('APK Version Force-Update Sync (Firebase RTDB)', style: TextStyle(fontWeight: FontWeight.w800, color: kEmerald, fontSize: 14)),
              const SizedBox(height: 10),
              TextField(controller: _userApkVerCtrl, decoration: const InputDecoration(labelText: 'Required User APK Version (appVersion)')),
              const SizedBox(height: 8),
              TextField(controller: _adminApkVerCtrl, decoration: const InputDecoration(labelText: 'Required Admin APK Version (adminAppVersion)')),
              const SizedBox(height: 12),
              ElevatedButton.icon(
                style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
                onPressed: _saving ? null : _syncApkVersionsToRtdb,
                icon: const Icon(Icons.cloud_upload),
                label: Text(_saving ? 'Saving...' : 'Push Versions to Live Apps', style: const TextStyle(fontWeight: FontWeight.w800)),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        ElevatedButton.icon(
          style: ElevatedButton.styleFrom(backgroundColor: kSky, foregroundColor: kBgDark, padding: const EdgeInsets.symmetric(vertical: 14)),
          onPressed: () {
            final summary = 'Users: ${widget.users.length}, Submissions: ${widget.submissions.length}, Withdrawals: ${widget.withdrawals.length}, Generated: ${nowFormatted()}';
            Clipboard.setData(ClipboardData(text: summary));
            ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Audit Summary copied to clipboard!')));
          },
          icon: const Icon(Icons.copy_all),
          label: const Text('Copy Executive Summary Report', style: TextStyle(fontWeight: FontWeight.w800)),
        ),
      ],
    );
  }

  Future<void> _syncApkVersionsToRtdb() async {
    setState(() => _saving = true);
    try {
      final userVer = _userApkVerCtrl.text.trim();
      final adminVer = _adminApkVerCtrl.text.trim();
      await FirebaseFirestore.instance.collection('settings').doc('portal').set({
        'appVersion': userVer,
        'userApkVersion': userVer,
        'adminApkVersion': adminVer,
        'versionEpoch': kAdminVersionEpoch,
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));

      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
      final q = token != null && token.isNotEmpty ? '?auth=$token' : '';
      final uUrl = Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/appVersion.json$q');
      final aUrl = Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/adminAppVersion.json$q');
      final uRes = await http.put(uUrl, body: jsonEncode({'version': userVer, 'versionEpoch': kAdminVersionEpoch, 'notes': 'Update $userVer: Native OTA Updater, Signup Bonus, ₹2 Refer-on-Login, Telegram Bonus, Bank 25% Tax & VPN Shield.'}));
      final aRes = await http.put(aUrl, body: jsonEncode({'version': adminVer, 'versionEpoch': kAdminVersionEpoch, 'notes': 'Update $adminVer: 12-Digit Encrypted Vault PIN, 3-Level Referral Tree, Bonus Program & Native OTA.'}));
      if (mounted) {
        final msg = (uRes.statusCode == 200 && aRes.statusCode == 200)
            ? 'Synced to BOTH Firestore & RTDB ($userVer / $adminVer)!'
            : 'Firestore updated ($userVer / $adminVer)! RTDB returned ${uRes.statusCode}.';
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
      }
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Error: $e')));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }
}
