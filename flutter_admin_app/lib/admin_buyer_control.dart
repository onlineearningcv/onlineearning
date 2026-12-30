import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;

import 'admin_vault_and_bonus.dart';
import 'firebase_options.dart';

const Color _kBg = Color(0xFF030A17);
const Color _kCard = Color(0xFF081426);
const Color _kBorder = Color(0xFF1E3A5F);
const Color _kEmerald = Color(0xFF10B981);
const Color _kSky = Color(0xFF38BDF8);
const Color _kAmber = Color(0xFFF59E0B);
const Color _kRose = Color(0xFFF43F5E);
const Color _kIndigo = Color(0xFF6366F1);

class AdminBuyerControlTab extends StatefulWidget {
  final List<Map<String, dynamic>> users;
  final List<Map<String, dynamic>> submissions;
  final List<Map<String, dynamic>> buyerProfiles;
  final List<Map<String, dynamic>> buyerGmails;
  final Future<void> Function() onRefreshRtdb;

  const AdminBuyerControlTab({
    super.key,
    required this.users,
    required this.submissions,
    required this.buyerProfiles,
    required this.buyerGmails,
    required this.onRefreshRtdb,
  });

  @override
  State<AdminBuyerControlTab> createState() => _AdminBuyerControlTabState();
}

class _AdminBuyerControlTabState extends State<AdminBuyerControlTab> {
  String _promoteUid = '';
  String _selectedOrderId = '';
  String _poolSearch = '';
  final Set<String> _pickedSubIds = {};

  String _auditBuyerUid = 'all';
  String _auditSearch = '';
  final Set<String> _pickedLedgerIds = {};
  String _transferTargetUid = '';
  bool _busy = false;

  String _nowStamp() {
    final now = DateTime.now();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    final h12 = now.hour % 12 == 0 ? 12 : now.hour % 12;
    final ampm = now.hour >= 12 ? 'pm' : 'am';
    return '${now.day.toString().padLeft(2, '0')} ${months[now.month - 1]} ${now.year}, $h12:${now.minute.toString().padLeft(2, '0')} $ampm';
  }

  Future<bool> _rtdbWrite(String pathSuffix, String method, [Object? body]) async {
    try {
      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
      final q = token != null && token.isNotEmpty ? '?auth=${Uri.encodeComponent(token)}' : '';
      final uri = Uri.parse('${AdminFirebaseOptions.rtdbBaseUrl}/earningPlatform$pathSuffix.json$q');
      final headers = body != null ? {'Content-Type': 'application/json'} : null;
      final encoded = body != null ? jsonEncode(body) : null;
      http.Response res;
      if (method == 'PUT') {
        res = await http.put(uri, headers: headers, body: encoded).timeout(const Duration(seconds: 8));
      } else if (method == 'PATCH') {
        res = await http.patch(uri, headers: headers, body: encoded).timeout(const Duration(seconds: 8));
      } else {
        res = await http.delete(uri).timeout(const Duration(seconds: 8));
      }
      return res.statusCode >= 200 && res.statusCode < 300;
    } catch (_) {
      return false;
    }
  }

  Map<String, dynamic> _generateAdminOtpFields() {
    final rng = Random.secure();
    final code6 = (100000 + rng.nextInt(900000)).toString();
    final saltBytes = Uint8List.fromList(List<int>.generate(16, (_) => rng.nextInt(256)));
    final salt = base64Encode(saltBytes);
    final hash = sha256HexSync('$salt:OE-ADMIN-VAULT-2026-SEC-V3:$code6');
    return {
      'adminOtpRequired': true,
      'adminOtpVerified': false,
      'adminOtpVerifiedAt': '',
      'adminOtpCode': code6,
      'adminOtpSalt': salt,
      'adminOtpHash': hash,
    };
  }

