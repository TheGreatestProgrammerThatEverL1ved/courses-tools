import { HeaderMenu } from '../ui/HeaderMenu.tsx';
import { FileControls } from '../persistence/FileControls.tsx';
import { useEffect, useState } from 'react';
import { startReadinessProbe } from '../workers/readiness.ts';
import type { ProbeStatus } from '../workers/readiness.ts';
import type { DocumentStore } from '../state/index.ts';
import { Workspace } from '../ui/panels/Workspace.tsx';
import { ThemeControl } from '../ui/ThemeControl.tsx';
import { PanelNavigation } from '../ui/focus/PanelNavigation.tsx';
import { Icon } from '../ui/Icon.tsx';
import { usePanelFocus } from '../ui/panels/panel-focus.ts';

function ReadinessNotice() {
  const [status, setStatus] = useState<ProbeStatus>({ phase: 'pending' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => startReadinessProbe(setStatus), [attempt]);

  return status.phase === 'error'
    ? <div className="readiness-error">
      <p role="alert">{status.message}</p>
      <button className="button-primary" onClick={() => setAttempt(value => value + 1)}>Повторити</button>
    </div>
    : null;
}

export function App({ store }: { store: DocumentStore }) {
  const panelFocus = usePanelFocus();
  const [playbackSlot, setPlaybackSlot] = useState<HTMLDivElement | null>(null);
  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-brand"><Icon name="brand" /><h1>Neural Network Lab</h1></div>
        <PanelNavigation panelFocus={panelFocus} />
        <div className="header-controls">
          <HeaderMenu label="Налаштування" icon={<Icon name="settings" />}><ThemeControl /></HeaderMenu>
          <FileControls store={store} />
          <div className="playback-slot" ref={setPlaybackSlot} />
        </div>
      </header>
      <ReadinessNotice />
      <Workspace store={store} panelFocus={panelFocus} playbackSlot={playbackSlot} />
    </div>
  );
}
