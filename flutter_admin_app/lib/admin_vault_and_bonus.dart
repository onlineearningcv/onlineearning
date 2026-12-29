import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';

const String _kVaultDefaultBootPin = '121521';
const String _kVaultPepper = 'OE-ADMIN-VAULT-2026-SEC-V3';

// ----------------------------------------------------------------------------
// Pure Dart FIPS 180-4 SHA-256 (Matches Web Crypto adminCrypto.ts 1:1)
// ----------------------------------------------------------------------------
String sha256HexSync(String input) {
  final bytes = utf8.encode(input);
  final k = <int>[
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  final h = <int>[
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];

  final bitLen = bytes.length * 8;
  final padLen = ((bytes.length + 9 + 63) ~/ 64) * 64;
  final padded = Uint8List(padLen);
  padded.setRange(0, bytes.length, bytes);
  padded[bytes.length] = 0x80;
  final bd = ByteData.sublistView(padded);
  bd.setUint64(padLen - 8, bitLen, Endian.big);

  int rotr(int x, int n) => ((x & 0xffffffff) >>> n) | ((x << (32 - n)) & 0xffffffff);

  final w = List<int>.filled(64, 0);
  for (int offset = 0; offset < padLen; offset += 64) {
    for (int i = 0; i < 16; i++) {
      w[i] = bd.getUint32(offset + i * 4, Endian.big);
    }
    for (int i = 16; i < 64; i++) {
      final s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ ((w[i - 15] & 0xffffffff) >>> 3);
      final s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ ((w[i - 2] & 0xffffffff) >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & 0xffffffff;
    }

    int a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (int i = 0; i < 64; i++) {
      final S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      final ch = (e & f) ^ ((~e & 0xffffffff) & g);
      final temp1 = (hh + S1 + ch + k[i] + w[i]) & 0xffffffff;
      final S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      final maj = (a & b) ^ (a & c) ^ (b & c);
      final temp2 = (S0 + maj) & 0xffffffff;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) & 0xffffffff;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) & 0xffffffff;
    }
    h[0] = (h[0] + a) & 0xffffffff;
    h[1] = (h[1] + b) & 0xffffffff;
    h[2] = (h[2] + c) & 0xffffffff;
    h[3] = (h[3] + d) & 0xffffffff;
    h[4] = (h[4] + e) & 0xffffffff;
    h[5] = (h[5] + f) & 0xffffffff;
    h[6] = (h[6] + g) & 0xffffffff;
    h[7] = (h[7] + hh) & 0xffffffff;
  }

  return h.map((v) => v.toRadixString(16).padLeft(8, '0')).join();
}

Future<bool> loadIs12DigitPinConfigured() async {
  try {
    final snap = await FirebaseFirestore.instance.collection('config').doc('adminSecurity').get();
    final d = snap.data();
    if (d == null) return false;
    return d['is12DigitConfigured'] == true &&
        (d['pinHash'] ?? '').toString().isNotEmpty &&
        (d['pinSalt'] ?? '').toString().isNotEmpty;
  } catch (_) {
    return false;
  }
}

Future<void> saveAdmin12DigitPinCloud(String code12) async {
  final clean = code12.trim();
  if (!RegExp(r'^\d{12}$').hasMatch(clean)) {
    throw Exception('Security code must be exactly 12 digits.');
  }
  final rng = Random.secure();
  final saltBytes = Uint8List.fromList(List<int>.generate(16, (_) => rng.nextInt(256)));
  final pinSalt = base64Encode(saltBytes);
  final pinHash = sha256HexSync('$pinSalt:$_kVaultPepper:$clean');
  await FirebaseFirestore.instance.collection('config').doc('adminSecurity').set({
    'is12DigitConfigured': true,
    'pinSalt': pinSalt,
    'pinHash': pinHash,
    'updatedAtLabel': DateTime.now().toIso8601String(),
    'updatedAt': FieldValue.serverTimestamp(),
  }, SetOptions(merge: true));
}

// ----------------------------------------------------------------------------
// Post-Login Coco-Style Private Access Only Gate (121521 -> 1-Time 12-Digit Setup)
// ----------------------------------------------------------------------------
class AdminVaultPinGateScreen extends StatefulWidget {
  final VoidCallback onUnlocked;
  final VoidCallback? onSignOut;
  const AdminVaultPinGateScreen({super.key, required this.onUnlocked, this.onSignOut});

