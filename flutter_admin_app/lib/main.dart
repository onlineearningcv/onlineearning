import 'dart:convert';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:ota_update/ota_update.dart';
import 'package:url_launcher/url_launcher.dart';

import 'firebase_options.dart';
import 'security_guard.dart';

// Executive Navy + Emerald Dark Theme for Admin APK
const Color kBgDark = Color(0xFF030A17);
const Color kCardDark = Color(0xFF081426);
const Color kBorderBlue = Color(0xFF1E3A5F);
const Color kEmerald = Color(0xFF10B981);
const Color kSky = Color(0xFF38BDF8);
const Color kAmber = Color(0xFFF59E0B);
const Color kRose = Color(0xFFF43F5E);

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

int sortCreatedDesc(Map<String, dynamic> a, Map<String, dynamic> b) {
  final ta = a['createdAt'];
  final tb = b['createdAt'];
  final ma = ta is Timestamp ? ta.millisecondsSinceEpoch : 0;
  final mb = tb is Timestamp ? tb.millisecondsSinceEpoch : 0;
  if (ma != mb) return mb.compareTo(ma);
  return (b['id'] ?? '').toString().compareTo((a['id'] ?? '').toString());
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
      ),
      home: securityCheck.safe ? const AdminAuthGate() : _AdminTamperScreen(reason: securityCheck.reason),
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
        return AdminCommandShell(adminUser: user);
      },
    );
  }
}

// ============================================================================
// ADMIN LOGIN (NO-scroll, Admin email only, persistent session)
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

  @override
  void initState() {
    super.initState();
    if (widget.wrongAccountEmail != null) {
      FirebaseAuth.instance.signOut();
      _error = 'Access denied for ${widget.wrongAccountEmail}. Use admin account.';
    }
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
    return Scaffold(
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            children: [
              const Spacer(),
              ClipOval(
                child: Image.asset('assets/logo.png', width: 82, height: 82, fit: BoxFit.cover, errorBuilder: (_, __, ___) => const Icon(Icons.admin_panel_settings, size: 60, color: kEmerald)),
              ),
              const SizedBox(height: 14),
              const Text('OE Admin', style: TextStyle(fontSize: 28, fontWeight: FontWeight.w900, color: Colors.white)),
              const Text('Executive Command Center • ${AdminFirebaseOptions.appVersion}', style: TextStyle(fontSize: 12, color: kSky, fontWeight: FontWeight.w600)),
              const SizedBox(height: 28),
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
              const SizedBox(height: 14),
              TextField(
                controller: _passCtrl,
                obscureText: _obscure,
                decoration: InputDecoration(
                  prefixIcon: const Icon(Icons.lock, color: kSky),
                  suffixIcon: IconButton(icon: Icon(_obscure ? Icons.visibility_off : Icons.visibility), onPressed: () => setState(() => _obscure = !_obscure)),
                  hintText: 'Admin Password',
                  filled: true,
                  fillColor: kCardDark,
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: kBorderBlue)),
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 12),
                Text(_error!, style: const TextStyle(color: kRose, fontSize: 12, fontWeight: FontWeight.w600)),
              ],
              const SizedBox(height: 20),
              SizedBox(
                width: double.infinity,
                height: 52,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16))),
                  onPressed: _loading ? null : _login,
                  child: _loading
                      ? const CircularProgressIndicator(color: Colors.white)
                      : const Text('Login to Admin Desk', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                ),
              ),
              const Spacer(),
              const Text('Secured • FLAG_SECURE • Anti-Tamper Active', style: TextStyle(fontSize: 10.5, color: Colors.white38)),
            ],
          ),
        ),
      ),
    );
  }
}

// ============================================================================
// ADMIN COMMAND SHELL + FORCE UPDATE GATE
// ============================================================================
class AdminCommandShell extends StatefulWidget {
  final User adminUser;
  const AdminCommandShell({super.key, required this.adminUser});

  @override
  State<AdminCommandShell> createState() => _AdminCommandShellState();
}

