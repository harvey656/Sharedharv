import { useEffect, useRef, useState } from 'preact/hooks';
import { useEditor } from './hooks';

export function Toast() {
  const ed = useEditor();
  const [msg, setMsg] = useState('');
  const [show, setShow] = useState(false);
  const timer = useRef(0);
  useEffect(() => ed.on('toast', () => {
    setMsg(ed.toastMessage); setShow(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setShow(false), 2800);
  }), [ed]);
  return <div class={`toast ${show ? 'show' : ''}`} role="status" aria-live="polite">{msg}</div>;
}
