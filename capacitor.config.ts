import type { CapacitorConfig } from '@capacitor/cli';

// The iOS app wraps the built game (dist/) — it runs offline from files inside the app; only online play and
// ranks use the network. appId must match the App ID registered in the Apple Developer account (change it here
// before registering, then `npx cap sync`).
const config: CapacitorConfig = {
  appId: 'com.breaklinegame.app',
  appName: 'Breakline',
  webDir: 'dist',
  backgroundColor: '#0b0d12',
  ios: {
    contentInset: 'never',
    scrollEnabled: false,
    allowsLinkPreview: false,
  },
};

export default config;