  Future<void> _reviewOrPromoteBuyer({
    required String uid,
    required String name,
    required String email,
    required String phone,
    required String status,
    String? note,
  }) async {
    setState(() => _busy = true);
    try {
      final stamp = _nowStamp();
      final ms = DateTime.now().millisecondsSinceEpoch;
      final existing = widget.buyerProfiles.where((b) => (b['uid'] ?? b['id']) == uid).firstOrNull;
      final needOtp = status == 'Approved' && existing?['adminOtpVerified'] != true && (existing?['adminOtpHash'] ?? '').toString().isEmpty;
      final otpFields = needOtp ? _generateAdminOtpFields() : <String, dynamic>{};
      final payload = <String, dynamic>{
        ...otpFields,
        'uid': uid,
        'userName': (existing?['userName'] ?? name).toString(),
        'userEmail': (existing?['userEmail'] ?? email).toString(),
        'userPhone': (existing?['userPhone'] ?? phone).toString(),
        'status': status,
        if (existing == null) 'pinConfigured': false,
        if (existing == null) 'requestedAt': stamp,
        if (existing == null) 'assignedCount': 0,
        if (status == 'Approved') 'approvedAt': stamp,
        if (status == 'Approved') 'approvedBy': AdminFirebaseOptions.adminEmail,
        if (note != null) 'note': note,
        'updatedAtMs': ms,
      };

      final rtOk = await _rtdbWrite('/buyerProfiles/$uid', 'PATCH', payload);
      bool fsOk = false;
      try {
        await FirebaseFirestore.instance
            .collection('buyerProfiles')
            .doc(uid)
            .set({...payload, 'updatedAt': FieldValue.serverTimestamp()}, SetOptions(merge: true));
        fsOk = true;
      } catch (_) {}

      await widget.onRefreshRtdb();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            (rtOk || fsOk)
                ? 'Buyer "$name" status set to $status!'
                : 'Failed to update Buyer status (Check rules/quota).',
          ),
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _updateControls(String uid, Map<String, dynamic> patch, String msg) async {
    setState(() => _busy = true);
    try {
      final payload = <String, dynamic>{...patch, 'updatedAtMs': DateTime.now().millisecondsSinceEpoch};
      final rtOk = await _rtdbWrite('/buyerProfiles/$uid', 'PATCH', payload);
      bool fsOk = false;
      try {
        await FirebaseFirestore.instance
            .collection('buyerProfiles')
            .doc(uid)
            .set({...payload, 'updatedAt': FieldValue.serverTimestamp()}, SetOptions(merge: true));
        fsOk = true;
      } catch (_) {}
      await widget.onRefreshRtdb();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text((rtOk || fsOk) ? msg : 'Update failed.')),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _assignGmails(Map<String, dynamic> order, Map<String, dynamic> buyer, List<Map<String, dynamic>> pool) async {
    final chosen = pool.where((s) => _pickedSubIds.contains((s['id'] ?? '').toString())).toList();
    if (chosen.isEmpty) return;

    final orderId = (order['id'] ?? '').toString();
    final orderQty = (order['qtyRequested'] as num?)?.toInt() ?? 0;
    if (orderQty > 0 && chosen.length > orderQty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Paid Order sirf $orderQty Gmails ka hai — usse zyada select na karein.')),
      );
      return;
    }

    final bUid = (buyer['uid'] ?? buyer['id'] ?? '').toString();
    final bName = (buyer['userName'] ?? 'Buyer').toString();
    final cap = (buyer['maxQuota'] as num?)?.toInt() ?? 0;
    final currentAssigned = widget.buyerGmails.where((g) => (g['buyerUid'] ?? '').toString() == bUid).length;
    if (cap > 0 && currentAssigned + chosen.length > cap) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Quota exceeded: Max limit $cap (already $currentAssigned).')),
      );
      return;
    }

