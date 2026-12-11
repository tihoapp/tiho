// v10: the same daily check-in and free input line as v7, on the v7 data model, with a new shell.
// One system of pill buttons, white cards with depth, one question per screen,
// a simple screen for hard days (voice only), and icons instead of text characters.
import { mealByTime, mealName } from '../core/catalog.js';
import { weatherOn } from '../core/context.js';
import { addD, dk, fDM, fHdr, fT, fromDk, now, todayK } from '../core/dates.js';
import { entrySub as entrySubCore, entryTitle, onDay } from '../core/entries.js';
import { analyze } from '../core/lexicon.js';
import { defaults, saveS, uid } from '../core/storage.js';
import { L as baseL, NBSP, lc, plRu, qt } from '../core/text.js';
import { html, useEffect, useRef, useState } from '../lib/preact.js';
import { fetchWx } from '../services/weather.js';
import { LANG, ST, setLANG, setST } from '../state/store.js';
import { Mascot } from '../ui/components.js';
import { haptic } from '../ui/haptics.js';
import {
  BAD_DAY,
  CATALOG,
  FEEL,
  LEVEL,
  MAX_MY,
  OWN_CAUSE,
  PERIODS,
  V,
  addCustom,
  addMed,
  checkSentence,
  coincidences7,
  copyYesterday,
  day,
  dayRec,
  enterSample,
  feelName,
  isChecked,
  leaveSample,
  levelName,
  medList,
  myList,
  myName,
  nDays,
  startWorse,
  steps,
  summary7,
  summaryHtml7,
  summaryText7,
  worseDay,
} from '../v7/model.js';
import { Icon } from './icons.js';

const EN_SHORT = new Set('a an the to of in on at for and or is as by it'.split(' '));
/** Same as L, and in English it also keeps articles and short prepositions with the next word. */
const L = (ru, en) => {
  const t = baseL(ru, en);
  if (LANG !== 'en' || typeof t !== 'string' || t.indexOf(' ') < 0) return t;
  const w = t.split(' ');
  let o = '';
  for (let i = 0; i < w.length; i++) {
    o += w[i];
    if (i < w.length - 1) o += EN_SHORT.has(w[i].toLowerCase().replace(/^[(“]+/, '')) ? NBSP : ' ';
  }
  return o;
};

// ---- view state (not stored) ----
const U = {
  tab: 'today',
  page: null,
  arg: null,
  flow: null, // { k: day key, i: step index, short, hard, busy }
  card: null, // an inline card on today: { type, ... }
  sheet: null, // a sheet over the screen: { type, ... }
  toast: null,
  moment: false,
  rec: null,
  simple: { st: 'ready' },
  coinN: 14,
  docN: 14,
  ob: 'welcome',
  focus: null,
  setText: null,
};
let RERENDER = () => {};
const rr = () => RERENDER();
const save = () => saveS(ST);
let TT = null;
let ST2 = null;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Keeps short prepositions with the next word in text put together from parts (names, times, counts). */
const nbs = s => (typeof s === 'string' ? L(s, s) : s);

/** Announce to screen readers through the polite live region. */
function announce(text) {
  const el = document.getElementById('v10-live');
  if (!el) return;
  el.textContent = '';
  setTimeout(() => (el.textContent = text), 30);
}
function toast(t) {
  U.toast = Object.assign({ id: uid() }, t);
  haptic(t.warn ? 'warn' : 'save');
  announce(t.title + (t.sub ? '. ' + t.sub : ''));
  clearTimeout(TT);
  TT = setTimeout(hideToast, 8000);
  rr();
}
function hideToast() {
  const t = U.toast;
  if (!t || t.out) return;
  t.out = true;
  rr();
  setTimeout(
    () => {
      if (U.toast === t) {
        U.toast = null;
        rr();
      }
    },
    calm() ? 0 : 240,
  );
}
function holdToast() {
  clearTimeout(TT);
}
/** The simple screen shows a result in place; every other screen uses the notification. */
const simpleOn = () => {
  const v = V();
  return !!(v.onboarded && v.simple && !U.flow && !U.page && U.tab === 'today' && !askMorning());
};
function say(o) {
  if (!simpleOn()) return toast(o);
  U.simple = Object.assign({ st: 'saved' }, o);
  haptic('save');
  announce(o.title + (o.sub ? '. ' + o.sub : ''));
  clearTimeout(ST2);
  ST2 = setTimeout(() => {
    if (U.simple.st === 'saved') {
      U.simple = { st: 'ready' };
      rr();
    }
  }, 9000);
  rr();
}
function go(tab) {
  if (tab !== U.tab) U.toast = null;
  U.tab = tab;
  U.page = null;
  U.focus = 'h1';
  rr();
}
function open(page, arg) {
  U.page = page;
  U.arg = arg || null;
  U.focus = 'h1';
  rr();
}
const PARENT = { 'set-sym': 'settings', 'set-med': 'settings', 'set-input': 'settings' };
function back() {
  if (U.page === 'own') U.page = U.arg && U.arg.from ? U.arg.from : null;
  else if (U.page === 'med') U.page = U.arg && U.arg.from ? U.arg.from : null;
  else U.page = PARENT[U.page] || null;
  U.arg = null;
  U.focus = 'h1';
  rr();
}
function setSimple(on) {
  const v = V();
  v.simple = on;
  v.simpleDay = on ? todayK() : null;
  // switched by hand: the app no longer turns it off by itself, and the tip is not needed
  v.simpleAuto = null;
  v.dismiss.coach2 = 1;
  U.simple = { st: 'ready' };
  save();
  announce(
    on ? L('простой экран включен', 'simple screen is on') : L('обычный экран', 'regular screen'),
  );
  rr();
}
/** The morning after a simple-screen day: ask once whether to keep it. */
function askMorning() {
  const v = V();
  return !!(v.simple && v.simpleDay && v.simpleDay !== todayK() && !v.dismiss['sm' + todayK()]);
}

// ---- small building blocks ----
/** One button system: pri (one per screen), ton, dan, done; sm is the 48px size used inside cards. */
const Btn = (kind, onClick, label, o = {}) =>
  html`<button type="button" class=${'v10b v10-btn ' + kind} onClick=${onClick} ...${o.attrs || {}}>
    ${o.icon ? html`<${Icon} name=${o.icon} size=${20} />` : null}<span>${nbs(label)}</span>
  </button>`;
const IconBtn = (kind, icon, label, onClick, o = {}) =>
  html`<button
    type="button"
    class=${'v10b v10-ib ' + kind}
    aria-label=${label}
    onClick=${onClick}
    ...${o.attrs || {}}
  >
    <${Icon} name=${icon} />
  </button>`;
const Gear = () => IconBtn('ton', 'gear', L('Настройки', 'Settings'), () => open('settings'));

function Head({ title, sub, inner, right }) {
  return html`<header class=${'v10-head' + (inner ? ' in' : '')}>
    ${inner ? IconBtn('ton', 'back', L('Назад', 'Back'), back) : null}
    <div class="v10-grow">
      <h1 class="v10-title" tabindex="-1">${nbs(title)}</h1>
      ${sub ? html`<p class="v10-label">${nbs(sub)}</p>` : null}
    </div>
    ${right || null}
  </header>`;
}
function Opt({ label, sub, on, pick }) {
  return html`<button
    type="button"
    class=${'v10b v10-opt' + (sub ? ' two' : '') + (on ? ' on' : '')}
    aria-pressed=${on ? 'true' : 'false'}
    onClick=${pick}
  >
    <span class="v10-grow"
      >${
        sub
          ? html`<span class="v10-strong">${nbs(label)}</span
              ><span class="v10-label">${nbs(sub)}</span>`
          : nbs(label)
      }</span
    >${on ? html`<${Icon} name="check" />` : null}
  </button>`;
}
function Chip({ label, on, dim, pick }) {
  return html`<button
    type="button"
    class=${'v10b v10-chip' + (on ? ' on' : '') + (dim ? ' dim' : '')}
    aria-pressed=${on ? 'true' : 'false'}
    onClick=${pick}
  >
    ${on ? html`<${Icon} name="check" size=${20} />` : null}<span>${label}</span>
  </button>`;
}
function Seg({ label, items, val, set }) {
  return html`<div class="v10-seg" role="group" aria-label=${label}>
    ${items.map(
      ([v, t]) =>
        html`<button
          type="button"
          class=${'v10b v10-segb' + (v === val ? ' on' : '')}
          aria-pressed=${v === val ? 'true' : 'false'}
          onClick=${() => set(v)}
        >
          ${t}
        </button>`,
    )}
  </div>`;
}
function SwitchRow({ label, sub, on, set }) {
  return html`<button
    type="button"
    class=${'v10b v10-row v10-swrow' + (on ? ' on' : '')}
    role="switch"
    aria-checked=${on ? 'true' : 'false'}
    onClick=${() => set(!on)}
  >
    <span class="v10-grow"
      ><span class="v10-strong">${nbs(label)}</span>${
        sub ? html`<span class="v10-label">${nbs(sub)}</span>` : null
      }</span
    >
    <span class="v10-sw" aria-hidden="true"><span></span></span>
  </button>`;
}
function NavRow({ label, sub, go: fn }) {
  return html`<button type="button" class="v10b v10-row v10-nav" onClick=${fn}>
    <span class="v10-grow"
      ><span class="v10-strong">${nbs(label)}</span>${
        sub ? html`<span class="v10-label">${nbs(sub)}</span>` : null
      }</span
    >
    <${Icon} name="next" />
  </button>`;
}
function Fact({ label, value, part, tone }) {
  return html`<div class="v10-fact">
    <div class="v10-fact-row"><span>${nbs(label)}</span><strong>${nbs(value)}</strong></div>
    ${
      typeof part === 'number'
        ? html`<div class=${'v10-bar' + (tone ? ' ' + tone : '')} aria-hidden="true">
            <span style=${'width:' + Math.round(Math.max(0, Math.min(1, part)) * 100) + '%'}></span>
          </div>`
        : null
    }
  </div>`;
}
function Banner({ tone, title, sub, ai }) {
  return html`<div class=${'v10-banner ' + (tone || 'neutral')} role="status">
    <strong>${nbs(title)}</strong>
    ${sub ? html`<span>${nbs(sub)}</span>` : null} ${ai ? html`<span>${AI_NOTE()}</span>` : null}
  </div>`;
}
const AI_NOTE = () => L('прочитано ИИ, проверьте', 'read by AI, please check');
function Progress({ n, of }) {
  const segs = [];
  for (let i = 0; i < of; i++) segs.push(html`<span class=${i < n ? 'on' : ''}></span>`);
  return html`<div class="v10-prog" aria-hidden="true">${segs}</div>`;
}
/** Top bar of a step screen: back, segments, "2 of 5", close. */
function StepBar({ n, of, onBack, onClose, closeLabel }) {
  return html`<div class="v10-stepbar">
    ${onBack ? IconBtn('ton', 'back', L('Назад', 'Back'), onBack) : null}
    <${Progress} n=${n} of=${of} />
    <span class="v10-label" aria-live="polite">${L(n + ' из ' + of, n + ' of ' + of)}</span>
    ${
      onClose
        ? IconBtn('ton', 'close', closeLabel || L('Отметить позже', 'Check in later'), onClose)
        : null
    }
  </div>`;
}

// ---- the daily check-in: one question per screen ----
function startFlow(k, short) {
  U.flow = { k, i: 0, short: !!short };
  U.card = null;
  U.focus = 'q';
  rr();
}
function finishFlow() {
  const f = U.flow;
  const r = dayRec(f.k);
  r.done = true;
  r.at = r.at || Date.now();
  U.flow = null;
  save();
  U.moment = true;
  haptic('save');
  announce(
    L(
      'отметка готова. ее можно изменить в карточке дня',
      'check-in is done. you can change it on the day card',
    ),
  );
  setTimeout(() => {
    U.moment = false;
    U.focus = 'h1';
    rr();
  }, 900);
  rr();
}
function advance() {
  const f = U.flow;
  if (!f) return;
  f.busy = false;
  f.i++;
  if (f.short || f.i >= steps10(f.k).length) return finishFlow();
  save();
  U.focus = 'q';
  rr();
}
/** The choice fills and shows its check first, then the next question comes. */
function pickThen(fn) {
  const f = U.flow;
  if (!f || f.busy) return;
  f.busy = true;
  save();
  rr();
  setTimeout(fn, calm() ? 0 : 350);
}
function setFeel(v) {
  const f = U.flow;
  if (!f || f.busy) return;
  const r = dayRec(f.k);
  r.feel = v;
  r.at = Date.now();
  const today = f.k === todayK();
  if (v === 1) {
    if (today) {
      const s = V();
      // kept so that "back" on the next screen puts everything as it was
      f.before = {
        simple: s.simple,
        simpleDay: s.simpleDay,
        simpleAuto: s.simpleAuto,
        worse: ST.worse,
      };
      startWorse(f.k);
      // the hardest answer switches the simple screen on by itself; the switch below turns it off
      if (!s.simple) s.simpleAuto = todayK();
      s.simple = true;
      s.simpleDay = todayK();
    }
    pickThen(() => {
      U.flow = { k: f.k, i: 0, short: true, hard: true, before: f.before };
      U.focus = 'q';
      announce(L('записала: тяжело', 'saved: very hard'));
      rr();
    });
    return;
  }
  if (v === 2 && today) startWorse(f.k);
  if (v >= 3 && today) calmDay();
  pickThen(advance);
}
/** The last hard day before today ends the hard period; days without a check-in don't stretch it. */
function endWorse10() {
  const w = ST.worse;
  let end = w.start;
  for (let d = addD(fromDk(todayK()), -1); dk(d) > w.start; d = addD(d, -1)) {
    const r = day(dk(d));
    if (r && r.feel && r.feel <= 2) {
      end = dk(d);
      break;
    }
  }
  ST.worseHist = ST.worseHist || [];
  ST.worseHist.push({ start: w.start, end });
  ST.worse = null;
}
/** A usual or better day: a hard period that began today is dropped, an older one ends. */
function calmDay() {
  const v = V();
  if (ST.worse) {
    if (ST.worse.start === todayK()) ST.worse = null;
    else endWorse10();
  }
  // the simple screen goes off only if the app turned it on today
  if (v.simple && v.simpleAuto === todayK()) {
    v.simple = false;
    v.simpleDay = null;
    v.simpleAuto = null;
    U.simple = { st: 'ready' };
  }
}
function leaveFlow() {
  const f = U.flow;
  U.flow = null;
  if (!day(f.k) || !day(f.k).feel) delete V().daily[f.k];
  save();
  U.focus = 'h1';
  rr();
}

function CheckIn() {
  const f = U.flow;
  const r = dayRec(f.k);
  const st = steps10(f.k);
  const today = f.k === todayK();
  const qRef = useRef(null);
  useEffect(() => {
    if (U.focus === 'q' && qRef.current) {
      qRef.current.focus();
      U.focus = null;
    }
  });
  const Q = q => html`<h1 id="v10-q" class="v10-display" tabindex="-1" ref=${qRef}>${nbs(q)}</h1>`;
  if (f.hard) {
    return html`<${StepBar}
        n=${2}
        of=${2}
        onBack=${() => {
          const b = f.before;
          if (b) {
            const s = V();
            s.simple = b.simple;
            s.simpleDay = b.simpleDay;
            s.simpleAuto = b.simpleAuto;
            ST.worse = b.worse || null;
            save();
          }
          U.flow = { k: f.k, i: 0, short: false };
          U.focus = 'q';
          rr();
        }}
        onClose=${finishFlow}
        closeLabel=${L('Закончить', 'Finish')}
      />
      <div class="v10-stack">
        <${Banner}
          tone="warm"
          title=${L('тяжело, день ', 'very hard, day ') + Math.max(1, worseDay())}
          sub=${L('попадет в сводку к врачу', 'it goes into the doctor summary')}
        />
        ${Q(L('что сильнее всего?', 'what is strongest?'))}
        <div class="v10-opts" role="group" aria-labelledby="v10-q">
          ${myList().map(
            k =>
              html`<${Opt}
                label=${myName(k)}
                on=${r.sym[k] === 3}
                pick=${() => {
                  if (f.busy) return;
                  r.sym[k] = 3;
                  pickThen(advance);
                }}
              />`,
          )}
        </div>
        ${Btn('ton', () => !f.busy && advance(), L('ничего не отмечать', 'don’t mark anything'))}
        ${
          today
            ? html`<section class="v10-card tight">
                <${SwitchRow}
                  label=${L('простой экран', 'simple screen')}
                  sub=${L('сегодня только один вопрос', 'just one question today')}
                  on=${V().simple}
                  set=${setSimple}
                />
              </section>`
            : null
        }
      </div>`;
  }
  const s = st[f.i];
  let q, body, extra;
  if (s.type === 'feel') {
    q = today
      ? L('как вы сегодня?', 'how are you today?')
      : L('как вы были вчера?', 'how were you yesterday?');
    const y = day(dk(addD(fromDk(f.k), -1)));
    body = FEEL.map(
      ([v, n]) =>
        html`<${Opt} label=${L(n[0], n[1])} on=${r.feel === v} pick=${() => setFeel(v)} />`,
    );
    extra =
      y && y.feel && today
        ? Btn(
            'ton',
            () => {
              if (f.busy) return;
              copyYesterday(f.k);
              U.flow = null;
              save();
              toast({
                title: L('записала как вчера', 'saved as yesterday'),
                sub: checkSentence(day(f.k)),
                undo: () => {
                  delete V().daily[f.k];
                  save();
                },
              });
            },
            L('как вчера', 'same as yesterday'),
          )
        : null;
  } else if (s.type === 'sym') {
    q = lc(
      today
        ? L(myName(s.k) + ' сегодня?', myName(s.k) + ' today?')
        : L(myName(s.k) + ' вчера?', myName(s.k) + ' yesterday?'),
    );
    body = LEVEL.map(
      ([v]) =>
        html`<${Opt}
          label=${levelName(v)}
          on=${r.sym[s.k] === v}
          pick=${() => {
            if (f.busy) return;
            r.sym[s.k] = v;
            pickThen(advance);
          }}
        />`,
    );
    extra = Btn(
      'ton',
      () => {
        if (f.busy) return;
        delete r.sym[s.k];
        advance();
      },
      L('пропустить', 'skip'),
    );
  } else {
    const m = s.m;
    // medication names stay as written
    q = today
      ? L(m.name + ' сегодня?', m.name + ' today?')
      : L(m.name + ' вчера?', m.name + ' yesterday?');
    const x = r.med[m.id];
    if (m.sched === 'twice')
      body = [
        [true, true, L('утром и вечером', 'morning and evening')],
        [true, false, L('только утром', 'morning only')],
        [false, true, L('только вечером', 'evening only')],
        [false, false, L('еще нет', 'not yet')],
      ].map(
        ([am, pm, n]) =>
          html`<${Opt}
            label=${n}
            on=${!!x && !!x.am === am && !!x.pm === pm && x.st !== 'need'}
            pick=${() => {
              if (f.busy) return;
              r.med[m.id] = twiceRec(x, am, pm);
              pickThen(advance);
            }}
          />`,
      );
    else {
      const cur = x && x.st;
      const set = st2 => {
        if (f.busy) return;
        r.med[m.id] = { st: st2, at: Date.now() };
        pickThen(advance);
      };
      body = [
        ['took', L('принято', 'taken')],
        ['not', L('еще нет', 'not yet')],
        ['need', L('не нужно сегодня', 'not needed today')],
      ].map(([k, n]) => html`<${Opt} label=${n} on=${cur === k} pick=${() => set(k)} />`);
    }
  }
  return html`<${StepBar}
      n=${f.i + 1}
      of=${st.length}
      onBack=${
        f.i > 0
          ? () => {
              f.i--;
              f.busy = false;
              U.focus = 'q';
              rr();
            }
          : null
      }
      onClose=${leaveFlow}
    />
    <div class="v10-stack">
      ${Q(q)}
      <div class="v10-opts" role="group" aria-labelledby="v10-q">${body}</div>
      ${extra}
    </div>`;
}
/** Full-screen confirmation after the last answer: 900 ms, then the day card. */
function Moment() {
  return html`<div class="v10-moment" role="status">
    <div class="v10-big ok" aria-hidden="true">
      <span class="core"><${Icon} name="check" size=${48} /></span>
    </div>
    <p class="v10-display">${L('отметка готова', 'check-in done')}</p>
    <p class="v10-body2">
      ${L('ее можно изменить в карточке дня', 'you can change it on the day card')}
    </p>
  </div>`;
}

// ---- today ----
const moodOf = r => (!r || !r.feel || r.feel === 3 ? 'calm' : r.feel >= 4 ? 'happy' : 'rest');
// ---- medication schedules: when the check-in asks, what the card shows ----
const SCHED10 = [
  [
    'daily',
    ['каждый день', 'every day'],
    ['спрошу в каждой отметке дня', 'I’ll ask in every check-in'],
  ],
  [
    'twice',
    ['два раза в день', 'twice a day'],
    ['утром и вечером, каждый прием отдельно', 'morning and evening, each marked on its own'],
  ],
  [
    'other',
    ['через день', 'every other day'],
    ['спрошу только в дни приема', 'I’ll ask only on dose days'],
  ],
  [
    'days',
    ['по дням недели', 'on certain days'],
    ['вы выбираете дни', 'you pick the days of the week'],
  ],
  [
    'rare',
    ['раз в несколько недель или месяцев', 'every few weeks or months'],
    ['уколы и капельницы, без ежедневного вопроса', 'injections or infusions, no daily question'],
  ],
  [
    'need',
    ['по необходимости', 'as needed'],
    ['отмечайте, когда примете', 'mark it whenever you take it'],
  ],
];
/** Monday first; the numbers are Date.getDay(). */
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const wdName = d =>
  L(
    ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'][d],
    ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][d],
  );
