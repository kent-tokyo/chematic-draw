# chematic-draw

[![CI](https://github.com/kent-tokyo/chematic-draw/actions/workflows/test.yml/badge.svg)](https://github.com/kent-tokyo/chematic-draw/actions/workflows/test.yml)
[![Release](https://img.shields.io/github/v/release/kent-tokyo/chematic-draw?display_name=tag&sort=semver)](https://github.com/kent-tokyo/chematic-draw/releases/latest)
[![Docs](https://img.shields.io/badge/docs-documentation-2563eb)](docs/README.md)

**無料の化学構造式エディタです。インストール不要で、ChemDraw の CDXML ファイルをブラウザで開いて編集・保存できます。**

<p align="center">
  <a href="https://kent-tokyo.github.io/chematic-draw/?editor=1"><img src="https://img.shields.io/badge/%E2%96%B6%20%E3%83%96%E3%83%A9%E3%82%A6%E3%82%B6%E3%81%A7%E4%BB%8A%E3%81%99%E3%81%90%E8%A9%A6%E3%81%99-1e6fb8?style=for-the-badge" alt="ブラウザで今すぐ試す" height="44"></a>
</p>

<p align="center">
  <a href="https://kent-tokyo.github.io/chematic-draw/?editor=1"><img src="docs/images/demo.gif" alt="ChemDraw の CDXML ファイルを開き、原子を変えて保存する様子" width="960"></a>
</p>

CDXML は対応サブセットです。テスト用の ChemDraw 保存ファイル75件のうち、69件が開き、その69件すべてが保存して開き直しても同じ構造になります（[測定方法](docs/COMPARISON.md#measured-opening-chemdraw-files)）。お手元のファイルで先に確認してください（[既知の制限](docs/KNOWN_LIMITATIONS.md)）。ファイルは端末内で処理し、アップロードしません。

ブラウザで化学構造式を表示・変換・編集できるオープンソースのアプリです。
SMILESを入力するか構造ファイルを開き、そのまま書き出しや編集に進めます。
化学処理は[`crates/chem-wasm`](crates/chem-wasm)のRust/WASMブリッジを使い、端末内で実行します。

対応範囲を明示したワークフローでは、実務的に利用できるプロダクトです。日常的な
構造式作図、ファイル交換、確認作業を、ChemDrawなどから無理なく移行できます。

## できること

- マウス・キーボード・テンプレートを使った2D作図、Undo/Redo、自動保存、復旧、
  ChemDrawに近い／コンパクトなワークスペース
- 物性、Lipinski、立体異性体、SMARTS、ECFP4類似度、有界MCS、3D、対応NMRデータの確認
- 反応スキーム、機構矢印、係数、条件の編集と、構造的一貫性診断、複数反応物SMIRKS実行
- キャンバスの反応式から試薬量の表（当量、mmol、質量、体積、理論収量、収率）を作成
- SMILES、MOL V2000/V3000、SDF、CML、対応CDXML、RXN、反応JSON、SVG、PNG、PDF、
  session bundleの入出力。情報が失われる場合は明示します。
- 日本語・英語・簡体字中国語、ダークモード。PubChemは明示的なネットワーク検索です。

## ChemDrawワークフローの移行

| 用途 | chematic-draw | 判断 |
|---|---|---|
| 日常的な2D作図・反応スキーム | 対応 | ローカル編集、テンプレート、ステップ、診断を利用できます。 |
| SMILES・MOL・SDF・CML交換 | 対応 | 通常の構造交換に推奨します。 |
| 基本構造・ページ情報を含むCDXML | 対応サブセット | 移行前に代表ファイルで確認してください。 |
| 高度なテンプレート、自動レイアウト、厳密な出版組版 | 部分対応 | 決定的レイアウトとSVG・PNG・PDFを利用し、最終組版は元ツールでも確認してください。 |

これは機能の点数比較ではなく、用途判断のための表です。本番文書を移行する前に、
[移行ガイド](docs/MIGRATION.md)、[形式互換表](docs/INTEROP.md)、
[既知の制限](docs/KNOWN_LIMITATIONS.md)を確認してください。

## 1.x デスクトップ版からの移行

バージョン2からブラウザ版になりました。デスクトップ版の開発・配布は1.xで終了しました。1.xから移行する場合は、作業内容をセッションファイルや対応する構造・反応ファイルとして保存してください。1.x のデスクトップ版は[GitHub Releases](https://github.com/kent-tokyo/chematic-draw/releases)からダウンロードできます。

## 開発を始める

```bash
git clone https://github.com/kent-tokyo/chematic-draw.git
cd chematic-draw/web
npm ci
npm run build:wasm
npm run build
```

Node.js 24+、Rust、`wasm32-unknown-unknown` target、`wasm-pack`が必要です。
使い方は[Quick Start](docs/QUICK_START.md)、開発・テストは
[Build](docs/BUILD.md)を参照してください。

## 文書と開発系列

[文書一覧](docs/README.md)から、利用方法、形式、API、リリース境界を確認できます。
公開データ契約とElectron非依存の埋め込みパッケージは
[`packages/chematic-contract`](packages/chematic-contract/README.md)と
[`packages/chematic-web`](packages/chematic-web/README.md)にあります。

`v3.7.0`は`chematic` v1.3.14 以降の main（2cdc7366）を使用します。
MITライセンスです。開発方針は[Contributing](CONTRIBUTING.md)、脆弱性報告は
[Security](SECURITY.md)を参照してください。
