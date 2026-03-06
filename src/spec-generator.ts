/**
 * Platform spec generators — transform IPC channels into Swift and Kotlin specs.
 */

import {
  AnalysisResult,
  IPCChannel,
  IPCParam,
  NativeMethodSpec,
  NativeProtocolSpec,
  ParamType,
  PlatformSpec,
} from './types';

function toCamelCase(str: string): string {
  return str
    .replace(/[^a-zA-Z0-9]+(.)/g, (_, c) => c.toUpperCase())
    .replace(/^[A-Z]/, (c) => c.toLowerCase());
}

function toPascalCase(str: string): string {
  const camel = toCamelCase(str);
  return camel.charAt(0).toUpperCase() + camel.slice(1);
}

function groupChannelsByPrefix(channels: IPCChannel[]): Map<string, IPCChannel[]> {
  const groups = new Map<string, IPCChannel[]>();
  for (const ch of channels) {
    const parts = ch.name.split(/[:\-_./]/);
    const prefix = parts.length > 1 ? parts[0] : 'general';
    const existing = groups.get(prefix) || [];
    groups.set(prefix, [...existing, ch]);
  }
  return groups;
}

export abstract class SpecGenerator {
  abstract platform: 'swift' | 'kotlin';

  generate(analysis: AnalysisResult, groupByPrefix: boolean = true): PlatformSpec {
    const protocols: NativeProtocolSpec[] = [];

    if (groupByPrefix) {
      const groups = groupChannelsByPrefix(analysis.channels);
      for (const [prefix, channels] of groups) {
        const methods = channels.map((ch) => this.channelToMethod(ch));
        protocols.push({
          name: `${toPascalCase(prefix)}Bridge`,
          methods,
          description: `IPC bridge for ${prefix} channels (${channels.length} methods)`,
        });
      }
    } else {
      const methods = analysis.channels.map((ch) => this.channelToMethod(ch));
      protocols.push({
        name: 'AppBridge',
        methods,
        description: `Complete IPC bridge (${methods.length} methods)`,
      });
    }

    const sourceCode = this.renderSpec(protocols);
    return {
      platform: this.platform,
      protocols,
      imports: this.getImports(),
      sourceCode,
      channelCount: analysis.totalChannels,
    };
  }

  protected channelToMethod(channel: IPCChannel): NativeMethodSpec {
    const methodName = toCamelCase(
      channel.name.replace(/[:\-_.]/g, '-').replace(/--+/g, '-'),
    );

    return {
      name: methodName,
      params: channel.params.map((p) => ({
        name: p.name,
        type: this.mapType(p.type, p.optional),
      })),
      returnType: this.mapType(channel.returnType, false),
      async: channel.async,
      description: channel.description || `IPC: ${channel.name}`,
      originalChannel: channel.name,
    };
  }

  protected abstract mapType(type: ParamType, optional: boolean): string;
  protected abstract getImports(): string[];
  protected abstract renderSpec(protocols: NativeProtocolSpec[]): string;
}

export class SwiftSpecGenerator extends SpecGenerator {
  platform: 'swift' | 'kotlin' = 'swift';

  protected mapType(type: ParamType, optional: boolean): string {
    const base: Record<ParamType, string> = {
      string: 'String',
      number: 'Double',
      boolean: 'Bool',
      object: '[String: Any]',
      array: '[Any]',
      buffer: 'Data',
      unknown: 'Any',
    };
    const mapped = base[type] || 'Any';
    return optional ? `${mapped}?` : mapped;
  }

  protected getImports(): string[] {
    return ['Foundation'];
  }

  protected renderSpec(protocols: NativeProtocolSpec[]): string {
    const lines: string[] = [
      '// Auto-generated from Electron IPC analysis',
      '// Do not edit manually — regenerate with electron-to-native-specgen',
      '',
      'import Foundation',
      '',
    ];

    for (const proto of protocols) {
      lines.push(`/// ${proto.description}`);
      lines.push(`protocol ${proto.name} {`);

      for (const method of proto.methods) {
        lines.push(`    /// ${method.description}`);
        lines.push(`    /// Original channel: "${method.originalChannel}"`);

        const params = method.params
          .map((p) => `${p.name}: ${p.type}`)
          .join(', ');
        const returnPart = method.returnType !== 'Any' ? ` -> ${method.returnType}` : '';
        const asyncPart = method.async ? 'async throws' : '';
        const signature = `    func ${method.name}(${params}) ${asyncPart}${returnPart}`;
        lines.push(signature.trimEnd());
      }

      lines.push('}');
      lines.push('');
    }

    return lines.join('\n');
  }
}

export class KotlinSpecGenerator extends SpecGenerator {
  platform: 'swift' | 'kotlin' = 'kotlin';

  protected mapType(type: ParamType, optional: boolean): string {
    const base: Record<ParamType, string> = {
      string: 'String',
      number: 'Double',
      boolean: 'Boolean',
      object: 'Map<String, Any>',
      array: 'List<Any>',
      buffer: 'ByteArray',
      unknown: 'Any',
    };
    const mapped = base[type] || 'Any';
    return optional ? `${mapped}?` : mapped;
  }

  protected getImports(): string[] {
    return ['kotlinx.coroutines'];
  }

  protected renderSpec(protocols: NativeProtocolSpec[]): string {
    const lines: string[] = [
      '// Auto-generated from Electron IPC analysis',
      '// Do not edit manually — regenerate with electron-to-native-specgen',
      '',
    ];

    for (const proto of protocols) {
      lines.push(`/** ${proto.description} */`);
      lines.push(`interface ${proto.name} {`);

      for (const method of proto.methods) {
        lines.push(`    /** ${method.description} */`);
        lines.push(`    // Original channel: "${method.originalChannel}"`);

        const params = method.params
          .map((p) => `${p.name}: ${p.type}`)
          .join(', ');
        const returnPart = method.returnType !== 'Any' ? `: ${method.returnType}` : '';
        const suspendPart = method.async ? 'suspend ' : '';
        lines.push(`    ${suspendPart}fun ${method.name}(${params})${returnPart}`);
      }

      lines.push('}');
      lines.push('');
    }

    return lines.join('\n');
  }
}
