import { createContext, useContext } from 'react';
import { useReorderHandle } from 'dsh-invest-ui-primitives';
import { GripVertical } from 'lucide-react';
import type { ModulePrefsView } from '../module-prefs.ts';
import { translateWith, type LocaleSource } from '../i18n.ts';

export const ModuleHandleContext = createContext<{
  localeSource: LocaleSource;
  reorder: ModulePrefsView['reorder'];
  customize: () => void;
} | null>(null);

export function ModuleHandle({ title }: { title: string }) {
  const context = useContext(ModuleHandleContext);
  if (!context) return null;
  return <CardHandle label={translateWith(context.localeSource, 'layout.drag', { title })}
    reorder={context.reorder} customize={context.customize} />;
}

function CardHandle({ label, reorder, customize }: {
  label: string; reorder: ModulePrefsView['reorder']; customize: () => void;
}) {
  const handle = useReorderHandle(reorder, customize);
  return (
    <button type="button" className="dsh-invest-market-module-handle" aria-label={label} title={label} aria-haspopup="dialog" {...handle}>
      <GripVertical size={14} strokeWidth={2} aria-hidden="true" />
    </button>
  );
}
