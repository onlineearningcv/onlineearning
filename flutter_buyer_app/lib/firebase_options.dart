import 'package:firebase_core/firebase_core.dart' show FirebaseOptions;

class BuyerFirebaseOptions {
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

  static const String buyerApkDownloadUrl =
      'https://github.com/onlineearningcv/onlineearning/releases/download/latest-buyer-apk/OnlineEarningBuyer_v2.0.2.apk';

  static const String trustedReleasePrefix =
      'https://github.com/onlineearningcv/onlineearning/releases/';

  static const String expectedPackage = 'cv.onlineearning.buyer';
  static const String appVersion = 'v2.0.2';
  static const int versionEpoch = 13;
}
