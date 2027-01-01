import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import 'firebase_options.dart';
import 'indian_banks.dart';
import 'security_guard.dart';
import 'spin_streak_screen.dart';
import 'user_face_verify.dart';

// Current installed User APK version — compared semantically against GitHub + Firestore + RTDB
const String kAppVersion = 'v2.0.2';
const int kVersionEpoch = 13;
const String kExpectedPackage = 'cv.onlineearning.app';
const String kTrustedReleasePrefix = 'https://github.com/onlineearningcv/onlineearning/releases/';
const String kTgChannel = 'https://t.me/onlineearningdesk';
const String kTgSupport = 'https://t.me/onlineearningcv';
const String kTutorialUrl = 'https://youtube.com/shorts/UIsW3hKA3OY?si=kJV1taCwo5oWXk2u';

const Color kGreenDark = Color(0xFF14532D);
const Color kGreenPrimary = Color(0xFF16A34A);
const Color kGreenBright = Color(0xFF22C55E);
const Color kBgLight = Color(0xFFF3F6F4);
const Color kTextDark = Color(0xFF111827);
const Color kTextMuted = Color(0xFF6B7280);

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp(options: OnlineEarningFirebaseOptions.android);
  FirebaseFirestore.instance.settings = const Settings(
    persistenceEnabled: true,
    cacheSizeBytes: 10 * 1024 * 1024,
  );
  final check = await SecurityGuard.verifyIntegrity(expectedPackage: kExpectedPackage);
  runApp(OnlineEarningUserApp(securityCheck: check));
}

String fmtINR(num value) => '₹${value.toDouble().toStringAsFixed(2)}';

List<Map<String, dynamic>> ensureImageTaskPresent(List<Map<String, dynamic>> list) {
  const removedDefaultIds = {'task_special', 'task_tg', 'task_survey', 'task_image'};
  return list
      .where((t) =>
          t['active'] != false &&
          t['deleted'] != true &&
          !removedDefaultIds.contains((t['id'] ?? '').toString()))
      .toList();
}

// Semantic Version & Multi-Source (GitHub Releases + Firestore + RTDB) Update Checker
List<int> parseUserSemVer(String raw) {
  final clean = raw.trim().replaceFirst(RegExp(r'^[vV]'), '').split('+').first;
  final parts = clean.split('.');
  int p(int i) => i < parts.length ? (int.tryParse(parts[i].replaceAll(RegExp(r'\D'), '')) ?? 0) : 0;
  return [p(0), p(1), p(2)];
}

int compareUserSemVer(String a, String b) {
  final pa = parseUserSemVer(a);
  final pb = parseUserSemVer(b);
  for (int i = 0; i < 3; i++) {
    if (pa[i] != pb[i]) return pa[i].compareTo(pb[i]);
  }
  return 0;
}

Future<Map<String, String>?> fetchLatestUserApkRelease() async {
  String bestVer = '';
  String bestUrl = OnlineEarningFirebaseOptions.apkDownloadUrl;
  String bestNotes = 'New Online Earning APK update is ready with faster loading & bug fixes.';

  void consider(String ver, {String? url, String? notes}) {
    final cleanVer = ver.trim();
    if (cleanVer.isEmpty || cleanVer == 'null') return;
    if (parseUserSemVer(cleanVer).every((n) => n == 0)) return;
    if (bestVer.isEmpty || compareUserSemVer(cleanVer, bestVer) > 0) {
      bestVer = cleanVer.startsWith('v') || cleanVer.startsWith('V') ? cleanVer : 'v$cleanVer';
      bestUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
        rawUrl: url ?? '',
        tag: 'latest-apk',
        filePrefix: 'OnlineEarning',
        version: bestVer,
        defaultUrl: OnlineEarningFirebaseOptions.apkDownloadUrl,
      );
      if (notes != null && notes.trim().isNotEmpty) bestNotes = notes.trim();
    } else if (compareUserSemVer(cleanVer, bestVer) == 0 &&
        url != null &&
        url.contains('OnlineEarning_$bestVer.apk')) {
      bestUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
        rawUrl: url,
        tag: 'latest-apk',
        filePrefix: 'OnlineEarning',
        version: bestVer,
        defaultUrl: OnlineEarningFirebaseOptions.apkDownloadUrl,
      );
    }
  }

  // 1. GitHub Releases API (works even before login!)
  try {
    final ghRes = await http
        .get(
          Uri.parse('https://api.github.com/repos/onlineearningcv/onlineearning/releases/tags/latest-apk'),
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
          final exactName = 'OnlineEarning_$verStr.apk';
          if (assets is List) {
            for (final a in assets.whereType<Map>()) {
              final aname = (a['name'] ?? '').toString();
              final dl = (a['browser_download_url'] ?? '').toString();
              if (dl.startsWith(kTrustedReleasePrefix) &&
                  (aname == exactName || (assetUrl == null && aname == 'OnlineEarning.apk'))) {
                assetUrl = dl;
              }
            }
          }
          assetUrl ??= 'https://github.com/onlineearningcv/onlineearning/releases/download/latest-apk/$exactName';
          consider(verStr, url: assetUrl, notes: (rel['body'] ?? '').toString());
        }
      }
    }
  } catch (_) {}

  // 2. Firestore settings/portal (ignore pre-reset epoch < 2 legacy version numbers)
  try {
    final fsSnap = await FirebaseFirestore.instance.collection('settings').doc('portal').get().timeout(const Duration(seconds: 6));
    if (fsSnap.exists) {
      final fsData = fsSnap.data();
      final fsEpoch = (fsData?['versionEpoch'] as num?)?.toInt() ?? 0;
      final fsVer = (fsData?['userApkVersion'] ?? '').toString().trim();
      if (fsVer.isNotEmpty && fsEpoch >= kVersionEpoch) {
        final norm = fsVer.startsWith('v') ? fsVer : 'v$fsVer';
        consider(
          norm,
          url: 'https://github.com/onlineearningcv/onlineearning/releases/download/latest-apk/OnlineEarning_$norm.apk',
          notes: 'Update $norm is ready with Native OTA Updater, Bank 25% Tax Withdrawals & Face Shield.',
        );
      }
    }
  } catch (_) {}

  // 3. Firebase RTDB appVersion (authenticated when signed in, requires versionEpoch >= 2)
  try {
    final token = await FirebaseAuth.instance.currentUser?.getIdToken();
    final q = token != null && token.isNotEmpty ? '?auth=${Uri.encodeComponent(token)}' : '';
    final res = await http
        .get(Uri.parse('${OnlineEarningFirebaseOptions.rtdbBaseUrl}/earningPlatform/appVersion.json$q'))
        .timeout(const Duration(seconds: 7));
    if (res.statusCode == 200) {
      final raw = jsonDecode(res.body);
      final rtEpoch = raw is Map ? ((raw['versionEpoch'] as num?)?.toInt() ?? 0) : 0;
      final rtVer = raw is Map ? (raw['version'] ?? raw['appVersion'] ?? '').toString().trim() : '';
      if (rtEpoch >= kVersionEpoch && rtVer.isNotEmpty && rtVer != 'null') {
        final norm = rtVer.startsWith('v') ? rtVer : 'v$rtVer';
        final candidate = (raw as Map)['apkUrl']?.toString().trim() ?? '';
        consider(
          norm,
          url: candidate.isNotEmpty
              ? candidate
              : 'https://github.com/onlineearningcv/onlineearning/releases/download/latest-apk/OnlineEarning_$norm.apk',
          notes: raw['notes']?.toString(),
        );
      }
    }
  } catch (_) {}

  if (bestVer.isEmpty || compareUserSemVer(bestVer, kAppVersion) <= 0) return null;
  return {'version': bestVer, 'url': bestUrl, 'notes': bestNotes};
}

List<Map<String, dynamic>> mergeSubmissionDocs(List<Map<String, dynamic>> fsDocs, List<Map<String, dynamic>> rtdbDocs) {
  final byId = <String, Map<String, dynamic>>{};
  for (final r in rtdbDocs) {
    final id = (r['id'] ?? '').toString();
    if (id.isNotEmpty && r['deletedInRecycleBin'] != true) byId[id] = r;
  }
  for (final f in fsDocs) {
    final id = (f['id'] ?? '').toString();
    if (id.isNotEmpty) byId[id] = f;
  }
  final merged = byId.values.toList();
  merged.sort((a, b) => (b['id'] ?? '').toString().compareTo((a['id'] ?? '').toString()));
  return merged;
}

Future<List<Map<String, dynamic>>> fetchRtdbUserSubmissions(String uid) async {
  try {
    final token = await FirebaseAuth.instance.currentUser?.getIdToken();
    if (token == null || token.isEmpty) return const [];
    final byId = <String, Map<String, dynamic>>{};
    for (final field in const ['userId', 'uid']) {
      final uri = Uri.parse('${OnlineEarningFirebaseOptions.rtdbBaseUrl}/earningPlatform/submissions.json').replace(
        queryParameters: {
          'orderBy': '"$field"',
          'equalTo': '"$uid"',
          'auth': token,
        },
      );
      final res = await http.get(uri).timeout(const Duration(seconds: 7));
      if (res.statusCode == 200) {
        final raw = jsonDecode(res.body);
        if (raw is Map && raw['error'] == null) {
          raw.forEach((k, v) {
            if (v is Map && v['deletedInRecycleBin'] != true) {
              byId[k.toString()] = <String, dynamic>{...Map<String, dynamic>.from(v), 'id': k.toString()};
            }
          });
        }
      }
    }
    return byId.values.toList();
  } catch (_) {
    return const [];
  }
}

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

int _parseMillis(dynamic v) {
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
  final ma = _parseMillis(a['createdAt'] ?? a['timestamp'] ?? a['updatedAt']);
  final mb = _parseMillis(b['createdAt'] ?? b['timestamp'] ?? b['updatedAt']);
  if (ma != mb) return mb.compareTo(ma);
  return (b['id'] ?? '').toString().compareTo((a['id'] ?? '').toString());
}

String normWithdrawStatus(dynamic raw) {
  final s = (raw ?? 'Pending').toString().trim().toLowerCase();
  if (s == 'paid' || s == 'approved' || s == 'completed' || s == 'success') return 'Paid';
  if (s == 'rejected' || s == 'failed' || s == 'declined') return 'Rejected';
  return 'Pending';
}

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

List<Map<String, dynamic>> mergeWithdrawals(List<Map<String, dynamic>> fsDocs, List<Map<String, dynamic>> rtdbDocs) {
  final map = <String, Map<String, dynamic>>{};
  for (final r in rtdbDocs) {
    final id = (r['id'] ?? '').toString();
    if (id.isNotEmpty) map[id] = r;
  }
  for (final f in fsDocs) {
    final id = (f['id'] ?? '').toString();
    if (id.isNotEmpty) map[id] = f;
  }
  final out = map.values.toList()..sort(sortCreatedDesc);
  return out;
}

Future<List<Map<String, dynamic>>> fetchRtdbUserWithdrawals(String uid) async {
  try {
    final token = await FirebaseAuth.instance.currentUser?.getIdToken();
    final qp = <String, String>{
      'orderBy': '"userId"',
      'equalTo': '"$uid"',
      if (token != null && token.isNotEmpty) 'auth': token,
    };
    final uri = Uri.parse('${OnlineEarningFirebaseOptions.rtdbBaseUrl}/earningPlatform/withdrawals.json').replace(queryParameters: qp);
    final res = await http.get(uri).timeout(const Duration(seconds: 7));
    if (res.statusCode != 200) return const [];
    final data = jsonDecode(res.body);
    if (data is! Map || data.containsKey('error')) return const [];
    return data.entries
        .where((e) => e.value is Map)
        .map((e) => <String, dynamic>{...Map<String, dynamic>.from(e.value as Map), 'id': e.key.toString()})
        .toList();
  } catch (_) {
    return const [];
  }
}

String normSubStatus(dynamic raw) {
  final s = (raw ?? 'Pending').toString().trim().toLowerCase();
  if (s == 'approved') return 'Approved';
  if (s == 'rejected' || s == 'failed') return 'Rejected';
  return 'Pending';
}

// ============================================================================
// REALISTIC RANDOM INDIAN IDENTITY GENERATOR (Fixed 2000 DOB — Old Task System)
// ============================================================================
class GeneratedGmailIdentity {
  final String firstName;
  final String lastName;
  final String dob;
  final String email;
  final String password;

  const GeneratedGmailIdentity({
    required this.firstName,
    required this.lastName,
    required this.dob,
    required this.email,
    required this.password,
  });

  String get fullName => '$firstName $lastName';

  Map<String, String> toJson() => {
        'firstName': firstName,
        'lastName': lastName,
        'dob': dob,
        'email': email,
        'password': password,
      };

  static GeneratedGmailIdentity? fromJson(Map<String, dynamic> m) {
    final fn = (m['firstName'] ?? '').toString();
    final ln = (m['lastName'] ?? '').toString();
    final dob = (m['dob'] ?? '').toString();
    final em = (m['email'] ?? '').toString();
    final pw = (m['password'] ?? '').toString();
    if (fn.isEmpty || em.isEmpty || pw.isEmpty) return null;
    return GeneratedGmailIdentity(firstName: fn, lastName: ln, dob: dob, email: em, password: pw);
  }

  static String canonicalizeGmail(String raw) {
    final clean = raw.trim().toLowerCase();
    final atIdx = clean.indexOf('@');
    if (atIdx <= 0) return clean;
    final local = clean.substring(0, atIdx);
    final domain = clean.substring(atIdx + 1);
    if (domain == 'gmail.com' || domain == 'googlemail.com') {
      final base = local.split('+').first.replaceAll('.', '');
      return '$base@gmail.com';
    }
    return '$local@$domain';
  }

  static bool isValidDotlessGmail(String raw) {
    final clean = raw.trim().toLowerCase();
    final atIdx = clean.indexOf('@');
    if (atIdx <= 0) return false;
    final local = clean.substring(0, atIdx);
    final domain = clean.substring(atIdx + 1);
    if (domain != 'gmail.com') return false;
    if (local.contains('.') || local.contains('+')) return false;
    return RegExp(r'^[a-z0-9]{6,30}$').hasMatch(local);
  }

  static String _generateDotlessStem(Random rnd, {int syllables = 5}) {
    const cons = ['b', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'm', 'n', 'p', 'r', 's', 't', 'v', 'w', 'z'];
    const vowels = ['a', 'e', 'i', 'o', 'u'];
    final buf = StringBuffer();
    for (int i = 0; i < syllables; i++) {
      buf.write(cons[rnd.nextInt(cons.length)]);
      buf.write(vowels[rnd.nextInt(vowels.length)]);
    }
    if (rnd.nextBool()) buf.write(vowels[rnd.nextInt(vowels.length)]);
    return buf.toString();
  }

  static String _generateStrongPassword(Random rnd, {int length = 18}) {
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const digits = '23456789';
    const syms = r'!@#$%*-_';
    const all = '$upper$lower$digits$syms';
    final chars = <String>[
      upper[rnd.nextInt(upper.length)],
      upper[rnd.nextInt(upper.length)],
      lower[rnd.nextInt(lower.length)],
      lower[rnd.nextInt(lower.length)],
      digits[rnd.nextInt(digits.length)],
      digits[rnd.nextInt(digits.length)],
      syms[rnd.nextInt(syms.length)],
      syms[rnd.nextInt(syms.length)],
    ];
    while (chars.length < length) {
      chars.add(all[rnd.nextInt(all.length)]);
    }
    for (int i = chars.length - 1; i > 0; i--) {
      final j = rnd.nextInt(i + 1);
      final tmp = chars[i];
      chars[i] = chars[j];
      chars[j] = tmp;
    }
    return chars.join();
  }

  static GeneratedGmailIdentity generate({Set<String> exclude = const {}}) {
    const firstNamesMale = [
      'Aarav', 'Aakash', 'Abhinav', 'Aditya', 'Ajay', 'Alok', 'Aman', 'Amit', 'Anand', 'Anil',
      'Ankit', 'Anmol', 'Anurag', 'Arjun', 'Ashish', 'Avinash', 'Ayush', 'Deepak', 'Devendra',
      'Gaurav', 'Harsh', 'Himanshu', 'Karan', 'Kunal', 'Manish', 'Mayank', 'Mohit', 'Mukesh',
      'Naveen', 'Nikhil', 'Nitin', 'Pankaj', 'Pradeep', 'Prakash', 'Prashant', 'Praveen',
      'Rahul', 'Rajnish', 'Rakesh', 'Ramesh', 'Ravi', 'Rishabh', 'Ritesh', 'Rohit', 'Sachin',
      'Sandeep', 'Sanjay', 'Saurabh', 'Shivam', 'Siddharth', 'Subhash', 'Sujeet', 'Sumit',
      'Suraj', 'Suresh', 'Tarun', 'Varun', 'Vikas', 'Vikram', 'Vinay', 'Vishal', 'Vivek', 'Yash',
    ];
    const firstNamesFemale = [
      'Aarti', 'Aditi', 'Ananya', 'Anjali', 'Ankita', 'Anushka', 'Divya', 'Garima', 'Isha',
      'Jyoti', 'Kajal', 'Khushi', 'Kavita', 'Komal', 'Manisha', 'Meera', 'Megha', 'Neha',
      'Nisha', 'Pooja', 'Pragya', 'Preeti', 'Priya', 'Priyanka', 'Rani', 'Ritu', 'Roshni',
      'Sakshi', 'Shalini', 'Sheetal', 'Shreya', 'Sneha', 'Sonam', 'Sunita', 'Swati', 'Tanya',
    ];
    const lastNames = [
      'Sharma', 'Verma', 'Patel', 'Singh', 'Gupta', 'Yadav', 'Joshi', 'Mehta',
      'Kumar', 'Roy', 'Mishra', 'Pandey', 'Chaudhary', 'Das', 'Jha', 'Thakur',
      'Prasad', 'Sinha', 'Shukla', 'Tiwari', 'Dubey', 'Goswami', 'Tripathi', 'Upadhyay',
      'Sah', 'Mandal', 'Chauhan', 'Malhotra', 'Bansal', 'Kapoor', 'Rathore', 'Maurya',
    ];
    final canonExcluded = exclude.map(canonicalizeGmail).toSet();
    final rnd = Random.secure();
    for (int attempt = 0; attempt < 40; attempt++) {
      final isFem = rnd.nextInt(10) < 3;
      final fn = isFem ? firstNamesFemale[rnd.nextInt(firstNamesFemale.length)] : firstNamesMale[rnd.nextInt(firstNamesMale.length)];
      final ln = lastNames[rnd.nextInt(lastNames.length)];
      final day = (1 + rnd.nextInt(28)).toString().padLeft(2, '0');
      final month = (1 + rnd.nextInt(12)).toString().padLeft(2, '0');
      final stem = _generateDotlessStem(rnd, syllables: 5);
      final sixDigit = 100000 + rnd.nextInt(900000);
      final email = '$stem$sixDigit@gmail.com';
      if (canonExcluded.contains(canonicalizeGmail(email))) continue;
      return GeneratedGmailIdentity(
        firstName: fn,
        lastName: ln,
        dob: '$day/$month/2000',
        email: email,
        password: _generateStrongPassword(rnd, length: 18),
      );
    }
    final fallbackStem = _generateDotlessStem(rnd, syllables: 6);
    final fallbackNum = 100000 + rnd.nextInt(900000);
    return GeneratedGmailIdentity(
      firstName: firstNamesMale[rnd.nextInt(firstNamesMale.length)],
      lastName: lastNames[rnd.nextInt(lastNames.length)],
      dob: '15/06/2000',
      email: '$fallbackStem$fallbackNum@gmail.com',
      password: _generateStrongPassword(rnd, length: 18),
    );
  }
}

class OnlineEarningUserApp extends StatelessWidget {
  final SecurityGuardResult securityCheck;
  const OnlineEarningUserApp({super.key, required this.securityCheck});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Online Earning — Official App',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(seedColor: kGreenPrimary, primary: kGreenPrimary),
        scaffoldBackgroundColor: kBgLight,
        appBarTheme: const AppBarTheme(backgroundColor: kGreenDark, foregroundColor: Colors.white, elevation: 0),
      ),
      home: securityCheck.safe ? const _UserGlobalUpdateGate(child: AuthGate()) : TamperBlockedScreen(reason: securityCheck.reason),
    );
  }
}

class _UserGlobalUpdateGate extends StatefulWidget {
  final Widget child;
  const _UserGlobalUpdateGate({required this.child});

  @override
  State<_UserGlobalUpdateGate> createState() => _UserGlobalUpdateGateState();
}