const EVERY = { w: [1, 2, 3, 4, 6, 8], m: [1, 2, 3, 4, 6, 12] };
function everyTxt(n, unit) {
  if (unit === 'm')
    return n === 1
      ? L('раз в месяц', 'every month')
      : L('раз в ' + n + ' ' + plRu(n, 'месяц', 'месяца', 'месяцев'), 'every ' + n + ' months');
  return n === 1
    ? L('раз в неделю', 'every week')
    : L('раз в ' + n + ' ' + plRu(n, 'неделю', 'недели', 'недель'), 'every ' + n + ' weeks');
}
const dayGap = (a, b) => Math.round((fromDk(b) - fromDk(a)) / 864e5);
/** Whether the check-in asks about this medication on day k. */
function medDue(m, k) {
  if (m.sched === 'other') return !m.from || Math.abs(dayGap(m.from, k)) % 2 === 0;
  if (m.sched === 'days') return !!m.days && m.days.includes(fromDk(k).getDay());
  return m.sched !== 'rare' && m.sched !== 'need';
}
function nextDue(m, k) {
  let d = fromDk(k);
  for (let i = 0; i < 7; i++) {
    d = addD(d, 1);
    if (medDue(m, dk(d))) return d;
  }
  return null;
}
/** The last day marked as taken, or the date given when the medication was added. */
function lastDose(m) {
  const all = V().daily;
  let last = m.last || null;
  for (const k of Object.keys(all)) {
    const x = all[k].med && all[k].med[m.id];
    if (x && (x.st === 'took' || x.am || x.pm) && (!last || k > last)) last = k;
  }
  return last;
}
function nextRare(m) {
  const l = lastDose(m);
  if (!l || !m.every) return null;
  const d = fromDk(l);
  if (m.unit === 'm') {
    d.setMonth(d.getMonth() + m.every);
    return d;
  }
  return addD(d, 7 * m.every);
}
const dateTxt = d => lc(fDM(d));
const steps10 = k => steps().filter(x => x.type !== 'med' || medDue(x.m, k));
/** Short schedule line for lists: "mon, wed, fri", "every 4 weeks". */
function schedLine(m) {
  if (m.sched === 'days' && m.days && m.days.length)
    return WEEK.filter(d => m.days.includes(d))
      .map(wdName)
      .join(', ');
  if (m.sched === 'rare' && m.every) return everyTxt(m.every, m.unit);
  const f = SCHED10.find(x => x[0] === m.sched) || SCHED10[0];
  return L(f[1][0], f[1][1]);
}
function twiceRec(prev, am, pm) {
  const p = prev || {};
  const t = Date.now();
  return {
    st: am && pm ? 'took' : am || pm ? 'part' : 'not',
    am,
    pm,
    amAt: am ? p.amAt || t : null,
    pmAt: pm ? p.pmAt || t : null,
    at: t,
  };
}
/** Twice a day: each tap marks one dose; a marked one asks before it is taken off. */
function slotTap(m, slot) {
  const r = dayRec(todayK());
  const prev = r.med[m.id];
  const x = prev || {};
  const name = slot === 'am' ? L('утром', 'morning') : L('вечером', 'evening');
  if (x[slot]) {
    U.sheet = {
      type: 'confirm',
      title: L(name + ' отмечено в ', name + ' dose marked at ') + fT(new Date(x[slot + 'At'])),
      a: { label: L('все верно', 'that’s right') },
      b: {
        label: L('снять отметку', 'unmark it'),
        fn: () => {
          r.med[m.id] = twiceRec(x, slot === 'am' ? false : !!x.am, slot === 'pm' ? false : !!x.pm);
          save();
        },
      },
    };
    rr();
    return;
  }
  r.med[m.id] = twiceRec(x, slot === 'am' || !!x.am, slot === 'pm' || !!x.pm);
  save();
  toast({
    title: L('записала', 'saved'),
    sub: m.name + ', ' + name + L(', в ', ', at ') + fT(new Date()),
    undo: () => {
      if (prev) r.med[m.id] = prev;
      else delete r.med[m.id];
      save();
    },
  });
}
function medTap(m) {
  if (m.sched === 'twice') return slotTap(m, new Date().getHours() < 15 ? 'am' : 'pm');
  const r = dayRec(todayK());
  const cur = r.med[m.id];
  if (cur && cur.st === 'took' && m.sched === 'need') {
    // as needed: every tap is one more dose
    r.med[m.id] = { st: 'took', at: Date.now(), n: (cur.n || 1) + 1 };
    save();
    toast({
      title: L('записала', 'saved'),
      sub: m.name + L(', еще прием в ', ', another dose at ') + fT(new Date()),
      undo: () => {
        r.med[m.id] = cur;
        save();
      },
    });
    return;
  }
  if (cur && cur.st === 'took') {
    U.sheet = {
      type: 'confirm',
      title: L('уже отмечено в ', 'already marked at ') + fT(new Date(cur.at)),
      sub: L('отметить еще один прием?', 'mark another dose?'),
      a: { label: L('все верно', 'that’s right') },
      b: {
        label: L('еще прием', 'another dose'),
        fn: () => {
          addEntriesLocal([{ kind: 'med', name: m.name, at: Date.now() }]);
          toast({
            title: L('записала', 'saved'),
            sub: m.name + L(', еще прием', ', another dose'),
          });
        },
      },
    };
    rr();
    return;
  }
  r.med[m.id] = { st: 'took', at: Date.now() };
  save();
  toast({
    title: L('записала', 'saved'),
    sub: m.name + L(', принято в ', ', taken at ') + fT(new Date()),
    undo: () => {
      delete r.med[m.id];
      save();
    },
  });
}
function DayCard() {
  const k = todayK();
  const r = day(k);
  const checked = !!(r && r.done && r.feel);
  if (!checked)
    return html`<section class="v10-card" aria-labelledby="v10-day">
      <${Mascot} mood="calm" size=${56} />
      <h2 id="v10-day" class="v10-display">${L('как вы сегодня?', 'how are you today?')}</h2>
      ${Btn('pri', () => startFlow(k), L('отметить сегодня', 'check in for today'))}
    </section>`;
  const rows = myList().filter(s => typeof r.sym[s] === 'number');
  return html`<section class="v10-card" aria-labelledby="v10-day">
    <div class="v10-daytop">
      <${Mascot} mood=${moodOf(r)} size=${56} />
      ${Btn('ton sm', () => startFlow(k), L('изменить', 'change'))}
    </div>
    <h2 id="v10-day" class="v10-display">${feelName(r.feel)}</h2>
    ${
      ST.worse
        ? html`<p class="v10-label">
            ${nbs(
              L('день ', 'day ') +
                Math.max(1, worseDay()) +
                L('. попадет в сводку к врачу', '. it goes into the doctor summary'),
            )}
          </p>`
        : null
    }
    ${
      rows.length
        ? html`<ul class="v10-syms">
            ${rows.map(s => {
              const v = r.sym[s];
              return html`<li class="v10-sym">
                <span class="v10-grow">${myName(s)}</span>
                <span class="v10-symr"
                  ><span class="v10-meter" aria-hidden="true"
                    ><i class=${v >= 1 ? 'on' : ''}></i><i class=${v >= 2 ? 'on' : ''}></i
                    ><i class=${v >= 3 ? 'on' : ''}></i
                  ></span>
                  <span class=${'v10-lvl' + (v ? ' on' : '')}>${levelName(v)}</span></span
                >
              </li>`;
            })}
          </ul>`
        : null
    }
  </section>`;
}
/** A rare medication shows only around its date, or when its date is unknown. */
function medShown(m, k, r) {
  if (m.sched !== 'rare' || (r && r.med[m.id])) return true;
  const n = nextRare(m);
  return !n || dk(n) <= dk(addD(fromDk(k), 3));
}
function MedRow(m, k, r) {
  const st = r && r.med[m.id];
  const took = !!st && st.st === 'took';
  const name = html`<span class="v10-strong">${m.name}</span>`;
  if (m.sched === 'twice') {
    const x = st || {};
    const slot = (key, label) =>
      x[key]
        ? Btn('done sm', () => slotTap(m, key), label, { icon: 'check' })
        : Btn('ton sm', () => slotTap(m, key), label);
    const when = [
      x.am ? L('утром в ', 'morning at ') + fT(new Date(x.amAt || x.at)) : '',
      x.pm ? L('вечером в ', 'evening at ') + fT(new Date(x.pmAt || x.at)) : '',
    ]
      .filter(Boolean)
      .join(', ');
    return html`<li class="v10-med two">
      <span class="v10-grow"
        >${name}<span class="v10-label">${nbs(when || schedLine(m))}</span></span
      >
      ${slot('am', L('утро', 'morning'))}${slot('pm', L('вечер', 'evening'))}
    </li>`;
  }
  let note;
  if (took)
    note =
      m.sched === 'need' && st.n > 1
        ? L(
            'сегодня ' + st.n + ' ' + plRu(st.n, 'раз', 'раза', 'раз'),
            'today: ' + st.n + ' doses',
          ) +
          L(', последний в ', ', last at ') +
          fT(new Date(st.at))
        : L('в ', 'at ') + fT(new Date(st.at));
  else if (st && st.st === 'need') note = L('не нужно сегодня', 'not needed today');
  else if ((m.sched === 'other' || m.sched === 'days') && !medDue(m, k)) {
    const nx = nextDue(m, k);
    // not a dose day: no button, only when the next one is
    return html`<li class="v10-med">
      <span class="v10-grow"
        >${name}<span class="v10-label"
          >${nbs(
            L('сегодня не нужно', 'not today') +
              (nx
                ? L('. следующий прием: ', '. next dose: ') +
                  wdName(nx.getDay()) +
                  ', ' +
                  dateTxt(nx)
                : ''),
          )}</span
        ></span
      >
    </li>`;
  } else if (m.sched === 'rare') {
    const l = lastDose(m);
    const nx = nextRare(m);
    note = l
      ? L('последний прием ', 'last dose ') +
        dateTxt(fromDk(l)) +
        (nx
          ? dk(nx) > k
            ? L('. следующий около ', '. next around ') + dateTxt(nx)
            : L('. пора, срок был около ', '. due around ') + dateTxt(nx)
          : '')
      : schedLine(m);
  } else note = schedLine(m);
  return html`<li class="v10-med">
    <span class="v10-grow">${name}<span class="v10-label">${nbs(note)}</span></span>
    ${
      took && m.sched === 'need'
        ? Btn('ton sm', () => medTap(m), L('еще прием', 'another dose'), { icon: 'plus' })
        : took
          ? Btn('done sm', () => medTap(m), L('принято', 'taken'), { icon: 'check' })
          : Btn('ton sm', () => medTap(m), L('отметить', 'mark taken'))
    }
  </li>`;
}
function MedsCard() {
  const k = todayK();
  const r = day(k);
  const meds = medList().filter(m => medShown(m, k, r));
  if (!meds.length) return null;
  return html`<section
    class="v10-card tight"
    aria-label=${L('Лекарства сегодня', 'Medications today')}
  >
    <ul class="v10-list">
      ${meds.map(m => MedRow(m, k, r))}
    </ul>
  </section>`;
}
/** v10 keeps names of symptoms and foods lowercase everywhere; medication names stay as written. */
function sub10(e) {
  const t = entrySubCore(e);
  return e.kind === 'med' ? t : lc(t);
}
/** Symptoms use the same short names as the day card. */
const title10 = e => (e.kind === 'sym' || e.kind === 'gone' ? myName(e.key) : entryTitle(e));
function entryLine(e) {
  // the row already shows the words in quotes, so they are not repeated under it
  const quote = !!e.words && entrySubCore(e) === qt(e.words);
  return (
    lc([title10(e), quote ? '' : sub10(e)].filter(Boolean).map(lc).join(', ')) +
    (e.cause ? L('. причина с ваших слов: ', '. cause in your words: ') + e.cause : '')
  );
}
const EntryRow = (x, right) =>
  html`<li class="v10-entry">
    <span class="v10-time">${fT(new Date(x.at))}</span>
    ${x.photo ? html`<img class="v10-thumb" src=${x.photo} alt=${L('Фото еды', 'Food photo')} />` : null}
    <span class="v10-grow"
      ><span>${nbs(x.t)}</span
      >${x.s ? html`<span class="v10-label">${nbs(x.s)}</span>` : null}</span
    >
    ${right || null}
  </li>`;
