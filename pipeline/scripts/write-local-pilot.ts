import { pathToFileURL } from 'node:url';
import generationConfig from '../config/generation.json';
import localPilot from '../config/local-pilot.json';
import { buildWritingJobs } from '../domain/jobs';
import type { WritingJob } from '../domain/schema';
import { runWritingCli } from './write-content';

export function buildLocalPilotWritingJobs(): WritingJob[] {
  return buildWritingJobs(generationConfig, localPilot).filter(({ kind }) => kind === 'local');
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) {
  process.exitCode = await runWritingCli({ jobs: buildLocalPilotWritingJobs() });
}
