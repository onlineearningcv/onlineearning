import 'dart:convert';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:ota_update/ota_update.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import 'firebase_options.dart';

const String kAdminEmail = 'sunnyroy121521@gmail.com';
const Color kGreenDark = Color(0xFF14532D);
const Color kGreenPrimary = Color(0xFF16A34A);
const Color kGreenBright = Color(0xFF22C55E);
const Color kBgLight = Color(0xFFF3F6F4);
const Color kTextDark = Color(0xFF111827);
const Color kTextMuted = Color(0xFF6B7280);

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp(options: OnlineEarningFirebaseOptions.android);
  // Enable full offline Firestore caching so balance & data show offline and auto-sync when online
  FirebaseFirestore.instance.settings = const Settings(
    persistenceEnabled: true,
    cacheSizeBytes: Settings.CACHE_SIZE_UNLIMITED,
  );
  runApp(const OnlineEarningApp());
}

String fmtINR(num value) => '₹${value.toDouble().toStringAsFixed(2)}';

String nowFormatted() {
  final now = DateTime.now();
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  final hour12 = now.hour % 12 == 0 ? 12 : now.hour % 12;
  final ampm = now.hour >= 12 ? 'pm' : 'am';
  final min = now.minute.toString().padLeft(2, '0');
  return '${now.day.toString().padLeft(2, '0')} ${months[now.month - 1]} ${now.year}, $hour12:$min $ampm';
}

bool isAdminUser(User? user) {
  return user != null && (user.email ?? '').toLowerCase() == kAdminEmail;
}

class OnlineEarningApp extends StatelessWidget {
  const OnlineEarningApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Online Earning',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(seedColor: kGreenPrimary, primary: kGreenPrimary),
        scaffoldBackgroundColor: kBgLight,
        appBarTheme: const AppBarTheme(
          backgroundColor: kGreenDark,
          foregroundColor: Colors.white,
          elevation: 0,
        ),
      ),
      home: const AuthGate(),
    );
  }
}

/// Persistent Auth Gate:
/// Starts directly at NO-scroll LoginScreen when logged out.
/// Once logged in, stays logged in permanently across restarts until Logout.
class AuthGate extends StatelessWidget {
  const AuthGate({super.key});

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: FirebaseAuth.instance.authStateChanges(),
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return Scaffold(
            backgroundColor: Colors.white,
            body: Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  ClipOval(
                    child: Image.asset(
                      'assets/logo.png',
                      width: 72,
                      height: 72,
                      fit: BoxFit.cover,
                      errorBuilder: (_, __, ___) => const Icon(Icons.wallet, size: 48, color: kGreenPrimary),
                    ),
                  ),
                  const SizedBox(height: 16),
                  const CircularProgressIndicator(color: kGreenPrimary),
                ],
              ),
            ),
          );
        }
        final user = snap.data;
        if (user == null) return const LoginScreen();
        return MainHomeShell(user: user);
      },
    );
  }
}

