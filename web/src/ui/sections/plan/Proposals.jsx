// The proposals of "Disponi i tavoli": a card at the bottom of a phone, the
// right panel of a tablet, or the list of who changes table.
import { Glued } from '../../controls/Glued.jsx';
import { confirmMoves, keep, proposals, said, showProposal, stop } from '../../actions/proposals.js';
import { useGlass } from '../../controls/glass.js';
import { Icon } from '../../controls/Icon.jsx';
import { Panel } from '../../controls/Panel.jsx';
import { resById, rev } from '../../context.js';
import { presentMinute } from '../../moment.js';
import { wide } from '../../view.js';
import { WhoMoves } from './WhoMoves.jsx';

const notes = new WeakMap();
const about = (plan) => {
  if (!notes.has(plan)) notes.set(plan, said(plan));
  return notes.get(plan);
};

/** The tables still to be carried: in service those past are done. */
function toCarry(plan) {
  const now = presentMinute();
  return plan.moves.filter((m) => now === null || m.at >= now).length;
}

/** What tells a proposal from the best one. */
function kindOf(plan, best, i) {
  if (!i) return 'La più completa';
  if (plan.unlimited) return 'Oltre il limite di spostamenti';
  if (toCarry(plan) < toCarry(best)) return 'Meno tavoli da spostare';
  if (plan.missing.length < best.missing.length) return 'Meno gruppi senza tavolo';
  return 'Un’altra disposizione';
}

/** Why a group cannot even be planned. */
const LACKING = { time: 'manca l’ora', people: 'manca il numero di persone' };

function outOf(plan) {
  const [{ r: first, why } = {}, ...rest] = plan.missing
    .map((m) => ({ r: resById(m.id), why: m.why }))
    .filter((m) => m.r);
  if (!first) return '';
  const what = LACKING[why] ?? `${first.p} persone${first.t ? ` alle ${first.t}` : ''}`;
  const who = `${first.n}, ${what}`;
  return `Fuori: ${who}${rest.length ? ` e altri ${rest.length}` : ''}`;
}

/** The numbers of a plan and what is wrong with it. */
function Numbers({ plan, searching }) {
  void rev.value;
  const total = plan.missing.reduce((sum, m) => sum + (+resById(m.id)?.p || 0), plan.people);
  const without = plan.missing.length;
  // Checked once the search is over: meanwhile the capsule says what is wrong.
  const { over, others } = searching ? { over: '', others: [] } : about(plan);
  return (
    <>
      <span class="proposal-numbers">
        <span>
          <b>{plan.people}</b> <small>seduti su {total}</small>
        </span>
        <span class={without ? 'bad' : undefined}>
          <b>{without}</b> <small>senza tavolo</small>
        </span>
        <span>
          <b>{toCarry(plan)}</b> <small>da spostare</small>
        </span>
      </span>
      {[outOf(plan), over].filter(Boolean).map((line) => (
        <span key={line} class="proposal-line">
          <Glued text={line} />
        </span>
      ))}
      {others.length > 0 && (
        <span class="proposal-line bad">
          {others[0]}
          {others.length > 1 && ` e altri ${others.length - 1} avvisi`}
        </span>
      )}
    </>
  );
}

function Searching() {
  return (
    <>
      <p class="proposal-search">
        Cerco altre proposte…
        <button type="button" class="stop" onClick={stop}>
          Ferma
        </button>
      </p>
      <div class="proposal-bar" aria-hidden="true" />
    </>
  );
}

/** Whether the search is over and no group without a table got one. */
function nobody({ list, shown, searching, had }) {
  return !searching && !list[shown].tables.some((t) => t.p != null && !had.has(t.p) && resById(t.p));
}

function title(state) {
  const { list, shown, searching, update } = state;
  if (searching) return 'Prima proposta';
  if (nobody(state)) return 'Nessun posto';
  return update ? 'Tavoli assegnati' : `Proposta ${shown + 1} di ${list.length}`;
}

function subtitle({ list, shown, update, stopped }) {
  if (stopped) return 'Ricerca fermata';
  if (update) return 'Chi aveva un tavolo lo tiene';
  return list.length === 1 ? 'La più completa, non ce ne sono di diverse' : kindOf(list[shown], list[0], shown);
}

function Card({ state }) {
  const glass = useGlass();
  const { list, shown, searching } = state;
  const none = nobody(state);
  const arrow = (step, icon, label) => (
    <button
      type="button"
      class="round"
      // An update has no other plan to go to.
      style={(state.update || none) && !searching ? { visibility: 'hidden' } : undefined}
      aria-label={label}
      disabled={!list[shown + step]}
      onClick={() => showProposal(shown + step)}
    >
      <Icon name={icon} />
    </button>
  );
  return (
    <div class="glass proposal-card" role="region" aria-label="Proposte" ref={glass}>
      <div class="proposal-head">
        {arrow(-1, 'chevron-left', 'Proposta precedente')}
        <div>
          <h2 role="status">{title(state)}</h2>
          {searching ? <Searching /> : !none && <p>{subtitle(state)}</p>}
        </div>
        {arrow(1, 'chevron-right', 'Proposta successiva')}
      </div>
      <p class="proposal-body">
        <Numbers plan={list[shown]} searching={searching} />
      </p>
      <button type="button" class="pri" onClick={keep}>
        {none ? 'OK' : 'Tieni questa'}
      </button>
    </div>
  );
}

function Side({ state }) {
  const { list, shown, searching, update, stopped } = state;
  const none = nobody(state);
  const after = stopped ? 'Ricerca fermata' : `La ${shown + 1} è sulla pianta`;
  return (
    <Panel
      title="Proposte"
      // An empty line while searching: the words that come later push nothing down.
      subtitle={searching ? '\u00a0' : none ? undefined : after}
      docked
    >
      <div class="panel-content proposal-list">
        {list.map((plan, i) => (
          <button
            key={i}
            type="button"
            class="proposal-box"
            aria-pressed={i === shown ? 'true' : 'false'}
            onClick={() => showProposal(i)}
          >
            <span class="proposal-name">
              {searching || none ? title(state) : update ? 'Tavoli assegnati' : `Proposta ${i + 1}`}
              {i === shown && !none && <Icon name="check" />}
            </span>
            <Numbers plan={plan} searching={searching} />
          </button>
        ))}
        {/* Where the others will come, so that the first one stays still. */}
        {searching && (
          <div role="status">
            <Searching />
          </div>
        )}
        <button type="button" class="pri" onClick={keep}>
          {none ? 'OK' : searching || update ? 'Tieni questa' : `Tieni la proposta ${shown + 1}`}
        </button>
      </div>
    </Panel>
  );
}

export function Proposals() {
  // Redraw when ctx changes.
  void rev.value;
  const state = proposals.value;
  if (!state) return null;
  if (state.proposal)
    return <WhoMoves proposal={state.proposal} given={state.given} onConfirm={confirmMoves} onCancel={keep} />;
  return wide.value ? <Side state={state} /> : <Card state={state} />;
}
