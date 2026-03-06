/**
 * Electron-to-Native Spec Generator
 *
 * Analyzes Electron app source code to extract IPC channels, renderer-main
 * contracts, and generates platform-native specifications for Swift and Kotlin.
 */

export { ElectronAnalyzer } from './analyzer';
export { SpecGenerator, SwiftSpecGenerator, KotlinSpecGenerator } from './spec-generator';
export type { IPCChannel, AnalysisResult, PlatformSpec } from './types';
