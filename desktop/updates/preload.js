// The Updates window's only bridge to Riyeser Payroll: the updates:* answers (updates/client.js), nothing else.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  call: async (channel, ...args) => {
    if (!/^updates:[a-zA-Z]+$/.test(String(channel))) throw new Error('Not available here.');
    const r = await ipcRenderer.invoke(channel, ...args);
    if (!r.ok) throw new Error(r.error);
    return r.data;
  },
});
