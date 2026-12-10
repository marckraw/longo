import { ChevronDown, ChevronRight, Ellipsis, Plus } from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import type { Group } from '@shared/types.ts';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { deleteGroup, newSession, setGroupCollapsed } from '@/lib/actions.ts';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store.ts';

interface MenuParts {
  Item: ComponentType<{
    onClick?: () => void;
    disabled?: boolean;
    variant?: 'default' | 'destructive';
    children?: ReactNode;
  }>;
  Separator: ComponentType;
}

interface GroupHeadingProps {
  group: Group;
  sessionCount: number;
  /** True when a session in this group is waiting for an answer */
  needsYou: boolean;
  /** True while a dragged session is over this group */
  dropTarget: boolean;
}

function closeAllLabel(count: number): string {
  if (count === 0) {
    return 'Close all sessions…';
  }
  return count === 1 ? 'Close its session…' : `Close all ${count} sessions…`;
}

/** The same items serve the dots menu and the right-click menu. */
function GroupMenuItems({
  group,
  sessionCount,
  parts,
}: {
  group: Group;
  sessionCount: number;
  parts: MenuParts;
}) {
  const openDialog = useAppStore((state) => state.openDialog);
  const { Item, Separator } = parts;
  return (
    <>
      <Item onClick={() => void newSession(group.id)}>New session here</Item>
      <Item onClick={() => openDialog({ kind: 'edit-group', groupId: group.id })}>Edit group…</Item>
      <Item onClick={() => void setGroupCollapsed(group, !group.collapsed)}>
        {group.collapsed ? 'Expand' : 'Collapse'}
      </Item>
      <Separator />
      <Item
        disabled={sessionCount === 0}
        onClick={() => openDialog({ kind: 'close-all', groupId: group.id })}
      >
        {closeAllLabel(sessionCount)}
      </Item>
      <Item variant="destructive" onClick={() => void deleteGroup(group)}>
        Delete group
      </Item>
    </>
  );
}

export function GroupHeading({ group, sessionCount, needsYou, dropTarget }: GroupHeadingProps) {
  const Chevron = group.collapsed ? ChevronRight : ChevronDown;
  const label = sessionCount === 1 ? '1 session' : `${sessionCount} sessions`;

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <div
            data-group-heading={group.name}
            className={cn(
              'group/heading flex h-7 items-center gap-1.5 rounded-md px-2',
              dropTarget && 'bg-focus-wash ring-2 ring-focus ring-inset',
            )}
          />
        }
      >
        <button
          type="button"
          aria-expanded={!group.collapsed}
          onClick={() => void setGroupCollapsed(group, !group.collapsed)}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <Chevron
            className={cn('size-3.5 shrink-0', dropTarget ? 'text-focus' : 'text-ink-faint')}
          />
          <span
            className={cn(
              'truncate text-xs font-semibold',
              dropTarget || needsYou ? 'text-ink' : 'text-ink-muted group-hover/heading:text-ink',
            )}
          >
            {group.name}
          </span>
        </button>

        {group.collapsed && (
          <span
            className="flex shrink-0 items-center gap-1.5 group-hover/heading:hidden"
            aria-label={label}
          >
            {needsYou && (
              <span
                className="size-2 rounded-full bg-state-needs-you"
                role="img"
                aria-label="Needs you"
              />
            )}
            <span className="font-keys text-xs/5 font-medium text-ink-faint">{sessionCount}</span>
          </span>
        )}

        <span className="hidden shrink-0 items-center gap-1 group-focus-within/heading:flex group-hover/heading:flex has-[[data-popup-open]]:flex">
          <button
            type="button"
            aria-label={`New session in ${group.name}`}
            onClick={() => void newSession(group.id)}
            className="rounded-sm p-0.5 text-ink-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
          >
            <Plus className="size-4" />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`More for ${group.name}`}
              className="rounded-sm p-0.5 text-ink-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
            >
              <Ellipsis className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              <GroupMenuItems
                group={group}
                sessionCount={sessionCount}
                parts={{ Item: DropdownMenuItem, Separator: DropdownMenuSeparator }}
              />
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <GroupMenuItems
          group={group}
          sessionCount={sessionCount}
          parts={{ Item: ContextMenuItem, Separator: ContextMenuSeparator }}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}
