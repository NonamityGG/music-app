const { contextBridge, ipcRenderer } = require('electron');
const on = (name, listener) => ipcRenderer.on('launcher:' + name, (_e, value) => listener(value));
const call = (name, value) => ipcRenderer.invoke('launcher:' + name, value);
contextBridge.exposeInMainWorld('launcher', {
  snapshot: () => call('snapshot'),
  onCatalog: (listener) => on('catalog', listener),
  onMedia: (listener) => on('media', listener),
  refresh: () => call('refresh'),
  open: (id) => call('open', id),
  pin: (id) => call('pin', id),
  media: (action) => call('media', action),
  fullscreen: () => call('fullscreen'),
  desktop: () => call('desktop'),
  close: () => call('close'),
});
contextBridge.exposeInMainWorld('rez', { onMedia: (listener) => {
  let received = false;
  on('media', (value) => { received = true; listener(value); });
  call('snapshot').then((s) => { if (!received && s?.media) listener(s.media); });
} });
