# Electron-to-Native Specgen

> How 4 parallel agents reverse-engineered an Electron app's communication layer into Swift and Kotlin specifications

Analyze Electron app source code to extract all IPC channels and generate typed native platform specifications for Swift and Kotlin. Built to map 596 IPC channels connecting renderer and main processes into structured bridge protocols for a native rewrite — without spending twelve weeks reverse-engineering what the Electron app actually does.

## Architecture

```mermaid
flowchart LR
    A[Electron Source<br/>*.ts, *.js, *.tsx] --> B[ElectronAnalyzer<br/>Regex Extraction]
    B --> C[IPC Channels<br/>596 contracts]
    C --> D{Platform}
    D --> E[SwiftSpecGenerator<br/>protocol + async]
    D --> F[KotlinSpecGenerator<br/>interface + suspend]
    E --> G[Swift Protocols<br/>.swift files]
    F --> H[Kotlin Interfaces<br/>.kt files]

    B --> I[PreloadBridge<br/>Extractor]
    I --> J[contextBridge<br/>Method Map]

    style B fill:#6366f1,color:#fff
    style C fill:#22d3ee,color:#000
```

## Quick Start

```bash
git clone https://github.com/krzemienski/electron-to-native-specgen.git
cd electron-to-native-specgen
npm install
npm run build
```

## Usage

```bash
# Analyze an Electron app and generate Swift + Kotlin specs
npx electron-to-native-specgen --electron-root ./my-electron-app --output ./native-specs

# Generate only Swift specs
npx electron-to-native-specgen --electron-root ./app --output ./specs --platforms swift

# Generate without grouping by channel prefix
npx electron-to-native-specgen --electron-root ./app --output ./specs --no-group
```

### TypeScript API

```typescript
import { ElectronAnalyzer } from './analyzer';
import { SwiftSpecGenerator, KotlinSpecGenerator } from './spec-generator';

// Analyze Electron IPC surface
const analyzer = new ElectronAnalyzer('./my-electron-app');
const analysis = await analyzer.analyze();

console.log(`Total channels: ${analysis.totalChannels}`);
console.log(`Renderer → Main: ${analysis.rendererToMain}`);
console.log(`Main → Renderer: ${analysis.mainToRenderer}`);
console.log(`Bidirectional: ${analysis.bidirectional}`);
console.log(`Preload bridges: ${analysis.preloadBridges.length}`);

// Generate Swift protocols
const swiftGen = new SwiftSpecGenerator();
const swiftSpec = swiftGen.generate(analysis, true);
console.log(swiftSpec.sourceCode);

// Generate Kotlin interfaces
const kotlinGen = new KotlinSpecGenerator();
const kotlinSpec = kotlinGen.generate(analysis, true);
console.log(kotlinSpec.sourceCode);
```

### Channel Detection Patterns

The analyzer extracts IPC channels from these patterns:

| Pattern | Direction | Async |
|---------|-----------|-------|
| `ipcMain.handle('channel')` | renderer-to-main | Yes |
| `ipcMain.on('channel')` | renderer-to-main | No |
| `ipcRenderer.invoke('channel')` | renderer-to-main | Yes |
| `ipcRenderer.send('channel')` | renderer-to-main | No |
| `webContents.send('channel')` | main-to-renderer | No |
| `event.reply('channel')` | main-to-renderer | No |
| `contextBridge.exposeInMainWorld()` | preload bridge | - |

## From the Blog

This is the companion repo for [Agentic Development #26: 596 IPC Channels: Auto-Mapping Electron to Native Platform Specs](https://agenticdevelopment.com/posts/post-26-electron-to-native-specs).

Key findings:
- 596 IPC channels mapped in under 4 minutes by 4 parallel agents
- Channel grouping by prefix (e.g., `auth:login`, `auth:logout`) produced clean protocol boundaries
- Preload bridge extraction captured the actual API surface exposed to the renderer
- Generated Swift protocols and Kotlin interfaces served as the contract for native implementation

## License

MIT