// ============================================================================
// 1. CLEAN NO-SCROLL LOGIN SCREEN (NO About Us, fits 100% on one screen)
// ============================================================================
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  bool _obscure = true;
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadSaved();
  }

  Future<void> _loadSaved() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString('oe_last_email');
    if (saved != null && saved.isNotEmpty && mounted) {
      _emailCtrl.text = saved;
    }
  }

  Future<void> _login() async {
    final email = _emailCtrl.text.trim();
    final pass = _passCtrl.text;
    if (email.isEmpty || !email.contains('@')) {
      setState(() => _error = 'Enter a valid Gmail / Email ID.');
      return;
    }
    if (pass.length < 6) {
      setState(() => _error = 'Enter your password (min 6 chars).');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('oe_last_email', email);
      await FirebaseAuth.instance.signInWithEmailAndPassword(email: email, password: pass);
    } on FirebaseAuthException catch (e) {
      setState(() => _error = e.message ?? 'Login failed.');
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _openRegisterSheet() {
    final nameCtrl = TextEditingController();
    final phoneCtrl = TextEditingController();
    final emailCtrl = TextEditingController();
    final passCtrl = TextEditingController();
    final refCtrl = TextEditingController(text: 'OE100');
    bool busy = false;
    String? err;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => Padding(
          padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('Create New Account', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900)),
              const SizedBox(height: 12),
              TextField(controller: nameCtrl, decoration: _inputDec('Full Name', Icons.person_outline)),
              const SizedBox(height: 10),
              TextField(controller: phoneCtrl, keyboardType: TextInputType.phone, decoration: _inputDec('Phone (10 digits)', Icons.phone_android)),
              const SizedBox(height: 10),
              TextField(controller: emailCtrl, keyboardType: TextInputType.emailAddress, decoration: _inputDec('Gmail Address', Icons.mail_outline)),
              const SizedBox(height: 10),
              TextField(controller: passCtrl, obscureText: true, decoration: _inputDec('Password (min 6)', Icons.lock_outline)),
              const SizedBox(height: 10),
              TextField(controller: refCtrl, decoration: _inputDec('Referral Code', Icons.card_giftcard)),
              if (err != null) ...[
                const SizedBox(height: 8),
                Text(err!, style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12, fontWeight: FontWeight.w600)),
              ],
              const SizedBox(height: 14),
              SizedBox(
                height: 48,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                  onPressed: busy
                      ? null
                      : () async {
                          final em = emailCtrl.text.trim();
                          final pw = passCtrl.text;
                          if (!em.contains('@') || pw.length < 6) {
                            setS(() => err = 'Valid email & min 6-char password required.');
                            return;
                          }
                          setS(() {
                            busy = true;
                            err = null;
                          });
                          try {
                            final cred = await FirebaseAuth.instance.createUserWithEmailAndPassword(email: em, password: pw);
                            final name = nameCtrl.text.trim().isEmpty ? em.split('@').first : nameCtrl.text.trim();
                            await cred.user?.updateDisplayName(name);
                            await FirebaseFirestore.instance.collection('users').doc(cred.user!.uid).set({
                              'id': cred.user!.uid,
                              'appId': em,
                              'name': name,
                              'email': em,
                              'phone': phoneCtrl.text.trim(),
                              'status': 'active',
                              'role': 'user',
                              'balance': 0,
                              'pendingHold': 0,
                              'totalEarned': 0,
                              'referralCode': 'OE${100 + (DateTime.now().millisecond % 899)}',
                              'referredBy': refCtrl.text.trim(),
                              'verifiedGmails': 0,
                              'activeReferrals': 0,
                              'joinedAt': nowFormatted(),
                              'createdAt': FieldValue.serverTimestamp(),
                              'updatedAt': FieldValue.serverTimestamp(),
                            });
                            if (ctx.mounted) Navigator.pop(ctx);
                          } on FirebaseAuthException catch (e) {
                            setS(() => err = e.message ?? 'Signup failed.');
                          } finally {
                            setS(() => busy = false);
                          }
                        },
                  child: Text(busy ? 'Creating...' : 'Create Account', style: const TextStyle(fontWeight: FontWeight.w800)),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  InputDecoration _inputDec(String hint, IconData icon) => InputDecoration(
        prefixIcon: Icon(icon, color: kGreenDark),
        hintText: hint,
        filled: true,
        fillColor: const Color(0xFFF3F4F6),
        contentPadding: const EdgeInsets.symmetric(vertical: 14, horizontal: 14),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: kGreenPrimary, width: 1.5),
        ),
      );

  @override
  void dispose() {
    _emailCtrl.dispose();
    _passCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      resizeToAvoidBottomInset: true,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 20),
          child: Column(
            children: [
              const Spacer(),
              Container(
                padding: const EdgeInsets.all(6),
                decoration: BoxDecoration(
                  color: Colors.white,
                  shape: BoxShape.circle,
                  boxShadow: [
                    BoxShadow(color: kGreenPrimary.withValues(alpha: 0.22), blurRadius: 20, offset: const Offset(0, 8)),
                  ],
                ),
                child: ClipOval(
                  child: Image.asset(
                    'assets/logo.png',
                    width: 84,
                    height: 84,
                    fit: BoxFit.cover,
                    errorBuilder: (_, __, ___) => const Icon(Icons.account_balance_wallet, size: 54, color: kGreenPrimary),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              const Text(
                'Online Earning',
                style: TextStyle(fontSize: 28, fontWeight: FontWeight.w900, color: kGreenDark, letterSpacing: -0.5),
              ),
              const SizedBox(height: 4),
              const Text(
                'Member Login • ID & Password',
                style: TextStyle(fontSize: 13, color: kTextMuted, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 28),
              TextField(
                controller: _emailCtrl,
                keyboardType: TextInputType.emailAddress,
                decoration: _inputDec('Gmail / Login ID', Icons.mail_outline),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: _passCtrl,
                obscureText: _obscure,
                decoration: InputDecoration(
                  prefixIcon: const Icon(Icons.lock_outline, color: kGreenDark),
                  suffixIcon: IconButton(
                    icon: Icon(_obscure ? Icons.visibility_off : Icons.visibility, color: kTextMuted),
                    onPressed: () => setState(() => _obscure = !_obscure),
                  ),
                  hintText: 'Password',
                  filled: true,
                  fillColor: const Color(0xFFF3F4F6),
                  contentPadding: const EdgeInsets.symmetric(vertical: 14, horizontal: 14),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
                  focusedBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(14),
                    borderSide: const BorderSide(color: kGreenPrimary, width: 1.5),
                  ),
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 12),
                Text(_error!, style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12, fontWeight: FontWeight.w600)),
              ],
              const SizedBox(height: 22),
              SizedBox(
                width: double.infinity,
                height: 52,
                child: ElevatedButton(
                  onPressed: _loading ? null : _login,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: kGreenPrimary,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(28)),
                  ),
                  child: _loading
                      ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2.5))
                      : const Text('Log In', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                ),
              ),
              const SizedBox(height: 12),
              TextButton(
                onPressed: _openRegisterSheet,
                child: const Text('New member? Create Account', style: TextStyle(color: kGreenDark, fontWeight: FontWeight.w700)),
              ),
              const Spacer(),
              const Text(
                'Stays logged in until you Logout',
                style: TextStyle(fontSize: 11, color: kTextMuted),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ============================================================================
// 2. MAIN APP SHELL (Home | Tasks | Invite | News | My | [Admin if admin])
// ============================================================================
class MainHomeShell extends StatefulWidget {
  final User user;
  const MainHomeShell({super.key, required this.user});

  @override
  State<MainHomeShell> createState() => _MainHomeShellState();
}

class _MainHomeShellState extends State<MainHomeShell> {
  int _tab = 0;

  // Offline cached values shown instantly when device has no internet
  num _cachedBalance = 0;
  num _cachedEarned = 0;
  String _cachedName = 'Member';
  String _cachedPhone = '';
  String _cachedRef = 'OE100';

  @override
  void initState() {
    super.initState();
    _loadOfflineCache();
    _checkUpdate(manual: false);
  }

  Future<void> _loadOfflineCache() async {
    final prefs = await SharedPreferences.getInstance();
    if (!mounted) return;
    setState(() {
      _cachedBalance = prefs.getDouble('oe_cache_bal_${widget.user.uid}') ?? 0;
      _cachedEarned = prefs.getDouble('oe_cache_earn_${widget.user.uid}') ?? 0;
      _cachedName = prefs.getString('oe_cache_name_${widget.user.uid}') ?? (widget.user.displayName ?? 'Member');
      _cachedPhone = prefs.getString('oe_cache_phone_${widget.user.uid}') ?? '';
      _cachedRef = prefs.getString('oe_cache_ref_${widget.user.uid}') ?? 'OE100';
    });
  }

  Future<void> _saveOfflineCache(num bal, num earn, String name, String phone, String ref) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setDouble('oe_cache_bal_${widget.user.uid}', bal.toDouble());
    await prefs.setDouble('oe_cache_earn_${widget.user.uid}', earn.toDouble());
    await prefs.setString('oe_cache_name_${widget.user.uid}', name);
    await prefs.setString('oe_cache_phone_${widget.user.uid}', phone);
    await prefs.setString('oe_cache_ref_${widget.user.uid}', ref);
  }

  Future<void> _checkUpdate({required bool manual}) async {
    try {
      final res = await http.get(
        Uri.parse('${OnlineEarningFirebaseOptions.rtdbBaseUrl}/earningPlatform/appVersion.json'),
      );
      if (res.statusCode != 200) return;
      final raw = jsonDecode(res.body);
      final ver = raw is Map
          ? (raw['version'] ?? raw['appVersion'] ?? '').toString()
          : (raw?.toString() ?? '');
      final notes = raw is Map ? (raw['notes'] ?? raw['message'] ?? 'Bug fixes & performance improvements.').toString() : 'New update is ready to install.';
      final apkUrl = (raw is Map && (raw['apkUrl'] ?? '').toString().startsWith('http'))
          ? raw['apkUrl'].toString()
          : OnlineEarningFirebaseOptions.apkDownloadUrl;
      final force = raw is Map && raw['force'] == true;

      if (ver.isEmpty || ver == 'null') {
        if (manual && mounted) _snack('You are on latest version (${OnlineEarningFirebaseOptions.appVersionLabel}).');
        return;
      }
      final prefs = await SharedPreferences.getInstance();
      final seen = prefs.getString('oe_flutter_ver_seen');
      if (!manual && seen == null) {
        await prefs.setString('oe_flutter_ver_seen', ver);
        return;
      }
      if (mounted && (manual || force || seen != ver)) {
        await prefs.setString('oe_flutter_ver_seen', ver);
        _showInAppUpdateDialog(version: ver, notes: notes, apkUrl: apkUrl, force: force);
      }
    } catch (_) {
      if (manual && mounted) _snack('Offline — showing saved balance.');
    }
  }

  /// Native In-App OTA Updater Dialog: downloads APK inside the app with live % progress
  /// and automatically launches Android's native installer popup.
  void _showInAppUpdateDialog({
    required String version,
    required String notes,
    required String apkUrl,
    required bool force,
  }) {
    double progress = 0;
    bool downloading = false;
    String statusText = '';

    showDialog(
      context: context,
      barrierDismissible: !force,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setD) => PopScope(
          canPop: !force && !downloading,
          child: AlertDialog(
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
            title: Row(
              children: [
                const CircleAvatar(
                  backgroundColor: Color(0xFFDCFCE7),
                  child: Icon(Icons.system_update, color: kGreenDark),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('Update Available', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w900)),
                      Text('Version $version', style: const TextStyle(fontSize: 12, color: kGreenPrimary, fontWeight: FontWeight.w700)),
                    ],
                  ),
                ),
              ],
            ),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(notes, style: const TextStyle(fontSize: 13, color: kTextMuted)),
                if (downloading) ...[
                  const SizedBox(height: 16),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(8),
                    child: LinearProgressIndicator(
                      value: progress > 0 ? progress / 100.0 : null,
                      minHeight: 8,
                      backgroundColor: const Color(0xFFE5E7EB),
                      color: kGreenPrimary,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    statusText.isNotEmpty ? statusText : 'Downloading ${progress.toStringAsFixed(0)}%...',
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: kGreenDark),
                  ),
                ],
              ],
            ),
            actions: [
              if (!force && !downloading)
                TextButton(
                  onPressed: () => Navigator.pop(ctx),
                  child: const Text('Later'),
                ),
              ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: kGreenPrimary,
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
                onPressed: downloading
                    ? null
                    : () {
                        setD(() {
                          downloading = true;
                          progress = 0;
                          statusText = 'Starting download...';
                        });
                        try {
                          OtaUpdate()
                              .execute(
                                apkUrl,
                                destinationFilename: 'OnlineEarning.apk',
                              )
                              .listen(
                                (OtaEvent event) {
                                  if (event.status == OtaStatus.DOWNLOADING) {
                                    final p = double.tryParse(event.value ?? '0') ?? 0;
                                    setD(() {
                                      progress = p;
                                      statusText = 'Downloading ${p.toStringAsFixed(0)}%...';
                                    });
                                  } else if (event.status == OtaStatus.INSTALLING) {
                                    setD(() {
                                      progress = 100;
                                      statusText = 'Opening installer...';
                                    });
                                  } else if (event.status == OtaStatus.PERMISSION_NOT_GRANTED_ERROR ||
                                      event.status == OtaStatus.DOWNLOAD_ERROR ||
                                      event.status == OtaStatus.INTERNAL_ERROR ||
                                      event.status == OtaStatus.CHECKSUM_ERROR) {
                                    setD(() {
                                      downloading = false;
                                      statusText = 'Opening browser download...';
                                    });
                                    launchUrl(Uri.parse(apkUrl), mode: LaunchMode.externalApplication);
                                  }
                                },
                                onError: (_) {
                                  setD(() => downloading = false);
                                  launchUrl(Uri.parse(apkUrl), mode: LaunchMode.externalApplication);
                                },
                              );
                        } catch (_) {
                          setD(() => downloading = false);
                          launchUrl(Uri.parse(apkUrl), mode: LaunchMode.externalApplication);
                        }
                      },
                child: Text(
                  downloading ? 'Updating...' : 'Update Now',
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _snack(String msg) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg), behavior: SnackBarBehavior.floating));
  }

  @override
  Widget build(BuildContext context) {
    final admin = isAdminUser(widget.user);
    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance.collection('users').doc(widget.user.uid).snapshots(),
      builder: (context, snap) {
        final u = snap.data?.data();
        final isOffline = snap.data?.metadata.isFromCache ?? false;
        final balance = u != null ? ((u['balance'] ?? u['walletBalance'] ?? 0) as num) : _cachedBalance;
        final totalEarned = u != null ? ((u['totalEarned'] ?? u['earnings'] ?? 0) as num) : _cachedEarned;
        final name = u != null ? (u['name'] ?? _cachedName).toString() : _cachedName;
        final email = (u?['email'] ?? widget.user.email ?? '').toString();
        final phone = u != null ? (u['phone'] ?? u['mobile'] ?? '').toString() : _cachedPhone;
        final refCode = u != null ? (u['referralCode'] ?? _cachedRef).toString() : _cachedRef;
        final status = (u?['status'] ?? 'active').toString();

        if (u != null && !isOffline) {
          _saveOfflineCache(balance, totalEarned, name, phone, refCode);
        }

        final pages = <Widget>[
          _HomeTab(
            name: name,
            balance: balance,
            totalEarned: totalEarned,
            isOffline: isOffline,
            uid: widget.user.uid,
            onNavigate: (i) => setState(() => _tab = i),
            onWithdraw: () => _openWithdrawSheet(balance, name, u ?? {}),
            onComplaints: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ComplaintsScreen(uid: widget.user.uid, userName: name))),
          ),
          _TasksTab(uid: widget.user.uid, userName: name, userEmail: email),
          _InviteTab(uid: widget.user.uid, refCode: refCode),
          const _NewsTab(),
          _MyTab(
            uid: widget.user.uid,
            name: name,
            email: email,
            phone: phone,
            status: status,
            balance: balance,
            onWithdraw: () => _openWithdrawSheet(balance, name, u ?? {}),
            onComplaints: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ComplaintsScreen(uid: widget.user.uid, userName: name))),
            onCheckUpdate: () => _checkUpdate(manual: true),
          ),
          if (admin) const _AdminPanelTab(),
        ];

        final navItems = <NavigationDestination>[
          const NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home, color: kGreenDark), label: 'Home'),
          const NavigationDestination(icon: Icon(Icons.task_alt_outlined), selectedIcon: Icon(Icons.task_alt, color: kGreenDark), label: 'Tasks'),
          const NavigationDestination(icon: Icon(Icons.card_giftcard_outlined), selectedIcon: Icon(Icons.card_giftcard, color: kGreenDark), label: 'Invite'),
          const NavigationDestination(icon: Icon(Icons.campaign_outlined), selectedIcon: Icon(Icons.campaign, color: kGreenDark), label: 'News'),
          const NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person, color: kGreenDark), label: 'My'),
          if (admin)
            const NavigationDestination(icon: Icon(Icons.admin_panel_settings_outlined), selectedIcon: Icon(Icons.admin_panel_settings, color: kGreenDark), label: 'Admin'),
        ];

        final safeTab = _tab >= pages.length ? 0 : _tab;

        return Scaffold(
          appBar: AppBar(
            title: Row(
              children: [
                ClipOval(
                  child: Image.asset('assets/logo.png', width: 30, height: 30, fit: BoxFit.cover, errorBuilder: (_, __, ___) => const Icon(Icons.wallet, size: 22)),
                ),
                const SizedBox(width: 10),
                const Text('Online Earning', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
              ],
            ),
            actions: [
              if (isOffline)
                const Padding(
                  padding: EdgeInsets.only(right: 4),
                  child: Icon(Icons.cloud_off, size: 18, color: Colors.amberAccent),
                ),
              Container(
                margin: const EdgeInsets.symmetric(vertical: 12, horizontal: 6),
                padding: const EdgeInsets.symmetric(horizontal: 10),
                decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(20)),
                alignment: Alignment.center,
                child: Text(fmtINR(balance), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5)),
              ),
            ],
          ),
          body: IndexedStack(index: safeTab, children: pages),
          bottomNavigationBar: NavigationBar(
            selectedIndex: safeTab,
            backgroundColor: Colors.white,
            indicatorColor: const Color(0xFFDCFCE7),
            onDestinationSelected: (i) => setState(() => _tab = i),
            destinations: navItems,
          ),
        );
      },
    );
  }

  void _openWithdrawSheet(num balance, String name, Map<String, dynamic> u) {
    final saved = (u['savedPayment'] is Map) ? Map<String, dynamic>.from(u['savedPayment']) : <String, dynamic>{};
    String method = 'UPI';
    final destCtrl = TextEditingController(text: (saved['upiId'] ?? '').toString());
    final amtCtrl = TextEditingController(text: '100');
    bool busy = false;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => Padding(
          padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('Withdraw / Recharge (${fmtINR(balance)})', style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.w800)),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                children: ['UPI', 'Bank', 'Voucher', 'Recharge'].map((m) {
                  return ChoiceChip(
                    label: Text(m),
                    selected: method == m,
                    selectedColor: const Color(0xFFDCFCE7),
                    onSelected: (_) => setS(() => method = m),
                  );
                }).toList(),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: destCtrl,
                decoration: InputDecoration(
                  labelText: method == 'UPI'
                      ? 'UPI ID (name@upi)'
                      : method == 'Bank'
                          ? 'Account No & IFSC'
                          : method == 'Recharge'
                              ? 'Mobile Number & Operator (e.g. Jio)'
                              : 'Voucher Email',
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: amtCtrl,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(labelText: 'Amount (₹100 - ₹1000)', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
              ),
              const SizedBox(height: 16),
              SizedBox(
                height: 48,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                  onPressed: busy
                      ? null
                      : () async {
                          final amt = num.tryParse(amtCtrl.text.trim()) ?? 0;
                          if (amt < 100 || amt > 1000) {
                            _snack('Amount must be ₹100–₹1000.');
                            return;
                          }
                          if (destCtrl.text.trim().isEmpty) {
                            _snack('Enter payout details.');
                            return;
                          }
                          setS(() => busy = true);
                          try {
                            final id = 'WD-${DateTime.now().millisecondsSinceEpoch}';
                            final uRef = FirebaseFirestore.instance.collection('users').doc(widget.user.uid);
                            final wRef = FirebaseFirestore.instance.collection('withdrawals').doc(id);
                            await FirebaseFirestore.instance.runTransaction((tx) async {
                              final s = await tx.get(uRef);
                              final cur = (s.data()?['balance'] ?? 0) as num;
                              if (amt > cur) throw Exception('Insufficient balance (${fmtINR(cur)}).');
                              tx.set(wRef, {
                                'id': id,
                                'userId': widget.user.uid,
                                'userName': name,
                                'method': method,
                                'destination': destCtrl.text.trim(),
                                'amount': amt,
                                'status': 'Pending',
                                'requestedAt': nowFormatted(),
                                'createdAt': FieldValue.serverTimestamp(),
                                'updatedAt': FieldValue.serverTimestamp(),
                              });
                              tx.update(uRef, {'balance': (cur - amt).toDouble(), 'updatedAt': FieldValue.serverTimestamp()});
                            });
                            if (ctx.mounted) Navigator.pop(ctx);
                            _snack('$method request submitted!');
                          } catch (e) {
                            _snack(e.toString().replaceAll('Exception: ', ''));
                          } finally {
                            setS(() => busy = false);
                          }
                        },
                  child: Text(busy ? 'Processing...' : 'Submit $method Request', style: const TextStyle(fontWeight: FontWeight.w800)),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ============================================================================
// HOME TAB (Simple, Clean, Offline-Ready)
// ============================================================================
class _HomeTab extends StatelessWidget {
  final String name;
  final num balance;
  final num totalEarned;
  final bool isOffline;
  final String uid;
  final ValueChanged<int> onNavigate;
  final VoidCallback onWithdraw;
  final VoidCallback onComplaints;

  const _HomeTab({
    required this.name,
    required this.balance,
    required this.totalEarned,
    required this.isOffline,
    required this.uid,
    required this.onNavigate,
    required this.onWithdraw,
    required this.onComplaints,
  });

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        if (isOffline)
          Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(color: const Color(0xFFFEF3C7), borderRadius: BorderRadius.circular(12)),
            child: const Row(
              children: [
                Icon(Icons.cloud_off, size: 16, color: Color(0xFF92400E)),
                SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Offline mode — showing last saved balance. Will auto-sync online.',
                    style: TextStyle(fontSize: 11.5, color: Color(0xFF92400E), fontWeight: FontWeight.w600),
                  ),
                ),
              ],
            ),
          ),
        Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            gradient: const LinearGradient(colors: [kGreenDark, kGreenPrimary, kGreenBright]),
            borderRadius: BorderRadius.circular(22),
            boxShadow: [BoxShadow(color: kGreenPrimary.withValues(alpha: 0.25), blurRadius: 16, offset: const Offset(0, 8))],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Hello, $name', style: TextStyle(color: Colors.white.withValues(alpha: 0.92), fontSize: 13, fontWeight: FontWeight.w600)),
              const SizedBox(height: 6),
              Text(fmtINR(balance), style: const TextStyle(color: Colors.white, fontSize: 34, fontWeight: FontWeight.w900)),
              Text('Total Earned: ${fmtINR(totalEarned)}', style: TextStyle(color: Colors.white.withValues(alpha: 0.9), fontSize: 12)),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(backgroundColor: Colors.white, foregroundColor: kGreenDark),
                      onPressed: () => onNavigate(1),
                      icon: const Icon(Icons.task_alt, size: 18),
                      label: const Text('Tasks', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(foregroundColor: Colors.white, side: const BorderSide(color: Colors.white70)),
                      onPressed: onWithdraw,
                      icon: const Icon(Icons.account_balance_wallet_outlined, size: 18),
                      label: const Text('Withdraw', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        GridView.count(
          crossAxisCount: 4,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 10,
          crossAxisSpacing: 10,
          childAspectRatio: 0.9,
          children: [
            _quickIcon(Icons.task_alt, 'Tasks', () => onNavigate(1)),
            _quickIcon(Icons.phone_android, 'Recharge', onWithdraw),
            _quickIcon(Icons.card_giftcard, 'Invite', () => onNavigate(2)),
            _quickIcon(Icons.support_agent, 'Complain', onComplaints),
          ],
        ),
        const SizedBox(height: 16),
        StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance.collection('submissions').where('userId', isEqualTo: uid).snapshots(),
          builder: (context, snap) {
            final docs = snap.data?.docs ?? [];
            final approved = docs.where((d) => (d.data()['status'] ?? '').toString().toLowerCase() == 'approved').length;
            final pending = docs.where((d) => (d.data()['status'] ?? '').toString().toLowerCase() == 'pending').length;
            final rejected = docs.where((d) => (d.data()['status'] ?? '').toString().toLowerCase() == 'rejected').length;
            return Row(
              children: [
                _miniStat('Approved', '$approved', const Color(0xFF16A34A)),
                const SizedBox(width: 10),
                _miniStat('Pending', '$pending', const Color(0xFFD97706)),
                const SizedBox(width: 10),
                _miniStat('Rejected', '$rejected', const Color(0xFFDC2626)),
              ],
            );
          },
        ),
      ],
    );
  }

  Widget _quickIcon(IconData icon, String label, VoidCallback onTap) => InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Container(
          decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              CircleAvatar(backgroundColor: const Color(0xFFDCFCE7), child: Icon(icon, color: kGreenDark, size: 20)),
              const SizedBox(height: 6),
              Text(label, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: kTextDark)),
            ],
          ),
        ),
      );

  Widget _miniStat(String label, String value, Color color) => Expanded(
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 14),
          decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
          child: Column(
            children: [
              Text(value, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: color)),
              Text(label, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: kTextMuted)),
            ],
          ),
        ),
      );
}

