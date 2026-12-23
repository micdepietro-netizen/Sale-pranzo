// The name of the evening, at the top of the plan.
import { useGlass } from '../../controls/glass.js';
import { ctx, rev } from '../../context.js';

export function EveningCapsule() {
  const glass = useGlass();
  // Redraw when ctx changes.
  void rev.value;
  return (
    <div class="glass capsule evening-name" ref={glass}>
      <b>{ctx.S.name}</b>
    </div>
  );
}
