import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:camera/camera.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:google_mlkit_face_detection/google_mlkit_face_detection.dart';
import 'package:shared_preferences/shared_preferences.dart';

const String _kLocalFacePrefKey = 'oe_admin_face_lock_v2';
const String _kLegacyFacePrefKey = 'oe_admin_face_lock_v1';
const String _kFaceFailPrefKey = 'oe_admin_face_fails_v1';
const String _kFaceCooldownPrefKey = 'oe_admin_face_cooldown_v1';

const int _kGridW = 48;
const int _kGridH = 56;

bool _isInsideBgRemovedOval(int r, int c) {
  final v = -0.56 + (r / (_kGridH - 1)) * 2.12;
  final u = -1.00 + (c / (_kGridW - 1)) * 2.00;
  final du = u / 0.88;
  final dv = (v - 0.54) / 0.98;
  return du * du + dv * dv <= 1.0;
}

// ============================================================================
// ENROLLED 5-FACE DB TEMPLATE MODELS (WITH BG-REMOVED FACE PORTRAIT IMAGE)
// ============================================================================
class FaceSignatureSample {
  final List<double> geomVec;
  final List<double> gradVec;
  final List<double> lbpVec;
  final List<double> patchVec;
  final double aspectRatio;
  final String bgRemovedFaceB64;

  const FaceSignatureSample({
    required this.geomVec,
    required this.gradVec,
    required this.lbpVec,
    required this.patchVec,
    required this.aspectRatio,
    this.bgRemovedFaceB64 = '',
  });

  Uint8List? get bgRemovedBytes {
    if (bgRemovedFaceB64.isEmpty) return null;
    try {
      return base64Decode(bgRemovedFaceB64);
    } catch (_) {
      return null;
    }
  }

  Map<String, dynamic> toJson() => {
        'geomVec': geomVec.map((e) => double.parse(e.toStringAsFixed(4))).toList(),
        'gradVec': gradVec.map((e) => double.parse(e.toStringAsFixed(4))).toList(),
        'lbpVec': lbpVec.map((e) => double.parse(e.toStringAsFixed(4))).toList(),
        'patchVec': patchVec.map((e) => double.parse(e.toStringAsFixed(4))).toList(),
        'aspectRatio': double.parse(aspectRatio.toStringAsFixed(4)),
        if (bgRemovedFaceB64.isNotEmpty) 'bgRemovedFaceB64': bgRemovedFaceB64,
      };

  factory FaceSignatureSample.fromJson(Map<String, dynamic> j) {
    List<double> parseVec(dynamic raw) {
      if (raw is! List) return const [];
      return raw.map((x) => (x is num ? x.toDouble() : double.tryParse(x.toString()) ?? 0.0)).toList();
    }

    return FaceSignatureSample(
      geomVec: parseVec(j['geomVec']),
      gradVec: parseVec(j['gradVec']),
      lbpVec: parseVec(j['lbpVec']),
      patchVec: parseVec(j['patchVec']),
      aspectRatio: (j['aspectRatio'] is num) ? (j['aspectRatio'] as num).toDouble() : 1.0,
      bgRemovedFaceB64: (j['bgRemovedFaceB64'] ?? '').toString(),
    );
  }
}

class EnrolledAdminFace {
  final String enrolledByEmail;
  final String enrolledAt;
  final double threshold;
  final bool requireFaceEveryOpen;
  final String previewBmpBase64;
  final List<FaceSignatureSample> samples;
  final String lastVerifiedAt;
  final double lastMatchScore;

  const EnrolledAdminFace({
    required this.enrolledByEmail,
    required this.enrolledAt,
    required this.threshold,
    required this.requireFaceEveryOpen,
    required this.previewBmpBase64,
    required this.samples,
    this.lastVerifiedAt = '',
    this.lastMatchScore = 0.0,
  });

  EnrolledAdminFace copyWith({
    double? threshold,
    bool? requireFaceEveryOpen,
    String? lastVerifiedAt,
    double? lastMatchScore,
  }) {
    return EnrolledAdminFace(
      enrolledByEmail: enrolledByEmail,
      enrolledAt: enrolledAt,
      threshold: threshold ?? this.threshold,
      requireFaceEveryOpen: requireFaceEveryOpen ?? this.requireFaceEveryOpen,
      previewBmpBase64: previewBmpBase64,
      samples: samples,
      lastVerifiedAt: lastVerifiedAt ?? this.lastVerifiedAt,
      lastMatchScore: lastMatchScore ?? this.lastMatchScore,
    );
  }

  Map<String, dynamic> toJson() => {
        'enrolledByEmail': enrolledByEmail,
        'enrolledAt': enrolledAt,
        'threshold': threshold,
        'requireFaceEveryOpen': requireFaceEveryOpen,
        'previewBmpBase64': previewBmpBase64,
        'samples': samples.map((s) => s.toJson()).toList(),
        'lastVerifiedAt': lastVerifiedAt,
        'lastMatchScore': lastMatchScore,
        'schemaVersion': 2,
      };

  factory EnrolledAdminFace.fromJson(Map<String, dynamic> j) {
    final rawSamples = j['samples'] is List ? (j['samples'] as List) : const [];
    final parsed = rawSamples
        .whereType<Map>()
        .map((e) => FaceSignatureSample.fromJson(Map<String, dynamic>.from(e)))
        .where((s) => s.geomVec.isNotEmpty && s.gradVec.isNotEmpty && s.patchVec.isNotEmpty)
        .toList();

    return EnrolledAdminFace(
      enrolledByEmail: (j['enrolledByEmail'] ?? '').toString(),
      enrolledAt: (j['enrolledAt'] ?? '').toString(),
      threshold: ((j['threshold'] is num) ? (j['threshold'] as num).toDouble() : 0.87).clamp(0.84, 0.96),
      requireFaceEveryOpen: j['requireFaceEveryOpen'] != false,
      previewBmpBase64: (j['previewBmpBase64'] ?? '').toString(),
      samples: parsed,
      lastVerifiedAt: (j['lastVerifiedAt'] ?? '').toString(),
      lastMatchScore: (j['lastMatchScore'] is num) ? (j['lastMatchScore'] as num).toDouble() : 0.0,
    );
  }

  bool get hasTextureV2 => samples.any((s) => s.lbpVec.isNotEmpty);
  bool get hasFiveDbFaces => samples.length >= 5 && samples.every((s) => s.bgRemovedFaceB64.isNotEmpty);

  Uint8List? get previewBytes {
    if (previewBmpBase64.isEmpty) return null;
    try {
      return base64Decode(previewBmpBase64);
    } catch (_) {
      return null;
    }
  }

  List<Uint8List> get dbPortraitBytes {
    final out = <Uint8List>[];
    for (final s in samples) {
      final b = s.bgRemovedBytes;
      if (b != null) out.add(b);
    }
    return out;
  }
}

