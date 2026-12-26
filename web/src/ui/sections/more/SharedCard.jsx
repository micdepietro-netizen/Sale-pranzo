// "Modifica insieme" in the list of Altro: the state, who is connected, the way
// to the settings and out.
import { leaveEvening } from '../../live/connection.js';
import { live, reachable, sharing, statusText, usingCopy } from '../../live/state.js';
import { appUpdate } from '../../controls/appUpdate.js';
import { Icon } from '../../controls/Icon.jsx';
import { Row } from '../../controls/Rows.jsx';
import { ctx, rev } from '../../context.js';
import { page } from '../../view.js';
import { mayDrop, stillSending } from './waiting.js';

/** "su 31/12, sta spostando Q4": the table only if it is one of this evening. */
function doing({ serata, sel }) {
  if (!serata) return '';
  const at = sharing() && serata === live.session.name && sel ? ctx.S.tables.findIndex((t) => t.id === sel) : -1;
  return at < 0 ? `su ${serata}` : `su ${serata}, sta spostando ${ctx.A.g[at].id}`;
}

export function SharedCard({ current }) {
  void rev.value;
  const update = appUpdate.info();
  const state = update?.refused ? 'Versione non aggiornata' : statusText();
  // Inside the app the settings are the app's own page.
  const inApp = !!live.config?.fromApp && !!window.AndroidApp;
  // Without the server only this device is known to be there.
  const people = reachable() ? live.people : live.people.filter((p) => p.client === live.config?.client);
  const leave = async () => {
    if (await mayDrop('Smetti')) leaveEvening();
  };
  // The server's page has a storage of its own: what waits here would stay here.
  const useServer = async () => {
    if (await stillSending()) {
      if (!(await mayDrop('Usa il server'))) return;
      await leaveEvening();
    }
    window.AndroidApp?.reloadFromServer?.();
  };
  return (
    <>
      <div class="shared-head">
        <h3 class="more-group">Modifica insieme</h3>
        <p class={state === 'collegato' ? 'shared-state ok' : 'shared-state'} role="status">
          {state}
        </p>
      </div>
      <div class="card">
        <ul class="people" aria-label="Persone collegate" hidden={!people.length}>
          {people.map((p) => {
            const you = p.client === live.config?.client;
            return (
              <li key={p.client} class={you ? 'link you' : 'link them'}>
                <Row
                  icon="users"
                  text={p.device ? `${p.name} · ${p.device}` : p.name}
                  note={doing(p)}
                  value={you && 'tu'}
                />
              </li>
            );
          })}
        </ul>
        <div class="link gray" data-page="shared">
          <Row
            icon="server"
            text="Impostazioni collegamento"
            value={<Icon name="chevron-right" />}
            current={current === 'shared'}
            onClick={() => (inApp ? window.AndroidApp.openSettings?.() : (page.value = 'shared'))}
          />
        </div>
        {sharing() && (
          <div class="link gray">
            <Row icon="log-out" text="Smetti di modificare insieme" onClick={leave} />
          </div>
        )}
      </div>
      {update && (
        <>
          <p class="more-hint">{update.why}</p>
          {update.action && (
            <div class="card shared-copy">
              <div class="link gray">
                <Row icon="refresh-cw" text={update.action} onClick={appUpdate.open} />
              </div>
            </div>
          )}
        </>
      )}
      {usingCopy() && (
        <>
          {!update?.refused && !live.serverOld && (
            <p class="more-hint">
              Stai usando la copia del simulatore salvata nell’app, perché il server non rispondeva.
            </p>
          )}
          <div class="card shared-copy">
            <div class="link gray">
              <Row icon="refresh-cw" text="Usa la versione del server" onClick={useServer} />
            </div>
          </div>
        </>
      )}
    </>
  );
}
