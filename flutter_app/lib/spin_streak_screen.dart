import 'dart:convert';
import 'dart:math';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

const Color kSpinDarkBg = Color(0xFF071124);
const Color kSpinCardBg = Color(0xFF0E1B38);
const Color kAccentEmerald = Color(0xFF10B981);
const Color kAccentAmber = Color(0xFFF59E0B);
const Color kAccentSky = Color(0xFF0EA5E9);
const Color kAccentIndigo = Color(0xFF6366F1);

const String kDefaultGatewayUrl = 'https://onlineearning-portal.onrender.com';

class _WheelSegment {
  final String label;
  final int amount;
  final Color color;
  const _WheelSegment(this.label, this.amount, this.color);
}

const List<_WheelSegment> kWheelSegments = [
  _WheelSegment('₹5', 5, Color(0xFF0EA5E9)),
  _WheelSegment('₹10', 10, Color(0xFF8B5CF6)),
  _WheelSegment('₹8', 8, Color(0xFF10B981)),
  _WheelSegment('₹15', 15, Color(0xFFF59E0B)),
  _WheelSegment('₹12', 12, Color(0xFFEC4899)),
  _WheelSegment('₹20', 20, Color(0xFFEF4444)),
  _WheelSegment('₹7', 7, Color(0xFF14B8A6)),
  _WheelSegment('₹25', 25, Color(0xFF6366F1)),
];

/// ============================================================================
/// 30-DAY ACTIVITY STREAK SCREEN (Primary Daily Experience + Milestones)
/// ============================================================================
class DailyStreakScreen extends StatefulWidget {
  final String uid;
  final VoidCallback? onOpenSpecialLegacy;
  const DailyStreakScreen({super.key, required this.uid, this.onOpenSpecialLegacy});

  @override
  State<DailyStreakScreen> createState() => _DailyStreakScreenState();
}

