import Icon from './Icon.jsx'
import Usage from './Usage.jsx'
import { PhoneUsage } from './StatusMenu.jsx'
import { openInsights } from './insights/open.js'
import { usePoll } from '../api.js'
import { t } from '../i18n/index.js'

// A phone's Usage (More › Usage): what a computer's usage chip and Today's Usage card say. What's left
// now, when it resets and the account new agents start on; its history is in Insights › Usage.
export default function UsageNow() {
  const { data, error } = usePoll('/quota', 5 * 60 * 1000)
  return (
    <div className="ustats" data-area="usage">
      <PhoneUsage />
      {!data && !error && <div className="skeleton-rows"><div /><div /></div>}
      {(data || error) && (
        <section className="us-card us-plan">
          <div className="us-card-head"><h4>{t("Plan usage · what's left now")}</h4></div>
          <Usage data={data} error={error} />
        </section>
      )}
      <button type="button" className="ghost-btn idea-more" onClick={() => openInsights('usage')}>{t('Stats, patterns and history')} <Icon name="chevron" size={10} /></button>
    </div>
  )
}
