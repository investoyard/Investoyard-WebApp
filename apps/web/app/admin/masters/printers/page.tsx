'use client';
import { SimpleMaster } from '@/components/SimpleMaster';

/**
 * Printers master (2026-12-11). Each block of application numbers on the Series
 * screen can name the printer that prints it — internal reference only, never
 * in the email to a broker. A printer used on a block can be switched off but
 * not deleted, so old blocks keep their name.
 */
export default function PrintersPage() {
  return (
    <SimpleMaster
      kind="printers"
      title="Printers"
      sub="Printers you can pick on a block of application numbers (IPO Management → Series). For internal reference only."
      renderExtra={() => null}
    />
  );
}
