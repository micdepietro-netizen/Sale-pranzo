// Altro: a list of pages. A phone shows one of the two, a tablet both.
import { useLayoutEffect, useRef } from 'preact/hooks';
import { layoutToText } from '../../../state/layouttext.js';
import { isChanged, isOpen } from '../../../state/evenings.js';
import { loadLayout } from '../../actions/layout.js';
import { Back } from '../../controls/Back.jsx';
import { Icon } from '../../controls/Icon.jsx';
import { Row } from '../../controls/Rows.jsx';
import { TextPage } from '../../controls/TextPage.jsx';
import { ctx, rev } from '../../context.js';
import { live } from '../../live/state.js';
import { busy, page, section, wide } from '../../view.js';
import { card, openName, problem, useEvenings, when } from './evenings.js';
import { EveningsPage } from './EveningsPage.jsx';
import { SaveButton } from './SaveButton.jsx';
import { ServerForm } from './ServerForm.jsx';
import { SharedCard } from './SharedCard.jsx';
import { SpacesPage } from './SpacesPage.jsx';
import { UpdatesCard } from './UpdatesCard.jsx';

const PAGES = {
  evenings: { title: 'Serate salvate', Body: EveningsPage },
  spaces: { title: 'Spazi minimi', Body: SpacesPage },
  shared: { title: 'Impostazioni collegamento', Body: ServerForm },
  // Its own page, with its header and way back.
  layout: { title: 'Copia o carica la disposizione', Text: LayoutText },
};
/** What was written in the text of the layout of an evening, until its page is closed: {name, text}. */
let written;
page.subscribe((id) => {
  if (id !== 'layout') written = undefined;
});
function LayoutText({ title }) {
  const load = (text) => {
    const error = loadLayout(text);
    if (error !== undefined) return error;
    page.value = null;
    section.value = 'plan';
  };
  return (
    <TextPage
      title={title}
      text={written && written.name === ctx.S.name ? written.text : layoutToText(ctx.S.tables)}
      onWrite={(text) => (written = { name: ctx.S.name, text })}
      onLoad={load}
      onClose={() => (page.value = null)}
      busy={!!busy.value}
      beside={wide.value}
    />
  );
}

/** Shown beside the list on a tablet when no page is chosen. */
const FIRST = 'spaces';

/** A row that opens a page, with its colored icon. */
function Link({ id, icon, tint, value, current }) {
  return (
    <div class={`link ${tint}`} data-page={id}>
      <Row
        icon={icon}
        text={PAGES[id].title}
        value={
          <>
            {value}
            <Icon name="chevron-right" />
          </>
        }
        current={current === id}
        onClick={() => (page.value = id)}
      />
    </div>
  );
}

/** The groups of the list, one after the other: new ones go in here. */
function List({ current }) {
  void rev.value;
  const evenings = useEvenings();
  const { name } = ctx.S;
  // The server's open evening is always saved; this device's may have changed.
  const shown = live.api ? openName() === name : isOpen(ctx.S);
  const open = shown && evenings.find((e) => e.name === name);
  let saved = open?.savedAt ? `salvata ${when(open.savedAt, true)}` : 'non ancora salvata';
  if (!live.api && isChanged(ctx.S)) saved = 'modifiche non salvate';
  return (
    <>
      <h3 class="more-group">Serata aperta</h3>
      <div class="card">
        <div class="link action">
          <Row
            icon="calendar-days"
            text={
              // Over the whole row but "Salva": date and name of an evening saved or not.
              <button
                type="button"
                class="open-edit"
                onClick={() => {
                  page.value = 'evenings';
                  card.value = 'open';
                }}
              >
                {name}
              </button>
            }
            note={saved}
            value={
              <>
                <SaveButton type="button" class="mini" name={name} />
                <Icon name="chevron-right" />
              </>
            }
          />
        </div>
        <Link id="evenings" icon="bookmark" tint="rettangolare" value={String(evenings.length)} current={current} />
      </div>
      {problem.value && (
        <p class="more-problem" role="alert">
          {problem.value}
        </p>
      )}
      <SharedCard current={current} />
      <h3 class="more-group">Regole e dati</h3>
      <div class="card">
        <Link id="spaces" icon="ruler" tint="ink" current={current} />
        <Link id="layout" icon="file-text" tint="gray" current={current} />
      </div>
      <UpdatesCard />
    </>
  );
}

export function MoreSection() {
  const tablet = wide.value;
  const open = page.value;
  const shown = open ?? (tablet ? FIRST : null);
  const root = useRef(null);
  // On a phone the focus follows: to the way back, then to the row it left.
  const last = useRef(open);
  useLayoutEffect(() => {
    const from = last.current;
    last.current = open;
    if (
      tablet ||
      from === open ||
      (document.activeElement !== document.body && root.current.contains(document.activeElement))
    )
      return;
    const to = open ? '.back button' : `[data-page="${from}"] button`;
    root.current.querySelector(to)?.focus({ preventScroll: true });
  }, [open, tablet]);
  const current = shown && PAGES[shown];
  return (
    <div class={tablet ? 'more two' : 'more'} ref={root}>
      {(tablet || !current) && (
        <div class="more-list">
          <h1>Altro</h1>
          <List current={tablet ? shown : null} />
        </div>
      )}
      {current?.Text && <current.Text title={current.title} />}
      {current?.Body && (
        <div class="more-page" key={shown}>
          <header>
            {!tablet && <Back onClick={() => (page.value = null)} />}
            <h2>{current.title}</h2>
          </header>
          <current.Body />
        </div>
      )}
      <div class="more-fade" aria-hidden="true" />
    </div>
  );
}
