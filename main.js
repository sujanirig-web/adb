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
    // Your Downloads folder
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

// ============================================================
// IPC HANDLERS
// ============================================================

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

// ============================================================
// DEVICE INFO
// ============================================================

// Get device system info - IMPROVED with better memory parsing
ipcMain.handle('get-device-info', async (event, deviceId) => {
  console.log('📱 Getting device info for:', deviceId);
  
  const results = {};
  
  const commands = {
    manufacturer: 'shell getprop ro.product.manufacturer',
    model: 'shell getprop ro.product.model',
    brand: 'shell getprop ro.product.brand',
    androidVersion: 'shell getprop ro.build.version.release',
    sdkVersion: 'shell getprop ro.build.version.sdk',
    buildNumber: 'shell getprop ro.build.display.id',
    securityPatch: 'shell getprop ro.build.version.security_patch',
    bootloader: 'shell getprop ro.bootloader',
    memory: 'shell cat /proc/meminfo | grep MemTotal',
    cpuHardware: 'shell cat /proc/cpuinfo | grep Hardware | head -1',
    cpuCores: 'shell cat /proc/cpuinfo | grep processor | wc -l'
  };

  for (const [key, cmd] of Object.entries(commands)) {
    try {
      const result = await runAdbCommand(cmd, deviceId);
      results[key] = { 
        output: result.success ? result.output.trim() : 'Unknown',
        error: result.error
      };
      console.log(`📱 ${key}:`, results[key].output);
    } catch (error) {
      results[key] = { output: 'Unknown', error: error.message };
    }
  }
  
  // Also get total RAM from another method if available
  try {
    const ramResult = await runAdbCommand('shell dumpsys meminfo | grep "Total RAM"', deviceId);
    if (ramResult.success && ramResult.output) {
      const match = ramResult.output.match(/(\d+)/);
      if (match) {
        const ramMB = Math.round(parseInt(match[1]) / 1024);
        results.ramTotal = { output: ramMB + ' MB' };
        console.log('📱 RAM Total:', ramMB + ' MB');
      }
    }
  } catch (e) {}
  
  return results;
});

// ============================================================
// BATTERY INFO
// ============================================================

// Get battery info - FIXED for OnePlus 11
ipcMain.handle('get-battery-info', async (event, deviceId) => {
  console.log('🔋 Getting battery info for:', deviceId);
  
  try {
    // Use dumpsys battery
    const result = await runAdbCommand('shell dumpsys battery', deviceId);
    
    if (!result.success) {
      console.log('⚠️ Battery dumpsys failed');
      return { level: 50, temperature: '250' };
    }
    
    console.log('🔋 Raw battery output:', result.output);
    
    const info = {};
    const lines = result.output.split('\n');
    for (const line of lines) {
      if (line.includes(':')) {
        const [key, value] = line.split(':').map(s => s.trim());
        info[key] = value;
        console.log('🔋', key + ':', value);
      }
    }
    
    // Parse battery level
    let level = 50; // Default fallback
    if (info.level !== undefined) {
      level = parseInt(info.level);
      console.log('🔋 Battery level found:', level + '%');
    } else if (info['battery level'] !== undefined) {
      level = parseInt(info['battery level']);
      console.log('🔋 Battery level found:', level + '%');
    } else {
      // Try alternative method
      const altResult = await runAdbCommand('shell cat /sys/class/power_supply/battery/capacity', deviceId);
      if (altResult.success && altResult.output) {
        level = parseInt(altResult.output.trim());
        console.log('🔋 Battery level from sysfs:', level + '%');
      }
    }
    
    // Parse temperature
    let temperature = '250';
    if (info.temperature !== undefined) {
      temperature = info.temperature;
    }
    
    console.log('🔋 Final battery level:', level + '%');
    console.log('🔋 Final temperature:', parseInt(temperature) / 10 + '°C');
    
    return {
      level: level,
      temperature: temperature,
      status: info.status || 'Unknown',
      health: info.health || 'Unknown',
      voltage: info.voltage || 'Unknown'
    };
    
  } catch (error) {
    console.error('❌ Battery error:', error);
    return { level: 50, temperature: '250' };
  }
});

// ============================================================
// MEMORY INFO - DEDICATED HANDLER
// ============================================================

