import React from 'react';
import { Modal } from '../common/Modal';
import { useUIStore, AppLanguage, PNG_DPI_OPTIONS, PngDpi, FigureStyle } from '../../store/uiStore';

const copy: Record<AppLanguage, { title: string; language: string; hint: string; close: string; options: Record<AppLanguage, string> }> = {
  en: { title: 'Settings', language: 'Interface language', hint: 'Changes apply immediately and are saved for the next launch.', close: 'Close', options: { en: 'English', ja: '日本語', zh: '简体中文' } },
  ja: { title: '環境設定', language: '表示言語', hint: '変更はすぐに反映され、次回起動時にも保持されます。', close: '閉じる', options: { en: 'English', ja: '日本語', zh: '简体中文' } },
  zh: { title: '设置', language: '界面语言', hint: '更改会立即生效，并保存到下次启动。', close: '关闭', options: { en: 'English', ja: '日本語', zh: '简体中文' } },
};

export function SettingsModal() {
  const isOpen = useUIStore((s) => s.showSettingsModal);
  const language = useUIStore((s) => s.language);
  const theme = useUIStore((s) => s.theme);
  const setLanguage = useUIStore((s) => s.setLanguage);
  const workspaceProfile = useUIStore((s) => s.workspaceProfile);
  const setWorkspaceProfile = useUIStore((s) => s.setWorkspaceProfile);
  const resetWorkspace = useUIStore((s) => s.resetWorkspace);
  const hideModal = useUIStore((s) => s.hideModal);
  const pngDpi = useUIStore((s) => s.pngDpi);
  const setPngDpi = useUIStore((s) => s.setPngDpi);
  const pngTransparent = useUIStore((s) => s.pngTransparent);
  const showProblems = useUIStore((s) => s.showProblems);
  const setShowProblems = useUIStore((s) => s.setShowProblems);
  const embedDrawing = useUIStore((s) => s.embedDrawing);
  const setEmbedDrawing = useUIStore((s) => s.setEmbedDrawing);
  const setPngTransparent = useUIStore((s) => s.setPngTransparent);
  const figureStyle = useUIStore((s) => s.figureStyle);
  const setFigureStyle = useUIStore((s) => s.setFigureStyle);
  const atomNumbers = useUIStore((s) => s.atomNumbers);
  const setAtomNumbers = useUIStore((s) => s.setAtomNumbers);
  const stereoLabels = useUIStore((s) => s.stereoLabels);
  const setStereoLabels = useUIStore((s) => s.setStereoLabels);
  const t = copy[language];

  return (
    <Modal
      isOpen={isOpen}
      title={t.title}
      onClose={() => hideModal('settings')}
      isDark={theme === 'dark'}
      width={440}
      height={370}
      actions={[{ label: t.close, onClick: () => hideModal('settings'), variant: 'primary' }]}
    >
      <div style={{ display: 'grid', gap: '10px' }}>
        <label htmlFor="language-select" style={{ fontWeight: 600, fontSize: '13px' }}>{t.language}</label>
        <select
          id="language-select"
          data-testid="language-select"
          aria-label={t.language}
          value={language}
          onChange={(event) => setLanguage(event.target.value as AppLanguage)}
          style={{ padding: '8px', borderRadius: '4px', fontSize: '13px' }}
        >
          {(Object.keys(t.options) as AppLanguage[]).map((option) => <option key={option} value={option}>{t.options[option]}</option>)}
        </select>
        <p style={{ margin: '4px 0 0', fontSize: '12px', opacity: 0.7 }}>{t.hint}</p>
        <label htmlFor="workspace-profile" style={{ marginTop: '10px', fontWeight: 600, fontSize: '13px' }}>
          {language === 'ja' ? 'ワークスペース' : language === 'zh' ? '工作区' : 'Workspace'}
        </label>
        <select
          id="workspace-profile"
          data-testid="workspace-profile"
          aria-label={language === 'ja' ? 'ワークスペースプロファイル' : 'Workspace profile'}
          value={workspaceProfile}
          onChange={(event) => setWorkspaceProfile(event.target.value as 'chemdraw' | 'compact')}
          style={{ padding: '8px', borderRadius: '4px', fontSize: '13px' }}
        >
          <option value="chemdraw">ChemDraw familiar</option>
          <option value="compact">Compact</option>
        </select>
        <p style={{ margin: 0, fontSize: '12px', opacity: 0.7 }}>
          {language === 'ja'
            ? 'ChemDraw familiar は左ツール、中央キャンバス、右プロパティの配置です。'
            : 'ChemDraw familiar keeps drawing tools left, the canvas centered, and properties right.'}
        </p>
        <button
          type="button"
          data-testid="reset-workspace"
          onClick={resetWorkspace}
          style={{ justifySelf: 'start', padding: '7px 10px' }}
        >
          {language === 'ja' ? 'ワークスペースを初期配置に戻す' : language === 'zh' ? '重置工作区' : 'Reset Workspace'}
        </button>
        <label htmlFor="figure-style" style={{ marginTop: '10px', fontWeight: 600, fontSize: '13px' }}>
          {language === 'ja' ? '図の書き出しスタイル（SVG・PNG・PDF）' : language === 'zh' ? '图形导出样式' : 'Figure style (SVG, PNG, PDF)'}
        </label>
        <select
          id="figure-style"
          data-testid="figure-style"
          value={figureStyle}
          onChange={(event) => setFigureStyle(event.target.value as FigureStyle)}
          style={{ padding: '8px', borderRadius: '4px', fontSize: '13px' }}
        >
          <option value="default">{language === 'ja' ? '標準（元素ごとの色）' : language === 'zh' ? '标准（元素颜色）' : 'Standard (element colours)'}</option>
          <option value="acs">ACS Document 1996</option>
          <option value="nature">Nature</option>
          <option value="rsc">Royal Society of Chemistry</option>
        </select>
        <label style={{ fontSize: '13px' }}>
          <input type="checkbox" data-testid="show-stereo-labels" checked={stereoLabels} onChange={(event) => setStereoLabels(event.target.checked)} />{' '}
          {language === 'ja' ? 'R/S・E/Z を表示' : language === 'zh' ? '显示 R/S 和 E/Z' : 'Show R/S and E/Z labels'}
        </label>
        <label style={{ fontSize: '13px' }}>
          <input type="checkbox" data-testid="show-problems" checked={showProblems} onChange={(event) => setShowProblems(event.target.checked)} />{' '}
          {language === 'ja' ? '描画の誤り（原子価・重なり・くさび）を表示' : language === 'zh' ? '标出绘图错误（价态、重叠、楔形键）' : 'Mark drawing mistakes (valence, overlap, wedges)'}
        </label>
        <label style={{ fontSize: '13px' }}>
          <input type="checkbox" data-testid="show-atom-numbers" checked={atomNumbers} onChange={(event) => setAtomNumbers(event.target.checked)} />{' '}
          {language === 'ja' ? '原子番号を表示' : language === 'zh' ? '显示原子编号' : 'Show atom numbers'}
        </label>
        <label htmlFor="png-dpi" style={{ marginTop: '10px', fontWeight: 600, fontSize: '13px' }}>
          {language === 'ja' ? 'PNG 書き出し解像度' : language === 'zh' ? 'PNG 导出分辨率' : 'PNG export resolution'}
        </label>
        <select
          id="png-dpi"
          data-testid="png-dpi"
          value={pngDpi}
          onChange={(event) => setPngDpi(Number(event.target.value) as PngDpi)}
          style={{ padding: '8px', borderRadius: '4px', fontSize: '13px' }}
        >
          {PNG_DPI_OPTIONS.map((dpi) => <option key={dpi} value={dpi}>{dpi} dpi{dpi === 300 ? (language === 'ja' ? '（論文向け）' : ' (print)') : ''}</option>)}
        </select>
        <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13px' }}>
          <input
            type="checkbox"
            data-testid="png-transparent"
            checked={pngTransparent}
            onChange={(event) => setPngTransparent(event.target.checked)}
          />
          {language === 'ja' ? 'PNG の背景を透明にする' : language === 'zh' ? 'PNG 背景透明' : 'Transparent PNG background'}
        </label>
        <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13px' }}>
          <input type="checkbox" data-testid="embed-drawing" checked={embedDrawing} onChange={(event) => setEmbedDrawing(event.target.checked)} />
          {language === 'ja' ? '図（PNG・SVG・PDF）に編集データを含める' : language === 'zh' ? '在图片（PNG、SVG、PDF）中保存可编辑数据' : 'Keep editable drawing data in PNG, SVG and PDF figures'}
        </label>
      </div>
    </Modal>
  );
}
