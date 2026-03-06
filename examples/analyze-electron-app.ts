/**
 * Example: Analyze an Electron app and generate native platform specs.
 *
 * This example demonstrates creating sample Electron source files,
 * running the analyzer to extract IPC channels and preload bridges,
 * then generating Swift protocol and Kotlin interface specs.
 *
 * Usage:
 *   npx ts-node examples/analyze-electron-app.ts
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

// Sample Electron main process
const MAIN_PROCESS = `
const { app, BrowserWindow, ipcMain } = require('electron');

// File operations
ipcMain.handle('file:read', async (event, filePath) => {
  const fs = require('fs').promises;
  return await fs.readFile(filePath, 'utf-8');
});

ipcMain.handle('file:write', async (event, filePath, content) => {
  const fs = require('fs').promises;
  await fs.writeFile(filePath, content, 'utf-8');
  return { success: true };
});

// Settings management
ipcMain.on('settings:update', (event, key, value) => {
  store.set(key, value);
  event.reply('settings:updated', key);
});

ipcMain.handle('settings:get', async (event, key) => {
  return store.get(key);
});

// Window management
ipcMain.handle('window:minimize', async () => {
  BrowserWindow.getFocusedWindow()?.minimize();
});

ipcMain.on('window:close', () => {
  app.quit();
});
`;

// Sample preload script
const PRELOAD_SCRIPT = `
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fileAPI', {
  readFile: (path) => ipcRenderer.invoke('file:read', path),
  writeFile: (path, content) => ipcRenderer.invoke('file:write', path, content),
});

contextBridge.exposeInMainWorld('settingsAPI', {
  get: (key) => ipcRenderer.invoke('settings:get', key),
  update: (key, value) => ipcRenderer.send('settings:update', key, value),
  onUpdated: (callback) => ipcRenderer.on('settings:updated', (_, key) => callback(key)),
});

contextBridge.exposeInMainWorld('windowAPI', {
  minimize: () => ipcRenderer.invoke('window:minimize'),
  close: () => ipcRenderer.send('window:close'),
});
`;

function main(): void {
  // Create temporary Electron app structure
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'electron-example-'));
  const srcDir = path.join(tmpDir, 'src');
  fs.mkdirSync(srcDir, { recursive: true });

  fs.writeFileSync(path.join(srcDir, 'main.js'), MAIN_PROCESS);
  fs.writeFileSync(path.join(srcDir, 'preload.js'), PRELOAD_SCRIPT);

  console.log(`Sample Electron app created at: ${tmpDir}`);
  console.log(`\nTo analyze with the CLI:`);
  console.log(`  specgen analyze ${tmpDir}`);
  console.log(`  specgen generate ${tmpDir} --platform swift --output ./specs/`);
  console.log(`  specgen generate ${tmpDir} --platform kotlin --output ./specs/`);

  // Show what the analyzer would find
  console.log('\n--- Expected IPC Channels ---\n');
  const channels = [
    { name: 'file:read', direction: 'invoke', group: 'file' },
    { name: 'file:write', direction: 'invoke', group: 'file' },
    { name: 'settings:update', direction: 'send', group: 'settings' },
    { name: 'settings:get', direction: 'invoke', group: 'settings' },
    { name: 'settings:updated', direction: 'reply', group: 'settings' },
    { name: 'window:minimize', direction: 'invoke', group: 'window' },
    { name: 'window:close', direction: 'send', group: 'window' },
  ];

  for (const ch of channels) {
    console.log(`  [${ch.direction.padEnd(7)}] ${ch.name}`);
  }

  console.log('\n--- Expected Preload Bridges ---\n');
  const bridges = ['fileAPI', 'settingsAPI', 'windowAPI'];
  for (const b of bridges) {
    console.log(`  contextBridge.exposeInMainWorld('${b}', ...)`);
  }

  // Cleanup
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('\nTemp files cleaned up.');
}

main();
