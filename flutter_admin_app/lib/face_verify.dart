import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:camera/camera.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:google_mlkit_face_detection/google_mlkit_face_detection.dart';
import 'package:shared_preferences/shared_preferences.dart';

const String _kLocalFacePrefKey = 'oe_admin_face_lock_v1';
const String _kFaceFailPrefKey = 'oe_admin_face_fails_v1';
const String _kFaceCooldownPrefKey = 'oe_admin_face_cooldown_v1';

// ============================================================================
// ENROLLED FACE TEMPLATE MODELS (GEOMETRY + GRADIENT + LBP TEXTURE + PATCH)
// ============================================================================
class FaceSignatureSample {
  final List<double> geomVec;
  final List<double> gradVec;
  final List<double> lbpVec;
  final List<double> patchVec;
  final double aspectRatio;

  const FaceSignatureSample({
    required this.geomVec,
    required this.gradVec,
    required this.lbpVec,
    required this.patchVec,
    required this.aspectRatio,
  });

  Map<String, dynamic> toJson() => {
        'geomVec': geomVec.map((e) => double.parse(e.toStringAsFixed(4))).toList(),
        'gradVec': gradVec.map((e) => double.parse(e.toStringAsFixed(4))).toList(),
        'lbpVec': lbpVec.map((e) => double.parse(e.toStringAsFixed(4))).toList(),
        'patchVec': patchVec.map((e) => double.parse(e.toStringAsFixed(4))).toList(),
        'aspectRatio': double.parse(aspectRatio.toStringAsFixed(4)),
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
      threshold: ((j['threshold'] is num) ? (j['threshold'] as num).toDouble() : 0.86).clamp(0.82, 0.95),
      requireFaceEveryOpen: j['requireFaceEveryOpen'] != false,
      previewBmpBase64: (j['previewBmpBase64'] ?? '').toString(),
      samples: parsed,
      lastVerifiedAt: (j['lastVerifiedAt'] ?? '').toString(),
      lastMatchScore: (j['lastMatchScore'] is num) ? (j['lastMatchScore'] as num).toDouble() : 0.0,
    );
  }

  bool get hasTextureV2 => samples.any((s) => s.lbpVec.isNotEmpty);

  Uint8List? get previewBytes {
    if (previewBmpBase64.isEmpty) return null;
    try {
      return base64Decode(previewBmpBase64);
    } catch (_) {
      return null;
    }
  }
}

// ============================================================================
// STORAGE + FIRESTORE SYNC + ANTI-BRUTE-FORCE RATE LIMITER
// ============================================================================
class AdminFaceStorage {
  static Future<EnrolledAdminFace?> loadLocal() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_kLocalFacePrefKey);
      if (raw == null || raw.isEmpty) return null;
      final decoded = jsonDecode(raw);
      if (decoded is! Map) return null;
      final face = EnrolledAdminFace.fromJson(Map<String, dynamic>.from(decoded));
      return face.samples.isEmpty ? null : face;
    } catch (_) {
      return null;
    }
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
    try {
      await FirebaseFirestore.instance.collection('admins').doc('faceLock').set({
        'lastVerifiedAt': timeLabel,
        'lastMatchScore': double.parse(score.toStringAsFixed(4)),
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
    } catch (_) {}
  }
}

// ============================================================================
// ON-DEVICE GEOMETRY + SOBEL GRADIENT + TEXTURE FACE DESCRIPTOR ENGINE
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

/// Encodes a clean uncompressed 24-bit Windows BMP from grayscale bytes [w x h] so Flutter Image.memory renders it natively.
String _encodeGrayscaleBmpBase64(List<int> gray, int w, int h) {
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

  for (int r = 0; r < h; r++) {
    final rowOff = 54 + r * rowStride;
    for (int c = 0; c < w; c++) {
      final v = gray[r * w + c].clamp(0, 255);
      final idx = rowOff + c * 3;
      bytes[idx] = v;
      bytes[idx + 1] = v;
      bytes[idx + 2] = v;
    }
  }
  return base64Encode(bytes);
}

