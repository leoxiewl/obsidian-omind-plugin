# OMind

在 Obsidian 中用同一份 Markdown 大纲编辑思维导图。

OMind 提供两种可以随时切换的工作区视图：

- **Mind map**：XMind 风格的单向思维导图画布，支持平移、缩放、框架适配、分支折叠和拖拽换父级。
- **Outline**：适合快速输入和调整结构的层级大纲。

节点可以是任意文字，也可以混合 `[[Obsidian 双链]]`。双链提交后会使用链接样式显示，单击即可通过 Obsidian 原生工作区打开对应笔记。

## 当前版本

`0.1.0` 是第一个可运行版本，已经实现：

- 新建和打开 OMind Markdown 文件。
- 大纲/思维导图双视图。
- 双击节点或选中后按 `Space` 编辑。
- XMind 核心结构、选择、移动、折叠、查找和缩放快捷键。
- 双链别名、标题和块引用。
- 节点子树剪切、复制、粘贴与撤销/重做。
- Markdown 外部修改监听和并发覆盖保护。
- 单击带 `omind: true` 的文件时默认用思维导图打开。
- 文件浏览器 `OMIND` 徽标和原生 Obsidian 设置页面。
- Obsidian 浅色、深色及社区主题适配。

完整快捷键见 [XMind 快捷键兼容矩阵](./docs/xmind-shortcut-matrix.md)。

## 使用

1. 在 Obsidian 左侧功能区选择带强调色圆点的 OMind 专属图标，或从命令面板运行 `OMind: Create new map`。
2. 使用顶部 `Outline / Map` 切换视图。
3. 选中节点：
   - `Enter` 新建同级节点。
   - `Tab` 新建子节点。
   - `Shift+Enter` 在前面新建同级节点。
   - `Space` 编辑节点。
4. 输入例如 `讨论 [[产品路线图|路线图]]`，提交后单击“路线图”跳转笔记。

## 安装

### 手动安装

1. 运行 `npm install && npm run build`。
2. 在 Vault 的 `.obsidian/plugins/` 下创建 `omind` 文件夹。
3. 将 `main.js`、`manifest.json` 和 `styles.css` 复制到该文件夹。
4. 重新加载 Obsidian，在“设置 → 第三方插件”中启用 OMind。

启用后，可以在“设置 → OMind”中选择新建文件夹、默认视图、自动打开、默认缩放和文件徽标等选项。

## 数据格式

每张图都是普通 Markdown：

```markdown
---
omind: true
omindVersion: 1
---

- 产品规划
  - 用户研究
  - [[产品路线图|路线图]]
    - 第一阶段
```

即使停用插件，内容仍可阅读、编辑、进入版本控制，并继续参与 Obsidian 的双链和反向链接索引。

## 开发

```bash
npm install
npm test
npm run build
```

构建产物为 `main.js`、`manifest.json` 和 `styles.css`。

产品路线与架构见 [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md)。