// ============================================================================
// PHONE-FIRST LOCAL DB CACHE + ON-DEMAND FIRESTORE SYNC + RATE LIMITER
// ============================================================================
class AdminFaceStorage {
  static Future<EnrolledAdminFace?> loadLocal() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_kLocalFacePrefKey) ?? prefs.getString(_kLegacyFacePrefKey);
      if (raw == null || raw.isEmpty) return null;
      final decoded = jsonDecode(raw);
      if (decoded is! Map) return null;
      final face = EnrolledAdminFace.fromJson(Map<String, dynamic>.from(decoded));
      return face.samples.isEmpty ? null : face;
    } catch (_) {
      return null;
    }
  }

  /// Zero-DB-Read Fast Path: uses 5 locally cached DB faces + images first!
  /// Only reads Firestore if local phone cache does not have the 5 DB faces yet.
  static Future<EnrolledAdminFace?> loadLocalFirstThenSyncOnce() async {
    final cached = await loadLocal();
    if (cached != null && cached.samples.isNotEmpty) {
      return cached;
    }
    return loadFromCloudAndSyncCache();
  }

  static Future<EnrolledAdminFace?> loadFromCloudAndSyncCache() async {
    try {
      final snap = await FirebaseFirestore.instance.collection('admins').doc('faceLock').get();
      if (snap.exists && snap.data() != null) {
        final face = EnrolledAdminFace.fromJson(snap.data()!);
        if (face.samples.isNotEmpty) {
          await saveLocalOnly(face);
          return face;
        }
      }
    } catch (_) {}
    return loadLocal();
  }

  static Future<void> saveLocalOnly(EnrolledAdminFace face) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kLocalFacePrefKey, jsonEncode(face.toJson()));
  }

  static Future<void> saveEverywhere(EnrolledAdminFace face) async {
    await saveLocalOnly(face);
    try {
      await FirebaseFirestore.instance.collection('admins').doc('faceLock').set({
        ...face.toJson(),
        'updatedAt': FieldValue.serverTimestamp(),
      });
    } catch (_) {}
  }

  static Future<void> clearEverywhere() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_kLocalFacePrefKey);
    await prefs.remove(_kLegacyFacePrefKey);
    await prefs.remove(_kFaceFailPrefKey);
    await prefs.remove(_kFaceCooldownPrefKey);
    try {
      await FirebaseFirestore.instance.collection('admins').doc('faceLock').delete();
    } catch (_) {}
  }

  static Future<int> remainingCooldownSeconds() async {
    final prefs = await SharedPreferences.getInstance();
    final untilMs = prefs.getInt(_kFaceCooldownPrefKey) ?? 0;
    final nowMs = DateTime.now().millisecondsSinceEpoch;
    if (untilMs <= nowMs) return 0;
    return ((untilMs - nowMs) / 1000).ceil();
  }

  static Future<int> recordFailureAndGetCooldown() async {
    final prefs = await SharedPreferences.getInstance();
    final fails = (prefs.getInt(_kFaceFailPrefKey) ?? 0) + 1;
    if (fails >= 5) {
      final lockUntil = DateTime.now().millisecondsSinceEpoch + 60000;
      await prefs.setInt(_kFaceFailPrefKey, 0);
      await prefs.setInt(_kFaceCooldownPrefKey, lockUntil);
      return 60;
    }
    await prefs.setInt(_kFaceFailPrefKey, fails);
    return 0;
  }

  static Future<void> recordSuccessAudit(EnrolledAdminFace face, double score, String timeLabel) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt(_kFaceFailPrefKey, 0);
    await prefs.remove(_kFaceCooldownPrefKey);
    final updated = face.copyWith(lastVerifiedAt: timeLabel, lastMatchScore: score);
    await saveLocalOnly(updated);
    // Single fire-and-forget audit update — verification never waited on DB!
    FirebaseFirestore.instance.collection('admins').doc('faceLock').set({
      'lastVerifiedAt': timeLabel,
      'lastMatchScore': double.parse(score.toStringAsFixed(4)),
      'updatedAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true)).catchError((_) {});
  }
}

// ============================================================================
// ON-DEVICE BACKGROUND-REMOVED FACE EXTRACTION + DB IMAGE COMPARISON ENGINE
// ============================================================================
class _PackedCameraFrame {
  final Uint8List nv21Bytes;
  final Uint8List yPlane;
  final int width;
  final int height;
  const _PackedCameraFrame({
    required this.nv21Bytes,
    required this.yPlane,
    required this.width,
    required this.height,
  });
}

_PackedCameraFrame _packCameraFrame(CameraImage img) {
  final w = img.width;
  final h = img.height;
  final ySize = w * h;
  final yOut = Uint8List(ySize);
  final p0 = img.planes[0];
  final stride0 = p0.bytesPerRow;

  for (int row = 0; row < h; row++) {
    final srcOff = row * stride0;
    if (srcOff + w <= p0.bytes.length) {
      yOut.setRange(row * w, row * w + w, p0.bytes, srcOff);
    }
  }

  final nv21 = Uint8List(ySize + (ySize ~/ 2));
  nv21.setRange(0, ySize, yOut);

  if (img.planes.length == 1) {
    final raw = p0.bytes;
    final uvRowH = h ~/ 2;
    for (int row = 0; row < uvRowH; row++) {
      final srcOff = (h + row) * stride0;
      if (srcOff + w <= raw.length) {
        nv21.setRange(ySize + row * w, ySize + (row + 1) * w, raw, srcOff);
      }
    }
  } else if (img.planes.length >= 3) {
    final uPlane = img.planes[1];
    final vPlane = img.planes[2];
    final uvH = h ~/ 2;
    final uvW = w ~/ 2;
    final uStride = uPlane.bytesPerRow;
    final vStride = vPlane.bytesPerRow;
    final uPixStride = uPlane.bytesPerPixel ?? 1;
    final vPixStride = vPlane.bytesPerPixel ?? 1;
    int dst = ySize;
    for (int row = 0; row < uvH; row++) {
      for (int col = 0; col < uvW; col++) {
        final vIdx = row * vStride + col * vPixStride;
        final uIdx = row * uStride + col * uPixStride;
        nv21[dst++] = vIdx < vPlane.bytes.length ? vPlane.bytes[vIdx] : 128;
        nv21[dst++] = uIdx < uPlane.bytes.length ? uPlane.bytes[uIdx] : 128;
      }
    }
  }

  return _PackedCameraFrame(nv21Bytes: nv21, yPlane: yOut, width: w, height: h);
}

List<double> _l2Normalize(List<double> v) {
  double sumSq = 0.0;
  for (final x in v) {
    sumSq += x * x;
  }
  final norm = math.sqrt(sumSq);
  if (norm < 1e-9) return v;
  return v.map((x) => x / norm).toList();
}

double _cosineSimilarity(List<double> a, List<double> b) {
  if (a.length != b.length || a.isEmpty) return 0.0;
  double dot = 0.0;
  double na = 0.0;
  double nb = 0.0;
  for (int i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na <= 1e-9 || nb <= 1e-9) return 0.0;
  return (dot / (math.sqrt(na) * math.sqrt(nb))).clamp(-1.0, 1.0);
}

math.Point<double> _rawFromRotated(double rx, double ry, int rawW, int rawH, int rotDeg) {
  switch (rotDeg) {
    case 90:
      return math.Point<double>(ry, (rawH - 1) - rx);
    case 180:
      return math.Point<double>((rawW - 1) - rx, (rawH - 1) - ry);
    case 270:
      return math.Point<double>((rawW - 1) - ry, rx);
    default:
      return math.Point<double>(rx, ry);
  }
}

double _sampleLuminance(_PackedCameraFrame frame, double rx, double ry, int rotDeg) {
  final raw = _rawFromRotated(rx, ry, frame.width, frame.height, rotDeg);
  final x = raw.x.round().clamp(0, frame.width - 1);
  final y = raw.y.round().clamp(0, frame.height - 1);
  return frame.yPlane[y * frame.width + x].toDouble();
}

/// Encodes background-removed grayscale BMP (`w x h`) where pixels outside the face oval are pure navy-black `#060D1B`.
String _encodeBgRemovedBmpBase64(List<double> ovalPixels, List<bool> ovalMask, int w, int h) {
  final rowStride = ((w * 3 + 3) ~/ 4) * 4;
  final imgSize = rowStride * h;
  final fileSize = 54 + imgSize;
  final bytes = Uint8List(fileSize);
  final bd = ByteData.view(bytes.buffer);
  bytes[0] = 0x42; // B
  bytes[1] = 0x4D; // M
  bd.setUint32(2, fileSize, Endian.little);
  bd.setUint32(10, 54, Endian.little);
  bd.setUint32(14, 40, Endian.little);
  bd.setInt32(18, w, Endian.little);
  bd.setInt32(22, -h, Endian.little); // top-down
  bd.setUint16(26, 1, Endian.little);
  bd.setUint16(28, 24, Endian.little);
  bd.setUint32(34, imgSize, Endian.little);

  // Normalize interior contrast around 128 for crisp DB portrait & stable ZNCC matching
  double minV = 999, maxV = -999;
  for (int i = 0; i < ovalPixels.length; i++) {
    if (!ovalMask[i]) continue;
    if (ovalPixels[i] < minV) minV = ovalPixels[i];
    if (ovalPixels[i] > maxV) maxV = ovalPixels[i];
  }
  final span = math.max(12.0, maxV - minV);

  for (int r = 0; r < h; r++) {
    final rowOff = 54 + r * rowStride;
    for (int c = 0; c < w; c++) {
      final pxIdx = r * w + c;
      final idx = rowOff + c * 3;
      if (!ovalMask[pxIdx]) {
        // Stripped background = flat matte dark navy
        bytes[idx] = 24;
        bytes[idx + 1] = 13;
        bytes[idx + 2] = 6;
      } else {
        final v = (((ovalPixels[pxIdx] - minV) / span) * 235 + 10).round().clamp(10, 245);
        bytes[idx] = v;
        bytes[idx + 1] = v;
        bytes[idx + 2] = v;
      }
    }
  }
  return base64Encode(bytes);
}

