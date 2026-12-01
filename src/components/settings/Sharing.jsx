// Settings › Devices & Access › Share Links: Share Links' switch (shareLinks.on: on unless you turn
// it off; nothing leaves this computer until you make a link), then the links you made (Share.jsx),
// from Files, Studio and the Preview tab, on this computer or any of your devices: each link, what it
// shows, who may open it, when it ends, who has opened it, and Stop Sharing. Turned off, the links
// already made are still here, to see and stop.
import { SharesList } from '../Share.jsx'
import { More } from './Advanced.jsx'
import { SwitchCard, useFeatureSwitch } from './Beta.jsx'
import { t } from '../../i18n/index.js'

// Its switch, here and at the top of Studio's Shared.
export function ShareLinksSwitch() {
  const sw = useFeatureSwitch('share-links', (on) => ({ shareLinks: { on } }))
  return (
    <SwitchCard setting="share-links-on" label={t('Share Links')} short={t('A link for people outside your devices to a file, a folder, a Studio document or an agent\'s app.')}
      hint={t('A link for people outside your devices to a file, a folder, a Studio document or an agent\'s app, from Files, Studio and the Preview tab: for anyone with it (and its password), or only the people you name by email, for an hour, a day or a week. It goes through your relay, end-to-end encrypted, while this computer is on, and Stop Sharing ends it at once. Turned off, no new link is made; the links already made work until they end or you stop them.')}
      on={sw.on} set={sw.set} known={sw.known} err={sw.err} />
  )
}

export default function Sharing() {
  return (
    <div className="st-sections">
      <ShareLinksSwitch />
      <section className="st-sec" data-setting="shares">
        <p className="muted small">{t('Links you gave people outside your devices. Stop Sharing ends one at once.')} <More>{t('Links you gave people outside your devices: a file, a folder, a Studio document or an agent\'s app. Each goes through your relay, end-to-end encrypted, and works while this computer is on. Stop Sharing ends it at once, for anyone who has it open.')}</More></p>
        <SharesList />
      </section>
    </div>
  )
}
