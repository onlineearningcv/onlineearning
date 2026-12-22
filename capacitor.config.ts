import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'cv.onlineearning.app',
  appName: 'Online Earning',
  webDir: 'dist',
  backgroundColor: '#030a17',
  server: {
    url: 'https://onlineearning.cv',
    cleartext: false,
    allowNavigation: [
      'onlineearning.cv',
      '*.onlineearning.cv',
      '*.firebaseapp.com',
      '*.googleapis.com',
      '*.google.com',
      'accounts.google.com',
      't.me',
    ],
  },
  android: {
    backgroundColor: '#030a17',
    allowMixedContent: false,
  },
};

export default config;