const rowOf = e => ({
  at: e.at,
  id: e.id,
  t: e.words ? qt(e.words) : title10(e),
  s: e.words ? entryLine(e) : sub10(e),
  photo: e.photo,
});
function TodayEntries() {
  const list = onDay(todayK())
    .slice()
    .sort((a, b) => b.at - a.at);
  if (!list.length) return null;
  return html`<section
    class="v10-card tight"
    aria-label=${L('Записи за сегодня', 'Today’s entries')}
  >
    <ul class="v10-list">
      ${EntryRow(rowOf(list[0]))}
    </ul>
    <${NavRow} label=${L('все записи за сегодня', 'all entries today')} go=${() => open('all')} />
  </section>`;
}
function YesterdayCard() {
  const v = V();
  const yk = dk(addD(now(), -1));
  if (isChecked(yk) || v.dismiss['y' + yk] || !v.start || v.start >= todayK()) return null;
  return html`<section class="v10-card" aria-labelledby="v10-y">
    <h2 id="v10-y" class="v10-title">${L('вчера отметки не было', 'no check-in yesterday')}</h2>
    <p class="v10-body2">
      ${L('пропуск не страшен: день просто не попадет в сводку', 'a skipped day is fine: it just stays out of the summary')}
    </p>
    ${Btn('ton', () => startFlow(yk), L('отметить вчера', 'check in for yesterday'))}
    ${Btn(
      'ton',
      () => {
        v.dismiss['y' + yk] = 1;
        save();
        rr();
      },
      L('пропустить', 'skip'),
    )}
  </section>`;
}
function SampleCard() {
  return html`<section class="v10-card" role="note">
    <h2 class="v10-title">${L('это пример данных', 'this is sample data')}</h2>
    <p class="v10-body2">${L('ваших записей здесь нет', 'your entries are not here')}</p>
    ${Btn('ton', exitSample, L('выйти из примера', 'leave the sample'))}
  </section>`;
}
function exitSample() {
  const o = leaveSample();
  const s = o && o.v7 ? o : defaults();
  s.demo = false;
  setST(s);
  U.flow = null;
  U.card = null;
  U.sheet = null;
  U.page = null;
  U.tab = 'today';
  if (!s.v7 || !s.v7.onboarded) U.ob = 'welcome';
  save();
  toast({
    title: L('вышла из примера', 'left the sample'),
    sub: L('это ваш дневник', 'this is your diary'),
  });
}
let MEASURE = null;
/** Width of a string in the font of an element, to tell whether a hint fits on one line. */
function textWidth(text, el) {
  const cs = getComputedStyle(el);
  MEASURE = MEASURE || document.createElement('canvas').getContext('2d');
  MEASURE.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
  return MEASURE.measureText(text).width;
}
const focusLine = () =>
  setTimeout(() => {
    const i = document.getElementById('v10-line');
    if (i) i.focus();
  }, 30);
/** One-off cards on today: a question back to the person, a safety note, voice problems. */
function TodayCard() {
  const c = U.card;
  if (!c) return null;
  const close = () => {
    U.card = null;
    rr();
  };
  const toTaps = () => {
    V().input = 'tap';
    save();
    close();
  };
  if (c.type === 'voice' || c.type === 'nomic')
    return html`<section class="v10-card" role="status">
      <h2 class="v10-title">
        ${
          c.type === 'voice'
            ? L('голос здесь не работает', 'voice doesn’t work here')
            : L('нет доступа к микрофону', 'no access to the microphone')
        }
      </h2>
      <p class="v10-body2">
        ${
          c.type === 'voice'
            ? L(
                'в приложении с экрана «Домой» iPhone не дает распознавать речь. наговорите через микрофон на клавиатуре',
                'in a Home Screen app iPhone doesn’t allow speech recognition. dictate with the microphone on the keyboard',
              )
            : L(
                'разрешите его в настройках браузера или напишите',
                'allow it in the browser settings, or type',
              )
        }
      </p>
      ${Btn(
        'pri',
        () => {
          close();
          focusLine();
        },
        L('открыть клавиатуру', 'open the keyboard'),
      )}
      ${Btn('ton', toTaps, L('отмечать нажатиями', 'mark by tapping'))}
    </section>`;
  if (c.type === 'note')
    return html`<section class="v10-card" role="status">
      <h2 class="v10-title">${nbs(L('записала заметкой: ', 'saved as a note: ') + qt(c.words))}</h2>
      <p class="v10-body2">
        ${L('это про самочувствие? тогда учту в отметке дня', 'is this about how you feel? then I’ll count it in the check-in')}
      </p>
      ${Btn(
        'ton',
        () => {
          close();
          startFlow(todayK());
        },
        L('это самочувствие', 'it’s how I feel'),
      )}
      ${Btn('ton', close, L('оставить заметкой', 'keep as a note'))}
    </section>`;
  if (c.type === 'question')
    return html`<section class="v10-card" role="status">
      <h2 class="v10-title">${L('это вопрос', 'this is a question')}</h2>
      <p class="v10-body2">
        ${
          c.medical
            ? L(
                'я не отвечаю на медицинские вопросы. добавить его в вопросы к врачу?',
                'I don’t answer medical questions. add it to your questions for the doctor?',
              )
            : L(
                'ответы из ваших записей собраны в двух разделах',
                'answers from your entries are in two sections',
              )
        }
      </p>
      ${
        c.medical
          ? Btn(
              'pri',
              () => {
                addQuestion(c.words);
                close();
              },
              L('добавить в вопросы', 'add to questions'),
            )
          : Btn('ton', () => go('coin'), L('совпадения', 'patterns'))
      }
      ${
        c.medical
          ? Btn('ton', close, L('не нужно', 'no thanks'))
          : Btn('ton', () => go('doc'), L('к врачу', 'for the doctor'))
      }
    </section>`;
  if (c.type === 'safety')
    return html`<section class="v10-card" role="alert">
      <h2 class="v10-title">
        ${L('если это началось внезапно, обратитесь за помощью', 'if this started suddenly, get help')}
      </h2>
      <p class="v10-body2">
        ${L('резкое ухудшение требует срочной помощи', 'a sudden change needs urgent help')}
      </p>
      <a class="v10b v10-btn dan" href="tel:112"><span>${L('позвонить 112', 'call 112')}</span></a>
      ${Btn(
        'ton',
        () => {
          addEntriesLocal([{ kind: 'note', words: c.words, at: Date.now() }]);
          U.card = null;
          say({ title: L('записала как есть', 'saved as is'), sub: qt(c.words) });
        },
        L('просто записать', 'just save it'),
      )}
    </section>`;
  return null;
}