// ============================================================================
// TASKS TAB + FULL CLICKABLE TASK DETAIL SCREEN
// ============================================================================
class _TasksTab extends StatefulWidget {
  final String uid;
  final String userName;
  final String userEmail;
  const _TasksTab({required this.uid, required this.userName, required this.userEmail});

  @override
  State<_TasksTab> createState() => _TasksTabState();
}

class _TasksTabState extends State<_TasksTab> {
  bool _showHistory = false;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 6),
          child: Row(
            children: [
              Expanded(
                child: ChoiceChip(
                  label: const Center(child: Text('Available Tasks')),
                  selected: !_showHistory,
                  selectedColor: const Color(0xFFDCFCE7),
                  onSelected: (_) => setState(() => _showHistory = false),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: ChoiceChip(
                  label: const Center(child: Text('My Submissions')),
                  selected: _showHistory,
                  selectedColor: const Color(0xFFDCFCE7),
                  onSelected: (_) => setState(() => _showHistory = true),
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: _showHistory
              ? StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                  stream: FirebaseFirestore.instance.collection('submissions').where('userId', isEqualTo: widget.uid).snapshots(),
                  builder: (context, snap) {
                    final docs = snap.data?.docs ?? [];
                    if (docs.isEmpty) return const Center(child: Text('No submissions yet.', style: TextStyle(color: kTextMuted)));
                    return ListView.builder(
                      padding: const EdgeInsets.all(16),
                      itemCount: docs.length,
                      itemBuilder: (ctx, i) {
                        final s = docs[i].data();
                        final st = (s['status'] ?? 'Pending').toString();
                        final amt = (s['creditedAmount'] ?? s['amount'] ?? 0) as num;
                        final color = st.toLowerCase() == 'approved'
                            ? kGreenPrimary
                            : st.toLowerCase() == 'rejected'
                                ? const Color(0xFFDC2626)
                                : const Color(0xFFD97706);
                        return Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text((s['taskTitle'] ?? 'Task').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5)),
                                    Text((s['submittedAt'] ?? '').toString(), style: const TextStyle(fontSize: 11, color: kTextMuted)),
                                  ],
                                ),
                              ),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.end,
                                children: [
                                  Text(fmtINR(amt), style: const TextStyle(fontWeight: FontWeight.w900)),
                                  Text(st, style: TextStyle(color: color, fontWeight: FontWeight.w800, fontSize: 11.5)),
                                ],
                              ),
                            ],
                          ),
                        );
                      },
                    );
                  },
                )
              : StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                  stream: FirebaseFirestore.instance.collection('tasks').limit(100).snapshots(),
                  builder: (context, snap) {
                    final docs = (snap.data?.docs ?? []).where((d) => d.data()['active'] != false).toList();
                    if (docs.isEmpty) return const Center(child: Text('No active tasks right now.', style: TextStyle(color: kTextMuted)));
                    return ListView.builder(
                      padding: const EdgeInsets.all(16),
                      itemCount: docs.length,
                      itemBuilder: (ctx, i) {
                        final d = docs[i].data();
                        return Card(
                          elevation: 0,
                          color: Colors.white,
                          margin: const EdgeInsets.only(bottom: 10),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                          child: ListTile(
                            contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                            leading: const CircleAvatar(
                              backgroundColor: Color(0xFFDCFCE7),
                              child: Icon(Icons.task_alt, color: kGreenDark),
                            ),
                            title: Text((d['title'] ?? 'Task').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5)),
                            subtitle: Text((d['shortDesc'] ?? 'Tap to open task details & submit').toString(), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12)),
                            trailing: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Text((d['rewardLabel'] ?? '₹14').toString(), style: const TextStyle(color: kGreenDark, fontWeight: FontWeight.w900, fontSize: 13)),
                                const Icon(Icons.chevron_right, size: 18, color: kTextMuted),
                              ],
                            ),
                            onTap: () => Navigator.push(
                              context,
                              MaterialPageRoute(
                                builder: (_) => TaskDetailScreen(
                                  task: d,
                                  uid: widget.uid,
                                  userName: widget.userName,
                                  userEmail: widget.userEmail,
                                ),
                              ),
                            ),
                          ),
                        );
                      },
                    );
                  },
                ),
        ),
      ],
    );
  }
}

