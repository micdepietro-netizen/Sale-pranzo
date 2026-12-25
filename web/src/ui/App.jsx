// The shell: the five sections and the bottom bar.
import { Notice } from './controls/Notice.jsx';
import { TabBar } from './controls/TabBar.jsx';
import { BookingsSection } from './sections/bookings/BookingsSection.jsx';
import { EveningSection } from './sections/evening/EveningSection.jsx';
import { LiveSection } from './sections/live/LiveSection.jsx';
import { MoreSection } from './sections/more/MoreSection.jsx';
import { PlanSection } from './sections/plan/PlanSection.jsx';
import { compact, narrow, section, upright, wide } from './view.js';

export const SECTIONS = [
  { id: 'live', name: 'Live', icon: 'concierge-bell' },
  { id: 'plan', name: 'Pianta', icon: 'map' },
  { id: 'bookings', name: 'Prenotazioni', icon: 'notebook-text' },
  { id: 'evening', name: 'Serata', icon: 'clock-3' },
  { id: 'more', name: 'Altro', icon: 'ellipsis' },
];

export function App() {
  return (
    <>
      {/* Hidden rather than removed, so turning the tablet back loses nothing. */}
      <div
        class={['shell', wide.value && 'wide', compact.value && 'small', narrow.value && 'narrow']
          .filter(Boolean)
          .join(' ')}
        hidden={upright.value}
      >
        <main>
          {SECTIONS.map(({ id }) => (
            <section
              key={id}
              class="section"
              id={'section-' + id}
              role="tabpanel"
              aria-labelledby={'tab-' + id}
              hidden={section.value !== id}
            >
              {id === 'live' && section.value === id && <LiveSection />}
              {id === 'plan' && <PlanSection />}
              {id === 'bookings' && section.value === id && <BookingsSection />}
              {/* Only while shown: leaving it stops the animation. */}
              {id === 'evening' && section.value === 'evening' && <EveningSection />}
              {id === 'more' && section.value === 'more' && <MoreSection />}
            </section>
          ))}
        </main>
        <TabBar sections={SECTIONS} />
        <Notice />
      </div>
      {upright.value && <p class="turn">Gira il tablet</p>}
    </>
  );
}
