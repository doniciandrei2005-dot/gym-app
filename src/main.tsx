import { render } from 'preact';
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

render(<App />, document.getElementById('app')!);