class _UserGlobalUpdateGateState extends State<_UserGlobalUpdateGate> with WidgetsBindingObserver {
  bool _updateRequired = false;
  String _remoteVer = '';
  String _remoteNotes = '';
  String _remoteUrl = OnlineEarningFirebaseOptions.apkDownloadUrl;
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
    final upd = await fetchLatestUserApkRelease();
    if (!mounted || upd == null) return;
    setState(() {
      _updateRequired = true;
      _remoteVer = upd['version'] ?? '';
      _remoteUrl = upd['url'] ?? OnlineEarningFirebaseOptions.apkDownloadUrl;
      _remoteNotes = upd['notes'] ?? 'New Online Earning update is ready.';
    });
  }

  void _startOtaDownload() {
    final safeUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
      rawUrl: _remoteUrl,
      tag: 'latest-apk',
      filePrefix: 'OnlineEarning',
      version: _remoteVer,
      defaultUrl: OnlineEarningFirebaseOptions.apkDownloadUrl,
    );
    final cleanVer = _remoteVer.replaceAll(RegExp(r'[^0-9A-Za-z._-]'), '_');
    final destFile = cleanVer.isEmpty ? 'OnlineEarning.apk' : 'OnlineEarning_$cleanVer.apk';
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
            _otaError = msg.isNotEmpty
                ? msg
                : 'Please allow "Install unknown apps" permission in Settings, then tap Retry Update.';
          });
        } else {
          setState(() {
            _downloading = false;
            _otaError = msg.isNotEmpty ? msg : 'In-app update interrupted ($status). Tap Retry or open Browser Download.';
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
        backgroundColor: Colors.white,
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                ClipOval(
                  child: Image.asset('assets/logo.png', width: 78, height: 78, fit: BoxFit.cover, errorBuilder: (_, __, ___) => const Icon(Icons.system_update, size: 64, color: kGreenPrimary)),
                ),
                const SizedBox(height: 16),
                Text('New Update Available ($_remoteVer)', textAlign: TextAlign.center, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: kGreenDark)),
                const SizedBox(height: 6),
                Text('Installed: $kAppVersion  →  Latest: $_remoteVer', style: const TextStyle(color: kGreenPrimary, fontWeight: FontWeight.w800, fontSize: 13)),
                const SizedBox(height: 12),
                Text(_remoteNotes, textAlign: TextAlign.center, style: const TextStyle(color: kTextMuted, fontSize: 13, height: 1.45)),
                const SizedBox(height: 20),
                if (_otaError != null) ...[
                  Container(
                    padding: const EdgeInsets.all(12),
                    margin: const EdgeInsets.only(bottom: 14),
                    decoration: BoxDecoration(color: const Color(0xFFFEF2F2), borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFFEF4444))),
                    child: Text(_otaError!, textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFFB91C1C), fontSize: 12, fontWeight: FontWeight.w700)),
                  ),
                ],
                if (_downloading) ...[
                  LinearProgressIndicator(value: _progress / 100, minHeight: 10, borderRadius: BorderRadius.circular(10), color: kGreenPrimary, backgroundColor: const Color(0xFFDCFCE7)),
                  const SizedBox(height: 8),
                  Text(_dlStatus, style: const TextStyle(color: kGreenDark, fontWeight: FontWeight.w700)),
                ] else ...[
                  SizedBox(
                    width: double.infinity,
                    height: 52,
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
                      onPressed: _startOtaDownload,
                      icon: const Icon(Icons.download_for_offline),
                      label: Text(_otaError != null ? 'Retry Auto Update (In-App)' : 'Auto Update (In-App Install)', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                    ),
                  ),
                  const SizedBox(height: 10),
                  SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: kGreenDark,
                        side: const BorderSide(color: kGreenPrimary, width: 1.5),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      onPressed: () {
                        if (!NativeOtaUpdater.canTriggerSingleFallback()) return;
                        final singleUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
                          rawUrl: _remoteUrl,
                          tag: 'latest-apk',
                          filePrefix: 'OnlineEarning',
                          version: _remoteVer,
                          defaultUrl: OnlineEarningFirebaseOptions.apkDownloadUrl,
                        );
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(content: Text('Downloading ONLY OnlineEarning User APK ($_remoteVer)...')),
                        );
                        launchUrl(Uri.parse(singleUrl), mode: LaunchMode.externalApplication);
                      },
                      icon: const Icon(Icons.open_in_browser, color: kGreenDark),
                      label: Text('Download ONLY User APK ($_remoteVer)', style: const TextStyle(color: kGreenDark, fontWeight: FontWeight.w800)),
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

class TamperBlockedScreen extends StatelessWidget {
  final String reason;
  const TamperBlockedScreen({super.key, required this.reason});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0B1120),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const CircleAvatar(
                radius: 40,
                backgroundColor: Color(0xFF7F1D1D),
                child: Icon(Icons.gpp_bad, size: 46, color: Color(0xFFFCA5A5)),
              ),
              const SizedBox(height: 20),
              const Text('Security Alert', style: TextStyle(fontSize: 24, fontWeight: FontWeight.w900, color: Colors.white)),
              const SizedBox(height: 10),
              Text(
                'Modified, cloned, or unsafe environment detected.\n($reason)\n\nPlease install the official Online Earning app only.',
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 13.5, color: Colors.white70, height: 1.5),
              ),
              const SizedBox(height: 24),
              ElevatedButton.icon(
                style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                onPressed: () => launchUrl(Uri.parse(OnlineEarningFirebaseOptions.apkDownloadUrl), mode: LaunchMode.externalApplication),
                icon: const Icon(Icons.download),
                label: const Text('Download Official App'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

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
                    child: Image.asset('assets/logo.png', width: 72, height: 72, fit: BoxFit.cover, errorBuilder: (_, __, ___) => const Icon(Icons.wallet, size: 48, color: kGreenPrimary)),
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
// 1. CLEAN NO-SCROLL LOGIN SCREEN (Persistent Session)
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
    if (!email.contains('@')) {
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
      final cred = await FirebaseAuth.instance.signInWithEmailAndPassword(email: email, password: pass);
      final signedUser = cred.user;
      if (signedUser != null) {
        try {
          final db = FirebaseFirestore.instance;
          final uSnap = await db.collection('users').doc(signedUser.uid).get();
          final ud = uSnap.data();
          if (ud != null) {
            final myCode = (ud['referralCode'] ?? '').toString().trim().toUpperCase();
            if (myCode.isNotEmpty) {
              db.collection('referralCodes').doc(myCode).get().then((rc) {
                if (!rc.exists) {
                  db.collection('referralCodes').doc(myCode).set({
                    'uid': signedUser.uid,
                    'code': myCode,
                    'name': (ud['name'] ?? signedUser.displayName ?? 'Member').toString(),
                    'level1Uid': '',
                    'level2Uid': '',
                    'createdAt': FieldValue.serverTimestamp(),
                  }).catchError((_) {});
                }
              }).catchError((_) {});
            }
            if ((ud['referredBy'] ?? '').toString().trim().isNotEmpty) {
              db.collection('referrals').doc('REF-${signedUser.uid}').update({
                'name': (ud['name'] ?? signedUser.displayName ?? 'Member').toString(),
                if ((ud['email'] ?? signedUser.email ?? '').toString().isNotEmpty)
                  'email': (ud['email'] ?? signedUser.email).toString(),
                if ((ud['phone'] ?? '').toString().isNotEmpty) 'phone': (ud['phone'] ?? '').toString(),
                'loggedIn': true,
                'loggedInAt': nowFormatted(),
                'updatedAt': FieldValue.serverTimestamp(),
              }).catchError((_) {});
            }
          }
        } catch (_) {}
      }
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
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Create Account', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900)),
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
                            final ph = phoneCtrl.text.replaceAll(RegExp(r'\D'), '');
                            if (!em.contains('@') || pw.length < 6) {
                              setS(() => err = 'Valid email & min 6-char password required.');
                              return;
                            }
                            if (ph.isNotEmpty && ph.length != 10) {
                              setS(() => err = 'Enter a valid 10-digit mobile number.');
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
                              final db = FirebaseFirestore.instance;
                              final newUid = cred.user!.uid;
                              final newRefCode = 'OE${100 + (Random.secure().nextInt(899))}';
                              final cleanRefInput = refCtrl.text.trim().toUpperCase().replaceAll(RegExp(r'[^A-Z0-9]'), '');

                              num cfgSignupBonus = 5;
                              num cfgReferralBonus = 2;
                              try {
                                final cfgSnap = await db.collection('settings').doc('portal').get();
                                final cfg = cfgSnap.data();
                                if (cfg != null) {
                                  if (cfg['signupBonus'] is num && (cfg['signupBonus'] as num) >= 0 && (cfg['signupBonus'] as num) <= 50) {
                                    cfgSignupBonus = cfg['signupBonus'] as num;
                                  }
                                  if (cfg['referralBonus'] is num && (cfg['referralBonus'] as num) >= 0 && (cfg['referralBonus'] as num) <= 10) {
                                    cfgReferralBonus = cfg['referralBonus'] as num;
                                  }
                                }
                              } catch (_) {}

                              String l1Uid = '';
                              String l2Uid = '';
                              String l3Uid = '';
                              if (cleanRefInput.isNotEmpty) {
                                try {
                                  final refSnap = await db.collection('referralCodes').doc(cleanRefInput).get();
                                  final rd = refSnap.data();
                                  if (rd != null) {
                                    final cand = (rd['uid'] ?? '').toString();
                                    if (cand.isNotEmpty && cand != newUid) {
                                      l1Uid = cand;
                                      l2Uid = (rd['level1Uid'] ?? '').toString();
                                      l3Uid = (rd['level2Uid'] ?? '').toString();
                                    }
                                  }
                                } catch (_) {}
                              }

                              final batch = db.batch();
                              batch.set(db.collection('users').doc(newUid), {
                                'id': newUid,
                                'appId': em,
                                'name': name,
                                'email': em,
                                'phone': ph,
                                'status': 'active',
                                'role': 'user',
                                'balance': cfgSignupBonus,
                                'pendingHold': 0,
                                'totalEarned': cfgSignupBonus,
                                'referralCode': newRefCode,
                                'referredBy': cleanRefInput,
                                if (l1Uid.isNotEmpty) 'referredByUid': l1Uid,
                                'verifiedGmails': 0,
                                'activeReferrals': 0,
                                'whatsappShares': 0,
                                'specialLoginBoxes': [],
                                'joinedAt': nowFormatted(),
                                'createdAt': FieldValue.serverTimestamp(),
                                'updatedAt': FieldValue.serverTimestamp(),
                              });
                              batch.set(db.collection('referralCodes').doc(newRefCode), {
                                'uid': newUid,
                                'code': newRefCode,
                                'name': name,
                                'level1Uid': l1Uid,
                                'level2Uid': l2Uid,
                                'createdAt': FieldValue.serverTimestamp(),
                              });
                              if (cfgSignupBonus > 0) {
                                batch.set(db.collection('bonusClaims').doc('SIGNUP-$newUid'), {
                                  'userId': newUid,
                                  'userName': name,
                                  'userEmail': em,
                                  'type': 'signup',
                                  'amount': cfgSignupBonus,
                                  'note': 'New User Welcome Signup Bonus',
                                  'status': 'Credited',
                                  'createdAt': nowFormatted(),
                                  'reviewedAt': nowFormatted(),
                                  'createdAtServer': FieldValue.serverTimestamp(),
                                });
                              }
                              if (l1Uid.isNotEmpty && l1Uid != newUid) {
                                batch.set(db.collection('referrals').doc('REF-$newUid'), {
                                  'referrerId': l1Uid,
                                  'referredUid': newUid,
                                  'level1Uid': l1Uid,
                                  'level2Uid': l2Uid,
                                  'level3Uid': l3Uid,
                                  'name': name,
                                  'email': em,
                                  'phone': ph,
                                  'loggedIn': true,
                                  'loggedInAt': nowFormatted(),
                                  'joinedAt': nowFormatted(),
                                  'tasksCompleted': 0,
                                  'bonusStatus': 'Pending',
                                  'bonusAmount': cfgReferralBonus,
                                  'createdAt': FieldValue.serverTimestamp(),
                                  'updatedAt': FieldValue.serverTimestamp(),
                                });
                              }
                              await batch.commit();
                              if (ctx.mounted) Navigator.pop(ctx);
                            } on FirebaseAuthException catch (e) {
                              setS(() => err = e.message ?? 'Signup failed.');
                            } catch (e) {
                              setS(() => err = e.toString());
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
        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: kGreenPrimary, width: 1.5)),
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
                  boxShadow: [BoxShadow(color: kGreenPrimary.withValues(alpha: 0.22), blurRadius: 20, offset: const Offset(0, 8))],
                ),
                child: ClipOval(
                  child: Image.asset('assets/logo.png', width: 84, height: 84, fit: BoxFit.cover, errorBuilder: (_, __, ___) => const Icon(Icons.account_balance_wallet, size: 54, color: kGreenPrimary)),
                ),
              ),
              const SizedBox(height: 14),
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const Text('Online Earning', style: TextStyle(fontSize: 28, fontWeight: FontWeight.w900, color: kGreenDark)),
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(color: const Color(0xFFDCFCE7), borderRadius: BorderRadius.circular(12)),
                    child: const Text('Official App', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w900, color: kGreenDark)),
                  ),
                ],
              ),
              const SizedBox(height: 4),
              const Text('Official Member Workspace • Email & Password', style: TextStyle(fontSize: 12.5, color: kTextMuted, fontWeight: FontWeight.w600)),
              const SizedBox(height: 28),
              TextField(controller: _emailCtrl, keyboardType: TextInputType.emailAddress, decoration: _inputDec('Gmail / Login ID', Icons.mail_outline)),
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
                  focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: kGreenPrimary, width: 1.5)),
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 12),
                Text(_error!, style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12, fontWeight: FontWeight.w600)),
              ],
              Align(
                alignment: Alignment.centerRight,
                child: TextButton(
                  onPressed: () {
                    final resetCtrl = TextEditingController(text: _emailCtrl.text.trim());
                    String? resetErr;
                    bool resetBusy = false;
                    showDialog(
                      context: context,
                      builder: (ctx) => StatefulBuilder(
                        builder: (ctx, setS) => AlertDialog(
                          title: const Text('Reset Password', style: TextStyle(fontWeight: FontWeight.w900)),
                          content: Column(
                            mainAxisSize: MainAxisSize.min,
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text(
                                'Enter your registered email address to receive a password reset link.',
                                style: TextStyle(fontSize: 12.5, color: kTextMuted),
                              ),
                              const SizedBox(height: 10),
                              TextField(
                                controller: resetCtrl,
                                keyboardType: TextInputType.emailAddress,
                                decoration: _inputDec('Registered Email ID', Icons.mail_outline),
                              ),
                              if (resetErr != null) ...[
                                const SizedBox(height: 8),
                                Text(resetErr!, style: const TextStyle(color: Color(0xFFDC2626), fontSize: 11.5, fontWeight: FontWeight.w700)),
                              ],
                            ],
                          ),
                          actions: [
                            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
                            ElevatedButton(
                              style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                              onPressed: resetBusy
                                  ? null
                                  : () async {
                                      final em = resetCtrl.text.trim();
                                      if (!em.contains('@')) {
                                        setS(() => resetErr = 'Enter a valid email address.');
                                        return;
                                      }
                                      setS(() {
                                        resetBusy = true;
                                        resetErr = null;
                                      });
                                      try {
                                        await FirebaseAuth.instance.sendPasswordResetEmail(email: em);
                                        if (ctx.mounted) Navigator.pop(ctx);
                                        if (context.mounted) {
                                          ScaffoldMessenger.of(context).showSnackBar(
                                            SnackBar(content: Text('Reset link sent to $em (Check Inbox & Spam).')),
                                          );
                                        }
                                      } on FirebaseAuthException catch (e) {
                                        setS(() {
                                          resetBusy = false;
                                          resetErr = e.message ?? 'Could not send reset email.';
                                        });
                                      }
                                    },
                              child: Text(resetBusy ? 'Sending...' : 'Send Reset Link'),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                  child: const Text('Forgot Password?', style: TextStyle(color: Color(0xFF0284C7), fontWeight: FontWeight.w800, fontSize: 12.5)),
                ),
              ),
              const SizedBox(height: 10),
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
              const Text('Stays logged in until you Logout • $kAppVersion', style: TextStyle(fontSize: 11, color: kTextMuted)),
            ],
          ),
        ),
      ),
    );
  }
}

// ============================================================================
// 2. USER APP SHELL + STRICT FORCE UPDATE GATE + OFFLINE CACHE
// ============================================================================
class MainHomeShell extends StatefulWidget {
  final User user;
  const MainHomeShell({super.key, required this.user});

  @override
  State<MainHomeShell> createState() => _MainHomeShellState();
}

class _MainHomeShellState extends State<MainHomeShell> with WidgetsBindingObserver {
  int _tab = 0;

  num _cachedBalance = 0;
  num _cachedEarned = 0;
  String _cachedName = 'Member';
  String _cachedPhone = '';
  String _cachedRef = 'OE100';

  List<Map<String, dynamic>> _tasks = [];
  bool _tasksSyncedFromServer = false;
  StreamSubscription? _tasksSub;

