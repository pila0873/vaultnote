// Точка входа фичи «Шифрование» для UI-оболочки.
//
// Интеграция:
//   import { PassphraseDialog } from '@vaultnote/ui/features/crypto';
//   <PassphraseDialog
//     open={passphraseOpen}
//     title="Зашифровать заметку"
//     submitLabel="Зашифровать"
//     onSubmit={async (passphrase) => { ... }}
//     onCancel={() => setPassphraseOpen(false)}
//     error={passphraseError}
//   />

export { PassphraseDialog, default } from './PassphraseDialog';
export type { PassphraseDialogProps } from './PassphraseDialog';
