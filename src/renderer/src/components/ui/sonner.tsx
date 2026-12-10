import { Toaster as Sonner, type ToasterProps } from 'sonner';

/**
 * Short messages with an action, such as "Backpack deleted. Undo". They sit at
 * the bottom of the sidebar and take their colours from our tokens, so they
 * follow light and dark mode with everything else.
 */
function Toaster(props: ToasterProps) {
  return (
    <Sonner
      position="bottom-left"
      offset={{ left: 12, bottom: 140 }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            'flex w-70 items-center gap-3 rounded-lg border border-line bg-surface-raised px-4 py-3 text-xs text-ink shadow-lg shadow-black/15 dark:shadow-black/40',
          title: 'font-normal',
          actionButton: 'shrink-0 text-sm font-medium text-focus',
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