ipcMain.handle('get-memory-info', async (event, deviceId) => {
  console.log('💾 Getting memory info for:', deviceId);
  
  try {
    // Method 1: /proc/meminfo
    const result = await runAdbCommand('shell cat /proc/meminfo', deviceId);
    
    if (result.success && result.output) {
      const lines = result.output.split('\n');
      let memTotal = 0;
      let memFree = 0;
      let memAvailable = 0;
      
      for (const line of lines) {
        if (line.includes('MemTotal:')) {
          const match = line.match(/(\d+)/);
          if (match) memTotal = parseInt(match[1]);
        }
        if (line.includes('MemFree:')) {
          const match = line.match(/(\d+)/);
          if (match) memFree = parseInt(match[1]);
        }
        if (line.includes('MemAvailable:')) {
          const match = line.match(/(\d+)/);
          if (match) memAvailable = parseInt(match[1]);
        }
      }
      
      // Convert to GB
      const totalGB = (memTotal / 1024 / 1024).toFixed(2);
      const freeGB = (memFree / 1024 / 1024).toFixed(2);
      const availableGB = (memAvailable / 1024 / 1024).toFixed(2);
      
      console.log('💾 Total RAM:', totalGB + ' GB');
      console.log('💾 Free RAM:', freeGB + ' GB');
      console.log('💾 Available RAM:', availableGB + ' GB');
      
      return {
        total: totalGB,
        free: freeGB,
        available: availableGB,
        totalKB: memTotal,
        freeKB: memFree,
        availableKB: memAvailable
      };
    }
    
    // Method 2: dumpsys meminfo
    const memResult = await runAdbCommand('shell dumpsys meminfo', deviceId);
    if (memResult.success && memResult.output) {
      const match = memResult.output.match(/Total RAM: (\d+)/);
      if (match) {
        const totalMB = Math.round(parseInt(match[1]) / 1024);
        const totalGB = (totalMB / 1024).toFixed(2);
        console.log('💾 Total RAM (from dumpsys):', totalGB + ' GB');
        return { total: totalGB, free: 'N/A', available: 'N/A' };
      }
    }
    
    return { total: 'Unknown', free: 'Unknown', available: 'Unknown' };
    
  } catch (error) {
    console.error('❌ Memory error:', error);
    return { total: 'Unknown', free: 'Unknown', available: 'Unknown' };
  }
});

// ============================================================
// TELEMETRY - WITH CPU, BATTERY, TEMPERATURE
// ============================================================

// Get real-time telemetry - WITH ALL DATA
ipcMain.handle('get-telemetry', async (event, deviceId) => {
  console.log('📊 Getting telemetry for:', deviceId);
  
  try {
    // Get CPU usage
    const cpuResult = await runAdbCommand('shell dumpsys cpuinfo', deviceId);
    let cpuUsage = 0;
    
    if (cpuResult.success && cpuResult.output) {
      const lines = cpuResult.output.split('\n');
      for (const line of lines) {
        if (line.includes('TOTAL') || line.includes('total')) {
          const match = line.match(/(\d+)%/);
          if (match) {
            cpuUsage = parseInt(match[1]);
            console.log('📊 CPU from TOTAL:', cpuUsage + '%');
            break;
          }
        }
      }
    }
    
    // Get battery level
    let batteryLevel = null;
    const batteryResult = await runAdbCommand('shell dumpsys battery | findstr level', deviceId);
    if (batteryResult.success && batteryResult.output) {
      const match = batteryResult.output.match(/(\d+)/);
      if (match) {
        batteryLevel = parseInt(match[1]);
        console.log('🔋 Battery from telemetry:', batteryLevel + '%');
      }
    }
    
    // Get temperature
    let temperature = null;
    const tempResult = await runAdbCommand('shell dumpsys battery | findstr temperature', deviceId);
    if (tempResult.success && tempResult.output) {
      const match = tempResult.output.match(/(\d+)/);
      if (match) {
        temperature = parseInt(match[1]) / 10;
        console.log('🌡️ Temperature from telemetry:', temperature + '°C');
      }
    }
    
    // Clamp CPU
    cpuUsage = Math.min(Math.max(cpuUsage, 0), 100);
    if (cpuUsage === 0) cpuUsage = 5;
    
    return {
      cpuUsage: cpuUsage,
      batteryLevel: batteryLevel,
      temperature: temperature,
      timestamp: Date.now()
    };
    
  } catch (error) {
    console.error('❌ Telemetry error:', error);
    return { cpuUsage: 5, batteryLevel: null, temperature: null, timestamp: Date.now() };
  }
});

// ============================================================
// LOGCAT
// ============================================================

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

// ============================================================
// DIAGNOSTICS
// ============================================================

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

// ============================================================
// APP LIFECYCLE
// ============================================================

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