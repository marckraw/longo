import { BookOpen } from 'lucide-react';
import { AGENT_NAMES, countText, plural, toldSkills } from '@shared/toolkit.ts';
import { toggleToolkit } from '@/lib/toolkit-actions.ts';
import { cn } from '@/lib/utils';
import { useToolkitStore } from '@/store/toolkit-store.ts';

/** How much the agent in this session has, in the pane bar. A dot says it is out of date. */
export function ToolkitButton() {
  const current = useToolkitStore((state) => state.current);
  const open = useToolkitStore((state) => state.open);
  if (!current) {
    return null;
  }
  const { toolkit, change } = current;
  const count = countText(toolkit);
  const given = toldSkills(toolkit.skills ?? []).length;
  return (
    <button
      type="button"
      data-toolkit-button
      aria-pressed={open}
      aria-label={`Toolkit of ${AGENT_NAMES[toolkit.agent]}${count === '' ? '' : `: ${count}`}${change ? ', out of date' : ''}`}
      onClick={toggleToolkit}
      className={cn(
        'ml-auto flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1 text-xs font-medium outline-none no-drag hover:bg-surface-selected hover:text-ink focus-visible:ring-2 focus-visible:ring-focus',
        open ? 'bg-surface-selected text-ink' : 'text-ink-muted',
      )}
    >
      {change ? (
        <span className="size-2 rounded-full bg-state-needs-you" data-toolkit-dot />
      ) : (
        <BookOpen className="size-3.5 text-ink-muted" />
      )}
      {change ? `${plural(given, 'skill')} given` : count === '' ? 'Toolkit' : count}
    </button>
  );
}
