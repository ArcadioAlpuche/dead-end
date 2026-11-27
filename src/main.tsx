import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { lobbyPreviewMode } from './game/lobbyPreviewMode.ts';
import { LobbyPreviewApp } from './LobbyPreviewApp.tsx';
import { characterPreviewMode } from './game/characterPreviewMode.ts';
import { CharacterPreviewApp } from './CharacterPreviewApp.tsx';
import { AiNpcPreviewApp } from './dev/AiNpcPreviewApp.tsx';

const aiNpcPreview = import.meta.env.DEV && new URLSearchParams(window.location.search).get('aiNpcPreview') === '1';
const npcLab = import.meta.env.DEV && new URLSearchParams(window.location.search).get('npcLab') === '1';
const NpcLabApp = import.meta.env.DEV
    ? React.lazy(() => import('./dev/NpcLabApp.tsx').then(module => ({ default: module.NpcLabApp })))
    : null;

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        {npcLab && NpcLabApp ? <React.Suspense fallback={<p>Opening NPC Lab…</p>}><NpcLabApp /></React.Suspense>
            : aiNpcPreview ? <AiNpcPreviewApp /> : lobbyPreviewMode ? <LobbyPreviewApp />
                : characterPreviewMode ? <CharacterPreviewApp /> : <App />}
    </React.StrictMode>,
)