class _DailyStreakScreenState extends State<DailyStreakScreen> {
  int _currentStreak = 0;
  int _longestStreak = 0;
  String _lastCheckInDate = '';
  List<String> _checkedDates = [];
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _loadStreak();
  }

  String _todayKey() {
    final n = DateTime.now();
    return '${n.year}-${n.month.toString().padLeft(2, '0')}-${n.day.toString().padLeft(2, '0')}';
  }

  Future<void> _loadStreak() async {
    try {
      final snap = await FirebaseFirestore.instance
          .collection('users')
          .doc(widget.uid)
          .collection('private')
          .doc('activityStreak')
          .get();
      if (snap.exists && mounted) {
        final d = snap.data()!;
        setState(() {
          _currentStreak = (d['currentStreak'] ?? 0) is num ? (d['currentStreak'] as num).toInt() : 0;
          _longestStreak = (d['longestStreak'] ?? 0) is num ? (d['longestStreak'] as num).toInt() : 0;
          _lastCheckInDate = (d['lastCheckInDate'] ?? '').toString();
          _checkedDates = d['checkedDates'] is List ? List<String>.from(d['checkedDates']) : [];
        });
      }
    } catch (_) {}
  }

  Future<void> _checkInToday() async {
    final today = _todayKey();
    if (_busy || _checkedDates.contains(today)) return;
    setState(() => _busy = true);
    try {
      final now = DateTime.now();
      final yest = now.subtract(const Duration(days: 1));
      final yestKey =
          '${yest.year}-${yest.month.toString().padLeft(2, '0')}-${yest.day.toString().padLeft(2, '0')}';
      final nextCur = _lastCheckInDate == yestKey ? min(30, _currentStreak + 1) : 1;
      final nextLongest = max(_longestStreak, nextCur);
      final nextDates = [..._checkedDates, today];
      if (nextDates.length > 60) nextDates.removeRange(0, nextDates.length - 60);

      await FirebaseFirestore.instance
          .collection('users')
          .doc(widget.uid)
          .collection('private')
          .doc('activityStreak')
          .set({
        'currentStreak': nextCur,
        'longestStreak': nextLongest,
        'lastCheckInDate': today,
        'checkedDates': nextDates,
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));

      http
          .post(
            Uri.parse('$kDefaultGatewayUrl/api/streak/checkin'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'uid': widget.uid, 'dateKey': today}),
          )
          .catchError((_) => http.Response('', 500));

      if (mounted) {
        setState(() {
          _currentStreak = nextCur;
          _longestStreak = nextLongest;
          _lastCheckInDate = today;
          _checkedDates = nextDates;
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Day $nextCur / 30 Check-In Completed!')),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final checkedToday = _checkedDates.contains(_todayKey());
    final pct = (_currentStreak / 30.0).clamp(0.0, 1.0);
    return Scaffold(
      backgroundColor: const Color(0xFFF3F6F4),
      appBar: AppBar(
        title: const Text('30-Day Activity Streak'),
        actions: [
          if (widget.onOpenSpecialLegacy != null)
            TextButton(
              onPressed: widget.onOpenSpecialLegacy,
              child: const Text('100-Box Desk', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800)),
            ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              gradient: const LinearGradient(colors: [Color(0xFF0F172A), Color(0xFF1E1B4B)]),
              borderRadius: BorderRadius.circular(20),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('FLEXIBLE 30-DAY STREAK CHALLENGE',
                    style: TextStyle(color: kAccentAmber, fontSize: 10.5, fontWeight: FontWeight.w900)),
                const SizedBox(height: 6),
                Text('$_currentStreak / 30 Days Active',
                    style: const TextStyle(color: Colors.white, fontSize: 26, fontWeight: FontWeight.w900)),
                const SizedBox(height: 4),
                Text('Longest Streak: $_longestStreak Days • Zero harsh lockouts',
                    style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 12)),
                const SizedBox(height: 12),
                ClipRRect(
                  borderRadius: BorderRadius.circular(8),
                  child: LinearProgressIndicator(
                    value: pct,
                    minHeight: 10,
                    backgroundColor: Colors.white12,
                    color: kAccentAmber,
                  ),
                ),
                const SizedBox(height: 14),
                SizedBox(
                  width: double.infinity,
                  height: 48,
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: checkedToday ? kAccentEmerald : kAccentAmber,
                      foregroundColor: checkedToday ? Colors.white : Colors.black,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    onPressed: checkedToday || _busy ? null : _checkInToday,
                    icon: Icon(checkedToday ? Icons.check_circle : Icons.local_fire_department),
                    label: Text(
                      checkedToday
                          ? 'Checked In Today ✅'
                          : _busy
                              ? 'Recording Check-In...'
                              : 'Complete Today\'s Check-In',
                      style: const TextStyle(fontWeight: FontWeight.w900),
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(18)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('30-Day Activity Board', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 14.5)),
                const SizedBox(height: 10),
                GridView.builder(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: 6,
                    crossAxisSpacing: 6,
                    mainAxisSpacing: 6,
                    childAspectRatio: 1.0,
                  ),
                  itemCount: 30,
                  itemBuilder: (ctx, idx) {
                    final day = idx + 1;
                    final done = day <= _currentStreak;
                    final milestone = day == 7 || day == 14 || day == 21 || day == 30;
                    return Container(
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: done ? const Color(0xFFDCFCE7) : const Color(0xFFF3F4F6),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(
                          color: done ? kAccentEmerald : milestone ? kAccentAmber : Colors.transparent,
                        ),
                      ),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Text(milestone ? '🏆' : 'D$day',
                              style: TextStyle(
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w900,
                                  color: done ? const Color(0xFF14532D) : Colors.black87)),
                          if (milestone) Text('$day', style: const TextStyle(fontSize: 9, color: Colors.black54)),
                        ],
                      ),
                    );
                  },
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// ============================================================================
/// SPIN & WIN SCREEN (3 Free + 1/Valid Refer -> 20 Valid Referrals for ₹100)
/// ============================================================================
class SpinAndWinScreen extends StatefulWidget {
  final String uid;
  final String userName;
  final String userEmail;
  const SpinAndWinScreen({
    super.key,
    required this.uid,
    required this.userName,
    required this.userEmail,
  });

  @override
  State<SpinAndWinScreen> createState() => _SpinAndWinScreenState();
}

class _SpinAndWinScreenState extends State<SpinAndWinScreen> {
  double _turns = 0;
  bool _spinning = false;
  int _spinsUsed = 0;
  double _pendingBalance = 0;
  String _reviewState = 'CLEAN';
  List<String> _flagReasons = [];
  String? _lastWin;
  bool _consentAccepted = false;

  @override
  void initState() {
    super.initState();
    _loadLocalCache();
  }

  Future<String> _deviceTag() async {
    final prefs = await SharedPreferences.getInstance();
    var id = prefs.getString('oe_dev_tag_v1');
    if (id == null || id.isEmpty) {
      id = 'AND-${100000 + Random.secure().nextInt(899999)}';
      await prefs.setString('oe_dev_tag_v1', id);
    }
    return id;
  }

  Future<void> _loadLocalCache() async {
    final prefs = await SharedPreferences.getInstance();
    if (!mounted) return;
    setState(() {
      _spinsUsed = prefs.getInt('oe_spin_used_${widget.uid}') ?? 0;
      _pendingBalance = prefs.getDouble('oe_spin_pool_${widget.uid}') ?? 0;
    });
  }

  Future<void> _saveLocalCache(int used, double pool) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt('oe_spin_used_${widget.uid}', used);
    await prefs.setDouble('oe_spin_pool_${widget.uid}', pool);
  }

  Future<void> _syncServer(int validReferrals) async {
    try {
      final dev = await _deviceTag();
      final res = await http
          .post(
            Uri.parse('$kDefaultGatewayUrl/api/spin/status'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'uid': widget.uid,
              'validReferrals': validReferrals,
              'deviceId': dev,
              'biometricConsentAccepted': _consentAccepted,
            }),
          )
          .timeout(const Duration(seconds: 6));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        final sum = data['summary'];
        if (sum != null && mounted) {
          setState(() {
            _spinsUsed = (sum['spinsUsed'] ?? _spinsUsed) is num ? (sum['spinsUsed'] as num).toInt() : _spinsUsed;
            _pendingBalance = (sum['pendingSpinBalance'] ?? _pendingBalance) is num
                ? (sum['pendingSpinBalance'] as num).toDouble()
                : _pendingBalance;
            _reviewState = (sum['reviewState'] ?? 'CLEAN').toString();
            _flagReasons = sum['flagReasons'] is List ? List<String>.from(sum['flagReasons']) : [];
          });
          await _saveLocalCache(_spinsUsed, _pendingBalance);
        }
      }
    } catch (_) {}
  }

  Future<void> _spinNow(int validReferrals) async {
    final totalSpins = 3 + validReferrals;
    final rem = max(0, totalSpins - _spinsUsed);
    if (_spinning || rem <= 0) return;
    setState(() {
      _spinning = true;
      _lastWin = null;
    });

    int segIdx = Random.secure().nextInt(kWheelSegments.length);
    int nextUsed = _spinsUsed + 1;
    double nextPool = _pendingBalance + kWheelSegments[segIdx].amount;

    try {
      final dev = await _deviceTag();
      final res = await http
          .post(
            Uri.parse('$kDefaultGatewayUrl/api/spin/play'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'uid': widget.uid,
              'validReferrals': validReferrals,
              'deviceId': dev,
              'biometricConsentAccepted': _consentAccepted,
            }),
          )
          .timeout(const Duration(seconds: 6));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        final sr = data['spinResult'];
        final sum = data['summary'];
        if (sr != null && sum != null) {
          segIdx = sr['segmentIndex'] is num ? (sr['segmentIndex'] as num).toInt() : segIdx;
          nextUsed = sum['spinsUsed'] is num ? (sum['spinsUsed'] as num).toInt() : nextUsed;
          nextPool = sum['pendingSpinBalance'] is num
              ? (sum['pendingSpinBalance'] as num).toDouble()
              : nextPool;
        }
      }
    } catch (_) {}

    final targetFraction = (kWheelSegments.length - segIdx) / kWheelSegments.length;
    setState(() => _turns += 4 + targetFraction);

    await Future.delayed(const Duration(milliseconds: 2200));
    if (!mounted) return;
    await _saveLocalCache(nextUsed, nextPool);
    setState(() {
      _spinsUsed = nextUsed;
      _pendingBalance = nextPool;
      _spinning = false;
      _lastWin = 'Won ${kWheelSegments[segIdx].label}! Added to Pending Spin Pool.';
    });
  }

  Future<void> _collect100(int validReferrals) async {
    if (validReferrals < 20 || _pendingBalance < 100 || _reviewState == 'HOLD_PENDING_APPEAL') return;
    try {
      final dev = await _deviceTag();
      await http
          .post(
            Uri.parse('$kDefaultGatewayUrl/api/spin/collect'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'uid': widget.uid, 'validReferrals': validReferrals, 'deviceId': dev}),
          )
          .catchError((_) => http.Response('', 500));

      final id = 'SPIN-${DateTime.now().millisecondsSinceEpoch}';
      await FirebaseFirestore.instance.collection('bonusClaims').doc(id).set({
        'userId': widget.uid,
        'userName': widget.userName,
        'userEmail': widget.userEmail,
        'type': 'spin_collect',
        'amount': 100,
        'note': 'Spin & Win ₹100 Threshold Collection ($validReferrals Valid Referrals)',
        'status': 'Pending',
        'createdAt': DateTime.now().toString().substring(0, 16),
        'createdAtServer': FieldValue.serverTimestamp(),
      });
      await _saveLocalCache(_spinsUsed, max(0, _pendingBalance - 100));
      if (mounted) {
        setState(() => _pendingBalance = max(0, _pendingBalance - 100));
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('₹100 Spin Reward Collection submitted to Wallet Desk ✅')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Collect error: $e')));
      }
    }
  }

  void _openAppealDialog() {
    final ctrl = TextEditingController();
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Submit Fairness Appeal', style: TextStyle(fontWeight: FontWeight.w900)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Shared Wi-Fi or device alerts alone never permanently block users. Describe why your account is genuine:',
              style: TextStyle(fontSize: 12),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: ctrl,
              maxLines: 3,
              decoration: const InputDecoration(
                border: OutlineInputBorder(),
                hintText: 'e.g. Using college hostel Wi-Fi, single personal account...',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          ElevatedButton(
            onPressed: () async {
              if (ctrl.text.trim().length < 8) return;
              final dev = await _deviceTag();
              await http
                  .post(
                    Uri.parse('$kDefaultGatewayUrl/api/spin/appeal'),
                    headers: {'Content-Type': 'application/json'},
                    body: jsonEncode({
                      'uid': widget.uid,
                      'reason': ctrl.text.trim(),
                      'contactHint': widget.userEmail,
                      'deviceId': dev,
                    }),
                  )
                  .catchError((_) => http.Response('', 500));
              if (ctx.mounted) Navigator.pop(ctx);
              if (mounted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(content: Text('Fairness appeal submitted for Admin review!')),
                );
              }
            },
            child: const Text('Submit Appeal'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance
          .collection('referrals')
          .where('referrerId', isEqualTo: widget.uid)
          .snapshots(),
      builder: (context, refSnap) {
        final validRefs = (refSnap.data?.docs ?? [])
            .where((d) => (d.data()['bonusStatus'] ?? '').toString() == 'Credited')
            .length;
        final totalSpins = 3 + validRefs;
        final remSpins = max(0, totalSpins - _spinsUsed);
        final eligible = validRefs >= 20 && _pendingBalance >= 100 && _reviewState != 'HOLD_PENDING_APPEAL';

        return Scaffold(
          backgroundColor: kSpinDarkBg,
          appBar: AppBar(
            backgroundColor: const Color(0xFF0A1428),
            foregroundColor: Colors.white,
            title: const Text('Spin & Win Rewards', style: TextStyle(fontWeight: FontWeight.w800)),
            actions: [
              IconButton(
                tooltip: 'Sync Server Status',
                onPressed: () => _syncServer(validRefs),
                icon: const Icon(Icons.refresh),
              ),
            ],
          ),
          body: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              // Eligibility & Rules Card BEFORE Spinning
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: kSpinCardBg,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: kAccentIndigo.withValues(alpha: 0.45)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('RULES & ELIGIBILITY BEFORE SPINNING',
                        style: TextStyle(color: kAccentAmber, fontSize: 10.5, fontWeight: FontWeight.w900)),
                    const SizedBox(height: 6),
                    Text(
                      '• 3 Free Spins + 1 Extra Spin per Valid Referral (You have $totalSpins total, $remSpins left).\n'
                      '• Spin winnings stay safely in Pending Spin Pool until you reach ₹100 + 20 Valid Referrals ($validRefs/20).\n'
                      '• Fair-play server checks never hard-ban on IP/device alone; Appeal option is always open.',
                      style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 12, height: 1.45),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              if (_reviewState != 'CLEAN') ...[
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFF451A03),
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: kAccentAmber),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Notice ($_reviewState): ${_flagReasons.join(', ')}',
                          style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700)),
                      const SizedBox(height: 6),
                      TextButton(
                        onPressed: _openAppealDialog,
                        child: const Text('Submit False-Positive Appeal →',
                            style: TextStyle(color: kAccentAmber, fontWeight: FontWeight.w900)),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
              ],

              // Animated Wheel Card
              Container(
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: kSpinCardBg,
                  borderRadius: BorderRadius.circular(22),
                  border: Border.all(color: kAccentSky.withValues(alpha: 0.4)),
                ),
                child: Column(
                  children: [
                    const Icon(Icons.arrow_drop_down, color: kAccentAmber, size: 36),
                    AnimatedRotation(
                      turns: _turns,
                      duration: const Duration(milliseconds: 2100),
                      curve: Curves.easeOutCubic,
                      child: Container(
                        width: 210,
                        height: 210,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          gradient: const SweepGradient(
                            colors: [
                              Color(0xFF0EA5E9),
                              Color(0xFF8B5CF6),
                              Color(0xFF10B981),
                              Color(0xFFF59E0B),
                              Color(0xFFEC4899),
                              Color(0xFFEF4444),
                              Color(0xFF14B8A6),
                              Color(0xFF6366F1),
                            ],
                          ),
                          border: Border.all(color: kAccentAmber, width: 5),
                          boxShadow: [BoxShadow(color: kAccentSky.withValues(alpha: 0.35), blurRadius: 24)],
                        ),
                        child: Center(
                          child: Container(
                            width: 68,
                            height: 68,
                            decoration: BoxDecoration(
                              color: kSpinDarkBg,
                              shape: BoxShape.circle,
                              border: Border.all(color: kAccentAmber, width: 3),
                            ),
                            child: const Icon(Icons.card_giftcard, color: kAccentAmber, size: 30),
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 14),
                    if (_lastWin != null)
                      Container(
                        margin: const EdgeInsets.only(bottom: 12),
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: kAccentEmerald.withValues(alpha: 0.2),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: kAccentEmerald),
                        ),
                        child: Text(_lastWin!,
                            style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 12.5)),
                      ),
                    SizedBox(
                      width: double.infinity,
                      height: 48,
                      child: ElevatedButton(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: remSpins > 0 ? kAccentAmber : Colors.grey,
                          foregroundColor: Colors.black,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                        ),
                        onPressed: _spinning || remSpins == 0 ? null : () => _spinNow(validRefs),
                        child: Text(
                          _spinning
                              ? 'Spinning...'
                              : remSpins > 0
                                  ? 'SPIN NOW ($remSpins Left)'
                                  : 'No Spins Left — Invite Friends',
                          style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // Pending Pool & 20 Referral Progress Card
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: kSpinCardBg,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: kAccentEmerald.withValues(alpha: 0.4)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text('Pending Spin Rewards', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800)),
                        Text('₹${_pendingBalance.toStringAsFixed(0)} / ₹100',
                            style: const TextStyle(color: kAccentEmerald, fontWeight: FontWeight.w900)),
                      ],
                    ),
                    const SizedBox(height: 6),
                    LinearProgressIndicator(value: (_pendingBalance / 100.0).clamp(0, 1), color: kAccentEmerald, backgroundColor: Colors.white12),
                    const SizedBox(height: 12),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text('Valid Referrals Progress', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800)),
                        Text('$validRefs / 20 Verified', style: const TextStyle(color: kAccentAmber, fontWeight: FontWeight.w900)),
                      ],
                    ),
                    const SizedBox(height: 6),
                    LinearProgressIndicator(value: (validRefs / 20.0).clamp(0, 1), color: kAccentAmber, backgroundColor: Colors.white12),
                    const SizedBox(height: 14),
                    ElevatedButton(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: eligible ? kAccentEmerald : Colors.white12,
                        foregroundColor: Colors.white,
                      ),
                      onPressed: eligible ? () => _collect100(validRefs) : null,
                      child: Text(eligible ? 'Collect ₹100 to Wallet Now →' : 'Unlock at ₹100 + 20 Valid Referrals'),
                    ),
                    CheckboxListTile(
                      value: _consentAccepted,
                      onChanged: (v) => setState(() => _consentAccepted = v ?? false),
                      contentPadding: EdgeInsets.zero,
                      title: const Text(
                        'Optional: Consent to fairness anti-abuse check (90-day max retention, appealable anytime)',
                        style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

/// ============================================================================
/// PAYMENTS, RECEIPTS & TOP HELP & SUPPORT SCREEN
/// ============================================================================
class PaymentReceiptsSupportScreen extends StatefulWidget {
  final String uid;
  final String userName;
  final String userEmail;
  final VoidCallback onOpenComplaints;
  const PaymentReceiptsSupportScreen({
    super.key,
    required this.uid,
    required this.userName,
    required this.userEmail,
    required this.onOpenComplaints,
  });

  @override
  State<PaymentReceiptsSupportScreen> createState() => _PaymentReceiptsSupportScreenState();
}

class _PaymentReceiptsSupportScreenState extends State<PaymentReceiptsSupportScreen> {
  String _filter = 'All';

  void _showReceiptDialog(Map<String, dynamic> tx) {
    final orderId = (tx['gatewayOrderId'] ?? tx['id'] ?? '').toString();
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Verified Payment Receipt', style: TextStyle(fontWeight: FontWeight.w900)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Order ID: $orderId', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
            Text('Status: ${(tx['status'] ?? 'Pending')}', style: const TextStyle(fontSize: 12)),
            Text('Amount: ₹${(tx['amount'] ?? 0)}', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
            if ((tx['utrNumber'] ?? '').toString().isNotEmpty)
              Text('UTR: ${tx['utrNumber']}', style: const TextStyle(fontSize: 12)),
            Text('Method: ${tx['method'] ?? 'FamApp UPI'}', style: const TextStyle(fontSize: 12)),
            if ((tx['paymentSignature'] ?? '').toString().isNotEmpty)
              const Padding(
                padding: EdgeInsets.only(top: 6),
                child: Text('🛡️ HMAC Signature Verified', style: TextStyle(color: kAccentEmerald, fontSize: 11.5, fontWeight: FontWeight.w800)),
              ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
          ElevatedButton(
            onPressed: () {
              Navigator.pop(ctx);
              widget.onOpenComplaints();
            },
            child: const Text('Dispute / Help'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF3F6F4),
      appBar: AppBar(title: const Text('Payments, Receipts & Help')),
      body: StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
        stream: FirebaseFirestore.instance
            .collection('users')
            .doc(widget.uid)
            .collection('private')
            .doc('paymentTxns')
            .snapshots(),
        builder: (context, snap) {
          final rawMap = snap.data?.data()?['items'] as Map<String, dynamic>? ?? {};
          final allTx = rawMap.values.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
            ..sort((a, b) => ((b['updatedAtMs'] ?? 0) as num).compareTo((a['updatedAtMs'] ?? 0) as num));

          final filtered = allTx.where((t) {
            final st = (t['status'] ?? 'Pending').toString().toLowerCase();
            if (_filter == 'All') return true;
            if (_filter == 'Paid') return st == 'paid';
            if (_filter == 'Failed') return st == 'failed' || st == 'expired' || st == 'cancelled';
            if (_filter == 'Reversed') return st == 'reversed' || st == 'refunded';
            return st == 'pending';
          }).toList();

          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              // Help & Support near TOP of payment/bill area
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  gradient: const LinearGradient(colors: [Color(0xFF072654), Color(0xFF0C3572)]),
                  borderRadius: BorderRadius.circular(16),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Help & Support · Payment Receipts & Disputes',
                        style: TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 13.5)),
                    const SizedBox(height: 4),
                    const Text('Track Paid, Pending, Failed & Reversed FamPay transactions or file a dispute below.',
                        style: TextStyle(color: Color(0xFFBAE6FD), fontSize: 11.5)),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        ElevatedButton(
                          style: ElevatedButton.styleFrom(backgroundColor: kAccentAmber, foregroundColor: Colors.black),
                          onPressed: widget.onOpenComplaints,
                          child: const Text('Raise Dispute', style: TextStyle(fontWeight: FontWeight.w800)),
                        ),
                        const SizedBox(width: 8),
                        OutlinedButton(
                          style: OutlinedButton.styleFrom(foregroundColor: Colors.white, side: const BorderSide(color: Colors.white54)),
                          onPressed: () => launchUrl(Uri.parse('https://t.me/onlineearningcv'), mode: LaunchMode.externalApplication),
                          child: const Text('Telegram Help'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: ['All', 'Paid', 'Pending', 'Failed', 'Reversed'].map((k) {
                    return Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: ChoiceChip(
                        label: Text(k == 'Reversed' ? 'Reversed / Refunded' : k),
                        selected: _filter == k,
                        onSelected: (_) => setState(() => _filter = k),
                      ),
                    );
                  }).toList(),
                ),
              ),
              const SizedBox(height: 10),
              if (filtered.isEmpty)
                Container(
                  padding: const EdgeInsets.all(24),
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
                  child: const Center(child: Text('No matching FamPay or UPI payment records yet.')),
                )
              else
                ...filtered.map((tx) {
                  final status = (tx['status'] ?? 'Pending').toString();
                  return Card(
                    margin: const EdgeInsets.only(bottom: 10),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    child: ListTile(
                      title: Text('${tx['purposeLabel'] ?? 'Payment'} · ₹${tx['amount'] ?? 0}',
                          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5)),
                      subtitle: Text('ID: ${tx['id']} · Status: $status', style: const TextStyle(fontSize: 11.5)),
                      trailing: TextButton(
                        onPressed: () => _showReceiptDialog(tx),
                        child: const Text('Receipt', style: TextStyle(fontWeight: FontWeight.w900)),
                      ),
                    ),
                  );
                }),
            ],
          );
        },
      ),
    );
  }
}
