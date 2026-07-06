// start.js
const { spawn } = require('child_process');
const path = require('path');

// Try to find electron in node_modules
const electronPath = path.join(__dirname, 'node_modules', '.bin', 'electron');
const electronCmd = process.platform === 'win32' ? `${electronPath}.cmd` : electronPath;

console.log('🚀 Starting Android Diagnostic Tool...');

const electron = spawn(electronCmd, ['.'], {
  stdio: 'inherit',
  shell: true
});

electron.on('error', (err) => {
  console.error('❌ Failed to start Electron:', err.message);
  console.log('💡 Trying fallback...');
  
  // Fallback: try using npx
  const fallback = spawn('npx', ['electron', '.'], {
    stdio: 'inherit',
    shell: true
  });
  
  fallback.on('error', (err2) => {
    console.error('❌ Failed to start with npx:', err2.message);
  });
});
