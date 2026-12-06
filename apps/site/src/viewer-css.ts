// The viewer's stylesheet, added to pages that mount the viewer outside a Shadow DOM.
import { viewerCss } from '@diagram/embed';

const style = document.createElement('style');
style.textContent = viewerCss();
document.head.append(style);
