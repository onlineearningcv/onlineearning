import 'package:firebase_core/firebase_core.dart' show FirebaseOptions;

/// Direct Firebase configuration for project: onlineearning-cv
/// Connects directly to Firebase Auth & Cloud Firestore — ZERO WebView or website dependency.
class OnlineEarningFirebaseOptions {
  static const FirebaseOptions android = FirebaseOptions(
    apiKey: 'AIzaSyCjqkvKOn4_xMc56wy4OI25Se9iDq4E25g',
    appId: '1:261086044613:web:a04b593fdd7b7e1b9eabac',
    messagingSenderId: '261086044613',
    projectId: 'onlineearning-cv',
    databaseURL: 'https://onlineearning-cv-default-rtdb.asia-southeast1.firebasedatabase.app',
    storageBucket: 'onlineearning-cv.firebasestorage.app',
  );

  static const String rtdbBaseUrl =
      'https://onlineearning-cv-default-rtdb.asia-southeast1.firebasedatabase.app';

  static const String apkDownloadUrl =
      'https://github.com/onlineearningcv/onlineearning/releases/download/latest-apk/OnlineEarning_v1.1.3.apk';

  static const String appVersionLabel = 'v1.1.3';
}
