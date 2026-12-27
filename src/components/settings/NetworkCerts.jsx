import Icon from '../Icon.jsx'
import { RestartNote } from '../ComputerUseSetup.jsx'
import { viaRelay } from '../../api.js'
import { t, tn, tx } from '../../i18n/index.js'

// Why a file of certificates isn't used, by the server's word for it (server/netcerts.js WHY).
const WHY = {
  path: tx('it isn\'t a full path to a file'),
  missing: tx('there\'s no such file'),
  unreadable: tx('it can\'t be read'),
  folder: tx('it isn\'t a file'),
  big: tx('it\'s too big for a file of certificates'),
  others: tx('other people on this computer can change it'),
  above: tx('other people on this computer can change a folder on the way to it'),
  none: tx('there\'s no certificate in it'),
  old: tx('this Node.js is too old for it'),
}

// Your network's own certificates (NODE_EXTRA_CA_CERTS, a company's proxy: server/netcerts.js), in one
// line: the file they're from, or the one that isn't used and why. Nothing when none is set. c: { file,
// why, at (the folder) }.
export default function NetworkCerts({ c }) {
  if (!c) return null
  const file = <code className="net-certs-file">{c.file}</code>
  if (!c.why) return <p className="muted small net-certs" data-certs="on"><Icon name="check" size={12} /> {tn('Also trusting certificates from {file}', { file })}</p>
  const why = <>{t(WHY[c.why] || WHY.unreadable)}{c.at && <> (<code className="net-certs-file">{c.at}</code>)</>}</>
  const restart = !viaRelay && window.bridgeApp?.restart
  return (
    <p className="st-note warn net-certs" data-certs={c.why}><Icon name="alert" size={13} /> <span>{tn('Not using the certificates in {file}: {why}.', { file, why })} {restart
      ? <>{t('Once that\'s put right:')} <button type="button" className="link-btn" onClick={() => window.bridgeApp.restart()}>{t('Restart Bridge AI')}</button> <RestartNote /></>
      : t('Once that\'s put right, restart Bridge AI on your computer.')}</span></p>
  )
}
