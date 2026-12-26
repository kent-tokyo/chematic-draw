import { withAtomNotes } from '../lib/figureNotes';
import type React from 'react';
import { useReactionSchemeStore } from '../store/reactionSchemeStore';
import { toSvg } from '../wasm/wasmBridge';
import { useUIStore } from '../store/uiStore';
import { figurePdf } from '../lib/figurePdf';
import { browserDocumentHost } from '../../lib/documentHost';
import { exportSchemeAsJSON, importSchemeFromJSON, exportSchemeAsSVG, exportSchemeAsCSV, SchemeFontScale, SchemePageSize, SchemeSvgPreset } from '../lib/schemeExport';
import { exportRxn, importRxn, rxnFromRdf, lacksCoordinates, rxnSchemeV2000Losses, rxnV2000Losses } from '../lib/rxnExport';
import { assertPublicationLayout } from '../lib/layoutMetrics';
import * as wasmBridge from '../wasm/wasmBridge';
import { exportLossMessage, exportLosses } from '../lib/exportLoss';
import { assertReactionDocument } from '../lib/reactionDocumentGate';
import { getElectronApi } from '../electronApi';
import { downloadFile } from '../lib/download';
import { assertFileSize } from '../../lib/fileSize';
import type { ReactionSchemeContext } from '../store/types';

type SchemeState = ReturnType<typeof useReactionSchemeStore.getState>;

/** Export a reaction scheme (JSON, SVG, PDF, CSV, RXN) and import JSON or RXN. */
/** Reaction figures are always set as a journal sets them. */
const journalStyle = () => {
  const { figureStyle } = useUIStore.getState();
  return figureStyle === 'default' ? 'acs' : figureStyle;
};

