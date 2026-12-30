import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';
import 'package:camera/camera.dart';
import 'package:flutter/material.dart';
import 'package:google_mlkit_face_detection/google_mlkit_face_detection.dart';

class BuyerFaceResult {
  final String facePreview;
  final List<double> faceSignature;
  const BuyerFaceResult({required this.facePreview, required this.faceSignature});
}

List<double> _l2Norm(List<double> vec) {
  double sq = 0;
  for (final v in vec) {
    sq += v * v;
  }
  final n = math.sqrt(sq);
  if (n < 1e-8) return List<double>.filled(vec.length, 0);
  return vec.map((v) => double.parse((v / n).toStringAsFixed(4))).toList();
}

class _PackedNv21 {
  final int width;
  final int height;
  final Uint8List nv21Bytes;
  const _PackedNv21(this.width, this.height, this.nv21Bytes);
}

_PackedNv21 _packCamImg(CameraImage image) {
  final w = image.width;
  final h = image.height;
  final nv21 = Uint8List(w * h + (w * h) ~/ 2);
  if (image.planes.length == 1) {
    final src = image.planes[0].bytes;
    nv21.setRange(0, math.min(src.length, nv21.length), src);
    return _PackedNv21(w, h, nv21);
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
  final uStride = uPlane.bytesPerPixel ?? 1;
  final vStride = vPlane.bytesPerPixel ?? 1;
  for (int r = 0; r < h ~/ 2; r++) {
    for (int c = 0; c < w ~/ 2; c++) {
      final vIdx = r * vPlane.bytesPerRow + c * vStride;
      final uIdx = r * uPlane.bytesPerRow + c * uStride;
      nv21[dst++] = vIdx < vPlane.bytes.length ? vPlane.bytes[vIdx] : 128;
      nv21[dst++] = uIdx < uPlane.bytes.length ? uPlane.bytes[uIdx] : 128;
    }
  }
  return _PackedNv21(w, h, nv21);
}

String _encodeBmp24(int width, int height, Uint8List rgb) {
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
  bd.setInt32(22, -height, Endian.little);
  bd.setUint16(26, 1, Endian.little);
  bd.setUint16(28, 24, Endian.little);
  bd.setUint32(34, pixelBytes, Endian.little);
  for (int y = 0; y < height; y++) {
    final dstRow = 54 + y * rowStride;
    final srcRow = y * width * 3;
    for (int x = 0; x < width; x++) {
      out[dstRow + x * 3] = rgb[srcRow + x * 3 + 2];
      out[dstRow + x * 3 + 1] = rgb[srcRow + x * 3 + 1];
      out[dstRow + x * 3 + 2] = rgb[srcRow + x * 3];
    }
  }
  return 'data:image/bmp;base64,${base64Encode(out)}';
}

BuyerFaceResult? _extractBuyerFace(Face face, _PackedNv21 packed, int sensorOrientation, bool isFront) {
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

  (int, int) mapPx(double ux, double uy) {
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

  const pw = 84;
  const ph = 84;
  final rgb = Uint8List(pw * ph * 3);
  final uvBase = w * h;
  for (int r = 0; r < ph; r++) {
    final uy = top + (r / (ph - 1)) * cropSide;
    for (int c = 0; c < pw; c++) {
      final ux = left + (c / (pw - 1)) * cropSide;
      final (px, py) = mapPx(ux, uy);
      final yVal = packed.nv21Bytes[py * w + px].toDouble();
      final uvIdx = uvBase + (py ~/ 2) * w + (px & ~1);
      final vVal = uvIdx < packed.nv21Bytes.length ? packed.nv21Bytes[uvIdx].toDouble() : 128.0;
      final uVal = (uvIdx + 1) < packed.nv21Bytes.length ? packed.nv21Bytes[uvIdx + 1].toDouble() : 128.0;
      final o = (r * pw + c) * 3;
      rgb[o] = (yVal + 1.402 * (vVal - 128.0)).round().clamp(0, 255);
      rgb[o + 1] = (yVal - 0.344136 * (uVal - 128.0) - 0.714136 * (vVal - 128.0)).round().clamp(0, 255);
      rgb[o + 2] = (yVal + 1.772 * (uVal - 128.0)).round().clamp(0, 255);
    }
  }
  final preview = _encodeBmp24(pw, ph, rgb);

  const gw = 48;
  final gray = List<double>.filled(gw * gw, 0);
  double sumL = 0;
  for (int r = 0; r < gw; r++) {
    final uy = top + (r / (gw - 1)) * cropSide;
    for (int c = 0; c < gw; c++) {
      final ux = left + (c / (gw - 1)) * cropSide;
      final (px, py) = mapPx(ux, uy);
      final luma = packed.nv21Bytes[py * w + px].toDouble();
      gray[r * gw + c] = luma;
      sumL += luma;
    }
  }
  final meanL = sumL / (gw * gw);
  if (meanL < 22 || meanL > 246) return null;

  final gradGrid = List<double>.filled(16, 0);
  final lbpGrid = List<double>.filled(64, 0);
  final patchGrid = List<double>.filled(16, 0);
  for (int r = 1; r < gw - 1; r++) {
    final zr = math.min(3, ((r - 1) * 4) ~/ (gw - 2));
    for (int c = 1; c < gw - 1; c++) {
      final zc = math.min(3, ((c - 1) * 4) ~/ (gw - 2));
      final zone = zr * 4 + zc;
      final idx = r * gw + c;
      final center = gray[idx] - meanL;
      gradGrid[zone] += (gray[idx + 1] - gray[idx - 1]).abs() + (gray[(r + 1) * gw + c] - gray[(r - 1) * gw + c]).abs();
      patchGrid[zone] += center;
      int bits = 0;
      const eps = 2.0;
      if (gray[(r - 1) * gw + (c - 1)] - meanL > center + eps) bits++;
      if (gray[(r - 1) * gw + c] - meanL > center + eps) bits++;
      if (gray[(r - 1) * gw + (c + 1)] - meanL > center + eps) bits++;
      if (gray[r * gw + (c + 1)] - meanL > center + eps) bits++;
      if (gray[(r + 1) * gw + (c + 1)] - meanL > center + eps) bits++;
      if (gray[(r + 1) * gw + c] - meanL > center + eps) bits++;
      if (gray[(r + 1) * gw + (c - 1)] - meanL > center + eps) bits++;
      if (gray[r * gw + (c - 1)] - meanL > center + eps) bits++;
      lbpGrid[zone * 4 + math.min(3, (bits / 2.2).floor())] += 1;
    }
  }
  final sig = <double>[..._l2Norm(gradGrid), ..._l2Norm(lbpGrid), ..._l2Norm(patchGrid)];
  return BuyerFaceResult(facePreview: preview, faceSignature: sig);
}

class BuyerFaceCaptureScreen extends StatefulWidget {
  final String buyerEmail;
  final Future<void> Function(BuyerFaceResult result) onCapturedAndSave;
  final VoidCallback onLogout;
  const BuyerFaceCaptureScreen({
    super.key,
    required this.buyerEmail,
    required this.onCapturedAndSave,
    required this.onLogout,
  });

  @override
  State<BuyerFaceCaptureScreen> createState() => _BuyerFaceCaptureScreenState();
}

class _BuyerFaceCaptureScreenState extends State<BuyerFaceCaptureScreen> {
  CameraController? _cam;
  late final FaceDetector _detector;
  bool _ready = false;
  bool _processing = false;
  bool _done = false;
  bool _saving = false;
  bool _sawOpen = false;
  bool _sawClosed = false;
  int _step = 0;
  int _stable = 0;
  String? _error;
  String _hint = 'Step 1: Camera me seedha dekhein aur ek baar Aankh Jhapkaayein (Blink Eye)';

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
        if (mounted) setState(() => _error = 'Phone me camera available nahi hai.');
        return;
      }
      final front = cams.firstWhere((c) => c.lensDirection == CameraLensDirection.front, orElse: () => cams.first);
      final ctrl = CameraController(front, ResolutionPreset.medium, enableAudio: false, imageFormatGroup: ImageFormatGroup.nv21);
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
    if (_processing || _done || _saving || _cam == null) return;
    _processing = true;
    try {
      final packed = _packCamImg(img);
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
          _hint = 'Apna chehra circle ke beech rakhein (achhi roshni me)';
        });
        return;
      }
      if (faces.length > 1) {
        setState(() {
          _stable = 0;
          _hint = 'Camera me sirf EK vyakti ka chehra hona chahiye';
        });
        return;
      }
      final f = faces.first;
      final lOpen = f.leftEyeOpenProbability ?? -1.0;
      final rOpen = f.rightEyeOpenProbability ?? -1.0;
      final xAng = f.headEulerAngleX ?? 0.0;
      final yAng = f.headEulerAngleY ?? 0.0;

      if (_step == 0) {
        if (lOpen >= 0 && rOpen >= 0) {
          if (lOpen > 0.6 && rOpen > 0.6) {
            if (_sawClosed) {
              setState(() {
                _step = 1;
                _stable = 0;
                _hint = 'Blink verified ✅ Ab 1 sec camera me seedha dekhein...';
              });
            } else {
              _sawOpen = true;
              setState(() => _hint = 'Ek baar apni aankh jhapkaayein (Blink Eye)');
            }
          } else if (_sawOpen && lOpen < 0.30 && rOpen < 0.30) {
            _sawClosed = true;
            setState(() => _hint = 'Blink mila ✅ Ab aankhein kholkar camera dekhein');
          }
        }
      } else {
        final ext = _extractBuyerFace(f, packed, sensorDeg, isFront);
        if (xAng.abs() <= 10.0 && yAng.abs() <= 10.0 && lOpen > 0.5 && rOpen > 0.5 && ext != null) {
          _stable++;
          setState(() => _hint = 'Capturing Buyer Face ($_stable/3)...');
          if (_stable >= 3) {
            _done = true;
            setState(() => _saving = true);
            try {
              await _cam?.stopImageStream();
            } catch (_) {}
            try {
              await widget.onCapturedAndSave(ext);
            } catch (e) {
              if (mounted) {
                setState(() {
                  _done = false;
                  _saving = false;
                  _stable = 0;
                  _error = 'Could not save Buyer Face: $e';
                });
              }
            }
          }
        } else {
          setState(() => _hint = 'Chehra seedha hold karein...');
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
      backgroundColor: const Color(0xFF070D1A),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0F172A),
        title: const Text('1-Time Mandatory Face Verify', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
        actions: [
          IconButton(icon: const Icon(Icons.logout, color: Color(0xFFF43F5E)), onPressed: widget.onLogout),
        ],
      ),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          children: [
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFF131C31),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: const Color(0xFF22304D)),
              ),
              child: Row(
                children: [
                  const Icon(Icons.verified_user, color: Color(0xFF10B981)),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      'Buyer Identity Lock (${widget.buyerEmail})\nFirst-time entry ke liye live face capture zaroori hai.',
                      style: const TextStyle(fontSize: 12, color: Colors.white70),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),
            if (_error != null)
              Expanded(
                child: Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.videocam_off, color: Color(0xFFFB7185), size: 52),
                      const SizedBox(height: 12),
                      Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFFFB7185))),
                      const SizedBox(height: 14),
                      ElevatedButton(
                        onPressed: () {
                          setState(() => _error = null);
                          _startCamera();
                        },
                        child: const Text('Retry Camera'),
                      ),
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
                  border: Border.all(color: _step == 1 ? const Color(0xFF10B981) : const Color(0xFF38BDF8), width: 4),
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
              const SizedBox(height: 20),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: const Color(0xFF131C31),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: const Color(0xFF22304D)),
                ),
                child: _saving
                    ? const Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)),
                          SizedBox(width: 10),
                          Text('Saving Buyer Face Lock...', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
                        ],
                      )
                    : Text(_hint, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontSize: 13.5, fontWeight: FontWeight.w700)),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
