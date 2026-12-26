import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'ug.quarterguard.zamu',
  appName: 'Zamu',
  webDir: 'dist',
  android: {
    androidScheme: 'https'
  }
};

export default config;
