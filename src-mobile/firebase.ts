import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

export const MOBILE_FIREBASE_CONFIG = {
  projectId: 'onlineearning-cv',
  appId: '1:261086044613:web:a04b593fdd7b7e1b9eabac',
  apiKey: 'AIzaSyCjqkvKOn4_xMc56wy4OI25Se9iDq4E25g',
  authDomain: 'onlineearning-cv.firebaseapp.com',
  databaseURL: 'https://onlineearning-cv-default-rtdb.asia-southeast1.firebasedatabase.app',
  storageBucket: 'onlineearning-cv.firebasestorage.app',
  messagingSenderId: '261086044613',
  measurementId: 'G-MNX5V3YEJJ',
};

const app = getApps().length ? getApps()[0] : initializeApp(MOBILE_FIREBASE_CONFIG);

export const mobileAuth = getAuth(app);
export const mobileDb = getFirestore(app);
export const MOBILE_RTDB_URL = MOBILE_FIREBASE_CONFIG.databaseURL;
export const APK_DOWNLOAD_URL =
  'https://github.com/onlineearningcv/onlineearning/releases/download/latest-apk/OnlineEarning.apk';
export const MOBILE_APP_VERSION = 'v12.0.0';
