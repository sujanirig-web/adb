// postinstall.js
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

console.log('📦 Installing Electron...');

try {
  // Try to install electron using npm
  execSync('npm install electron@28.3.3 --no-save --ignore-scripts', { 
    stdio: 'inherit',
    shell: true 
  });
  console.log('✅ Electron installed successfully!');
} catch (error) {
  console.error('❌ Failed to install Electron:', error.message);
  process.exit(1);
}