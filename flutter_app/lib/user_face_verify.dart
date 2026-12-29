import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';
import 'package:camera/camera.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:google_mlkit_face_detection/google_mlkit_face_detection.dart';
import 'package:http/http.dart' as http;
import 'firebase_options.dart';

class UserFaceCaptureResult {
  final String facePreview;
  final List<double> faceSignature;
  final List<String> lshBuckets;
  final double livenessMotionScore;

  const UserFaceCaptureResult({
    required this.facePreview,
    required this.faceSignature,
    required this.lshBuckets,
    required this.livenessMotionScore,
  });
}

class UserFaceCheckSummary {
  final double? selfMatchPct;
  final bool selfMismatch;
  final String? duplicateFlag;
  final String? matchedUid;
  final String? matchedUserName;
  final double? matchedPct;

  const UserFaceCheckSummary({
    this.selfMatchPct,
    required this.selfMismatch,
    this.duplicateFlag,
    this.matchedUid,
    this.matchedUserName,
    this.matchedPct,
  });
}

double _cosine(List<double> a, List<double> b) {
  if (a.isEmpty || a.length != b.length) return 0;
  double dot = 0, na = 0, nb = 0;
  for (int i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na < 1e-9 || nb < 1e-9) return 0;
  return (dot / (math.sqrt(na) * math.sqrt(nb))).clamp(-1.0, 1.0);
}

List<double> _l2Normalize(List<double> vec) {
  double sq = 0;
  for (final v in vec) {
    sq += v * v;
  }
  final n = math.sqrt(sq);
  if (n < 1e-8) return List<double>.filled(vec.length, 0);
  return vec.map((v) => double.parse((v / n).toStringAsFixed(4))).toList();
}

double compareUserFaceVectors(List<double>? a, List<double>? b) {
  if (a == null || b == null || a.isEmpty || a.length != b.length) return 0;
  if (a.length == 96) {
    final gSim = math.max(0.0, _cosine(a.sublist(0, 16), b.sublist(0, 16)));
    final tSim = math.max(0.0, _cosine(a.sublist(16, 80), b.sublist(16, 80)));
    final pSim = math.max(0.0, _cosine(a.sublist(80, 96), b.sublist(80, 96)));
    return (0.35 * gSim + 0.40 * tSim + 0.25 * pSim) * 100.0;
  }
  return math.max(0.0, _cosine(a, b)) * 100.0;
}

