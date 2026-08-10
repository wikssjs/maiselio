import territories from '../config/territories.json';
import { z } from 'zod';

const territoryDefinitionSchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string().min(1),
  })
  .strict();

export const territoriesConfigSchema = z
  .object({
    regions: z.array(territoryDefinitionSchema),
    cities: z.array(territoryDefinitionSchema),
  })
  .strict();

export type TerritoryDefinition = z.infer<typeof territoryDefinitionSchema>;

territoriesConfigSchema.parse(territories);
