import { Pencil, Plus, Trash } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  CATEGORY_COLOURS,
  CATEGORY_NAME_MAX,
  categoryCounts,
  describeCategoryNameProblem,
  nextColour,
} from '@shared/focus.ts';
import type { CategoryColour, CategoryNameProblem, FocusCategory } from '@shared/focus.ts';
import { focusCount } from '@shared/focus-log.ts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { attempt, categoryColour } from '@/lib/focus-actions.ts';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store.ts';

const iconButton =
  'rounded-sm p-0.5 text-ink-muted opacity-0 outline-none group-hover:opacity-100 hover:text-ink focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-focus';

/** A category that was deleted while the dialog is open, so it can be put back. */
interface Deleted {
  category: FocusCategory;
  /** How many focuses it had */
  count: number;
}

function deletedWords({ category, count }: Deleted): string {
  if (count === 0) {
    return `${category.name} deleted.`;
  }
  return count === 1
    ? `${category.name} deleted. Its focus has no category now.`
    : `${category.name} deleted. Its ${count} focuses have no category now.`;
}

/**
 * A category being named and coloured, in its place in the list. Enter keeps
 * it, Esc drops it.
 */
function CategoryEditor({
  category,
  onDone,
}: {
  /** The category being changed, or null for a new one */
  category: FocusCategory | null;
  onDone: () => void;
}) {
  const categories = useAppStore((state) => state.focus.categories);
  const [name, setName] = useState(category?.name ?? '');
  const [colour, setColour] = useState<CategoryColour>(
    () => category?.colour ?? nextColour(categories),
  );
  const [problem, setProblem] = useState<CategoryNameProblem | null>(null);

  const keep = async (): Promise<void> => {
    const input = { name, colour };
    const result = await attempt(
      category
        ? window.api.focus.updateCategory(category.id, input)
        : window.api.focus.createCategory(input),
      'The category could not be saved.',
    );
    if (result === null || result.ok) {
      onDone();
    } else {
      setProblem(result.problem);
    }
  };

  return (
    <li
      className="flex flex-col gap-2.5 px-1.5 py-2"
      data-category-editor
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          void keep();
        } else if (event.key === 'Escape') {
          // Esc drops the change, not the whole dialog.
          event.stopPropagation();
          onDone();
        }
      }}
    >
      <input
        autoFocus
        value={name}
        maxLength={CATEGORY_NAME_MAX}
        placeholder="Its name"
        aria-label="Category name"
        aria-invalid={problem !== null}
        spellCheck={false}
        onChange={(event) => {
          setName(event.target.value);
          setProblem(null);
        }}
        onFocus={(event) => event.target.select()}
        className={cn(
          'h-9 w-full rounded-md border-2 bg-surface-raised px-3 text-sm outline-none select-text',
          problem ? 'border-state-failed' : 'border-focus',
        )}
      />
      {problem && (
        <p role="alert" className="px-1 text-xs font-medium text-state-failed">
          {describeCategoryNameProblem(problem)}
        </p>
      )}
      <div className="flex items-center gap-2 px-1" role="group" aria-label="Colour">
        {CATEGORY_COLOURS.map((option) => (
          <button
            key={option}
            type="button"
            aria-label={option}
            aria-pressed={colour === option}
            onClick={() => setColour(option)}
            className={cn(
              'flex size-6.5 items-center justify-center rounded-full border-2 outline-none focus-visible:ring-2 focus-visible:ring-focus',
              colour === option ? 'border-ink' : 'border-transparent',
            )}
          >
            <span
              className={cn('rounded-full', colour === option ? 'size-4' : 'size-4.5')}
              style={{ background: categoryColour(option) }}
            />
          </button>
        ))}
      </div>
    </li>
  );
}

/**
 * The categories a focus can be filed under: add, rename, recolour, delete.
 * Deleting does not ask first, because its focuses stay and Undo puts the
 * category back.
 */