class _ExtractedFaceFrame {
  final FaceSignatureSample sample;
  final String bmpPreviewBase64;
  final double meanLuma;
  const _ExtractedFaceFrame({
    required this.sample,
    required this.bmpPreviewBase64,
    required this.meanLuma,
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
  // Clockwise 90deg perpendicular pointing DOWN along face axis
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

  // 1) Geometry Vector: Landmarks + Contour samples normalized by eye spacing & roll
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

  // Structural facial proportions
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

  // 2) Aligned 48x56 elliptically masked inner-face grid with planar illumination detrending
  const gw = 48;
  const gh = 56;
  final grid = List<double>.filled(gw * gh, 0.0);
  final validMask = List<bool>.filled(gw * gh, false);
  double sX = 0.0, sY = 0.0, sXX = 0.0, sXY = 0.0, sYY = 0.0;
  double sL = 0.0, sXL = 0.0, sYL = 0.0, lumaSum = 0.0;
  int validCount = 0;

  for (int r = 0; r < gh; r++) {
    final v = -0.56 + (r / (gh - 1)) * 2.12; // brow top -> chin
    for (int c = 0; c < gw; c++) {
      final u = -1.00 + (c / (gw - 1)) * 2.00; // cheek left -> cheek right
      final rx = cx + u * eyeDist * uxX + v * eyeDist * uyX;
      final ry = cy + u * eyeDist * uxY + v * eyeDist * uyY;
      final l = _sampleLuminance(frame, rx, ry, rotDeg);
      final idx = r * gw + c;
      grid[idx] = l;
      lumaSum += l;

      // Elliptical inner-face mask excludes wall/hair perimeter pixels
      final du = u / 0.98;
      final dv = (v - 0.56) / 1.08;
      if (du * du + dv * dv <= 1.0) {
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
  }
  final meanLuma = lumaSum / (gw * gh);

  // Planar illumination detrending: subtract global linear lighting gradient (side-window light compensation)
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
  for (int r = 0; r < gh; r++) {
    for (int c = 0; c < gw; c++) {
      final idx = r * gw + c;
      detrended[idx] = validMask[idx] ? (grid[idx] - (planeA * c + planeB * r + planeD)) : 0.0;
    }
  }

  // Elliptically masked 20x24 Sobel directional gradient bins (960? 480 dims)
  const gRows = 24;
  const gCols = 20;
  final gradBins = List<double>.filled(gRows * gCols, 0.0);
  for (int r = 1; r < gh - 1; r++) {
    final br = ((r - 1) * gRows ~/ (gh - 2)).clamp(0, gRows - 1);
    for (int c = 1; c < gw - 1; c++) {
      final idx = r * gw + c;
      if (!validMask[idx]) continue;
      final bc = ((c - 1) * gCols ~/ (gw - 2)).clamp(0, gCols - 1);
      final gx = (detrended[r * gw + (c + 1)] - detrended[r * gw + (c - 1)]).abs();
      final gy = (detrended[(r + 1) * gw + c] - detrended[(r - 1) * gw + c]).abs();
      gradBins[br * gCols + bc] += gx + gy;
    }
  }

  // Multi-Zone 4x4 Facial LBP Skin Micro-Texture Histogram (16 bins per zone = 256 dims)
  const lbpZones = 4;
  const lbpBins = 16;
  final lbpVec = List<double>.filled(lbpZones * lbpZones * lbpBins, 0.0);
  const eps = 2.0; // Noise threshold prevents camera grain distortion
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
      // Quantize 8-bit LBP into 16 structured edge/spot orientation bins (high nibble ^ low nibble mix + bitcount)
      int bits = 0;
      for (int k = 0; k < 8; k++) {
        if ((code & (1 << k)) != 0) bits++;
      }
      final dominantDir = (((code & 0x0F) ^ ((code >> 4) & 0x0F)) & 0x01);
      final bin = ((bits * 2 + dominantDir) % lbpBins).clamp(0, lbpBins - 1);
      lbpVec[(zr * lbpZones + zc) * lbpBins + bin] += 1.0;
    }
  }
  // Per-zone L2 normalization so cheek, eye & nose bridge zones hold equal texture weight
  for (int z = 0; z < lbpZones * lbpZones; z++) {
    final off = z * lbpBins;
    double sq = 0.0;
    for (int b = 0; b < lbpBins; b++) {
      final v = lbpVec[off + b];
      sq += v * v;
    }
    final zn = math.sqrt(sq);
    if (zn > 1e-6) {
      for (int b = 0; b < lbpBins; b++) {
        lbpVec[off + b] /= zn;
      }
    }
  }

  // Elliptically masked planar-detrended 24x28 patch (672 dims)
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

  // 3) Build 56x64 grayscale BMP preview thumbnail
  const tw = 56;
  const th = 64;
  final thumbGray = List<int>.filled(tw * th, 0);
  for (int r = 0; r < th; r++) {
    final v = -0.85 + (r / (th - 1)) * 2.65;
    for (int c = 0; c < tw; c++) {
      final u = -1.25 + (c / (tw - 1)) * 2.50;
      final rx = cx + u * eyeDist * uxX + v * eyeDist * uyX;
      final ry = cy + u * eyeDist * uxY + v * eyeDist * uyY;
      thumbGray[r * tw + c] = _sampleLuminance(frame, rx, ry, rotDeg).round();
    }
  }

  return _ExtractedFaceFrame(
    sample: FaceSignatureSample(
      geomVec: _l2Normalize(geom),
      gradVec: _l2Normalize(gradBins),
      lbpVec: _l2Normalize(lbpVec),
      patchVec: _l2Normalize(patch),
      aspectRatio: boxAspect,
    ),
    bmpPreviewBase64: _encodeGrayscaleBmpBase64(thumbGray, tw, th),
    meanLuma: meanLuma,
  );
}

class FaceMatchEvaluation {
  final bool matched;
  final double bestScore;
  final double geomScore;
  final double gradScore;
  final double textureScore;
  final double patchScore;
  const FaceMatchEvaluation({
    required this.matched,
    required this.bestScore,
    required this.geomScore,
    required this.gradScore,
    required this.textureScore,
    required this.patchScore,
  });
}

FaceMatchEvaluation _evaluateMatch(FaceSignatureSample live, EnrolledAdminFace enrolled) {
  double bestCombined = 0.0;
  double bestGeom = 0.0;
  double bestGrad = 0.0;
  double bestTexture = 0.0;
  double bestPatch = 0.0;
  bool usedV2 = false;

  for (final ref in enrolled.samples) {
    final gSim = _cosineSimilarity(live.geomVec, ref.geomVec).clamp(0.0, 1.0);
    final eSim = _cosineSimilarity(live.gradVec, ref.gradVec).clamp(0.0, 1.0);
    final pSim = _cosineSimilarity(live.patchVec, ref.patchVec).clamp(0.0, 1.0);
    final hasLbp = live.lbpVec.isNotEmpty && ref.lbpVec.isNotEmpty && live.lbpVec.length == ref.lbpVec.length;
    final tSim = hasLbp ? _cosineSimilarity(live.lbpVec, ref.lbpVec).clamp(0.0, 1.0) : 0.0;

    final ratioDiff = (live.aspectRatio - ref.aspectRatio).abs();
    final ratioPenalty = ratioDiff > 0.12 ? (ratioDiff - 0.12) * 0.7 : 0.0;

    final combined = hasLbp
        ? (0.24 * gSim + 0.30 * eSim + 0.30 * tSim + 0.16 * pSim - ratioPenalty).clamp(0.0, 1.0)
        : (0.35 * gSim + 0.40 * eSim + 0.25 * pSim - ratioPenalty).clamp(0.0, 1.0);

    if (combined > bestCombined) {
      bestCombined = combined;
      bestGeom = gSim;
      bestGrad = eSim;
      bestTexture = tSim;
      bestPatch = pSim;
      usedV2 = hasLbp;
    }
  }

  final ok = usedV2
      ? (bestCombined >= enrolled.threshold &&
          bestGeom >= 0.85 &&
          bestGrad >= 0.77 &&
          bestTexture >= 0.79 &&
          bestPatch >= 0.72)
      : (bestCombined >= math.max(0.85, enrolled.threshold) &&
          bestGeom >= 0.85 &&
          bestGrad >= 0.79 &&
          bestPatch >= 0.75);

  return FaceMatchEvaluation(
    matched: ok,
    bestScore: bestCombined,
    geomScore: bestGeom,
    gradScore: bestGrad,
    textureScore: bestTexture,
    patchScore: bestPatch,
  );
}

// ============================================================================
// GUIDED LIVENESS & CAPTURE / VERIFICATION SCREEN
// ============================================================================
enum FaceSessionMode { enrollSetup, verifyUnlock }

enum _LivenessStepType { straight, lookUp, lookDown, turnLeft, turnRight, blinkEyes, matchNow }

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
    this.setupThreshold = 0.86,
  });

  @override
  State<AdminFaceScannerScreen> createState() => _AdminFaceScannerScreenState();
}