  bool _updateBlocked = false;
  String _remoteVersion = kAppVersion;
  List<Map<String, dynamic>> _rtdbSubmissions = [];
  String _remoteNotes = 'New update is required to continue using Online Earning.';
  String _remoteApkUrl = OnlineEarningFirebaseOptions.apkDownloadUrl;
  bool _downloading = false;
  double _downloadProgress = 0;
  String _downloadStatus = '';
  bool _vpnDialogShowing = false;
  StreamSubscription? _otaSub;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _loadOfflineCache();
    _bindOnlineTasksStream();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _checkStrictUpdate();
      _checkVpnOnOpen();
      _refreshServerDataInBackground();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _tasksSub?.cancel();
    _otaSub?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _checkStrictUpdate();
      _checkVpnOnOpen();
      _refreshServerDataInBackground();
    }
  }

  Future<void> _checkVpnOnOpen() async {
    if (_vpnDialogShowing || _updateBlocked) return;
    final tel = await SecurityGuard.getDeviceTelemetry();
    if (!mounted) return;
    if (!tel.vpnActive && tel.installedVpnApps.isEmpty) return;
    _vpnDialogShowing = true;
    try {
      final listText = tel.installedVpnApps.isNotEmpty
          ? tel.installedVpnApps.map((a) => '• ${a.name}\n  (${a.packageName})').join('\n')
          : 'Active VPN tunnel detected (${tel.vpnInterfaces.join(", ")})';
      await showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (ctx) => AlertDialog(
          title: const Row(
            children: [
              Icon(Icons.vpn_lock, color: Color(0xFFDC2626)),
              SizedBox(width: 8),
              Expanded(
                child: Text('VPN App Detected!', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 16, color: Color(0xFFDC2626))),
              ),
            ],
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Aapke phone me VPN app / VPN connection mila hai. Security niyam ke anusar task submit karne ke liye yeh VPN app DELETE / UNINSTALL karein:',
                  style: TextStyle(fontSize: 12.5),
                ),
                const SizedBox(height: 10),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFEF2F2),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: const Color(0xFFFCA5A5)),
                  ),
                  child: Text(listText, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5, color: Color(0xFF991B1B))),
                ),
                if (tel.installedVpnApps.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  ...tel.installedVpnApps.take(3).map(
                        (app) => Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: OutlinedButton.icon(
                            style: OutlinedButton.styleFrom(
                              foregroundColor: const Color(0xFFDC2626),
                              side: const BorderSide(color: Color(0xFFFCA5A5)),
                            ),
                            onPressed: () => SecurityGuard.openAppSettings(app.packageName),
                            icon: const Icon(Icons.delete_forever, size: 17),
                            label: Text('Uninstall / Settings: ${app.name}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                          ),
                        ),
                      ),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Close'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
              onPressed: () {
                Navigator.pop(ctx);
                Future.delayed(const Duration(milliseconds: 300), _checkVpnOnOpen);
              },
              child: const Text('Recheck'),
            ),
          ],
        ),
      );
    } finally {
      _vpnDialogShowing = false;
    }
  }

  void _bindOnlineTasksStream() {
    _tasksSub?.cancel();
    _tasksSub = FirebaseFirestore.instance
        .collection('tasks')
        .limit(100)
        .snapshots(includeMetadataChanges: true)
        .listen((snap) {
      // Skip stale disk-cache emissions once server has synced; always drop deleted/inactive tasks
      if (snap.metadata.isFromCache && _tasksSyncedFromServer) return;
      final list = snap.docs
          .map((d) => <String, dynamic>{...d.data(), 'id': d.id})
          .where((t) => t['active'] != false && t['deleted'] != true)
          .toList();
      if (!snap.metadata.isFromCache) {
        _tasksSyncedFromServer = true;
        _saveLightweightTaskCache(list);
      }
      if (mounted && (!snap.metadata.isFromCache || _tasks.isEmpty)) {
        setState(() => _tasks = list);
      }
    });
  }

  Future<void> _refreshServerDataInBackground() async {
    try {
      final tSnap = await FirebaseFirestore.instance
          .collection('tasks')
          .limit(100)
          .get(const GetOptions(source: Source.server))
          .timeout(const Duration(seconds: 8));
      final list = tSnap.docs
          .map((d) => <String, dynamic>{...d.data(), 'id': d.id})
          .where((t) => t['active'] != false && t['deleted'] != true)
          .toList();
      _tasksSyncedFromServer = true;
      await _saveLightweightTaskCache(list);
      if (mounted) setState(() => _tasks = list);
    } catch (_) {}

    try {
      await FirebaseFirestore.instance
          .collection('users')
          .doc(widget.user.uid)
          .get(const GetOptions(source: Source.server))
          .timeout(const Duration(seconds: 8));
    } catch (_) {}

    try {
      final rows = await fetchRtdbUserSubmissions(widget.user.uid);
      if (mounted) setState(() => _rtdbSubmissions = rows);
    } catch (_) {}
  }

  Future<void> _saveLightweightTaskCache(List<Map<String, dynamic>> list) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final slim = list
          .map((t) => <String, dynamic>{
                'id': t['id'] ?? '',
                'code': t['code'] ?? '',
                'category': t['category'] ?? 'Micro-Task',
                'title': t['title'] ?? '',
                'shortDesc': t['shortDesc'] ?? '',
                'instructions': t['instructions'] ?? '',
                'actionUrl': t['actionUrl'] ?? '',
                'proofLabel': t['proofLabel'] ?? '',
                'requiresScreenshot': t['requiresScreenshot'] == true,
                'rewardLabel': t['rewardLabel'] ?? '₹14',
                'minReward': t['minReward'] ?? 14,
                'maxReward': t['maxReward'] ?? 35,
                'steps': t['steps'] is List ? t['steps'] : [],
                'active': t['active'] != false,
              })
          .toList();
      await prefs.setString('oe_cache_tasks_v1', jsonEncode(slim));
    } catch (_) {}
  }

  Future<void> _loadOfflineCache() async {
    final prefs = await SharedPreferences.getInstance();
    List<Map<String, dynamic>> cachedTasks = [];
    try {
      final rawTasks = prefs.getString('oe_cache_tasks_v1');
      if (rawTasks != null && rawTasks.isNotEmpty) {
        final decoded = jsonDecode(rawTasks);
        if (decoded is List) {
          cachedTasks = decoded
              .whereType<Map>()
              .map((m) => Map<String, dynamic>.from(m))
              .where((t) => t['active'] != false)
              .toList();
        }
      }
    } catch (_) {}
    if (!mounted) return;
    setState(() {
      _cachedBalance = prefs.getDouble('oe_cache_bal_${widget.user.uid}') ?? 0;
      _cachedEarned = prefs.getDouble('oe_cache_earn_${widget.user.uid}') ?? 0;
      _cachedName = prefs.getString('oe_cache_name_${widget.user.uid}') ?? (widget.user.displayName ?? 'Member');
      _cachedPhone = prefs.getString('oe_cache_phone_${widget.user.uid}') ?? '';
      _cachedRef = prefs.getString('oe_cache_ref_${widget.user.uid}') ?? 'OE100';
      if (!_tasksSyncedFromServer && _tasks.isEmpty && cachedTasks.isNotEmpty) {
        _tasks = cachedTasks;
      }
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

  Future<void> _checkStrictUpdate({bool manual = false}) async {
    try {
      final upd = await fetchLatestUserApkRelease();
      if (upd != null) {
        if (mounted) {
          setState(() {
            _updateBlocked = true;
            _remoteVersion = upd['version'] ?? kAppVersion;
            _remoteNotes = upd['notes'] ?? 'New Online Earning update is ready.';
            _remoteApkUrl = upd['url'] ?? OnlineEarningFirebaseOptions.apkDownloadUrl;
          });
        }
      } else {
        if (mounted) setState(() => _updateBlocked = false);
        if (manual && mounted) _snack('Your app is up to date ($kAppVersion).');
      }
    } catch (_) {
      if (manual && mounted) _snack('Offline — showing saved balance.');
    }
  }

  void _startOtaDownload() {
    final safeUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
      rawUrl: _remoteApkUrl,
      tag: 'latest-apk',
      filePrefix: 'OnlineEarning',
      version: _remoteVersion,
      defaultUrl: OnlineEarningFirebaseOptions.apkDownloadUrl,
    );
    final cleanVer = _remoteVersion.replaceAll(RegExp(r'[^0-9A-Za-z._-]'), '_');
    final destFile = cleanVer.isEmpty ? 'OnlineEarning.apk' : 'OnlineEarning_$cleanVer.apk';
    setState(() {
      _downloading = true;
      _downloadProgress = 0;
      _downloadStatus = 'Starting download $_remoteVersion...';
    });
    _otaSub?.cancel();
    _otaSub = NativeOtaUpdater.startUpdate(
      url: safeUrl,
      fileName: destFile,
      onEvent: (status, prog, msg) {
        if (!mounted) return;
        if (status == 'DOWNLOADING') {
          setState(() {
            _downloadProgress = prog.toDouble();
            _downloadStatus = msg.isNotEmpty ? msg : 'Downloading $_remoteVersion: $prog%';
          });
        } else if (status == 'INSTALLING') {
          setState(() {
            _downloadProgress = 100;
            _downloading = false;
            _downloadStatus = 'Installer opened — tap Install / Update.';
          });
        } else if (status == 'PERMISSION_NEEDED') {
          setState(() {
            _downloading = false;
            _downloadStatus = msg.isNotEmpty ? msg : 'Allow "Install unknown apps" permission in Settings, then tap Update Now again.';
          });
        } else {
          setState(() {
            _downloading = false;
            _downloadStatus = msg.isNotEmpty ? msg : 'In-app download interrupted ($status). Tap Retry or Download Manually.';
          });
        }
      },
    );
  }

  void _snack(String msg) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg), behavior: SnackBarBehavior.floating));
  }

  @override
  Widget build(BuildContext context) {
    if (_updateBlocked) {
      return PopScope(
        canPop: false,
        child: Scaffold(
          backgroundColor: Colors.white,
          body: SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(28),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const CircleAvatar(radius: 40, backgroundColor: Color(0xFFDCFCE7), child: Icon(Icons.system_update, size: 44, color: kGreenDark)),
                  const SizedBox(height: 20),
                  const Text('Update Required', style: TextStyle(fontSize: 24, fontWeight: FontWeight.w900, color: kTextDark)),
                  const SizedBox(height: 8),
                  Text('Installed: $kAppVersion  →  Latest: $_remoteVersion', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: kGreenPrimary)),
                  const SizedBox(height: 12),
                  Text(_remoteNotes, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13.5, color: kTextMuted)),
                  const SizedBox(height: 28),
                  if (_downloading) ...[
                    ClipRRect(
                      borderRadius: BorderRadius.circular(10),
                      child: LinearProgressIndicator(value: _downloadProgress > 0 ? _downloadProgress / 100.0 : null, minHeight: 12, backgroundColor: const Color(0xFFE5E7EB), color: kGreenPrimary),
                    ),
                    const SizedBox(height: 10),
                    Text(_downloadStatus, style: const TextStyle(fontWeight: FontWeight.w800, color: kGreenDark)),
                  ] else ...[
                    if (_downloadStatus.isNotEmpty) ...[
                      Text(_downloadStatus, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(0xFFB45309))),
                      const SizedBox(height: 10),
                    ],
                    SizedBox(
                      width: double.infinity,
                      height: 52,
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(28))),
                        onPressed: _startOtaDownload,
                        icon: const Icon(Icons.download),
                        label: const Text('Update Now', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextButton(
                      onPressed: () {
                        if (!NativeOtaUpdater.canTriggerSingleFallback()) return;
                        final singleUrl = NativeOtaUpdater.resolveExactSingleApkUrl(
                          rawUrl: _remoteApkUrl,
                          tag: 'latest-apk',
                          filePrefix: 'OnlineEarning',
                          version: _remoteVersion,
                          defaultUrl: OnlineEarningFirebaseOptions.apkDownloadUrl,
                        );
                        _snack('Downloading ONLY OnlineEarning User APK ($_remoteVersion)...');
                        launchUrl(Uri.parse(singleUrl), mode: LaunchMode.externalApplication);
                      },
                      child: Text('Download ONLY User APK ($_remoteVersion)', style: const TextStyle(color: kGreenDark, fontWeight: FontWeight.w700)),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      );
    }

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
        final adminWarning = (u?['adminWarning'] ?? '').toString();
        final warningDismissed = u?['adminWarningDismissed'] == true;
        final waShares = (u?['whatsappShares'] ?? 0) is num ? ((u?['whatsappShares'] ?? 0) as num).toInt() : 0;
        final specialBoxes = u?['specialLoginBoxes'] is List
            ? List.from(u!['specialLoginBoxes']).map((e) => int.tryParse(e.toString()) ?? -1).where((n) => n >= 1 && n <= 100).toList()
            : <int>[];

        if (u != null && !isOffline) {
          _saveOfflineCache(balance, totalEarned, name, phone, refCode);
        }

        if (status.toLowerCase() == 'suspended') {
          final susReason = (u?['suspiciousReason'] ?? u?['adminWarning'] ?? 'Account suspended due to suspicious activity.').toString();
          return Scaffold(
            appBar: AppBar(title: const Text('Account Suspended')),
            body: Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const Icon(Icons.block, size: 68, color: Color(0xFFDC2626)),
                    const SizedBox(height: 14),
                    const Text('Account Blocked / Suspended', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: kTextDark)),
                    const SizedBox(height: 8),
                    Text(susReason, textAlign: TextAlign.center, style: const TextStyle(color: kTextMuted, fontSize: 13)),
                    const SizedBox(height: 20),
                    ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                      onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ComplaintsScreen(uid: widget.user.uid, userName: name))),
                      icon: const Icon(Icons.support_agent),
                      label: const Text('Submit Support Appeal', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                    const SizedBox(height: 10),
                    TextButton.icon(
                      onPressed: () => FirebaseAuth.instance.signOut(),
                      icon: const Icon(Icons.logout, color: Color(0xFFDC2626)),
                      label: const Text('Logout', style: TextStyle(color: Color(0xFFDC2626))),
                    ),
                  ],
                ),
              ),
            ),
          );
        }

        final pages = <Widget>[
          _HomeTab(
            name: name,
            balance: balance,
            totalEarned: totalEarned,
            isOffline: isOffline,
            uid: widget.user.uid,
            userEmail: email,
            waShares: waShares,
            specialBoxes: specialBoxes,
            tasks: _tasks,
            rtdbSubmissions: _rtdbSubmissions,
            onRefresh: _refreshServerDataInBackground,
            adminWarning: warningDismissed ? '' : adminWarning,
            faceFraudFlag: (u?['faceFraudFlag'] ?? '').toString(),
            onDismissWarning: () {
              FirebaseFirestore.instance.collection('users').doc(widget.user.uid).update({'adminWarningDismissed': true}).catchError((_) {});
            },
            onNavigate: (i) {
              setState(() => _tab = i);
              _refreshServerDataInBackground();
            },
            onWithdraw: () => _openWithdrawSheet(balance, name, u ?? {}),
            onComplaints: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ComplaintsScreen(uid: widget.user.uid, userName: name))),
          ),
          _TasksTab(
            uid: widget.user.uid,
            userName: name,
            userEmail: email,
            waShares: waShares,
            specialBoxes: specialBoxes,
            tasks: _tasks,
            rtdbSubmissions: _rtdbSubmissions,
            syncedFromServer: _tasksSyncedFromServer,
            onRefresh: _refreshServerDataInBackground,
          ),
          _WalletTab(
            uid: widget.user.uid,
            balance: balance,
            totalEarned: totalEarned,
            userData: u,
            onWithdraw: () => _openWithdrawSheet(balance, name, u ?? {}),
          ),
          _InviteTab(uid: widget.user.uid, refCode: refCode),
          _MyTab(
            uid: widget.user.uid,
            name: name,
            email: email,
            phone: phone,
            status: status,
            balance: balance,
            userData: u ?? {},
            onWithdraw: () => _openWithdrawSheet(balance, name, u ?? {}),
            onOpenWallet: () => setState(() => _tab = 2),
            onOpenSpin: () => Navigator.push(context, MaterialPageRoute(builder: (_) => SpinAndWinScreen(uid: widget.user.uid, userName: name, userEmail: email))),
            onOpenStreak: () => Navigator.push(context, MaterialPageRoute(builder: (_) => DailyStreakScreen(uid: widget.user.uid, onOpenSpecialLegacy: () { Navigator.pop(context); setState(() => _tab = 1); }))),
            onOpenPayments: () => Navigator.push(context, MaterialPageRoute(builder: (_) => PaymentReceiptsSupportScreen(uid: widget.user.uid, userName: name, userEmail: email, onOpenComplaints: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ComplaintsScreen(uid: widget.user.uid, userName: name)))))),
            onOpenNews: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const NewsScreen())),
            onComplaints: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ComplaintsScreen(uid: widget.user.uid, userName: name))),
            onCheckUpdate: () => _checkStrictUpdate(manual: true),
          ),
        ];

        return Scaffold(
          appBar: AppBar(
            title: Row(
              children: [
                ClipOval(child: Image.asset('assets/logo.png', width: 30, height: 30, fit: BoxFit.cover, errorBuilder: (_, __, ___) => const Icon(Icons.wallet, size: 22))),
                const SizedBox(width: 8),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text('Online Earning', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                      decoration: BoxDecoration(color: Colors.white24, borderRadius: BorderRadius.circular(6)),
                      child: const Text('Official App', style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.w800, color: Colors.white)),
                    ),
                  ],
                ),
              ],
            ),
            actions: [
              IconButton(
                tooltip: 'Announcements & News',
                icon: const Icon(Icons.campaign_outlined, size: 21),
                onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const NewsScreen())),
              ),
              if (isOffline) const Padding(padding: EdgeInsets.only(right: 4), child: Icon(Icons.cloud_off, size: 18, color: Colors.amberAccent)),
              InkWell(
                onTap: () => setState(() => _tab = 2),
                borderRadius: BorderRadius.circular(20),
                child: Container(
                  margin: const EdgeInsets.symmetric(vertical: 12, horizontal: 8),
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                  decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(20)),
                  alignment: Alignment.center,
                  child: Text(fmtINR(balance), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5)),
                ),
              ),
            ],
          ),
          body: IndexedStack(index: _tab, children: pages),
          bottomNavigationBar: NavigationBar(
            selectedIndex: _tab,
            backgroundColor: Colors.white,
            indicatorColor: const Color(0xFFDCFCE7),
            onDestinationSelected: (i) {
              setState(() => _tab = i);
              _refreshServerDataInBackground();
            },
            destinations: const [
              NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home, color: kGreenDark), label: 'Home'),
              NavigationDestination(icon: Icon(Icons.task_alt_outlined), selectedIcon: Icon(Icons.task_alt, color: kGreenDark), label: 'Tasks'),
              NavigationDestination(icon: Icon(Icons.account_balance_wallet_outlined), selectedIcon: Icon(Icons.account_balance_wallet, color: kGreenDark), label: 'Wallet'),
              NavigationDestination(icon: Icon(Icons.card_giftcard_outlined), selectedIcon: Icon(Icons.card_giftcard, color: kGreenDark), label: 'Invite'),
              NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person, color: kGreenDark), label: 'Profile'),
            ],
          ),
        );
      },
    );
  }

  void _openWithdrawSheet(num balance, String name, Map<String, dynamic> u) {
    final saved = (u['savedPayment'] is Map) ? Map<String, dynamic>.from(u['savedPayment']) : <String, dynamic>{};
    String selectedBank = (saved['bankName'] ?? kIndianBanks.first.name).toString();
    final holderCtrl = TextEditingController(text: (saved['bankHolder'] ?? name).toString());
    final acctCtrl = TextEditingController(text: (saved['bankAccount'] ?? '').toString());
    final ifscCtrl = TextEditingController(text: (saved['bankIfsc'] ?? '').toString());
    final customAmtCtrl = TextEditingController(text: '150');
    int selectedPreset = 25;
    bool useCustomAmt = false;
    bool busy = false;
    bool ifscLoading = false;
    bool bioConsent = false;
    String? ifscBranchInfo;
    String bankSearch = '';

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) {
          final rawAmt = useCustomAmt ? (int.tryParse(customAmtCtrl.text.trim()) ?? 0) : selectedPreset;
          final breakdown = calcWithdrawalTaxBreakdown(rawAmt);
          final customError = useCustomAmt && rawAmt <= 100 ? 'Enter Amount > ₹100 (Min ₹101)' : null;
          final enoughBal = breakdown.totalWalletDebit <= balance.toDouble() && breakdown.netPayout >= 25;

          return SingleChildScrollView(
            padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('Bank Withdraw (${fmtINR(balance)})', style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.w900)),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(color: const Color(0xFFDCFCE7), borderRadius: BorderRadius.circular(10)),
                      child: const Text('Bank Only • +25% Tax', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: kGreenDark)),
                    ),
                  ],
                ),
                const SizedBox(height: 12),

                // Select Amount: ₹25, ₹50, ₹75, ₹100, Enter Amount (>100)
                const Text('Select Withdrawal Payout', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: kTextDark)),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    ...kWithdrawalPresets.map((v) => ChoiceChip(
                          label: Text('₹$v', style: const TextStyle(fontWeight: FontWeight.w800)),
                          selected: !useCustomAmt && selectedPreset == v,
                          selectedColor: const Color(0xFFDCFCE7),
                          onSelected: (_) => setS(() {
                            useCustomAmt = false;
                            selectedPreset = v;
                          }),
                        )),
                    ChoiceChip(
                      label: const Text('Enter Amount (>₹100)', style: TextStyle(fontWeight: FontWeight.w800)),
                      selected: useCustomAmt,
                      selectedColor: const Color(0xFFDCFCE7),
                      onSelected: (_) => setS(() => useCustomAmt = true),
                    ),
                  ],
                ),
                if (useCustomAmt) ...[
                  const SizedBox(height: 8),
                  TextField(
                    controller: customAmtCtrl,
                    keyboardType: TextInputType.number,
                    onChanged: (_) => setS(() {}),
                    decoration: InputDecoration(
                      labelText: 'Enter Amount (Strictly > ₹100, e.g. 150)',
                      errorText: customError,
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                ],
                const SizedBox(height: 10),

                // Tax Breakdown Strip
                Container(
                  padding: const EdgeInsets.all(11),
                  decoration: BoxDecoration(
                    color: enoughBal ? const Color(0xFFF0FDF4) : const Color(0xFFFEF2F2),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: enoughBal ? const Color(0xFF86EFAC) : const Color(0xFFFCA5A5)),
                  ),
                  child: Column(
                    children: [
                      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                        const Text('Bank Payout:', style: TextStyle(fontSize: 12, color: kTextMuted)),
                        Text('₹${breakdown.netPayout}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5)),
                      ]),
                      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                        const Text('+25% Tax Deduction:', style: TextStyle(fontSize: 12, color: Color(0xFFD97706))),
                        Text('₹${breakdown.taxAmount.toStringAsFixed(2)}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5, color: Color(0xFFD97706))),
                      ]),
                      const Divider(height: 10),
                      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                        const Text('Total Required in Wallet:', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 12.5)),
                        Text('₹${breakdown.totalWalletDebit.toStringAsFixed(2)}',
                            style: TextStyle(fontWeight: FontWeight.w900, fontSize: 13.5, color: enoughBal ? kGreenDark : const Color(0xFFDC2626))),
                      ]),
                    ],
                  ),
                ),
                const SizedBox(height: 10),

                // Searchable Bank Picker Button (50+ Indian Banks & All Payments Banks)
                OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  onPressed: () async {
                    final picked = await showModalBottomSheet<IndianBankEntry>(
                      context: ctx,
                      isScrollControlled: true,
                      backgroundColor: Colors.white,
                      builder: (bCtx) => StatefulBuilder(
                        builder: (bCtx, setB) {
                          final q = bankSearch.trim().toLowerCase();
                          final filtered = kIndianBanks.where((b) => q.isEmpty || b.name.toLowerCase().contains(q) || b.category.toLowerCase().contains(q) || b.ifscPrefix.toLowerCase().contains(q)).toList();
                          return SizedBox(
                            height: MediaQuery.of(bCtx).size.height * 0.72,
                            child: Column(
                              children: [
                                Padding(
                                  padding: const EdgeInsets.all(14),
                                  child: TextField(
                                    decoration: InputDecoration(
                                      prefixIcon: const Icon(Icons.search),
                                      hintText: 'Search SBI, HDFC, Airtel, IPPB, Paytm, Fino, Jio...',
                                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                                    ),
                                    onChanged: (v) => setB(() => bankSearch = v),
                                  ),
                                ),
                                Expanded(
                                  child: ListView.builder(
                                    itemCount: filtered.length,
                                    itemBuilder: (_, i) {
                                      final b = filtered[i];
                                      return ListTile(
                                        title: Text(b.name, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5)),
                                        subtitle: Text('${b.category}${b.ifscPrefix.isNotEmpty ? " • IFSC: ${b.ifscPrefix}..." : ""}', style: const TextStyle(fontSize: 11.5)),
                                        trailing: selectedBank == b.name ? const Icon(Icons.check_circle, color: kGreenPrimary) : null,
                                        onTap: () => Navigator.pop(bCtx, b),
                                      );
                                    },
                                  ),
                                ),
                              ],
                            ),
                          );
                        },
                      ),
                    );
                    if (picked != null) {
                      setS(() => selectedBank = picked.name);
                    }
                  },
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(child: Text('Bank: $selectedBank', overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w800, color: kTextDark))),
                      const Icon(Icons.arrow_drop_down, color: kGreenDark),
                    ],
                  ),
                ),
                const SizedBox(height: 8),

                TextField(
                  controller: holderCtrl,
                  decoration: InputDecoration(labelText: 'Account Holder Name', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: acctCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: 'Bank Account Number (1 Account = 1 User Lock)',
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: ifscCtrl,
                        textCapitalization: TextCapitalization.characters,
                        maxLength: 11,
                        decoration: InputDecoration(
                          counterText: '',
                          labelText: 'IFSC Code (11 chars)',
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    ElevatedButton(
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF0284C7), foregroundColor: Colors.white, padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14)),
                      onPressed: ifscLoading
                          ? null
                          : () async {
                              final code = ifscCtrl.text.trim().toUpperCase();
                              if (!isValidIfscFormat(code)) {
                                _snack('Valid 11-char IFSC daalein (e.g. SBIN0001234).');
                                return;
                              }
                              setS(() => ifscLoading = true);
                              final info = await lookupIfscPublic(code);
                              setS(() {
                                ifscLoading = false;
                                ifscBranchInfo = info != null ? '${info.bank} • ${info.branch}, ${info.city}' : 'Format valid (branch offline)';
                              });
                            },
                      child: Text(ifscLoading ? '...' : 'Verify IFSC', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                    ),
                  ],
                ),
                if (ifscBranchInfo != null) ...[
                  const SizedBox(height: 4),
                  Text('🏦 $ifscBranchInfo', style: const TextStyle(fontSize: 11.5, color: kGreenDark, fontWeight: FontWeight.w700)),
                ],
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF0FDF4),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFF86EFAC)),
                  ),
                  child: CheckboxListTile(
                    value: bioConsent,
                    onChanged: (v) => setS(() => bioConsent = v ?? false),
                    contentPadding: EdgeInsets.zero,
                    controlAffinity: ListTileControlAffinity.leading,
                    title: const Text(
                      'Biometric Privacy Opt-In: Verify live facial signature for payout anti-fraud protection (encrypted template retained max 90 days after deletion request).',
                      style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: kTextDark),
                    ),
                  ),
                ),
                const SizedBox(height: 10),

                SizedBox(
                  height: 50,
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: enoughBal && !busy ? kGreenPrimary : Colors.grey,
                      foregroundColor: Colors.white,
                    ),
                    icon: const Icon(Icons.face_retouching_natural, size: 20),
                    onPressed: busy
                        ? null
                        : () async {
                            if (!bioConsent) {
                              _snack('Please accept the Biometric Privacy Opt-In checkbox above, or contact Support for manual review.');
                              return;
                            }
                            final payoutAmt = useCustomAmt ? (int.tryParse(customAmtCtrl.text.trim()) ?? 0) : selectedPreset;
                            if (useCustomAmt && payoutAmt <= 100) {
                              _snack('Enter Amount ₹100 se zyada (min ₹101) hona chahiye.');
                              return;
                            }
                            if (!enoughBal) {
                              _snack('Wallet me ₹${breakdown.totalWalletDebit.toStringAsFixed(2)} (Payout + 25% Tax) chahiye.');
                              return;
                            }
                            final holder = holderCtrl.text.trim();
                            final acct = acctCtrl.text.trim();
                            final ifsc = ifscCtrl.text.trim().toUpperCase();
                            if (holder.length < 2) {
                              _snack('Valid Account Holder Name daalein.');
                              return;
                            }
                            if (normalizeBankAccountKey(acct).length < 6) {
                              _snack('Valid Bank Account Number daalein.');
                              return;
                            }
                            if (!isValidIfscFormat(ifsc)) {
                              _snack('Valid 11-char IFSC code daalein (e.g. AIRP0000001).');
                              return;
                            }

                            setS(() => busy = true);
                            try {
                              // 1. Global 1-Account Bank Lock check & claim
                              final lock = await checkAndClaimBankLock(
                                uid: widget.user.uid,
                                bankName: selectedBank,
                                bankAccount: acct,
                                bankIfsc: ifsc,
                                bankHolder: holder,
                              );
                              if (!lock.allowed) {
                                _snack(lock.conflictMessage ?? 'Bank account locked to another user.');
                                setS(() => busy = false);
                                return;
                              }

                              // 2. Mandatory Live Face Verification BEFORE withdrawal
                              if (!ctx.mounted) return;
                              final faceCap = await Navigator.push<UserFaceCaptureResult>(
                                ctx,
                                MaterialPageRoute(
                                  builder: (_) => UserWithdrawalFaceScreen(
                                    payoutAmount: payoutAmt,
                                    totalWalletDebit: breakdown.totalWalletDebit,
                                  ),
                                ),
                              );
                              if (faceCap == null) {
                                _snack('Withdrawal cancelled — Live Face Verification zaroori hai.');
                                setS(() => busy = false);
                                return;
                              }

                              final existingBaseline = u['withdrawalFaceSig'] is List
                                  ? (u['withdrawalFaceSig'] as List).map((e) => (e as num?)?.toDouble() ?? 0.0).toList()
                                  : null;
                              final existingBaselinePreview = (u['withdrawalFacePreview'] ?? '').toString();

                              final faceAudit = await verifyAndIndexUserWithdrawalFace(
                                uid: widget.user.uid,
                                userName: name,
                                capture: faceCap,
                                existingBaselineSig: existingBaseline,
                              );

                              final id = 'WD-${DateTime.now().millisecondsSinceEpoch}';
                              final destSummary = '$selectedBank • $acct / $ifsc ($holder)';
                              final uRef = FirebaseFirestore.instance.collection('users').doc(widget.user.uid);
                              final wRef = FirebaseFirestore.instance.collection('withdrawals').doc(id);

                              await FirebaseFirestore.instance.runTransaction((tx) async {
                                final s = await tx.get(uRef);
                                final cur = (s.data()?['balance'] ?? 0) as num;
                                if (breakdown.totalWalletDebit > cur.toDouble()) {
                                  throw Exception('Insufficient balance for ₹$payoutAmt + 25% Tax = ${fmtINR(breakdown.totalWalletDebit)}.');
                                }

                                tx.set(wRef, {
                                  'id': id,
                                  'userId': widget.user.uid,
                                  'userName': name,
                                  'method': 'Bank',
                                  'destination': destSummary,
                                  'bankName': selectedBank,
                                  'bankIfsc': ifsc,
                                  if (ifscBranchInfo != null) 'bankBranch': ifscBranchInfo,
                                  'bankAccountKey': lock.accountKey,
                                  'amount': payoutAmt,
                                  'taxAmount': breakdown.taxAmount,
                                  'totalDeducted': breakdown.totalWalletDebit,
                                  'facePreview': faceCap.facePreview,
                                  if (existingBaselinePreview.isNotEmpty) 'baselineFacePreview': existingBaselinePreview,
                                  'faceSignature': faceCap.faceSignature,
                                  if (faceAudit.selfMatchPct != null) 'faceSelfMatchPct': faceAudit.selfMatchPct,
                                  'faceSelfMismatch': faceAudit.selfMismatch,
                                  if (faceAudit.duplicateFlag != null) 'faceDuplicateFlag': faceAudit.duplicateFlag,
                                  if (faceAudit.matchedUid != null) 'faceMatchedUid': faceAudit.matchedUid,
                                  if (faceAudit.matchedPct != null) 'faceMatchedPct': faceAudit.matchedPct,
                                  'faceLivenessScore': faceCap.livenessMotionScore,
                                  'status': 'Pending',
                                  'requestedAt': nowFormatted(),
                                  'createdAt': FieldValue.serverTimestamp(),
                                  'updatedAt': FieldValue.serverTimestamp(),
                                });

                                final userUpdate = <String, dynamic>{
                                  'balance': double.parse((cur.toDouble() - breakdown.totalWalletDebit).toStringAsFixed(2)),
                                  'savedPayment': {
                                    ...saved,
                                    'bankName': selectedBank,
                                    'bankHolder': holder,
                                    'bankAccount': acct,
                                    'bankIfsc': ifsc,
                                  },
                                  'updatedAt': FieldValue.serverTimestamp(),
                                };
                                if (existingBaseline == null) {
                                  userUpdate['withdrawalFacePreview'] = faceCap.facePreview;
                                  userUpdate['withdrawalFaceSig'] = faceCap.faceSignature;
                                }
                                if (faceAudit.duplicateFlag != null) {
                                  userUpdate['status'] = 'pending_review';
                                  userUpdate['faceFraudFlag'] = faceAudit.duplicateFlag;
                                  if (faceAudit.matchedUid != null) userUpdate['faceMatchedUid'] = faceAudit.matchedUid;
                                  if (faceAudit.matchedPct != null) userUpdate['faceMatchedPct'] = faceAudit.matchedPct;
                                  userUpdate['suspiciousReason'] = faceAudit.duplicateFlag;
                                }
                                tx.update(uRef, userUpdate);
                              });

                              if (ctx.mounted) Navigator.pop(ctx);
                              setState(() => _tab = 2);
                              _snack(
                                faceAudit.duplicateFlag != null
                                    ? '⚠️ Withdrawal submitted — Security Flag: Duplicate Face (${faceAudit.matchedPct?.toStringAsFixed(1)}%). Admin review pending.'
                                    : '✅ Bank Withdraw ₹$payoutAmt (+25% Tax = ${fmtINR(breakdown.totalWalletDebit)}) submitted with Face Verify!',
                              );
                            } catch (e) {
                              _snack(e.toString().replaceAll('Exception: ', ''));
                            } finally {
                              if (ctx.mounted) setS(() => busy = false);
                            }
                          },
                    label: Text(
                      busy ? 'Verifying Face & Bank...' : 'Verify Face & Withdraw ₹${breakdown.netPayout}',
                      style: const TextStyle(fontWeight: FontWeight.w900),
                    ),
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