    setState(() => _busy = true);
    try {
      final stamp = _nowStamp();
      final ms = DateTime.now().millisecondsSinceEpoch;
      int seq = widget.buyerGmails
          .where((g) => (g['buyerUid'] ?? '').toString() == bUid)
          .fold<int>(0, (m, g) => ((g['seqNo'] as num?)?.toInt() ?? 0) > m ? ((g['seqNo'] as num?)?.toInt() ?? 0) : m);

      final rtPatch = <String, dynamic>{};
      final db = FirebaseFirestore.instance;
      const chunkSize = 200;
      for (int i = 0; i < chosen.length; i += chunkSize) {
        final chunk = chosen.sublist(i, i + chunkSize > chosen.length ? chosen.length : i + chunkSize);
        final batch = db.batch();
        for (final sub in chunk) {
          seq += 1;
          final subId = (sub['id'] ?? '').toString();
          final itemId = 'BG-$bUid-$subId';
          final record = {
            'buyerUid': bUid,
            'submissionId': subId,
            'seqNo': seq,
            'email': (sub['submittedEmail'] ?? '').toString(),
            'password': (sub['submittedPassword'] ?? '').toString(),
            'assignedAt': stamp,
            'updatedAtMs': ms,
          };
          rtPatch['buyerGmails/$itemId'] = record;
          rtPatch['submissions/$subId/soldToBuyerUid'] = bUid;
          rtPatch['submissions/$subId/soldToBuyerName'] = bName;
          rtPatch['submissions/$subId/soldAt'] = stamp;
          batch.set(db.collection('buyerGmails').doc(itemId), {...record, 'assignedAtServer': FieldValue.serverTimestamp()});
          batch.set(
            db.collection('submissions').doc(subId),
            {
              'soldToBuyerUid': bUid,
              'soldToBuyerName': bName,
              'soldAt': stamp,
              'updatedAt': FieldValue.serverTimestamp(),
            },
            SetOptions(merge: true),
          );
        }
        if (i + chunkSize >= chosen.length) {
          rtPatch['buyerProfiles/$bUid/assignedCount'] = seq;
          rtPatch['buyerProfiles/$bUid/updatedAtMs'] = ms;
          if (orderId.isNotEmpty) {
            rtPatch['buyerOrders/$orderId/status'] = 'Approved';
            rtPatch['buyerOrders/$orderId/assignedCount'] = chosen.length;
            rtPatch['buyerOrders/$orderId/reviewedAt'] = stamp;
            rtPatch['buyerOrders/$orderId/updatedAtMs'] = ms;
            batch.set(
              db.collection('buyerOrders').doc(orderId),
              {
                'status': 'Approved',
                'assignedCount': chosen.length,
                'reviewedAt': stamp,
                'updatedAtMs': ms,
                'updatedAt': FieldValue.serverTimestamp(),
              },
              SetOptions(merge: true),
            );
          }
          batch.set(
            db.collection('buyerProfiles').doc(bUid),
            {'assignedCount': seq, 'updatedAtMs': ms, 'updatedAt': FieldValue.serverTimestamp()},
            SetOptions(merge: true),
          );
        }
        try {
          await batch.commit();
        } catch (_) {}
      }
      await _rtdbWrite('', 'PATCH', rtPatch);
      await widget.onRefreshRtdb();
      if (!mounted) return;
      setState(() {
        _pickedSubIds.clear();
        _selectedOrderId = '';
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Payment Verified ✅ ${chosen.length} Gmail(s) assigned to $bName!')),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _bulkUnassign(List<Map<String, dynamic>> items) async {
    if (items.isEmpty) return;
    setState(() => _busy = true);
    try {
      final db = FirebaseFirestore.instance;
      final rtPatch = <String, dynamic>{};
      final touchedBuyers = <String>{};
      const chunkSize = 200;
      for (int i = 0; i < items.length; i += chunkSize) {
        final chunk = items.sublist(i, i + chunkSize > items.length ? items.length : i + chunkSize);
        final batch = db.batch();
        for (final g in chunk) {
          final id = (g['id'] ?? '').toString();
          final bUid = (g['buyerUid'] ?? '').toString();
          final subId = (g['submissionId'] ?? '').toString();
          if (bUid.isNotEmpty) touchedBuyers.add(bUid);
          rtPatch['buyerGmails/$id'] = null;
          batch.delete(db.collection('buyerGmails').doc(id));
          if (subId.isNotEmpty) {
            rtPatch['submissions/$subId/soldToBuyerUid'] = '';
            rtPatch['submissions/$subId/soldToBuyerName'] = '';
            rtPatch['submissions/$subId/soldAt'] = '';
            batch.set(
              db.collection('submissions').doc(subId),
              {'soldToBuyerUid': '', 'soldToBuyerName': '', 'soldAt': ''},
              SetOptions(merge: true),
            );
          }
        }
        try {
          await batch.commit();
        } catch (_) {}
      }
      final removedIds = items.map((e) => (e['id'] ?? '').toString()).toSet();
      final ms = DateTime.now().millisecondsSinceEpoch;
      for (final bUid in touchedBuyers) {
        final rem = widget.buyerGmails
            .where((g) => (g['buyerUid'] ?? '').toString() == bUid && !removedIds.contains((g['id'] ?? '').toString()))
            .length;
        rtPatch['buyerProfiles/$bUid/assignedCount'] = rem;
        rtPatch['buyerProfiles/$bUid/updatedAtMs'] = ms;
        try {
          await db.collection('buyerProfiles').doc(bUid).set({'assignedCount': rem, 'updatedAtMs': ms}, SetOptions(merge: true));
        } catch (_) {}
      }
      await _rtdbWrite('', 'PATCH', rtPatch);
      await widget.onRefreshRtdb();
      if (!mounted) return;
      setState(() => _pickedLedgerIds.clear());
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('${items.length} Gmail(s) unassigned back to Pool!')),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _transferSelected(List<Map<String, dynamic>> items, Map<String, dynamic> toBuyer) async {
    if (items.isEmpty) return;
    final toUid = (toBuyer['uid'] ?? toBuyer['id'] ?? '').toString();
    final toName = (toBuyer['userName'] ?? 'Buyer').toString();
    setState(() => _busy = true);
    try {
      final stamp = _nowStamp();
      final ms = DateTime.now().millisecondsSinceEpoch;
      int seq = widget.buyerGmails
          .where((g) => (g['buyerUid'] ?? '').toString() == toUid)
          .fold<int>(0, (m, g) => ((g['seqNo'] as num?)?.toInt() ?? 0) > m ? ((g['seqNo'] as num?)?.toInt() ?? 0) : m);
      final db = FirebaseFirestore.instance;
      final rtPatch = <String, dynamic>{};
      final batch = db.batch();
      int moved = 0;
      for (final g in items) {
        if ((g['buyerUid'] ?? '').toString() == toUid) continue;
        moved += 1;
        seq += 1;
        final oldId = (g['id'] ?? '').toString();
        final subId = (g['submissionId'] ?? '').toString();
        final newId = subId.isNotEmpty ? 'BG-$toUid-$subId' : 'BG-$toUid-$ms-$seq';
        final rec = {
          'buyerUid': toUid,
          'submissionId': subId,
          'seqNo': seq,
          'email': (g['email'] ?? '').toString(),
          'password': (g['password'] ?? '').toString(),
          'assignedAt': stamp,
          'updatedAtMs': ms,
        };
        rtPatch['buyerGmails/$oldId'] = null;
        rtPatch['buyerGmails/$newId'] = rec;
        batch.delete(db.collection('buyerGmails').doc(oldId));
        batch.set(db.collection('buyerGmails').doc(newId), {...rec, 'assignedAtServer': FieldValue.serverTimestamp()});
        if (subId.isNotEmpty) {
          rtPatch['submissions/$subId/soldToBuyerUid'] = toUid;
          rtPatch['submissions/$subId/soldToBuyerName'] = toName;
          rtPatch['submissions/$subId/soldAt'] = stamp;
          batch.set(
            db.collection('submissions').doc(subId),
            {'soldToBuyerUid': toUid, 'soldToBuyerName': toName, 'soldAt': stamp},
            SetOptions(merge: true),
          );
        }
      }
      try {
        await batch.commit();
      } catch (_) {}
      await _rtdbWrite('', 'PATCH', rtPatch);
      await widget.onRefreshRtdb();
      if (!mounted) return;
      setState(() => _pickedLedgerIds.clear());
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$moved Gmail(s) transferred to $toName!')));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _deleteBuyer(String uid, String name) async {
    final ownGmails = widget.buyerGmails.where((g) => (g['buyerUid'] ?? '').toString() == uid).toList();
    if (ownGmails.isNotEmpty) {
      await _bulkUnassign(ownGmails);
    }
    final ms = DateTime.now().millisecondsSinceEpoch;
    await _rtdbWrite('', 'PATCH', {
      'buyerProfiles/$uid': null,
      'buyerProfilesDeleted/$uid': ms,
    });
    try {
      await FirebaseFirestore.instance.collection('buyerProfiles').doc(uid).delete();
    } catch (_) {}
    await widget.onRefreshRtdb();
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Buyer "$name" deleted & Gmails returned to Pool.')),
      );
    }
  }

  Future<void> _deleteAllBuyers() async {
    if (widget.buyerProfiles.isEmpty) return;
    setState(() => _busy = true);
    try {
      if (widget.buyerGmails.isNotEmpty) {
        await _bulkUnassign(widget.buyerGmails);
      }
      final ms = DateTime.now().millisecondsSinceEpoch;
      final rtPatch = <String, dynamic>{};
      for (final b in widget.buyerProfiles) {
        final uid = (b['uid'] ?? b['id'] ?? '').toString();
        if (uid.isEmpty) continue;
        rtPatch['buyerProfiles/$uid'] = null;
        rtPatch['buyerProfilesDeleted/$uid'] = ms;
        try {
          await FirebaseFirestore.instance.collection('buyerProfiles').doc(uid).delete();
        } catch (_) {}
      }
      await _rtdbWrite('', 'PATCH', rtPatch);
      await widget.onRefreshRtdb();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('All Buyers deleted & all Gmails returned to Pool!')),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _openManageDialog(Map<String, dynamic> b) {
    final uid = (b['uid'] ?? b['id'] ?? '').toString();
    final name = (b['userName'] ?? 'Buyer').toString();
    final quotaCtrl = TextEditingController(text: ((b['maxQuota'] as num?)?.toInt() ?? 0).toString());
    final noteCtrl = TextEditingController(text: (b['adminNote'] ?? '').toString());
    final paused = b['vaultPaused'] == true;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: _kCard,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => Padding(
        padding: EdgeInsets.fromLTRB(18, 18, 18, MediaQuery.of(ctx).viewInsets.bottom + 24),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Manage Buyer — $name', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w900)),
              Text((b['userEmail'] ?? '').toString(), style: const TextStyle(color: _kSky, fontSize: 12)),
              const SizedBox(height: 14),
              TextField(
                controller: quotaCtrl,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(
                  labelText: 'Max Quota Limit (0 = Unlimited)',
                  filled: true,
                  fillColor: _kBg,
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: noteCtrl,
                decoration: InputDecoration(
                  labelText: 'Admin Notice to Buyer',
                  filled: true,
                  fillColor: _kBg,
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                ),
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: _kEmerald, foregroundColor: Colors.white),
                    onPressed: () {
                      Navigator.pop(ctx);
                      _updateControls(
                        uid,
                        {
                          'maxQuota': int.tryParse(quotaCtrl.text.trim()) ?? 0,
                          'adminNote': noteCtrl.text.trim(),
                        },
                        'Quota & Notice saved!',
                      );
                    },
                    child: const Text('Save Quota & Notice'),
                  ),
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(backgroundColor: paused ? _kEmerald : _kAmber, foregroundColor: Colors.white),
                    onPressed: () {
                      Navigator.pop(ctx);
                      _updateControls(uid, {'vaultPaused': !paused}, paused ? 'Vault Resumed!' : 'Vault Paused!');
                    },
                    icon: Icon(paused ? Icons.play_arrow : Icons.pause, size: 16),
                    label: Text(paused ? 'Resume Vault' : 'Pause Vault'),
                  ),
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: _kIndigo, foregroundColor: Colors.white),
                    onPressed: () {
                      Navigator.pop(ctx);
                      _updateControls(uid, {'pinConfigured': false, 'pinSalt': '', 'pinHash': ''}, '12-Digit PIN Reset!');
                    },
                    child: const Text('Reset 12-Digit PIN'),
                  ),
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: _kSky, foregroundColor: _kBg),
                    onPressed: () {
                      Navigator.pop(ctx);
                      _updateControls(
                        uid,
                        {'faceRegistered': false, 'buyerFacePreview': '', 'buyerFaceSig': [], 'buyerFaceRegisteredAt': ''},
                        'Face Capture Reset!',
                      );
                    },
                    child: const Text('Reset Face Lock'),
                  ),
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(backgroundColor: _kRose, foregroundColor: Colors.white),
                    onPressed: () {
                      Navigator.pop(ctx);
                      _deleteBuyer(uid, name);
                    },
                    icon: const Icon(Icons.delete, size: 16),
                    label: const Text('Delete Buyer + Unassign'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final pendingBuyers = widget.buyerProfiles.where((b) => (b['status'] ?? '') == 'Pending').toList();
    final approvedBuyers = widget.buyerProfiles.where((b) => (b['status'] ?? '') == 'Approved').toList();
    final approvedUidSet = approvedBuyers.map((b) => (b['uid'] ?? b['id'] ?? '').toString()).toSet();

    final promotable = widget.users.where((u) {
      final uid = (u['id'] ?? '').toString();
      return (u['role'] ?? '') != 'admin' && !approvedUidSet.contains(uid);
    }).toList();

    final soldSubIds = <String>{};
    for (final bg in widget.buyerGmails) {
      final sId = (bg['submissionId'] ?? '').toString();
      if (sId.isNotEmpty) soldSubIds.add(sId);
    }
    for (final s in widget.submissions) {
      if ((s['soldToBuyerUid'] ?? '').toString().isNotEmpty) {
        soldSubIds.add((s['id'] ?? '').toString());
      }
    }

    final availablePool = widget.submissions.where((s) {
      final st = (s['status'] ?? '').toString().toLowerCase();
      final tc = (s['taskCode'] ?? '').toString().toLowerCase();
      final em = (s['submittedEmail'] ?? '').toString().trim();
      final id = (s['id'] ?? '').toString();
      return st == 'approved' && tc.contains('gmail') && em.isNotEmpty && !soldSubIds.contains(id);
    }).toList();

    final filteredPool = _poolSearch.trim().isEmpty
        ? availablePool
        : availablePool
            .where((s) => (s['submittedEmail'] ?? '').toString().toLowerCase().contains(_poolSearch.trim().toLowerCase()))
            .toList();

    final nameByUid = {for (final b in widget.buyerProfiles) (b['uid'] ?? b['id'] ?? '').toString(): (b['userName'] ?? 'Buyer').toString()};

    final ledgerList = widget.buyerGmails.where((g) {
      if (_auditBuyerUid != 'all' && (g['buyerUid'] ?? '').toString() != _auditBuyerUid) return false;
      if (_auditSearch.trim().isNotEmpty && !(g['email'] ?? '').toString().toLowerCase().contains(_auditSearch.trim().toLowerCase())) return false;
      return true;
    }).toList()
      ..sort((a, b) => ((a['seqNo'] as num?)?.toInt() ?? 0).compareTo((b['seqNo'] as num?)?.toInt() ?? 0));

    return RefreshIndicator(
      onRefresh: widget.onRefreshRtdb,
      child: ListView(
        padding: const EdgeInsets.all(14),
        children: [
          Row(
            children: [
              _statChip('Pending', pendingBuyers.length.toString(), _kAmber),
              const SizedBox(width: 8),
              _statChip('Approved', approvedBuyers.length.toString(), _kEmerald),
              const SizedBox(width: 8),
              _statChip('Pool', availablePool.length.toString(), _kSky),
              const SizedBox(width: 8),
              _statChip('Delivered', widget.buyerGmails.length.toString(), _kIndigo),
            ],
          ),
          const SizedBox(height: 12),

          // Promote existing user card
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: _kCard, borderRadius: BorderRadius.circular(14), border: Border.all(color: _kBorder)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Make User a Buyer (Instant Approve)', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5)),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  initialValue: promotable.any((u) => (u['id'] ?? '').toString() == _promoteUid) ? _promoteUid : null,
                  isExpanded: true,
                  dropdownColor: _kCard,
                  decoration: InputDecoration(
                    hintText: 'Select Existing User...',
                    filled: true,
                    fillColor: _kBg,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  ),
                  items: promotable
                      .map((u) => DropdownMenuItem(
                            value: (u['id'] ?? '').toString(),
                            child: Text('${u['name'] ?? 'User'} (${u['email'] ?? u['phone'] ?? u['id']})', overflow: TextOverflow.ellipsis),
                          ))
                      .toList(),
                  onChanged: (v) => setState(() => _promoteUid = v ?? ''),
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: _kEmerald, foregroundColor: Colors.white),
                    onPressed: (_busy || _promoteUid.isEmpty)
                        ? null
                        : () {
                            final u = widget.users.where((x) => (x['id'] ?? '').toString() == _promoteUid).firstOrNull;
                            if (u == null) return;
                            _reviewOrPromoteBuyer(
                              uid: _promoteUid,
                              name: (u['name'] ?? 'Member').toString(),
                              email: (u['email'] ?? '').toString(),
                              phone: (u['phone'] ?? '').toString(),
                              status: 'Approved',
                              note: 'Approved by Admin App',
                            );
                            setState(() {
                              _promoteUid = '';
                            });
                          },
                    child: const Text('Make Buyer & Approve Now', style: TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),

          // Pending Requests & Directory
          if (pendingBuyers.isNotEmpty) ...[
            Text('Pending Requests (${pendingBuyers.length})', style: const TextStyle(color: _kAmber, fontWeight: FontWeight.w900)),
            const SizedBox(height: 6),
            ...pendingBuyers.map((b) {
              final uid = (b['uid'] ?? b['id'] ?? '').toString();
              return Container(
                margin: const EdgeInsets.only(bottom: 8),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: _kCard, borderRadius: BorderRadius.circular(12), border: Border.all(color: _kAmber)),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('${b['userName'] ?? 'User'} (${b['userEmail'] ?? ''})', style: const TextStyle(fontWeight: FontWeight.w800)),
                    if ((b['note'] ?? '').toString().isNotEmpty)
                      Text('Note: ${b['note']}', style: const TextStyle(fontSize: 11.5, color: Colors.white70)),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(backgroundColor: _kEmerald, foregroundColor: Colors.white),
                            onPressed: _busy
                                ? null
                                : () => _reviewOrPromoteBuyer(
                                      uid: uid,
                                      name: (b['userName'] ?? '').toString(),
                                      email: (b['userEmail'] ?? '').toString(),
                                      phone: (b['userPhone'] ?? '').toString(),
                                      status: 'Approved',
                                    ),
                            child: const Text('Approve'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(backgroundColor: _kRose, foregroundColor: Colors.white),
                            onPressed: _busy
                                ? null
                                : () => _reviewOrPromoteBuyer(
                                      uid: uid,
                                      name: (b['userName'] ?? '').toString(),
                                      email: (b['userEmail'] ?? '').toString(),
                                      phone: (b['userPhone'] ?? '').toString(),
                                      status: 'Rejected',
                                    ),
                            child: const Text('Reject'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              );
            }),
          ],

          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('All Buyers (${widget.buyerProfiles.length})', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 14)),
              if (widget.buyerProfiles.isNotEmpty)
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(backgroundColor: _kRose, foregroundColor: Colors.white, padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6)),
                  onPressed: _busy ? null : _deleteAllBuyers,
                  icon: const Icon(Icons.delete_forever, size: 16),
                  label: Text('Delete All (${widget.buyerProfiles.length})', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                ),
            ],
          ),
          const SizedBox(height: 6),
          if (widget.buyerProfiles.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 16),
              child: Text('Koi buyer request ya profile abhi nahi hai.', textAlign: TextAlign.center, style: TextStyle(color: Colors.white60)),
            )
          else
            ...widget.buyerProfiles.map((b) {
              final uid = (b['uid'] ?? b['id'] ?? '').toString();
              final status = (b['status'] ?? 'Pending').toString();
              final paused = b['vaultPaused'] == true;
              final cnt = widget.buyerGmails.where((g) => (g['buyerUid'] ?? '').toString() == uid).length;
              final cap = (b['maxQuota'] as num?)?.toInt() ?? 0;
              final otpVerified = b['adminOtpVerified'] == true;
              final otpCode = (b['adminOtpCode'] ?? '').toString();
              return Container(
                margin: const EdgeInsets.only(bottom: 8),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: _kCard, borderRadius: BorderRadius.circular(12), border: Border.all(color: paused ? _kAmber : _kBorder)),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('${b['userName'] ?? 'Buyer'} • $cnt${cap > 0 ? '/$cap' : ''}', style: const TextStyle(fontWeight: FontWeight.w800)),
                              Text('${b['userEmail'] ?? ''}', style: const TextStyle(fontSize: 11, color: _kSky)),
                            ],
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(
                            color: (status == 'Approved' ? _kEmerald : _kRose).withValues(alpha: 0.2),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(paused ? '$status (PAUSED)' : status, style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: paused ? _kAmber : (status == 'Approved' ? _kEmerald : _kRose))),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'PIN: ${b['pinConfigured'] == true ? 'Set ✅' : 'Pending'} • Face: ${b['faceRegistered'] == true ? 'Verified ✅' : 'Pending'}',
                      style: const TextStyle(fontSize: 11, color: Colors.white70),
                    ),
                    const SizedBox(height: 4),
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            otpVerified
                                ? '1-Time Admin Code: Verified ✅'
                                : otpCode.isNotEmpty
                                    ? '1-Time Admin Code: $otpCode'
                                    : '1-Time Admin Code: Not Generated',
                            style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: otpVerified ? _kEmerald : _kAmber),
                          ),
                        ),
                        if (!otpVerified && otpCode.isNotEmpty)
                          IconButton(
                            icon: const Icon(Icons.copy, size: 16, color: _kSky),
                            onPressed: () {
                              Clipboard.setData(ClipboardData(text: otpCode));
                              ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Copied Code: $otpCode')));
                            },
                          ),
                        TextButton(
                          onPressed: _busy
                              ? null
                              : () {
                                  final f = _generateAdminOtpFields();
                                  _updateControls(uid, f, 'New 1-Time Code: ${f['adminOtpCode']}');
                                },
                          child: Text(otpCode.isNotEmpty ? 'New OTP' : 'Gen OTP', style: const TextStyle(fontSize: 11)),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        OutlinedButton(
                          onPressed: () => _openManageDialog(b),
                          child: const Text('Manage'),
                        ),
                        OutlinedButton(
                          onPressed: _busy
                              ? null
                              : () => _reviewOrPromoteBuyer(
                                    uid: uid,
                                    name: (b['userName'] ?? '').toString(),
                                    email: (b['userEmail'] ?? '').toString(),
                                    phone: (b['userPhone'] ?? '').toString(),
                                    status: status == 'Approved' ? 'Revoked' : 'Approved',
                                  ),
                          child: Text(status == 'Approved' ? 'Revoke' : 'Approve'),
                        ),
                        ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(backgroundColor: _kRose, foregroundColor: Colors.white),
                          onPressed: _busy ? null : () => _deleteBuyer(uid, (b['userName'] ?? 'Buyer').toString()),
                          icon: const Icon(Icons.delete, size: 14),
                          label: const Text('Delete'),
                        ),
                      ],
                    ),
                  ],
                ),
              );
            }),

          const SizedBox(height: 14),
          // Assign Approved Gmails (Strict Paid Order Required!)
          StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
            stream: FirebaseFirestore.instance.collection('buyerOrders').where('status', isEqualTo: 'Pending').snapshots(),
            builder: (context, ordSnap) {
              final pendingOrders = (ordSnap.data?.docs ?? []).map((d) => {...d.data(), 'id': d.id}).toList();
              final activeOrd = pendingOrders.where((o) => (o['id'] ?? '').toString() == _selectedOrderId).firstOrNull ?? pendingOrders.firstOrNull;
              final orderBuyer = activeOrd == null
                  ? null
                  : (widget.buyerProfiles.where((b) => (b['uid'] ?? b['id']) == activeOrd['buyerUid']).firstOrNull);

              return Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(color: _kCard, borderRadius: BorderRadius.circular(14), border: Border.all(color: _kSky.withValues(alpha: 0.4))),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Assign Approved Gmails (Pool: ${availablePool.length})', style: const TextStyle(fontWeight: FontWeight.w900, color: _kSky)),
                    const SizedBox(height: 4),
                    const Text(
                      'Strict Payment Rule: Bina Verified Paid Buyer Order ke directly Gmails assign nahi honge.',
                      style: TextStyle(fontSize: 11, color: _kAmber, fontWeight: FontWeight.w700),
                    ),
                    const SizedBox(height: 8),
                    if (pendingOrders.isEmpty)
                      const Text(
                        'Abhi koi Pending Paid Buyer Order nahi hai. Buyer ₹25/Gmail pay karega tab yahan request dikhegi.',
                        style: TextStyle(color: Colors.white70, fontSize: 12),
                      )
                    else ...[
                      DropdownButtonFormField<String>(
                        initialValue: activeOrd != null ? (activeOrd['id'] ?? '').toString() : null,
                        isExpanded: true,
                        dropdownColor: _kCard,
                        decoration: InputDecoration(
                          labelText: 'Select Paid Buyer Order Request',
                          filled: true,
                          fillColor: _kBg,
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        ),
                        items: pendingOrders
                            .map((o) => DropdownMenuItem(
                                  value: (o['id'] ?? '').toString(),
                                  child: Text(
                                    '${o['buyerName']} — ${o['qtyRequested']} Gmails (₹${o['totalPaidInr']})',
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ))
                            .toList(),
                        onChanged: (v) {
                          final chosenOrd = pendingOrders.where((o) => (o['id'] ?? '').toString() == v).firstOrNull;
                          final q = (chosenOrd?['qtyRequested'] as num?)?.toInt() ?? 0;
                          final cap = q < filteredPool.length ? q : filteredPool.length;
                          setState(() {
                            _selectedOrderId = v ?? '';
                            _pickedSubIds
                              ..clear()
                              ..addAll(filteredPool.take(cap).map((e) => (e['id'] ?? '').toString()));
                          });
                        },
                      ),
                      const SizedBox(height: 8),
                      ElevatedButton(
                        onPressed: activeOrd == null
                            ? null
                            : () {
                                final n = (activeOrd['qtyRequested'] as num?)?.toInt() ?? 0;
                                final cap = n < filteredPool.length ? n : filteredPool.length;
                                setState(() {
                                  _pickedSubIds
                                    ..clear()
                                    ..addAll(filteredPool.take(cap).map((e) => (e['id'] ?? '').toString()));
                                });
                              },
                        child: Text('Auto-Pick ${(activeOrd?['qtyRequested'] ?? 0)} Paid Gmails'),
                      ),
                      const SizedBox(height: 8),
                      TextField(
                        onChanged: (v) => setState(() => _poolSearch = v),
                        decoration: InputDecoration(
                          prefixIcon: const Icon(Icons.search),
                          hintText: 'Search pool Gmail...',
                          filled: true,
                          fillColor: _kBg,
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        ),
                      ),
                      const SizedBox(height: 8),
                      SizedBox(
                        width: double.infinity,
                        child: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(backgroundColor: _kEmerald, foregroundColor: Colors.white),
                          onPressed: (_busy || _pickedSubIds.isEmpty || activeOrd == null || orderBuyer == null)
                              ? null
                              : () => _assignGmails(activeOrd, orderBuyer, availablePool),
                          icon: const Icon(Icons.add_circle_outline),
                          label: Text('Verify Order & Assign (${_pickedSubIds.length}) Gmails'),
                        ),
                      ),
                    ],
                  ],
                ),
              );
            },
          ),

          const SizedBox(height: 14),
          // Delivered Ledger + Bulk Unassign & Transfer
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: _kCard, borderRadius: BorderRadius.circular(14), border: Border.all(color: _kBorder)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Delivered Gmails (${ledgerList.length})', style: const TextStyle(fontWeight: FontWeight.w900)),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  initialValue: _auditBuyerUid,
                  isExpanded: true,
                  dropdownColor: _kCard,
                  decoration: InputDecoration(
                    labelText: 'Filter by Buyer',
                    filled: true,
                    fillColor: _kBg,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                  ),
                  items: [
                    DropdownMenuItem(value: 'all', child: Text('All Buyers (${widget.buyerGmails.length})')),
                    ...widget.buyerProfiles.map((b) {
                      final uid = (b['uid'] ?? b['id'] ?? '').toString();
                      final c = widget.buyerGmails.where((g) => (g['buyerUid'] ?? '').toString() == uid).length;
                      return DropdownMenuItem(value: uid, child: Text('${b['userName']} ($c)'));
                    }),
                  ],
                  onChanged: (v) => setState(() {
                    _auditBuyerUid = v ?? 'all';
                    _pickedLedgerIds.clear();
                  }),
                ),
                const SizedBox(height: 8),
                TextField(
                  onChanged: (v) => setState(() => _auditSearch = v),
                  decoration: InputDecoration(
                    prefixIcon: const Icon(Icons.search),
                    hintText: 'Search delivered email...',
                    filled: true,
                    fillColor: _kBg,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                  ),
                ),
                if (ledgerList.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      OutlinedButton(
                        onPressed: () {
                          setState(() {
                            if (_pickedLedgerIds.length == ledgerList.length) {
                              _pickedLedgerIds.clear();
                            } else {
                              _pickedLedgerIds
                                ..clear()
                                ..addAll(ledgerList.map((e) => (e['id'] ?? '').toString()));
                            }
                          });
                        },
                        child: Text(_pickedLedgerIds.length == ledgerList.length ? 'Unselect All' : 'Select All (${ledgerList.length})'),
                      ),
                      if (_pickedLedgerIds.isNotEmpty)
                        ElevatedButton(
                          style: ElevatedButton.styleFrom(backgroundColor: _kRose, foregroundColor: Colors.white),
                          onPressed: _busy ? null : () => _bulkUnassign(ledgerList.where((g) => _pickedLedgerIds.contains((g['id'] ?? '').toString())).toList()),
                          child: Text('Unassign (${_pickedLedgerIds.length})'),
                        ),
                      if (_auditBuyerUid != 'all')
                        ElevatedButton(
                          style: ElevatedButton.styleFrom(backgroundColor: _kRose, foregroundColor: Colors.white),
                          onPressed: _busy ? null : () => _bulkUnassign(ledgerList),
                          child: Text('Unassign All (${ledgerList.length})'),
                        ),
                    ],
                  ),
                  if (_pickedLedgerIds.isNotEmpty && approvedBuyers.length >= 2) ...[
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            initialValue: approvedBuyers.any((b) => (b['uid'] ?? b['id']) == _transferTargetUid) ? _transferTargetUid : null,
                            isExpanded: true,
                            dropdownColor: _kCard,
                            decoration: InputDecoration(
                              hintText: 'Transfer to Buyer...',
                              filled: true,
                              fillColor: _kBg,
                              border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                            ),
                            items: approvedBuyers
                                .map((b) => DropdownMenuItem(value: (b['uid'] ?? b['id'] ?? '').toString(), child: Text('${b['userName']}')))
                                .toList(),
                            onChanged: (v) => setState(() => _transferTargetUid = v ?? ''),
                          ),
                        ),
                        const SizedBox(width: 8),
                        ElevatedButton(
                          style: ElevatedButton.styleFrom(backgroundColor: _kIndigo, foregroundColor: Colors.white),
                          onPressed: (_busy || _transferTargetUid.isEmpty)
                              ? null
                              : () {
                                  final target = approvedBuyers.where((b) => (b['uid'] ?? b['id']) == _transferTargetUid).firstOrNull;
                                  if (target == null) return;
                                  _transferSelected(ledgerList.where((g) => _pickedLedgerIds.contains((g['id'] ?? '').toString())).toList(), target);
                                },
                          child: const Text('Transfer'),
                        ),
                      ],
                    ),
                  ],
                  const SizedBox(height: 8),
                  ...ledgerList.take(80).map((g) {
                    final id = (g['id'] ?? '').toString();
                    final picked = _pickedLedgerIds.contains(id);
                    return CheckboxListTile(
                      dense: true,
                      value: picked,
                      onChanged: (_) => setState(() => picked ? _pickedLedgerIds.remove(id) : _pickedLedgerIds.add(id)),
                      title: Text('#${g['seqNo'] ?? ''} ${g['email'] ?? ''}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                      subtitle: Text('Buyer: ${nameByUid[(g['buyerUid'] ?? '').toString()] ?? g['buyerUid']} • ${g['assignedAt'] ?? ''}', style: const TextStyle(fontSize: 10.5)),
                    );
                  }),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _statChip(String label, String val, Color c) => Expanded(
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 8),
          decoration: BoxDecoration(color: _kCard, borderRadius: BorderRadius.circular(10), border: Border.all(color: c.withValues(alpha: 0.45))),
          child: Column(
            children: [
              Text(val, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w900, color: c)),
              Text(label, style: const TextStyle(fontSize: 10, color: Colors.white70)),
            ],
          ),
        ),
      );
}
