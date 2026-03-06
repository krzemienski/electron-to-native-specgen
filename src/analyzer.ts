/**
 * Electron IPC channel analyzer.
 *
 * Scans Electron app source files for ipcMain.handle, ipcMain.on,
 * ipcRenderer.send, ipcRenderer.invoke, and contextBridge.exposeInMainWorld
 * patterns to extract the complete IPC contract surface.
 */

import * as fs from 'fs';
import * as path from 'path';
import { glob } from 'glob';
import {
  AnalysisResult,
  ChannelDirection,
  IPCChannel,
  IPCParam,
  ParamType,
  PreloadBridge,
} from './types';

const IPC_MAIN_HANDLE = /ipcMain\.handle\(\s*['"`]([^'"`]+)['"`]/g;
const IPC_MAIN_ON = /ipcMain\.on\(\s*['"`]([^'"`]+)['"`]/g;
const IPC_RENDERER_SEND = /ipcRenderer\.send\(\s*['"`]([^'"`]+)['"`]/g;
const IPC_RENDERER_INVOKE = /ipcRenderer\.invoke\(\s*['"`]([^'"`]+)['"`]/g;
const CONTEXT_BRIDGE = /contextBridge\.exposeInMainWorld\(\s*['"`]([^'"`]+)['"`]/g;

const SEND_PATTERNS = [
  /webContents\.send\(\s*['"`]([^'"`]+)['"`]/g,
  /mainWindow\.webContents\.send\(\s*['"`]([^'"`]+)['"`]/g,
  /event\.reply\(\s*['"`]([^'"`]+)['"`]/g,
  /BrowserWindow\..*?\.webContents\.send\(\s*['"`]([^'"`]+)['"`]/g,
];

export class ElectronAnalyzer {
  private electronRoot: string;
  private includePatterns: string[];
  private excludePatterns: string[];

  constructor(
    electronRoot: string,
    includePatterns: string[] = ['**/*.ts', '**/*.js', '**/*.tsx', '**/*.jsx'],
    excludePatterns: string[] = ['**/node_modules/**', '**/dist/**', '**/build/**'],
  ) {
    this.electronRoot = path.resolve(electronRoot);
    this.includePatterns = includePatterns;
    this.excludePatterns = excludePatterns;
  }

  async analyze(): Promise<AnalysisResult> {
    const files = await this.findSourceFiles();
    const channels: IPCChannel[] = [];
    const preloadBridges: PreloadBridge[] = [];
    const errors: string[] = [];
    const seenChannels = new Set<string>();

    for (const file of files) {
      try {
        const content = fs.readFileSync(file, 'utf-8');
        const relativePath = path.relative(this.electronRoot, file);

        // Extract IPC channels
        const extracted = this.extractChannels(content, relativePath);
        for (const ch of extracted) {
          const key = `${ch.name}:${ch.direction}`;
          if (!seenChannels.has(key)) {
            seenChannels.add(key);
            channels.push(ch);
          }
        }

        // Extract preload bridges
        const bridges = this.extractPreloadBridges(content, relativePath);
        preloadBridges.push(...bridges);
      } catch (e) {
        errors.push(`Error processing ${file}: ${e}`);
      }
    }

    // Merge direction info — if a channel appears in both main and renderer, it's bidirectional
    const merged = this.mergeDirections(channels);

    return {
      channels: merged,
      preloadBridges,
      totalFiles: files.length,
      totalChannels: merged.length,
      rendererToMain: merged.filter((c) => c.direction === 'renderer-to-main').length,
      mainToRenderer: merged.filter((c) => c.direction === 'main-to-renderer').length,
      bidirectional: merged.filter((c) => c.direction === 'bidirectional').length,
      errors,
    };
  }

  private async findSourceFiles(): Promise<string[]> {
    const allFiles: string[] = [];
    for (const pattern of this.includePatterns) {
      const matches = await glob(pattern, {
        cwd: this.electronRoot,
        absolute: true,
        ignore: this.excludePatterns,
      });
      allFiles.push(...matches);
    }
    return [...new Set(allFiles)].sort();
  }

  private extractChannels(content: string, filePath: string): IPCChannel[] {
    const channels: IPCChannel[] = [];
    const lines = content.split('\n');

    const extract = (
      regex: RegExp,
      direction: ChannelDirection,
      isAsync: boolean,
    ): void => {
      // Reset regex state
      const re = new RegExp(regex.source, regex.flags);
      let match: RegExpExecArray | null;
      while ((match = re.exec(content)) !== null) {
        const channelName = match[1];
        const lineNumber = content.substring(0, match.index).split('\n').length;
        const contextLine = lines[lineNumber - 1] || '';
        const params = this.inferParams(content, match.index, channelName);

        channels.push({
          name: channelName,
          direction,
          params,
          returnType: isAsync ? 'object' : 'unknown',
          async: isAsync,
          sourceFile: filePath,
          lineNumber,
          description: this.extractComment(lines, lineNumber - 1),
        });
      }
    };

    extract(IPC_MAIN_HANDLE, 'renderer-to-main', true);
    extract(IPC_MAIN_ON, 'renderer-to-main', false);
    extract(IPC_RENDERER_SEND, 'renderer-to-main', false);
    extract(IPC_RENDERER_INVOKE, 'renderer-to-main', true);

    for (const pattern of SEND_PATTERNS) {
      extract(pattern, 'main-to-renderer', false);
    }

    return channels;
  }

  private extractPreloadBridges(content: string, filePath: string): PreloadBridge[] {
    const bridges: PreloadBridge[] = [];
    const re = new RegExp(CONTEXT_BRIDGE.source, CONTEXT_BRIDGE.flags);
    let match: RegExpExecArray | null;

    while ((match = re.exec(content)) !== null) {
      const exposedName = match[1];
      const blockStart = content.indexOf('{', match.index + match[0].length);
      if (blockStart < 0) continue;

      let depth = 1;
      let blockEnd = blockStart + 1;
      while (blockEnd < content.length && depth > 0) {
        if (content[blockEnd] === '{') depth++;
        if (content[blockEnd] === '}') depth--;
        blockEnd++;
      }

      const block = content.substring(blockStart, blockEnd);
      const methodRegex = /(\w+)\s*:\s*(?:\(([^)]*)\))?\s*=>\s*ipcRenderer\.(?:invoke|send)\(\s*['"`]([^'"`]+)['"`]/g;
      const methods: PreloadBridge['methods'] = [];
      let methodMatch: RegExpExecArray | null;

      while ((methodMatch = methodRegex.exec(block)) !== null) {
        const paramStr = methodMatch[2] || '';
        const params = this.parseParamString(paramStr);
        methods.push({
          name: methodMatch[1],
          channelName: methodMatch[3],
          params,
        });
      }

      bridges.push({ exposedName, methods, sourceFile: filePath });
    }

    return bridges;
  }

  private inferParams(content: string, matchIndex: number, channelName: string): IPCParam[] {
    // Look for handler function after channel name to infer params
    const afterChannel = content.substring(matchIndex, Math.min(matchIndex + 500, content.length));
    const handlerMatch = afterChannel.match(
      /['"`][^'"`]+['"`]\s*,\s*(?:async\s*)?\(([^)]*)\)/,
    );
    if (!handlerMatch) return [];

    const paramStr = handlerMatch[1];
    return this.parseParamString(paramStr);
  }

  private parseParamString(paramStr: string): IPCParam[] {
    if (!paramStr.trim()) return [];

    return paramStr
      .split(',')
      .map((p) => p.trim())
      .filter((p) => p && p !== 'event' && p !== '_event' && p !== 'e')
      .map((p) => {
        const [name, typeAnnotation] = p.split(':').map((s) => s.trim());
        return {
          name: name.replace('?', ''),
          type: this.mapTypeAnnotation(typeAnnotation || ''),
          optional: name.includes('?') || p.includes('?'),
          description: '',
        };
      });
  }

  private mapTypeAnnotation(annotation: string): ParamType {
    const lower = annotation.toLowerCase().trim();
    if (lower.includes('string')) return 'string';
    if (lower.includes('number') || lower.includes('int')) return 'number';
    if (lower.includes('boolean') || lower.includes('bool')) return 'boolean';
    if (lower.includes('buffer') || lower.includes('uint8')) return 'buffer';
    if (lower.includes('[]') || lower.includes('array')) return 'array';
    if (lower.includes('{') || lower.includes('object') || lower.includes('record')) return 'object';
    return 'unknown';
  }

  private extractComment(lines: string[], lineIndex: number): string {
    if (lineIndex <= 0) return '';
    const prevLine = lines[lineIndex - 1]?.trim() || '';
    if (prevLine.startsWith('//')) return prevLine.replace(/^\/\/\s*/, '');
    if (prevLine.endsWith('*/')) {
      const commentLines: string[] = [];
      for (let i = lineIndex - 1; i >= 0; i--) {
        const l = lines[i].trim();
        commentLines.unshift(l.replace(/^\/?\*+\s*|\s*\*+\/?$/g, '').trim());
        if (l.startsWith('/*') || l.startsWith('/**')) break;
      }
      return commentLines.filter(Boolean).join(' ');
    }
    return '';
  }

  private mergeDirections(channels: IPCChannel[]): IPCChannel[] {
    const byName = new Map<string, IPCChannel[]>();
    for (const ch of channels) {
      const existing = byName.get(ch.name) || [];
      byName.set(ch.name, [...existing, ch]);
    }

    const merged: IPCChannel[] = [];
    for (const [name, group] of byName) {
      const directions = new Set(group.map((c) => c.direction));
      const direction: ChannelDirection =
        directions.size > 1 ? 'bidirectional' : group[0].direction;

      // Take the most complete entry
      const best = group.reduce((a, b) => (a.params.length >= b.params.length ? a : b));
      merged.push({ ...best, direction });
    }

    return merged.sort((a, b) => a.name.localeCompare(b.name));
  }
}
