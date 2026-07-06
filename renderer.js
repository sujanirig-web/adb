// State
let selectedDevice = null;
let telemetryInterval = null;
let logcatInterval = null;

// DOM Elements
const adbLinkStatus = document.getElementById('adbLinkStatus');
const deviceSelect = document.getElementById('deviceSelect');
const scanBtn = document.getElementById('scanBtn');
const connectionStatus = document.getElementById('connectionStatus');
const selectedDeviceName = document.getElementById('selectedDeviceName');

// Device Info Elements
const modelEl = document.getElementById('model');
const androidVersionEl = document.getElementById('androidVersion');
const deviceStatus = document.getElementById('deviceStatus');

// Telemetry Elements
const cpuUsageEl = document.getElementById('cpuUsage');
const memoryUsageEl = document.getElementById('memoryUsage');
const batteryLevelEl = document.getElementById('batteryLevel');
const temperatureEl = document.getElementById('temperature');
const healthIndexEl = document.getElementById('healthIndex');
const healthBarEl = document.getElementById('healthBar');
const deviceCountEl = document.getElementById('deviceCount');
const passFailEl = document.getElementById('passFail');
const linkStatusEl = document.getElementById('linkStatus');

// Logcat Elements
const logcatOutput = document.getElementById('logcatOutput');
const logFilter = document.getElementById('logFilter');
const clearLogcatBtn = document.getElementById('clearLogcatBtn');
const refreshLogcatBtn = document.getElementById('refreshLogcatBtn');
const resultsOutput = document.getElementById('resultsOutput');

// Check if electronAPI is available
if (!window.electronAPI) {
    console.error('❌ electronAPI not found!');
} else {
    console.log('✅ electronAPI found!');
}

// Check ADB on load
window.addEventListener('DOMContentLoaded', async () => {
    console.log('🚀 App loaded, checking ADB...');
    await checkAdb();
    await scanDevices();
    
    // Auto-refresh every 5 seconds
    setInterval(async () => {
        await scanDevices();
    }, 5000);
});

// Check ADB
async function checkAdb() {
    try {
        console.log('🔍 Checking ADB...');
        const result = await window.electronAPI.checkAdb();
        console.log('📊 ADB check result:', result);
        
        if (result.installed) {
            adbLinkStatus.textContent = 'ONLINE';
            adbLinkStatus.className = 'link-status text-emerald';
            document.getElementById('adbVersion').textContent = `v${result.version}`;
            console.log('✅ ADB found:', result.version);
        } else {
            adbLinkStatus.textContent = 'OFFLINE';
            adbLinkStatus.className = 'link-status text-rose';
            console.warn('⚠️ ADB not found:', result.error);
        }
    } catch (error) {
        adbLinkStatus.textContent = 'ERROR';
        adbLinkStatus.className = 'link-status text-rose';
        console.error('❌ Error checking ADB:', error);
    }
}

// Scan for devices
async function scanDevices() {
    console.log('🔍 Scanning for devices...');
    
    try {
        const result = await window.electronAPI.getDevices();
        console.log('📊 Scan result:', result);
        
        if (!result || !result.success) {
            deviceSelect.innerHTML = '<option value="none">⚠️ [No Connection Detected]</option>';
            return;
        }
        
        // Update device select dropdown
        if (!result.devices || result.devices.length === 0) {
            deviceSelect.innerHTML = '<option value="none">⚠️ [No Connection Detected]</option>';
            selectedDevice = null;
            clearDeviceInfo();
            stopTelemetry();
            stopLogcat();
            if (connectionStatus) {
                connectionStatus.textContent = 'IDLE';
                connectionStatus.className = 'text-dark';
            }
            if (selectedDeviceName) {
                selectedDeviceName.textContent = 'None';
            }
            return;
        }
        
        // Populate dropdown
        let options = '';
        result.devices.forEach(device => {
            const name = device.model || device.product || device.id;
            const statusText = device.status === 'device' ? '✅ Connected' : '⏳ Authorizing...';
            options += `<option value="${device.id}">${name} (${statusText})</option>`;
        });
        deviceSelect.innerHTML = options;
        
        // Auto-select first device if none selected
        if (!selectedDevice && result.devices.length > 0) {
            selectDevice(result.devices[0]);
        }
        
        // Update status
        if (connectionStatus) {
            connectionStatus.textContent = 'ACTIVE';
            connectionStatus.className = 'text-emerald';
        }
        if (linkStatusEl) {
            linkStatusEl.textContent = 'Link Online';
            linkStatusEl.className = 'text-emerald';
        }
        if (deviceCountEl) {
            deviceCountEl.textContent = `${result.devices.length} Devices`;
        }
        
    } catch (error) {
        console.error('❌ Error scanning devices:', error);
    }
}

