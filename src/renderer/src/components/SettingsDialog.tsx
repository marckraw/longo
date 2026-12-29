import { MinusIcon, PlusIcon } from 'lucide-react';
import { useId } from 'react';
import { FONT_SIZE } from '@shared/font-size.ts';
import type { Settings } from '@shared/ipc.ts';
import { UNTOUCHED_AFTER, UNTOUCHED_AFTER_WORDS } from '@shared/untouched.ts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { changeSettings, setFontSize } from '@/lib/actions.ts';
import { cn } from '@/lib/utils';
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

/** The terminal's font size: minus, the size, plus. Each end switches its button off. */
function FontSizeRow({ size }: { size: number }) {
  const nameId = useId();
  const doesId = useId();
  // 96 by 32 with its line, as drawn: the line is inside the stepper's box. A
  // button at its end keeps the keys, so they are not lost to the window.
  const step =
    'h-7.5 w-8 rounded-none text-ink-muted hover:text-ink focus-visible:ring-inset data-disabled:pointer-events-none data-disabled:opacity-50';
  return (
    <li className="flex items-center gap-4 rounded-sm px-3 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span id={nameId} className="text-sm font-medium">
          Font size
        </span>
        <span id={doesId} className="text-xs text-ink-muted">
          Command + and Command − change it from anywhere, and Command 0 goes back to{' '}
          {FONT_SIZE.usual}.
        </span>
      </div>
      <div
        role="group"
        aria-labelledby={nameId}
        aria-describedby={doesId}
        className="flex shrink-0 items-center overflow-hidden rounded-md border border-line"
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Smaller text"
          disabled={size <= FONT_SIZE.smallest}
          focusableWhenDisabled
          onClick={() => void setFontSize('smaller')}
          className={step}
        >
          <MinusIcon aria-hidden />
        </Button>
        {/* A change is said aloud: the number alone would not say what it is. */}
        <span className="w-7.5 text-center text-sm font-medium tabular-nums" aria-hidden>
          {size}
        </span>
        <span role="status" className="sr-only">
          Font size {size}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Bigger text"
          disabled={size >= FONT_SIZE.largest}
          focusableWhenDisabled
          onClick={() => void setFontSize('bigger')}
          className={step}
        >
          <PlusIcon aria-hidden />
        </Button>
      </div>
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
        // The title and Done stay where they are; only the sections between them scroll.
        className="flex max-h-[calc(100%-2rem)] w-120 max-w-120 flex-col gap-4 rounded-xl p-6 sm:max-w-120"
      >
        <DialogTitle className="text-lg leading-7 font-semibold">Settings</DialogTitle>
        <DialogDescription className="sr-only">
          Changes take effect at once and are kept.
        </DialogDescription>

        <div data-settings-sections className="flex min-h-0 flex-col gap-4 overflow-y-auto">
          <section className="flex flex-col gap-1.5" aria-labelledby="settings-terminal">
            <h3 id="settings-terminal" className="text-xs font-medium text-ink-muted">
              Terminal
            </h3>
            <ul className="flex flex-col rounded-lg border border-line bg-surface-terminal p-1">
              <FontSizeRow size={settings.terminalFontSize} />
            </ul>
          </section>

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
              <SettingRow
                name="Tell me when an agent finishes"
                does="macOS shows a notification when an agent finishes its turn while you are in another app."
                on={settings.tellWhenFinished}
                onChange={(tellWhenFinished) => change({ tellWhenFinished })}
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

          <section className="flex flex-col gap-1.5" aria-labelledby="settings-tidying-up">
            <h3 id="settings-tidying-up" className="text-xs font-medium text-ink-muted">
              Tidying up
            </h3>
            <div className="flex flex-col gap-2.5 rounded-lg border border-line bg-surface-terminal px-4 pt-3.5 pb-4">
              <div className="flex flex-col gap-0.5">
                <span id="settings-untouched-after" className="text-sm font-medium">
                  Call a session untouched after
                </span>
                <span className="text-xs text-ink-muted">
                  Its row goes grey and the sidebar offers to tidy up. longo. never closes a session
                  by itself.
                </span>
              </div>
              <div className="flex gap-2" role="group" aria-labelledby="settings-untouched-after">
                {UNTOUCHED_AFTER.map((after) => (
                  <button
                    key={after}
                    type="button"
                    aria-pressed={settings.untouchedAfter === after}
                    onClick={() => change({ untouchedAfter: after })}
                    className={cn(
                      'flex h-8 items-center rounded-md border px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus',
                      settings.untouchedAfter === after
                        ? 'border-focus bg-focus-wash text-ink'
                        : 'border-line text-ink-muted hover:text-ink',
                    )}
                  >
                    {UNTOUCHED_AFTER_WORDS[after]}
                  </button>
                ))}
              </div>
            </div>
          </section>
        </div>

        <div className="flex shrink-0 justify-end">
          <Button type="button" autoFocus onClick={onClose} className="h-9 rounded-md px-4">
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
