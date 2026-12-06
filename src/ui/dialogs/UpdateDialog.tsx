import { useEffect, useState } from 'preact/hooks';
import { Check, Modal } from '../controls';
import { useEditor } from '../hooks';
import { uiStore } from '../ui-store';
import { updateStore } from '../updates';
import { saveProject } from '../actions';
import { isNative } from '../../io/platform';
import { APP_VERSION, checkApk, downloadApk, installApk, type ApkRelease } from '../../io/apk-update';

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

  if (isNative()) return <NativeUpdate />;
  if (!u || !s) {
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
            {blocked && <p class="dim">You have unsaved changes. Save them, or install without saving; a restart recovers the open map when it can.</p>}
            {asked && !blocked && <p class="dim">Restarting…</p>}
          </>
        );
        footer = (
          <>
            <button class="btn" onClick={close}>Install when I quit</button>
            {blocked
              ? <><button class="btn" onClick={async () => { setAsked(true); await u.install(true); }}>Install without saving</button><button class="btn primary" onClick={async () => { if (await saveProject(ed, false)) { setAsked(true); await u.install(); } }}>Save and restart</button></>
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

type Phase = 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error';

/** Android: check GitHub Releases, download the APK and hand it to the system installer. */
function NativeUpdate() {
  const ed = useEditor();
  const [phase, setPhase] = useState<Phase>('checking');
  const [rel, setRel] = useState<ApkRelease | null>(null);
  const [pct, setPct] = useState(0);
  const [err, setErr] = useState('');
  const close = () => uiStore.close();
  const check = async () => {
    setPhase('checking');
    try { const r = await checkApk(); setRel(r); setPhase(r ? 'available' : 'none'); } catch (e) { setErr(e instanceof Error ? e.message : 'The update check failed.'); setPhase('error'); }
  };
  useEffect(() => { void check(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const get = async () => {
    if (!rel) return;
    setPhase('downloading'); setPct(0);
    try { await downloadApk(rel.url, setPct); setPhase('ready'); } catch (e) { setErr(e instanceof Error ? e.message : 'The download failed.'); setPhase('error'); }
  };
  const install = async (skipSave = false) => {
    if (ed.dirty && !skipSave && !(await saveProject(ed, false))) return;
    try { await installApk(); } catch (e) { setErr(String(e).includes('permission') ? 'Allow Dungeon Studio Pro to install apps in the settings screen that just opened, then come back and tap Install again.' : 'Could not start the installer.'); setPhase('error'); }
  };
  const head = <p class="dim">Installed version {APP_VERSION}</p>;
  let body, footer;
  switch (phase) {
    case 'checking': body = <>{head}<p>Checking for updates…</p></>; footer = <button class="btn" onClick={close}>Close</button>; break;
    case 'none': body = <>{head}<p><b>You are up to date.</b></p></>; footer = <><button class="btn" onClick={() => void check()}>Check again</button><button class="btn primary" onClick={close}>Close</button></>; break;
    case 'available': body = <>{head}<p><b>Version {rel!.version} is available.</b></p>{rel!.notes && <pre class="notes">{rel!.notes}</pre>}</>; footer = <><button class="btn" onClick={close}>Later</button><button class="btn primary" onClick={() => void get()}>Download</button></>; break;
    case 'downloading': body = <>{head}<p>Downloading version {rel!.version}… {pct}%</p><div class="progress"><div style={{ width: `${pct}%` }} /></div></>; footer = <button class="btn" onClick={close}>Hide</button>; break;
    case 'ready': body = <>{head}<p><b>Version {rel!.version} is ready.</b> Your projects stay.</p>{ed.dirty && <p class="dim">You have unsaved changes.</p>}</>; footer = <><button class="btn" onClick={close}>Later</button>{ed.dirty && <button class="btn" onClick={() => void install(true)}>Install without saving</button>}<button class="btn primary" onClick={() => void install()}>{ed.dirty ? 'Save and install' : 'Install'}</button></>; break;
    default: body = <>{head}<p class="bad-text">{err}</p></>; footer = <><button class="btn" onClick={() => rel && phase === 'error' && err.startsWith('Allow') ? void install() : void check()}>Try again</button><button class="btn primary" onClick={close}>Close</button></>;
  }
  return <Modal title="Software Update" width={480} onClose={close} footer={footer}>{body}</Modal>;
}
