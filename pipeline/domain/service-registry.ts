import serviceRegistryData from '../config/service-registry.json';
import { serviceSchema, type Service } from '../../src/domain/schema';

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export const serviceRegistry: readonly Service[] = deepFreeze(serviceSchema.array().parse(serviceRegistryData));
