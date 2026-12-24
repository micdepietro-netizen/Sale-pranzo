// The message of a page that must, or can, be updated, and what its button
// does. No DOM here: appUpdate.js ties it to the page.

import { DATA_FORMAT } from '../../sync/api.js';

/** How often the app is asked how the update is going. */
const LOOK_MS = 500;

const REFUSED = 'Il server non accetta più questa versione: le modifiche restano su questo dispositivo.';
const TRIAL = 'Questa è l’app di prova: il server non la accetta più e non si aggiorna da sola.';
const OLD_APP = 'C’è un’app nuova da installare.';
const KEPT = 'pianta e prenotazioni restano.';

const PROGRESS = {
  downloading: (s) => `Scarico l’app nuova: ${s.percent ?? 0}%`,
  checking: () => 'Controllo il file scaricato…',
  confirm: () => 'Conferma l’installazione nella finestra di Android.',
  installing: () => 'Installo l’app nuova…',
};

/** The button of the message, its sentence and the row that opens it again. */
const QUESTIONS = {
  browser: {
    title: 'Versione non aggiornata',
    text: `Il server non accetta più questa versione: la pagina si ricarica dal server e ${KEPT}`,
    action: 'Ricarica',
    row: 'Ricarica la pagina',
    why: REFUSED,
  },
  app: {
    title: 'Versione non aggiornata',
    text: `Il server non accetta più questa versione: si scarica e si installa quella nuova, ${KEPT} Alla fine l’app si chiude: riaprila.`,
    action: 'Aggiorna',
    row: 'Aggiorna l’app',
    why: REFUSED,
  },
  old: {
    title: 'Aggiorna l’app',
    text: 'C’è un’app nuova: si scarica con il browser, poi tocca il file scaricato per installarla.',
    action: 'Scarica',
    row: 'Aggiorna l’app',
    why: OLD_APP,
  },
};

const STALE = {
  title: 'Aggiorna l’app',
  text: `C’è un’app nuova: si scarica e si installa, ${KEPT} Alla fine l’app si chiude: riaprila.`,
  action: 'Aggiorna',
};

/**
 * @param {object} o
 * @param {(question: object) => Promise<boolean>} o.ask  the dialog of the app
 * @param {object} [o.app]      the bridge of the Android app, if inside it
 * @param {Location} o.location
 * @param {(text: string) => void} o.say  the line that stays while the update goes, '' to remove it
 * @param {() => void} o.redraw  what info() returns has changed
 */
export function updateMessage({ ask, app, location, say, redraw, later = (fn, ms) => setTimeout(fn, ms) }) {
  let refused = false;
  let asking = false;
  let following = false;

  /**
   * 'browser', or what the app can do: 'app' updates itself, 'trial' never
   * does, 'old' is v3.0.1, which only loads this page from the server.
   */
  const kind = () => {
    if (!app) return 'browser';
    if (typeof app.updateApp === 'function') return app.canUpdate() ? 'app' : 'trial';
    return typeof app.appVersion === 'function' ? 'old' : 'browser';
  };
  const oldApp = () => kind() === 'old' && /^https?:$/.test(location.protocol);
  /**
   * The server's page shown inside an app whose own copy is of an older format:
   * it works, but the app is to be updated.
   */
  const staleApp = () => kind() === 'app' && app.dataFormat?.() < DATA_FORMAT;
  const look = () => JSON.parse(app.updateState());

  async function confirm(question) {
    if (asking) return false;
    asking = true;
    const yes = await ask({ ...question, main: true });
    asking = false;
    return yes;
  }

  async function open() {
    // An app behind the page it shows is not refused: it is only offered the new one.
    const question = !refused && staleApp() ? STALE : QUESTIONS[kind()];
    if (!question || following || !(await confirm(question))) return;
    if (kind() === 'browser') location.reload();
    // v3.0.1 keeps in its window every address that starts with its server's:
    // with a user in it, this one goes to the browser of the device.
    else if (kind() === 'old') location.assign(`${location.protocol}//app@${location.host}/simulatore-sale.apk`);
    else update();
  }

  function update() {
    app.updateApp();
    follow();
  }

  /** Looks at the app until it has nothing more to say. */
  async function follow() {
    following = true;
    let explained = false;
    for (;;) {
      const state = look();
      if (state.state === 'idle') break;
      if (state.state === 'failed') {
        following = false;
        say('');
        const again = { title: 'Aggiornamento non riuscito', text: state.message, action: 'Riprova' };
        if (await confirm(again)) update();
        return;
      }
      if (state.state !== 'permission') {
        explained = false;
        say(PROGRESS[state.state]?.(state) ?? '');
      } else if (!explained) {
        explained = true;
        const yes = await confirm({
          title: 'Permesso per installare',
          text: 'Android chiede di permettere a questa app di installare il suo aggiornamento: attiva l’interruttore e torna qui.',
          action: 'Apri impostazioni',
        });
        if (!yes) {
          app.cancelUpdate();
          break;
        }
        app.allowInstall();
      }
      await new Promise((resolve) => later(resolve, LOOK_MS));
    }
    following = false;
    say('');
  }

  return {
    open,

    /** The server answered 426: the message comes by itself the first time. */
    refused() {
      if (refused) return;
      refused = true;
      redraw();
      if (kind() !== 'trial') open();
    },

    /** At the start of the page. */
    start() {
      if (kind() === 'app' && look().state !== 'idle') follow();
      else if (oldApp() || staleApp()) open();
    },

    /** What Altro says, with the row that opens the message; null for nothing. */
    info() {
      if (!refused && !oldApp() && !staleApp()) return null;
      if (kind() === 'trial') return { refused, why: TRIAL, action: null };
      const { why, row } = QUESTIONS[kind()];
      return { refused, why: refused ? why : OLD_APP, action: row };
    },
  };
}
