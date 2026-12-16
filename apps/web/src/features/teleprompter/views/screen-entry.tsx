import '@fontsource-variable/inter';
import '../../../index.css';
import { render } from 'solid-js/web';
import { ScreenView } from './screen-view';

const root = document.getElementById('root');
if (root) render(() => <ScreenView />, root);
