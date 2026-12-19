// Minimal, fixed API for the renderer. No Node access is exposed.
const { contextBridge, ipcRenderer } = require('electron');

const INVOKE = new Set(['vault:set', 'vault:delete', 'vault:status', 'vault:dataKey', 'net:request', 'net:abort']);
const EVENTS = new Set(['net:chunk']);

contextBridge.exposeInMainWorld('plElectron', {
  invoke: (channel, payload) => {
    if (!INVOKE.has(channel)) return Promise.reject(new Error('blocked channel'));
    return ipcRenderer.invoke(channel, payload);
  },
  on: (channel, cb) => {
    if (!EVENTS.has(channel)) return () => {};
    const h = (_e, p) => cb(p);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  },
});
