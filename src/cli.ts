#!/usr/bin/env node

/**
 * CLI entry point for electron-to-native-specgen.
 */

import { Command } from 'commander';
import * as fs from 'fs';
import * as path from 'path';
import { ElectronAnalyzer } from './analyzer';
import { SwiftSpecGenerator, KotlinSpecGenerator } from './spec-generator';
import type { PlatformSpec } from './types';

const program = new Command();

program
  .name('specgen')
  .description('Generate native platform specs from Electron IPC channels')
  .version('0.1.0');

program
  .command('analyze')
  .description('Analyze an Electron app and display IPC channel summary')
  .argument('<electron-root>', 'Path to Electron app source root')
  .option('--include <patterns...>', 'File include patterns', ['**/*.ts', '**/*.js'])
  .option('--exclude <patterns...>', 'File exclude patterns', ['**/node_modules/**', '**/dist/**'])
  .action(async (electronRoot: string, opts: { include: string[]; exclude: string[] }) => {
    const analyzer = new ElectronAnalyzer(electronRoot, opts.include, opts.exclude);
    const result = await analyzer.analyze();

    console.log(`\nElectron IPC Analysis: ${electronRoot}`);
    console.log(`${'='.repeat(50)}`);
    console.log(`Files scanned:      ${result.totalFiles}`);
    console.log(`Total channels:     ${result.totalChannels}`);
    console.log(`  Renderer → Main:  ${result.rendererToMain}`);
    console.log(`  Main → Renderer:  ${result.mainToRenderer}`);
    console.log(`  Bidirectional:    ${result.bidirectional}`);
    console.log(`Preload bridges:    ${result.preloadBridges.length}`);

    if (result.errors.length > 0) {
      console.log(`\nErrors (${result.errors.length}):`);
      for (const err of result.errors) {
        console.log(`  - ${err}`);
      }
    }

    console.log(`\nChannels:`);
    for (const ch of result.channels) {
      const params = ch.params.map((p) => `${p.name}: ${p.type}`).join(', ');
      const asyncTag = ch.async ? ' [async]' : '';
      console.log(`  ${ch.direction.padEnd(20)} ${ch.name}(${params})${asyncTag}`);
    }
  });

program
  .command('generate')
  .description('Generate native platform specifications')
  .argument('<electron-root>', 'Path to Electron app source root')
  .option('-o, --output <dir>', 'Output directory', './specs')
  .option('-p, --platforms <platforms...>', 'Target platforms', ['swift', 'kotlin'])
  .option('--no-group', 'Do not group channels by prefix')
  .action(
    async (
      electronRoot: string,
      opts: { output: string; platforms: string[]; group: boolean },
    ) => {
      const analyzer = new ElectronAnalyzer(electronRoot);
      const result = await analyzer.analyze();

      console.log(`\nAnalyzed ${result.totalChannels} IPC channels from ${result.totalFiles} files`);

      const outputDir = path.resolve(opts.output);
      fs.mkdirSync(outputDir, { recursive: true });

      const specs: PlatformSpec[] = [];

      for (const platform of opts.platforms) {
        const generator =
          platform === 'swift' ? new SwiftSpecGenerator() : new KotlinSpecGenerator();
        const spec = generator.generate(result, opts.group);
        specs.push(spec);

        const ext = platform === 'swift' ? 'swift' : 'kt';
        const outFile = path.join(outputDir, `AppBridge.${ext}`);
        fs.writeFileSync(outFile, spec.sourceCode, 'utf-8');
        console.log(`  Generated ${outFile} (${spec.protocols.length} protocols, ${spec.channelCount} channels)`);
      }

      // Write analysis summary
      const summaryPath = path.join(outputDir, 'analysis.json');
      fs.writeFileSync(
        summaryPath,
        JSON.stringify(
          {
            electronRoot: path.resolve(electronRoot),
            totalChannels: result.totalChannels,
            channels: result.channels.map((c) => ({
              name: c.name,
              direction: c.direction,
              async: c.async,
              params: c.params,
            })),
            preloadBridges: result.preloadBridges.map((b) => ({
              exposedName: b.exposedName,
              methodCount: b.methods.length,
            })),
          },
          null,
          2,
        ),
        'utf-8',
      );
      console.log(`  Summary written to ${summaryPath}`);
    },
  );

program
  .command('diff')
  .description('Compare two analysis results to find new/removed channels')
  .argument('<old-analysis>', 'Path to old analysis.json')
  .argument('<new-analysis>', 'Path to new analysis.json')
  .action((oldPath: string, newPath: string) => {
    const oldData = JSON.parse(fs.readFileSync(oldPath, 'utf-8'));
    const newData = JSON.parse(fs.readFileSync(newPath, 'utf-8'));

    const oldNames = new Set(oldData.channels.map((c: { name: string }) => c.name));
    const newNames = new Set(newData.channels.map((c: { name: string }) => c.name));

    const added = [...newNames].filter((n) => !oldNames.has(n));
    const removed = [...oldNames].filter((n) => !newNames.has(n));

    console.log(`\nIPC Channel Diff`);
    console.log(`${'='.repeat(40)}`);
    console.log(`Old: ${oldNames.size} channels`);
    console.log(`New: ${newNames.size} channels`);

    if (added.length > 0) {
      console.log(`\nAdded (${added.length}):`);
      for (const name of added) console.log(`  + ${name}`);
    }
    if (removed.length > 0) {
      console.log(`\nRemoved (${removed.length}):`);
      for (const name of removed) console.log(`  - ${name}`);
    }
    if (added.length === 0 && removed.length === 0) {
      console.log('\nNo changes detected.');
    }
  });

program.parse();
