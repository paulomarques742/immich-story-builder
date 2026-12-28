import '@fontsource-variable/rethink-sans/index.css';
import './styles/base.css';
import './styles/story.css';
import './styles/themes.css';
import './styles/viewer.css';
import './styles/app.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { watchInstall } from './lib/push.ts';

watchInstall();
createRoot(document.getElementById('root')!).render(<App />);