// ===== HOME TAB (With Auto-Recommended Task Card!) =====
class _HomeTab extends StatelessWidget {
  final String name;
  final num balance;
  final num totalEarned;
  final bool isOffline;
  final String uid;
  final String userEmail;
  final int waShares;
  final List<int> specialBoxes;
  final List<Map<String, dynamic>> tasks;
  final List<Map<String, dynamic>> rtdbSubmissions;
  final Future<void> Function() onRefresh;
  final String adminWarning;
  final String faceFraudFlag;
  final VoidCallback onDismissWarning;
  final ValueChanged<int> onNavigate;
  final VoidCallback onWithdraw;
  final VoidCallback onComplaints;

  const _HomeTab({
    required this.name,
    required this.balance,
    required this.totalEarned,
    required this.isOffline,
    required this.uid,
    required this.userEmail,
    required this.waShares,
    required this.specialBoxes,
    required this.tasks,
    required this.rtdbSubmissions,
    required this.onRefresh,
    required this.adminWarning,
    this.faceFraudFlag = '',
    required this.onDismissWarning,
    required this.onNavigate,
    required this.onWithdraw,
    required this.onComplaints,
  });

  @override
  Widget build(BuildContext context) {
    final activeTasks = ensureImageTaskPresent(tasks).where((t) => t['active'] != false && t['deleted'] != true).toList()
      ..sort((a, b) => ((b['maxReward'] ?? 0) as num).compareTo((a['maxReward'] ?? 0) as num));
    final best = activeTasks.isNotEmpty ? activeTasks.first : null;

    return RefreshIndicator(
      color: kGreenPrimary,
      onRefresh: onRefresh,
      child: ListView(
        padding: const EdgeInsets.all(16),
      children: [
        if (faceFraudFlag.isNotEmpty)
          Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFFFEF2F2),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFFEF4444)),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(Icons.gpp_bad, color: Color(0xFFDC2626)),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Security Fraud Flag: $faceFraudFlag — Admin account review pending.',
                    style: const TextStyle(fontSize: 12, color: Color(0xFF991B1B), fontWeight: FontWeight.w800),
                  ),
                ),
              ],
            ),
          ),
        if (isOffline)
          Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(color: const Color(0xFFFEF3C7), borderRadius: BorderRadius.circular(12)),
            child: const Row(
              children: [
                Icon(Icons.cloud_off, size: 16, color: Color(0xFF92400E)),
                SizedBox(width: 8),
                Expanded(child: Text('Offline mode — showing saved balance. Auto-syncs when online.', style: TextStyle(fontSize: 11.5, color: Color(0xFF92400E), fontWeight: FontWeight.w600))),
              ],
            ),
          ),
        if (adminWarning.isNotEmpty)
          Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: const Color(0xFFFFFBEB), borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFFF59E0B))),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(Icons.warning_amber_rounded, color: Color(0xFFD97706)),
                const SizedBox(width: 8),
                Expanded(child: Text('Admin Notice: $adminWarning', style: const TextStyle(fontSize: 12, color: Color(0xFF92400E), fontWeight: FontWeight.w700))),
                InkWell(onTap: onDismissWarning, child: const Icon(Icons.close, size: 18, color: Color(0xFF92400E))),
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
              StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                stream: FirebaseFirestore.instance.collection('referrals').where('referrerId', isEqualTo: uid).snapshots(),
                builder: (context, rSnap) {
                  final refDocs = rSnap.data?.docs ?? [];
                  final pendingRefSum = refDocs
                      .where((d) => (d.data()['bonusStatus'] ?? '').toString() == 'Pending')
                      .fold<num>(0, (s, d) => s + ((d.data()['bonusAmount'] ?? 0) as num));
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(fmtINR(balance + pendingRefSum), style: const TextStyle(color: Colors.white, fontSize: 34, fontWeight: FontWeight.w900)),
                      Text(
                        pendingRefSum > 0
                            ? 'Withdrawable: ${fmtINR(balance)} + Pending Ref Verify: ${fmtINR(pendingRefSum)}'
                            : 'Total Earned: ${fmtINR(totalEarned)}',
                        style: TextStyle(color: Colors.white.withValues(alpha: 0.92), fontSize: 11.5, fontWeight: pendingRefSum > 0 ? FontWeight.w700 : FontWeight.w400),
                      ),
                    ],
                  );
                },
              ),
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
        const SizedBox(height: 14),
        GridView.count(
          crossAxisCount: 3,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 10,
          crossAxisSpacing: 10,
          childAspectRatio: 1.05,
          children: [
            _quickIcon(Icons.task_alt, 'Tasks & Surveys', () => onNavigate(1)),
            _quickIcon(Icons.casino, 'Spin & Win ₹100', () {
              Navigator.push(context, MaterialPageRoute(builder: (_) => SpinAndWinScreen(uid: uid, userName: name, userEmail: userEmail)));
            }),
            _quickIcon(Icons.local_fire_department, '30-Day Streak', () {
              Navigator.push(context, MaterialPageRoute(builder: (_) => DailyStreakScreen(uid: uid, onOpenSpecialLegacy: () { Navigator.pop(context); onNavigate(1); })));
            }),
            _quickIcon(Icons.account_balance_wallet, 'Withdraw', () => onNavigate(2)),
            _quickIcon(Icons.receipt_long, 'Receipts & Help', () {
              Navigator.push(context, MaterialPageRoute(builder: (_) => PaymentReceiptsSupportScreen(uid: uid, userName: name, userEmail: userEmail, onOpenComplaints: onComplaints)));
            }),
            _quickIcon(Icons.card_giftcard, 'Invite (+1 Spin)', () => onNavigate(3)),
          ],
        ),
        const SizedBox(height: 14),
        // Auto-Recommended Best Task Banner (from live server tasks!)
        if (best != null)
          Container(
            margin: const EdgeInsets.only(bottom: 14),
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: const Color(0xFF86EFAC)),
            ),
            child: InkWell(
              onTap: () => Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => TaskDetailScreen(
                    task: best,
                    uid: uid,
                    userName: name,
                    userEmail: userEmail,
                    waShares: waShares,
                    specialBoxes: specialBoxes,
                  ),
                ),
              ),
              child: Row(
                children: [
                  const CircleAvatar(backgroundColor: Color(0xFFDCFCE7), child: Icon(Icons.auto_awesome, color: kGreenDark)),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text('AUTO RECOMMENDED FOR YOU', style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.w900, color: kGreenPrimary, letterSpacing: 0.6)),
                        Text((best['title'] ?? 'Task').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5)),
                        Text('Earn ${(best['rewardLabel'] ?? '₹14+')} • Tap to start now', style: const TextStyle(fontSize: 11.5, color: kTextMuted)),
                      ],
                    ),
                  ),
                  const Icon(Icons.arrow_forward_ios, size: 15, color: kGreenPrimary),
                ],
              ),
            ),
          ),
        // Upcoming Facebook Account Creation Work Banner (Coming Soon)
        Container(
          margin: const EdgeInsets.only(bottom: 14),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: const Color(0xFFEEF2FF),
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: const Color(0xFF818CF8)),
          ),
          child: Row(
            children: [
              const CircleAvatar(
                backgroundColor: Color(0xFFE0E7FF),
                child: Icon(Icons.hourglass_top_rounded, color: Color(0xFF4338CA)),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: const [
                    Text(
                      'UPCOMING WORK • COMING SOON',
                      style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.w900, color: Color(0xFF4338CA), letterSpacing: 0.6),
                    ),
                    Text(
                      'Facebook Account Creation',
                      style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5, color: Color(0xFF1E1B4B)),
                    ),
                    Text(
                      'Coming Soon — Earn ₹5 to ₹9 per Facebook account',
                      style: TextStyle(fontSize: 11.5, color: Color(0xFF3730A3), fontWeight: FontWeight.w600),
                    ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: const Color(0xFFFEF3C7),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: const Color(0xFFF59E0B)),
                ),
                child: const Text('₹5–₹9', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w900, color: Color(0xFF92400E))),
              ),
            ],
          ),
        ),
        StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance.collection('submissions').where('userId', isEqualTo: uid).snapshots(),
          builder: (context, snap) {
            final fsDocs = (snap.data?.docs ?? []).map((d) => <String, dynamic>{...d.data(), 'id': d.id}).toList();
            final docs = mergeSubmissionDocs(fsDocs, rtdbSubmissions);
            final approved = docs.where((d) => (d['status'] ?? '').toString().toLowerCase() == 'approved').length;
            final pending = docs.where((d) => (d['status'] ?? '').toString().toLowerCase() == 'pending').length;
            final rejected = docs.where((d) => (d['status'] ?? '').toString().toLowerCase() == 'rejected').length;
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
      ),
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
// TASKS TAB — FULL OLD TASK SYSTEM + AUTO-RECOMMENDED + HINDI/ENGLISH GUIDE
// ============================================================================
class _TasksTab extends StatefulWidget {
  final String uid;
  final String userName;
  final String userEmail;
  final int waShares;
  final List<int> specialBoxes;
  final List<Map<String, dynamic>> tasks;
  final List<Map<String, dynamic>> rtdbSubmissions;
  final bool syncedFromServer;
  final Future<void> Function() onRefresh;
  const _TasksTab({
    required this.uid,
    required this.userName,
    required this.userEmail,
    required this.waShares,
    required this.specialBoxes,
    required this.tasks,
    required this.rtdbSubmissions,
    required this.syncedFromServer,
    required this.onRefresh,
  });

  @override
  State<_TasksTab> createState() => _TasksTabState();
}

class _TasksTabState extends State<_TasksTab> {
  int _view = 0; // 0 = Available, 1 = Guide, 2 = My Submissions
  String _cat = 'all';
  bool _hindi = true;
  List<Map<String, dynamic>> _rtdbSubs = const [];

  @override
  void initState() {
    super.initState();
    _loadRtdbSubs();
  }