// ---- free text ----
function addEntriesLocal(list) {
  for (const x of list) {
    x.id = x.id || uid();
    x.d = dk(new Date(x.at));
    x.made = Date.now();
    ST.entries.push(x);
  }
  ST.entries.sort((a, b) => b.at - a.at);
  save();
  return list.map(x => x.id);
}
function removeEntries(ids) {
  ST.entries = ST.entries.filter(e => !ids.includes(e.id));
  save();
}
function addQuestion(q) {
  // "about ibuprofen" reads as a fragment in the summary
  const text = /^(about|про|о|об|насчет)\s/i.test(q) ? L('спросить ', 'ask ') + q : q;
  ST.questions.push({ id: uid(), text, at: Date.now() });
  save();
  say({
    title: L('добавила в вопросы к врачу', 'added to questions for the doctor'),
    sub: qt(text),
  });
}
/** On the simple screen one word answers "how are you now?". */
function feelFromWords(n) {
  if (/(тяжел|очень плохо|совсем плохо|ужасно|awful|terrible|very hard|very bad)/.test(n)) return 1;
  if (BAD_DAY.test(n) || /(плохо|хуже|неважно|worse|bad)/.test(n)) return 2;
  if (/(как обычно|нормально|обычно|as usual|normal|okay|fine)/.test(n)) return 3;
  if (/(лучше|better)/.test(n)) return 4;
  if (/(хорошо|отлично|good|great)/.test(n)) return 5;
  return 0;
}
function setFeelNow(v) {
  const k = todayK();
  const r = dayRec(k);
  const prev = { feel: r.feel, done: r.done, worse: ST.worse };
  r.feel = v;
  r.at = Date.now();
  r.done = true;
  if (v <= 2) startWorse(k);
  save();
  return () => {
    r.feel = prev.feel;
    r.done = prev.done;
    ST.worse = prev.worse;
    save();
  };
}
function handle(text) {
  const t = text.trim();
  if (!t) return;
  U.card = null;
  const n = t.toLowerCase().replace(/ё/g, 'е');
  if (/^(простой экран|simple screen)[.!]?$/.test(n)) return setSimple(true);
  if (/^(обычный экран|regular screen)[.!]?$/.test(n)) return setSimple(false);
  const a = analyze(t);
  if (a.kind === 'safety') {
    U.card = { type: 'safety', words: t };
    haptic('warn');
    rr();
    return;
  }
  const simple = simpleOn();
  const r0 = day(todayK());
  // the simple screen asks "how are you now?", so a short answer sets the feeling of the day
  let undoFeel = null;
  if (simple && !(r0 && r0.feel)) {
    const fv = feelFromWords(n);
    if (fv) undoFeel = setFeelNow(fv);
  }
  if (!undoFeel && BAD_DAY.test(n)) {
    const r = dayRec(todayK());
    const cur = r.feel;
    const un = setFeelNow(!cur || cur > 2 ? 2 : cur);
    const ids = addEntriesLocal([{ kind: 'note', words: t, at: Date.now(), worse: true }]);
    // the screen stays as it is: the day screen offers the simple screen on a hard day
    return say({
      title: L('записала', 'saved'),
      words: t,
      sub:
        lc(feelName(r.feel)) +
        L(', день ', ', day ') +
        Math.max(1, worseDay()) +
        (cur && cur > 2 ? L('. было: ', '. it was: ') + lc(feelName(cur)) : ''),
      ai: true,
      undoLabel: L('это не так', 'that’s not right'),
      undo: () => {
        un();
        removeEntries(ids);
      },
    });
  }
  if (!simple) {
    if (a.kind === 'doctorq') return addQuestion(a.q);
    if (a.kind === 'query' || a.kind === 'medical') {
      if (/(совпад|связ|coincid|link|affect)/.test(n)) return go('coin');
      if (/(сводк|врач|summary|doctor)/.test(n)) return go('doc');
      U.card = { type: 'question', words: t, medical: a.kind === 'medical' };
      rr();
      return;
    }
  }
  if (a.kind === 'med') {
    const meds = medList();
    if (meds.length === 1) return medTap(meds[0]);
  }
  const at = (a.when && a.when.at) || Date.now();
  const timeSub = L('сегодня, ', 'today, ') + fT(new Date(at));
  if (a.kind === 'food') {
    const ids = addEntriesLocal([{ kind: 'food', items: a.items, meal: a.meal, words: t, at }]);
    return say({
      title: L('записала', 'saved'),
      words: t,
      sub: lc(a.items.join(', ')) + '. ' + timeSub,
      ai: true,
      undo: () => {
        removeEntries(ids);
        if (undoFeel) undoFeel();
      },
    });
  }
  if (a.kind === 'sym' && a.items && a.items.length) {
    const cm = n.match(OWN_CAUSE);
    const cause = cm
      ? t
          .slice(cm.index)
          .replace(/^(из-за|потому что|because|due to|это|it'?s)\s*/i, '')
          .replace(/[.!]+$/, '')
      : null;
    const ids = addEntriesLocal(
      a.items.map(i => ({
        kind: 'sym',
        key: i.key,
        s: i.s,
        ctx: cause ? [] : i.ctx,
        words: t,
        cause,
        at,
      })),
    );
    const names = a.items.map(i => myName(i.key) + (i.s ? ', ' + levelName(i.s) : '')).join('; ');
    // a symptom from the words that the day card has lower: the card goes up to match
    const rd = day(todayK());
    const bumped = [];
    if (rd && rd.done && rd.feel && dk(new Date(at)) === todayK())
      for (const i of a.items) {
        if (!myList().includes(i.key)) continue;
        const lv = i.s || 1;
        const was = rd.sym[i.key];
        if (typeof was === 'number' && was >= lv) continue;
        bumped.push([i.key, was]);
        rd.sym[i.key] = lv;
      }
    if (bumped.length) save();
    const card = bumped.length
      ? L('. в карточке дня: ', '. on the day card: ') +
        bumped.map(([k]) => myName(k) + ', ' + levelName(rd.sym[k])).join('; ')
      : '';
    return say({
      title: L('записала', 'saved'),
      words: t,
      sub:
        names +
        (cause
          ? L('. причину вы назвали сами: ', '. you named the cause yourself: ') + cause
          : '. ' + timeSub) +
        card,
      ai: true,
      undo: () => {
        removeEntries(ids);
        for (const [k, was] of bumped)
          if (typeof was === 'number') rd.sym[k] = was;
          else delete rd.sym[k];
        save();
        if (undoFeel) undoFeel();
      },
    });
  }
  const ids = addEntriesLocal([{ kind: 'note', words: t, at: Date.now() }]);
  if (simple || undoFeel)
    return say({
      title: L('записала', 'saved'),
      words: t,
      sub: undoFeel ? feelName(day(todayK()).feel) : L('заметкой', 'as a note'),
      ai: !!undoFeel,
      undoLabel: L('это не так', 'that’s not right'),
      undo: () => {
        removeEntries(ids);
        if (undoFeel) undoFeel();
      },
    });
  U.card = { type: 'note', words: t };
  haptic('save');
  announce(L('записала заметкой', 'saved as a note'));
  rr();
}

function startVoice(onText, onFail) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const standalone =
    window.navigator.standalone ||
    (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  if (!SR || standalone) return onFail('voice');
  try {
    const rec = new SR();
    rec.lang = LANG === 'en' ? 'en-US' : 'ru-RU';
    rec.interimResults = false;
    const done = () => {
      if (U.rec) {
        U.rec = null;
        rr();
      }
    };
    rec.onresult = e => {
      const words = e.results[0][0].transcript;
      haptic('ok');
      done();
      onText(words);
    };
    rec.onend = done;
    rec.onerror = e => {
      U.rec = null;
      if (e && e.error === 'aborted') return rr();
      onFail(
        e && (e.error === 'not-allowed' || e.error === 'service-not-allowed') ? 'nomic' : 'voice',
      );
    };
    rec.start();
    U.rec = {
      t0: Date.now(),
      stop: () => rec.stop(),
      cancel: () => {
        rec.abort();
        U.rec = null;
        rr();
      },
    };
    rr();
    announce(L('слушаю', 'listening'));
  } catch (e) {
    onFail('voice');
  }
}
const voiceToLine = () =>
  startVoice(
    words => U.setText && U.setText(words),
    type => {
      U.card = { type };
      U.tab = 'today';
      rr();
    },
  );
const voiceSimple = () =>
  startVoice(handle, () => {
    U.simple = { st: 'tap', novoice: true };
    rr();
  });
function readPhotoFile(file, cb) {
  const fr = new FileReader();
  fr.onload = () => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 480 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      cb(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => cb(null);
    img.src = fr.result;
  };
  fr.readAsDataURL(file);
}
/** Prototype stand-in for dish recognition: the person's most frequent past foods, or a neutral default. */
function guessFood() {
  const n = {};
  for (const e of ST.entries)
    if (e.kind === 'food') for (const it of e.items || []) n[it] = (n[it] || 0) + 1;
  const top = Object.keys(n)
    .sort((x, y) => n[y] - n[x])
    .slice(0, 3);
  return top.length ? top : [L('паста', 'pasta'), L('томаты', 'tomatoes'), L('зелень', 'herbs')];
}

/** Voice: the screen above the line listens; the line stays, with stop in place of the mic. */
function Recording() {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick(x => x + 1), 500);
    const st = document.getElementById('v10-stop');
    if (st) st.focus();
    return () => clearInterval(id);
  }, []);
  if (!U.rec) return null;
  const sec = Math.floor((Date.now() - U.rec.t0) / 1000);
  const bars = [];
  for (let i = 0; i < 21; i++) bars.push(html`<i style=${'--i:' + i}></i>`);
  return html`<div class="v10-rec" role="status" aria-label=${L('Голосовой ввод', 'Voice input')}>
    <h1 class="v10-display" tabindex="-1">${L('слушаю', 'listening')}</h1>
    <p class="v10-timer">${Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0')}</p>
    <div class="v10-wave" aria-hidden="true">${bars}</div>
    <p class="v10-label">
      ${L('текст появится в строке, его можно поправить', 'the text appears in the input, you can fix it there')}
    </p>
  </div>`;
}
function Line({ flow }) {
  const [t, setT] = useState('');
  const ta = useRef(null);
  const held = useRef(null);
  U.setText = setT;
  const long = flow
    ? L('или своими словами', 'or in your own words')
    : L('скажите или напишите', 'say or type');
  const short = flow ? L('или словами', 'or in words') : L('что заметили?', 'say or type');
  const [tight, setTight] = useState(!!ST.bigText);
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    if (t) el.style.height = el.scrollHeight + 'px';
    else {
      // the hint must stay on one line: when the long one does not fit, show the short one
      const need = !!ST.bigText || textWidth(long, el) > el.clientWidth - 2;
      if (need !== tight) setTight(need);
    }
  });
  const send = e => {
    if (e) e.preventDefault();
    const v = t;
    setT('');
    handle(v);
  };
  if (U.rec)
    return html`<div class="v10-line rec">
      <span class="v10-live" aria-hidden="true"></span>
      <span class="v10-grow">${L('идет запись', 'recording')}</span>
      <button
        type="button"
        class="v10b v10-btn pri sm"
        id="v10-stop"
        onClick=${() => U.rec && U.rec.stop()}
      >
        <span>${L('стоп', 'stop')}</span>
      </button>
    </div>`;
  const has = !!t.trim();
  // a press held on the mic switches the simple screen on and starts listening
  const down = () => {
    clearTimeout(held.current);
    held.current = setTimeout(() => {
      held.current = 'done';
      setSimple(true);
      voiceSimple();
    }, 650);
  };
  const up = () => {
    if (held.current !== 'done') clearTimeout(held.current);
  };
  return html`<form class=${'v10-line' + (has ? ' has' : '')} onSubmit=${send}>
    <button
      type="button"
      class="v10b v10-ib ton v10-cam"
      aria-label=${L('Добавить фото еды', 'Add a food photo')}
      onClick=${() => {
        U.sheet = { type: 'photo', st: 'pick' };
        rr();
      }}
    >
      <${Icon} name="camera" />
    </button>
    <label for="v10-line" class="v10-sr"
      >${L('Что записать или спросить', 'What to save or ask')}</label
    >
    <textarea
      id="v10-line"
      class="v10-input"
      rows="1"
      ref=${ta}
      value=${t}
      onInput=${e => setT(e.target.value)}
      onKeyDown=${e => {
        if (e.key === 'Enter' && !e.shiftKey) send(e);
      }}
      placeholder=${tight ? short : long}
      enterkeyhint="send"
      autocomplete="off"
    ></textarea>
    ${
      has
        ? html`<button type="submit" class="v10b v10-btn pri sm v10-act">
            <span>${L('сохранить', 'save')}</span>
          </button>`
        : html`<button
            type="button"
            class="v10b v10-ib pri v10-act"
            aria-label=${L('Сказать голосом', 'Speak')}
            onPointerDown=${down}
            onPointerUp=${up}
            onPointerLeave=${up}
            onClick=${() => {
              if (held.current === 'done') {
                held.current = null;
                return;
              }
              voiceToLine();
            }}
          >
            <${Icon} name="mic" />
          </button>`
    }
  </form>`;
}

