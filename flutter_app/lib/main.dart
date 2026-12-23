import 'dart:convert';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import 'firebase_options.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp(
    options: OnlineEarningFirebaseOptions.android,
  );
  runApp(const OnlineEarningApp());
}

// ===== THEME COLORS (Clean Emerald + White, inspired by reference app) =====
const Color kGreenDark = Color(0xFF14532D);
const Color kGreenPrimary = Color(0xFF16A34A);
const Color kGreenBright = Color(0xFF22C55E);
const Color kBgLight = Color(0xFFF3F6F4);
const Color kCardWhite = Color(0xFFFFFFFF);
const Color kTextDark = Color(0xFF111827);
const Color kTextMuted = Color(0xFF6B7280);

String fmtINR(num value) {
  return '₹${value.toDouble().toStringAsFixed(2)}';
}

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

class OnlineEarningApp extends StatelessWidget {
  const OnlineEarningApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Online Earning',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: kGreenPrimary,
          primary: kGreenPrimary,
          surface: kBgLight,
        ),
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

/// Persistent session gate:
/// Starts ONLY at LoginScreen when logged out.
/// Once logged in, stays logged in across app restarts until user taps Logout.
class AuthGate extends StatelessWidget {
  const AuthGate({super.key});

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: FirebaseAuth.instance.authStateChanges(),
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) {
          return const Scaffold(
            backgroundColor: Colors.white,
            body: Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  CircularProgressIndicator(color: kGreenPrimary),
                  SizedBox(height: 16),
                  Text(
                    'Online Earning',
                    style: TextStyle(
                      fontSize: 20,
                      fontWeight: FontWeight.w800,
                      color: kGreenDark,
                    ),
                  ),
                ],
              ),
            ),
          );
        }
        final user = snapshot.data;
        if (user == null) {
          return const LoginScreen();
        }
        return MainHomeShell(user: user);
      },
    );
  }
}