  Future<void> _loadRtdbSubs() async {
    final rows = await fetchRtdbUserSubmissions(widget.uid);
    if (mounted && rows.isNotEmpty) setState(() => _rtdbSubs = rows);
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
          child: Row(
            children: [
              Expanded(child: ChoiceChip(label: const Center(child: Text('Tasks', style: TextStyle(fontSize: 12))), selected: _view == 0, selectedColor: const Color(0xFFDCFCE7), onSelected: (_) => setState(() => _view = 0))),
              const SizedBox(width: 6),
              Expanded(child: ChoiceChip(label: const Center(child: Text('Guide', style: TextStyle(fontSize: 12))), selected: _view == 1, selectedColor: const Color(0xFFDCFCE7), onSelected: (_) => setState(() => _view = 1))),
              const SizedBox(width: 6),
              Expanded(child: ChoiceChip(label: const Center(child: Text('History', style: TextStyle(fontSize: 12))), selected: _view == 2, selectedColor: const Color(0xFFDCFCE7), onSelected: (_) => setState(() => _view = 2))),
            ],
          ),
        ),
        if (_view == 0)
          SizedBox(
            height: 44,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12),
              children: [
                {'k': 'all', 'l': 'All'},
                {'k': 'smart_gmail', 'l': 'Email Task'},
                {'k': 'whatsapp_share', 'l': 'WH Share'},
              ].map((c) {
                return Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: FilterChip(
                    label: Text(c['l']!, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700)),
                    selected: _cat == c['k'],
                    selectedColor: const Color(0xFFDCFCE7),
                    onSelected: (_) => setState(() => _cat = c['k']!),
                  ),
                );
              }).toList(),
            ),
          ),
        Expanded(
          child: _view == 1
              ? _buildGuide()
              : _view == 2
                  ? _buildHistory()
                  : _buildTaskList(),
        ),
      ],
    );
  }

  Widget _buildTaskList() {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance.collection('submissions').where('userId', isEqualTo: widget.uid).snapshots(),
      builder: (context, subSnap) {
        final fsSubs = (subSnap.data?.docs ?? []).map((d) => <String, dynamic>{...d.data(), 'id': d.id}).toList();
        final mySubs = mergeSubmissionDocs(fsSubs, widget.rtdbSubmissions.isNotEmpty ? widget.rtdbSubmissions : _rtdbSubs);
        final submittedCodes = mySubs.where((s) => (s['status'] ?? '').toString().toLowerCase() == 'pending').map((s) => (s['taskCode'] ?? '').toString()).toSet();

        final allRaw = widget.tasks
            .map((d) => Map<String, dynamic>.from(d))
            .where((d) => d['active'] != false && d['deleted'] != true)
            .toList();
        final all = ensureImageTaskPresent(allRaw);

        // Auto-recommendation scoring: prefer Gmail + high reward + not currently pending
        int score(Map<String, dynamic> t) {
          int s = ((t['maxReward'] ?? t['minReward'] ?? 10) as num).toInt();
          final code = (t['code'] ?? '').toString();
          if (code == 'smart_gmail') s += 40;
          if (code == 'whatsapp_share') s += 20;
          if (!submittedCodes.contains(code)) s += 15;
          return s;
        }

        all.sort((a, b) => score(b).compareTo(score(a)));
        final filtered = all.where((t) {
          if (_cat == 'all') return true;
          if (_cat == 'recommended') return score(t) >= 35;
          return (t['code'] ?? '').toString() == _cat;
        }).toList();

        if (!widget.syncedFromServer && filtered.isEmpty) {
          return const Center(child: CircularProgressIndicator(color: kGreenPrimary));
        }
        if (filtered.isEmpty) {
          return RefreshIndicator(
            color: kGreenPrimary,
            onRefresh: widget.onRefresh,
            child: ListView(
              children: const [
                SizedBox(height: 120),
                Center(child: Text('No active tasks available right now.', style: TextStyle(color: kTextMuted))),
              ],
            ),
          );
        }

        return RefreshIndicator(
          color: kGreenPrimary,
          onRefresh: widget.onRefresh,
          child: ListView.builder(
            padding: const EdgeInsets.all(14),
            itemCount: filtered.length + 1,
            itemBuilder: (ctx, i) {
              if (i == filtered.length) {
                return Card(
                  elevation: 0,
                  color: const Color(0xFFEEF2FF),
                  margin: const EdgeInsets.only(bottom: 10),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(16),
                    side: const BorderSide(color: Color(0xFF818CF8)),
                  ),
                  child: ListTile(
                    contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                    leading: const CircleAvatar(
                      backgroundColor: Color(0xFFE0E7FF),
                      child: Icon(Icons.hourglass_top_rounded, color: Color(0xFF4338CA)),
                    ),
                    title: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: const [
                        Text(
                          '⏳ COMING SOON • UPCOMING WORK',
                          style: TextStyle(fontSize: 10, fontWeight: FontWeight.w900, color: Color(0xFF4338CA)),
                        ),
                        Text(
                          'Facebook Account Creation',
                          style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5, color: Color(0xFF1E1B4B)),
                        ),
                      ],
                    ),
                    subtitle: const Text(
                      'This task (Facebook Account Creating) is coming soon — earn up to ₹5 to ₹9 per Facebook account.',
                      style: TextStyle(fontSize: 12, color: Color(0xFF3730A3)),
                    ),
                    trailing: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: const [
                        Text('₹5 – ₹9', style: TextStyle(color: Color(0xFF4338CA), fontWeight: FontWeight.w900, fontSize: 13)),
                        Text('Soon', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Color(0xFF92400E))),
                      ],
                    ),
                  ),
                );
              }
              final d = filtered[i];
              final code = (d['code'] ?? '').toString();
              final isBest = i == 0 && _cat != 'smart_gmail';
              final badgeText = isBest
                  ? '⭐ Recommended'
                  : code == 'smart_gmail'
                      ? 'Best Payout'
                      : code == 'whatsapp_share'
                          ? 'Progress ${widget.waShares}/100'
                          : code == 'special_login'
                              ? 'Boxes ${widget.specialBoxes.length}/100'
                              : 'Quick Task';
              return Card(
                elevation: 0,
                color: Colors.white,
                margin: const EdgeInsets.only(bottom: 10),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(16),
                  side: BorderSide(color: isBest ? const Color(0xFF86EFAC) : Colors.transparent),
                ),
                child: ListTile(
                  contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  leading: CircleAvatar(
                    backgroundColor: const Color(0xFFDCFCE7),
                    child: Icon(
                      code == 'smart_gmail'
                          ? Icons.mail_outline
                          : code == 'image_task'
                              ? Icons.image_outlined
                              : code == 'whatsapp_share'
                                  ? Icons.share
                                  : code == 'special_login'
                                      ? Icons.grid_view
                                      : Icons.task_alt,
                      color: kGreenDark,
                    ),
                  ),
                  title: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        code == 'whatsapp_share'
                            ? 'WhatsApp ${widget.waShares}/100'
                            : badgeText,
                        style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: kGreenPrimary),
                      ),
                      Text((d['title'] ?? 'Task').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5)),
                    ],
                  ),
                  subtitle: Text((d['shortDesc'] ?? 'Tap to open task & submit').toString(), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12)),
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
                        waShares: widget.waShares,
                        specialBoxes: widget.specialBoxes,
                      ),
                    ),
                  ),
                ),
              );
            },
          ),
        );
      },
    );
  }

  Widget _buildGuide() {
    final steps = _hindi
        ? [
            'Fresh Gmail Task kholen — auto-generated Name, DOB (Fixed 2000), Gmail & Password milenge.',
            'Chrome Incognito tab me naya Gmail banayein taaki duplicate issue na aaye.',
            'Charo fields (Name, DOB, Gmail, Password) Copy karein — sab copy hone par Submit unlock hoga.',
            '2-Step Verification aur personal recovery phone off rakhein.',
            'Sahi @gmail.com address confirm karke Submit karein (₹14–₹35 reward).',
            'WhatsApp Share me +1 ya +5 batch (6s cooldown) se 25/50/100 milestone claim karein.',
            'Wallet balance ₹31.25+ hone par (₹25+25% tax) Bank Transfer + Face Verify ke sath withdrawal lagayein.',
          ]
        : [
            'Open Fresh Gmail Task to get auto-generated Name, DOB (2000), Gmail, and Password.',
            'Create each Gmail inside an Incognito browser tab to avoid duplicate errors.',
            'Copy all 4 fields — the submit button unlocks automatically once all 4 are copied.',
            'Keep 2-Step Verification and personal recovery phone turned off.',
            'Confirm the exact @gmail.com address and submit for review (₹14–₹35).',
            'Use WhatsApp Share (+1 or +5 batch with 6s cooldown) to claim 25/50/100 milestones.',
            'Withdraw via Bank Transfer anytime (₹25/50/75/100 or >₹100) + 25% wallet tax & Live Face Verification.',
          ];

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(_hindi ? '7 आसान चरण' : '7 Easy Steps', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900)),
            Row(
              children: [
                ChoiceChip(label: const Text('हिंदी'), selected: _hindi, selectedColor: const Color(0xFFDCFCE7), onSelected: (_) => setState(() => _hindi = true)),
                const SizedBox(width: 6),
                ChoiceChip(label: const Text('EN'), selected: !_hindi, selectedColor: const Color(0xFFDCFCE7), onSelected: (_) => setState(() => _hindi = false)),
              ],
            ),
          ],
        ),
        const SizedBox(height: 10),
        ...steps.asMap().entries.map(
              (e) => Container(
                margin: const EdgeInsets.only(bottom: 8),
                padding: const EdgeInsets.all(13),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    CircleAvatar(radius: 12, backgroundColor: const Color(0xFFDCFCE7), child: Text('${e.key + 1}', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w900, color: kGreenDark))),
                    const SizedBox(width: 10),
                    Expanded(child: Text(e.value, style: const TextStyle(fontSize: 13))),
                  ],
                ),
              ),
            ),
        const SizedBox(height: 10),
        ElevatedButton.icon(
          style: ElevatedButton.styleFrom(backgroundColor: kGreenDark, foregroundColor: Colors.white),
          onPressed: () => launchUrl(Uri.parse(kTutorialUrl), mode: LaunchMode.externalApplication),
          icon: const Icon(Icons.play_circle_outline),
          label: const Text('Watch Video Tutorial'),
        ),
      ],
    );
  }

  Widget _buildHistory() {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance.collection('submissions').where('userId', isEqualTo: widget.uid).snapshots(),
      builder: (context, snap) {
        final fsSubs = (snap.data?.docs ?? []).map((d) => <String, dynamic>{...d.data(), 'id': d.id}).toList();
        final list = mergeSubmissionDocs(fsSubs, widget.rtdbSubmissions.isNotEmpty ? widget.rtdbSubmissions : _rtdbSubs)..sort(sortCreatedDesc);
        if (list.isEmpty) return const Center(child: Text('No submissions yet.', style: TextStyle(color: kTextMuted)));
        return ListView.builder(
          padding: const EdgeInsets.all(14),
          itemCount: list.length,
          itemBuilder: (ctx, i) {
            final s = list[i];
            final st = (s['status'] ?? 'Pending').toString();
            final amt = (s['creditedAmount'] ?? s['amount'] ?? 0) as num;
            final remark = (s['adminRemark'] ?? '').toString();
            final phoneTag = (s['reviewPhone'] ?? '').toString();
            final phoneFail = s['reviewPhoneStatus'] == 'fail';
            final color = st.toLowerCase() == 'approved' ? kGreenPrimary : st.toLowerCase() == 'rejected' ? const Color(0xFFDC2626) : const Color(0xFFD97706);

            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(child: Text((s['taskTitle'] ?? 'Task').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5))),
                      Text(fmtINR(amt), style: const TextStyle(fontWeight: FontWeight.w900)),
                    ],
                  ),
                  const SizedBox(height: 3),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(s['submittedEmail'] != null ? maskEmail(s['submittedEmail'].toString()) : (s['proofSummary'] ?? '').toString(), style: const TextStyle(fontSize: 11.5, color: kTextMuted)),
                      Text(st, style: TextStyle(color: color, fontWeight: FontWeight.w800, fontSize: 11.5)),
                    ],
                  ),
                  const SizedBox(height: 3),
                  Text((s['submittedAt'] ?? '').toString(), style: const TextStyle(fontSize: 10.5, color: kTextMuted)),
                  if (phoneTag.isNotEmpty) ...[
                    const SizedBox(height: 5),
                    Text(
                      phoneFail ? '❌ Phone Fail ($phoneTag)' : '✅ Mobile Verified ($phoneTag)',
                      style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: phoneFail ? const Color(0xFFDC2626) : kGreenPrimary),
                    ),
                  ],
                  if (remark.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text('Remark: $remark', style: const TextStyle(fontSize: 11, color: Color(0xFF92400E), fontWeight: FontWeight.w600)),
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
// FULL TASK DETAIL SCREEN (Old System: Copy-Gate Gmail, WhatsApp +5, 100-Box!)
// ============================================================================
class TaskDetailScreen extends StatefulWidget {
  final Map<String, dynamic> task;
  final String uid;
  final String userName;
  final String userEmail;
  final int waShares;
  final List<int> specialBoxes;
  const TaskDetailScreen({
    super.key,
    required this.task,
    required this.uid,
    required this.userName,
    required this.userEmail,
    required this.waShares,
    required this.specialBoxes,
  });

  @override
  State<TaskDetailScreen> createState() => _TaskDetailScreenState();
}

class _TaskDetailScreenState extends State<TaskDetailScreen> {
  final _emailCtrl = TextEditingController();
  final _proofCtrl = TextEditingController();
  GeneratedGmailIdentity _gen = GeneratedGmailIdentity.generate();
  final Set<String> _copied = {};
  bool _busy = false;
  int _waCooldown = 0;
  int _submitCooldown = 0;
  int _spamStrikes = 0;
  DateTime? _firstCopyAt;
  int _firstCopyWait = 0;
  Timer? _cooldownTimer;
  Timer? _submitTimer;
  Timer? _firstCopyTimer;
  Set<String> _existingEmails = {};
  String? _gmailVerifyError;
  String? _proofImageDataUrl;
  String _proofImageName = '';

  Future<void> _pickProofImage() async {
    try {
      final picker = ImagePicker();
      final xfile = await picker.pickImage(source: ImageSource.gallery, maxWidth: 850, maxHeight: 850, imageQuality: 55);
      if (xfile == null) return;
      var bytes = await xfile.readAsBytes();
      if (bytes.lengthInBytes > 145000) {
        final smaller = await picker.pickImage(source: ImageSource.gallery, maxWidth: 560, maxHeight: 560, imageQuality: 40);
        if (smaller != null) {
          bytes = await smaller.readAsBytes();
        }
      }
      if (bytes.lengthInBytes > 180000) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Image size badi hai (max ~180KB compressed). Chhoti screenshot chunein.')));
        }
        return;
      }
      if (mounted) {
        setState(() {
          _proofImageDataUrl = 'data:image/jpeg;base64,${base64Encode(bytes)}';
          _proofImageName = xfile.name;
        });
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Image select failed: $e')));
      }
    }
  }

  @override
  void initState() {
    super.initState();
    _loadSavedIdentity();
    _loadExistingEmails();
    _syncSubmitCooldown();
  }

  Future<void> _syncFirstCopyForIdentity(String emailKey) async {
    final prefs = await SharedPreferences.getInstance();
    final savedMs = prefs.getInt('oe_first_copy_ts_$emailKey') ?? 0;
    if (savedMs > 0) {
      final dt = DateTime.fromMillisecondsSinceEpoch(savedMs);
      final rem = max(0, 60 - DateTime.now().difference(dt).inSeconds);
      if (mounted) {
        setState(() {
          _firstCopyAt = dt;
          _firstCopyWait = rem;
        });
        if (rem > 0) _startFirstCopyTimer();
      }
    } else if (mounted) {
      _firstCopyTimer?.cancel();
      setState(() {
        _firstCopyAt = null;
        _firstCopyWait = 0;
      });
    }
  }

  void _startFirstCopyTimer() {
    _firstCopyTimer?.cancel();
    _firstCopyTimer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted || _firstCopyAt == null) {
        t.cancel();
        return;
      }
      final rem = max(0, 60 - DateTime.now().difference(_firstCopyAt!).inSeconds);
      setState(() => _firstCopyWait = rem);
      if (rem == 0) t.cancel();
    });
  }

  Future<void> _markFirstCopyStarted() async {
    if (_firstCopyAt != null) return;
    final now = DateTime.now();
    setState(() {
      _firstCopyAt = now;
      _firstCopyWait = 60;
    });
    _startFirstCopyTimer();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt('oe_first_copy_ts_${_gen.email}', now.millisecondsSinceEpoch);
  }

  Future<Map<String, dynamic>?> _captureSubmissionAuditAndCheckVpn() async {
    final tel = await SecurityGuard.getDeviceTelemetry();
    final prefs = await SharedPreferences.getInstance();
    var devId = tel.macAddress.trim();
    if (devId.isEmpty) {
      devId = prefs.getString('oe_device_fingerprint_v1') ?? '';
      if (devId.isEmpty) {
        final rnd = Random();
        String hex2() => rnd.nextInt(256).toRadixString(16).padLeft(2, '0').toUpperCase();
        devId = 'DEV-${hex2()}:${hex2()}:${hex2()}:${hex2()}';
        await prefs.setString('oe_device_fingerprint_v1', devId);
      }
    } else {
      devId = 'MAC-$devId';
    }

    var ip = prefs.getString('oe_public_ip_cache') ?? '';
    var locText = tel.gpsCoords.isNotEmpty ? 'GPS:${tel.gpsCoords}' : '';
    bool networkVpn = false;
    String networkVpnInfo = '';

    try {
      final res = await http.get(Uri.parse('https://ipwho.is/')).timeout(const Duration(seconds: 3));
      if (res.statusCode == 200) {
        final d = jsonDecode(res.body);
        if (d is Map && d['success'] != false) {
          final fetched = (d['ip'] ?? '').toString().trim();
          if (fetched.isNotEmpty) {
            ip = fetched;
            await prefs.setString('oe_public_ip_cache', ip);
          }
          final locParts = [d['city'], d['region'], d['country']]
              .where((e) => e != null && e.toString().trim().isNotEmpty)
              .map((e) => e.toString().trim())
              .toList();
          if (locParts.isNotEmpty) {
            final cityStr = locParts.join(', ');
            locText = locText.isNotEmpty ? '$cityStr [$locText]' : cityStr;
          }
          final sec = d['security'] is Map ? d['security'] as Map : const {};
          final conn = d['connection'] is Map ? d['connection'] as Map : const {};
          final org = '${conn['isp'] ?? ''} ${conn['org'] ?? ''}'.toLowerCase();
          if (sec['vpn'] == true || sec['proxy'] == true || sec['tor'] == true ||
              RegExp(r'(vpn|proxy|tor|mullvad|proton|nordvpn|expressvpn|surfshark|cloudflare warp|tunnel)').hasMatch(org)) {
            networkVpn = true;
            networkVpnInfo = (conn['isp'] ?? conn['org'] ?? 'VPN/Proxy').toString();
          }
        }
      }
    } catch (_) {}

    if (ip.isEmpty) {
      try {
        final res = await http.get(Uri.parse('https://api.ipify.org?format=json')).timeout(const Duration(seconds: 2));
        if (res.statusCode == 200) {
          final d = jsonDecode(res.body);
          final fetched = (d is Map ? d['ip'] : '').toString().trim();
          if (fetched.isNotEmpty) {
            ip = fetched;
            await prefs.setString('oe_public_ip_cache', ip);
          }
        }
      } catch (_) {}
    }

    if (tel.vpnActive || tel.installedVpnApps.isNotEmpty || networkVpn) {
      if (mounted) {
        final appNames = tel.installedVpnApps.map((a) => '• ${a.name} (${a.packageName})').join('\n');
        final msg = tel.installedVpnApps.isNotEmpty
            ? '⚠️ VPN App Detected!\nDelete/Uninstall these VPN apps before submitting:\n\n$appNames'
            : '⚠️ Active VPN / Proxy connection detected${networkVpnInfo.isNotEmpty ? " ($networkVpnInfo)" : ""}. VPN band karke submit karein!';
        await showDialog<void>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: const Text('VPN Blocked — Uninstall Required', style: TextStyle(fontWeight: FontWeight.w900, color: Color(0xFFDC2626))),
            content: Text(msg, style: const TextStyle(fontSize: 13)),
            actions: [
              if (tel.installedVpnApps.isNotEmpty)
                TextButton(
                  onPressed: () {
                    Navigator.pop(ctx);
                    SecurityGuard.openAppSettings(tel.installedVpnApps.first.packageName);
                  },
                  child: Text('Delete ${tel.installedVpnApps.first.name}'),
                ),
              ElevatedButton(onPressed: () => Navigator.pop(ctx), child: const Text('OK')),
            ],
          ),
        );
      }
      return null;
    }

    return {
      'submittedDeviceId': devId,
      if (ip.isNotEmpty) 'submittedIp': ip,
      if (locText.isNotEmpty) 'submittedLocation': locText,
      'submittedVpnDetected': false,
    };
  }

  void _openSecureSubmittingDialog({String title = 'Secure Submitting...', String subtitle = 'Verifying Gmail creation status, anti-spam checks, and saving submission...'}) {
    showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (_) => PopScope(
        canPop: false,
        child: AlertDialog(
          backgroundColor: const Color(0xFF060D1B),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const SizedBox(height: 8),
              const CircularProgressIndicator(color: kGreenBright),
              const SizedBox(height: 16),
              Text(title, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 16)),
              const SizedBox(height: 6),
              Text(
                subtitle,
                textAlign: TextAlign.center,
                style: const TextStyle(color: Colors.white70, fontSize: 12),
              ),
              const SizedBox(height: 6),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _syncSubmitCooldown() async {
    final prefs = await SharedPreferences.getInstance();
    final last = prefs.getInt('oe_last_submit_${widget.uid}') ?? 0;
    final elapsed = DateTime.now().millisecondsSinceEpoch - last;
    if (last > 0 && elapsed < 60000 && mounted) {
      _startSubmitCooldown(((60000 - elapsed) / 1000).ceil());
    }
  }

  void _startSubmitCooldown(int secs) {
    _submitTimer?.cancel();
    setState(() => _submitCooldown = secs);
    _submitTimer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) {
        t.cancel();
        return;
      }
      setState(() => _submitCooldown = max(0, _submitCooldown - 1));
      if (_submitCooldown == 0) t.cancel();
    });
  }

  Future<bool> _guardSubmissionSecurity() async {
    final db = FirebaseFirestore.instance;
    final uSnap = await db.collection('users').doc(widget.uid).get();
    final uData = uSnap.data() ?? {};
    if ((uData['status'] ?? 'active').toString().toLowerCase() == 'suspended') {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Account blocked due to suspicious activity.')));
      return false;
    }

    final prefs = await SharedPreferences.getInstance();
    final nowMs = DateTime.now().millisecondsSinceEpoch;
    final lastMs = prefs.getInt('oe_last_submit_${widget.uid}') ?? 0;
    final elapsed = nowMs - lastMs;
    if (lastMs > 0 && elapsed < 60000) {
      final rem = ((60000 - elapsed) / 1000).ceil();
      _startSubmitCooldown(rem);
      _spamStrikes++;
      if (_spamStrikes >= 4) {
        await db.collection('users').doc(widget.uid).update({
          'status': 'suspended',
          'suspendedAt': nowFormatted(),
          'suspiciousReason': 'Repeated task spam during 60s security cooldown',
          'adminWarning': 'Security Auto-Block: Repeated spam attempts.',
          'updatedAt': FieldValue.serverTimestamp(),
        }).catchError((_) {});
        if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Account auto-blocked for suspicious spam activity!')));
        return false;
      }
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Security cooldown: wait ${rem}s before next task!')));
      return false;
    }

    // 10-minute burst detector (>= 8 submissions inside 10 min -> auto-block)
    final rawBurst = prefs.getStringList('oe_burst_ts_${widget.uid}') ?? [];
    final recentBurst = rawBurst.map((e) => int.tryParse(e) ?? 0).where((t) => nowMs - t < 600000).toList()..add(nowMs);
    await prefs.setStringList('oe_burst_ts_${widget.uid}', recentBurst.map((e) => '$e').toList());
    if (recentBurst.length >= 8) {
      await db.collection('users').doc(widget.uid).update({
        'status': 'suspended',
        'suspendedAt': nowFormatted(),
        'suspiciousReason': 'Suspicious burst: 8+ submissions inside 10 minutes',
        'adminWarning': 'Security Auto-Block: Automated burst detected.',
        'updatedAt': FieldValue.serverTimestamp(),
      }).catchError((_) {});
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Account auto-blocked due to suspicious burst!')));
      return false;
    }

    // Enforce full details (Name, Email, 10-digit Mobile) after 2 submitted tasks
    final subSnap = await db.collection('submissions').where('userId', isEqualTo: widget.uid).get();
    if (subSnap.docs.length >= 2) {
      final privSnap = await db.collection('users').doc(widget.uid).collection('private').doc('info').get();
      final priv = privSnap.data() ?? {};
      final curName = (uData['name'] ?? widget.userName).toString().trim();
      final curEmail = (priv['email'] ?? uData['email'] ?? widget.userEmail).toString().trim();
      final curPhone = (priv['phone'] ?? uData['phone'] ?? uData['mobile'] ?? '').toString().replaceAll(RegExp(r'\D'), '');
      final incomplete = curName.length < 2 || curName.toLowerCase() == 'member' || !curEmail.contains('@') || curPhone.length < 10;
      if (incomplete && mounted) {
        final ok = await _promptMandatoryFullDetails(curName, curEmail, curPhone);
        if (!ok) return false;
      }
    }

    _spamStrikes = 0;
    await prefs.setInt('oe_last_submit_${widget.uid}', nowMs);
    _startSubmitCooldown(60);
    return true;
  }

  Future<bool> _promptMandatoryFullDetails(String initName, String initEmail, String initPhone) async {
    final nameCtrl = TextEditingController(text: initName.toLowerCase() == 'member' ? '' : initName);
    final emailCtrl = TextEditingController(text: initEmail);
    final phoneCtrl = TextEditingController(text: initPhone.length > 10 ? initPhone.substring(initPhone.length - 10) : initPhone);
    String? err;
    final res = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: const Text('Complete Full Details (Required After 2 Tasks)', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text('Please confirm your Full Name, Email, and 10-digit Mobile Number to submit more tasks.', style: TextStyle(fontSize: 12, color: kTextMuted)),
                const SizedBox(height: 10),
                TextField(controller: nameCtrl, decoration: const InputDecoration(labelText: 'Full Name')),
                const SizedBox(height: 8),
                TextField(controller: emailCtrl, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Email Address')),
                const SizedBox(height: 8),
                TextField(controller: phoneCtrl, keyboardType: TextInputType.phone, maxLength: 10, decoration: const InputDecoration(labelText: '10-Digit Mobile Number')),
                if (err != null) Text(err!, style: const TextStyle(color: Color(0xFFDC2626), fontSize: 11.5, fontWeight: FontWeight.w700)),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
              onPressed: () async {
                final n = nameCtrl.text.trim();
                final em = emailCtrl.text.trim().toLowerCase();
                final ph = phoneCtrl.text.replaceAll(RegExp(r'\D'), '');
                if (n.length < 2 || n.toLowerCase() == 'member') {
                  setS(() => err = 'Enter your real Full Name.');
                  return;
                }
                if (!em.contains('@') || !em.contains('.')) {
                  setS(() => err = 'Enter a valid Email Address.');
                  return;
                }
                if (ph.length != 10) {
                  setS(() => err = 'Enter a valid 10-digit Mobile Number.');
                  return;
                }
                await FirebaseFirestore.instance.collection('users').doc(widget.uid).update({
                  'name': n,
                  'email': em,
                  'phone': ph,
                  'updatedAt': FieldValue.serverTimestamp(),
                });
                await FirebaseFirestore.instance.collection('users').doc(widget.uid).collection('private').doc('info').set({
                  'uid': widget.uid,
                  'email': em,
                  'phone': ph,
                  'updatedAt': FieldValue.serverTimestamp(),
                }, SetOptions(merge: true));
                if (ctx.mounted) Navigator.pop(ctx, true);
              },
              child: const Text('Save & Continue'),
            ),
          ],
        ),
      ),
    );
    return res == true;
  }

  Future<void> _recordUsedGmail(String em) async {
    final prefs = await SharedPreferences.getInstance();
    final list = prefs.getStringList('oe_used_gmails_v1') ?? [];
    final clean = GeneratedGmailIdentity.canonicalizeGmail(em);
    if (!list.contains(clean)) list.add(clean);
    await prefs.setStringList('oe_used_gmails_v1', list.length > 150 ? list.sublist(list.length - 150) : list);
    if (mounted) setState(() => _existingEmails.add(clean));
  }

  Future<void> _loadSavedIdentity() async {
    final prefs = await SharedPreferences.getInstance();
    final used = prefs.getStringList('oe_used_gmails_v1') ?? [];
    _existingEmails.addAll(used.map(GeneratedGmailIdentity.canonicalizeGmail));
    final raw = prefs.getString('oe_active_gmail_identity');
    if (raw != null) {
      try {
        final parsed = GeneratedGmailIdentity.fromJson(jsonDecode(raw) as Map<String, dynamic>);
        if (parsed != null &&
            GeneratedGmailIdentity.isValidDotlessGmail(parsed.email) &&
            RegExp(r'[a-z].*[0-9]{6}@gmail\.com$').hasMatch(parsed.email) &&
            parsed.password.length >= 16 &&
            mounted) {
          setState(() => _gen = parsed);
          _syncFirstCopyForIdentity(parsed.email);
          return;
        }
      } catch (_) {}
    }
    final fresh = GeneratedGmailIdentity.generate(exclude: _existingEmails);
    if (mounted) setState(() => _gen = fresh);
    _persistIdentity(fresh);
    _syncFirstCopyForIdentity(fresh.email);
  }

  Future<void> _persistIdentity(GeneratedGmailIdentity id) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('oe_active_gmail_identity', jsonEncode(id.toJson()));
  }

  Future<void> _loadExistingEmails() async {
    try {
      final snap = await FirebaseFirestore.instance.collection('submissions').where('userId', isEqualTo: widget.uid).get();
      final s = <String>{..._existingEmails};
      for (final d in snap.docs) {
        final x = d.data();
        if (x['status'] != 'Rejected') {
          final em = (x['submittedEmail'] ?? '').toString().trim().toLowerCase();
          if (em.isNotEmpty) s.add(GeneratedGmailIdentity.canonicalizeGmail(em));
        }
      }
      if (mounted) setState(() => _existingEmails = s);
    } catch (_) {}
  }

  void _copyField(String key, String value, String label) {
    Clipboard.setData(ClipboardData(text: value));
    _markFirstCopyStarted();
    setState(() => _copied.add(key));
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$label copied (${_copied.length}/4)'), behavior: SnackBarBehavior.floating, duration: const Duration(milliseconds: 1100)));
  }

  void _startCooldown() {
    _cooldownTimer?.cancel();
    setState(() => _waCooldown = 6);
    _cooldownTimer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) {
        t.cancel();
        return;
      }
      setState(() => _waCooldown = max(0, _waCooldown - 1));
      if (_waCooldown == 0) t.cancel();
    });
  }

  @override
  void dispose() {
    _cooldownTimer?.cancel();
    _submitTimer?.cancel();
    _firstCopyTimer?.cancel();
    _emailCtrl.dispose();
    _proofCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final title = (widget.task['title'] ?? 'Task Details').toString();
    final taskId = (widget.task['id'] ?? '').toString();
    final code = (widget.task['code'] ?? 'smart_gmail').toString();
    final rewardLabel = (widget.task['rewardLabel'] ?? '₹14').toString();
    final minReward = (widget.task['minReward'] ?? 14) as num;
    final desc = (widget.task['shortDesc'] ?? '').toString();
    final instructions = (widget.task['instructions'] ?? '').toString();
    final actionUrl = (widget.task['actionUrl'] ?? '').toString();
    final customProofLabel = (widget.task['proofLabel'] ?? '').toString();
    final requiresShot = widget.task['requiresScreenshot'] == true;
    final steps = widget.task['steps'] is List ? List.from(widget.task['steps']).map((e) => e.toString()).toList() : <String>[];

    final isGmail = code == 'smart_gmail';
    final isWa = code == 'whatsapp_share';
    final isSpecial = code == 'special_login';
    final isTg = code == 'telegram_join';
    final isImageTask = code == 'image_task' || requiresShot;
    final isVideoTask = code == 'instagram_video';

    final allCopied = _copied.length >= 4;
    final candidateGmail = (_emailCtrl.text.trim().isNotEmpty ? _emailCtrl.text.trim() : _gen.email).toLowerCase();
    final isDup = isGmail && _existingEmails.contains(GeneratedGmailIdentity.canonicalizeGmail(candidateGmail));

    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(18)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(child: Text(title, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w900))),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                      decoration: BoxDecoration(color: const Color(0xFFDCFCE7), borderRadius: BorderRadius.circular(10)),
                      child: Text(rewardLabel, style: const TextStyle(color: kGreenDark, fontWeight: FontWeight.w900, fontSize: 12.5)),
                    ),
                  ],
                ),
                if (desc.isNotEmpty) ...[const SizedBox(height: 6), Text(desc, style: const TextStyle(fontSize: 12.5, color: kTextMuted))],
                if (instructions.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(color: const Color(0xFFF0F9FF), borderRadius: BorderRadius.circular(10), border: Border.all(color: const Color(0xFFBAE6FD))),
                    child: Text(instructions, style: const TextStyle(fontSize: 12, color: Color(0xFF0C4A6E), fontWeight: FontWeight.w600)),
                  ),
                ],
                if (actionUrl.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF0284C7), foregroundColor: Colors.white),
                    onPressed: () => launchUrl(Uri.parse(actionUrl), mode: LaunchMode.externalApplication),
                    icon: const Icon(Icons.open_in_new, size: 16),
                    label: const Text('Open Survey / Task Link', style: TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ],
                if (steps.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  ...steps.asMap().entries.map((e) => Padding(
                        padding: const EdgeInsets.only(bottom: 4),
                        child: Text('${e.key + 1}. ${e.value}', style: const TextStyle(fontSize: 12.5)),
                      )),
                ],
              ],
            ),
          ),

          // === 1. SMART GMAIL (OLD TASK SYSTEM: 4-Field Copy Gate + Dup Check) ===
          if (isGmail) ...[
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(color: const Color(0xFFF0FDF4), borderRadius: BorderRadius.circular(18), border: Border.all(color: const Color(0xFF86EFAC))),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(child: Text('Step 1: Copy Unique 6-Digit (${_copied.length}/4)', style: const TextStyle(fontWeight: FontWeight.w900, color: kGreenDark, fontSize: 13.5))),
                      TextButton.icon(
                        onPressed: () {
                          Clipboard.setData(ClipboardData(text: 'Name: ${_gen.fullName}\nDOB: ${_gen.dob}\nGmail: ${_gen.email}\nPassword: ${_gen.password}'));
                          _markFirstCopyStarted();
                          setState(() => _copied.addAll(['name', 'dob', 'email', 'password']));
                          ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('All 4 fields copied! 60s creation timer running.')));
                        },
                        icon: const Icon(Icons.copy_all, size: 16),
                        label: const Text('Copy All'),
                      ),
                      TextButton.icon(
                        onPressed: () async {
                          await _recordUsedGmail(_gen.email);
                          final fresh = GeneratedGmailIdentity.generate(exclude: _existingEmails);
                          _firstCopyTimer?.cancel();
                          setState(() {
                            _gen = fresh;
                            _copied.clear();
                            _emailCtrl.clear();
                            _firstCopyAt = null;
                            _firstCopyWait = 0;
                          });
                          await _persistIdentity(fresh);
                        },
                        icon: const Icon(Icons.refresh, size: 16),
                        label: const Text('New'),
                      ),
                    ],
                  ),
                  _genRow('name', 'Indian Name', _gen.fullName),
                  _genRow('dob', 'DOB (2000)', _gen.dob),
                  _genRow('email', 'Gmail ID', _gen.email),
                  _genRow('password', 'Password', _gen.password),
                  if (isDup)
                    Container(
                      margin: const EdgeInsets.only(top: 8),
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(color: const Color(0xFFFEF2F2), borderRadius: BorderRadius.circular(10), border: Border.all(color: const Color(0xFFFCA5A5))),
                      child: const Text('Duplicate Gmail detected! Generate new details.', style: TextStyle(fontSize: 12, color: Color(0xFFDC2626), fontWeight: FontWeight.w700)),
                    ),
                  if (_gmailVerifyError != null)
                    Container(
                      margin: const EdgeInsets.only(top: 8),
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(color: const Color(0xFFFEF2F2), borderRadius: BorderRadius.circular(10), border: Border.all(color: const Color(0xFFEF4444))),
                      child: Text(_gmailVerifyError!, style: const TextStyle(fontSize: 12, color: Color(0xFFB91C1C), fontWeight: FontWeight.w700)),
                    ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _emailCtrl,
                    decoration: InputDecoration(
                      filled: true,
                      fillColor: Colors.white,
                      labelText: 'Confirm Created Gmail',
                      hintText: _gen.email,
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                  if (_firstCopyAt != null) ...[
                    Container(
                      margin: const EdgeInsets.only(top: 8),
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                      decoration: BoxDecoration(
                        color: _firstCopyWait > 0 ? const Color(0xFFFEF3C7) : const Color(0xFFDCFCE7),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: _firstCopyWait > 0 ? const Color(0xFFF59E0B) : kGreenPrimary),
                      ),
                      child: Row(
                        children: [
                          Icon(Icons.timer_outlined, size: 16, color: _firstCopyWait > 0 ? const Color(0xFFB45309) : kGreenDark),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              _firstCopyWait > 0
                                  ? '60s First-Copy Creation Timer: ${_firstCopyWait}s left'
                                  : '60s Creation Timer Passed — Ready to Secure Submit',
                              style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: _firstCopyWait > 0 ? const Color(0xFF92400E) : kGreenDark),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                  const SizedBox(height: 12),
                  SizedBox(
                    height: 50,
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(backgroundColor: allCopied && _firstCopyWait == 0 && !isDup && _submitCooldown == 0 ? kGreenPrimary : Colors.grey, foregroundColor: Colors.white),
                      onPressed: (!allCopied || _firstCopyWait > 0 || isDup || _busy)
                          ? null
                          : () async {
                              final proof = (_emailCtrl.text.trim().isNotEmpty ? _emailCtrl.text.trim() : _gen.email).toLowerCase();
                              if (!GeneratedGmailIdentity.isValidDotlessGmail(proof)) {
                                ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Enter a valid dotless @gmail.com address (dots are disabled).')));
                                return;
                              }
                              setState(() {
                                _busy = true;
                                _gmailVerifyError = null;
                              });
                              _openSecureSubmittingDialog(
                                title: '🔄 Checking Gmail Creation...',
                                subtitle: 'Verifying via API whether this Gmail has been created on Google before submitting...',
                              );
                              var dialogClosed = false;
                              try {
                                final idToken = await FirebaseAuth.instance.currentUser?.getIdToken() ?? '';
                                if (idToken.isNotEmpty) {
                                  final verifyResp = await http
                                      .post(
                                        Uri.parse('$kDefaultGatewayUrl/api/email-verify/check'),
                                        headers: {'Content-Type': 'application/json'},
                                        body: jsonEncode({'idToken': idToken, 'email': proof}),
                                      )
                                      .timeout(const Duration(seconds: 38));
                                  final vJson = jsonDecode(verifyResp.body) as Map<String, dynamic>?;
                                  if (verifyResp.statusCode < 200 || verifyResp.statusCode >= 300 || vJson?['ok'] != true) {
                                    final errMsg = (vJson?['error'] ?? 'Gmail creation check failed.').toString();
                                    if (mounted) {
                                      setState(() => _gmailVerifyError = errMsg);
                                      Navigator.pop(context);
                                      dialogClosed = true;
                                      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errMsg)));
                                    }
                                    return;
                                  }
                                }
                                final ok = await _guardSubmissionSecurity();
                                if (!ok) {
                                  if (context.mounted) { Navigator.pop(context); dialogClosed = true; }
                                  return;
                                }
                                final audit = await _captureSubmissionAuditAndCheckVpn();
                                if (audit == null) {
                                  if (context.mounted) { Navigator.pop(context); dialogClosed = true; }
                                  return;
                                }
                                await Future.delayed(const Duration(milliseconds: 900));
                                final id = 'SUB-${DateTime.now().millisecondsSinceEpoch}';
                                await FirebaseFirestore.instance.collection('submissions').doc(id).set({
                                  'id': id,
                                  'userId': widget.uid,
                                  'userName': widget.userName,
                                  'userEmail': widget.userEmail,
                                  'taskCode': 'smart_gmail',
                                  'taskTitle': title,
                                  'proofSummary': proof,
                                  'submittedEmail': proof,
                                  'submittedPassword': _gen.password,
                                  ...audit,
                                  'amount': max(14, minReward).clamp(14, 500),
                                  'status': 'Pending',
                                  'submittedAt': nowFormatted(),
                                  'createdAt': FieldValue.serverTimestamp(),
                                  'updatedAt': FieldValue.serverTimestamp(),
                                });
                                await _recordUsedGmail(proof);
                                final nextId = GeneratedGmailIdentity.generate(exclude: _existingEmails);
                                await _persistIdentity(nextId);
                                if (context.mounted) {
                                  Navigator.pop(context);
                                  dialogClosed = true;
                                  Navigator.pop(context);
                                  ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Gmail submitted securely for verification!')));
                                }
                              } catch (e) {
                                if (!dialogClosed && context.mounted) {
                                  Navigator.pop(context);
                                  dialogClosed = true;
                                }
                                if (context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e')));
                                }
                              } finally {
                                if (!dialogClosed && context.mounted) Navigator.pop(context);
                                if (mounted) setState(() => _busy = false);
                              }
                            },
                      child: Text(
                        _busy
                            ? 'Secure Submitting...'
                            : _submitCooldown > 0
                                ? 'Cooldown: Wait ${_submitCooldown}s'
                                : !allCopied
                                    ? 'Copy All 4 Fields (${_copied.length}/4)'
                                    : _firstCopyWait > 0
                                        ? 'Wait ${_firstCopyWait}s Creation Timer...'
                                        : 'Secure Submit Gmail',
                        style: const TextStyle(fontWeight: FontWeight.w800),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],

          // === 2. WHATSAPP SHARE (Old System: +1/+5 with 6s Cooldown & Milestones) ===
          if (isWa) ...[
            const SizedBox(height: 14),
            StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
              stream: FirebaseFirestore.instance.collection('users').doc(widget.uid).snapshots(),
              builder: (context, snap) {
                final shares = ((snap.data?.data()?['whatsappShares'] ?? widget.waShares) as num).toInt();
                final claimAmt = shares >= 100 ? 100 : shares >= 50 ? 50 : shares >= 25 ? 25 : 0;
                return Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(18)),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text('Progress: $shares / 100 Shares', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15)),
                      const SizedBox(height: 8),
                      ClipRRect(
                        borderRadius: BorderRadius.circular(8),
                        child: LinearProgressIndicator(value: (shares / 100).clamp(0, 1), minHeight: 10, color: kGreenPrimary, backgroundColor: const Color(0xFFE5E7EB)),
                      ),
                      const SizedBox(height: 12),
                      Row(
                        children: [
                          Expanded(
                            child: ElevatedButton(
                              style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                              onPressed: () {
                                final next = min(100, shares + 1);
                                FirebaseFirestore.instance.collection('users').doc(widget.uid).update({'whatsappShares': next});
                                launchUrl(Uri.parse('https://wa.me/?text=${Uri.encodeComponent("Join Online Earning & complete daily micro tasks!")}'), mode: LaunchMode.externalApplication);
                              },
                              child: const Text('Share (+1)'),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: ElevatedButton(
                              style: ElevatedButton.styleFrom(backgroundColor: kGreenDark, foregroundColor: Colors.white),
                              onPressed: _waCooldown > 0
                                  ? null
                                  : () {
                                      final next = min(100, shares + 5);
                                      FirebaseFirestore.instance.collection('users').doc(widget.uid).update({'whatsappShares': next});
                                      _startCooldown();
                                    },
                              child: Text(_waCooldown > 0 ? 'Wait ${_waCooldown}s' : 'Batch (+5)'),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),
                      ElevatedButton(
                        style: ElevatedButton.styleFrom(backgroundColor: claimAmt > 0 && _submitCooldown == 0 ? kGreenPrimary : Colors.grey, foregroundColor: Colors.white),
                        onPressed: claimAmt == 0 || _busy
                            ? null
                            : () async {
                                setState(() => _busy = true);
                                _openSecureSubmittingDialog();
                                var dialogClosed = false;
                                try {
                                  final ok = await _guardSubmissionSecurity();
                                  if (!ok) {
                                    if (context.mounted) { Navigator.pop(context); dialogClosed = true; }
                                    return;
                                  }
                                  final audit = await _captureSubmissionAuditAndCheckVpn();
                                  if (audit == null) {
                                    if (context.mounted) { Navigator.pop(context); dialogClosed = true; }
                                    return;
                                  }
                                  await Future.delayed(const Duration(milliseconds: 900));
                                  final id = 'SUB-${DateTime.now().millisecondsSinceEpoch}';
                                  await FirebaseFirestore.instance.collection('submissions').doc(id).set({
                                    'id': id,
                                    'userId': widget.uid,
                                    'userName': widget.userName,
                                    'userEmail': widget.userEmail,
                                    'taskCode': 'whatsapp_share',
                                    'taskTitle': title,
                                    'proofSummary': '$shares Shares Milestone',
                                    if (_proofImageDataUrl != null) 'proofImage': _proofImageDataUrl,
                                    ...audit,
                                    'amount': claimAmt,
                                    'status': 'Pending',
                                    'submittedAt': nowFormatted(),
                                    'createdAt': FieldValue.serverTimestamp(),
                                    'updatedAt': FieldValue.serverTimestamp(),
                                  });
                                  if (context.mounted) {
                                    Navigator.pop(context);
                                    dialogClosed = true;
                                    Navigator.pop(context);
                                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Claimed ₹$claimAmt milestone securely!')));
                                  }
                                } finally {
                                  if (!dialogClosed && context.mounted) Navigator.pop(context);
                                  if (mounted) setState(() => _busy = false);
                                }
                              },
                        child: Text(_submitCooldown > 0 ? 'Cooldown: Wait ${_submitCooldown}s' : claimAmt > 0 ? 'Claim ₹$claimAmt Milestone Reward' : 'Reach 25 Shares to Claim'),
                      ),
                    ],
                  ),
                );
              },
            ),
          ],

          // === 3. SPECIAL LOGIN 100-BOX DESK ===
          if (isSpecial) ...[
            const SizedBox(height: 14),
            StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
              stream: FirebaseFirestore.instance.collection('users').doc(widget.uid).snapshots(),
              builder: (context, snap) {
                final raw = snap.data?.data()?['specialLoginBoxes'];
                final boxes = raw is List ? List.from(raw).map((e) => int.tryParse(e.toString()) ?? -1).where((n) => n >= 1 && n <= 100).toSet() : widget.specialBoxes.toSet();
                return Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(18)),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('100-Box Progress: ${boxes.length}/100 (Est. ₹${boxes.length * 2})', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 13.5)),
                      const SizedBox(height: 10),
                      GridView.builder(
                        shrinkWrap: true,
                        physics: const NeverScrollableScrollPhysics(),
                        gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 5, crossAxisSpacing: 6, mainAxisSpacing: 6, childAspectRatio: 1.3),
                        itemCount: 100,
                        itemBuilder: (ctx, idx) {
                          final numVal = idx + 1;
                          final active = boxes.contains(numVal);
                          return InkWell(
                            onTap: () {
                              final next = Set<int>.from(boxes);
                              if (active) {
                                next.remove(numVal);
                              } else {
                                next.add(numVal);
                              }
                              final sorted = next.toList()..sort();
                              FirebaseFirestore.instance.collection('users').doc(widget.uid).update({'specialLoginBoxes': sorted});
                            },
                            child: Container(
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: active ? kGreenPrimary : const Color(0xFFF3F4F6),
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Text('$numVal', style: TextStyle(fontWeight: FontWeight.w800, color: active ? Colors.white : kTextDark, fontSize: 12)),
                            ),
                          );
                        },
                      ),
                    ],
                  ),
                );
              },
            ),
          ],

          // === 4. IMAGE / VIDEO / TELEGRAM / SURVEY / GENERIC TASKS ===
          if (!isGmail && !isWa && !isSpecial) ...[
            if (isTg) ...[
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF0284C7), foregroundColor: Colors.white),
                      onPressed: () => launchUrl(Uri.parse(kTgChannel), mode: LaunchMode.externalApplication),
                      child: const Text('Join Channel'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => launchUrl(Uri.parse(kTgSupport), mode: LaunchMode.externalApplication),
                      child: const Text('Support Group'),
                    ),
                  ),
                ],
              ),
            ],
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(18)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF0FDF4),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFF86EFAC)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              isImageTask ? 'Upload Task Image / Screenshot *' : 'Screenshot Proof (${isVideoTask ? "Recommended" : "Optional"})',
                              style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: kGreenDark),
                            ),
                            if (_proofImageDataUrl != null)
                              TextButton(
                                onPressed: () => setState(() {
                                  _proofImageDataUrl = null;
                                  _proofImageName = '';
                                }),
                                child: const Text('Remove', style: TextStyle(fontSize: 11.5, color: Color(0xFFDC2626))),
                              ),
                          ],
                        ),
                        if (_proofImageDataUrl != null) ...[
                          const SizedBox(height: 8),
                          ClipRRect(
                            borderRadius: BorderRadius.circular(10),
                            child: Image.memory(
                              base64Decode(_proofImageDataUrl!.split(',').last),
                              height: 150,
                              fit: BoxFit.contain,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(_proofImageName, style: const TextStyle(fontSize: 10.5, color: kTextMuted), overflow: TextOverflow.ellipsis),
                        ],
                        const SizedBox(height: 8),
                        OutlinedButton.icon(
                          style: OutlinedButton.styleFrom(
                            foregroundColor: kGreenDark,
                            side: const BorderSide(color: kGreenPrimary),
                            backgroundColor: Colors.white,
                          ),
                          onPressed: _pickProofImage,
                          icon: const Icon(Icons.add_photo_alternate_outlined, size: 18),
                          label: Text(_proofImageDataUrl == null ? 'Select Image / Screenshot from Gallery' : 'Change Selected Image'),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _proofCtrl,
                    maxLines: 2,
                    decoration: InputDecoration(
                      labelText: customProofLabel.isNotEmpty
                          ? customProofLabel
                          : isTg
                              ? 'Your Telegram Username (@name)'
                              : isImageTask
                                  ? 'Image Description / Note (Optional)'
                                  : isVideoTask
                                      ? 'Reels / Video Post URL or Handle'
                                      : 'Completion Proof / Code',
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                  const SizedBox(height: 12),
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: _submitCooldown == 0 ? kGreenPrimary : Colors.grey, foregroundColor: Colors.white, padding: const EdgeInsets.symmetric(vertical: 14)),
                    onPressed: _busy
                        ? null
                        : () async {
                            if (isImageTask && _proofImageDataUrl == null) {
                              ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Image task ke liye gallery se screenshot/photo upload karna zaroori hai!')));
                              return;
                            }
                            if (!isImageTask && _proofCtrl.text.trim().isEmpty && _proofImageDataUrl == null) {
                              ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Please enter proof text or attach an image.')));
                              return;
                            }
                            setState(() => _busy = true);
                            _openSecureSubmittingDialog();
                            var dialogClosed = false;
                            try {
                              final ok = await _guardSubmissionSecurity();
                              if (!ok) {
                                if (context.mounted) { Navigator.pop(context); dialogClosed = true; }
                                return;
                              }
                              final audit = await _captureSubmissionAuditAndCheckVpn();
                              if (audit == null) {
                                if (context.mounted) { Navigator.pop(context); dialogClosed = true; }
                                return;
                              }
                              await Future.delayed(const Duration(milliseconds: 900));
                              final id = 'SUB-${DateTime.now().millisecondsSinceEpoch}';
                              final summary = _proofCtrl.text.trim().isNotEmpty
                                  ? _proofCtrl.text.trim()
                                  : 'Uploaded image proof ($_proofImageName)';
                              await FirebaseFirestore.instance.collection('submissions').doc(id).set({
                                'id': id,
                                if (taskId.isNotEmpty) 'taskId': taskId,
                                'userId': widget.uid,
                                'userName': widget.userName,
                                'userEmail': widget.userEmail,
                                'taskCode': code,
                                'taskTitle': title,
                                'proofSummary': summary,
                                if (_proofImageDataUrl != null) 'proofImage': _proofImageDataUrl,
                                ...audit,
                                'amount': minReward.clamp(1, 500),
                                'status': 'Pending',
                                'submittedAt': nowFormatted(),
                                'createdAt': FieldValue.serverTimestamp(),
                                'updatedAt': FieldValue.serverTimestamp(),
                              });
                              if (context.mounted) {
                                Navigator.pop(context);
                                dialogClosed = true;
                                Navigator.pop(context);
                                ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Task proof & background audit submitted securely!')));
                              }
                            } finally {
                              if (!dialogClosed && context.mounted) Navigator.pop(context);
                              if (mounted) setState(() => _busy = false);
                            }
                          },
                    child: Text(_busy ? 'Secure Submitting...' : _submitCooldown > 0 ? 'Cooldown: Wait ${_submitCooldown}s' : 'Secure Submit Proof', style: const TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _genRow(String key, String label, String value) {
    final done = _copied.contains(key);
    return Container(
      margin: const EdgeInsets.only(bottom: 6),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: done ? const Color(0xFFDCFCE7) : Colors.white,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: done ? kGreenPrimary : const Color(0xFFE5E7EB)),
      ),
      child: Row(
        children: [
          SizedBox(width: 82, child: Text(label, style: const TextStyle(fontSize: 11, color: kTextMuted, fontWeight: FontWeight.w700))),
          Expanded(child: Text(value, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: kTextDark), overflow: TextOverflow.ellipsis)),
          ElevatedButton.icon(
            style: ElevatedButton.styleFrom(
              backgroundColor: done ? kGreenPrimary : kGreenDark,
              foregroundColor: Colors.white,
              minimumSize: const Size(68, 32),
              padding: const EdgeInsets.symmetric(horizontal: 8),
            ),
            onPressed: () => _copyField(key, value, label),
            icon: Icon(done ? Icons.check : Icons.copy, size: 14),
            label: Text(done ? 'Done' : 'Copy', style: const TextStyle(fontSize: 11)),
          ),
        ],
      ),
    );
  }
}

