import './lib/nativeBluetoothShim.ts';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import {isAndroidApp} from './lib/nativePlugins.ts';
import {applyGlassView} from './lib/glassTheme.ts';

applyGlassView();

if (isAndroidApp()) {
  // The Android app already has its screens on the phone. A service worker would keep
  // serving an OLD cached copy after an APK update, so never use one in the app.
  void navigator.serviceWorker?.getRegistrations().then((regs) => {
    regs.forEach((r) => void r.unregister());
  });
} else {
  registerSW({immediate: true});
}

createRoot(document.getElementById('root')!).render(<App />);

// Android app self-check, written to the device log (helps diagnose native features)
void import('./lib/nativePlugins.ts').then(async ({ isAndroidApp }) => {
  if (!isAndroidApp()) return;
  const { Capacitor } = await import('@capacitor/core');
  const { getBiometricStatus } = await import('./lib/biometricLogin.ts');
  const plugins = ['VelvoraBiometric', 'VelvoraPrinter', 'VelvoraScanner', 'VelvoraUpdater', 'StatusBar'].map(
    (n) => `${n}=${Capacitor.isPluginAvailable(n)}`
  );
  console.log('[VelvoraDiag] build', import.meta.env.VITE_APP_BUILD || 'dev');
  console.log('[VelvoraDiag] plugins', plugins.join(' '));
  console.log('[VelvoraDiag] biometric', JSON.stringify(await getBiometricStatus()));
  const { checkForAppUpdate } = await import('./lib/appUpdate.ts');
  console.log('[VelvoraDiag] update', JSON.stringify(await checkForAppUpdate()));
  console.log('[VelvoraDiag] bluetooth', typeof (navigator as Navigator & { bluetooth?: unknown }).bluetooth);
});

// Keep the focused text field visible above the on-screen keyboard (Android app).
// The app area shrinks a moment after the keyboard opens, so re-check on resize too.
function revealFocusedField(): void {
  const el = document.activeElement as HTMLElement | null;
  if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
  const rect = el.getBoundingClientRect();
  if (rect.top < 60 || rect.bottom > window.innerHeight - 20) {
    el.scrollIntoView({ block: 'center' });
  }
}
document.addEventListener('focusin', () => window.setTimeout(revealFocusedField, 350));
window.addEventListener('resize', () => window.setTimeout(revealFocusedField, 50));
