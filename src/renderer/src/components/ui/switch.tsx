import { Switch as SwitchPrimitive } from '@base-ui/react/switch';
import { cn } from '@/lib/utils';

/** On is the focus colour, as a ticked box is. */
function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'relative flex h-5 w-9 shrink-0 items-center rounded-full bg-ink-faint p-0.5 transition-colors outline-none after:absolute after:-inset-2 focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface-terminal disabled:cursor-not-allowed disabled:opacity-50 data-checked:bg-focus',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="size-4 rounded-full bg-surface-raised transition-transform duration-150 data-checked:translate-x-4 data-checked:bg-on-focus motion-reduce:transition-none"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