// ===== COMPLAINTS SCREEN =====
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
  void dispose() {
    _subjCtrl.dispose();
    _msgCtrl.dispose();
    super.dispose();
  }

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
                const Text('Raise a Complaint', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                const SizedBox(height: 10),
                TextField(controller: _subjCtrl, decoration: InputDecoration(labelText: 'Subject', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)))),
                const SizedBox(height: 10),
                TextField(controller: _msgCtrl, maxLines: 3, decoration: InputDecoration(labelText: 'Describe your issue', border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)))),
                const SizedBox(height: 12),
                ElevatedButton(
                  style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
                  onPressed: _busy
                      ? null
                      : () async {
                          if (_subjCtrl.text.trim().isEmpty || _msgCtrl.text.trim().isEmpty) return;
                          setState(() => _busy = true);
                          try {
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
                            if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Complaint submitted!')));
                          } finally {
                            if (mounted) setState(() => _busy = false);
                          }
                        },
                  child: Text(_busy ? 'Sending...' : 'Submit Complaint', style: const TextStyle(fontWeight: FontWeight.w800)),
                ),
              ],
            ),
          ),
          const SizedBox(height: 18),
          const Text('My Complaints', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
          const SizedBox(height: 10),
          StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
            stream: FirebaseFirestore.instance.collection('complaints').where('userId', isEqualTo: widget.uid).snapshots(),
            builder: (context, snap) {
              final list = (snap.data?.docs ?? []).map((d) => d.data()).toList()..sort(sortCreatedDesc);
              if (list.isEmpty) {
                return Container(padding: const EdgeInsets.all(16), decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)), child: const Text('No complaints yet.', style: TextStyle(color: kTextMuted)));
              }
              return Column(
                children: list.map((c) {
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

// ===== INVITE TAB =====
class _InviteTab extends StatefulWidget {
  final String uid;
  final String refCode;
  const _InviteTab({required this.uid, required this.refCode});

  @override
  State<_InviteTab> createState() => _InviteTabState();
}

class _InviteTabState extends State<_InviteTab> {
  final _tgCtrl = TextEditingController();
  bool _claimingTg = false;

  @override
  void dispose() {
    _tgCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitTgClaim(num tgBonus) async {
    final handle = _tgCtrl.text.trim();
    if (handle.length < 3) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Enter your Telegram @username first.')));
      return;
    }
    setState(() => _claimingTg = true);
    try {
      final db = FirebaseFirestore.instance;
      final claimRef = db.collection('bonusClaims').doc('TG-${widget.uid}');
      final prev = await claimRef.get();
      if (prev.exists && (prev.data()?['status'] ?? '') != 'Rejected') {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Telegram bonus already claimed!')));
        }
        return;
      }
      final u = FirebaseAuth.instance.currentUser;
      await claimRef.set({
        'userId': widget.uid,
        'userName': (u?.displayName ?? 'Member').toString(),
        if ((u?.email ?? '').isNotEmpty) 'userEmail': u!.email,
        'type': 'telegram_join',
        'amount': tgBonus,
        'telegramHandle': handle,
        'note': 'Telegram Channel & Group Joining Bonus',
        'status': 'Pending',
        'createdAt': nowFormatted(),
        'createdAtServer': FieldValue.serverTimestamp(),
      });
      _tgCtrl.clear();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Telegram ₹$tgBonus claim sent for Admin verification!')));
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Claim error: $e')));
      }
    } finally {
      if (mounted) setState(() => _claimingTg = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final refCode = widget.refCode;
    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance.collection('settings').doc('portal').snapshots(),
      builder: (context, setSnap) {
        final sData = setSnap.data?.data() ?? const {};
        final refBonus = (sData['referralBonus'] ?? 2) as num;
        final signupBonus = (sData['signupBonus'] ?? 5) as num;
        final tgBonus = (sData['telegramBonus'] ?? 3) as num;

        return ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(gradient: const LinearGradient(colors: [kGreenDark, kGreenPrimary]), borderRadius: BorderRadius.circular(22)),
              child: Column(
                children: [
                  const Icon(Icons.card_giftcard, color: Colors.white, size: 42),
                  const SizedBox(height: 8),
                  Text('Invite Friends & Earn ₹$refBonus / Login', style: const TextStyle(color: Colors.white, fontSize: 19, fontWeight: FontWeight.w900)),
                  const SizedBox(height: 4),
                  Text(
                    'Friend ke login karte hi ₹$refBonus Pending Verification me Balance par dikhega. Admin 3-Level Verify karne par withdrawable ho jayega! (Signup Bonus: ₹$signupBonus)',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: Colors.white.withValues(alpha: 0.9), fontSize: 11.5),
                  ),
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
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(foregroundColor: Colors.white, side: const BorderSide(color: Colors.white70)),
                    onPressed: () => launchUrl(
                      Uri.parse('https://wa.me/?text=${Uri.encodeComponent("Join Online Earning App & get ₹$signupBonus welcome bonus! Use my Referral Code: $refCode")}'),
                      mode: LaunchMode.externalApplication,
                    ),
                    icon: const Icon(Icons.share, size: 16),
                    label: const Text('Share Referral Code'),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            // Telegram Joining Bonus Program
            StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
              stream: FirebaseFirestore.instance.collection('bonusClaims').doc('TG-${widget.uid}').snapshots(),
              builder: (context, tgSnap) {
                final tgData = tgSnap.data?.data();
                final tgStatus = (tgData?['status'] ?? '').toString();
                return Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16), border: Border.all(color: const Color(0xFFBAE6FD))),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const Icon(Icons.send, color: Color(0xFF0284C7), size: 18),
                          const SizedBox(width: 6),
                          Expanded(child: Text('Telegram Joining Bonus (₹$tgBonus)', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 14))),
                          OutlinedButton(
                            onPressed: () => launchUrl(Uri.parse('https://t.me/onlineearningdesk'), mode: LaunchMode.externalApplication),
                            child: const Text('Join TG', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      if (tgData != null && tgStatus != 'Rejected')
                        Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(color: const Color(0xFFF0FDF4), borderRadius: BorderRadius.circular(10)),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(child: Text('Handle: ${tgData['telegramHandle'] ?? 'Submitted'}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12))),
                              Text(
                                tgStatus == 'Credited' ? 'Credited ₹${tgData['amount']} ✅' : 'Pending Verify',
                                style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12, color: tgStatus == 'Credited' ? kGreenPrimary : const Color(0xFFD97706)),
                              ),
                            ],
                          ),
                        )
                      else ...[
                        TextField(
                          controller: _tgCtrl,
                          decoration: const InputDecoration(
                            prefixIcon: Icon(Icons.alternate_email, color: Color(0xFF0284C7)),
                            hintText: '@YourTelegramUsername',
                            border: OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(12))),
                          ),
                        ),
                        const SizedBox(height: 8),
                        SizedBox(
                          width: double.infinity,
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF0284C7), foregroundColor: Colors.white),
                            onPressed: _claimingTg ? null : () => _submitTgClaim(tgBonus),
                            child: Text(_claimingTg ? 'Submitting...' : 'Claim ₹$tgBonus Telegram Bonus', style: const TextStyle(fontWeight: FontWeight.w800)),
                          ),
                        ),
                      ],
                    ],
                  ),
                );
              },
            ),
            const SizedBox(height: 16),
            const Text('Referred Friends & Contact Details', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
            const SizedBox(height: 8),
            StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
              stream: FirebaseFirestore.instance.collection('referrals').where('referrerId', isEqualTo: widget.uid).snapshots(),
              builder: (context, snap) {
                final docs = snap.data?.docs ?? [];
                if (docs.isEmpty) {
                  return Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                    child: const Text('Abhi tak kisi friend ne login nahi kiya hai.', style: TextStyle(color: kTextMuted)),
                  );
                }
                return Column(
                  children: docs.map((d) {
                    final r = d.data();
                    final rEmail = (r['email'] ?? '').toString();
                    final rPhone = (r['phone'] ?? '').toString();
                    final bStatus = (r['bonusStatus'] ?? 'Pending').toString();
                    final loginAt = (r['loggedInAt'] ?? r['joinedAt'] ?? '').toString();
                    return Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFFE2E8F0))),
                      child: Row(
                        children: [
                          CircleAvatar(
                            backgroundColor: bStatus == 'Credited' ? const Color(0xFFDCFCE7) : const Color(0xFFFEF3C7),
                            child: Icon(
                              bStatus == 'Credited' ? Icons.verified_user : Icons.hourglass_top,
                              color: bStatus == 'Credited' ? kGreenPrimary : const Color(0xFFD97706),
                              size: 18,
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text((r['name'] ?? 'Friend').toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5)),
                                if (rEmail.isNotEmpty) Text('Email: $rEmail', style: const TextStyle(fontSize: 11.5, color: kTextMuted)),
                                if (rPhone.isNotEmpty) Text('Phone: $rPhone', style: const TextStyle(fontSize: 11.5, color: kTextMuted)),
                                Text('Logged In: $loginAt', style: const TextStyle(fontSize: 10.5, color: Color(0xFF0284C7))),
                              ],
                            ),
                          ),
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              Text('+${fmtINR((r['bonusAmount'] ?? refBonus) as num)}', style: const TextStyle(color: kGreenPrimary, fontWeight: FontWeight.w900, fontSize: 14)),
                              Text(
                                bStatus == 'Credited' ? 'Withdrawable' : bStatus == 'Rejected' ? 'Rejected' : 'Pending Verify',
                                style: TextStyle(
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w800,
                                  color: bStatus == 'Credited' ? kGreenPrimary : bStatus == 'Rejected' ? const Color(0xFFDC2626) : const Color(0xFFD97706),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    );
                  }).toList(),
                );
              },
            ),
            const SizedBox(height: 16),
            const Text('My Bonus History', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
            const SizedBox(height: 8),
            StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
              stream: FirebaseFirestore.instance.collection('bonusClaims').where('userId', isEqualTo: widget.uid).snapshots(),
              builder: (context, bSnap) {
                final bDocs = bSnap.data?.docs ?? [];
                if (bDocs.isEmpty) {
                  return Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                    child: const Text('No bonuses recorded yet.', style: TextStyle(color: kTextMuted, fontSize: 12)),
                  );
                }
                return Column(
                  children: bDocs.map((d) {
                    final b = d.data();
                    final st = (b['status'] ?? 'Pending').toString();
                    return Container(
                      margin: const EdgeInsets.only(bottom: 6),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12)),
                      child: Row(
                        children: [
                          const Icon(Icons.redeem, color: kGreenPrimary, size: 18),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text((b['note'] ?? b['type'] ?? 'Bonus').toString(), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12.5)),
                                Text('${(b['type'] ?? '').toString().toUpperCase()} • ${b['createdAt'] ?? ''}', style: const TextStyle(fontSize: 10.5, color: kTextMuted)),
                              ],
                            ),
                          ),
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              Text('+${fmtINR((b['amount'] ?? 0) as num)}', style: const TextStyle(color: kGreenPrimary, fontWeight: FontWeight.w900)),
                              Text(st, style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: st == 'Credited' ? kGreenPrimary : st == 'Rejected' ? const Color(0xFFDC2626) : const Color(0xFFD97706))),
                            ],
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
}

