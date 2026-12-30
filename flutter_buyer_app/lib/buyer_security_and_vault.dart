import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:url_launcher/url_launcher.dart';

import 'firebase_options.dart';

const String _kBuyerVaultPepper = 'OE-ADMIN-VAULT-2026-SEC-V3';

String sha256BuyerHex(String input) {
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
      final s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      final ch = (e & f) ^ ((~e & 0xffffffff) & g);
      final temp1 = (hh + s1 + ch + k[i] + w[i]) & 0xffffffff;
      final s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      final maj = (a & b) ^ (a & c) ^ (b & c);
      final temp2 = (s0 + maj) & 0xffffffff;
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

// ----------------------------------------------------------------------------
// Gate 1C: One-Time Admin Verification Code Gate (Protects Approved Buyer)
// ----------------------------------------------------------------------------
class BuyerAdminOtpGate extends StatefulWidget {
  final String uid;
  final Map<String, dynamic> profile;
  final VoidCallback onVerified;
  final VoidCallback onLogout;
  const BuyerAdminOtpGate({
    super.key,
    required this.uid,
    required this.profile,
    required this.onVerified,
    required this.onLogout,
  });

  @override
  State<BuyerAdminOtpGate> createState() => _BuyerAdminOtpGateState();
}

class _BuyerAdminOtpGateState extends State<BuyerAdminOtpGate> {
  final _otpCtrl = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _otpCtrl.dispose();
    super.dispose();
  }

  Future<void> _verifyOneTimeCode() async {
    final entered = _otpCtrl.text.trim();
    if (entered.length < 4) {
      setState(() => _error = 'Admin se mila 6-Digit One-Time Code daalein.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final salt = (widget.profile['adminOtpSalt'] ?? '').toString();
      final storedHash = (widget.profile['adminOtpHash'] ?? '').toString();
      final storedCode = (widget.profile['adminOtpCode'] ?? '').toString();

      bool ok = false;
      if (salt.isNotEmpty && storedHash.isNotEmpty) {
        ok = sha256BuyerHex('$salt:$_kBuyerVaultPepper:$entered') == storedHash;
      }
      if (!ok && storedCode.isNotEmpty && entered == storedCode.trim()) {
        ok = true;
      }
      if (!ok) {
        if (mounted) setState(() => _error = '❌ Galat One-Time Admin Code! Admin se sahi code lein.');
        return;
      }

      final now = DateTime.now().toIso8601String().substring(0, 16).replaceAll('T', ' ');
      final patch = {
        'adminOtpRequired': false,
        'adminOtpVerified': true,
        'adminOtpVerifiedAt': now,
        'adminOtpCode': '',
        'adminOtpSalt': '',
        'adminOtpHash': '',
        'updatedAtMs': DateTime.now().millisecondsSinceEpoch,
      };
      try {
        await FirebaseFirestore.instance.collection('buyerProfiles').doc(widget.uid).set(
          {...patch, 'updatedAt': FieldValue.serverTimestamp()},
          SetOptions(merge: true),
        );
      } catch (_) {}
      try {
        final tok = await FirebaseAuth.instance.currentUser?.getIdToken();
        final q = tok != null && tok.isNotEmpty ? '?auth=${Uri.encodeComponent(tok)}' : '';
        await http.patch(
          Uri.parse('${BuyerFirebaseOptions.rtdbBaseUrl}/earningPlatform/buyerProfiles/${widget.uid}.json$q'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode(patch),
        );
      } catch (_) {}

      widget.onVerified();
    } catch (e) {
      if (mounted) setState(() => _error = 'Verification error: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF070D1A),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Container(
              constraints: const BoxConstraints(maxWidth: 380),
              padding: const EdgeInsets.all(26),
              decoration: BoxDecoration(
                color: const Color(0xFF131C31),
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: const Color(0xFFF59E0B).withValues(alpha: 0.55)),
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 62,
                    height: 62,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(16),
                      color: const Color(0xFFF59E0B).withValues(alpha: 0.18),
                    ),
                    child: const Icon(Icons.verified_user, color: Color(0xFFF59E0B), size: 32),
                  ),
                  const SizedBox(height: 14),
                  const Text(
                    'One-Time Admin Verification',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 18.5, fontWeight: FontWeight.w900, color: Colors.white),
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Buyer protection active hai. Login unlock karne ke liye Admin se mila 6-Digit One-Time Verification Code daalein.',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 12, color: Colors.white70),
                  ),
                  const SizedBox(height: 16),
                  if (_error != null) ...[
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(10),
                      margin: const EdgeInsets.only(bottom: 12),
                      decoration: BoxDecoration(
                        color: const Color(0xFFEF4444).withValues(alpha: 0.15),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 12)),
                    ),
                  ],
                  TextField(
                    controller: _otpCtrl,
                    keyboardType: TextInputType.number,
                    maxLength: 8,
                    textAlign: TextAlign.center,
                    style: const TextStyle(letterSpacing: 6, fontSize: 20, fontWeight: FontWeight.w800, color: Colors.white),
                    decoration: InputDecoration(
                      counterText: '',
                      hintText: '6-Digit Code',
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
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white),
                      onPressed: _busy ? null : _verifyOneTimeCode,
                      child: Text(_busy ? 'Verifying...' : 'Verify 1-Time Admin Code', style: const TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextButton(
                    onPressed: widget.onLogout,
                    child: const Text('Logout', style: TextStyle(color: Colors.white54, fontSize: 12)),
                  ),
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
// 12-Digit Buyer Auth Gate (1st-Time Setup if promoted directly + Unlock Check)
// ----------------------------------------------------------------------------
class Buyer12DigitAuthGate extends StatefulWidget {
  final String uid;
  final Map<String, dynamic> profile;
  final VoidCallback onUnlocked;
  final VoidCallback onLogout;
  const Buyer12DigitAuthGate({
    super.key,
    required this.uid,
    required this.profile,
    required this.onUnlocked,
    required this.onLogout,
  });

  @override
  State<Buyer12DigitAuthGate> createState() => _Buyer12DigitAuthGateState();
}

class _Buyer12DigitAuthGateState extends State<Buyer12DigitAuthGate> {
  final _pinCtrl = TextEditingController();
  final _c1Ctrl = TextEditingController();
  final _c2Ctrl = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _pinCtrl.dispose();
    _c1Ctrl.dispose();
    _c2Ctrl.dispose();
    super.dispose();
  }

  Future<void> _setupFirst12Digit() async {
    final c1 = _c1Ctrl.text.trim();
    final c2 = _c2Ctrl.text.trim();
    if (!RegExp(r'^\d{12}$').hasMatch(c1)) {
      setState(() => _error = 'Security code bilkul 12 digits (0-9) ka hona chahiye.');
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
      final rng = Random.secure();
      final saltBytes = Uint8List.fromList(List<int>.generate(16, (_) => rng.nextInt(256)));
      final pinSalt = base64Encode(saltBytes);
      final pinHash = sha256BuyerHex('$pinSalt:$_kBuyerVaultPepper:$c1');
      final patch = {
        'pinConfigured': true,
        'pinSalt': pinSalt,
        'pinHash': pinHash,
        'updatedAtMs': DateTime.now().millisecondsSinceEpoch,
      };
      try {
        await FirebaseFirestore.instance.collection('buyerProfiles').doc(widget.uid).set(
          {...patch, 'updatedAt': FieldValue.serverTimestamp()},
          SetOptions(merge: true),
        );
      } catch (_) {}
      widget.onUnlocked();
    } catch (e) {
      if (mounted) setState(() => _error = 'Could not save code: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verifyPin() async {
    final entered = _pinCtrl.text.trim();
    if (!RegExp(r'^\d{12}$').hasMatch(entered)) {
      setState(() => _error = 'Apna 12-digit Buyer Security Code daalein.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await Future.delayed(const Duration(milliseconds: 550));
      final salt = (widget.profile['pinSalt'] ?? '').toString();
      final stored = (widget.profile['pinHash'] ?? '').toString();
      if (sha256BuyerHex('$salt:$_kBuyerVaultPepper:$entered') == stored) {
        widget.onUnlocked();
      } else {
        if (mounted) setState(() => _error = '❌ Galat 12-Digit Code! Dobara sahi code daalein.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final hasPin = widget.profile['pinConfigured'] == true &&
        (widget.profile['pinSalt'] ?? '').toString().isNotEmpty &&
        (widget.profile['pinHash'] ?? '').toString().isNotEmpty;

    return Scaffold(
      backgroundColor: const Color(0xFF070D1A),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Container(
              constraints: const BoxConstraints(maxWidth: 380),
              padding: const EdgeInsets.all(26),
              decoration: BoxDecoration(
                color: const Color(0xFF131C31),
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: const Color(0xFF22304D)),
                boxShadow: const [BoxShadow(color: Colors.black54, blurRadius: 24)],
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 62,
                    height: 62,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(16),
                      gradient: const LinearGradient(colors: [Color(0xFF10B981), Color(0xFF0284C7)]),
                    ),
                    child: Icon(hasPin ? Icons.lock : Icons.key, color: Colors.white, size: 30),
                  ),
                  const SizedBox(height: 14),
                  Text(
                    hasPin ? 'Buyer 12-Digit Authentication' : 'Set 12-Digit Buyer Code',
                    style: const TextStyle(fontSize: 18.5, fontWeight: FontWeight.w800, color: Colors.white),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    hasPin
                        ? 'Apne purchased Approved Gmails unlock karne ke liye 12-digit security code daalein.'
                        : 'First-time Buyer APK access ke liye apna 12-digit numeric code set karein.',
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 12, color: Colors.white60),
                  ),
                  const SizedBox(height: 16),
                  if (_error != null) ...[
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(10),
                      margin: const EdgeInsets.only(bottom: 12),
                      decoration: BoxDecoration(
                        color: const Color(0xFFEF4444).withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: const Color(0xFFEF4444).withValues(alpha: 0.35)),
                      ),
                      child: Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 12)),
                    ),
                  ],
                  if (!hasPin) ...[
                    TextField(
                      controller: _c1Ctrl,
                      obscureText: true,
                      keyboardType: TextInputType.number,
                      maxLength: 12,
                      textAlign: TextAlign.center,
                      style: const TextStyle(letterSpacing: 3, fontSize: 16, fontWeight: FontWeight.w700, color: Colors.white),
                      decoration: InputDecoration(
                        counterText: '${_c1Ctrl.text.length}/12 digits',
                        hintText: 'Enter 12-Digit Code',
                        filled: true,
                        fillColor: Colors.white.withValues(alpha: 0.04),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(11)),
                      ),
                      onChanged: (_) => setState(() {}),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _c2Ctrl,
                      obscureText: true,
                      keyboardType: TextInputType.number,
                      maxLength: 12,
                      textAlign: TextAlign.center,
                      style: const TextStyle(letterSpacing: 3, fontSize: 16, fontWeight: FontWeight.w700, color: Colors.white),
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
                        style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white),
                        onPressed: _busy ? null : _setupFirst12Digit,
                        child: Text(_busy ? 'Saving...' : 'Save 12-Digit Code', style: const TextStyle(fontWeight: FontWeight.w800)),
                      ),
                    ),
                  ] else ...[
                    TextField(
                      controller: _pinCtrl,
                      obscureText: true,
                      keyboardType: TextInputType.number,
                      maxLength: 12,
                      textAlign: TextAlign.center,
                      style: const TextStyle(letterSpacing: 4, fontSize: 17, fontWeight: FontWeight.w700, color: Colors.white),
                      decoration: InputDecoration(
                        counterText: '',
                        hintText: '••••••••••••',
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
                        style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF6366F1), foregroundColor: Colors.white),
                        onPressed: _busy ? null : _verifyPin,
                        child: Text(_busy ? 'Verifying...' : 'Verify 12-Digit Auth', style: const TextStyle(fontWeight: FontWeight.w800)),
                      ),
                    ),
                  ],
                  const SizedBox(height: 10),
                  TextButton(
                    onPressed: widget.onLogout,
                    child: const Text('Logout', style: TextStyle(color: Colors.white54, fontSize: 12)),
                  ),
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
// Strict Copy-Only Approved Gmails Vault + Buy Gmails (₹25/Gmail -> Admin Assign)
// ----------------------------------------------------------------------------
class BuyerCopyOnlyVaultScreen extends StatefulWidget {
  final String uid;
  final String buyerName;
  final String buyerEmail;
  final String appVersion;
  final VoidCallback onLock;
  final VoidCallback onCheckUpdate;
  const BuyerCopyOnlyVaultScreen({
    super.key,
    required this.uid,
    required this.buyerName,
    this.buyerEmail = '',
    required this.appVersion,
    required this.onLock,
    required this.onCheckUpdate,
  });

