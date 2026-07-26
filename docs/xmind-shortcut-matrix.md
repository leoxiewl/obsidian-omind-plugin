# XMind 快捷键兼容矩阵

基线：XMind Desktop 26.04.01337。OMind 仅在自己的工作区视图获得焦点、且节点编辑器未接管输入时响应这些按键。

## 已实现的首版快捷键

| XMind 操作 | macOS | Windows / Linux | OMind 状态 |
| --- | --- | --- | --- |
| 插入同级主题 | `Enter` | `Enter` | 已实现 |
| 在当前主题前插入 | `Shift+Enter` | `Shift+Enter` | 已实现 |
| 插入子主题 | `Tab` | `Tab` | 已实现 |
| 插入父主题 | `Command+Enter` | `Ctrl+Enter` | 已实现；中心主题除外 |
| 编辑主题 | `Space` / `F2` | `Space` / `F2` | 已实现 |
| 删除主题及分支 | `Delete` / `Backspace` | `Delete` / `Backspace` | 已实现 |
| 仅删除当前主题并保留子主题 | `Command+Backspace` | `Ctrl+Delete` | 已实现 |
| 选择相邻主题 | 方向键 | 方向键 | 已实现 |
| 扩展选择 | `Shift+方向键` | `Shift+方向键` | 已实现 |
| 移动主题顺序 | `Option+↑/↓` | `Alt+↑/↓` | 已实现 |
| 选择全部主题 | `Command+A` | `Ctrl+A` | 已实现 |
| 选择同级主题 | `Command+Shift+A` | `Ctrl+Shift+A` | 已实现 |
| 选择子主题 | `Command+Option+A` | `Ctrl+Alt+A` | 已实现 |
| 剪切 / 复制 / 粘贴 | `Command+X/C/V` | `Ctrl+X/C/V` | 已实现；以节点子树为单位 |
| 撤销 / 重做 | `Command+Z` / `Command+Shift+Z` | `Ctrl+Z` / `Ctrl+Y` | 已实现 |
| 查找主题 | `Command+F` | `Ctrl+F` | 已实现 |
| 返回中心主题 | `Command+Home` | `Ctrl+Home` | 已实现 |
| 放大 / 缩小 / 100% | `Command++/-/0` | `Ctrl++/-/0` | 已实现 |
| 展开 / 折叠分支 | `+` / `-` | `+` / `-` | 已实现 |
| 展开 / 折叠全部 | `*` / `/` | `*` / `/` | 已实现 |
| 取消编辑或选择 | `Esc` | `Esc` | 已实现 |

## 编辑状态

- 双击节点或选中后按 `Space` 进入编辑。
- 直接输入可打印字符会像 XMind 一样替换原主题并开始编辑。
- `Enter` 提交并新建下一个同级主题。
- `Tab` 提交并新建子主题。
- `Shift+Enter` 或 `Command/Ctrl+Enter` 在主题中换行。
- `Esc` 放弃尚未提交的文本。

## 暂不适用

下列 XMind 快捷键对应的功能尚未进入 OMind 第一里程碑，因此不会占用按键：

- 外框、概要、关系线、标签、备注、图片、优先级标记。
- 演示模式、头脑风暴模式、截图。
- 工作簿、画布、XMind 窗口和标签页管理。

这些按键不会被映射为其他含义。相关功能进入 OMind 后，将继续使用同一 XMind 基线。
