import './lib/nativeBluetoothShim.ts';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

registerSW({immediate: true});

createRoot(document.getElementById('root')!).render(<App />);

// Android app self-check, written to the device log (helps diagnose native features)
void import('./lib/nativePlugins.ts').then(async ({ isAndroidApp }) => {
  if (!isAndroidApp()) return;
  const { Capacitor } = await import('@capacitor/core');
  const { getBiometricStatus } = await import('./lib/biometricLogin.ts');
  const plugins = ['VelvoraBiometric', 'VelvoraPrinter', 'VelvoraScanner', 'StatusBar'].map(
    (n) => `${n}=${Capacitor.isPluginAvailable(n)}`
  );
  console.log('[VelvoraDiag] plugins', plugins.join(' '));
  console.log('[VelvoraDiag] biometric', JSON.stringify(await getBiometricStatus()));
  console.log('[VelvoraDiag] bluetooth', typeof (navigator as Navigator & { bluetooth?: unknown }).bluetooth);
});