// ============================================================================
// 1. LOGIN SCREEN (App starts directly here — ID/Email + Password only)
// ============================================================================
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _nameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _refCtrl = TextEditingController(text: 'OE100');

  bool _isSignup = false;
  bool _obscure = true;
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadSavedEmail();
  }

  Future<void> _loadSavedEmail() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString('oe_last_email');
    if (saved != null && saved.isNotEmpty && mounted) {
      _emailCtrl.text = saved;
    }
  }

  Future<void> _submit() async {
    final email = _emailCtrl.text.trim();
    final pass = _passCtrl.text;

    if (email.isEmpty || !email.contains('@')) {
      setState(() => _error = 'Please enter a valid Email / Gmail ID.');
      return;
    }
    if (pass.length < 6) {
      setState(() => _error = 'Password must be at least 6 characters.');
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('oe_last_email', email);

      if (_isSignup) {
        final cred = await FirebaseAuth.instance.createUserWithEmailAndPassword(
          email: email,
          password: pass,
        );
        final name = _nameCtrl.text.trim().isEmpty
            ? email.split('@').first
            : _nameCtrl.text.trim();
        await cred.user?.updateDisplayName(name);
        final uid = cred.user!.uid;
        final codePrefix = name
            .toUpperCase()
            .replaceAll(RegExp(r'[^A-Z0-9]'), '');
        final refCode =
            '${codePrefix.isEmpty ? "OE" : codePrefix.substring(0, codePrefix.length.clamp(0, 5))}${100 + (DateTime.now().millisecond % 899)}';

        await FirebaseFirestore.instance.collection('users').doc(uid).set({
          'id': uid,
          'appId': 'OE-${100000 + (DateTime.now().millisecondsSinceEpoch % 899999)}',
          'name': name,
          'email': email,
          'phone': _phoneCtrl.text.trim(),
          'status': 'active',
          'role': 'user',
          'balance': 0,
          'pendingHold': 0,
          'totalEarned': 0,
          'referralCode': refCode,
          'referredBy': _refCtrl.text.trim(),
          'verifiedGmails': 0,
          'activeReferrals': 0,
          'whatsappShares': 0,
          'specialLoginBoxes': [],
          'joinedAt': nowFormatted(),
          'createdAt': FieldValue.serverTimestamp(),
          'updatedAt': FieldValue.serverTimestamp(),
        });
      } else {
        await FirebaseAuth.instance.signInWithEmailAndPassword(
          email: email,
          password: pass,
        );
      }
    } on FirebaseAuthException catch (e) {
      setState(() => _error = e.message ?? 'Authentication failed.');
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  void dispose() {
    _emailCtrl.dispose();
    _passCtrl.dispose();
    _nameCtrl.dispose();
    _phoneCtrl.dispose();
    _refCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      body: SafeArea(
        child: SingleChildScrollView(
          child: Column(
            children: [
              // Clean Emerald Curved Header (inspired by reference app)
              Container(
                width: double.infinity,
                padding: const EdgeInsets.fromLTRB(24, 34, 24, 40),
                decoration: const BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                    colors: [kGreenDark, kGreenPrimary, kGreenBright],
                  ),
                  borderRadius: BorderRadius.only(
                    bottomLeft: Radius.circular(32),
                    bottomRight: Radius.circular(32),
                  ),
                ),
                child: Column(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(6),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        shape: BoxShape.circle,
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.16),
                            blurRadius: 16,
                            offset: const Offset(0, 6),
                          ),
                        ],
                      ),
                      child: ClipOval(
                        child: Image.asset(
                          'assets/logo.png',
                          width: 72,
                          height: 72,
                          fit: BoxFit.cover,
                          errorBuilder: (_, __, ___) => const Icon(
                            Icons.account_balance_wallet,
                            size: 48,
                            color: kGreenPrimary,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 14),
                    const Text(
                      'Online Earning',
                      style: TextStyle(
                        color: Colors.white,
                        fontSize: 28,
                        fontWeight: FontWeight.w900,
                        letterSpacing: -0.5,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      _isSignup
                          ? 'Create your member account'
                          : 'Sign in with ID & Password',
                      style: TextStyle(
                        color: Colors.white.withValues(alpha: 0.92),
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),

              Padding(
                padding: const EdgeInsets.fromLTRB(24, 28, 24, 24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (_isSignup) ...[
                      _cleanField(
                        controller: _nameCtrl,
                        hint: 'Full Name',
                        icon: Icons.person_outline,
                      ),
                      const SizedBox(height: 14),
                      _cleanField(
                        controller: _phoneCtrl,
                        hint: 'Mobile Number (10 digits)',
                        icon: Icons.phone_android_outlined,
                        keyboard: TextInputType.phone,
                      ),
                      const SizedBox(height: 14),
                    ],
                    _cleanField(
                      controller: _emailCtrl,
                      hint: 'Gmail / Login ID',
                      icon: Icons.mail_outline,
                      keyboard: TextInputType.emailAddress,
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      controller: _passCtrl,
                      obscureText: _obscure,
                      decoration: InputDecoration(
                        prefixIcon: const Icon(Icons.lock_outline, color: kGreenDark),
                        suffixIcon: IconButton(
                          icon: Icon(
                            _obscure ? Icons.visibility_off : Icons.visibility,
                            color: kTextMuted,
                          ),
                          onPressed: () => setState(() => _obscure = !_obscure),
                        ),
                        hintText: 'Password',
                        filled: true,
                        fillColor: const Color(0xFFF3F4F6),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(14),
                          borderSide: BorderSide.none,
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(14),
                          borderSide: const BorderSide(color: kGreenPrimary, width: 1.5),
                        ),
                      ),
                    ),
                    if (_isSignup) ...[
                      const SizedBox(height: 14),
                      _cleanField(
                        controller: _refCtrl,
                        hint: 'Referral Code (optional)',
                        icon: Icons.card_giftcard_outlined,
                      ),
                    ],
                    if (_error != null) ...[
                      const SizedBox(height: 14),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFEF2F2),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: const Color(0xFFFECACA)),
                        ),
                        child: Text(
                          _error!,
                          style: const TextStyle(
                            color: Color(0xFFDC2626),
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(height: 22),
                    SizedBox(
                      height: 52,
                      child: ElevatedButton(
                        onPressed: _loading ? null : _submit,
                        style: ElevatedButton.styleFrom(
                          backgroundColor: kGreenPrimary,
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(28),
                          ),
                          elevation: 3,
                        ),
                        child: _loading
                            ? const SizedBox(
                                width: 22,
                                height: 22,
                                child: CircularProgressIndicator(
                                  color: Colors.white,
                                  strokeWidth: 2.5,
                                ),
                              )
                            : Text(
                                _isSignup ? 'Create Account' : 'Log In',
                                style: const TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                      ),
                    ),
                    const SizedBox(height: 16),
                    TextButton(
                      onPressed: () => setState(() {
                        _isSignup = !_isSignup;
                        _error = null;
                      }),
                      child: Text(
                        _isSignup
                            ? 'Already have an account? Log In'
                            : 'New member? Create Account',
                        style: const TextStyle(
                          color: kGreenDark,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    const Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(Icons.verified_user_outlined, size: 15, color: kGreenPrimary),
                        SizedBox(width: 6),
                        Text(
                          'Stays logged in automatically until logout',
                          style: TextStyle(fontSize: 11.5, color: kTextMuted),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _cleanField({
    required TextEditingController controller,
    required String hint,
    required IconData icon,
    TextInputType? keyboard,
  }) {
    return TextField(
      controller: controller,
      keyboardType: keyboard,
      decoration: InputDecoration(
        prefixIcon: Icon(icon, color: kGreenDark),
        hintText: hint,
        filled: true,
        fillColor: const Color(0xFFF3F4F6),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide.none,
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: kGreenPrimary, width: 1.5),
        ),
      ),
    );
  }
}

// ============================================================================
// 2. MAIN 5-TAB SHELL (Home | Tasks | Invite | News | My)
//    NO recharge, NO product, NO games — 100% clean & understandable!
// ============================================================================
class MainHomeShell extends StatefulWidget {
  final User user;
  const MainHomeShell({super.key, required this.user});

  @override
  State<MainHomeShell> createState() => _MainHomeShellState();
}

class _MainHomeShellState extends State<MainHomeShell> {
  int _tab = 0;

  @override
  void initState() {
    super.initState();
    _ensureUserDoc();
    _checkUpdate(manual: false);
  }

  Future<void> _ensureUserDoc() async {
    final ref = FirebaseFirestore.instance.collection('users').doc(widget.user.uid);
    final snap = await ref.get();
    if (!snap.exists) {
      final name = widget.user.displayName ?? widget.user.email?.split('@').first ?? 'Member';
      await ref.set({
        'id': widget.user.uid,
        'appId': 'OE-${100000 + (DateTime.now().millisecondsSinceEpoch % 899999)}',
        'name': name,
        'email': widget.user.email ?? '',
        'phone': '',
        'status': 'active',
        'role': 'user',
        'balance': 0,
        'pendingHold': 0,
        'totalEarned': 0,
        'referralCode': 'OE${100 + (DateTime.now().millisecond % 899)}',
        'verifiedGmails': 0,
        'activeReferrals': 0,
        'whatsappShares': 0,
        'specialLoginBoxes': [],
        'joinedAt': nowFormatted(),
        'createdAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      });
    }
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
      if (ver.isEmpty || ver == 'null') {
        if (manual && mounted) _snack('You are on the latest version (${OnlineEarningFirebaseOptions.appVersionLabel}).');
        return;
      }
      final prefs = await SharedPreferences.getInstance();
      final seen = prefs.getString('oe_flutter_ver_seen');
      if (!manual && seen == null) {
        await prefs.setString('oe_flutter_ver_seen', ver);
        return;
      }
      if (mounted && (manual || seen != ver)) {
        await prefs.setString('oe_flutter_ver_seen', ver);
        showDialog(
          context: context,
          builder: (ctx) => AlertDialog(
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
            title: const Text('Update Available', style: TextStyle(fontWeight: FontWeight.w800)),
            content: Text('Latest Online Earning version ($ver) is ready to download and install.'),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('Later'),
              ),
              ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: kGreenPrimary,
                  foregroundColor: Colors.white,
                ),
                onPressed: () async {
                  Navigator.pop(ctx);
                  final uri = Uri.parse(OnlineEarningFirebaseOptions.apkDownloadUrl);
                  await launchUrl(uri, mode: LaunchMode.externalApplication);
                },
                child: const Text('Download APK'),
              ),
            ],
          ),
        );
      }
    } catch (_) {
      if (manual && mounted) _snack('Could not check updates. Check internet.');
    }
  }

  void _snack(String msg) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(msg), behavior: SnackBarBehavior.floating),
    );
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance.collection('users').doc(widget.user.uid).snapshots(),
      builder: (context, userSnap) {
        final u = userSnap.data?.data() ?? {};
        final balance = (u['balance'] ?? u['walletBalance'] ?? 0) as num;
        final totalEarned = (u['totalEarned'] ?? u['earnings'] ?? 0) as num;
        final name = (u['name'] ?? widget.user.displayName ?? 'Member').toString();
        final email = (u['email'] ?? widget.user.email ?? '').toString();
        final phone = (u['phone'] ?? u['mobile'] ?? '').toString();
        final refCode = (u['referralCode'] ?? 'OE100').toString();
        final status = (u['status'] ?? 'active').toString();

        final pages = [
          _HomeTab(
            name: name,
            balance: balance,
            totalEarned: totalEarned,
            uid: widget.user.uid,
            onNavigate: (i) => setState(() => _tab = i),
            onOpenWithdraw: () => _openWithdrawSheet(context, balance, name, u),
            onOpenSupport: () => _openSupportSheet(context, name),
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
            userData: u,
            onWithdraw: () => _openWithdrawSheet(context, balance, name, u),
            onSupport: () => _openSupportSheet(context, name),
            onCheckUpdate: () => _checkUpdate(manual: true),
          ),
        ];

        return Scaffold(
          appBar: AppBar(
            title: Row(
              children: [
                ClipOval(
                  child: Image.asset(
                    'assets/logo.png',
                    width: 30,
                    height: 30,
                    fit: BoxFit.cover,
                    errorBuilder: (_, __, ___) => const Icon(Icons.wallet, size: 22),
                  ),
                ),
                const SizedBox(width: 10),
                const Text(
                  'Online Earning',
                  style: TextStyle(fontWeight: FontWeight.w800, fontSize: 18),
                ),
              ],
            ),
            actions: [
              Container(
                margin: const EdgeInsets.symmetric(vertical: 12, horizontal: 6),
                padding: const EdgeInsets.symmetric(horizontal: 10),
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.18),
                  borderRadius: BorderRadius.circular(20),
                ),
                alignment: Alignment.center,
                child: Text(
                  fmtINR(balance),
                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5),
                ),
              ),
              IconButton(
                icon: const Icon(Icons.refresh),
                onPressed: () => _checkUpdate(manual: true),
                tooltip: 'Check update',
              ),
            ],
          ),
          body: IndexedStack(index: _tab, children: pages),
          bottomNavigationBar: NavigationBar(
            selectedIndex: _tab,
            backgroundColor: Colors.white,
            indicatorColor: const Color(0xFFDCFCE7),
            onDestinationSelected: (i) => setState(() => _tab = i),
            destinations: const [
              NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home, color: kGreenDark), label: 'Home'),
              NavigationDestination(icon: Icon(Icons.task_alt_outlined), selectedIcon: Icon(Icons.task_alt, color: kGreenDark), label: 'Tasks'),
              NavigationDestination(icon: Icon(Icons.card_giftcard_outlined), selectedIcon: Icon(Icons.card_giftcard, color: kGreenDark), label: 'Invite'),
              NavigationDestination(icon: Icon(Icons.campaign_outlined), selectedIcon: Icon(Icons.campaign, color: kGreenDark), label: 'News'),
              NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person, color: kGreenDark), label: 'My'),
            ],
          ),
        );
      },
    );
  }

  void _openWithdrawSheet(BuildContext context, num balance, String name, Map<String, dynamic> u) {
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
        builder: (ctx, setModalState) => Padding(
          padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('Withdraw Balance (${fmtINR(balance)})', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
              const SizedBox(height: 12),
              Row(
                children: ['UPI', 'Bank', 'Voucher'].map((m) {
                  final sel = method == m;
                  return Expanded(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 4),
                      child: ChoiceChip(
                        label: Text(m),
                        selected: sel,
                        selectedColor: const Color(0xFFDCFCE7),
                        onSelected: (_) => setModalState(() => method = m),
                      ),
                    ),
                  );
                }).toList(),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: destCtrl,
                decoration: InputDecoration(
                  labelText: method == 'UPI' ? 'UPI ID (name@upi)' : method == 'Bank' ? 'Account No & IFSC' : 'Voucher Email',
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: amtCtrl,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(
                  labelText: 'Amount (₹100 - ₹1000)',
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                ),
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
                            _snack('Amount must be between ₹100 and ₹1000.');
                            return;
                          }
                          if (destCtrl.text.trim().isEmpty) {
                            _snack('Enter payment destination.');
                            return;
                          }
                          setModalState(() => busy = true);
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
                              tx.update(uRef, {
                                'balance': (cur - amt).toDouble(),
                                'updatedAt': FieldValue.serverTimestamp(),
                              });
                            });
                            if (ctx.mounted) Navigator.pop(ctx);
                            _snack('Withdrawal request submitted!');
                          } catch (e) {
                            _snack(e.toString().replaceAll('Exception: ', ''));
                          } finally {
                            setModalState(() => busy = false);
                          }
                        },
                  child: Text(busy ? 'Processing...' : 'Submit Withdrawal', style: const TextStyle(fontWeight: FontWeight.w800)),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _openSupportSheet(BuildContext context, String name) {
    final subjCtrl = TextEditingController();
    final msgCtrl = TextEditingController();
    bool busy = false;
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) => Padding(
          padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('Help & Support', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
              const SizedBox(height: 12),
              TextField(
                controller: subjCtrl,
                decoration: InputDecoration(labelText: 'Subject', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: msgCtrl,
                maxLines: 3,
                decoration: InputDecoration(labelText: 'Describe your issue', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
              ),
              const SizedBox(height: 16),
              SizedBox(
                height: 48,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                  onPressed: busy
                      ? null
                      : () async {
                          if (subjCtrl.text.trim().isEmpty || msgCtrl.text.trim().isEmpty) {
                            _snack('Enter subject and message.');
                            return;
                          }
                          setModalState(() => busy = true);
                          final id = 'TKT-${DateTime.now().millisecondsSinceEpoch}';
                          await FirebaseFirestore.instance.collection('complaints').doc(id).set({
                            'id': id,
                            'userId': widget.user.uid,
                            'userName': name,
                            'category': 'Android App Support',
                            'subject': subjCtrl.text.trim(),
                            'message': msgCtrl.text.trim(),
                            'status': 'Open',
                            'createdAt': nowFormatted(),
                          });
                          if (ctx.mounted) Navigator.pop(ctx);
                          _snack('Support ticket sent!');
                        },
                  child: Text(busy ? 'Sending...' : 'Send Ticket', style: const TextStyle(fontWeight: FontWeight.w800)),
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
// HOME TAB
// ============================================================================
class _HomeTab extends StatelessWidget {
  final String name;
  final num balance;
  final num totalEarned;
  final String uid;
  final ValueChanged<int> onNavigate;
  final VoidCallback onOpenWithdraw;
  final VoidCallback onOpenSupport;

  const _HomeTab({
    required this.name,
    required this.balance,
    required this.totalEarned,
    required this.uid,
    required this.onNavigate,
    required this.onOpenWithdraw,
    required this.onOpenSupport,
  });

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // Balance Hero Card
        Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            gradient: const LinearGradient(colors: [kGreenDark, kGreenPrimary, kGreenBright]),
            borderRadius: BorderRadius.circular(22),
            boxShadow: [BoxShadow(color: kGreenPrimary.withValues(alpha: 0.28), blurRadius: 18, offset: const Offset(0, 8))],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Welcome, $name', style: TextStyle(color: Colors.white.withValues(alpha: 0.9), fontSize: 13, fontWeight: FontWeight.w600)),
              const SizedBox(height: 6),
              Text(fmtINR(balance), style: const TextStyle(color: Colors.white, fontSize: 34, fontWeight: FontWeight.w900)),
              const SizedBox(height: 2),
              Text('Total Earned: ${fmtINR(totalEarned)}', style: TextStyle(color: Colors.white.withValues(alpha: 0.9), fontSize: 12)),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(backgroundColor: Colors.white, foregroundColor: kGreenDark),
                      onPressed: () => onNavigate(1),
                      icon: const Icon(Icons.task_alt, size: 18),
                      label: const Text('Start Tasks', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: Colors.white,
                        side: const BorderSide(color: Colors.white70),
                      ),
                      onPressed: onOpenWithdraw,
                      icon: const Icon(Icons.account_balance_wallet_outlined, size: 18),
                      label: const Text('Withdraw', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 18),

        // Clean Quick Grid (NO Recharge / NO Product!)
        GridView.count(
          crossAxisCount: 4,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 12,
          crossAxisSpacing: 10,
          childAspectRatio: 0.92,
          children: [
            _quickIcon(Icons.task_alt, 'Tasks', () => onNavigate(1)),
            _quickIcon(Icons.payments_outlined, 'Withdraw', onOpenWithdraw),
            _quickIcon(Icons.card_giftcard, 'Invite', () => onNavigate(2)),
            _quickIcon(Icons.support_agent, 'Support', onOpenSupport),
          ],
        ),
        const SizedBox(height: 18),

        // Live Submission Stats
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
        const SizedBox(height: 20),

        // Latest Announcements Preview
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            const Text('Latest Notices', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
            TextButton(onPressed: () => onNavigate(3), child: const Text('View All')),
          ],
        ),
        StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance.collection('notices').limit(3).snapshots(),
          builder: (context, snap) {
            final docs = snap.data?.docs ?? [];
            if (docs.isEmpty) {
              return Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                child: const Text('No announcements right now.', style: TextStyle(color: kTextMuted, fontSize: 13)),
              );
            }
            return Column(
              children: docs.map((d) {
                final x = d.data();
                return Container(
                  width: double.infinity,
                  margin: const EdgeInsets.only(bottom: 10),
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text((x['title'] ?? 'Update').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5)),
                      const SizedBox(height: 4),
                      Text((x['message'] ?? '').toString(), style: const TextStyle(color: kTextMuted, fontSize: 12.5)),
                    ],
                  ),
                );
              }).toList(),
            );
          },
        ),
      ],
    );
  }

  Widget _quickIcon(IconData icon, String label, VoidCallback onTap) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Container(
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            CircleAvatar(
              backgroundColor: const Color(0xFFDCFCE7),
              child: Icon(icon, color: kGreenDark, size: 22),
            ),
            const SizedBox(height: 6),
            Text(label, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: kTextDark)),
          ],
        ),
      ),
    );
  }

  Widget _miniStat(String label, String value, Color color) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 14),
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
        child: Column(
          children: [
            Text(value, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: color)),
            const SizedBox(height: 2),
            Text(label, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: kTextMuted)),
          ],
        ),
      ),
    );
  }
}

