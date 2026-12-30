import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:qr_flutter/qr_flutter.dart';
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
  int _tabIndex = 0; // 0 = My Vault, 1 = Buy Gmails (₹25), 2 = Payments & Help, 3 = Profile
  String _lastCopiedKey = '';

  // Profile Password state
  final _curPwdCtrl = TextEditingController();
  final _newPwdCtrl = TextEditingController();
  final _confPwdCtrl = TextEditingController();
  bool _pwdBusy = false;
  String? _pwdErr;

  // Buy Gmails (₹25/Gmail) & Auto-Verify Gateway state (Minimum Qty = 1, Manual Pay Removed)
  int _buyQty = 1;
  final _claimUtrCtrl = TextEditingController();
  bool _gwBusy = false;
  bool _claimBusy = false;
  String? _claimError;
  String? _gwOrderId;
  String? _gwUpiLink;
  double? _gwAmount;
  String _gwStatus = '';
  Timer? _gwPollTimer;

  // Payment Complaints state
  String _cmpTxnId = '';
  String _cmpReason = 'Amount Debited from Bank, Payment Failed';
  final _cmpOtherCtrl = TextEditingController();
  final _cmpMsgCtrl = TextEditingController();
  String _cmpProofB64 = '';
  bool _cmpBusy = false;

  static const List<String> _kPaymentComplaintReasons = [
    'Amount Debited from Bank, Payment Failed',
    'Paid via UPI / QR, Verification Still Pending',
    'Gateway Session Expired After Payment',
    'Double Payment / Extra Amount Deducted',
    'Buyer Upgrade Fee (₹15) Paid, Account Not Upgraded',
    'Refund Not Received',
    'Other',
  ];

  @override
  void dispose() {
    _gwPollTimer?.cancel();
    _claimUtrCtrl.dispose();
    _cmpOtherCtrl.dispose();
    _cmpMsgCtrl.dispose();
    _curPwdCtrl.dispose();
    _newPwdCtrl.dispose();
    _confPwdCtrl.dispose();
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

  String _nowLabel() {
    final now = DateTime.now();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    final h12 = now.hour % 12 == 0 ? 12 : now.hour % 12;
    return '${now.day.toString().padLeft(2, '0')} ${months[now.month - 1]} ${now.year}, $h12:${now.minute.toString().padLeft(2, '0')} ${now.hour >= 12 ? 'pm' : 'am'}';
  }

  Future<void> _upsertPaymentTxn({
    required String txId,
    required String purpose,
    required String purposeLabel,
    required double amount,
    required String status,
    required String method,
    String gatewayOrderId = '',
    String gatewayTxId = '',
    String utrNumber = '',
    String note = '',
  }) async {
    final ms = DateTime.now().millisecondsSinceEpoch;
    final stamp = _nowLabel();
    final rec = <String, dynamic>{
      'id': txId,
      'userId': widget.uid,
      'userName': widget.buyerName,
      'userEmail': widget.buyerEmail,
      'purpose': purpose,
      'purposeLabel': purposeLabel,
      'amount': double.parse(amount.toStringAsFixed(2)),
      'status': status,
      'method': method,
      if (gatewayOrderId.isNotEmpty) 'gatewayOrderId': gatewayOrderId,
      if (gatewayTxId.isNotEmpty) 'gatewayTxId': gatewayTxId,
      if (utrNumber.isNotEmpty) 'utrNumber': utrNumber,
      if (note.isNotEmpty) 'note': note,
      'createdAt': stamp,
      if (status == 'Paid') 'paidAt': stamp,
      'updatedAtMs': ms,
    };
    try {
      await FirebaseFirestore.instance
          .collection('users')
          .doc(widget.uid)
          .collection('private')
          .doc('paymentTxns')
          .set({'items': {txId: rec}, 'updatedAt': FieldValue.serverTimestamp()}, SetOptions(merge: true));
    } catch (_) {}
    try {
      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
      final q = token != null && token.isNotEmpty ? '?auth=${Uri.encodeComponent(token)}' : '';
      await http.put(
        Uri.parse('${BuyerFirebaseOptions.rtdbBaseUrl}/earningPlatform/users/${widget.uid}/paymentTxns/$txId.json$q'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode(rec),
      );
    } catch (_) {}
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
    final stamp = _nowLabel();

    final body = {
      'buyerUid': widget.uid,
      'buyerName': widget.buyerName,
      'buyerEmail': widget.buyerEmail,
      'buyerPhone': '',
      'qtyRequested': qty,
      'unitPriceInr': unitPrice,
      'totalPaidInr': total,
      'utrNumber': utr,
      'screenshotDataUrl': gatewayPaid ? 'gateway://auto-verified/${gatewayOrderId ?? id}' : '',
      'gatewayOrderId': gatewayOrderId ?? '',
      'gatewayTxId': gatewayTxId ?? '',
      'gatewayPaid': gatewayPaid,
      'note': 'Verified via Gateway${gatewayOrderId != null ? ' ($gatewayOrderId)' : ''}',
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

    await _upsertPaymentTxn(
      txId: (gatewayOrderId != null && gatewayOrderId.isNotEmpty) ? 'TX-$gatewayOrderId' : 'TX-$id',
      purpose: 'gmail_order',
      purposeLabel: 'Buy $qty Approved Gmails (Order $id)',
      amount: total.toDouble(),
      status: gatewayPaid ? 'Paid' : 'Pending',
      method: gatewayPaid ? 'FamApp Gateway (Auto)' : 'Gateway',
      gatewayOrderId: gatewayOrderId ?? '',
      gatewayTxId: gatewayTxId ?? '',
      utrNumber: utr,
      note: 'Auto-Verified Gateway Payment',
    );
  }

  Future<void> _claimUtrViaGateway(String gatewayUrl, int unitPrice) async {
    final oid = _gwOrderId;
    if (oid == null || oid.isEmpty) {
      setState(() => _claimError = 'Pehle "Pay via Auto-Verify Gateway" dabakar QR session start karein.');
      return;
    }
    final utr = _claimUtrCtrl.text.trim().toUpperCase().replaceAll(RegExp(r'\s+'), '');
    if (utr.length < 6) {
      setState(() => _claimError = 'Valid UTR / Transaction Ref No. daalein (min 6 characters).');
      return;
    }
    final rawGw = gatewayUrl.trim().isNotEmpty ? gatewayUrl.trim() : 'https://onlineearning-portal.onrender.com';
    final cleanGw = rawGw.replaceAll(RegExp(r'/+$'), '');
    setState(() {
      _claimBusy = true;
      _claimError = null;
    });
    try {
      final res = await http
          .post(
            Uri.parse('$cleanGw/api/orders/$oid/claim-utr'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'utr': utr}),
          )
          .timeout(const Duration(seconds: 20));
      final pj = jsonDecode(res.body);
      if (res.statusCode >= 200 && res.statusCode < 300 && pj['ok'] == true && pj['paid'] == true) {
        _gwPollTimer?.cancel();
        if (!mounted) return;
        setState(() {
          _gwStatus = 'PAID';
          _claimError = null;
        });
        final verifiedUtr = (pj['utr'] ?? utr).toString();
        await _submitOrderToAdmin(
          qty: _buyQty,
          unitPrice: unitPrice,
          utr: verifiedUtr,
          gatewayOrderId: oid,
          gatewayTxId: pj['transactionId']?.toString(),
          gatewayPaid: true,
        );
        _claimUtrCtrl.clear();
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('UTR ($verifiedUtr) Auto-Verified ✅ Order Admin ke paas bhej diya gaya hai!')),
        );
      } else {
        if (mounted) {
          setState(() => _claimError = (pj['error'] ?? 'UTR verification failed.').toString());
        }
      }
    } catch (e) {
      if (mounted) setState(() => _claimError = 'Server check error: $e');
    } finally {
      if (mounted) setState(() => _claimBusy = false);
    }
  }

  Future<void> _startGatewayPay(String gatewayUrl, int unitPrice) async {
    final rawGw = gatewayUrl.trim().isNotEmpty ? gatewayUrl.trim() : 'https://onlineearning-portal.onrender.com';
    final cleanGw = rawGw.replaceAll(RegExp(r'/+$'), '');
    final total = _buyQty * unitPrice;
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
          .timeout(const Duration(seconds: 10));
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
          _claimError = null;
        });
        await _upsertPaymentTxn(
          txId: 'TX-$oid',
          purpose: 'gmail_order',
          purposeLabel: 'Buy $_buyQty Approved Gmails',
          amount: amt,
          status: 'Pending',
          method: 'FamApp Gateway',
          gatewayOrderId: oid,
          note: 'Gateway UPI session initiated',
        );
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
            } else if (pj['ok'] == true && (pj['status'] == 'EXPIRED' || pj['status'] == 'FAILED')) {
              _gwPollTimer?.cancel();
              final failSt = pj['status'] == 'EXPIRED' ? 'Expired' : 'Failed';
              if (mounted) setState(() => _gwStatus = pj['status'].toString());
              await _upsertPaymentTxn(
                txId: 'TX-$oid',
                purpose: 'gmail_order',
                purposeLabel: 'Buy $_buyQty Approved Gmails',
                amount: amt,
                status: failSt,
                method: 'FamApp Gateway',
                gatewayOrderId: oid,
                note: 'Gateway returned ${pj['status']} (If bank debited, raise a Payment Complaint)',
              );
            }
          } catch (_) {}
        });
        await launchUrl(Uri.parse(ulink), mode: LaunchMode.externalApplication);
      } else {
        await _upsertPaymentTxn(
          txId: 'TX-FAIL-${DateTime.now().millisecondsSinceEpoch}',
          purpose: 'gmail_order',
          purposeLabel: 'Buy $_buyQty Approved Gmails',
          amount: total.toDouble(),
          status: 'Failed',
          method: 'FamApp Gateway',
          note: 'Gateway session could not start',
        );
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Gateway session start nahi ho saka.')));
        }
      }
    } catch (_) {
      await _upsertPaymentTxn(
        txId: 'TX-ERR-${DateTime.now().millisecondsSinceEpoch}',
        purpose: 'gmail_order',
        purposeLabel: 'Buy $_buyQty Approved Gmails',
        amount: total.toDouble(),
        status: 'Failed',
        method: 'FamApp Gateway',
        note: 'Gateway offline / timeout',
      );
              if (mounted) {
                ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Gateway offline — kuch der baad retry karein.')));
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
        final gwUrl = (cfg['gatewayUrl'] ?? '').toString().trim().isNotEmpty
            ? (cfg['gatewayUrl'] ?? '').toString()
            : 'https://onlineearning-portal.onrender.com';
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
            Row(
              children: [
                const Text('Qty:', style: TextStyle(fontWeight: FontWeight.w800, color: Colors.white70)),
                const SizedBox(width: 8),
                IconButton(
                  onPressed: _buyQty > 1 ? () => setState(() => _buyQty--) : null,
                  icon: const Icon(Icons.remove_circle_outline, color: Color(0xFF38BDF8)),
                ),
                Text('$_buyQty', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900)),
                IconButton(
                  onPressed: () => setState(() => _buyQty++),
                  icon: const Icon(Icons.add_circle_outline, color: Color(0xFF10B981)),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [1, 2, 5, 10, 25, 50, 100]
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
            Container(
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: const Color(0xFF1D4ED8), width: 1.5),
              ),
              clipBehavior: Clip.antiAlias,
              child: Column(
                children: [
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    decoration: const BoxDecoration(
                      gradient: LinearGradient(
                        colors: [Color(0xFF072654), Color(0xFF1A56B8)],
                      ),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text('OE Trusted Checkout ✅', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 13.5)),
                            Text('${upiId} • ${payeeName}', style: const TextStyle(color: Color(0xFFBAE6FD), fontSize: 10.5, fontFamily: 'monospace')),
                          ],
                        ),
                        Text('₹${(_gwAmount ?? total).toStringAsFixed(2)}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 18)),
                      ],
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      children: [
                        const Text(
                          'Scan & Pay UPI QR Code (Auto-Verify)',
                          style: TextStyle(color: Color(0xFF072654), fontWeight: FontWeight.w900, fontSize: 13),
                        ),
                        const SizedBox(height: 8),
                        QrImageView(
                          data: _gwUpiLink ?? fallbackUpi,
                          version: QrVersions.auto,
                          size: 185,
                          backgroundColor: Colors.white,
                        ),
                        const SizedBox(height: 6),
                        const Text(
                          'PhonePe • GPay • Paytm • FamApp • 256-Bit SSL',
                          style: TextStyle(color: Color(0xFF475569), fontSize: 11, fontWeight: FontWeight.w700),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              height: 50,
              child: ElevatedButton.icon(
                style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF2B84EA), foregroundColor: Colors.white),
                onPressed: _gwBusy ? null : () => _startGatewayPay(gwUrl, unitPrice),
                icon: const Icon(Icons.qr_code_scanner),
                label: Text(
                  _gwBusy
                      ? 'Creating Live QR Session...'
                      : _gwOrderId == null
                          ? 'Generate Live Auto-Verify QR (₹$total)'
                          : 'Start New Auto-Verify Session (₹$total)',
                  style: const TextStyle(fontWeight: FontWeight.w900),
                ),
              ),
            ),
            if (_gwOrderId != null) ...[
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: _gwStatus == 'PAID' ? const Color(0xFF064E3B) : const Color(0xFF131C31),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: _gwStatus == 'PAID' ? const Color(0xFF10B981) : const Color(0xFF38BDF8)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Session: $_gwOrderId • Amount: ₹${(_gwAmount ?? total).toStringAsFixed(2)} • $_gwStatus',
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                    if (_gwStatus == 'PAID') ...[
                      const SizedBox(height: 6),
                      const Text(
                        '✅ Auto-Verified Payment Received! Order Admin ke paas bhej diya gaya hai.',
                        style: TextStyle(color: Color(0xFF6EE7B7), fontWeight: FontWeight.w700, fontSize: 12),
                      ),
                    ] else ...[
                      const SizedBox(height: 6),
                      if (_gwUpiLink != null)
                        Wrap(
                          spacing: 8,
                          children: [
                            ElevatedButton.icon(
                              style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF0284C7), foregroundColor: Colors.white),
                              onPressed: () => launchUrl(Uri.parse(_gwUpiLink!), mode: LaunchMode.externalApplication),
                              icon: const Icon(Icons.open_in_new, size: 16),
                              label: const Text('Pay in UPI App'),
                            ),
                            TextButton.icon(
                              onPressed: () async {
                                final oid = _gwOrderId!;
                                _gwPollTimer?.cancel();
                                await _upsertPaymentTxn(
                                  txId: 'TX-$oid',
                                  purpose: 'gmail_order',
                                  purposeLabel: 'Buy $_buyQty Approved Gmails',
                                  amount: (_gwAmount ?? total).toDouble(),
                                  status: 'Failed',
                                  method: 'FamApp Gateway',
                                  gatewayOrderId: oid,
                                  note: 'Buyer reported payment failed / deducted',
                                );
                                if (!mounted) return;
                                setState(() {
                                  _gwStatus = 'FAILED';
                                  _cmpTxnId = 'TX-$oid';
                                  _tabIndex = 2;
                                });
                              },
                              icon: const Icon(Icons.report_problem, size: 16, color: Color(0xFFF43F5E)),
                              label: const Text('Failed? Complain', style: TextStyle(color: Color(0xFFF43F5E))),
                            ),
                          ],
                        ),
                      const Divider(color: Color(0xFF22304D), height: 22),
                      const Text(
                        'Paid via QR, Auto-Verify nahi hua? UTR No. daalkar verify karein (1 UTR = 1 Use Anti-Fraud):',
                        style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: Color(0xFFFCD34D)),
                      ),
                      const SizedBox(height: 8),
                      if (_claimError != null) ...[
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(10),
                          margin: const EdgeInsets.only(bottom: 8),
                          decoration: BoxDecoration(
                            color: const Color(0xFFEF4444).withValues(alpha: 0.16),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: const Color(0xFFF43F5E)),
                          ),
                          child: Text(_claimError!, style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 11.5, fontWeight: FontWeight.w700)),
                        ),
                      ],
                      TextField(
                        controller: _claimUtrCtrl,
                        decoration: InputDecoration(
                          labelText: 'Enter 12-Digit UTR / Transaction ID *',
                          hintText: 'e.g. 612345678901 or FMPIB...',
                          filled: true,
                          fillColor: const Color(0xFF070D1A),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        ),
                      ),
                      const SizedBox(height: 8),
                      SizedBox(
                        width: double.infinity,
                        height: 46,
                        child: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white),
                          onPressed: _claimBusy ? null : () => _claimUtrViaGateway(gwUrl, unitPrice),
                          icon: const Icon(Icons.verified_user, size: 17),
                          label: Text(_claimBusy ? 'Checking FamApp Statement...' : 'Verify UTR & Complete Order', style: const TextStyle(fontWeight: FontWeight.w900)),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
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

  Future<void> _pickComplaintProof() async {
    try {
      final picker = ImagePicker();
      final picked = await picker.pickImage(source: ImageSource.gallery, maxWidth: 900, imageQuality: 70);
      if (picked == null) return;
      final bytes = await picked.readAsBytes();
      final dataUrl = 'data:image/jpeg;base64,${base64Encode(bytes)}';
      if (dataUrl.length > 155000) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Image size badi hai — chhoti screenshot select karein.')),
          );
        }
        return;
      }
      if (mounted) setState(() => _cmpProofB64 = dataUrl);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Image pick error: $e')));
      }
    }
  }

  Future<void> _submitPaymentComplaint(List<Map<String, dynamic>> txList) async {
    final msg = _cmpMsgCtrl.text.trim();
    if (msg.length < 6) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Apni payment problem kam se kam 6 characters me likhein.')));
      return;
    }
    if (_cmpReason == 'Other' && _cmpOtherCtrl.text.trim().length < 3) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Other reason me apni issue summary likhein.')));
      return;
    }
    setState(() => _cmpBusy = true);
    try {
      final pickedTx = txList.where((t) => t['id'].toString() == _cmpTxnId).firstOrNull;
      final finalReason = _cmpReason == 'Other' ? 'Other: ${_cmpOtherCtrl.text.trim()}' : _cmpReason;
      final id = 'PAYCMP-${DateTime.now().millisecondsSinceEpoch}';
      final subject = pickedTx != null
          ? 'Payment Issue: ₹${pickedTx['amount'] ?? ''} (${pickedTx['status'] ?? ''})'
          : 'Payment Issue: $finalReason'.substring(0, ('Payment Issue: $finalReason').length.clamp(0, 100));
      final body = <String, dynamic>{
        'id': id,
        'userId': widget.uid,
        'userName': widget.buyerName,
        'category': 'Payment: $finalReason',
        'subject': subject,
        'message': msg,
        'status': 'Open',
        'createdLabel': _nowLabel(),
        'complaintKind': 'payment',
        if (pickedTx != null) 'paymentTxnId': pickedTx['id'].toString(),
        if (pickedTx != null && (pickedTx['gatewayOrderId'] ?? '').toString().isNotEmpty)
          'paymentOrderId': pickedTx['gatewayOrderId'].toString(),
        if (pickedTx != null) 'paymentAmount': (pickedTx['amount'] as num?)?.toDouble() ?? 0,
        if (pickedTx != null) 'paymentStatus': (pickedTx['status'] ?? '').toString(),
        'paymentReason': _cmpReason,
        if (_cmpReason == 'Other') 'otherReasonText': _cmpOtherCtrl.text.trim(),
        if (pickedTx != null && (pickedTx['utrNumber'] ?? '').toString().isNotEmpty)
          'paymentUtr': pickedTx['utrNumber'].toString(),
        if (_cmpProofB64.isNotEmpty) 'proofImage': _cmpProofB64,
      };
      await FirebaseFirestore.instance.collection('complaints').doc(id).set({
        ...body,
        'createdAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      });
      try {
        final token = await FirebaseAuth.instance.currentUser?.getIdToken();
        final q = token != null && token.isNotEmpty ? '?auth=${Uri.encodeComponent(token)}' : '';
        await http.put(
          Uri.parse('${BuyerFirebaseOptions.rtdbBaseUrl}/earningPlatform/complaints/$id.json$q'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode(body),
        );
      } catch (_) {}
      if (!mounted) return;
      _cmpMsgCtrl.clear();
      _cmpOtherCtrl.clear();
      setState(() => _cmpProofB64 = '');
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Payment Complaint ($id) Admin ko bhej di gayi hai!')),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Complaint submit failed: $e')));
      }
    } finally {
      if (mounted) setState(() => _cmpBusy = false);
    }
  }

  Widget _buildPaymentsAndComplaintsTab() {
    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance
          .collection('users')
          .doc(widget.uid)
          .collection('private')
          .doc('paymentTxns')
          .snapshots(),
      builder: (context, txSnap) {
        return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance.collection('buyerOrders').where('buyerUid', isEqualTo: widget.uid).snapshots(),
          builder: (context, ordSnap) {
            final Map<String, Map<String, dynamic>> merged = {};
            final rawItems = txSnap.data?.data()?['items'];
            if (rawItems is Map) {
              rawItems.forEach((k, v) {
                if (v is Map) merged[k.toString()] = {...v.cast<String, dynamic>(), 'id': k.toString()};
              });
            }
            for (final d in (ordSnap.data?.docs ?? [])) {
              final o = d.data();
              final gwOid = (o['gatewayOrderId'] ?? '').toString();
              final hasMatch = merged.values.any((t) =>
                  (gwOid.isNotEmpty && t['gatewayOrderId'] == gwOid) || t['id'] == 'TX-${d.id}');
              if (!hasMatch) {
                final st = (o['status'] ?? 'Pending').toString();
                final mapped = st == 'Approved' || o['gatewayPaid'] == true ? 'Paid' : (st == 'Rejected' ? 'Failed' : 'Pending');
                merged['ORD-${d.id}'] = {
                  'id': 'ORD-${d.id}',
                  'purposeLabel': 'Buy ${o['qtyRequested'] ?? 0} Approved Gmails',
                  'amount': (o['totalPaidInr'] as num?)?.toDouble() ?? 0,
                  'status': mapped,
                  'method': o['gatewayPaid'] == true ? 'FamApp Gateway' : 'Manual UPI',
                  'gatewayOrderId': gwOid,
                  'utrNumber': (o['utrNumber'] ?? '').toString(),
                  'createdAt': (o['createdAt'] ?? '').toString(),
                  'updatedAtMs': (o['updatedAtMs'] as num?)?.toInt() ?? 0,
                };
              }
            }
            final txList = merged.values.toList()
              ..sort((a, b) => ((b['updatedAtMs'] as num?)?.toInt() ?? 0).compareTo((a['updatedAtMs'] as num?)?.toInt() ?? 0));

            final paidTotal = txList
                .where((t) => t['status'] == 'Paid')
                .fold<double>(0, (s, t) => s + ((t['amount'] as num?)?.toDouble() ?? 0));
            final failCount = txList.where((t) => t['status'] == 'Failed' || t['status'] == 'Expired').length;

            final selectedValid = txList.any((t) => t['id'].toString() == _cmpTxnId) ? _cmpTxnId : '';

            return ListView(
              padding: const EdgeInsets.all(14),
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xFF064E3B).withValues(alpha: 0.45),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.4)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text('Total Paid', style: TextStyle(fontSize: 10.5, color: Color(0xFF6EE7B7))),
                            Text('₹${paidTotal.toStringAsFixed(2)}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900)),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xFF7F1D1D).withValues(alpha: 0.35),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: const Color(0xFFF43F5E).withValues(alpha: 0.4)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text('Failed / Expired', style: TextStyle(fontSize: 10.5, color: Color(0xFFFCA5A5))),
                            Text('$failCount txns', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900)),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                const Text('My Payment History (Paid, Pending & Failed)', style: TextStyle(fontWeight: FontWeight.w900, color: Color(0xFF38BDF8))),
                const SizedBox(height: 6),
                if (txList.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 12),
                    child: Text('Koi payment attempt abhi record nahi hua hai.', style: TextStyle(color: Colors.white54, fontSize: 12)),
                  )
                else
                  ...txList.map((t) {
                    final st = (t['status'] ?? 'Pending').toString();
                    final c = st == 'Paid'
                        ? const Color(0xFF10B981)
                        : (st == 'Failed' || st == 'Expired' || st == 'Cancelled'
                            ? const Color(0xFFF43F5E)
                            : const Color(0xFFF59E0B));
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
                                Text('${t['purposeLabel'] ?? 'Payment'} • ₹${t['amount'] ?? 0}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5)),
                                Text('${t['id']} • ${t['method'] ?? ''}', style: const TextStyle(fontSize: 10.5, color: Colors.white60)),
                                if ((t['utrNumber'] ?? '').toString().isNotEmpty)
                                  Text('UTR: ${t['utrNumber']}', style: const TextStyle(fontSize: 10.5, color: Color(0xFF6EE7B7))),
                              ],
                            ),
                          ),
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              Text(st, style: TextStyle(color: c, fontWeight: FontWeight.w900, fontSize: 11.5)),
                              TextButton(
                                style: TextButton.styleFrom(padding: EdgeInsets.zero, minimumSize: const Size(60, 26)),
                                onPressed: () => setState(() => _cmpTxnId = t['id'].toString()),
                                child: const Text('Complain', style: TextStyle(fontSize: 11, color: Color(0xFFF59E0B))),
                              ),
                            ],
                          ),
                        ],
                      ),
                    );
                  }),
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: const Color(0xFF131C31),
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: const Color(0xFFF59E0B).withValues(alpha: 0.45)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Row(
                        children: [
                          Icon(Icons.report_problem, color: Color(0xFFF59E0B), size: 18),
                          SizedBox(width: 6),
                          Text('Raise Payment-Related Complaint', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 14)),
                        ],
                      ),
                      const SizedBox(height: 10),
                      DropdownButtonFormField<String>(
                        value: selectedValid,
                        isExpanded: true,
                        dropdownColor: const Color(0xFF0F172A),
                        decoration: InputDecoration(
                          labelText: 'Choose Transaction',
                          filled: true,
                          fillColor: const Color(0xFF070D1A),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        ),
                        items: [
                          const DropdownMenuItem(value: '', child: Text('-- Not Listed / General Payment Issue --', style: TextStyle(fontSize: 12))),
                          ...txList.map((t) => DropdownMenuItem(
                                value: t['id'].toString(),
                                child: Text('₹${t['amount']} [${t['status']}] ${t['purposeLabel']}', overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12)),
                              )),
                        ],
                        onChanged: (v) => setState(() => _cmpTxnId = v ?? ''),
                      ),
                      const SizedBox(height: 10),
                      DropdownButtonFormField<String>(
                        value: _cmpReason,
                        isExpanded: true,
                        dropdownColor: const Color(0xFF0F172A),
                        decoration: InputDecoration(
                          labelText: 'Issue Reason',
                          filled: true,
                          fillColor: const Color(0xFF070D1A),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        ),
                        items: _kPaymentComplaintReasons
                            .map((r) => DropdownMenuItem(value: r, child: Text(r, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12))))
                            .toList(),
                        onChanged: (v) => setState(() => _cmpReason = v ?? _kPaymentComplaintReasons.first),
                      ),
                      if (_cmpReason == 'Other') ...[
                        const SizedBox(height: 10),
                        TextField(
                          controller: _cmpOtherCtrl,
                          decoration: InputDecoration(
                            labelText: 'Explain Other Reason *',
                            filled: true,
                            fillColor: const Color(0xFF070D1A),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                        ),
                      ],
                      const SizedBox(height: 10),
                      TextField(
                        controller: _cmpMsgCtrl,
                        maxLines: 3,
                        decoration: InputDecoration(
                          labelText: 'Explain Problem (Amount, Bank, Time, UTR) *',
                          filled: true,
                          fillColor: const Color(0xFF070D1A),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        ),
                      ),
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          Expanded(
                            child: OutlinedButton.icon(
                              onPressed: _pickComplaintProof,
                              icon: const Icon(Icons.upload_file, size: 17),
                              label: Text(_cmpProofB64.isEmpty ? 'Attach Screenshot Proof' : 'Proof Attached ✅'),
                            ),
                          ),
                          if (_cmpProofB64.isNotEmpty)
                            IconButton(
                              onPressed: () => setState(() => _cmpProofB64 = ''),
                              icon: const Icon(Icons.close, color: Color(0xFFF43F5E)),
                            ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      SizedBox(
                        width: double.infinity,
                        height: 46,
                        child: ElevatedButton(
                          style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFF59E0B), foregroundColor: const Color(0xFF070D1A)),
                          onPressed: _cmpBusy ? null : () => _submitPaymentComplaint(txList),
                          child: Text(_cmpBusy ? 'Submitting...' : 'Submit Payment Complaint', style: const TextStyle(fontWeight: FontWeight.w900)),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                const Text('My Complaints Status', style: TextStyle(fontWeight: FontWeight.w900, color: Color(0xFF38BDF8))),
                const SizedBox(height: 6),
                StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                  stream: FirebaseFirestore.instance.collection('complaints').where('userId', isEqualTo: widget.uid).snapshots(),
                  builder: (_, cSnap) {
                    final list = (cSnap.data?.docs ?? []).map((d) => {...d.data(), 'id': d.id}).toList()
                      ..sort((a, b) => b['id'].toString().compareTo(a['id'].toString()));
                    if (list.isEmpty) {
                      return const Text('Abhi koi payment complaint submit nahi hui.', style: TextStyle(color: Colors.white54, fontSize: 12));
                    }
                    return Column(
                      children: list.map((c) {
                        final st = (c['status'] ?? 'Open').toString();
                        return Container(
                          margin: const EdgeInsets.only(bottom: 8),
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(color: const Color(0xFF131C31), borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFF22304D))),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Expanded(child: Text((c['subject'] ?? c['category'] ?? 'Complaint').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5))),
                                  Text(st, style: TextStyle(fontWeight: FontWeight.w900, fontSize: 11, color: st == 'Resolved' ? const Color(0xFF10B981) : const Color(0xFFF59E0B))),
                                ],
                              ),
                              const SizedBox(height: 4),
                              Text((c['message'] ?? '').toString(), style: const TextStyle(fontSize: 11.5, color: Colors.white70)),
                              if ((c['reply'] ?? '').toString().isNotEmpty) ...[
                                const SizedBox(height: 6),
                                Text('Admin Reply: ${c['reply']}', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: Color(0xFF6EE7B7))),
                              ],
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
      },
    );
  }

  Widget _buildBuyerProfileTab() {
    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance.collection('users').doc(widget.uid).snapshots(),
      builder: (_, userSnap) {
        final uData = userSnap.data?.data() ?? const <String, dynamic>{};
        final photoUrl = (uData['photoURL'] ?? FirebaseAuth.instance.currentUser?.photoURL ?? '').toString().trim();
        final phone = (uData['phone'] ?? uData['mobile'] ?? widget.profile['userPhone'] ?? 'Not Set').toString();
        final email = widget.buyerEmail.isNotEmpty ? widget.buyerEmail : (uData['email'] ?? '').toString();
        final name = widget.buyerName.isNotEmpty ? widget.buyerName : (uData['name'] ?? 'Buyer').toString();

        return ListView(
          padding: const EdgeInsets.all(14),
          children: [
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: const Color(0xFF131C31),
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.45)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      CircleAvatar(
                        radius: 28,
                        backgroundColor: const Color(0xFF064E3B),
                        backgroundImage: photoUrl.startsWith('http') ? NetworkImage(photoUrl) : null,
                        child: !photoUrl.startsWith('http')
                            ? Text(
                                name.isNotEmpty ? name[0].toUpperCase() : 'B',
                                style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: Color(0xFF34D399)),
                              )
                            : null,
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Flexible(
                                  child: Text(name, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900, color: Colors.white), overflow: TextOverflow.ellipsis),
                                ),
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                                  decoration: BoxDecoration(color: const Color(0xFF10B981).withValues(alpha: 0.2), borderRadius: BorderRadius.circular(8)),
                                  child: const Text('Locked 🔒', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Color(0xFF34D399))),
                                ),
                              ],
                            ),
                            const SizedBox(height: 2),
                            Text(email, style: const TextStyle(fontSize: 11.5, color: Color(0xFF38BDF8))),
                            Text('+91 $phone • Approved Buyer', style: const TextStyle(fontSize: 11, color: Colors.white60)),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  _lockedInfoTile('Full Name', name),
                  _lockedInfoTile('Phone No.', phone),
                  _lockedInfoTile('Email', email),
                  const SizedBox(height: 6),
                  const Text(
                    '🔒 Profile Image, Name, Phone No. aur Email permanent Read-Only hain. Sirf password change kiya ja sakta hai.',
                    style: TextStyle(fontSize: 11, color: Colors.white60),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: const Color(0xFF131C31),
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: const Color(0xFF22304D)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Change Buyer Password', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900, color: Colors.white)),
                  const SizedBox(height: 10),
                  if (_pwdErr != null) ...[
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(10),
                      margin: const EdgeInsets.only(bottom: 10),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF43F5E).withValues(alpha: 0.16),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: const Color(0xFFF43F5E)),
                      ),
                      child: Text(_pwdErr!, style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 11.5, fontWeight: FontWeight.w700)),
                    ),
                  ],
                  TextField(
                    controller: _curPwdCtrl,
                    obscureText: true,
                    decoration: InputDecoration(
                      labelText: 'Current Password (if requested)',
                      filled: true,
                      fillColor: const Color(0xFF070D1A),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _newPwdCtrl,
                    obscureText: true,
                    decoration: InputDecoration(
                      labelText: 'New Password (min 6 chars) *',
                      filled: true,
                      fillColor: const Color(0xFF070D1A),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _confPwdCtrl,
                    obscureText: true,
                    decoration: InputDecoration(
                      labelText: 'Confirm New Password *',
                      filled: true,
                      fillColor: const Color(0xFF070D1A),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    height: 46,
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white),
                      onPressed: _pwdBusy
                          ? null
                          : () async {
                              final np = _newPwdCtrl.text.trim();
                              if (np.length < 6) {
                                setState(() => _pwdErr = 'New password kam se kam 6 characters ka daalein.');
                                return;
                              }
                              if (np != _confPwdCtrl.text.trim()) {
                                setState(() => _pwdErr = 'New aur Confirm Password match nahi kar rahe.');
                                return;
                              }
                              setState(() {
                                _pwdBusy = true;
                                _pwdErr = null;
                              });
                              try {
                                final cu = FirebaseAuth.instance.currentUser;
                                if (cu == null) throw Exception('Not signed in');
                                if (_curPwdCtrl.text.trim().isNotEmpty && (cu.email ?? '').isNotEmpty) {
                                  final cred = EmailAuthProvider.credential(email: cu.email!, password: _curPwdCtrl.text.trim());
                                  await cu.reauthenticateWithCredential(cred);
                                }
                                await cu.updatePassword(np);
                                _curPwdCtrl.clear();
                                _newPwdCtrl.clear();
                                _confPwdCtrl.clear();
                                if (mounted) {
                                  setState(() => _pwdBusy = false);
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(content: Text('Buyer Password updated securely ✅')),
                                  );
                                }
                              } catch (e) {
                                final s = e.toString();
                                if (mounted) {
                                  setState(() {
                                    _pwdBusy = false;
                                    _pwdErr = s.contains('requires-recent-login')
                                        ? 'Security Check: Please enter Current Password above OR logout & login again.'
                                        : s.replaceAll('FirebaseAuthException:', '').trim();
                                  });
                                }
                              }
                            },
                      icon: const Icon(Icons.vpn_key, size: 17),
                      label: Text(_pwdBusy ? 'Updating...' : 'Update Buyer Password', style: const TextStyle(fontWeight: FontWeight.w900)),
                    ),
                  ),
                ],
              ),
            ),
          ],
        );
      },
    );
  }

  Widget _lockedInfoTile(String label, String val) => Container(
        margin: const EdgeInsets.only(bottom: 7),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        decoration: BoxDecoration(
          color: const Color(0xFF070D1A),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: const Color(0xFF22304D)),
        ),
        child: Row(
          children: [
            SizedBox(width: 74, child: Text('$label:', style: const TextStyle(fontSize: 11.5, color: Colors.white54, fontWeight: FontWeight.w700))),
            Expanded(child: Text(val, style: const TextStyle(fontSize: 12, color: Colors.white, fontWeight: FontWeight.w700), overflow: TextOverflow.ellipsis)),
            const Icon(Icons.lock, size: 13, color: Color(0xFF34D399)),
          ],
        ),
      );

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
        type: BottomNavigationBarType.fixed,
        backgroundColor: const Color(0xFF0F172A),
        selectedItemColor: const Color(0xFF10B981),
        unselectedItemColor: Colors.white54,
        selectedFontSize: 11,
        unselectedFontSize: 10.5,
        currentIndex: _tabIndex,
        onTap: (i) => setState(() => _tabIndex = i),
        items: const [
          BottomNavigationBarItem(icon: Icon(Icons.vpn_key), label: 'My Vault'),
          BottomNavigationBarItem(icon: Icon(Icons.shopping_bag), label: 'Buy Gmails'),
          BottomNavigationBarItem(icon: Icon(Icons.receipt_long), label: 'Payments'),
          BottomNavigationBarItem(icon: Icon(Icons.person), label: 'Profile'),
        ],
      ),
      body: _tabIndex == 1
          ? _buildBuyGmailsTab()
          : _tabIndex == 2
              ? _buildPaymentsAndComplaintsTab()
              : _tabIndex == 3
                  ? _buildBuyerProfileTab()
                  : Column(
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
