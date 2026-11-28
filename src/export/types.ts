import type { PatchDocument } from '../model/schema';

/**
 * The seam between the export dialog and the Ableton Live 12 project builder (Task 10).
 * The dialog owns progress, cancel and download; the exporter only builds the file.
 */

export type ExportStep = 'prepare' | 'render' | 'master' | 'midi' | 'package';

export interface ExportProgress {
  step: ExportStep;
  /** 0..1 across the whole export, not just this step. */
  ratio: number;
  /** Optional plain-language detail, for example the stem being rendered. */
  detail?: string;
}

export interface AbletonExportOptions {
  bakeSidechain: boolean;
  includeMasterMix: boolean;
  /** Aborted when the player presses Cancel or closes the dialog. */
  signal?: AbortSignal;
  onProgress?: (progress: ExportProgress) => void;
}

export interface AbletonExportResult {
  filename: string;
  blob: Blob;
}

export type AbletonExporter = (doc: PatchDocument, options: AbletonExportOptions) => Promise<AbletonExportResult>;
