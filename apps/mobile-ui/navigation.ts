export const spaceEntries = [
  { key: 'world', label: '角色与故事', title: '角色与故事' },
  { key: 'avatar', label: '角色形象与视觉', title: '角色形象与视觉' },
  { key: 'visual', label: '角色视觉档案', title: '角色形象与视觉' },
  { key: 'chat', label: '聊天与输入', title: '聊天与输入' },
  { key: 'voice', label: '角色语音与音色', title: '角色语音与音色' },
  { key: 'life', label: '持续生活', title: '持续生活' },
  { key: 'models', label: '模型与任务分工', title: '模型与任务分工' },
  { key: 'tasks', label: '任务分工', title: '模型与任务分工' },
  { key: 'advanced', label: '高级设置', title: '模型与任务分工' },
  { key: 'media', label: '语音识别与生图', title: '语音识别与生图' },
  { key: 'appearance', label: '界面个性化与通知', title: '界面个性化与通知' },
  { key: 'notifications', label: '消息通知', title: '界面个性化与通知' },
  { key: 'system', label: '备份、诊断与帮助', title: '备份、诊断与帮助' },
] as const
export type SpacePage = typeof spaceEntries[number]['key']

export const spaceSections: { title: string; keys: readonly SpacePage[]; includeInbox?: boolean }[] = [
  { title: '角色与叙事', keys: ['world', 'avatar'] },
  { title: '对话与日常', keys: ['chat', 'voice', 'life'], includeInbox: true },
  { title: '模型与多模态', keys: ['models', 'media'] },
  { title: '外观与系统', keys: ['appearance', 'system'] },
]
export type Page = 'feed' | 'chat' | 'inbox' | 'cards' | 'story' | 'settings'
export const tabs = ['chat', 'story', 'feed', 'settings'] as const
export type Tab = typeof tabs[number]
export const labels: Record<Page, string> = { feed: '动态', chat: '故事', inbox: '信箱', cards: '角色', story: '见闻', settings: '空间' }

export type StoryDetail = 'story' | 'memory' | 'mind'

export function spaceDetailGroup(page: SpacePage) {
  switch (page) {
    case 'avatar':
    case 'visual':
      return 'visual-group'
    case 'models':
    case 'tasks':
    case 'advanced':
      return 'models-group'
    case 'appearance':
    case 'notifications':
      return 'appearance-group'
    default:
      return page
  }
}
