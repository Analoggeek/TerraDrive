import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.terradrive.mobile',
  appName: 'TerraDrive',
  webDir: 'dist',
  android: {
    backgroundColor: '#101613',
    allowMixedContent: false,
  },
};

export default config;
