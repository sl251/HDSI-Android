/** 空间二级设置页与详情页统一头部：左侧紧凑返回图标按钮，右侧单一语义标题。 */
export function SettingsSubpageHeader({
  title,
  backLabel = '返回空间',
  onBack,
}: {
  title: string
  backLabel?: string
  onBack: () => void
}) {
  return (
    <div className="page-heading subpage-heading">
      <div className="subpage-header-row">
        <button
          type="button"
          className="subpage-back-button"
          aria-label={backLabel}
          onClick={onBack}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 6l-6 6 6 6" />
          </svg>
        </button>
        <h1>{title}</h1>
      </div>
    </div>
  )
}
