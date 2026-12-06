import { useEffect, useState } from 'preact/hooks';
import { Check, Modal } from '../controls';
import { useEditor } from '../hooks';
import { uiStore } from '../ui-store';
import { updateStore } from '../updates';
import { saveProject } from '../actions';
import { isNative } from '../../io/platform';

export function UpdateDialog() {
  const ed = useEditor();
  const [, bump] = useState(0);
  useEffect(() => updateStore.subscribe(() => bump((n) => n + 1)), []);
  const u = window.dsp?.updater;
  const s = updateStore.state;
  const [asked, setAsked] = useState(false);

  // Opening the dialog by hand runs a check, unless one already found something.
  useEffect(() => { if (u && (!s || ['idle', 'none', 'error', 'unavailable'].includes(s.status))) void u.check(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => uiStore.close();
  let body, footer;

  if (isNative()) {
    body = <p>New Android versions are posted on GitHub Releases. Download the latest APK there and open it to update; your projects stay.</p>;
    footer = <><button class="btn" onClick={close}>Close</button><button class="btn primary" onClick={() => { window.open('https://github.com/harvey656/Sharedharv/releases/latest', '_blank'); }}>Open releases</button></>;
  } else if (!u || !s) {
    body = <p>This is the web version. It is always current: reload the page to pick up a new build. Installed desktop apps update from here.</p>;
    footer = <button class="btn primary" onClick={close}>Close</button>;
  } else {
    const head = <p class="dim">Installed version {s.current}</p>;
    switch (s.status) {
      case 'checking': case 'idle':
        body = <>{head}<p>Checking for updates…</p></>;
        footer = <button class="btn" onClick={close}>Close</button>;
        break;
      case 'none':
        body = <>{head}<p><b>You are up to date.</b></p></>;
        footer = <><button class="btn" onClick={() => void u.check()}>Check again</button><button class="btn primary" onClick={close}>Close</button></>;
        break;
      case 'unavailable':
        body = <>{head}<p>Updates are only checked in the installed app. This is a development run.</p></>;
        footer = <button class="btn primary" onClick={close}>Close</button>;
        break;
      case 'error':
        body = <>{head}<p class="bad-text">{s.error || 'The update check failed.'}</p></>;
        footer = <><button class="btn" onClick={() => void u.openPage()}>Open releases page</button><button class="btn primary" onClick={() => void u.check()}>Try again</button></>;
        break;
      case 'available':
        body = (
          <>
            {head}
            <p><b>Version {s.version} is available.</b></p>
            {s.notes && <pre class="notes">{s.notes}</pre>}
            {!s.canAuto && <p class="dim">{s.platform === 'darwin' ? 'On macOS the new version is downloaded and installed by hand.' : 'This copy cannot replace itself (portable or package install), so the download page opens.'}</p>}
          </>
        );
        footer = <><button class="btn" onClick={close}>Later</button><button class="btn primary" onClick={() => { void u.download(); if (!s.canAuto) close(); }}>{s.canAuto ? 'Download update' : 'Open download page'}</button></>;
        break;
      case 'downloading':
        body = <>{head}<p>Downloading version {s.version}… {s.percent}%</p><div class="progress"><div style={{ width: `${s.percent}%` }} /></div></>;
        footer = <button class="btn" onClick={close}>Hide</button>;
        break;
      case 'ready': {
        const blocked = ed.dirty;
        body = (
          <>
            {head}
            <p><b>Version {s.version} is ready to install.</b> The app will restart.</p>
            {blocked && <p class="bad-text">You have unsaved changes. Save the project first, then install.</p>}
            {asked && !blocked && <p class="dim">Restarting…</p>}
          </>
        );
        footer = (
          <>
            <button class="btn" onClick={close}>Install when I quit</button>
            {blocked
              ? <button class="btn primary" onClick={async () => { if (await saveProject(ed, false)) { setAsked(true); await u.install(); } }}>Save and restart</button>
              : <button class="btn primary" onClick={async () => { setAsked(true); await u.install(); }}>Restart and install</button>}
          </>
        );
        break;
      }
    }
    if (s.status !== 'unavailable') body = <>{body}<Check checked={s.auto} onChange={(v) => void u.setAuto(v)} label="Check for updates automatically" /></>;
  }

  return <Modal title="Software Update" width={480} onClose={close} footer={footer}>{body}</Modal>;
}
