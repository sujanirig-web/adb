// State
let selectedDevice = null;
let telemetryInterval = null;
let logcatInterval = null;

// DOM Elements
const adbStatus = document.getElementById('adbStatus');
const deviceList = document.getElementById('deviceList');
const scanBtn = document.getElementById('scanBtn');
const refreshBtn = document.getElementById('refreshBtn');

// Device Info Elements
const manufacturerEl = document.getElementById('manufacturer');
const modelEl = document.getElementById('model');
const androidVersionEl = document.getElementById('androidVersion');
const buildNumberEl = document.getElementById('buildNumber');
const securityPatchEl = document.getElementById('securityPatch');
const bootloaderEl = document.getElementById('bootloader');

// Telemetry Elements
const cpuUsageEl = document.getElementById('cpuUsage');
const memoryUsageEl = document.getElementById('memoryUsage');
const batteryLevelEl = document.getElementById('batteryLevel');
const temperatureEl = document.getElementById('temperature');

// Logcat Elements
const logcatOutput = document.getElementById('logcatOutput');
const logFilter = document.getElementById('logFilter');
const clearLogcatBtn = document.getElementById('clearLogcat');
const refreshLogcatBtn = document.getElementById('refreshLogcat');
const resultsOutput = document.getElementById('resultsOutput');

// Check if electronAPI is available
if (!window.electronAPI) {
    console.error('electronAPI not found! Make sure preload.js is loaded.');
}

// Check ADB on load
window.addEventListener('DOMContentLoaded', async () => {
    console.log('App loaded, checking ADB...');
    await checkAdb();
    await scanDevices();
    
    // Auto-refresh every 5 seconds
    setInterval(scanDevices, 5000);
});

// Check ADB
async function checkAdb() {
    try {
        const result = await window.electronAPI.checkAdb();
        if (result.installed) {
            adbStatus.textContent = `ADB: v${result.version}`;
            adbStatus.className = 'status online';
            console.log('ADB found:', result.version);
        } else {
            adbStatus.textContent = 'ADB: Not Found';
            adbStatus.className = 'status offline';
            console.warn('ADB not found:', result.error);
        }
    } catch (error) {
        adbStatus.textContent = 'ADB: Error';
        adbStatus.className = 'status offline';
        console.error('Error checking ADB:', error);
    }
}

// Scan for devices
async function scanDevices() {
    console.log('Scanning for devices...');
    try {
        const result = await window.electronAPI.getDevices();
        console.log('Scan result:', result);
        
        if (!result.success) {
            deviceList.innerHTML = `<p class="placeholder">Error: ${result.error}</p>`;
            return;
        }
        
        if (result.devices.length === 0) {
            deviceList.innerHTML = '<p class="placeholder">No devices connected</p>';
            selectedDevice = null;
            clearDeviceInfo();
            stopTelemetry();
            stopLogcat();
            return;
        }
        
        // Render devices
        deviceList.innerHTML = result.devices.map(device => `
            <div class="device-item ${selectedDevice?.id === device.id ? 'selected' : ''}" 
                 data-device-id="${device.id}">
                <div class="device-name">${device.model || device.product || 'Unknown'}</div>
                <div class="device-id">${device.id}</div>
                <div style="font-size:11px;color:#64748b;">${device.status}</div>
            </div>
        `).join('');
        
        // Add click handlers
        document.querySelectorAll('.device-item').forEach(el => {
            el.addEventListener('click', () => {
                const deviceId = el.dataset.deviceId;
                const device = result.devices.find(d => d.id === deviceId);
                if (device) {
                    selectDevice(device);
                }
            });
        });
        
        // Auto-select first device if none selected
        if (!selectedDevice && result.devices.length > 0) {
            selectDevice(result.devices[0]);
        }
    } catch (error) {
        console.error('Error scanning devices:', error);
        deviceList.innerHTML = `<p class="placeholder">Error: ${error.message}</p>`;
    }
}

