import './switch.css';
import { createToggle } from './command.ts';

export function attachEnhanced(root: HTMLElement, wsUrl: string, host: HTMLElement = root) {
  const control = document.createElement('div');
  control.id = 'enhanced-control';
  const button = document.createElement('button');
  button.id = 'enhanced-toggle';
  button.type = 'button';
  button.setAttribute('role', 'switch');
  const label = document.createElement('span');
  label.id = 'enhanced-label';
  label.setAttribute('role', 'status');
  control.append(button, label);
  host.append(control);

  const mode = createToggle(wsUrl, state => {
    control.dataset.state = state.status;
    button.disabled = state.busy || state.status === 'unavailable';
    button.setAttribute('aria-busy', String(state.busy));
    button.setAttribute('aria-checked', String(state.checked));
    button.setAttribute('aria-label', 'ADMIN ETW ' + state.label);
    button.title = state.title;
    label.textContent = state.label;
  });
  button.addEventListener('click', mode.toggle);
  return {
    update: mode.update,
    dispose() {
      button.removeEventListener('click', mode.toggle);
      mode.dispose();
      control.remove();
    },
  };
}
