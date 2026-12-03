import { PassphraseDialog } from './PassphraseDialog';
import { useAppStore } from '../../store/useAppStore';

/** Единая точка показа диалога пароля для шифрования. */
export function CryptoGate() {
  const prompt = useAppStore((s) => s.passphrasePrompt);
  const submit = useAppStore((s) => s.submitPassphrase);
  const cancel = useAppStore((s) => s.cancelPassphrase);

  if (!prompt) return null;

  return (
    <PassphraseDialog
      open
      title={prompt.title}
      submitLabel={prompt.submitLabel}
      error={prompt.error ?? undefined}
      onSubmit={submit}
      onCancel={cancel}
    />
  );
}