// ===== WALLET TAB (Balance + Instant Withdraw + Complete Withdrawal History) =====
class _WalletTab extends StatefulWidget {
  final String uid;
  final num balance;
  final num totalEarned;
  final Map<String, dynamic>? userData;
  final VoidCallback onWithdraw;

  const _WalletTab({
    required this.uid,
    required this.balance,
    required this.totalEarned,
    this.userData,
    required this.onWithdraw,
  });

  @override
  State<_WalletTab> createState() => _WalletTabState();
}

class _WalletTabState extends State<_WalletTab> {
  String _filter = 'All';
  List<Map<String, dynamic>> _rtdbDocs = const [];

  @override
  void initState() {
    super.initState();
    _loadRtdb();
  }

  Future<void> _loadRtdb() async {
    final rows = await fetchRtdbUserWithdrawals(widget.uid);
    if (mounted && rows.isNotEmpty) setState(() => _rtdbDocs = rows);
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance.collection('withdrawals').where('userId', isEqualTo: widget.uid).snapshots(),
      builder: (context, snap) {
        final fsDocs = (snap.data?.docs ?? []).map((d) => <String, dynamic>{...d.data(), 'id': d.id}).toList();
        final rawDocs = mergeWithdrawals(fsDocs, _rtdbDocs);
        final allCount = rawDocs.length;
        final pendingList = rawDocs.where((w) => normWithdrawStatus(w['status']) == 'Pending').toList();
        final paidList = rawDocs.where((w) => normWithdrawStatus(w['status']) == 'Paid').toList();
        final rejectedList = rawDocs.where((w) => normWithdrawStatus(w['status']) == 'Rejected').toList();
        final totalPaid = paidList.fold<num>(0, (acc, w) => acc + ((w['amount'] ?? 0) as num));

        final visible = _filter == 'Pending'
            ? pendingList
            : _filter == 'Paid'
                ? paidList
                : _filter == 'Rejected'
                    ? rejectedList
                    : rawDocs;

        return ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                gradient: const LinearGradient(colors: [Color(0xFF14532D), Color(0xFF16A34A)], begin: Alignment.topLeft, end: Alignment.bottomRight),
                borderRadius: BorderRadius.circular(20),
                boxShadow: [BoxShadow(color: kGreenPrimary.withValues(alpha: 0.25), blurRadius: 16, offset: const Offset(0, 6))],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Wallet & Withdrawal Center', style: TextStyle(color: Color(0xFFBBF7D0), fontSize: 12, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 6),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                        stream: FirebaseFirestore.instance.collection('referrals').where('referrerId', isEqualTo: widget.uid).snapshots(),
                        builder: (context, rSnap) {
                          final pendingRefSum = (rSnap.data?.docs ?? [])
                              .where((d) => (d.data()['bonusStatus'] ?? '').toString() == 'Pending')
                              .fold<num>(0, (s, d) => s + ((d.data()['bonusAmount'] ?? 0) as num));
                          return Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(fmtINR(widget.balance), style: const TextStyle(color: Colors.white, fontSize: 30, fontWeight: FontWeight.w900)),
                              Text(
                                pendingRefSum > 0
                                    ? '+ ${fmtINR(pendingRefSum)} Ref Verify Pending (Showing ${fmtINR(widget.balance + pendingRefSum)})'
                                    : 'Total Earned: ${fmtINR(widget.totalEarned)} • Paid: ${fmtINR(totalPaid)}',
                                style: const TextStyle(color: Color(0xFFD1FAE5), fontSize: 11),
                              ),
                            ],
                          );
                        },
                      ),
                      ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(backgroundColor: Colors.white, foregroundColor: kGreenDark, padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11)),
                        onPressed: widget.onWithdraw,
                        icon: const Icon(Icons.outbox_outlined, size: 18),
                        label: const Text('Withdraw', style: TextStyle(fontWeight: FontWeight.w800)),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            if ((widget.userData?['faceFraudFlag'] ?? '').toString().isNotEmpty) ...[
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: const Color(0xFFFEF2F2),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: const Color(0xFFFCA5A5)),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Icon(Icons.gpp_bad_outlined, color: Color(0xFFDC2626), size: 22),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        'Security Flag Alert: ${widget.userData!['faceFraudFlag']}. Admin review pending.',
                        style: const TextStyle(color: Color(0xFF991B1B), fontSize: 12, fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
            ],
            Row(
              children: [
                const Icon(Icons.receipt_long, size: 18, color: kGreenDark),
                const SizedBox(width: 6),
                const Text('Withdrawal History', style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: kTextDark)),
                const Spacer(),
                Text('$allCount total', style: const TextStyle(fontSize: 11.5, color: kTextMuted, fontWeight: FontWeight.w700)),
              ],
            ),
            const SizedBox(height: 10),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _chip('All', allCount, kTextDark),
                  const SizedBox(width: 8),
                  _chip('Pending', pendingList.length, const Color(0xFFD97706)),
                  const SizedBox(width: 8),
                  _chip('Paid', paidList.length, kGreenPrimary),
                  const SizedBox(width: 8),
                  _chip('Rejected', rejectedList.length, const Color(0xFFDC2626)),
                ],
              ),
            ),
            const SizedBox(height: 12),
            if (snap.connectionState == ConnectionState.waiting && rawDocs.isEmpty)
              const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()))
            else if (visible.isEmpty)
              Container(
                padding: const EdgeInsets.all(22),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
                child: Column(
                  children: [
                    const Icon(Icons.account_balance_wallet_outlined, size: 36, color: kTextMuted),
                    const SizedBox(height: 8),
                    Text(_filter == 'All' ? 'No withdrawal requests yet.\nTap Withdraw above (Min ₹25 + 25% Tax = ₹31.25 wallet).' : 'No $_filter withdrawals.', textAlign: TextAlign.center, style: const TextStyle(color: kTextMuted, fontSize: 12.5)),
                  ],
                ),
              )
            else
              ...visible.map((w) {
                final st = normWithdrawStatus(w['status']);
                final amt = (w['amount'] ?? 0) as num;
                final taxAmt = (w['taxAmount'] ?? 0) as num;
                final totalDebited = (w['totalDeducted'] ?? amt) as num;
                final bankName = (w['bankName'] ?? '').toString();
                final bankIfsc = (w['bankIfsc'] ?? '').toString();
                final faceFlag = (w['faceDuplicateFlag'] ?? '').toString();
                final selfPct = w['faceSelfMatchPct'];
                final method = wdMethod(w);
                final dest = wdDest(w);
                final reqAt = fmtDateValue(w['requestedAt'] ?? w['createdAt']);
                final paidAt = fmtDateValue(w['paidAt'] ?? w['reviewedAt']);
                final note = wdNote(w);
                final stColor = st == 'Paid' ? kGreenPrimary : st == 'Rejected' ? const Color(0xFFDC2626) : const Color(0xFFD97706);
                final stBg = st == 'Paid' ? const Color(0xFFDCFCE7) : st == 'Rejected' ? const Color(0xFFFEE2E2) : const Color(0xFFFEF3C7);

                return Container(
                  margin: const EdgeInsets.only(bottom: 10),
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: st == 'Rejected' ? const Color(0xFFFECACA) : st == 'Paid' ? const Color(0xFFBBF7D0) : const Color(0xFFE5E7EB)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(color: const Color(0xFFF3F4F6), borderRadius: BorderRadius.circular(8)),
                            child: Text(method.toUpperCase(), style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: kTextDark)),
                          ),
                          const SizedBox(width: 8),
                          Expanded(child: Text(dest, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5), overflow: TextOverflow.ellipsis)),
                          Text(fmtINR(amt), style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15.5, color: kTextDark)),
                        ],
                      ),
                      if (bankName.isNotEmpty || taxAmt > 0) ...[
                        const SizedBox(height: 5),
                        Text(
                          '${bankName.isNotEmpty ? "$bankName ($bankIfsc) • " : ""}${taxAmt > 0 ? "Tax 25%: ${fmtINR(taxAmt)} • Debit: ${fmtINR(totalDebited)}" : ""}',
                          style: const TextStyle(fontSize: 11, color: kTextMuted, fontWeight: FontWeight.w600),
                        ),
                      ],
                      if (selfPct != null || faceFlag.isNotEmpty) ...[
                        const SizedBox(height: 5),
                        Text(
                          faceFlag.isNotEmpty
                              ? '🚨 $faceFlag'
                              : '🛡️ Live Face Verified (${(selfPct as num).toStringAsFixed(1)}% match)',
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                            color: faceFlag.isNotEmpty ? const Color(0xFFDC2626) : kGreenPrimary,
                          ),
                        ),
                      ],
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          Expanded(child: Text('Requested: $reqAt${paidAt.isNotEmpty ? "\nProcessed: $paidAt" : ""}', style: const TextStyle(fontSize: 11, color: kTextMuted))),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                            decoration: BoxDecoration(color: stBg, borderRadius: BorderRadius.circular(20)),
                            child: Text(st, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: stColor)),
                          ),
                        ],
                      ),
                      if (note.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        Text('Admin Note: $note', style: const TextStyle(fontSize: 11.5, color: Color(0xFF92400E), fontWeight: FontWeight.w600)),
                      ],
                    ],
                  ),
                );
              }),
          ],
        );
      },
    );
  }

  Widget _chip(String label, int count, Color color) {
    final active = _filter == label;
    return ChoiceChip(
      label: Text('$label ($count)', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: active ? Colors.white : color)),
      selected: active,
      selectedColor: kGreenDark,
      backgroundColor: Colors.white,
      onSelected: (_) => setState(() => _filter = label),
    );
  }
}