Future<UserFaceCheckSummary> verifyAndIndexUserWithdrawalFace({
  required String uid,
  required String userName,
  required UserFaceCaptureResult capture,
  List<double>? existingBaselineSig,
}) async {
  double? selfMatchPct;
  if (existingBaselineSig != null && existingBaselineSig.length == capture.faceSignature.length) {
    selfMatchPct = double.parse(
      compareUserFaceVectors(capture.faceSignature, existingBaselineSig).toStringAsFixed(1),
    );
  }
  final selfMismatch = selfMatchPct != null && selfMatchPct < 78.0;

  String? duplicateFlag;
  String? matchedUid;
  String? matchedUserName;
  double matchedPct = 0;

  try {
    final token = await FirebaseAuth.instance.currentUser?.getIdToken().catchError((_) => null);
    if (token != null && token.isNotEmpty) {
      final q = 'auth=${Uri.encodeComponent(token)}';
      final seenUids = <String>{};
      for (final bucket in capture.lshBuckets) {
        try {
          final res = await http
              .get(Uri.parse('${OnlineEarningFirebaseOptions.rtdbBaseUrl}/earningPlatform/faceBuckets/${Uri.encodeComponent(bucket)}.json?$q'))
              .timeout(const Duration(seconds: 6));
          if (res.statusCode != 200) continue;
          final data = jsonDecode(res.body);
          if (data is! Map || data.containsKey('error')) continue;
          for (final entry in data.entries) {
            final otherUid = entry.key.toString();
            if (otherUid.isEmpty || otherUid == uid || seenUids.contains(otherUid)) continue;
            seenUids.add(otherUid);
            final rec = entry.value;
            if (rec is! Map || rec['sig'] is! List) continue;
            final sig = (rec['sig'] as List).map((e) => (e as num?)?.toDouble() ?? 0.0).toList();
            final pct = compareUserFaceVectors(capture.faceSignature, sig);
            if (pct >= 84.0 && pct > matchedPct) {
              matchedPct = double.parse(pct.toStringAsFixed(1));
              matchedUid = otherUid;
              matchedUserName = (rec['userName'] ?? otherUid).toString();
            }
          }
        } catch (_) {}
      }

      if (matchedUid != null) {
        duplicateFlag = 'Duplicate Face Detected (${matchedPct.toStringAsFixed(1)}% match with ${matchedUserName ?? matchedUid})';
      }

      final safeName = userName.length > 50 ? userName.substring(0, 50) : userName;
      final payload = jsonEncode({
        'uid': uid,
        'userName': safeName,
        'sig': capture.faceSignature,
        'updatedAt': DateTime.now().millisecondsSinceEpoch,
      });
      await Future.wait(
        capture.lshBuckets.map((bucket) => http
            .put(
              Uri.parse('${OnlineEarningFirebaseOptions.rtdbBaseUrl}/earningPlatform/faceBuckets/${Uri.encodeComponent(bucket)}/${Uri.encodeComponent(uid)}.json?$q'),
              headers: {'Content-Type': 'application/json'},
              body: payload,
            )
            .timeout(const Duration(seconds: 6))
            .catchError((_) => http.Response('', 500))),
      );
    }
  } catch (_) {}

  return UserFaceCheckSummary(
    selfMatchPct: selfMatchPct,
    selfMismatch: selfMismatch,
    duplicateFlag: duplicateFlag,
    matchedUid: matchedUid,
    matchedUserName: matchedUserName,
    matchedPct: matchedPct > 0 ? matchedPct : null,
  );
}

class _PackedFrame {
  final int width;
  final int height;
  final Uint8List nv21Bytes;
  const _PackedFrame(this.width, this.height, this.nv21Bytes);
}

_PackedFrame _packCameraImage(CameraImage image) {
  final w = image.width;
  final h = image.height;
  final nv21 = Uint8List(w * h + (w * h) ~/ 2);
  if (image.planes.length == 1) {
    final src = image.planes[0].bytes;
    final len = math.min(src.length, nv21.length);
    nv21.setRange(0, len, src);
    return _PackedFrame(w, h, nv21);
  }
  final yPlane = image.planes[0];
  int dst = 0;
  for (int r = 0; r < h; r++) {
    final rowStart = r * yPlane.bytesPerRow;
    for (int c = 0; c < w; c++) {
      nv21[dst++] = yPlane.bytes[rowStart + c];
    }
  }
  final uPlane = image.planes[1];
  final vPlane = image.planes.length > 2 ? image.planes[2] : image.planes[1];
  final uPixelStride = uPlane.bytesPerPixel ?? 1;
  final vPixelStride = vPlane.bytesPerPixel ?? 1;
  for (int r = 0; r < h ~/ 2; r++) {
    for (int c = 0; c < w ~/ 2; c++) {
      final vIdx = r * vPlane.bytesPerRow + c * vPixelStride;
      final uIdx = r * uPlane.bytesPerRow + c * uPixelStride;
      nv21[dst++] = vIdx < vPlane.bytes.length ? vPlane.bytes[vIdx] : 128;
      nv21[dst++] = uIdx < uPlane.bytes.length ? uPlane.bytes[uIdx] : 128;
    }
  }
  return _PackedFrame(w, h, nv21);
}

class _ExtractedUserFace {
  final String bmpDataUrl;
  final List<double> signature;
  final List<String> lshBuckets;
  final double meanLuma;
  const _ExtractedUserFace({
    required this.bmpDataUrl,
    required this.signature,
    required this.lshBuckets,
    required this.meanLuma,
  });
}