export function useReactionFileActions({ scheme, schemeLayout, svgPreset, pageSize, fontScale, isJapanese, setStatus, loadScheme, fileInputRef }: {
  scheme: ReactionSchemeContext;
  schemeLayout: SchemeState['schemeLayout'];
  svgPreset: SchemeSvgPreset;
  pageSize: SchemePageSize;
  fontScale: SchemeFontScale;
  isJapanese: boolean;
  setStatus: (status: string) => void;
  loadScheme: SchemeState['loadScheme'];
  fileInputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const handleExportJSON = () => {
    try {
      assertReactionDocument(scheme);
      const json = exportSchemeAsJSON(
        scheme,
        useReactionSchemeStore.getState().atomMappings,
        useReactionSchemeStore.getState().reactionClassification,
        useReactionSchemeStore.getState().greenMetrics
      );
      downloadFile(`${scheme.title || 'scheme'}_export.json`, json, 'application/json');
      setStatus(isJapanese ? 'JSONとして出力しました' : 'Exported as JSON');
    } catch (error) {
      setStatus(isJapanese ? `JSON出力を停止しました: ${(error as Error).message}` : `JSON export blocked: ${(error as Error).message}`);
    }
  };

  const handleExportSVG = () => {
    if (!schemeLayout) return;
    try {
      assertPublicationLayout(schemeLayout);
      const svg = exportSchemeAsSVG(
        scheme,
        schemeLayout,
        useReactionSchemeStore.getState().atomMappings,
        useReactionSchemeStore.getState().greenMetrics,
        { preset: svgPreset, pageSize, fontScale, renderMolecule: (molecule) => toSvg(withAtomNotes(molecule), journalStyle()) }
      );
      downloadFile(`${scheme.title || 'scheme'}_diagram.svg`, svg, 'image/svg+xml');
      setStatus(isJapanese ? 'SVGとして出力しました' : 'Exported as SVG');
    } catch (error) {
      setStatus(isJapanese ? `SVG出力を停止しました: ${(error as Error).message}` : `SVG export blocked: ${(error as Error).message}`);
    }
  };

  const handleExportPDF = async () => {
    const api = getElectronApi();
    const fileName = `${scheme.title || 'scheme'}_publication.pdf`;
    const result = api ? await api.fileSaveDialog(fileName) : null;
    if (result && (result.canceled || !result.filePath)) return;
    try {
      if (!schemeLayout) throw new Error('Reaction layout is not ready');
      assertPublicationLayout(schemeLayout);
      const svg = exportSchemeAsSVG(
        scheme,
        schemeLayout,
        useReactionSchemeStore.getState().atomMappings,
        useReactionSchemeStore.getState().greenMetrics,
        { preset: svgPreset, pageSize, fontScale, renderMolecule: (molecule) => toSvg(withAtomNotes(molecule), journalStyle()) }
      );
      if (!api || !result?.filePath) {
        // The browser has no print dialog for this; write the vector PDF here.
        // It supports no scaling transforms, which only the screen preset uses.
        if (svgPreset !== 'journal') throw new Error(isJapanese ? 'PDFは「論文（モノクロ）」で出力してください' : 'Choose the Journal preset for PDF');
        const pdf = await figurePdf(svg);
        browserDocumentHost.downloadBase64(fileName, pdf.base64, 'application/pdf');
        setStatus(pdf.embedded
          ? (isJapanese ? '出版用PDFとして出力しました' : 'Exported publication PDF')
          : (isJapanese ? 'PDFを出力しました（フォントは埋め込まれていません）' : 'Exported PDF (fonts are not embedded)'));
        return;
      }
      const writeResult = await api.exportPdf(result.filePath, svg);
      setStatus(writeResult.success
        ? (isJapanese ? '出版用PDFとして出力しました' : 'Exported publication PDF')
        : `${isJapanese ? 'PDF出力に失敗しました' : 'PDF export failed'}: ${writeResult.error ?? 'Unknown error'}`);
    } catch (error) {
      setStatus(`${isJapanese ? 'PDF出力を停止しました' : 'PDF export blocked'}: ${(error as Error).message}`);
    }
  };

  const handleExportCSV = () => {
    const csv = exportSchemeAsCSV(
      scheme,
      useReactionSchemeStore.getState().reactionClassification,
      useReactionSchemeStore.getState().greenMetrics
    );
    downloadFile(`${scheme.title || 'scheme'}_report.csv`, csv, 'text/csv');
    setStatus(isJapanese ? 'CSVとして出力しました' : 'Exported as CSV');
  };

  const handleExportRXN = () => {
    const step = scheme.steps[0];
    const reactants = scheme.steps.flatMap((currentStep) => currentStep.reactants);
    const products = scheme.steps.length === 1 ? scheme.steps[0].products : [];
    const stepLosses = rxnSchemeV2000Losses(scheme.steps.length);
    if (stepLosses.length > 0) {
      setStatus(stepLosses[0].message);
      return;
    }
    const semanticLosses = rxnV2000Losses({
      reactants,
      products,
      agents: step.agents,
      reactantCoefficients: step.reactantCoefficients,
      productCoefficients: step.productCoefficients,
    });
    if (semanticLosses.length > 0) {
      setStatus(semanticLosses.map((loss) => loss.message).join(' '));
      return;
    }
    const losses = [...reactants, ...products].flatMap((molecule) => exportLosses(molecule, 'rxn-v2000'));
    if (losses.length > 0 && !window.confirm(exportLossMessage(`${scheme.title || 'reaction'}_export.rxn`, losses))) {
      setStatus(isJapanese ? 'RXN出力をキャンセルしました' : 'RXN export cancelled');
      return;
    }
    const rxn = exportRxn({ reactants, products }, wasmBridge.toMolV2000);
    downloadFile(`${scheme.title || 'reaction'}_export.rxn`, rxn, 'chemical/x-mdl-rxn');
    setStatus(isJapanese ? 'RXN V2000として出力しました' : 'Exported as RXN V2000');
  };

  const handleImportJSON = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      assertFileSize(file);
      const text = await file.text();
      const rdf = file.name.toLowerCase().endsWith('.rdf');
      const importedScheme = rdf || file.name.toLowerCase().endsWith('.rxn')
        ? (() => {
          const rxn = importRxn(rdf ? rxnFromRdf(text) : text, (block) => {
            const molecule = wasmBridge.parseMolecule(block);
            return lacksCoordinates(molecule) ? wasmBridge.cleanLayout(molecule) : molecule;
          });
          return {
            id: `scheme-${Date.now()}`,
            title: file.name.replace(/\.(?:rxn|rdf)$/i, ''),
            description: 'Imported from RXN V2000',
            steps: [{ id: `step-${Date.now()}`, reactants: rxn.reactants, products: rxn.products, arrows: [], mechanismType: 'sn2' as const, conditions: {}, arrowType: 'single' as const }],
            currentStepIndex: 0,
            viewMode: 'step' as const,
          };
        })()
        : importSchemeFromJSON(text);
      if (importedScheme) {
        loadScheme(importedScheme);
        setStatus(`${isJapanese ? 'スキームを読み込みました' : 'Imported scheme'}: ${importedScheme.title}`);
      } else {
        setStatus(isJapanese ? 'JSONの読み込みに失敗しました' : 'Failed to import JSON');
      }
    } catch {
      setStatus(isJapanese ? 'ファイルの読み込み中にエラーが発生しました' : 'Error reading file');
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return { handleExportJSON, handleExportSVG, handleExportPDF, handleExportCSV, handleExportRXN, handleImportJSON };
}
