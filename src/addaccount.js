// Opens Add another account (components/AddAccount.jsx), from anywhere: App shows it.
// picker: from the model picker's +, so what it was opened over (Home, New Agent) starts on the account
// once it's signed in.
export const addAccount = (kind, account, { picker = false } = {}) => window.dispatchEvent(new CustomEvent('bridge-add-account', { detail: { kind, account, picker } }))
