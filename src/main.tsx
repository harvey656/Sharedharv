import { render } from 'preact';
import { Editor } from './core/editor';
import { App } from './ui/App';
import './ui/styles.css';

const editor = new Editor();
// Handy for debugging and for the automated tests.
(window as unknown as { editor: Editor }).editor = editor;

render(<App editor={editor} />, document.getElementById('app')!);
