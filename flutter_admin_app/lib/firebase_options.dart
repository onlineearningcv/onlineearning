import 'package:firebase_core/firebase_core.dart' show FirebaseOptions;

class AdminFirebaseOptions {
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

  static const String adminApkDownloadUrl =
      'https://github.com/onlineearningcv/onlineearning/releases/download/latest-admin-apk/OnlineEarningAdmin_v2.0.3.apk';

  static const String trustedReleasePrefix =
      'https://github.com/onlineearningcv/onlineearning/releases/';

  static const String adminEmail = 'sunnyroy121521@gmail.com';
  static const String expectedPackage = 'cv.onlineearning.admin';
  static const String appVersion = 'v2.0.3';
}
