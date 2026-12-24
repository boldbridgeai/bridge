import Icon from '../Icon.jsx'
import { t } from '../../i18n/index.js'
import './models.css'

// Open Models: the open models this computer can run.
export default function OpenModels({ phone = false }) {
  return (
    <div className={`om${phone ? ' phone' : ''}`}>
      <header className="om-head"><h2><Icon name="cube" size={16} /> {t('Open Models')}</h2></header>
    </div>
  )
}
