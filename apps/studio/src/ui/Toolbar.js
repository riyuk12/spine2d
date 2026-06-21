import { EventBus } from '../utils/EventBus.js';

export class Toolbar {
  constructor() {
    this._modeButtons = document.querySelectorAll('.tab-btn');
    this._toolContainer = document.getElementById('tool-buttons');

    this._modeButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        EventBus.emit('mode:switch', btn.dataset.mode);
      });
    });

    EventBus.on('toolChanged', (tool) => this._setActiveTool(tool));
  }

  setActiveMode(mode) {
    this._modeButtons.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });
  }

  setTools(buttons) {
    this._toolContainer.innerHTML = '';
    for (const { id, label } of buttons) {
      const btn = document.createElement('button');
      btn.className = 'tool-btn';
      btn.dataset.tool = id;
      btn.textContent = label;
      btn.addEventListener('click', () => EventBus.emit('tool:select', id));
      this._toolContainer.appendChild(btn);
    }
  }

  _setActiveTool(tool) {
    this._toolContainer.querySelectorAll('.tool-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tool === tool);
    });
  }
}