// Select device
async function selectDevice(device) {
    console.log('Selected device:', device);
    selectedDevice = device;
    
    // Update UI
    document.querySelectorAll('.device-item').forEach(el => {
        el.classList.toggle('selected', el.dataset.deviceId === device.id);
    });
    
    // Load device info
    await loadDeviceInfo(device.id);
    
    // Start telemetry
    startTelemetry(device.id);
    
    // Start logcat
    startLogcat(device.id);
}

// Load device info
async function loadDeviceInfo(deviceId) {
    console.log('Loading device info for:', deviceId);
    try {
        const info = await window.electronAPI.getDeviceInfo(deviceId);
        console.log('Device info:', info);
        
        // Update UI with parsed info
        const updateField = (key, value) => {
            const el = document.getElementById(key);
            if (el) el.textContent = value || 'Unknown';
        };
        
        updateField('manufacturer', info?.manufacturer?.output?.trim() || 'Unknown');
        updateField('model', info?.model?.output?.trim() || 'Unknown');
        updateField('androidVersion', info?.androidVersion?.output?.trim() || 'Unknown');
        updateField('buildNumber', info?.buildNumber?.output?.trim() || 'Unknown');
        updateField('securityPatch', info?.securityPatch?.output?.trim() || 'Unknown');
        updateField('bootloader', info?.bootloader?.output?.trim() || 'Unknown');
        
        // Parse memory info
        if (info?.memory?.output) {
            const memMatch = info.memory.output.match(/MemTotal:\s+(\d+)\s+kB/);
            if (memMatch) {
                const memGB = (parseInt(memMatch[1]) / 1024 / 1024).toFixed(2);
                memoryUsageEl.textContent = `${memGB} GB`;
            }
        }
        
        // Get battery info
        const battery = await window.electronAPI.getBatteryInfo(deviceId);
        if (battery && battery.level) {
            batteryLevelEl.textContent = `${battery.level}%`;
            if (battery.temperature) {
                const tempC = parseInt(battery.temperature) / 10;
                temperatureEl.textContent = `${tempC}°C`;
            }
        }
    } catch (error) {
        console.error('Error loading device info:', error);
    }
}

// Start telemetry
function startTelemetry(deviceId) {
    stopTelemetry();
    console.log('Starting telemetry for:', deviceId);
    
    telemetryInterval = setInterval(async () => {
        try {
            const data = await window.electronAPI.getTelemetry(deviceId);
            if (data && data.cpuUsage !== undefined) {
                cpuUsageEl.textContent = `${data.cpuUsage}%`;
                
                // Color code
                if (data.cpuUsage > 80) {
                    cpuUsageEl.style.color = '#f87171';
                } else if (data.cpuUsage > 60) {
                    cpuUsageEl.style.color = '#fbbf24';
                } else {
                    cpuUsageEl.style.color = '#34d399';
                }
            }
        } catch (error) {
            console.error('Error getting telemetry:', error);
        }
    }, 2000);
}

// Stop telemetry
function stopTelemetry() {
    if (telemetryInterval) {
        clearInterval(telemetryInterval);
        telemetryInterval = null;
    }
}

// Start logcat
function startLogcat(deviceId) {
    stopLogcat();
    console.log('Starting logcat for:', deviceId);
    refreshLogcat(deviceId);
    
    logcatInterval = setInterval(() => {
        refreshLogcat(deviceId);
    }, 3000);
}

// Refresh logcat
async function refreshLogcat(deviceId) {
    try {
        const filter = logFilter.value !== 'ALL' ? logFilter.value : '';
        const result = await window.electronAPI.getLogcat(deviceId, filter);
        
        if (result.success && result.logs) {
            const lines = result.logs.split('\n').filter(line => line.trim());
            // Show last 50 lines
            const displayLines = lines.slice(-50);
            
            logcatOutput.innerHTML = displayLines.map(line => {
                // Color code based on log level
                let level = 'I';
                if (line.includes(' E ')) level = 'E';
                else if (line.includes(' W ')) level = 'W';
                else if (line.includes(' D ')) level = 'D';
                else if (line.includes(' V ')) level = 'V';
                else if (line.includes(' F ')) level = 'F';
                
                return `<div class="log-line ${level}">${escapeHtml(line)}</div>`;
            }).join('');
            
            if (displayLines.length === 0) {
                logcatOutput.innerHTML = '<p class="placeholder">No logs available</p>';
            }
        }
    } catch (error) {
        console.error('Error getting logcat:', error);
    }
}

