const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const { exec, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');

let mainWindow;
let adbProcess = null;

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
  
  // Dev tools - remove in production
  // mainWindow.webContents.openDevTools();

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
  return new Promise((resolve) => {
    exec('adb version', (error, stdout) => {
      if (error) {
        resolve({ installed: false, error: 'ADB not found. Please install Android SDK Platform Tools.' });
      } else {
        const versionMatch = stdout.match(/Android Debug Bridge version ([\d.]+)/);
        resolve({ 
          installed: true, 
          version: versionMatch ? versionMatch[1] : 'unknown',
          path: getAdbPath()
        });
      }
    });
  });
});

function getAdbPath() {
  // Common ADB locations on Windows
  const possiblePaths = [
    'C:\\Android\\platform-tools\\adb.exe',
    'C:\\Program Files\\Android\\platform-tools\\adb.exe',
    'C:\\Users\\' + os.userInfo().username + '\\AppData\\Local\\Android\\Sdk\\platform-tools\\adb.exe'
  ];
  
  for (const path of possiblePaths) {
    if (fs.existsSync(path)) {
      return path;
    }
  }
  return 'adb'; // Assume it's in PATH
}

// Get connected devices
ipcMain.handle('get-devices', async () => {
  return new Promise((resolve) => {
    exec('adb devices -l', (error, stdout) => {
      if (error) {
        resolve({ success: false, error: error.message, devices: [] });
        return;
      }
      
      const lines = stdout.split('\n').filter(line => line.trim());
      const devices = [];
      
      for (let i = 1; i < lines.length; i++) {
        const parts = lines[i].trim().split(/\s+/);
        if (parts.length >= 2 && parts[1] === 'device') {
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
          
          devices.push(deviceInfo);
        }
      }
      
      resolve({ success: true, devices });
    });
  });
});

// Execute ADB command
ipcMain.handle('adb-command', async (event, command, deviceId) => {
  return new Promise((resolve) => {
    const cmd = deviceId 
      ? `adb -s ${deviceId} ${command}`
      : `adb ${command}`;
    
    exec(cmd, { maxBuffer: 1024 * 1024 * 10 }, (error, stdout, stderr) => {
      resolve({
        success: !error,
        output: stdout,
        error: error ? error.message : null,
        stderr: stderr
      });
    });
  });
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
    cpu: 'shell cat /proc/cpuinfo | grep "Hardware" | head -1',
    cores: 'shell cat /proc/cpuinfo | grep processor | wc -l',
    memory: 'shell cat /proc/meminfo | grep MemTotal',
    battery: 'shell dumpsys battery',
    display: 'shell wm size',
    density: 'shell wm density'
  };

  const results = {};
  
  for (const [key, cmd] of Object.entries(commands)) {
    const result = await ipcMain.emit('adb-command', { 
      command: cmd, 
      deviceId 
    });
    results[key] = result;
  }
  
  return results;
});

// Get battery info
ipcMain.handle('get-battery-info', async (event, deviceId) => {
  return new Promise((resolve) => {
    const cmd = `adb -s ${deviceId} shell dumpsys battery`;
    exec(cmd, (error, stdout) => {
      if (error) {
        resolve(null);
        return;
      }
      
      const info = {};
      const lines = stdout.split('\n');
      for (const line of lines) {
        if (line.includes(':')) {
          const [key, value] = line.split(':').map(s => s.trim());
          info[key] = value;
        }
      }
      resolve(info);
    });
  });
});

// Get real-time telemetry
ipcMain.handle('get-telemetry', async (event, deviceId) => {
  return new Promise((resolve) => {
    const commands = {
      cpu: `adb -s ${deviceId} shell top -n 1 -b | head -5`,
      mem: `adb -s ${deviceId} shell dumpsys meminfo | grep "Total RAM"`,
      temp: `adb -s ${deviceId} shell cat /sys/class/thermal/thermal_zone*/temp | head -1`
    };
    
    // Simple telemetry data
    exec(`adb -s ${deviceId} shell dumpsys cpuinfo`, (error, stdout) => {
      if (error) {
        resolve({});
        return;
      }
      
      // Parse CPU info
      const lines = stdout.split('\n');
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
      
      resolve({
        cpuUsage: cpuUsage,
        timestamp: Date.now()
      });
    });
  });
});

// Get logcat
ipcMain.handle('get-logcat', async (event, deviceId, filter = '') => {
  return new Promise((resolve) => {
    const cmd = `adb -s ${deviceId} logcat -d ${filter}`;
    exec(cmd, { maxBuffer: 1024 * 1024 * 10 }, (error, stdout) => {
      resolve({
        success: !error,
        logs: stdout,
        error: error ? error.message : null
      });
    });
  });
});

// Clear logcat
ipcMain.handle('clear-logcat', async (event, deviceId) => {
  return new Promise((resolve) => {
    exec(`adb -s ${deviceId} logcat -c`, (error) => {
      resolve({ success: !error });
    });
  });
});

// Run diagnostic test
ipcMain.handle('run-diagnostic', async (event, deviceId, testType) => {
  return new Promise((resolve) => {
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
    exec(`adb -s ${deviceId} ${command}`, { maxBuffer: 1024 * 1024 * 10 }, (error, stdout) => {
      resolve({
        success: !error,
        testType,
        output: stdout,
        error: error ? error.message : null
      });
    });
  });
});

// Run stress test
ipcMain.handle('run-stress-test', async (event, deviceId, duration) => {
  return new Promise((resolve) => {
    // Simple stress test - run multiple processes
    const stressCmd = `adb -s ${deviceId} shell "for i in 1 2 3 4 5 6; do yes > /dev/null & done; sleep ${duration}; pkill yes"`;
    exec(stressCmd, (error, stdout, stderr) => {
      resolve({
        success: !error,
        output: stdout,
        error: error ? error.message : null
      });
    });
  });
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