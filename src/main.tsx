import { render } from 'preact';
import { Editor } from './core/editor';
import { App } from './ui/App';
import './ui/styles.css';

const editor = new Editor();
// Handy for debugging and for the automated tests.
(window as unknown as { editor: Editor }).editor = editor;

const root = document.getElementById('app')!;
// index.html ships a plain-text fallback (and inline padding) inside #app for when the source file is opened directly.
// Preact appends to existing children, so clear it or it shows under the real UI and insets the whole app.
root.removeAttribute('style');
root.textContent = '';
render(<App editor={editor} />, root);