// Select device
async function selectDevice(device) {
    console.log('🎯 Selected device:', device);
    selectedDevice = device;
    
    if (selectedDeviceName) {
        selectedDeviceName.textContent = device.model || device.product || device.id;
    }
    
    // Load device info
    await loadDeviceInfo(device.id);
    
    // Start telemetry
    startTelemetry(device.id);
    
    // Start logcat
    startLogcat(device.id);
}

// Load device info
async function loadDeviceInfo(deviceId) {
    console.log('📊 Loading device info for:', deviceId);
    try {
        const info = await window.electronAPI.getDeviceInfo(deviceId);
        console.log('📊 Device info received:', info);
        
        // Update model
        if (modelEl) {
            const modelName = info?.model?.output?.trim() || info?.brand?.output?.trim() || 'Unknown Device';
            modelEl.textContent = modelName;
            modelEl.className = 'card-value-large';
            console.log('📱 Model:', modelName);
        }
        
        // Update Android version
        if (androidVersionEl) {
            const version = info?.androidVersion?.output?.trim() || 'Unknown';
            androidVersionEl.textContent = `OS: ${version}`;
            console.log('📱 Android Version:', version);
        }
        
        if (deviceStatus) {
            deviceStatus.textContent = '✅ Device Connected';
            deviceStatus.className = 'badge online';
        }
        
        // GET MEMORY INFO - Using dedicated handler
        try {
            const memory = await window.electronAPI.getMemoryInfo(deviceId);
            console.log('💾 Memory info:', memory);
            
            if (memory && memory.total && memory.total !== 'Unknown') {
                memoryUsageEl.textContent = `${memory.total} GB`;
                document.getElementById('memoryStatus').textContent = `${memory.total} GB Total`;
                console.log('💾 Memory updated:', memory.total + ' GB');
            } else {
                // Try fallback from device info
                if (info?.memory?.output) {
                    const memMatch = info.memory.output.match(/MemTotal:\s+(\d+)/);
                    if (memMatch) {
                        const memGB = (parseInt(memMatch[1]) / 1024 / 1024).toFixed(2);
                        memoryUsageEl.textContent = `${memGB} GB`;
                        document.getElementById('memoryStatus').textContent = `${memGB} GB Total`;
                        console.log('💾 Memory from device info:', memGB + ' GB');
                    }
                }
            }
        } catch (memError) {
            console.error('❌ Memory error:', memError);
            // Try fallback from device info
            if (info?.memory?.output) {
                const memMatch = info.memory.output.match(/MemTotal:\s+(\d+)/);
                if (memMatch) {
                    const memGB = (parseInt(memMatch[1]) / 1024 / 1024).toFixed(2);
                    memoryUsageEl.textContent = `${memGB} GB`;
                    document.getElementById('memoryStatus').textContent = `${memGB} GB Total`;
                }
            }
        }
        
        // Get battery info
        await updateBatteryInfo(deviceId);
        
    } catch (error) {
        console.error('❌ Error loading device info:', error);
    }
}

// Update battery info
async function updateBatteryInfo(deviceId) {
    try {
        const battery = await window.electronAPI.getBatteryInfo(deviceId);
        console.log('🔋 Battery info:', battery);
        
        if (battery) {
            if (battery.level !== undefined && battery.level !== null) {
                const level = parseInt(battery.level);
                batteryLevelEl.textContent = `${level}%`;
                document.getElementById('batteryStatus').textContent = `${level}% Charged`;
                console.log('🔋 Battery Level:', level + '%');
                
                // Update health index
                const health = Math.max(level, 0);
                healthIndexEl.textContent = `${health}%`;
                if (healthBarEl) {
                    healthBarEl.style.width = `${health}%`;
                    healthBarEl.style.backgroundColor = health > 70 ? '#34d399' : health > 40 ? '#fbbf24' : '#f87171';
                }
            }
            if (battery.temperature) {
                const tempC = parseInt(battery.temperature) / 10;
                temperatureEl.textContent = `${tempC}°C`;
                document.getElementById('tempStatus').textContent = `${tempC}°C`;
                console.log('🌡️ Temperature:', tempC + '°C');
            }
        }
    } catch (error) {
        console.error('❌ Error getting battery:', error);
    }
}

