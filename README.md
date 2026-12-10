<p align="center"><img src="assets/banner.svg" alt="tiho: a companion for people with MS" width="100%"></p>

# tiho

a companion for people with multiple sclerosis. one input line: voice, text, a food photo. a summary for the doctor.

**[open the prototype →](https://tihoapp.github.io/tiho/)** · [all versions](https://tihoapp.github.io/tiho/versions.html)

not a medical app. it makes no diagnoses, and entries are stored only on the device.

## what it does

- **one input line** say or type how you feel, or make a photo of food. the app turns it into symptoms, meals and time, with no forms to fill.
- **patterns** it shows what tends to happen together (heat, cycle, food, sleep) and never claims a cause.
- **a summary for the doctor** symptoms in the person's own words, ready to show at an appointment.
- **built for numb fingers** large touch targets, visual press feedback, a large-text mode and full RU / EN.
- **a simple screen for hard days** one question and one large voice button. it turns on by itself after the answer "very hard".
- **no streaks** a bad day is logged like any other day, and the app never punishes it.

## versions

| url | version |
|---|---|
| no parameter, or `?v=10` | current version: one question per screen, a simple screen for hard days, icons instead of text characters, large text |
| `?v=7` | daily check-in of your own symptoms and medications, three labelled sections |
| `?v=6` | today's last three entries inside the day card |
| `?v=5b` | minimum: no context line, zero steps after saving |
| `?v=5` | weather, steps and cycle above the day card |

the plain link and the QR code always open the current version. add `&lang=en` or `&lang=ru` to set the language. to install, open the link in Safari, tap share, then add to home screen.

## project structure

```
index.html            app shell
v5.html               same shell, kept so old links and installs keep working
versions.html         version picker for testers
styles/app.css        styles for v5, v5b, v6, light and dark themes
styles/v7.css         v7 styles on the same tokens
styles/v10.css        v10 styles on the same tokens
src/
  main.js             entry point: startup order and first render
  state/store.js      shared state (stored data, UI state, language)
  core/               pure logic, no UI
    text.js           bilingual strings, typography
    dates.js          app clock, day keys, formatting
    storage.js        localStorage load and save
    catalog.js        symptoms and food catalog
    lexicon.js        free text → symptoms, food, time
    context.js        weather, steps, cycle
    entries.js        diary entries
    insights.js       coincidences, stats, doctor summary
  app/                actions and commands
    actions.js        logging, sheets, toasts
    commands.js       commands by phrase ("history", "english")
    demo.js           sample data for testers
  ui/                 Preact components
    app.js            App root, input line, chips
    day-card.js       v6 day card
    answers.js        answers shown in the main block
    blocks.js         voice, history, settings
    states.js         every Figma state, reachable by phrase
    components.js     icons, mascot, shared controls
    feedback.js       main toast
    haptics.js        visual press and release feedback
    frame.js          edit and safety cards
  v7/                 v7: daily check-in
    model.js          my symptoms, check-in, medications, coincidences, doctor summary, sample
    app.js            screens: onboarding, today, coincidences, for the doctor, settings
  v10/                v10: current version, on the v7 data model
    app.js            screens: onboarding, check-in, today, simple screen, patterns, for the doctor, settings
    icons.js          svg icons
  services/weather.js Open-Meteo, temperature only
  lib/preact.js       Preact + htm
assets/               icons, QR codes, banner
```

## tech

- plain ES modules, no build step: GitHub Pages serves the repository as is
- [Preact](https://preactjs.com) + [htm](https://github.com/developit/htm) for components, without JSX or a bundler
- ESLint and Prettier, checked in CI on every push
- data stays in `localStorage`; the only network calls are the font, the Preact bundle and the weather temperature

## run locally

```sh
npm install
npm start          # http://localhost:5173
npm run check      # lint + format check
```

---

designed and built by [Yuliya S](https://github.com/julie566)
