import React, { useCallback, useEffect, useState } from 'react';
import { MoleculeDto, ReactionSchemeContext } from '../renderer/store/types';
import { browserDocumentHost } from '../lib/documentHost';
import { MAX_RECOVERY_TEXT_LENGTH, parseBrowserSession, serializeBrowserSession } from '../lib/browserSession';

interface BrowserRecoveryOptions {
  molecule: MoleculeDto;
  scheme: ReactionSchemeContext | null;
  isDirty: boolean;
  ja: boolean;
  currentFingerprint: React.RefObject<string>;
  initialFingerprint: React.RefObject<string>;
  onMoleculeLoaded: (molecule: MoleculeDto, fileName?: string) => void;
  onStatus: (message: string) => void;
  loadScheme: (scheme: ReactionSchemeContext) => void;
  clearScheme: () => void;
}

/** Offers to restore the last session, then keeps a copy of unsaved work. */
export function useBrowserRecovery({ molecule, scheme, isDirty, ja, currentFingerprint, initialFingerprint, onMoleculeLoaded, onStatus, loadScheme, clearScheme }: BrowserRecoveryOptions) {
  const [recoveryReady, setRecoveryReady] = useState(false);
  const reportRecoveryFailure = useCallback(() => onStatus(ja
    ? '自動復旧データを保存できません。セッションを保存してください。'
    : 'Automatic recovery could not update browser storage. Save your session.'), [ja, onStatus]);
  const clearRecoverySafely = useCallback(() => {
    void browserDocumentHost.clearRecovery().catch(reportRecoveryFailure);
  }, [reportRecoveryFailure]);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // The copy being offered, so that only it is removed.
      let offered: string | null = null;
      const discardOffered = async () => {
        if (offered !== null) await browserDocumentHost.discardRecovery(offered);
      };
      try {
        const copy = await browserDocumentHost.readRecovery();
        if (copy) {
          offered = copy.slot;
          const recovered = parseBrowserSession(copy.text);
          if (!cancelled) {
            const shouldRestore = window.confirm(ja ? '前回の編集を復元しますか？' : 'Restore the previous browser session?');
            if (shouldRestore) {
              if (currentFingerprint.current !== initialFingerprint.current && !window.confirm(ja
                ? '現在の変更を破棄して復元しますか？'
                : 'Discard current changes and restore the previous session?')) {
                setRecoveryReady(true);
                onStatus(ja ? '現在の編集を保持しました' : 'Kept current changes');
                return;
              }
              onMoleculeLoaded(recovered.molecule, 'browser-recovery.schematic.json');
              if (recovered.scheme) loadScheme(recovered.scheme); else clearScheme();
              onStatus(ja ? '前回のセッションを復元しました' : 'Previous session restored');
              try {
                // Keep it as this page's copy before removing the old one.
                await browserDocumentHost.writeRecovery(copy.text);
                await discardOffered();
              } catch { reportRecoveryFailure(); }
            } else {
              try { await discardOffered(); }
              catch { reportRecoveryFailure(); return; }
              onStatus(ja ? '復旧データを破棄しました' : 'Recovery discarded');
            }
          }
        }
        if (!cancelled) setRecoveryReady(true);
      } catch {
        if (!cancelled) {
          const discard = window.confirm(ja
            ? '復旧データを読み込めません。破棄して自動復旧を再開しますか？ キャンセルするとデータは保持されますが、自動復旧は停止します。'
            : 'Recovery data could not be read. Discard it and enable automatic recovery? Cancel keeps the data but disables automatic recovery.');
          if (discard) {
            try { await discardOffered(); }
            catch { reportRecoveryFailure(); return; }
            if (!cancelled) {
              setRecoveryReady(true);
              onStatus(ja ? '復旧データを破棄し、自動復旧を再開しました' : 'Recovery data discarded; automatic recovery enabled');
            }
          } else {
            onStatus(ja ? '自動復旧は停止中です。セッションを保存してください。' : 'Automatic recovery is disabled; save your session.');
          }
        }
      }
    })();
    return () => { cancelled = true; };
    // Restore exactly once when the browser host mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!recoveryReady) return;
    if (!isDirty) {
      clearRecoverySafely();
      return;
    }
    const timeout = window.setTimeout(() => {
      try {
        const snapshot = serializeBrowserSession(molecule, scheme);
        if (snapshot.length <= MAX_RECOVERY_TEXT_LENGTH) void browserDocumentHost.writeRecovery(snapshot).catch(reportRecoveryFailure);
        else reportRecoveryFailure();
      } catch {
        reportRecoveryFailure();
      }
    }, 2000);
    return () => window.clearTimeout(timeout);
  }, [molecule, scheme, recoveryReady, isDirty, clearRecoverySafely, reportRecoveryFailure]);

  return { recoveryReady, clearRecoverySafely };
}
