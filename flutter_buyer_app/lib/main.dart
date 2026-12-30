import 'dart:async';
import 'dart:convert';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import 'buyer_face_capture.dart';
import 'buyer_security_and_vault.dart';
import 'firebase_options.dart';
import 'security_guard.dart';

List<int> parseBuyerSemVer(String raw) {
  final clean = raw.trim().replaceFirst(RegExp(r'^[vV]'), '').split('+').first;
  final parts = clean.split('.');
  int p(int i) => i < parts.length ? (int.tryParse(parts[i].replaceAll(RegExp(r'\D'), '')) ?? 0) : 0;
  return [p(0), p(1), p(2)];
}

int compareBuyerSemVer(String a, String b) {
  final pa = parseBuyerSemVer(a);
  final pb = parseBuyerSemVer(b);
  for (int i = 0; i < 3; i++) {
    if (pa[i] != pb[i]) return pa[i].compareTo(pb[i]);
  }
  return 0;
}

Future<Map<String, String>?> fetchLatestBuyerApkRelease() async {
  String bestVer = '';
  String bestUrl = BuyerFirebaseOptions.buyerApkDownloadUrl;
  String bestNotes = 'New Buyer APK update ready with Copy-Only Vault & Security fixes.';

  void consider(String ver, {String? url, String? notes}) {
    final clean = ver.trim();
    if (clean.isEmpty || clean == 'null') return;
    if (parseBuyerSemVer(clean).every((n) => n == 0)) return;
    if (bestVer.isEmpty || compareBuyerSemVer(clean, bestVer) > 0) {
      bestVer = clean.startsWith('v') || clean.startsWith('V') ? clean : 'v$clean';
      bestUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
        rawUrl: url ?? '',
        tag: 'latest-buyer-apk',
        filePrefix: 'OnlineEarningBuyer',
        version: bestVer,
        defaultUrl: BuyerFirebaseOptions.buyerApkDownloadUrl,
      );
      if (notes != null && notes.trim().isNotEmpty) bestNotes = notes.trim();
    } else if (compareBuyerSemVer(clean, bestVer) == 0 &&
        url != null &&
        url.contains('OnlineEarningBuyer_$bestVer.apk')) {
      bestUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
        rawUrl: url,
        tag: 'latest-buyer-apk',
        filePrefix: 'OnlineEarningBuyer',
        version: bestVer,
        defaultUrl: BuyerFirebaseOptions.buyerApkDownloadUrl,
      );
    }
  }

  // 1. GitHub Releases API (latest-buyer-apk)
  try {
    final gh = await http
        .get(
          Uri.parse('https://api.github.com/repos/onlineearningcv/onlineearning/releases/tags/latest-buyer-apk'),
          headers: {'Accept': 'application/vnd.github+json'},
        )
        .timeout(const Duration(seconds: 7));
    if (gh.statusCode == 200) {
      final rel = jsonDecode(gh.body);
      if (rel is Map) {
        final m = RegExp(r'v?(\d+\.\d+\.\d+)').firstMatch('${rel['name'] ?? ''} ${rel['body'] ?? ''}');
        String? assetUrl;
        final assets = rel['assets'];
        if (m != null) {
          final v = 'v${m.group(1)}';
          final exactName = 'OnlineEarningBuyer_$v.apk';
          if (assets is List) {
            for (final a in assets.whereType<Map>()) {
              final name = (a['name'] ?? '').toString();
              final dl = (a['browser_download_url'] ?? '').toString();
              if (dl.startsWith(BuyerFirebaseOptions.trustedReleasePrefix) &&
                  (name == exactName || (assetUrl == null && name == 'OnlineEarningBuyer.apk'))) {
                assetUrl = dl;
              }
            }
          }
          assetUrl ??= 'https://github.com/onlineearningcv/onlineearning/releases/download/latest-buyer-apk/$exactName';
          consider(v, url: assetUrl, notes: (rel['body'] ?? '').toString());
        }
      }
    }
  } catch (_) {}

  // 2. Firestore settings/portal -> buyerApkVersion
  try {
    final snap = await FirebaseFirestore.instance.collection('settings').doc('portal').get().timeout(const Duration(seconds: 6));
    if (snap.exists) {
      final d = snap.data();
      final ep = (d?['versionEpoch'] as num?)?.toInt() ?? 0;
      final bv = (d?['buyerApkVersion'] ?? '').toString().trim();
      if (ep >= BuyerFirebaseOptions.versionEpoch && bv.isNotEmpty) {
        final norm = bv.startsWith('v') ? bv : 'v$bv';
        consider(
          norm,
          url: 'https://github.com/onlineearningcv/onlineearning/releases/download/latest-buyer-apk/OnlineEarningBuyer_$norm.apk',
        );
      }
    }
  } catch (_) {}

  // 3. Firebase RTDB buyerAppVersion
  try {
    final token = await FirebaseAuth.instance.currentUser?.getIdToken().catchError((_) => null);
    final q = token != null && token.isNotEmpty ? '?auth=${Uri.encodeComponent(token)}' : '';
    final res = await http
        .get(Uri.parse('${BuyerFirebaseOptions.rtdbBaseUrl}/earningPlatform/buyerAppVersion.json$q'))
        .timeout(const Duration(seconds: 7));
    if (res.statusCode == 200) {
      final raw = jsonDecode(res.body);
      if (raw is Map) {
        final ep = (raw['versionEpoch'] as num?)?.toInt() ?? 0;
        final rv = (raw['version'] ?? '').toString().trim();
        if (ep >= BuyerFirebaseOptions.versionEpoch && rv.isNotEmpty && rv != 'null') {
          final norm = rv.startsWith('v') ? rv : 'v$rv';
          consider(
            norm,
            url: 'https://github.com/onlineearningcv/onlineearning/releases/download/latest-buyer-apk/OnlineEarningBuyer_$norm.apk',
            notes: raw['notes']?.toString(),
          );
        }
      }
    }
  } catch (_) {}

  if (bestVer.isEmpty || compareBuyerSemVer(bestVer, BuyerFirebaseOptions.appVersion) <= 0) {
    return null;
  }
  return {'version': bestVer, 'url': bestUrl, 'notes': bestNotes};
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp(options: BuyerFirebaseOptions.android);
  final guard = await SecurityGuard.verifyIntegrity(expectedPackage: BuyerFirebaseOptions.expectedPackage);
  runApp(OnlineEarningBuyerApp(tamperReason: guard.safe ? null : guard.reason));
}