// ============================================================================
// TASKS TAB (Live tasks + My Submissions history)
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
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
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
          child: _showHistory ? _buildHistory() : _buildTaskList(),
        ),
      ],
    );
  }

  Widget _buildTaskList() {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance.collection('tasks').limit(100).snapshots(),
      builder: (context, snap) {
        final docs = (snap.data?.docs ?? []).where((d) => d.data()['active'] != false).toList();
        if (docs.isEmpty) {
          return const Center(child: Text('No active tasks right now.', style: TextStyle(color: kTextMuted)));
        }
        return ListView.builder(
          padding: const EdgeInsets.all(16),
          itemCount: docs.length,
          itemBuilder: (ctx, i) {
            final d = docs[i].data();
            final title = (d['title'] ?? 'Task').toString();
            final code = (d['code'] ?? 'smart_gmail').toString();
            final rewardLabel = (d['rewardLabel'] ?? '₹14').toString();
            final minReward = (d['minReward'] ?? 14) as num;
            final desc = (d['shortDesc'] ?? '').toString();
            return Container(
              margin: const EdgeInsets.only(bottom: 12),
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(child: Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800))),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(color: const Color(0xFFDCFCE7), borderRadius: BorderRadius.circular(12)),
                        child: Text(rewardLabel, style: const TextStyle(color: kGreenDark, fontWeight: FontWeight.w800, fontSize: 12)),
                      ),
                    ],
                  ),
                  if (desc.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text(desc, style: const TextStyle(fontSize: 12.5, color: kTextMuted)),
                  ],
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                      onPressed: () => _openSubmitSheet(title, code, minReward),
                      child: const Text('Submit Proof', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }

  Widget _buildHistory() {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance.collection('submissions').where('userId', isEqualTo: widget.uid).snapshots(),
      builder: (context, snap) {
        final docs = snap.data?.docs ?? [];
        if (docs.isEmpty) {
          return const Center(child: Text('No submissions yet.', style: TextStyle(color: kTextMuted)));
        }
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
                        const SizedBox(height: 3),
                        Text((s['submittedAt'] ?? '').toString(), style: const TextStyle(fontSize: 11, color: kTextMuted)),
                      ],
                    ),
                  ),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Text(fmtINR(amt), style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 14)),
                      const SizedBox(height: 3),
                      Text(st, style: TextStyle(color: color, fontWeight: FontWeight.w800, fontSize: 11.5)),
                    ],
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }

  void _openSubmitSheet(String title, String code, num amount) {
    final emailCtrl = TextEditingController();
    final passCtrl = TextEditingController();
    final proofCtrl = TextEditingController();
    bool busy = false;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) => Padding(
          padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
              const SizedBox(height: 12),
              TextField(
                controller: emailCtrl,
                decoration: InputDecoration(labelText: 'Submitted Gmail / Email', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: passCtrl,
                decoration: InputDecoration(labelText: 'Password (if task requires)', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: proofCtrl,
                maxLines: 2,
                decoration: InputDecoration(labelText: 'Proof summary / Link', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
              ),
              const SizedBox(height: 14),
              SizedBox(
                height: 48,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                  onPressed: busy
                      ? null
                      : () async {
                          final summary = proofCtrl.text.trim().isNotEmpty ? proofCtrl.text.trim() : emailCtrl.text.trim();
                          if (summary.isEmpty) return;
                          setModalState(() => busy = true);
                          final id = 'SUB-${DateTime.now().millisecondsSinceEpoch}';
                          await FirebaseFirestore.instance.collection('submissions').doc(id).set({
                            'id': id,
                            'userId': widget.uid,
                            'userName': widget.userName,
                            'userEmail': widget.userEmail,
                            'taskCode': code,
                            'taskTitle': title,
                            'proofSummary': summary,
                            if (emailCtrl.text.trim().isNotEmpty) 'submittedEmail': emailCtrl.text.trim(),
                            if (passCtrl.text.trim().isNotEmpty) 'submittedPassword': passCtrl.text.trim(),
                            'amount': amount.clamp(14, 500),
                            'status': 'Pending',
                            'submittedAt': nowFormatted(),
                            'createdAt': FieldValue.serverTimestamp(),
                            'updatedAt': FieldValue.serverTimestamp(),
                          });
                          if (ctx.mounted) Navigator.pop(ctx);
                        },
                  child: Text(busy ? 'Submitting...' : 'Submit Task', style: const TextStyle(fontWeight: FontWeight.w800)),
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
          decoration: BoxDecoration(
            gradient: const LinearGradient(colors: [kGreenDark, kGreenPrimary]),
            borderRadius: BorderRadius.circular(22),
          ),
          child: Column(
            children: [
              const Icon(Icons.card_giftcard, color: Colors.white, size: 46),
              const SizedBox(height: 10),
              const Text('Invite Friends & Earn', style: TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w900)),
              const SizedBox(height: 6),
              Text('Share your code with friends to earn referral bonuses.', style: TextStyle(color: Colors.white.withValues(alpha: 0.9), fontSize: 12.5)),
              const SizedBox(height: 16),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(refCode, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: kGreenDark, letterSpacing: 1.5)),
                    ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                      onPressed: () {
                        Clipboard.setData(ClipboardData(text: refCode));
                        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Referral code copied!')));
                      },
                      icon: const Icon(Icons.copy, size: 16),
                      label: const Text('Copy'),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 18),
        const Text('My Referrals', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
        const SizedBox(height: 10),
        StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance.collection('referrals').where('referrerId', isEqualTo: uid).snapshots(),
          builder: (context, snap) {
            final docs = snap.data?.docs ?? [];
            if (docs.isEmpty) {
              return Container(
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                child: const Text('No referrals joined yet.', style: TextStyle(color: kTextMuted)),
              );
            }
            return Column(
              children: docs.map((d) {
                final r = d.data();
                return ListTile(
                  tileColor: Colors.white,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  title: Text((r['name'] ?? 'Member').toString(), style: const TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: Text((r['joinedAt'] ?? '').toString()),
                  trailing: Text('+${fmtINR((r['bonusAmount'] ?? 0) as num)}', style: const TextStyle(color: kGreenPrimary, fontWeight: FontWeight.w900)),
                );
              }).toList(),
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
        if (docs.isEmpty) {
          return const Center(child: Text('No news or notices yet.', style: TextStyle(color: kTextMuted)));
        }
        return ListView.builder(
          padding: const EdgeInsets.all(16),
          itemCount: docs.length,
          itemBuilder: (ctx, i) {
            final n = docs[i].data();
            return Container(
              margin: const EdgeInsets.only(bottom: 12),
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text((n['title'] ?? 'Announcement').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5)),
                  const SizedBox(height: 6),
                  Text((n['message'] ?? '').toString(), style: const TextStyle(color: kTextMuted, fontSize: 13)),
                  if ((n['date'] ?? '').toString().isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Text((n['date']).toString(), style: const TextStyle(color: kGreenPrimary, fontSize: 11, fontWeight: FontWeight.w700)),
                  ],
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
// MY (PROFILE) TAB
// ============================================================================
class _MyTab extends StatelessWidget {
  final String uid;
  final String name;
  final String email;
  final String phone;
  final String status;
  final num balance;
  final Map<String, dynamic> userData;
  final VoidCallback onWithdraw;
  final VoidCallback onSupport;
  final VoidCallback onCheckUpdate;

  const _MyTab({
    required this.uid,
    required this.name,
    required this.email,
    required this.phone,
    required this.status,
    required this.balance,
    required this.userData,
    required this.onWithdraw,
    required this.onSupport,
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
                radius: 28,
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
                    const SizedBox(height: 4),
                    Text('${phone.isNotEmpty ? "+91 $phone • " : ""}${status.toUpperCase()}', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: kGreenPrimary)),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        _menuTile(Icons.account_balance_wallet, 'Withdraw Money (${fmtINR(balance)})', onWithdraw),
        _menuTile(Icons.support_agent, 'Help & Support', onSupport),
        _menuTile(Icons.system_update, 'Check App Update (${OnlineEarningFirebaseOptions.appVersionLabel})', onCheckUpdate),
        const SizedBox(height: 14),
        const Text('Withdrawal History', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
        const SizedBox(height: 8),
        StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance.collection('withdrawals').where('userId', isEqualTo: uid).snapshots(),
          builder: (context, snap) {
            final docs = snap.data?.docs ?? [];
            if (docs.isEmpty) {
              return Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                child: const Text('No withdrawals yet.', style: TextStyle(color: kTextMuted, fontSize: 12.5)),
              );
            }
            return Column(
              children: docs.map((d) {
                final w = d.data();
                return Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12)),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('${w['method']} • ${w['destination']}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12.5)),
                            Text((w['requestedAt'] ?? '').toString(), style: const TextStyle(fontSize: 11, color: kTextMuted)),
                          ],
                        ),
                      ),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Text(fmtINR((w['amount'] ?? 0) as num), style: const TextStyle(fontWeight: FontWeight.w900)),
                          Text((w['status'] ?? 'Pending').toString(), style: const TextStyle(fontSize: 11, color: kGreenPrimary, fontWeight: FontWeight.w700)),
                        ],
                      ),
                    ],
                  ),
                );
              }).toList(),
            );
          },
        ),
        const SizedBox(height: 20),
        SizedBox(
          height: 50,
          child: OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              foregroundColor: const Color(0xFFDC2626),
              side: const BorderSide(color: Color(0xFFFCA5A5)),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
            onPressed: () => FirebaseAuth.instance.signOut(),
            icon: const Icon(Icons.logout),
            label: const Text('Logout', style: TextStyle(fontWeight: FontWeight.w800)),
          ),
        ),
      ],
    );
  }

  Widget _menuTile(IconData icon, String title, VoidCallback onTap) {
    return Container(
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
}
