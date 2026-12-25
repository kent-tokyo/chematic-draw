import React, { useState } from 'react';

/** The notes over the canvas: how to start, and what to do on an empty page. */
export function CanvasGuides({ theme, language, isEmpty }: { theme: string; language: string; isEmpty: boolean }) {
  const [showQuickStart, setShowQuickStart] = useState(true);

  return (
    <>
      {showQuickStart && !isEmpty && (
        <div
          data-testid="quick-start-guide"
          role="note"
          style={{ position: 'absolute', top: '16px', left: '16px', maxWidth: '260px', padding: '12px 14px', backgroundColor: theme === 'dark' ? '#2f3a47' : '#ffffff', color: theme === 'dark' ? '#d8deea' : '#1d2430', border: `1px solid ${theme === 'dark' ? '#52657a' : '#c9d3e0'}`, borderRadius: '6px', boxShadow: '0 4px 16px rgba(0,0,0,0.2)', fontSize: '11px', pointerEvents: 'none' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '6px' }}>
            <strong>Start here</strong>
            <button onClick={() => setShowQuickStart(false)} aria-label="Dismiss quick start guide" title="Dismiss" style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: '16px', lineHeight: 1, pointerEvents: 'auto' }}>×</button>
          </div>
          <div>{language === 'ja' ? '原子ツールを選び、キャンバスをクリックして描画します。' : 'Choose an atom tool, then click the canvas to draw.'}</div>
          <div style={{ marginTop: '4px', opacity: 0.8 }}>{language === 'ja' ? <>テンプレートから構造を選ぶか、<strong>?</strong>でショートカットを確認できます。</> : <>Use Templates for ready-made structures, or press <strong>?</strong> for shortcuts.</>}</div>
        </div>
      )}
      {isEmpty && (
        <div
          data-testid="empty-canvas-guide"
          role="note"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'column',
            gap: '8px',
            color: theme === 'dark' ? '#d8deea' : '#1d2430',
            opacity: 0.72,
            pointerEvents: 'none',
            textAlign: 'center',
            padding: '24px',
          }}
        >
          <strong>{language === 'ja' ? '分子を作成' : 'Start a molecule'}</strong>
          <span>{language === 'ja' ? '原子ツールを選ぶか、C・N・O・S・Pキーを押します。' : 'Choose an atom tool, or press C, N, O, S, or P.'}</span>
          <span>{language === 'ja' ? 'Selectで原子を移動し、1〜4で結合を描画します。' : 'Choose Select to move atoms and use 1–4 to draw bonds.'}</span>
        </div>
      )}
    </>
  );
}