  @override
  State<AdminVaultPinGateScreen> createState() => _AdminVaultPinGateScreenState();
}

class _AdminVaultPinGateScreenState extends State<AdminVaultPinGateScreen> {
  bool _loading = true;
  bool _is12Configured = false;
  bool _setupPhase = false;
  bool _busy = false;
  String? _error;

  final _pinCtrl = TextEditingController();
  final _pin1Ctrl = TextEditingController();
  final _pin2Ctrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _initState();
  }

  Future<void> _initState() async {
    final configured = await loadIs12DigitPinConfigured();
    if (mounted) {
      setState(() {
        _is12Configured = configured;
        _loading = false;
      });
    }
  }

  @override
  void dispose() {
    _pinCtrl.dispose();
    _pin1Ctrl.dispose();
    _pin2Ctrl.dispose();
    super.dispose();
  }

  Future<void> _verifyUnlock() async {
    final entered = _pinCtrl.text.trim();
    if (entered.isEmpty) {
      setState(() => _error = 'Enter your Admin Access Code.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await Future.delayed(const Duration(milliseconds: 650));
      final snap = await FirebaseFirestore.instance.collection('config').doc('adminSecurity').get();
      final d = snap.data();
      final has12 = d != null &&
          d['is12DigitConfigured'] == true &&
          (d['pinHash'] ?? '').toString().isNotEmpty &&
          (d['pinSalt'] ?? '').toString().isNotEmpty;

      if (!has12) {
        if (entered == _kVaultDefaultBootPin) {
          if (mounted) {
            setState(() {
              _setupPhase = true;
              _pinCtrl.clear();
              _busy = false;
            });
          }
          return;
        } else {
          if (mounted) {
            setState(() {
              _error = 'Galat code! Default initial code 121521 daalein.';
              _busy = false;
            });
          }
          return;
        }
      }

      final salt = d['pinSalt'].toString();
      final storedHash = d['pinHash'].toString();
      final computed = sha256HexSync('$salt:$_kVaultPepper:$entered');
      if (computed == storedHash) {
        widget.onUnlocked();
      } else {
        if (mounted) {
          setState(() {
            _error = 'Galat 12-Digit Security Code! Dobara try karein.';
            _busy = false;
          });
        }
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = 'Verification error: $e';
          _busy = false;
        });
      }
    }
  }

  Future<void> _saveFirst12DigitPin() async {
    final c1 = _pin1Ctrl.text.trim();
    final c2 = _pin2Ctrl.text.trim();
    if (!RegExp(r'^\d{12}$').hasMatch(c1)) {
      setState(() => _error = 'Code bilkul 12 digits (numbers only) ka hona chahiye.');
      return;
    }
    if (c1 != c2) {
      setState(() => _error = 'Dono 12-digit codes match nahi kar rahe.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await saveAdmin12DigitPinCloud(c1);
      widget.onUnlocked();
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = 'Save error: $e';
          _busy = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Scaffold(
        backgroundColor: Color(0xFF070D1A),
        body: Center(child: CircularProgressIndicator(color: Color(0xFF6366F1))),
      );
    }

    return Scaffold(
      backgroundColor: const Color(0xFF070D1A),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Container(
              constraints: const BoxConstraints(maxWidth: 380),
              padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 30),
              decoration: BoxDecoration(
                color: const Color(0xFF131C31),
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: const Color(0xFF22304D)),
                boxShadow: const [BoxShadow(color: Colors.black54, blurRadius: 28)],
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 64,
                    height: 64,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(18),
                      gradient: const LinearGradient(colors: [Color(0xFF6366F1), Color(0xFFA855F7)]),
                      boxShadow: [BoxShadow(color: const Color(0xFF6366F1).withValues(alpha: 0.4), blurRadius: 16)],
                    ),
                    child: const Icon(Icons.lock, color: Colors.white, size: 30),
                  ),
                  const SizedBox(height: 16),
                  Text(
                    _setupPhase ? 'Set 12-Digit Security Code' : 'Private Access Only',
                    style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: Colors.white),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    _setupPhase
                        ? '1-Time Encrypted Vault Setup (12 Digits Required)'
                        : _is12Configured
                            ? 'Enter your 12-digit Admin Security Code'
                            : 'Enter default Admin Code (121521) to unlock & configure',
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 12, color: Color(0xFF94A3B8)),
                  ),
                  const SizedBox(height: 16),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: const Color(0xFF10B981).withValues(alpha: 0.1),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.25)),
                    ),
                    child: const Text(
                      'This is a private admin command desk.\nAuthorized admin only (Salted SHA-256 Encrypted).',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 11.5, color: Color(0xFF6EE7B7), fontWeight: FontWeight.w500),
                    ),
                  ),
                  const SizedBox(height: 18),
                  if (_error != null) ...[
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(10),
                      margin: const EdgeInsets.only(bottom: 14),
                      decoration: BoxDecoration(
                        color: const Color(0xFFEF4444).withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: const Color(0xFFEF4444).withValues(alpha: 0.35)),
                      ),
                      child: Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 12.5, fontWeight: FontWeight.w600)),
                    ),
                  ],
                  if (!_setupPhase) ...[
                    TextField(
                      controller: _pinCtrl,
                      obscureText: true,
                      keyboardType: TextInputType.number,
                      maxLength: 12,
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 17, letterSpacing: 4, fontWeight: FontWeight.w700, color: Colors.white),
                      decoration: InputDecoration(
                        counterText: '',
                        hintText: _is12Configured ? '••••••••••••' : '••••••',
                        hintStyle: const TextStyle(color: Color(0xFF4A5878), letterSpacing: 2),
                        filled: true,
                        fillColor: Colors.white.withValues(alpha: 0.04),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(11), borderSide: const BorderSide(color: Color(0xFF22304D))),
                        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(11), borderSide: const BorderSide(color: Color(0xFF22304D))),
                        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(11), borderSide: const BorderSide(color: Color(0xFF6366F1), width: 1.8)),
                      ),
                    ),
                    const SizedBox(height: 14),
                    SizedBox(
                      width: double.infinity,
                      height: 48,
                      child: ElevatedButton(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFF6366F1),
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11)),
                        ),
                        onPressed: _busy ? null : _verifyUnlock,
                        child: Text(_busy ? 'Verifying...' : 'Unlock', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                      ),
                    ),
                  ] else ...[
                    TextField(
                      controller: _pin1Ctrl,
                      obscureText: true,
                      keyboardType: TextInputType.number,
                      maxLength: 12,
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 16, letterSpacing: 3, fontWeight: FontWeight.w700, color: Colors.white),
                      decoration: InputDecoration(
                        counterText: '${_pin1Ctrl.text.length}/12 digits',
                        hintText: 'Enter 12-Digit Code',
                        filled: true,
                        fillColor: Colors.white.withValues(alpha: 0.04),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(11)),
                      ),
                      onChanged: (_) => setState(() {}),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _pin2Ctrl,
                      obscureText: true,
                      keyboardType: TextInputType.number,
                      maxLength: 12,
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 16, letterSpacing: 3, fontWeight: FontWeight.w700, color: Colors.white),
                      decoration: InputDecoration(
                        counterText: '',
                        hintText: 'Confirm 12-Digit Code',
                        filled: true,
                        fillColor: Colors.white.withValues(alpha: 0.04),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(11)),
                      ),
                    ),
                    const SizedBox(height: 14),
                    SizedBox(
                      width: double.infinity,
                      height: 48,
                      child: ElevatedButton(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFF10B981),
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11)),
                        ),
                        onPressed: _busy ? null : _saveFirst12DigitPin,
                        child: Text(_busy ? 'Encrypting...' : 'Save 12-Digit Code & Enter', style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800)),
                      ),
                    ),
                  ],
                  if (widget.onSignOut != null) ...[
                    const SizedBox(height: 12),
                    TextButton(
                      onPressed: widget.onSignOut,
                      child: const Text('Sign Out Admin Session', style: TextStyle(color: Color(0xFF7E8AA3), fontSize: 12)),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

// ----------------------------------------------------------------------------
// 3-Level Referral Verification Tree Tab (Verify Rs 2 Login Bonus / Reject)
// ----------------------------------------------------------------------------
class AdminReferralTreeTab extends StatefulWidget {
  final List<Map<String, dynamic>> referrals;
  final List<Map<String, dynamic>> users;
  const AdminReferralTreeTab({super.key, required this.referrals, required this.users});

  @override
  State<AdminReferralTreeTab> createState() => _AdminReferralTreeTabState();
}

class _AdminReferralTreeTabState extends State<AdminReferralTreeTab> {
  String _filter = 'All';

  Future<void> _verifyEntry(Map<String, dynamic> entry, bool approve) async {
    final id = (entry['id'] ?? '').toString();
    if (id.isEmpty) return;
    final db = FirebaseFirestore.instance;
    final stamp = DateTime.now().toIso8601String().substring(0, 16).replaceAll('T', ' ');
    final batch = db.batch();
    batch.update(db.collection('referrals').doc(id), {
      'bonusStatus': approve ? 'Credited' : 'Rejected',
      'verifiedAt': stamp,
      'updatedAt': FieldValue.serverTimestamp(),
    });
    final referrerId = (entry['level1Uid'] ?? entry['referrerId'] ?? '').toString();
    final amt = (entry['bonusAmount'] ?? 2) as num;
    if (approve && referrerId.isNotEmpty && amt > 0) {
      batch.update(db.collection('users').doc(referrerId), {
        'balance': FieldValue.increment(amt),
        'totalEarned': FieldValue.increment(amt),
        'activeReferrals': FieldValue.increment(1),
        'updatedAt': FieldValue.serverTimestamp(),
      });
      batch.set(db.collection('bonusClaims').doc('REF-$id'), {
        'userId': referrerId,
        'userName': (entry['name'] ?? 'Member').toString(),
        if ((entry['email'] ?? '').toString().isNotEmpty) 'userEmail': entry['email'].toString(),
        'type': 'referral',
        'amount': amt,
        'note': 'Verified Referral Bonus for ${entry['name'] ?? id}',
        'status': 'Credited',
        'createdAt': stamp,
        'reviewedAt': stamp,
        'createdAtServer': FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(approve ? 'Verified! Rs $amt unlocked for referrer.' : 'Referral rejected.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final userMap = {for (final u in widget.users) (u['id'] ?? '').toString(): u};
    final filtered = widget.referrals.where((r) {
      if (_filter == 'All') return true;
      return (r['bonusStatus'] ?? 'Pending').toString() == _filter;
    }).toList();

    final grouped = <String, List<Map<String, dynamic>>>{};
    for (final r in filtered) {
      final l1 = (r['level1Uid'] ?? r['referrerId'] ?? 'unknown').toString();
      grouped.putIfAbsent(l1, () => []).add(r);
    }

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: ['All', 'Pending', 'Credited', 'Rejected'].map((f) {
              final sel = _filter == f;
              return Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  label: Text(f),
                  selected: sel,
                  selectedColor: const Color(0xFF10B981),
                  onSelected: (_) => setState(() => _filter = f),
                ),
              );
            }).toList(),
          ),
        ),
        const SizedBox(height: 12),
        if (grouped.isEmpty)
          const Padding(
            padding: EdgeInsets.all(24),
            child: Center(child: Text('No referral entries match filter.', style: TextStyle(color: Colors.white60))),
          )
        else
          ...grouped.entries.map((entry) {
            final owner = userMap[entry.key];
            final kids = entry.value;
            return Container(
              margin: const EdgeInsets.only(bottom: 12),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: const Color(0xFF0A1428),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.4)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('ROOT SPONSOR: ${owner?['name'] ?? 'Member'} (${owner?['referralCode'] ?? ''})',
                      style: const TextStyle(color: Color(0xFF34D399), fontWeight: FontWeight.w800, fontSize: 13)),
                  Text('${owner?['email'] ?? ''} • ${owner?['phone'] ?? ''}', style: const TextStyle(color: Colors.white60, fontSize: 11)),
                  const Divider(color: Color(0xFF1E3A5F)),
                  ...kids.map((r1) {
                    final lvl2Kids = widget.referrals
                        .where((x) => (x['level1Uid'] ?? x['referrerId'] ?? '') == (r1['referredUid'] ?? '__none__'))
                        .toList();
                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        _buildRefNode(r1, 'LVL 1', const Color(0xFF10B981)),
                        if (lvl2Kids.isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(left: 16),
                            child: Column(
                              children: lvl2Kids.map((r2) {
                                final lvl3Kids = widget.referrals
                                    .where((x) => (x['level1Uid'] ?? x['referrerId'] ?? '') == (r2['referredUid'] ?? '__none__'))
                                    .toList();
                                return Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    _buildRefNode(r2, 'LVL 2', const Color(0xFF38BDF8)),
                                    if (lvl3Kids.isNotEmpty)
                                      Padding(
                                        padding: const EdgeInsets.only(left: 16),
                                        child: Column(
                                          children: lvl3Kids.map((r3) => _buildRefNode(r3, 'LVL 3', const Color(0xFFC084FC))).toList(),
                                        ),
                                      ),
                                  ],
                                );
                              }).toList(),
                            ),
                          ),
                      ],
                    );
                  }),
                ],
              ),
            );
          }),
      ],
    );
  }

  Widget _buildRefNode(Map<String, dynamic> r, String levelTag, Color badgeColor) {
    final status = (r['bonusStatus'] ?? 'Pending').toString();
    final amt = (r['bonusAmount'] ?? 2) as num;
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: const Color(0xFF030A17),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: badgeColor.withValues(alpha: 0.35)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                decoration: BoxDecoration(color: badgeColor.withValues(alpha: 0.2), borderRadius: BorderRadius.circular(6)),
                child: Text(levelTag, style: TextStyle(color: badgeColor, fontSize: 10, fontWeight: FontWeight.w800)),
              ),
              const SizedBox(width: 8),
              Expanded(child: Text((r['name'] ?? 'Friend').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13))),
              Text('₹$amt • $status',
                  style: TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 11.5,
                      color: status == 'Credited' ? const Color(0xFF10B981) : status == 'Rejected' ? const Color(0xFFF43F5E) : const Color(0xFFF59E0B))),
            ],
          ),
          const SizedBox(height: 4),
          Text('${r['email'] ?? 'No Email'} • ${r['phone'] ?? 'No Phone'}', style: const TextStyle(fontSize: 11, color: Colors.white70)),
          if (status == 'Pending') ...[
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white, padding: const EdgeInsets.symmetric(vertical: 6)),
                    onPressed: () => _verifyEntry(r, true),
                    child: Text('Verify & Release ₹$amt', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                  ),
                ),
                const SizedBox(width: 8),
                OutlinedButton(
                  style: OutlinedButton.styleFrom(foregroundColor: const Color(0xFFF43F5E), side: const BorderSide(color: Color(0xFFF43F5E))),
                  onPressed: () => _verifyEntry(r, false),
                  child: const Text('Reject', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700)),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

