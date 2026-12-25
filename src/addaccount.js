// Opens Add another account (components/AddAccount.jsx), from anywhere: App shows it.
export const addAccount = (kind, account) => window.dispatchEvent(new CustomEvent('bridge-add-account', { detail: { kind, account } }))
