import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './ui/styles.css';
import { initDb } from './core/db';
import { loadSettings } from './core/settings';
import { native } from './platform/native';
import { App } from './App';

async function boot() {
  const root = createRoot(document.getElementById('root')!);
  try {
    // The database key lives in the OS vault; without it nothing sensitive can be read.
    const key = await native().dataKey();
    await initDb(key);
    const s = await loadSettings();
    document.documentElement.dataset.theme = s.theme;
    document.documentElement.lang = s.lang;
    root.render(<App />);
  } catch (e) {
    root.render(
      <div style={{ padding: 24, fontFamily: 'system-ui', color: '#e6e8eb', background: '#0e1013', height: '100%' }}>
        <h2>Persona Lab could not start</h2>
        <p>The secure storage could not be opened. / Güvenli depolama açılamadı.</p>
        <pre style={{ whiteSpace: 'pre-wrap', color: '#ef6f6f' }}>{String((e as Error)?.message ?? e)}</pre>
      </div>
    );
  }
}

void boot();