class TaskDetailScreen extends StatefulWidget {
  final Map<String, dynamic> task;
  final String uid;
  final String userName;
  final String userEmail;
  const TaskDetailScreen({
    super.key,
    required this.task,
    required this.uid,
    required this.userName,
    required this.userEmail,
  });

  @override
  State<TaskDetailScreen> createState() => _TaskDetailScreenState();
}

class _TaskDetailScreenState extends State<TaskDetailScreen> {
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _proofCtrl = TextEditingController();
  bool _busy = false;

  @override
  Widget build(BuildContext context) {
    final title = (widget.task['title'] ?? 'Task Details').toString();
    final code = (widget.task['code'] ?? 'smart_gmail').toString();
    final rewardLabel = (widget.task['rewardLabel'] ?? '₹14').toString();
    final minReward = (widget.task['minReward'] ?? 14) as num;
    final desc = (widget.task['shortDesc'] ?? '').toString();
    final steps = (widget.task['steps'] is List) ? List.from(widget.task['steps']).map((e) => e.toString()).toList() : <String>[];

    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(18)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(child: Text(title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900))),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                      decoration: BoxDecoration(color: const Color(0xFFDCFCE7), borderRadius: BorderRadius.circular(12)),
                      child: Text(rewardLabel, style: const TextStyle(color: kGreenDark, fontWeight: FontWeight.w900)),
                    ),
                  ],
                ),
                if (desc.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  Text(desc, style: const TextStyle(fontSize: 13.5, color: kTextMuted)),
                ],
                if (steps.isNotEmpty) ...[
                  const SizedBox(height: 14),
                  const Text('Steps to Complete:', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                  const SizedBox(height: 8),
                  ...steps.asMap().entries.map(
                        (e) => Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('${e.key + 1}. ', style: const TextStyle(fontWeight: FontWeight.w800, color: kGreenPrimary)),
                              Expanded(child: Text(e.value, style: const TextStyle(fontSize: 13))),
                            ],
                          ),
                        ),
                      ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(18)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Submit Your Proof', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                const SizedBox(height: 12),
                TextField(
                  controller: _emailCtrl,
                  decoration: InputDecoration(labelText: 'Submitted Gmail / Email', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _passCtrl,
                  decoration: InputDecoration(labelText: 'Password (if task requires)', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _proofCtrl,
                  maxLines: 3,
                  decoration: InputDecoration(labelText: 'Proof summary / Link', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
                ),
                const SizedBox(height: 16),
                SizedBox(
                  height: 50,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                    onPressed: _busy
                        ? null
                        : () async {
                            final summary = _proofCtrl.text.trim().isNotEmpty ? _proofCtrl.text.trim() : _emailCtrl.text.trim();
                            if (summary.isEmpty) {
                              ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Please enter proof details.')));
                              return;
                            }
                            setState(() => _busy = true);
                            final id = 'SUB-${DateTime.now().millisecondsSinceEpoch}';
                            await FirebaseFirestore.instance.collection('submissions').doc(id).set({
                              'id': id,
                              'userId': widget.uid,
                              'userName': widget.userName,
                              'userEmail': widget.userEmail,
                              'taskCode': code,
                              'taskTitle': title,
                              'proofSummary': summary,
                              if (_emailCtrl.text.trim().isNotEmpty) 'submittedEmail': _emailCtrl.text.trim(),
                              if (_passCtrl.text.trim().isNotEmpty) 'submittedPassword': _passCtrl.text.trim(),
                              'amount': minReward.clamp(14, 500),
                              'status': 'Pending',
                              'submittedAt': nowFormatted(),
                              'createdAt': FieldValue.serverTimestamp(),
                              'updatedAt': FieldValue.serverTimestamp(),
                            });
                            if (context.mounted) {
                              Navigator.pop(context);
                              ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Task submitted for verification!')));
                            }
                          },
                    child: Text(_busy ? 'Submitting...' : 'Submit Task Proof', style: const TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// ============================================================================
// COMPLAINTS SYSTEM (Submit + Live History + Admin Replies)
// ============================================================================
class ComplaintsScreen extends StatefulWidget {
  final String uid;
  final String userName;
  const ComplaintsScreen({super.key, required this.uid, required this.userName});

  @override
  State<ComplaintsScreen> createState() => _ComplaintsScreenState();
}

class _ComplaintsScreenState extends State<ComplaintsScreen> {
  final _subjCtrl = TextEditingController();
  final _msgCtrl = TextEditingController();
  bool _busy = false;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Complaints & Support')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Raise a New Complaint', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                const SizedBox(height: 10),
                TextField(controller: _subjCtrl, decoration: InputDecoration(labelText: 'Subject', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)))),
                const SizedBox(height: 10),
                TextField(controller: _msgCtrl, maxLines: 3, decoration: InputDecoration(labelText: 'Write your complaint details', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)))),
                const SizedBox(height: 12),
                ElevatedButton(
                  style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                  onPressed: _busy
                      ? null
                      : () async {
                          if (_subjCtrl.text.trim().isEmpty || _msgCtrl.text.trim().isEmpty) return;
                          setState(() => _busy = true);
                          final id = 'TKT-${DateTime.now().millisecondsSinceEpoch}';
                          await FirebaseFirestore.instance.collection('complaints').doc(id).set({
                            'id': id,
                            'userId': widget.uid,
                            'userName': widget.userName,
                            'category': 'App Complaint',
                            'subject': _subjCtrl.text.trim(),
                            'message': _msgCtrl.text.trim(),
                            'status': 'Open',
                            'createdAt': nowFormatted(),
                          });
                          _subjCtrl.clear();
                          _msgCtrl.clear();
                          setState(() => _busy = false);
                          if (context.mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Complaint submitted!')));
                          }
                        },
                  child: Text(_busy ? 'Sending...' : 'Submit Complaint', style: const TextStyle(fontWeight: FontWeight.w800)),
                ),
              ],
            ),
          ),
          const SizedBox(height: 18),
          const Text('My Complaints History', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
          const SizedBox(height: 10),
          StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
            stream: FirebaseFirestore.instance.collection('complaints').where('userId', isEqualTo: widget.uid).snapshots(),
            builder: (context, snap) {
              final docs = snap.data?.docs ?? [];
              if (docs.isEmpty) {
                return Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                  child: const Text('No complaints submitted yet.', style: TextStyle(color: kTextMuted)),
                );
              }
              return Column(
                children: docs.map((d) {
                  final c = d.data();
                  final resolved = (c['status'] ?? 'Open').toString().toLowerCase() == 'resolved';
                  final reply = (c['reply'] ?? '').toString();
                  return Container(
                    width: double.infinity,
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(child: Text((c['subject'] ?? '').toString(), style: const TextStyle(fontWeight: FontWeight.w800))),
                            Text(resolved ? 'Resolved' : 'Open', style: TextStyle(color: resolved ? kGreenPrimary : const Color(0xFFD97706), fontWeight: FontWeight.w800, fontSize: 11.5)),
                          ],
                        ),
                        const SizedBox(height: 4),
                        Text((c['message'] ?? '').toString(), style: const TextStyle(fontSize: 12.5, color: kTextMuted)),
                        if (reply.isNotEmpty) ...[
                          const SizedBox(height: 8),
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(color: const Color(0xFFDCFCE7), borderRadius: BorderRadius.circular(10)),
                            child: Text('Admin Reply: $reply', style: const TextStyle(fontSize: 12, color: kGreenDark, fontWeight: FontWeight.w700)),
                          ),
                        ],
                      ],
                    ),
                  );
                }).toList(),
              );
            },
          ),
        ],
      ),
    );
  }
}

