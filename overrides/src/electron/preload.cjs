const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,

  pickDirectory: () => ipcRenderer.invoke('dialog:openDirectory'),
  pickDirectories: () => ipcRenderer.invoke('dialog:openDirectories'),

  pickFiles: (options) => ipcRenderer.invoke('dialog:openFiles', options),
  openPath: (targetPath) => ipcRenderer.invoke('shell:openPath', targetPath),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  relaunchApp: () => ipcRenderer.invoke('app:relaunch'),

  getPathForFile: (file) => {
    try {
      if (webUtils && typeof webUtils.getPathForFile === 'function') {
        return webUtils.getPathForFile(file);
      }
    } catch {
      // fallback
    }
    return file.path || '';
  },
});