String _encodeRgbBmp24DataUrl(int width, int height, Uint8List rgb) {
  final rowStride = (width * 3 + 3) & ~3;
  final pixelBytes = rowStride * height;
  final fileSize = 54 + pixelBytes;
  final out = Uint8List(fileSize);
  final bd = ByteData.view(out.buffer);
  out[0] = 0x42;
  out[1] = 0x4D;
  bd.setUint32(2, fileSize, Endian.little);
  bd.setUint32(10, 54, Endian.little);
  bd.setUint32(14, 40, Endian.little);
  bd.setInt32(18, width, Endian.little);
  bd.setInt32(22, -height, Endian.little); // top-down
  bd.setUint16(26, 1, Endian.little);
  bd.setUint16(28, 24, Endian.little);
  bd.setUint32(34, pixelBytes, Endian.little);
  for (int y = 0; y < height; y++) {
    final dstRow = 54 + y * rowStride;
    final srcRow = y * width * 3;
    for (int x = 0; x < width; x++) {
      final r = rgb[srcRow + x * 3];
      final g = rgb[srcRow + x * 3 + 1];
      final b = rgb[srcRow + x * 3 + 2];
      out[dstRow + x * 3] = b;
      out[dstRow + x * 3 + 1] = g;
      out[dstRow + x * 3 + 2] = r;
    }
  }
  return 'data:image/bmp;base64,${base64Encode(out)}';
}

