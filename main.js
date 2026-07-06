const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const { exec, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');

let mainWindow;
let adbProcess = null;
let adbPath = null;

// Find ADB on the system
function findAdb() {
  console.log('🔍 Looking for ADB...');
  
  const userProfile = process.env.USERPROFILE || '';
  const possiblePaths = [
    // Your Downloads folder (where you have it)
    path.join(userProfile, 'Downloads', 'platform-tools', 'adb.exe'),
    path.join(userProfile, 'Downloads', 'adb.exe'),
    // Common locations
    'C:\\android-sdk\\adb.exe',
    'C:\\android-sdk\\platform-tools\\adb.exe',
    'C:\\Android\\platform-tools\\adb.exe',
    'C:\\Program Files\\Android\\platform-tools\\adb.exe',
    path.join(userProfile, 'AppData', 'Local', 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
    path.join(userProfile, 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
  ];
  
  for (const p of possiblePaths) {
    try {
      if (fs.existsSync(p)) {
        console.log('✅ ADB found at:', p);
        return p;
      }
    } catch (e) {}
  }
  
  // Try to find with where command
  try {
    const { stdout } = require('child_process').execSync('where adb 2>nul', { encoding: 'utf8' });
    const lines = stdout.split('\n').filter(line => line.trim());
    if (lines.length > 0) {
      console.log('✅ ADB found in PATH:', lines[0]);
      return lines[0];
    }
  } catch (e) {}
  
  console.log('❌ ADB not found');
  return null;
}

function getAdbPath() {
  if (!adbPath) {
    adbPath = findAdb();
  }
  return adbPath;
}

// Run ADB command with full path
function runAdbCommand(command, deviceId = null) {
  return new Promise((resolve) => {
    const adb = getAdbPath();
    if (!adb) {
      resolve({ 
        success: false, 
        error: 'ADB not found. Please install Android Platform Tools.',
        output: '',
        stderr: ''
      });
      return;
    }
    
    let cmd = `"${adb}"`;
    if (deviceId) {
      cmd += ` -s ${deviceId}`;
    }
    cmd += ` ${command}`;
    
    console.log('▶️ Executing:', cmd);
    
    exec(cmd, { maxBuffer: 1024 * 1024 * 10 }, (error, stdout, stderr) => {
      if (error) {
        resolve({ 
          success: false, 
          error: error.message,
          output: stdout,
          stderr: stderr
        });
      } else {
        resolve({ 
          success: true, 
          output: stdout,
          stderr: stderr,
          error: null
        });
      }
    });
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1200,
    minHeight: 700,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    title: 'Android Diagnostic Tool',
    backgroundColor: '#0f172a'
  });

  mainWindow.loadFile('index.html');
  
  // Open DevTools for debugging
  mainWindow.webContents.openDevTools();

  mainWindow.on('closed', () => {
    mainWindow = null;
    killAdbProcess();
  });
}

// ADB Management
function killAdbProcess() {
  if (adbProcess) {
    adbProcess.kill();
    adbProcess = null;
  }
}

// Check if ADB is installed
ipcMain.handle('check-adb', async () => {
  console.log('🔍 Checking ADB installation...');
  
  const adb = getAdbPath();
  if (!adb) {
    return { 
      installed: false, 
      error: 'ADB not found. Please install Android Platform Tools.' 
    };
  }
  
  const result = await runAdbCommand('version');
  if (result.success) {
    const versionMatch = result.output.match(/Android Debug Bridge version ([\d.]+)/);
    return { 
      installed: true, 
      version: versionMatch ? versionMatch[1] : 'unknown',
      path: adb
    };
  } else {
    return { 
      installed: false, 
      error: 'ADB found but not working: ' + result.error 
    };
  }
});

// Get connected devices
ipcMain.handle('get-devices', async () => {
  console.log('🔍 Scanning for devices...');
  
  const result = await runAdbCommand('devices -l');
  
  if (!result.success) {
    return { success: false, error: result.error, devices: [] };
  }
  
  const lines = result.output.split('\n').filter(line => line.trim());
  const devices = [];
  
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].trim().split(/\s+/);
    if (parts.length >= 2) {
      const deviceInfo = {
        id: parts[0],
        status: parts[1],
        model: '',
        product: '',
        manufacturer: ''
      };
      
      // Parse device info
      for (let j = 2; j < parts.length; j++) {
        if (parts[j].startsWith('model:')) {
          deviceInfo.model = parts[j].substring(6);
        }
        if (parts[j].startsWith('product:')) {
          deviceInfo.product = parts[j].substring(8);
        }
      }
      
      // Only add if device is connected/authorized
      if (deviceInfo.status === 'device' || deviceInfo.status === 'unauthorized') {
        devices.push(deviceInfo);
      }
    }
  }
  
  console.log(`✅ Found ${devices.length} device(s)`);
  return { success: true, devices };
});

// Execute ADB command
ipcMain.handle('adb-command', async (event, command, deviceId) => {
  return await runAdbCommand(command, deviceId);
});

// Get device system info
ipcMain.handle('get-device-info', async (event, deviceId) => {
  const commands = {
    manufacturer: 'shell getprop ro.product.manufacturer',
    model: 'shell getprop ro.product.model',
    brand: 'shell getprop ro.product.brand',
    androidVersion: 'shell getprop ro.build.version.release',
    sdkVersion: 'shell getprop ro.build.version.sdk',
    buildNumber: 'shell getprop ro.build.display.id',
    securityPatch: 'shell getprop ro.build.version.security_patch',
    bootloader: 'shell getprop ro.bootloader',
    memory: 'shell cat /proc/meminfo | grep MemTotal'
  };

  const results = {};
  
  for (const [key, cmd] of Object.entries(commands)) {
    const result = await runAdbCommand(cmd, deviceId);
    results[key] = { 
      output: result.success ? result.output.trim() : 'Unknown',
      error: result.error
    };
  }
  
  return results;
});

// Get battery info
ipcMain.handle('get-battery-info', async (event, deviceId) => {
  const result = await runAdbCommand('shell dumpsys battery', deviceId);
  
  if (!result.success) {
    return null;
  }
  
  const info = {};
  const lines = result.output.split('\n');
  for (const line of lines) {
    if (line.includes(':')) {
      const [key, value] = line.split(':').map(s => s.trim());
      info[key] = value;
    }
  }
  return info;
});

// Get real-time telemetry
ipcMain.handle('get-telemetry', async (event, deviceId) => {
  const result = await runAdbCommand('shell dumpsys cpuinfo', deviceId);
  
  if (!result.success) {
    return { cpuUsage: 0 };
  }
  
  const lines = result.output.split('\n');
  let total = 0;
  let count = 0;
  
  for (const line of lines) {
    if (line.includes('%')) {
      const match = line.match(/(\d+)%/);
      if (match) {
        total += parseInt(match[1]);
        count++;
      }
    }
  }
  
  const cpuUsage = count > 0 ? Math.round(total / count) : 0;
  
  return {
    cpuUsage: cpuUsage,
    timestamp: Date.now()
  };
});

// Get logcat
ipcMain.handle('get-logcat', async (event, deviceId, filter = '') => {
  const result = await runAdbCommand(`logcat -d ${filter}`, deviceId);
  
  return {
    success: result.success,
    logs: result.success ? result.output : 'No logs available',
    error: result.error
  };
});

// Clear logcat
ipcMain.handle('clear-logcat', async (event, deviceId) => {
  const result = await runAdbCommand('logcat -c', deviceId);
  return { success: result.success };
});

// Run diagnostic test
ipcMain.handle('run-diagnostic', async (event, deviceId, testType) => {
  const tests = {
    cpu: 'shell cat /proc/cpuinfo',
    memory: 'shell dumpsys meminfo',
    battery: 'shell dumpsys battery',
    network: 'shell dumpsys connectivity',
    display: 'shell dumpsys display',
    audio: 'shell dumpsys audio',
    sensors: 'shell dumpsys sensorservice',
    storage: 'shell df -h'
  };
  
  const command = tests[testType] || tests.cpu;
  const result = await runAdbCommand(command, deviceId);
  
  return {
    success: result.success,
    testType,
    output: result.success ? result.output : 'Test failed',
    error: result.error
  };
});

// Run stress test
ipcMain.handle('run-stress-test', async (event, deviceId, duration) => {
  const stressCmd = `shell "for i in 1 2 3 4 5 6; do yes > /dev/null & done; sleep ${duration}; pkill yes"`;
  const result = await runAdbCommand(stressCmd, deviceId);
  
  return {
    success: result.success,
    output: result.success ? result.output : 'Stress test failed',
    error: result.error
  };
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
    killAdbProcess();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});