class _AdminCommandShellState extends State<AdminCommandShell> {
  int _tab = 0;
  bool _updateBlocked = false;
  String _remoteVer = AdminFirebaseOptions.appVersion;
  String _remoteNotes = 'New admin update required.';
  String _remoteUrl = AdminFirebaseOptions.adminApkDownloadUrl;
  bool _downloading = false;
  double _progress = 0;
  String _dlStatus = '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _checkAdminUpdate());
  }

  Future<void> _checkAdminUpdate({bool manual = false}) async {
    try {
      final res = await http
          .get(Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform/adminAppVersion.json'))
          .timeout(const Duration(seconds: 8));
      if (res.statusCode != 200) return;
      final raw = jsonDecode(res.body);
      final ver = raw is Map ? (raw['version'] ?? raw['appVersion'] ?? '').toString().trim() : (raw?.toString() ?? '').trim();
      final notes = raw is Map ? (raw['notes'] ?? 'New Admin APK update is ready.').toString() : 'New Admin APK update is ready.';
      final candidate = raw is Map ? (raw['apkUrl'] ?? '').toString().trim() : '';
      final url = candidate.startsWith(AdminFirebaseOptions.trustedReleasePrefix)
          ? candidate
          : AdminFirebaseOptions.adminApkDownloadUrl;
      if (ver.isEmpty || ver == 'null') return;
      if (ver != AdminFirebaseOptions.appVersion) {
        if (mounted) {
          setState(() {
            _updateBlocked = true;
            _remoteVer = ver;
            _remoteNotes = notes;
            _remoteUrl = url;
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
    setState(() {
      _downloading = true;
      _progress = 0;
      _dlStatus = 'Starting download...';
    });
    OtaUpdate().execute(_remoteUrl, destinationFilename: 'OnlineEarningAdmin.apk').listen(
      (e) {
        if (!mounted) return;
        if (e.status == OtaStatus.DOWNLOADING) {
          final p = double.tryParse(e.value ?? '0') ?? 0;
          setState(() {
            _progress = p;
            _dlStatus = 'Downloading ${p.toStringAsFixed(0)}%...';
          });
        } else if (e.status == OtaStatus.INSTALLING) {
          setState(() {
            _progress = 100;
            _dlStatus = 'Opening installer...';
          });
        } else if (e.status == OtaStatus.DOWNLOAD_ERROR || e.status == OtaStatus.PERMISSION_NOT_GRANTED_ERROR || e.status == OtaStatus.INTERNAL_ERROR || e.status == OtaStatus.CHECKSUM_ERROR) {
          setState(() => _downloading = false);
          launchUrl(Uri.parse(_remoteUrl), mode: LaunchMode.externalApplication);
        }
      },
      onError: (_) {
        if (mounted) setState(() => _downloading = false);
        launchUrl(Uri.parse(_remoteUrl), mode: LaunchMode.externalApplication);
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
              padding: const EdgeInsets.all(28),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const Icon(Icons.system_update, size: 64, color: kEmerald),
                  const SizedBox(height: 16),
                  const Text('Admin Update Required', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
                  const SizedBox(height: 8),
                  Text('${AdminFirebaseOptions.appVersion}  →  $_remoteVer', style: const TextStyle(color: kSky, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 10),
                  Text(_remoteNotes, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white70)),
                  const SizedBox(height: 24),
                  if (_downloading) ...[
                    LinearProgressIndicator(value: _progress > 0 ? _progress / 100 : null, color: kEmerald, minHeight: 10),
                    const SizedBox(height: 8),
                    Text(_dlStatus, style: const TextStyle(color: kEmerald, fontWeight: FontWeight.w700)),
                  ] else
                    SizedBox(
                      width: double.infinity,
                      height: 50,
                      child: ElevatedButton(
                        style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
                        onPressed: _startOta,
                        child: const Text('Update Admin APK Now', style: TextStyle(fontWeight: FontWeight.w800)),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    const pages = [
      _AdminStatsTab(),
      _AdminVerifyTab(),
      _AdminPayoutsTab(),
      _AdminUsersTab(),
      _AdminTicketsTab(),
    ];

    return Scaffold(
      appBar: AppBar(
        title: const Text('OE Admin Center', style: TextStyle(fontWeight: FontWeight.w900)),
        actions: [
          IconButton(icon: const Icon(Icons.system_update, color: kEmerald), onPressed: () => _checkAdminUpdate(manual: true)),
          IconButton(icon: const Icon(Icons.logout, color: kRose), onPressed: () => FirebaseAuth.instance.signOut()),
        ],
      ),
      body: IndexedStack(index: _tab, children: pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        backgroundColor: kCardDark,
        indicatorColor: kEmerald.withValues(alpha: 0.25),
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.dashboard_outlined), selectedIcon: Icon(Icons.dashboard, color: kEmerald), label: 'Stats'),
          NavigationDestination(icon: Icon(Icons.fact_check_outlined), selectedIcon: Icon(Icons.fact_check, color: kEmerald), label: 'Verify'),
          NavigationDestination(icon: Icon(Icons.payments_outlined), selectedIcon: Icon(Icons.payments, color: kEmerald), label: 'Payouts'),
          NavigationDestination(icon: Icon(Icons.people_outline), selectedIcon: Icon(Icons.people, color: kEmerald), label: 'Users'),
          NavigationDestination(icon: Icon(Icons.support_agent_outlined), selectedIcon: Icon(Icons.support_agent, color: kEmerald), label: 'Tickets'),
        ],
      ),
    );
  }
}

// ===== 1. STATS + FULL TASK MANAGER =====
class _AdminStatsTab extends StatelessWidget {
  const _AdminStatsTab();

  void _openCreateTaskSheet(BuildContext context) {
    final titleCtrl = TextEditingController();
    final descCtrl = TextEditingController();
    final minCtrl = TextEditingController(text: '14');
    final maxCtrl = TextEditingController(text: '35');
    String code = 'smart_gmail';
    bool busy = false;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: kCardDark,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => Padding(
          padding: EdgeInsets.fromLTRB(18, 18, 18, MediaQuery.of(ctx).viewInsets.bottom + 20),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Create New Task', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w900)),
                const SizedBox(height: 12),
                TextField(controller: titleCtrl, decoration: const InputDecoration(labelText: 'Task Title', border: OutlineInputBorder())),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: code,
                  dropdownColor: kCardDark,
                  decoration: const InputDecoration(labelText: 'Category Code', border: OutlineInputBorder()),
                  items: const [
                    DropdownMenuItem(value: 'smart_gmail', child: Text('Gmail Creation')),
                    DropdownMenuItem(value: 'whatsapp_share', child: Text('WhatsApp Share')),
                    DropdownMenuItem(value: 'special_login', child: Text('Special Login 100-Box')),
                    DropdownMenuItem(value: 'telegram_join', child: Text('Telegram Join')),
                    DropdownMenuItem(value: 'survey_link', child: Text('Survey / Link')),
                  ],
                  onChanged: (v) => setS(() => code = v ?? 'smart_gmail'),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(child: TextField(controller: minCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Min ₹', border: OutlineInputBorder()))),
                    const SizedBox(width: 10),
                    Expanded(child: TextField(controller: maxCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Max ₹', border: OutlineInputBorder()))),
                  ],
                ),
                const SizedBox(height: 10),
                TextField(controller: descCtrl, maxLines: 2, decoration: const InputDecoration(labelText: 'Short Instructions', border: OutlineInputBorder())),
                const SizedBox(height: 14),
                ElevatedButton(
                  style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
                  onPressed: busy
                      ? null
                      : () async {
                          if (titleCtrl.text.trim().isEmpty) return;
                          setS(() => busy = true);
                          try {
                            final id = 'TASK-${DateTime.now().millisecondsSinceEpoch}';
                            final minR = num.tryParse(minCtrl.text.trim()) ?? 14;
                            final maxR = num.tryParse(maxCtrl.text.trim()) ?? 35;
                            await FirebaseFirestore.instance.collection('tasks').doc(id).set({
                              'id': id,
                              'code': code,
                              'title': titleCtrl.text.trim(),
                              'category': code,
                              'rewardLabel': '₹$minR–₹$maxR',
                              'minReward': minR,
                              'maxReward': maxR,
                              'shortDesc': descCtrl.text.trim(),
                              'active': true,
                              'steps': ['Follow instructions carefully', 'Submit proof details accurately'],
                              'createdAt': nowFormatted(),
                            });
                            if (ctx.mounted) Navigator.pop(ctx);
                          } catch (e) {
                            if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text('Error: $e')));
                          } finally {
                            setS(() => busy = false);
                          }
                        },
                  child: Text(busy ? 'Publishing...' : 'Publish Task Live', style: const TextStyle(fontWeight: FontWeight.w800)),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 10,
          crossAxisSpacing: 10,
          childAspectRatio: 1.5,
          children: [
            _liveCountCard('Users', FirebaseFirestore.instance.collection('users').snapshots(), kSky),
            _liveCountCard('Pending Tasks', FirebaseFirestore.instance.collection('submissions').where('status', isEqualTo: 'Pending').snapshots(), kAmber),
            _liveCountCard('Pending Payouts', FirebaseFirestore.instance.collection('withdrawals').where('status', isEqualTo: 'Pending').snapshots(), kEmerald),
            _liveCountCard('Open Tickets', FirebaseFirestore.instance.collection('complaints').where('status', isEqualTo: 'Open').snapshots(), kRose),
          ],
        ),
        const SizedBox(height: 14),
        ElevatedButton.icon(
          style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white, padding: const EdgeInsets.symmetric(vertical: 14)),
          onPressed: () => _openCreateTaskSheet(context),
          icon: const Icon(Icons.add_circle_outline),
          label: const Text('+ Create New Task', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
        ),
        const SizedBox(height: 16),
        const Text('Manage Tasks', style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w900)),
        const SizedBox(height: 8),
        StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance.collection('tasks').limit(100).snapshots(),
          builder: (ctx, snap) {
            final docs = snap.data?.docs ?? [];
            if (docs.isEmpty) return const Text('No tasks yet.', style: TextStyle(color: Colors.white54));
            return Column(
              children: docs.map((d) {
                final t = d.data();
                final active = t['active'] != false;
                return Card(
                  color: kCardDark,
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    title: Text((t['title'] ?? 'Task').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5)),
                    subtitle: Text('${t['code']} • ${t['rewardLabel']} • ${active ? "ACTIVE" : "PAUSED"}', style: TextStyle(fontSize: 11, color: active ? kEmerald : kAmber)),
                    trailing: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        IconButton(
                          icon: Icon(active ? Icons.pause_circle : Icons.play_circle, color: active ? kAmber : kEmerald),
                          onPressed: () => d.reference.update({'active': !active}),
                        ),
                        IconButton(
                          icon: const Icon(Icons.delete_outline, color: kRose),
                          onPressed: () => d.reference.delete(),
                        ),
                      ],
                    ),
                  ),
                );
              }).toList(),
            );
          },
        ),
      ],
    );
  }

  Widget _liveCountCard(String label, Stream<QuerySnapshot> stream, Color color) => StreamBuilder<QuerySnapshot>(
        stream: stream,
        builder: (ctx, snap) => Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: kCardDark, borderRadius: BorderRadius.circular(16), border: Border.all(color: color.withValues(alpha: 0.4))),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Text('${snap.data?.docs.length ?? 0}', style: TextStyle(fontSize: 28, fontWeight: FontWeight.w900, color: color)),
              Text(label, style: const TextStyle(fontSize: 12, color: Colors.white70, fontWeight: FontWeight.w600)),
            ],
          ),
        ),
      );
}