/// Decodes saved DB background-removed BMP portrait back into normalized interior oval pixel vector for direct image verification!
List<double>? _decodeBgRemovedBmpOvalVector(String b64) {
  if (b64.isEmpty) return null;
  try {
    final bytes = base64Decode(b64);
    if (bytes.length < 54 + _kGridW * _kGridH) return null;
    final bd = ByteData.view(bytes.buffer);
    final w = bd.getInt32(18, Endian.little);
    final h = bd.getInt32(22, Endian.little).abs();
    if (w != _kGridW || h != _kGridH) return null;
    final rowStride = ((w * 3 + 3) ~/ 4) * 4;
    if (bytes.length < 54 + rowStride * h) return null;

    final vec = <double>[];
    for (int r = 0; r < h; r++) {
      final rowOff = 54 + r * rowStride;
      for (int c = 0; c < w; c++) {
        if (!_isInsideBgRemovedOval(r, c)) continue;
        vec.add(bytes[rowOff + c * 3].toDouble());
      }
    }
    if (vec.isEmpty) return null;
    final mean = vec.reduce((a, b) => a + b) / vec.length;
    return _l2Normalize(vec.map((x) => x - mean).toList());
  } catch (_) {
    return null;
  }
}

class _ExtractedFaceFrame {
  final FaceSignatureSample sample;
  final List<double> liveBgRemovedImgVec;
  final double meanLuma;
  final double sharpContrast;
  const _ExtractedFaceFrame({
    required this.sample,
    required this.liveBgRemovedImgVec,
    required this.meanLuma,
    required this.sharpContrast,
  });
}

_ExtractedFaceFrame? _extractFaceFeatures(Face face, _PackedCameraFrame frame, int rotDeg) {
  final lEye = face.landmarks[FaceLandmarkType.leftEye]?.position;
  final rEye = face.landmarks[FaceLandmarkType.rightEye]?.position;
  final nose = face.landmarks[FaceLandmarkType.noseBase]?.position;
  if (lEye == null || rEye == null || nose == null) return null;

  final pA = lEye.x <= rEye.x ? lEye : rEye;
  final pB = lEye.x <= rEye.x ? rEye : lEye;
  final dx = (pB.x - pA.x).toDouble();
  final dy = (pB.y - pA.y).toDouble();
  final eyeDist = math.sqrt(dx * dx + dy * dy);
  if (eyeDist < 18.0) return null;

  final cx = (pA.x + pB.x) / 2.0;
  final cy = (pA.y + pB.y) / 2.0;
  final uxX = dx / eyeDist;
  final uxY = dy / eyeDist;
  final uyX = -uxY;
  final uyY = uxX;

  math.Point<double> toFaceFrame(num px, num py) {
    final vx = px.toDouble() - cx;
    final vy = py.toDouble() - cy;
    return math.Point<double>(
      (vx * uxX + vy * uxY) / eyeDist,
      (vx * uyX + vy * uyY) / eyeDist,
    );
  }

  // 1) Normalized Facial Landmark & Contour Geometry
  final geom = <double>[];
  const lmkTypes = [
    FaceLandmarkType.noseBase,
    FaceLandmarkType.leftMouth,
    FaceLandmarkType.rightMouth,
    FaceLandmarkType.bottomMouth,
    FaceLandmarkType.leftCheek,
    FaceLandmarkType.rightCheek,
    FaceLandmarkType.leftEar,
    FaceLandmarkType.rightEar,
  ];
  for (final t in lmkTypes) {
    final pt = face.landmarks[t]?.position;
    if (pt != null) {
      final n = toFaceFrame(pt.x, pt.y);
      geom.add(n.x * 2.0);
      geom.add(n.y * 2.0);
    } else {
      geom.add(0.0);
      geom.add(0.0);
    }
  }

  final nNose = toFaceFrame(nose.x, nose.y);
  final mL = face.landmarks[FaceLandmarkType.leftMouth]?.position;
  final mR = face.landmarks[FaceLandmarkType.rightMouth]?.position;
  final mB = face.landmarks[FaceLandmarkType.bottomMouth]?.position;
  double mouthWidth = 0.0;
  double mouthDrop = 0.0;
  if (mL != null && mR != null) {
    final nl = toFaceFrame(mL.x, mL.y);
    final nr = toFaceFrame(mR.x, mR.y);
    mouthWidth = math.sqrt(math.pow(nr.x - nl.x, 2) + math.pow(nr.y - nl.y, 2));
  }
  if (mB != null) {
    mouthDrop = toFaceFrame(mB.x, mB.y).y;
  }
  final boxAspect = face.boundingBox.width / math.max(1.0, face.boundingBox.height);
  geom.addAll([nNose.y * 2.5, mouthWidth * 2.5, mouthDrop * 2.5, boxAspect * 2.0]);

  const contourTypes = [
    FaceContourType.face,
    FaceContourType.leftEyebrowTop,
    FaceContourType.rightEyebrowTop,
    FaceContourType.noseBridge,
    FaceContourType.noseBottom,
    FaceContourType.upperLipTop,
    FaceContourType.lowerLipBottom,
  ];
  for (final ct in contourTypes) {
    final pts = face.contours[ct]?.points;
    const sampleCount = 8;
    if (pts == null || pts.isEmpty) {
      for (int k = 0; k < sampleCount * 2; k++) {
        geom.add(0.0);
      }
    } else {
      for (int k = 0; k < sampleCount; k++) {
        final idx = ((k * (pts.length - 1)) / (sampleCount - 1)).round().clamp(0, pts.length - 1);
        final n = toFaceFrame(pts[idx].x, pts[idx].y);
        geom.add(n.x);
        geom.add(n.y);
      }
    }
  }

  // 2) Background-Removed Elliptical 48x56 Inner-Face Crop + Planar Light Compensation
  const gw = _kGridW;
  const gh = _kGridH;
  final grid = List<double>.filled(gw * gh, 0.0);
  final validMask = List<bool>.filled(gw * gh, false);
  double sX = 0.0, sY = 0.0, sXX = 0.0, sXY = 0.0, sYY = 0.0;
  double sL = 0.0, sXL = 0.0, sYL = 0.0, lumaSum = 0.0;
  int validCount = 0;

  for (int r = 0; r < gh; r++) {
    final v = -0.56 + (r / (gh - 1)) * 2.12;
    for (int c = 0; c < gw; c++) {
      final u = -1.00 + (c / (gw - 1)) * 2.00;
      final idx = r * gw + c;
      if (!_isInsideBgRemovedOval(r, c)) {
        // Strictly ignore background / hair / wall pixels outside tight facial oval!
        grid[idx] = 0.0;
        continue;
      }
      final rx = cx + u * eyeDist * uxX + v * eyeDist * uyX;
      final ry = cy + u * eyeDist * uxY + v * eyeDist * uyY;
      final l = _sampleLuminance(frame, rx, ry, rotDeg);
      grid[idx] = l;
      lumaSum += l;
      validMask[idx] = true;

      final fc = c.toDouble();
      final fr = r.toDouble();
      sX += fc;
      sY += fr;
      sXX += fc * fc;
      sXY += fc * fr;
      sYY += fr * fr;
      sL += l;
      sXL += fc * l;
      sYL += fr * l;
      validCount++;
    }
  }
  final meanLuma = validCount > 0 ? lumaSum / validCount : 0.0;

  final detrended = List<double>.filled(gw * gh, 0.0);
  double planeA = 0.0, planeB = 0.0, planeD = meanLuma;
  if (validCount > 20) {
    final mx = sX / validCount;
    final my = sY / validCount;
    final ml = sL / validCount;
    final cxx = sXX / validCount - mx * mx;
    final cyy = sYY / validCount - my * my;
    final cxy = sXY / validCount - mx * my;
    final cxl = sXL / validCount - mx * ml;
    final cyl = sYL / validCount - my * ml;
    final det = cxx * cyy - cxy * cxy;
    if (det.abs() > 1e-4) {
      planeA = (cxl * cyy - cyl * cxy) / det;
      planeB = (cyl * cxx - cxl * cxy) / det;
    }
    planeD = ml - planeA * mx - planeB * my;
  }

  final liveOvalRaw = <double>[];
  double varSum = 0.0;
  for (int r = 0; r < gh; r++) {
    for (int c = 0; c < gw; c++) {
      final idx = r * gw + c;
      if (validMask[idx]) {
        final val = grid[idx] - (planeA * c + planeB * r + planeD);
        detrended[idx] = val;
        liveOvalRaw.add(val);
        varSum += val * val;
      } else {
        detrended[idx] = 0.0;
      }
    }
  }
  final sharpContrast = validCount > 0 ? math.sqrt(varSum / validCount) : 0.0;
  final ovalMean = liveOvalRaw.isNotEmpty ? liveOvalRaw.reduce((a, b) => a + b) / liveOvalRaw.length : 0.0;
  final liveBgRemovedImgVec = _l2Normalize(liveOvalRaw.map((x) => x - ovalMean).toList());

  // 3) Background-Removed Sobel Gradients
  const gRows = 24;
  const gCols = 20;
  final gradBins = List<double>.filled(gRows * gCols, 0.0);
  for (int r = 1; r < gh - 1; r++) {
    final br = ((r - 1) * gRows ~/ (gh - 2)).clamp(0, gRows - 1);
    for (int c = 1; c < gw - 1; c++) {
      final idx = r * gw + c;
      if (!validMask[idx]) continue;
      if (!validMask[r * gw + c - 1] || !validMask[r * gw + c + 1] || !validMask[(r - 1) * gw + c] || !validMask[(r + 1) * gw + c]) {
        continue;
      }
      final bc = ((c - 1) * gCols ~/ (gw - 2)).clamp(0, gCols - 1);
      final gx = (detrended[r * gw + (c + 1)] - detrended[r * gw + (c - 1)]).abs();
      final gy = (detrended[(r + 1) * gw + c] - detrended[(r - 1) * gw + c]).abs();
      gradBins[br * gCols + bc] += gx + gy;
    }
  }

  // 4) Background-Removed 4x4 Skin LBP Texture
  const lbpZones = 4;
  const lbpBins = 16;
  final lbpVec = List<double>.filled(lbpZones * lbpZones * lbpBins, 0.0);
  const eps = 2.0;
  for (int r = 1; r < gh - 1; r++) {
    final zr = ((r - 1) * lbpZones ~/ (gh - 2)).clamp(0, lbpZones - 1);
    for (int c = 1; c < gw - 1; c++) {
      final idx = r * gw + c;
      if (!validMask[idx]) continue;
      final zc = ((c - 1) * lbpZones ~/ (gw - 2)).clamp(0, lbpZones - 1);
      final center = detrended[idx];
      int code = 0;
      if (detrended[(r - 1) * gw + (c - 1)] > center + eps) code |= 1;
      if (detrended[(r - 1) * gw + c] > center + eps) code |= 2;
      if (detrended[(r - 1) * gw + (c + 1)] > center + eps) code |= 4;
      if (detrended[r * gw + (c + 1)] > center + eps) code |= 8;
      if (detrended[(r + 1) * gw + (c + 1)] > center + eps) code |= 16;
      if (detrended[(r + 1) * gw + c] > center + eps) code |= 32;
      if (detrended[(r + 1) * gw + (c - 1)] > center + eps) code |= 64;
      if (detrended[r * gw + (c - 1)] > center + eps) code |= 128;
      int bits = 0;
      for (int k = 0; k < 8; k++) {
        if ((code & (1 << k)) != 0) bits++;
      }
      final dominantDir = (((code & 0x0F) ^ ((code >> 4) & 0x0F)) & 0x01);
      final bin = ((bits * 2 + dominantDir) % lbpBins).clamp(0, lbpBins - 1);
      lbpVec[(zr * lbpZones + zc) * lbpBins + bin] += 1.0;
    }
  }
  for (int z = 0; z < lbpZones * lbpZones; z++) {
    final off = z * lbpBins;
    double sq = 0.0;
    for (int b = 0; b < lbpBins; b++) {
      sq += lbpVec[off + b] * lbpVec[off + b];
    }
    final zn = math.sqrt(sq);
    if (zn > 1e-6) {
      for (int b = 0; b < lbpBins; b++) {
        lbpVec[off + b] /= zn;
      }
    }
  }

  // 5) Elliptically masked planar-detrended 24x28 patch (672 dims)
  const pCols = 24;
  const pRows = 28;
  final patch = List<double>.filled(pRows * pCols, 0.0);
  for (int r = 0; r < pRows; r++) {
    final sr = (r * (gh - 1) ~/ (pRows - 1)).clamp(0, gh - 1);
    for (int c = 0; c < pCols; c++) {
      final sc = (c * (gw - 1) ~/ (pCols - 1)).clamp(0, gw - 1);
      patch[r * pCols + c] = detrended[sr * gw + sc];
    }
  }

  final bgRemovedBmp = _encodeBgRemovedBmpBase64(detrended, validMask, gw, gh);

  return _ExtractedFaceFrame(
    sample: FaceSignatureSample(
      geomVec: _l2Normalize(geom),
      gradVec: _l2Normalize(gradBins),
      lbpVec: _l2Normalize(lbpVec),
      patchVec: _l2Normalize(patch),
      aspectRatio: boxAspect,
      bgRemovedFaceB64: bgRemovedBmp,
    ),
    liveBgRemovedImgVec: liveBgRemovedImgVec,
    meanLuma: meanLuma,
    sharpContrast: sharpContrast,
  );
}

