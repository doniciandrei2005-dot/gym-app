import { render } from 'preact';
import { useErrorBoundary } from 'preact/hooks';
import { App } from './app';
import './styles.css';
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

// If drawing the app throws, show the error (see the safety net in index.html) instead of a blank screen.
function Root() {
  const [err] = useErrorBoundary((e: Error) => console.error(e));
  if (err) {
    (window as unknown as { __showRescue?: (m: string) => void }).__showRescue?.(`${err.message}\n${(err.stack ?? '').split('\n').slice(0, 4).join('\n')}`);
    return null;
  }
  return <App />;
}

render(<Root />, document.getElementById('app')!);
