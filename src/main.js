// Entry point
import { initUiState } from './app/actions.js';
import { saveS } from './core/storage.js';
import { html, render } from './lib/preact.js';
import { initWeather } from './services/weather.js';
import { ST } from './state/store.js';
import { App, loadStoredState } from './ui/app.js';
import { MODE, initResponseState } from './ui/feedback.js';
import { initHaptics } from './ui/haptics.js';
import { applyStoredDefaults } from './ui/states.js';
import { App10, initV10 } from './v10/app.js';
import { App7, initV7 } from './v7/app.js';

initUiState();
initResponseState();
loadStoredState();
applyStoredDefaults();
initHaptics();
initWeather();

// migration: earlier builds faked Apple Health outside the sample
if (ST && !ST.demo && ST.health) {
  ST.health = false;
  if (ST.cycle === 'health') ST.cycle = 'manual';
  saveS(ST);
}
if (MODE === '10') {
  initV10();
  render(html`<${App10} />`, document.getElementById('app'));
} else if (MODE === '7') {
  initV7();
  render(html`<${App7} />`, document.getElementById('app'));
} else {
  render(html`<${App} />`, document.getElementById('app'));
}