// Stop logcat
function stopLogcat() {
    if (logcatInterval) {
        clearInterval(logcatInterval);
        logcatInterval = null;
    }
}

// Clear device info
function clearDeviceInfo() {
    ['manufacturer', 'model', 'androidVersion', 'buildNumber', 'securityPatch', 'bootloader']
        .forEach(id => {
            const el = document.getElementById(id);
            if (el) el.textContent = '-';
        });
    
    cpuUsageEl.textContent = '0%';
    memoryUsageEl.textContent = '-';
    batteryLevelEl.textContent = '-';
    temperatureEl.textContent = '-';
}

// Run diagnostic test
async function runDiagnostic(testType) {
    console.log('Running diagnostic test:', testType);
    
    if (!selectedDevice) {
        resultsOutput.innerHTML = '<p class="placeholder">Please select a device first</p>';
        alert('Please select a device first');
        return;
    }
    
    resultsOutput.innerHTML = '<div class="spinner"></div> Running diagnostic...';
    
    try {
        const result = await window.electronAPI.runDiagnostic(selectedDevice.id, testType);
        console.log('Diagnostic result:', result);
        
        if (result.success) {
            resultsOutput.innerHTML = `
                <div style="color:#34d399;font-weight:bold;">✓ ${testType.toUpperCase()} Test Complete</div>
                <div style="margin-top:8px;white-space:pre-wrap;font-size:12px;">${escapeHtml(result.output || 'Test passed')}</div>
            `;
        } else {
            resultsOutput.innerHTML = `
                <div style="color:#f87171;font-weight:bold;">✗ Test Failed</div>
                <div style="margin-top:8px;">${escapeHtml(result.error || 'Unknown error')}</div>
            `;
        }
    } catch (error) {
        console.error('Error running diagnostic:', error);
        resultsOutput.innerHTML = `
            <div style="color:#f87171;font-weight:bold;">✗ Error</div>
            <div style="margin-top:8px;">${escapeHtml(error.message)}</div>
        `;
    }
}

// Helper: Escape HTML
function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Event Listeners
console.log('Setting up event listeners...');

// Scan button
if (scanBtn) {
    scanBtn.addEventListener('click', () => {
        console.log('Scan button clicked');
        scanDevices();
    });
}

// Refresh button
if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
        console.log('Refresh button clicked');
        scanDevices();
    });
}

// Clear logcat button
if (clearLogcatBtn) {
    clearLogcatBtn.addEventListener('click', async () => {
        console.log('Clear logcat button clicked');
        if (selectedDevice) {
            await window.electronAPI.clearLogcat(selectedDevice.id);
            logcatOutput.innerHTML = '<p class="placeholder">Logs cleared</p>';
        } else {
            alert('Please select a device first');
        }
    });
}

// Refresh logcat button
if (refreshLogcatBtn) {
    refreshLogcatBtn.addEventListener('click', () => {
        console.log('Refresh logcat button clicked');
        if (selectedDevice) {
            refreshLogcat(selectedDevice.id);
        } else {
            alert('Please select a device first');
        }
    });
}

// Quick test buttons
document.querySelectorAll('.test-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        const testType = btn.dataset.test;
        console.log('Test button clicked:', testType);
        runDiagnostic(testType);
    });
});

// Log filter change
if (logFilter) {
    logFilter.addEventListener('change', () => {
        console.log('Log filter changed to:', logFilter.value);
        if (selectedDevice) {
            refreshLogcat(selectedDevice.id);
        }
    });
}

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
    console.log('Cleaning up...');
    stopTelemetry();
    stopLogcat();
});

console.log('Renderer.js loaded successfully!');