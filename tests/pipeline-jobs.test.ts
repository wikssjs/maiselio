import { describe, expect, it } from 'vitest';
import { buildResearchJobs, buildWritingJobs } from '../pipeline/domain/jobs';
import config from '../pipeline/config/generation.json';
import localPages from '../src/content/local-pages.json';

describe('pilot jobs', () => {
  it('builds 15 reusable research jobs', () => {
    const jobs = buildResearchJobs(config);
    expect(jobs).toHaveLength(15);
    expect(new Set(jobs.map((job) => job.id)).size).toBe(15);
  });

  it('builds exactly 31 writing jobs', () => {
    const jobs = buildWritingJobs(config, localPages);
    expect(jobs.filter((job) => job.kind === 'service')).toHaveLength(4);
    expect(jobs.filter((job) => job.kind === 'region')).toHaveLength(5);
    expect(jobs.filter((job) => job.kind === 'city')).toHaveLength(6);
    expect(jobs.filter((job) => job.kind === 'local')).toHaveLength(16);
    expect(new Set(jobs.map((job) => job.id)).size).toBe(31);
  });
});
