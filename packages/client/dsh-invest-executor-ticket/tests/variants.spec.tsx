import { expect, it } from 'vitest';
import { registerTicketVariant, resolveTicketVariant, ticketVariantKeys } from '../src/variants.ts';
import { Ticket } from '../src/Ticket.tsx';

it('resolves a provider-specific ticket and falls back to the generic one', () => {
  const dispose = registerTicketVariant({ pluginId: 'polymarket', kind: 'prediction', Component: Ticket });
  expect(resolveTicketVariant('polymarket', 'prediction')).toBe(Ticket);
  expect(resolveTicketVariant('polymarket', 'spot')).toBeUndefined();
  expect(ticketVariantKeys()).toContain('polymarket\u0000prediction');
  dispose();
  expect(resolveTicketVariant('polymarket', 'prediction')).toBeUndefined();
});
