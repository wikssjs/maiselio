import localPages from '../../src/content/local-pages.json';
import localPilot from '../config/local-pilot.json';

export type LocalPageInventoryItem = { service: string; territory: string };

export function getLocalPageInventory(): LocalPageInventoryItem[] {
  const unique = new Map<string, LocalPageInventoryItem>();
  for (const { service, territory } of [...localPages, ...localPilot]) {
    unique.set(`${service}:${territory}`, { service, territory });
  }
  return [...unique.values()];
}