class OnlineEarningBuyerApp extends StatelessWidget {
  final String? tamperReason;
  const OnlineEarningBuyerApp({super.key, this.tamperReason});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'OnlineEarning Buyer',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark().copyWith(
        scaffoldBackgroundColor: const Color(0xFF070D1A),
        colorScheme: const ColorScheme.dark(
          primary: Color(0xFF10B981),
          secondary: Color(0xFF6366F1),
        ),
      ),
      home: tamperReason != null
          ? _BuyerTamperScreen(reason: tamperReason!)
          : const _BuyerRootShell(),
    );
  }
}

class _BuyerTamperScreen extends StatelessWidget {
  final String reason;
  const _BuyerTamperScreen({required this.reason});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.gpp_bad, size: 68, color: Color(0xFFF43F5E)),
              const SizedBox(height: 12),
              const Text('Buyer Security Block', style: TextStyle(fontSize: 21, fontWeight: FontWeight.w900)),
              const SizedBox(height: 8),
              Text('Modified or unsafe environment detected.\n($reason)', textAlign: TextAlign.center, style: const TextStyle(color: Colors.white70)),
            ],
          ),
        ),
      ),
    );
  }
}

// ----------------------------------------------------------------------------
// Force-Update Wrapper + Buyer Auth & Gate Orchestrator
// ----------------------------------------------------------------------------
class _BuyerRootShell extends StatefulWidget {
  const _BuyerRootShell();

  @override
  State<_BuyerRootShell> createState() => _BuyerRootShellState();
}