// ============================================================================
// INVITE TAB
// ============================================================================
class _InviteTab extends StatelessWidget {
  final String uid;
  final String refCode;
  const _InviteTab({required this.uid, required this.refCode});

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Container(
          padding: const EdgeInsets.all(22),
          decoration: BoxDecoration(gradient: const LinearGradient(colors: [kGreenDark, kGreenPrimary]), borderRadius: BorderRadius.circular(22)),
          child: Column(
            children: [
              const Icon(Icons.card_giftcard, color: Colors.white, size: 44),
              const SizedBox(height: 8),
              const Text('Invite Friends & Earn', style: TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w900)),
              const SizedBox(height: 14),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(refCode, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: kGreenDark)),
                    ElevatedButton(
                      style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                      onPressed: () {
                        Clipboard.setData(ClipboardData(text: refCode));
                        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Code copied!')));
                      },
                      child: const Text('Copy'),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        const Text('My Referrals', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
        const SizedBox(height: 8),
        StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance.collection('referrals').where('referrerId', isEqualTo: uid).snapshots(),
          builder: (context, snap) {
            final docs = snap.data?.docs ?? [];
            if (docs.isEmpty) {
              return Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                child: const Text('No referrals yet.', style: TextStyle(color: kTextMuted)),
              );
            }
            return Column(
              children: docs
                  .map((d) => ListTile(
                        tileColor: Colors.white,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        title: Text((d.data()['name'] ?? 'Member').toString(), style: const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: Text((d.data()['joinedAt'] ?? '').toString()),
                        trailing: Text('+${fmtINR((d.data()['bonusAmount'] ?? 0) as num)}', style: const TextStyle(color: kGreenPrimary, fontWeight: FontWeight.w900)),
                      ))
                  .toList(),
            );
          },
        ),
      ],
    );
  }
}

