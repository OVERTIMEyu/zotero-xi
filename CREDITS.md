# 致谢与第三方许可

## 特别感谢 [SRT117 / LitMTrans-Zotero](https://github.com/SRT117/LitMTrans-Zotero)

LitMTrans 是「息」的翻译和阅读基础。我们直接复用了它的工作成果，包括 MinerU 解析、DeepSeek 网页翻译、译文导入与缓存、句子配对、图片处理和书页阅读。谢谢 SRT117 和每一位贡献者。

- 构建固定使用 [v2.1.10](https://github.com/SRT117/LitMTrans-Zotero/releases/tag/v2.1.10)。原作版权归 SRT117 所有，保留 [MIT 许可](https://github.com/SRT117/LitMTrans-Zotero/blob/v2.1.10/LICENSE)。
- 两版均提取并适配书页、句子高亮、图片处理和相关样式。依赖版通过运行中的 LitMTrans 使用翻译功能。独立版另含所需核心模块，对加载入口、资源地址、存储迁移与 Zotero 11 的凭据读取做了调整。具体变更见 [构建脚本](https://github.com/OVERTIMEyu/zotero-xi/blob/main/构建.py)。
- 「息」是独立维护的原生阅读面板。欢迎给 [LitMTrans](https://github.com/SRT117/LitMTrans-Zotero) 点星，在上游体验完整工作台。有关「息」的反馈请提交到[本项目](https://github.com/OVERTIMEyu/zotero-xi/issues)。

## 随包分发

| 项目 | 用途 | XPI 内的许可位置 |
| --- | --- | --- |
| [LitMTrans](https://github.com/SRT117/LitMTrans-Zotero) | 上述组件和翻译核心 | `book/LICENSE`、`book/THIRD_PARTY_NOTICES.md`，独立版另有 `lit/LICENSE` 与 `lit/THIRD_PARTY_NOTICES.md` |
| [Three.js](https://github.com/mrdoob/three.js) | 3D 书页 | `assets/vendor/three/LICENSE` |
| [KaTeX](https://github.com/KaTeX/KaTeX) 与配套字体 | 公式 | 独立版 `lit/assets/vendor/katex/LICENSE.txt`、`lit/assets/vendor/licenses/KaTeX-Fonts-OFL-1.1.txt` |
| [pako](https://github.com/nodeca/pako) · [pdf-lib](https://github.com/Hopding/pdf-lib) | 解压与 PDF 处理 | 独立版 `lit/assets/vendor/licenses/npm/` |

独立版还保留了上游的 `lit/docs/licensing/` 清单与 `lit/assets/vendor/licenses/`，包括上游对 [zotero-mcp](https://github.com/cookjohn/zotero-mcp) 等项目的声明。清单覆盖完整的上游发行版，实际打包范围以构建脚本为准，例如本项目没有分发 CAJ 转换器。

## 设计与技术参考

| 方向 | 项目 |
| --- | --- |
| 阅读器、文本层与附件 | [Zotero](https://github.com/zotero/zotero) · [Zotero Reader](https://github.com/zotero/reader) · [PDF.js](https://github.com/mozilla/pdf.js) |
| 论文结构与翻译流程 | [MinerU](https://github.com/opendatalab/MinerU) · [PaperTranslate](https://github.com/Last-diary/PaperTranslate-Zotero-Plugin) · [Zotero PDF Translate](https://github.com/windingwind/zotero-pdf-translate) |
| 分栏、同步滚动与缓动 | [Zotero PDF Content Flow](https://github.com/dawaltconley/zotero-pdf-content-flow) · [VS Code](https://github.com/microsoft/vscode) · [Lenis](https://github.com/darkroomengineering/lenis) |
| 句子对齐调研 | [Bertalign](https://github.com/bfsujason/bertalign) · [Vecalign](https://github.com/thompsonb/vecalign) |
| 网页交互调研与命令行翻译 | [Zotero WebAI](https://github.com/lineex/Zotero-WebAI) · [ChatALL](https://github.com/ai-shifu/ChatALL) · [OpenAI Codex](https://github.com/openai/codex) |
| 控件与交互 | [shadcn/ui](https://github.com/shadcn-ui/ui) · [Radix Primitives](https://github.com/radix-ui/primitives) · [Magic UI](https://github.com/magicuidesign/magicui) · [Aceternity UI](https://ui.aceternity.com/) · [Liquid Glass React](https://github.com/rdev/liquid-glass-react) |
| 书页视觉 | [Folio](https://github.com/proclus381/folio)，由 LitMTrans 书页模块注明的灵感来源 |

这些参考项目没有作为整套依赖打入「息」。感谢各项目的作者、维护者和社区。

## 许可边界

「息」的原创部分使用 [MIT + NO CLAUDE 1.0](https://github.com/the-shop/mitnc/tree/v1.0)。上游代码、资源与字体保留各自许可，根目录的 LICENSE 不改变任何第三方授予的权利。