export function CategoriesDialog({ onClose }: { onClose: () => void }) {
  const focus = useAppStore((state) => state.focus);
  const log = useAppStore((state) => state.focusLog);
  /** The id of the category being changed, 'new' for one being added, or null */
  const [editing, setEditing] = useState<string | null>(null);
  const [deleted, setDeleted] = useState<Array<Deleted>>([]);

  const counts = categoryCounts(focus.current ? [...log, focus.current] : log);

  const remove = async (category: FocusCategory): Promise<void> => {
    const count = counts.get(category.id) ?? 0;
    const removed = await attempt(
      window.api.focus.removeCategory(category.id),
      `${category.name} could not be deleted.`,
    );
    if (removed !== null) {
      setDeleted((before) => [...before, { category: removed, count }]);
    }
  };

  const undo = async (gone: Deleted): Promise<void> => {
    const restored = await attempt(
      window.api.focus.restoreCategory(gone.category),
      `${gone.category.name} could not be put back.`,
    );
    if (restored === true) {
      setDeleted((before) => before.filter((other) => other.category.id !== gone.category.id));
    } else if (restored === false) {
      // Its line stays, so it can be put back once the name is free again.
      toast(`Another category is called ${gone.category.name} now. Rename that one first.`, {
        duration: 6000,
      });
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="w-md max-w-md gap-4 rounded-xl p-6 sm:max-w-md"
        data-categories-dialog
      >
        <DialogTitle className="text-lg leading-7 font-semibold">Categories</DialogTitle>
        <DialogDescription className="sr-only">
          Add, rename, recolour and delete the categories a focus can have.
        </DialogDescription>

        <ul className="flex flex-col rounded-lg border border-line bg-surface-terminal p-1">
          {focus.categories.map((category) =>
            editing === category.id ? (
              <CategoryEditor
                key={category.id}
                category={category}
                onDone={() => setEditing(null)}
              />
            ) : (
              <li
                key={category.id}
                className="group flex items-center gap-2.5 rounded-sm px-2.5 py-2 hover:bg-surface-selected/60"
                data-category={category.name}
              >
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ background: categoryColour(category.colour) }}
                />
                <span className="min-w-0 flex-1 truncate text-sm">{category.name}</span>
                <span className="shrink-0 text-xs font-medium text-ink-faint">
                  {focusCount(counts.get(category.id) ?? 0)}
                </span>
                <button
                  type="button"
                  aria-label={`Edit ${category.name}`}
                  onClick={() => setEditing(category.id)}
                  className={iconButton}
                >
                  <Pencil className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${category.name}`}
                  onClick={() => void remove(category)}
                  className={iconButton}
                >
                  <Trash className="size-3.5" />
                </button>
              </li>
            ),
          )}
          {deleted.map((gone) => (
            <li
              key={gone.category.id}
              className="flex items-center gap-2.5 px-2.5 py-2"
              role="status"
            >
              <span className="min-w-0 flex-1 text-xs text-ink-muted">{deletedWords(gone)}</span>
              <button
                type="button"
                onClick={() => void undo(gone)}
                className="shrink-0 rounded-sm text-sm font-medium text-focus outline-none focus-visible:ring-2 focus-visible:ring-focus"
              >
                Undo
              </button>
            </li>
          ))}
          {editing === 'new' ? (
            <CategoryEditor category={null} onDone={() => setEditing(null)} />
          ) : (
            <li>
              <button
                type="button"
                onClick={() => setEditing('new')}
                className="flex w-full items-center gap-2 rounded-sm p-2 text-left text-sm text-ink-muted outline-none hover:bg-surface-selected/60 hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
              >
                <Plus className="size-3.5" />
                New category
              </button>
            </li>
          )}
        </ul>
        <p className="text-xs font-medium text-ink-faint">
          {editing === null
            ? 'A focus has one category, or none.'
            : 'Enter keeps it. Esc drops it.'}
        </p>

        <div className="flex justify-end">
          <Button type="button" onClick={onClose} className="h-9 rounded-md px-4">
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