// ============================================================================
// NEWS TAB
// ============================================================================
class _NewsTab extends StatelessWidget {
  const _NewsTab();

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance.collection('notices').limit(40).snapshots(),
      builder: (context, snap) {
        final docs = snap.data?.docs ?? [];
        if (docs.isEmpty) return const Center(child: Text('No notices yet.', style: TextStyle(color: kTextMuted)));
        return ListView.builder(
          padding: const EdgeInsets.all(16),
          itemCount: docs.length,
          itemBuilder: (ctx, i) {
            final n = docs[i].data();
            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text((n['title'] ?? 'Update').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5)),
                  const SizedBox(height: 6),
                  Text((n['message'] ?? '').toString(), style: const TextStyle(color: kTextMuted, fontSize: 13)),
                ],
              ),
            );
          },
        );
      },
    );
  }
}

// ============================================================================
// MY PROFILE TAB
// ============================================================================
class _MyTab extends StatelessWidget {
  final String uid;
  final String name;
  final String email;
  final String phone;
  final String status;
  final num balance;
  final VoidCallback onWithdraw;
  final VoidCallback onComplaints;
  final VoidCallback onCheckUpdate;

  const _MyTab({
    required this.uid,
    required this.name,
    required this.email,
    required this.phone,
    required this.status,
    required this.balance,
    required this.onWithdraw,
    required this.onComplaints,
    required this.onCheckUpdate,
  });

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Container(
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(18)),
          child: Row(
            children: [
              CircleAvatar(
                radius: 26,
                backgroundColor: const Color(0xFFDCFCE7),
                child: Text(name.isNotEmpty ? name[0].toUpperCase() : 'M', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: kGreenDark)),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(name, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                    Text(email, style: const TextStyle(fontSize: 12.5, color: kTextMuted)),
                    Text('${phone.isNotEmpty ? "+91 $phone • " : ""}${status.toUpperCase()}', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: kGreenPrimary)),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        _tile(Icons.account_balance_wallet, 'Withdraw / Recharge (${fmtINR(balance)})', onWithdraw),
        _tile(Icons.support_agent, 'Complaints & Replies', onComplaints),
        _tile(Icons.system_update, 'Check App Update (${OnlineEarningFirebaseOptions.appVersionLabel})', onCheckUpdate),
        const SizedBox(height: 18),
        SizedBox(
          height: 50,
          child: OutlinedButton.icon(
            style: OutlinedButton.styleFrom(foregroundColor: const Color(0xFFDC2626), side: const BorderSide(color: Color(0xFFFCA5A5))),
            onPressed: () => FirebaseAuth.instance.signOut(),
            icon: const Icon(Icons.logout),
            label: const Text('Logout', style: TextStyle(fontWeight: FontWeight.w800)),
          ),
        ),
      ],
    );
  }

  Widget _tile(IconData icon, String title, VoidCallback onTap) => Container(
        margin: const EdgeInsets.only(bottom: 8),
        child: ListTile(
          tileColor: Colors.white,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          leading: Icon(icon, color: kGreenDark),
          title: Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5)),
          trailing: const Icon(Icons.chevron_right, color: kTextMuted),
          onTap: onTap,
        ),
      );
}