function TapPad() {
  const [pick, setPick] = useState(null);
  const meds = medList();
  const saved = (sub, ids) =>
    toast({ title: L('записала', 'saved'), sub, undo: () => removeEntries(ids) });
  const tm = () => L('сегодня, ', 'today, ') + fT(new Date());
  let items;
  if (pick === 'food')
    items = [
      ['breakfast', L('завтрак', 'breakfast')],
      ['lunch', L('обед', 'lunch')],
      ['dinner', L('ужин', 'dinner')],
      ['snack', L('перекус', 'snack')],
    ].map(([m, n]) =>
      Btn(
        'ton sm',
        () => {
          const ids = addEntriesLocal([
            { kind: 'food', items: [], meal: m, words: n, at: Date.now() },
          ]);
          setPick(null);
          saved(n + '. ' + tm(), ids);
        },
        n,
      ),
    );
  else if (pick && pick.sym)
    items = [1, 2, 3].map(v =>
      Btn(
        'ton sm',
        () => {
          const ids = addEntriesLocal([
            { kind: 'sym', key: pick.sym, s: v, ctx: [], at: Date.now() },
          ]);
          setPick(null);
          saved(myName(pick.sym) + ', ' + levelName(v) + '. ' + tm(), ids);
        },
        levelName(v),
      ),
    );
  else
    items = [
      ...myList().map(k => Btn('ton sm', () => setPick({ sym: k }), lc(myName(k)))),
      Btn('ton sm', () => setPick('food'), L('еда', 'food')),
      ...meds.map(m => Btn('ton sm', () => medTap(m), m.name + L(': принято', ': taken'))),
    ];
  return html`<section class="v10-card" aria-labelledby="v10-pad">
    <h2 id="v10-pad" class="v10-label">
      ${
        pick === 'food'
          ? L('какая еда?', 'which meal?')
          : pick
            ? lc(myName(pick.sym)) + L(': насколько?', ': how strong?')
            : L('записать сейчас', 'save now')
      }
    </h2>
    <div class="v10-wrap">
      ${items} ${pick ? Btn('ton sm', () => setPick(null), L('отмена', 'cancel')) : null}
    </div>
  </section>`;
}

function Today() {
  const v = V();
  const r = day(todayK());
  const checked = !!(r && r.done && r.feel);
  const hard = !!ST.worse || (r && r.feel && r.feel <= 2);
  const showSwitch = !checked || hard;
  return html`<${Head} title=${lc(fHdr(now()))} right=${html`<${Gear} />`} />
    <div class="v10-stack">
      ${ST.demo ? html`<${SampleCard} />` : null}<${TodayCard} /><${YesterdayCard} /><${DayCard} />
      ${
        showSwitch
          ? html`<section class="v10-card tight">
              <${SwitchRow}
                label=${L('простой экран', 'simple screen')}
                sub=${L('для тяжелого дня: один вопрос', 'for a hard day: one question')}
                on=${v.simple}
                set=${setSimple}
              />
            </section>`
          : null
      }
      ${
        showSwitch && checked && !v.dismiss.coach2
          ? html`<${Coach}
              text=${L('если сил нет, включите простой экран: там один вопрос', 'when you have no strength, switch the simple screen on: it asks one question')}
              id="coach2"
            />`
          : null
      }
      <${MedsCard} /><${TodayEntries} />${v.input === 'tap' ? html`<${TapPad} />` : null}
    </div>`;
}
function Coach({ text, id }) {
  return html`<div class="v10-coach" role="note">
    <p>${text}</p>
    ${Btn(
      'ton sm',
      () => {
        V().dismiss[id] = 1;
        save();
        rr();
      },
      L('понятно', 'got it'),
    )}
  </div>`;
}

// ---- the simple screen: a hard day, voice only ----
function Simple() {
  const s = U.simple;
  const r = day(todayK());
  const top = html`<div class="v10-simtop">
    <h1 class="v10-strong" tabindex="-1">${L('простой экран', 'simple screen')}</h1>
    ${Btn('ton sm', () => setSimple(false), L('обычный экран', 'regular screen'))}
  </div>`;
  if (U.card && U.card.type === 'safety')
    return html`${top}
      <div class="v10-stack"><${TodayCard} /></div>`;
  if (U.rec)
    return html`<div class="v10-simple" onClick=${() => U.rec && U.rec.stop()}>
      ${top}
      <div class="v10-simmid">
        <${Mascot} mood="rest" size=${96} />
        <p class="v10-display">${L('слушаю', 'listening')}</p>
        <p class="v10-body2">
          ${L('нажмите где угодно, чтобы закончить', 'tap anywhere to finish')}
        </p>
        <button type="button" class="v10b v10-big live" aria-label=${L('Стоп', 'Stop')}>
          <span class="core"><${Icon} name="stop" size=${48} /></span>
        </button>
      </div>
    </div>`;
  if (s.st === 'saved')
    return html`<div class="v10-simple">
      ${top}
      <div class="v10-simmid">
        <p class="v10-display">${nbs(s.title)}</p>
        ${s.words ? html`<p class="v10-body2">${nbs(qt(s.words))}</p>` : null}
        <div class="v10-big ok" aria-hidden="true">
          <span class="core"><${Icon} name="check" size=${48} /></span>
        </div>
        ${
          ST.worse && r && r.feel
            ? html`<${Banner}
                tone="warm"
                title=${feelName(r.feel) + L(', день ', ', day ') + Math.max(1, worseDay())}
                sub=${(s.sub && !lc(s.sub).startsWith(lc(feelName(r.feel))) ? s.sub + '. ' : '') + L('попадет в сводку к врачу', 'it goes into the doctor summary')}
                ai=${s.ai}
              />`
            : s.sub
              ? html`<${Banner} tone="neutral" title=${s.sub} ai=${s.ai} />`
              : null
        }
      </div>
      <div class="v10-simfoot">
        ${
          s.undo
            ? Btn(
                'ton',
                () => {
                  s.undo();
                  haptic('undo');
                  announce(L('отменила', 'undone'));
                  U.simple = { st: 'ready' };
                  rr();
                },
                s.undoLabel || L('это не так', 'that’s not right'),
              )
            : Btn(
                'ton',
                () => {
                  U.simple = { st: 'ready' };
                  rr();
                },
                L('дальше', 'next'),
              )
        }
      </div>
    </div>`;
  if (s.st === 'tap' || (s.st === 'ready' && V().input === 'tap'))
    return html`<div class="v10-simple">
      ${top}
      <div class="v10-stack">
        <p class="v10-display">${L('как вы сейчас?', 'how are you now?')}</p>
        ${
          s.novoice
            ? html`<p class="v10-body2">
                ${L('голос здесь не работает, ответьте нажатием', 'voice doesn’t work here, answer by tapping')}
              </p>`
            : null
        }
        <div class="v10-opts" role="group" aria-label=${L('Самочувствие', 'Feeling')}>
          ${FEEL.map(
            ([v, n]) =>
              html`<${Opt}
                label=${L(n[0], n[1])}
                on=${false}
                pick=${() => {
                  const un = setFeelNow(v);
                  say({ title: L('записала', 'saved'), sub: L(n[0], n[1]), undo: un });
                }}
              />`,
          )}
        </div>
      </div>
      <div class="v10-simfoot">
        ${Btn(
          'ton',
          () => {
            U.simple = { st: 'ready' };
            rr();
          },
          L('сказать голосом', 'say it'),
        )}
      </div>
    </div>`;
  return html`<div class="v10-simple">
    ${top}
    <div class="v10-simmid">
      <${Mascot} mood="rest" size=${96} />
      <p class="v10-display">${L('как вы сейчас?', 'how are you now?')}</p>
      <p class="v10-body2">${L('можно одним словом', 'one word is enough')}</p>
      <button
        type="button"
        class="v10b v10-big"
        aria-label=${L('Сказать голосом', 'Speak')}
        onClick=${voiceSimple}
      >
        <span class="core"><${Icon} name="mic" size=${48} /></span>
      </button>
    </div>
    <div class="v10-simfoot">
      ${Btn(
        'ton',
        () => {
          U.simple = { st: 'tap' };
          rr();
        },
        L('ответить нажатием', 'answer by tapping'),
      )}
    </div>
  </div>`;
}

// ---- sheets over the screen ----
function closeSheet() {
  U.sheet = null;
  rr();
}
function Sheet() {
  const c = U.sheet;
  const ref = useRef(null);
  const last = useRef(null);
  useEffect(() => {
    if (!c || !ref.current) return undefined;
    const el = ref.current;
    if (last.current !== c.type + (c.st || '')) {
      last.current = c.type + (c.st || '');
      const h = el.querySelector('h2');
      if (h) h.focus({ preventScroll: true });
    }
    const key = e => {
      if (e.key !== 'Tab') return;
      const f = [...el.querySelectorAll('button, input, [href]')].filter(x => !x.disabled);
      if (!f.length) return;
      const inside = el.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === f[0] || !inside)) {
        e.preventDefault();
        f[f.length - 1].focus();
      } else if (!e.shiftKey && (document.activeElement === f[f.length - 1] || !inside)) {
        e.preventDefault();
        f[0].focus();
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  });
  if (!c) {
    last.current = null;
    return null;
  }
  return html`<div class="v10-scrim" onClick=${c.keep ? null : closeSheet}></div>
    <div class="v10-sheet" role="dialog" aria-modal="true" aria-labelledby="v10-sh" ref=${ref}>
      ${c.type === 'photo' ? html`<${PhotoSheet} c=${c} />` : html`<${ConfirmSheet} c=${c} />`}
    </div>`;
}
function ConfirmSheet({ c }) {
  const run = x => () => {
    U.sheet = null;
    if (x && x.fn) x.fn();
    rr();
  };
  return html`<h2 id="v10-sh" class="v10-title" tabindex="-1">${nbs(c.title)}</h2>
    ${c.sub ? html`<p class="v10-body2">${nbs(c.sub)}</p>` : null}
    <div class="v10-col">
      ${Btn(c.a.kind || 'pri', run(c.a), c.a.label)} ${c.b ? Btn('ton', run(c.b), c.b.label) : null}
    </div>`;
}
function PhotoSheet({ c }) {
  const pickFile = e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    readPhotoFile(f, url => {
      if (!url) return;
      const s = { type: 'photo', st: 'look', url, at: Date.now(), meal: mealByTime(new Date()) };
      U.sheet = s;
      rr();
      setTimeout(
        () => {
          if (U.sheet !== s) return;
          s.st = 'result';
          s.guess = guessFood();
          s.pick = s.guess.slice();
          haptic('ok');
          rr();
        },
        calm() ? 300 : 1200,
      );
    });
  };
  if (c.st === 'pick')
    return html`<h2 id="v10-sh" class="v10-title" tabindex="-1">${L('фото еды', 'food photo')}</h2>
      <p class="v10-body2">
        ${L('посмотрю, что на фото, и запишу', 'I’ll look at the photo and save what is on it')}
      </p>
      <div class="v10-col">
        <label class="v10b v10-btn pri"
          ><input
            type="file"
            accept="image/*"
            capture="environment"
            class="v10-sr"
            onChange=${pickFile}
          /><span>${L('снять', 'take a photo')}</span></label
        >
        <label class="v10b v10-btn ton"
          ><input type="file" accept="image/*" class="v10-sr" onChange=${pickFile} /><span
            >${L('выбрать из фото', 'choose from photos')}</span
          ></label
        >
      </div>`;
  if (c.st === 'look')
    return html`<h2 id="v10-sh" class="v10-title" tabindex="-1">${L('фото еды', 'food photo')}</h2>
      <img class="v10-photo" src=${c.url} alt=${L('Ваше фото еды', 'Your food photo')} />
      <p class="v10-strong" role="status">${L('смотрю, что на фото', 'looking at the photo')}</p>
      <p class="v10-label">
        ${L('обычно это пара секунд', 'it usually takes a couple of seconds')}
      </p>
      <div class="v10-col">${Btn('ton', closeSheet, L('отмена', 'cancel'))}</div>`;
  const savePhoto = () => {
    const w = (c.own || '').trim();
    const items = c.pick.concat(w ? [w] : []);
    const ids = addEntriesLocal([
      { kind: 'food', items, words: w, meal: c.meal, photo: c.url, at: c.at },
    ]);
    U.sheet = null;
    toast({
      title: L('записала', 'saved'),
      sub:
        (items.length ? lc(items.join(', ')) + '. ' : '') +
        mealName(c.meal) +
        ', ' +
        fT(new Date(c.at)),
      ai: true,
      undo: () => removeEntries(ids),
    });
  };
  return html`<img class="v10-photo" src=${c.url} alt=${L('Ваше фото еды', 'Your food photo')} />
    <h2 id="v10-sh" class="v10-title" tabindex="-1">${L('похоже, это', 'this looks like')}</h2>
    <div class="v10-wrap" role="group" aria-labelledby="v10-sh">
      ${c.guess.map(
        g =>
          html`<${Chip}
            label=${g}
            on=${c.pick.includes(g)}
            pick=${() => {
              c.pick = c.pick.includes(g) ? c.pick.filter(z => z !== g) : c.pick.concat([g]);
              rr();
            }}
          />`,
      )}
      ${
        c.own === undefined
          ? Btn(
              'ton sm',
              () => {
                c.own = '';
                rr();
              },
              L('свое', 'my own'),
              { icon: 'plus' },
            )
          : null
      }
    </div>
    ${
      c.own !== undefined
        ? html`<label class="v10-field"
            ><span class="v10-sr">${L('Своими словами', 'In your own words')}</span>
            <input
              class="v10-box"
              value=${c.own}
              onInput=${e => {
                c.own = e.target.value;
              }}
              placeholder=${L('например, с сыром', 'for example, with cheese')}
              autocomplete="off"
          /></label>`
        : null
    }
    <p class="v10-body2">${nbs(mealName(c.meal) + ', ' + fT(new Date(c.at)))}</p>
    <p class="v10-label">${AI_NOTE()}</p>
    <div class="v10-col">
      ${Btn('pri', savePhoto, L('сохранить', 'save'))}
      ${Btn(
        'ton',
        () => {
          U.sheet = { type: 'photo', st: 'pick' };
          rr();
        },
        L('переснять', 'retake'),
      )}
    </div>`;
}