class _BuyerRootShellState extends State<_BuyerRootShell> with WidgetsBindingObserver {
  bool _updateBlocked = false;
  String _remoteVer = BuyerFirebaseOptions.appVersion;
  String _remoteUrl = BuyerFirebaseOptions.buyerApkDownloadUrl;
  String _remoteNotes = 'New Buyer APK update is ready.';
  bool _downloading = false;
  double _progress = 0;
  String _dlStatus = '';
  String? _otaErr;
  StreamSubscription? _otaSub;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _checkUpdate());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _checkUpdate();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _otaSub?.cancel();
    super.dispose();
  }

  Future<void> _checkUpdate({bool manual = false}) async {
    final upd = await fetchLatestBuyerApkRelease();
    if (!mounted) return;
    if (upd != null) {
      setState(() {
        _updateBlocked = true;
        _remoteVer = upd['version']!;
        _remoteUrl = upd['url']!;
        _remoteNotes = upd['notes']!;
      });
    } else if (manual) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Buyer App is up to date (${BuyerFirebaseOptions.appVersion})!')),
      );
    }
  }

  void _startOta() {
    final safeUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
      rawUrl: _remoteUrl,
      tag: 'latest-buyer-apk',
      filePrefix: 'OnlineEarningBuyer',
      version: _remoteVer,
      defaultUrl: BuyerFirebaseOptions.buyerApkDownloadUrl,
    );
    setState(() {
      _downloading = true;
      _progress = 0;
      _otaErr = null;
      _dlStatus = 'Downloading $_remoteVer...';
    });
    _otaSub?.cancel();
    _otaSub = NativeOtaUpdater.startUpdate(
      url: safeUrl,
      fileName: 'OnlineEarningBuyer_$_remoteVer.apk',
      onEvent: (status, prog, msg) {
        if (!mounted) return;
        if (status == 'PERMISSION_NEEDED') {
          setState(() {
            _downloading = false;
            _otaErr = msg;
          });
        } else if (status == 'DOWNLOADING') {
          setState(() {
            _downloading = true;
            _progress = prog.toDouble();
            _dlStatus = 'Downloading $prog%...';
          });
        } else if (status == 'INSTALLING') {
          setState(() {
            _downloading = false;
            _dlStatus = msg;
          });
        } else if (status == 'ERROR') {
          setState(() {
            _downloading = false;
            _otaErr = msg;
          });
        }
      },
    );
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
                  const Icon(Icons.system_update, size: 70, color: Color(0xFF10B981)),
                  const SizedBox(height: 14),
                  Text('Buyer Update Required ($_remoteVer)', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900)),
                  const SizedBox(height: 6),
                  Text('Installed: ${BuyerFirebaseOptions.appVersion} → Latest: $_remoteVer', style: const TextStyle(color: Color(0xFF38BDF8), fontWeight: FontWeight.w700)),
                  const SizedBox(height: 12),
                  Text(_remoteNotes, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white70)),
                  const SizedBox(height: 18),
                  if (_otaErr != null) ...[
                    Container(
                      padding: const EdgeInsets.all(12),
                      margin: const EdgeInsets.only(bottom: 12),
                      decoration: BoxDecoration(color: const Color(0xFFF43F5E).withValues(alpha: 0.15), borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFFF43F5E))),
                      child: Text(_otaErr!, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12)),
                    ),
                  ],
                  if (_downloading) ...[
                    LinearProgressIndicator(value: _progress / 100, minHeight: 10, color: const Color(0xFF10B981)),
                    const SizedBox(height: 8),
                    Text(_dlStatus, style: const TextStyle(color: Color(0xFF10B981), fontWeight: FontWeight.w700)),
                  ] else ...[
                    SizedBox(
                      width: double.infinity,
                      height: 50,
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white),
                        onPressed: _startOta,
                        icon: const Icon(Icons.download_for_offline),
                        label: Text(_otaErr != null ? 'Retry Auto Update (In-App)' : 'Auto Update Buyer APK', style: const TextStyle(fontWeight: FontWeight.w800)),
                      ),
                    ),
                    const SizedBox(height: 10),
                    SizedBox(
                      width: double.infinity,
                      height: 46,
                      child: OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: const Color(0xFF38BDF8),
                          side: const BorderSide(color: Color(0xFF38BDF8)),
                        ),
                        onPressed: () {
                          if (!NativeOtaUpdater.canTriggerSingleFallback()) return;
                          final singleUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
                            rawUrl: _remoteUrl,
                            tag: 'latest-buyer-apk',
                            filePrefix: 'OnlineEarningBuyer',
                            version: _remoteVer,
                            defaultUrl: BuyerFirebaseOptions.buyerApkDownloadUrl,
                          );
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(content: Text('Downloading ONLY Buyer APK ($_remoteVer)...')),
                          );
                          launchUrl(Uri.parse(singleUrl), mode: LaunchMode.externalApplication);
                        },
                        icon: const Icon(Icons.open_in_browser),
                        label: Text('Download ONLY Buyer APK ($_remoteVer)', style: const TextStyle(fontWeight: FontWeight.w800)),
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

    return StreamBuilder<User?>(
      stream: FirebaseAuth.instance.authStateChanges(),
      builder: (context, authSnap) {
        if (authSnap.connectionState == ConnectionState.waiting) {
          return const Scaffold(body: Center(child: CircularProgressIndicator(color: Color(0xFF10B981))));
        }
        final user = authSnap.data;
        if (user == null) return const _BuyerEmailLoginScreen();
        return _BuyerAccessGate(user: user, onCheckUpdate: () => _checkUpdate(manual: true));
      },
    );
  }
}

