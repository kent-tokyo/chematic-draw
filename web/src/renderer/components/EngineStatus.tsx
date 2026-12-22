import type { AppLanguage } from '../store/uiStore';
import type { WasmStatus } from '../wasm/wasmBridge';

/** Placeholder shown in the workspace until the WASM chemistry engine is ready. */
export function EngineStatus({ status, error, language }: { status: WasmStatus; error: string | null; language: AppLanguage }) {
  return (
    <>
        {(status === 'idle' || status === 'loading') && (
          <div
            data-testid="wasm-loading"
            role="status"
            aria-live="polite"
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '14px',
              opacity: 0.7,
            }}
          >
            {language === 'ja' ? '化学エンジンを読み込み中…' : 'Loading chemistry engine…'}
          </div>
        )}
        {status === 'failed' && (
          <div
            data-testid="wasm-failed"
            role="alert"
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px',
              padding: '24px',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: '16px', fontWeight: 'bold', color: '#ff6b6b' }}>
              {language === 'ja' ? '化学エンジンの読み込みに失敗しました' : 'Failed to load the chemistry engine'}
            </div>
            <div style={{ fontSize: '12px', opacity: 0.8, maxWidth: '480px' }}>
              {error ?? 'Unknown error.'}
            </div>
            <div style={{ fontSize: '11px', opacity: 0.6 }}>
              {language === 'ja'
                ? 'アプリを再起動してください。解決しない場合はIssueを報告してください。'
                : 'Try restarting the app. If this keeps happening, please file an issue.'}
            </div>
          </div>
        )}
    </>
  );
}