_ExtractedUserFace? _extractUserFaceFeatures(
  Face face,
  _PackedFrame packed,
  int sensorOrientation,
  bool isFront,
) {
  final w = packed.width;
  final h = packed.height;
  final rotW = (sensorOrientation == 90 || sensorOrientation == 270) ? h : w;
  final rotH = (sensorOrientation == 90 || sensorOrientation == 270) ? w : h;

  final box = face.boundingBox;
  final cx = box.center.dx;
  final cy = box.center.dy - box.height * 0.04;
  final side = math.max(box.width, box.height) * 1.18;
  if (side < 24) return null;
  final left = (cx - side / 2).clamp(0.0, rotW - 4.0);
  final top = (cy - side / 2).clamp(0.0, rotH - 4.0);
  final cropSide = math.min(side, math.min(rotW - left, rotH - top));
  if (cropSide < 24) return null;

  (int, int) mapUprightToRaw(double ux, double uy) {
    final rx = isFront ? (rotW - 1 - ux) : ux;
    final ry = uy;
    int px, py;
    switch (sensorOrientation) {
      case 90:
        px = ry.round();
        py = (h - 1 - rx).round();
        break;
      case 270:
        px = (w - 1 - ry).round();
        py = rx.round();
        break;
      case 180:
        px = (w - 1 - rx).round();
        py = (h - 1 - ry).round();
        break;
      default:
        px = rx.round();
        py = ry.round();
    }
    return (px.clamp(0, w - 1), py.clamp(0, h - 1));
  }

  // Build 84x84 color BMP preview
  const pw = 84;
  const ph = 84;
  final rgb = Uint8List(pw * ph * 3);
  final uvBase = w * h;
  for (int r = 0; r < ph; r++) {
    final uy = top + (r / (ph - 1)) * cropSide;
    for (int c = 0; c < pw; c++) {
      final ux = left + (c / (pw - 1)) * cropSide;
      final (px, py) = mapUprightToRaw(ux, uy);
      final yVal = packed.nv21Bytes[py * w + px].toDouble();
      final uvIdx = uvBase + (py ~/ 2) * w + (px & ~1);
      final vVal = uvIdx < packed.nv21Bytes.length ? packed.nv21Bytes[uvIdx].toDouble() : 128.0;
      final uVal = (uvIdx + 1) < packed.nv21Bytes.length ? packed.nv21Bytes[uvIdx + 1].toDouble() : 128.0;
      final rr = (yVal + 1.402 * (vVal - 128.0)).round().clamp(0, 255);
      final gg = (yVal - 0.344136 * (uVal - 128.0) - 0.714136 * (vVal - 128.0)).round().clamp(0, 255);
      final bb = (yVal + 1.772 * (uVal - 128.0)).round().clamp(0, 255);
      final o = (r * pw + c) * 3;
      rgb[o] = rr;
      rgb[o + 1] = gg;
      rgb[o + 2] = bb;
    }
  }
  final bmpDataUrl = _encodeRgbBmp24DataUrl(pw, ph, rgb);

  // Build 48x48 grayscale detrended texture vector (96 dims matching Web!)
  const gw = 48;
  const gh = 48;
  final gray = List<double>.filled(gw * gh, 0);
  double sX = 0, sY = 0, sXX = 0, sXY = 0, sYY = 0, sL = 0, sXL = 0, sYL = 0;
  int cnt = 0;
  for (int r = 0; r < gh; r++) {
    final ny = (r / (gh - 1)) * 2 - 1;
    final uy = top + (r / (gh - 1)) * cropSide;
    for (int c = 0; c < gw; c++) {
      final nx = (c / (gw - 1)) * 2 - 1;
      final ux = left + (c / (gw - 1)) * cropSide;
      final (px, py) = mapUprightToRaw(ux, uy);
      final luma = packed.nv21Bytes[py * w + px].toDouble();
      gray[r * gw + c] = luma;
      if (nx * nx + ny * ny <= 0.92) {
        sX += c;
        sY += r;
        sXX += c * c;
        sXY += c * r;
        sYY += r * r;
        sL += luma;
        sXL += c * luma;
        sYL += r * luma;
        cnt++;
      }
    }
  }
  final meanLuma = cnt > 0 ? sL / cnt : 0.0;
  double planeA = 0, planeB = 0, planeD = meanLuma;
  if (cnt > 20) {
    final mx = sX / cnt;
    final my = sY / cnt;
    final ml = sL / cnt;
    final cxx = sXX / cnt - mx * mx;
    final cyy = sYY / cnt - my * my;
    final cxy = sXY / cnt - mx * my;
    final cxl = sXL / cnt - mx * ml;
    final cyl = sYL / cnt - my * ml;
    final det = cxx * cyy - cxy * cxy;
    if (det.abs() > 1e-4) {
      planeA = (cxl * cyy - cyl * cxy) / det;
      planeB = (cyl * cxx - cxl * cxy) / det;
    }
    planeD = ml - planeA * mx - planeB * my;
  }

  final detrended = List<double>.filled(gw * gh, 0);
  double varSum = 0;
  for (int r = 0; r < gh; r++) {
    for (int c = 0; c < gw; c++) {
      final i = r * gw + c;
      final d = gray[i] - (planeA * c + planeB * r + planeD);
      detrended[i] = d;
      varSum += d * d;
    }
  }
  final contrastStd = math.sqrt(varSum / (gw * gh));
  if (contrastStd < 5.0 || meanLuma < 24 || meanLuma > 245) return null;

  final gradGrid = List<double>.filled(16, 0);
  final lbpGrid = List<double>.filled(64, 0);
  final patchGrid = List<double>.filled(16, 0);
  const eps = 2.0;

  for (int r = 1; r < gh - 1; r++) {
    final zr = math.min(3, ((r - 1) * 4) ~/ (gh - 2));
    for (int c = 1; c < gw - 1; c++) {
      final zc = math.min(3, ((c - 1) * 4) ~/ (gw - 2));
      final zone = zr * 4 + zc;
      final idx = r * gw + c;
      final center = detrended[idx];
      final gx = (detrended[idx + 1] - detrended[idx - 1]).abs();
      final gy = (detrended[(r + 1) * gw + c] - detrended[(r - 1) * gw + c]).abs();
      gradGrid[zone] += gx + gy;
      patchGrid[zone] += center;

      int bits = 0;
      if (detrended[(r - 1) * gw + (c - 1)] > center + eps) bits++;
      if (detrended[(r - 1) * gw + c] > center + eps) bits++;
      if (detrended[(r - 1) * gw + (c + 1)] > center + eps) bits++;
      if (detrended[r * gw + (c + 1)] > center + eps) bits++;
      if (detrended[(r + 1) * gw + (c + 1)] > center + eps) bits++;
      if (detrended[(r + 1) * gw + c] > center + eps) bits++;
      if (detrended[(r + 1) * gw + (c - 1)] > center + eps) bits++;
      if (detrended[r * gw + (c - 1)] > center + eps) bits++;
      final bin = math.min(3, (bits / 2.2).floor());
      lbpGrid[zone * 4 + bin] += 1;
    }
  }

  final sig = [
    ..._l2Normalize(gradGrid),
    ..._l2Normalize(lbpGrid),
    ..._l2Normalize(patchGrid),
  ];

  String mkBucket(List<double> slice, String tag) {
    final buf = StringBuffer('B_${tag}_');
    for (int i = 0; i < 8 && i < slice.length; i++) {
      buf.write(slice[i] >= 0 ? '1' : '0');
    }
    return buf.toString();
  }

  return _ExtractedUserFace(
    bmpDataUrl: bmpDataUrl,
    signature: sig,
    lshBuckets: [
      mkBucket(sig.sublist(80, 88), 'P1'),
      mkBucket(sig.sublist(88, 96), 'P2'),
      'ALL_WEB_V1',
    ],
    meanLuma: meanLuma,
  );
}

