import { useId } from 'react';
import type { Settings } from '@shared/ipc.ts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { changeSettings } from '@/lib/actions.ts';
import { useAppStore } from '@/store/app-store.ts';

interface SettingRowProps {
  name: string;
  /** One sentence saying what the setting does */
  does: string;
  on: boolean;
  onChange: (on: boolean) => void;
}

/** A setting is a row: its name, what it does, and a switch. */
function SettingRow({ name, does, on, onChange }: SettingRowProps) {
  const nameId = useId();
  const doesId = useId();
  return (
    <li className="flex items-center gap-4 rounded-sm px-3 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span id={nameId} className="text-sm font-medium">
          {name}
        </span>
        <span id={doesId} className="text-xs text-ink-muted">
          {does}
        </span>
      </div>
      <Switch
        checked={on}
        onCheckedChange={onChange}
        aria-labelledby={nameId}
        aria-describedby={doesId}
      />
    </li>
  );
}

/** The app's settings. A change takes effect at once and is kept; there is nothing to save. */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const settings = useAppStore((state) => state.settings);
  const change = (changed: Partial<Settings>): void => {
    void changeSettings({ ...settings, ...changed });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="w-120 max-w-120 gap-4 rounded-xl p-6 sm:max-w-120"
      >
        <DialogTitle className="text-lg leading-7 font-semibold">Settings</DialogTitle>
        <DialogDescription className="sr-only">
          Changes take effect at once and are kept.
        </DialogDescription>

        <section className="flex flex-col gap-1.5" aria-labelledby="settings-after-a-restart">
          <h3 id="settings-after-a-restart" className="text-xs font-medium text-ink-muted">
            After a restart
          </h3>
          <ul className="flex flex-col rounded-lg border border-line bg-surface-terminal p-1">
            <SettingRow
              name="Resume agents"
              does="A session that was running Claude Code or Codex starts it again and picks up its conversation."
              on={settings.resumeAgents}
              onChange={(resumeAgents) => change({ resumeAgents })}
            />
          </ul>
          <p className="text-xs font-medium text-ink-faint">
            Your sessions always come back. With this off, the command is typed and left for you.
          </p>
        </section>

        <section className="flex flex-col gap-1.5" aria-labelledby="settings-while-away">
          <h3 id="settings-while-away" className="text-xs font-medium text-ink-muted">
            While you are away
          </h3>
          <ul className="flex flex-col rounded-lg border border-line bg-surface-terminal p-1">
            <SettingRow
              name="Tell me when an agent needs me"
              does="macOS shows a notification when an agent asks you something or fails while you are in another app."
              on={settings.tellWhenNeeded}
              onChange={(tellWhenNeeded) => change({ tellWhenNeeded })}
            />
          </ul>
          <p className="text-xs font-medium text-ink-faint">
            The number on the Dock icon stays either way.
          </p>
        </section>

        <section className="flex flex-col gap-1.5" aria-labelledby="settings-focus">
          <h3 id="settings-focus" className="text-xs font-medium text-ink-muted">
            Focus
          </h3>
          <ul className="flex flex-col rounded-lg border border-line bg-surface-terminal p-1">
            <SettingRow
              name="Ask what I am focusing on"
              does="After 15 minutes with no focus, longo. asks. Not now puts it off for another 15."
              on={settings.askFocus}
              onChange={(askFocus) => change({ askFocus })}
            />
          </ul>
          <p className="text-xs font-medium text-ink-faint">
            The row at the top of the sidebar stays either way.
          </p>
        </section>

        <div className="flex justify-end">
          <Button type="button" autoFocus onClick={onClose} className="h-9 rounded-md px-4">
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
