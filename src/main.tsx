import { render } from 'preact';
import { useErrorBoundary } from 'preact/hooks';
import { App } from './app';
import './styles.css';
import { startGuard, type Freeze } from './lib/guard';
import { loadSettings, saveSettings } from './lib/settings';
import { registerSW } from 'virtual:pwa-register';

// New versions install in the background; the app reloads itself once one is ready,
// and checks for one whenever it comes back to the foreground.
const updateSW = registerSW({
  immediate: true,
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void reg.update(); });
  },
});
void updateSW;

// Text size follows the iPhone's Settings > Display > Text Size (Dynamic Type), kept between 15 and 21 px
// so the layout holds. Other browsers keep 16 px.
(function textSize() {
  const probe = document.createElement('span');
  probe.style.font = '-apple-system-body';
  if (!probe.style.font) return;
  document.body.appendChild(probe);
  const px = parseFloat(getComputedStyle(probe).fontSize);
  probe.remove();
  // iOS body text is 17 px at the default size; this app was laid out at 16.
  if (px) document.documentElement.style.fontSize = `${Math.min(21, Math.max(15, Math.round(px * (16 / 17) * 10) / 10))}px`;
})();

// If drawing the app throws, show the error (see the safety net in index.html) instead of a blank screen.
function Root() {
  const [err] = useErrorBoundary((e: Error) => console.error(e));
  if (err) {
    (window as unknown as { __showRescue?: (m: string) => void }).__showRescue?.(`${err.message}\n${(err.stack ?? '').split('\n').slice(0, 4).join('\n')}`);
    return null;
  }
  return <App />;
}

/** Once the app runs well again, the freeze goes to your settings, so its cause can be found. */
function report(f: Freeze) {
  setTimeout(() => { void loadSettings().then((s) => saveSettings({ freezes: [f, ...s.freezes].slice(0, 10) })).catch(() => { /* only a note */ }); }, 15_000);
}

void startGuard().catch(() => null).then((f) => {
  render(<Root />, document.getElementById('app')!);
  if (f) report(f);
});