// ============================================================================
// BUILT-IN NATIVE ADMIN PANEL TAB (Visible ONLY to admin email)
// ============================================================================
class _AdminPanelTab extends StatefulWidget {
  const _AdminPanelTab();

  @override
  State<_AdminPanelTab> createState() => _AdminPanelTabState();
}

class _AdminPanelTabState extends State<_AdminPanelTab> {
  int _section = 0; // 0 = Tasks, 1 = Withdrawals, 2 = Complaints

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
          child: Row(
            children: [
              Expanded(child: ChoiceChip(label: const Center(child: Text('Tasks')), selected: _section == 0, selectedColor: const Color(0xFFDCFCE7), onSelected: (_) => setState(() => _section = 0))),
              const SizedBox(width: 8),
              Expanded(child: ChoiceChip(label: const Center(child: Text('Payouts')), selected: _section == 1, selectedColor: const Color(0xFFDCFCE7), onSelected: (_) => setState(() => _section = 1))),
              const SizedBox(width: 8),
              Expanded(child: ChoiceChip(label: const Center(child: Text('Tickets')), selected: _section == 2, selectedColor: const Color(0xFFDCFCE7), onSelected: (_) => setState(() => _section = 2))),
            ],
          ),
        ),
        Expanded(
          child: _section == 0
              ? _pendingTasks()
              : _section == 1
                  ? _pendingWithdrawals()
                  : _openComplaints(),
        ),
      ],
    );
  }

  Widget _pendingTasks() => StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
        stream: FirebaseFirestore.instance.collection('submissions').where('status', isEqualTo: 'Pending').snapshots(),
        builder: (context, snap) {
          final docs = snap.data?.docs ?? [];
          if (docs.isEmpty) return const Center(child: Text('No pending submissions!', style: TextStyle(color: kTextMuted)));
          return ListView.builder(
            padding: const EdgeInsets.all(16),
            itemCount: docs.length,
            itemBuilder: (ctx, i) {
              final doc = docs[i];
              final s = doc.data();
              final amt = (s['taskCode'] == 'smart_gmail') ? 14 : ((s['amount'] ?? 14) as num);
              return Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('${s['userName']} • ${s['taskTitle']}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5)),
                    const SizedBox(height: 4),
                    Text((s['proofSummary'] ?? '').toString(), style: const TextStyle(fontSize: 12, color: kTextMuted)),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                            onPressed: () async {
                              final uRef = FirebaseFirestore.instance.collection('users').doc(s['userId']);
                              await FirebaseFirestore.instance.runTransaction((tx) async {
                                tx.update(doc.reference, {
                                  'status': 'Approved',
                                  'creditedAmount': amt,
                                  'reviewedAt': nowFormatted(),
                                  'reviewPhone': 'Redmi Note 7',
                                  'reviewPhoneStatus': 'success',
                                  'reviewPhoneAt': nowFormatted(),
                                });
                                tx.update(uRef, {
                                  'balance': FieldValue.increment(amt),
                                  'totalEarned': FieldValue.increment(amt),
                                });
                              });
                            },
                            child: Text('Approve ₹$amt'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFDC2626), foregroundColor: Colors.white),
                            onPressed: () => doc.reference.update({
                              'status': 'Rejected',
                              'reviewedAt': nowFormatted(),
                              'reviewPhone': 'Redmi Note 7',
                              'reviewPhoneStatus': 'fail',
                              'reviewPhoneAt': nowFormatted(),
                            }),
                            child: const Text('Reject'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              );
            },
          );
        },
      );

  Widget _pendingWithdrawals() => StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
        stream: FirebaseFirestore.instance.collection('withdrawals').where('status', isEqualTo: 'Pending').snapshots(),
        builder: (context, snap) {
          final docs = snap.data?.docs ?? [];
          if (docs.isEmpty) return const Center(child: Text('No pending payouts!', style: TextStyle(color: kTextMuted)));
          return ListView.builder(
            padding: const EdgeInsets.all(16),
            itemCount: docs.length,
            itemBuilder: (ctx, i) {
              final doc = docs[i];
              final w = doc.data();
              final amt = (w['amount'] ?? 0) as num;
              return Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('${w['userName']} • ${fmtINR(amt)}', style: const TextStyle(fontWeight: FontWeight.w800)),
                    Text('${w['method']} — ${w['destination']}', style: const TextStyle(fontSize: 12, color: kTextMuted)),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                            onPressed: () => doc.reference.update({'status': 'Paid', 'updatedAt': FieldValue.serverTimestamp()}),
                            child: const Text('Mark Paid'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFDC2626), foregroundColor: Colors.white),
                            onPressed: () async {
                              final uRef = FirebaseFirestore.instance.collection('users').doc(w['userId']);
                              await FirebaseFirestore.instance.runTransaction((tx) async {
                                tx.update(doc.reference, {'status': 'Rejected', 'updatedAt': FieldValue.serverTimestamp()});
                                tx.update(uRef, {'balance': FieldValue.increment(amt)});
                              });
                            },
                            child: const Text('Reject & Refund'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              );
            },
          );
        },
      );

  Widget _openComplaints() => StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
        stream: FirebaseFirestore.instance.collection('complaints').where('status', isEqualTo: 'Open').snapshots(),
        builder: (context, snap) {
          final docs = snap.data?.docs ?? [];
          if (docs.isEmpty) return const Center(child: Text('No open complaints!', style: TextStyle(color: kTextMuted)));
          return ListView.builder(
            padding: const EdgeInsets.all(16),
            itemCount: docs.length,
            itemBuilder: (ctx, i) {
              final doc = docs[i];
              final c = doc.data();
              final replyCtrl = TextEditingController();
              return Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('${c['userName']} • ${c['subject']}', style: const TextStyle(fontWeight: FontWeight.w800)),
                    const SizedBox(height: 4),
                    Text((c['message'] ?? '').toString(), style: const TextStyle(fontSize: 12, color: kTextMuted)),
                    const SizedBox(height: 8),
                    TextField(
                      controller: replyCtrl,
                      decoration: InputDecoration(hintText: 'Write admin reply...', border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)), isDense: true),
                    ),
                    const SizedBox(height: 8),
                    ElevatedButton(
                      style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                      onPressed: () => doc.reference.update({
                        'status': 'Resolved',
                        'reply': replyCtrl.text.trim().isEmpty ? 'Resolved by admin.' : replyCtrl.text.trim(),
                      }),
                      child: const Text('Reply & Resolve'),
                    ),
                  ],
                ),
              );
            },
          );
        },
      );
}
