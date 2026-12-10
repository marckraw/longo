// The app's only way to write to the log. Lint forbids console everywhere,
// so that every line has a level and one place decides where it goes.

type Level = 'info' | 'warn' | 'error';

function write(level: Level, message: string, detail?: unknown): void {
  const stream = level === 'info' ? process.stdout : process.stderr;
  const suffix =
    detail === undefined
      ? ''
      : ` ${detail instanceof Error ? (detail.stack ?? detail.message) : JSON.stringify(detail)}`;
  stream.write(`${new Date().toISOString()} ${level} ${message}${suffix}\n`);
}

export const log = {
  info: (message: string, detail?: unknown): void => write('info', message, detail),
  warn: (message: string, detail?: unknown): void => write('warn', message, detail),
  error: (message: string, detail?: unknown): void => write('error', message, detail),
};
