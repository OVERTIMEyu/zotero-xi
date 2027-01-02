# 息 · 测试分支

本分支 `testing` 从 `design/liquid-glass` 的 `f379b57` 建立。常规版仍在 `main`，下方官网和 Release 链接指向常规版。

- 运行 `python 构建.py`，在「安装包」中选择一个包含「轻量测试」的 XPI。独立版内置翻译模块，依赖版需要 LitMTrans 2.2.0。
- 测试插件使用独立 ID `yidu-testing@local.zotero`。同一 Zotero 配置请先停用常规版、玻璃版，切回前先停用测试版。它们共用文献缓存和阅读偏好，清理缓存会影响其他版本。
- 「研读 → 高级材质」默认关闭，使用纯色卡片。开启后使用无色玻璃，工具栏、目录和菜单会跟随指针显示高光。切换立即应用到已打开的面板。系统高对比度下使用卡片，减少动态效果时停用指针跟随。
- 旧测试版的省电选择会转换为对应的材质。专注阅读独立记住普通模式或 3D 书页，切换材质不会更改上次的阅读选择。
- 收起译文 5 秒后释放空闲面板，再次打开时读取本地缓存。翻译、导出或加载期间会暂缓释放，已创建的 DeepSeek 网页会话继续保留。
- 运行 `./测试.ps1` 可一次完成构建与自动测试。脚本不安装插件，也不合并代码。后续测试步骤见 [分支约定](AGENTS.md)。

---

<p align="center">
  <a href="https://overtimeyu.github.io/zotero-xi/"><img src="docs/logo.png" width="104" alt="息 Xi · 蓝色书页"></a>
</p>

<h1 align="center">息 <sup>Xi</sup></h1>

<p align="center">给 Zotero 的双语阅读插件</p>

<p align="center">
  <a href="https://overtimeyu.github.io/zotero-xi/"><strong>在线试读 ↗</strong></a>　 ·　
  <a href="https://github.com/OVERTIMEyu/zotero-xi/releases/latest"><strong>下载插件</strong></a>　 ·　
  <a href="使用指南.md">使用指南</a>　 ·　
  <a href="CREDITS.md">致谢</a>
</p>

<p align="center">
  <a href="https://overtimeyu.github.io/zotero-xi/"><img src="docs/preview.png" alt="息 Xi · 双语对读交互示例，点击试读流式、排版和专注三种模式" width="100%"></a>
</p>

**快速、轻量，追求准确。** 复用已有解析，打开就能读。MinerU 提取正文、图表与公式，DeepSeek 网页或 Codex 翻译全文，**无需额外下载模型**。可附上术语表，点选译句就能核对原文。

**优雅、实用，原汁原味。** 译文就在原生 PDF 旁。照常选字、做批注、写笔记，需要分享时再导出译文 PDF，自动挂回文献条目。

| 流式阅读 | 排版阅读 | 专注阅读 |
| :--- | :--- | :--- |
| 调整字号，两侧同步滚动 | 对照栏位和图表，点图放大 | 摊开双语书页，用方向键翻页 |

**选译文，核对原句。** 在「研读」打开「选译文时同步选中原文」，拖选译文就能在 PDF 中选中对应原句。支持跨段和相邻两页。取消选择会清除同步选区，右键可选择保存为批注。

### 从打开论文到开始翻译

<table>
<tr>
  <td width="50%" align="center"><strong>01　打开蓝色书页</strong><br><sub>直接翻译，或先解析看看原文</sub></td>
  <td width="50%" align="center"><strong>02　自动提交翻译</strong><br><sub>在阅读器里查看 DeepSeek 进度</sub></td>
</tr>
<tr>
  <td valign="top"><a href="docs/start.png"><img src="docs/start.png" alt="息启动页实拍，开始翻译和仅解析两个入口" width="100%"></a></td>
  <td valign="top"><a href="docs/translate.png"><img src="docs/translate.png" alt="DeepSeek 网页翻译实拍，上方整理术语，下方仍可阅读论文" width="100%"></a></td>
</tr>
</table>

### 安装到 Zotero 10 / 11

| 选一个版本 | 下载 XPI |
| --- | --- |
| 首次使用，内置翻译核心 | [**独立版 ↓**](https://github.com/OVERTIMEyu/zotero-xi/releases/download/v0.13.0/xi-standalone-0.13.0.xpi) |
| 已启用 [LitMTrans 2.2.0](https://github.com/SRT117/LitMTrans-Zotero/releases/tag/v2.2.0)，共用解析和译文 | [**依赖版 ↓**](https://github.com/OVERTIMEyu/zotero-xi/releases/download/v0.13.0/xi-companion-0.13.0.xpi) |

在 Zotero 选择 **工具 → 插件 → ⚙ → 从文件安装插件**，选中下载的 XPI。打开 PDF，点击工具栏上的蓝色书页。

新解析会上传 PDF 到 MinerU，翻译会将待译内容发送给所选服务。Codex 入口适用于 Windows。[配置与数据说明 →](使用指南.md#数据与隐私)

在「研读 → 数据管理」可迁移全部共享缓存和本地模型。确认后重启 Zotero 生效，重启前可取消。[查看迁移说明](使用指南.md#数据与隐私)

### 特别感谢

感谢 **[SRT117 / LitMTrans-Zotero](https://github.com/SRT117/LitMTrans-Zotero)** 和所有贡献者。「息」复用了 LitMTrans 的解析、翻译、句子配对和书页阅读代码。喜欢这些功能，也欢迎给上游点一颗 ⭐。

[全部致谢与第三方许可](CREDITS.md)　·　[从源码构建](使用指南.md#从源码构建)

原创部分按 [MIT + NO CLAUDE 1.0](LICENSE) 公开源码。LitMTrans 保持 [MIT 许可](licenses/LitMTrans.txt)，其余第三方组件沿用原许可。
