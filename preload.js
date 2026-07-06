const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // ADB Management
  checkAdb: () => ipcRenderer.invoke('check-adb'),
  getDevices: () => ipcRenderer.invoke('get-devices'),
  adbCommand: (command, deviceId) => ipcRenderer.invoke('adb-command', command, deviceId),
  
  // Device Info
  getDeviceInfo: (deviceId) => ipcRenderer.invoke('get-device-info', deviceId),
  getBatteryInfo: (deviceId) => ipcRenderer.invoke('get-battery-info', deviceId),
  getTelemetry: (deviceId) => ipcRenderer.invoke('get-telemetry', deviceId),
  getMemoryInfo: (deviceId) => ipcRenderer.invoke('get-memory-info', deviceId),
  
  // Logcat
  getLogcat: (deviceId, filter) => ipcRenderer.invoke('get-logcat', deviceId, filter),
  clearLogcat: (deviceId) => ipcRenderer.invoke('clear-logcat', deviceId),
  
  // Diagnostics
  runDiagnostic: (deviceId, testType) => ipcRenderer.invoke('run-diagnostic', deviceId, testType),
  runStressTest: (deviceId, duration) => ipcRenderer.invoke('run-stress-test', deviceId, duration),
  
  // Listeners
  onTelemetryUpdate: (callback) => {
    ipcRenderer.on('telemetry-update', (event, data) => callback(data));
  }
});