// Start telemetry - WITH ALL UPDATES
function startTelemetry(deviceId) {
    stopTelemetry();
    console.log('📈 Starting telemetry for:', deviceId);
    
    telemetryInterval = setInterval(async () => {
        try {
            const data = await window.electronAPI.getTelemetry(deviceId);
            console.log('📈 Telemetry data:', data);
            
            if (data) {
                // Update CPU
                if (data.cpuUsage !== undefined) {
                    const usage = Math.min(Math.max(data.cpuUsage, 0), 100);
                    cpuUsageEl.textContent = `${usage}%`;
                    document.getElementById('cpuStatus').textContent = `${usage}% Load`;
                    
                    if (usage > 80) {
                        cpuUsageEl.style.color = '#f87171';
                    } else if (usage > 60) {
                        cpuUsageEl.style.color = '#fbbf24';
                    } else {
                        cpuUsageEl.style.color = '#34d399';
                    }
                }
                
                // Update Battery (REAL DATA)
                if (data.batteryLevel !== undefined && data.batteryLevel !== null) {
                    const level = Math.min(Math.max(data.batteryLevel, 0), 100);
                    batteryLevelEl.textContent = `${level}%`;
                    document.getElementById('batteryStatus').textContent = `${level}% Charged`;
                    console.log('🔋 Battery updated:', level + '%');
                    
                    // Update health index based on battery
                    const health = Math.max(level, 0);
                    healthIndexEl.textContent = `${health}%`;
                    if (healthBarEl) {
                        healthBarEl.style.width = `${health}%`;
                        healthBarEl.style.backgroundColor = health > 70 ? '#34d399' : health > 40 ? '#fbbf24' : '#f87171';
                    }
                }
                
                // Update Temperature (REAL DATA)
                if (data.temperature !== undefined && data.temperature !== null) {
                    const temp = data.temperature;
                    temperatureEl.textContent = `${temp}°C`;
                    document.getElementById('tempStatus').textContent = `${temp}°C`;
                    
                    if (temp > 45) {
                        temperatureEl.style.color = '#f87171';
                        document.getElementById('tempStatus').textContent = `${temp}°C 🔥 Hot`;
                    } else if (temp > 35) {
                        temperatureEl.style.color = '#fbbf24';
                        document.getElementById('tempStatus').textContent = `${temp}°C ⚠️ Warm`;
                    } else {
                        temperatureEl.style.color = '#34d399';
                        document.getElementById('tempStatus').textContent = `${temp}°C ✅ Normal`;
                    }
                }
            }
        } catch (error) {
            console.error('❌ Error getting telemetry:', error);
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
    console.log('📋 Starting logcat for:', deviceId);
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
            const displayLines = lines.slice(-50);
            
            logcatOutput.innerHTML = displayLines.map(line => {
                let level = 'I';
                if (line.includes(' E ')) level = 'E';
                else if (line.includes(' W ')) level = 'W';
                else if (line.includes(' D ')) level = 'D';
                else if (line.includes(' V ')) level = 'V';
                else if (line.includes(' F ')) level = 'F';
                
                return `<div class="log-line ${level}">${escapeHtml(line)}</div>`;
            }).join('');
            
            if (displayLines.length === 0) {
                logcatOutput.innerHTML = '<div class="center-msg">No logs available</div>';
            }
        }
    } catch (error) {
        console.error('❌ Error getting logcat:', error);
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
    modelEl.textContent = 'NO DEVICE CONNECTED';
    modelEl.className = 'card-value-large text-dark';
    androidVersionEl.textContent = 'OS: --';
    deviceStatus.textContent = 'Waiting for USB Hotplug';
    deviceStatus.className = 'badge offline';
    
    cpuUsageEl.textContent = '---';
    cpuUsageEl.style.color = '#475569';
    document.getElementById('cpuStatus').textContent = 'Device Offline';
    
    memoryUsageEl.textContent = '---';
    document.getElementById('memoryStatus').textContent = 'Device Offline';
    
    batteryLevelEl.textContent = '---';
    document.getElementById('batteryStatus').textContent = 'Device Offline';
    
    temperatureEl.textContent = '---';
    document.getElementById('tempStatus').textContent = 'Device Offline';
    
    healthIndexEl.textContent = '0%';
    if (healthBarEl) {
        healthBarEl.style.width = '0%';
        healthBarEl.style.backgroundColor = '#475569';
    }
    
    deviceCountEl.textContent = '0 Devices';
    passFailEl.textContent = '0 Pass // 0 Fail';
    linkStatusEl.textContent = 'Link Offline';
    linkStatusEl.className = 'text-dark';
    
    logcatOutput.innerHTML = '<div class="center-msg">[NO ACTIVE LINK ON LOCALHOST:5037]</div>';
}

// Run diagnostic test
async function runDiagnostic(testType) {
    console.log('🔬 Running diagnostic test:', testType);
    
    if (!selectedDevice) {
        resultsOutput.innerHTML = '<div class="center-msg" style="color:#f87171;">⚠️ Please select a device first</div>';
        return;
    }
    
    resultsOutput.innerHTML = '<div class="spinner"></div> Running diagnostic...';
    
    try {
        const result = await window.electronAPI.runDiagnostic(selectedDevice.id, testType);
        console.log('📊 Diagnostic result:', result);
        
        if (result.success) {
            resultsOutput.innerHTML = `
                <div style="color:#34d399;font-weight:bold;">✅ ${testType.toUpperCase()} Test Complete</div>
                <div style="margin-top:4px;white-space:pre-wrap;font-size:11px;color:#94a3b8;">${escapeHtml(result.output || 'Test passed')}</div>
            `;
        } else {
            resultsOutput.innerHTML = `
                <div style="color:#f87171;font-weight:bold;">❌ Test Failed</div>
                <div style="margin-top:4px;color:#94a3b8;">${escapeHtml(result.error || 'Unknown error')}</div>
            `;
        }
    } catch (error) {
        console.error('❌ Error running diagnostic:', error);
        resultsOutput.innerHTML = `
            <div style="color:#f87171;font-weight:bold;">❌ Error</div>
            <div style="margin-top:4px;color:#94a3b8;">${escapeHtml(error.message)}</div>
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
console.log('🎯 Setting up event listeners...');

// Scan button
if (scanBtn) {
    scanBtn.addEventListener('click', () => {
        console.log('🔄 Scan button clicked');
        scanDevices();
    });
}

// Device select change
if (deviceSelect) {
    deviceSelect.addEventListener('change', async () => {
        const deviceId = deviceSelect.value;
        if (deviceId && deviceId !== 'none') {
            const result = await window.electronAPI.getDevices();
            if (result.success && result.devices) {
                const device = result.devices.find(d => d.id === deviceId);
                if (device) {
                    selectDevice(device);
                }
            }
        }
    });
}

// Clear logcat button
if (clearLogcatBtn) {
    clearLogcatBtn.addEventListener('click', async () => {
        console.log('🗑️ Clear logcat button clicked');
        if (selectedDevice) {
            await window.electronAPI.clearLogcat(selectedDevice.id);
            logcatOutput.innerHTML = '<div class="center-msg">Logs cleared</div>';
        } else {
            alert('Please select a device first');
        }
    });
}

// Refresh logcat button
if (refreshLogcatBtn) {
    refreshLogcatBtn.addEventListener('click', () => {
        console.log('🔄 Refresh logcat button clicked');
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
        console.log('🔬 Test button clicked:', testType);
        runDiagnostic(testType);
    });
});

// Log filter change
if (logFilter) {
    logFilter.addEventListener('change', () => {
        console.log('📋 Log filter changed to:', logFilter.value);
        if (selectedDevice) {
            refreshLogcat(selectedDevice.id);
        }
    });
}

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
    console.log('🧹 Cleaning up...');
    stopTelemetry();
    stopLogcat();
});

console.log('✅ Renderer.js loaded successfully!');