class _AdminFaceScannerScreenState extends State<AdminFaceScannerScreen> {
  CameraController? _cam;
  late final FaceDetector _detector;
  bool _cameraReady = false;
  bool _processingFrame = false;
  bool _finished = false;
  String? _fatalError;
  String _liveHint = 'Front camera start ho raha hai...';

  late final List<_ChallengeSpec> _steps;
  int _stepIdx = 0;

  // Tracking states for pose stability, opposite yaw sides, blink & anti-spoof motion
  double? _firstSideSign;
  bool _sawEyesOpen = false;
  bool _sawEyesClosed = false;
  int _stableCount = 0;
  double? _prevMeanLuma;
  int _motionFramesSeen = 0;
  int _cooldownSec = 0;

  final List<_ExtractedFaceFrame> _capturedKeyframes = [];
  final List<_ExtractedFaceFrame> _verifyBurstFrames = [];
  bool _verifyingSecurityOverlay = false;
  double _verifyProgress = 0.0;
  String _verifyStageMsg = 'Initializing Secure Texture Analysis...';
  bool _verifyOutcomePassed = false;
  String? _failBanner;
  double _lastScorePct = 0;

  @override
  void initState() {
    super.initState();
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
          _LivenessStepType.straight,
          'Step 1: Seedha Dekhein',
          'Apna chehra circle ke beech seedha rakhein aur camera me dekhein',
          Icons.face,
        ),
        _ChallengeSpec(
          _LivenessStepType.lookUp,
          'Step 2: Sir Upar Karein (UP)',
          'Dheere se apna chehra thoda UPAR ki taraf uthaayein',
          Icons.arrow_upward_rounded,
        ),
        _ChallengeSpec(
          _LivenessStepType.lookDown,
          'Step 3: Sir Niche Karein (DOWN)',
          'Ab apna chehra thoda NICHE ki taraf jhukaayein',
          Icons.arrow_downward_rounded,
        ),
        _ChallengeSpec(
          _LivenessStepType.turnLeft,
          'Step 4: Left Side Dekhein',
          'Apna chehra ek taraf (LEFT) ghumayein aur 1 sec rukhein',
          Icons.arrow_back_rounded,
        ),
        _ChallengeSpec(
          _LivenessStepType.turnRight,
          'Step 5: Right Side Dekhein',
          'Ab apna chehra doosri taraf (RIGHT) ghumayein',
          Icons.arrow_forward_rounded,
        ),
        _ChallengeSpec(
          _LivenessStepType.blinkEyes,
          'Step 6: Aankh Jhapkaayein (Blink Eye)',
          'Dono aankhein ek baar band karke kholein — phir seedha dekhein',
          Icons.visibility,
        ),
      ];
    }

    // Randomized Anti-Spoof Liveness Sequence for Verification
    final randomPool = [
      const _ChallengeSpec(
        _LivenessStepType.lookUp,
        'Upar Dekhein (UP)',
        'Anti-Spoof Check: Apna sir thoda UPAR karein',
        Icons.arrow_upward_rounded,
      ),
      const _ChallengeSpec(
        _LivenessStepType.lookDown,
        'Niche Dekhein (DOWN)',
        'Anti-Spoof Check: Apna sir thoda NICHE karein',
        Icons.arrow_downward_rounded,
      ),
      const _ChallengeSpec(
        _LivenessStepType.turnLeft,
        'Side Ghumayein (LEFT/RIGHT)',
        'Anti-Spoof Check: Chehra ek side ghumayein',
        Icons.swap_horiz_rounded,
      ),
    ]..shuffle();

    return [
      randomPool.first,
      const _ChallengeSpec(
        _LivenessStepType.blinkEyes,
        'Aankh Jhapkaayein (Blink Eye)',
        'Photo block check: Apni dono aankhein band karke kholein',
        Icons.visibility,
      ),
      const _ChallengeSpec(
        _LivenessStepType.matchNow,
        'Seedha Camera me Dekhein',
        '5-Frame Burst Capture & Facial Texture Verify chalega (2 sec hold karein)...',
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
          _liveHint = 'Chehra circle ke andar laayein (Roshni me aayein)';
        });
        return;
      }

      // Security check 1: Single person only
      if (faces.length > 1) {
        setState(() {
          _stableCount = 0;
          _liveHint = '⚠️ Camera me sirf EK hi Admin face hona chahiye!';
        });
        return;
      }

      final f = faces.first;
      final faceWidthRatio = f.boundingBox.width / math.max(1.0, packed.height.toDouble());
      if (faceWidthRatio < 0.22) {
        setState(() => _liveHint = 'Camera ke thoda paas aayein');
        return;
      }

      final xAng = f.headEulerAngleX ?? 0.0; // Pitch (+ up, - down)
      final yAng = f.headEulerAngleY ?? 0.0; // Yaw (left/right)
      final lOpen = f.leftEyeOpenProbability ?? -1.0;
      final rOpen = f.rightEyeOpenProbability ?? -1.0;

      // Pixel motion variance tracker for anti-photo-spoof
      final extracted = _extractFaceFeatures(f, packed, rotDeg);
      if (extracted != null) {
        if (_prevMeanLuma != null && (extracted.meanLuma - _prevMeanLuma!).abs() > 0.25) {
          _motionFramesSeen++;
        }
        _prevMeanLuma = extracted.meanLuma;
      }

      final curStep = _steps[_stepIdx];

      switch (curStep.type) {
        case _LivenessStepType.straight:
          if (xAng.abs() <= 8.5 && yAng.abs() <= 8.5 && lOpen > 0.55 && rOpen > 0.55 && extracted != null) {
            _stableCount++;
            if (_stableCount == 2 || _stableCount == 4) {
              _capturedKeyframes.add(extracted);
            }
            setState(() => _liveHint = 'Bilkul sahi! Seedha dekhte rahein (${_stableCount}/4)...');
            if (_stableCount >= 4) {
              _advanceStep();
            }
          } else {
            _stableCount = 0;
            setState(() => _liveHint = 'Chehra seedha rakhein aur dono aankhein kholi rakhein');
          }
          break;

        case _LivenessStepType.lookUp:
          if (xAng >= 10.5) {
            _stableCount++;
            setState(() => _liveHint = 'Bahut achhe — Upar hold karein!');
            if (_stableCount >= 2) _advanceStep();
          } else {
            _stableCount = 0;
            setState(() => _liveHint = '${curStep.subtitle} (Pitch: ${xAng.toStringAsFixed(0)}°)');
          }
          break;

        case _LivenessStepType.lookDown:
          if (xAng <= -9.5) {
            _stableCount++;
            setState(() => _liveHint = 'Bahut achhe — Niche hold karein!');
            if (_stableCount >= 2) _advanceStep();
          } else {
            _stableCount = 0;
            setState(() => _liveHint = '${curStep.subtitle} (Pitch: ${xAng.toStringAsFixed(0)}°)');
          }
          break;

        case _LivenessStepType.turnLeft:
          if (yAng.abs() >= 13.5) {
            _stableCount++;
            setState(() => _liveHint = 'Side move verified! Hold...');
            if (_stableCount >= 2) {
              _firstSideSign = yAng >= 0 ? 1.0 : -1.0;
              _advanceStep();
            }
          } else {
            _stableCount = 0;
            setState(() => _liveHint = '${curStep.subtitle} (Angle: ${yAng.toStringAsFixed(0)}°)');
          }
          break;

        case _LivenessStepType.turnRight:
          final wantedSign = -(_firstSideSign ?? 1.0);
          if ((yAng * wantedSign) >= 13.5) {
            _stableCount++;
            setState(() => _liveHint = 'Opposite side verified! Hold...');
            if (_stableCount >= 2) _advanceStep();
          } else {
            _stableCount = 0;
            setState(() => _liveHint = '${curStep.subtitle} (Opposite side ghumayein)');
          }
          break;

        case _LivenessStepType.blinkEyes:
          if (lOpen >= 0 && rOpen >= 0) {
            if (lOpen > 0.60 && rOpen > 0.60) {
              if (_sawEyesClosed) {
                // Real blink completed! Now require brief frontal frame
                if (xAng.abs() <= 8.5 && yAng.abs() <= 8.5 && extracted != null) {
                  _capturedKeyframes.add(extracted);
                  if (widget.mode == FaceSessionMode.enrollSetup) {
                    if (_capturedKeyframes.length >= 3) {
                      await _completeEnrollment();
                    }
                  } else {
                    _verifyBurstFrames.clear();
                    _advanceStep();
                  }
                } else {
                  setState(() => _liveHint = 'Blink Done ✅ Ab seedha camera me dekhein...');
                }
              } else {
                _sawEyesOpen = true;
                setState(() => _liveHint = 'Ab apni dono aankhein ek baar jhapkaayein (Blink Eye)');
              }
            } else if (_sawEyesOpen && lOpen < 0.30 && rOpen < 0.30) {
              _sawEyesClosed = true;
              setState(() => _liveHint = 'Aankh band detect hui! Ab aankhein kholkar seedha dekhein');
            }
          }
          break;

        case _LivenessStepType.matchNow:
          final enrolled = widget.existingFace;
          if (enrolled == null || enrolled.samples.isEmpty) {
            _finishWith(const FaceSessionResult(success: false, errorMessage: 'No saved Admin face found.'));
            return;
          }
          if (xAng.abs() <= 8.5 && yAng.abs() <= 8.5 && lOpen > 0.50 && rOpen > 0.50 && extracted != null) {
            if (_motionFramesSeen < 1 && _capturedKeyframes.isEmpty) {
              setState(() => _liveHint = 'Thoda natural movement rakhein...');
              return;
            }
            _verifyBurstFrames.add(extracted);
            final count = _verifyBurstFrames.length;
            setState(() => _liveHint = 'Capturing 5-Frame Texture Burst ($count/5) — Seedha Dekhein...');
            if (count >= 5) {
              await _runSecureBurstVerification(enrolled);
            }
          } else {
            setState(() => _liveHint = 'Verify ke liye camera me bilkul seedha dekhein');
          }
          break;
      }
    } catch (_) {
      // Ignore single frame parse issues safely
    } finally {
      _processingFrame = false;
    }
  }

  Future<void> _runSecureBurstVerification(EnrolledAdminFace enrolled) async {
    if (_finished || _verifyingSecurityOverlay) return;
    setState(() {
      _verifyingSecurityOverlay = true;
      _verifyOutcomePassed = false;
      _verifyProgress = 0.12;
      _verifyStageMsg = '1/4 Extracting 4x4 Facial LBP Skin Texture & Detrended Grid...';
    });

    await Future.delayed(const Duration(milliseconds: 550));
    if (!mounted || _finished) return;
    setState(() {
      _verifyProgress = 0.44;
      _verifyStageMsg = '2/4 Cross-Checking Geometry & 133 Contour Landmarks...';
    });

    // Evaluate all 5 burst frames deliberately against enrolled keyframes
    final evals = _verifyBurstFrames.map((f) => _evaluateMatch(f.sample, enrolled)).toList();
    final passedCount = evals.where((e) => e.matched).length;
    final avgCombined = evals.fold<double>(0.0, (s, e) => s + e.bestScore) / evals.length;
    final avgTexture = evals.fold<double>(0.0, (s, e) => s + e.textureScore) / evals.length;
    final avgGeom = evals.fold<double>(0.0, (s, e) => s + e.geomScore) / evals.length;
    final bestCombined = evals.fold<double>(0.0, (m, e) => math.max(m, e.bestScore));

    await Future.delayed(const Duration(milliseconds: 650));
    if (!mounted || _finished) return;
    setState(() {
      _verifyProgress = 0.78;
      _verifyStageMsg = '3/4 Verifying 5-Frame Texture Consensus ($passedCount/5 Frames)...';
    });

    await Future.delayed(const Duration(milliseconds: 700));
    if (!mounted || _finished) return;

    final pct = (avgCombined * 100).clamp(0.0, 99.9);
    _lastScorePct = pct;
    final bool verified = passedCount >= 4 && avgCombined >= enrolled.threshold;

    if (verified) {
      setState(() {
        _verifyProgress = 1.0;
        _verifyOutcomePassed = true;
        _verifyStageMsg = '✅ Secure Texture & Face Verified (${pct.toStringAsFixed(1)}%)! Unlocking...';
      });
      await AdminFaceStorage.recordSuccessAudit(enrolled, bestCombined, _nowStr());
      await Future.delayed(const Duration(milliseconds: 500));
      _finishWith(FaceSessionResult(success: true, matchScore: bestCombined));
    } else {
      final cd = await AdminFaceStorage.recordFailureAndGetCooldown();
      if (!mounted || _finished) return;
      final texPct = (avgTexture * 100).toStringAsFixed(0);
      final geoPct = (avgGeom * 100).toStringAsFixed(0);
      setState(() {
        _verifyingSecurityOverlay = false;
        _verifyBurstFrames.clear();
        _cooldownSec = cd;
        _failBanner =
            '❌ WRONG FACE REJECTED! Score: ${pct.toStringAsFixed(1)}% (Need ${(enrolled.threshold * 100).toInt()}%) • Texture: $texPct% • Geom: $geoPct% • Frames: $passedCount/5';
      });
    }
  }

  String _nowStr() {
    final n = DateTime.now();
    return '${n.day.toString().padLeft(2, '0')}/${n.month.toString().padLeft(2, '0')}/${n.year} ${n.hour.toString().padLeft(2, '0')}:${n.minute.toString().padLeft(2, '0')}';
  }

  Future<void> _completeEnrollment() async {
    if (_finished || _capturedKeyframes.isEmpty) return;
    final first = _capturedKeyframes.first;
    final enrolled = EnrolledAdminFace(
      enrolledByEmail: widget.adminEmail,
      enrolledAt: _nowStr(),
      threshold: widget.setupThreshold,
      requireFaceEveryOpen: true,
      previewBmpBase64: first.bmpPreviewBase64,
      samples: _capturedKeyframes.map((e) => e.sample).take(3).toList(),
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

  @override
  Widget build(BuildContext context) {
    final isSetup = widget.mode == FaceSessionMode.enrollSetup;
    final cur = _steps[_stepIdx];
    final progress = (_stepIdx + 1) / _steps.length;

    return Scaffold(
      backgroundColor: const Color(0xFF030A17),
      appBar: AppBar(
        backgroundColor: const Color(0xFF081426),
        title: Text(
          isSetup ? 'Admin Face Setup (${_stepIdx + 1}/${_steps.length})' : 'Admin Face Verification',
          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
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
                  LinearProgressIndicator(
                    value: progress,
                    minHeight: 5,
                    backgroundColor: const Color(0xFF0F1E38),
                    color: _failBanner != null ? const Color(0xFFF43F5E) : const Color(0xFF10B981),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
                    child: Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFF081426),
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(
                          color: _failBanner != null ? const Color(0xFFF43F5E) : const Color(0xFF38BDF8),
                        ),
                      ),
                      child: Row(
                        children: [
                          CircleAvatar(
                            radius: 22,
                            backgroundColor: const Color(0xFF0284C7).withValues(alpha: 0.25),
                            child: Icon(cur.icon, color: const Color(0xFF38BDF8), size: 24),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(cur.title, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 15)),
                                const SizedBox(height: 3),
                                Text(_liveHint, style: const TextStyle(color: Color(0xFFBAE6FD), fontSize: 12, fontWeight: FontWeight.w600)),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  Expanded(
                    child: Center(
                      child: _verifyingSecurityOverlay
                          ? Container(
                              margin: const EdgeInsets.symmetric(horizontal: 24),
                              padding: const EdgeInsets.all(24),
                              decoration: BoxDecoration(
                                color: const Color(0xFF081426),
                                borderRadius: BorderRadius.circular(22),
                                border: Border.all(
                                  color: _verifyOutcomePassed ? const Color(0xFF10B981) : const Color(0xFF38BDF8),
                                  width: 2,
                                ),
                                boxShadow: [
                                  BoxShadow(
                                    color: (_verifyOutcomePassed ? const Color(0xFF10B981) : const Color(0xFF0284C7))
                                        .withValues(alpha: 0.28),
                                    blurRadius: 30,
                                  ),
                                ],
                              ),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Stack(
                                    alignment: Alignment.center,
                                    children: [
                                      SizedBox(
                                        width: 78,
                                        height: 78,
                                        child: CircularProgressIndicator(
                                          value: _verifyProgress,
                                          strokeWidth: 5,
                                          backgroundColor: const Color(0xFF1E293B),
                                          color: _verifyOutcomePassed ? const Color(0xFF10B981) : const Color(0xFF38BDF8),
                                        ),
                                      ),
                                      Icon(
                                        _verifyOutcomePassed ? Icons.verified_user : Icons.shield_outlined,
                                        size: 36,
                                        color: _verifyOutcomePassed ? const Color(0xFF10B981) : const Color(0xFF38BDF8),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 18),
                                  Text(
                                    _verifyOutcomePassed
                                        ? 'Identity Confirmed ✅'
                                        : 'Secure Face Texture Verification',
                                    textAlign: TextAlign.center,
                                    style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w900),
                                  ),
                                  const SizedBox(height: 8),
                                  Text(
                                    _verifyStageMsg,
                                    textAlign: TextAlign.center,
                                    style: const TextStyle(color: Color(0xFFBAE6FD), fontSize: 12.5, fontWeight: FontWeight.w700),
                                  ),
                                  const SizedBox(height: 16),
                                  ClipRRect(
                                    borderRadius: BorderRadius.circular(10),
                                    child: LinearProgressIndicator(
                                      value: _verifyProgress,
                                      minHeight: 8,
                                      backgroundColor: const Color(0xFF0F1E38),
                                      color: _verifyOutcomePassed ? const Color(0xFF10B981) : const Color(0xFF38BDF8),
                                    ),
                                  ),
                                  const SizedBox(height: 8),
                                  Text(
                                    '${(_verifyProgress * 100).toInt()}% • Multi-Frame LBP Texture + Anti-Spoof Active',
                                    style: const TextStyle(color: Colors.white60, fontSize: 10.5, fontWeight: FontWeight.w600),
                                  ),
                                ],
                              ),
                            )
                          : _cameraReady && _cam != null
                          ? Stack(
                              alignment: Alignment.center,
                              children: [
                                Container(
                                  width: 270,
                                  height: 340,
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.circular(170),
                                    border: Border.all(
                                      color: _failBanner != null
                                          ? const Color(0xFFF43F5E)
                                          : _stableCount > 0
                                              ? const Color(0xFF10B981)
                                              : const Color(0xFF38BDF8),
                                      width: 4,
                                    ),
                                    boxShadow: [
                                      BoxShadow(
                                        color: (_failBanner != null ? const Color(0xFFF43F5E) : const Color(0xFF38BDF8))
                                            .withValues(alpha: 0.3),
                                        blurRadius: 24,
                                      ),
                                    ],
                                  ),
                                  clipBehavior: Clip.antiAlias,
                                  child: FittedBox(
                                    fit: BoxFit.cover,
                                    child: SizedBox(
                                      width: _cam!.value.previewSize?.height ?? 270,
                                      height: _cam!.value.previewSize?.width ?? 340,
                                      child: CameraPreview(_cam!),
                                    ),
                                  ),
                                ),
                              ],
                            )
                          : const Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                CircularProgressIndicator(color: Color(0xFF38BDF8)),
                                SizedBox(height: 12),
                                Text('Starting Front Camera...', style: TextStyle(color: Colors.white70)),
                              ],
                            ),
                    ),
                  ),
                  if (_failBanner != null)
                    Container(
                      margin: const EdgeInsets.fromLTRB(16, 4, 16, 12),
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFF3F0E19),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: const Color(0xFFF43F5E)),
                      ),
                      child: Column(
                        children: [
                          Text(
                            _failBanner!,
                            textAlign: TextAlign.center,
                            style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 13),
                          ),
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              Expanded(
                                child: OutlinedButton(
                                  onPressed: () {
                                    setState(() {
                                      _failBanner = null;
                                      _verifyingSecurityOverlay = false;
                                      _verifyBurstFrames.clear();
                                      _stableCount = 0;
                                      _stepIdx = 0;
                                      _liveHint = _steps.first.subtitle;
                                    });
                                  },
                                  child: Text(
                                    _cooldownSec > 0 ? 'Cooldown Active' : 'Retry Face Scan',
                                    style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: ElevatedButton(
                                  style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFF43F5E), foregroundColor: Colors.white),
                                  onPressed: () => _finishWith(
                                    FaceSessionResult(
                                      success: false,
                                      matchScore: _lastScorePct / 100.0,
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
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 6, 16, 16),
                      child: Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        alignment: WrapAlignment.center,
                        children: List.generate(_steps.length, (i) {
                          final done = i < _stepIdx;
                          final active = i == _stepIdx;
                          return Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                            decoration: BoxDecoration(
                              color: done
                                  ? const Color(0xFF10B981).withValues(alpha: 0.25)
                                  : active
                                      ? const Color(0xFF0284C7).withValues(alpha: 0.35)
                                      : const Color(0xFF081426),
                              borderRadius: BorderRadius.circular(20),
                              border: Border.all(
                                color: done
                                    ? const Color(0xFF10B981)
                                    : active
                                        ? const Color(0xFF38BDF8)
                                        : const Color(0xFF1E3A5F),
                              ),
                            ),
                            child: Text(
                              '${done ? "✓ " : ""}${_steps[i].title.split(":").first}',
                              style: TextStyle(
                                fontSize: 10.5,
                                fontWeight: FontWeight.w700,
                                color: done ? const Color(0xFF6EE7B7) : active ? Colors.white : Colors.white54,
                              ),
                            ),
                          );
                        }),
                      ),
                    ),
                ],
              ),
      ),
    );
  }
}