// ===== 2. VERIFY TASKS (Double-Tap Guard, Nested Approved Filters, Search, Masked Email/Pw) =====
class _AdminVerifyTab extends StatefulWidget {
  const _AdminVerifyTab();

  @override
  State<_AdminVerifyTab> createState() => _AdminVerifyTabState();
}

class _AdminVerifyTabState extends State<_AdminVerifyTab> {
  String _status = 'Pending';
  String _approvedFilter = 'all'; // all | mobile | web
  String _mobileFilter = 'all'; // all | success | fail
  String _search = '';

  void _openReviewSheet(DocumentSnapshot<Map<String, dynamic>> doc) {
    final s = doc.data() ?? {};
    final taskCode = (s['taskCode'] ?? '').toString();
    final defaultAmt = taskCode == 'smart_gmail' ? 14 : ((s['creditedAmount'] ?? s['amount'] ?? 14) as num);
    final amtCtrl = TextEditingController(text: defaultAmt.toString());
    final customPhoneCtrl = TextEditingController();
    final rawPhone = (s['reviewPhone'] ?? '').toString();
    String selectedPhone = kPhonePresets.contains(rawPhone)
        ? rawPhone
        : rawPhone.isNotEmpty
            ? 'Other / Custom'
            : 'Redmi Note 7';
    if (selectedPhone == 'Other / Custom') customPhoneCtrl.text = rawPhone;

    bool reveal = false;
    bool copiedEmail = false;
    bool copiedPw = false;
    bool verifyByPhone = rawPhone.isNotEmpty;
    bool busy = false;

    String resolvePhone() => selectedPhone == 'Other / Custom' ? customPhoneCtrl.text.trim() : selectedPhone;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: kCardDark,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) {
          final email = (s['submittedEmail'] ?? '').toString();
          final pw = (s['submittedPassword'] ?? '').toString();
          return Padding(
            padding: EdgeInsets.fromLTRB(18, 18, 18, MediaQuery.of(ctx).viewInsets.bottom + 24),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text('${s['taskTitle'] ?? 'Task'} • ${s['status']}', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900)),
                  Text('Member: ${s['userName']}', style: const TextStyle(fontSize: 12, color: kSky)),
                  const SizedBox(height: 12),

                  if (email.isNotEmpty) ...[
                    _copyRow(
                      label: 'Email',
                      display: reveal ? email : maskEmail(email),
                      copied: copiedEmail,
                      onCopy: () {
                        Clipboard.setData(ClipboardData(text: email));
                        setS(() => copiedEmail = true);
                      },
                    ),
                    const SizedBox(height: 8),
                  ],
                  if (pw.isNotEmpty) ...[
                    _copyRow(
                      label: 'Pass',
                      display: reveal ? pw : '••••••••',
                      copied: copiedPw,
                      onCopy: () {
                        Clipboard.setData(ClipboardData(text: pw));
                        setS(() => copiedPw = true);
                      },
                    ),
                    const SizedBox(height: 8),
                  ],
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(child: Text('Submitted: ${s['submittedAt'] ?? '—'}', style: const TextStyle(fontSize: 11, color: Colors.white60))),
                      TextButton.icon(
                        onPressed: () => setS(() => reveal = !reveal),
                        icon: Icon(reveal ? Icons.visibility_off : Icons.visibility, size: 16),
                        label: Text(reveal ? 'Hide' : 'View'),
                      ),
                    ],
                  ),
                  if (reveal)
                    Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(color: kBgDark, borderRadius: BorderRadius.circular(10), border: Border.all(color: kBorderBlue)),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Proof: ${s['proofSummary'] ?? '—'}', style: const TextStyle(fontSize: 11, color: Colors.white70)),
                          Text('Reviewed: ${s['reviewedAt'] ?? 'Pending'}', style: const TextStyle(fontSize: 11, color: kSky)),
                          if (s['reviewPhone'] != null)
                            Text(
                              'Phone ${s['reviewPhoneStatus'] == 'fail' ? 'FAILED' : 'VERIFIED'} (${s['reviewPhone']}): ${s['reviewPhoneAt'] ?? ''}',
                              style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: s['reviewPhoneStatus'] == 'fail' ? kRose : kEmerald),
                            ),
                        ],
                      ),
                    ),

                  if (s['status'] == 'Pending') ...[
                    Row(
                      children: [
                        Expanded(
                          child: CheckboxListTile(dense: true, contentPadding: EdgeInsets.zero, title: const Text('Web Verified', style: TextStyle(fontSize: 12)), value: !verifyByPhone, onChanged: (_) => setS(() => verifyByPhone = false)),
                        ),
                        Expanded(
                          child: CheckboxListTile(dense: true, contentPadding: EdgeInsets.zero, title: const Text('Phone Verified', style: TextStyle(fontSize: 12)), value: verifyByPhone, onChanged: (_) => setS(() => verifyByPhone = true)),
                        ),
                      ],
                    ),
                    if (verifyByPhone) ...[
                      DropdownButtonFormField<String>(
                        initialValue: selectedPhone,
                        dropdownColor: kCardDark,
                        decoration: const InputDecoration(labelText: 'Phone Model', border: OutlineInputBorder(), isDense: true),
                        items: kPhonePresets.map((p) => DropdownMenuItem(value: p, child: Text(p))).toList(),
                        onChanged: (v) => setS(() => selectedPhone = v ?? 'Redmi Note 7'),
                      ),
                      if (selectedPhone == 'Other / Custom') ...[
                        const SizedBox(height: 8),
                        TextField(controller: customPhoneCtrl, decoration: const InputDecoration(labelText: 'Custom Phone Model', border: OutlineInputBorder(), isDense: true)),
                      ],
                    ],
                    const SizedBox(height: 10),
                    TextField(controller: amtCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Credit Amount ₹ (Gmail default 14)', border: OutlineInputBorder(), isDense: true)),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
                            onPressed: busy
                                ? null
                                : () async {
                                    final phoneName = resolvePhone();
                                    if (verifyByPhone && phoneName.isEmpty) return;
                                    setS(() => busy = true);
                                    try {
                                      final amt = num.tryParse(amtCtrl.text.trim()) ?? 14;
                                      final uRef = FirebaseFirestore.instance.collection('users').doc(s['userId']);
                                      await FirebaseFirestore.instance.runTransaction((tx) async {
                                        final curSub = await tx.get(doc.reference);
                                        if (curSub.data()?['status'] != 'Pending') {
                                          throw Exception('Already reviewed!');
                                        }
                                        tx.update(doc.reference, {
                                          'status': 'Approved',
                                          'creditedAmount': amt,
                                          'reviewedAt': nowFormatted(),
                                          if (verifyByPhone) 'reviewPhone': phoneName,
                                          if (verifyByPhone) 'reviewPhoneStatus': 'success',
                                          if (verifyByPhone) 'reviewPhoneAt': nowFormatted(),
                                        });
                                        tx.update(uRef, {'balance': FieldValue.increment(amt), 'totalEarned': FieldValue.increment(amt)});
                                      });
                                      if (ctx.mounted) Navigator.pop(ctx);
                                    } catch (e) {
                                      if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text('Error: $e')));
                                    } finally {
                                      setS(() => busy = false);
                                    }
                                  },
                            child: Text(busy ? '...' : 'Approve'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(backgroundColor: kRose, foregroundColor: Colors.white),
                            onPressed: busy
                                ? null
                                : () async {
                                    setS(() => busy = true);
                                    try {
                                      final phoneName = resolvePhone().isEmpty ? 'Redmi Note 7' : resolvePhone();
                                      await doc.reference.update({
                                        'status': 'Rejected',
                                        'reviewedAt': nowFormatted(),
                                        'reviewPhone': phoneName,
                                        'reviewPhoneStatus': 'fail',
                                        'reviewPhoneAt': nowFormatted(),
                                      });
                                      if (ctx.mounted) Navigator.pop(ctx);
                                    } catch (e) {
                                      if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text('Error: $e')));
                                    } finally {
                                      setS(() => busy = false);
                                    }
                                  },
                            child: const Text('Phone Reject'),
                          ),
                        ),
                      ],
                    ),
                  ] else if (s['status'] == 'Approved') ...[
                    DropdownButtonFormField<String>(
                      initialValue: selectedPhone,
                      dropdownColor: kCardDark,
                      decoration: const InputDecoration(labelText: 'Phone Review Model', border: OutlineInputBorder(), isDense: true),
                      items: kPhonePresets.map((p) => DropdownMenuItem(value: p, child: Text(p))).toList(),
                      onChanged: (v) => setS(() => selectedPhone = v ?? 'Redmi Note 7'),
                    ),
                    if (selectedPhone == 'Other / Custom') ...[
                      const SizedBox(height: 8),
                      TextField(controller: customPhoneCtrl, decoration: const InputDecoration(labelText: 'Custom Phone Model', border: OutlineInputBorder(), isDense: true)),
                    ],
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
                            onPressed: busy
                                ? null
                                : () async {
                                    final phoneName = resolvePhone();
                                    if (phoneName.isEmpty) return;
                                    setS(() => busy = true);
                                    try {
                                      await doc.reference.update({'reviewPhone': phoneName, 'reviewPhoneStatus': 'success', 'reviewPhoneAt': nowFormatted()});
                                      if (ctx.mounted) Navigator.pop(ctx);
                                    } finally {
                                      setS(() => busy = false);
                                    }
                                  },
                            child: const Text('✅ Phone Success'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(backgroundColor: kRose, foregroundColor: Colors.white),
                            onPressed: busy
                                ? null
                                : () async {
                                    final phoneName = resolvePhone();
                                    if (phoneName.isEmpty) return;
                                    setS(() => busy = true);
                                    try {
                                      await doc.reference.update({'reviewPhone': phoneName, 'reviewPhoneStatus': 'fail', 'reviewPhoneAt': nowFormatted()});
                                      if (ctx.mounted) Navigator.pop(ctx);
                                    } finally {
                                      setS(() => busy = false);
                                    }
                                  },
                            child: const Text('❌ Phone Fail'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _copyRow({required String label, required String display, required bool copied, required VoidCallback onCopy}) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(color: kBgDark, borderRadius: BorderRadius.circular(10), border: Border.all(color: kBorderBlue)),
        child: Row(
          children: [
            Expanded(child: Text('$label: $display', style: const TextStyle(fontSize: 12.5, fontFamily: 'monospace', fontWeight: FontWeight.w700), overflow: TextOverflow.ellipsis)),
            ElevatedButton.icon(
              style: ElevatedButton.styleFrom(backgroundColor: copied ? kEmerald : kSky.withValues(alpha: 0.2), foregroundColor: Colors.white, minimumSize: const Size(82, 36), padding: const EdgeInsets.symmetric(horizontal: 10)),
              onPressed: onCopy,
              icon: Icon(copied ? Icons.check_circle : Icons.copy, size: 16),
              label: Text(copied ? 'Copied' : 'Copy', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
            ),
          ],
        ),
      );

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 6),
          child: TextField(
            onChanged: (v) => setState(() => _search = v.trim().toLowerCase()),
            decoration: InputDecoration(
              prefixIcon: const Icon(Icons.search, size: 18),
              hintText: 'Search user, email, phone model...',
              filled: true,
              fillColor: kCardDark,
              isDense: true,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: kBorderBlue)),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Row(
            children: ['Pending', 'Approved', 'Rejected'].map((st) {
              return Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 3),
                  child: ChoiceChip(
                    label: Center(child: Text(st, style: const TextStyle(fontSize: 12))),
                    selected: _status == st,
                    selectedColor: kEmerald.withValues(alpha: 0.35),
                    onSelected: (_) => setState(() {
                      _status = st;
                      if (st != 'Approved') {
                        _approvedFilter = 'all';
                        _mobileFilter = 'all';
                      }
                    }),
                  ),
                ),
              );
            }).toList(),
          ),
        ),
        if (_status == 'Approved')
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 6, 12, 0),
            child: Wrap(
              spacing: 6,
              children: [
                ChoiceChip(label: const Text('All', style: TextStyle(fontSize: 11)), selected: _approvedFilter == 'all', onSelected: (_) => setState(() { _approvedFilter = 'all'; _mobileFilter = 'all'; })),
                ChoiceChip(label: const Text('📱 Mobile', style: TextStyle(fontSize: 11)), selected: _approvedFilter == 'mobile', onSelected: (_) => setState(() => _approvedFilter = 'mobile')),
                ChoiceChip(label: const Text('💻 Web', style: TextStyle(fontSize: 11)), selected: _approvedFilter == 'web', onSelected: (_) => setState(() { _approvedFilter = 'web'; _mobileFilter = 'all'; })),
              ],
            ),
          ),
        if (_status == 'Approved' && _approvedFilter == 'mobile')
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 4, 12, 0),
            child: Wrap(
              spacing: 6,
              children: [
                ChoiceChip(label: const Text('All Mobile', style: TextStyle(fontSize: 11)), selected: _mobileFilter == 'all', onSelected: (_) => setState(() => _mobileFilter = 'all')),
                ChoiceChip(label: const Text('✅ Success', style: TextStyle(fontSize: 11)), selected: _mobileFilter == 'success', selectedColor: kEmerald.withValues(alpha: 0.35), onSelected: (_) => setState(() => _mobileFilter = 'success')),
                ChoiceChip(label: const Text('❌ Fail', style: TextStyle(fontSize: 11)), selected: _mobileFilter == 'fail', selectedColor: kRose.withValues(alpha: 0.35), onSelected: (_) => setState(() => _mobileFilter = 'fail')),
              ],
            ),
          ),
        const SizedBox(height: 6),
        Expanded(
          child: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
            stream: FirebaseFirestore.instance.collection('submissions').where('status', isEqualTo: _status).snapshots(),
            builder: (ctx, snap) {
              final raw = snap.data?.docs ?? [];
              final list = raw.where((d) {
                final s = d.data();
                final hasPhone = (s['reviewPhone'] ?? '').toString().isNotEmpty;
                if (_status == 'Approved' && _approvedFilter == 'mobile') {
                  if (!hasPhone) return false;
                  if (_mobileFilter == 'fail' && s['reviewPhoneStatus'] != 'fail') return false;
                  if (_mobileFilter == 'success' && s['reviewPhoneStatus'] == 'fail') return false;
                }
                if (_status == 'Approved' && _approvedFilter == 'web' && hasPhone) return false;
                if (_search.isNotEmpty) {
                  final blob = '${s['userName']} ${s['submittedEmail']} ${s['reviewPhone']} ${s['taskTitle']}'.toLowerCase();
                  if (!blob.contains(_search)) return false;
                }
                return true;
              }).toList()
                ..sort((a, b) => sortCreatedDesc(a.data(), b.data()));

              if (list.isEmpty) return Center(child: Text('No $_status submissions.', style: const TextStyle(color: Colors.white54)));
              return ListView.builder(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                itemCount: list.length,
                itemBuilder: (ctx, i) {
                  final d = list[i];
                  final s = d.data();
                  final phone = (s['reviewPhone'] ?? '').toString();
                  final isFail = s['reviewPhoneStatus'] == 'fail';
                  return Card(
                    color: kCardDark,
                    margin: const EdgeInsets.only(bottom: 8),
                    child: ListTile(
                      title: Text('${s['userName']} • ${maskEmail(s['submittedEmail']?.toString())}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                      subtitle: Text(
                        '${s['taskTitle']} • ${phone.isNotEmpty ? "${isFail ? "❌" : "✅"} $phone" : "Web"}',
                        style: TextStyle(fontSize: 11.5, color: isFail ? kRose : kSky),
                      ),
                      trailing: Text(fmtINR((s['creditedAmount'] ?? s['amount'] ?? 0) as num), style: const TextStyle(fontWeight: FontWeight.w900, color: kEmerald)),
                      onTap: () => _openReviewSheet(d),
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

// ===== 3. PAYOUTS (Pending / Paid / Rejected + Double-Tap Guard) =====
class _AdminPayoutsTab extends StatefulWidget {
  const _AdminPayoutsTab();

  @override
  State<_AdminPayoutsTab> createState() => _AdminPayoutsTabState();
}

class _AdminPayoutsTabState extends State<_AdminPayoutsTab> {
  String _status = 'Pending';
  String? _busyId;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(12),
          child: Row(
            children: ['Pending', 'Paid', 'Rejected'].map((st) {
              return Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 3),
                  child: ChoiceChip(label: Center(child: Text(st)), selected: _status == st, selectedColor: kEmerald.withValues(alpha: 0.35), onSelected: (_) => setState(() => _status = st)),
                ),
              );
            }).toList(),
          ),
        ),
        Expanded(
          child: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
            stream: FirebaseFirestore.instance.collection('withdrawals').where('status', isEqualTo: _status).snapshots(),
            builder: (ctx, snap) {
              final list = (snap.data?.docs ?? []).toList()..sort((a, b) => sortCreatedDesc(a.data(), b.data()));
              if (list.isEmpty) return Center(child: Text('No $_status payouts!', style: const TextStyle(color: Colors.white54)));
              return ListView.builder(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                itemCount: list.length,
                itemBuilder: (ctx, i) {
                  final d = list[i];
                  final w = d.data();
                  final amt = (w['amount'] ?? 0) as num;
                  final busy = _busyId == d.id;
                  return Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(color: kCardDark, borderRadius: BorderRadius.circular(14), border: Border.all(color: kBorderBlue)),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('${w['userName']} • ${fmtINR(amt)}', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15)),
                        Text('${w['method']} — ${w['destination']}', style: const TextStyle(fontSize: 12, color: kSky)),
                        Text('${w['requestedAt'] ?? ''}', style: const TextStyle(fontSize: 11, color: Colors.white54)),
                        if (_status == 'Pending') ...[
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              Expanded(
                                child: ElevatedButton(
                                  style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
                                  onPressed: busy
                                      ? null
                                      : () async {
                                          setState(() => _busyId = d.id);
                                          try {
                                            await d.reference.update({'status': 'Paid', 'updatedAt': FieldValue.serverTimestamp()});
                                          } finally {
                                            if (mounted) setState(() => _busyId = null);
                                          }
                                        },
                                  child: const Text('Mark Paid'),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: ElevatedButton(
                                  style: ElevatedButton.styleFrom(backgroundColor: kRose, foregroundColor: Colors.white),
                                  onPressed: busy
                                      ? null
                                      : () async {
                                          setState(() => _busyId = d.id);
                                          try {
                                            final uRef = FirebaseFirestore.instance.collection('users').doc(w['userId']);
                                            await FirebaseFirestore.instance.runTransaction((tx) async {
                                              final cur = await tx.get(d.reference);
                                              if (cur.data()?['status'] != 'Pending') throw Exception('Already processed!');
                                              tx.update(d.reference, {'status': 'Rejected', 'updatedAt': FieldValue.serverTimestamp()});
                                              tx.update(uRef, {'balance': FieldValue.increment(amt)});
                                            });
                                          } catch (e) {
                                            if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text('Error: $e')));
                                          } finally {
                                            if (mounted) setState(() => _busyId = null);
                                          }
                                        },
                                  child: const Text('Reject & Refund'),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ],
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

// ===== 4. USERS (Search + Warn + Suspend/Activate) =====
class _AdminUsersTab extends StatefulWidget {
  const _AdminUsersTab();

  @override
  State<_AdminUsersTab> createState() => _AdminUsersTabState();
}

class _AdminUsersTabState extends State<_AdminUsersTab> {
  String _search = '';

  void _openWarnDialog(DocumentSnapshot<Map<String, dynamic>> d, String name) {
    final ctrl = TextEditingController(text: (d.data()?['adminWarning'] ?? '').toString());
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: kCardDark,
        title: Text('Warn $name'),
        content: TextField(controller: ctrl, maxLines: 3, decoration: const InputDecoration(hintText: 'Enter warning message...', border: OutlineInputBorder())),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: kAmber, foregroundColor: Colors.black),
            onPressed: () async {
              await d.reference.update({'adminWarning': ctrl.text.trim(), 'adminWarningDismissed': false, 'updatedAt': FieldValue.serverTimestamp()});
              if (ctx.mounted) Navigator.pop(ctx);
            },
            child: const Text('Send Warning', style: TextStyle(fontWeight: FontWeight.w800)),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(12),
          child: TextField(
            onChanged: (v) => setState(() => _search = v.trim().toLowerCase()),
            decoration: InputDecoration(
              prefixIcon: const Icon(Icons.search, size: 18),
              hintText: 'Search name, email or phone...',
              filled: true,
              fillColor: kCardDark,
              isDense: true,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: kBorderBlue)),
            ),
          ),
        ),
        Expanded(
          child: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
            stream: FirebaseFirestore.instance.collection('users').limit(200).snapshots(),
            builder: (ctx, snap) {
              final list = (snap.data?.docs ?? []).where((d) {
                if (_search.isEmpty) return true;
                final u = d.data();
                return '${u['name']} ${u['email']} ${u['phone']}'.toLowerCase().contains(_search);
              }).toList();
              if (list.isEmpty) return const Center(child: Text('No users found.', style: TextStyle(color: Colors.white54)));
              return ListView.builder(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                itemCount: list.length,
                itemBuilder: (ctx, i) {
                  final d = list[i];
                  final u = d.data();
                  final suspended = u['status'] == 'suspended';
                  final name = (u['name'] ?? 'Member').toString();
                  return Card(
                    color: kCardDark,
                    margin: const EdgeInsets.only(bottom: 8),
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(child: Text(name, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14))),
                              Text(fmtINR((u['balance'] ?? 0) as num), style: const TextStyle(fontWeight: FontWeight.w900, color: kEmerald)),
                            ],
                          ),
                          Text('${u['email'] ?? ''} • ${u['phone'] ?? 'No phone'}', style: const TextStyle(fontSize: 11.5, color: kSky)),
                          const SizedBox(height: 8),
                          Row(
                            children: [
                              ElevatedButton(
                                style: ElevatedButton.styleFrom(backgroundColor: kAmber, foregroundColor: Colors.black, minimumSize: const Size(0, 34)),
                                onPressed: () => _openWarnDialog(d, name),
                                child: const Text('Warn', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                              ),
                              const SizedBox(width: 8),
                              ElevatedButton(
                                style: ElevatedButton.styleFrom(backgroundColor: suspended ? kEmerald : kRose, foregroundColor: Colors.white, minimumSize: const Size(0, 34)),
                                onPressed: () => d.reference.update({
                                  'status': suspended ? 'active' : 'suspended',
                                  'suspendedAt': suspended ? '' : nowFormatted(),
                                  'updatedAt': FieldValue.serverTimestamp(),
                                }),
                                child: Text(suspended ? 'Activate' : 'Suspend', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                              ),
                            ],
                          ),
                        ],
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

// ===== 5. TICKETS / COMPLAINTS (Fixed TextEditingController leak!) =====
class _AdminTicketsTab extends StatefulWidget {
  const _AdminTicketsTab();

  @override
  State<_AdminTicketsTab> createState() => _AdminTicketsTabState();
}

class _AdminTicketsTabState extends State<_AdminTicketsTab> {
  final Map<String, TextEditingController> _controllers = {};

  TextEditingController _ctrlFor(String id) => _controllers.putIfAbsent(id, () => TextEditingController());

  @override
  void dispose() {
    for (final c in _controllers.values) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance.collection('complaints').where('status', isEqualTo: 'Open').snapshots(),
      builder: (ctx, snap) {
        final docs = snap.data?.docs ?? [];
        if (docs.isEmpty) return const Center(child: Text('No open complaints!', style: TextStyle(color: Colors.white54)));
        return ListView.builder(
          padding: const EdgeInsets.all(12),
          itemCount: docs.length,
          itemBuilder: (ctx, i) {
            final d = docs[i];
            final c = d.data();
            final ctrl = _ctrlFor(d.id);
            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: kCardDark, borderRadius: BorderRadius.circular(14), border: Border.all(color: kBorderBlue)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('${c['userName']} • ${c['subject']}', style: const TextStyle(fontWeight: FontWeight.w800)),
                  const SizedBox(height: 4),
                  Text((c['message'] ?? '').toString(), style: const TextStyle(fontSize: 12, color: Colors.white70)),
                  const SizedBox(height: 8),
                  TextField(controller: ctrl, decoration: const InputDecoration(hintText: 'Write admin reply...', border: OutlineInputBorder(), isDense: true)),
                  const SizedBox(height: 8),
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: kEmerald, foregroundColor: Colors.white),
                    onPressed: () async {
                      final reply = ctrl.text.trim().isEmpty ? 'Resolved by Admin.' : ctrl.text.trim();
                      await d.reference.update({'status': 'Resolved', 'reply': reply});
                      ctrl.clear();
                    },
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
}