class DbFaceSlotMatch {
  final int index;
  final bool matched;
  final double combinedScore;
  final double dbImageScore;
  final double textureScore;
  final double geomScore;
  const DbFaceSlotMatch({
    required this.index,
    required this.matched,
    required this.combinedScore,
    required this.dbImageScore,
    required this.textureScore,
    required this.geomScore,
  });
}

class FiveFaceVerificationReport {
  final bool passed;
  final int matchedDbCount;
  final int requiredDbCount;
  final int totalDbCount;
  final double avgCombinedScore;
  final double bestScore;
  final double avgDbImgScore;
  final List<DbFaceSlotMatch> slotResults;

  const FiveFaceVerificationReport({
    required this.passed,
    required this.matchedDbCount,
    required this.requiredDbCount,
    required this.totalDbCount,
    required this.avgCombinedScore,
    required this.bestScore,
    required this.avgDbImgScore,
    required this.slotResults,
  });
}

/// Compares live background-removed burst frames directly against ALL 5 cached DB face images & descriptors.
/// Unlock ONLY when >= 4 of 5 saved DB faces genuinely match (never on capture/blink quality score alone!).
FiveFaceVerificationReport _evaluateAllSavedDbFaces(
  List<_ExtractedFaceFrame> liveFrames,
  EnrolledAdminFace enrolled,
) {
  final dbSamples = enrolled.samples.take(5).toList();
  final totalDb = dbSamples.length;
  final requiredMatches = totalDb >= 5 ? 4 : totalDb;
  final slotResults = <DbFaceSlotMatch>[];

  for (int i = 0; i < totalDb; i++) {
    final ref = dbSamples[i];
    final dbImgVec = _decodeBgRemovedBmpOvalVector(ref.bgRemovedFaceB64);

    double bestSlotScore = 0.0;
    double bestImgScore = 0.0;
    double bestTexScore = 0.0;
    double bestGeomScore = 0.0;
    int framePasses = 0;

    for (final liveFrame in liveFrames) {
      final live = liveFrame.sample;
      final gSim = _cosineSimilarity(live.geomVec, ref.geomVec).clamp(0.0, 1.0);
      final eSim = _cosineSimilarity(live.gradVec, ref.gradVec).clamp(0.0, 1.0);
      final pSim = _cosineSimilarity(live.patchVec, ref.patchVec).clamp(0.0, 1.0);
      final hasLbp = live.lbpVec.isNotEmpty && ref.lbpVec.isNotEmpty && live.lbpVec.length == ref.lbpVec.length;
      final tSim = hasLbp ? _cosineSimilarity(live.lbpVec, ref.lbpVec).clamp(0.0, 1.0) : 0.0;

      // Direct pixel-level Normalized Cross Correlation against the cached Background-Removed DB Face Image!
      final hasDbImg = dbImgVec != null &&
          dbImgVec.length == liveFrame.liveBgRemovedImgVec.length &&
          dbImgVec.isNotEmpty;
      final imgSim = hasDbImg
          ? _cosineSimilarity(liveFrame.liveBgRemovedImgVec, dbImgVec).clamp(0.0, 1.0)
          : pSim;

      final ratioDiff = (live.aspectRatio - ref.aspectRatio).abs();
      final ratioPenalty = ratioDiff > 0.12 ? (ratioDiff - 0.12) * 0.75 : 0.0;

      final combined = hasLbp
          ? (0.28 * imgSim + 0.28 * tSim + 0.24 * eSim + 0.20 * gSim - ratioPenalty).clamp(0.0, 1.0)
          : (0.36 * imgSim + 0.34 * eSim + 0.30 * gSim - ratioPenalty).clamp(0.0, 1.0);

      final singleFrameOk = combined >= enrolled.threshold &&
          imgSim >= 0.72 &&
          gSim >= 0.85 &&
          eSim >= 0.76 &&
          (!hasLbp || tSim >= 0.78);

      if (singleFrameOk) framePasses++;
      if (combined > bestSlotScore) {
        bestSlotScore = combined;
        bestImgScore = imgSim;
        bestTexScore = tSim;
        bestGeomScore = gSim;
      }
    }

    // Slot i counts as MATCHED if majority of live burst frames matched this exact DB face
    final neededBurst = liveFrames.length >= 3 ? 2 : 1;
    final slotPassed = framePasses >= neededBurst;
    slotResults.add(
      DbFaceSlotMatch(
        index: i,
        matched: slotPassed,
        combinedScore: bestSlotScore,
        dbImageScore: bestImgScore,
        textureScore: bestTexScore,
        geomScore: bestGeomScore,
      ),
    );
  }

  final matchedDbCount = slotResults.where((s) => s.matched).length;
  final avgCombined = slotResults.isEmpty
      ? 0.0
      : slotResults.fold<double>(0.0, (a, s) => a + s.combinedScore) / slotResults.length;
  final avgImg = slotResults.isEmpty
      ? 0.0
      : slotResults.fold<double>(0.0, (a, s) => a + s.dbImageScore) / slotResults.length;
  final bestScore = slotResults.fold<double>(0.0, (m, s) => math.max(m, s.combinedScore));

  return FiveFaceVerificationReport(
    passed: totalDb > 0 && matchedDbCount >= requiredMatches,
    matchedDbCount: matchedDbCount,
    requiredDbCount: requiredMatches,
    totalDbCount: totalDb,
    avgCombinedScore: avgCombined,
    bestScore: bestScore,
    avgDbImgScore: avgImg,
    slotResults: slotResults,
  );
}