// ----------------------------------------------------------------------------
// Bonus Program Tab: Signup Bonus, Refer Bonus, Telegram Bonus & Manual Gift
// ----------------------------------------------------------------------------
class AdminBonusProgramTab extends StatefulWidget {
  final Map<String, dynamic> portalSettings;
  final List<Map<String, dynamic>> users;
  final List<Map<String, dynamic>> bonusClaims;
  const AdminBonusProgramTab({
    super.key,
    required this.portalSettings,
    required this.users,
    required this.bonusClaims,
  });

  @override
  State<AdminBonusProgramTab> createState() => _AdminBonusProgramTabState();
}

class _AdminBonusProgramTabState extends State<AdminBonusProgramTab> {
  final _signupCtrl = TextEditingController();
  final _refCtrl = TextEditingController();
  final _tgCtrl = TextEditingController();
  final _giftAmtCtrl = TextEditingController(text: '10');
  final _giftNoteCtrl = TextEditingController(text: 'Special Admin Bonus');
  String? _selectedUid;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _syncCtrls();
  }

  void _syncCtrls() {
    _signupCtrl.text = (widget.portalSettings['signupBonus'] ?? 5).toString();
    _refCtrl.text = (widget.portalSettings['referralBonus'] ?? 2).toString();
    _tgCtrl.text = (widget.portalSettings['telegramBonus'] ?? 3).toString();
  }

  @override
  void dispose() {
    _signupCtrl.dispose();
    _refCtrl.dispose();
    _tgCtrl.dispose();
    _giftAmtCtrl.dispose();
    _giftNoteCtrl.dispose();
    super.dispose();
  }

  Future<void> _saveAmounts() async {
    setState(() => _busy = true);
    try {
      await FirebaseFirestore.instance.collection('settings').doc('portal').set({
        'signupBonus': num.tryParse(_signupCtrl.text.trim()) ?? 5,
        'referralBonus': num.tryParse(_refCtrl.text.trim()) ?? 2,
        'telegramBonus': num.tryParse(_tgCtrl.text.trim()) ?? 3,
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Bonus rates saved!')));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _sendGift() async {
    final uid = _selectedUid;
    final amt = num.tryParse(_giftAmtCtrl.text.trim()) ?? 0;
    if (uid == null || uid.isEmpty || amt <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Select user and amount > 0.')));
      return;
    }
    setState(() => _busy = true);
    try {
      final target = widget.users.firstWhere((u) => (u['id'] ?? '').toString() == uid);
      final db = FirebaseFirestore.instance;
      final stamp = DateTime.now().toIso8601String().substring(0, 16).replaceAll('T', ' ');
      final id = 'GIFT-${DateTime.now().millisecondsSinceEpoch}';
      final batch = db.batch();
      batch.update(db.collection('users').doc(uid), {
        'balance': FieldValue.increment(amt),
        'totalEarned': FieldValue.increment(amt),
        'updatedAt': FieldValue.serverTimestamp(),
      });
      batch.set(db.collection('bonusClaims').doc(id), {
        'userId': uid,
        'userName': (target['name'] ?? 'Member').toString(),
        if ((target['email'] ?? '').toString().isNotEmpty) 'userEmail': target['email'].toString(),
        'type': 'admin_gift',
        'amount': amt,
        'note': _giftNoteCtrl.text.trim().isEmpty ? 'Admin Bonus Credit' : _giftNoteCtrl.text.trim(),
        'status': 'Credited',
        'createdAt': stamp,
        'reviewedAt': stamp,
        'createdAtServer': FieldValue.serverTimestamp(),
      });
      await batch.commit();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Credited ₹$amt bonus to ${target['name']}!')));
        setState(() => _selectedUid = null);
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _reviewClaim(Map<String, dynamic> c, bool approve) async {
    final id = (c['id'] ?? '').toString();
    final uid = (c['userId'] ?? '').toString();
    final amt = (c['amount'] ?? 0) as num;
    final type = (c['type'] ?? '').toString();
    if (id.isEmpty) return;
    final db = FirebaseFirestore.instance;
    final stamp = DateTime.now().toIso8601String().substring(0, 16).replaceAll('T', ' ');
    final batch = db.batch();
    batch.update(db.collection('bonusClaims').doc(id), {
      'status': approve ? 'Credited' : 'Rejected',
      'reviewedAt': stamp,
    });
    if (approve && uid.isNotEmpty && amt > 0) {
      batch.update(db.collection('users').doc(uid), {
        'balance': FieldValue.increment(amt),
        'totalEarned': FieldValue.increment(amt),
        if (type == 'telegram_join') 'isTelegramVerified': true,
        'updatedAt': FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(approve ? 'Bonus claim approved & credited!' : 'Bonus claim rejected.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final memberUsers = widget.users.where((u) => (u['role'] ?? 'user') != 'admin').toList();
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: const Color(0xFF0A1428), borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFF6366F1).withValues(alpha: 0.4))),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Bonus Rates Configuration', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 14.5, color: Color(0xFF818CF8))),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(child: TextField(controller: _signupCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Signup (₹)'))),
                  const SizedBox(width: 8),
                  Expanded(child: TextField(controller: _refCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Refer (₹)'))),
                  const SizedBox(width: 8),
                  Expanded(child: TextField(controller: _tgCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Telegram (₹)'))),
                ],
              ),
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF6366F1), foregroundColor: Colors.white),
                  onPressed: _busy ? null : _saveAmounts,
                  child: const Text('Save Bonus Rates', style: TextStyle(fontWeight: FontWeight.w800)),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: const Color(0xFF0A1428), borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.4))),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Send Manual Bonus to Any User', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 14.5, color: Color(0xFF34D399))),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                value: _selectedUid,
                dropdownColor: const Color(0xFF0A1428),
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Select Member'),
                items: memberUsers
                    .map((u) => DropdownMenuItem(
                          value: (u['id'] ?? '').toString(),
                          child: Text('${u['name'] ?? 'Member'} (${u['email'] ?? u['phone'] ?? ''})', overflow: TextOverflow.ellipsis),
                        ))
                    .toList(),
                onChanged: (v) => setState(() => _selectedUid = v),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  SizedBox(width: 96, child: TextField(controller: _giftAmtCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Amt (₹)'))),
                  const SizedBox(width: 8),
                  Expanded(child: TextField(controller: _giftNoteCtrl, decoration: const InputDecoration(labelText: 'Bonus Note'))),
                ],
              ),
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white),
                  onPressed: _busy ? null : _sendGift,
                  child: const Text('Credit Bonus ₹ Now', style: TextStyle(fontWeight: FontWeight.w800)),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        Text('Telegram & Bonus Claims (${widget.bonusClaims.length})', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15)),
        const SizedBox(height: 8),
        ...widget.bonusClaims.map((c) {
          final st = (c['status'] ?? 'Pending').toString();
          return Container(
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: const Color(0xFF0A1428), borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFF1E3A5F))),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(child: Text('${c['userName'] ?? 'Member'} • ${(c['type'] ?? '').toString().toUpperCase()}', style: const TextStyle(fontWeight: FontWeight.w800))),
                    Text('₹${c['amount'] ?? 0} ($st)', style: TextStyle(fontWeight: FontWeight.w800, color: st == 'Credited' ? const Color(0xFF10B981) : st == 'Rejected' ? const Color(0xFFF43F5E) : const Color(0xFFF59E0B))),
                  ],
                ),
                const SizedBox(height: 4),
                Text((c['telegramHandle'] ?? c['note'] ?? '').toString(), style: const TextStyle(fontSize: 11.5, color: Colors.white70)),
                if (st == 'Pending') ...[
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: ElevatedButton(
                          style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white),
                          onPressed: () => _reviewClaim(c, true),
                          child: const Text('Verify & Credit'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      OutlinedButton(
                        style: OutlinedButton.styleFrom(foregroundColor: const Color(0xFFF43F5E), side: const BorderSide(color: Color(0xFFF43F5E))),
                        onPressed: () => _reviewClaim(c, false),
                        child: const Text('Reject'),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          );
        }),
      ],
    );
  }
}

