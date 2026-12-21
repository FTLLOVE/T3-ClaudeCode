import { useLocale } from "gt-react";

import { getActiveLocale } from "./i18n/messages";

export function isZhLocale(locale: string | null | undefined): boolean {
  return Boolean(locale && locale.toLowerCase().startsWith("zh"));
}

export function useIsZhLocale(): boolean {
  return isZhLocale(useLocale());
}

export function isActiveLocaleZh(): boolean {
  return isZhLocale(getActiveLocale());
}

const QUOTA_LABEL_ZH_MAP: Readonly<Record<string, string>> = {
  "5-hour": "5 小时",
  Weekly: "每周",
  Monthly: "每月",
  Session: "会话",
  Quota: "额度",
  "Reported quota": "已报额度",
  "Claude & GPT (shared)": "Claude & GPT（共享）",
  "5-hour reset": "5 小时重置",
  "Weekly reset": "每周重置",
  "Full reset": "完整重置",
};

export function localizeQuotaWindowLabel(label: string, isZh: boolean): string {
  if (!isZh) return label;
  return label
    .split(" · ")
    .map((segment) => QUOTA_LABEL_ZH_MAP[segment] ?? segment)
    .join(" · ");
}

// 桌面定制版沿用显式语言偏好，活动摘要也可随当前提问切换语言。
const desktopLabels = {
  "{value}% left": "剩 {value}%",
  " (avg of last {value} turns)": "（近 {value} 轮平均）",
  " (excl. {value} tools)": "（已剔除工具 {value}）",
  "No sessions in {value} yet.": "{value} 下暂无会话。",
  "Models ({value})": "模型 ({value})",
  "Requests ({value})": "总请求 ({value})",
  Tokens: "用量",
  "\u21e7Tab": "⇧Tab",
  Reasoning: "思考",
  " reqs": "请求",
  "New input ": "新增输入 ",
  " \u00b7 Output ": " · 输出 ",
  " \u00b7 Cached ": " · 缓存命中 ",
  "Avg speed ": "输出均速 ",
  "Output speed: ": "输出均速：",
  "Time to first token (TTFT): ": "首 token 延迟 (TTFT)：",
  "Generation time: ": "有效生成：",
  "Execution mode: ": "执行档位：",
  " \u00b7 Press Shift+Tab to cycle": " · 按 Shift+Tab 循环切换",
  "Edit pasted text: ": "编辑粘贴内容：",
  "Pasted \u00b7 ": "已粘贴 · ",
  " line": " 行",
  " lines": " 行",
  " chars": " 字符",
  " session": " 个会话",
  " sessions": " 个会话",

  All: "全部",
  Session: "本会话",
  "7d": "7天",
  Today: "今日",
  "TTFT ": "首字 ",
  "Cache ": "命中 ",
  Latest: "最新请求",
  Speed: "速度",
  TTFT: "首字",
  "Cache hit": "命中率",
  In: "新增",
  Out: "输出",
  Cached: "缓存",
  "Low cache hit rate": "本轮缓存命中偏低",
  "High TTFT latency": "本轮首字延迟较长",
  "Compact /compact": "压缩 /compact",
  "Total tokens": "真实消耗 Tokens",
  "Speed ": "速度 ",
  Model: "模型",
  Reqs: "请求",
  Logs: "明细",
  "(prev)": "(上条)",
  "Cache hit ": "命中率 ",
  "⚠️ Low cache hit rate; consider running /compact":
    "⚠️ 本轮缓存命中偏低，长会话建议执行 /compact",
  "⚠️ High TTFT latency; consider running /compact": "⚠️ 本轮首字延迟较长，长会话建议执行 /compact",
  "Cache hit rate": "缓存命中率",
  "Stats time range": "统计时间范围",
  "Speed & stats": "速率与统计",
  "No stats for this session yet": "当前会话暂无统计",
  "No stats for selected period": "所选时段暂无统计",
  Failed: "失败",
  Stopped: "已停止",
  Declined: "已拒绝",
  Reading: "读取中",
  Read: "读取",
  Interrupted: "已中断",
  Completed: "已完成",
  Running: "运行中",
  Incomplete: "未完成",
  "Previous tasks": "上次任务",
  "Task progress": "任务进度",
  "Dismiss task progress": "关闭任务进度",
  Pending: "待办",
  Context: "Context 上下文",
  "Speed & TTFT": "速度与首字",
  "GPT quota": "GPT 额度",
  "Gemini quota": "Gemini 额度",
  "Usage logs icon": "用量明细图标",
  "Status bar mode": "底部状态栏模式",
  "Compact mode (group speed & quotas in popover)": "精简降噪模式（速率与额度收进浮层）",
  "Status bar items": "底部状态栏项目",
  "View CC Switch usage logs": "查看 CC Switch 用量明细",
  "Reset to default": "恢复默认",
  "Speed & quota": "速率与额度",
  "Speed & account quotas": "速率与多账号额度",
  Refresh: "刷新",
  "Recent speed": "最近响应速度",
  "Right-click the status bar to switch to expanded view": "右键底部栏可随时切换回「完整平铺显示」",
  " · live": " · 实时",
  " · estimated": " · 按回复文本估算",
  " · partial": " · 部分用量",
  Input: "输入",
  "Est. output": "估算输出",
  Output: "输出",
  Thinking: "正在分析",
  "Refreshing...": "正在刷新额度...",
  "Refresh quota": "点击刷新额度",
  "Pasted text": "已粘贴文本",
  "· Possible secret": "· 含疑似密钥",
  "Possible secret or token detected; review before sending":
    "检测到疑似密钥或令牌，发送前建议点开核对",
  "Edit pasted text": "编辑粘贴内容",
  "Edit / preview pasted text": "编辑 / 预览粘贴内容",
  "Expand into message": "展开回输入框正文",
  "Remove pasted card": "移除粘贴卡片",
  Remove: "移除",
  "Possible secret or token detected; redact before sending":
    "检测到疑似密钥或令牌，请确认脱敏后再发送",
  "Find (Enter for next)...": "查找回车跳转...",
  "Toggle monospace / proportional font": "切换等宽 / 正文字体",
  Mono: "等宽",
  "Toggle word wrap": "切换自动换行",
  "Edit pasted text here...": "在此编辑粘贴的文本内容...",
  "Loading...": "正在读取内容...",
  "Remove card": "移除此卡片",
  Cancel: "取消",
  Save: "保存修改",
  "Just now": "刚刚",
  "Edit project": "编辑项目",
  "What are you trying to achieve?": "项目目标与说明",
  "Add goal": "添加目标",
  "Describe your project, goals, subject, etc...": "描述项目背景、目标或约定…",
  "Describe your project, goals, subject, or conventions to keep context organized.":
    "填写项目背景、目标或约定，方便后续会话保持上下文一致。",
  "Sort projects": "项目排序",
  "Pinned & manual": "置顶与手动顺序",
  "Recent activity": "最近活跃",
  "Name (A–Z)": "名称 (A–Z)",
  "Session count": "会话数量",
  "Looking to start a project?": "开始创建一个项目？",
  "Upload materials, set custom instructions, and organize conversations in one space.":
    "添加资料、设置说明并在同一空间内归类会话。",
  Archived: "已归档",
  "No matching projects": "没有匹配的项目",
  "Try a different search term or create a new project.": "试试其他关键词，或新建一个项目。",
  "Restore project": "恢复项目",
  "Failed to unarchive project": "取消归档项目失败",
  Restore: "恢复",
  "Unarchive project": "取消归档项目",
  Filter: "筛选",
  "Create a project": "创建项目",
  "What are you working on?": "项目名称",
  "Name your project": "为项目命名",
  "Use a folder": "选择本地目录",
  "Clear folder": "清除目录",
  "Create project": "创建项目",
  Unread: "未读",
  Plan: "规划",
  "Plan (Read-only)": "只读规划（Plan）",
  "Inspects and analyzes code, outputs an actionable plan, and pauses before editing files.":
    "仅检索与分析代码，输出可执行方案后暂停，不直接改文件。",
  Ask: "确认",
  "Ask before edits": "询问确认（Ask）",
  "Requests confirmation before modifying files or running commands.":
    "修改文件或执行命令前请求确认，适合关键逻辑与生产代码。",
  Auto: "自动",
  "Auto execute": "自动执行（Auto）",
  "Automatically allows file edits and routine commands to carry out the task.":
    "自动放行文件修改与常规命令，适合方案敲定后一口气落地。",
  "Execution mode": "执行边界档位",
  Active: "当前",
  "Read-only plan mode (file edits locked)": "只读规划态（锁死文件修改）",
  " · Edit and approve plan to execute": " · 可直接微调方案后放行落地",
  " · Align on the plan before executing": " · 先对齐方案再切换执行",
  "Edit plan & run": "微调方案并执行",
  "Switch to Auto": "切到自动档",
  "Review & edit execution plan": "审阅与微调执行方案",
  "Adjust the plan details below. Confirming switches to Auto execute and proceeds with the revised plan.":
    "可直接删改下方方案细节；确认后将自动切回「自动执行」档位并按修订后的方案推进落地。",
  "Confirm & execute": "确认方案并开始执行",
  "Preparing response": "正在整理回复",
  "Checking page": "正在检查页面",
  "Editing files": "正在修改文件",
  Searching: "正在搜索资料",
  "Searching code": "正在查找代码",
  "Reviewing changes": "正在检查改动",
  "Checking results": "正在验证结果",
  "Reading files": "正在查看文件",
  "Running command": "正在执行命令",
  Working: "正在处理",
  "Browser action": "浏览器操作",
  "Search ": "搜索 ",
  "Commands ": "组合命令 ",
  "Run ": "执行 ",
  command: "命令",
  "Quote in reply": "引用追问",
  "Reply style": "回复风格",
  "Choose the interface display language.": "选择客户端界面显示语言。",
  "Conclusion only": "只给结论",
  Standard: "标准",
  Detailed: "详细",
  "Composer progress bar": "对话框上方进度条",
  "Right sidebar steps": "右侧栏步骤条",
} as const;

type DesktopTemplate = Extract<keyof typeof desktopLabels, `${string}{value}${string}`>;

export function desktopText(
  zh: boolean,
  key: Exclude<keyof typeof desktopLabels, DesktopTemplate>,
): string;
export function desktopText(zh: boolean, key: DesktopTemplate, value: string | number): string;
export function desktopText(
  zh: boolean,
  key: keyof typeof desktopLabels,
  value?: string | number,
): string {
  const text = zh ? desktopLabels[key] : key;
  return value === undefined ? text : text.replace("{value}", () => String(value));
}