class UserWithdrawalFaceScreen extends StatefulWidget {
  final int payoutAmount;
  final double totalWalletDebit;
  const UserWithdrawalFaceScreen({
    super.key,
    required this.payoutAmount,
    required this.totalWalletDebit,
  });

  @override
  State<UserWithdrawalFaceScreen> createState() => _UserWithdrawalFaceScreenState();
}

class _UserWithdrawalFaceScreenState extends State<UserWithdrawalFaceScreen> {
  CameraController? _cam;
  late final FaceDetector _detector;
  bool _ready = false;
  bool _processing = false;
  bool _done = false;
  bool _sawEyesOpen = false;
  bool _sawEyesClosed = false;
  int _stable = 0;
  double? _prevLuma;
  double _motionScore = 0;
  String? _error;
  String _hint = 'Step 1: Camera me dekhein aur ek baar Aankh Jhapkaayein (Blink)';
  int _step = 0; // 0 = blink, 1 = hold straight

  @override
  void initState() {
    super.initState();
    _detector = FaceDetector(
      options: FaceDetectorOptions(
        enableClassification: true,
        enableTracking: true,
        minFaceSize: 0.22,
        performanceMode: FaceDetectorMode.accurate,
      ),
    );
    _startCamera();
  }

  Future<void> _startCamera() async {
    try {
      final cams = await availableCameras();
      if (cams.isEmpty) {
        if (mounted) setState(() => _error = 'Phone me camera nahi mila.');
        return;
      }
      final front = cams.firstWhere(
        (c) => c.lensDirection == CameraLensDirection.front,
        orElse: () => cams.first,
      );
      final ctrl = CameraController(
        front,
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
        _ready = true;
      });
      await ctrl.startImageStream(_onFrame);
    } catch (e) {
      if (mounted) setState(() => _error = 'Camera permission allow karein: $e');
    }
  }

  @override
  void dispose() {
    _done = true;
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

  Future<void> _onFrame(CameraImage img) async {
    if (_processing || _done || _cam == null) return;
    _processing = true;
    try {
      final packed = _packCameraImage(img);
      final sensorDeg = _cam!.description.sensorOrientation;
      final isFront = _cam!.description.lensDirection == CameraLensDirection.front;
      final rot = InputImageRotationValue.fromRawValue(sensorDeg) ?? InputImageRotation.rotation270deg;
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
      if (!mounted || _done) return;
      if (faces.isEmpty) {
        setState(() {
          _stable = 0;
          _hint = 'Apna chehra circle ke beech seedha rakhein (achhi roshni me)';
        });
        return;
      }
      if (faces.length > 1) {
        setState(() {
          _stable = 0;
          _hint = 'Camera me sirf EK hi vyakti ka chehra hona chahiye';
        });
        return;
      }
      final f = faces.first;
      final xAng = f.headEulerAngleX ?? 0.0;
      final yAng = f.headEulerAngleY ?? 0.0;
      final lOpen = f.leftEyeOpenProbability ?? -1.0;
      final rOpen = f.rightEyeOpenProbability ?? -1.0;
      final ext = _extractUserFaceFeatures(f, packed, sensorDeg, isFront);
      if (ext != null) {
        if (_prevLuma != null) {
          _motionScore += (ext.meanLuma - _prevLuma!).abs();
        }
        _prevLuma = ext.meanLuma;
      }

      if (_step == 0) {
        if (lOpen >= 0 && rOpen >= 0) {
          if (lOpen > 0.6 && rOpen > 0.6) {
            if (_sawEyesClosed) {
              setState(() {
                _step = 1;
                _stable = 0;
                _hint = 'Blink verified ✅ Ab 1 sec seedha camera me dekhein...';
              });
            } else {
              _sawEyesOpen = true;
              setState(() => _hint = 'Ek baar apni dono aankhein jhapkaayein (Blink Eye)');
            }
          } else if (_sawEyesOpen && lOpen < 0.30 && rOpen < 0.30) {
            _sawEyesClosed = true;
            setState(() => _hint = 'Aankh jhapki ✅ Ab aankhein kholkar seedha dekhein');
          }
        }
      } else {
        if (xAng.abs() <= 10.0 && yAng.abs() <= 10.0 && lOpen > 0.5 && rOpen > 0.5 && ext != null) {
          _stable++;
          setState(() => _hint = 'Capturing Secure Face ($_stable/3)...');
          if (_stable >= 3) {
            _done = true;
            try {
              await _cam?.stopImageStream();
            } catch (_) {}
            if (mounted) {
              Navigator.pop(
                context,
                UserFaceCaptureResult(
                  facePreview: ext.bmpDataUrl,
                  faceSignature: ext.signature,
                  lshBuckets: ext.lshBuckets,
                  livenessMotionScore: double.parse(_motionScore.clamp(0.0, 100.0).toStringAsFixed(1)),
                ),
              );
            }
          }
        } else {
          setState(() => _hint = 'Chehra seedha camera me hold karein...');
        }
      }
    } catch (_) {
    } finally {
      _processing = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF030A17),
      appBar: AppBar(
        backgroundColor: const Color(0xFF071226),
        title: const Text('Withdrawal Face Verification', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
      ),
      body: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFF071226),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: Colors.lightBlueAccent.withValues(alpha: 0.4)),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text('Payout: ₹${widget.payoutAmount}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800)),
                  Text('Wallet Debit (+25% Tax): ₹${widget.totalWalletDebit.toStringAsFixed(2)}',
                      style: const TextStyle(color: Colors.amberAccent, fontWeight: FontWeight.w700, fontSize: 12)),
                ],
              ),
            ),
            const SizedBox(height: 16),
            if (_error != null)
              Expanded(
                child: Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.videocam_off, color: Color(0xFFFB7185), size: 48),
                      const SizedBox(height: 12),
                      Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFFFB7185))),
                      const SizedBox(height: 14),
                      ElevatedButton(onPressed: () => Navigator.pop(context), child: const Text('Back')),
                    ],
                  ),
                ),
              )
            else ...[
              Container(
                width: 260,
                height: 260,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  border: Border.all(color: _step == 1 ? const Color(0xFF34D399) : Colors.lightBlueAccent, width: 4),
                  boxShadow: [BoxShadow(color: (_step == 1 ? const Color(0xFF34D399) : Colors.lightBlueAccent).withValues(alpha: 0.3), blurRadius: 24)],
                ),
                clipBehavior: Clip.antiAlias,
                child: _ready && _cam != null
                    ? FittedBox(
                        fit: BoxFit.cover,
                        child: SizedBox(
                          width: _cam!.value.previewSize?.height ?? 260,
                          height: _cam!.value.previewSize?.width ?? 260,
                          child: CameraPreview(_cam!),
                        ),
                      )
                    : const Center(child: CircularProgressIndicator()),
              ),
              const SizedBox(height: 18),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: const Color(0xFF071226),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: Colors.white24),
                ),
                child: Text(
                  _hint,
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.w700),
                ),
              ),
              const SizedBox(height: 12),
              const Text(
                'Anti-Fraud Shield: Har withdrawal par aapka live face verify hota hai taaki ek vyakti multiple IDs se duplicate withdrawal na kar sake.',
                textAlign: TextAlign.center,
                style: TextStyle(color: Colors.white60, fontSize: 11.5),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