// ===== NEWS / ANNOUNCEMENTS SCREEN =====
class NewsScreen extends StatelessWidget {
  const NewsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Announcements & Updates', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 17))),
      body: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
        stream: FirebaseFirestore.instance.collection('notices').limit(40).snapshots(),
        builder: (context, snap) {
          final list = (snap.data?.docs ?? []).map((d) => d.data()).toList()..sort(sortCreatedDesc);
          if (list.isEmpty) return const Center(child: Text('No notices yet.', style: TextStyle(color: kTextMuted)));
          return ListView.builder(
            padding: const EdgeInsets.all(16),
            itemCount: list.length,
            itemBuilder: (ctx, i) {
              final n = list[i];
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
      ),
    );
  }
}

// ===== MY PROFILE TAB + QUICK LINKS =====
class _MyTab extends StatelessWidget {
  final String uid;
  final String name;
  final String email;
  final String phone;
  final String status;
  final num balance;
  final Map<String, dynamic> userData;
  final VoidCallback onWithdraw;
  final VoidCallback onOpenWallet;
  final VoidCallback onOpenSpin;
  final VoidCallback onOpenStreak;
  final VoidCallback onOpenPayments;
  final VoidCallback onOpenNews;
  final VoidCallback onComplaints;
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
    required this.onOpenWallet,
    required this.onOpenSpin,
    required this.onOpenStreak,
    required this.onOpenPayments,
    required this.onOpenNews,
    required this.onComplaints,
    required this.onCheckUpdate,
  });

  Future<void> _showChangePasswordDialog(BuildContext context) async {
    final curCtrl = TextEditingController();
    final newCtrl = TextEditingController();
    final confCtrl = TextEditingController();
    bool busy = false;
    String? err;
    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: const Text('Change Account Password', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 16)),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text(
                'Name, Phone No., Email aur Image locked hain (read-only). Aap yahan se apna password badal sakte hain.',
                style: TextStyle(fontSize: 11.5, color: kTextMuted),
              ),
              const SizedBox(height: 10),
              if (err != null) ...[
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(color: const Color(0xFFFEF2F2), borderRadius: BorderRadius.circular(8), border: Border.all(color: const Color(0xFFEF4444))),
                  child: Text(err!, style: const TextStyle(color: Color(0xFFB91C1C), fontSize: 11.5, fontWeight: FontWeight.w700)),
                ),
                const SizedBox(height: 8),
              ],
              TextField(
                controller: curCtrl,
                obscureText: true,
                decoration: const InputDecoration(labelText: 'Current Password (if needed)', border: OutlineInputBorder()),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: newCtrl,
                obscureText: true,
                decoration: const InputDecoration(labelText: 'New Password (min 6 chars)', border: OutlineInputBorder()),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: confCtrl,
                obscureText: true,
                decoration: const InputDecoration(labelText: 'Confirm New Password', border: OutlineInputBorder()),
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: kGreenPrimary, foregroundColor: Colors.white),
              onPressed: busy
                  ? null
                  : () async {
                      final np = newCtrl.text.trim();
                      if (np.length < 6) {
                        setS(() => err = 'Password kam se kam 6 characters ka daalein.');
                        return;
                      }
                      if (np != confCtrl.text.trim()) {
                        setS(() => err = 'Dono passwords match nahi kar rahe.');
                        return;
                      }
                      setS(() {
                        busy = true;
                        err = null;
                      });
                      try {
                        final u = FirebaseAuth.instance.currentUser;
                        if (u == null) throw Exception('Not signed in');
                        if (curCtrl.text.trim().isNotEmpty && (u.email ?? '').isNotEmpty) {
                          final cred = EmailAuthProvider.credential(email: u.email!, password: curCtrl.text.trim());
                          await u.reauthenticateWithCredential(cred);
                        }
                        await u.updatePassword(np);
                        if (ctx.mounted) Navigator.pop(ctx);
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(content: Text('Password changed securely ✅')),
                          );
                        }
                      } catch (e) {
                        final msg = e.toString();
                        setS(() {
                          busy = false;
                          err = msg.contains('requires-recent-login')
                              ? 'Security Check: Please enter Current Password above OR logout and login again.'
                              : msg.replaceAll('FirebaseAuthException:', '').trim();
                        });
                      }
                    },
              child: Text(busy ? 'Saving...' : 'Update Password'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final photoUrl = (userData['photoURL'] ?? FirebaseAuth.instance.currentUser?.photoURL ?? '').toString().trim();
    return ListView(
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
                  CircleAvatar(
                    radius: 30,
                    backgroundColor: const Color(0xFFDCFCE7),
                    backgroundImage: photoUrl.startsWith('http') ? NetworkImage(photoUrl) : null,
                    child: !photoUrl.startsWith('http')
                        ? Text(name.isNotEmpty ? name[0].toUpperCase() : 'M', style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w900, color: kGreenDark))
                        : null,
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Flexible(child: Text(name, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800), overflow: TextOverflow.ellipsis)),
                            const SizedBox(width: 6),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                              decoration: BoxDecoration(color: const Color(0xFFDCFCE7), borderRadius: BorderRadius.circular(8)),
                              child: const Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(Icons.lock, size: 10, color: kGreenDark),
                                  SizedBox(width: 3),
                                  Text('Locked', style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.w800, color: kGreenDark)),
                                ],
                              ),
                            ),
                          ],
                        ),
                        Text(email, style: const TextStyle(fontSize: 12.5, color: kTextMuted)),
                        Text('${phone.isNotEmpty ? "+91 $phone • " : ""}${status.toUpperCase()}', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: kGreenPrimary)),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(color: const Color(0xFFF8FAFC), borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFFE2E8F0))),
                child: Column(
                  children: [
                    _lockedFieldRow('Name', name),
                    _lockedFieldRow('Phone', phone.isNotEmpty ? '+91 $phone' : 'Locked'),
                    _lockedFieldRow('Email', email),
                    const Padding(
                      padding: EdgeInsets.only(top: 4),
                      child: Text(
                        '🔒 Profile image, Name, Phone No. & Email user change nahi kar sakta.',
                        style: TextStyle(fontSize: 10.5, color: kTextMuted, fontWeight: FontWeight.w600),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        _tile(Icons.casino, 'Spin & Win (₹100 Collection)', onOpenSpin),
        _tile(Icons.local_fire_department, '30-Day Activity Streak', onOpenStreak),
        _tile(Icons.receipt, 'FamPay Payments, Receipts & Help', onOpenPayments),
        _tile(Icons.password, 'Change Account Password', () => _showChangePasswordDialog(context)),
        _tile(Icons.account_balance_wallet, 'Bank Withdraw (${fmtINR(balance)})', onWithdraw),
        _tile(Icons.receipt_long, 'Full Withdrawal History', onOpenWallet),
        _tile(Icons.campaign_outlined, 'Announcements & News', onOpenNews),
        _tile(Icons.support_agent, 'Complaints & Replies', onComplaints),
        _tile(Icons.system_update, 'Check App Update ($kAppVersion)', onCheckUpdate),
        const SizedBox(height: 16),
        const Text('Recent Withdrawals', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: kTextDark)),
        const SizedBox(height: 8),
        StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance.collection('withdrawals').where('userId', isEqualTo: uid).snapshots(),
          builder: (context, snap) {
            final list = (snap.data?.docs ?? []).map((d) => d.data()).toList()..sort(sortCreatedDesc);
            if (list.isEmpty) {
              return Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                child: const Text('No withdrawals yet.', style: TextStyle(color: kTextMuted, fontSize: 12.5)),
              );
            }
            return Column(
              children: list.take(5).map((w) {
                final st = normWithdrawStatus(w['status']);
                final amt = (w['amount'] ?? 0) as num;
                final stColor = st == 'Paid' ? kGreenPrimary : st == 'Rejected' ? const Color(0xFFDC2626) : const Color(0xFFD97706);
                final note = wdNote(w);
                return Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  padding: const EdgeInsets.all(13),
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('${wdMethod(w)} • ${wdDest(w)}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13), overflow: TextOverflow.ellipsis),
                            Text(fmtDateValue(w['requestedAt'] ?? w['createdAt']), style: const TextStyle(fontSize: 11, color: kTextMuted)),
                            if (note.isNotEmpty)
                              Text('Note: $note', style: const TextStyle(fontSize: 10.5, color: Color(0xFF92400E))),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Text(fmtINR(amt), style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 14)),
                          Text(st, style: TextStyle(fontSize: 11, color: stColor, fontWeight: FontWeight.w800)),
                        ],
                      ),
                    ],
                  ),
                );
              }).toList(),
            );
          },
        ),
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

  Widget _lockedFieldRow(String label, String val) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(
          children: [
            SizedBox(width: 58, child: Text('$label:', style: const TextStyle(fontSize: 11.5, color: kTextMuted, fontWeight: FontWeight.w700))),
            Expanded(child: Text(val, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: kTextDark), overflow: TextOverflow.ellipsis)),
            const Icon(Icons.lock_outline, size: 13, color: kTextMuted),
          ],
        ),
      );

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