class _BuyerEmailLoginScreen extends StatefulWidget {
  const _BuyerEmailLoginScreen();

  @override
  State<_BuyerEmailLoginScreen> createState() => _BuyerEmailLoginScreenState();
}

class _BuyerEmailLoginScreenState extends State<_BuyerEmailLoginScreen> {
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  bool _obscure = true;
  bool _busy = false;
  String? _err;

  @override
  void initState() {
    super.initState();
    SharedPreferences.getInstance().then((p) {
      final last = p.getString('oe_buyer_last_email') ?? '';
      if (last.isNotEmpty && mounted) _emailCtrl.text = last;
    });
  }

  @override
  void dispose() {
    _emailCtrl.dispose();
    _passCtrl.dispose();
    super.dispose();
  }

  Future<void> _login() async {
    final em = _emailCtrl.text.trim();
    final pw = _passCtrl.text;
    if (!em.contains('@') || pw.length < 6) {
      setState(() => _err = 'Valid Buyer Email ID & min 6-char Password daalein.');
      return;
    }
    setState(() {
      _busy = true;
      _err = null;
    });
    try {
      final p = await SharedPreferences.getInstance();
      await p.setString('oe_buyer_last_email', em);
      await FirebaseAuth.instance.signInWithEmailAndPassword(email: em, password: pw);
    } on FirebaseAuthException catch (e) {
      setState(() => _err = e.message ?? 'Login failed.');
    } catch (e) {
      setState(() => _err = '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Container(
              constraints: const BoxConstraints(maxWidth: 380),
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(
                color: const Color(0xFF131C31),
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: const Color(0xFF22304D)),
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  ClipOval(
                    child: Image.asset(
                      'assets/logo.png',
                      width: 68,
                      height: 68,
                      fit: BoxFit.cover,
                      errorBuilder: (_, __, ___) => const Icon(Icons.shopping_bag, size: 54, color: Color(0xFF10B981)),
                    ),
                  ),
                  const SizedBox(height: 12),
                  const Text('Approved Buyer Login', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w900)),
                  const SizedBox(height: 4),
                  const Text('Sirf Web par Admin Approved Buyers hi login kar sakte hain.', textAlign: TextAlign.center, style: TextStyle(fontSize: 11.5, color: Colors.white60)),
                  const SizedBox(height: 18),
                  TextField(
                    controller: _emailCtrl,
                    keyboardType: TextInputType.emailAddress,
                    decoration: InputDecoration(
                      prefixIcon: const Icon(Icons.mail_outline),
                      labelText: 'Buyer Email ID',
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _passCtrl,
                    obscureText: _obscure,
                    decoration: InputDecoration(
                      prefixIcon: const Icon(Icons.lock_outline),
                      labelText: 'Password',
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                      suffixIcon: IconButton(
                        icon: Icon(_obscure ? Icons.visibility : Icons.visibility_off),
                        onPressed: () => setState(() => _obscure = !_obscure),
                      ),
                    ),
                  ),
                  if (_err != null) ...[
                    const SizedBox(height: 10),
                    Text(_err!, textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 12)),
                  ],
                  const SizedBox(height: 16),
                  SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white),
                      onPressed: _busy ? null : _login,
                      child: Text(_busy ? 'Signing in...' : 'Login to Buyer Vault', style: const TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                  const SizedBox(height: 10),
                  const Text('${BuyerFirebaseOptions.appVersion} • 12-Digit Auth + Face Lock', style: TextStyle(fontSize: 10.5, color: Colors.white38)),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _BuyerAccessGate extends StatefulWidget {
  final User user;
  final VoidCallback onCheckUpdate;
  const _BuyerAccessGate({required this.user, required this.onCheckUpdate});

  @override
  State<_BuyerAccessGate> createState() => _BuyerAccessGateState();
}

class _BuyerAccessGateState extends State<_BuyerAccessGate> {
  bool _pinUnlocked = false;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance.collection('buyerProfiles').doc(widget.user.uid).snapshots(),
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return const Scaffold(body: Center(child: CircularProgressIndicator(color: Color(0xFF10B981))));
        }
        final data = snap.data?.data();
        final status = (data?['status'] ?? '').toString();

        if (data == null || status != 'Approved') {
          return Scaffold(
            body: Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.lock_person, size: 64, color: Color(0xFFF59E0B)),
                    const SizedBox(height: 12),
                    Text(
                      data == null ? 'Not Registered as Buyer' : 'Buyer Status: $status',
                      style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      data == null
                          ? 'Pehle Web Dashboard -> "Upgrade to Buyer" par ₹15 One-Time Fee pay aur 12-digit code set karke Admin se approve karwayein.'
                          : status == 'Pending'
                              ? 'Aapka Buyer Upgrade Request abhi Admin review me hai.'
                              : 'Aapka Buyer access $status hai. Admin se sampark karein.',
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: Colors.white70, fontSize: 13),
                    ),
                    const SizedBox(height: 18),
                    ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFF43F5E), foregroundColor: Colors.white),
                      onPressed: () => FirebaseAuth.instance.signOut(),
                      icon: const Icon(Icons.logout),
                      label: const Text('Logout'),
                    ),
                  ],
                ),
              ),
            ),
          );
        }

        // Gate 1B: Admin Vault Pause Control
        if (data['vaultPaused'] == true) {
          final adminNote = (data['adminNote'] ?? '').toString().trim();
          return Scaffold(
            body: Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.pause_circle_filled, size: 64, color: Color(0xFFF59E0B)),
                    const SizedBox(height: 12),
                    const Text(
                      'Buyer Vault Paused by Admin',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 20, fontWeight: FontWeight.w900),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      adminNote.isNotEmpty
                          ? adminNote
                          : 'Admin ne aapka Buyer Vault abhi pause kiya hai. Kripya Admin se sampark karein.',
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: Colors.white70, fontSize: 13),
                    ),
                    const SizedBox(height: 18),
                    ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFF43F5E), foregroundColor: Colors.white),
                      onPressed: () => FirebaseAuth.instance.signOut(),
                      icon: const Icon(Icons.logout),
                      label: const Text('Logout'),
                    ),
                  ],
                ),
              ),
            ),
          );
        }

        // Gate 2: 12-Digit Buyer Security Code
        if (!_pinUnlocked) {
          return Buyer12DigitAuthGate(
            uid: widget.user.uid,
            profile: data,
            onUnlocked: () => setState(() => _pinUnlocked = true),
            onLogout: () => FirebaseAuth.instance.signOut(),
          );
        }

        // Gate 3: Mandatory 1-Time Live Face Capture on first Buyer APK entry
        final faceRegistered = data['faceRegistered'] == true && (data['buyerFacePreview'] ?? '').toString().isNotEmpty;
        if (!faceRegistered) {
          return BuyerFaceCaptureScreen(
            buyerEmail: (data['userEmail'] ?? widget.user.email ?? '').toString(),
            onLogout: () => FirebaseAuth.instance.signOut(),
            onCapturedAndSave: (res) async {
              final stamp = DateTime.now().toIso8601String().substring(0, 16).replaceAll('T', ' ');
              await FirebaseFirestore.instance.collection('buyerProfiles').doc(widget.user.uid).update({
                'faceRegistered': true,
                'buyerFacePreview': res.facePreview,
                'buyerFaceSig': res.faceSignature,
                'buyerFaceRegisteredAt': stamp,
                'updatedAt': FieldValue.serverTimestamp(),
              });
            },
          );
        }

        // Gate 4: Approved + 12-Digit Auth + Face Captured -> Copy-Only Vault
        return BuyerCopyOnlyVaultScreen(
          uid: widget.user.uid,
          buyerName: (data['userName'] ?? 'Buyer').toString(),
          buyerEmail: (data['userEmail'] ?? widget.user.email ?? '').toString(),
          appVersion: BuyerFirebaseOptions.appVersion,
          onLock: () => setState(() => _pinUnlocked = false),
          onCheckUpdate: widget.onCheckUpdate,
        );
      },
    );
  }
}