// ----------------------------------------------------------------------------
// 12-Digit Vault PIN Manager Card (For Admin APK Settings Tab)
// ----------------------------------------------------------------------------
class Admin12DigitPinManagerCard extends StatefulWidget {
  const Admin12DigitPinManagerCard({super.key});

  @override
  State<Admin12DigitPinManagerCard> createState() => _Admin12DigitPinManagerCardState();
}

class _Admin12DigitPinManagerCardState extends State<Admin12DigitPinManagerCard> {
  final _c1 = TextEditingController();
  final _c2 = TextEditingController();
  bool _configured = false;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    loadIs12DigitPinConfigured().then((v) {
      if (mounted) setState(() => _configured = v);
    });
  }

  @override
  void dispose() {
    _c1.dispose();
    _c2.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        color: const Color(0xFF0A1428),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFF6366F1)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.key, color: Color(0xFF818CF8), size: 18),
              const SizedBox(width: 6),
              const Expanded(child: Text('12-Digit Admin Vault Code', style: TextStyle(fontWeight: FontWeight.w800, color: Color(0xFF818CF8)))),
              Text(_configured ? 'SHA-256 Active' : 'Boot PIN: 121521',
                  style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: _configured ? const Color(0xFF10B981) : const Color(0xFFF59E0B))),
            ],
          ),
          const SizedBox(height: 8),
          TextField(controller: _c1, obscureText: true, keyboardType: TextInputType.number, maxLength: 12, decoration: const InputDecoration(counterText: '', labelText: 'New 12-Digit Code')),
          const SizedBox(height: 8),
          TextField(controller: _c2, obscureText: true, keyboardType: TextInputType.number, maxLength: 12, decoration: const InputDecoration(counterText: '', labelText: 'Confirm 12-Digit Code')),
          const SizedBox(height: 10),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF6366F1), foregroundColor: Colors.white),
              onPressed: _saving
                  ? null
                  : () async {
                      final p1 = _c1.text.trim();
                      final p2 = _c2.text.trim();
                      if (!RegExp(r'^\d{12}$').hasMatch(p1) || p1 != p2) {
                        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Enter matching 12-digit codes.')));
                        return;
                      }
                      setState(() => _saving = true);
                      try {
                        await saveAdmin12DigitPinCloud(p1);
                        if (mounted) {
                          setState(() {
                            _configured = true;
                            _c1.clear();
                            _c2.clear();
                          });
                          ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('12-Digit Security Code saved!')));
                        }
                      } finally {
                        if (mounted) setState(() => _saving = false);
                      }
                    },
              child: Text(_saving ? 'Saving...' : 'Save / Rotate 12-Digit Code', style: const TextStyle(fontWeight: FontWeight.w800)),
            ),
          ),
        ],
      ),
    );
  }
}