  @override
  State<BuyerCopyOnlyVaultScreen> createState() => _BuyerCopyOnlyVaultScreenState();
}

class _BuyerCopyOnlyVaultScreenState extends State<BuyerCopyOnlyVaultScreen> {
  int _tabIndex = 0; // 0 = My Vault, 1 = Buy Gmails (₹25)
  String _lastCopiedKey = '';

  // Buy Gmails (₹25/Gmail) & Gateway state
  int _buyQty = 10;
  final _utrCtrl = TextEditingController();
  final _noteCtrl = TextEditingController();
  bool _orderBusy = false;
  bool _gwBusy = false;
  String? _gwOrderId;
  String? _gwUpiLink;
  double? _gwAmount;
  String _gwStatus = '';
  Timer? _gwPollTimer;

  @override
  void dispose() {
    _gwPollTimer?.cancel();
    _utrCtrl.dispose();
    _noteCtrl.dispose();
    super.dispose();
  }

  String _maskEmail(String email) {
    final parts = email.split('@');
    if (parts.length != 2) return '••••••';
    final local = parts[0];
    final prefix = local.length >= 2 ? local.substring(0, 2) : local;
    return '$prefix••••@${parts[1]}';
  }

  Future<void> _copySecret(String val, String label, String key) async {
    await Clipboard.setData(ClipboardData(text: val));
    if (!mounted) return;
    setState(() => _lastCopiedKey = key);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('$label copied to clipboard!'), duration: const Duration(seconds: 2)),
    );
  }

  Future<void> _submitOrderToAdmin({
    required int qty,
    required int unitPrice,
    required String utr,
    String? gatewayOrderId,
    String? gatewayTxId,
    bool gatewayPaid = false,
  }) async {
    final ms = DateTime.now().millisecondsSinceEpoch;
    final id = 'ORD-$ms-${Random().nextInt(9000) + 1000}';
    final total = qty * unitPrice;
    final now = DateTime.now();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    final h12 = now.hour % 12 == 0 ? 12 : now.hour % 12;
    final stamp = '${now.day.toString().padLeft(2, '0')} ${months[now.month - 1]} ${now.year}, $h12:${now.minute.toString().padLeft(2, '0')} ${now.hour >= 12 ? 'pm' : 'am'}';

    final body = {
      'buyerUid': widget.uid,
      'buyerName': widget.buyerName,
      'buyerEmail': widget.buyerEmail,
      'buyerPhone': '',
      'qtyRequested': qty,
      'unitPriceInr': unitPrice,
      'totalPaidInr': total,
      'utrNumber': utr,
      'screenshotDataUrl': '',
      'gatewayOrderId': gatewayOrderId ?? '',
      'gatewayTxId': gatewayTxId ?? '',
      'gatewayPaid': gatewayPaid,
      'note': _noteCtrl.text.trim(),
      'status': 'Pending',
      'createdAt': stamp,
      'updatedAtMs': ms,
    };

    try {
      await FirebaseFirestore.instance.collection('buyerOrders').doc(id).set({...body, 'createdAtServer': FieldValue.serverTimestamp()});
    } catch (_) {}
    try {
      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
      final q = token != null && token.isNotEmpty ? '?auth=${Uri.encodeComponent(token)}' : '';
      await http.put(
        Uri.parse('${BuyerFirebaseOptions.rtdbBaseUrl}/earningPlatform/buyerOrders/$id.json$q'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode(body),
      );
    } catch (_) {}
  }

  Future<void> _startGatewayPay(String gatewayUrl, int unitPrice) async {
    final cleanGw = gatewayUrl.trim().replaceAll(RegExp(r'/+$'), '');
    final total = _buyQty * unitPrice;
    if (cleanGw.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Gateway URL configured nahi hai — UPI pay karke UTR submit karein.')),
      );
      return;
    }
    setState(() => _gwBusy = true);
    try {
      final res = await http
          .post(
            Uri.parse('$cleanGw/api/checkout/orders'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'amount': total,
              'note': '${widget.buyerName} $_buyQty Gmails',
              'uniquePaise': true,
              'deviceId': widget.uid,
            }),
          )
          .timeout(const Duration(seconds: 8));
      final json = jsonDecode(res.body);
      if (res.statusCode >= 200 && res.statusCode < 300 && json['ok'] == true && json['order'] != null) {
        final ord = json['order'];
        final oid = ord['orderId'].toString();
        final ulink = ord['upiLink'].toString();
        final amt = (ord['amount'] as num).toDouble();
        setState(() {
          _gwOrderId = oid;
          _gwUpiLink = ulink;
          _gwAmount = amt;
          _gwStatus = 'PENDING';
        });
        _gwPollTimer?.cancel();
        _gwPollTimer = Timer.periodic(const Duration(seconds: 4), (_) async {
          try {
            final pr = await http.get(Uri.parse('$cleanGw/api/orders/$oid')).timeout(const Duration(seconds: 6));
            final pj = jsonDecode(pr.body);
            if (pj['ok'] == true && pj['status'] == 'PAID') {
              _gwPollTimer?.cancel();
              if (!mounted) return;
              setState(() => _gwStatus = 'PAID');
              final utr = (pj['utr'] ?? pj['transactionId'] ?? oid).toString();
              await _submitOrderToAdmin(
                qty: _buyQty,
                unitPrice: unitPrice,
                utr: utr,
                gatewayOrderId: oid,
                gatewayTxId: pj['transactionId']?.toString(),
                gatewayPaid: true,
              );
              if (!mounted) return;
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(content: Text('Payment Verified ✅ Request Admin ke paas bhej di gayi hai!')),
              );
            }
          } catch (_) {}
        });
        await launchUrl(Uri.parse(ulink), mode: LaunchMode.externalApplication);
      } else {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Gateway session start nahi ho saka.')));
        }
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Gateway offline — manual UPI pay karke UTR daalein.')));
      }
    } finally {
      if (mounted) setState(() => _gwBusy = false);
    }
  }

  Widget _buildBuyGmailsTab() {
    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance.collection('config').doc('buyerStore').snapshots(),
      builder: (context, cfgSnap) {
        final cfg = cfgSnap.data?.data() ?? {};
        final unitPrice = ((cfg['unitPriceInr'] as num?)?.toInt() ?? 25).clamp(1, 5000);
        final upiId = (cfg['upiId'] ?? '8544253547@fam').toString();
        final payee = (cfg['payeeName'] ?? 'Sunny121521').toString();
        final gwUrl = (cfg['gatewayUrl'] ?? '').toString();
        final gwActive = cfg['gatewayEnabled'] != false && gwUrl.trim().isNotEmpty;
        final total = _buyQty * unitPrice;
        final fallbackUpi = 'upi://pay?pa=${Uri.encodeComponent(upiId)}&pn=${Uri.encodeComponent(payee)}&am=$total&cu=INR&tn=${Uri.encodeComponent('Buy $_buyQty Gmails')}';

        return ListView(
          padding: const EdgeInsets.all(14),
          children: [
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                gradient: const LinearGradient(colors: [Color(0xFF072654), Color(0xFF12458F)]),
                borderRadius: BorderRadius.circular(16),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('Buy Approved Gmails', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w900, color: Colors.white)),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(color: const Color(0xFF10B981).withValues(alpha: 0.25), borderRadius: BorderRadius.circular(20)),
                        child: Text('₹$unitPrice / Gmail', style: const TextStyle(color: Color(0xFF6EE7B7), fontWeight: FontWeight.w900, fontSize: 12)),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text('Total Payable: ₹$total ($_buyQty Gmails × ₹$unitPrice)', style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 4),
                  Text('UPI ID: $upiId • Payment ke baad request Admin ke paas jayegi.', style: const TextStyle(color: Colors.white70, fontSize: 11)),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [5, 10, 25, 50, 100]
                  .map(
                    (q) => ChoiceChip(
                      label: Text('$q (₹${q * unitPrice})', style: const TextStyle(fontWeight: FontWeight.w800)),
                      selected: _buyQty == q,
                      selectedColor: const Color(0xFF2B84EA),
                      onSelected: (_) => setState(() => _buyQty = q),
                    ),
                  )
                  .toList(),
            ),
            const SizedBox(height: 14),
            if (gwActive) ...[
              SizedBox(
                width: double.infinity,
                height: 50,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF2B84EA), foregroundColor: Colors.white),
                  onPressed: _gwBusy ? null : () => _startGatewayPay(gwUrl, unitPrice),
                  icon: const Icon(Icons.payment),
                  label: Text(
                    _gwBusy ? 'Creating Gateway Order...' : 'Pay ₹$total via Auto-Verify Gateway',
                    style: const TextStyle(fontWeight: FontWeight.w900),
                  ),
                ),
              ),
              if (_gwOrderId != null) ...[
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: _gwStatus == 'PAID' ? const Color(0xFF064E3B) : const Color(0xFF131C31),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: _gwStatus == 'PAID' ? const Color(0xFF10B981) : const Color(0xFF38BDF8)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Session: $_gwOrderId • Amount: ₹${(_gwAmount ?? total).toStringAsFixed(2)} • $_gwStatus', style: const TextStyle(fontWeight: FontWeight.w800)),
                      if (_gwStatus != 'PAID' && _gwUpiLink != null)
                        TextButton.icon(
                          onPressed: () => launchUrl(Uri.parse(_gwUpiLink!), mode: LaunchMode.externalApplication),
                          icon: const Icon(Icons.open_in_new, size: 16),
                          label: const Text('Re-open UPI Payment App'),
                        ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 12),
            ],
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: const Color(0xFF131C31), borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFF22304D))),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Or Pay Direct UPI & Submit UTR to Admin', style: TextStyle(fontWeight: FontWeight.w800)),
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                    onPressed: () => launchUrl(Uri.parse(fallbackUpi), mode: LaunchMode.externalApplication),
                    icon: const Icon(Icons.account_balance_wallet),
                    label: Text('Pay ₹$total on UPI ($upiId)'),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _utrCtrl,
                    decoration: InputDecoration(
                      labelText: 'UTR / Transaction Ref No. *',
                      filled: true,
                      fillColor: const Color(0xFF070D1A),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _noteCtrl,
                    decoration: InputDecoration(
                      labelText: 'Note (Optional)',
                      filled: true,
                      fillColor: const Color(0xFF070D1A),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                  ),
                  const SizedBox(height: 10),
                  SizedBox(
                    width: double.infinity,
                    height: 46,
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white),
                      onPressed: _orderBusy
                          ? null
                          : () async {
                              final utr = _utrCtrl.text.trim();
                              if (utr.length < 6) {
                                ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Valid UTR daalein (min 6 chars).')));
                                return;
                              }
                              setState(() => _orderBusy = true);
                              try {
                                await _submitOrderToAdmin(qty: _buyQty, unitPrice: unitPrice, utr: utr);
                                _utrCtrl.clear();
                                _noteCtrl.clear();
                                if (mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(content: Text('Order Request Admin ke paas bhej di gayi hai!')),
                                  );
                                }
                              } finally {
                                if (mounted) setState(() => _orderBusy = false);
                              }
                            },
                      child: Text(_orderBusy ? 'Sending...' : 'Submit Payment Request to Admin', style: const TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            const Text('My Orders (Admin Approval Status)', style: TextStyle(fontWeight: FontWeight.w900, color: Color(0xFF38BDF8))),
            const SizedBox(height: 6),
            StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
              stream: FirebaseFirestore.instance.collection('buyerOrders').where('buyerUid', isEqualTo: widget.uid).snapshots(),
              builder: (_, ordSnap) {
                final orders = (ordSnap.data?.docs ?? []).map((d) => {...d.data(), 'id': d.id}).toList()
                  ..sort((a, b) => ((b['updatedAtMs'] as num?)?.toInt() ?? 0).compareTo((a['updatedAtMs'] as num?)?.toInt() ?? 0));
                if (orders.isEmpty) {
                  return const Text('Abhi koi purchase request nahi hai.', style: TextStyle(color: Colors.white54, fontSize: 12));
                }
                return Column(
                  children: orders.map((o) {
                    final st = (o['status'] ?? 'Pending').toString();
                    return Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(color: const Color(0xFF131C31), borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFF22304D))),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text('${o['qtyRequested']} Gmails • ₹${o['totalPaidInr']}', style: const TextStyle(fontWeight: FontWeight.w800)),
                                Text('UTR: ${o['utrNumber'] ?? ''} • ${o['createdAt'] ?? ''}', style: const TextStyle(fontSize: 11, color: Colors.white60)),
                              ],
                            ),
                          ),
                          Text(
                            st == 'Approved' ? 'Approved ✅' : st,
                            style: TextStyle(
                              fontWeight: FontWeight.w900,
                              color: st == 'Approved' ? const Color(0xFF10B981) : (st == 'Rejected' ? const Color(0xFFF43F5E) : const Color(0xFFF59E0B)),
                            ),
                          ),
                        ],
                      ),
                    );
                  }).toList(),
                );
              },
            ),
          ],
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF070D1A),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0F172A),
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Approved Buyer Portal', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
            Text('${widget.buyerName} • ${widget.appVersion}', style: const TextStyle(fontSize: 10.5, color: Color(0xFF34D399))),
          ],
        ),
        actions: [
          IconButton(icon: const Icon(Icons.system_update, color: Color(0xFF38BDF8)), tooltip: 'Check Update', onPressed: widget.onCheckUpdate),
          IconButton(icon: const Icon(Icons.lock_outline, color: Color(0xFFF59E0B)), tooltip: 'Lock Vault', onPressed: widget.onLock),
          IconButton(icon: const Icon(Icons.logout, color: Color(0xFFF43F5E)), tooltip: 'Logout', onPressed: () => FirebaseAuth.instance.signOut()),
        ],
      ),
      bottomNavigationBar: BottomNavigationBar(
        backgroundColor: const Color(0xFF0F172A),
        selectedItemColor: const Color(0xFF10B981),
        unselectedItemColor: Colors.white54,
        currentIndex: _tabIndex,
        onTap: (i) => setState(() => _tabIndex = i),
        items: const [
          BottomNavigationBarItem(icon: Icon(Icons.vpn_key), label: 'My Vault'),
          BottomNavigationBarItem(icon: Icon(Icons.shopping_bag), label: 'Buy Gmails (₹25)'),
        ],
      ),
      body: _tabIndex == 1 ? _buildBuyGmailsTab() : Column(
        children: [
          Container(
            width: double.infinity,
            margin: const EdgeInsets.fromLTRB(14, 14, 14, 8),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFF131C31),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.45)),
            ),
            child: const Row(
              children: [
                Icon(Icons.security, color: Color(0xFF10B981), size: 20),
                SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'Security Shield Active: Sirf purchased Approved Gmails ka Copy option active hai. Direct view, screenshot aur file download blocked hai.',
                    style: TextStyle(fontSize: 11.5, color: Colors.white70),
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
              stream: FirebaseFirestore.instance.collection('buyerGmails').where('buyerUid', isEqualTo: widget.uid).snapshots(),
              builder: (context, snap) {
                final docs = (snap.data?.docs ?? []).map((d) => {...d.data(), 'id': d.id}).toList()
                  ..sort((a, b) => ((a['seqNo'] ?? 0) as num).compareTo((b['seqNo'] ?? 0) as num));

                if (snap.connectionState == ConnectionState.waiting && docs.isEmpty) {
                  return const Center(child: CircularProgressIndicator(color: Color(0xFF10B981)));
                }
                if (docs.isEmpty) {
                  return const Center(
                    child: Padding(
                      padding: EdgeInsets.all(24),
                      child: Text(
                        'Abhi Admin ne aapke Buyer Vault me koi Approved Gmail add nahi kiya hai.',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: Colors.white60, fontSize: 13.5),
                      ),
                    ),
                  );
                }

                return ListView.builder(
                  padding: const EdgeInsets.fromLTRB(14, 4, 14, 24),
                  itemCount: docs.length,
                  itemBuilder: (_, i) {
                    final g = docs[i];
                    final id = g['id'].toString();
                    final email = (g['email'] ?? '').toString();
                    final pass = (g['password'] ?? '').toString();
                    final assignedAt = (g['assignedAt'] ?? '').toString();
                    final numLabel = '#${i + 1}';

                    return Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFF131C31),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: const Color(0xFF22304D)),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                decoration: BoxDecoration(
                                  color: const Color(0xFF10B981).withValues(alpha: 0.2),
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: Text(numLabel, style: const TextStyle(color: Color(0xFF34D399), fontWeight: FontWeight.w900, fontSize: 12)),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  _maskEmail(email),
                                  style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 13),
                                ),
                              ),
                              if (assignedAt.isNotEmpty)
                                Text(assignedAt, style: const TextStyle(color: Colors.white38, fontSize: 10)),
                            ],
                          ),
                          const SizedBox(height: 6),
                          const Text('Password: •••••••••••• (Copy Only)', style: TextStyle(color: Colors.white54, fontSize: 11.5)),
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              Expanded(
                                child: ElevatedButton.icon(
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: _lastCopiedKey == '$id-e' ? const Color(0xFF059669) : const Color(0xFF0284C7),
                                    foregroundColor: Colors.white,
                                    padding: const EdgeInsets.symmetric(vertical: 9),
                                  ),
                                  onPressed: email.isEmpty ? null : () => _copySecret(email, 'Email $numLabel', '$id-e'),
                                  icon: Icon(_lastCopiedKey == '$id-e' ? Icons.check : Icons.copy, size: 15),
                                  label: Text(_lastCopiedKey == '$id-e' ? 'Copied Email ✓' : 'Copy Email', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: ElevatedButton.icon(
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: _lastCopiedKey == '$id-p' ? const Color(0xFF059669) : const Color(0xFF10B981),
                                    foregroundColor: Colors.white,
                                    padding: const EdgeInsets.symmetric(vertical: 9),
                                  ),
                                  onPressed: pass.isEmpty ? null : () => _copySecret(pass, 'Password $numLabel', '$id-p'),
                                  icon: Icon(_lastCopiedKey == '$id-p' ? Icons.check : Icons.vpn_key, size: 15),
                                  label: Text(_lastCopiedKey == '$id-p' ? 'Copied Pass ✓' : 'Copy Password', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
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
            ),
          ),
        ],
      ),
    );
  }
}
