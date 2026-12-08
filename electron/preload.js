const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('todoCloud', {
  status: () => ipcRenderer.invoke('cloud:status'),
  connect: (payload) => ipcRenderer.invoke('cloud:connect', payload),
  disconnect: () => ipcRenderer.invoke('cloud:disconnect'),
  sync: (snapshot, opts) => ipcRenderer.invoke('cloud:sync', snapshot, opts),
  importJson: () => ipcRenderer.invoke('cloud:import-json'),
  onFlushRequest: (cb) => ipcRenderer.on('cloud:flush', () => cb()),
  flushed: () => ipcRenderer.send('cloud:flushed'),
  onCommand: (cb) => ipcRenderer.on('app:command', (_e, name) => cb(name)),
  notify: (payload) => ipcRenderer.send('app:notify', payload),
  onNotificationClick: (cb) => ipcRenderer.on('app:notification-click', (_e, id) => cb(id)),
  loginItem: (value) => ipcRenderer.invoke('app:login-item', value),
});
