// The menu bar at the top of the screen. It is the one part of the app that
// macOS draws, and it is also where the keyboard shortcuts live.

import { app, Menu } from 'electron';
import type { MenuItemConstructorOptions } from 'electron';
import type { AppCommand } from '@shared/ipc.ts';

export function installMenu(
  send: (command: AppCommand) => void,
  checkForUpdates: () => void,
): void {
  const selectSession: Array<MenuItemConstructorOptions> = Array.from(
    { length: 9 },
    (_unused, index) => ({
      label: `Session ${index + 1}`,
      accelerator: `Command+${index + 1}`,
      click: () => send({ type: 'select-session', index }),
    }),
  );

  const template: Array<MenuItemConstructorOptions> = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { label: 'Check for Updates…', click: checkForUpdates },
        { type: 'separator' },
        {
          id: 'settings',
          label: 'Settings…',
          accelerator: 'Command+,',
          click: () => send({ type: 'open-settings' }),
        },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'File',
      submenu: [
        {
          label: 'New Session',
          accelerator: 'Command+T',
          click: () => send({ type: 'new-session' }),
        },
        {
          label: 'New Group…',
          accelerator: 'Shift+Command+N',
          click: () => send({ type: 'new-group' }),
        },
        { type: 'separator' },
        {
          id: 'close-session',
          label: 'Close Session',
          accelerator: 'Command+W',
          click: () => send({ type: 'close-session' }),
        },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        {
          id: 'toolkit',
          label: 'Toolkit of This Session',
          accelerator: 'Command+I',
          click: () => send({ type: 'toolkit' }),
        },
        {
          id: 'landscape',
          label: 'Skills and MCP Servers',
          accelerator: 'Shift+Command+I',
          click: () => send({ type: 'landscape' }),
        },
        { type: 'separator' },
        {
          id: 'split-beside',
          label: 'Split Right',
          accelerator: 'Command+D',
          click: () => send({ type: 'split', way: 'beside' }),
        },
        {
          id: 'split-below',
          label: 'Split Down',
          accelerator: 'Shift+Command+D',
          click: () => send({ type: 'split', way: 'below' }),
        },
        {
          id: 'show-alone',
          label: 'Show Alone or Both',
          accelerator: 'Shift+Command+Return',
          click: () => send({ type: 'show-alone' }),
        },
        { type: 'separator' },
        {
          id: 'pane-first',
          label: 'Go to the Left or Top Pane',
          accelerator: 'Alt+Command+Left',
          click: () => send({ type: 'go-to-pane', side: 'first' }),
        },
        {
          id: 'pane-second',
          label: 'Go to the Right or Bottom Pane',
          accelerator: 'Alt+Command+Right',
          click: () => send({ type: 'go-to-pane', side: 'second' }),
        },
        // Up and Down do the same for a stacked split. A menu item has one
        // shortcut, so these two are not shown: their shortcuts work all the same.
        {
          id: 'pane-first-up',
          label: 'Go to the Top Pane',
          accelerator: 'Alt+Command+Up',
          visible: false,
          click: () => send({ type: 'go-to-pane', side: 'first' }),
        },
        {
          id: 'pane-second-down',
          label: 'Go to the Bottom Pane',
          accelerator: 'Alt+Command+Down',
          visible: false,
          click: () => send({ type: 'go-to-pane', side: 'second' }),
        },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Focus',
      submenu: [
        {
          id: 'focus',
          label: 'What Are You Focusing On?…',
          accelerator: 'Shift+Command+F',
          click: () => send({ type: 'focus' }),
        },
        {
          id: 'focus-log',
          label: 'Focus Log',
          accelerator: 'Shift+Command+L',
          click: () => send({ type: 'focus-log' }),
        },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        {
          id: 'jump',
          label: 'Jump to a Session…',
          accelerator: 'Command+K',
          click: () => send({ type: 'jump' }),
        },
        { type: 'separator' },
        ...selectSession,
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