// ============================================================================
// AADHAAR FACERD-STYLE CIRCULAR BIOMETRIC VIEWPORT PAINTER
// ============================================================================
class _AadhaarFaceRingPainter extends CustomPainter {
  final double progress;
  final int activeSegments;
  final int totalSegments;
  final Color accentColor;
  final double sweepFraction;

  const _AadhaarFaceRingPainter({
    required this.progress,
    required this.activeSegments,
    required this.totalSegments,
    required this.accentColor,
    required this.sweepFraction,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final radius = math.min(size.width, size.height) / 2 - 8;

    // Outer muted track
    final bgPaint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 7
      ..color = const Color(0xFF1E293B);
    canvas.drawCircle(center, radius, bgPaint);

    // 5 Segmented Aadhaar-style progress arcs
    final gapAngle = 0.14;
    final segAngle = (2 * math.pi / math.max(1, totalSegments)) - gapAngle;
    for (int i = 0; i < totalSegments; i++) {
      final start = -math.pi / 2 + i * (segAngle + gapAngle) + gapAngle / 2;
      final isDone = i < activeSegments;
      final segPaint = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 7
        ..strokeCap = StrokeCap.round
        ..color = isDone ? accentColor : const Color(0xFF334155);
      canvas.drawArc(
        Rect.fromCircle(center: center, radius: radius),
        start,
        segAngle,
        false,
        segPaint,
      );
    }

    // Inner subtle guide dotted border
    final guidePaint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.6
      ..color = accentColor.withValues(alpha: 0.45);
    canvas.drawCircle(center, radius - 12, guidePaint);

    // Subtle scanner sweep dot rotating when scanning
    final dotAngle = -math.pi / 2 + sweepFraction * 2 * math.pi;
    final dotOffset = Offset(
      center.dx + (radius - 12) * math.cos(dotAngle),
      center.dy + (radius - 12) * math.sin(dotAngle),
    );
    canvas.drawCircle(dotOffset, 4.5, Paint()..color = accentColor);
  }

  @override
  bool shouldRepaint(covariant _AadhaarFaceRingPainter old) =>
      old.progress != progress ||
      old.activeSegments != activeSegments ||
      old.accentColor != accentColor ||
      old.sweepFraction != sweepFraction;
}

// ============================================================================
// GUIDED LIVENESS & AADHAAR FACERD 5-FACE ENROLL / VERIFY SCREEN
// ============================================================================
enum FaceSessionMode { enrollSetup, verifyUnlock }

enum _LivenessStepType { capture1, capture2, capture3, capture4, blinkAndCapture5, liveScanVerify }

class _ChallengeSpec {
  final _LivenessStepType type;
  final String title;
  final String subtitle;
  final IconData icon;
  const _ChallengeSpec(this.type, this.title, this.subtitle, this.icon);
}

class FaceSessionResult {
  final bool success;
  final EnrolledAdminFace? enrolledFace;
  final double matchScore;
  final String errorMessage;
  const FaceSessionResult({
    required this.success,
    this.enrolledFace,
    this.matchScore = 0.0,
    this.errorMessage = '',
  });
}

class AdminFaceScannerScreen extends StatefulWidget {
  final FaceSessionMode mode;
  final EnrolledAdminFace? existingFace;
  final String adminEmail;
  final double setupThreshold;

  const AdminFaceScannerScreen({
    super.key,
    required this.mode,
    required this.adminEmail,
    this.existingFace,
    this.setupThreshold = 0.87,
  });

