import { pathToFileURL } from 'node:url';
import generationConfig from '../config/generation.json';
import localPilot from '../config/local-pilot.json';
import { buildWritingJobs } from '../domain/jobs';
import { serviceRegistry } from '../domain/service-registry';
import type { WritingJob } from '../domain/schema';
import { runWritingCli } from './write-content';

const WAVE_CITIES = ['montreal', 'quebec', 'laval', 'saint-jerome', 'saint-lin-laurentides'] as const;

export function buildLocalWaveTwoInventory(): Array<{ service: string; territory: string }> {
  const pilotIds = new Set(localPilot.map(({ service, territory }) => `${service}:${territory}`));
  return serviceRegistry.flatMap(({ slug: service }) =>
    WAVE_CITIES
      .filter((territory) => !pilotIds.has(`${service}:${territory}`))
      .map((territory) => ({ service, territory })),
  );
}

export function buildLocalWaveTwoWritingJobs(): WritingJob[] {
  return buildWritingJobs(generationConfig, buildLocalWaveTwoInventory()).filter(({ kind }) => kind === 'local');
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) {
  process.exitCode = await runWritingCli({ jobs: buildLocalWaveTwoWritingJobs() });
}