// ---- other screens ----
function AllToday() {
  const k = todayK();
  const r = day(k);
  const rows = [];
  if (r && r.feel)
    rows.push({
      at: r.at || Date.now(),
      t: L('отметка: ', 'check-in: ') + feelName(r.feel),
      s: checkSentence(r).split('. ').slice(1).join('. '),
    });
  if (r)
    for (const m of medList()) {
      const st = r.med[m.id];
      if (st && st.st === 'took') rows.push({ at: st.at, t: m.name, s: L('принято', 'taken') });
    }
  for (const e of onDay(k)) rows.push(rowOf(e));
  rows.sort((a, b) => a.at - b.at);
  const del = x => () => {
    U.sheet = {
      type: 'confirm',
      title: L('удалить запись?', 'delete the entry?'),
      sub: x.t,
      a: {
        kind: 'dan',
        label: L('удалить', 'delete'),
        fn: () => {
          removeEntries([x.id]);
          announce(L('запись удалена', 'entry deleted'));
        },
      },
      b: { label: L('оставить', 'keep') },
    };
    rr();
  };
  return html`<${Head} title=${L('все записи', 'all entries')} sub=${lc(fHdr(now()))} inner />
    <div class="v10-stack">
      <section class="v10-card tight">
        ${
          rows.length
            ? html`<ul class="v10-list">
                ${rows.map(x =>
                  EntryRow(
                    x,
                    x.id ? IconBtn('ton', 'trash', L('Удалить: ', 'Delete: ') + x.t, del(x)) : null,
                  ),
                )}
              </ul>`
            : html`<p class="v10-body2 pad">
                ${L('сегодня записей пока нет', 'no entries today yet')}
              </p>`
        }
      </section>
    </div>`;
}

const ofTxt = (a, b) => L(a + ' из ' + b, a + ' of ' + b);
function Coincidences() {
  const v = V();
  const c = coincidences7(U.coinN);
  const few = L(
    'дней пока мало, это может быть случайностью',
    'only a few days so far, so this may be chance',
  );
  let body;
  if (!myList().length)
    body = html`<section class="v10-card">
      <h2 class="v10-title">${L('нет своих симптомов', 'no symptoms chosen')}</h2>
      <p class="v10-body2">
        ${L('совпадения считаются по симптомам, которые вы отмечаете каждый день', 'patterns use the symptoms you mark every day')}
      </p>
      ${Btn('pri', () => open('set-sym'), L('выбрать симптомы', 'choose symptoms'))}
    </section>`;
  else if (!c.enough)
    body = html`<section class="v10-card" aria-labelledby="v10-few">
      <${Mascot} mood="calm" size=${56} />
      <h2 id="v10-few" class="v10-title">${L('пока мало данных', 'not enough data yet')}</h2>
      <p class="v10-body2">
        ${L('нужно хотя бы ' + c.need + ' дней с отметкой, чтобы сравнение что-то значило', 'at least ' + c.need + ' days with a check-in are needed for a comparison to mean anything')}
      </p>
      <${Fact}
        label=${L('дней с отметкой', 'days with a check-in')}
        value=${ofTxt(c.checked, c.need)}
        part=${c.checked / c.need}
      />
    </section>`;
  else if (!c.found.length && !c.calm.length && !c.flat.length)
    body = html`<section class="v10-card">
      <h2 class="v10-title">${L('совпадений не видно', 'no patterns seen')}</h2>
      <p class="v10-body2">
        ${L('за этот период симптомы не появлялись чаще рядом с жарой, циклом или едой', 'in this period your symptoms did not appear more often with heat, cycle or food')}
      </p>
    </section>`;
  else
    body = html`${c.found.map(
      x =>
        html`<section class="v10-card">
          <h2 class="v10-title">${nbs(lc(x.f.name) + L(' и ', ' and ') + myName(x.s))}</h2>
          <${Fact} label=${lc(x.f.yes)} value=${ofTxt(x.a, x.ya)} part=${x.a / x.ya} tone="warm" />
          <${Fact}
            label=${L('в остальные дни', 'on other days')}
            value=${ofTxt(x.b, x.nb)}
            part=${x.b / x.nb}
          />
          ${x.few ? html`<p class="v10-label">${few}</p>` : null}
        </section>`,
    )}
    ${c.calm.map(
      x =>
        html`<section class="v10-card">
          <h2 class="v10-title">${nbs(lc(x.f.name) + L(' и ', ' and ') + myName(x.s))}</h2>
          <${Fact} label=${lc(x.f.yes)} value=${ofTxt(x.a, x.ya)} part=${x.a / x.ya} />
          <${Fact}
            label=${L('в остальные дни', 'on other days')}
            value=${ofTxt(x.b, x.nb)}
            part=${x.b / x.nb}
          />
          <p class="v10-label">${L('разницы почти нет', 'almost no difference')}</p>
        </section>`,
    )}
    ${c.flat.map(
      x =>
        html`<section class="v10-card">
          <h2 class="v10-title">${lc(myName(x.s))}</h2>
          <${Fact}
            label=${L('дней с ним', 'days with it')}
            value=${ofTxt(x.days, x.days)}
            part=${1}
          />
          <p class="v10-label">
            ${L('был каждый день, поэтому сравнить не с чем', 'it was there every day, so there is nothing to compare with')}
          </p>
        </section>`,
    )}`;
  const askWx = !weatherOn() && !ST.demo && !v.dismiss.wx && myList().length;
  return html`<${Head}
      title=${L('совпадения', 'patterns')}
      sub=${L('из ваших отметок', 'from your check-ins')}
      right=${html`<${Gear} />`}
    />
    <div class="v10-stack">
      <${Seg}
        label=${L('Период', 'Period')}
        val=${U.coinN}
        set=${x => {
          U.coinN = x;
          rr();
        }}
        items=${PERIODS.map(p => [p, p === 7 ? L('неделя', 'week') : p === 14 ? L('2 недели', '2 weeks') : L('месяц', 'month')])}
      />
      ${body}
      ${
        askWx
          ? html`<section class="v10-card" aria-labelledby="v10-wx">
              <h2 id="v10-wx" class="v10-title">
                ${L('сравнивать с жарой?', 'compare with heat?')}
              </h2>
              <p class="v10-body2">
                ${L('для этого нужна погода в вашем городе. без нее совпадения считаются только по отметкам', 'this needs the weather where you are. without it patterns use only your check-ins')}
              </p>
              ${Btn(
                'pri',
                () => {
                  ST.geo = true;
                  save();
                  fetchWx(true);
                  rr();
                },
                L('разрешить погоду', 'allow weather'),
              )}
              ${Btn(
                'ton',
                () => {
                  v.dismiss.wx = 1;
                  save();
                  rr();
                },
                L('не сейчас', 'not now'),
              )}
            </section>`
          : null
      }
      <p class="v10-label foot">
        ${L('пропущенные дни не считаются. не медицинский вывод', 'skipped days don’t count. not a medical conclusion')}
      </p>
    </div>`;
}

/** The doctor summary with medications counted by their own schedule. */
function sum10(n) {
  const s = summary7(n);
  const keys = [];
  for (let d = new Date(s.from); dk(d) <= dk(s.to); d = addD(d, 1)) keys.push(dk(d));
  const checked = keys.filter(isChecked);
  s.meds = medList().map(m => {
    if (m.sched === 'rare') {
      const l = lastDose(m);
      return {
        m,
        took: 0,
        due: 0,
        text: l ? L('последний прием ', 'last dose ') + dateTxt(fromDk(l)) : '',
      };
    }
    if (m.sched === 'need') {
      let c = 0;
      for (const k of keys) {
        const x = day(k) && day(k).med[m.id];
        if (x && x.st === 'took') c += x.n || 1;
      }
      const text = c
        ? L(
            'принято ' + c + ' ' + plRu(c, 'раз', 'раза', 'раз'),
            'taken ' + c + (c === 1 ? ' time' : ' times'),
          )
        : '';
      return { m, took: 0, due: 0, text };
    }
    // only days with an answer count, as before
    const two = m.sched === 'twice';
    let took = 0,
      due = 0;
    for (const k of checked) {
      const x = day(k).med[m.id];
      if (!x || x.st === 'need') continue;
      due += two ? 2 : 1;
      if (two)
        took += x.am === undefined ? (x.st === 'took' ? 2 : 0) : (x.am ? 1 : 0) + (x.pm ? 1 : 0);
      else if (x.st === 'took') took++;
    }
    const text =
      two && due
        ? L(
            'принято ' + took + ' из ' + due + ' приемов',
            'taken ' + took + ' of ' + due + ' doses',
          )
        : '';
    return { m, took, due, text };
  });
  return s;
}
const medValue = m => m.text || L('принято ', 'taken ') + ofTxt(m.took, m.due);
function copySummary() {
  const s = sum10(U.docN);
  const txt = summaryText7(s);
  const ok = () =>
    toast({
      title: L('скопировала', 'copied'),
      sub: L('можно вставить в сообщение врачу', 'you can paste it into a message to your doctor'),
    });
  const fail = () =>
    toast({
      warn: true,
      title: L('не получилось скопировать', 'couldn’t copy'),
      sub: L('откройте «крупно» и покажите с экрана', 'open the large view and show it on screen'),
    });
  const plain = () => navigator.clipboard.writeText(txt).then(ok, fail);
  try {
    if (window.ClipboardItem && navigator.clipboard.write)
      navigator.clipboard
        .write([
          new ClipboardItem({
            'text/plain': new Blob([txt], { type: 'text/plain' }),
            'text/html': new Blob([summaryHtml7(s)], { type: 'text/html' }),
          }),
        ])
        .then(ok, plain);
    else plain();
  } catch (e) {
    fail();
  }
}
const feelRowsOf = s =>
  FEEL.slice()
    .reverse()
    .filter(x => s.feel[x[0]]);
function Doctor() {
  const s = sum10(U.docN);
  const meds = s.meds.filter(m => m.due || m.text);
  return html`<${Head}
      title=${L('к врачу', 'for the doctor')}
      sub=${fDM(s.from) + ' – ' + fDM(s.to) + ', ' + nDays(s.n)}
      right=${html`<${Gear} />`}
    />
    <div class="v10-stack">
      <${Seg}
        label=${L('Период сводки', 'Summary period')}
        val=${U.docN}
        set=${x => {
          U.docN = x;
          rr();
        }}
        items=${[
          [14, L('2 недели', '2 weeks')],
          [30, L('месяц', 'month')],
          [90, L('3 месяца', '3 months')],
        ]}
      />
      ${
        s.checked
          ? html`${
                s.worse.length
                  ? html`<${Banner}
                      tone="warm"
                      title=${L('период хуже обычного', 'worse-than-usual period')}
                      sub=${s.worse.join(', ')}
                    />`
                  : null
              }
              <section
                class="v10-card tight"
                aria-label=${L('Самочувствие и лекарства', 'Feeling and medications')}
              >
                <div class="v10-facts">
                  ${feelRowsOf(s).map(x => html`<${Fact} label=${L(x[1][0], x[1][1])} value=${nDays(s.feel[x[0]])} />`)}
                  ${meds.map(m => html`<${Fact} label=${m.m.name} value=${medValue(m)} />`)}
                  <${Fact}
                    label=${L('дней с отметкой', 'days with a check-in')}
                    value=${ofTxt(s.checked, s.n)}
                  />
                </div>
              </section>
              ${
                s.sym.length
                  ? html`<section class="v10-card" aria-labelledby="v10-sd">
                      <h2 id="v10-sd" class="v10-label">
                        ${nbs(L('симптомы, дней из ', 'symptoms, days out of ') + s.checked)}
                      </h2>
                      ${s.sym.map(x => html`<${Fact} label=${myName(x.s)} value=${String(x.days)} part=${x.days / s.checked} />`)}
                    </section>`
                  : null
              }
              ${
                s.questions.length
                  ? html`<section class="v10-card">
                      <h2 class="v10-label">${L('вопросы к врачу', 'questions for the doctor')}</h2>
                      <ul class="v10-qs">
                        ${s.questions.map(q => html`<li>${nbs(q)}</li>`)}
                      </ul>
                    </section>`
                  : null
              }
              <p class="v10-label foot">
                ${L('только из ваших записей. не медицинский вывод', 'only from your entries. not a medical conclusion')}
              </p>`
          : html`<section class="v10-card">
              <${Mascot} mood="calm" size=${56} />
              <h2 class="v10-title">${L('пока пусто', 'nothing yet')}</h2>
              <p class="v10-body2">
                ${L('сводка собирается из ежедневных отметок', 'the summary is built from daily check-ins')}
              </p>
              ${Btn(
                'pri',
                () => {
                  go('today');
                  startFlow(todayK());
                },
                L('отметить сегодня', 'check in for today'),
              )}
            </section>`
      }
    </div>`;
}
function BigSummary() {
  const s = sum10(U.docN);
  const meds = s.meds.filter(m => m.due || m.text);
  return html`<${Head}
      title=${L('сводка', 'summary')}
      sub=${fDM(s.from) + ' – ' + fDM(s.to)}
      inner
    />
    <div class="v10-stack v10-huge" tabindex="0">
      ${feelRowsOf(s).map(x => html`<p>${nbs(L(x[1][0], x[1][1]) + ' ' + nDays(s.feel[x[0]]))}</p>`)}
      ${s.worse.length ? html`<p>${nbs(L('хуже всего: ', 'worst: ') + s.worse.join(', '))}</p>` : null}
      ${meds.map(m => html`<p>${nbs(m.m.name + ': ' + (m.text || ofTxt(m.took, m.due)))}</p>`)}
      ${s.sym.map(x => html`<p>${nbs(myName(x.s) + ': ' + ofTxt(x.days, s.checked))}</p>`)}
      ${s.questions.map(q => html`<p>${nbs(q)}</p>`)}
    </div>`;
}