  @override
  State<AdminFaceScannerScreen> createState() => _AdminFaceScannerScreenState();
}

class _AdminFaceScannerScreenState extends State<AdminFaceScannerScreen>
    with SingleTickerProviderStateMixin {
  CameraController? _cam;
  late final FaceDetector _detector;
  late final AnimationController _ringAnim;
  bool _cameraReady = false;
  bool _processingFrame = false;
  bool _finished = false;
  String? _fatalError;
  String _liveHint = 'Initializing biometric camera...';

  late final List<_ChallengeSpec> _steps;
  int _stepIdx = 0;

  bool _sawEyesOpen = false;
  bool _sawEyesClosed = false;
  int _stableCount = 0;
  double? _prevMeanLuma;
  int _motionFramesSeen = 0;
  int _cooldownSec = 0;

  bool _lightingOk = false;
  bool _centeredOk = false;

  // Enrollment captures strictly 5 distinct background-removed face portraits
  final List<_ExtractedFaceFrame> _enrolledFive = [];
  // Verification captures 3 sharp aligned frames then matches against all 5 DB faces locally
  final List<_ExtractedFaceFrame> _verifyBurstFrames = [];

  bool _verifyingSecurityOverlay = false;
  double _verifyProgress = 0.0;
  String _verifyStageMsg = 'Comparing with 5 Saved DB Faces...';
  FiveFaceVerificationReport? _lastReport;
  String? _failBanner;

  @override
  void initState() {
    super.initState();
    _ringAnim = AnimationController(vsync: this, duration: const Duration(seconds: 3))..repeat();
    _detector = FaceDetector(
      options: FaceDetectorOptions(
        enableClassification: true,
        enableLandmarks: true,
        enableContours: true,
        enableTracking: true,
        minFaceSize: 0.25,
        performanceMode: FaceDetectorMode.accurate,
      ),
    );
    _steps = _buildChallengeSteps();
    _initCameraAndRateLimit();
  }

  List<_ChallengeSpec> _buildChallengeSteps() {
    if (widget.mode == FaceSessionMode.enrollSetup) {
      return const [
        _ChallengeSpec(
          _LivenessStepType.capture1,
          'Face 1/5: Seedha Dekhein',
          'Chehra gola ke andar seedha rakhein (Background auto-remove hoga)',
          Icons.face,
        ),
        _ChallengeSpec(
          _LivenessStepType.capture2,
          'Face 2/5: Halka Up/Center',
          'Chehra halka sa upar-seedha rakhein (Pose #2 capture ke liye)',
          Icons.arrow_upward_rounded,
        ),
        _ChallengeSpec(
          _LivenessStepType.capture3,
          'Face 3/5: Halka Left/Center',
          'Chehra thoda left angle par hold karein (Pose #3 capture)',
          Icons.arrow_back_rounded,
        ),
        _ChallengeSpec(
          _LivenessStepType.capture4,
          'Face 4/5: Halka Right/Center',
          'Chehra thoda right angle par hold karein (Pose #4 capture)',
          Icons.arrow_forward_rounded,
        ),
        _ChallengeSpec(
          _LivenessStepType.blinkAndCapture5,
          'Face 5/5: Aankh Jhapkaayein (Blink)',
          'Ek baar aankh jhapkaayein aur seedha dekhein — 5/5 Faces DB me save honge!',
          Icons.visibility,
        ),
      ];
    }

    return const [
      _ChallengeSpec(
        _LivenessStepType.blinkAndCapture5,
        'Live Liveness: Blink Eyes Once',
        'Aadhaar FaceRD Check: Aankh jhapkaayein (Photo/Video block)',
        Icons.visibility,
      ),
      _ChallengeSpec(
        _LivenessStepType.liveScanVerify,
        'Hold Straight: 5-DB Match',
        'Background strip karke aapke phone me saved 5 DB faces se match hoga',
        Icons.verified_user,
      ),
    ];
  }

  Future<void> _initCameraAndRateLimit() async {
    if (widget.mode == FaceSessionMode.verifyUnlock) {
      final rem = await AdminFaceStorage.remainingCooldownSeconds();
      if (rem > 0) {
        if (mounted) {
          setState(() {
            _cooldownSec = rem;
            _fatalError = 'Zyada failed face attempts! $rem sec baad try karein ya Password Login use karein.';
          });
        }
        return;
      }
    }

    try {
      final cams = await availableCameras();
      if (cams.isEmpty) {
        if (mounted) setState(() => _fatalError = 'Phone me koi Camera nahi mila.');
        return;
      }
      final frontCam = cams.firstWhere(
        (c) => c.lensDirection == CameraLensDirection.front,
        orElse: () => cams.first,
      );
      final ctrl = CameraController(
        frontCam,
        ResolutionPreset.medium,
        enableAudio: false,
        imageFormatGroup: ImageFormatGroup.nv21,
      );
      await ctrl.initialize();
      if (!mounted) {
        await ctrl.dispose();
        return;
      }
      setState(() {
        _cam = ctrl;
        _cameraReady = true;
        _liveHint = _steps[_stepIdx].subtitle;
      });
      await ctrl.startImageStream(_onCameraFrame);
    } catch (e) {
      if (mounted) {
        setState(() => _fatalError = 'Camera start nahi ho paya (Camera permission allow karein): $e');
      }
    }
  }

  @override
  void dispose() {
    _finished = true;
    _ringAnim.dispose();
    final c = _cam;
    _cam = null;
    if (c != null) {
      try {
        c.stopImageStream();
      } catch (_) {}
      c.dispose();
    }
    _detector.close();
    super.dispose();
  }

  void _advanceStep({String? nextHint}) {
    if (_stepIdx + 1 < _steps.length) {
      setState(() {
        _stepIdx++;
        _stableCount = 0;
        _sawEyesOpen = false;
        _sawEyesClosed = false;
        _liveHint = nextHint ?? _steps[_stepIdx].subtitle;
      });
    }
  }

  Future<void> _onCameraFrame(CameraImage img) async {
    if (_processingFrame || _finished || _verifyingSecurityOverlay || _cam == null || _failBanner != null) return;
    _processingFrame = true;
    try {
      final packed = _packCameraFrame(img);
      final sensorDeg = _cam!.description.sensorOrientation;
      final rot = InputImageRotationValue.fromRawValue(sensorDeg) ?? InputImageRotation.rotation270deg;
      final rotDeg = switch (rot) {
        InputImageRotation.rotation90deg => 90,
        InputImageRotation.rotation180deg => 180,
        InputImageRotation.rotation270deg => 270,
        _ => 0,
      };

      final input = InputImage.fromBytes(
        bytes: packed.nv21Bytes,
        metadata: InputImageMetadata(
          size: Size(packed.width.toDouble(), packed.height.toDouble()),
          rotation: rot,
          format: InputImageFormat.nv21,
          bytesPerRow: packed.width,
        ),
      );

      final faces = await _detector.processImage(input);
      if (!mounted || _finished) return;

      if (faces.isEmpty) {
        setState(() {
          _stableCount = 0;
          _centeredOk = false;
          _liveHint = 'Chehra gola ke andar rakhein';
        });
        return;
      }

      if (faces.length > 1) {
        setState(() {
          _stableCount = 0;
          _centeredOk = false;
          _liveHint = '⚠️ Sirf EK hi Admin face camera me dikhe!';
        });
        return;
      }

      final f = faces.first;
      final faceWidthRatio = f.boundingBox.width / math.max(1.0, packed.height.toDouble());
      if (faceWidthRatio < 0.22) {
        setState(() {
          _centeredOk = false;
          _liveHint = 'Camera ke thoda paas aayein';
        });
        return;
      }

      final xAng = f.headEulerAngleX ?? 0.0;
      final yAng = f.headEulerAngleY ?? 0.0;
      final lOpen = f.leftEyeOpenProbability ?? -1.0;
      final rOpen = f.rightEyeOpenProbability ?? -1.0;

      final extracted = _extractFaceFeatures(f, packed, rotDeg);
      if (extracted != null) {
        if (_prevMeanLuma != null && (extracted.meanLuma - _prevMeanLuma!).abs() > 0.25) {
          _motionFramesSeen++;
        }
        _prevMeanLuma = extracted.meanLuma;
      }

      final lightOk = extracted != null && extracted.meanLuma >= 35 && extracted.sharpContrast >= 4.0;
      final centeredNow = xAng.abs() <= 13.0 && yAng.abs() <= 13.0;
      if (mounted) {
        setState(() {
          _lightingOk = lightOk;
          _centeredOk = centeredNow;
        });
      }

      final curStep = _steps[_stepIdx];
      switch (curStep.type) {
        case _LivenessStepType.capture1:
          if (xAng.abs() <= 7.0 && yAng.abs() <= 7.0 && lOpen > 0.55 && rOpen > 0.55 && extracted != null) {
            _stableCount++;
            setState(() => _liveHint = 'Capturing Face 1/5 (Straight)...');
            if (_stableCount >= 3) {
              _enrolledFive.add(extracted);
              _advanceStep();
            }
          } else {
            _stableCount = 0;
            setState(() => _liveHint = 'Bilkul seedha dekhein (Both Eyes Open)');
          }
          break;

        case _LivenessStepType.capture2:
          if (xAng >= 3.0 && xAng <= 14.0 && yAng.abs() <= 9.0 && lOpen > 0.50 && rOpen > 0.50 && extracted != null) {
            _stableCount++;
            setState(() => _liveHint = 'Capturing Face 2/5 (Slight Up)...');
            if (_stableCount >= 3) {
              _enrolledFive.add(extracted);
              _advanceStep();
            }
          } else {
            _stableCount = 0;
            setState(() => _liveHint = 'Sir halka sa upar uthaayein (3°–12°) • Pose #2');
          }
          break;

        case _LivenessStepType.capture3:
          if (yAng >= 4.0 && yAng <= 14.0 && xAng.abs() <= 9.0 && extracted != null) {
            _stableCount++;
            setState(() => _liveHint = 'Capturing Face 3/5...');
            if (_stableCount >= 2) {
              _enrolledFive.add(extracted);
              _advanceStep();
            }
          } else if (yAng <= -4.0 && yAng >= -14.0 && xAng.abs() <= 9.0 && extracted != null && _stableCount == 0) {
            // Allow mirror/camera orientation gracefully
            _stableCount++;
            _enrolledFive.add(extracted);
            _advanceStep();
          } else {
            _stableCount = 0;
            setState(() => _liveHint = 'Chehra halka sa ek side (6°–12°) ghumayein • Pose #3');
          }
          break;

        case _LivenessStepType.capture4:
          if (yAng.abs() >= 4.0 && yAng.abs() <= 14.0 && xAng.abs() <= 9.0 && extracted != null) {
            _stableCount++;
            setState(() => _liveHint = 'Capturing Face 4/5...');
            if (_stableCount >= 2) {
              _enrolledFive.add(extracted);
              _advanceStep();
            }
          } else {
            _stableCount = 0;
            setState(() => _liveHint = 'Chehra doosri side halka sa (6°–12°) ghumayein • Pose #4');
          }
          break;

        case _LivenessStepType.blinkAndCapture5:
          if (lOpen >= 0 && rOpen >= 0) {
            if (lOpen > 0.60 && rOpen > 0.60) {
              if (_sawEyesClosed) {
                if (xAng.abs() <= 8.5 && yAng.abs() <= 8.5 && extracted != null) {
                  if (widget.mode == FaceSessionMode.enrollSetup) {
                    _enrolledFive.add(extracted);
                    if (_enrolledFive.length >= 5) {
                      await _completeFiveFaceEnrollment();
                    }
                  } else {
                    _verifyBurstFrames.clear();
                    _advanceStep();
                  }
                } else {
                  setState(() => _liveHint = 'Blink Verified ✅ Ab seedha camera me dekhein...');
                }
              } else {
                _sawEyesOpen = true;
                setState(() => _liveHint = 'Dono aankhein ek baar band karke kholein (Blink)');
              }
            } else if (_sawEyesOpen && lOpen < 0.30 && rOpen < 0.30) {
              _sawEyesClosed = true;
              setState(() => _liveHint = 'Blink detected! Ab aankhein kholkar seedha dekhein');
            }
          }
          break;

        case _LivenessStepType.liveScanVerify:
          final enrolled = widget.existingFace;
          if (enrolled == null || enrolled.samples.isEmpty) {
            _finishWith(const FaceSessionResult(success: false, errorMessage: 'No saved Admin faces found in DB.'));
            return;
          }
          if (xAng.abs() <= 8.5 && yAng.abs() <= 8.5 && lOpen > 0.50 && rOpen > 0.50 && extracted != null) {
            if (_motionFramesSeen < 1 && _verifyBurstFrames.isEmpty) {
              setState(() => _liveHint = 'Natural movement rakhein...');
              return;
            }
            _verifyBurstFrames.add(extracted);
            setState(() => _liveHint = 'Background Removing & Capturing (${_verifyBurstFrames.length}/3)...');
            if (_verifyBurstFrames.length >= 3) {
              await _runLocalFiveDbMatchVerification(enrolled);
            }
          } else {
            setState(() => _liveHint = 'Verify ke liye camera me bilkul seedha dekhein');
          }
          break;
      }
    } catch (_) {
      // Safe frame guard
    } finally {
      _processingFrame = false;
    }
  }

  Future<void> _runLocalFiveDbMatchVerification(EnrolledAdminFace enrolled) async {
    if (_finished || _verifyingSecurityOverlay) return;
    setState(() {
      _verifyingSecurityOverlay = true;
      _verifyProgress = 0.15;
      _verifyStageMsg = '1/3 Stripping Background Outside Facial Oval...';
    });

    await Future.delayed(const Duration(milliseconds: 400));
    if (!mounted || _finished) return;
    setState(() {
      _verifyProgress = 0.55;
      _verifyStageMsg = '2/3 Matching Phone-Cached 5 DB Portraits + Skin Texture...';
    });

    final report = _evaluateAllSavedDbFaces(_verifyBurstFrames, enrolled);

    await Future.delayed(const Duration(milliseconds: 450));
    if (!mounted || _finished) return;
    setState(() {
      _verifyProgress = 1.0;
      _lastReport = report;
      _verifyStageMsg = report.passed
          ? '3/3 Verified! ${report.matchedDbCount}/${report.totalDbCount} Saved DB Faces Matched ✅'
          : '❌ Rejected: Only ${report.matchedDbCount}/${report.totalDbCount} DB Faces Matched (Need ${report.requiredDbCount}/${report.totalDbCount})';
    });

    if (report.passed) {
      await AdminFaceStorage.recordSuccessAudit(enrolled, report.bestScore, _nowStr());
      await Future.delayed(const Duration(milliseconds: 650));
      _finishWith(FaceSessionResult(success: true, matchScore: report.bestScore));
    } else {
      final cd = await AdminFaceStorage.recordFailureAndGetCooldown();
      if (!mounted || _finished) return;
      final avgPct = (report.avgCombinedScore * 100).toStringAsFixed(1);
      final dbImgPct = (report.avgDbImgScore * 100).toStringAsFixed(1);
      await Future.delayed(const Duration(milliseconds: 500));
      if (!mounted || _finished) return;
      setState(() {
        _verifyingSecurityOverlay = false;
        _verifyBurstFrames.clear();
        _cooldownSec = cd;
        _failBanner =
            '❌ ACCESS DENIED: ${report.matchedDbCount}/${report.totalDbCount} DB Faces Matched (Need ${report.requiredDbCount}/${report.totalDbCount}) • DB Image Match: $dbImgPct% • Overall: $avgPct%';
      });
    }
  }

  String _nowStr() {
    final n = DateTime.now();
    return '${n.day.toString().padLeft(2, '0')}/${n.month.toString().padLeft(2, '0')}/${n.year} ${n.hour.toString().padLeft(2, '0')}:${n.minute.toString().padLeft(2, '0')}';
  }

  Future<void> _completeFiveFaceEnrollment() async {
    if (_finished || _enrolledFive.length < 5) return;
    final first = _enrolledFive.first;
    final enrolled = EnrolledAdminFace(
      enrolledByEmail: widget.adminEmail,
      enrolledAt: _nowStr(),
      threshold: widget.setupThreshold,
      requireFaceEveryOpen: true,
      previewBmpBase64: first.sample.bgRemovedFaceB64,
      samples: _enrolledFive.take(5).map((e) => e.sample).toList(),
      lastVerifiedAt: _nowStr(),
      lastMatchScore: 1.0,
    );
    await AdminFaceStorage.saveEverywhere(enrolled);
    _finishWith(FaceSessionResult(success: true, enrolledFace: enrolled, matchScore: 1.0));
  }

  void _finishWith(FaceSessionResult res) {
    if (_finished) return;
    _finished = true;
    try {
      _cam?.stopImageStream();
    } catch (_) {}
    if (mounted) {
      Navigator.of(context).pop(res);
    }
  }

  Widget _badge(String label, bool ok) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(
        color: ok ? const Color(0xFF064E3B).withValues(alpha: 0.7) : const Color(0xFF0F172A),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: ok ? const Color(0xFF10B981) : const Color(0xFF334155)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(ok ? Icons.check_circle : Icons.radio_button_unchecked, size: 12, color: ok ? const Color(0xFF34D399) : Colors.white54),
          const SizedBox(width: 4),
          Text(label, style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: ok ? const Color(0xFFA7F3D0) : Colors.white60)),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isSetup = widget.mode == FaceSessionMode.enrollSetup;
    final cur = _steps[_stepIdx];
    final activeSegs = isSetup
        ? _enrolledFive.length
        : (_lastReport?.matchedDbCount ?? (_sawEyesClosed ? 3 : _stepIdx));

    return Scaffold(
      backgroundColor: const Color(0xFF020813),
      appBar: AppBar(
        backgroundColor: const Color(0xFF061021),
        title: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(5),
              decoration: BoxDecoration(color: const Color(0xFF0284C7).withValues(alpha: 0.25), borderRadius: BorderRadius.circular(8)),
              child: const Icon(Icons.face_retouching_natural, color: Color(0xFF38BDF8), size: 18),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    isSetup ? 'OE FaceRD • 5-Face Setup (${_enrolledFive.length}/5)' : 'OE FaceRD • 5-DB Biometric Verify',
                    style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 14.5),
                  ),
                  Text(
                    isSetup ? 'Background-Removed Vault Enrollment' : 'Phone-Cached 5 DB Portraits (4/5 Match Required)',
                    style: const TextStyle(fontSize: 10, color: Color(0xFF38BDF8), fontWeight: FontWeight.w600),
                  ),
                ],
              ),
            ),
          ],
        ),
        leading: IconButton(
          icon: const Icon(Icons.close),
          onPressed: () => Navigator.of(context).pop(const FaceSessionResult(success: false)),
        ),
      ),
      body: SafeArea(
        child: _fatalError != null
            ? Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.gpp_maybe, size: 64, color: Color(0xFFF43F5E)),
                      const SizedBox(height: 14),
                      Text(
                        _fatalError!,
                        textAlign: TextAlign.center,
                        style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.w700),
                      ),
                      if (_cooldownSec > 0) ...[
                        const SizedBox(height: 8),
                        const Text('Security Rate-Limiter Active', style: TextStyle(color: Colors.amber, fontSize: 12)),
                      ],
                      const SizedBox(height: 20),
                      ElevatedButton(
                        style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF0284C7), foregroundColor: Colors.white),
                        onPressed: () => Navigator.of(context).pop(const FaceSessionResult(success: false)),
                        child: const Text('Back to Login Options'),
                      ),
                    ],
                  ),
                ),
              )
            : Column(
                children: [
                  const SizedBox(height: 10),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 14),
                    child: Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      alignment: WrapAlignment.center,
                      children: [
                        _badge('Light OK', _lightingOk),
                        _badge('Centered', _centeredOk),
                        _badge('Bg Stripped', true),
                        _badge(_sawEyesClosed ? 'Blink Done' : 'Live Anti-Spoof', _sawEyesClosed),
                      ],
                    ),
                  ),
                  Expanded(
                    child: Center(
                      child: _verifyingSecurityOverlay
                          ? Container(
                              margin: const EdgeInsets.symmetric(horizontal: 20),
                              padding: const EdgeInsets.all(20),
                              decoration: BoxDecoration(
                                color: const Color(0xFF081426),
                                borderRadius: BorderRadius.circular(22),
                                border: Border.all(
                                  color: _lastReport?.passed == true ? const Color(0xFF10B981) : const Color(0xFF38BDF8),
                                  width: 2,
                                ),
                              ),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  SizedBox(
                                    width: 68,
                                    height: 68,
                                    child: CircularProgressIndicator(
                                      value: _verifyProgress,
                                      strokeWidth: 5,
                                      color: _lastReport?.passed == true ? const Color(0xFF10B981) : const Color(0xFF38BDF8),
                                    ),
                                  ),
                                  const SizedBox(height: 14),
                                  Text(
                                    _verifyStageMsg,
                                    textAlign: TextAlign.center,
                                    style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 14),
                                  ),
                                  if (_lastReport != null && widget.existingFace != null) ...[
                                    const SizedBox(height: 14),
                                    Row(
                                      mainAxisAlignment: MainAxisAlignment.center,
                                      children: List.generate(_lastReport!.slotResults.length, (idx) {
                                        final slot = _lastReport!.slotResults[idx];
                                        final b = idx < widget.existingFace!.samples.length
                                            ? widget.existingFace!.samples[idx].bgRemovedBytes
                                            : null;
                                        return Padding(
                                          padding: const EdgeInsets.symmetric(horizontal: 4),
                                          child: Column(
                                            children: [
                                              Container(
                                                width: 44,
                                                height: 50,
                                                decoration: BoxDecoration(
                                                  borderRadius: BorderRadius.circular(10),
                                                  border: Border.all(
                                                    color: slot.matched ? const Color(0xFF10B981) : const Color(0xFFF43F5E),
                                                    width: 2,
                                                  ),
                                                ),
                                                clipBehavior: Clip.antiAlias,
                                                child: b != null
                                                    ? Image.memory(b, fit: BoxFit.cover)
                                                    : const Icon(Icons.face, size: 22),
                                              ),
                                              const SizedBox(height: 3),
                                              Text(
                                                '${slot.matched ? "✓" : "✕"} ${(slot.dbImageScore * 100).toInt()}%',
                                                style: TextStyle(
                                                  fontSize: 9.5,
                                                  fontWeight: FontWeight.w800,
                                                  color: slot.matched ? const Color(0xFF34D399) : const Color(0xFFFCA5A5),
                                                ),
                                              ),
                                            ],
                                          ),
                                        );
                                      }),
                                    ),
                                  ],
                                ],
                              ),
                            )
                          : _cameraReady && _cam != null
                              ? AnimatedBuilder(
                                  animation: _ringAnim,
                                  builder: (_, __) {
                                    final ringColor = _failBanner != null
                                        ? const Color(0xFFF43F5E)
                                        : _centeredOk && _lightingOk
                                            ? const Color(0xFF10B981)
                                            : const Color(0xFF38BDF8);
                                    return SizedBox(
                                      width: 296,
                                      height: 296,
                                      child: Stack(
                                        alignment: Alignment.center,
                                        children: [
                                          SizedBox(
                                            width: 296,
                                            height: 296,
                                            child: CustomPaint(
                                              painter: _AadhaarFaceRingPainter(
                                                progress: (_stepIdx + 1) / _steps.length,
                                                activeSegments: activeSegs,
                                                totalSegments: 5,
                                                accentColor: ringColor,
                                                sweepFraction: _ringAnim.value,
                                              ),
                                            ),
                                          ),
                                          Container(
                                            width: 256,
                                            height: 256,
                                            decoration: const BoxDecoration(shape: BoxShape.circle),
                                            clipBehavior: Clip.antiAlias,
                                            child: FittedBox(
                                              fit: BoxFit.cover,
                                              child: SizedBox(
                                                width: _cam!.value.previewSize?.height ?? 256,
                                                height: _cam!.value.previewSize?.width ?? 256,
                                                child: CameraPreview(_cam!),
                                              ),
                                            ),
                                          ),
                                        ],
                                      ),
                                    );
                                  },
                                )
                              : const Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    CircularProgressIndicator(color: Color(0xFF38BDF8)),
                                    SizedBox(height: 12),
                                    Text('Starting OE FaceRD Scanner...', style: TextStyle(color: Colors.white70)),
                                  ],
                                ),
                    ),
                  ),
                  if (_failBanner != null)
                    Container(
                      margin: const EdgeInsets.fromLTRB(14, 0, 14, 14),
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFF3F0E19),
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: const Color(0xFFF43F5E)),
                      ),
                      child: Column(
                        children: [
                          Text(_failBanner!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 12.5)),
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              Expanded(
                                child: OutlinedButton(
                                  onPressed: () {
                                    setState(() {
                                      _failBanner = null;
                                      _lastReport = null;
                                      _verifyingSecurityOverlay = false;
                                      _verifyBurstFrames.clear();
                                      _stableCount = 0;
                                      _sawEyesOpen = false;
                                      _sawEyesClosed = false;
                                      _stepIdx = 0;
                                      _liveHint = _steps.first.subtitle;
                                    });
                                  },
                                  child: Text(_cooldownSec > 0 ? 'Cooldown Active' : 'Retry Scan', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800)),
                                ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: ElevatedButton(
                                  style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFF43F5E), foregroundColor: Colors.white),
                                  onPressed: () => _finishWith(
                                    FaceSessionResult(
                                      success: false,
                                      matchScore: (_lastReport?.avgCombinedScore ?? 0),
                                      errorMessage: _failBanner ?? 'Face verification failed',
                                    ),
                                  ),
                                  child: const Text('Use Password', style: TextStyle(fontWeight: FontWeight.w800)),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    )
                  else
                    Container(
                      margin: const EdgeInsets.fromLTRB(14, 0, 14, 16),
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFF081426),
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: const Color(0xFF1E3A5F)),
                      ),
                      child: Row(
                        children: [
                          CircleAvatar(
                            radius: 20,
                            backgroundColor: const Color(0xFF0284C7).withValues(alpha: 0.25),
                            child: Icon(cur.icon, color: const Color(0xFF38BDF8), size: 20),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(cur.title, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 13.5)),
                                const SizedBox(height: 2),
                                Text(_liveHint, style: const TextStyle(color: Color(0xFFBAE6FD), fontSize: 11.5, fontWeight: FontWeight.w600)),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
      ),
    );
  }
}
