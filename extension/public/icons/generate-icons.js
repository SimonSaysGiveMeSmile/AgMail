#!/usr/bin/env node

/**
 * Script to generate Chrome extension icons from SVG
 * 
 * Usage:
 *   1. Install dependencies: npm install --save-dev sharp
 *   2. Run: node public/icons/generate-icons.js
 * 
 * This will generate icon16.png, icon32.png, icon48.png, and icon128.png
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const sizes = [16, 32, 48, 128];
const svgPath = path.join(__dirname, 'image.svg');
const outputDir = __dirname;

async function generateIcons() {
  try {
    // Try to use sharp if available
    let sharp;
    try {
      sharp = (await import('sharp')).default;
    } catch (e) {
      console.error('Error: sharp is not installed.');
      console.log('\nPlease install sharp first:');
      console.log('  npm install --save-dev sharp\n');
      console.log('Alternatively, open generate-icons.html in your browser to generate icons manually.');
      process.exit(1);
    }

    // Read SVG file
    const svgBuffer = fs.readFileSync(svgPath);
    
    console.log('Generating icons from SVG...\n');

    // Generate icons for each size
    for (const size of sizes) {
      const outputPath = path.join(outputDir, `icon${size}.png`);
      
      try {
        await sharp(svgBuffer)
          .resize(size, size, {
            fit: 'contain',
            background: { r: 0, g: 0, b: 0, alpha: 0 } // Transparent background
          })
          .png()
          .toFile(outputPath);
        
        console.log(`✓ Generated icon${size}.png (${size}x${size}px)`);
      } catch (error) {
        console.error(`✗ Failed to generate icon${size}.png:`, error.message);
      }
    }

    console.log('\n✓ All icons generated successfully!');
    console.log('\nNext steps:');
    console.log('1. Update manifest.json to include icon paths');
    console.log('2. Verify icons look correct');
    
  } catch (error) {
    console.error('Error generating icons:', error);
    process.exit(1);
  }
}

generateIcons();