// ---- settings ----
const INPUTS = () => [
  ['mixed', L('по-разному', 'mixed')],
  ['tap', L('только нажимать', 'tap only')],
  ['voice', L('больше голосом', 'mostly voice')],
  ['text', L('больше текстом', 'mostly text')],
];
function applyTheme10() {
  const r = document.documentElement;
  if (ST.theme === 'light' || ST.theme === 'dark') r.setAttribute('data-theme', ST.theme);
  else r.removeAttribute('data-theme');
}
function deleteAll() {
  const keepLang = ST.lang;
  const s = defaults();
  s.lang = keepLang;
  setST(s);
  U.ob = 'welcome';
  U.page = null;
  U.tab = 'today';
  save();
}
function Settings() {
  const v = V();
  const flag = (o, k) => x => {
    o[k] = x;
    save();
    rr();
  };
  return html`<${Head} title=${L('настройки', 'settings')} inner />
    <div class="v10-stack">
      <section class="v10-card tight" aria-label=${L('Отметка', 'Check-in')}>
        <${NavRow}
          label=${L('мои симптомы', 'my symptoms')}
          sub=${myList().map(myName).join(', ') || L('не выбраны', 'none chosen')}
          go=${() => open('set-sym')}
        />
        <${NavRow}
          label=${L('лекарства', 'medications')}
          sub=${
            medList()
              .map(m => m.name)
              .join(', ') || L('нет', 'none')
          }
          go=${() => open('set-med')}
        />
        <${NavRow}
          label=${L('как удобнее отмечать', 'how you prefer to mark')}
          sub=${(INPUTS().find(x => x[0] === v.input) || INPUTS()[0])[1]}
          go=${() => open('set-input')}
        />
      </section>
      <section class="v10-card tight" aria-label=${L('Удобство', 'Comfort')}>
        <${SwitchRow}
          label=${L('простой экран', 'simple screen')}
          sub=${L('для тяжелого дня: только голос', 'for a hard day: voice only')}
          on=${v.simple}
          set=${x => {
            setSimple(x);
            if (x) {
              U.page = null;
              U.tab = 'today';
            }
          }}
        />
        <${SwitchRow}
          label=${L('крупный текст', 'large text')}
          on=${!!ST.bigText}
          set=${flag(ST, 'bigText')}
        />
        <${SwitchRow}
          label=${L('вибрация при нажатии', 'vibration on tap')}
          on=${ST.comfort.haptic !== false}
          set=${flag(ST.comfort, 'haptic')}
        />
      </section>
      <section class="v10-card">
        <p class="v10-label">${L('тема', 'theme')}</p>
        <${Seg}
          label=${L('Тема', 'Theme')}
          val=${ST.theme || 'system'}
          set=${x => {
            ST.theme = x;
            save();
            applyTheme10();
            rr();
          }}
          items=${[
            ['system', L('системная', 'system')],
            ['light', L('светлая', 'light')],
            ['dark', L('темная', 'dark')],
          ]}
        />
        <p class="v10-label">${L('язык', 'language')}</p>
        <${Seg}
          label=${L('Язык', 'Language')}
          val=${ST.lang}
          set=${x => {
            ST.lang = x;
            ST.langSet = true;
            save();
            rr();
          }}
          items=${[
            ['ru', 'Русский'],
            ['en', 'English'],
          ]}
        />
      </section>
      <section class="v10-card tight">
        ${
          ST.demo
            ? html`<${NavRow}
                label=${L('выйти из примера', 'leave the sample')}
                go=${exitSample}
              />`
            : html`<${NavRow}
                label=${L('посмотреть пример данных', 'view sample data')}
                go=${() => {
                  enterSample();
                  save();
                  U.page = null;
                  U.tab = 'today';
                  rr();
                }}
              />`
        }
      </section>
      ${Btn(
        'ton',
        () => {
          U.sheet = {
            type: 'confirm',
            title: L('удалить все записи?', 'delete all entries?'),
            sub: L('это нельзя отменить', 'this can’t be undone'),
            a: { kind: 'dan', label: L('удалить все', 'delete all'), fn: deleteAll },
            b: { label: L('оставить записи', 'keep entries') },
          };
          rr();
        },
        L('удалить все записи', 'delete all entries'),
      )}
      <p class="v10-label foot">
        ${L('все записи хранятся только на этом устройстве. не медицинское приложение', 'all entries are stored only on this device. not a medical app')}
      </p>
    </div>`;
}
function InputPage() {
  const v = V();
  return html`<${Head} title=${L('как удобнее отмечать', 'how you prefer to mark')} inner />
    <div class="v10-stack">
      <div class="v10-opts" role="group" aria-label=${L('Способ отметки', 'Way to mark')}>
        ${INPUTS().map(
          ([k, n]) =>
            html`<${Opt}
              label=${n}
              on=${v.input === k}
              pick=${() => {
                v.input = k;
                save();
                rr();
              }}
            />`,
        )}
      </div>
      <p class="v10-label foot">
        ${L('все в приложении можно сделать нажатиями, без голоса и текста', 'everything in the app can be done by tapping, without voice or text')}
      </p>
    </div>`;
}

function SymChips({ from }) {
  const v = V();
  const sel = v.my;
  const full = sel.length >= MAX_MY;
  const toggle = k => {
    const i = sel.indexOf(k);
    if (i >= 0) sel.splice(i, 1);
    else if (!full) sel.push(k);
    else return announce(L('это максимум, 5 из 5', 'that’s the maximum, 5 of 5'));
    save();
    rr();
  };
  const keys = [...CATALOG, ...Object.keys(ST.custom || {}).filter(k => k.startsWith('c_'))];
  return html`<div class="v10-wrap" role="group" aria-label=${L('Симптомы', 'Symptoms')}>
    ${keys.map(k => {
      const on = sel.includes(k);
      return html`<${Chip}
        label=${myName(k)}
        on=${on}
        dim=${full && !on}
        pick=${() => toggle(k)}
      />`;
    })}
    ${
      full
        ? null
        : Btn('ton sm', () => open('own', { from }), L('свое', 'my own'), { icon: 'plus' })
    }
  </div>`;
}
const symSub = () => {
  const n = V().my.length;
  return n >= MAX_MY
    ? L('это максимум, 5 из 5', 'that’s the maximum, 5 of 5')
    : L('будете отмечать это каждый день', 'you’ll mark these every day');
};
function OwnSymptom() {
  const [text, setText] = useState('');
  const [err, setErr] = useState(false);
  const m = text.match(/^(.*?)(?:,?\s*(когда|после|если|when|after|if)\s+(.*))?$/i);
  const name = (m && m[1] ? m[1] : text).trim();
  const ctx = m && m[3] ? m[2] + ' ' + m[3] : null;
  const add = () => {
    if (!name) return setErr(true);
    const v = V();
    const k = addCustom(name);
    if (v.my.length < MAX_MY) v.my.push(k);
    save();
    back();
  };
  return html`<div class="v10-fill">
    <${Head} title=${L('свой симптом', 'my own symptom')} inner />
    <div class="v10-stack">
      <h2 class="v10-display">${L('как вы это называете?', 'what do you call it?')}</h2>
      <p class="v10-body2">
        ${L('своими словами, как говорите врачу или близким', 'in your own words, the way you tell your doctor or family')}
      </p>
      <label class="v10-field"
        ><span class="v10-sr">${L('Название симптома', 'Symptom name')}</span>
        <input
          class="v10-box"
          value=${text}
          onInput=${e => {
            setText(e.target.value);
            setErr(false);
          }}
          placeholder=${L('например, нога отнимается', 'for example, my leg gives way')}
          autocomplete="off"
          aria-invalid=${err ? 'true' : 'false'}
      /></label>
      ${err ? html`<p class="v10-label v10-err" role="alert">${L('введите название', 'enter a name')}</p>` : null}
      ${
        name
          ? html`<${Banner}
              tone="state"
              title=${L('в списке будет ', 'the list will show ') + qt(name)}
              sub=${
                ctx
                  ? qt(ctx) +
                    L(
                      ' запишу как обстоятельство, а не как причину',
                      ' is saved as a circumstance, not as a cause',
                    )
                  : null
              }
              ai=${!!ctx}
            />`
          : null
      }
    </div>
    <div class="v10-actions">${Btn('pri', add, L('добавить', 'add'))}</div>
  </div>`;
}
function MedPage() {
  const cur = U.arg && U.arg.id ? medList().find(x => x.id === U.arg.id) : null;
  const known = cur && SCHED10.some(x => x[0] === cur.sched);
  const [name, setName] = useState(cur ? cur.name : '');
  const [sched, setSched] = useState(known ? cur.sched : 'daily');
  const [days, setDays] = useState(cur && cur.days ? cur.days.slice() : []);
  const [first, setFirst] = useState(
    cur && cur.sched === 'other' && cur.from && !medDue(cur, todayK()) ? 'tomorrow' : 'today',
  );
  const [every, setEvery] = useState(cur && cur.every ? cur.every : 4);
  const [unit, setUnit] = useState(cur && cur.unit ? cur.unit : 'w');
  const [last, setLast] = useState(cur && cur.last ? cur.last : '');
  const [err, setErr] = useState(null);
  const more = useRef(null);
  const pick = k => {
    setSched(k);
    if (err === 'days') setErr(null);
    // the details open under the list: bring them into view
    if (k === 'other' || k === 'days' || k === 'rare')
      setTimeout(() => {
        if (more.current)
          more.current.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'nearest' });
      }, 60);
  };
  const done = () => {
    if (!name.trim()) return setErr('name');
    if (sched === 'days' && !days.length) return setErr('days');
    const m = cur || addMed(name, sched);
    m.name = name.trim();
    m.sched = sched;
    for (const f of ['days', 'from', 'every', 'unit', 'last']) delete m[f];
    if (sched === 'days') m.days = WEEK.filter(d => days.includes(d));
    if (sched === 'other') m.from = first === 'today' ? todayK() : dk(addD(fromDk(todayK()), 1));
    if (sched === 'rare') {
      m.every = every;
      m.unit = unit;
      if (last) m.last = last;
    }
    save();
    back();
  };
  const ErrLine = t => html`<p class="v10-label v10-err" role="alert">${t}</p>`;
  let details = null;
  if (sched === 'other')
    details = html`<section class="v10-card tight v10-more">
      <p class="v10-strong" id="v10-first">${L('следующий прием', 'next dose')}</p>
      <${Seg}
        label=${L('Следующий прием', 'Next dose')}
        val=${first}
        set=${setFirst}
        items=${[
          ['today', L('сегодня', 'today')],
          ['tomorrow', L('завтра', 'tomorrow')],
        ]}
      />
    </section>`;
  else if (sched === 'days')
    details = html`<section class="v10-card tight v10-more">
      <p class="v10-strong" id="v10-days">${L('в какие дни?', 'which days?')}</p>
      <div class="v10-wrap v10-week" role="group" aria-labelledby="v10-days">
        ${WEEK.map(
          d =>
            html`<${Chip}
              label=${wdName(d)}
              on=${days.includes(d)}
              pick=${() => {
                setDays(days.includes(d) ? days.filter(x => x !== d) : days.concat(d));
                setErr(null);
              }}
            />`,
        )}
      </div>
      ${err === 'days' ? ErrLine(L('выберите хотя бы один день', 'pick at least one day')) : null}
    </section>`;
  else if (sched === 'rare')
    details = html`<section class="v10-card tight v10-more">
      <p class="v10-strong" id="v10-every" aria-live="polite">${everyTxt(every, unit)}</p>
      <${Seg}
        label=${L('Недели или месяцы', 'Weeks or months')}
        val=${unit}
        set=${u => {
          setUnit(u);
          if (!EVERY[u].includes(every)) setEvery(u === 'm' ? 6 : 4);
        }}
        items=${[
          ['w', L('недели', 'weeks')],
          ['m', L('месяцы', 'months')],
        ]}
      />
      <div class="v10-wrap v10-nums" role="group" aria-labelledby="v10-every">
        ${EVERY[unit].map(n => html`<${Chip} label=${String(n)} on=${every === n} pick=${() => setEvery(n)} />`)}
      </div>
      <label class="v10-field"
        ><span class="v10-strong"
          >${L('последний прием, если помните', 'last dose, if you remember')}</span
        >
        <input
          class="v10-box"
          type="date"
          value=${last}
          max=${todayK()}
          onInput=${e => setLast(e.target.value)}
      /></label>
    </section>`;
  return html`<div class="v10-fill">
    <${Head} title=${L('лекарство', 'medication')} inner />
    <div class="v10-stack">
      <h2 class="v10-display">
        ${cur ? L('что изменить?', 'what needs changing?') : L('как называется?', 'what is it called?')}
      </h2>
      <label class="v10-field"
        ><span class="v10-sr">${L('Название', 'Name')}</span>
        <input
          class="v10-box"
          value=${name}
          onInput=${e => {
            setName(e.target.value);
            if (err === 'name') setErr(null);
          }}
          placeholder=${L('например, витамин D', 'for example, vitamin D')}
          autocomplete="off"
          aria-invalid=${err === 'name' ? 'true' : 'false'}
      /></label>
      ${err === 'name' ? ErrLine(L('введите название', 'enter a name')) : null}
      <h2 class="v10-title" id="v10-often">${L('как часто?', 'how often?')}</h2>
      <div class="v10-opts" role="group" aria-labelledby="v10-often">
        ${SCHED10.map(
          ([k, n, sub]) =>
            html`<${Opt}
              label=${L(n[0], n[1])}
              sub=${L(sub[0], sub[1])}
              on=${sched === k}
              pick=${() => pick(k)}
            />`,
        )}
      </div>
      <div ref=${more}>${details}</div>
      <p class="v10-label foot">
        ${L('только отметка приема: без доз и советов', 'only whether you took it, no doses or advice')}
      </p>
    </div>
    <div class="v10-actions">
      ${Btn('pri', done, cur ? L('сохранить', 'save') : L('добавить', 'add'))}
      ${
        cur
          ? Btn(
              'ton',
              () => {
                ST.meds = ST.meds.filter(x => x.id !== cur.id);
                save();
                announce(L('убрала ', 'removed ') + cur.name);
                back();
              },
              L('убрать лекарство', 'remove medication'),
            )
          : null
      }
    </div>
  </div>`;
}
function MedList({ from }) {
  const meds = medList();
  return html`${
    meds.length
      ? html`<section class="v10-card tight">
          ${meds.map(m => html`<${NavRow} label=${m.name} sub=${schedLine(m)} go=${() => open('med', { from, id: m.id })} />`)}
        </section>`
      : null
  }
  ${Btn('ton', () => open('med', { from }), L('добавить лекарство', 'add a medication'), { icon: 'plus' })}`;
}

