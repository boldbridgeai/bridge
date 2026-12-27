import ModelPicker from './ModelPicker.jsx'
import { t } from '../../i18n/index.js'

// The list behind a ModelSelect (loaded with the first one opened): the picker with nothing down its
// side, as wide as the field it's under.
export default function SelectOpen({ source, anchor, onClose, label, placeholder }) {
  // (With an effort row, wide enough for its levels in one line.)
  const wide = Math.max(source.effort ? 380 : 300, Math.min(440, Math.round(anchor.current?.getBoundingClientRect().width || 0)))
  return <ModelPicker sources={[source]} start={source.key} anchor={anchor} onClose={onClose} label={label || t('Models')} favorites={false} placeholder={placeholder} size={{ wide, tall: 380, fit: true }} />
}
