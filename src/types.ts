/**
 * Type definitions for Electron-to-Native spec generation.
 */

export type ChannelDirection = 'renderer-to-main' | 'main-to-renderer' | 'bidirectional';

export type ParamType = 'string' | 'number' | 'boolean' | 'object' | 'array' | 'buffer' | 'unknown';

export interface IPCParam {
  name: string;
  type: ParamType;
  optional: boolean;
  description: string;
}

export interface IPCChannel {
  name: string;
  direction: ChannelDirection;
  params: IPCParam[];
  returnType: ParamType;
  async: boolean;
  sourceFile: string;
  lineNumber: number;
  description: string;
}

export interface PreloadBridge {
  exposedName: string;
  methods: Array<{
    name: string;
    channelName: string;
    params: IPCParam[];
  }>;
  sourceFile: string;
}

export interface AnalysisResult {
  channels: IPCChannel[];
  preloadBridges: PreloadBridge[];
  totalFiles: number;
  totalChannels: number;
  rendererToMain: number;
  mainToRenderer: number;
  bidirectional: number;
  errors: string[];
}

export interface NativeMethodSpec {
  name: string;
  params: Array<{ name: string; type: string }>;
  returnType: string;
  async: boolean;
  description: string;
  originalChannel: string;
}

export interface NativeProtocolSpec {
  name: string;
  methods: NativeMethodSpec[];
  description: string;
}

export interface PlatformSpec {
  platform: 'swift' | 'kotlin';
  protocols: NativeProtocolSpec[];
  imports: string[];
  sourceCode: string;
  channelCount: number;
}

export interface GeneratorConfig {
  electronRoot: string;
  outputDir: string;
  platforms: ('swift' | 'kotlin')[];
  includePatterns: string[];
  excludePatterns: string[];
  groupByPrefix: boolean;
}