// ---- onboarding: three steps, then the first check-in ----
function Onboarding() {
  const v = V();
  const step = ob => () => {
    U.ob = ob;
    U.focus = 'h1';
    rr();
  };
  const finish = () => {
    v.onboarded = true;
    v.start = todayK();
    save();
    U.tab = 'today';
    U.focus = 'h1';
    rr();
  };
  if (U.ob === 'sym')
    return html`<div class="v10-fill">
      <${StepBar} n=${1} of=${2} onBack=${step('welcome')} />
      <div class="v10-stack">
        <h1 class="v10-display" tabindex="-1">${L('что беспокоит?', 'what bothers you?')}</h1>
        <p class="v10-body2" aria-live="polite">${symSub()}</p>
        <${SymChips} from=${null} />
      </div>
      <div class="v10-actions">
        ${Btn(
          'pri',
          step('med'),
          v.my.length
            ? L('дальше, выбрано ', 'next, chosen ') + v.my.length
            : L('выберу потом', 'choose later'),
        )}
      </div>
    </div>`;
  if (U.ob === 'med')
    return html`<div class="v10-fill">
      <${StepBar} n=${2} of=${2} onBack=${step('sym')} />
      <div class="v10-stack">
        <h1 class="v10-display" tabindex="-1">${L('что вы принимаете?', 'what do you take?')}</h1>
        <p class="v10-body2">${L('отметить по желанию', 'optional')}</p>
        <${MedList} from=${null} />
      </div>
      <div class="v10-actions">
        ${Btn('pri', finish, L('готово', 'done'))}
        ${medList().length ? null : Btn('ton', finish, L('не принимаю', 'I don’t take any'))}
      </div>
    </div>`;
  return html`<div class="v10-fill v10-welcome">
    <div class="v10-langrow">
      <${Seg}
        label="Language"
        val=${ST.lang}
        set=${x => {
          ST.lang = x;
          ST.langSet = true;
          save();
          rr();
        }}
        items=${[
          ['ru', 'Русский'],
          ['en', 'English'],
        ]}
      />
    </div>
    <div class="v10-hero">
      <${Mascot} mood="happy" size=${128} />
      <h1 class="v10-display" tabindex="-1">
        ${L('отмечайте, как вы, за минуту в день', 'check in on how you are, in a minute a day')}
      </h1>
    </div>
    <div class="v10-actions">
      ${Btn('pri', step('sym'), L('начать', 'start'))}
      ${Btn(
        'ton',
        () => {
          enterSample();
          save();
          U.tab = 'today';
          rr();
        },
        L('посмотреть с примером', 'try with sample data'),
      )}
      <p class="v10-label foot">
        ${L('не медицинское приложение. записи хранятся только на устройстве', 'not a medical app. entries stay on your device')}
      </p>
    </div>
  </div>`;
}

// ---- shell ----
function Tabs() {
  const items = [
    ['today', L('сегодня', 'today'), 'home', 'homeFilled'],
    ['coin', L('совпадения', 'patterns'), 'bars', 'bars'],
    ['doc', L('к врачу', 'doctor'), 'doctor', 'doctor'],
  ];
  return html`<nav class="v10-tabs" aria-label=${L('Разделы', 'Sections')}>
    ${items.map(([k, n, ic, icOn]) => {
      const on = U.tab === k && !U.page;
      return html`<button
        type="button"
        class=${'v10b v10-tab' + (on ? ' on' : '')}
        aria-current=${on ? 'page' : null}
        onClick=${() => go(k)}
      >
        <span class="v10-tabpill"><${Icon} name=${on ? icOn : ic} /></span>
        <span>${n}</span>
      </button>`;
    })}
  </nav>`;
}
function Toast() {
  const t = U.toast;
  useEffect(() => {
    if (!t) return undefined;
    // the notification sits over the page, so a tap anywhere else puts it away
    const away = e => {
      if (!e.target.closest || !e.target.closest('.v10-toast')) hideToast();
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [t && t.id]);
  if (!t) return null;
  return html`<div
    class=${'v10-toast' + (t.out ? ' out' : '') + (t.warn ? ' warn' : '')}
    role="region"
    aria-label=${L('Последнее действие', 'Last action')}
    onPointerDown=${holdToast}
    onFocusIn=${holdToast}
    key=${t.id}
  >
    <span class="v10-ok" aria-hidden="true"
      ><${Icon} name=${t.warn ? 'close' : 'check'} size=${20}
    /></span>
    <div class="v10-grow">
      <p class="v10-strong">${nbs(t.title)}</p>
      ${t.sub ? html`<p class="v10-label">${nbs(t.sub)}</p>` : null}
      ${t.ai ? html`<p class="v10-label">${AI_NOTE()}</p>` : null}
    </div>
    ${
      t.undo
        ? Btn(
            'ton sm',
            () => {
              t.undo();
              haptic('undo');
              announce(L('отменила', 'undone'));
              hideToast();
            },
            t.undoLabel || L('отменить', 'undo'),
          )
        : null
    }
  </div>`;
}

export function App10() {
  const [, f] = useState(0);
  RERENDER = () => f(x => x + 1);
  const v = V();
  setLANG(ST.lang || 'en');
  document.documentElement.lang = LANG;
  const root = useRef(null);
  useEffect(() => {
    applyTheme10();
    if (ST.city && !ST.demo) fetchWx(false);
    const k = e => {
      if (e.key !== 'Escape') return;
      if (U.rec) U.rec.cancel();
      else if (U.sheet) closeSheet();
      else if (U.toast) hideToast();
      else if (U.card) {
        U.card = null;
        rr();
      } else if (U.flow && U.flow.hard) finishFlow();
      else if (U.flow) leaveFlow();
      else if (U.page) back();
    };
    document.addEventListener('keydown', k);
    // sizes that depend on the font and the width are measured again when either changes
    window.addEventListener('resize', rr);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(rr);
    return () => {
      document.removeEventListener('keydown', k);
      window.removeEventListener('resize', rr);
    };
  }, []);
  useEffect(() => {
    if (U.focus === 'h1' && root.current) {
      const h = root.current.querySelector('h1');
      if (h) h.focus({ preventScroll: false });
      U.focus = null;
    }
  });
  const ob = !v.onboarded;
  const simple = simpleOn();
  const listening = !!U.rec && !simple;
  const r = day(todayK());
  let screen;
  if (U.page === 'own') screen = html`<${OwnSymptom} />`;
  else if (U.page === 'med') screen = html`<${MedPage} key=${(U.arg && U.arg.id) || 'new'} />`;
  else if (ob) screen = html`<${Onboarding} />`;
  else if (listening) screen = html`<${Recording} />`;
  else if (U.flow) screen = html`<${CheckIn} />`;
  else if (U.page === 'all') screen = html`<${AllToday} />`;
  else if (U.page === 'settings') screen = html`<${Settings} />`;
  else if (U.page === 'big') screen = html`<${BigSummary} />`;
  else if (U.page === 'set-input') screen = html`<${InputPage} />`;
  else if (U.page === 'set-sym')
    screen = html`<${Head} title=${L('мои симптомы', 'my symptoms')} sub=${symSub()} inner />
      <div class="v10-stack"><${SymChips} from="set-sym" /></div>`;
  else if (U.page === 'set-med')
    screen = html`<${Head} title=${L('лекарства', 'medications')} inner />
      <div class="v10-stack"><${MedList} from="set-med" /></div>`;
  else if (simple) screen = html`<${Simple} />`;
  else if (U.tab === 'coin') screen = html`<${Coincidences} />`;
  else if (U.tab === 'doc') screen = html`<${Doctor} />`;
  else screen = html`<${Today} />`;
  const plain = !ob && !U.flow && !simple && !listening;
  const onToday = plain && U.tab === 'today' && !U.page;
  const showTabs = plain && (!U.page || U.page === 'all');
  const showLine =
    !ob &&
    !simple &&
    !U.page &&
    v.input !== 'tap' &&
    (onToday || !!U.flow || listening) &&
    !(U.flow && U.flow.hard);
  const docActions = plain && U.tab === 'doc' && !U.page && sum10(U.docN).checked;
  const hardDay = !!ST.worse || !!(r && r.feel && r.feel <= 2);
  const glow = U.moment
    ? 'green'
    : simple ||
        (U.flow && U.flow.hard) ||
        (U.card && U.card.type === 'safety') ||
        (onToday && hardDay)
      ? 'warm'
      : ST.demo && onToday
        ? 'blue'
        : U.page && U.page.startsWith('set')
          ? 'none'
          : 'lilac';
  const morning = askMorning() && onToday && !U.sheet;
  return html`<div
    class=${'phone v10 glow-' + glow + (simple ? ' v10-sim' : '') + (ST.bigText ? ' v10-bigtext' : '') + (LANG === 'en' ? ' v10-en' : '')}
    ref=${root}
  >
    <div class="v10-glow" aria-hidden="true"></div>
    <div class="v10-body">
      <main class="v10-scroll" id="v10-main">${screen}</main>
      <${Toast} />
    </div>
    ${
      onToday && !v.dismiss.coach1 && v.input !== 'tap' && !ST.demo
        ? html`<div class="v10-dock">
            <${Coach}
              text=${L('скажите или напишите, что заметили. я разберу сама', 'say or type what you noticed. I’ll sort it out')}
              id="coach1"
            />
          </div>`
        : null
    }
    ${
      showLine
        ? html`<div class="v10-dock">
            <${Line} flow=${!!U.flow} />
          </div>`
        : null
    }
    ${
      docActions
        ? html`<div class="v10-dock v10-pair">
            ${Btn('pri', copySummary, L('скопировать', 'copy'))}
            ${Btn('ton', () => open('big'), L('крупно', 'large'))}
          </div>`
        : null
    }
    ${showTabs ? html`<${Tabs} />` : null} ${U.moment ? html`<${Moment} />` : null}
    ${
      morning
        ? html`<div class="v10-scrim"></div>
            <div class="v10-sheet" role="dialog" aria-modal="true" aria-labelledby="v10-sh">
              <${ConfirmSheet}
                c=${{
                  title: L('вчера был простой экран', 'yesterday the simple screen was on'),
                  sub: L('вернуть обычный экран?', 'go back to the regular screen?'),
                  a: { label: L('вернуть обычный', 'back to regular'), fn: () => setSimple(false) },
                  b: {
                    label: L('оставить простой', 'keep simple'),
                    fn: () => {
                      v.dismiss['sm' + todayK()] = 1;
                      v.simpleDay = todayK();
                      save();
                    },
                  },
                }}
              />
            </div>`
        : null
    }
    <${Sheet} />
    <div id="v10-live" class="v10-sr" aria-live="polite" role="status"></div>
  </div>`;
}

/** Called from main.js before the first render. */
export function initV10() {
  const v = V();
  if (!v.onboarded) U.ob = 'welcome';
  saveS(ST);
}
